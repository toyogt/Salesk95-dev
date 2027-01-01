import { useState } from 'react'
import { useOperations } from './Operations.jsx'
import { buyingIds } from './decisionEngine.js'
import Icon from './Icons.jsx'
import { dateOffset, isActiveRecord, todayISO } from './data.js'
import { currentWeekDays, isOutletOnBeat } from './beatPlan.js'
import { downloadCsv } from './csv.js'
import { reservations,reportsFor,supplyRows } from './stockCycle.js'
import { calculateStockMove, parseErpInvoice, piecesPerBox } from './stockLogic.js'
import { Badge, Button, DataTable, Field, Metric, Modal, PageHeading, SearchInput, SectionCard } from './ui.jsx'

const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`
const outletName = (state, id) => state.outlets.find((outlet) => outlet.id === id)?.name || 'New outlet'
const distributorName = (state, id) => state.distributors.find((item) => item.id === id)?.name || id
const productName = (state, id) => state.products.find((item) => item.id === id)?.name || id
const initialDistributor = (state, user) => state.distributors.find((item) => isActiveRecord(item) && (user?.roleId === 'admin' || ['nsm','observer'].includes(user?.roleId) || user?.distributors?.includes(item.id)))?.id || ''

export function OrderFormPage({ state, user, canEdit, update, notify, logActivity, isLive = false }) {
  const ops = useOperations()
  const buyers = buyingIds(state.outlets,state.orders,ops?.entries)
  const [distributorId, setDistributorId] = useState(() => initialDistributor(state, user))
  const [outletId, setOutletId] = useState('')
  const [outletMode, setOutletMode] = useState('All outlets')
  const [outletSearch, setOutletSearch] = useState('')
  const [newOutlet, setNewOutlet] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState('Grocery')
  const [newDay, setNewDay] = useState('Monday')
  const [newContact, setNewContact] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newLocation, setNewLocation] = useState('')
  const [newMapUrl, setNewMapUrl] = useState('')
  const [fulfillment, setFulfillment] = useState('Distributor')
  const [comment, setComment] = useState('')
  const [quantities, setQuantities] = useState({})
  const [productCategory, setProductCategory] = useState('All products')
  const [productSearch, setProductSearch] = useState('')
  const distributors = state.distributors.filter((item) => isActiveRecord(item) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(item.id)))
  const outlets = state.outlets.filter((outlet) => outlet.distributorId === distributorId && isActiveRecord(outlet)).filter((outlet) => {
    if (outletMode === 'Non-buyers') return !buyers.has(String(outlet.id))
    if (outletMode === 'Beat plan') return isOutletOnBeat(outlet, state.beatRules, user.email, todayISO())
    return true
  }).filter((outlet) => `${outlet.name} ${outlet.city}`.toLowerCase().includes(outletSearch.toLowerCase()))
  const activeProducts = state.products.filter(isActiveRecord)
  const categories = ['All products', ...new Set(activeProducts.map((product) => product.category))]
  const visibleProducts = activeProducts.filter((product) => (productCategory === 'All products' || product.category === productCategory) && `${product.name} ${product.id}`.toLowerCase().includes(productSearch.toLowerCase()))
  const total = activeProducts.reduce((sum, product) => sum + (Number(quantities[product.id]) || 0) * product.rate, 0)
  const setQty = (id, qty) => setQuantities((prev) => ({ ...prev, [id]: Math.max(0, Number(qty) || 0) }))
  function clearForm() {
    setOutletId(''); setOutletMode('All outlets'); setOutletSearch('')
    setNewOutlet(false); setNewName(''); setNewType('Grocery'); setNewDay('Monday')
    setNewContact(''); setNewEmail(''); setNewLocation(''); setNewMapUrl('')
    setFulfillment('Distributor'); setComment(''); setQuantities({})
    setProductCategory('All products'); setProductSearch('')
  }
  async function submit(event) {
    event.preventDefault()
    if (!distributors.some((item) => String(item.id) === String(distributorId))) return notify('Choose an active distributor before saving.', 'warning')
    const lines = activeProducts.filter((product) => Number(quantities[product.id]) > 0).map((product) => ({ productId: product.id, qty: Number(quantities[product.id]), rate: product.rate }))
    if (!lines.length) return notify('Add at least one product to the order.', 'warning')
    if (!newOutlet && !outletId) return notify('Choose an outlet before saving.', 'warning')
    if (!newOutlet && !outlets.some((outlet) => String(outlet.id) === String(outletId))) return notify('Choose an active outlet for the selected distributor.', 'warning')
    if (newOutlet && !newName.trim()) return notify('Enter the new outlet name.', 'warning')
    if (newContact && !/^\d{1,10}$/.test(newContact)) return notify('Contact number must contain up to 10 digits.', 'warning')
    const id = `ORD-${Date.now()}`
    const outletPrefix = newName.trim().replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() || 'OUTLET'
    const outletSuffix = globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 4).toUpperCase() || Math.random().toString(36).slice(2, 6).toUpperCase()
    const nextOutletId = newOutlet ? `${outletPrefix}-${outletSuffix}` : outletId
    const order = { id, orderNumber: id, outletId: nextOutletId, distributorId, createdBy: user.name, createdByEmail: user.email, createdAt: new Date().toISOString(), date: todayISO(), status: 'Draft', fulfillment, total, lines, comment: comment.trim() }
    const saved = await update((prev) => ({ ...prev, outlets: newOutlet ? [{ id: nextOutletId, createdAt: order.createdAt, name: newName.trim(), distributorId, type: newType, city: newLocation.trim(), visitDay: newDay, status: 'Active', phone: newContact, email: newEmail, mapUrl: newMapUrl }, ...prev.outlets] : prev.outlets, orders: [order, ...prev.orders] }))
    if (saved===false) return
    logActivity('Order saved as draft', `${id} · ${newOutlet ? newName : outletName(state, outletId)}`, 'order')
    notify(`${id} saved as Draft.`, 'success')
    clearForm()
  }
  return <>
    <PageHeading eyebrow="FIELD WORK · ORDER FORM" title="Create sales order" subtitle="Choose a distributor and outlet, add products, then save as a draft." actions={<Badge tone="info">Draft workflow</Badge>} />
    {!canEdit && <div className="inline-notice"><Icon name="shield" /> Your role is read-only. You can view the order form but cannot submit changes.</div>}
    <form onSubmit={submit} className="form-layout">
      <div className="form-main"><SectionCard title="Order details" subtitle="Select where this order is going."><div className="field-grid"><Field label="Distributor"><select value={distributorId} onChange={(event) => { setDistributorId(event.target.value); setOutletId('') }}>{distributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Fulfilment type"><select value={fulfillment} onChange={(event) => setFulfillment(event.target.value)}><option>Distributor</option><option>Self Serving</option></select></Field></div><div className="form-row-label"><strong>Outlet</strong><button type="button" className="text-action" onClick={() => { setNewOutlet((value) => !value); setOutletId('') }}>{newOutlet ? 'Choose existing outlet' : '+ Create new outlet'}</button></div>{newOutlet ? <div className="field-grid"><Field label="Outlet name"><input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Enter outlet name" /></Field><Field label="Outlet type"><select value={newType} onChange={(event) => setNewType(event.target.value)}><option>Grocery</option><option>Supermarket</option><option>Mini market</option><option>Other</option></select></Field><Field label="Visit day"><select value={newDay} onChange={(event) => setNewDay(event.target.value)}>{['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Flexible'].map((day) => <option key={day}>{day}</option>)}</select></Field><Field label="Contact number"><input inputMode="numeric" value={newContact} onChange={(event) => setNewContact(event.target.value)} maxLength="10" /></Field><Field label="Email"><input type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></Field><Field label="Location"><input value={newLocation} onChange={(event) => setNewLocation(event.target.value)} placeholder="Area or address" /></Field><Field label="Map URL"><input type="url" value={newMapUrl} onChange={(event) => setNewMapUrl(event.target.value)} placeholder="Optional map link" /></Field></div> : <><div className="segmented-tabs">{['All outlets', 'Non-buyers', 'Beat plan'].map((mode) => <button type="button" key={mode} className={outletMode === mode ? 'active' : ''} onClick={() => { setOutletMode(mode); setOutletId('') }}>{mode}</button>)}</div><Field label="Select outlet"><select value={outletId} onChange={(event) => setOutletId(event.target.value)}><option value="">Choose an outlet</option>{outlets.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name} · {outlet.city || outlet.visitDay}</option>)}</select></Field><div className="outlet-search"><SearchInput value={outletSearch} onChange={setOutletSearch} placeholder="Filter outlet list" /></div></>}</SectionCard>
    <SectionCard title="Products" subtitle="Enter quantities in full boxes. Prices are shown in INR."><div className="product-filter-row"><div className="segmented-tabs product-categories">{categories.map((category) => <button type="button" key={category} className={productCategory === category ? 'active' : ''} onClick={() => setProductCategory(category)}>{category}</button>)}</div><SearchInput value={productSearch} onChange={setProductSearch} placeholder="Search products" /></div><div className="product-pick-list">{visibleProducts.map((product) => { const stock = state.inventory.find((item) => item.productId === product.id && item.distributorId === distributorId)?.onHand ?? product.stock; return <div className="product-pick" key={product.id}><span className="product-cube"><Icon name="boxes" size={17} /></span><div className="product-title"><b>{product.name}</b><small>{product.pack} · {product.category} · {stock} boxes available</small></div><strong>{money(product.rate)}</strong><div className="quantity-stepper"><button type="button" onClick={() => setQty(product.id, (Number(quantities[product.id]) || 0) - 1)} aria-label={`Decrease ${product.name}`}>−</button><input type="number" min="0" step="1" value={quantities[product.id] || ''} onChange={(event) => setQty(product.id, event.target.value)} inputMode="numeric" aria-label={`Quantity ${product.name}`} placeholder="0" /><button type="button" onClick={() => setQty(product.id, (Number(quantities[product.id]) || 0) + 1)} aria-label={`Increase ${product.name}`}>+</button></div></div> })}{!visibleProducts.length && <p className="empty-inline">No products match this filter.</p>}</div></SectionCard>
      </div><aside className="form-side"><SectionCard title="Order summary" subtitle="Review before saving"><div className="summary-row"><span>Products</span><b>{activeProducts.filter((product) => Number(quantities[product.id]) > 0).length} items</b></div><div className="summary-row"><span>Total boxes</span><b>{activeProducts.reduce((sum, product) => sum + (Number(quantities[product.id]) || 0), 0)}</b></div><div className="summary-row total"><span>Order total</span><b>{money(total)}</b></div><Field label="Order comment"><textarea value={comment} onChange={(event) => setComment(event.target.value)} rows="3" placeholder="Optional note for the distributor" /></Field><div className="form-actions"><Button variant="primary" type="submit" icon="check" disabled={!canEdit}>Save draft order</Button><Button variant="ghost" onClick={clearForm}>Clear form</Button></div><p className="micro-copy"><Icon name="shield" size={13} /> In production, order writes stay subject to database access rules.</p></SectionCard></aside>
    </form>
  </>
}

export function VisitFormPage({ state, user, canEdit, update, notify, logActivity, isLive = false }) {
  const [distributorId, setDistributorId] = useState(() => initialDistributor(state, user))
  const [outletId, setOutletId] = useState('')
  const [newOutlet, setNewOutlet] = useState(false)
  const [newName, setNewName] = useState('')
  const [visitType, setVisitType] = useState('Regular')
  const [date, setDate] = useState(todayISO())
  const [notes, setNotes] = useState('')
  const [checklist, setChecklist] = useState({ shelf: false, stock: false, pricing: false, promotion: false })
  const distributors = state.distributors.filter((item) => user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(item.id))
  const outlets = state.outlets.filter((outlet) => outlet.distributorId === distributorId && outlet.status === 'Active')
  function submit(event) {
    event.preventDefault()
    if (!notes.trim()) return notify('Visit notes are required. Add your observations.', 'warning')
    if (!newOutlet && !outletId) return notify('Choose an outlet before saving.', 'warning')
    if (newOutlet && !newName.trim()) return notify('Enter the new outlet name.', 'warning')
    const id = `VIS-${Date.now().toString().slice(-6)}`
    const outletPrefix = newName.trim().replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase() || 'OUTLET'
    const outletSuffix = globalThis.crypto?.randomUUID?.().replace(/-/g, '').slice(0, 4).toUpperCase() || Math.random().toString(36).slice(2, 6).toUpperCase()
    const selectedId = newOutlet ? `${outletPrefix}-${outletSuffix}` : outletId
    const visit = { id, outletId: selectedId, distributorId, createdBy: user.name, date, type: visitType, notes: notes.trim(), checklist, status: 'Completed' }
    update((prev) => ({ ...prev, outlets: newOutlet ? [{ id: selectedId, name: newName.trim(), distributorId, type: 'Grocery', city: '', visitDay: 'Flexible', status: 'Active', phone: '' }, ...prev.outlets] : prev.outlets, visits: [visit, ...prev.visits] }))
    logActivity('Visit recorded', `${id} · ${newOutlet ? newName : outletName(state, outletId)}`, 'visit')
    notify('Visit recorded successfully.', 'success')
    setOutletId(''); setNewName(''); setNotes(''); setNewOutlet(false); setChecklist({ shelf: false, stock: false, pricing: false, promotion: false })
  }
  return <>
    <PageHeading eyebrow="FIELD WORK · VISIT FORM" title="Record outlet visit" subtitle="Capture the visit, observations, location, and product checks." />
    {!canEdit && <div className="inline-notice"><Icon name="shield" /> Your role is read-only. You can view this form but cannot submit changes.</div>}
    <form onSubmit={submit} className="form-layout"><div className="form-main"><SectionCard title="Visit details" subtitle="Select an outlet and record the call."><div className="field-grid"><Field label="Distributor"><select value={distributorId} onChange={(event) => { setDistributorId(event.target.value); setOutletId('') }}>{distributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Visit date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field><Field label="Visit type"><select value={visitType} onChange={(event) => setVisitType(event.target.value)}>{['Regular', 'Order follow-up', 'New outlet', 'Collection', 'Other'].map((type) => <option key={type}>{type}</option>)}</select></Field></div><div className="form-row-label"><strong>Outlet</strong><button type="button" className="text-action" onClick={() => { setNewOutlet((value) => !value); setOutletId('') }}>{newOutlet ? 'Choose existing outlet' : '+ New outlet visit'}</button></div>{newOutlet ? <Field label="New outlet name"><input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Enter outlet name" /></Field> : <Field label="Select outlet"><select value={outletId} onChange={(event) => setOutletId(event.target.value)}><option value="">Choose an outlet</option>{outlets.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name} · {outlet.city || outlet.visitDay}</option>)}</select></Field>}<Field label="Visit observations"><textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows="5" placeholder="What did you observe? What follow-up is needed?" /></Field></SectionCard><SectionCard title="Outlet checklist" subtitle="Mark the checks you completed during the visit."><div className="check-grid">{[['shelf', 'Shelf visibility'], ['stock', 'Stock availability'], ['pricing', 'Price and labels'], ['promotion', 'Promotional display']].map(([key, label]) => <label className={`check-tile ${checklist[key] ? 'checked' : ''}`} key={key}><input type="checkbox" checked={checklist[key]} onChange={(event) => setChecklist((prev) => ({ ...prev, [key]: event.target.checked }))} /><span className="check-mark">{checklist[key] && <Icon name="check" size={14} />}</span><b>{label}</b></label>)}</div></SectionCard></div><aside className="form-side"><SectionCard title="Visit snapshot" subtitle="This visit will be recorded under your account."><div className="summary-row"><span>Distributor</span><b>{distributorName(state, distributorId)}</b></div><div className="summary-row"><span>Visit type</span><b>{visitType}</b></div><div className="summary-row"><span>Checklist</span><b>{Object.values(checklist).filter(Boolean).length}/4 complete</b></div><Button variant="primary" type="submit" icon="check" disabled={!canEdit}>Save visit</Button><p className="micro-copy"><Icon name="pin" size={13} /> Location and photo capture can be enabled in a connected production build.</p></SectionCard></aside></form>
  </>
}

export function OrderManagementPage({ state, user, canEdit, update, notify, logActivity, onNavigate }) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All statuses')
  const [selected, setSelected] = useState([])
  const activeDistributorIds = new Set(state.distributors.filter(isActiveRecord).map((item) => String(item.id)))
  const allowed = state.orders.filter((order) => activeDistributorIds.has(String(order.distributorId)) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(order.distributorId)))
  const rows = allowed.filter((order) => (filter === 'All statuses' || order.status === filter) && `${order.id} ${outletName(state, order.outletId)} ${order.createdBy}`.toLowerCase().includes(query.toLowerCase()))
  function changeStatus(ids, status) {
    if (!canEdit) return notify('This profile has read-only order access.', 'warning')
    if (!ids.length) return notify('Select at least one order.', 'warning')
    update((prev) => ({ ...prev, orders: prev.orders.map((order) => ids.includes(order.id) ? { ...order, status } : order) }))
    logActivity(`Orders marked ${status.toLowerCase()}`, `${ids.length} order${ids.length === 1 ? '' : 's'} updated`, 'order')
    notify(`${ids.length} order${ids.length === 1 ? '' : 's'} updated to ${status}.`, 'success')
    setSelected([])
  }
  return <>
    <PageHeading eyebrow="MANAGEMENT · ORDER MANAGEMENT" title="Orders" subtitle="Review, confirm, and track fulfilment across your distributors." actions={<Button variant="primary" icon="plus" disabled={!canEdit} onClick={() => onNavigate('order_form')}>New order</Button>} />
    <SectionCard title="Order register" subtitle={`${rows.length} orders in this view`}>
      <div className="table-toolbar"><SearchInput value={query} onChange={setQuery} placeholder="Search orders or outlets" /><select className="toolbar-select" value={filter} onChange={(event) => setFilter(event.target.value)}>{['All statuses', 'Draft', 'Pending', 'Confirmed', 'Delivered', 'Cancelled'].map((value) => <option key={value}>{value}</option>)}</select>{selected.length > 0 && <div className="bulk-bar"><b>{selected.length} selected</b><select aria-label="Bulk order status" defaultValue="" onChange={(event) => { if (event.target.value) changeStatus(selected, event.target.value) }}><option value="" disabled>Set status…</option>{['Pending', 'Confirmed', 'Delivered', 'Cancelled'].map((value) => <option key={value}>{value}</option>)}</select><button className="text-action danger-text" onClick={() => setSelected([])}>Clear</button></div>}</div>
      <DataTable columns={['', 'Order', 'Outlet', 'Distributor', 'Created by', 'Date', 'Total', 'Status', 'Fulfilment']} empty="No orders match these filters.">{rows.map((order) => <tr key={order.id}><td><input type="checkbox" aria-label={`Select ${order.id}`} checked={selected.includes(order.id)} onChange={(event) => setSelected((prev) => event.target.checked ? [...prev, order.id] : prev.filter((id) => id !== order.id))} /></td><td><b className="table-primary">{order.id}</b><small>{order.lines?.length || 0} products</small></td><td>{outletName(state, order.outletId)}</td><td>{distributorName(state, order.distributorId)}</td><td>{order.createdBy}</td><td>{order.date}</td><td><b>{money(order.total)}</b></td><td><Badge tone={order.status}>{order.status}</Badge></td><td>{order.fulfillment}</td></tr>)}</DataTable>
      <div className="table-foot"><span>Showing {rows.length} of {allowed.length} orders</span><span className="local-note"><Icon name="shield" size={13} /> Sandbox-only edits</span></div>
    </SectionCard>
  </>
}

export function OutletsPage({ state, user, canEdit, update, notify, logActivity }) {
  const [tab, setTab] = useState('Outlets')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState([])
  const [showInactive, setShowInactive] = useState(false)
  const accessible = (id) => user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(id)
  const activeDistributorIds = new Set(state.distributors.filter(isActiveRecord).map((item) => String(item.id)))
  const outletsInScope = state.outlets.filter((item) => activeDistributorIds.has(String(item.distributorId)) && accessible(item.distributorId) && (showInactive || isActiveRecord(item)))
  const visibleOutletIds = new Set(outletsInScope.map((item) => String(item.id)))
  const visitsInScope = state.visits.filter((item) => accessible(item.distributorId) && (showInactive || !item.outletId || visibleOutletIds.has(String(item.outletId))))
  const ops = useOperations()
  const buyerAccounts = buyingIds(outletsInScope, state.buyerOrders || state.orders, ops?.entries, state.buyerRange)
  const nonBuyers = outletsInScope.filter(item=>!buyerAccounts.has(String(item.id)))
  const rows = tab === 'Outlets' ? outletsInScope : tab === 'Visits' ? visitsInScope : nonBuyers
  const filtered = rows.filter((row) => `${row.name || outletName(state, row.outletId)} ${row.id} ${row.city || ''} ${row.distributorId}`.toLowerCase().includes(query.toLowerCase()))
  function setOutletStatus(status) {
    update((prev) => ({ ...prev, outlets: prev.outlets.map((outlet) => selected.includes(outlet.id) ? { ...outlet, status } : outlet) }))
    logActivity(`Outlets marked ${status.toLowerCase()}`, `${selected.length} outlet records updated`, 'outlet')
    notify(`${selected.length} outlets marked ${status.toLowerCase()}.`, 'success')
    setSelected([])
  }
  const toggle = (id) => setSelected((prev) => prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id])
  return <>
    <PageHeading eyebrow="FIELD WORK · OUTLET DIRECTORY" title="Outlets" subtitle="Manage outlet coverage, recent calls, and non-buyer follow-up." actions={<Button variant="soft" icon="download" onClick={() => tab === 'Visits' ? downloadCsv('sales2-visits.csv', ['Visit', 'Outlet', 'Distributor', 'User', 'Date', 'Type', 'Notes'], filtered.map((visit) => [visit.id, visit.newOutletName || outletName(state, visit.outletId), distributorName(state, visit.distributorId), visit.createdBy, visit.date, visit.type, visit.notes])) : downloadCsv('sales2-outlets.csv', ['Outlet', 'ID', 'Distributor', 'Type', 'Location', 'Visit day', 'Status'], filtered.map((outlet) => [outlet.name, outlet.id, distributorName(state, outlet.distributorId), outlet.type, outlet.city, outlet.visitDay, outlet.status]))}>Export</Button>} />
    <SectionCard title="Outlet intelligence" subtitle="Search, segment, and take action on your outlet network.">
      <div className="tab-row">{['Outlets', 'Visits', 'Non-buyers'].map((item) => <button key={item} className={tab === item ? 'active' : ''} onClick={() => { setTab(item); setSelected([]) }}>{item}<span>{item === 'Outlets' ? outletsInScope.length : item === 'Visits' ? visitsInScope.length : nonBuyers.length}</span></button>)}</div>
      <div className="table-toolbar"><SearchInput value={query} onChange={setQuery} placeholder={`Search ${tab.toLowerCase()}`} /><label className="inactive-switch"><input type="checkbox" checked={showInactive} onChange={(event) => { setShowInactive(event.target.checked); setSelected([]) }} />Show inactive</label>{selected.length > 0 && tab === 'Outlets' && <div className="bulk-bar"><b>{selected.length} selected</b>{showInactive && <Button variant="soft" onClick={() => setOutletStatus('Active')} disabled={!canEdit}>Set active</Button>}<Button variant="ghost" onClick={() => setOutletStatus('Inactive')} disabled={!canEdit}>Set inactive</Button></div>}</div>
      {tab === 'Outlets' && <DataTable columns={['', 'Outlet', 'Distributor', 'Type', 'Location', 'Visit day', 'Status', 'Contact']} empty="No outlets match this search.">{filtered.map((outlet) => <tr key={outlet.id}><td><input type="checkbox" checked={selected.includes(outlet.id)} onChange={() => toggle(outlet.id)} aria-label={`Select ${outlet.name}`} /></td><td><b>{outlet.name}</b><small>{outlet.id}</small></td><td>{distributorName(state, outlet.distributorId)}</td><td>{outlet.type}</td><td>{outlet.city || '—'}</td><td>{outlet.visitDay}</td><td><Badge tone={outlet.status}>{outlet.status}</Badge></td><td>{outlet.phone || '—'}</td></tr>)}</DataTable>}
      {tab === 'Visits' && <DataTable columns={['Visit', 'Outlet', 'Distributor', 'By', 'Date', 'Type', 'Notes']} empty="No visits found.">{filtered.map((visit) => <tr key={visit.id}><td><b>{visit.id}</b></td><td>{visit.newOutletName || outletName(state, visit.outletId)}</td><td>{distributorName(state, visit.distributorId)}</td><td>{visit.createdBy}</td><td>{visit.date}</td><td>{visit.type}</td><td className="notes-cell">{visit.notes}</td></tr>)}</DataTable>}
      {tab === 'Non-buyers' && <DataTable columns={['Outlet', 'Distributor', 'Location', 'Visit day', 'Last activity', 'Follow-up']} empty="All outlets have an order in the current demo data.">{filtered.map((outlet) => <tr key={outlet.id}><td><b>{outlet.name}</b><small>{outlet.id}</small></td><td>{distributorName(state, outlet.distributorId)}</td><td>{outlet.city || '—'}</td><td>{outlet.visitDay}</td><td><Badge tone="warning">Needs review</Badge></td><td><Button variant="soft" onClick={() => notify(`Follow-up queued for ${outlet.name}.`, 'success')}>Add follow-up</Button></td></tr>)}</DataTable>}
      <div className="table-foot"><span>{filtered.length} records</span><span>Scope follows assigned distributors</span></div>
    </SectionCard>
  </>
}

export function StockPage({ state, orders=state.orders, user, canEdit, update, notify, logActivity, onNavigate }) {
  const ops=useOperations()
  const countsAllowed=ops && ops.accessFor('stock_take').access!=='none'
  const [requestOpen, setRequestOpen] = useState(false)
  const [stockTab, setStockTab] = useState('inventory')
  const [stockAction, setStockAction] = useState('')
  const [actionDistributorId, setActionDistributorId] = useState('')
  const [search, setSearch] = useState('')
  const [stockView, setStockView] = useState('all')
  const [selected, setSelected] = useState([])
  const [actionValues, setActionValues] = useState({})
  const [reason, setReason] = useState('')
  const [reference, setReference] = useState('')
  const [notes, setNotes] = useState('')
  const [invoiceText, setInvoiceText] = useState('')
  const [invoice, setInvoice] = useState(null)
  const [transactionType, setTransactionType] = useState('')
  const [transactionSearch, setTransactionSearch] = useState('')
  const [transactionFrom, setTransactionFrom] = useState(() => dateOffset(-30))
  const [transactionTo, setTransactionTo] = useState(todayISO())
  const [transactionDistributor, setTransactionDistributor] = useState('')
  const [transactionPage, setTransactionPage] = useState(1)
  const [transactionPageSize, setTransactionPageSize] = useState(25)
  const activeProducts = state.products.filter(isActiveRecord)
  const activeDistributors = state.distributors.filter((item) => isActiveRecord(item) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(item.id)))
  const [productId, setProductId] = useState(activeProducts[0]?.id || '')
  const [distributorId, setDistributorId] = useState(initialDistributor(state, user))
  const [units, setUnits] = useState('')
  const activeDistributorIds = new Set(activeDistributors.map((item) => String(item.id)))
  const activeProductIds = new Set(activeProducts.map((item) => String(item.id)))
  const inventory = state.inventory.filter((item) => activeDistributorIds.has(String(item.distributorId)) && activeProductIds.has(String(item.productId)))
  const reservedByInventory = stockTab==='supply' ? reservations(orders) : null
  const filteredInventory = inventory.filter((item) => {
    const product = state.products.find((row) => String(row.id) === String(item.productId))
    const distributor = state.distributors.find((row) => String(row.id) === String(item.distributorId))
    const low = Number(item.onHand) <= Number(item.reorder)
    return (!actionDistributorId || String(item.distributorId) === String(actionDistributorId)) && (stockView === 'all' || (stockView === 'low' ? low : Number(item.onHand) <= 0)) && `${product?.name || ''} ${product?.category || ''} ${distributor?.name || ''}`.toLowerCase().includes(search.toLowerCase())
  })
  const stockRequests = state.stockRequests.filter((item) => activeDistributorIds.has(String(item.distributorId)) && activeProductIds.has(String(item.productId)))
  const transactions = (state.inventoryTransactions || []).filter((item) => activeDistributorIds.has(String(item.distributorId)) && activeProductIds.has(String(item.productId)))
  const selectedRows = inventory.filter((item) => selected.includes(`${item.distributorId}:${item.productId}`))
  const keyFor = (item) => `${item.distributorId}:${item.productId}`
  function openStockAction(type, rows = []) {
    if (!canEdit) return
    const targets = rows.length ? rows : selectedRows.length ? selectedRows : []
    if (!targets.length) return notify('Select one or more inventory rows first.', 'warning')
    setSelected(targets.map(keyFor))
    setActionValues(Object.fromEntries(targets.map((item) => [keyFor(item), type === 'RECONCILE' ? String(item.onHand) : ''])))
    setReason(type === 'OUT' ? 'DAMAGE' : type === 'RECONCILE' ? 'PHYSICAL_COUNT' : '')
    setReference(''); setNotes(''); setStockAction(type)
  }
  function saveStockAction(event) {
    event.preventDefault()
    if ((stockAction === 'OUT' || stockAction === 'RECONCILE') && !reason) return notify('Choose a reason to continue.', 'warning')
    let changes
    try {
      changes = selectedRows.map((item) => {
        const move = calculateStockMove(item.onHand, actionValues[keyFor(item)], stockAction)
        return move ? { ...item, nextOnHand: move.nextBalance, delta: move.delta } : null
    }).filter(Boolean)
    } catch (error) { return notify(error.message, 'warning') }
    if (!changes.length) return notify(stockAction === 'RECONCILE' ? 'Enter at least one physical count.' : 'Enter a quantity for at least one product.', 'warning')
    const changed = changes.filter((item) => item.delta !== 0)
    if (!changed.length) return notify('No inventory changes to save.', 'info')
    const createdAt = new Date().toISOString()
    const additions = changed.map((item) => ({ id: `IT-${Date.now()}-${item.productId}`, distributorId: item.distributorId, productId: item.productId, type: stockAction, quantity: item.delta, previousBalance: Number(item.onHand), newBalance: item.nextOnHand, referenceType: stockAction === 'IN' ? 'MANUAL' : reason, referenceId: reference, notes, createdByEmail: user.email, createdAt, date: todayISO() }))
    update((prev) => {
      const changedInventory = prev.inventory.map((row) => { const change = changed.find((item) => keyFor(item) === keyFor(row)); return change ? { ...row, onHand: change.nextOnHand } : row })
      return { ...withInventoryTotals(prev, changedInventory), inventoryTransactions: [...additions, ...(prev.inventoryTransactions || [])] }
    })
    logActivity(stockAction === 'IN' ? 'Stock received' : stockAction === 'OUT' ? 'Stock removed' : 'Inventory reconciled', `${changed.length} product${changed.length === 1 ? '' : 's'} · ${distributorName(state, changed[0].distributorId)}`, 'stock')
    setStockAction(''); setSelected([]); notify(`${stockAction === 'IN' ? 'Added' : stockAction === 'OUT' ? 'Removed' : 'Reconciled'} stock for ${changed.length} product${changed.length === 1 ? '' : 's'}.`, 'success')
  }
  function saveReorder(item, value) {
    const reorder = Number(value)
    if (!Number.isSafeInteger(reorder) || reorder < 0) return notify('Reorder point must be a non-negative whole number.', 'warning')
    update((prev) => ({ ...prev, inventory: prev.inventory.map((row) => keyFor(row) === keyFor(item) ? { ...row, reorder } : row) }))
    notify('Reorder level updated.', 'success')
  }
  function withInventoryTotals(previous, nextInventory) {
    return { ...previous, inventory: nextInventory, products: previous.products.map((product) => ({ ...product, stock: nextInventory.filter((row) => String(row.productId) === String(product.id)).reduce((total, row) => total + Number(row.onHand || 0), 0) })) }
  }
  function parseInvoice() {
    try {
      const parsed = parseErpInvoice(invoiceText, activeDistributors, activeProducts)
      setInvoice(parsed)
      if (!parsed.distributorId) notify(`No active distributor matches GSTIN ${parsed.gstin}.`, 'warning')
      else notify('Invoice parsed. Review product matches before posting.', 'success')
    } catch (error) { notify(`Invalid invoice JSON: ${error.message}`, 'warning') }
  }
  function postInvoice() {
    if (!invoice?.distributorId) return notify('Match the invoice GSTIN to an active distributor first.', 'warning')
    const matched = invoice.items.filter((item) => item.productId && Number(item.pieces) > 0)
    if (!matched.length) return notify('Map at least one invoice line to an active product.', 'warning')
    const invalid = matched.find((item) => Number(item.pieces) % piecesPerBox(state.products.find((product) => product.id === item.productId)) !== 0)
    if (invalid) return notify(`${invalid.name} quantity must be a multiple of its pack size.`, 'warning')
    if ((state.inventoryTransactions || []).some((item) => item.referenceType === 'ERP_INVOICE' && item.referenceId === invoice.name)) return notify('This invoice already appears in the inventory transaction history.', 'warning')
    const piecesByProduct = new Map()
    for (const line of matched) piecesByProduct.set(line.productId, (piecesByProduct.get(line.productId) || 0) + Number(line.pieces))
    const changes = [...piecesByProduct].map(([productId, pieces]) => {
      const product = state.products.find((item) => item.id === productId)
      const row = inventory.find((item) => String(item.distributorId) === String(invoice.distributorId) && String(item.productId) === String(product.id))
      const previousBalance = Number(row?.onHand) || 0
      const boxes = pieces / piecesPerBox(product)
      return { product, row, boxes, previousBalance, newBalance: previousBalance + boxes }
    })
    const createdAt = new Date().toISOString()
    const newTransactions = changes.map(({ product, boxes, previousBalance, newBalance }) => ({ id: `ERP-${Date.now()}-${product.id}`, distributorId: invoice.distributorId, productId: product.id, type: 'IN', quantity: boxes, previousBalance, newBalance, referenceType: 'ERP_INVOICE', referenceId: invoice.name, notes: `ERP invoice ${invoice.name} · ${Number(boxes)} boxes`, createdByEmail: user.email, createdAt, date: todayISO() }))
    update((prev) => {
      const changedInventory = changes.reduce((rows, change) => {
        const index = rows.findIndex((row) => String(row.distributorId) === String(invoice.distributorId) && String(row.productId) === String(change.product.id))
        if (index >= 0) rows[index] = { ...rows[index], onHand: change.newBalance }
        else rows.push({ productId: change.product.id, distributorId: invoice.distributorId, onHand: change.newBalance, reorder: 0 })
        return rows
      }, [...prev.inventory])
      return { ...withInventoryTotals(prev, changedInventory), inventoryTransactions: [...newTransactions, ...(prev.inventoryTransactions || [])] }
    })
    logActivity('ERP invoice received', `${invoice.name} · ${changes.length} products`, 'stock')
    notify(`Added stock for ${changes.length} matched invoice lines.`, 'success')
    setInvoice(null); setInvoiceText('')
  }
  function mapInvoiceProduct(index, productId) {
    setInvoice((previous) => ({ ...previous, items: previous.items.map((item, itemIndex) => itemIndex === index ? { ...item, productId } : item) }))
    if (productId) {
      const item = invoice.items[index]
      update((prev) => ({ ...prev, products: prev.products.map((product) => product.id === productId ? { ...product, erpItemId: item.erpItemId } : product) }))
    }
  }
  const supplyByDistributor = stockTab!=='supply' ? [] : activeDistributors.map((distributor) => {
    const breakdown=supplyRows(state,countsAllowed?reportsFor(ops.entries,distributor.id):[],distributor.id,todayISO(),reservedByInventory)
    const currentValue = breakdown.reduce((total, row) => total + Number(row.estimate) * Number(state.products.find((item) => String(item.id) === row.id)?.rate || 0), 0)
    const boxes = breakdown.reduce((total, row) => total + Number(row.estimate), 0)
    const projected=breakdown.reduce((n,r)=>n+(r.free??0),0)
    const shortage=breakdown.reduce((n,r)=>n+(r.suggested||0),0)
    const plan=!breakdown.length?'Count needed':breakdown.some(r=>['Loose only','No free boxes','Shortfall','Reorder'].includes(r.flag))?'Supply now':breakdown.some(r=>r.flag!=='Healthy')?'Watch':'Healthy'
    return { distributor, currentValue, boxes, reserve:breakdown.reduce((n,r)=>n+r.reserved,0), projected, plan,shortage }
  })
  const visibleTransactions = transactions.filter((item) => (!transactionFrom || item.date >= transactionFrom) && (!transactionTo || item.date <= transactionTo) && (!transactionDistributor || String(item.distributorId) === String(transactionDistributor)) && (!transactionType || item.type === transactionType) && `${productName(state, item.productId)} ${distributorName(state, item.distributorId)} ${item.createdByEmail || ''} ${item.referenceId || ''} ${item.notes || ''}`.toLowerCase().includes(transactionSearch.toLowerCase()))
  const transactionPageCount = Math.max(1, Math.ceil(visibleTransactions.length / transactionPageSize))
  const currentTransactionPage = Math.min(transactionPage, transactionPageCount)
  const pageTransactions = visibleTransactions.slice((currentTransactionPage - 1) * transactionPageSize, currentTransactionPage * transactionPageSize)
  function sendRequest(event) {
    event.preventDefault()
    if (Number(units) <= 0) return notify('Enter a request quantity greater than zero.', 'warning')
    const item = { id: `SR-${Date.now().toString().slice(-5)}`, productId, distributorId, units: Number(units), status: 'Pending', createdBy: user.name, date: todayISO() }
    update((prev) => ({ ...prev, stockRequests: [item, ...prev.stockRequests] }))
    logActivity('Stock request submitted', `${productName(state, productId)} · ${units} units`, 'stock')
    setRequestOpen(false); setUnits(''); notify('Stock request saved for review.', 'success')
  }
  return <>
    <PageHeading eyebrow="FIELD WORK · STOCK REPORT" title="Stock position" subtitle="Review and move distributor inventory with an auditable transaction trail." actions={<><Button variant="secondary" icon="download" onClick={() => downloadCsv('inventory.csv', ['Product', 'Distributor', 'Full boxes', 'Loose pieces', 'Pieces per box', 'Reorder point', 'Status'], filteredInventory.map((row) => [productName(state, row.productId), distributorName(state, row.distributorId), row.onHand, row.loose??0,row.size??'', row.reorder, Number(row.onHand) <= Number(row.reorder) ? 'Low' : 'Healthy']))}>Export</Button>{countsAllowed && <Button onClick={()=>onNavigate('stock_take')}>Distributor count</Button>}<Button variant="primary" icon="plus" onClick={() => setRequestOpen(true)} disabled={!canEdit}>Request stock</Button></>} />
    <div className="metric-grid three"><Metric label="Product / distributor rows" value={inventory.length} note={`${activeProducts.length} active products in scope`} icon="boxes" tone="blue" /><Metric label="At or below reorder point" value={inventory.filter((item) => Number(item.onHand) <= Number(item.reorder)).length} note="Review or replenish stock" icon="warning" tone="amber" /><Metric label="Pending requests" value={stockRequests.filter((item) => item.status === 'Pending').length} note="Awaiting approval" icon="clock" tone="violet" /></div>
    <div className="stock-page-tabs" role="tablist" aria-label="Stock report sections">{[['inventory', 'Inventory'], ['supply', 'Supply plan'], ['transactions', 'Transactions'], ['erp', 'ERP invoice']].map(([key, label]) => <button key={key} role="tab" aria-selected={stockTab === key} className={stockTab === key ? 'active' : ''} onClick={() => setStockTab(key)}>{label}</button>)}</div>
    {stockTab === 'inventory' && <SectionCard title="Distributor inventory" subtitle="Use bulk selection for receipts, removals, and physical counts.">
      <div className="stock-toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search product or distributor" /><select className="toolbar-select" value={actionDistributorId} onChange={(event) => { setActionDistributorId(event.target.value); setSelected([]) }} aria-label="Filter by distributor"><option value="">All assigned distributors</option>{activeDistributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><div className="stock-tabs">{[['all', 'All stock'], ['low', 'Reorder'], ['zero', 'Out of stock']].map(([key, label]) => <button key={key} className={stockView === key ? 'active' : ''} onClick={() => setStockView(key)}>{label}</button>)}</div></div>
      {canEdit && <div className="stock-actionbar"><label><input type="checkbox" checked={filteredInventory.length > 0 && filteredInventory.every((item) => selected.includes(keyFor(item)))} onChange={(event) => setSelected(event.target.checked ? filteredInventory.map(keyFor) : [])} /> Select visible ({selected.length} selected)</label><div><Button variant="secondary" disabled={!selected.length} onClick={() => openStockAction('IN')}>Stock in</Button><Button variant="secondary" disabled={!selected.length} onClick={() => openStockAction('OUT')}>Stock out</Button><Button variant="secondary" disabled={!selected.length} onClick={() => openStockAction('RECONCILE')}>Reconcile</Button></div></div>}
      <DataTable columns={[...(canEdit ? [''] : []), 'Product', 'Distributor', 'On hand (boxes)', 'Reorder point', 'Status', ...(canEdit ? ['Actions'] : [])]} empty="No stock records match these filters.">{filteredInventory.map((row) => { const product = state.products.find((item) => String(item.id) === String(row.productId)); const low = Number(row.onHand) <= Number(row.reorder); const latest = transactions.find((item) => keyFor(item) === keyFor(row)); return <tr key={keyFor(row)}>{canEdit && <td><input type="checkbox" aria-label={`Select ${product?.name || row.productId}`} checked={selected.includes(keyFor(row))} onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, keyFor(row)] : previous.filter((key) => key !== keyFor(row)))} /></td>}<td><b>{product?.name || row.productId}</b><small>{product?.pack} · {product?.category}</small></td><td>{distributorName(state, row.distributorId)}</td><td><b>{row.onHand}</b> boxes{row.loose>0 && <small>+ {row.loose} loose pcs</small>}</td><td>{canEdit ? <input className="stock-reorder-input" aria-label={`Reorder level for ${product?.name || row.productId}`} type="number" min="0" step="1" defaultValue={row.reorder} key={`${keyFor(row)}-${row.reorder}`} onBlur={(event) => Number(event.target.value) !== Number(row.reorder) && saveReorder(row, event.target.value)} /> : `${row.reorder} boxes`}</td><td><Badge tone={low ? 'warning' : 'success'}>{Number(row.onHand) <= 0 ? 'Out of stock' : low ? 'Reorder now' : 'Healthy'}</Badge>{latest && <small>Last {latest.type} · {latest.date}</small>}</td>{canEdit && <td><div className="order-row-actions"><button className="text-action" onClick={() => openStockAction('IN', [row])}>Receive</button><button className="text-action" onClick={() => openStockAction('RECONCILE', [row])}>Count</button></div></td>}</tr>})}</DataTable>
    </SectionCard>}
    {stockTab === 'transactions' && <SectionCard title="Inventory transactions" subtitle="Filter and export the complete audit trail for active distributors."><div className="stock-transaction-filters"><SearchInput value={transactionSearch} onChange={(value) => { setTransactionSearch(value); setTransactionPage(1) }} placeholder="Search product, reference or person" /><Field label="Distributor"><select value={transactionDistributor} onChange={(event) => { setTransactionDistributor(event.target.value); setTransactionPage(1) }}><option value="">All distributors</option>{activeDistributors.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></Field><Field label="Type"><select value={transactionType} onChange={(event) => { setTransactionType(event.target.value); setTransactionPage(1) }}><option value="">All types</option><option value="IN">Stock in</option><option value="OUT">Stock out</option><option value="RECONCILE">Reconciliation</option></select></Field><Field label="From"><input type="date" value={transactionFrom} onChange={(event) => { setTransactionFrom(event.target.value); setTransactionPage(1) }} /></Field><Field label="To"><input type="date" value={transactionTo} min={transactionFrom || undefined} onChange={(event) => { setTransactionTo(event.target.value); setTransactionPage(1) }} /></Field><Button variant="secondary" icon="download" onClick={() => downloadCsv('inventory-transactions.csv', ['Date', 'Product', 'Distributor', 'Type', 'Quantity', 'Previous balance', 'New balance', 'Reference', 'Email', 'Notes'], visibleTransactions.map((item) => [item.date, productName(state, item.productId), distributorName(state, item.distributorId), item.type, item.quantity, item.previousBalance, item.newBalance, `${item.referenceType || ''} ${item.referenceId || ''}`.trim(), item.createdByEmail, item.notes]))}>Export</Button></div><DataTable columns={['Date', 'Product', 'Distributor', 'Type', 'Change', 'Previous', 'New balance', 'Reason', 'Recorded by']} empty="No inventory transactions found.">{pageTransactions.map((item) => <tr key={item.id}><td>{item.date}</td><td>{productName(state, item.productId)}</td><td>{distributorName(state, item.distributorId)}</td><td><Badge tone={item.type === 'IN' ? 'success' : item.type === 'OUT' ? 'warning' : 'info'}>{item.type}</Badge></td><td>{Number(item.quantity) > 0 ? '+' : ''}{item.quantity}</td><td>{item.previousBalance}</td><td>{item.newBalance}</td><td>{item.referenceType || '—'} {item.referenceId || ''}{item.notes ? <small>{item.notes}</small> : null}</td><td>{item.createdByEmail || '—'}</td></tr>)}</DataTable><div className="stock-transaction-pagination"><span>{visibleTransactions.length ? `${(currentTransactionPage - 1) * transactionPageSize + 1}–${Math.min(visibleTransactions.length, currentTransactionPage * transactionPageSize)} of ${visibleTransactions.length}` : '0 transactions'}</span><div><label htmlFor="stock-transaction-page-size">Rows</label><select id="stock-transaction-page-size" value={transactionPageSize} onChange={(event) => { setTransactionPageSize(Number(event.target.value)); setTransactionPage(1) }}>{[25, 50, 100].map((size) => <option value={size} key={size}>{size}</option>)}</select><button disabled={currentTransactionPage <= 1} onClick={() => setTransactionPage((page) => Math.max(1, page - 1))}>Previous</button><b>Page {currentTransactionPage} of {transactionPageCount}</b><button disabled={currentTransactionPage >= transactionPageCount} onClick={() => setTransactionPage((page) => Math.min(transactionPageCount, page + 1))}>Next</button></div></div></SectionCard>}
    {stockTab === 'supply' && <SectionCard title="Distributor supply plan" subtitle="Projected available boxes account for quantities reserved by draft and pending orders."><DataTable columns={['Distributor', 'Current value', 'Total boxes', 'Reserved boxes', 'Free boxes', 'Suggested boxes', 'Supply plan']} empty="No distributor inventory available.">{supplyByDistributor.map((row) => <tr key={row.distributor.id}><td><b>{row.distributor.name}</b><small>{row.distributor.city}</small></td><td>{money(row.currentValue)}</td><td>{row.boxes.toLocaleString('en-IN')}</td><td>{row.reserve.toLocaleString('en-IN')}</td><td>{row.projected.toLocaleString('en-IN')}</td><td>{countsAllowed?<button className="text-action" onClick={()=>onNavigate('stock_take',{distributorId:row.distributor.id,tab:'Supply plan'})}>{row.shortage} · View SKUs</button>:row.shortage}</td><td><Badge tone={row.plan === 'Supply now' ? 'warning' : row.plan === 'Watch' ? 'info' : 'success'}>{row.plan}</Badge></td></tr>)}</DataTable><p className="stock-footnote">Suggestions are calculated per SKU, so a surplus of one product cannot hide a shortage of another. Full boxes are reserved for all open distributor orders.</p></SectionCard>}
    {stockTab === 'erp' && <SectionCard title="ERPNext invoice import" subtitle="Paste a submitted ERP invoice JSON, review GSTIN and item matches, then post stock in one checked batch."><div className="erp-import-input"><Field label="Invoice JSON"><textarea rows="7" value={invoiceText} onChange={(event) => setInvoiceText(event.target.value)} placeholder="Paste the ERPNext invoice JSON here" /></Field><Button variant="secondary" onClick={parseInvoice} disabled={!invoiceText.trim()}>Parse and map</Button></div>{invoice && <div className="erp-review"><div className="erp-invoice-summary"><span>Distributor <b>{invoice.distributorId ? distributorName(state, invoice.distributorId) : 'No GSTIN match'}</b></span><span>Invoice <b>{invoice.name}</b></span><span>Date <b>{invoice.date || 'Not provided'}</b></span><span>GSTIN <b>{invoice.gstin}</b></span></div><DataTable columns={['ERP item', 'ERP code', 'Quantity (pieces)', 'Boxes', 'Product match']} empty="No invoice lines were provided.">{invoice.items.map((item, index) => { const selectedProduct = state.products.find((product) => product.id === item.productId); const count = selectedProduct ? piecesPerBox(selectedProduct) : 1; const boxes = Number(item.pieces) / count; return <tr key={`${item.erpItemId}-${index}`}><td>{item.name}</td><td><code>{item.erpItemId}</code></td><td><input className="stock-reorder-input" type="number" min="0" step="1" value={item.pieces} onChange={(event) => setInvoice((previous) => ({ ...previous, items: previous.items.map((row, rowIndex) => rowIndex === index ? { ...row, pieces: Number(event.target.value) || 0 } : row) }))} /></td><td>{selectedProduct && Number.isInteger(boxes) ? boxes : selectedProduct ? <span className="stock-error">Not a whole box ({count} pieces per pack)</span> : '—'}</td><td><select className="toolbar-select" value={item.productId} onChange={(event) => mapInvoiceProduct(index, event.target.value)}><option value="">No product match</option>{activeProducts.map((product) => <option value={product.id} key={product.id}>{product.name} · {product.erpItemId || 'no ERP code'}</option>)}</select></td></tr>})}</DataTable><div className="erp-post-actions"><span>{invoice.items.filter((item) => item.productId).length} of {invoice.items.length} lines mapped</span><Button variant="primary" disabled={!canEdit || !invoice.distributorId} onClick={postInvoice}>Update inventory from invoice</Button></div></div>}</SectionCard>}
    {stockRequests.length > 0 && <SectionCard title="Stock requests" subtitle="Local sandbox request history."><DataTable columns={['Request', 'Product', 'Distributor', 'Quantity', 'By', 'Date', 'Status']}>{stockRequests.map((item) => <tr key={item.id}><td><b>{item.id}</b></td><td>{productName(state, item.productId)}</td><td>{distributorName(state, item.distributorId)}</td><td>{item.units}</td><td>{item.createdBy}</td><td>{item.date}</td><td><Badge tone={item.status}>{item.status}</Badge></td></tr>)}</DataTable></SectionCard>}
    <Modal open={requestOpen} title="Request stock" description="Send a replenishment request for local review." onClose={() => setRequestOpen(false)} footer={<><Button variant="ghost" onClick={() => setRequestOpen(false)}>Cancel</Button><Button variant="primary" onClick={() => document.getElementById('stock-request-form')?.requestSubmit()}>Submit request</Button></>}><form id="stock-request-form" onSubmit={sendRequest} className="modal-form"><Field label="Distributor"><select value={distributorId} onChange={(event) => setDistributorId(event.target.value)}>{activeDistributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Product"><select value={productId} onChange={(event) => setProductId(event.target.value)}>{activeProducts.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Quantity (boxes)"><input type="number" min="1" value={units} onChange={(event) => setUnits(event.target.value)} required /></Field></form></Modal>
    <Modal open={Boolean(stockAction)} title={stockAction === 'IN' ? 'Receive stock' : stockAction === 'OUT' ? 'Remove stock' : 'Reconcile physical count'} description="Every change records the previous balance, new balance, reason, and signed-in user." onClose={() => setStockAction('')} footer={<><Button variant="ghost" onClick={() => setStockAction('')}>Cancel</Button><Button variant="primary" onClick={() => document.getElementById('stock-action-form')?.requestSubmit()}>{stockAction === 'IN' ? 'Add stock' : stockAction === 'OUT' ? 'Remove stock' : 'Save counts'}</Button></>}><form id="stock-action-form" onSubmit={saveStockAction} className="stock-action-form"><div className="stock-action-products">{selectedRows.map((row) => <div className="stock-action-product" key={keyFor(row)}><div><b>{productName(state, row.productId)}</b><small>{distributorName(state, row.distributorId)} · Current {row.onHand} boxes</small></div><Field label={stockAction === 'RECONCILE' ? 'Physical count (boxes)' : stockAction === 'IN' ? 'Boxes to add' : 'Boxes to remove'}><input autoFocus={false} type="text" inputMode="decimal" placeholder="e.g. 12/2 or 2*6" value={actionValues[keyFor(row)] ?? ''} onChange={(event) => setActionValues((previous) => ({ ...previous, [keyFor(row)]: event.target.value }))} /></Field></div>)}</div>{stockAction !== 'IN' && <Field label={stockAction === 'OUT' ? 'Reason' : 'Reason for discrepancy'}><select value={reason} onChange={(event) => setReason(event.target.value)} required>{(stockAction === 'OUT' ? [['DAMAGE', 'Damage / Expiry'], ['RETURN', 'Return to Company'], ['SAMPLE', 'Sample'], ['THEFT', 'Theft / Loss'], ['OTHER', 'Other']] : [['PHYSICAL_COUNT', 'Physical Count'], ['SYSTEM_ERROR', 'System Error'], ['MISSING_TRANSACTION', 'Missing Transaction'], ['DAMAGE', 'Damage / Expiry'], ['OTHER', 'Other']]).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></Field>}{stockAction === 'IN' && <Field label="PO / invoice reference"><input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Delivery note or batch reference" /></Field>}<Field label="Notes"><textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows="2" placeholder="Additional details" /></Field></form></Modal>
  </>
}
export function AttendancePage({ state, historyState = state, user, canEdit, update, notify, logActivity, isLive = false }) {
  const [photo, setPhoto] = useState(null)
  const [location, setLocation] = useState('')
  const [route, setRoute] = useState(initialDistributor(state, user))
  const [leaveReason, setLeaveReason] = useState('')
  const today = todayISO()
  const record = state.attendance.find((item) => item.userId === user.id && item.date === today)
  const distributorOptions = state.distributors.filter((item) => isActiveRecord(item) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(item.id)))
  function captureLocation() {
    if (!navigator.geolocation) return notify('Location is unavailable in this browser.', 'warning')
    navigator.geolocation.getCurrentPosition((position) => setLocation(`${position.coords.latitude.toFixed(4)}, ${position.coords.longitude.toFixed(4)}`), () => notify('Location permission was not granted.', 'warning'), { timeout: 8000, enableHighAccuracy: true })
  }
  async function checkIn() {
    if (!photo) return notify('Take or select a check-in selfie first.', 'warning')
    if (!location) return notify('Capture your location before checking in.', 'warning')
    const checkInTime = new Date().toISOString()
    const item = { id: `ATT-${Date.now().toString().slice(-5)}`, userId: user.id, userEmail: user.email, date: today, status: 'present', checkIn: new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date()), checkInTime, checkOut: '', distributorId: route, route: distributorName(state, route), checkInPhoto: photo, checkInLocation: location, checkInMapUrl: `https://maps.google.com/?q=${location.replace(/\s/g, '')}` }
    await update((prev) => ({ ...prev, attendance: [item, ...prev.attendance] }))
    logActivity('Attendance check-in', `${user.name} · ${item.checkIn}`, 'attendance'); notify('Checked in successfully.', 'success')
  }
  async function checkOut() {
    if (!photo) return notify('Take or select a check-out selfie first.', 'warning')
    if (!location) return notify('Capture your location before checking out.', 'warning')
    const checkOutIso = new Date().toISOString()
    const checkOutTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date())
    await update((prev) => ({ ...prev, attendance: prev.attendance.map((item) => item.id === record.id ? { ...item, checkOut: checkOutTime, checkOutTime: checkOutIso, checkOutPhoto: photo, checkOutLocation: location, checkOutMapUrl: `https://maps.google.com/?q=${location.replace(/\s/g, '')}` } : item) }))
    logActivity('Attendance check-out', `${user.name} · ${checkOutTime}`, 'attendance'); notify('Checked out successfully.', 'success')
  }
  async function markLeave() {
    if (!leaveReason.trim()) return notify('Add a reason before submitting leave.', 'warning')
    const item = { id: `ATT-${Date.now().toString().slice(-5)}`, userId: user.id, userEmail: user.email, date: today, status: 'leave', leaveReason: leaveReason.trim() }
    await update((prev) => ({ ...prev, attendance: [item, ...prev.attendance] })); logActivity('Leave submitted', user.name, 'attendance'); notify('Leave recorded.', 'success')
  }
  return <>
    <PageHeading eyebrow="FIELD WORK · ATTENDANCE" title="Daily attendance" subtitle="Check in, check out, or submit leave for today." actions={<Badge tone={record ? 'success' : 'warning'}>{record ? record.status === 'leave' ? 'Leave submitted' : record.checkOut ? 'Day complete' : 'Checked in' : 'Not checked in'}</Badge>} />
    {!canEdit && <div className="inline-notice"><Icon name="shield" /> Read-only access: attendance actions are disabled for this profile.</div>}
    <div className="attendance-layout"><SectionCard title="Today’s attendance" subtitle={`${today} · Asia/Kolkata`}><div className="attendance-hero"><div className="attendance-ring"><Icon name={record ? 'check' : 'calendar'} size={26} /></div><div><span>FIELD STATUS</span><h2>{record ? record.status === 'leave' ? 'Leave recorded' : record.checkOut ? 'Attendance complete' : 'You’re checked in' : 'Ready to check in?'}</h2><p>{record?.checkIn ? `Check-in recorded at ${record.checkIn}${record.checkOut ? ` · checked out at ${record.checkOut}` : ''}` : 'Capture a selfie and location to start your day.'}</p></div></div><div className="attendance-fields"><Field label="Work distributor"><select value={route} onChange={(event) => setRoute(event.target.value)} disabled={Boolean(record)}>{distributorOptions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Beat route"><input value={distributorName(state, route)} readOnly /></Field><Field label={record?.checkIn && !record.checkOut ? 'Check-out selfie' : 'Check-in selfie'}><input type="file" accept="image/*" capture="user" onChange={(event) => { const file = event.target.files?.[0]; setPhoto(file ? isLive ? file : file.name : null) }} disabled={Boolean(record?.checkOut || record?.status === 'leave')} />{photo && <small>Selected: {photo.name || photo}</small>}</Field><div className="location-control"><span className="field-label">Current location</span><div className="location-row"><span className={location ? 'location-ready' : ''}><Icon name="pin" size={15} /> {location || 'Not captured'}</span><Button variant="soft" icon="pin" onClick={captureLocation} disabled={Boolean(record?.checkOut || record?.status === 'leave')}>Capture</Button></div></div></div><div className="attendance-actions">{!record && <Button variant="primary" icon="check" onClick={checkIn} disabled={!canEdit}>Confirm check-in</Button>}{record && record.status !== 'leave' && !record.checkOut && <Button variant="primary" icon="check" onClick={checkOut} disabled={!canEdit}>Confirm check-out</Button>}{record?.checkOut && <Badge tone="success">Completed at {record.checkOut}</Badge>}{!record && <span>Photo and location are required in this workflow.</span>}</div></SectionCard><SectionCard title="Submit leave" subtitle="Use when you will not be working in the field today."><Field label="Leave reason"><textarea rows="4" value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} placeholder="Add a short reason" disabled={Boolean(record)} /></Field><div className="form-actions"><Button variant="soft" onClick={markLeave} disabled={!canEdit || Boolean(record)}>Submit leave</Button></div><p className="micro-copy">{isLive ? 'Leave is written to the existing attendance_records table.' : 'This action is saved only to local demo data.'}</p></SectionCard></div>
    <SectionCard title="My recent attendance" subtitle="Latest records for this account, within the selected filters"><DataTable columns={['Date', 'Status', 'Distributor', 'Check-in', 'Check-out']} empty="No attendance records match these filters.">{historyState.attendance.filter((item) => item.userId === user.id || String(item.userEmail || '').toLowerCase() === String(user.email || '').toLowerCase()).slice(0, 7).map((item) => <tr key={item.id}><td>{item.date}</td><td><Badge tone={item.status}>{item.status}</Badge></td><td>{item.distributorId ? distributorName(state, item.distributorId) : '—'}</td><td>{item.checkIn || '—'}</td><td>{item.checkOut || '—'}</td></tr>)}</DataTable></SectionCard>
  </>
}

export function BeatPlanPage({ state, user }) {
  const groups = currentWeekDays(todayISO()).map(({ day, date }) => ({ day, date, outlets: state.outlets.filter((outlet) => isActiveRecord(outlet) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(outlet.distributorId)) && isOutletOnBeat(outlet, state.beatRules, user.email, date)) }))
  const userHasCustomRules = (state.beatRules || []).some((rule) => String(rule.userEmail ?? rule.user_email ?? '').toLowerCase() === String(user.email || '').toLowerCase() && (rule.isActive ?? rule.is_active) !== false)
  const plannedCount = groups.reduce((sum, group) => sum + group.outlets.length, 0)
  const rangeText = `${groups[0]?.date || todayISO()} – ${groups.at(-1)?.date || todayISO()}`
  return <>
    <PageHeading eyebrow="MANAGEMENT · BEAT PLAN" title="Territory beat plan" subtitle="Plan weekly coverage and keep distributor visits balanced." actions={<Button variant="soft" icon="download" onClick={() => downloadCsv('sales2-beat-plan.csv', ['Day', 'Date', 'Outlet', 'Distributor', 'Location'], groups.flatMap((group) => group.outlets.map((outlet) => [group.day, group.date, outlet.name, distributorName(state, outlet.distributorId), outlet.city])))}>Export plan</Button>} />
    <div className="beat-summary"><span className="beat-summary-icon"><Icon name="route" size={22} /></span><div><b>{userHasCustomRules ? `${user.name}’s assigned beat rotation` : 'Visit day rotation'}</b><p>{rangeText} · {plannedCount} planned outlet stops · {userHasCustomRules ? 'Active salesperson beat rules applied.' : 'Outlets follow their assigned visit day; flexible outlets appear on each weekday.'}</p></div><Badge tone="success">Active plan</Badge></div>
    <div className="beat-grid">{groups.map((group, index) => <SectionCard key={group.day} title={group.day} subtitle={`${group.outlets.length} suggested outlets · ${group.date}`} className={group.date === todayISO() ? 'today-beat' : ''}><div className="beat-outlet-list">{group.outlets.map((outlet) => { const visited = state.visits.some((visit) => String(visit.outletId) === String(outlet.id) && visit.date === group.date); const ordered = state.orders.some((order) => String(order.outletId) === String(outlet.id) && order.date === group.date && order.status !== 'Cancelled'); return <div key={outlet.id}><span className="beat-pin"><Icon name={visited ? 'check' : 'pin'} size={14} /></span><div><b>{outlet.name}</b><small>{outlet.city || distributorName(state, outlet.distributorId)} · {distributorName(state, outlet.distributorId)}</small></div><Badge tone={ordered ? 'success' : visited ? 'info' : 'warning'}>{ordered ? 'Ordered' : visited ? 'Visited' : 'Planned'}</Badge></div> })}{!group.outlets.length && <p className="empty-inline">No outlets assigned for this day.</p>}</div></SectionCard>)}</div>
  </>
}

export function TeamPage({ state, filters = {} }) {
  const rangeActive = Boolean(filters.fromDate || filters.toDate)
  const today = todayISO()
  const attendanceRows = state.attendance.filter((row) => rangeActive || row.date === today)
  const visitRows = state.visits.filter((row) => rangeActive || row.date === today)
  const orderRows = state.orders.filter((row) => rangeActive || row.date === today)
  const todayRows = state.users.filter((item) => isActiveRecord(item, { allowUntracked: true })).map((member) => {
    const isPerson = (row) => String(row.createdByEmail || '').toLowerCase() === String(member.email || '').toLowerCase() || row.createdBy === member.name
    const attendance = attendanceRows.filter((row) => row.userId === member.id || String(row.userEmail || '').toLowerCase() === String(member.email || '').toLowerCase()).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0]
    const visits = visitRows.filter(isPerson).length
    const orders = orderRows.filter(isPerson).length
    return { member, attendance, visits, orders }
  })
  const periodLabel = rangeActive ? 'Selected period' : 'Today'
  return <>
    <PageHeading eyebrow="MANAGEMENT · TEAM PULSE" title="Team attendance" subtitle={`Review check-ins, visit activity, and order activity for ${periodLabel.toLowerCase()}.`} actions={<Button variant="soft" icon="download" onClick={() => downloadCsv('sales2-team-attendance.csv', ['Name', 'Email', 'City', 'Attendance', 'Visits', 'Orders'], todayRows.map(({ member, attendance, visits, orders }) => [member.name, member.email, member.city, attendance?.status || 'Not marked', visits, orders]))}>Export team report</Button>} />
    <div className="metric-grid three"><Metric label="Active team" value={todayRows.length} note="Active account profiles" icon="users" tone="blue" /><Metric label="Checked in" value={todayRows.filter((row) => row.attendance?.status === 'present').length} note={`Attendance submitted · ${periodLabel.toLowerCase()}`} icon="calendar" tone="green" /><Metric label="No field activity" value={todayRows.filter((row) => !row.visits && !row.orders).length} note="Review before action" icon="warning" tone="amber" /></div>
    <div className="inline-notice"><Icon name="spark" /> Activity indicators are for supervisor review. Automated attendance rules are configurable in Admin Control and stay in preview mode in this sandbox.</div>
    <SectionCard title={`${periodLabel}’s team`} subtitle={rangeActive ? 'Filtered activity snapshot' : 'Live activity snapshot'}><DataTable columns={['Team member', 'City', 'Distributor scope', 'Attendance', 'Visits', 'Orders', 'Status']}>{todayRows.map(({ member, attendance, visits, orders }) => <tr key={member.id}><td><div className="person-cell"><span className="avatar-mini">{member.name.split(' ').map((part) => part[0]).join('')}</span><span><b>{member.name}</b><small>{member.email}</small></span></div></td><td>{member.city}</td><td>{member.distributors?.length || 0} distributors</td><td>{attendance ? <Badge tone={attendance.status}>{attendance.status}{attendance.checkIn ? ` · ${attendance.checkIn}` : ''}</Badge> : <Badge tone="warning">Not marked</Badge>}</td><td>{visits}</td><td>{orders}</td><td>{visits || orders ? <Badge tone="success">Active</Badge> : <Badge tone="warning">Needs review</Badge>}</td></tr>)}</DataTable></SectionCard>
  </>
}
