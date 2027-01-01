import { allowedDistributors, ratio, sum, workingDays, STATUSES } from './analytics.js'
import { allAuthors, lower } from './opsModel.js'
import { isActiveRecord } from './data.js'
import { stockScore } from './stockCycle.js'

const day = 86400000
const between = (date,r) => date>=r.from && date<=r.to
const text = value => lower(value).replace(/[^a-z0-9]/g,'')
export const orderKey = row => String(row.id)
export const groups = (entries,kind) => entries.filter(e=>e.kind===kind)
const index = (rows,key) => new Map(rows.map(r=>[String(r[key]),r]))
const byOutlet = rows => new Map(rows.flatMap(r=>r.outletIds.map(id=>[String(id),r])))
export function relations(entries=[]) {
  const identities = byOutlet(groups(entries,'identity'))
  const chains = byOutlet(groups(entries,'chain'))
  const tags = index(groups(entries,'channel'),'orderId')
  const managed = new Set(groups(entries,'policy').filter(r=>r.external).map(r=>String(r.distributorId)))
  const key = id => identities.get(String(id))?.id || 'outlet:'+id
  const covered = row => {
    const tag = tags.get(orderKey(row))
    return tag?.channel==='Central PO' ? tag.outletIds : [String(row.outletId)]
  }
  return {identities,chains,tags,managed,key,covered}
}

export function buyingIds(outlets, orders, entries=[], range) {
  const rel = relations(entries)
  const keys = new Set()
  for (const row of orders) if (STATUSES.includes(row.status)) {
    for (const id of rel.covered(row)) keys.add(rel.key(id))
  }
  for (const row of groups(entries,'return')) {
    if (range && ((range.from && row.from < range.from) || (range.to && row.date>range.to))) continue
    row.outletIds.forEach(id=>keys.add(rel.key(id)))
  }
  return new Set(outlets.filter(o=>keys.has(rel.key(o.id))).map(o=>String(o.id)))
}

export function point(row) {
  const parse = (a,b) => a!=null && b!=null && a!=='' && b!=='' && Math.abs(a)<=90 && Math.abs(b)<=180 && (+a!==0 || +b!==0) ? [+a,+b] : null
  if (!row) return null
  const gps = parse(row.latitude,row.longitude)
  if (gps) return gps
  const match = String(row.location || row.mapUrl || '').replace(/%2C/ig,',').match(/(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/)
  return match && parse(match[1],match[2])
}
export function distance(a,b) {
  const rad = Math.PI/180
  const h = Math.sin((a[0]-b[0])*rad/2)**2 + Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((a[1]-b[1])*rad/2)**2
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)))
}
export function clusterRows(rows, radius) {
  const clusters = []
  for (const row of rows.filter(r=>r.point).sort((a,b)=>a.id.localeCompare(b.id))) {
    let nearest, best = radius
    for (const c of clusters) {
      const km = distance(row.point,c.center)
      if (km<=best) { nearest=c; best=km }
    }
    if (!nearest) {
      nearest = {id:String(clusters.length+1),center:row.point,rows:[]}
      clusters.push(nearest)
    }
    nearest.rows.push(row)
  }
  return clusters.map(c=>({...c,amount:sum(c.rows,'amount'),calls:sum(c.rows,'calls'),buyers:c.rows.filter(r=>r.buyer).length,
    missed:c.rows.filter(r=>!r.buyer && !r.external).length, name:c.rows[0].name}))
}

export function matches(outlets) {
  const buckets = new Map(), pairs = new Map()
  for (const o of outlets) {
    const name = text(o.name), phone  = String(o.phone || '').replace(/\D/g,'').slice(-10)
    const coord = point(o)
    for (const k of [name.length>=4 && 'name:'+name,phone.length===10 && 'phone:'+phone].filter(Boolean)) {
      const prior = buckets.get(k) || []
      for (const p of prior) {
        if (String(p.distributorId)===String(o.distributorId)) continue
        const id = JSON.stringify([p.id,o.id]), loc = point(p)
        const meters = coord && loc ? Math.round(1000*distance(coord,loc)) : null
        pairs.set(id,{id,a:p,b:o,reason: pairs.has(id)?'Name + phone':k.startsWith('name')?'Matching name':'Matching phone',meters})
      }
      prior.push(o)
      buckets.set(k,prior)
    }
  }
  return [...pairs.values()].sort((a,b)=>(a.meters??Infinity)-(b.meters??Infinity))
}

export function decisions(state, user, entries, range, filters) {
  const rel=relations(entries)
  const directory=allowedDistributors(state,user)
  const full=index(directory,'id')
  const allowed=index(directory.filter(d=>(!filters.city || filters.city===d.city) &&
    (!filters.distributorId || String(d.id)===filters.distributorId)),'id')
  const inArea = r=>allowed.has(String(r.distributorId))
  const actor = r=>!filters.email || r.email===lower(filters.email)
  const inPeriod = r=>between(r.date,range)
  const mine = r=>allAuthors(user) || r.email===lower(user.email)
  const scoped = state.orders.filter(r=>full.has(String(r.distributorId)) && inPeriod(r) && actor(r) &&
    (!filters.status || filters.status===r.status))
  const orders=scoped.filter(r=>inArea(r)&&mine(r))
  const visits=state.visits.filter(r=>inArea(r)&&actor(r)&&inPeriod(r)&&mine(r))
  const accounts=state.activeOutlets.filter(inArea)
  const physical=new Map()
  for (const o of accounts) {
    const id=rel.key(o.id), linked=rel.identities.get(String(o.id))
    if (!physical.has(id)) physical.set(id,{id,name:linked?.title || o.name,chain:'',aliases:[],partners:new Set(),cities:new Set(),external:true,
      calls:0,count:0,amount:0,boxes:0,phone:0,central:0,field:0,buyer:false,point:null,lastVisit:'',lastOrder:'',beat:o.visitDay})
    const row=physical.get(id)
    row.aliases.push(String(o.id))
    row.partners.add(allowed.get(String(o.distributorId)).name)
    row.cities.add(allowed.get(String(o.distributorId)).city)
    row.external &&=rel.managed.has(String(o.distributorId))
    row.chain ||=rel.chains.get(String(o.id))?.title || ''
    row.point ||=point(o)
  }
  const visitDays=new Set()
  for (const v of visits) {
    const row=physical.get(rel.key(v.outletId))
    if (!row) continue
    row.calls++
    visitDays.add([row.id,v.date,v.email].join('|'))
    if (v.date>=row.lastVisit) row.lastVisit=v.date
    if (point(v) && (!row.gpsDate || v.date>=row.gpsDate)) {
      row.point=point(v);row.gpsDate=v.date
    }
  }
  // Cross-account evidence changes coverage, never the selected ledger's totals.
  for(const o of state.evidence||[]) {
    if (!full.has(String(o.distributorId)))continue
    for (const id of rel.covered(o)) {
      const row=physical.get(rel.key(id))
      if(row) row.buyer=true
    }
  }
  const revenue = new Set(orders)
  for (const o of scoped) {
    const tag=rel.tags.get(orderKey(o))
    const key=rel.key(o.outletId)
    const direct=physical.get(key)
    if (direct && revenue.has(o)) {
      direct.amount+=o.amount;direct.boxes+=o.boxes;direct.count++
    }
    for (const id of new Set(rel.covered(o).map(rel.key))) {
      const row=physical.get(id)
      if (!row) continue
      row.buyer=true
      if (o.date>row.lastOrder) row.lastOrder=o.date
      if (tag?.channel==='Central PO') row.central++
      else if (tag?.channel==='Phone') row.phone++
      else if (tag?.channel==='Field visit' || (!tag && visitDays.has([id,o.date,o.email].join('|')))) row.field++
    }
  }
  const returns=groups(entries,'return').filter(r=>inArea(r)&&r.from>=range.from && r.date<=range.to && !filters.email && !filters.status)
  for (const r of returns) for (const alias of r.outletIds) {
    const row=physical.get(rel.key(alias))
    if (row) { row.buyer=true; row.reported=true }
  }
  const rows=[...physical.values()].map(r=>({...r,partners:[...r.partners].join(', '),city:[...r.cities].join(', '),
    action:r.buyer ? r.central?'Central PO':r.phone?'Phone buyer':r.reported?'Partner reported':r.field?'Visit + order':'Order only':
      r.external?'Partner managed':r.calls?'Follow up':'Plan visit'}))
  const partners=[...allowed.values()].map(d=>{
    const same=r=>String(d.id)===String(r.distributorId)
    const external=rel.managed.has(String(d.id)), reported=returns.filter(same)
    const booked=orders.filter(same)
    return {...d,external,reported:reported.length,orders:booked.length,booked:sum(booked,'amount'),
      amount:external ? reported.length ? sum(reported,'amount') : null : sum(booked,'amount'),
      boxes:external ? reported.length ? sum(reported,'boxes') : null : sum(booked,'boxes')}
  })
  return {rows,orders,visits,partners,returns,accounts,allowed,rel,range,filters,amount:sum(partners,'amount')}
}

export function scores(state,person,entries,report) {
  const email=lower(person.email), range=report.range
  const rule=groups(entries,'schedule')[0] || {time:'09:30',visits:10,frequency:7}
  const own=r=>lower(r.owner)===email && between(r.date,range)
  const orders=report.orders.filter(r=>r.email===email)
  const visits=report.visits.filter(r=>r.email===email)
  const attendance=state.attendance.filter(r=>between(r.date,range) && (r.userId===person.id || lower(r.userEmail)===email))
  const approvals=groups(entries,'correction').filter(r=>own(r)&&r.status==='Approved')
  const attended=new Set([...attendance.filter(a=>lower(a.status)==='present'),...approvals].map(r=>r.date))
  const checked=attendance.filter(r=>r.checkInTime || r.checkIn)
  const timely=checked.filter(r=>{
    const local=r.checkInTime?new Date(Date.parse(r.checkInTime)+330*60000).toISOString().slice(11,16):r.checkIn
    return local<=rule.time
  })
  const tasks=groups(entries,'task').filter(t=>!t.assignee || lower(t.assignee)===email)
  const due = tasks.reduce((n,t)=>{
    const start=t.date>range.from?t.date:range.from, end=t.until<range.to?t.until:range.to
    return n+Math.max(0,1+(Date.parse(end)-Date.parse(start))/day)
  },0)
  const completed=groups(entries,'completion').filter(own).filter(r=>tasks.some(t=>t.id===r.taskId))
  const stocks=groups(entries,'stock').filter(r=>own(r) && report.allowed.has(String(r.distributorId)))
  const checkpoints=stockScore(state,person,stocks,report.allowed,range)
  const eligibleVisits=visits.filter(v=>v.outletId)
  const field=new Set(orders.filter(o=>!['Phone','Central PO'].includes(report.rel.tags.get(orderKey(o))?.channel))
    .map(o=>report.rel.key(o.outletId)+'|'+o.date))
  const converted=eligibleVisits.filter(v=>field.has(report.rel.key(v.outletId)+'|'+v.date))
  const days=workingDays(range.from,range.to)
  const target=sum((state.salesTargets||[]).filter(t=>range.mtd && t.month?.slice(0,7)===range.from.slice(0,7) &&
    report.allowed.has(String(t.distributorId)) && person.distributors?.map(String).includes(String(t.distributorId))),'amount')
  const items=[
    ['Timely check-ins',timely.length,checked.length,'By '+rule.time+' IST'],
    ['Photo coverage',visits.filter(v=>v.photos?.length).length,visits.length,'Visits with a photo'],
    ['Visit pace',visits.length,days*rule.visits,rule.visits+' per working day'],
    ['Ordering days',new Set(orders.map(o=>o.date)).size,days,'Days with orders'],
    ['Target contribution',sum(orders,'amount'),target,'Assigned monthly target · INR'],
    ['Visit conversion',converted.length,eligibleVisits.length,'Same-day order at visited store'],
    ['Checklist',completed.length,due,'Assigned tasks completed'],
    rule.cadence==='interval' ? ['Stock reporting',new Set(stocks.map(s=>s.date)).size,Math.ceil(range.days/rule.frequency),'Count days · every '+rule.frequency+' days']
      : ['Stock reporting',checkpoints.complete,checkpoints.due,'Completed counts per assigned distributor · 1st, 15th and month-end']
  ].map(([name,n,base,hint])=>({name,n,base,hint,value:base?100*ratio(n,base):null}))
  return {items,stocks,attended:attended.size,approvals:approvals.length,orders:orders.length,visits:visits.length,amount:sum(orders,'amount')}
}
