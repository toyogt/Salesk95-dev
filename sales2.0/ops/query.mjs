import { parentPort,workerData } from 'node:worker_threads'
import initSqlJs from 'sql.js'
import { parseExpressionAt } from 'acorn'

// Evaluate only the documented expression language. No host objects, eval,
// imports, arbitrary calls, prototype properties or side effects.
function expression(node, context) {
  const get = n=>expression(n,context)
  if (node.type==='Literal' && !node.regex) return node.value
  if (node.type==='Identifier' && Object.hasOwn(context,node.name)) return context[node.name]
  if (node.type==='MemberExpression') {
    const obj=get(node.object),key=node.computed?get(node.property):node.property.name
    if (obj && Object.hasOwn(obj,key)) return obj[key]
    return null
  }
  if (node.type==='ObjectExpression') return Object.fromEntries(node.properties.map(p=>[p.key.name || p.key.value,get(p.value)]))
  if (node.type==='LogicalExpression') return node.operator==='&&'?get(node.left)&&get(node.right):get(node.left)||get(node.right)
  if (node.type==='BinaryExpression') {
    const a=get(node.left),b=get(node.right)
    switch(node.operator) {
      case '===':return a===b
      case '!==':return a!==b
      case '>':return a>b
      case '<':return a<b
      case '>=':return a>=b
      case '<=':return a<=b
      case '+':return a+b
      case '-':return a-b
      case '*':return a*b
      case '/':return a/b
    }
  }
  if (node.type==='CallExpression' && node.callee.type==='MemberExpression') {
    const list=get(node.callee.object),fn=node.callee.property.name
    const [arg]=node.arguments
    if (!Array.isArray(list)) throw Error('Use a table from db.')
    if (fn==='slice') return list.slice(...node.arguments.map(get))
    if (fn==='insert') return [...list,get(arg)]
    if (['filter','map','delete','update'].includes(fn) && arg?.type==='ArrowFunctionExpression') {
      const evaluate=(a,r)=>expression(a.body,{...context,[a.params[0].name]:r})
      if (fn==='delete') return list.filter(r=>!evaluate(arg,r))
      if (fn==='update') return list.map(r=>evaluate(arg,r)?{...r,...evaluate(node.arguments[1],r)}:r)
      return list[fn](r=>evaluate(arg,r))
    }
  }
  throw Error('Unsupported expression. Use db.table.filter, map, slice, update, insert or delete.')
}
const quote = k=>'"'+k.replaceAll('"','""')+'"'
const unpack = result=>result?result.values.map(values=>Object.fromEntries(result.columns.map((k,i)=>[k,values[i]]))):[]
async function run({tables,query,language,readOnly}) {
  if (!query || query.length>5000) throw Error('Enter a shorter query.')
  const SQL=await initSqlJs()
  const db=new SQL.Database()
  for (const [name,rows] of Object.entries(tables)) {
    if (!/^[a-zA-Z_]\w*$/.test(name) || !Array.isArray(rows)) throw Error('Invalid table')
    const columns=[...new Set(rows.flatMap(row=>Object.keys(row)))]
    if (!columns.length) columns.push('id','date','owner','distributorId','updatedAt','status','amount','boxes','title','note')
    db.run('CREATE TABLE '+quote(name)+' ('+columns.map(quote).join(',')+')')
    const stmt=db.prepare('INSERT INTO '+quote(name)+' VALUES ('+columns.map(()=>'?').join(',')+')')
    for (const row of rows) stmt.run(columns.map(k=>row[k] == null?null:typeof row[k]==='object'?JSON.stringify(row[k]):row[k]))
    stmt.free()
  }
  const snapshot=()=>Object.fromEntries(unpack(db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")[0]).map(({name})=>[name,unpack(db.exec('SELECT * FROM '+quote(name))[0])]))
  let rows,changes=null
  if (language==='js') {
    const data=snapshot()
    const node=parseExpressionAt(query,0,{ecmaVersion:2022})
    if (query.slice(node.end).trim().replace(/^;$/,'')) throw Error('One expression per run.')
    rows=expression(node,{db:data})
    if (!Array.isArray(rows)) throw Error('Return an array of rows.')
    if (['insert','update','delete'].includes(node.callee?.property?.name)) {
      const name=node.callee.object.property?.name
      if (readOnly || !Object.hasOwn(data,name) || node.callee.object.object?.name!=='db') throw Error('Use a writable copy of a single table.')
      changes={...data,[name]:rows}
    }
    rows=rows.map(r=>r && typeof r==='object'?r:{value:r})
  } else {
    if (/\b(attach|detach|pragma|vacuum|load_extension|readfile|writefile|virtual|trigger)\b/i.test(query)) throw Error('Only in-memory report tables are available.')
    if (readOnly) db.run('PRAGMA query_only=ON')
    const before=readOnly?null:snapshot()
    const statements=db.exec(query)
    rows=unpack(statements.at(-1))
    if (!readOnly) {
      const after=snapshot()
      if (JSON.stringify(before)!==JSON.stringify(after)) changes=after
    }
  }
  db.close()
  if (rows.length>25000 || JSON.stringify(changes).length>6000000) throw Error('Narrow the result with WHERE or LIMIT.')
  return {rows, changes}
}
run(workerData).then(result=>parentPort.postMessage({result})).catch(error=>parentPort.postMessage({error:error.message}))
