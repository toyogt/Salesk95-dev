import { buyingIds } from './decisionEngine.js'
import { isActiveRecord } from './data.js'

export const EMPTY_FILTERS = {
  fromDate: '',
  toDate: '',
  distributorId: '',
  outletId: '',
  personEmail: '',
  buyStatus: '',
  beatDay: '',
}

const lower = (value) => String(value || '').trim().toLowerCase()
const sameId = (left, right) => String(left ?? '') === String(right ?? '')

const inDateRange = (date, filters) => {
  const value = String(date || '').slice(0, 10)
  if (filters.fromDate && (!value || value < filters.fromDate)) return false
  if (filters.toDate && (!value || value > filters.toDate)) return false
  return true
}

const emailMatches = (record, email, users) => {
  if (!email) return true
  const needle = lower(email)
  if ([record.createdByEmail, record.userEmail, record.requestedBy].some((value) => lower(value) === needle)) return true
  const user = users.find((item) => lower(item.email) === needle)
  if (!user) return false
  return record.createdBy === user.name || sameId(record.userId, user.id)
}

export function applyWorkspaceFilters(state, filters, { includeInactiveOutlets = false } = {}) {
  const selectedUser = state.users.find((user) => lower(user.email) === lower(filters.personEmail))
  const activeDistributorIds = new Set(state.distributors.filter(isActiveRecord).map((item) => String(item.id)))
  const outletById = new Map(state.outlets.map((outlet) => [String(outlet.id), outlet]))
  const dimensionsMatch = (record, { includeOutlet = true, includeBeat = true } = {}) => {
    if (filters.distributorId && !sameId(record.distributorId, filters.distributorId)) return false
    if (includeOutlet && filters.outletId && !sameId(record.outletId, filters.outletId)) return false
    if (!emailMatches(record, filters.personEmail, state.users)) return false
    if (includeBeat && filters.beatDay) {
      const outlet = outletById.get(String(record.outletId))
      if (!outlet || outlet.visitDay !== filters.beatDay) return false
    }
    return true
  }

  const ordersInScope = state.orders.filter((order) => inDateRange(order.date, filters) && dimensionsMatch(order))
  const visitsInScope = state.visits.filter((visit) => inDateRange(visit.date, filters) && dimensionsMatch(visit))
  const buyerRange={from:filters.fromDate,to:filters.toDate}
  const buyerOrders=state.orders.filter(order=>inDateRange(order.date,filters) && activeDistributorIds.has(String(order.distributorId)) && emailMatches(order,filters.personEmail,state.users))
  const buyerOutletIds=buyingIds(state.outlets,buyerOrders,state.operations,buyerRange)
  const matchesBuyStatus = (outletId) => {
    if (!filters.buyStatus) return true
    const isBuyer = buyerOutletIds.has(String(outletId))
    return filters.buyStatus === 'buyer' ? isBuyer : !isBuyer
  }

  const outlets = state.outlets.filter((outlet) => {
    if ((!includeInactiveOutlets && !isActiveRecord(outlet)) || !activeDistributorIds.has(String(outlet.distributorId))) return false
    if (filters.distributorId && !sameId(outlet.distributorId, filters.distributorId)) return false
    if (filters.outletId && !sameId(outlet.id, filters.outletId)) return false
    if (filters.beatDay && outlet.visitDay !== filters.beatDay) return false
    if (!matchesBuyStatus(outlet.id)) return false
    return true
  })

  const outletIds = new Set(outlets.map((outlet) => String(outlet.id)))
  const orders = ordersInScope.filter((order) => matchesBuyStatus(order.outletId) && outletIds.has(String(order.outletId)))
  const visits = visitsInScope.filter((visit) => (!visit.outletId || outletIds.has(String(visit.outletId))) && matchesBuyStatus(visit.outletId))
  const distributors = state.distributors.filter((distributor) => isActiveRecord(distributor) && (!filters.distributorId || sameId(distributor.id, filters.distributorId)))
  const users = state.users.filter((user) => {
    if (!isActiveRecord(user, { allowUntracked: true })) return false
    if (filters.personEmail && lower(user.email) !== lower(filters.personEmail)) return false
    if (filters.distributorId && !user.distributors?.some((id) => sameId(id, filters.distributorId)) && !['admin', 'nsm'].includes(user.roleId)) return false
    if (filters.personEmail && selectedUser && !sameId(user.id, selectedUser.id)) return false
    return true
  })
  const attendance = state.attendance.filter((record) =>
    inDateRange(record.date, filters) &&
    dimensionsMatch(record, { includeOutlet: false, includeBeat: false }))
  const inventory = state.inventory.filter((row) => !filters.distributorId || sameId(row.distributorId, filters.distributorId))
  const stockRequests = state.stockRequests.filter((request) =>
    inDateRange(request.date, filters) && dimensionsMatch(request, { includeOutlet: false, includeBeat: false }))
  const inventoryTransactions = (state.inventoryTransactions || []).filter((transaction) =>
    inDateRange(transaction.date, filters) && dimensionsMatch(transaction, { includeOutlet: false, includeBeat: false }))
  const salesTargets = (state.salesTargets || []).filter((row) => !filters.distributorId || sameId(row.distributorId, filters.distributorId))

  return { ...state, buyerRange, buyerOrders, distributors, users, outlets, orders, visits, attendance, inventory, stockRequests, inventoryTransactions, salesTargets }
}

export function countWorkspaceFilters(filters) {
  const { fromDate, toDate, ...dimensions } = filters
  return Number(Boolean(fromDate || toDate)) + Object.values(dimensions).filter(Boolean).length
}

export function describeWorkspaceFilters(filters, state) {
  const parts = []
  if (filters.fromDate || filters.toDate) parts.push(`${filters.fromDate || 'Any date'} → ${filters.toDate || 'Any date'}`)
  if (filters.distributorId) parts.push(state.distributors.find((item) => sameId(item.id, filters.distributorId))?.name || filters.distributorId)
  if (filters.outletId) parts.push(state.outlets.find((item) => sameId(item.id, filters.outletId))?.name || filters.outletId)
  if (filters.personEmail) parts.push(state.users.find((item) => lower(item.email) === lower(filters.personEmail))?.email || filters.personEmail)
  if (filters.buyStatus) parts.push(filters.buyStatus === 'buyer' ? 'Buyer outlets' : 'Non-buyer outlets')
  if (filters.beatDay) parts.push(`Beat: ${filters.beatDay}`)
  return parts
}
