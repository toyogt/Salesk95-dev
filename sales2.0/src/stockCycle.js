import {isActiveRecord} from './data.js'
import {packSize,quantityText} from './stockQuantity.js'

const day = 86400000
export const inventoryKey = (distributor,sku) => JSON.stringify([String(distributor),String(sku)])
export const orderAge = (order,today) => Math.max(0, Math.floor((Date.parse(order.deliveryDate || today)-Date.parse(order.date))/day))
export const openOrder = order => ['Draft','Pending'].includes(order.status)
export const shipFrom = order => order.fulfilledByDistributorId || order.distributorId

export function reservations(orders) {
  const totals = new Map()
  for (const order of orders) {
    if (!openOrder(order) || order.fulfillment === 'Self Serving' || order.inventoryDeducted) continue
    for (const line of order.lines || []) {
      const key = inventoryKey(shipFrom(order),line.productId)
      totals.set(key,(totals.get(key) || 0) + Number(line.qty || 0))
    }
  }
  return totals
}

// Only used by the isolated demo. The connected app already has an inventory-aware delivery RPC.
export function deliverSampleOrders(state,orders,user,today) {
  const pending=new Set(state.orders.filter(openOrder).map(o=>o.id))
  const stock = new Map(state.inventory.map(row=>[inventoryKey(row.distributorId,row.productId),row]))
  const changes = []
  const now = new Date().toISOString()
  const delivered = new Map()
  for (const order of orders) {
    if (delivered.has(order.id)) continue
    if (!pending.has(order.id)) throw Error('Order is no longer open.')
    if (order.inventoryDeducted || order.fulfillment === 'Self Serving') {
      delivered.set(order.id,order)
      continue
    }
    const distributorId = shipFrom(order)
    for (const line of order.lines) {
      const key = inventoryKey(distributorId,line.productId)
      const row = stock.get(key)
      const amount = Number(line.qty)
      if (!row || !Number.isFinite(amount) || amount <= 0 || row.onHand < amount) {
        const name=state.products.find(p=>p.id===line.productId)?.name || line.productId
        throw Error(order.id+' · '+name+' needs '+amount+' boxes. '+(row?.onHand ?? 0)+' available at '+distributorId+'. Check inventory before confirming delivery.')
      }
      const onHand = row.onHand - amount
      stock.set(key,{...row,onHand,updatedAt:now})
      changes.push({id:crypto.randomUUID(),distributorId,productId:line.productId,type:'OUT',
        quantity:-amount,previousBalance:row.onHand,newBalance:onHand,referenceType:'ORDER',
        referenceId:order.id,notes:order.deliveryRemarks,createdByEmail:user.email,createdAt:now,date:today})
    }
    delivered.set(order.id,{...order,inventoryDeducted:true})
  }
  const inventory = [...stock.values()]
  const products = state.products.map(p=>({...p,stock:inventory.filter(i=>i.productId===p.id).reduce((n,i)=>n+i.onHand,0)}))
  return {...state,orders:state.orders.map(o=>delivered.get(o.id)||o),inventory,products,
    inventoryTransactions:[...changes,...(state.inventoryTransactions || [])]}
}

export function checkpoints(month) {
  const [year,m]=month.split('-').map(Number)
  const last = new Date(Date.UTC(year,m,0)).toISOString().slice(0,10)
  return [
    {key:'opening',label:'Opening',due:month+'-01'},
    {key:'mid',label:'Mid-month',due:month+'-15'},
    {key:'closing',label:'Closing',due:last},
  ]
}

export function reportsFor(entries,id) {
  return entries.filter(r=>['stock','movement'].includes(r.kind) && String(r.distributorId)===String(id))
    .sort((a,b)=>a.date.localeCompare(b.date) || String(a.updatedAt).localeCompare(String(b.updatedAt)))
}

// The demo has no database triggers. Update its inventory and audit trail together.
// The connected operations service keeps these observations in its own ledger.
export function postSampleStock(state,record,today) {
  if (!record.unit || record.date!==today || !['stock','movement'].includes(record.kind)) return state
  const inventory=new Map(state.inventory.map(i=>[inventoryKey(i.distributorId,i.productId),i]))
  const transactions=[]
  for (const line of record.lines) {
    const {distributorId}=record
    const {productId,qty,loose,size}=line
    const key=inventoryKey(distributorId,productId)
    const old=inventory.get(key) || {distributorId,productId,onHand:0,reorder:0}
    if (record.kind==='movement' && (old.onHand!==record.before || (old.loose||0)!==record.beforeLoose))
      throw Error('Stock changed. Check the latest balance first.')
    inventory.set(key,{...old,onHand:qty,loose,size,updatedAt:record.updatedAt})
    const type=record.kind==='stock'?'RECONCILE':record.action==='Receipt'?'IN':'OUT'
    const referenceId=record.reference || record.id
    transactions.push({id:crypto.randomUUID(),distributorId,productId,type,quantity:qty-old.onHand,
      previousBalance:old.onHand,newBalance:qty,referenceType:record.action || record.checkpoint,
      referenceId,createdByEmail:record.owner,createdAt:record.updatedAt,date:today,
      notes:[record.warehouse,quantityText(old.onHand,old.loose)+' → '+quantityText(qty,loose),record.note].filter(Boolean).join(' · ')})
  }
  const rows=[...inventory.values()]
  const products=state.products.map(p=>({...p,stock:rows.filter(i=>i.productId===p.id).reduce((n,i)=>n+i.onHand,0)}))
  return {...state,products,inventory:rows,inventoryTransactions:[...transactions,...(state.inventoryTransactions||[])]}
}

// Counts are snapshots. A later submission replaces only the SKUs actually counted.
export function cycleFor(state,reports,id,month,today) {
  const active = (state.products||[]).filter(isActiveRecord)
  const stocked = new Set((state.inventory||[]).filter(i=>String(i.distributorId)===String(id)).map(i=>String(i.productId)))
  const catalog = active.filter(p=>stocked.has(String(p.id)))
  const required = catalog.length ? catalog : active
  const expected = new Set(required.map(p=>String(p.id)))
  return checkpoints(month).map(point=>{
    const counts = new Map()
    for (const r of reports) {
      if (r.date.slice(0,7)!==month || r.checkpoint!==point.key || r.unit!=='boxes') continue
      for (const line of r.lines) counts.set(String(line.productId),{...line,date:r.date,owner:r.owner})
    }
    const recorded = [...expected].filter(sku=>counts.has(sku)).length
    const complete = required.length>0 && recorded===required.length
    const status = complete?'Complete':point.due<today?'Overdue':point.due===today?'Due today':'Upcoming'
    return {...point,counts,recorded,expected:expected.size,complete,status}
  })
}

export function stockSchedule(state,entries,distributors,today) {
  const month=today.slice(0,7)
  const previous=new Date(Date.parse(month+'-01')-day).toISOString().slice(0,7)
  return distributors.flatMap(d=>{
    const reports=reportsFor(entries,d.id)
    const prior=cycleFor(state,reports,d.id,previous,today)[2]
    const current=cycleFor(state,reports,d.id,month,today)
    return [prior,...current].filter(p=>!p.complete && p.due<=today)
      .map(p=>({...p,distributor:d.name,distributorId:d.id}))
  }).sort((a,b)=>a.due.localeCompare(b.due))
}

export function stockScore(state,person,stocks,allowed,range) {
  let complete=0,due=0
  const assigned=new Set((person.distributors || []).map(String))
  for (const d of state.distributors || []) {
    if (!isActiveRecord(d) || !assigned.has(String(d.id)) || !allowed.has(String(d.id))) continue
    const reports=reportsFor(stocks,d.id)
    for (let month=range.from.slice(0,7);month<=range.to.slice(0,7);) {
      const points=cycleFor(state,reports,d.id,month,range.to)
      for (const p of points) {
        if (p.due<range.from || p.due>range.to) continue
        due++
        if (p.complete) complete++
      }
      month=new Date(Date.parse(points[2].due)+day).toISOString().slice(0,7)
    }
  }
  return {complete,due}
}

export function supplyRows(state,reports,id,today,held=reservations(state.orders)) {
  const byProduct = new Map(state.inventory.filter(i=>String(i.distributorId)===String(id)).map(i=>[String(i.productId),i]))
  const snapshots = new Map(), counts=new Map(), movements=new Map()
  for (const r of reports) {
    if (r.unit!=='boxes' || r.date>today) continue
    for (const l of r.lines) {
      const key=String(l.productId)
      const line={...l,date:r.date,updatedAt:r.updatedAt}
      if (r.kind==='stock') counts.set(key,line)
      if (r.kind==='movement') movements.set(key,r.id)
      if (l.book!=null && !r.posted) snapshots.set(key,line)
    }
  }
  const reconciled = new Map()
  for (const t of state.inventoryTransactions || []) {
    if (String(t.distributorId)!==String(id) || t.type!=='RECONCILE') continue
    const time = t.createdAt || t.date
    const key = String(t.productId)
    if (time>(reconciled.get(key)||'')) reconciled.set(key,time)
  }
  const rows = []
  for (const product of state.products.filter(isActiveRecord)) {
    const sku=String(product.id)
    const item=byProduct.get(sku)
    const snap=snapshots.get(sku)
    const count=counts.get(sku)
    const reserved=held.get(inventoryKey(id,sku)) || 0
    if (!item && !snap && !reserved && !count) continue
    const book=item?.onHand ?? (snap ? 0 : null)
    // Anchor the physical count to the book balance at submission. Subsequent movements
    // (including deliveries) change the projection once. Backdated counts stay historical.
    const useCount=snap && snap.book!=null && book!=null &&
      (reconciled.get(sku)||'')<snap.updatedAt
    const estimate = useCount ? snap.qty + book - snap.book : book
    const loose = useCount ? snap.loose : item?.loose || 0
    const size = (useCount ? snap.size : item?.size) || count?.size || packSize(product)
    const free = estimate==null ? null : estimate-reserved
    const reorder = item?.reorder ?? null
    const suggested = free==null ? null : Math.max(0,Math.ceil((reorder || 0)-free))
    const flag = free==null?'Check stock':free<0?'Shortfall':free===0?(loose?'Loose only':'No free boxes'):
      reorder==null?'Set reorder point':free<=reorder?'Reorder':free<=reorder*2?'Watch':'Healthy'
    rows.push({id:sku,product:product.name,book,physical:count?.qty,physicalLoose:count?.loose,asOf:count?.date,estimate,loose,size,
      lastMovement:movements.get(sku),reserved,free,reorder,suggested,flag,
      basis:useCount?'Field balance':book==null?'No inventory':'Inventory'})
  }
  return rows.sort((a,b)=>(b.suggested || 0)-(a.suggested || 0) || a.product.localeCompare(b.product))
}
