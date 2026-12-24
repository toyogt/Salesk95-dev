import { useEffect, useState } from 'react'
import Icon from './Icons.jsx'
import { isActiveRecord } from './data.js'
import { Button, Field, Modal } from './ui.jsx'

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Flexible']

export default function FilterPopup({ open, filters, state, onClose, onApply }) {
  const [draft, setDraft] = useState(filters)
  useEffect(() => { if (open) setDraft(filters) }, [open, filters])

  const distributors = state.distributors.filter(isActiveRecord)
  const activeDistributorIds = new Set(distributors.map((item) => String(item.id)))
  const outlets = state.outlets.filter((outlet) => isActiveRecord(outlet) && activeDistributorIds.has(String(outlet.distributorId)) && (!draft.distributorId || String(outlet.distributorId) === String(draft.distributorId)))
  const users = state.users.filter((user) => isActiveRecord(user, { allowUntracked: true }))
  const update = (key) => (event) => setDraft((current) => ({ ...current, [key]: event.target.value }))
  const dateOrderInvalid = Boolean(draft.fromDate && draft.toDate && draft.fromDate > draft.toDate)
  const clear = () => {
    const empty = { fromDate: '', toDate: '', distributorId: '', outletId: '', personEmail: '', buyStatus: '', beatDay: '' }
    setDraft(empty)
    onApply(empty)
  }

  return <Modal open={open} title="Filter workspace" description="Choose the records and activity you want to see." onClose={onClose} size="large" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="ghost" icon="close" onClick={clear}>Clear filters</Button><Button variant="primary" icon="filter" disabled={dateOrderInvalid} onClick={() => onApply(draft)}>Apply filters</Button></>}>
    <div className="filter-modal-content">
      <div className="filter-section-heading"><span><Icon name="calendar" size={15} /></span><div><b>Activity period</b><small>Filter visits, orders, and attendance by date.</small></div></div>
      <div className="modal-form filter-fields">
        <Field label="From date"><input type="date" value={draft.fromDate} max={draft.toDate || undefined} onChange={update('fromDate')} /></Field>
        <Field label="To date"><input type="date" value={draft.toDate} min={draft.fromDate || undefined} onChange={update('toDate')} /></Field>
        <Field label="Distributor"><select value={draft.distributorId} onChange={(event) => setDraft((current) => ({ ...current, distributorId: event.target.value, outletId: '' }))}><option value="">All distributors</option>{distributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Outlet"><select value={draft.outletId} onChange={update('outletId')}><option value="">All outlets</option>{outlets.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
        <Field label="Person / email"><input type="email" list="workspace-filter-users" value={draft.personEmail} onChange={update('personEmail')} placeholder="Type or choose an email" /><datalist id="workspace-filter-users">{users.map((item) => <option key={item.id} value={item.email}>{item.name}</option>)}</datalist></Field>
        <Field label="Buy status"><select value={draft.buyStatus} onChange={update('buyStatus')}><option value="">All buying activity</option><option value="buyer">Buyer outlets</option><option value="nonbuyer">Non-buyer outlets</option></select></Field>
        <Field label="Beat plan"><select value={draft.beatDay} onChange={update('beatDay')}><option value="">All beat days</option>{WEEKDAYS.map((day) => <option key={day} value={day}>{day}</option>)}</select></Field>
      </div>
      {dateOrderInvalid && <p className="filter-validation" role="alert">The start date must be before or equal to the end date.</p>}
      <div className="filter-help"><Icon name="spark" size={15} /><span>Applied filters follow you across reports and activity lists. Clear filters to restore the full workspace view.</span></div>
    </div>
  </Modal>
}
