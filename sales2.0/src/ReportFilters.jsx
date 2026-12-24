import { useState } from 'react'
import { DEFAULT_SCOPE, monthEnd, STATUSES } from './analytics.js'
import { EMPTY_FILTERS } from './filterState.js'
import { Button, Field, Modal } from './ui.jsx'
import { isActiveRecord } from './data.js'

function Choices({ title, items, selected, onChange }) {
  const all = selected.length === items.length
  return <fieldset className="ia-choices">
    <legend>{title}</legend>
    <button type="button" onClick={() => onChange(all ? [] : items.map(i => i.id))}>{all ? 'Clear selection' : 'Select all'}</button>
    <div>{items.map(({ id, name }) => <label key={id}>
      <input type="checkbox" checked={selected.includes(id)} onChange={e => onChange(e.target.checked ? [...selected, id] : selected.filter(x => x !== id))} />
      {name}
    </label>)}</div>
  </fieldset>
}

export default function ReportFilters({ filters, scope, range, state, distributors, user, coverage, onClose, onApply }) {
  const [draft, setDraft] = useState({ ...filters, fromDate: range.from, toDate: range.to })
  const [statuses, setStatuses] = useState(scope.statuses)
  const [cities, setCities] = useState(scope.cities)
  const [partners, setPartners] = useState(filters.distributorId ? [String(filters.distributorId)] :
    scope.distributors.length ? scope.distributors : distributors.filter(d => !cities.length || cities.includes(d.city)).map(d => String(d.id)))
  const directory = distributors.filter(d => !cities.length || cities.includes(d.city)).map(d => ({ id: String(d.id), name: d.name }))
  const selected = directory.filter(d => partners.includes(d.id)).map(d => d.id)
  const outlets = state.activeOutlets.filter(o => selected.includes(String(o.distributorId)))
  const people = state.users.filter(u => isActiveRecord(u, { allowUntracked: true }) && (user.roleId === 'admin' || coverage || u.id === user.id))
  const change = patch => setDraft(current => ({ ...current, ...patch }))
  const field = key => ({ value: draft[key], onChange: e => change({ [key]: e.target.value }) })
  const invalid = !draft.fromDate || !draft.toDate || draft.fromDate > draft.toDate ? 'Choose a valid date range.' :
    !statuses.length ? 'Select at least one order status.' : !selected.length ? 'Select at least one distributor.' : ''
  function apply() {
    const all = selected.length === directory.length
    const sameDates = draft.fromDate === range.from && draft.toDate === range.to
    onApply({ ...draft, personEmail: draft.personEmail.trim(),
      fromDate: sameDates ? filters.fromDate : draft.fromDate,
      toDate: sameDates ? filters.toDate : draft.toDate,
      distributorId: !all && selected.length === 1 ? selected[0] : '',
      outletId: outlets.some(o => String(o.id) === String(draft.outletId)) ? draft.outletId : ''
    }, { cities, distributors: !all && selected.length > 1 ? selected : [], statuses: STATUSES.filter(s => statuses.includes(s)) })
  }
  return <Modal open title="Filter analytics" size="large" onClose={onClose}
    description="Activity dates use Indian Standard Time. City, multiple distributors and order status apply only to analytics."
    footer={<><Button variant="ghost" onClick={() => onApply(EMPTY_FILTERS, DEFAULT_SCOPE)}>Clear filters</Button>
      <Button variant="soft" onClick={onClose}>Cancel</Button>
      <Button variant="primary" disabled={!!invalid} onClick={apply} icon="filter">Apply filters</Button></>}>
    <div className="ia-filter">
      <div className="ia-filter-dates">
        <Field label="Month"><input type="month" value={draft.fromDate?.slice(0, 7) || ''} onChange={e => {
          if (!e.target.value) return
          const fromDate = e.target.value + '-01'
          change({ fromDate, toDate: range.today.startsWith(e.target.value) ? range.today : monthEnd(fromDate) })
        }} /></Field>
        <Field label="From date"><input type="date" {...field('fromDate')} /></Field>
        <Field label="To date"><input type="date" {...field('toDate')} /></Field>
      </div>
      <Choices title="Order status" items={STATUSES.map(id => ({ id, name: id }))} selected={statuses} onChange={setStatuses} />
      <Choices title="Cities · empty includes all" items={[...new Set(distributors.map(d => d.city).filter(Boolean))].sort().map(id => ({ id, name: id }))}
        selected={cities} onChange={values => {
          setCities(values)
          setPartners(distributors.filter(d => !values.length || values.includes(d.city)).map(d => String(d.id)))
          change({ outletId: '' })
        }} />
      <Choices title="Distributors" items={directory} selected={selected} onChange={values => { setPartners(values); change({ outletId: '' }) }} />
      <div className="modal-form filter-fields">
        <Field label="Outlet"><select {...field('outletId')}><option value="">All outlets</option>{outlets.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></Field>
        <Field label="Person / email"><input list="ia-people" placeholder="Type or choose an email" {...field('personEmail')} />
          <datalist id="ia-people">{people.map(p => <option key={p.id} value={p.email}>{p.name}</option>)}</datalist></Field>
        <Field label="Buy status"><select {...field('buyStatus')}><option value="">All buying activity</option><option value="buyer">Buyer outlets</option><option value="nonbuyer">Non-buyer outlets</option></select></Field>
        <Field label="Beat plan"><select {...field('beatDay')}><option value="">All beat days</option>
          {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'Flexible'].map(d => <option key={d}>{d}</option>)}</select></Field>
      </div>
      {invalid && <p className="filter-validation" role="alert">{invalid}</p>}
    </div>
  </Modal>
}
