import { useState } from 'react'
import { groups } from './decisionEngine.js'
import { isManager } from './opsModel.js'
import { todayISO } from './data.js'
import { Button,Field,Modal } from './ui.jsx'
import { col,ReportTable,money,span } from './ReportTable.jsx'
import { Selector,Text } from './OperationsPage.jsx'

function Result({rows,canExport,title,empty='No rows returned.'}) {
  if (!rows?.length) return <section className="ia-panel"><h3>{title}</h3><p>{empty}</p></section>
  const keys=[...new Set(rows.flatMap(r=>Object.keys(r)))]
  return <ReportTable key={keys.join('|')} title={title} rows={rows} columns={keys.map(k=>col(k,r=>typeof r[k]==='object'?JSON.stringify(r[k]):r[k]))} canExport={canExport}/>
}
function Editor({label,value,onChange,rows=5,disabled=false}) {
  return <Field label={label}><textarea disabled={disabled} spellCheck="false" className="op-code" value={value} rows={rows} onChange={e=>onChange(e.target.value)}/></Field>
}
function Console({ops,user,report,canExport,canEdit}) {
  const saved=groups(ops.entries,'console')[0]
  const writable=isManager(user)&&canEdit
  const [copy,useCopy]=useState(false)
  const [language,lang]=useState('sql')
  const [query,edit]=useState('SELECT distributorId, COUNT(*) AS orders, SUM(amount) AS booked FROM orders GROUP BY distributorId ORDER BY booked DESC')
  const [result,setResult]=useState(null),[error,fail]=useState(''),[busy,wait]=useState(false),[confirm,show]=useState(false)
  const tables=copy?saved?.tables||{}:{
    orders:report.orders.map(({id,date,distributorId,outletId,amount,status,actor,boxes})=>({id,date,distributorId,outletId,amount,status,actor,boxes})),
    visits:report.visits.map(({id,date,distributorId,outletId,type,actor})=>({id,date,distributorId,outletId,type,actor})),
    outlets:report.rows.map(({id,name,city,chain,action,calls,amount})=>({id,name,city,chain,action,calls,amount})),
    distributors:report.partners.map(({id,name,city,amount,orders,boxes})=>({id,name,city,amount,orders,boxes}))
  }
  async function run(){
    wait(true);fail('');setResult(null)
    try{setResult(await ops.query(tables,query,language,!writable))}
    catch(e){fail(e.message)}finally{wait(false)}
  }
  return <>
    <section className="ia-panel op-form"><header><h3>Report console</h3><span>{writable?'Isolated editing':'Read only'}</span></header>
      <p>{writable
        ? 'SQL supports SELECT, CREATE, INSERT, UPDATE and DELETE on an in-memory snapshot. JS supports restricted expressions over db.table using filter, map, slice, insert, update and delete. Changes can only replace the shared console copy. No command is forwarded to the main database.'
        : 'Use SQL SELECT or read-only JavaScript expressions such as filter, map and slice. You can view and export results. Editing and saving are disabled.'}</p>
      <div className="op-grid">
        <Selector label="Data source" value={copy?'copy':'report'} onChange={v=>{useCopy(v==='copy');setResult(null)}}
          blank={null} options={[{id:'report',name:'Filtered report'},...(saved?[{id:'copy',name:'Saved copy'}]:[])]}/>
        <Selector label="Language" blank={null} value={language} onChange={v=>{lang(v);edit(v==='sql'?'SELECT * FROM orders LIMIT 100':'db.orders.filter(r => r.amount > 1000)');setResult(null)}} options={['sql','js']}/>
      </div>
      <details><summary>Available fields and examples</summary>
        {Object.entries(tables).map(([name,rows])=><p key={name}><b>{name}</b> · {rows.length} rows · {Object.keys(rows[0]||{}).join(', ')}</p>)}
        <pre>{writable
          ? (language==='sql'?"UPDATE orders SET status='Reviewed' WHERE id='example'":"db.orders.update(r => r.id === 'example', r => ({status:'Reviewed'}))")
          : (language==='sql'?'SELECT * FROM orders LIMIT 10':'db.orders.slice(0, 10)')}</pre>
      </details>
      <Editor label="Query" value={query} onChange={v=>{edit(v);setResult(null)}}/>
      <div className="op-actions"><Button variant="primary" disabled={busy} onClick={run}>{busy?'Running…':'Run snapshot query'}</Button>
        {result?.changes && writable && <Button onClick={()=>show(true)}>Review & save copy</Button>}</div>
      {error && <p role="alert">{error}</p>}
      {result?.changes && <p>Unsaved changes · {Object.entries(result.changes).map(([t,r])=>t+' '+r.length).join(' · ')}</p>}
    </section>
    {result && <Result title="Query result" rows={result.rows} canExport={canExport}/>}
    {confirm && <Modal open title="Replace the saved console copy?" description="This replaces the previous shared snapshot. Active app records and production are unchanged." onClose={()=>show(false)}
      footer={<><Button onClick={()=>show(false)}>Cancel</Button><Button variant="primary" disabled={ops.busy} onClick={async()=>{
        if(await ops.save({...saved,kind:'console',tables:result.changes})) {useCopy(true);show(false);setResult(null)}
      }}>Save copy</Button></>}>
      <pre>{query}</pre>{[...new Set([...Object.keys(tables),...Object.keys(result.changes)])].map(k=><p key={k}>{k} · {tables[k]?.length??'New'} → {result.changes[k]?.length??'Removed'}</p>)}
    </Modal>}
    <Result title="Operations audit" rows={ops.audit} empty="No audit entries yet." canExport={canExport}/>
  </>
}
function Campaigns({ops,canEdit,user,canExport}) {
  const today=todayISO()
  const empty={kind:'campaign',title:'Daily counts',date:today,time:'18:30',repeat:'Daily',enabled:false,channel:'Email',recipient:'',template:'',
    sql:'SELECT COUNT(*) AS reports FROM stock WHERE date = :today',message:'Stock update for {{date}} · Counts recorded — {{reports}}.'}
  const [job,set]=useState(empty),[result,preview]=useState(null),[error,fail]=useState('')
  const change=k=>v=>{preview(null);set({...job,[k]:v})}
  const saved=groups(ops.entries,'console')[0]?.tables || {}
  const snapshot=Object.fromEntries(['stock','completion','correction','task','return'].map(k=>[k==='return'?'returns':k,groups(ops.entries,k)]))
  for(const [name,rows] of Object.entries(saved)) snapshot['saved_'+name]=rows
  const ready=ops.isLive && ops.config.sending && ops.config[job.channel.toLowerCase()]
  async function test() {
    fail('')
    try {
      const {rows}=await ops.query(snapshot,job.sql.replaceAll(':today',"'"+today+"'"))
      preview({rows,text:job.message.replace(/\{\{(\w+)\}\}/g,(_,k)=>k==='date'?today:k==='count'?String(rows.length):String(rows[0]?.[k]??''))})
    } catch(e){fail(e.message)}
  }
  const campaigns=groups(ops.entries,'campaign')
  return <>
    <section className="ia-panel op-form">
      <header><h3>Delivery settings</h3><b>{ready?'Delivery available':'Preview only'}</b></header>
      <p>SMTP · {ops.config.email?'Configured':'Offline'}　 WhatsApp · {ops.config.whatsapp?'Configured':'Offline'}　 Scheduler · {ops.config.sending?'Enabled':'Disabled'}</p>
      <p>Use stock, correction, completion, task or returns in a read-only query. Saved console tables such as saved_orders are static snapshots. Bind :today to the run date in India. A result with no rows skips delivery. A template may use {'{{date}}'}, {'{{count}}'} and aliases from the first row.</p>
      {canEdit && isManager(user) && <>
        <div className="op-grid">
          <Text label="Name / subject" value={job.title} onChange={change('title')}/>
          <Selector label="Channel" value={job.channel} options={['Email','WhatsApp']} blank={null} onChange={channel=>{set({...job,channel,recipient:'',enabled:false});preview(null)}}/>
          <Text key={job.channel} label={job.channel==='Email'?'Recipient email':'International number, digits only'} value={job.recipient} onChange={change('recipient')}/>
          {job.channel==='WhatsApp'&&<Text label="Approved template with one body parameter" value={job.template} onChange={change('template')}/>}
          <Text type="date" label="First run" value={job.date} onChange={change('date')}/>
          <Text type="time" label="Time IST" value={job.time} onChange={change('time')}/>
          <Selector label="Repeat" value={job.repeat} options={['Daily','Weekly','Once']} blank={null} onChange={change('repeat')}/>
        </div>
        <Editor label="SQL filter" value={job.sql} onChange={change('sql')} rows={3}/>
        <Editor label="Message" value={job.message} onChange={change('message')} rows={3}/>
        <label><input type="checkbox" disabled={!ready} checked={job.enabled && ready} onChange={e=>change('enabled')(e.target.checked)}/> Enable scheduled delivery to this recipient</label>
        <div className="op-actions"><Button onClick={test}>Preview without sending</Button><Button variant="primary" disabled={ops.busy || (!result && job.enabled && ready)} onClick={async()=>{
          if(await ops.save({...job,enabled:ready&&job.enabled})){set(empty);preview(null)}
        }}>{ready&&job.enabled?'Save enabled schedule':'Save paused schedule'}</Button>
          {job.id && <Button onClick={()=>{set(empty);preview(null)}}>New schedule</Button>}</div>
      </>}
      {error && <p role="alert">{error}</p>}
      {result && <p className="op-answer">{result.rows.length?result.text:'No matching rows. Delivery skipped.'}</p>}
    </section>
    <ReportTable title="Schedules" rows={campaigns} columns={[col('Name','title'),col('Channel','channel'),col('Recipient','recipient'),col('Start','date'),col('IST','time'),col('Repeat','repeat'),col('State',r=>r.enabled?'Enabled':'Paused')]}
      canExport={canExport} onRow={canEdit?r=>{set(r);preview(null);document.scrollingElement?.scrollTo?.(0,0)}:null}/>
    <Result title="Delivery history" canExport={canExport} rows={ops.deliveries} empty="No delivery attempts yet."/>
  </>
}
function Assistant({report,ops}) {
  const [provider,set]=useState('local'),[question,ask]=useState(''),[answer,reply]=useState(''),[busy,wait]=useState(false)
  const followUps=report.rows.filter(r=>r.action==='Follow up').sort((a,b)=>b.calls-a.calls)
  const toVisit=report.rows.filter(r=>r.action==='Plan visit')
  const queue=[...followUps,...toVisit]
  const totals={period:span(report.range),booked:report.amount,orders:report.orders.length,visits:report.visits.length,
    missedBuyers:queue.length,followUps:followUps.length,plannedVisits:toVisit.length,stores:report.rows.length}
  const facts={totals,territories:report.partners.map(p=>({name:p.name,city:p.city,sales:p.amount,orders:p.orders})),
    priority:queue.slice(0,20).map(r=>({name:r.name,visits:r.calls,beat:r.beat,action:r.action}))}
  function localAnswer() {
    if (/follow|action/i.test(question)) {
      if (!followUps.length) return 'No visited non-buyers need follow-up in this selection.'
      const names=followUps.slice(0,5).map(r=>r.name+' ('+r.calls+(r.calls===1?' visit)':' visits)'))
      return 'Follow up with '+followUps.length+(followUps.length===1?' visited non-buyer.':' visited non-buyers.')+' Start with '+names.join(', ')+'.'
    }
    if (/visit|buyer/i.test(question)) {
      if (!toVisit.length) return 'No unvisited non-buyers in this selection.'
      return 'Plan visits to '+toVisit.length+(toVisit.length===1?' unvisited non-buyer.':' unvisited non-buyers.')+' Start with '+toVisit.slice(0,5).map(r=>r.name).join(', ')+'.'
    }
    return [money(totals.booked)+' in included sales', totals.orders+(totals.orders===1?' app order':' app orders'),
      totals.visits+(totals.visits===1?' visit':' visits'), followUps.length+' to follow up', toVisit.length+' to visit'].join(' · ')
  }
  function changeQuestion(value) { ask(value);reply('') }
  async function submit() {
    wait(true)
    try {
      if(provider==='local') reply(localAnswer())
      else reply((await ops.call({action:'ai',mode:'chat',provider,question,data:facts})).answer)
    }catch(e){reply(e.message)}finally{wait(false)}
  }
  return <section className="ia-panel op-form">
    <h3>Ask about {span(report.range)}</h3>
    <Selector label="Model" value={provider} disabled={busy} onChange={v=>{set(v);reply('')}} blank={null} options={[{id:'local',name:'Local summary · fixed questions'}, {id:'gpt',name:'GPT'}, {id:'gemini',name:'Gemini'}]}/>
    <div className="op-chips">{['Summarize sales','Which non-buyers need a visit?','What should I follow up first?'].map(q=><button key={q} disabled={busy} onClick={()=>changeQuestion(q)}>{q}</button>)}</div>
    <Editor label="Question" rows={3} value={question} onChange={changeQuestion} disabled={busy}/>
    {provider!=='local' && <details><summary>Review data sent to {provider} · {ops.config[provider]?'Connected':'Server configuration required'}</summary><pre>{JSON.stringify(facts,null,2)}</pre></details>}
    <Button variant="primary" icon="spark" disabled={busy||!question.trim()||(provider!=='local'&&!ops.config[provider])} onClick={submit}>{busy?'Working…':provider==='local'?'Show summary':'Send report and question'}</Button>
    {answer && <div className="op-answer" role="status">{answer}</div>}
  </section>
}
export default function AdminTools(props) {
  const View={assistant:Assistant,campaigns:Campaigns,console:Console}[props.page]
  return <View {...props}/>
}
