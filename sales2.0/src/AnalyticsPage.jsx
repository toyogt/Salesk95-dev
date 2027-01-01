import { useEffect, useMemo, useState } from 'react'
import { useOperations } from './Operations.jsx'
import { MODULES, todayISO } from './data.js'
import { describeWorkspaceFilters, EMPTY_FILTERS } from './filterState.js'
import { analytics, allowedDistributors, dateRange, DEFAULT_SCOPE, prepareRecords, shift, STATUSES, todayReport } from './analytics.js'
import { loadReportData } from './reportData.js'
import { Button } from './ui.jsx'
import Icon from './Icons.jsx'
import Performance from './Performance.jsx'
import { Breakdown, Coverage, Drivers, Mix, RecentActivity, Targets, Today } from './ReportSections.jsx'
import ReportFilters from './ReportFilters.jsx'
import { num, RecordsPopup, span, time } from './ReportTable.jsx'
import './analytics.css'

const tabs = [['progress', 'MTD Progress', 'chart'], ['today', "Today's Report", 'clock'], ['coverage', 'Outlet Analytics', 'store'], ['mix', 'Product Mix', 'boxes']]
const canSee = access => !!access?.access && access.access !== 'none'
const linkText = { order_form: 'New order', visit_form: 'Record visit', daily_attendance: 'Attendance', stock_management: 'Manage orders', payment_management: 'Beat plan' }

function Launcher({ accessFor, onNavigate, full }) {
  const modules = MODULES.filter(m => canSee(accessFor(m.id)))
  const shortcuts = full ? modules : Object.keys(linkText).map(id => modules.find(m => m.id === id)).filter(Boolean)
  return <nav className={'ia-launch' + (full ? ' ia-full' : '')} aria-label="Quick actions">
    {shortcuts.map(m => <button key={m.id} onClick={() => onNavigate(m.id)}><Icon name={m.icon} size={17} />{full ? m.label : linkText[m.id]}</button>)}
    {!full && <button onClick={() => onNavigate('sale_report')}>Sales report <Icon name="arrow" size={15} /></button>}
  </nav>
}

function useRecords({ state, isLive, user, client, cache, writeQueue }, range, mode, revision) {
  const [response, setResponse] = useState(null)
  const userKey = JSON.stringify([user.id, user.email, user.roleId, user.distributors])
  const key = JSON.stringify([userKey, mode, range.from, range.to, range.today])
  const { orders, visits, attendance, outlets } = state
  useEffect(() => {
    if (!isLive) return
    const request = new AbortController()
    const matches = entry => entry && entry.userKey === userKey && entry.orders === orders &&
      entry.visits === visits && entry.attendance === attendance && entry.outlets === outlets && Date.now() - entry.time < 60000
    const cached = cache.current.get(key)
    if (matches(cached)) {
      setResponse({ key, revision, result: cached.result, time: cached.time })
      return
    }
    async function read() {
      try {
        await writeQueue.current
        request.signal.throwIfAborted()
        const reusable = [...cache.current.values()].filter(matches)
        const directory = reusable.find(entry => Date.now() - entry.directoryTime < 60000)
        // Only admins have the full set of authors in their financial report.
        const sales = reusable.find(entry => entry.mode === 'sales' && entry.start <= range.from && entry.end >= range.to)
        if (mode === 'coverage' && ['admin','observer'].includes(user.roleId) && sales) {
          setResponse({ key, revision, result: sales.result, time: sales.time })
          return
        }
        const result = await loadReportData(client, user, range, mode, request.signal, directory?.result)
        if (request.signal.aborted) return
        const time = Date.now()
        if (cache.current.size >= 4) cache.current.delete(cache.current.keys().next().value)
        cache.current.set(key, { result, orders, visits, attendance, outlets, time, mode, userKey, directoryTime: directory?.directoryTime ?? time, start: range.previous.from, end: range.to })
        setResponse({ key, revision, result, time })
      } catch (error) {
        if (!request.signal.aborted) setResponse({ key, revision, error: error.message || 'Please refresh the report.' })
      }
    }
    read()
    return () => request.abort()
  }, [key, userKey, revision, isLive, orders, visits, attendance, outlets, cache, client, mode, range, user, writeQueue])
  const current = response?.key === key && response?.revision === revision ? response : null
  const data = useMemo(() => {
    if (isLive && !current?.result) return null
    return prepareRecords(isLive ? { ...state, ...current.result } : state)
  }, [isLive, current, state])
  return { data, error: current?.error, updated: current?.time }
}

function Header({ overview, user, profileName, refresh, isLive, updated }) {
  return <header className="ia-heading">
    <div><div className="ia-kicker">{overview ? 'Sales overview' : 'Performance analytics'}</div>
      <h1>{overview ? 'Welcome back, ' + (profileName || user.name).split(' ')[0] : 'Sales report'}</h1></div>
    {refresh && <div>{isLive && updated && <span>Updated {time(updated)} IST</span>}
      <Button icon="refresh" onClick={refresh}>Refresh</Button></div>}
  </header>
}

function Reports(props) {
  const { overview, user, filters, setFilters, cache, isLive, accessFor, coverageOnly } = props
  const [selected, setSelected] = useState('progress')
  useEffect(() => {
    if (overview) setSelected('progress')
  }, [overview])
  const tab = coverageOnly ? 'coverage' : overview ? 'progress' : selected
  const [scope, setScope] = useState(DEFAULT_SCOPE)
  const [popup, showPopup] = useState(false)
  const [detail, setDetail] = useState(null)
  const [revision, setRevision] = useState(0)
  const [today, setToday] = useState(todayISO)
  useEffect(() => {
    const timer = setInterval(() => setToday(todayISO()), 60000)
    return () => clearInterval(timer)
  }, [])
  const personal = tab === 'today'
  const coverage = tab === 'coverage'
  const mode = personal ? 'today' : coverage ? 'coverage' : 'sales'
  const fromDate = personal ? today : filters.fromDate
  const toDate = personal ? today : filters.toDate
  const range = useMemo(() => dateRange({ fromDate, toDate }, today), [fromDate, toDate, today])
  const { data, error, updated } = useRecords(props, range, mode, revision)
  const report = useMemo(() => {
    if (!data) return null
    if (personal) return { ...todayReport(data, user, today), products: new Map(data.products.map(p => [String(p.id), p])) }
    return analytics(data, user, filters, scope, range, coverage)
  }, [data, personal, user, filters, scope, range, coverage, today])
  const canExport = accessFor(coverageOnly ? 'non_buyer_report' : 'sale_report').export === true
  const distributors = data ? allowedDistributors(data, user) : []
  const badges = data ? describeWorkspaceFilters({ ...filters, fromDate: '', toDate: '' }, { ...data, outlets: data.activeOutlets }) : []
  if (scope.cities.length) badges.push(scope.cities.join(', '))
  if (scope.distributors.length) badges.push(scope.distributors.length + ' distributors')
  if (scope.statuses.length < STATUSES.length) badges.push(scope.statuses.join(' + '))
  const preset = range.mtd && !filters.fromDate && !filters.toDate ? 'mtd' : range.to === today && [1,7,30,180].includes(range.days) ? String(range.days) : 'custom'
  function changePreset(value) {
    if (value === 'custom') { showPopup(true); return }
    setFilters({ ...filters, fromDate: value === 'mtd' ? '' : shift(today, 1 - Number(value)), toDate: value === 'mtd' ? '' : today })
  }
  function apply(next, extra) {
    setFilters(next)
    setScope(extra)
    showPopup(false)
    setDetail(null)
  }
  function refresh() {
    cache.current.clear()
    setToday(todayISO())
    setRevision(v => v + 1)
    setDetail(null)
  }
  const common = { report, canExport, open: setDetail, user, overview }
  const scopeText = coverage ? 'Assigned territories · all authors · visits 09:00–19:00 IST' :
    ['admin','observer'].includes(user.roleId) ? 'All active distributors' : 'My bookings and visits · assigned distributors'
  return <>
    <Header {...props} refresh={refresh} updated={updated} />
    {overview && <Launcher {...props} full={coverageOnly} />}
    {overview && !coverageOnly && <nav className="ia-decision-links" aria-label="Decision tools">
      {['decisions','territories','performance','stock_take','tasks'].map(id=>MODULES.find(m=>m.id===id)).filter(m=>canSee(accessFor(m.id))).map(m=>
        <button key={m.id} onClick={()=>props.onNavigate(m.id)}><Icon name={m.icon} size={16}/>{m.label}<Icon name="chevron" size={13}/></button>)}
    </nav>}
    {!overview && <nav className="ia-tabs" aria-label="Report sections">
      {tabs.map(([id, name, icon]) => <button key={id} aria-pressed={tab === id} onClick={() => { setSelected(id); setDetail(null) }}>
        <Icon name={icon} size={16} />{id === 'progress' && !range.mtd && !personal ? 'Sales Progress' : name}
      </button>)}
    </nav>}
    {coverageOnly && <h2>Outlet analytics</h2>}
    {!personal ? <>
      <div className="ia-toolbar"><div>
        <select value={preset} onChange={e => changePreset(e.target.value)} aria-label="Report period">
          <option value="mtd">Month to date</option><option value="1">Today</option><option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option><option value="180">Last 180 days</option><option value="custom" disabled={!data}>Custom dates</option>
        </select>
        <button disabled={!data} onClick={() => showPopup(true)}><Icon name="calendar" size={15} />{span(range)}</button>
      </div>
        <div>{(badges.length > 0 || filters.fromDate || filters.toDate) && <button className="ia-link" onClick={() => apply(EMPTY_FILTERS, DEFAULT_SCOPE)}>Reset</button>}
          <Button icon="filter" variant="soft" disabled={!data} onClick={() => showPopup(true)}>Filters{badges.length ? ' · ' + badges.length : ''}</Button></div>
      </div>
      {!!badges.length && <div className="ia-tags">{badges.map((v,i) => <span key={i}>{v}</span>)}</div>}
      <div className="ia-context">{scopeText} · {coverage ? 'Active outlet directory' : 'vs ' + span(range.previous) + ' · IST'}</div>
    </> : <div className="ia-context">{span(range)} · IST · Only your activity today. Workspace filters do not apply.</div>}
    {error ? <div className="ia-panel ia-error" role="alert"><Icon name="warning" /><h3>Unable to load the full report</h3>
      <p>{error}</p><Button onClick={refresh} icon="refresh">Try again</Button></div> :
      !report ? <div className="ia-panel ia-load" role="status"><span className="auth-spinner" />Loading report…</div> :
      <div className="ia-content" key={tab + JSON.stringify([filters, scope])}>
        {tab === 'progress' && <>
          <Performance {...common} filtered={!!(filters.personEmail || filters.outletId || filters.buyStatus || filters.beatDay || scope.statuses.length < STATUSES.length)} />
          <Breakdown {...common} />
          {!overview && <Targets {...common} />}
          {!filters.buyStatus && <Drivers {...common} />}
          {overview && <RecentActivity {...common} onToday={() => { setSelected('today'); props.onNavigate('sale_report') }} />}
          {overview && <section className="ia-panel ia-summary">
            <div><h3>Activity in this period</h3><p>{num(report.boxes)} boxes across {num(report.count)} orders</p></div>
            <button onClick={() => setDetail({ title: 'Visits', visits: true, rows: report.visits })}>{num(report.calls)} visits <Icon name="arrow" size={15} /></button>
            <button onClick={() => setDetail({ title: 'Orders', rows: report.orders })}>{num(report.count)} orders <Icon name="arrow" size={15} /></button>
            <button onClick={() => { setSelected('coverage'); props.onNavigate('sale_report') }}>Outlet analytics <Icon name="arrow" size={15} /></button>
          </section>}
        </>}
        {personal && <Today {...common} />}
        {coverage && <Coverage {...common} />}
        {tab === 'mix' && <Mix {...common} />}
        {!personal && <details className="ia-notes">
          <summary>How these figures are calculated</summary>
          <p>Orders use their creation date in India and include {scope.statuses.join(', ')}. Cancelled orders are excluded. Visits use their visit date. Historic orders remain in totals after an outlet is retired. Selecting an outlet, buying status or beat limits activity to active outlets.</p>
          {coverage ? <p>Buyers have an order in the selected period. Non-visited outlets had neither visits nor orders. Visits are deduplicated and limited to business hours. Prospects are grouped by distributor and name.</p> :
            <p>Booked sales sum quantity × rate across order lines. Each period uses the same filters and evaluates buying status independently. Targets are monthly distributor totals. Required daily sales divide the remaining gap by working days through month end, including today and excluding Sundays.</p>}
        </details>}
      </div>}
    {popup && data && <ReportFilters filters={filters} scope={scope} range={range} state={data} distributors={distributors}
      user={user} coverage={coverage} onApply={apply} onClose={() => showPopup(false)} />}
    {detail && report && <RecordsPopup detail={detail} report={report} canExport={canExport} close={() => setDetail(null)} />}
  </>
}

export default function AnalyticsPage(props) {
  const ops = useOperations()
  const extended = useMemo(()=>ops ? {...props.state,operations:ops.entries} : props.state,[props.state,ops?.entries])
  const sales = canSee(props.accessFor('sale_report'))
  const outlets = canSee(props.accessFor('non_buyer_report'))
  return <div className="insights">
    {sales || outlets ? <Reports {...props} state={extended} coverageOnly={!sales} /> :
      <><Header {...props} /><Launcher {...props} full /></>}
  </div>
}
