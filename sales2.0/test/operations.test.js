import test from 'node:test'
import assert from 'node:assert/strict'
import { decisions, matches, distance, clusterRows, buyingIds, scores } from '../src/decisionEngine.js'
import { dateRange,prepareRecords } from '../src/analytics.js'
import { validateEntry,permission,visibleEntries } from '../src/opsModel.js'
import { runQuery,due,formatMessage,createOperations } from '../ops/service.mjs'
import { Readable } from 'node:stream'
const today='2026-12-22',range=dateRange({},today)
const admin={id:'a',roleId:'admin',email:'a@example.test'}
const rep={id:'s',roleId:'asm',email:'s@example.test',distributors:['Manju'],overrides:{stock_report:{access:'edit'},daily_attendance:{access:'edit'},visit_form:{access:'edit'}}}
const observer={...admin,email:'o@example.test',roleId:'observer',overrides:{tasks:{access:'full'}}}
const order={id:'INV-1',distributorId:'Manju',outletId:'m',date:today,createdByEmail:rep.email,status:'Draft',lines:[{productId:'milk',qty:4,rate:100}]}
const state=prepareRecords({
  users:[admin,rep],products:[],attendance:[],
  distributors:['Manju','Kunark','Food Paradise','Deepak Traders'].map(id=>({id,name:id,city:'Delhi'})),
  outlets:[['m','City Mart','Manju'],['k','City Mart','Kunark'],['f','City Mart','Food Paradise'],['d','Unknown','Deepak Traders'],
    ['a','Ajfan 1','Manju'],['b','Ajfan 2','Manju'],['c','Ajfan 3','Manju']].map(([id,name,distributorId],i)=>({id,name,distributorId,latitude:28.11+i*.001,longitude:77.32})),
  orders:[order],visits:[{id:1,date:today,createdByEmail:rep.email,distributorId:'Manju',outletId:'m',photos:['image']}]
})
const linked={id:'linked',kind:'identity',title:'City Mart',outletIds:['m','k','f']}
const chain={id:'chain',kind:'chain',title:'Ajfan',outletIds:['a','b','c']}
const central={id:'po',kind:'channel',channel:'Central PO',orderId:'INV-1',outletIds:['a','b'],chainId:'chain',title:'PO1'}
const save=(record,user=admin,prev,entries=[])=>validateEntry(record,user,prev,entries,today,id=>permission(user,null,id,true))
test('three billing accounts produce one physical buyer, even when selecting only the other distributor',()=>{
  assert.equal(matches(state.outlets).length,3)
  const report=decisions(state,admin,[linked],range,{})
  assert.equal(report.rows.length,5)
  assert.equal(report.rows.filter(r=>r.buyer).length,1)
  assert.equal(report.amount,400)
  const kunark=decisions(state,admin,[linked],range,{distributorId:'Kunark'})
  assert.equal(kunark.rows[0].buyer,true)
  assert.equal(kunark.amount,0)
  assert.deepEqual([...buyingIds(state.outlets,state.orders,[linked])],['m','k','f'])
  assert.throws(()=>save({...linked,id:'second'},admin,null,[linked]),/already linked/)
})
test('filtered live coverage can use cross-account evidence without revealing other financial values',()=>{
  const report=decisions({...state,orders:[],evidence:[{outletId:'m',distributorId:'Manju'}]},admin,[linked],range,{distributorId:'Kunark'})
  assert.equal(report.rows[0].buyer,true)
  assert.equal(report.rows[0].amount,0)
  assert.equal(report.orders.length,0)
})
test('one PO covers only named branches and is never multiplied by branch count',()=>{
  const report=decisions(state,admin,[chain,central],range,{})
  assert.equal(report.amount,400)
  assert.deepEqual(report.rows.filter(r=>r.buyer).map(r=>r.name),['Ajfan 1','Ajfan 2'])
  assert.equal(report.rows.find(r=>r.name==='Ajfan 3').action,'Plan visit')
  assert.throws(()=>save({...central,id:'po2',orderId:'ORD2',distributorId:'Manju'},admin,null,[chain,central]),/already been assigned/)
})
test('partner-managed outlets are unknown without evidence and reported sales replace app orders',()=>{
  const policies=['Manju','Deepak Traders'].map(distributorId=>({kind:'policy',external:true,distributorId}))
  const sales={kind:'return',distributorId:'Manju',date:today,from:range.from,amount:900,boxes:10,outletIds:['m']}
  const report=decisions(state,admin,[...policies,sales],range,{})
  assert.equal(report.amount,900)
  assert.equal(report.partners.at(-1).amount,null)
  assert.equal(report.rows.find(r=>r.name==='Unknown').action,'Partner managed')
  assert.throws(()=>save({...sales,id:'new'},admin,null,[{...sales,id:'prior'}]),/already covers/)
})
test('phone orders are distinct from same-day field conversion',()=>{
  const entries=[{kind:'channel',channel:'Phone',orderId:'INV-1'}]
  const report=decisions(state,rep,entries,range,{})
  assert.equal(report.rows[0].action,'Phone buyer')
  const metrics=scores(state,rep,entries,report).items
  assert.equal(metrics.find(s=>s.name==='Visit conversion').value,0)
  assert.equal(metrics.find(s=>s.name==='Photo coverage').value,100)
  assert.equal(metrics.find(s=>s.name==='Timely check-ins').value,null)
})
test('approvals require a different administrator, count present without check-in, and cannot be decided twice',()=>{
  const item=save({kind:'correction',distributorId:'Manju',note:'Count duty'},rep)
  assert.equal(item.status,'Pending')
  assert.throws(()=>save({...item,status:'Approved'},rep,item),/Cannot replace/)
  const approved=save({...item,status:'Approved',note:'Stock sheet confirmed'},admin,item)
  assert.equal(approved.owner,rep.email)
  assert.throws(()=>save({...approved,status:'Rejected'},admin,approved),/independent/)
  const sc=scores(state,rep,[approved],decisions(state,rep,[],range,{}))
  assert.equal(sc.attended,1)
  assert.equal(sc.items[0].value,null)
})
test('stock and task submissions validate territory, quantities and duplicate completion',()=>{
  const stock={kind:'stock',distributorId:'Manju',lines:[{productId:'milk',qty:0}]}
  assert.equal(save(stock,rep).lines[0].qty,0)
  assert.throws(()=>save({...stock,distributorId:'Kunark'},rep),/not assigned/)
  assert.throws(()=>save({...stock,lines:[{productId:'milk',qty:-1}]},rep),/non-negative/)
  const task=save({kind:'task',date:today,until:today,title:'Count milk'})
  const done=save({kind:'completion',taskId:task.id},rep,null,[task])
  assert.throws(()=>save({kind:'completion',taskId:task.id},rep,null,[task,done]),/already completed/)
  assert.deepEqual(visibleEntries([done],{...rep,email:'other@example.test'}),[])
})
test('observer overrides cannot grant writes and non-admin assignments stay narrow',()=>{
  assert.deepEqual(permission(observer,null,'tasks',true),{access:'view',export:true})
  assert.throws(()=>save({kind:'task'},observer),/Write access/)
  assert.equal(permission(rep,null,'console',true).access,'none')
  assert.equal(decisions(state,rep,[],range,{}).partners.length,1)
})
test('distance grid ignores unmapped points, groups nearby stores, and preserves unique counts',()=>{
  assert.ok(Math.abs(distance([0,0],[1,0])-111.195)<.01)
  const rows=decisions(state,admin,[linked],range,{}).rows
  const clusters=clusterRows([...rows,{id:'missing'}],1)
  assert.equal(clusters.length,1)
  assert.equal(clusters[0].rows.length,5)
  assert.equal(clusters[0].buyers,1)
})
test('isolated SQL and JS support staged edits, block writes on read-only runs, and have no host access',async()=>{
  const tables={orders:[{id:1,amount:50}]}
  const run=(query,language='sql',readOnly=false)=>runQuery({tables,query,language,readOnly})
  assert.equal((await run('UPDATE orders SET amount=20')).changes.orders[0].amount,20)
  assert.equal(tables.orders[0].amount,50)
  assert.equal((await run('db.orders.update(r=>r.id===1,r=>({amount:80}))','js')).changes.orders[0].amount,80)
  assert.deepEqual((await run('db.orders.filter(r=>r.amount>10)','js',true)).rows,tables.orders)
  await assert.rejects(run('DELETE FROM orders','sql',true),/readonly/i)
  await assert.rejects(run('db.orders.delete(r=>true)','js',true),/writable/)
  await assert.rejects(run('process.exit()','js'),/Unsupported/)
})
test('schedule respects start time, repeat interval and template aliases',()=>{
  const job={enabled:true,date:'2026-12-15',time:'13:00',repeat:'Weekly'}
  assert.equal(due(job,today,'12:59'),false)
  assert.equal(due(job,today,'13:00'),true)
  assert.equal(due({...job,enabled:false},today,'13:00'),false)
  assert.equal(formatMessage('{{date}} {{sales}} ({{count}})',[{sales:75}],today),'2026-12-22 75 (1)')
})

test('operations API validates a session on every call, limits scope, logs saves and protects the observer role',async t=>{
  const service=createOperations({memory:true})
  t.after(()=>service.close())
  let actor=rep
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.method,undefined)
    const path=url.searchParams.get('path')
    if(path==='user')return Response.json({email:actor.email})
    assert.equal(path,'access_manager')
    return Response.json([{user_email:actor.email,role_name:actor.roleId,distributor_ids:actor.distributors,tile_permissions:actor.overrides}])
  })
  async function post(action,record,token=true) {
    const req=Readable.from([Buffer.from(JSON.stringify({action,record}))])
    req.url='/sales2.0/operations';req.method='POST';req.socket={remoteAddress:'127.0.0.1'}
    req.headers={'content-type':'application/json',authorization:token?'Bearer demo-session':null}
    let body
    await service.middleware(req,{setHeader(){},end(text){body=JSON.parse(text)}})
    return body
  }
  assert.match((await post('list',null,false)).error,/Sign in/)
  const record={kind:'stock',distributorId:'Manju',lines:[{productId:'milk',qty:13}]}
  const result=await post('save',record)
  assert.equal(result.records.length,1)
  assert.deepEqual(result.audit,[])
  actor={...rep,email:'other@example.test'}
  assert.deepEqual((await post('list')).records,[])
  actor=observer
  assert.match((await post('save',record)).error,/Write access/)
  const history=await post('list')
  assert.equal(history.records.length,1)
  assert.equal(history.audit[0].actor,rep.email)
})
