import { useState } from 'react'
import { matches,groups,relations } from './decisionEngine.js'
import { isManager,lower,allAuthors } from './opsModel.js'
import { PhotoReview } from './Operations.jsx'
import { isActiveRecord,todayISO } from './data.js'
import { Button,Modal,Field } from './ui.jsx'
import { col,ReportTable,num,money,time } from './ReportTable.jsx'
import { Choices,Selector,Text } from './OperationsPage.jsx'
import { sum,monthStart } from './analytics.js'

function Panel({title,children}) {return <section className="ia-panel op-form"><h3>{title}</h3>{children}</section>}
function Note({value='',onChange,label='Notes'}) {return <Field label={label}><textarea rows={3} value={value} onChange={e=>onChange(e.target.value)}/></Field>}
function Commit({ops,onClick,children='Save'}) {
  return <div className="op-actions"><Button variant="primary" icon="check" disabled={ops.busy} onClick={onClick}>{children}</Button>
    <small>{ops.isLive?'Separate operations store · original records unchanged':'Demo workspace only'}</small></div>
}
function Remove({row,ops,onDone}) {
  const [show,toggle]=useState(false)
  return <><Button variant="ghost" onClick={()=>toggle(true)}>Remove</Button>
    {show && <Modal open title="Remove this operations record?" description="This affects linked reports. Original orders, visits and stock remain unchanged." onClose={()=>toggle(false)}
      footer={<><Button onClick={()=>toggle(false)}>Cancel</Button><Button disabled={ops.busy} onClick={async()=>{if(await ops.save(row,true)){toggle(false);onDone?.()}}}>Remove record</Button></>}>{row.title||row.distributorId}</Modal>}</>
}
function Identity({ops,state,options,canEdit,canExport}) {
  const empty={kind:'identity',outletIds:[],title:''}
  const [draft,set]=useState(empty)
  const records=ops.entries.filter(r=>['identity','chain'].includes(r.kind))
  const known=relations(records)
  const candidates=matches(state.outlets.filter(o=>options.some(v=>v.id===String(o.id)) && !known.identities.has(String(o.id))))
  const change=k=>v=>set({...draft,[k]:v})
  const names=ids=>ids.map(id=>options.find(o=>o.id===id)?.name || id).join(' · ')
  function review(r) {set(r);document.scrollingElement?.scrollTo?.(0,0)}
  return <>
    {canEdit && <Panel title={draft.id?'Edit relationship':'Link accounts'}>
      <div className="op-grid"><Selector label="Relationship" value={draft.kind} disabled={!!draft.id} blank={null} options={[{id:'identity',name:'Same physical outlet'},{id:'chain',name:'Chain with separate branches'}]} onChange={change('kind')}/>
        <Text label="Canonical name" value={draft.title} onChange={change('title')}/></div>
      <p>{draft.kind==='identity'?'Verify address and contact before linking. Billing history and distributor assignments stay intact.':'Use a chain for Ajfan or Nature’s Basket. Assign a specific PO to the supplied branches on PO & order source.'}</p>
      <Choices label="Billing accounts" options={options} selected={draft.outletIds} onChange={change('outletIds')}/>
      <p>{names(draft.outletIds)}</p>
      <Commit ops={ops} onClick={async()=>{if(await ops.save(draft))set(empty)}}>Confirm link</Commit>
      {draft.id && <div><Button onClick={()=>set(empty)}>Cancel</Button><Remove row={draft} ops={ops} onDone={()=>set(empty)}/></div>}
    </Panel>}
    <ReportTable title="Potential duplicates" subtitle="Fuzzy matches are never merged automatically. Select the first account to review the pair." rows={candidates}
      columns={[col('First account',r=>names([String(r.a.id)])),col('Other account',r=>names([String(r.b.id)])),col('Reason','reason'),col('Distance m','meters',num)]}
      onRow={canEdit?r=>review({...empty,title:r.a.name,outletIds:[String(r.a.id),String(r.b.id)]}):null} canExport={canExport}/>
    <ReportTable title="Confirmed relationships" rows={records} columns={[col('Name','title'),col('Type','kind'),col('Accounts',r=>names(r.outletIds))]} onRow={canEdit?review:null} canExport={canExport}/>
  </>
}
function Partners({ops,distributors,options,canEdit,canExport}) {
  const today=todayISO()
  const [id,setId]=useState('')
  const [draft,set]=useState({kind:'return',date:today,from:monthStart(today),amount:'',boxes:'',note:'',outletIds:[]})
  const policy=groups(ops.entries,'policy').find(r=>r.distributorId===id)
  const change=k=>v=>set({...draft,[k]:v})
  const returns=groups(ops.entries,'return')
  const [selected,select]=useState(null)
  return <>
    <Panel title="Sales source">
      <Selector label="Distributor" value={id} onChange={v=>{setId(v);change('outletIds')([])}} options={distributors}/>
      {id && <p>{policy?.external?'Partner reports replace app bookings in Outlet Opportunities. Stores without buyer evidence are marked unknown.':'App orders are the primary sales source.'}</p>}
      {canEdit&&id && <Commit ops={ops} onClick={()=>ops.save({...policy,kind:'policy',distributorId:id,external:!policy?.external})}>{policy?.external?'Use field bookings':'Use partner reports'}</Commit>}
    </Panel>
    {canEdit&&policy?.external && <Panel title="Record partner sales report">
      <div className="op-grid">{[['from','From','date'],['date','Through','date'],['amount','Reported INR','number'],['boxes','Boxes','number']].map(([key,label,type])=>
        <Text key={key} label={label} type={type} value={draft[key]} onChange={change(key)}/>)}</div>
      <Note label="Report reference" value={draft.note} onChange={change('note')}/>
      <Choices label="Named buyers, if supplied" selected={draft.outletIds} options={options.filter(o=>o.distributorId===id)} onChange={change('outletIds')}/>
      <Commit ops={ops} onClick={async()=>{
        if(draft.amount===''||draft.boxes==='')return ops.notify('Enter amount and boxes.','warning')
        if(await ops.save({...draft,distributorId:id}))set({...draft,amount:'',boxes:'',note:'',outletIds:[]})
      }}>Record return</Commit>
    </Panel>}
    <ReportTable title="Partner reports" rows={returns} canExport={canExport} onRow={canEdit?select:null} columns={[col('Distributor','distributorId'),col('From','from'),col('To','date'),col('INR','amount',money),col('Boxes','boxes',num),col('Buyers',r=>r.outletIds.length,num),col('Reference','note')]}/>
    {selected && <Panel title={'Selected report · '+selected.date}><Remove row={selected} ops={ops} onDone={()=>select(null)}/></Panel>}
  </>
}
function Channels({report,ops,options,canEdit,canExport}) {
  const [draft,set]=useState(null)
  const [packet,prepare]=useState('')
  const chains=groups(ops.entries,'chain')
  const chain=chains.find(c=>c.id===draft?.chainId)
  const tags=report.rel.tags
  const rows=report.orders.map(o=>({...o,tag:tags.get(String(o.id))}))
  return <>
    {canExport && <Panel title="Prepare a distributor order sheet">
      <Selector label="Distributor" value={packet} onChange={prepare} options={report.partners}/>
      {packet && <ReportTable title="Order sheet" subtitle="Select columns and export the sheet for the distributor. Nothing is sent automatically."
        canExport rows={rows.filter(o=>String(o.distributorId)===packet).flatMap(o=>o.lines.map((l,i)=>({...l,id:o.id+' / '+(i+1),
          date:o.date,outlet:options.find(x=>x.id===String(o.outletId))?.name,source:o.tag?.channel,po:o.tag?.title,status:o.status})))}
        columns={[col('Order / line','id'),col('Date','date'),col('Outlet','outlet'),col('Status','status'),col('Item','productId'),col('Qty','qty',num),col('Rate INR','rate',money),col('Source','source'),col('PO','po')]}/>}
    </Panel>}
    <ReportTable title="Order source" subtitle="Select an order to confirm its source. Missing visits alone do not indicate a phone order." rows={rows}
      columns={[col('Order','id'),col('Date','date'),col('Source',o=>o.tag?.channel || 'Unclassified'),col('PO',o=>o.tag?.title),col('Branches',o=>o.tag?.outletIds.length),col('Person','actor'),col('INR','amount',money)]}
      canExport={canExport} onRow={canEdit?o=>o.tag?.limited?ops.notify('Only the author or admin can edit this assignment.','info'):set(o.tag || {kind:'channel',channel:'Phone',orderId:String(o.id),date:o.date,distributorId:o.distributorId,outletIds:[],title:''}):null}/>
    {draft && <Modal open title={'Classify '+draft.orderId} size="large" onClose={()=>set(null)} footer={<>
      <Button onClick={()=>set(null)}>Cancel</Button><Button variant="primary" disabled={ops.busy} onClick={async()=>{if(await ops.save(draft))set(null)}}>Save source</Button></>}>
      <div className="op-form">
        <Selector label="How was this order received?" options={['Phone','Field visit','Central PO','Other']} value={draft.channel} blank={null} onChange={channel=>set({...draft,channel,title:'',outletIds:[]})}/>
        {draft.channel==='Central PO' && <>
          <Selector label="Chain" options={chains.map(c=>({id:c.id,name:c.title}))} value={draft.chainId||''} onChange={chainId=>set({...draft,chainId,outletIds:[]})}/>
          <Text label="Unique PO reference" value={draft.title} onChange={title=>set({...draft,title})}/>
          <Choices label="Covered branches" options={options.filter(o=>chain?.outletIds.includes(o.id))} selected={draft.outletIds} onChange={outletIds=>set({...draft,outletIds})}/>
          <p>Confirm the branches supplied by this order. The amount is counted once. Missing chain? Ask an admin to set up the branches in Outlet matching.</p>
        </>}
      </div>
    </Modal>}
  </>
}

export function importCounts(result,products) {
  if (!Array.isArray(result)) throw Error('Could not read a stock table. Enter quantities manually.')
  const values={},unknown=[]
  for (const row of result) {
    const id=String(row.productId)
    if (!products.some(p=>String(p.id)===id) || result.filter(r=>String(r.productId)===id).length!==1 || !Number.isInteger(row.qty) || row.qty<0) unknown.push(row.label||id)
    else values[id]=String(row.qty)
  }
  return {values,unknown}
}
function Stock({ops,state,distributors,canEdit,canExport}) {
  const [id,select]=useState('')
  const [file,setFile]=useState(null)
  const [values,set]=useState({})
  const [note,notes]=useState('')
  const [ai,reviewed]=useState(false)
  const [search,searchFor]=useState('')
  const [preview,show]=useState(false)
  const [limit,setLimit]=useState(30)
  const products=state.products.filter(isActiveRecord)
  const list=products.filter(p=>lower(p.name+' '+p.id).includes(lower(search)))
  const lines=products.filter(p=>values[p.id]!=null&&values[p.id]!=='').map(p=>({productId:p.id,qty:Number(values[p.id])}))
  const label=id=>products.find(p=>p.id===id)?.name || id
  function reset() {set({});notes('');setFile(null);reviewed(false);searchFor('');show(false)}
  const records=groups(ops.entries,'stock').sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  return <>
    {canEdit && <Panel title="Count at distributor point">
      <div className="op-grid"><Selector label="Distributor" value={id} onChange={v=>{select(v);reset()}} options={distributors}/>
        <Field label="Optional paper count"><input key={id+records.length} type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files[0])}/></Field></div>
      {file && <PhotoReview mode="stock" file={file} products={products} onResult={rows=>{
        const {values:read,unknown}=importCounts(rows,products)
        set(old=>({...read,...old}));reviewed(true)
        return Object.keys(read).length+' items recognized. Existing edits kept. Check all quantities. '+(unknown.length?'Review manually: '+unknown.join(', '):'')
      }}/>}
      <Text label="Find an item" value={search} onChange={searchFor} placeholder="Product name or code"/>
      <div className="op-counts">{list.slice(0,limit).map(p=><label key={p.id}><span>{p.name}<small>{p.id} · {p.pack}</small></span>
        <input type="number" aria-label={p.name+' count'} min="0" step="1" value={values[p.id]??''} placeholder="Units" onChange={e=>set({...values,[p.id]:e.target.value})}/></label>)}</div>
      {limit<list.length && <Button onClick={()=>setLimit(limit+30)}>More products</Button>}
      <p>Blank means uncounted. Enter 0 to confirm no stock. The paper photo is not retained.</p>
      <Note value={note} onChange={notes}/>
      <Button variant="primary" disabled={!id||!lines.length} onClick={()=>show(true)}>Review {lines.length} {lines.length===1?'item':'items'} · {sum(lines,'qty')} {sum(lines,'qty')===1?'unit':'units'}</Button>
    </Panel>}
    {preview && <Modal open title="Confirm physical count" description={id} onClose={()=>show(false)}
      footer={<><Button onClick={()=>show(false)}>Edit</Button><Button variant="primary" disabled={ops.busy} onClick={async()=>{
        if(await ops.save({kind:'stock',distributorId:id,lines,note,source:ai?'AI reviewed':'Manual'}))reset()
      }}>Save count</Button></>}>{lines.map(l=><div className="op-row" key={l.productId}>{label(l.productId)}<b>{l.qty}</b></div>)}</Modal>}
    <ReportTable title="Count history" rows={records.flatMap(r=>r.lines.map(l=>({...r,...l,id:r.id+l.productId})))}
      columns={[col('Date','date'),col('Time IST',r=>time(r.updatedAt)),col('Distributor','distributorId'),col('Recorder','owner'),col('Product',r=>label(r.productId)),col('Units','qty',num),col('Source','source'),col('Notes','note')]} canExport={canExport}/>
  </>
}
function Tasks({ops,user,people,canEdit,canExport}) {
  const today=todayISO(), initial={kind:'task',date:today,until:today,assignee:'',title:'',note:''}
  const [draft,set]=useState(initial)
  const tasks=groups(ops.entries,'task'),done=groups(ops.entries,'completion')
  const assigned=tasks.filter(t=>(!t.assignee || t.assignee===lower(user.email))&&t.date<=today&&t.until>=today)
  const checked=t=>done.some(r=>r.date===today&&r.taskId===t.id&&r.owner===lower(user.email))
  return <>
    <Panel title={'Today · '+assigned.filter(checked).length+' / '+assigned.length+' complete'}>
      {!assigned.length&&<p>No tasks assigned for today.</p>}
      {assigned.map(t=><div className="op-row" key={t.id}><span>{t.title}<small>{t.note}</small></span>
        <Button icon="check" disabled={!canEdit || checked(t) || ops.busy} onClick={()=>ops.save({kind:'completion',taskId:t.id})}>{checked(t)?'Completed':'Mark complete'}</Button></div>)}
    </Panel>
    {isManager(user)&&canEdit && <Panel title="Design a daily task">
      <div className="op-grid"><Text label="Task" value={draft.title} onChange={title=>set({...draft,title})}/>
        <Selector label="Assign to" value={draft.assignee} onChange={assignee=>set({...draft,assignee})} blank="Everyone" options={people.map(p=>({id:p.email,name:p.name}))}/>
        <Text type="date" label="From" value={draft.date} onChange={date=>set({...draft,date})}/>
        <Text type="date" label="Through" value={draft.until} onChange={until=>set({...draft,until})}/></div>
      <Note label="Instructions" value={draft.note} onChange={note=>set({...draft,note})}/>
      <Commit ops={ops} onClick={async()=>{if(await ops.save(draft))set(initial)}}>Assign every day</Commit>
      {tasks.map(t=><div className="op-row" key={t.id}><span>{t.title} · {t.assignee||'Everyone'}<small>{t.date} – {t.until}</small></span><Remove row={t} ops={ops}/></div>)}
    </Panel>}
    <ReportTable title="Task history" rows={done} columns={[col('Task','title'),col('Person','owner'),col('Date','date'),col('Time IST',r=>time(r.updatedAt))]} canExport={canExport}/>
  </>
}
function Corrections({ops,user,distributors,canEdit,canExport}) {
  const [draft,set]=useState({kind:'correction',date:todayISO(),distributorId:'',note:'',evidence:''})
  const [selected,select]=useState(null)
  const [reason,setReason]=useState('')
  const rows=groups(ops.entries,'correction').sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))
  const related=selected && ops.entries.filter(r=>r.owner===selected.owner && r.date===selected.date && ['stock','completion'].includes(r.kind))
  return <>
    {canEdit && <Panel title="Request attendance credit">
      <div className="op-grid">
        <Text label="Duty date" type="date" max={todayISO()} value={draft.date} onChange={date=>set({...draft,date})}/>
        <Selector label="Distributor centre" value={draft.distributorId} onChange={distributorId=>set({...draft,distributorId})} options={distributors}/>
        <Text label="Evidence reference" value={draft.evidence} onChange={evidence=>set({...draft,evidence})} placeholder="Supervisor, stock sheet or log"/>
      </div><Note label="Explain the work completed and missing check-in" value={draft.note} onChange={note=>set({...draft,note})}/>
      <Commit ops={ops} onClick={async()=>{if(await ops.save(draft))set({...draft,note:'',evidence:''})}}>Request review</Commit>
    </Panel>}
    <ReportTable title={allAuthors(user)?'Attendance requests':'My requests'} subtitle="Approval credits the day on the scorecard. It never creates a check-in or changes the payroll record."
      columns={[col('Date','date'),col('Person','owner'),col('Centre','distributorId'),col('Status','status'),col('Reason','note'),col('Evidence','evidence'),col('Reviewer','reviewer'),col('Decision','decision')]}
      rows={rows} canExport={canExport} onRow={isManager(user)&&canEdit?r=>{select(r);setReason('')}:null}/>
    {selected && <Modal open title={'Duty review · '+selected.date} description={selected.owner} onClose={()=>select(null)}>
      <div className="op-form"><b>{selected.distributorId}</b><p>{selected.note}</p><p>{selected.evidence}</p>
        <b>Same-day evidence</b>
        {related.map(r=><p key={r.id}>{r.kind==='stock'?r.distributorId+' · '+sum(r.lines,'qty')+' units':r.title} · {time(r.updatedAt)}</p>)}
        {!related.length && <p>No stock or task record. Review supporting evidence manually.</p>}
        {selected.status==='Pending'&&selected.owner!==lower(user.email)?<>
          <Note label="Review reason" value={reason} onChange={setReason}/>
          <div className="op-actions">{['Approved','Rejected'].map(status=><Button key={status} variant={status==='Approved'?'primary':'soft'} disabled={!reason.trim()||ops.busy} onClick={async()=>{
            if(await ops.save({...selected,status,note:reason}))select(null)
          }}>{status==='Approved'?'Approve':'Reject'}</Button>)}</div></>:<p>{selected.decision||'A different administrator must decide this request.'}</p>}
      </div>
    </Modal>}
  </>
}
export default function FieldWork(props) {
  const directory=new Map(props.distributors.map(d=>[String(d.id),d.name]))
  const options=(props.source||props.state).outlets.filter(o=>isActiveRecord(o)&&directory.has(String(o.distributorId))).map(o=>({
    id:String(o.id),distributorId:String(o.distributorId),name:o.name+' · '+directory.get(String(o.distributorId))+' · '+o.id
  }))
  const View={identities:Identity,partners:Partners,stock_take:Stock,channels:Channels,tasks:Tasks,corrections:Corrections}[props.page]
  return <View {...props} options={options}/>
}
