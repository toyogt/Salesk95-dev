import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import AuthScreen from './AuthScreen.jsx'
import Icon from './Icons.jsx'
import { createDemoState, MODULES, loadSandboxState, saveSandboxState } from './data.js'
import { supabase, loadLiveState, persistLiveDiff, setAuthPersistence, checkConnection, previewOnly } from './live.js'
import { Badge, Button, Modal, SearchInput } from './ui.jsx'
import { OperationsProvider } from './Operations.jsx'
import './operations.css'
import { OPS_MODULES, isReader, permission } from './opsModel.js'
import FilterPopup from './FilterPopup.jsx'
import { applyWorkspaceFilters, countWorkspaceFilters, describeWorkspaceFilters, EMPTY_FILTERS } from './filterState.js'

const lazyPage = (name) => lazy(() => import('./pages.jsx').then((module) => ({ default: module[name] })))
const OperationsPage = lazy(() => import('./OperationsPage.jsx'))
const AdminPanel = lazy(() => import('./AdminPanel.jsx'))
const AnalyticsPage = lazy(() => import('./AnalyticsPage.jsx'))
const OrderFormPage = lazyPage('OrderFormPage')
const VisitFormPage = lazyPage('VisitFormPage')
const OrderManagementPage = lazy(() => import('./OrderManagementPage.jsx'))
const OutletsPage = lazyPage('OutletsPage')
const StockPage = lazyPage('StockPage')
const AttendancePage = lazy(() => import('./AttendancePage.jsx'))
const BeatPlanPage = lazyPage('BeatPlanPage')
const TeamPage = lazyPage('TeamPage')
const VisitPage = lazy(() => import('./VisitPage.jsx'))

const NAV_GROUPS = [
  { label: 'WORKSPACE', links: [{ id: 'dashboard', label: 'Overview', icon: 'dashboard' }] },
  { label: 'FIELD OPERATIONS', links: MODULES.filter((module) => module.group === 'Field work').map((module) => ({ id: module.id, label: module.label, icon: module.icon })) },
  { label: 'INSIGHTS', links: MODULES.filter((module) => module.group === 'Insights').map((module) => ({ id: module.id, label: module.label, icon: module.icon })) },
  { label: 'MANAGEMENT', links: MODULES.filter((module) => module.group === 'Management' || module.group === 'Administration').map((module) => ({ id: module.id, label: module.label, icon: module.icon })) },
]

const titleFor = (id) => OPS_MODULES.find(m=>m.id===id)?.label || ({ dashboard: 'Overview', order_form: 'Order Form', visit_form: 'Visit Form', stock_report: 'Stock Report', non_buyer_report: 'Outlets', daily_attendance: 'Attendance', sale_report: 'Sales Report', stock_management: 'Order Management', payment_management: 'Beat Plan', team_report: 'Team Attendance', report_manager: 'Admin Control' })[id] || 'Overview'
const FILTERED_PAGES = new Set(['stock_report', 'non_buyer_report', 'stock_management', 'payment_management', 'team_report'])

export default function App({previewAccount,onPreviewSignOut}) {
  const [state, setState] = useState(() => previewAccount ? createDemoState() : loadSandboxState())
  const [mode, setMode] = useState(previewAccount ? 'sandbox' : 'loading')
  const [connectionError, setConnectionError] = useState('')
  const [session, setSession] = useState(null)
  const [currentUserId, setCurrentUserId] = useState(() => previewAccount
    ? state.users.find(user => user.roleId === previewAccount.roleId)?.id : 'U-001')
  const [page, setPage] = useState('dashboard')
  const [stockSelection,setStockSelection] = useState(null)
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [expandedGroups, setExpandedGroups] = useState(() => Object.fromEntries(NAV_GROUPS.map((group) => [group.label, true])))
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const isLive = mode === 'live'
  const operationsPage = OPS_MODULES.some(m => m.id === page)
  const insightsPage = operationsPage || page === 'dashboard' || page === 'sale_report'
  const reportCache = useRef(new Map())
  const [opsRecords,setOpsRecords] = useState([])
  useEffect(() => {
    reportCache.current.clear()
    setOpsRecords([])
    setFilters(EMPTY_FILTERS)
    setFiltersOpen(false)
  }, [currentUserId, mode])
  const [search, setSearch] = useState('')
  const [toast, setToast] = useState(null)
  const [resetOpen, setResetOpen] = useState(false)
  const stateRef = useRef(state)
  const writeQueueRef = useRef(Promise.resolve())
  stateRef.current = state

  const sampleActor = state.users.find((user) => user.id === currentUserId)
  const currentUser = useMemo(() => previewAccount
    ? {...sampleActor,status:'Active',roleId:previewAccount.roleId,overrides:previewAccount.overrides}
    : sampleActor || state.users[0], [previewAccount,sampleActor,state.users])
  const currentRole = state.roles.find((role) => role.id === currentUser?.roleId)
  const profileName = previewAccount?.name || currentUser?.name || 'K95 user'
  const unreadCount = state.notifications.filter((item) => !item.read).length
  const searchResults = useMemo(() => {
    if (!search.trim()) return []
    return NAV_GROUPS.flatMap((group) => group.links).filter((link) => accessFor(link.id).access !== 'none' && link.label.toLowerCase().includes(search.toLowerCase())).slice(0, 5)
  }, [search, currentUser, currentRole, isLive])
  const viewState = useMemo(() => insightsPage ? state : applyWorkspaceFilters(isLive?{...state,operations:opsRecords}:state, filters, { includeInactiveOutlets: page === 'non_buyer_report' }), [state, filters, page, insightsPage,isLive,opsRecords])
  const activeFilterCount = countWorkspaceFilters(filters)
  const activeFilterLabels = activeFilterCount ? describeWorkspaceFilters(filters, state) : []

  function notify(message, tone = 'info') { setToast({ id: Date.now(), message, tone }) }

  function applyUpdate(updater) {
    if (isReader(currentUser)) {
      notify('Observer accounts can view and export only.', 'warning')
      return Promise.resolve(false)
    }
    const previous = stateRef.current
    const next = typeof updater === 'function' ? updater(previous) : updater
    stateRef.current = next
    setState(next)
    if (mode !== 'live' || !session) return Promise.resolve(true)
    const write = writeQueueRef.current.then(() => persistLiveDiff(previous, next, session))
    writeQueueRef.current = write.catch(async (error) => {
      notify(`Could not save to the main database: ${error.message}`, 'warning')
      try {
        const refreshed = await loadLiveState(session)
        stateRef.current = refreshed
        setState(refreshed)
      } catch (refreshError) {
        notify(`Database refresh failed: ${refreshError.message}`, 'warning')
      }
      return false
    })
    return writeQueueRef.current
  }

  async function connectSession(nextSession) {
    setMode('loading')
    setConnectionError('')
    setSession(nextSession)
    try {
      await checkConnection()
      const liveState = await loadLiveState(nextSession)
      const liveUser = liveState.users.find((user) => user.email?.toLowerCase() === nextSession.user.email?.toLowerCase())
      if (liveUser?.status === 'Suspended') {
        await supabase.auth.signOut()
        setSession(null)
        setConnectionError(`Your K95 account is suspended until ${new Date(liveUser.suspendedUntil).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}.${liveUser.suspensionReason ? ` Reason: ${liveUser.suspensionReason}` : ''}`)
        setMode('login')
        return false
      }
      stateRef.current = liveState
      setState(liveState)
      setCurrentUserId(liveUser?.id || '')
      setPage('dashboard')
      setMode('live')
      return true
    } catch (error) {
      setConnectionError(error.message || 'Unable to load the live Sales workspace.')
      setMode('login')
      return false
    }
  }

  useEffect(() => {
    if (previewOnly) return
    let active = true
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY' && active) {
        setSession(nextSession)
        setConnectionError('')
        setMode('recover')
      }
      if (event === 'SIGNED_OUT' && active) {
        setSession(null)
        setState(loadSandboxState())
        setCurrentUserId('U-001')
        setConnectionError('')
        setMode('login')
      }
    })
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return
      if (error) {
        setConnectionError(error.message)
        setMode('login')
      } else if (data.session && new URLSearchParams(window.location.hash.replace(/^#/, '')).get('type') === 'recovery') {
        setSession(data.session)
        setMode('recover')
      } else if (data.session) {
        connectSession(data.session)
      } else {
        setMode('login')
      }
    }).catch((error) => {
      if (!active) return
      setConnectionError(error.message || 'Unable to contact the local Sales proxy.')
      setMode('login')
    })
    return () => { active = false; subscription.unsubscribe() }
  }, [])

  useEffect(() => { if (mode === 'sandbox' && !previewOnly) saveSandboxState(state) }, [state, mode])
  useEffect(() => {
    if (!toast) return undefined
    const timer = window.setTimeout(() => setToast(null), 3600)
    return () => window.clearTimeout(timer)
  }, [toast])
  useEffect(() => {
    function handleKey(event) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); document.querySelector('.global-search input')?.focus()
      }
      if (event.key === 'Escape') { setMobileNavOpen(false); setNotificationsOpen(false); setSearch('') }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [])

  async function retryConnection() {
    setConnectionError('')
    await checkConnection(true)
    const { data, error } = await supabase.auth.getSession()
    if (error) throw error
    if (!data.session) {
      setSession(null)
      return { ok: true, message: 'Connection restored. Sign in with your K95 account.' }
    }
    return { ok: await connectSession(data.session) }
  }

  async function signIn(email, password, remember = true) {
    setConnectionError('')
    await checkConnection()
    setAuthPersistence(remember)
    const { data, error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) {
      setConnectionError(error.message)
      return { ok: false, message: error.message }
    }
    const connected = await connectSession(data.session)
    return connected ? { ok: true, session: true } : { ok: false }
  }

  async function signUp(name, email, password) {
    const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name } } })
    if (error) return { ok: false, message: error.message }
    if (data.session) {
      const connected = await connectSession(data.session)
      if (!connected) return { ok: false, message: 'Account created, but Sales access is not configured for this account yet.' }
      return { ok: true, session: true }
    }
    return { ok: true, message: 'If an account can be created, a confirmation email has been sent.' }
  }

  async function requestPasswordReset(email) {
    const redirectTo = new URL('/sales2.0/', window.location.origin).toString()
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo })
    if (error) return { ok: false, message: error.message }
    return { ok: true, message: 'If an account exists for this email, a password reset link has been sent.' }
  }

  async function resetPassword(password) {
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return { ok: false, message: error.message }
    await supabase.auth.signOut()
    setSession(null)
    setMode('login')
    return { ok: true, message: 'Password updated. You can now sign in.' }
  }

  function openSandbox() {
    const demo = loadSandboxState()
    stateRef.current = demo
    setState(demo)
    setSession(null)
    setCurrentUserId('U-001')
    setPage('dashboard')
    setConnectionError('')
    setMode('sandbox')
  }

  function logActivity(action, detail, kind = 'system') {
    const time = new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date())
    applyUpdate((prev) => ({ ...prev, activity: [{ id: `A-${Date.now()}`, action, detail, by: currentUser?.name || 'K95 user', time: `Today, ${time}`, kind }, ...prev.activity].slice(0, 80) }))
  }
  function accessFor(moduleId) {
    return permission(currentUser, currentRole, moduleId, isLive || previewOnly)
  }
  function canEdit(moduleId) { return ['edit', 'write', 'manage', 'full'].includes(accessFor(moduleId).access) }
  function navigate(next,selection) {
    if (next !== 'dashboard' && accessFor(next).access === 'none') {
      notify('This module is not assigned to your account.', 'warning')
      setMobileNavOpen(false)
      return
    }
    if (next==='stock_take') setStockSelection(selection || null)
    const containingGroup = NAV_GROUPS.find((group) => group.links.some((link) => link.id === next))
    if (containingGroup) setExpandedGroups((current) => ({ ...current, [containingGroup.label]: true }))
    if (next !== page) document.scrollingElement?.scrollTo?.(0, 0)
    setPage(next); setMobileNavOpen(false); setNotificationsOpen(false); setSearch('')
  }
  function toggleGroup(label) { setExpandedGroups((current) => ({ ...current, [label]: !current[label] })) }
  function markRead(id) { applyUpdate((prev) => ({ ...prev, notifications: prev.notifications.map((item) => item.id === id ? { ...item, read: true } : item) })) }
  function markAllRead() { applyUpdate((prev) => ({ ...prev, notifications: prev.notifications.map((item) => ({ ...item, read: true })) })) }
  function resetSandbox() {
    if (mode !== 'sandbox' || previewOnly) return
    localStorage.removeItem('k95-sales2-sandbox-v1')
    const seed = createDemoState()
    stateRef.current = seed
    setState(seed)
    setCurrentUserId('U-001')
    setPage('dashboard')
    setResetOpen(false)
    setFilters(EMPTY_FILTERS)
    notify('Demo workspace reset to its starter data.', 'success')
  }
  async function signOut() {
    if (previewOnly) return onPreviewSignOut()
    await supabase.auth.signOut()
  }

  if (mode === 'loading') return <AuthScreen mode="loading" />
  if (mode === 'recover') return <AuthScreen mode="recover" onResetPassword={resetPassword} />
  if (mode === 'login') return <AuthScreen error={connectionError} onSignIn={signIn} onSignUp={signUp} onForgot={requestPasswordReset} onSandbox={import.meta.env.MODE === 'hosted' ? null : openSandbox} onRetry={retryConnection} onSignOut={session ? signOut : null} />

  const pageState = FILTERED_PAGES.has(page) ? viewState : state
  const pageContent = () => {
    const access = accessFor(page)
    if (page !== 'dashboard' && access.access === 'none') return <div className="restricted-card"><span><Icon name="shield" size={27} /></span><h2>Module access required</h2><p>Your account does not have permission to open {titleFor(page)}.</p><Button variant="primary" onClick={() => navigate('dashboard')}>Back to overview</Button></div>
    if (operationsPage || (page==='report_manager' && isReader(currentUser))) {
      return <OperationsPage key={page+currentUserId} page={page} state={state} client={supabase} onNavigate={navigate} stockSelection={stockSelection} canEdit={canEdit(page)} />
    }
    switch (page) {
      case 'order_form': return <OrderFormPage state={state} user={currentUser} canEdit={canEdit(page)} update={applyUpdate} notify={notify} logActivity={logActivity} isLive={isLive} />
      case 'visit_form': return <VisitPage state={state} user={currentUser} canEdit={canEdit(page)} update={applyUpdate} notify={notify} logActivity={logActivity} isLive={isLive} />
      case 'stock_report': return <StockPage state={pageState} orders={state.orders} user={currentUser} canEdit={canEdit(page)} update={applyUpdate} notify={notify} logActivity={logActivity} onNavigate={navigate} />
      case 'non_buyer_report': return <OutletsPage state={pageState} user={currentUser} canEdit={canEdit(page)} update={applyUpdate} notify={notify} logActivity={logActivity} />
      case 'daily_attendance': return <AttendancePage state={state} historyState={viewState} user={currentUser} canEdit={canEdit(page)} update={applyUpdate} notify={notify} logActivity={logActivity} isLive={isLive} />
      case 'stock_management': return <OrderManagementPage state={pageState} isLive={isLive} user={currentUser} canEdit={canEdit(page)} update={applyUpdate} notify={notify} logActivity={logActivity} onNavigate={navigate} />
      case 'payment_management': return <BeatPlanPage state={pageState} user={currentUser} />
      case 'team_report': return <TeamPage state={pageState} filters={filters} />
      case 'report_manager': return currentUser.roleId === 'admin' ? <AdminPanel state={state} update={applyUpdate} notify={notify} logActivity={logActivity} isLive={isLive} actingUserId={currentUserId} /> : <div className="restricted-card"><span><Icon name="shield" size={27} /></span><h2>Administrator access required</h2><p>Admin Control is only available to an administrator account.</p><Button variant="primary" onClick={() => navigate('dashboard')}>Back to overview</Button></div>
      case 'sale_report':
      default: return <AnalyticsPage key={currentUserId + mode} state={state} user={currentUser} profileName={profileName} overview={page === 'dashboard'} onNavigate={navigate} accessFor={accessFor} isLive={isLive} client={supabase} filters={filters} setFilters={setFilters} writeQueue={writeQueueRef} cache={reportCache} />
    }
  }

  return <OperationsProvider onRecords={setOpsRecords} key={mode+currentUserId} user={currentUser} state={state} setState={setState} notify={notify} isLive={isLive} accessFor={accessFor} client={supabase}><div className="app-frame">
    {mobileNavOpen && <button className="mobile-scrim" aria-label="Close navigation" onClick={() => setMobileNavOpen(false)} />}
    <aside className={`sidebar ${mobileNavOpen ? 'open' : ''}`}>
      <div className="brand-lockup"><span className="brand-mark">K<span>95</span></span><span><b>K95 FOODS</b><small>SALES PLATFORM</small></span><button className="mobile-close" aria-label="Close menu" onClick={() => setMobileNavOpen(false)}><Icon name="close" /></button></div>
      <div className="workspace-switch"><span className="workspace-dot" /><span><b>Sales workspace</b><small>{isLive ? 'Main database · Live account' : 'North India · Sandbox'}</small></span><Icon name="down" size={15} /></div>
      <nav className="side-nav">{NAV_GROUPS.map((group) => <div className={`nav-group ${expandedGroups[group.label] ? 'expanded' : 'collapsed'}`} key={group.label}><button className="nav-group-toggle" aria-expanded={Boolean(expandedGroups[group.label])} onClick={() => toggleGroup(group.label)}><span>{group.label}</span><Icon name="chevron" size={13} /></button>{expandedGroups[group.label] && group.links.filter((link) => link.id === 'dashboard' || accessFor(link.id).access !== 'none').map((link) => <button key={link.id} className={`nav-link ${page === link.id ? 'active' : ''}`} onClick={() => navigate(link.id)}><Icon name={link.icon} size={17} /><span>{link.label}</span>{link.id === 'stock_management' && state.orders.filter((order) => order.status === 'Pending').length > 0 && <em>{state.orders.filter((order) => order.status === 'Pending').length}</em>}</button>)}</div>)}</nav>
      <div className="sidebar-bottom"><div className={`support-card ${isLive ? 'live-support-card' : ''}`}><span className="support-glow"><Icon name={isLive ? 'shield' : 'spark'} size={16} /></span><b>{isLive ? 'Connected to Sales' : 'Sales 2.0 sandbox'}</b><small>{isLive ? 'Existing account and database rules' : 'Isolated from production data'}</small>{isLive || previewOnly ? <button onClick={signOut}>Sign out <Icon name="arrow" size={14} /></button> : !isReader(currentUser) && <button onClick={() => setResetOpen(true)}>Reset demo workspace <Icon name="arrow" size={14} /></button>}</div><div className="sidebar-version"><span><i /> {import.meta.env.MODE === 'hosted' ? 'Sales 2.0 dev' : 'Running locally'}</span><small>Build 2.0.0 · {isLive ? 'Live data' : 'Preview'}</small></div></div>
    </aside>
    <main className="main-shell">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" aria-label="Open menu" onClick={() => setMobileNavOpen(true)}><Icon name="menu" /></button><div className="breadcrumb"><span>Workspace</span><Icon name="chevron" size={13} /><b>{titleFor(page)}</b></div></div><div className="topbar-right"><div className="global-search"><Icon name="search" size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search modules…" aria-label="Search modules" /><kbd>⌘ K</kbd>{searchResults.length > 0 && <div className="search-popover">{searchResults.map((result) => <button key={result.id} onClick={() => navigate(result.id)}><Icon name={result.icon} size={16} />{result.label}<Icon name="arrow" size={14} /></button>)}</div>}</div><button className="top-icon-button notification-trigger" aria-label="Notifications" onClick={() => setNotificationsOpen((open) => !open)}><Icon name="bell" size={18} />{unreadCount > 0 && <i>{unreadCount}</i>}</button><span className="topbar-divider" /><div className="profile-switch"><span className="avatar-main">{profileName.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span><div><b>{profileName}</b><small>{currentRole?.name || 'User'} · {isLive || previewOnly ? 'Signed in' : 'Preview as'}</small></div>{isLive || previewOnly ? <button className="profile-signout" onClick={signOut}>Sign out</button> : <select aria-label="Preview as user" value={currentUserId} onChange={(event) => { setCurrentUserId(event.target.value); setPage('dashboard'); notify('Switched local role preview.', 'info') }}>{state.users.filter((user) => user.status === 'Active').map((user) => <option value={user.id} key={user.id}>{user.name}</option>)}</select>}</div></div></header>
      <div className={`sandbox-strip ${isLive ? 'connected-strip' : ''}`}><span><Icon name="shield" size={14} /> {isLive ? 'SALES 2.0 · CONNECTED ACCOUNT' : previewOnly ? 'SALES 2.0 · SAMPLE DATA' : 'SALES 2.0 · ISOLATED LOCAL SANDBOX'}</span><span>{isLive ? 'Shared database · existing access policies apply' : previewOnly ? 'Preview changes clear on refresh or sign-out' : 'No live database reads or writes'}</span></div>
      {!insightsPage && <><div className="workspace-filter-toolbar"><span><Icon name="filter" size={14} />{activeFilterCount ? `${activeFilterCount} active filter${activeFilterCount === 1 ? '' : 's'}` : 'Filter workspace records'}</span><button className={activeFilterCount ? 'active' : ''} onClick={() => setFiltersOpen(true)}><Icon name="filter" size={14} />{activeFilterCount ? 'Edit filters' : 'Filters'}{activeFilterCount > 0 && <b>{activeFilterCount}</b>}</button></div>
      {activeFilterCount > 0 && <div className="active-filters"><div>{activeFilterLabels.map((label, index) => <span className="filter-chip" key={`${label}-${index}`}>{label}</span>)}</div><button onClick={() => setFilters(EMPTY_FILTERS)}>Clear all</button></div>}</>}
      <div className="page-container"><Suspense fallback={<div className="page-loading" role="status"><span className="auth-spinner" />Loading workspace page…</div>}>{pageContent()}</Suspense></div>
    </main>
    {notificationsOpen && <><button className="drawer-scrim" aria-label="Close notifications" onClick={() => setNotificationsOpen(false)} /><aside className="notification-drawer"><header><div><span className="eyebrow">WORKSPACE</span><h2>Notifications</h2><p>{unreadCount} unread updates</p></div><button className="icon-button" onClick={() => setNotificationsOpen(false)} aria-label="Close notifications"><Icon name="close" /></button></header><div className="notification-actions"><button onClick={markAllRead} disabled={!unreadCount}>Mark all as read</button><Badge tone={isLive ? 'success' : 'info'}>{isLive ? 'Live workspace' : 'Local demo'}</Badge></div><div className="notification-list">{state.notifications.map((item) => <button key={item.id} className={`notification-row ${item.read ? 'read' : ''}`} onClick={() => markRead(item.id)}><span className={`notification-dot ${item.tone}`}><Icon name={item.tone === 'warning' ? 'warning' : item.tone === 'success' ? 'check' : 'bell'} size={15} /></span><span><b>{item.title}</b><small>{item.body}</small><em>{item.time}</em></span>{!item.read && <i />}</button>)}</div>{!state.notifications.length && <div className="notification-empty">No new notifications.</div>}<div className="drawer-footer"><Icon name="shield" size={14} /> {isLive ? 'Data actions still follow the main database access rules.' : 'Notifications are stored in this browser only.'}</div></aside></>}
    {toast && <div role="status" className={`toast toast-${toast.tone}`}><span><Icon name={toast.tone === 'success' ? 'check' : toast.tone === 'warning' ? 'warning' : 'spark'} size={16} /></span><b>{toast.message}</b><button aria-label="Dismiss notification" onClick={() => setToast(null)}><Icon name="close" size={15} /></button></div>}
    {!insightsPage && <FilterPopup open={filtersOpen} filters={filters} state={state} onClose={() => setFiltersOpen(false)} onApply={(next) => { setFilters(next); setFiltersOpen(false) }} />}
    <Modal open={resetOpen} title="Reset local demo?" description="This replaces the local sandbox records with the starter dataset." onClose={() => setResetOpen(false)} footer={<><Button variant="ghost" onClick={() => setResetOpen(false)}>Keep current demo</Button><Button variant="primary" onClick={resetSandbox}>Reset sandbox</Button></>}><p className="modal-warning"><Icon name="warning" /> Any changes made in this browser’s demo workspace will be removed. Production records are not affected.</p></Modal>
  </div></OperationsProvider>
}
