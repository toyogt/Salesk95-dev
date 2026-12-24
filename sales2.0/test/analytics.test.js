import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analytics, dateRange, DEFAULT_SCOPE, istDate, prepareRecords, sum, todayReport, trend, workingDays } from '../src/analytics.js'
import { loadReportData, readPages } from '../src/reportData.js'
import { createDemoState } from '../src/data.js'

test('growth is reconciled by volume and average order while missed buyers exclude inactive outlets', () => {
  const state = fixture()
  const prior = state.orders.find(o => o.id === '8')
  state.orders.push({ ...prior, id:'9', outletId:'three', amount:92 }, { ...prior, id:'10', outletId:'closed' })
  const data = analytics(state,admin,{},DEFAULT_SCOPE,scope)
  assert.equal(data.drivers.volumeEffect + data.drivers.basketEffect, data.amount - data.previous.amount)
  assert.deepEqual(data.drivers.lost.map(o => o.id),['three'])
  assert.equal(data.drivers.repeat,1)
  assert.equal(data.drivers.first,2)
})

const admin = { id: 'a', roleId: 'admin', email: 'admin@test', name: 'Admin' }
const rep = { id: 'r', roleId: 'asm', email: 'rep@test', name: 'Rep', distributors: ['north'] }
const today = '2026-12-21'
const scope = dateRange({}, today)
const base = { distributorId: 'north', createdByEmail: 'REP@test', date: today, outletId: 'one' }
function order(id, status, extra) {
  return { ...base, id, status, total: 999, lines: [{ qty: 2, rate: 13, productId: 'p' }], ...extra }
}
function visit(id, clock, extra) {
  return { ...base, id, createdAt: today + 'T' + clock + ':00+05:30', ...extra }
}
function fixture() {
  return prepareRecords({
    users: [admin, rep],
    distributors: [{ id: 'north', city: 'Delhi' }, { id: 'south', city: 'Chennai' }, { id: 'off', status: 'Inactive' }],
    outlets: ['one', 'two', 'three', 'four'].map(id => ({ id, name: id, distributorId: 'north', visitDay: 'Monday' })).concat([
      { id: 'closed', distributorId: 'north', status: 'Inactive' }, { id: 'five', distributorId: 'south' }
    ]),
    products: [{ id: 'p', name: 'Product' }],
    salesTargets: [{ distributorId: 'north', month: '2026-12-01', amount: 200 },
      { distributorId: 'off', month: '2026-12-01', amount: 5000 }, { distributorId: 'south', month: '2026-11-01', amount: 80 }],
    orders: [order('1','Draft'), order('2','Pending'), order('3','Confirmed',{ outletId: 'two', createdByEmail: admin.email }),
      order('4','Delivered',{ distributorId: 'south', outletId:'five' }), order('5','Cancelled'),
      order('6','Delivered',{ distributorId:'off' }), order('7','Pending',{ outletId: 'closed' }),
      order('8','Confirmed',{ createdAt: '2026-11-30T18:29:59Z' })],
    visits: [visit(1,'08:59'),visit(2,'09:00'),visit(2,'09:00'),visit(3,'19:00',{ outletId: 'three' }),visit(4,'19:01'),
      visit(5,'12:00',{ outletId:null, newOutletName:'Test' }),visit(6,'13:00',{ outletId:null, newOutletName:' test ' })],
    attendance: [{ userId:'r', date:today, checkInTime:today + 'T08:30:00+05:30', checkOutTime:today + 'T19:30:00+05:30' }]
  })
}
const run = (who = admin, filters = {}, extra = {}, outlet = false) =>
  analytics(fixture(), who, filters, { ...DEFAULT_SCOPE, ...extra }, scope, outlet)

test('IST month, equal comparison window, leap days and Sunday boundaries', () => {
  assert.equal(istDate('2026-11-30T18:30:00Z'), '2026-12-01')
  assert.deepEqual(scope.previous, { from: '2026-11-10', to: '2026-11-30' })
  assert.equal(dateRange({}, '2024-02-29').days, 29)
  assert.equal(workingDays('2026-12-20', '2026-12-20'), 0)
  assert.equal(workingDays(today, '2026-12-31'), 10)
})

test('four statuses use line values, with historical bookings preserved and no retired outlet names', () => {
  const data = run()
  assert.equal(data.count, 5)
  assert.equal(data.amount, 130)
  assert.equal(data.previous.amount, 26)
  assert.equal(data.catalog.has('closed'), false)
  assert.equal(data.goal.target, 200)
  assert.equal(data.goal.gap, 70)
  assert.equal(data.goal.required, 7)
  assert.equal(data.goal.daily, 130 / 18)
  assert.equal(data.goal.projected, 130 / 18 * 27)
  assert.equal(data.productMix[0].boxes, 10)
  assert.equal(sum(data.pipeline, 'amount'), data.amount)
  assert.equal(sum(data.partners, 'amount'), data.amount)
  assert.equal(run(admin, {}, { statuses: ['Draft'] }).amount, 26)
})

test('active territories and personal financial scope apply before user filters', () => {
  assert.equal(run(rep).count, 3)
  assert.equal(run({ ...rep, roleId: 'nsm' }).count, 4)
  assert.equal(run(rep, { personEmail: admin.email }).count, 0)
  assert.equal(run(rep, { distributorId: 'south' }).count, 0)
  assert.equal(run(rep, { personEmail: 'rep@test', buyStatus:'buyer', outletId:'one', beatDay:'Monday' },
    { distributors:['north'], cities:['Delhi'] }).count, 2)
  assert.equal(run(admin, { beatDay: 'Friday' }).count, 0)
  assert.equal(run(admin, { buyStatus: 'nonbuyer' }).count, 0)
})

test('coverage deduplicates prospect visits, includes both business-hour endpoints and respects outlet activity', () => {
  const data = run(rep, {}, {}, true)
  assert.equal(data.calls, 4)
  assert.equal(data.count, 4)
  assert.equal(data.coverage.visited.length, 3)
  assert.equal(data.coverage.active.length, 4)
  assert.equal(data.coverage.buyers.length, 2)
  assert.equal(data.coverage.dent, 50)
  assert.equal(data.coverage.conversion, 100)
  assert.equal(data.coverage.remote[0].id, 'two')
  assert.equal(data.coverage.untouched[0].id, 'four')
  assert.equal(data.coverage.active[0].converted, 1)
  assert.equal(run(rep, { buyStatus:'nonbuyer' }, {}, true).calls, 1)
})

test('daily report is personal even for admins and uses actual attendance, all calls, and unique buyers', () => {
  const data = fixture()
  const report = todayReport(data, rep, today)
  assert.equal(report.calls, 6)
  assert.equal(report.minutes, 660)
  assert.equal(report.productive, 3)
  assert.equal(report.bottles, report.boxes * 6)
  assert.equal(report.conversion, 50)
  assert.equal(report.strike, report.boxes / 6)
  assert.equal(report.drop, report.boxes / 3)
  assert.equal(todayReport(data, admin, today).count, 1)
  assert.equal(todayReport(data, admin, today).minutes, null)
})

test('trend preserves totals and comparison values at daily, weekly and longer resolutions', () => {
  const data = prepareRecords(createDemoState())
  for (const fromDate of ['2026-12-21','2026-12-01','2026-11-01','2025-01-01']) {
    const report = analytics(data, admin, {}, DEFAULT_SCOPE, dateRange({ fromDate }, today))
    const points = trend(report)
    assert.equal(points.at(-1).to, today)
    assert.equal(points[0].from, fromDate)
    assert.equal(sum(points, 'amount'), report.amount)
    assert.equal(sum(points.map(p => p.prior), 'amount'), report.previous.amount)
  }
})

test('read-only pagination handles a lower server cap, and fails visibly on incomplete or failed pages', async () => {
  const source = Array.from({ length: 1130 }, (_, i) => i)
  const data = await readPages(first => ({
    range: start => ({ data: source.slice(start, start + 200), count: first ? source.length : null })
  }))
  assert.deepEqual(data, source)
  await assert.rejects(readPages(() => ({ range: () => ({ data: [], count: 50 }) })), /Incomplete/)
  await assert.rejects(readPages(() => ({ range: () => ({ error: { message: 'Offline' } }) })), /Offline/)
})

test('live report loader issues only scoped reads and maps nested line items', async () => {
  const log = []
  const records = { distributors: [{distributor_id:'north',status:"'Active'"}], orders: [{ id:7, order_items:[{ product_id:'P',qty:'5',rate:'14' }] }] }
  const client = { from(table) {
    const query = { range: () => ({ data: records[table] || [] }) }
    for (const key of ['select','in','eq','gte','lte','lt','order']) query[key] = (...args) => {
      log.push([table, key, ...args])
      return query
    }
    return query
  }}
  const result = await loadReportData(client, rep, scope, 'sales')
  assert.deepEqual(result.orders[0].lines, [{ productId:'P',qty:5,rate:14 }])
  assert.ok(log.some(([table, method, key, v]) => table === 'orders' && method === 'eq' && key === 'created_by_email' && v === rep.email))
  assert.ok(log.some(([table, method, key, v]) => table === 'orders' && method === 'lt' && v === '2026-12-22T00:00:00+05:30'))
  assert.ok(log.some(([table, method, key]) => table === 'visits' && method === 'in' && key === 'distributor_id'))
})
