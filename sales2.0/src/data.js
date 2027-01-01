import { OPS_MODULES } from './opsModel.js'

export const MODULES = [
  { id: 'order_form', label: 'Order Form', short: 'Order', icon: 'cart', group: 'Field work' },
  { id: 'visit_form', label: 'Visit Form', short: 'Visit', icon: 'pin', group: 'Field work' },
  { id: 'stock_report', label: 'Stock Report', short: 'Stock', icon: 'boxes', group: 'Field work' },
  { id: 'non_buyer_report', label: 'Outlets', short: 'Outlets', icon: 'store', group: 'Field work' },
  { id: 'daily_attendance', label: 'Attendance', short: 'Attendance', icon: 'calendar', group: 'Field work' },
  { id: 'sale_report', label: 'Sales Report', short: 'Sales', icon: 'chart', group: 'Insights' },
  { id: 'stock_management', label: 'Order Management', short: 'Orders', icon: 'clipboard', group: 'Management' },
  { id: 'payment_management', label: 'Beat Plan', short: 'Beat Plan', icon: 'route', group: 'Management' },
  { id: 'team_report', label: 'Team Attendance', short: 'Team', icon: 'users', group: 'Management' },
  ...OPS_MODULES,
  { id: 'report_manager', label: 'Admin Control', short: 'Admin', icon: 'shield', group: 'Administration' },
]

export const ACCESS_LEVELS = ['none', 'view', 'edit', 'manage', 'full']
export const makePermissions = (level) => Object.fromEntries(MODULES.map((m) => [m.id, { access: level, export: level !== 'none' }]))

export function todayISO() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
}

export function isActiveRecord(record, { allowUntracked = false } = {}) {
  const status = String(record?.status || '').trim().toLowerCase()
  return !status || status === 'active' || (allowUntracked && status.startsWith('not tracked'))
}

export function dateOffset(days) {
  const date = new Date(`${todayISO()}T12:00:00+05:30`)
  date.setUTCDate(date.getUTCDate() + days)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date)
}

export function createSeedState() {
  const admin = makePermissions('full')
  const nsm = makePermissions('manage')
  nsm.report_manager = { access: 'none', export: false }
  const asm = makePermissions('view')
  for (const id of ['order_form', 'visit_form', 'stock_management', 'payment_management', 'daily_attendance']) asm[id] = { access: 'edit', export: false }
  for (const id of ['stock_take','tasks','corrections','channels']) {
    asm[id] = { access:'edit',export:true }
  }
  const viewer = makePermissions('view')
  for (const id of ['order_form', 'visit_form', 'daily_attendance', 'stock_management', 'report_manager']) viewer[id] = { access: 'none', export: false }
  return {
    roles: [
      { id: 'admin', name: 'Admin', description: 'Organization-wide access and administration', system: true, permissions: admin },
      { id: 'nsm', name: 'NSM', description: 'National sales visibility and operational management', system: true, permissions: nsm },
      { id: 'asm', name: 'ASM', description: 'Assigned territory operations and team reporting', system: true, permissions: asm },
      { id: 'observer', name: 'Observer', description: 'All territories and reports · view and export only', system: true, permissions: makePermissions('view') },
      { id: 'viewer', name: 'Viewer', description: 'Read-only access to approved reports', system: true, permissions: viewer },
    ],
    users: [
      { id: 'U-001', name: 'Aarav Mehta', email: 'aarav.mehta@k95foods.com', roleId: 'admin', city: 'Gurugram', distributors: ['MANJU-GURAGON', 'TALWAR-DELHI'], status: 'Active', lastActive: 'Today, 09:18', overrides: {} },
      { id: 'U-002', name: 'Riya Sharma', email: 'riya.sharma@k95foods.com', roleId: 'nsm', city: 'Delhi NCR', distributors: ['MANJU-GURAGON', 'TALWAR-DELHI'], status: 'Active', lastActive: 'Today, 08:52', overrides: {} },
      { id: 'U-003', name: 'Karan Singh', email: 'karan.singh@k95foods.com', roleId: 'asm', city: 'Gurugram', distributors: ['MANJU-GURAGON'], status: 'Active', lastActive: 'Today, 08:41', overrides: {} },
      { id: 'U-004', name: 'Neha Verma', email: 'neha.verma@k95foods.com', roleId: 'asm', city: 'Faridabad', distributors: ['PATREEK-FARIDABAD'], status: 'Active', lastActive: 'Yesterday, 18:04', overrides: {} },
      { id: 'U-005', name: 'Dev Patel', email: 'dev.patel@k95foods.com', roleId: 'viewer', city: 'Delhi', distributors: ['TALWAR-DELHI'], status: 'Suspended', lastActive: 'Dec 18, 16:20', overrides: {} },
      { id: 'U-007', name: 'Priya Rao', email: 'observer@example.test', roleId:'observer', city:'Delhi', distributors:[],status:'Active',lastActive:'Never',overrides:{} },
      { id: 'U-006', name: 'Meera Iyer', email: 'meera.iyer@k95foods.com', roleId: 'asm', city: 'Chennai', distributors: ['BARA-CHENNAI'], status: 'Active', lastActive: 'Today, 08:09', overrides: {} },
    ],
    distributors: [
      { id: 'MANJU-GURAGON', name: 'Manju Distributors', city: 'Gurugram', status: 'Active' },
      { id: 'TALWAR-DELHI', name: 'Talwar Agencies', city: 'Delhi', status: 'Active' },
      { id: 'PATREEK-FARIDABAD', name: 'Patreek Sales', city: 'Faridabad', status: 'Active' },
      { id: 'BARA-CHENNAI', name: 'Bara Bazar Chennai', city: 'Chennai', status: 'Inactive' },
    ],
    outlets: [
      { id: 'OUT-1001', name: 'Fresh Basket', distributorId: 'MANJU-GURAGON', type: 'Grocery', city: 'Sector 15', visitDay: 'Monday', status: 'Active', phone: '9810011001' },
      { id: 'OUT-1002', name: 'City Mart', distributorId: 'MANJU-GURAGON', type: 'Supermarket', city: 'Sector 31', visitDay: 'Monday', status: 'Active', phone: '9810011002' },
      { id: 'OUT-1003', name: 'Daily Needs Store', distributorId: 'TALWAR-DELHI', type: 'Grocery', city: 'Rohini', visitDay: 'Tuesday', status: 'Active', phone: '9810011003' },
      { id: 'OUT-1004', name: 'Corner Shop', distributorId: 'PATREEK-FARIDABAD', type: 'Grocery', city: 'NIT 3', visitDay: 'Wednesday', status: 'Active', phone: '9810011004' },
      { id: 'OUT-1005', name: 'Metro Superstore', distributorId: 'BARA-CHENNAI', type: 'Supermarket', city: 'T Nagar', visitDay: 'Thursday', status: 'Inactive', phone: '9810011005' },
      { id: 'OUT-1006', name: 'Green Valley Foods', distributorId: 'MANJU-GURAGON', type: 'Mini market', city: 'Sector 46', visitDay: 'Flexible', status: 'Active', phone: '9810011006' },
      { id: 'OUT-1007', name: 'Archived City Market', distributorId: 'MANJU-GURAGON', type: 'Supermarket', city: 'Sector 40', visitDay: 'Friday', status: 'Inactive', phone: '9810011007' },
    ],
    products: [
      { id: 'P-101', name: 'K95 Classic Namkeen', category: 'Namkeen', pack: '200 g', rate: 68, stock: 84, status: 'Active' },
      { id: 'P-102', name: 'K95 Masala Mix', category: 'Namkeen', pack: '200 g', rate: 72, stock: 42, status: 'Active' },
      { id: 'P-103', name: 'K95 Roasted Peanuts', category: 'Snacks', pack: '150 g', rate: 55, stock: 26, status: 'Active' },
      { id: 'P-104', name: 'K95 Premium Bhujia', category: 'Namkeen', pack: '400 g', rate: 124, stock: 18, status: 'Active' },
      { id: 'P-105', name: 'K95 Sweet Mix', category: 'Snacks', pack: '250 g', rate: 92, stock: 31, status: 'Active' },
      { id: 'P-106', name: 'K95 Classic Mix (Discontinued)', category: 'Namkeen', pack: '200 g', rate: 64, stock: 0, status: 'Inactive' },
    ],
    orders: [
      { id: 'ORD-2601', outletId: 'OUT-1001', distributorId: 'MANJU-GURAGON', createdBy: 'Karan Singh', date: todayISO(), status: 'Pending', fulfillment: 'Distributor', total: 4160, lines: [{ productId: 'P-101', qty: 40, rate: 68 }, { productId: 'P-102', qty: 20, rate: 72 }] },
      { id: 'ORD-2600', outletId: 'OUT-1002', distributorId: 'MANJU-GURAGON', createdBy: 'Karan Singh', date: dateOffset(-1), status: 'Confirmed', fulfillment: 'Self Serving', total: 3240, lines: [{ productId: 'P-104', qty: 20, rate: 124 }, { productId: 'P-103', qty: 16, rate: 55 }] },
      { id: 'ORD-2599', outletId: 'OUT-1003', distributorId: 'TALWAR-DELHI', createdBy: 'Riya Sharma', date: dateOffset(-1), status: 'Delivered', fulfillment: 'Distributor', total: 5320, lines: [{ productId: 'P-101', qty: 40, rate: 68 }, { productId: 'P-105', qty: 28, rate: 92 }] },
      { id: 'ORD-2598', outletId: 'OUT-1004', distributorId: 'PATREEK-FARIDABAD', createdBy: 'Neha Verma', date: dateOffset(-2), status: 'Draft', fulfillment: 'Distributor', total: 2112, lines: [{ productId: 'P-104', qty: 16, rate: 124 }, { productId: 'P-103', qty: 2, rate: 64 }] },
    ],
    visits: [
      { id: 'VIS-8801', outletId: 'OUT-1001', distributorId: 'MANJU-GURAGON', createdBy: 'Karan Singh', date: todayISO(), type: 'Regular', notes: 'Reviewed shelf visibility and replenishment plan.', status: 'Completed' },
      { id: 'VIS-8800', outletId: 'OUT-1002', distributorId: 'MANJU-GURAGON', createdBy: 'Karan Singh', date: dateOffset(-1), type: 'Order follow-up', notes: 'Confirmed delivery window with outlet owner.', status: 'Completed' },
      { id: 'VIS-8799', outletId: 'OUT-1003', distributorId: 'TALWAR-DELHI', createdBy: 'Riya Sharma', date: dateOffset(-1), type: 'Regular', notes: 'Store visit and product display check.', status: 'Completed' },
    ],
    attendance: [
      { id: 'ATT-501', userId: 'U-003', date: todayISO(), status: 'present', checkIn: '08:41', checkOut: '', distributorId: 'MANJU-GURAGON', route: 'Sector 15 · Sector 31' },
      { id: 'ATT-500', userId: 'U-004', date: dateOffset(-1), status: 'present', checkIn: '08:32', checkOut: '17:46', distributorId: 'PATREEK-FARIDABAD', route: 'NIT 3 · NIT 5' },
      { id: 'ATT-499', userId: 'U-002', date: dateOffset(-1), status: 'present', checkIn: '08:52', checkOut: '18:08', distributorId: 'TALWAR-DELHI', route: 'Rohini · Pitampura' },
    ],
    inventory: [
      { productId: 'P-101', distributorId: 'MANJU-GURAGON', onHand: 84, reorder: 24 },
      { productId: 'P-102', distributorId: 'MANJU-GURAGON', onHand: 42, reorder: 20 },
      { productId: 'P-103', distributorId: 'MANJU-GURAGON', onHand: 26, reorder: 20 },
      { productId: 'P-104', distributorId: 'MANJU-GURAGON', onHand: 18, reorder: 22 },
      { productId: 'P-105', distributorId: 'TALWAR-DELHI', onHand: 31, reorder: 14 },
    ],
    beatRules: [],
    automation: { enabled: false, cutoff: '18:00', quietMinutes: 120, evidence: ['visit', 'order'], dryRunOnly: true, notifyAdmin: true },
    integrations: {
      whatsapp: { configured: false, sender: '', events: ['order_created', 'attendance_check_in'] },
      email: { configured: false, sender: '', events: ['account_invite', 'daily_summary'] },
    },
    notifications: [
      { id: 'N-1', title: 'Low stock alert', body: 'Premium Bhujia is below the reorder level at Manju Distributors.', time: '12 min ago', tone: 'warning', read: false },
      { id: 'N-2', title: 'Order ready for review', body: 'ORD-2601 was submitted by Karan Singh.', time: '34 min ago', tone: 'info', read: false },
      { id: 'N-3', title: 'Attendance complete', body: 'Neha Verma checked out at 5:46 PM yesterday.', time: 'Yesterday', tone: 'success', read: true },
    ],
    activity: [
      { id: 'A-1', action: 'Order submitted', detail: 'ORD-2601 · Fresh Basket', by: 'Karan Singh', time: 'Today, 09:05', kind: 'order' },
      { id: 'A-2', action: 'Visit completed', detail: 'Fresh Basket · Regular visit', by: 'Karan Singh', time: 'Today, 08:58', kind: 'visit' },
      { id: 'A-3', action: 'Stock request approved', detail: 'K95 Masala Mix · Talwar Agencies', by: 'Riya Sharma', time: 'Yesterday, 17:32', kind: 'stock' },
    ],
    stockRequests: [],
  }
}

// Extended sample history is isolated from live state and existing saved workspaces.
export function createDemoState() {
  const demo = createSeedState()
  const today = todayISO()
  const day = distance => new Date(Date.parse(today) - distance * 86400000).toISOString().slice(0, 10)
  const stamp = (date, hour) => date + 'T' + String(hour).padStart(2, '0') + ':15:00+05:30'
  for (const record of [...demo.orders, ...demo.visits]) {
    record.createdAt = stamp(record.date, record.lines ? 12 : 10)
    record.createdByEmail = demo.users.find(u => u.name === record.createdBy)?.email
    if (record.lines) record.total = record.lines.reduce((sum, l) => sum + l.qty * l.rate, 0)
  }
  const outlets = ['Olive Market', 'Harvest Foods', 'North Avenue', 'Green Grocers', 'The Daily Pantry', 'Park Stores',
    'City Fresh', 'Sunrise Grocery', 'Daily Essentials', 'Family Mart', 'Garden Foods', 'One Stop', 'New Leaf', 'Morning Basket', 'Lakeview Mart']
  const areas = ['Gurugram', 'Delhi', 'Faridabad']
  outlets.forEach((name, i) => demo.outlets.push({ id: 'DEMO-' + i, name, status: 'Active', type: 'Grocery',
    city: areas[i % 3], distributorId: demo.distributors[i % 3].id, createdAt: stamp(day(i > 11 ? i - 11 : 100), 10),
    visitDay: ['Friday', 'Thursday', 'Saturday', 'Monday', 'Tuesday'][i % 5] }))
  demo.salesTargets = [142000, 105000, 89000].map((amount, i) => ({
    distributorId: demo.distributors[i].id, month: today.slice(0, 7) + '-01', amount
  }))
  for (const [i,outlet] of demo.outlets.entries()) {
    const [lat,lng] = [[28.47,77.04],[28.63,77.21],[28.41,77.31]][Math.max(0,demo.distributors.findIndex(d=>d.id===outlet.distributorId))%3]
    outlet.latitude=lat+Math.sin(i)*.014
    outlet.longitude=lng+Math.cos(i)*.016
  }
  demo.outlets.push({...demo.outlets[0],id:'DEMO-DUP',distributorId:demo.distributors[1].id})
  demo.operations = [
    {kind:'task',id:'task-1',title:'Follow up on open orders',date:today,until:today,note:'Confirm deliveries with the outlet before closing orders.',assignee:''},
    {kind:'chain',id:'chain-1',title:'Fresh stores',outletIds:['DEMO-0','DEMO-3']}
  ]
  let seed = 17
  function pick(n) {
    seed = seed * 16807 % 2147483647
    return seed % n
  }
  for (let d = 0; d < 92; d++) {
    const date = day(d)
    if (d && new Date(date).getUTCDay() === 0) continue
    const calls = d ? 5 + pick(8) : 4
    for (let i = 0; i < calls; i++) {
      const index = d === 0 && i < 2 ? 0 : pick(3)
      const actor = d === 0 && i < 2 ? demo.users[0] : demo.users[[2, 1, 3][index]]
      const fields = { date, distributorId: demo.distributors[index].id, createdByEmail: actor.email, createdBy: actor.name,
        outletId: 'DEMO-' + (index + 3 * pick(4)) }
      const key = d + '-' + i
      const hour = 9 + i % 8
      if (i || d % 4) demo.visits.push({ ...fields, id: 'DEMO-V-' + key, type: 'Regular', status: 'Completed',
        createdAt: stamp(date, hour), notes: 'Checked stock and display.' })
      if (i && (pick(10) < 3 || Number(fields.outletId.slice(5)) > 9)) continue
      const item = demo.products[pick(5)]
      const qty = (d < 20 ? 12 : 8) + pick(25)
      demo.orders.push({ ...fields, id: 'DEMO-O-' + key, createdAt: stamp(date, hour + 1),
        status: d > 6 ? 'Delivered' : ['Pending', 'Delivered', 'Confirmed', 'Draft'][pick(4)],
        fulfillment: 'Distributor', total: qty * item.rate, lines: [{ productId: item.id, qty, rate: item.rate }] })
    }
  }
  return demo
}

export function loadSandboxState() {
  try {
    const raw = localStorage.getItem('k95-sales2-sandbox-v1')
    if (!raw) return createDemoState()
    const seed = createSeedState()
    const saved = { ...seed, ...JSON.parse(raw) }
    if (!saved.roles.some(r=>r.id==='observer')) saved.roles.push(seed.roles.find(r=>r.id==='observer'))
    return saved
  } catch {
    return createDemoState()
  }
}

export function saveSandboxState(state) {
  localStorage.setItem('k95-sales2-sandbox-v1', JSON.stringify(state))
}
