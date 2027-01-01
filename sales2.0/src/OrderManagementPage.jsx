import { useState } from 'react'
import Icon from './Icons.jsx'
import { isActiveRecord, todayISO } from './data.js'
import { deliverSampleOrders, openOrder, orderAge } from './stockCycle.js'
import { Badge, Button, DataTable, Field, Modal, PageHeading, SearchInput, SectionCard } from './ui.jsx'

const money = (value) => `₹${Math.round(Number(value) || 0).toLocaleString('en-IN')}`
const findName = (items, id, fallback) => items.find((item) => String(item.id) === String(id))?.[fallback] || id || '—'

export default function OrderManagementPage({ state, user, canEdit, update, notify, logActivity, onNavigate, isLive }) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState('open')
  const [pageIndex, setPageIndex] = useState(1)
  const [pageSize, setPageSize] = useState(20)
  const [selected, setSelected] = useState([])
  const [bulkStatus, setBulkStatus] = useState('')
  const [delivery, setDelivery] = useState(null)
  const [posting,setPosting] = useState(false)
  const today = todayISO()
  const [detail, setDetail] = useState(null)
  const [edit, setEdit] = useState(null)
  const activeDistributorIds = new Set(state.distributors.filter(isActiveRecord).map((item) => String(item.id)))
  const scopedOrders = state.orders.filter((order) => activeDistributorIds.has(String(order.distributorId)) && (['admin', 'nsm','observer'].includes(user.roleId) || user.distributors?.some((id) => String(id) === String(order.distributorId))))
  const delayed = (order) => openOrder(order) && orderAge(order,today)>7
  const counts = {
    open: scopedOrders.filter((order) => ['Draft', 'Pending'].includes(order.status)).length,
    delivered: scopedOrders.filter((order) => order.status === 'Delivered').length,
    cancelled: scopedOrders.filter((order) => order.status === 'Cancelled').length,
    delayed: scopedOrders.filter(delayed).length,
  }
  const rows = scopedOrders.filter((order) => {
    const statusMatch = view === 'all' || (view === 'open' ? ['Draft', 'Pending'].includes(order.status) : view === 'delayed' ? delayed(order) : String(order.status || '').toLowerCase() === view)
    const searchMatch = `${order.id} ${findName(state.outlets, order.outletId, 'name')} ${findName(state.distributors, order.distributorId, 'name')} ${order.createdBy} ${order.createdByEmail || ''}`.toLowerCase().includes(query.toLowerCase())
    return statusMatch && searchMatch
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)))
  const pageCount = Math.max(1, pageSize ? Math.ceil(rows.length / pageSize) : 1)
  const visibleRows = pageSize ? rows.slice((pageIndex - 1) * pageSize, pageIndex * pageSize) : rows
  function chooseView(nextView) { setView(nextView); setPageIndex(1); setSelected([]); setBulkStatus('') }

  function openDelivery(ids) {
    if (!canEdit) return notify('This profile has read-only order access.', 'warning')
    const eligible = scopedOrders.filter((order) => ids.includes(order.id) && ['Draft', 'Pending'].includes(order.status))
    if (!eligible.length) return notify('Choose an open order to deliver.', 'warning')
    const first = eligible[0]
    if (eligible.some(o=>o.fulfillment!==first.fulfillment || o.fulfilledByDistributorId!==first.fulfilledByDistributorId))
      return notify('Select orders with the same fulfilment method and shipping override.', 'warning')
    setDelivery({ ids: eligible.map((order) => order.id), date: todayISO(), remarks: '', fulfillment: first.fulfillment || 'Distributor', fulfilledBy: first.fulfilledByDistributorId || '' })
  }

  async function applyStatus(ids, status) {
    if (!canEdit) return notify('This profile has read-only order access.', 'warning')
    const eligible = scopedOrders.filter((order) => ids.includes(order.id) && order.status === 'Draft')
    if (!eligible.length) return notify('Only Draft orders can use this bulk action.', 'warning')
    if (status === 'Delivered') return openDelivery(eligible.map((order) => order.id))
    if (status !== 'Cancelled') return
    if (!window.confirm(`Cancel ${eligible.length} selected Draft order${eligible.length === 1 ? '' : 's'}?`)) return
    await update((prev) => ({ ...prev, orders: prev.orders.map((order) => eligible.some((item) => item.id === order.id) ? { ...order, status } : order) }))
    logActivity('Orders cancelled', `${eligible.length} Draft orders`, 'order')
    notify(`${eligible.length} orders marked Cancelled.`, 'success')
    setSelected([]); setBulkStatus('')
  }

  async function updateSingle(order, status) {
    if (!canEdit || status === order.status) return
    if (!['Draft', 'Pending'].includes(order.status)) return notify('Delivered and cancelled orders cannot be reopened here.', 'warning')
    if (status === 'Delivered') return openDelivery([order.id])
    if (status === 'Cancelled' && !window.confirm(`Cancel order ${order.id}?`)) return
    await update((prev) => ({ ...prev, orders: prev.orders.map((item) => item.id === order.id ? { ...item, status } : item) }))
    logActivity(`Order marked ${status.toLowerCase()}`, order.id, 'order')
    notify(`${order.id} marked ${status}.`, 'success')
  }

  async function saveDelivery() {
    if (!delivery?.ids?.length || posting || !canEdit) return
    if (!delivery.date) return notify('Choose the delivery date.', 'warning')
    if (delivery.fulfillment === 'Self Serving' && user.roleId !== 'admin') return notify('Only an administrator can choose self fulfilment.', 'warning')
    const eligible = scopedOrders.filter((order) => delivery.ids.includes(order.id) && ['Draft', 'Pending'].includes(order.status))
    if (!eligible.length) { setDelivery(null); return notify('These orders are no longer open. Refresh and try again.', 'warning') }
    if (delivery.date>today || eligible.some(order=>order.date>delivery.date))
      return notify('Delivery must be between the order date and today.', 'warning')
    const delivered = eligible.map(order=>({...order, status:'Delivered',deliveryDate:delivery.date,
      deliveryRemarks:delivery.remarks.trim(),fulfillment:delivery.fulfillment,
      fulfilledByDistributorId:delivery.fulfillment==='Self Serving'?'':delivery.fulfilledBy}))
    setPosting(true)
    try {
      const saved = await update(prev=>{
        const replacements=new Map(delivered.map(o=>[o.id,o]))
        if (prev.orders.filter(o=>replacements.has(o.id) && openOrder(o)).length!==delivery.ids.length)
          throw Error('The selected orders have changed. Reopen the delivery form.')
        if (!isLive) return deliverSampleOrders(prev,delivered,user,today)
        return {...prev,orders:prev.orders.map(o=>replacements.get(o.id) || o)}
      })
      if (saved===false) return
    } catch(error) { return notify(error.message,'warning') }
    finally { setPosting(false) }
    logActivity('Orders marked delivered', `${eligible.length} orders`, 'order')
    notify(`${eligible.length} order${eligible.length === 1 ? '' : 's'} marked Delivered.`, 'success')
    setSelected([]); setBulkStatus(''); setDelivery(null); setView('delivered')
  }

  async function saveEdit() {
    if (!edit) return
    const lines = edit.lines.filter((line) => Number(line.qty) > 0).map((line) => ({ ...line, qty: Math.floor(Number(line.qty)), rate: Number(line.rate) || 0 }))
    if (!lines.length) return notify('An order must contain at least one product.', 'warning')
    const saved = { ...edit, lines, total: lines.reduce((sum, line) => sum + line.qty * line.rate, 0) }
    await update((prev) => ({ ...prev, orders: prev.orders.map((order) => order.id === saved.id ? saved : order) }))
    logActivity('Draft order updated', saved.id, 'order')
    notify(`${saved.id} updated.`, 'success')
    setEdit(null)
  }

  const orderOutlet = (id) => findName(state.outlets, id, 'name')
  const orderDistributor = (id) => findName(state.distributors, id, 'name')
  const product = (id) => findName(state.products, id, 'name')
  const kpis = [['open', 'Draft / Pending', counts.open, 'Open orders', 'clipboard'], ['delivered', 'Delivered', counts.delivered, 'Completed fulfilment', 'check'], ['cancelled', 'Cancelled', counts.cancelled, 'Closed without fulfilment', 'close'], ['delayed', 'Delayed', counts.delayed, 'Follow up after 7 days', 'clock']]

  return <>
    <PageHeading eyebrow="MANAGEMENT · ORDER MANAGEMENT" title="Order control" subtitle="Review orders, complete delivery, and keep fulfilment traceable." actions={<Button variant="primary" icon="plus" disabled={!canEdit} onClick={() => onNavigate('order_form')}>Create order</Button>} />
    <div className="order-kpi-grid">{kpis.map(([key, label, value, note, icon]) => <button key={key} className={`order-kpi ${view === key ? 'selected' : ''}`} onClick={() => chooseView(view === key ? 'all' : key)}><span className={`order-kpi-icon ${key}`}><Icon name={icon} size={17} /></span><span><small>{label}</small><b>{value}</b><em>{note}</em></span></button>)}</div>
    <SectionCard title={view === 'open' ? 'Open orders' : view === 'delivered' ? 'Delivered orders' : view === 'cancelled' ? 'Cancelled orders' : view === 'delayed' ? 'Delayed orders' : 'All orders'} subtitle={`${rows.length} records in this view`}>
      <div className="table-toolbar"><SearchInput value={query} onChange={(value) => { setQuery(value); setPageIndex(1) }} placeholder="Search order, outlet, distributor, person" /><select className="toolbar-select" aria-label="Order status filter" value={view} onChange={(event) => chooseView(event.target.value)}>{[['all', 'All statuses'], ['open', 'Draft / Pending'], ['delivered', 'Delivered'], ['cancelled', 'Cancelled'], ['delayed', 'Delayed']].map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></div>
      {selected.length > 0 && <div className="order-bulkbar"><div><b>{selected.length} draft order{selected.length === 1 ? '' : 's'} selected</b><small>Delivery confirms through the existing inventory-aware workflow.</small></div><select aria-label="Bulk order action" value={bulkStatus} onChange={(event) => setBulkStatus(event.target.value)}><option value="">Choose action</option><option value="Delivered">Mark delivered</option><option value="Cancelled">Cancel orders</option></select><Button variant="primary" disabled={!bulkStatus || !canEdit} onClick={() => applyStatus(selected, bulkStatus)}>Apply</Button><Button variant="ghost" onClick={() => { setSelected([]); setBulkStatus('') }}>Clear</Button></div>}
      <DataTable columns={['', 'Order', 'Outlet', 'Distributor', 'Created by', 'Date', 'Total', 'Status', 'Fulfilment', 'Actions']} empty="No orders match these filters.">{visibleRows.map((order) => { const open = ['Draft', 'Pending'].includes(order.status); return <tr key={order.id}><td><input type="checkbox" aria-label={`Select draft order ${order.id}`} checked={selected.includes(order.id)} disabled={!canEdit || order.status !== 'Draft'} onChange={(event) => setSelected((previous) => event.target.checked ? [...previous, order.id] : previous.filter((id) => id !== order.id))} /></td><td><b className="table-primary">{order.id}</b><small>{order.lines?.length || 0} products</small></td><td>{orderOutlet(order.outletId)}</td><td>{orderDistributor(order.distributorId)}</td><td>{order.createdBy}<small>{order.createdByEmail || ''}</small></td><td>{order.date}<small>{open?(delayed(order)?'Follow up · ':'Open · ')+orderAge(order,today)+' days':order.deliveryDate?'Delivered '+order.deliveryDate+' · '+orderAge(order,today)+' days':''}</small></td><td><b>{money(order.total)}</b></td><td>{open && canEdit ? <select aria-label={`Change ${order.id} status`} className="order-row-status" value={order.status} onChange={(event) => updateSingle(order, event.target.value)}><option>Draft</option><option>Pending</option><option>Delivered</option><option>Cancelled</option></select> : <Badge tone={order.status}>{order.status}</Badge>}</td><td><Badge tone={order.fulfillment === 'Self Serving' ? 'warning' : 'info'}>{order.fulfillment || 'Distributor'}</Badge></td><td><div className="order-row-actions"><button className="text-action" onClick={() => setDetail(order)}>Details</button>{order.status === 'Draft' && <button className="text-action" disabled={!canEdit} onClick={() => setEdit(structuredClone({ ...order, lines: order.lines.map((line) => ({ ...line, originalQty: line.qty })) }))}>Edit</button>}</div></td></tr>})}</DataTable>
      <div className="order-pagination"><span>{rows.length ? `${pageSize ? (pageIndex - 1) * pageSize + 1 : 1}–${pageSize ? Math.min(rows.length, pageIndex * pageSize) : rows.length} of ${rows.length}` : '0 orders'}</span><div><label htmlFor="order-page-size">Rows</label><select id="order-page-size" value={pageSize} onChange={(event) => { setPageSize(Number(event.target.value)); setPageIndex(1) }}>{[10, 20, 50, 100].map((size) => <option key={size}>{size}</option>)}<option value="0">All</option></select><button disabled={pageIndex <= 1} onClick={() => setPageIndex((current) => Math.max(1, current - 1))}>Previous</button><b>Page {pageIndex} of {pageCount}</b><button disabled={pageIndex >= pageCount} onClick={() => setPageIndex((current) => Math.min(pageCount, current + 1))}>Next</button></div></div>
      <div className="table-foot"><span>Showing {rows.length} of {scopedOrders.length} orders</span><span className="local-note"><Icon name="shield" size={13} /> {state.orders.some((order) => order.databaseId) ? 'Current K95 access rules apply' : 'Changes stay in this demo'}</span></div>
    </SectionCard>

    <Modal open={Boolean(detail)} title={`Order ${detail?.id || ''}`} description="Order record and fulfilment history." onClose={() => setDetail(null)} size="large" footer={<Button variant="ghost" onClick={() => setDetail(null)}>Close</Button>}>
      {detail && <div className="order-detail-layout"><div className="order-detail-meta"><div><small>OUTLET</small><b>{orderOutlet(detail.outletId)}</b></div><div><small>DISTRIBUTOR</small><b>{orderDistributor(detail.distributorId)}</b></div><div><small>CREATED BY</small><b>{detail.createdBy}</b><em>{detail.createdByEmail || ''}</em></div><div><small>ORDER DATE</small><b>{detail.date}</b></div><div><small>FULFILMENT</small><b>{detail.fulfillment || 'Distributor'}</b></div><div><small>STATUS</small><b>{detail.status}</b></div>{detail.deliveryDate && <div><small>DELIVERY DATE</small><b>{detail.deliveryDate}</b></div>}{detail.deliveryRemarks && <div className="span-all"><small>DELIVERY REMARKS</small><b>{detail.deliveryRemarks}</b></div>}{detail.comment && <div className="span-all"><small>ORDER COMMENT</small><b>{detail.comment}</b></div>}</div><DataTable columns={['Product', 'Quantity', 'Rate', 'Line total']}>{detail.lines?.map((line) => <tr key={line.productId}><td>{product(line.productId)}</td><td>{line.qty}</td><td>{money(line.rate)}</td><td>{money(line.qty * line.rate)}</td></tr>)}</DataTable><div className="order-detail-total"><span>Order total</span><b>{money(detail.total)}</b></div></div>}
    </Modal>
    <Modal open={Boolean(edit)} title={`Edit draft ${edit?.id || ''}`} description="Adjust quantities and order details before fulfilment." onClose={() => setEdit(null)} size="large" footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button variant="primary" icon="check" onClick={saveEdit} disabled={!canEdit}>Save draft changes</Button></>}>
      {edit && <div className="order-edit-form"><Field label="Fulfilment type"><select value={edit.fulfillment || 'Distributor'} onChange={(event) => setEdit((previous) => ({ ...previous, fulfillment: event.target.value }))}><option>Distributor</option>{user.roleId === 'admin' && <option>Self Serving</option>}</select></Field><Field label="Order comment"><textarea rows="3" value={edit.comment || ''} onChange={(event) => setEdit((previous) => ({ ...previous, comment: event.target.value }))} /></Field><DataTable columns={['Product', 'Original quantity', 'New quantity', 'Rate', 'Line total']}>{edit.lines?.map((line, index) => <tr key={line.productId}><td>{product(line.productId)}</td><td>{line.originalQty}</td><td><input className="edit-line-qty" aria-label={`Quantity ${product(line.productId)}`} type="number" min="0" step="1" value={line.qty} onChange={(event) => setEdit((previous) => ({ ...previous, lines: previous.lines.map((item, itemIndex) => itemIndex === index ? { ...item, qty: Math.max(0, Number(event.target.value) || 0) } : item) }))} /></td><td>{money(line.rate)}</td><td>{money(Number(line.qty) * Number(line.rate))}</td></tr>)}</DataTable><div className="order-detail-total"><span>Revised total</span><b>{money(edit.lines.reduce((sum, line) => sum + Number(line.qty) * Number(line.rate), 0))}</b></div></div>}
    </Modal>
    <Modal open={Boolean(delivery)} title={delivery?.ids?.length > 1 ? `Deliver ${delivery.ids.length} orders` : `Deliver order ${delivery?.ids?.[0] || ''}`} description="Confirm delivery details. Distributor inventory follows the current K95 database workflow." onClose={() => setDelivery(null)} footer={<><Button variant="ghost" onClick={() => setDelivery(null)}>Cancel</Button><Button variant="primary" icon="check" onClick={saveDelivery} disabled={!canEdit||posting}>Confirm delivery</Button></>}>
      {delivery && <div className="delivery-form"><div className="delivery-order-list"><Icon name="truck" size={17} /><span><b>{delivery.ids.join(', ')}</b><small>{delivery.ids.length} open order{delivery.ids.length === 1 ? '' : 's'} selected</small></span></div><div className="field-grid"><Field label="Delivery date"><input type="date" max={today} value={delivery.date} onChange={(event) => setDelivery((previous) => ({ ...previous, date: event.target.value }))} /></Field><Field label="Fulfilment type"><select value={delivery.fulfillment} disabled={scopedOrders.filter((order) => delivery.ids.includes(order.id)).some((order) => order.inventoryDeducted)} onChange={(event) => setDelivery((previous) => ({ ...previous, fulfillment: event.target.value, fulfilledBy: '' }))}><option>Distributor</option>{user.roleId === 'admin' && <option>Self Serving</option>}</select></Field>{delivery.fulfillment === 'Distributor' && user.roleId === 'admin' && <Field label="Fulfilled by"><select value={delivery.fulfilledBy} onChange={(event) => setDelivery((previous) => ({ ...previous, fulfilledBy: event.target.value }))}><option value="">Same as distributor</option>{state.distributors.filter(isActiveRecord).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>}</div><Field label="Delivery remarks"><textarea rows="3" value={delivery.remarks} onChange={(event) => setDelivery((previous) => ({ ...previous, remarks: event.target.value }))} placeholder="Optional delivery note" /></Field><div className="inline-notice"><Icon name="shield" /> Confirm only after the outlet receives its order. Distributor delivery deducts stock once. Self fulfilment is available to administrators and does not deduct distributor stock.</div></div>}
    </Modal>
  </>
}
