import { useId, useMemo, useState } from 'react'
import Icon from './Icons.jsx'
import { ratio, shift, sum, trend } from './analytics.js'
import { date, money, num, percent, span } from './ReportTable.jsx'

const metrics = [
  ['amount', 'Booked sales', money, 'chart', '#108467'],
  ['count', 'Orders', num, 'cart', '#426dc5'],
  ['boxes', 'Boxes sold', num, 'boxes', '#7952bd'],
  ['calls', 'Visits', num, 'pin', '#bc701f']
]

export function Change({ value, before }) {
  const change = before ? (value - before) / before * 100 : 0
  return <span className={'ia-change ' + (change < 0 ? 'down' : change > 0 ? 'up' : '')}>
    {before ? (change > 0 ? '↗ ' : change < 0 ? '↘ ' : '') + percent(Math.abs(change)) : value ? 'New' : '—'}
  </span>
}

function Spark({ values }) {
  const max = Math.max(...values, 1)
  const points = values.map((n, i) => [ratio(i, values.length - 1) * 88 + 1, 26 - 23 * n / max])
  return <svg viewBox="0 0 90 30" className="ia-spark" aria-hidden="true">
    <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
    <circle cx={points.at(-1)[0]} cy={points.at(-1)[1]} r="2.4" fill="currentColor" />
  </svg>
}

function compact(n) {
  if (n >= 1e7) return num(n / 1e7) + 'Cr'
  if (n >= 1e5) return num(n / 1e5) + 'L'
  if (n >= 1000) return num(n / 1000) + 'k'
  return num(n)
}

function TrendChart({ report, series, metric, open }) {
  const [key, name, format, , color] = metric
  const [compare, setCompare] = useState(true)
  const [hovered, setHovered] = useState(null)
  const id = useId()
  const max = Math.max(4, ...series.map(p => Math.max(p[key], compare ? p.prior[key] : 0)))
  const unit = 10 ** Math.floor(Math.log10(max / 4))
  const limit = 4 * Math.ceil(max / 4 / unit) * unit
  const pos = i => series.length === 1 ? 50 : i * 100 / (series.length - 1)
  const line = values => values.map((v, i) => (i ? 'L' : 'M') + pos(i) + ' ' + (100 - v * 100 / limit)).join(' ')
  const path = line(series.map(p => p[key]))
  const point = series[hovered]
  const bucketLabel = p => p.from === p.to ? date(p.from) : date(p.from) + ' – ' + date(p.to)
  const show = p => open({ title: name + ' · ' + bucketLabel(p), visits: key === 'calls', rows: key === 'calls' ? p.visits : p.orders })
  const ticks = [...new Set(Array.from({length: 5}, (_, i) => Math.round((series.length - 1) * i / 4)))]
  const peak = series.reduce((a, b) => b[key] > a[key] ? b : a)
  const oneDay = series.length === 1
  return <section className="ia-panel ia-trend" style={{ '--series': color }}>
    <header><div><h3>{name} trend</h3><p>{series.length === report.range.days ? 'Daily totals' : report.range.days <= 280 ? 'Weekly totals' : 'Grouped totals'} · Select a point for details</p></div>
      <button className="ia-toggle" aria-pressed={compare} onClick={() => setCompare(!compare)}><i />Compare</button>
    </header>
    <div className="ia-legend"><span>{span(report.range)}</span>{compare && <span>{span(report.range.previous)}</span>}</div>
    <div className="ia-plot" onMouseLeave={() => setHovered(null)}>
      {[0,1,2,3,4].map(n => <div key={n} className="ia-gridline" style={{ bottom: n * 25 + '%' }}><small>{compact(n * limit / 4)}</small></div>)}
      <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">
        <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity=".24" /><stop offset="100%" stopColor={color} stopOpacity=".015" />
        </linearGradient></defs>
        {!oneDay && <path d={path + ' L100 100 L0 100Z'} fill={'url(#' + id + ')'} />}
        {compare && <path d={line(series.map(p => p.prior[key]))} stroke="#a19bca" strokeDasharray="5 5" />}
        <path d={path} stroke={color} strokeWidth="2.7" />
      </svg>
      {ticks.map(i => <span key={i} style={{ left: pos(i) + '%' }}>{date(series[i].from)}</span>)}
      {series.map((p, i) => <button key={i} aria-label={bucketLabel(p) + ', ' + name + ' ' + format(p[key])}
        style={{ width: oneDay ? '90%' : Math.min(32, 100 / (series.length - 1)) + '%', left: pos(i) + '%' }}
        onFocus={() => setHovered(i)} onBlur={() => setHovered(null)} onMouseEnter={() => setHovered(i)} onClick={() => show(p)}>
        <i style={{ bottom: p[key] * 100 / limit + '%', opacity: series.length <= 12 || i === hovered || p === peak ? 1 : 0 }} />
        {oneDay && compare && <i style={{ bottom: p.prior[key] * 100 / limit + '%', borderColor: '#a19bca' }} />}
      </button>)}
      {point && <div className="ia-tooltip" style={{ left: Math.max(15, Math.min(85, pos(hovered))) + '%' }}>
        <b>{bucketLabel(point)}</b><strong>{format(point[key])}</strong>
        {compare && <small>{date(shift(point.from, -report.range.days))} · {format(point.prior[key])}</small>}
      </div>}
    </div>
    <footer><span>{report[key] ? 'Peak · ' + bucketLabel(peak) : 'No activity in this selection'}</span>
      {report[key] > 0 && <button className="ia-link" onClick={() => show(peak)}>{format(peak[key])}<Icon name="arrow" size={14} /></button>}
    </footer>
  </section>
}

function Goal({ report, open, filtered }) {
  const { goal, range, pending, pipeline } = report
  const target = range.mtd && goal.target > 0
  const delivered = pipeline.find(p => p.status === 'Delivered')?.amount || 0
  const percentage = target ? goal.attainment : 100 * ratio(delivered, report.amount)
  const sweep = Math.min(100, Math.max(0, percentage))
  return <section className="ia-panel ia-goal">
    <header><h3>{target ? 'Monthly target' : 'Delivery progress'}</h3><Icon name={target ? 'chart' : 'boxes'} size={20} /></header>
    <div className="ia-gauge">
      <svg viewBox="0 0 220 126" aria-hidden="true">
        <path d="M16 110 A94 94 0 0 1 204 110" stroke="#ffffff26" />
        {!!sweep && <path d="M16 110 A94 94 0 0 1 204 110" stroke="#86e7b9" pathLength="100" strokeDasharray={sweep + ' 100'} />}
      </svg>
      <div><strong>{percent(percentage)}</strong><span>{target ? 'Achieved' : 'Delivered by value'}</span></div>
    </div>
    <div className="ia-goal-caption">{money(target ? goal.amount : delivered)} <span>of {money(target ? goal.target : report.amount)}</span></div>
    {target ? <>
      <dl><div><dt>Remaining gap</dt><dd>{money(goal.gap)}</dd></div>
        <div><dt>Required / day</dt><dd>{goal.remaining ? money(goal.required) : '—'}</dd></div>
        <div><dt>Daily average</dt><dd>{goal.elapsed ? money(goal.daily) : '—'}</dd></div>
        <div><dt>Projected close</dt><dd>{goal.elapsed ? money(goal.projected) : '—'}</dd></div></dl>
      <p>{filtered ? 'Selected bookings against full distributor targets. ' : ''}{goal.remaining} working days left, including today if applicable. Projection uses the daily average, excluding Sundays.</p>
    </> : <>
      <dl><div><dt>Avg. order</dt><dd>{money(report.average)}</dd></div><div><dt>Draft + pending</dt><dd>{money(sum(pending,'amount'))}</dd></div></dl>
      <p>{range.mtd ? 'No target is set for these distributors this month.' : 'Choose month to date to see target progress.'}</p>
      <button onClick={() => open({ title: 'Draft & pending', rows: pending })}>Review open orders <Icon name="arrow" size={15} /></button>
    </>}
  </section>
}

export default function Performance({ report, open, filtered }) {
  const [metric, setMetric] = useState(metrics[0])
  const series = useMemo(() => trend(report), [report])
  const draft = report.pipeline.find(row => row.status === 'Draft')
  const delivered = report.pipeline.find(row => row.status === 'Delivered')
  return <>
    <div className="ia-metrics">
      {metrics.map(m => {
        const [key, name, format, icon, color] = m
        return <button key={key} aria-pressed={metric[0] === key} onClick={() => setMetric(m)} style={{ '--series': color }}>
          <span><i><Icon name={icon} size={17} /></i>{name}</span>
          <strong>{format(report[key])}</strong>
          <div><Change value={report[key]} before={report.previous[key]} />
            <Spark values={series.map(p => p[key])} /></div>
        </button>
      })}
    </div>
    {report.count > 0 && <div className="ia-booked">
      <Icon name="clipboard" size={16} />
      <span>Booked sales include</span>
      {draft && <button onClick={() => open({ title: 'Draft orders', rows: draft.orders })}>
        {num(draft.orders.length)} drafts · {money(draft.amount)} ({percent(100 * ratio(draft.amount,report.amount))})
      </button>}
      {delivered && <button onClick={() => open({ title: 'Delivered orders', rows: delivered.orders })}>
        {money(delivered.amount)} delivered
      </button>}
      {!draft && !delivered && <span>{report.pipeline.map(row => row.status).join(' and ')} orders only</span>}
      <button onClick={() => open({ title: 'Booked sales', rows: report.orders })}>See breakdown <Icon name="arrow" size={13} /></button>
    </div>}
    <div className="ia-split"><TrendChart series={series} metric={metric} report={report} open={open} />
      <Goal report={report} open={open} filtered={filtered} /></div>
  </>
}
