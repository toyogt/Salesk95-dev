import { useMemo, useState } from 'react'
import { clusterRows, groups, scores } from './decisionEngine.js'
import { allAuthors, isManager,lower } from './opsModel.js'
import { sum } from './analytics.js'
import { col, Ledger, money,num,percent,ReportTable,time } from './ReportTable.jsx'
import { Button, Modal } from './ui.jsx'
import { Selector, StatStrip,Text } from './OperationsPage.jsx'

export const outletColumns=[
  col('Physical store','name'),col('Next action','action'),col('City','city'),col('Distributor accounts','partners'),col('Chain','chain'),
  col('Beat','beat'),col('Visits','calls',num),col('Orders','count',num),col('Billed INR','amount',money),
  col('Last visit','lastVisit'),col('Last order','lastOrder'),col('Phone orders','phone',num),col('Central POs','central',num)
]
const partnersColumns=[col('Distributor','name'),col('City','city'),col('Source',r=>r.external?'Partner return':'App bookings'),
  col('App orders','orders',num),col('App INR','booked',money),col('Returns','reported',num),col('Included INR','amount',money),col('Boxes','boxes',num)]
function Opportunity({report,canExport}) {
  const [filter,setFilter]=useState('All stores')
  const [selected,select]=useState(null)
  const {rows,partners}=report
  const actions=['All stores','Follow up','Plan visit','Phone buyer','Central PO','Visit + order','Order only','Partner managed','Partner reported']
  const list=rows.filter(r=>filter===actions[0] || r.action===filter).sort((a,b)=>b.calls-a.calls)
  const partial=partners.filter(p=>p.amount==null).length
  return <>
    <StatStrip cards={[
      ['Included sales',money(report.amount),partial?partial+' partners without a return':'One source per distributor'],
      ['Unique stores',num(rows.length),report.accounts.length+' billing accounts'],
      ['Buying stores',num(rows.filter(r=>r.buyer).length),'Includes named PO branches'],
      ['Visited, no order',num(rows.filter(r=>r.action==='Follow up').length),'Prioritize follow-up']
    ]}/>
    <section className="ia-panel"><h3>Where to focus</h3><p>One physical store can have several billing accounts. Orders stay with the billed account. PO coverage does not duplicate sales. Only explicitly tagged calls count as phone orders.</p>
      <div className="op-chips">{actions.map(a=><button key={a} aria-pressed={filter===a} onClick={()=>setFilter(a)}>{a} · {a===actions[0]?rows.length:rows.filter(r=>r.action===a).length}</button>)}</div>
    </section>
    <ReportTable key={filter} title={filter} subtitle="Select a physical store for its order and visit history." rows={list} columns={outletColumns} onRow={select} canExport={canExport}/>
    <ReportTable title="Sales by source" subtitle="Only returns fully inside the selected dates contribute. Partner totals are unavailable with a person or order-status filter. A dash indicates missing data." rows={partners} columns={partnersColumns} canExport={canExport}/>
    {selected && <Modal open size="large" title={selected.name} description={selected.aliases.join(' · ')} onClose={()=>select(null)}>
      <ReportTable title="Related orders" rows={report.orders.filter(o=>report.rel.key(o.outletId)===selected.id || report.rel.covered(o).some(id=>report.rel.key(id)===selected.id))}
        columns={[col('Order','id'),col('Date','date'),col('Source',o=>report.rel.tags.get(String(o.id))?.channel||'Unclassified'),col('Full order INR','amount',money)]} canExport={canExport}/>
      <ReportTable title="Visits" rows={report.visits.filter(v=>report.rel.key(v.outletId)===selected.id)} columns={[col('Date','date'),col('Person','actor'),col('Notes','notes')]} canExport={canExport}/>
    </Modal>}
  </>
}

function Territory({report,canExport}) {
  const [radius,setRadius]=useState(2)
  const [metric,setMetric]=useState('missed')
  const [active,setActive]=useState('')
  const [zoom,setZoom]=useState(1)
  const [offset,pan]=useState([0,0])
  const clusters=useMemo(()=>clusterRows(report.rows,radius),[report.rows,radius])
  const selected=clusters.find(c=>c.id===active)
  const located=report.rows.filter(r=>r.point)
  const points=located.map(r=>r.point)
  const center=selected?.center || (points.length ? [0,1].map(i=>points.reduce((s,p)=>s+p[i],0)/points.length) : [0,0])
  const scaleX=111.32*Math.cos(center[0]*Math.PI/180)
  const positions=points.map(([lat,lng])=>[(lng-center[1])*scaleX,(center[0]-lat)*111.32])
  const scale=zoom*Math.min(350/Math.max(.25,...positions.map(p=>Math.abs(p[0]))),165/Math.max(.25,...positions.map(p=>Math.abs(p[1]))))
  const project=([lat,lng])=>[400+offset[0]+(lng-center[1])*scaleX*scale,205+offset[1]+(center[0]-lat)*111.32*scale]
  const max=Math.max(1,...clusters.map(c=>c[metric]))
  function choose(id) {
    setActive(id);pan([0,0]);setZoom(id?Math.max(1,Math.min(10000,140/(scale/zoom*radius))):1)
  }
  const columns=[...outletColumns,col('Latitude',r=>r.point?.[0]),col('Longitude',r=>r.point?.[1]),col('GPS source',r=>r.gpsDate?'Visit '+r.gpsDate:r.point?'Outlet':'Missing')]
  return <>
    <section className="ia-panel">
      <header><div><h3>Geographic concentration</h3><p>{located.length} mapped stores · {report.rows.length-located.length} without coordinates · {clusters.length} clusters</p></div>
        <div className="op-actions">
          <select aria-label="Heat metric" value={metric} onChange={e=>setMetric(e.target.value)}><option value="missed">Non-buyers</option><option value="calls">Visits</option><option value="buyers">Buyers</option><option value="amount">Billed sales</option></select>
          <select aria-label="Cluster radius" value={radius} onChange={e=>{setRadius(+e.target.value);choose('')}}>{[.25,.5,1,2,5,10,25].map(k=><option key={k} value={k}>{k} km</option>)}</select>
        </div>
      </header>
      {located.length ? <>
        <div className="geo-canvas">
          <svg viewBox="0 0 800 410" aria-label="GPS heatmap. North is up. Select numbered clusters below to inspect stores.">
            <defs><pattern id="geoGrid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M0 40V0H40" stroke="#c7e0d9" fill="none"/></pattern>
            <radialGradient id="geoHeat"><stop stopColor="#e64023" stopOpacity=".85"/><stop offset=".42" stopColor="#ffac32" stopOpacity=".62"/><stop offset="1" stopColor="#ffe7a3" stopOpacity="0"/></radialGradient></defs>
            <rect width="800" height="410" fill="url(#geoGrid)"/>
            {clusters.map(c=>{
              const [x,y]=project(c.center)
              return <circle key={c.id} cx={x} cy={y} r={18+60*Math.sqrt(c[metric]/max)} fill="url(#geoHeat)" opacity={c[metric]/max*.8+.2}/>
            })}
            {located.map(r=>{const [x,y]=project(r.point);return <circle key={r.id} cx={x} cy={y} r="4" stroke="white" fill={r.buyer?'#10745e':'#b85924'}><title>{r.name} · {r.action}</title></circle>})}
            {clusters.map(c=>{const [x,y]=project(c.center);return <g key={c.id} onClick={()=>choose(c.id)} transform={'translate('+x+','+y+')'} style={{cursor:'pointer'}}>
              <title>{c.name} · {c.rows.length} stores</title><circle r={active===c.id?16:12} fill={active===c.id?'#177e6a':'#173b34'}/><text y="4" textAnchor="middle" fill="white" fontSize="12">{c.id}</text>
            </g>})}
            <text x="775" y="28" fontWeight="bold">↑ N</text>
            <path d="M18 390v6h100v-6" fill="none" stroke="#173b34" strokeWidth="2"/><text x="18" y="385" fontSize="13">{(100/scale).toPrecision(2)} km</text>
          </svg>
        </div>
        <div className="op-actions">{[['+',()=>setZoom(z=>z*1.5)],['−',()=>setZoom(z=>Math.max(.5,z/1.5))],['←',()=>pan([offset[0]+80,offset[1]])],['→',()=>pan([offset[0]-80,offset[1]])],['↑',()=>pan([offset[0],offset[1]+60])],['↓',()=>pan([offset[0],offset[1]-60])],['Fit all',()=>choose('')]].map(([name,fn])=><Button key={name} onClick={fn}>{name}</Button>)}</div>
        <p>Green dots are buyers. Orange dots show other stores. Heat intensity scales to the highest cluster value. Each store joins its nearest anchor within the radius, using the latest visit GPS or its outlet coordinates. This is a distance grid, not a street map.</p>
      </>:<p>No valid coordinates in this selection.</p>}
    </section>
    <ReportTable title="Cluster priorities" rows={[...clusters].sort((a,b)=>b[metric]-a[metric])} columns={[col('Cluster','id'),col('Anchor','name'),col('Stores',r=>r.rows.length,num),col('Non-buyers','missed',num),col('Buyers','buyers',num),col('Visits','calls',num),col('Billed INR','amount',money)]} onRow={c=>choose(c.id)} canExport={canExport}/>
    <ReportTable key={active} title={selected?'Cluster '+active:'All stores'} rows={selected?.rows||report.rows} columns={columns} canExport={canExport}/>
  </>
}
function Person({ops,people,source,report,user,canEdit,canExport}) {
  const {entries}=ops
  const [email,choose]=useState(report.filters.email || user.email)
  const person=people.find(p=>p.email===email)||user
  const score=scores(source,person,entries,report)
  const [rule,setRule]=useState(groups(entries,'schedule')[0]||{kind:'schedule',time:'09:30',visits:10,frequency:7})
  return <>
    <section className="ia-panel"><header><h3>{person.name}</h3>{allAuthors(user) && !report.filters.email &&
      <Selector label="View scorecard" options={people.map(p=>({id:p.email,name:p.name}))} value={email} onChange={choose} blank={null}/>}</header>
      <p>Personal activity in the selected territory. Attendance and checklist reflect the whole person. Approved centre visits count as attendance without creating an artificial check-in. Photo coverage measures presence of an upload only.</p>
    </section>
    <StatStrip cards={[['Days present',score.attended,score.approvals+(score.approvals===1?' approved exception':' approved exceptions')],['Orders',score.orders,money(score.amount)],['Visits',score.visits,'Recorded calls'],['Stock counts',score.stocks.length,'Physical submissions']]}/>
    <div className="op-scores">{score.items.map(s=><article key={s.name} className="ia-panel">
      <header><b>{s.name}</b><strong>{s.value==null?'Unscored':percent(s.value)}</strong></header>
      <progress value={Math.min(100,s.value||0)} max="100"/><p>{num(s.n)} / {s.base?num(s.base):'—'} · {s.hint}</p>
    </article>)}</div>
    <ReportTable title="Score details" rows={score.items} columns={[col('Metric','name'),col('Observed','n',num),col('Basis','base',num),col('Score %','value',percent),col('Definition','hint')]} canExport={canExport}/>
    <ReportTable title="Stock reporting times" rows={score.stocks} columns={[col('Date','date'),col('Checkpoint',r=>r.checkpoint||'Unscheduled'),col('Submitted IST',r=>time(r.updatedAt)),col('Distributor','distributorId'),col('Full boxes',r=>r.unit?sum(r.lines,'qty'):null,num),col('Loose pcs',r=>r.unit?sum(r.lines,'loose'):null,num),col('Legacy units',r=>!r.unit?sum(r.lines,'qty'):null,num)]} canExport={canExport}/>
    {isManager(user)&&canEdit && <section className="ia-panel"><h3>Scoring rules</h3><p>Starting defaults apply until changed. Changes recalculate historical results.</p>
      <div className="op-grid">
        <Selector label="Stock reporting score" value={rule.cadence||'monthly'} blank={null} options={[{id:'monthly',name:'Opening, mid-month and closing'},{id:'interval',name:'Custom interval'}]} onChange={cadence=>setRule({...rule,cadence})}/>
        {[['time','Check-in by (IST)'],['visits','Visits per working day'],['frequency','Days between counts']].filter(([k])=>k!=='frequency'||rule.cadence==='interval').map(([k,label])=>
        <Text key={k} label={label} type={k==='time'?'time':'number'} value={rule[k]} onChange={v=>setRule({...rule,[k]:k==='time'?v:+v})}/>)}</div>
      <Button onClick={async()=>{if(await ops.save(rule))ops.refresh()}}>Update rules</Button>
    </section>}
  </>
}
function Explorer({report,source,canExport,user,ops}) {
  const [table,choose]=useState('Orders')
  const directory={...report,catalog:new Map(report.accounts.map(o=>[String(o.id),o])),distributors:report.allowed,
    products:new Map(source.products.map(p=>[String(p.id),p]))}
  const log=source.attendance.filter(a=>a.date>=report.range.from&&a.date<=report.range.to&&
    (!a.distributorId || report.allowed.has(String(a.distributorId))) &&
    (allAuthors(user) || lower(a.userEmail)===lower(user.email)||a.userId===user.id) &&
    (!report.filters.email || lower(a.userEmail)===lower(report.filters.email) || source.users.find(u=>u.id===a.userId)?.email===report.filters.email))
  const sets={
    'Stores':[report.rows,outletColumns],
    'Distributors':[report.partners,partnersColumns],
    'Attendance':[log,[col('Day','date'),col('Person',r=>r.userEmail||r.userId),col('Status','status'),col('Check-in',r=>r.checkInTime?time(r.checkInTime):r.checkIn),col('Check-out',r=>r.checkOutTime?time(r.checkOutTime):r.checkOut)]],
    'Order lines':[report.orders.flatMap(o=>o.lines.map((l,i)=>({...l,id:o.id+' / '+(i+1),date:o.date,person:o.actor}))),[col('Order','id'),col('Date','date'),col('Person','person'),col('Product',r=>directory.products.get(String(r.productId))?.name||r.productId),col('Qty','qty',num),col('Rate','rate',money)]]
  }
  return <><div className="op-chips">{['Orders','Visits',...Object.keys(sets)].map(t=><button key={t} aria-pressed={t===table} onClick={()=>choose(t)}>{t}</button>)}</div>
    {sets[table]?<ReportTable key={table} title={table} rows={sets[table][0]} columns={sets[table][1]} canExport={canExport}/>:
      <Ledger key={table} title={table} rows={table==='Visits'?report.visits:report.orders} visits={table==='Visits'} report={directory} canExport={canExport}/>}
  </>
}
export default function Analysis(props) {
  const View={territories:Territory,performance:Person,explorer:Explorer,decisions:Opportunity}[props.page]
  return <View {...props}/>
}
