import { useState } from 'react'
import { useOperations, PhotoReview } from './Operations.jsx'
import { buyingIds } from './decisionEngine.js'
import Icon from './Icons.jsx'
import { isActiveRecord, todayISO } from './data.js'
import { isOutletOnBeat } from './beatPlan.js'
import { Badge, Button, Field, PageHeading, SectionCard } from './ui.jsx'

const visitOutletName = (state, id) => state.outlets.find((outlet) => outlet.id === id)?.name || 'New outlet'
const visitDistributorName = (state, id) => state.distributors.find((item) => item.id === id)?.name || id

export default function VisitPage({ state, user, canEdit, update, notify, logActivity, isLive = false }) {
  const [distributorId, setDistributorId] = useState(() => state.distributors.find((item) => isActiveRecord(item) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors?.includes(item.id)))?.id || '')
  const [outletId, setOutletId] = useState('')
  const [outletMode, setOutletMode] = useState('All outlets')
  const [newOutlet, setNewOutlet] = useState(false)
  const [newName, setNewName] = useState('')
  const [newType, setNewType] = useState('Grocery')
  const [newContact, setNewContact] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [newLocation, setNewLocation] = useState('')
  const [visitType, setVisitType] = useState('Regular')
  const [date, setDate] = useState(todayISO())
  const [notes, setNotes] = useState('')
  const [location, setLocation] = useState('')
  const [mapUrl, setMapUrl] = useState('')
  const ops = useOperations()
  const buyers = buyingIds(state.outlets,state.orders,ops?.entries)
  const [photos, setPhotos] = useState([])
  const [stockCounts, setStockCounts] = useState({})
  const [checklist, setChecklist] = useState({ shelf: false, stock: false, pricing: false, promotion: false })
  const distributors = state.distributors.filter((item) => isActiveRecord(item) && (user.roleId === 'admin' || ['nsm','observer'].includes(user.roleId) || user.distributors.includes(item.id)))
  const outlets = state.outlets.filter((outlet) => {
    if (outlet.distributorId !== distributorId || !isActiveRecord(outlet)) return false
    if (outletMode === 'Non-buyers') return !buyers.has(String(outlet.id))
    if (outletMode === 'Beat plan') return isOutletOnBeat(outlet, state.beatRules, user.email, todayISO())
    return true
  })
  const products = state.products.filter(isActiveRecord)

  function captureLocation() {
    if (!navigator.geolocation) return notify('Location is unavailable in this browser.', 'warning')
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        const point = `${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)}`
        setLocation(point)
        setMapUrl(`https://maps.google.com/?q=${coords.latitude},${coords.longitude}`)
      },
      () => notify('Location permission was not granted.', 'warning'),
      { timeout: 8000, enableHighAccuracy: true },
    )
  }

  function clearForm() {
    setOutletId(''); setNewName(''); setNewContact(''); setNewEmail(''); setNewLocation('')
    setNotes(''); setDate(todayISO()); setVisitType('Regular'); setLocation(''); setMapUrl(''); setPhotos([]); setStockCounts({})
    setNewOutlet(false); setOutletMode('All outlets'); setChecklist({ shelf: false, stock: false, pricing: false, promotion: false })
  }

  async function submit(event) {
    event.preventDefault()
    if (!notes.trim()) return notify('Visit notes are required. Add your observations.', 'warning')
    if (!newOutlet && !outletId) return notify('Choose an outlet before saving.', 'warning')
    if (newOutlet && !newName.trim()) return notify('Enter the new outlet name.', 'warning')
    if (newContact && !/^\d{1,10}$/.test(newContact)) return notify('Contact number must contain up to 10 digits.', 'warning')
    const id = `VIS-${Date.now().toString().slice(-6)}`
    const selectedId = newOutlet ? null : outletId
    const visit = {
      id, outletId: selectedId, distributorId, createdBy: user.name, createdByEmail: user.email, createdAt: new Date().toISOString(), date, type: visitType,
      notes: notes.trim(), checklist, location, mapUrl, photos,
      stockCounts: Object.entries(stockCounts).filter(([, qty]) => qty !== '').map(([productId, quantity]) => ({ productId, quantity: Number(quantity) || 0 })),
      ...(newOutlet ? { newOutletName: newName.trim(), newOutletType: newType, newOutletContact: newContact, newOutletEmail: newEmail, newOutletLocation: newLocation, newOutletLocationUrl: mapUrl } : {}),
      status: 'Completed',
    }
    await update((prev) => ({ ...prev, visits: [visit, ...prev.visits] }))
    logActivity('Visit recorded', `${id} · ${newOutlet ? newName : visitOutletName(state, outletId)}`, 'visit')
    notify('Visit recorded successfully.', 'success')
    clearForm()
  }

  return <>
    <PageHeading eyebrow="FIELD WORK · VISIT FORM" title="Record outlet visit" subtitle="Capture outlet details, observations, product checks, location, and photos." />
    {!canEdit && <div className="inline-notice"><Icon name="shield" /> Your role is read-only. You can view this form but cannot submit changes.</div>}
    <form onSubmit={submit} className="form-layout">
      <div className="form-main">
        <SectionCard title="Visit details" subtitle="Select an outlet and record the call.">
          <div className="field-grid">
            <Field label="Distributor"><select value={distributorId} onChange={(event) => { setDistributorId(event.target.value); setOutletId('') }}>{distributors.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></Field>
            <Field label="Visit date"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} /></Field>
            <Field label="Visit type"><select value={visitType} onChange={(event) => setVisitType(event.target.value)}>{['Regular', 'Order follow-up', 'New outlet', 'Collection', 'Other'].map((type) => <option key={type}>{type}</option>)}</select></Field>
          </div>
          <div className="form-row-label"><strong>Outlet</strong><button type="button" className="text-action" onClick={() => { setNewOutlet((value) => !value); setOutletId('') }}>{newOutlet ? 'Choose existing outlet' : '+ New outlet visit'}</button></div>
          {newOutlet ? <div className="field-grid">
            <Field label="New outlet name"><input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="Enter outlet name" /></Field>
            <Field label="Outlet type"><select value={newType} onChange={(event) => setNewType(event.target.value)}>{['Grocery', 'Supermarket', 'Mini market', 'Other'].map((type) => <option key={type}>{type}</option>)}</select></Field>
            <Field label="Contact number"><input inputMode="numeric" value={newContact} onChange={(event) => setNewContact(event.target.value)} maxLength="10" /></Field>
            <Field label="Email"><input type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} /></Field>
            <Field label="Location"><input value={newLocation} onChange={(event) => setNewLocation(event.target.value)} placeholder="Area or address" /></Field>
          </div> : <><div className="segmented-tabs">{['All outlets', 'Non-buyers', 'Beat plan'].map((mode) => <button type="button" key={mode} className={outletMode === mode ? 'active' : ''} onClick={() => { setOutletMode(mode); setOutletId('') }}>{mode}</button>)}</div><Field label="Select outlet"><select value={outletId} onChange={(event) => setOutletId(event.target.value)}><option value="">Choose an outlet</option>{outlets.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name} · {outlet.city || outlet.visitDay}</option>)}</select></Field></>}
          <Field label="Visit observations"><textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows="5" placeholder="What did you observe? What follow-up is needed?" /></Field>
          <div className="visit-capture-grid">
            <div><span className="field-label">Current location</span><div className="location-row"><span className={location ? 'location-ready' : ''}><Icon name="pin" size={15} />{location || 'Not captured'}</span><Button variant="soft" icon="pin" onClick={captureLocation}>Capture</Button></div></div>
            <Field label="Location map URL"><input value={mapUrl} onChange={(event) => setMapUrl(event.target.value)} placeholder="Optional map link" /></Field>
            {isLive && photos.length>0 && <PhotoReview mode="visit" file={photos[0]} />}
            <Field label="Visit photos"><input type="file" accept="image/*" capture="environment" multiple onChange={(event) => setPhotos(Array.from(event.target.files || []).map((file) => isLive ? file : file.name))} /><small>{photos.length ? `${photos.length} photo(s) selected: ${photos.map((photo) => photo.name || photo).join(', ')}` : isLive ? 'Optional · photos upload to the existing attendance photo store' : 'Optional · image upload is disabled in this sandbox'}</small></Field>
          </div>
        </SectionCard>
        <SectionCard title="Outlet checklist" subtitle="Mark the checks you completed during the visit."><div className="check-grid">{[['shelf', 'Shelf visibility'], ['stock', 'Stock availability'], ['pricing', 'Price and labels'], ['promotion', 'Promotional display']].map(([key, label]) => <label className={`check-tile ${checklist[key] ? 'checked' : ''}`} key={key}><input type="checkbox" checked={checklist[key]} onChange={(event) => setChecklist((prev) => ({ ...prev, [key]: event.target.checked }))} /><span className="check-mark">{checklist[key] && <Icon name="check" size={14} />}</span><b>{label}</b></label>)}</div></SectionCard>
        <SectionCard title="Products on shelf" subtitle="Optional visit stock count by product."><div className="product-pick-list">{products.map((product) => <div className="product-pick" key={product.id}><span className="product-cube"><Icon name="boxes" size={16} /></span><div className="product-title"><b>{product.name}</b><small>{product.pack} · {product.category}</small></div><Field label="Qty on hand"><input className="visit-qty" type="number" min="0" value={stockCounts[product.id] || ''} onChange={(event) => setStockCounts((prev) => ({ ...prev, [product.id]: event.target.value }))} placeholder="—" /></Field></div>)}</div></SectionCard>
      </div>
      <aside className="form-side"><SectionCard title="Visit snapshot" subtitle="This visit will be recorded under your account."><div className="summary-row"><span>Distributor</span><b>{visitDistributorName(state, distributorId)}</b></div><div className="summary-row"><span>Visit type</span><b>{visitType}</b></div><div className="summary-row"><span>Checklist</span><b>{Object.values(checklist).filter(Boolean).length}/4 complete</b></div><div className="summary-row"><span>Products counted</span><b>{Object.values(stockCounts).filter((value) => value !== '').length}</b></div><div className="form-actions"><Button variant="primary" type="submit" icon="check" disabled={!canEdit}>Save visit</Button><Button variant="ghost" onClick={clearForm}>Clear form</Button></div><p className="micro-copy"><Icon name="shield" size={13} /> {isLive ? 'Visit records use the current database policies; selected photos use the existing photo bucket.' : 'Selected photo names and location stay in this browser. No uploads are sent.'}</p></SectionCard></aside>
    </form>
  </>
}
