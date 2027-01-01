import { lazy, useEffect, useRef, useState } from 'react'
import { useOperations } from './Operations.jsx'
import { OPS_MODULES,allAuthors, isReader } from './opsModel.js'
import { allowedDistributors,dateRange,monthStart,prepareRecords,STATUSES } from './analytics.js'
import { loadReportData } from './reportData.js'
import { todayISO,isActiveRecord } from './data.js'
import { decisions } from './decisionEngine.js'
import { Button,Field } from './ui.jsx'
import { col,ReportTable,span } from './ReportTable.jsx'
import './analytics.css'

const Analysis=lazy(()=>import('./DecisionPages.jsx'))
const FieldWork=lazy(()=>import('./FieldWork.jsx'))
const AdminTools=lazy(()=>import('./AdminTools.jsx'))
const readPages=['decisions','territories','performance','explorer','assistant','channels','console']
const descriptions={
  decisions:'Find physical outlets that need a visit or a follow-up. Review billing separately from branch coverage.',
  territories:'Explore GPS clusters and gaps in the selected territory.',
  performance:'Review activity and progress for a person. Missing evidence stays unscored.',
  explorer:'Choose a dataset, hide columns and export the matching rows.',
  assistant:'Ask a read-only question about a filtered sales report.',
  channels:'Classify phone orders and link one central purchase order to the branches it covers.',
  tasks:'Complete the tasks assigned to you today.',
  corrections:'Submit distributor duty or missing attendance for independent review.',
  stock_take:'Count boxes and loose pieces, check pending orders and record completed receipts or warehouse transfers.',
  identities:'Link billing accounts for one physical outlet. Keep individual chain branches separate.',
  partners:'Separate distributor-managed sales from field bookings.',
  campaigns:'Build scheduled reports with date-based SQL and a message template.',
  console:'Query report data and edit a separate working copy. Production tables stay read-only.'
}
export function Choices({label,options,selected,onChange}) {
  const [text,setText]=useState('')
  const [limit,setLimit]=useState(35)
  const list=options.filter(o=>o.name.toLowerCase().includes(text.toLowerCase()))
  return <fieldset className="op-choices"><legend>{label} · {selected.length} selected</legend>
    <input placeholder="Search outlets or distributors" value={text} onChange={e=>{setText(e.target.value);setLimit(35)}} />
    <div>{list.slice(0,limit).map(o=><label key={o.id}><input type="checkbox" checked={selected.includes(String(o.id))} onChange={e=>onChange(e.target.checked?[...selected,String(o.id)]:selected.filter(x=>x!==String(o.id)))} />{o.name}</label>)}
      {list.length>limit && <Button onClick={()=>setLimit(limit+35)}>Show more</Button>}</div>
  </fieldset>
}
export function Selector({label,value,onChange,options,blank='Choose…',disabled=false}) {
  return <Field label={label}><select value={value} disabled={disabled} onChange={e=>onChange(e.target.value)}>
    {blank!==null && <option value="">{blank}</option>}
    {options.map(o=>typeof o==='string'?<option key={o}>{o}</option>:<option value={o.id} key={o.id}>{o.name}</option>)}
  </select></Field>
}
export function StatStrip({cards}) {
  return <div className="ia-kpis">{cards.map(([label,value,note])=><div key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
}
export const Text=({label,value,onChange,type='text',...props})=><Field label={label}><input type={type} value={value} onChange={e=>onChange(e.target.value)} {...props}/></Field>
export default function OperationsPage({state,page,client,canEdit,onNavigate,stockSelection}) {
  const ops=useOperations()
  const {user,entries,isLive}=ops
  const today=todayISO()
  const [draft,setDraft]=useState({fromDate:monthStart(today),toDate:today,distributorId:'',city:'',email:'',status:''})
  const [applied,setApplied]=useState(null)
  const [source,setSource]=useState(null)
  const [pending,setPending]=useState(false)
  const [error,setError]=useState('')
  const request=useRef(null)
  useEffect(()=>()=>request.current?.abort(),[])
  const meta=OPS_MODULES.find(m=>m.id===page)
  const needsReport=readPages.includes(page)
  const distributors=allowedDistributors(state,user)
  const people=state.users.filter(u=>isActiveRecord(u,{allowUntracked:true}) && (allAuthors(user)||u.id===user.id))
  const matches=distributors.filter(d=>!draft.city || d.city===draft.city)
  const disabled=ops.loading || !!ops.error
  const canExport=ops.accessFor(page).export===true
  const patch=key=>v=>setDraft(d=>({...d,[key]:v}))
  async function load() {
    if(pending)return
    if (!draft.fromDate || !draft.toDate || draft.fromDate>draft.toDate || draft.toDate>today) return setError('Choose valid past or current dates.')
    const range=dateRange(draft,today)
    request.current?.abort()
    const controller=new AbortController()
    request.current=controller
    setPending(true);setError('')
    try {
      const selection={...draft,locations:page==='territories',photos:page==='performance',buyerEvidence:['decisions','territories','explorer','assistant'].includes(page),attendance:['explorer','performance','console'].includes(page)}
      const result=isLive?await loadReportData(client,user,range,'analysis',controller.signal,null,selection):{}
      if(controller.signal.aborted)return
      setSource(prepareRecords({...state,...result}))
      setApplied({...draft})
    } catch(e){ if(!controller.signal.aborted)setError(e.message) }
    finally{if(!controller.signal.aborted)setPending(false)}
  }
  const report=source && decisions(source,user,entries,dateRange(applied,today),applied)
  const props={state,source,report,ops,user,people,distributors,canEdit:canEdit&&!disabled,canExport,page,onNavigate,stockSelection}
  return <div className="insights ops">
    <header className="ia-heading"><div><div className="ia-kicker">{meta?.group || 'Administration'} · {isLive?'Connected':'Demo'}</div>
      <h1>{meta?.label || 'Access directory'}</h1><p>{descriptions[page]}</p></div>
      {isReader(user) && <b>View & export only</b>}
      {isLive && <Button icon="refresh" disabled={ops.loading} onClick={ops.refresh}>Sync operations</Button>}
    </header>
    {ops.error && <p className="op-alert" role="alert">{ops.error} · Operations unavailable. Retry sync.</p>}
    {ops.loading && <p role="status">Loading operations…</p>}
    {needsReport && <section className="ia-panel op-filter">
      <div className="op-grid">
        <Text label="From" type="date" max={today} value={draft.fromDate} onChange={patch('fromDate')}/>
        <Text label="To" type="date" max={today} value={draft.toDate} onChange={patch('toDate')}/>
        <Selector label="City" blank="All cities" options={[...new Set(distributors.map(d=>d.city).filter(Boolean))].sort()} value={draft.city} onChange={v=>setDraft({...draft,city:v,distributorId:''})}/>
        <Selector label="Distributor" blank="All assigned" options={matches} value={draft.distributorId} onChange={patch('distributorId')}/>
        {allAuthors(user) && <Selector label="Salesperson" options={people.map(u=>({id:u.email,name:u.name+' · '+u.email}))} blank="All people" value={draft.email} onChange={patch('email')}/>}
        <Selector label="Order status" options={STATUSES} blank="All except cancelled" value={draft.status} onChange={patch('status')}/>
      </div>
      <div className="op-actions"><Button variant="primary" icon="filter" onClick={load} disabled={pending || disabled}>{pending?'Loading…':'Apply & load'}</Button>
        <small>{report?span(report.range)+' · IST'+(JSON.stringify(draft)!==JSON.stringify(applied)?' · Apply to update the results':''):'Select a period and territory, then load the report.'}</small></div>
      {error && <p role="alert" className="op-alert">{error}</p>}
    </section>}
    {!disabled && (!needsReport || report) && <div className="ia-content" key={JSON.stringify(applied)}>
      {page==='report_manager'?<ReportTable title="Account access" canExport rows={state.users} columns={[col('Name','name'),col('Email','email'),col('Role','roleId'),col('Status','status'),col('Assigned distributors',r=>r.distributors.join(', '))]} />:
       ['campaigns','console','assistant'].includes(page)?<AdminTools {...props}/>:
       ['decisions','territories','performance','explorer'].includes(page)?<Analysis {...props}/>:
       <FieldWork {...props}/>}
    </div>}
  </div>
}
