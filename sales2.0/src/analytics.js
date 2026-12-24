import { allAreas,allAuthors } from './opsModel.js'
import { buyingIds } from './decisionEngine.js'
import { isActiveRecord, todayISO } from './data.js'

export const STATUSES = ['Draft', 'Pending', 'Confirmed', 'Delivered']
export const DEFAULT_SCOPE = { statuses: STATUSES, cities: [], distributors: [] }
const DAY = 86400000
const lower = value => String(value ?? '').trim().toLowerCase()
export const shift = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10)
export const monthStart = date => date.slice(0, 7) + '-01'
export const monthEnd = date => shift(monthStart(shift(monthStart(date), 32)), -1)
export const ratio = (value, base) => base ? value / base : 0
export const sum = (rows, key) => rows.reduce((value, row) => value + (Number(row[key]) || 0), 0)
export const istDate = ts => ts && Number.isFinite(Date.parse(ts)) ? new Date(Date.parse(ts) + 330 * 60000).toISOString().slice(0, 10) : ''
const within = (date, range) => date >= range.from && date <= range.to
const byId = rows => new Map(rows.map(row => [String(row.id), row]))

export function dateRange(filters = {}, today = todayISO()) {
  const to = filters.toDate || (filters.fromDate > today ? filters.fromDate : today)
  const from = filters.fromDate || monthStart(to)
  const days = 1 + Math.round((Date.parse(to) - Date.parse(from)) / DAY)
  return { from, to, days, previous: { from: shift(from, -days), to: shift(from, -1) },
    mtd: from === monthStart(today) && to === today, today }
}

export function workingDays(from, to) {
  let days = 0
  for (let time = Date.parse(from); time <= Date.parse(to); time += DAY) {
    if (new Date(time).getUTCDay() !== 0) days++
  }
  return days
}

export function allowedDistributors(state, user) {
  const assigned = new Set((user.distributors || []).map(String))
  return state.distributors.filter(row => isActiveRecord(row) &&
    (allAreas(user) || assigned.has(String(row.id))))
}

function businessHours(ts) {
  const mins = Math.floor(Date.parse(ts) / 60000 + 330) % 1440
  return mins >= 540 && mins <= 1140
}

export function prepareRecords(state) {
  const people = new Map(state.users.map(u => [lower(u.email), u.name]))
  const emails = new Map()
  for (const u of state.users) emails.set(u.name, emails.has(u.name) ? '' : lower(u.email))
  const common = row => {
    // Name matching is only needed by early, locally saved demo rows.
    const email = lower(row.createdByEmail ?? (row.databaseId ? '' : emails.get(row.createdBy)))
    return { ...row, email, actor: people.get(email) || row.createdBy || email || 'Unknown',
      distributorId: String(row.distributorId), outletId: String(row.outletId ?? '') }
  }
  const orders = state.orders.filter(o => STATUSES.includes(o.status)).map(o => {
    const lines = o.lines || []
    return { ...common(o), date: istDate(o.createdAt) || o.date, lines, boxes: sum(lines, 'qty'),
      amount: lines.reduce((value, line) => value + Number(line.qty) * Number(line.rate), 0) }
  })
  const visits = [...byId(state.visits).values()].map(v => ({ ...common(v), date: v.date?.slice(0, 10) }))
  return { ...state, orders, visits, activeOutlets: state.outlets.filter(isActiveRecord) }
}

function totals(orders, visits) {
  const amount = sum(orders, 'amount')
  return { amount, boxes: sum(orders, 'boxes'), count: orders.length, calls: visits.length, average: ratio(amount, orders.length) }
}

function period(state, user, filters, scope, distributors, range, coverage) {
  const ids = new Set(distributors.map(d => String(d.id)))
  const actor = lower(filters.personEmail)
  const keep = row => ids.has(row.distributorId) && within(row.date, range) &&
    (coverage || allAuthors(user) || (row.email && row.email === lower(user.email))) &&
    (!actor || row.email === actor)
  const scoped = state.orders.filter(o => keep(o) && scope.statuses.includes(o.status))
  const evidence=coverage && state.operations?.length
    ? state.orders.filter(o=>within(o.date,range) && scope.statuses.includes(o.status) && (!actor || o.email===actor))
    : scoped
  const buyers = buyingIds(state.activeOutlets,evidence,state.operations,range)
  const outlets = state.activeOutlets.filter(o => ids.has(String(o.distributorId)) &&
    (!filters.outletId || String(o.id) === String(filters.outletId)) &&
    (!filters.beatDay || lower(o.visitDay) === lower(filters.beatDay)) &&
    (!filters.buyStatus || buyers.has(String(o.id)) === (filters.buyStatus === 'buyer')))
  const catalog = byId(outlets)
  // Historical bookings stay in financial totals when an outlet is retired.
  const matches = row => !(filters.outletId || filters.beatDay || filters.buyStatus) || catalog.has(row.outletId)
  const orders = scoped.filter(matches)
  const visits = state.visits.filter(v => keep(v) && matches(v) && (!coverage || businessHours(v.createdAt)))
  return { orders, visits, outlets, catalog, buyers, ...totals(orders, visits) }
}

function groupOrders(orders, key) {
  const groups = new Map()
  for (const order of orders) {
    if (!groups.has(order[key])) groups.set(order[key], [])
    groups.get(order[key]).push(order)
  }
  return groups
}

function pace(amount, target, elapsed, remaining) {
  const gap = Math.max(0, target - amount)
  const daily = ratio(amount, elapsed)
  return { amount, target, gap, daily, attainment: 100 * ratio(amount, target),
    required: ratio(gap, remaining), elapsed, remaining }
}

function mix(orders, products) {
  const rows = new Map()
  for (const order of orders) {
    for (const line of order.lines) {
      const id = String(line.productId)
      if (!rows.has(id)) rows.set(id, { id, name: products.get(id)?.name || 'Archived item', boxes: 0, amount: 0, orderIds: new Set() })
      const row = rows.get(id)
      row.boxes += Number(line.qty)
      row.amount += line.qty * line.rate
      row.orderIds.add(order.databaseId ?? order.id)
    }
  }
  return rows
}

export function analytics(state, user, filters, scope, range, coverage = false) {
  const distributors = allowedDistributors(state, user).filter(d =>
    (!filters.distributorId || String(d.id) === String(filters.distributorId)) &&
    (!scope.cities.length || scope.cities.includes(d.city)) &&
    (!scope.distributors.length || scope.distributors.includes(String(d.id))))
  const now = period(state, user, filters, scope, distributors, range, coverage)
  const previous = period(state, user, filters, scope, distributors, range.previous, coverage)
  const base = { ...now, previous, range, distributors: byId(distributors) }
  if (coverage) return { ...base, coverage: outletMetrics(now, range) }

  const elapsed = workingDays(range.from, range.to)
  const remaining = range.mtd ? workingDays(range.today, monthEnd(range.today)) : 0
  const targets = new Map()
  for (const row of state.salesTargets || []) {
    if (row.month?.slice(0, 7) !== range.from.slice(0, 7) || !range.mtd) continue
    const id = String(row.distributorId)
    targets.set(id, (targets.get(id) || 0) + Number(row.amount))
  }
  const current = groupOrders(now.orders, 'distributorId')
  const last = groupOrders(previous.orders, 'distributorId')
  const partners = distributors.map(d => {
    const id = String(d.id)
    const orders = current.get(id) || []
    return { ...d, id, ...pace(sum(orders, 'amount'), targets.get(id) || 0, elapsed, remaining),
      count: orders.length, boxes: sum(orders, 'boxes'), before: sum(last.get(id) || [], 'amount') }
  }).sort((a, b) => b.amount - a.amount)
  const products = byId(state.products.filter(isActiveRecord))
  const priorMix = mix(previous.orders, products)
  const productMix = [...mix(now.orders, products).values()].map(row => ({ ...row,
    count: row.orderIds.size, before: priorMix.get(row.id)?.amount || 0
  })).sort((a, b) => b.amount - a.amount)
  const pipeline = scope.statuses.map(status => {
    const orders = now.orders.filter(o => o.status === status)
    return { status, orders, amount: sum(orders, 'amount') }
  })
  const pending = now.orders.filter(o => ['Pending', 'Draft'].includes(o.status))
  const goal = pace(now.amount, sum(partners, 'target'), elapsed, remaining)
  goal.projected = goal.daily * workingDays(range.from, monthEnd(range.from))
  const people = [...groupOrders(now.orders, 'email')].map(([id, orders]) => ({
    id, name: orders[0].actor, ...totals(orders, []), outlets: new Set(orders.map(o => o.outletId).filter(Boolean)).size
  })).sort((a, b) => b.amount - a.amount)
  const priorBuyers = groupOrders(previous.orders.filter(o => now.catalog.has(o.outletId)), 'outletId')
  const buyers = groupOrders(now.orders.filter(o => now.catalog.has(o.outletId)), 'outletId')
  const lost = [...priorBuyers].filter(([id]) => !buyers.has(id)).map(([id, rows]) => ({
    ...now.catalog.get(id), amount: sum(rows, 'amount'), count: rows.length,
    lastOrder: rows.reduce((last, row) => row.date > last ? row.date : last, '')
  })).sort((a,b) => b.amount - a.amount)
  const repeat = [...buyers.keys()].filter(id => priorBuyers.has(id)).length
  // Reconcile the revenue delta exactly using the prior period's average basket.
  const volumeEffect = (now.count - previous.count) * previous.average
  const drivers = { volumeEffect, basketEffect: now.amount - previous.amount - volumeEffect,
    change: now.amount - previous.amount, repeat, first: buyers.size - repeat, lost, priorCount: priorBuyers.size }
  return { ...base, partners, productMix, pipeline, pending, goal, people, products, drivers }
}

export function trend(report) {
  const { range, previous } = report
  const width = range.days <= 45 ? 1 : range.days <= 280 ? 7 : Math.ceil(range.days / 40)
  const buckets = Array.from({ length: Math.ceil(range.days / width) }, (_, i) => {
    const from = shift(range.from, i * width)
    const to = shift(range.from, Math.min((i + 1) * width, range.days) - 1)
    return { from, to, orders: [], visits: [], priorOrders: [], priorVisits: [] }
  })
  for (const [rows, from, key] of [[report.orders, range.from, 'orders'], [report.visits, range.from, 'visits'],
    [previous.orders, range.previous.from, 'priorOrders'], [previous.visits, range.previous.from, 'priorVisits']]) {
    for (const row of rows) buckets[Math.floor((Date.parse(row.date) - Date.parse(from)) / (DAY * width))][key].push(row)
  }
  return buckets.map(b => ({ ...b, ...totals(b.orders, b.visits), prior: totals(b.priorOrders, b.priorVisits) }))
}

export function outletMetrics(now, range) {
  const rows = new Map(now.outlets.map(o => [String(o.id), {
    ...o, id: String(o.id), calls: 0, count: 0, converted: 0, opened: within(istDate(o.createdAt), range)
  }]))
  const days = new Set()
  const visited = new Map()
  for (const o of now.orders) {
    const row = rows.get(o.outletId)
    if (row) {
      row.count++
      if (!row.lastOrder || row.lastOrder < o.date) row.lastOrder = o.date
      days.add(o.outletId + '|' + o.date)
    }
  }
  for (const v of now.visits) {
    const id = v.outletId || 'new|' + v.distributorId + '|' + (lower(v.newOutletName) || v.id)
    const row = rows.get(id) || visited.get(id) || { id, name: v.outletId ? 'Archived outlet' : v.newOutletName || 'Prospect',
      distributorId: v.distributorId, calls: 0, count: 0, converted: 0, prospect: true }
    row.calls++
    if (days.has(id + '|' + v.date)) row.converted++
    if (!row.lastVisit || row.lastVisit < v.date) row.lastVisit = v.date
    visited.set(id, row)
  }
  const active = [...rows.values()]
  for(const o of active) o.buyer=now.buyers.has(o.id)
  const buyers = active.filter(o => o.buyer)
  const nonbuyers = active.filter(o => !o.buyer)
  return { active, buyers, nonbuyers, visited: [...visited.values()], opened: active.filter(o => o.opened),
    untouched: nonbuyers.filter(o => !o.calls), remote: buyers.filter(o => !o.calls),
    dent: 100 * ratio(nonbuyers.length, active.length), conversion: 100 * ratio(now.count, now.calls) }
}

export function todayReport(state, user, today = todayISO()) {
  const mine = row => row.date === today && row.email && row.email === lower(user.email)
  const orders = state.orders.filter(mine)
  const visits = state.visits.filter(mine)
  const attendance = state.attendance.filter(a => a.date === today && (a.userEmail ? lower(a.userEmail) === lower(user.email) : a.userId === user.id))
  const timestamps = visits.map(v => Date.parse(v.createdAt)).filter(Number.isFinite)
  const times = key => attendance.map(a => Date.parse(a[key])).filter(Number.isFinite)
  const first = Math.min(...timestamps, ...times('checkInTime'))
  const last = Math.max(...timestamps, ...times('checkOutTime'))
  const minutes = Number.isFinite(last - first) ? Math.max(0, Math.floor((last - first) / 60000)) : null
  const productive = new Set(orders.map(o => o.outletId)).size
  const boxes = sum(orders, 'boxes')
  return { orders, visits, ...totals(orders, visits), productive, first, last, minutes,
    conversion: 100 * ratio(productive, visits.length), bottles: boxes * 6, strike: ratio(boxes, visits.length),
    drop: ratio(boxes, productive), catalog: byId(state.activeOutlets), distributors: byId(allowedDistributors(state, user)) }
}
