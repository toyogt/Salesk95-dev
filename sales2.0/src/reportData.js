import { allAreas, allAuthors } from './opsModel.js'
import { allowedDistributors, monthStart, shift, STATUSES } from './analytics.js'

const PAGE_SIZE = 1000
let nextRequest=0
export async function limitReads(signal) {
  const now=Date.now()
  const start=Math.max(now,nextRequest)
  nextRequest=start+120
  if (start>now) await new Promise(resolve=>setTimeout(resolve,start-now))
  signal?.throwIfAborted()
}
const status = value => String(value || 'Active').replace(/^'+|'+$/g, '')

// The first response tells us both the server page cap and total. Keep a
// bounded number of requests in flight and never publish an incomplete report.
export async function readPages(query, signal) {
  async function read(offset, limit) {
    await limitReads(signal)
    let request = query(offset === 0).range(offset, offset + limit - 1)
    if (signal) request = request.abortSignal(signal)
    const { data, error, count } = await request
    if (error) throw new Error(error.message || 'Report data unavailable')
    if (!Array.isArray(data)) throw new Error('Incomplete report data')
    return { data, count }
  }
  const { data: results, count } = await read(0, PAGE_SIZE)
  const width = results.length
  if (count == null) {
    if (width < PAGE_SIZE) return results
    while (true) {
      const page = await read(results.length, width)
      results.push(...page.data)
      if (page.data.length < width) return results
    }
  }
  if (!width && count) throw new Error('Incomplete report data')
  while (results.length < count) {
    const pending = []
    for (let i = results.length; i < count && pending.length < 3; i += width) {
      pending.push(read(i, Math.min(width, count - i)))
    }
    for (const page of await Promise.all(pending)) {
      if (page.data.length !== Math.min(width, count - results.length)) throw new Error('Incomplete report data')
      results.push(...page.data)
    }
  }
  return results
}

// This data never enters the editable workspace or the write queue.
export async function loadReportData(client, user, range, mode, signal, directoryCache, selection) {
  const personal = mode === 'today'
  const coverage = mode === 'coverage'
  const from = personal ? range.today : coverage || selection ? range.from : range.previous.from
  const to = personal ? range.today : range.to
  const read = (table, fields, configure) => readPages(first => configure(
    client.from(table).select(fields, first ? { count: 'exact' } : {})
  ), signal)
  const directory = directoryCache ? [] : await read('distributors', 'distributor_id,distributor_name,city,status', q => q.order('distributor_id'))
  const distributors = directoryCache?.distributors ?? allowedDistributors({ distributors: directory.map(d => ({
    id: d.distributor_id, name: d.distributor_name, city: d.city || '', status: status(d.status)
  })) }, user)
  const ids = distributors.filter(d=>(!selection?.city || d.city===selection.city) &&
    (!selection?.distributorId || String(d.id)===selection.distributorId)).map(d => d.id)
  const global = allAreas(user) && !selection?.city && !selection?.distributorId
  const scoped = q => global ? q : q.in('distributor_id', ids)
  const activity = q => {
    if (personal) return q.eq('created_by_email', user.email)
    if (selection?.email && allAuthors(user)) q=q.eq('created_by_email',selection.email)
    return scoped(coverage || allAuthors(user) ? q : q.eq('created_by_email', user.email))
  }
  const empty = { distributors, outlets: [], orders: [], visits: [], salesTargets: [], attendance: [] }
  if (!personal && !ids.length) return empty

  const [outlets, orders, visits, targets, attendance, evidence] = await Promise.all([
    !directoryCache && ids.length ? read('outlets', 'outlet_id,outlet_name,distributor_id,visit_day,status,created_at,location_url',
      q => scoped(q).order('outlet_id')) : [],
    read('orders', 'id,order_number,distributor_id,outlet_id,created_at,created_by_email,order_status' +
      (coverage ? '' : ',order_items(product_id,qty,rate)'),
      q => activity(q).in('order_status', STATUSES).gte('created_at', from + 'T00:00:00+05:30')
        .lt('created_at', shift(to, 1) + 'T00:00:00+05:30').order('id')),
    read('visits', 'id,distributor_id,outlet_id,new_outlet_name,visit_date,created_at,created_by_email,visit_type' +
      (selection?.locations?',latitude,longitude':'')+(selection?.photos?',photo_urls':'')+
      (coverage ? '' : ',notes'),
      q => activity(q).gte('visit_date', from).lte('visit_date', to).order('id')),
    range.mtd && !personal && !coverage ? read('sales_targets', 'distributor_id,target_month,target_amount',
      q => scoped(q).eq('target_month', monthStart(to)).order('distributor_id')) : [],
    selection?.attendance ? read('attendance_records','id,user_email,attendance_date,check_in_time,check_out_time,status,distributor_id',q=>{
      q=q.gte('attendance_date',from).lte('attendance_date',to)
      if(!allAuthors(user) || selection.email) q=q.eq('user_email',allAuthors(user)?selection.email:user.email)
      return q.order('id')
    }) :  personal ? read('attendance_records', 'id,user_email,attendance_date,check_in_time,check_out_time',
      q => q.eq('user_email', user.email).eq('attendance_date', to).order('id')) : [],
    selection?.buyerEvidence && (!global || !allAuthors(user)) ? read('orders',
      'id,order_number,outlet_id,distributor_id,order_status',q=>{
        if(!allAreas(user)) q=q.in('distributor_id',distributors.map(d=>d.id))
        if(selection.email && allAuthors(user)) q=q.eq('created_by_email',selection.email)
        return q.in('order_status',selection.status?[selection.status]:STATUSES).gte('created_at',from+'T00:00:00+05:30')
          .lt('created_at',shift(to,1)+'T00:00:00+05:30').order('id')
      }):null
  ])
  return { distributors,
    evidence:evidence?.map(o=>({id:o.order_number||o.id,outletId:String(o.outlet_id),distributorId:String(o.distributor_id),status:o.order_status})),
    outlets: directoryCache?.outlets ?? outlets.map(o => ({ id: o.outlet_id, name: o.outlet_name || 'Unnamed outlet', distributorId: o.distributor_id,
      mapUrl:o.location_url, phone:o.Contact, visitDay: o.visit_day || 'Flexible', status: status(o.status), createdAt: o.created_at })),
    orders: orders.map(o => ({ id: o.order_number || o.id, databaseId: o.id, outletId: o.outlet_id,
      distributorId: o.distributor_id, createdAt: o.created_at, createdByEmail: o.created_by_email || '', status: o.order_status,
      lines: (o.order_items || []).map(l => ({ productId: l.product_id, qty: Number(l.qty), rate: Number(l.rate) })) })),
    visits: visits.map(v => ({ id: v.id, outletId: v.outlet_id, newOutletName: v.new_outlet_name,
      distributorId: v.distributor_id, date: v.visit_date, createdAt: v.created_at, createdByEmail: v.created_by_email || '',
      type: v.visit_type, notes: v.notes, latitude:v.latitude, longitude:v.longitude, photos:v.photo_urls || [] })),
    salesTargets: targets.map(t => ({ distributorId: t.distributor_id, month: t.target_month, amount: t.target_amount })),
    attendance: attendance.map(a => ({ status:a.status, distributorId:a.distributor_id,userEmail: a.user_email, date: a.attendance_date,
      checkInTime: a.check_in_time, checkOutTime: a.check_out_time }))
  }
}
