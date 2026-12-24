import test from 'node:test'
import assert from 'node:assert/strict'
import { createSeedState, isActiveRecord, todayISO } from '../src/data.js'
import { currentWeekDays, getBeatPlanForDate, isOutletOnBeat } from '../src/beatPlan.js'
import { applyWorkspaceFilters, countWorkspaceFilters, EMPTY_FILTERS } from '../src/filterState.js'

test('filter count treats from and to dates as one range control', () => {
  assert.equal(countWorkspaceFilters(EMPTY_FILTERS), 0)
  assert.equal(countWorkspaceFilters({ ...EMPTY_FILTERS, fromDate: '2026-12-01', toDate: '2026-12-31', distributorId: 'D1' }), 2)
})

test('combined date, distributor, outlet, email, buying, and beat filters select matching activity', () => {
  const state = createSeedState()
  const today = todayISO()
  const view = applyWorkspaceFilters(state, {
    ...EMPTY_FILTERS,
    fromDate: today,
    toDate: today,
    distributorId: 'MANJU-GURAGON',
    outletId: 'OUT-1001',
    personEmail: 'KARAN.SINGH@K95FOODS.COM',
    buyStatus: 'buyer',
    beatDay: 'Monday',
  })
  assert.deepEqual(view.orders.map((item) => item.id), ['ORD-2601'])
  assert.deepEqual(view.visits.map((item) => item.id), ['VIS-8801'])
  assert.deepEqual(view.outlets.map((item) => item.id), ['OUT-1001'])
  assert.deepEqual(view.attendance.map((item) => item.userId), ['U-003'])
  assert.equal(view.users.length, 1)
})

test('date, distributor, and email filters also scope stock transactions', () => {
  const state = createSeedState()
  const today = todayISO()
  state.inventoryTransactions = [
    { id: 'T1', date: today, distributorId: 'MANJU-GURAGON', createdByEmail: 'karan.sharma@k95foods.com' },
    { id: 'T2', date: today, distributorId: 'TALWAR-DELHI', createdByEmail: 'karan.sharma@k95foods.com' },
    { id: 'T3', date: '2026-01-01', distributorId: 'MANJU-GURAGON', createdByEmail: 'karan.sharma@k95foods.com' },
    { id: 'T4', date: today, distributorId: 'MANJU-GURAGON', createdByEmail: 'other@k95foods.com' },
  ]
  const view = applyWorkspaceFilters(state, { ...EMPTY_FILTERS, fromDate: today, toDate: today, distributorId: 'MANJU-GURAGON', personEmail: 'karan.sharma@k95foods.com' })
  assert.deepEqual(view.inventoryTransactions.map((item) => item.id), ['T1'])
})

test('date filters keep no-activity outlets in non-buyer results', () => {
  const state = createSeedState()
  const view = applyWorkspaceFilters(state, {
    ...EMPTY_FILTERS,
    fromDate: todayISO(),
    toDate: todayISO(),
    distributorId: 'MANJU-GURAGON',
    buyStatus: 'nonbuyer',
  })
  const outletIds = new Set(view.outlets.map((item) => item.id))
  assert.equal(outletIds.has('OUT-1001'), false)
  assert.equal(outletIds.has('OUT-1002'), true)
  assert.equal(outletIds.has('OUT-1006'), true)
  assert.equal(view.orders.length, 0)
})

test('inactive records are distinguishable while untracked live users remain eligible', () => {
  assert.equal(isActiveRecord({ status: 'Active' }), true)
  assert.equal(isActiveRecord({ status: 'Inactive' }), false)
  assert.equal(isActiveRecord({ status: 'Not tracked here' }, { allowUntracked: true }), true)
  assert.equal(isActiveRecord({ status: 'Suspended' }, { allowUntracked: true }), false)
})

test('outlet lists hide inactive distributors and outlets until the outlet page opts in', () => {
  const state = createSeedState()
  const defaultView = applyWorkspaceFilters(state, EMPTY_FILTERS)
  const outletAdminView = applyWorkspaceFilters(state, EMPTY_FILTERS, { includeInactiveOutlets: true })
  assert.equal(defaultView.outlets.some((item) => item.id === 'OUT-1007'), false)
  assert.equal(outletAdminView.outlets.some((item) => item.id === 'OUT-1007'), true)
  assert.equal(outletAdminView.outlets.some((item) => item.distributorId === 'BARA-CHENNAI'), false)
})

test('inactive account profiles are removed from filtered team views', () => {
  const state = createSeedState()
  const view = applyWorkspaceFilters(state, EMPTY_FILTERS)
  assert.equal(view.users.some((item) => item.id === 'U-005'), false)
  assert.equal(view.users.some((item) => item.id === 'U-003'), true)
})

test('custom salesperson beat rules select the right day and distributor', () => {
  const date = '2026-12-21'
  const rules = [{ user_email: 'karan@example.com', week_parity: 1, cycle_weeks: 2, anchor_monday: date, visit_days: ['Monday'], distributor_ids: ['MANJU-GURAGON'], is_active: true }]
  assert.equal(getBeatPlanForDate(rules, 'Karan@example.com', date).active, true)
  assert.equal(isOutletOnBeat({ distributorId: 'MANJU-GURAGON', visitDay: 'Monday' }, rules, 'Karan@example.com', date), true)
  assert.equal(isOutletOnBeat({ distributorId: 'TALWAR-DELHI', visitDay: 'Monday' }, rules, 'Karan@example.com', date), false)
  assert.equal(isOutletOnBeat({ distributorId: 'MANJU-GURAGON', visitDay: 'Tuesday' }, rules, 'Karan@example.com', date), false)
  assert.equal(getBeatPlanForDate(rules, 'Karan@example.com', '2026-12-28').active, false)
})

test('unconfigured beat rules fall back to assigned visit days and omit Sundays', () => {
  assert.equal(isOutletOnBeat({ distributorId: 'D1', visitDay: 'Flexible' }, [], 'seller@example.com', '2026-12-21'), true)
  assert.equal(isOutletOnBeat({ distributorId: 'D1', visitDay: 'Tuesday' }, [], 'seller@example.com', '2026-12-21'), false)
  assert.equal(getBeatPlanForDate([], 'seller@example.com', '2026-12-27').active, false)
  assert.equal(currentWeekDays('2026-12-23').map((item) => item.date).join(','), '2026-12-21,2026-12-22,2026-12-23,2026-12-24,2026-12-25,2026-12-26')
})
