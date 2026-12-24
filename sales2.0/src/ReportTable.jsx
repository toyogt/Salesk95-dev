import { useMemo, useState } from 'react'
import { Badge, Modal, SearchInput } from './ui.jsx'
import Icon from './Icons.jsx'

const decimal = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 })
const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 })
const clock = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })
const calendar = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
export const num = v => decimal.format(v)
export const money = v => rupees.format(v)
export const percent = v => num(v) + '%'
export const time = v => Number.isFinite(new Date(v).getTime()) ? clock.format(new Date(v)) : '—'
export const date = v => calendar.format(new Date(v))
export const span = ({ from, to }) => date(from) + (from.slice(0,4) !== to.slice(0,4) ? ' ' + from.slice(0,4) : '') +
  (from === to ? '' : ' – ' + date(to)) + ' ' + to.slice(0, 4)
export const outletName = (report, row) => report.catalog.get(row.outletId)?.name || (row.outletId ? 'Archived outlet' : row.newOutletName || 'New outlet')
export const partnerName = (report, row) => report.distributors.get(String(row.distributorId))?.name || '—'
export const col = (label, key, format, numeric = !!format) => ({ label, value: typeof key === 'function' ? key : r => r[key], format, numeric })

const compare = new Intl.Collator('en-IN', { numeric: true, sensitivity: 'base' })
const PAGE = 10
export function ReportTable({ title, subtitle, columns, rows, onRow, canExport, tools }) {
  const [hidden,setHidden]=useState([])
  const catalog=columns
  columns=catalog.filter(c=>!hidden.includes(c.label))
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState({ index: -1, dir: 1 })
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const results = useMemo(() => {
    const term = query.trim().toLowerCase()
    const filtered = term ? rows.filter(r => columns.some(c => String(c.value(r) ?? '').toLowerCase().includes(term))) : rows
    const key = columns[sort.index]?.value
    if (!key) return filtered
    return [...filtered].sort((a, b) => {
      const left = key(a), right = key(b)
      return sort.dir * (typeof left === 'number' && typeof right === 'number' ? left - right : compare.compare(left ?? '', right ?? ''))
    })
  }, [query, sort, rows, columns])
  const last = Math.max(0, Math.ceil(results.length / PAGE) - 1)
  const page = Math.min(last, index)
  const start = page * PAGE
  async function save(format) {
    if (!canExport || !format || busy || !results.length) return
    setBusy(true)
    setError('')
    try {
      const { exportReport } = await import('./reportExport.js')
      await exportReport(format, title, columns.map(c => c.label), results.map(row => columns.map(c => c.value(row) ?? '')))
    } catch (e) {
      setError(e.message || 'Export failed. Try again or choose CSV.')
    } finally { setBusy(false) }
  }
  return <section className="ia-panel ia-table">
    <header><div><h3>{title}</h3>{subtitle && <p>{subtitle}</p>}</div>{tools}</header>
    <div className="ia-list-controls">
      <SearchInput value={query} onChange={v => { setIndex(0); setQuery(v) }} placeholder="Search records" />
      <details className="column-chooser"><summary>Columns · {columns.length}</summary><div>
        <button onClick={()=>setHidden([])}>Show all</button>
        {catalog.map(c=><label key={c.label}><input type="checkbox" disabled={columns.length===1 && !hidden.includes(c.label)} checked={!hidden.includes(c.label)}
          onChange={()=>{setSort({index:-1,dir:1});setIndex(0);setHidden(old=>old.includes(c.label)?old.filter(x=>x!==c.label):[...old,c.label])}} />{c.label}</label>)}
      </div></details>
      {canExport && <label><Icon name="download" size={15} /><select value="" aria-label="Export matching records" disabled={!results.length || busy} onChange={e => save(e.target.value)}>
        <option value="" disabled>{busy ? 'Exporting…' : 'Export'}</option><option value="xlsx">Excel</option><option value="png">Image (PNG)</option><option value="csv">CSV</option><option value="pdf">PDF</option>
      </select></label>}
    </div>
    {error && <p role="alert">{error}</p>}
    <div className="ia-scroller" tabIndex={0} aria-label={title}>
      <table><thead><tr>{columns.map(({ label, numeric }, i) => <th key={label} className={numeric ? 'ia-numeric' : ''}
        aria-sort={sort.index !== i ? 'none' : sort.dir === 1 ? 'ascending' : 'descending'}>
        <button onClick={() => { setIndex(0); setSort({ index: i, dir: sort.index === i ? -sort.dir : numeric ? -1 : 1 }) }}>
          {label} <span aria-hidden>{sort.index !== i ? '↕' : sort.dir === 1 ? '↑' : '↓'}</span>
        </button></th>)}</tr></thead>
        <tbody>{results.slice(start, start + PAGE).map((row, i) => <tr key={row.databaseId ?? row.id ?? i}>
          {columns.map((c, j) => {
            const value = c.value(row)
            const content = value == null ? '—' : c.format ? c.format(value, row) : String(value)
            return <td key={c.label} className={c.numeric ? 'ia-numeric' : ''}>{!j && onRow ?
              <button className="ia-link" onClick={() => onRow(row)}>{content}<Icon name="chevron" size={13} /></button> : content}</td>
          })}
        </tr>)}</tbody>
      </table>
      {!results.length && <div className="ia-empty">{query ? 'No matching records. Try a different search.' : 'No records for this selection.'}</div>}
    </div>
    <footer><span aria-live="polite">{results.length ? num(start + 1) + '–' + num(Math.min(start + PAGE, results.length)) + ' of ' + num(results.length) : '0 records'}</span>
      <button aria-label="Previous page" disabled={!page} onClick={() => setIndex(page - 1)}>‹</button>
      <button aria-label="Next page" disabled={page === last} onClick={() => setIndex(page + 1)}>›</button>
    </footer>
  </section>
}

export function Ledger({ title, rows, visits = false, report, canExport, coverage = false }) {
  const [order, setOrder] = useState(null)
  const timeCol = col('Time IST', r => time(r.createdAt))
  const columns = [col(visits ? 'Visit' : 'Order', 'id'), col('Date', 'date'), timeCol,
    col('Outlet', r => outletName(report, r)), col('Distributor', r => partnerName(report, r))]
  if (!coverage) columns.push(col('Person', 'actor'))
  if (visits) {
    columns.push(col('Visit type', 'type'))
    if (!coverage) columns.push(col('Notes', 'notes'))
  } else {
    columns.push(col('Status', 'status', s => <Badge tone={s}>{s}</Badge>, false))
    if (!coverage) columns.push(col('Boxes', 'boxes', num), col('Sales (INR)', 'amount', money))
  }
  const sorted = useMemo(() => [...rows].sort((a,b) => b.date.localeCompare(a.date) || Date.parse(b.createdAt) - Date.parse(a.createdAt)), [rows])
  return <>
    {order && <div className="ia-lines">
      <button className="ia-link" onClick={() => setOrder(null)}>← All orders</button>
      <h3>{order.id} · {outletName(report, order)}</h3>
      {order.lines.map((l, i) => <div key={i}><span>{report.products?.get(String(l.productId))?.name || l.productId}</span>
        <small>{num(l.qty)} × {money(l.rate)}</small><b>{money(l.qty * l.rate)}</b></div>)}
      <div><b>Order total</b><strong>{money(order.amount)}</strong></div>
    </div>}
    <div hidden={!!order}><ReportTable title={title} columns={columns} rows={sorted} canExport={canExport} onRow={!visits && !coverage ? setOrder : null} /></div>
  </>
}

export function RecordsPopup({ detail, report, canExport, close }) {
  return <Modal open onClose={close} title={detail.title} size="large"
    description={num(detail.rows.length) + (detail.visits ? ' visits' : ' orders') + ' · ' + span(report.range)}>
    <Ledger title={detail.visits ? 'Visit log' : 'Order details'} rows={detail.rows} report={report} visits={detail.visits} canExport={canExport} />
  </Modal>
}
