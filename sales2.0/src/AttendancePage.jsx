import { useState } from 'react'
import { PhotoReview } from './Operations.jsx'
import Icon from './Icons.jsx'
import { isActiveRecord, todayISO } from './data.js'
import { Badge, Button, DataTable, Field, Modal, PageHeading, SectionCard } from './ui.jsx'

const distributorName = (state, id) => state.distributors.find((item) => String(item.id) === String(id))?.name || id || '—'
const statusName = (value) => ({ present: 'Present', leave: 'Planned leave', absent: 'Absent', half_day: 'Half day', halfday: 'Half day' })[value] || value || 'Not marked'

export default function AttendancePage({ state, historyState = state, user, canEdit, update, notify, logActivity, isLive = false }) {
  const [photo, setPhoto] = useState(null)
  const [location, setLocation] = useState('')
  const [mapUrl, setMapUrl] = useState('')
  const [route, setRoute] = useState(state.distributors.find((item) => isActiveRecord(item) && (['admin', 'nsm','observer'].includes(user.roleId) || user.distributors?.includes(item.id)))?.id || '')
  const [beatRoute, setBeatRoute] = useState('')
  const [comments, setComments] = useState('')
  const [leaveReason, setLeaveReason] = useState('')
  const [leaveType, setLeaveType] = useState('leave')
  const [leaveFrom, setLeaveFrom] = useState(todayISO())
  const [leaveTo, setLeaveTo] = useState(todayISO())
  const [confirmAction, setConfirmAction] = useState('')
  const today = todayISO()
  const record = state.attendance.find((item) => (String(item.userId) === String(user.id) || String(item.userEmail || '').toLowerCase() === String(user.email || '').toLowerCase()) && item.date === today)
  const distributors = state.distributors.filter((item) => isActiveRecord(item) && (['admin', 'nsm','observer'].includes(user.roleId) || user.distributors?.some((id) => String(id) === String(item.id))))
  const isPresent = record?.status === 'present'
  const checkedIn = Boolean(isPresent && record.checkIn)
  const checkedOut = Boolean(isPresent && record.checkOut)
  const locked = Boolean(record)

  function captureLocation() {
    if (!navigator.geolocation) return notify('Location is unavailable in this browser.', 'warning')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const point = `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`
      setLocation(point)
      setMapUrl(`https://maps.google.com/?q=${coords.latitude},${coords.longitude}`)
    }, () => notify('Location permission was not granted.', 'warning'), { timeout: 8000, enableHighAccuracy: true })
  }

  function beginAttendanceAction(action) {
    if (!canEdit) return notify('This profile has read-only attendance access.', 'warning')
    if (!distributors.some((item) => String(item.id) === String(route))) return notify('Choose an active work distributor.', 'warning')
    if (!photo) return notify(action === 'checkin' ? 'Take or select a check-in selfie first.' : 'Take or select a check-out selfie first.', 'warning')
    if (!location || !mapUrl) return notify('Capture your current location before continuing.', 'warning')
    if (action === 'checkin' && record) return notify('Attendance has already been marked for today.', 'warning')
    if (action === 'checkout' && !checkedIn) return notify('Check in before checking out.', 'warning')
    setConfirmAction(action)
  }

  async function confirmAttendance() {
    const action = confirmAction
    setConfirmAction('')
    const time = new Date().toISOString()
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }).format(new Date())
    if (action === 'checkin') {
      const item = { id: `ATT-${Date.now().toString().slice(-5)}`, userId: user.id, userEmail: user.email, date: today, status: 'present', checkIn: clock, checkInTime: time, checkOut: '', distributorId: route, route: beatRoute.trim(), checkInPhoto: photo, checkInLocation: location, checkInMapUrl: mapUrl, comments: comments.trim() }
      await update((prev) => ({ ...prev, attendance: [item, ...prev.attendance] }))
      logActivity('Attendance check-in', `${user.name} · ${clock}`, 'attendance')
      notify('Checked in successfully.', 'success')
    } else if (action === 'checkout') {
      const checkOut = { checkOut: clock, checkOutTime: time, checkOutPhoto: photo, checkOutLocation: location, checkOutMapUrl: mapUrl, comments: [record.comments, comments.trim()].filter(Boolean).join(' | ') }
      await update((prev) => ({ ...prev, attendance: prev.attendance.map((item) => item.id === record.id ? { ...item, ...checkOut } : item) }))
      logActivity('Attendance check-out', `${user.name} · ${clock}`, 'attendance')
      notify('Checked out successfully.', 'success')
    }
    setPhoto(null); setLocation(''); setMapUrl(''); setComments('')
  }

  function submitLeave(event) {
    event.preventDefault()
    if (!canEdit) return notify('This profile has read-only attendance access.', 'warning')
    if (locked) return notify('Attendance is already marked for today.', 'warning')
    if (!leaveFrom || !leaveTo) return notify('Choose the leave dates.', 'warning')
    if (leaveFrom > leaveTo) return notify('The start date must be on or before the end date.', 'warning')
    if (leaveFrom < today) return notify('Attendance cannot be submitted for past dates.', 'warning')
    if (leaveType !== 'leave' && leaveFrom !== leaveTo) return notify('Absent and half-day records can only cover one day.', 'warning')
    setConfirmAction('leave')
  }

  async function confirmLeave() {
    setConfirmAction('')
    const item = { id: `ATT-${Date.now().toString().slice(-5)}`, userId: user.id, userEmail: user.email, date: leaveFrom, status: leaveType, leaveFromDate: leaveFrom, leaveToDate: leaveTo, leaveReason: leaveReason.trim() }
    await update((prev) => ({ ...prev, attendance: [item, ...prev.attendance] }))
    logActivity(leaveType === 'leave' ? 'Leave submitted' : `${statusName(leaveType)} recorded`, user.name, 'attendance')
    notify(leaveType === 'leave' ? 'Leave request submitted.' : `${statusName(leaveType)} recorded.`, 'success')
    setLeaveReason('')
  }

  const actionLabel = confirmAction === 'checkin' ? 'check in' : confirmAction === 'checkout' ? 'check out' : 'submit attendance'
  const recentRows = historyState.attendance.filter((item) => String(item.userId) === String(user.id) || String(item.userEmail || '').toLowerCase() === String(user.email || '').toLowerCase()).slice(0, 8)

  return <>
    <PageHeading eyebrow="FIELD WORK · ATTENDANCE" title="Daily attendance" subtitle="Record your field start, field close, or a planned day away." actions={<Badge tone={checkedOut ? 'success' : checkedIn ? 'info' : record ? 'warning' : 'neutral'}>{checkedOut ? 'Day complete' : checkedIn ? 'Checked in' : record ? statusName(record.status) : 'Not checked in'}</Badge>} />
    {!canEdit && <div className="inline-notice"><Icon name="shield" /> Read-only access: attendance actions are disabled for this profile.</div>}
    <div className="attendance-layout">
      <SectionCard title="Today’s field record" subtitle={`${today} · Asia/Kolkata`}>
        <div className="attendance-hero"><div className="attendance-ring"><Icon name={record ? 'check' : 'calendar'} size={26} /></div><div><span>FIELD STATUS</span><h2>{checkedOut ? 'Your day is complete' : checkedIn ? 'You’re checked in' : record ? statusName(record.status) : 'Ready to check in?'}</h2><p>{record ? `${record.checkIn ? `Check-in ${record.checkIn}` : ''}${record.checkOut ? ` · Check-out ${record.checkOut}` : ''}${record.leaveReason ? ` · ${record.leaveReason}` : ''}` : 'A check-in selfie and captured location are required.'}</p></div></div>
        <div className="attendance-fields"><Field label="Work distributor"><select value={route} onChange={(event) => setRoute(event.target.value)} disabled={locked}>{distributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field><Field label="Beat route"><input value={beatRoute} onChange={(event) => setBeatRoute(event.target.value)} placeholder="Route or outlet cluster" disabled={locked} /></Field><Field label={checkedIn ? 'Check-out selfie' : 'Check-in selfie'}><input type="file" accept="image/*" capture="user" onChange={(event) => { const file = event.target.files?.[0]; setPhoto(file ? isLive ? file : file.name : null) }} disabled={checkedOut || record?.status !== undefined && !checkedIn} />{photo && <small>Selected: {photo.name || photo}</small>}</Field><div className="location-control"><span className="field-label">Current location</span><div className="location-row"><span className={location ? 'location-ready' : ''}><Icon name="pin" size={15} />{location || 'Not captured'}</span><Button variant="soft" icon="pin" onClick={captureLocation} disabled={checkedOut || record?.status !== undefined && !checkedIn}>Capture</Button></div></div><Field label={checkedIn ? 'Check-out notes' : 'Check-in notes'}><textarea rows="2" value={comments} onChange={(event) => setComments(event.target.value)} disabled={checkedOut || record?.status !== undefined && !checkedIn} placeholder="Optional attendance note" /></Field></div>
        {isLive && photo && <PhotoReview mode="attendance" file={photo} />}
        <div className="attendance-actions">{!record && <Button variant="primary" icon="check" disabled={!canEdit} onClick={() => beginAttendanceAction('checkin')}>Confirm check-in</Button>}{checkedIn && !checkedOut && <Button variant="primary" icon="check" disabled={!canEdit} onClick={() => beginAttendanceAction('checkout')}>Confirm check-out</Button>}{checkedOut && <Badge tone="success">Completed at {record.checkOut}</Badge>}{!record && <span>Capture a selfie and location before confirming.</span>}</div>
        {record?.checkInMapUrl && <div className="attendance-record-links"><a href={record.checkInMapUrl} target="_blank" rel="noreferrer">View check-in location</a>{record.checkInPhoto && typeof record.checkInPhoto === 'string' && <a href={record.checkInPhoto} target="_blank" rel="noreferrer">View check-in selfie</a>}</div>}
      </SectionCard>
      <SectionCard title="Submit leave or absence" subtitle="Record planned leave, absence, or half day with a date range.">
        <form className="leave-form" onSubmit={submitLeave}><Field label="Attendance type"><select value={leaveType} onChange={(event) => setLeaveType(event.target.value)} disabled={locked}><option value="leave">Planned leave</option><option value="absent">Absent</option><option value="half_day">Half day</option></select></Field><div className="field-grid"><Field label="From date"><input type="date" min={today} value={leaveFrom} onChange={(event) => setLeaveFrom(event.target.value)} disabled={locked} required /></Field><Field label="To date"><input type="date" min={leaveFrom || today} value={leaveTo} onChange={(event) => setLeaveTo(event.target.value)} disabled={locked} required /></Field></div><Field label="Reason"><textarea rows="3" value={leaveReason} onChange={(event) => setLeaveReason(event.target.value)} placeholder="Optional reason for your manager" disabled={locked} /></Field><Button variant="soft" type="submit" disabled={!canEdit || locked}>Submit attendance type</Button><p className="micro-copy">A planned leave can cover multiple days. Absent and half-day records apply to one date.</p></form>
      </SectionCard>
    </div>
    <SectionCard title="My recent attendance" subtitle="Your latest records. Workspace filters apply to this history."><DataTable columns={['Date', 'Status', 'Distributor', 'Beat route', 'Check-in', 'Check-out', 'Notes']} empty="No attendance records match these filters.">{recentRows.map((item) => <tr key={item.id}><td>{item.leaveFromDate && item.leaveToDate && item.leaveFromDate !== item.leaveToDate ? `${item.leaveFromDate} – ${item.leaveToDate}` : item.date}</td><td><Badge tone={item.status}>{statusName(item.status)}</Badge></td><td>{item.distributorId ? distributorName(state, item.distributorId) : '—'}</td><td>{item.route || '—'}</td><td>{item.checkIn || '—'}</td><td>{item.checkOut || '—'}</td><td>{item.leaveReason || item.comments || '—'}</td></tr>)}</DataTable><div className="table-foot"><span>{recentRows.length} attendance records</span><span>{isLive ? 'Existing attendance policies apply.' : 'Stored in this browser only.'}</span></div></SectionCard>
    <Modal open={Boolean(confirmAction)} title={confirmAction === 'leave' ? 'Confirm attendance record' : `Confirm ${actionLabel}`} description={confirmAction === 'leave' ? `${statusName(leaveType)} · ${leaveFrom}${leaveTo !== leaveFrom ? ` to ${leaveTo}` : ''}` : `${user.name} · ${distributorName(state, route)} · ${location || 'Location captured'}`} onClose={() => setConfirmAction('')} footer={<><Button variant="ghost" onClick={() => setConfirmAction('')}>Go back</Button><Button variant="primary" onClick={confirmAction === 'leave' ? confirmLeave : confirmAttendance}>{confirmAction === 'leave' ? 'Submit record' : `Confirm ${actionLabel}`}</Button></>}><p className="modal-confirm-copy">{confirmAction === 'leave' ? (leaveReason.trim() || 'No reason was added.') : (confirmAction === 'checkin' ? 'This will start today’s field attendance.' : 'This will close today’s field attendance.')}</p></Modal>
  </>
}
