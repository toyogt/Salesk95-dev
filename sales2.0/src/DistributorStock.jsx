import {useMemo,useState} from 'react'
import {Button,Field,Modal} from './ui.jsx'
import {Selector,Text,StatStrip} from './OperationsPage.jsx'
import {PhotoReview} from './Operations.jsx'
import {ReportTable,col,num,time,date} from './ReportTable.jsx'
import {todayISO,isActiveRecord} from './data.js'
import {checkpoints,cycleFor,reportsFor,supplyRows} from './stockCycle.js'
import {packSize,quantityText,checkQuantity,movementBalance} from './stockQuantity.js'
import './distributorStock.css'

function Quantity({value={},change,name,size,locked=false}) {
  return <div className="dist-quantity">
    {[['boxes','Full boxes'],['loose','Loose pcs'],['size','Pcs per box']].map(([key,label])=>
      <Field key={key} label={label}><input type="number" inputMode="numeric" min={key==='size'?1:0} step="1"
        aria-label={name+' '+label} placeholder={key==='size'?'Confirm':'—'} readOnly={key==='size' && locked}
        value={value[key]??(key==='size'?size??'':'')} onChange={e=>change({...value,[key]:e.target.value})}/></Field>)}
  </div>
}

function quantity(value,defaultSize) {
  const boxes=Number(value.boxes||0),loose=Number(value.loose||0)
  const size=value.size===''?null:value.size==null?defaultSize??null:Number(value.size)
  checkQuantity(boxes,loose,size)
  return {boxes,loose,size}
}

function Count({ops,products,bySku,id,point,month,today,done,previous}) {
  const currentPoint=checkpoints(today.slice(0,7)).filter(p=>p.due<=today).at(-1)
  const [day,setDay]=useState(currentPoint.due===point.due ? today : point.due)
  const [values,set]=useState({})
  const [note,notes]=useState('')
  const [file,setFile]=useState(null)
  const [search,find]=useState('')
  const [limit,more]=useState(25)
  const [preview,review]=useState(null)
  const [ai,setAI]=useState(false)
  const [error,fail]=useState('')
  const productList=products.filter(p=>(p.name+' '+p.id).toLowerCase().includes(search.toLowerCase()))
  const counted=products.filter(p=>[values[p.id]?.boxes,values[p.id]?.loose].some(v=>v!=null && v!==''))
  const size=p=>bySku.get(String(p.id))?.size || packSize(p)
  function prepare() {
    fail('')
    if (!day || day<point.due || day>today || !day.startsWith(month)) return fail('Select a date in this month from the checkpoint through today.')
    const lines=[]
    for (const p of counted) {
      try {
        const {boxes,loose,size:perBox}=quantity(values[p.id],size(p))
        lines.push({productId:p.id,qty:boxes,loose,size:perBox,book:bySku.get(String(p.id))?.book ?? 0})
      } catch(e) { return fail(p.name+' · '+e.message) }
    }
    review(lines)
  }
  function readPhoto(rows) {
    if(!Array.isArray(rows)) throw Error('No stock table found. Enter the count manually.')
    const next={},unknown=[]
    for (const row of rows) {
      const key=String(row.productId)
      if (!products.some(p=>String(p.id)===key) || rows.filter(r=>String(r.productId)===key).length!==1 ||
          ![row.boxes,row.loose].every(v=>Number.isSafeInteger(v)&&v>=0)) unknown.push(row.label||key)
      else next[key]={boxes:String(row.boxes),loose:String(row.loose)}
    }
    set(old=>({...next,...old}));setAI(true)
    return Object.keys(next).length+' rows read. Check pack sizes and quantities.'+(unknown.length?' Enter manually: '+unknown.join(', '):'')
  }
  async function save() {
    if(await ops.save({kind:'stock',distributorId:id,checkpoint:point.key,date:day,lines:preview,note,source:ai?'AI reviewed':'Manual'})) done()
  }
  return <section className="ia-panel op-form">
    <h3>{point.label} stock</h3>
    <div className="op-grid">
      <Text label="Physical count date" type="date" value={day} min={point.due} max={month===today.slice(0,7)?today:checkpoints(month)[2].due} onChange={setDay}/>
      <Field label="Paper count · optional"><input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>setFile(e.target.files[0])}/></Field>
    </div>
    {file && <PhotoReview mode="stock" file={file} products={products} onResult={readPhoto}/>}
    <Text label="Find a product" value={search} onChange={find} placeholder="SKU or product name"/>
    <p>Leave uncounted items blank. Enter 0 to confirm no stock. Confirm pieces per box for loose stock.</p>
    <div className="dist-lines">{productList.slice(0,limit).map(p=>{
      const old=point.counts.get(String(p.id)),prior=previous.get(String(p.id))
      return <div className="dist-line" key={p.id}><div><b>{p.name}</b><small>{p.id} · {p.pack}</small>
        {prior && <small>Previous count · {quantityText(prior.qty,prior.loose)}</small>}
        {old && <small>Recorded · {quantityText(old.qty,old.loose)} on {date(old.date)}</small>}</div>
        <Quantity name={p.name} value={values[p.id]} size={size(p)} change={v=>{fail('');set({...values,[p.id]:v})}}/>
      </div>
    })}</div>
    {limit<productList.length && <Button onClick={()=>more(limit+25)}>More products</Button>}
    <Text label="Notes" value={note} onChange={notes} placeholder="Explain differences or missing items"/>
    {error && <p role="alert" className="op-alert">{error}</p>}
    <Button variant="primary" disabled={!counted.length || ops.busy} onClick={prepare}>Review count · {counted.length} {counted.length===1?'SKU':'SKUs'}</Button>
    {preview && <Modal open title={'Confirm '+point.label.toLowerCase()+' count'} description={id+' · '+day} onClose={()=>review(null)}
      footer={<><Button onClick={()=>review(null)}>Edit</Button><Button variant="primary" disabled={ops.busy} onClick={save}>Save count</Button></>}>
      <p>{day!==today?'This backdated report updates history only.':ops.isLive?'This updates the Sales 2.0 field balance only.':'This reconciles the counted SKUs in sample inventory.'} Blank SKUs stay unchanged.</p>
      {preview.map(l=><div className="op-row" key={l.productId}>{products.find(p=>p.id===l.productId)?.name}<b>{quantityText(l.qty,l.loose)}{l.size?' · '+(l.qty*l.size+l.loose)+' pcs':''}</b></div>)}
    </Modal>}
  </section>
}

function Movement({ops,products,bySku,id,done}) {
  const [sku,select]=useState('')
  const [action,choose]=useState('Receipt')
  const [reference,ref]=useState('')
  const [warehouse,where]=useState('')
  const [note,notes]=useState('')
  const [value,set]=useState({})
  const [draft,review]=useState(null)
  const item=bySku.get(sku),product=products.find(p=>String(p.id)===sku)
  const before=item?.estimate??0,beforeLoose=item?.loose??0
  const size=item?.size || packSize(product)
  let movement,after,error
  try {
    const input=quantity(value,size)
    movement={kind:'movement',distributorId:id,productId:sku,action,before,beforeLoose,book:item?.book??0,
      ...input,warehouse,reference,note,lastMovement:item?.lastMovement}
    after=movementBalance(movement)
  } catch(e) { error=e.message }
  return <section className="ia-panel op-form"><h3>Record a completed movement</h3>
    <p>Enter goods actually received or sent to the transporter warehouse. Record outlet deliveries in Order Management to avoid deducting twice.</p>
    <div className="op-grid">
      <Selector label="Movement" value={action} blank={null} options={[{id:'Receipt',name:'Receive at distributor'},{id:'Transfer',name:'Send to transporter warehouse'}]} onChange={v=>{choose(v);where('')}}/>
      <Selector label="Product" value={sku} onChange={v=>{select(v);set({})}} options={products}/>
      <Text label={action==='Receipt'?'Received from':'Transporter warehouse'} value={warehouse} onChange={where}/>
      <Text label="Invoice or transfer reference" value={reference} onChange={ref}/>
    </div>
    {sku && <><Quantity name="Movement" value={value} change={set} size={size} locked={!!beforeLoose}/>
      <div className="dist-balance"><span>Before <b>{quantityText(before,beforeLoose)}</b></span>
        <span>After <b>{after?quantityText(after.qty,after.loose):'—'}</b></span>
        <span>Reserved <b>{item?.reserved||0} bx</b></span></div>
      {error && (value.boxes || value.loose) && <p className="op-alert" role="alert">{error}</p>}
      {after && after.qty<(item?.reserved||0) && <p className="op-alert">This leaves a shortfall of {item.reserved-after.qty} full boxes for open orders.</p>}
    </>}
    <Text label="Notes" value={note} onChange={notes}/>
    <Button variant="primary" disabled={!sku||!warehouse.trim()||!reference.trim()||!after||ops.busy} onClick={()=>review(movement)}>Review movement</Button>
    {draft && <Modal open title={action==='Receipt'?'Confirm receipt':'Confirm warehouse transfer'} description={product.name+' · '+reference} onClose={()=>review(null)}
      footer={<><Button onClick={()=>review(null)}>Edit</Button><Button variant="primary" disabled={ops.busy} onClick={async()=>{if(await ops.save(draft))done()}}>Record movement</Button></>}>
      <p>{action==='Receipt'?warehouse+' → '+id:id+' → '+warehouse}</p>
      <p>{quantityText(draft.boxes,draft.loose)} · {quantityText(before,beforeLoose)} → {quantityText(after.qty,after.loose)}</p>
      <p>{ops.isLive?'This updates the Sales 2.0 field balance.':'This updates sample inventory.'} Record this once after the goods move.</p>
    </Modal>}
  </section>
}

export default function DistributorStock({state,ops,distributors,canEdit,canExport,stockSelection,onNavigate}) {
  const today=todayISO(),current=today.slice(0,7)
  const [id,select]=useState(String(distributors.find(d=>String(d.id)===String(stockSelection?.distributorId))?.id || distributors[0]?.id || ''))
  const [month,period]=useState(stockSelection?.due?.slice(0,7) || current)
  const [key,choose]=useState(stockSelection?.key)
  const [tab,open]=useState(canEdit?stockSelection?.tab||'Count':'Supply plan')
  const products=useMemo(()=>state.products.filter(isActiveRecord),[state.products])
  const labels=new Map(products.map(p=>[String(p.id),p.name]))
  const reports=useMemo(()=>reportsFor(ops.entries,id),[ops.entries,id])
  const rows=useMemo(()=>supplyRows(state,reports,id,today),[state,reports,id,today])
  const cycle=cycleFor(state,reports,id,month,today)
  const point=cycle.find(p=>p.key===key && p.due<=today) || cycle.filter(p=>p.due<=today).at(-1)
  const bySku=new Map(rows.map(r=>[r.id,r]))
  const priorMonth=new Date(Date.parse(month+'-01')-86400000).toISOString().slice(0,7)
  const previous=point.key==='opening'?cycleFor(state,reports,id,priorMonth,today)[2].counts:cycle[cycle.indexOf(point)-1].counts
  const history=reports.filter(r=>r.date.startsWith(month)).reverse()
  const totals=key=>rows.reduce((n,r)=>n+(r[key]||0),0)
  const moves=reports.filter(r=>r.kind==='movement').reverse()
  const [riskOnly,filter]=useState(false)
  const dated=tab==='Count' || tab==='History'
  const done=()=>open('Supply plan')
  if (!id || !distributors.some(d=>String(d.id)===id)) return <p>No active distributor is assigned.</p>
  return <>
    <section className="ia-panel op-form dist-head">
      <div className="op-grid"><Selector label="Distributor" value={id} blank={null} options={distributors} onChange={select}/>
        {dated && <Text type="month" label="Reporting month" max={current} value={month} onChange={v=>{if(v && v<=current){period(v);choose(null)}}}/>}</div>
      <div className="dist-tabs">{[...(canEdit?['Count']:[]),'Supply plan','Movements','History'].map(t=>
        <button key={t} aria-pressed={tab===t} onClick={()=>open(t)}>{t}</button>)}</div>
      {dated && <div className="dist-cycle">{cycle.map(p=><button key={p.key} aria-pressed={tab==='Count' && point.key===p.key} disabled={p.due>today||!canEdit}
        onClick={()=>{choose(p.key);open('Count')}}><b>{p.label}</b><span>{date(p.due)} · {p.status}</span><small>{p.recorded} / {p.expected} stocked SKUs</small></button>)}</div>}
    </section>
    {tab==='Count' && canEdit && <Count key={id+month+point.key} {...{id,point,products,bySku,month,today,ops,previous,done}}/>}
    {tab==='Supply plan' && <>
      <StatStrip cards={[[ 'Boxes on hand',num(totals('estimate')),num(totals('loose'))+' loose pieces across SKUs'],['Reserved',num(totals('reserved')),'Full boxes · draft and pending'],['Short SKUs',rows.filter(r=>r.free<0).length,'Open orders exceed stock'],['Suggested boxes',num(totals('suggested')),'Restore SKU reorder levels']]}/>
      <ReportTable title="Replenishment by SKU" subtitle="Current balance less open orders, in full boxes. Negative means a shortfall. Suggested boxes cover that gap and restore the reorder point. Loose pieces stay separate until they make a box."
        rows={riskOnly?rows.filter(r=>r.flag!=='Healthy'):rows} canExport={canExport}
        tools={<Button onClick={()=>filter(!riskOnly)}>{riskOnly?'All SKUs':'Needs attention'}</Button>}
        columns={[col('Product','product'),col('Status','flag'),col('Suggest','suggested',num),col('Full boxes','estimate',num),col('Loose pcs','loose',num),col('Reserved','reserved',num),col('Free boxes','free',num),col('Reorder point','reorder',num),col('Last count','asOf'),col('Counted boxes','physical',num),col('Counted pcs','physicalLoose',num),col('Pcs per box','size',num),col('Source','basis')]}/>
      <div className="op-actions">{canEdit && <Button variant="primary" onClick={()=>open('Movements')}>Record completed movement</Button>}
        {ops.accessFor('stock_management').access!=='none' && <Button onClick={()=>onNavigate('stock_management')}>Check orders</Button>}</div>
    </>}
    {tab==='Movements' && <>
      {canEdit && <Movement key={id} {...{ops,products,bySku,id,done}}/>}
      <ReportTable title="Completed movements" rows={moves} canExport={canExport}
        columns={[col('Date','date'),col('Movement','action'),col('Product',r=>labels.get(String(r.productId))||r.productId),col('Boxes','boxes',num),col('Loose pcs','loose',num),col('Source or destination','warehouse'),col('Reference','reference'),col('Balance',r=>quantityText(r.lines[0].qty,r.lines[0].loose)),col('Recorder','owner'),col('Notes','note')]}/>
    </>}
    {tab==='History' && <>
      <ReportTable title="Monthly stock by SKU" subtitle="Latest count per checkpoint. A dash means uncounted." canExport={canExport}
        rows={products} columns={[col('Product','name'),...cycle.flatMap(p=>[col(p.label+' boxes',r=>p.counts.get(String(r.id))?.qty,num),col(p.label+' loose',r=>p.counts.get(String(r.id))?.loose,num)])]}/>
      <ReportTable title="Count history" rows={history.filter(r=>r.kind==='stock').flatMap(r=>r.lines.map(l=>({...r,...l,id:r.id+l.productId})))}
        columns={[col('Date','date'),col('Checkpoint',r=>r.checkpoint||'Unscheduled'),col('Time IST',r=>time(r.updatedAt)),col('Distributor','distributorId'),col('Recorder','owner'),col('Product',r=>labels.get(String(r.productId))||r.productId),col('Boxes',r=>r.unit?r.qty:null,num),col('Loose pcs','loose',num),col('Pcs per box','size',num),col('Legacy units',r=>!r.unit?r.qty:null,num),col('Source','source'),col('Notes','note')]} canExport={canExport}/>
    </>}
  </>
}
