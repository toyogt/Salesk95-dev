import { useState } from 'react'
import Icon from './Icons.jsx'
import { ratio, sum } from './analytics.js'
import { col, Ledger, money, num, outletName, partnerName, percent, ReportTable, time } from './ReportTable.jsx'
import { Change } from './Performance.jsx'

const colors = { Draft: '#8a9b98', Pending: '#e4a548', Confirmed: '#6687db', Delivered: '#1c9a78' }

export function Breakdown({ report, open, overview }) {
  const [kind, setKind] = useState(overview ? 'partners' : 'productMix')
  const rows = report[kind]
  const drill = row => open({ title: row.name, rows: report.orders.filter(o =>
    kind === 'partners' ? o.distributorId === row.id : row.orderIds.has(o.databaseId ?? o.id)) })
  return <div className="ia-halves">
    <section className="ia-panel ia-rank"><header><h3>Sales leaders</h3>
      <select aria-label="Rank sales by" value={kind} onChange={e => setKind(e.target.value)}>
        <option value="partners">Distributors</option><option value="productMix">Products</option>
      </select></header>
      <p>Top five by booked value · change vs prior period</p>
      {rows.slice(0,5).map(row => <button key={row.id} onClick={() => drill(row)}>
        <div><span>{row.name}</span><Change value={row.amount} before={row.before} /><b>{money(row.amount)}</b></div>
        <i><span style={{ width: percentCSS(row.amount, rows[0].amount) }} /></i>
      </button>)}
      {!rows.length && <div className="ia-empty">No sales in this period</div>}
    </section>
    <section className="ia-panel ia-pipeline">
      <header><h3>Order pipeline</h3><button className="ia-link" onClick={() => open({ title: 'All orders', rows: report.orders })}>View orders <Icon name="arrow" size={13} /></button></header>
      <p>{money(report.average)} average order · {num(report.count)} orders</p>
      <div className="ia-stack">{report.pipeline.map(p => <i key={p.status} style={{ background: colors[p.status], width: percentCSS(p.amount, report.amount) }} />)}</div>
      {report.pipeline.map(p => <button key={p.status} onClick={() => open({ title: p.status + ' orders', rows: p.orders })}>
        <i style={{background: colors[p.status]}} />{p.status} <small>{num(p.orders.length)}</small><b>{money(p.amount)}</b>
        <span>{percent(100 * ratio(p.amount, report.amount))}</span>
      </button>)}
      <button className="ia-pending" onClick={() => open({ title: 'Draft & pending', rows: report.pending })}>
        <Icon name="clock" size={15} />Draft + pending <b>{money(sum(report.pending, 'amount'))}</b><Icon name="chevron" size={14} />
      </button>
    </section>
  </div>
}
const percentCSS = (n, total) => Math.max(0, Math.min(100, 100 * ratio(n, total))) + '%'

export function Drivers({ report, canExport }) {
  const [showLost, setShowLost] = useState(false)
  const { drivers, previous } = report
  const signed = value => (value > 0 ? '+' : '') + money(value)
  const items = [['Order volume', drivers.volumeEffect], ['Average order value', drivers.basketEffect]]
  const largest = Math.max(...items.map(([,v]) => Math.abs(v)))
  return <>
    <div className="ia-halves">
      <section className="ia-panel ia-drivers">
        <header><h3>What changed sales?</h3><b>{signed(drivers.change)}</b></header>
        {previous.count && report.count ? <>
          <p>Change from {money(previous.amount)} in the previous period</p>
          {items.map(([name, value]) => <div key={name}><div>{name}<b>{signed(value)}</b></div>
            <div className="ia-effect"><i className={value < 0 ? 'ia-negative' : ''} style={{width:percentCSS(Math.abs(value), largest * 2)}} /></div>
          </div>)}
          <p>Volume uses the prior average order of {money(previous.average)}. The current average is {money(report.average)}.</p>
        </> : <p>Sales drivers need orders in both periods.</p>}
      </section>
      <section className="ia-panel ia-retention"><header><h3>Returning buyers</h3>
        <b>{drivers.priorCount ? percent(100 * drivers.repeat / drivers.priorCount) : '—'}</b></header>
        <p>Active outlets with orders across the two periods</p>
        <div><span>Both periods <b>{num(drivers.repeat)}</b></span><span>Current only <b>{num(drivers.first)}</b></span>
          <span>Previous only <b>{num(drivers.lost.length)}</b></span></div>
        <button disabled={!drivers.lost.length} onClick={() => setShowLost(v => !v)} aria-expanded={showLost}>
          {showLost ? 'Hide follow-up list' : 'Review missed buyers'}<Icon name="down" size={14} />
        </button>
      </section>
    </div>
    {showLost && <ReportTable title="Missed buyers" canExport={canExport} rows={drivers.lost}
      subtitle="Ordered in the previous period and have no matching orders in the current period. Sorted by previous sales."
      columns={[col('Outlet', 'name'), col('Distributor', row => partnerName(report,row)), col('Beat day', 'visitDay'),
        col('Last order', 'lastOrder'), col('Prior orders', 'count', num), col('Prior sales (INR)', 'amount', money)]} />}
  </>
}

export function Targets({ report, open, canExport }) {
  const columns = [col('Distributor', 'name'), col('City', 'city'), col('Orders', 'count', num), col('Boxes', 'boxes', num),
    col('Achieved (INR)', 'amount', money), col('Previous (INR)', 'before', money)]
  if (report.range.mtd) columns.push(col('Target (INR)', r => r.target || null, money),
    col('Achieved %', r => r.target ? r.attainment : null, value => <div className="ia-track">{percent(value)}<i><span style={{width:percentCSS(value,100)}} /></i></div>),
    col('Gap (INR)', r => r.target ? r.gap : null, money),
    col('Req / day (INR)', r => r.target && r.remaining ? r.required : null, money))
  return <ReportTable title="Distributor performance" subtitle="Choose a distributor to inspect its orders. A dash means the target or daily rate is unavailable."
    rows={report.partners} columns={columns} canExport={canExport} onRow={row => open({ title: row.name, rows: report.orders.filter(o => o.distributorId === row.id) })} />
}

export function RecentActivity({ report, open, onToday }) {
  const activity = [...report.orders, ...report.visits].sort((a, b) =>
    b.date.localeCompare(a.date) || (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0)).slice(0,5)
  return <section className="ia-panel ia-activity">
    <header><h3>Recent activity</h3><button className="ia-link" onClick={onToday}>My day <Icon name="arrow" size={15} /></button></header>
    {activity.map(row => {
      const order = Array.isArray(row.lines)
      const title = (order ? 'Order' : 'Visit') + ' · ' + outletName(report,row)
      return <button key={(order ? 'order-' : 'visit-') + (row.databaseId ?? row.id)}
        onClick={() => open({ title, rows:[row], visits:!order })}>
        <Icon name={order ? 'cart' : 'pin'} size={17} />
        <span><b>{outletName(report,row)}</b><small>{row.actor} · {partnerName(report,row)}</small></span>
        <span><b>{order ? money(row.amount) : 'Visit'}</b><small>{order ? row.status : row.type}</small></span>
        <span><b>{row.date}</b><small>{time(row.createdAt)}</small></span>
        <Icon name="chevron" size={14} />
      </button>
    })}
    {!activity.length && <div className="ia-empty">No visits or orders in this selection.</div>}
  </section>
}

export function Mix({ report, user, open, canExport }) {
  const [kind, setKind] = useState('productMix')
  const product = kind === 'productMix'
  const columns = [col(product ? 'Product' : 'Person', 'name'), col('Orders', 'count', num),
    col('Boxes', 'boxes', num), col('Sales (INR)', 'amount', money), col('Share %', r => 100 * ratio(r.amount, report.amount), percent)]
  if (product) columns.push(col('Previous (INR)', 'before', money), col('Change (INR)', r => r.amount - r.before, money))
  else columns.push(col('Outlets', 'outlets', num), col('Avg order (INR)', 'average', money))
  return <>
    <ReportTable key={kind} title={product ? 'Product mix' : 'Sales by person'} subtitle={product ? 'Select a product to see the full orders containing it.' : 'Select a person to review their orders.'}
      canExport={canExport} columns={columns} rows={report[kind]} tools={['admin','observer'].includes(user.roleId) &&
        <select value={kind} aria-label="Group sales by" onChange={e => setKind(e.target.value)}><option value="productMix">Products</option><option value="people">People</option></select>}
      onRow={r => open({ title: r.name, rows: report.orders.filter(o => product ? r.orderIds.has(o.databaseId ?? o.id) : o.email === r.id) })} />
    <Ledger title="Order ledger" rows={report.orders} report={report} canExport={canExport} />
  </>
}

export function Today({ report, canExport }) {
  const { calls, productive, boxes, bottles, strike, conversion, drop, minutes, first, last } = report
  const metrics = [
    ['Total calls', num(calls), 'Visits logged'], ['Productive calls', num(productive), 'Distinct ordering outlets'],
    ['Conversion', percent(conversion), 'Productive calls / visits'], ['Sales', money(report.amount), num(report.count) + ' orders'],
    ['Boxes', num(boxes), 'Ordered quantity'], ['Bottles', num(bottles), '6 per box'], ['Strike rate', num(strike), 'Boxes per visit'], ['Average drop', num(drop), 'Boxes per productive call']
  ]
  return <>
    <div className="ia-today">
      <div><Icon name="clock" size={20} /><b>Field activity</b></div>
      <span>First check-in <b>{time(first)}</b></span><span>Last activity <b>{time(last)}</b></span>
      <span>Duration <b>{minutes == null ? '—' : Math.floor(minutes / 60) + 'h ' + minutes % 60 + 'm'}</b></span>
    </div>
    <div className="ia-kpis">{metrics.map(([title, value, note]) => <div key={title}><span>{title}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
    <Ledger title="Today's visits" rows={report.visits} visits report={report} canExport={canExport} />
    <Ledger title="Today's orders" rows={report.orders} report={report} canExport={canExport} />
  </>
}

export function Coverage({ report, canExport }) {
  const [selected, select] = useState('active')
  const c = report.coverage
  const metrics = [
    ['active', 'Outlets', c.active, 'Active directory'], ['buyers', 'Buyers', c.buyers, 'At least one order'],
    ['nonbuyers', 'Non-buyers', c.nonbuyers, 'No orders'], ['dent', 'Non-buyer dent', c.nonbuyers, 'Non-buyers / active', percent(c.dent)],
    ['visits', 'Total visits', report.visits, '09:00–19:00 IST'], ['orders', 'Total orders', report.orders, 'Selected statuses'],
    ['conversion', 'Visit conversion', c.visited, 'Orders / visits', percent(c.conversion)], ['opened', 'Outlets opened', c.opened, 'Created in period'],
    ['visited', 'Visited outlets', c.visited, 'Includes new prospects'], ['untouched', 'Non-visited', c.untouched, 'No visit or order'],
    ['remote', 'Ordered without visit', c.remote, 'No visit in period']
  ]
  const [, title, rows] = metrics.find(m => m[0] === selected)
  const columns = [col('Outlet', 'name'), col('Distributor', r => partnerName(report, r)),
    col('Buying status', r => r.prospect ? 'Outside directory' : r.buyer ? 'Buyer' : 'Non-buyer'),
    col('Visits', 'calls', num), col('Orders', 'count', num), col('Last visit', 'lastVisit'), col('Last order', 'lastOrder'),
    col('Same-day conversion %', r => r.calls ? 100 * r.converted / r.calls : null, percent)]
  return <>
    <div className="ia-kpis">{metrics.map(([key, label, items, note, value]) =>
      <button key={key} aria-pressed={selected === key} onClick={() => select(key)}><span>{label}</span>
        <strong>{value ?? num(items.length)}</strong><small>{note}</small></button>)}</div>
    {['visits','orders'].includes(selected) ?
      <Ledger key={selected} title={title} rows={rows} visits={selected === 'visits'} report={report} canExport={canExport} coverage /> :
      <ReportTable key={selected} title={title} rows={rows} columns={columns} canExport={canExport}
        subtitle="Same-day conversion counts visits with an order on the same day. The headline visit conversion divides all orders by visits and can exceed 100%." />}
  </>
}
