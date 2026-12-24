import { useMemo, useState } from 'react'
import Icon from './Icons.jsx'
import { useOperations } from './Operations.jsx'
import { lower } from './opsModel.js'
import { makePermissions, ACCESS_LEVELS, isActiveRecord, MODULES, todayISO } from './data.js'
import { downloadCsv } from './csv.js'
import { Badge, Button, DataTable, Field, Modal, SearchInput, SectionCard, Toggle } from './ui.jsx'

const ADMIN_TABS = [
  ['overview', 'Overview', 'dashboard'], ['users', 'Users & access', 'users'], ['roles', 'Role permissions', 'shield'], ['tiles', 'Tile controls', 'dashboard'], ['automation', 'Smart controls', 'spark'], ['integrations', 'Integrations', 'message'], ['audit', 'Audit log', 'file'],
]

export default function AdminPanel({ state, update, notify, logActivity, isLive = false, actingUserId = '' }) {
  const [tab, setTab] = useState('overview')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState([])
  const [roleFocus, setRoleFocus] = useState('admin')
  const [tileUserId, setTileUserId] = useState(state.users[0]?.id || 'U-003')
  const [userModal, setUserModal] = useState(false)
  const [roleModal, setRoleModal] = useState(false)
  const [userDraft, setUserDraft] = useState(null)
  const [roleDraft, setRoleDraft] = useState(null)
  const [bulkRole, setBulkRole] = useState('')
  const [automationPreview, setAutomationPreview] = useState(false)
  const [integrationDraft, setIntegrationDraft] = useState(state.integrations)
  const [suspensionTarget, setSuspensionTarget] = useState(null)
  const [suspensionHours, setSuspensionHours] = useState('24')
  const [suspensionReason, setSuspensionReason] = useState('')

  const filteredUsers = useMemo(() => state.users.filter((user) => `${user.name} ${user.email} ${user.roleId} ${user.city}`.toLowerCase().includes(search.toLowerCase())), [state.users, search])
  const focusedRole = state.roles.find((role) => role.id === roleFocus) || state.roles[0]
  const focusedUser = state.users.find((user) => user.id === tileUserId) || state.users[0]
  const userRole = state.roles.find((role) => role.id === focusedUser?.roleId)
  const rule = state.automation
  const { entries = [] } = useOperations() || {}
  const today = todayISO()
  const credited = new Set(entries.filter(row => row.kind === 'correction' && row.date === today && row.status === 'Approved').map(row => lower(row.owner)))
  const candidates = state.users.filter((user) => {
    if ((!isLive && user.status !== 'Active') || (isLive && !user.status.startsWith('Not tracked')) || ['admin', 'viewer', 'observer'].includes(user.roleId)) return false
    const email = lower(user.email)
    if (email && credited.has(email)) return false
    const recorded = state.attendance.some(row =>
      (row.userEmail ? lower(row.userEmail) === email : row.userId === user.id) &&
      (row.leaveFromDate || row.date) <= today && (row.leaveToDate || row.date) >= today &&
      ['present', 'leave', 'half_day', 'halfday', 'absent'].includes(lower(row.status)))
    if (recorded) return false
    const byUserToday = row => row.date === today && (row.createdByEmail ? lower(row.createdByEmail) === email : row.createdBy === user.name)
    const hasVisit = rule.evidence.includes('visit') && state.visits.some(byUserToday)
    const hasOrder = rule.evidence.includes('order') && state.orders.some(byUserToday)
    return !(hasVisit || hasOrder)
  })
  const istTime = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date())
  const [hourNow, minuteNow] = istTime.split(':').map(Number)
  const [cutoffHour, cutoffMinute] = rule.cutoff.split(':').map(Number)
  const previewWindowReady = hourNow * 60 + minuteNow >= cutoffHour * 60 + cutoffMinute + Number(rule.quietMinutes || 0)

  function enforceProfile(profile) {
    if(profile.roleId!=='observer') return profile
    return {...profile,overrides:{account_control:profile.overrides?.account_control,...makePermissions('view')}}
  }

  async function saveUser(event) {
    event.preventDefault()
    if (!userDraft.name.trim() || !userDraft.email.trim()) return notify('Name and email are required.', 'warning')
    if (state.users.some(u=>u.id!==userDraft.id && u.email.toLowerCase()===userDraft.email.trim().toLowerCase())) return notify('This account already has access.', 'warning')
    if (isLive && !userDraft.id && !userDraft.confirmEnrollment) return notify('Confirm the new live access profile before enrolling.', 'warning')
    if (userDraft.id) {
      const original = state.users.find((user) => user.id === userDraft.id)
      const activeAdmins = state.users.filter((user) => user.roleId === 'admin' && (isLive ? user.status !== 'Suspended' : user.status === 'Active')).length
      const demotesAdmin = original?.roleId === 'admin' && (isLive ? original.status !== 'Suspended' : original.status === 'Active') && (userDraft.roleId !== 'admin' || (!isLive && userDraft.status !== 'Active'))
      if (demotesAdmin && activeAdmins <= 1) return notify('Keep at least one active administrator.', 'warning')
      update((prev) => ({ ...prev, users: prev.users.map((user) => user.id === userDraft.id ? enforceProfile(userDraft) : user) }))
    }
    else {
      const {confirmEnrollment,...profile}=userDraft
      const overrides=profile.roleId==='observer'? makePermissions('view') : structuredClone(state.roles.find(role=>role.id===profile.roleId)?.permissions || {})
      const success=await update(prev=>({...prev,users:[{...profile,email:profile.email.trim().toLowerCase(),id:crypto.randomUUID(),status:isLive?'Not tracked here':'Active',lastActive:'Never',overrides},...prev.users]}))
      if(success===false)return
    }
    logActivity(userDraft.id ? 'User profile updated' : 'User enrolled', userDraft.email, 'admin')
    notify(userDraft.id ? 'User profile saved.' : isLive?'Access profile enrolled.':'User added to sandbox.', 'success')
    setUserModal(false); setUserDraft(null)
  }

  function applyBulkUsers(action) {
    if (!selected.length) return notify('Select users first.', 'warning')
    if (isLive && ['activate', 'suspend'].includes(action)) return notify('Active and suspended account status is managed through the existing K95 account administration process.', 'warning')
    const activeAdminCount = state.users.filter((user) => user.roleId === 'admin' && (isLive ? user.status !== 'Suspended' : user.status === 'Active')).length
    const selectedActiveAdminCount = state.users.filter((user) => selected.includes(user.id) && user.roleId === 'admin' && (isLive ? user.status !== 'Suspended' : user.status === 'Active')).length
    if (selectedActiveAdminCount >= activeAdminCount && selectedActiveAdminCount > 0 && (action === 'suspend' || (action === 'role' && bulkRole !== 'admin'))) return notify('Keep at least one active administrator.', 'warning')
    update((prev) => ({ ...prev, users: prev.users.map((user) => {
      if (!selected.includes(user.id)) return user
      if (action === 'activate') return { ...user, status: 'Active' }
      if (action === 'suspend') return { ...user, status: 'Suspended' }
      if (action === 'role' && bulkRole) return enforceProfile({ ...user, roleId: bulkRole })
      return user
    }) }))
    logActivity(`Bulk user action: ${action}`, `${selected.length} user records`, 'admin')
    notify(`${selected.length} user${selected.length === 1 ? '' : 's'} updated${isLive ? ' in the live access profiles.' : ' in the sandbox.'}`, 'success')
    setSelected([]); setBulkRole('')
  }

  function saveRole(event) {
    event.preventDefault()
    if (isLive) return notify('Live access is stored per user. Use Tile controls to update one access profile.', 'info')
    if (!roleDraft.name.trim()) return notify('Role name is required.', 'warning')
    if (roleDraft.id) update((prev) => ({ ...prev, roles: prev.roles.map((role) => role.id === roleDraft.id ? roleDraft : role) }))
    else {
      const id = `role-${Date.now().toString(36)}`
      const base = state.roles.find((role) => role.id === roleDraft.baseRoleId) || state.roles.find((role) => role.id === 'viewer')
      update((prev) => ({ ...prev, roles: [...prev.roles, { id, name: roleDraft.name.trim(), description: roleDraft.description.trim(), system: false, permissions: structuredClone(base.permissions) }] }))
      setRoleFocus(id)
    }
    logActivity(roleDraft.id ? 'Role profile updated' : 'Role created', roleDraft.name, 'admin')
    notify(isLive ? 'Role permissions saved to the live access profiles.' : 'Role saved to the sandbox.', 'success'); setRoleModal(false); setRoleDraft(null)
  }

  function updateRolePermission(moduleId, access, exportAllowed) {
    if(roleFocus==='observer') return notify('Observer is locked to view and export.', 'info')
    if (isLive) return notify('Live module access is stored per user. Use Tile controls for individual changes.', 'info')
    if (roleFocus === 'admin' && moduleId === 'report_manager' && access === 'none') return notify('The system Admin role must retain access to Admin Control.', 'warning')
    update((prev) => ({ ...prev, roles: prev.roles.map((role) => role.id === roleFocus ? { ...role, permissions: { ...role.permissions, [moduleId]: { access, export: exportAllowed } } } : role) }))
  }

  function updateTileOverride(moduleId, next) {
    update((prev) => ({ ...prev, users: prev.users.map((user) => user.id === focusedUser.id ? { ...user, overrides: { ...(user.overrides || {}), [moduleId]: next } } : user) }))
  }

  function openSuspension(user) {
    if (user.id === actingUserId) return notify('You cannot suspend your own administrator account.', 'warning')
    setSuspensionTarget(user)
    setSuspensionHours('24')
    setSuspensionReason(user.suspensionReason || '')
  }

  async function applySuspension() {
    if (!suspensionTarget) return
    const until = new Date(Date.now() + Number(suspensionHours) * 3600000).toISOString()
    const control = { ...(suspensionTarget.overrides?.account_control || {}), suspended_until: until, suspension_reason: suspensionReason.trim(), suspended_by: state.users.find((item) => item.id === actingUserId)?.email || 'sandbox administrator', suspended_at: new Date().toISOString() }
    await update((prev) => ({ ...prev, users: prev.users.map((item) => item.id === suspensionTarget.id ? { ...item, status: 'Suspended', suspendedUntil: until, suspensionReason: suspensionReason.trim(), overrides: { ...(item.overrides || {}), account_control: control } } : item) }))
    logActivity('User account suspended', `${suspensionTarget.email} · ${suspensionHours} hours`, 'admin')
    notify(`${suspensionTarget.name} suspended.`, 'success')
    setSuspensionTarget(null)
  }

  async function removeSuspension(user) {
    if (user.id === actingUserId) return notify('You cannot remove an active session suspension for your own account.', 'warning')
    const control = { ...(user.overrides?.account_control || {}), suspended_until: null, suspension_reason: null, suspended_by: state.users.find((item) => item.id === actingUserId)?.email || 'sandbox administrator', suspended_at: new Date().toISOString() }
    await update((prev) => ({ ...prev, users: prev.users.map((item) => item.id === user.id ? { ...item, status: isLive ? 'Not tracked here' : 'Active', suspendedUntil: null, suspensionReason: '', overrides: { ...(item.overrides || {}), account_control: control } } : item) }))
    logActivity('User suspension removed', user.email, 'admin')
    notify(`${user.name} is active again.`, 'success')
  }

  function updateIntegration(channel, key, value) {
    setIntegrationDraft((prev) => ({ ...prev, [channel]: { ...prev[channel], [key]: value } }))
  }

  function saveIntegrations() {
    update((prev) => ({ ...prev, integrations: integrationDraft }))
    logActivity('Integration configuration saved', 'Sandbox integration settings', 'admin')
    notify('Integration preferences saved locally. No messages were sent.', 'success')
  }

  function simulateTest(channel) {
    logActivity(`${channel === 'whatsapp' ? 'WhatsApp' : 'Email'} test preview`, 'Sandbox only · no external request', 'admin')
    notify(`Test ${channel === 'whatsapp' ? 'WhatsApp' : 'email'} preview added to the local activity log.`, 'info')
  }

  return <>
    <div className="admin-title-row"><div><div className="eyebrow">ADMINISTRATION · CONTROL CENTER</div><h1>Admin Control</h1><p>Manage user access, tile permissions, operational rules, and messaging options.</p></div><div className={`sandbox-label ${isLive ? 'connected-admin-label' : ''}`}><span /><div><b>{isLive ? 'Connected to main database' : 'Sandbox mode'}</b><small>{isLive ? 'Existing RLS and access policies apply' : 'Changes stay in this browser'}</small></div></div></div>
    <div className="admin-layout"><nav className="admin-tabs" aria-label="Admin sections">{ADMIN_TABS.map(([id, label, icon]) => <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}><Icon name={icon} size={17} />{label}{id === 'users' && <span>{state.users.length}</span>}</button>)}</nav><div className="admin-content">
      {tab === 'overview' && <Overview state={state} setTab={setTab} candidates={candidates.length} isLive={isLive} />}
      {tab === 'users' && <SectionCard title="Users & access" subtitle={isLive ? 'Manage roles and distributor assignments for existing access profiles.' : 'Manage account status, roles, and distributor assignment.'} action={<Button variant="primary" icon="plus" onClick={() => { setUserDraft({ name: '', email: '', roleId: 'viewer', city: '', distributors: [], overrides: {} }); setUserModal(true) }}>Add user</Button>}><div className="table-toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search people, role, city" />{selected.length > 0 && <div className="bulk-bar"><b>{selected.length} selected</b><select value={bulkRole} onChange={(event) => setBulkRole(event.target.value)}><option value="">Assign role…</option>{state.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select><Button variant="soft" onClick={() => applyBulkUsers('role')} disabled={!bulkRole}>Apply role</Button>{!isLive && <><Button variant="ghost" onClick={() => applyBulkUsers('activate')}>Activate</Button><Button variant="ghost" onClick={() => applyBulkUsers('suspend')}>Suspend</Button></>}<Button variant="ghost" icon="download" onClick={() => downloadCsv('sales2-users.csv', ['Name', 'Email', 'Role', 'City', 'Status'], state.users.filter((user) => selected.includes(user.id)).map((user) => [user.name, user.email, state.roles.find((role) => role.id === user.roleId)?.name, user.city, user.status]))}>Export</Button><button className="text-action danger-text" onClick={() => setSelected([])}>Clear</button></div>}</div><DataTable columns={['', 'User', 'Role', 'City', 'Distributor scope', 'Last active', isLive ? 'Profile state' : 'Status', 'Actions']}><tr className="select-all-row"><td><input type="checkbox" checked={filteredUsers.length > 0 && selected.length === filteredUsers.length} onChange={(event) => setSelected(event.target.checked ? filteredUsers.map((user) => user.id) : [])} aria-label="Select all visible users" /></td><td colSpan="7">{isLive ? 'Select users for bulk role assignment or export.' : 'Select visible users for bulk role, activation, or suspension actions.'}</td></tr>{filteredUsers.map((user) => <tr key={user.id}><td><input type="checkbox" checked={selected.includes(user.id)} onChange={() => setSelected((prev) => prev.includes(user.id) ? prev.filter((id) => id !== user.id) : [...prev, user.id])} aria-label={`Select ${user.name}`} /></td><td><div className="person-cell"><span className="avatar-mini">{user.name.split(' ').map((part) => part[0]).join('')}</span><span><b>{user.name}</b><small>{user.email}</small></span></div></td><td>{state.roles.find((role) => role.id === user.roleId)?.name || user.roleId}</td><td>{user.city || '—'}</td><td>{user.distributors?.length || 0} assigned</td><td>{user.lastActive}</td><td><Badge tone={user.status === 'Suspended' ? 'warning' : isLive ? 'success' : user.status}>{user.status}</Badge></td><td><button className="row-action" onClick={() => { setUserDraft(structuredClone(user)); setUserModal(true) }}>Edit</button>{isLive && <button className="row-action" onClick={() => user.status === 'Suspended' ? removeSuspension(user) : openSuspension(user)}>{user.status === 'Suspended' ? 'Reactivate' : 'Suspend'}</button>}</td></tr>)}</DataTable><div className="table-foot"><span>{filteredUsers.length} of {state.users.length} users</span><span>{isLive ? 'Access profile changes are subject to existing database policies.' : 'Bulk actions are recorded in the sandbox audit log.'}</span></div></SectionCard>}
      {tab === 'roles' && <><SectionCard title="Role permissions" subtitle={isLive ? 'Role labels are shared, but live module access is stored on each user profile.' : 'Set module access and export rights by role.'} action={!isLive && <Button variant="primary" icon="plus" onClick={() => { setRoleDraft({ name: '', description: '', baseRoleId: 'viewer' }); setRoleModal(true) }}>Create role</Button>}><div className="role-card-row">{state.roles.map((role) => <button key={role.id} className={`role-card ${roleFocus === role.id ? 'selected' : ''}`} onClick={() => setRoleFocus(role.id)}><span className="role-card-icon"><Icon name="shield" size={17} /></span><b>{role.name}</b><small>{state.users.filter((user) => user.roleId === role.id).length} users</small><p>{role.description}</p></button>)}</div><div className="role-matrix-heading"><div><h3>{focusedRole?.name || 'Role'} module access</h3><p>Access level controls tile visibility and available actions. Export is managed per module.</p></div>{!isLive && <Button variant="ghost" icon="settings" onClick={() => { setRoleDraft(structuredClone(focusedRole)); setRoleModal(true) }}>Role details</Button>}</div><div className="permission-table"><div className="permission-head"><span>Module / tile</span><span>Access level</span><span>Export</span><span>Visibility</span></div>{MODULES.map((module) => { const perm = focusedRole?.permissions?.[module.id] || { access: 'none', export: false }; return <div className="permission-row" key={module.id}><div className="permission-module"><span><Icon name={module.icon} size={16} /></span><div><b>{module.label}</b><small>{module.group}</small></div></div><select value={perm.access} disabled={isLive || roleFocus === 'observer'} onChange={(event) => updateRolePermission(module.id, event.target.value, perm.export)}>{ACCESS_LEVELS.map((level) => <option key={level}>{level}</option>)}</select><label className="export-check"><input type="checkbox" checked={Boolean(perm.export)} disabled={isLive || roleFocus === 'observer' || perm.access === 'none'} onChange={(event) => updateRolePermission(module.id, perm.access, event.target.checked)} />Allow</label><Badge tone={perm.access === 'none' ? 'neutral' : 'success'}>{perm.access === 'none' ? 'Hidden' : 'Visible'}</Badge></div>})}</div><p className="security-note"><Icon name="shield" size={15} /> {isLive ? 'Tile settings control the Sales 2.0 interface. The main database policies remain the data security boundary.' : 'This prototype stores the matrix locally. Production enforcement must remain in server-side policies.'}</p></SectionCard></>}
      {tab === 'tiles' && <TileControls state={state} user={focusedUser} role={userRole} updateTileOverride={updateTileOverride} setTileUserId={setTileUserId} tileUserId={tileUserId} update={update} notify={notify} logActivity={logActivity} isLive={isLive} />}
      {tab === 'automation' && <Automation state={state} update={update} notify={notify} logActivity={logActivity} candidates={candidates} windowReady={previewWindowReady} preview={automationPreview} setPreview={setAutomationPreview} />}
      {tab === 'integrations' && <SectionCard title="Connected services" subtitle="Use Scheduled messages for email and WhatsApp schedules. Sales assistant and the photo forms use server-managed model connections. No provider credentials are stored in this panel."><p>Local preferences below are for previews only.</p></SectionCard>}
      {tab === 'integrations' && <Integrations draft={integrationDraft} updateIntegration={updateIntegration} save={saveIntegrations} test={simulateTest} />}
      {tab === 'audit' && <AuditLog state={state} />}
    </div></div>

    <Modal open={userModal} title={userDraft?.id ? 'Edit user' : 'Add user'} description="Manage identity, role, city, and distributor scope." onClose={() => { setUserModal(false); setUserDraft(null) }} footer={<><Button variant="ghost" onClick={() => setUserModal(false)}>Cancel</Button><Button variant="primary" onClick={() => document.getElementById('admin-user-form')?.requestSubmit()}>{userDraft?.id ? 'Save user' : 'Add user'}</Button></>}><form id="admin-user-form" className="modal-form" onSubmit={saveUser}>{isLive && !userDraft?.id && <label className="span-2"><input type="checkbox" checked={!!userDraft?.confirmEnrollment} onChange={e=>setUserDraft({...userDraft,confirmEnrollment:e.target.checked})}/> Enroll an existing K95 email. This creates a shared live access profile. No password or invitation is generated.</label>}<Field label="Full name"><input required value={userDraft?.name || ''} onChange={(event) => setUserDraft((prev) => ({ ...prev, name: event.target.value }))} /></Field><Field label="Email"><input required type="email" value={userDraft?.email || ''} disabled={isLive && !!userDraft?.id} onChange={(event) => setUserDraft((prev) => ({ ...prev, email: event.target.value }))} /></Field><Field label="Role"><select value={userDraft?.roleId || 'viewer'} onChange={(event) => setUserDraft((prev) => ({ ...prev, roleId: event.target.value }))}>{state.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></Field><Field label="City"><input value={userDraft?.city || ''} onChange={(event) => setUserDraft((prev) => ({ ...prev, city: event.target.value }))} /></Field><Field label="Distributor assignment" className="span-2"><div className="multi-check-list">{state.distributors.filter(isActiveRecord).map((distributor) => <label key={distributor.id}><input type="checkbox" checked={userDraft?.distributors?.includes(distributor.id) || false} onChange={(event) => setUserDraft((prev) => ({ ...prev, distributors: event.target.checked ? [...prev.distributors, distributor.id] : prev.distributors.filter((id) => id !== distributor.id) }))} />{distributor.name}</label>)}</div></Field>{userDraft?.id && !isLive && <Field label="Account status"><select value={userDraft.status} onChange={(event) => setUserDraft((prev) => ({ ...prev, status: event.target.value }))}><option>Active</option><option>Suspended</option></select></Field>}</form></Modal>
    <Modal open={roleModal} title={roleDraft?.id ? 'Role details' : 'Create role'} description="Use a role template, then refine module permissions." onClose={() => { setRoleModal(false); setRoleDraft(null) }} footer={<><Button variant="ghost" onClick={() => setRoleModal(false)}>Cancel</Button><Button variant="primary" onClick={() => document.getElementById('admin-role-form')?.requestSubmit()}>Save role</Button></>}><form id="admin-role-form" className="modal-form" onSubmit={saveRole}><Field label="Role name"><input required value={roleDraft?.name || ''} onChange={(event) => setRoleDraft((prev) => ({ ...prev, name: event.target.value }))} /></Field><Field label="Description"><input value={roleDraft?.description || ''} onChange={(event) => setRoleDraft((prev) => ({ ...prev, description: event.target.value }))} /></Field>{!roleDraft?.id && <Field label="Start from"><select value={roleDraft?.baseRoleId || 'viewer'} onChange={(event) => setRoleDraft((prev) => ({ ...prev, baseRoleId: event.target.value }))}>{state.roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></Field>}</form></Modal>
    <Modal open={Boolean(suspensionTarget)} title={`Suspend ${suspensionTarget?.name || 'account'}`} description="This uses the existing temporary suspension fields in the K95 access profile." onClose={() => setSuspensionTarget(null)} footer={<><Button variant="ghost" onClick={() => setSuspensionTarget(null)}>Cancel</Button><Button variant="primary" onClick={applySuspension}>Suspend account</Button></>}><div className="modal-form"><Field label="Suspension duration"><select value={suspensionHours} onChange={(event) => setSuspensionHours(event.target.value)}>{[['2', '2 hours'], ['8', '8 hours'], ['24', '1 day'], ['72', '3 days'], ['168', '7 days'], ['720', '30 days']].map(([hours, label]) => <option key={hours} value={hours}>{label}</option>)}</select></Field><Field label="Reason"><textarea rows="3" value={suspensionReason} onChange={(event) => setSuspensionReason(event.target.value)} placeholder="Reason visible to administrators" /></Field><div className="security-note"><Icon name="shield" size={15} /> The account is signed out on next access. You cannot suspend your own administrator profile.</div></div></Modal>
  </>
}

function Overview({ state, setTab, candidates, isLive = false }) {
  const active = state.users.filter((user) => isLive ? user.status !== 'Suspended' : user.status === 'Active').length
  const connected = Number(state.integrations.whatsapp.configured) + Number(state.integrations.email.configured)
  return <>
    <div className="admin-overview-banner"><div><span><Icon name="shield" size={16} /> CONTROL PLANE</span><h2>One clear place to govern the field operation.</h2><p>{isLive ? 'Review live access profiles and field activity with the current database policies in place.' : 'Review access, team activity, tile visibility, and automation settings in the isolated demo.'}</p></div><div className="overview-lock"><Icon name="shield" size={38} /><b>{isLive ? 'Connected' : 'Isolated'}</b><small>{isLive ? 'Main database' : 'Local sandbox only'}</small></div></div>
    <div className="metric-grid four"><div className="admin-metric"><span className="metric-icon green"><Icon name="users" /></span><div><small>{isLive ? 'Access profiles' : 'Active users'}</small><strong>{active}</strong><em>of {state.users.length} accounts</em></div></div><div className="admin-metric"><span className="metric-icon blue"><Icon name="shield" /></span><div><small>Permission roles</small><strong>{state.roles.length}</strong><em>{state.roles.filter((role) => !role.system).length} custom roles</em></div></div><div className="admin-metric"><span className="metric-icon amber"><Icon name="warning" /></span><div><small>Activity reviews</small><strong>{candidates}</strong><em>no visit or order today</em></div></div><div className="admin-metric"><span className="metric-icon violet"><Icon name="message" /></span><div><small>Integrations</small><strong>{connected}/2</strong><em>configured in sandbox</em></div></div></div>
    <div className="admin-overview-grid"><SectionCard title="Control shortcuts" subtitle="Common administration tasks"><div className="admin-shortcuts">{[['users', 'Manage users', 'Review accounts and assigned territories.'], ['roles', 'Permission matrix', 'Set access levels and export rights.'], ['tiles', 'User tile controls', 'Override a person’s visible modules.'], ['automation', 'Smart attendance rules', 'Preview activity exceptions safely.']].map(([id, title, detail]) => <button key={id} onClick={() => setTab(id)}><span><Icon name={id === 'users' ? 'users' : id === 'roles' ? 'shield' : id === 'tiles' ? 'dashboard' : 'spark'} size={17} /></span><div><b>{title}</b><small>{detail}</small></div><Icon name="chevron" size={15} /></button>)}</div></SectionCard><SectionCard title="Security posture" subtitle="Current connection boundaries"><div className="posture-list"><div><span><Icon name="check" size={15} /></span><div><b>{isLive ? 'Main database connected' : 'Production DB disconnected'}</b><small>{isLive ? 'Live records load through the existing Sales proxy.' : 'All prototype changes stay in browser storage.'}</small></div><Badge tone="success">{isLive ? 'Connected' : 'Protected'}</Badge></div><div><span><Icon name="check" size={15} /></span><div><b>Attendance automation in preview</b><small>No automatic attendance records are written.</small></div><Badge tone="info">Dry run</Badge></div><div><span><Icon name="warning" size={15} /></span><div><b>Messaging credentials not configured</b><small>WhatsApp and email require a secure backend.</small></div><Badge tone="warning">Setup needed</Badge></div></div></SectionCard></div>
    <SectionCard title="Recent administrative activity" subtitle="Latest sandbox operations" action={<button className="text-action" onClick={() => setTab('audit')}>Open audit log <Icon name="arrow" size={14} /></button>}><DataTable columns={['Action', 'Details', 'Performed by', 'Time']}>{state.activity.filter((item) => item.kind === 'admin').slice(0, 4).map((item) => <tr key={item.id}><td><b>{item.action}</b></td><td>{item.detail}</td><td>Aarav Mehta</td><td>{item.time}</td></tr>)}</DataTable></SectionCard>
  </>
}

function TileControls({ state, user, role, tileUserId, setTileUserId, update, notify, logActivity, isLive = false }) {
  const [changed, setChanged] = useState(false)
  const locked = user?.roleId === 'observer'
  function edit(moduleId, access, exportAllowed) {
    if(user.roleId==='observer')return notify('Observer is locked to view and export.', 'info')
    update((prev) => ({ ...prev, users: prev.users.map((item) => item.id === user.id ? { ...item, overrides: { ...(item.overrides || {}), [moduleId]: { access, export: exportAllowed } } } : item) }))
    setChanged(true)
  }
  function clearAll() {
    update((prev) => ({ ...prev, users: prev.users.map((item) => item.id === user.id ? { ...item, overrides: item.overrides?.account_control ? { account_control: item.overrides.account_control } : {} } : item) }))
    setChanged(false); logActivity('Tile overrides cleared', user.name, 'admin'); notify('This user now inherits role tile access.', 'success')
  }
  const allowed = Object.entries(user?.overrides || {}).filter(([key, value]) => key !== 'account_control' && value.access !== 'none').length
  return <SectionCard title="User tile controls" subtitle="Control which app tiles a person can see and use. Role defaults remain the starting point." action={<Button variant="ghost" onClick={clearAll} disabled={locked || !Object.keys(user?.overrides || {}).filter((key) => key !== 'account_control').length}>Reset to role defaults</Button>}>
    <div className="tile-user-select"><Field label="Choose user"><select value={tileUserId} onChange={(event) => setTileUserId(event.target.value)}>{state.users.map((item) => <option key={item.id} value={item.id}>{item.name} · {state.roles.find((entry) => entry.id === item.roleId)?.name}</option>)}</select></Field><div className="tile-user-summary"><span className="avatar-mini">{user?.name.split(' ').map((part) => part[0]).join('')}</span><div><b>{user?.name}</b><small>{role?.name || 'No role'} · {allowed} custom visible tiles</small></div><Badge tone={user?.status === 'Active' ? 'success' : 'warning'}>{user?.status}</Badge></div></div>
    <div className="permission-table"><div className="permission-head tile-head"><span>Application tile</span><span>Role default</span><span>User access</span><span>Export</span></div>{MODULES.map((module) => { const base = role?.permissions?.[module.id] || { access: 'none', export: false }; const override = user?.overrides?.[module.id]; const current = locked ? { access:'view', export:true } : override || base; return <div className="permission-row tile-row" key={module.id}><div className="permission-module"><span><Icon name={module.icon} size={16} /></span><div><b>{module.label}</b><small>{module.group}</small></div></div><Badge tone={base.access === 'none' ? 'neutral' : 'info'}>{base.access}</Badge><select value={current.access} disabled={locked} onChange={(event) => edit(module.id, event.target.value, current.export)}>{ACCESS_LEVELS.map((level) => <option key={level}>{level}</option>)}</select><label className="export-check"><input type="checkbox" checked={Boolean(current.export)} disabled={locked || current.access === 'none'} onChange={(event) => edit(module.id, current.access, event.target.checked)} />Allow</label></div>})}</div><div className="security-note"><Icon name="shield" size={15} /> Tiles are presentation controls. Connected production data must still be protected by database policies.</div>{changed && <div className="local-change-note"><Icon name="check" size={14} /> {isLive ? 'User tile permissions saved to the live access profile.' : 'User overrides saved locally as you edit.'}</div>}
  </SectionCard>
}

function Automation({ state, update, notify, logActivity, candidates, windowReady, preview, setPreview }) {
  const rule = state.automation
  const patch = (changes) => update((prev) => ({ ...prev, automation: { ...prev.automation, ...changes, dryRunOnly: true } }))
  const toggleEvidence = (value) => patch({ evidence: rule.evidence.includes(value) ? rule.evidence.filter((item) => item !== value) : [...rule.evidence, value] })
  function previewNow() {
    setPreview(true); logActivity('Attendance automation preview run', `${candidates.length} possible exceptions`, 'admin'); notify(`${candidates.length} possible attendance exception${candidates.length === 1 ? '' : 's'} found. No records changed.`, 'info')
  }
  return <>
    <SectionCard title="Attendance smart control" subtitle="Identify missing activity after a configurable grace period." action={<Badge tone="info">Preview only</Badge>}><div className="automation-banner"><span><Icon name="spark" size={20} /></span><div><b>Activity signal, supervisor review</b><p>Preview users with no attendance, order, or visit activity after the selected cutoff. This prototype never marks a person absent automatically.</p></div><Toggle checked={rule.enabled} onChange={(enabled) => patch({ enabled })} label={rule.enabled ? 'Rule enabled' : 'Rule off'} /></div><div className="field-grid automation-fields"><Field label="Local cutoff time"><input type="time" value={rule.cutoff} onChange={(event) => patch({ cutoff: event.target.value })} /></Field><Field label="Grace period (minutes)"><input type="number" min="0" max="720" step="15" value={rule.quietMinutes} onChange={(event) => patch({ quietMinutes: Number(event.target.value) })} /></Field><Field label="Timezone"><select defaultValue="Asia/Kolkata"><option>Asia/Kolkata</option></select></Field></div><div className="automation-options"><div><b>Evidence to consider</b><small>Any selected activity prevents a no-activity flag.</small></div>{[['attendance', 'Attendance check-in'], ['visit', 'Completed outlet visit'], ['order', 'Submitted order']].map(([key, label]) => <label className="check-option" key={key}><input type="checkbox" checked={rule.evidence.includes(key)} onChange={() => toggleEvidence(key)} />{label}</label>)}</div><div className="automation-options"><div><b>Review safeguards</b><small>Holidays, scheduled days off, and approved leave should be excluded.</small></div><Toggle checked={rule.notifyAdmin} onChange={(notifyAdmin) => patch({ notifyAdmin })} label="Notify supervisor" /><Badge tone="warning">Dry-run enforced</Badge></div><div className="automation-footer"><span><Icon name="warning" size={15} /> Real automatic attendance requires an approved server-side scheduler and policy review.</span><Button variant="primary" icon="spark" onClick={previewNow}>Preview eligible users</Button></div></SectionCard>
    {preview && <SectionCard title="Preview results" subtitle={`${candidates.length} possible exception${candidates.length === 1 ? '' : 's'} based on the selected daily activity signals.`}><div className="preview-callout"><Icon name="shield" size={17} /><span><b>{windowReady ? 'No attendance records were changed.' : 'Cutoff plus grace period has not elapsed.'}</b> {windowReady ? 'These users are candidates for supervisor review only.' : 'Potential exceptions are listed for review; an action window is not open yet.'}</span></div><DataTable columns={['User', 'Role', 'City', 'Attendance', 'Visits', 'Orders', 'Suggested action']}>{candidates.map((user) => <tr key={user.id}><td><b>{user.name}</b><small>{user.email}</small></td><td>{state.roles.find((role) => role.id === user.roleId)?.name}</td><td>{user.city}</td><td><Badge tone="warning">Not marked</Badge></td><td>{state.visits.some((visit) => visit.createdBy === user.name && visit.date === todayISO()) ? 'Logged' : '0 today'}</td><td>{state.orders.some((order) => order.createdBy === user.name && order.date === todayISO()) ? 'Logged' : '0 today'}</td><td><Badge tone="info">Review</Badge></td></tr>)}</DataTable></SectionCard>}
  </>
}

function Integrations({ draft, updateIntegration, save, test }) {
  const whatsappEvents = [['order_created', 'Order submitted'], ['attendance_check_in', 'Attendance check-in'], ['stock_request', 'Stock request update']]
  const emailEvents = [['account_invite', 'User invite'], ['daily_summary', 'Daily sales summary'], ['access_changed', 'Access change notice']]
  function eventToggle(channel, value) {
    const current = draft[channel].events
    updateIntegration(channel, 'events', current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
  }
  return <>
    <div className="integration-intro"><div className="integration-intro-icon"><Icon name="message" size={21} /></div><div><h2>Messaging and automation</h2><p>Prepare provider settings and event rules. This sandbox does not call external services.</p></div><Badge tone="warning">No provider connected</Badge></div>
    <div className="integration-grid"><IntegrationCard title="WhatsApp Business API" icon="message" accent="green" status={draft.whatsapp.sender ? 'Draft configured' : 'Not connected'} description="Queue sales and attendance updates to approved recipients." sender={draft.whatsapp.sender} senderLabel="Business sender ID / number" senderPlaceholder="e.g. +91 98765 43210" events={whatsappEvents} selected={draft.whatsapp.events} onSender={(value) => updateIntegration('whatsapp', 'sender', value)} onToggle={(value) => eventToggle('whatsapp', value)} onTest={() => test('whatsapp')} />
      <IntegrationCard title="Email automation" icon="mail" accent="blue" status={draft.email.sender ? 'Draft configured' : 'Not connected'} description="Prepare account invitations and operational summaries." sender={draft.email.sender} senderLabel="Verified sender address" senderPlaceholder="sales@yourcompany.com" events={emailEvents} selected={draft.email.events} onSender={(value) => updateIntegration('email', 'sender', value)} onToggle={(value) => eventToggle('email', value)} onTest={() => test('email')} />
    </div><div className="integration-security"><Icon name="shield" size={17} /><div><b>Keep API secrets on a backend.</b><p>Provider tokens, webhook secrets, and send actions must live in a protected server function. They are not stored or sent by this prototype.</p></div></div><div className="integration-save"><span>Saving updates local demo preferences only.</span><Button variant="primary" icon="check" onClick={save}>Save integration preferences</Button></div>
  </>
}

function IntegrationCard({ title, icon, accent, status, description, sender, senderLabel, senderPlaceholder, events, selected, onSender, onToggle, onTest }) {
  return <SectionCard title={title} subtitle={description} className="integration-card"><div className="integration-provider-head"><span className={`integration-provider-icon ${accent}`}><Icon name={icon} size={19} /></span><Badge tone="neutral">{status}</Badge></div><Field label={senderLabel}><input value={sender} onChange={(event) => onSender(event.target.value)} placeholder={senderPlaceholder} /></Field><div className="integration-events"><b>Events to prepare</b>{events.map(([id, label]) => <label key={id}><input type="checkbox" checked={selected.includes(id)} onChange={() => onToggle(id)} />{label}</label>)}</div><Button variant="soft" icon="message" onClick={onTest}>Create test preview</Button></SectionCard>
}

function AuditLog({ state }) {
  const [search, setSearch] = useState('')
  const rows = state.activity.filter((item) => `${item.action} ${item.detail} ${item.by}`.toLowerCase().includes(search.toLowerCase()))
  return <SectionCard title="Audit log" subtitle="Administrative actions and important activity captured in this sandbox." action={<Button variant="soft" icon="download" onClick={() => downloadCsv('sales2-audit-log.csv', ['Action', 'Details', 'Actor', 'Time', 'Category'], rows.map((item) => [item.action, item.detail, item.by || 'Aarav Mehta', item.time, item.kind || 'system']))}>Export log</Button>}><div className="table-toolbar"><SearchInput value={search} onChange={setSearch} placeholder="Search activity" /><Badge tone="info">Local history</Badge></div><DataTable columns={['Action', 'Details', 'Actor', 'Time', 'Category']}>{rows.map((item) => <tr key={item.id}><td><b>{item.action}</b></td><td>{item.detail}</td><td>{item.by || 'Aarav Mehta'}</td><td>{item.time}</td><td><Badge tone="info">{item.kind || 'system'}</Badge></td></tr>)}</DataTable><div className="security-note"><Icon name="shield" size={15} /> The local audit list is a prototype. Production audit records should be written by trusted server-side code.</div></SectionCard>
}
