import { readPages } from './reportData.js'
import { createClient } from '@supabase/supabase-js'
import { createSeedState, MODULES } from './data.js'
import { createSalesTransport } from './salesTransport.js'

const hosted = globalThis.K95_SALES_CONFIG
const project = hosted ? hosted.url : import.meta.env.VITE_SUPABASE_URL
const publicKey = hosted ? hosted.key : import.meta.env.VITE_SUPABASE_ANON_KEY
const configured = Boolean(project && publicKey)
export const previewOnly = !configured && import.meta.env.MODE === 'hosted'
const SUPABASE_URL = project || 'https://demo.invalid'
const SUPABASE_ANON_KEY = publicKey || 'demo'

function requireConnectionSettings() {
  if (!configured) throw new Error('For live sign-in, configure server/.env and restart the servers. The isolated demo is available without setup.')
}

const transport = createSalesTransport({
  project: SUPABASE_URL,
  publicKey: SUPABASE_ANON_KEY,
  origin: window.location.origin,
  request: (url, options) => window.fetch(url, options)
})
export async function checkConnection(force) {
  requireConnectionSettings()
  return transport.checkConnection(force)
}

async function fetchSales(url, options) {
  requireConnectionSettings()
  return transport.fetchSales(url, options)
}

let preferredAuthStorage = 'localStorage'

const authStorage = {
  getItem(key) {
    const primary = window[preferredAuthStorage]
    const secondary = window[preferredAuthStorage === 'localStorage' ? 'sessionStorage' : 'localStorage']
    const value = primary.getItem(key)
    if (value !== null) return value
    const fallback = secondary.getItem(key)
    if (fallback !== null) preferredAuthStorage = preferredAuthStorage === 'localStorage' ? 'sessionStorage' : 'localStorage'
    return fallback
  },
  setItem(key, value) {
    window[preferredAuthStorage].setItem(key, value)
    window[preferredAuthStorage === 'localStorage' ? 'sessionStorage' : 'localStorage'].removeItem(key)
  },
  removeItem(key) {
    window.localStorage.removeItem(key)
    window.sessionStorage.removeItem(key)
  },
}

export function setAuthPersistence(remember) {
  preferredAuthStorage = remember ? 'localStorage' : 'sessionStorage'
}

export const supabase = previewOnly ? null : createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, storage: authStorage },
  global: { fetch: fetchSales },
})

function fail(error) {
  if (error) throw new Error(error.message || String(error))
}

async function rows(table, query = (request) => request) {
  const { data, error } = await query(supabase.from(table).select('*'))
  fail(error)
  return data || []
}

const normalizedRole = (value) => String(value || 'viewer').trim().toLowerCase()
const unquoteStatus = (value) => String(value || 'Active').replace(/^'+|'+$/g, '')
const number = (value) => Number(value) || 0
const timeText = (value) => value
  ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(value))
  : ''
const dateIST = (value) => value
  ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
  : ''

function makeRoleRows(accessRows) {
  const seed = createSeedState().roles
  return seed.map((role) => {
    const match = accessRows.find((row) => normalizedRole(row.role_name) === role.id)
    const permissions = match?.tile_permissions || role.permissions
    return {
      ...role,
      permissions: Object.fromEntries(MODULES.map((module) => [module.id, permissions[module.id] || { access: 'none', export: false }])),
    }
  })
}

export async function loadLiveState(session) {
  if (!session?.user?.id || !session.user.email) throw new Error('Sign in with a valid K95 account to continue.')

  const [accessRows, distributors, outletRows, productRows, orderRows, itemRows, visitRows, visitItemRows, attendanceRows, inventoryRows, requestRows, targetRows, transactionRows] = await Promise.all([
    rows('access_manager'),
    rows('distributors'),
    readPages(first=>supabase.from('outlets').select('*',first?{count:'exact'}:{}).order('outlet_id')),
    rows('products'),
    rows('orders', (request) => request.order('created_at', { ascending: false }).limit(1000)),
    rows('order_items'),
    rows('visits', (request) => request.order('visit_date', { ascending: false }).limit(1000)),
    rows('visit_products'),
    rows('attendance_records', (request) => request.order('attendance_date', { ascending: false }).limit(1000)),
    rows('distributor_inventory'),
    rows('distributor_stock_requests', (request) => request.order('created_at', { ascending: false }).limit(1000)),
    rows('sales_targets'),
    rows('inventory_transactions', (request) => request.order('created_at', { ascending: false }).limit(1000)).catch(() => []),
  ])
  let beatRuleRows = []
  try {
    beatRuleRows = await rows('salesperson_beat_rules', (request) => request.eq('is_active', true))
  } catch {
    // The legacy order and visit pages already fall back to outlet visit_day when beat rules are unavailable.
  }

  const email = session.user.email.toLowerCase()
  const ownAccess = accessRows.find((row) => String(row.user_email || '').toLowerCase() === email)
  if (!ownAccess) throw new Error('Your account has no Sales access profile. Ask a K95 administrator to add your access profile.')

  const users = accessRows.map((row) => ({
    id: String(row.id),
    profileId: row.id,
    authId: String(row.user_email || '').toLowerCase() === email ? session.user.id : null,
    name: row.full_name || (String(row.user_email || '').split('@')[0] || 'K95 user').replace(/[._-]/g, ' '),
    email: row.user_email,
    roleId: normalizedRole(row.role_name),
    city: row.city || '',
    distributors: row.distributor_ids || [],
    status: row.tile_permissions?.account_control?.suspended_until && new Date(row.tile_permissions.account_control.suspended_until) > new Date() ? 'Suspended' : 'Not tracked here',
    suspendedUntil: row.tile_permissions?.account_control?.suspended_until || null,
    suspensionReason: row.tile_permissions?.account_control?.suspension_reason || '',
    lastActive: '—',
    overrides: row.tile_permissions || {},
  }))
  const currentUser = users.find((user) => user.id === String(ownAccess.id))
  currentUser.authId = session.user.id
  currentUser.name = ownAccess.full_name || session.user.user_metadata?.full_name || currentUser.name

  const distributorMap = new Map(distributors.map((row) => [row.distributor_id, row]))
  const userByEmail = new Map(users.map((user) => [String(user.email || '').toLowerCase(), user]))
  const productMap = new Map(productRows.map((row) => [row.product_id, row]))
  const openingByInventory = new Map()
  for (const row of [...transactionRows].reverse()) {
    const key = `${row.distributor_id}\u0000${row.product_id}`
    if (!openingByInventory.has(key)) openingByInventory.set(key, number(row.previous_balance))
  }
  const inventory = inventoryRows.map((row) => ({
    id: row.id,
    productId: row.product_id,
    distributorId: row.distributor_id,
    onHand: number(row.quantity_on_hand),
    reorder: row.reorder_level ? number(row.reorder_level) : 5,
    updatedAt: row.updated_at || '',
    opening: openingByInventory.get(`${row.distributor_id}\u0000${row.product_id}`) ?? number(row.quantity_on_hand),
  }))
  const products = productRows.map((row) => ({
    id: row.product_id,
    name: row.product_name,
    category: row.product_type || 'Other',
    pack: row.pack_size || '',
    rate: number(row.case_rate),
    erpItemId: row.erp_item_id || '',
    packSize: row.pack_size || '',
    stock: inventory.filter((item) => item.productId === row.product_id).reduce((total, item) => total + item.onHand, 0),
    status: unquoteStatus(row.status),
  }))
  const orderItemsById = new Map()
  for (const row of itemRows) {
    const lines = orderItemsById.get(row.order_id) || []
      lines.push({ databaseId: row.id, productId: row.product_id, qty: number(row.qty), rate: number(row.rate) })
    orderItemsById.set(row.order_id, lines)
  }
  const orders = orderRows.map((row) => {
    const lines = orderItemsById.get(row.id) || (Array.isArray(row.items) ? row.items.map((item) => ({ productId: item.product_id, qty: number(item.qty), rate: number(item.rate) })) : [])
    const actor = userByEmail.get(String(row.created_by_email || '').toLowerCase())
    return {
      id: row.order_number || row.id,
      databaseId: row.id,
      outletId: row.outlet_id,
      distributorId: row.distributor_id,
      createdBy: actor?.name || row.created_by_email || 'Unknown user',
      createdByEmail: row.created_by_email,
      date: dateIST(row.created_at),
      status: row.order_status,
      fulfillment: row.fulfillment_type,
      total: lines.reduce((sum, line) => sum + line.qty * line.rate, 0),
      lines,
      comment: row.comment || '',
      deliveryDate: row.delivery_date || '',
      deliveryRemarks: row.delivery_remarks || '',
      fulfilledByDistributorId: row.fulfilled_by_distributor_id || '',
      inventoryDeducted: Boolean(row.inventory_deducted),
    }
  })
  const reservedByInventory = new Map()
  for (const order of orders.filter((item) => ['Draft', 'Pending'].includes(item.status))) {
    const distributorId = order.fulfilledByDistributorId || order.distributorId
    for (const line of order.lines || []) {
      const key = `${distributorId}\u0000${line.productId}`
      reservedByInventory.set(key, (reservedByInventory.get(key) || 0) + number(line.qty))
    }
  }
  for (const item of inventory) item.reserved = reservedByInventory.get(`${item.distributorId}\u0000${item.productId}`) || 0
  const visitProductsById = new Map()
  for (const row of visitItemRows) {
    const counts = visitProductsById.get(row.visit_id) || []
    counts.push({ productId: row.product_id, quantity: number(row.quantity_on_hand) })
    visitProductsById.set(row.visit_id, counts)
  }
  const visits = visitRows.map((row) => ({
    id: row.id,
    outletId: row.outlet_id,
    distributorId: row.distributor_id,
    createdBy: userByEmail.get(String(row.created_by_email || '').toLowerCase())?.name || row.created_by_email || 'Unknown user',
    createdByEmail: row.created_by_email,
    date: row.visit_date,
    type: row.visit_type,
    notes: row.notes || '',
    status: 'Completed',
    location: [row.latitude, row.longitude].filter((value) => value !== null && value !== undefined).join(', '),
    mapUrl: row.location_map_url || row.new_outlet_location_url || '',
    photos: row.photo_urls || [],
    stockCounts: visitProductsById.get(row.id) || [],
    checklist: { shelf: Boolean(row.eye_level_placement), stock: Boolean(row.stock_check), pricing: false, promotion: Boolean(row.share_visi_pic) },
    newOutletName: row.new_outlet_name || '',
    newOutletType: row.new_outlet_type || '',
    newOutletContact: row.new_outlet_contact || '',
    newOutletEmail: row.new_outlet_email || '',
    newOutletLocation: row.new_outlet_location || '',
  }))
  const attendance = attendanceRows.map((row) => ({
    id: String(row.id),
    databaseId: row.id,
    userId: userByEmail.get(String(row.user_email || '').toLowerCase())?.id || row.user_email,
    userEmail: row.user_email,
    date: row.attendance_date,
    status: row.status,
    checkIn: timeText(row.check_in_time),
    checkOut: timeText(row.check_out_time),
    checkInTime: row.check_in_time,
    checkOutTime: row.check_out_time,
    checkInPhoto: row.check_in_photo_url || '',
    checkOutPhoto: row.check_out_photo_url || '',
    checkInLocation: row.check_in_location || '',
    checkOutLocation: row.check_out_location || '',
    checkInMapUrl: row.check_in_map_url || '',
    checkOutMapUrl: row.check_out_map_url || '',
    comments: row.comments || '',
    distributorId: row.distributor_id,
    route: row.beat_route || '',
    leaveReason: row.leave_reason || '',
    leaveFromDate: row.leave_from_date || '',
    leaveToDate: row.leave_to_date || '',
  }))
  const outlets = outletRows.map((row) => ({
    id: row.outlet_id,
    name: row.outlet_name || 'Unnamed outlet',
    distributorId: row.distributor_id,
    type: row.outlet_type || 'Other',
    city: row.location || distributorMap.get(row.distributor_id)?.city || '',
    visitDay: row.visit_day || 'Flexible',
    status: unquoteStatus(row.status),
    phone: row.Contact === null ? '' : String(row.Contact || ''),
    email: row['Email ID'] || '',
    mapUrl: row.location_url || '',
    latitude:row.latitude, longitude:row.longitude,
  }))
  const distributorRows = distributors.map((row) => ({
    id: row.distributor_id,
    name: row.distributor_name,
    city: row.city || '',
    gstin: row.GSTIN || '',
    status: unquoteStatus(row.status),
  }))
  const stockRequests = requestRows.map((row) => ({
    id: String(row.id),
    distributorId: row.distributor_id,
    productId: row.product_id,
    units: number(row.quantity_added),
    quantity: number(row.quantity_added),
    status: row.status || 'Pending',
    requestedBy: row.requested_by_email || '',
    createdBy: userByEmail.get(String(row.requested_by_email || '').toLowerCase())?.name || row.requested_by_email || '',
    notes: row.notes || '',
    date: dateIST(row.created_at),
  }))
  const inventoryTransactions = transactionRows.map((row) => ({
    id: String(row.id),
    databaseId: row.id,
    distributorId: row.distributor_id,
    productId: row.product_id,
    type: row.transaction_type,
    quantity: number(row.quantity),
    previousBalance: number(row.previous_balance),
    newBalance: number(row.new_balance),
    referenceType: row.reference_type || '',
    referenceId: row.reference_id || '',
    createdAt: row.created_at || '',
    notes: row.notes || '',
    createdByEmail: row.created_by_email || '',
    date: dateIST(row.created_at),
  }))
  const activity = [
    ...orders.slice(0, 15).map((order) => ({ id: `order-${order.id}`, action: `Order ${order.status}`, detail: `${order.id} · ${order.createdBy}`, by: order.createdBy, time: order.date, kind: 'order' })),
    ...visits.slice(0, 15).map((visit) => ({ id: `visit-${visit.id}`, action: 'Visit recorded', detail: `${visit.newOutletName || visit.outletId || 'New outlet'} · ${visit.type}`, by: visit.createdBy, time: visit.date, kind: 'visit' })),
  ].sort((a, b) => String(b.time).localeCompare(String(a.time))).slice(0, 30)

  return {
    roles: makeRoleRows(accessRows),
    users,
    beatRules: beatRuleRows,
    distributors: distributorRows,
    outlets,
    products,
    orders,
    visits,
    attendance,
    inventory,
    salesTargets: targetRows.map((row) => ({ distributorId: row.distributor_id, month: row.target_month, amount: number(row.target_amount) })),
    automation: { enabled: false, cutoff: '18:00', quietMinutes: 120, evidence: ['visit', 'order'], dryRunOnly: true, notifyAdmin: true },
    integrations: { whatsapp: { configured: false, sender: '', events: [] }, email: { configured: false, sender: '', events: [] } },
    notifications: [],
    activity,
    stockRequests,
    inventoryTransactions,
  }
}

export function makeOutletId(name) {
  const prefix = String(name || '').replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() || 'OUTLET'
  const suffix = globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 4).toUpperCase() || Math.random().toString(36).slice(2, 6).toUpperCase()
  return `${prefix}-${suffix}`
}

async function uploadPhoto(file, session, label) {
  if (!(file instanceof File)) return file
  const userId = session?.user?.id
  if (!userId) throw new Error('Your session expired. Sign in again before uploading photos.')
  let uploadFile = file
  let contentType = file.type || 'image/jpeg'
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, 1440 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close?.()
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.72))
    if (blob) { uploadFile = blob; contentType = 'image/webp' }
  } catch { /* Keep the original selected photo if browser compression is unavailable. */ }
  const year = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric' }).format(new Date())
  const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', month: '2-digit' }).format(new Date())
  const unique = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`
  const objectPath = `${userId}/${year}/${month}/${label}-${unique}.${contentType === 'image/webp' ? 'webp' : 'jpg'}`
  const { error } = await supabase.storage.from('attendance_photos').upload(objectPath, uploadFile, { cacheControl: '3600', contentType, upsert: false })
  fail(error)
  return supabase.storage.from('attendance_photos').getPublicUrl(objectPath).data.publicUrl
}

function byId(items) { return new Map(items.map((item) => [String(item.id), item])) }
function changed(a, b) { return JSON.stringify(a) !== JSON.stringify(b) }

export async function persistLiveDiff(previous, next, session) {
  const previousOutlets = byId(previous.outlets)
  const previousOrders = byId(previous.orders)
  const previousVisits = byId(previous.visits)
  const previousAttendance = byId(previous.attendance)
  const previousRequests = byId(previous.stockRequests)
  const previousInventory = new Map((previous.inventory || []).map((item) => [`${item.distributorId}\u0000${item.productId}`, item]))
  const previousTransactions = byId(previous.inventoryTransactions || [])

  for (const outlet of next.outlets) {
    const old = previousOutlets.get(String(outlet.id))
    if (!old) {
      const { error } = await supabase.from('outlets').insert({
        outlet_id: outlet.id,
        outlet_name: outlet.name,
        distributor_id: outlet.distributorId,
        outlet_type: outlet.type,
        status: outlet.status || 'Active',
        visit_day: outlet.visitDay || null,
        location: outlet.city || null,
        Contact: outlet.phone ? Number(outlet.phone) : null,
        'Email ID': outlet.email || null,
        location_url: outlet.mapUrl || null,
      })
      fail(error)
    } else if (old.status !== outlet.status) {
      const { error } = await supabase.from('outlets').update({ status: outlet.status }).eq('outlet_id', outlet.id)
      fail(error)
    }
  }

  for (const order of next.orders) {
    const old = previousOrders.get(String(order.id))
    if (!old) {
      const employeeResult = await supabase.from('users').select('employee_id').eq('email_id', session.user.email).maybeSingle()
      const userId = (!employeeResult.error && employeeResult.data?.employee_id) || order.distributorId
      const items = order.lines.map((line) => ({ product_id: line.productId, qty: Number(line.qty), rate: Number(line.rate) }))
      const { data, error } = await supabase.from('orders').insert({
        order_number: order.orderNumber || order.id,
        user_id: userId,
        distributor_id: order.distributorId,
        outlet_id: order.outletId,
        comment: order.comment || null,
        fulfillment_type: order.fulfillment,
        order_status: order.status || 'Draft',
        created_by_email: session.user.email,
        items,
      }).select('id').single()
      fail(error)
      order.databaseId = data.id
      if (items.length) {
        const { data: savedItems, error: itemError } = await supabase.from('order_items').insert(items.map((item) => ({ ...item, order_id: data.id }))).select('id,product_id')
        fail(itemError)
        for (const line of order.lines) line.databaseId = savedItems.find((item) => item.product_id === line.productId)?.id
      }
    } else {
      const dbId = order.databaseId || old.databaseId
      if (!dbId) throw new Error(`Order ${order.id} has no database ID. Refresh the order list and try again.`)
      if (old.status !== order.status) {
        if (!['Draft', 'Pending'].includes(old.status)) throw new Error(`Order ${order.id} is no longer open. Refresh the order list.`)
        if (order.status === 'Delivered') {
          if (order.fulfillment === 'Self Serving' && normalizedRole(session.user?.user_metadata?.role) !== 'admin') {
            const access = previous.users.find((user) => user.authId === session.user.id)
            if (normalizedRole(access?.roleId) !== 'admin') throw new Error('Only an administrator can use Self Fulfilment.')
          }
          if (order.fulfillment !== old.fulfillment && !old.inventoryDeducted) {
            const { error: fulfillmentError } = await supabase.from('orders').update({
              fulfillment_type: order.fulfillment,
              fulfilled_by_distributor_id: order.fulfillment === 'Self Serving' ? null : order.fulfilledByDistributorId || null,
            }).eq('id', dbId).eq('order_status', old.status)
            fail(fulfillmentError)
          } else if (order.fulfilledByDistributorId !== old.fulfilledByDistributorId && !old.inventoryDeducted) {
            const { error: fulfilledByError } = await supabase.from('orders').update({ fulfilled_by_distributor_id: order.fulfilledByDistributorId || null }).eq('id', dbId).eq('order_status', old.status)
            fail(fulfilledByError)
          }
          const { error } = await supabase.rpc('mark_own_draft_order_delivered', {
            p_order_id: dbId,
            p_delivery_date: order.deliveryDate || null,
            p_delivery_remarks: order.deliveryRemarks || null,
          })
          fail(error)
        } else {
          const { data, error } = await supabase.from('orders').update({ order_status: order.status }).eq('id', dbId).eq('order_status', old.status).select('id')
          fail(error)
          if (!data?.length) throw new Error(`Order ${order.id} changed before this update. Refresh and try again.`)
        }
      }

      const headerChanges = {}
      if (old.comment !== order.comment) headerChanges.comment = order.comment || null
      if (old.fulfillment !== order.fulfillment && order.status !== 'Delivered' && !old.inventoryDeducted) headerChanges.fulfillment_type = order.fulfillment
      if (Object.keys(headerChanges).length) {
        const { error } = await supabase.from('orders').update(headerChanges).eq('id', dbId).eq('order_status', order.status)
        fail(error)
      }

      const priorLines = new Map((old.lines || []).map((line) => [String(line.productId), line]))
      const currentLines = new Map((order.lines || []).filter((line) => Number(line.qty) > 0).map((line) => [String(line.productId), line]))
      for (const [productId, line] of priorLines) {
        const nextLine = currentLines.get(productId)
        if (!nextLine && line.databaseId) {
          const { error } = await supabase.from('order_items').delete().eq('id', line.databaseId)
          fail(error)
        } else if (nextLine && (line.qty !== nextLine.qty || line.rate !== nextLine.rate) && line.databaseId) {
          const { error } = await supabase.from('order_items').update({ qty: Number(nextLine.qty), rate: Number(nextLine.rate) }).eq('id', line.databaseId)
          fail(error)
        }
      }
      for (const [productId, line] of currentLines) {
        if (priorLines.has(productId)) continue
        const { data, error } = await supabase.from('order_items').insert({ order_id: dbId, product_id: line.productId, qty: Number(line.qty), rate: Number(line.rate) }).select('id').single()
        fail(error)
        line.databaseId = data.id
      }
    }
  }

  for (const visit of next.visits) {
    if (previousVisits.has(String(visit.id))) continue
    const photoUrls = await Promise.all((visit.photos || []).map((file) => uploadPhoto(file, session, 'visit')))
    const position = String(visit.location || '').split(',').map((part) => Number(part.trim()))
    const hasPosition = position.length === 2 && position.every(Number.isFinite)
    const visitType = ({ 'Order follow-up': 'Follow-up', Collection: 'Other', 'New outlet': 'New Outlet' })[visit.type] || visit.type
    const { data, error } = await supabase.from('visits').insert({
      distributor_id: visit.distributorId,
      outlet_id: visit.outletId || null,
      visit_date: visit.date,
      visit_type: visitType,
      notes: visit.notes || null,
      latitude: hasPosition ? position[0] : null,
      longitude: hasPosition ? position[1] : null,
      location_map_url: visit.mapUrl || null,
      created_by_email: session.user.email,
      photo_urls: photoUrls,
      stock_check: Boolean(visit.checklist?.stock),
      eye_level_placement: Boolean(visit.checklist?.shelf),
      share_visi_pic: Boolean(visit.checklist?.promotion),
      new_outlet_name: visit.newOutletName || null,
      new_outlet_contact: visit.newOutletContact || null,
      new_outlet_email: visit.newOutletEmail || null,
      new_outlet_type: visit.newOutletType || null,
      new_outlet_location: visit.newOutletLocation || null,
      new_outlet_location_url: visit.newOutletLocationUrl || null,
    }).select('id').single()
    fail(error)
    const productRows = (visit.stockCounts || []).filter((row) => Number(row.quantity) >= 0).map((row) => ({
      visit_id: data.id,
      product_id: row.productId,
      product_name: next.products.find((product) => product.id === row.productId)?.name || row.productId,
      quantity_on_hand: Number(row.quantity),
    }))
    if (productRows.length) {
      const { error: productError } = await supabase.from('visit_products').insert(productRows)
      fail(productError)
    }
  }

  for (const record of next.attendance) {
    const old = previousAttendance.get(String(record.id))
    if (!old) {
      const { data: existing, error: duplicateCheckError } = await supabase.from('attendance_records').select('id').eq('user_email', record.userEmail || session.user.email).eq('attendance_date', record.date).limit(1).maybeSingle()
      fail(duplicateCheckError)
      if (existing) throw new Error(`Attendance for ${record.date} already exists. Refresh your attendance page.`)
      const isLeave = record.status === 'leave'
      const photoUrl = record.checkInPhoto ? await uploadPhoto(record.checkInPhoto, session, 'check-in') : null
      const { data, error } = await supabase.from('attendance_records').insert({
        user_id: session.user.id,
        user_email: session.user.email,
        attendance_date: record.date,
        status: record.status,
        distributor_id: record.distributorId || null,
        beat_route: record.route || null,
        check_in_time: record.checkInTime || (isLeave ? null : new Date().toISOString()),
        check_in_map_url: record.checkInMapUrl || null,
        check_in_location: record.checkInLocation || null,
        check_in_photo_url: photoUrl,
        comments: record.comments || null,
        leave_from_date: isLeave ? record.date : null,
        leave_to_date: isLeave ? record.leaveToDate || record.date : null,
        leave_reason: isLeave ? record.leaveReason || null : null,
        is_draft: false,
        submitted_at: new Date().toISOString(),
      }).select('id').single()
      fail(error)
      record.databaseId = data.id
    } else if (old.checkOut !== record.checkOut || old.checkOutPhoto !== record.checkOutPhoto || old.checkOutLocation !== record.checkOutLocation || old.comments !== record.comments) {
      const photoUrl = record.checkOutPhoto instanceof File ? await uploadPhoto(record.checkOutPhoto, session, 'check-out') : record.checkOutPhoto || null
      let query = supabase.from('attendance_records').update({
        check_out_time: record.checkOutTime || new Date().toISOString(),
        check_out_map_url: record.checkOutMapUrl || null,
        check_out_location: record.checkOutLocation || null,
        check_out_photo_url: photoUrl,
        comments: record.comments || null,
        is_draft: false,
      })
      query = record.databaseId ? query.eq('id', record.databaseId) : query.eq('user_email', record.userEmail || session.user.email).eq('attendance_date', record.date)
      const { error } = await query
      fail(error)
    }
  }

  for (const request of next.stockRequests) {
    if (previousRequests.has(String(request.id))) continue
    const { error } = await supabase.from('distributor_stock_requests').insert({
      distributor_id: request.distributorId,
      product_id: request.productId,
      quantity_added: Number(request.quantity ?? request.units),
      status: 'Pending',
      requested_by_email: session.user.email,
      notes: request.notes || null,
    })
    fail(error)
  }

  for (const item of next.inventory || []) {
    const key = `${item.distributorId}\u0000${item.productId}`
    const old = previousInventory.get(key)
    if (!old) {
      const { error } = await supabase.from('distributor_inventory').upsert({
        distributor_id: item.distributorId,
        product_id: item.productId,
        quantity_on_hand: Number(item.onHand) || 0,
        updated_at: new Date().toISOString(),
      }, { onConflict: 'distributor_id, product_id' })
      fail(error)
      continue
    }
    const patch = {}
    if (Number(old.onHand) !== Number(item.onHand)) patch.quantity_on_hand = Number(item.onHand)
    if (Number(old.reorder) !== Number(item.reorder)) patch.reorder_level = Number(item.reorder)
    if (!Object.keys(patch).length) continue
    patch.updated_at = new Date().toISOString()
    let query = supabase.from('distributor_inventory').update(patch).eq('distributor_id', item.distributorId).eq('product_id', item.productId)
    if (Number(old.onHand) !== Number(item.onHand)) query = query.eq('quantity_on_hand', Number(old.onHand))
    const { data, error } = await query.select('product_id')
    fail(error)
    if (!data?.length) throw new Error(`Stock for ${item.productId} changed in another session. Refresh and retry.`)
  }

  for (const transaction of next.inventoryTransactions || []) {
    if (previousTransactions.has(String(transaction.id))) continue
    const { data, error } = await supabase.from('inventory_transactions').insert({
      distributor_id: transaction.distributorId,
      product_id: transaction.productId,
      transaction_type: transaction.type,
      quantity: Number(transaction.quantity),
      previous_balance: Number(transaction.previousBalance),
      new_balance: Number(transaction.newBalance),
      reference_type: transaction.referenceType || null,
      reference_id: transaction.referenceId || null,
      notes: transaction.notes || null,
      created_by_email: session.user.email,
      created_at: transaction.createdAt || new Date().toISOString(),
    }).select('id').single()
    fail(error)
    transaction.databaseId = data.id
  }

  const previousProducts = byId(previous.products)
  for (const product of next.products || []) {
    const old = previousProducts.get(String(product.id))
    if (old && old.erpItemId !== product.erpItemId) {
      const { error } = await supabase.from('products').update({ erp_item_id: product.erpItemId || null }).eq('product_id', product.id)
      fail(error)
    }
  }

  const previousUsers = byId(previous.users)
  for (const user of next.users) {
    const old = previousUsers.get(String(user.id))
    if (!old) {
      const { data:created, error } = await supabase.from('access_manager').insert({
        user_email: user.email,
        full_name: user.name,
        role_name: user.roleId,
        city: user.city || null,
        distributor_ids: user.distributors || [],
        tile_permissions: user.overrides || {},
      }).select('id').single()
      fail(error)
      user.profileId=created.id
      continue
    }
    if (old.status !== user.status || old.suspendedUntil !== user.suspendedUntil || old.suspensionReason !== user.suspensionReason) {
      const accountControl = {
        ...(old.overrides?.account_control || {}),
        suspended_until: user.status === 'Suspended' ? user.suspendedUntil || new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString() : null,
        suspension_reason: user.status === 'Suspended' ? user.suspensionReason || '' : null,
        suspended_by: session.user.email,
        suspended_at: new Date().toISOString(),
      }
      user.overrides = { ...(user.overrides || {}), account_control: accountControl }
    }
    if (old.roleId !== user.roleId || old.city !== user.city || changed(old.distributors, user.distributors) || changed(old.overrides, user.overrides)) {
      const payload = {
        role_name: user.roleId,
        city: user.city || null,
        distributor_ids: user.distributors || [],
        tile_permissions: user.overrides || {},
        updated_at: new Date().toISOString(),
      }
      const { error } = await supabase.from('access_manager').update(payload).eq('id', user.profileId)
      fail(error)
    }
  }

  const deliveredIds = next.orders.filter((order) => {
    const old = previousOrders.get(String(order.id))
    return old && ['Draft', 'Pending'].includes(old.status) && order.status === 'Delivered'
  }).map((order) => order.databaseId).filter(Boolean)
  if (deliveredIds.length) {
    const priorInventory = new Map((next.inventory || []).map((item) => [`${item.distributorId}\u0000${item.productId}`, item]))
    const [refreshedInventory, refreshedOrders] = await Promise.all([
      rows('distributor_inventory'),
      rows('orders', (request) => request.in('id', deliveredIds)),
    ])
    next.inventory = refreshedInventory.map((row) => {
      const old = priorInventory.get(`${row.distributor_id}\u0000${row.product_id}`)
      return { id: row.id, productId: row.product_id, distributorId: row.distributor_id, onHand: number(row.quantity_on_hand), reorder: row.reorder_level ? number(row.reorder_level) : 5, updatedAt: row.updated_at || '', opening: old?.opening ?? number(row.quantity_on_hand) }
    })
    const refreshedOrderById = new Map(refreshedOrders.map((row) => [String(row.id), row]))
    for (const order of next.orders) {
      const refreshed = refreshedOrderById.get(String(order.databaseId || ''))
      if (!refreshed) continue
      order.inventoryDeducted = Boolean(refreshed.inventory_deducted)
      order.fulfilledByDistributorId = refreshed.fulfilled_by_distributor_id || ''
      order.fulfillment = refreshed.fulfillment_type || order.fulfillment
      order.deliveryDate = refreshed.delivery_date || order.deliveryDate
      order.deliveryRemarks = refreshed.delivery_remarks || order.deliveryRemarks
    }
    const reserved = new Map()
    for (const order of next.orders.filter((item) => ['Draft', 'Pending'].includes(item.status))) for (const line of order.lines || []) {
      const key = `${order.fulfilledByDistributorId || order.distributorId}\u0000${line.productId}`
      reserved.set(key, (reserved.get(key) || 0) + number(line.qty))
    }
    for (const item of next.inventory) item.reserved = reserved.get(`${item.distributorId}\u0000${item.productId}`) || 0
    next.products = next.products.map((product) => ({ ...product, stock: next.inventory.filter((item) => String(item.productId) === String(product.id)).reduce((total, item) => total + item.onHand, 0) }))
  }
}
