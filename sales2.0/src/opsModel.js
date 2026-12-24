export const OPS_MODULES = [
  ['decisions','Outlet opportunities','chart','Insights','sale_report'],
  ['territories','Territory heatmap','pin','Insights','sale_report'],
  ['performance','Person scorecard','users','Insights','sale_report'],
  ['explorer','Data explorer','file','Insights','sale_report'],
  ['assistant','Sales assistant','spark','Insights','sale_report'],
  ['stock_take','Distributor count','boxes','Field work','stock_report'],
  ['tasks','Daily checklist','check','Field work','visit_form'],
  ['corrections','Attendance review','calendar','Field work','daily_attendance'],
  ['channels','PO & order source','cart','Field work','order_form'],
  ['partners','Distributor returns','clipboard','Management','report_manager'],
  ['identities','Outlet matching','store','Management','report_manager'],
  ['campaigns','Scheduled messages','mail','Administration','report_manager'],
  ['console','Data console','settings','Administration','report_manager']
].map(([id,label,icon,group,parent]) => ({ id, label, icon, group, parent, short:label }))

export const lower = s => String(s || '').trim().toLowerCase()
export const isReader = user => user?.roleId === 'observer'
export const isManager = user => user?.roleId === 'admin'
export const canWrite = permission => ['edit','write','manage','full'].includes(permission?.access)
export const allAreas = user => ['admin','observer','nsm'].includes(user?.roleId)
export const allAuthors = user => isManager(user) || isReader(user)
const hidden = { access:'none', export:false }
export function permission(user, role, id, live = false) {
  if (!user || user.status === 'Suspended') return hidden
  if (isReader(user)) return {access:'view',export:true}
  if (id === 'dashboard') return {access:'full',export:true}
  const module = OPS_MODULES.find(m => m.id === id)
  if ((id === 'report_manager' || module?.parent === 'report_manager') && !isManager(user)) return hidden
  const lookup = key => user.overrides?.[key] ?? (!live ? role?.permissions?.[key] : null)
  const explicit = lookup(id)
  if (explicit?.access) return explicit
  if (isManager(user)) return {access:'full',export:true}
  const inherited = lookup(module?.parent)
  if (!inherited?.access || inherited.access === 'none') return hidden
  return { access: module.group === 'Insights' ? 'view' : inherited.access, export:!!inherited.export }
}
export const kindModule = { identity:'identities', chain:'identities', policy:'partners', return:'partners',
  stock:'stock_take', task:'tasks', completion:'tasks', correction:'corrections', channel:'channels', campaign:'campaigns',
  schedule:'performance', console:'console' }
const privateKinds = ['completion','stock','correction']
export function visibleEntries(entries, user, allowedOutletIds) {
  if (allAuthors(user)) return entries
  const allowed = id => allAreas(user) || user.distributors?.map(String).includes(String(id))
  return entries.flatMap(r => {
    if (['console','campaign'].includes(r.kind)) return []
    if (r.distributorId && !allowed(r.distributorId)) return []
    if (privateKinds.includes(r.kind) && lower(r.owner) !== lower(user.email)) return []
    if (r.kind==='return') return [{id:r.id,kind:r.kind,from:r.from,date:r.date,distributorId:r.distributorId,boxes:r.boxes,amount:r.amount,
      outletIds:r.outletIds.filter(id=>allowedOutletIds?.has(String(id)))}]
    if (r.kind === 'task' && r.assignee && lower(r.assignee) !== lower(user.email)) return []
    if (r.kind === 'channel' && lower(r.owner) !== lower(user.email)) {
      const outletIds=(r.outletIds||[]).filter(id=>allowedOutletIds?.has(String(id)))
      if (r.channel==='Central PO' && !outletIds.length) return []
      return [{kind:'channel',id:r.id,orderId:r.orderId,channel:r.channel,outletIds,limited:true}]
    }
    if (r.outletIds?.length && allowedOutletIds) {
      const outletIds = r.outletIds.filter(id=>allowedOutletIds.has(String(id)))
      return outletIds.length ? [{...r,outletIds}] : []
    }
    return [r]
  })
}
export function validateEntry(input, user, previous, entries, today, access, outlets) {
  const fail = msg => { throw new Error(msg) }
  const { kind, date = today, distributorId } = input
  const id = input.id || crypto.randomUUID()
  if (!kindModule[kind] || !canWrite(access(kindModule[kind])) || isReader(user)) fail('Write access required.')
  if (previous && (previous.kind !== kind || previous.id !== id)) fail('Record changed. Reload and try again.')
  if (!isManager(user) && !['completion','correction','stock','channel'].includes(kind)) fail('Administrator access required.')
  if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date))) fail('Choose a valid date.')
  const owner = lower(user.email)
  if (distributorId && !allAreas(user) && !user.distributors?.map(String).includes(String(distributorId))) fail('Distributor not assigned.')
  if (['return','policy','stock','correction','channel'].includes(kind) && !distributorId) fail('Select a distributor.')
  if (['return','stock','correction','channel','completion'].includes(kind) && date > today) fail('Future activity is not allowed.')
  const record = { id, kind, date, owner, distributorId, updatedAt:new Date().toISOString() }
  const rest = entries.filter(r => r.id !== id)
  const title = String(input.title || '').trim().slice(0,180)
  const note = String(input.note || '').trim().slice(0,1200)
  const amount = Number(input.amount)
  const boxes = Number(input.boxes)
  const outletIds = [...new Set((input.outletIds || []).map(String))]
  if (outlets && outletIds.some(v=>!outlets.has(v))) fail('Choose outlets within the active directory.')
  if (previous && !isManager(user) && (kind !== 'channel' || previous.owner !== owner)) fail('Cannot replace another submission.')
  switch (kind) {
    case 'identity':
    case 'chain':
      if (!title || outletIds.length < 2) fail('Provide a name and at least two accounts.')
      if (rest.some(r=>r.kind===kind && r.outletIds.some(o=>outletIds.includes(o)))) fail('An outlet is already linked. Edit its existing group.')
      return {...record,title,outletIds}
    case 'policy':
      if (rest.some(r=>r.kind===kind && r.distributorId===distributorId)) fail('Policy already exists.')
      return {...record, external:!!input.external}
    case 'return':
      if (!input.from || input.from>date || !Number.isFinite(Date.parse(input.from)) ||
          !Number.isFinite(amount) || amount<0 || !Number.isInteger(boxes) || boxes<0) fail('Check dates, reported amount and boxes.')
      if (rest.some(r=>r.kind===kind && r.distributorId===distributorId && r.from<=date && input.from<=r.date)) fail('A return already covers part of that period.')
      return {...record,from:input.from,amount,boxes,note,outletIds}
    case 'channel': {
      const channel = input.channel
      if (!input.orderId || !['Phone','Field visit','Central PO','Other'].includes(channel)) fail('Choose an order and order source.')
      if (rest.some(r=>r.kind===kind && r.orderId===input.orderId)) fail('Order already classified.')
      if (channel === 'Central PO') {
        const chain = entries.find(r=>r.kind==='chain' && r.id===input.chainId)
        if (!chain || !outletIds.length || !title || !outletIds.every(o=>chain.outletIds.includes(o))) fail('Select a chain, PO reference and covered branches.')
        if (rest.some(r=>r.kind===kind && r.chainId===chain.id && lower(r.title)===lower(title))) fail('This central PO has already been assigned.')
      }
      return {...record,channel,orderId:input.orderId,chainId:channel==='Central PO'?input.chainId:null,
        title, outletIds:channel==='Central PO'?outletIds:[]}
    }
    case 'task':
      if (!title || !input.until || input.until<date || !Number.isFinite(Date.parse(input.until))) fail('Set a task name and a valid end date.')
      return {...record,title,until:input.until,assignee:lower(input.assignee),note}
    case 'completion': {
      const task = entries.find(r=>r.id===input.taskId && r.kind==='task')
      if (!task || (task.assignee && task.assignee!==owner) || task.date>date || task.until<date || date!==today) fail('Task not assigned today.')
      if (rest.some(r=>r.kind===kind && r.owner===owner && r.date===date && r.taskId===task.id)) fail('Task already completed.')
      return {...record,taskId:task.id,title:task.title,note}
    }
    case 'stock': {
      const lines = input.lines || []
      if (!lines.length || !lines.every(l=>l.productId && Number.isInteger(l.qty) && l.qty>=0) ||
          new Set(lines.map(l=>l.productId)).size!==lines.length) fail('Enter one whole, non-negative quantity per item.')
      return {...record,lines:lines.map(({productId,qty})=>({productId,qty})),note,source:input.source==='AI reviewed'?'AI reviewed':'Manual'}
    }
    case 'correction':
      if (!note) fail('Enter a reason for this request or decision.')
      if (previous) {
        if (!isManager(user) || previous.owner===owner || previous.status!=='Pending' || !['Approved','Rejected'].includes(input.status)) fail('An independent administrator must review a pending request.')
        return {...previous,reviewer:owner,decision:note,status:input.status,updatedAt:record.updatedAt}
      }
      if (rest.some(r=>r.kind===kind && r.owner===owner && r.date===date && r.status!=='Rejected')) fail('There is already a request for that day.')
      return {...record,note,status:'Pending',evidence:String(input.evidence || '').slice(0,200)}
    case 'schedule':
      if(rest.some(r=>r.kind==='schedule'))fail('Scoring rules already exist. Sync operations.')
      if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time) || !Number.isInteger(input.visits) || input.visits<1 || !Number.isInteger(input.frequency) || input.frequency<1) fail('Check the shift time, visits and count frequency.')
      return {...record,time:input.time,visits:input.visits,frequency:input.frequency}
    case 'campaign':
      if (!title || !input.recipient || !input.message || !input.sql || !['Email','WhatsApp'].includes(input.channel) ||
          !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(input.time) || !['Daily','Weekly','Once'].includes(input.repeat)) fail('Complete the schedule and recipient.')
      if (input.channel==='WhatsApp' ? !/^\d{8,15}$/.test(input.recipient) || !/^[a-z0-9_]+$/.test(input.template) :
          !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(input.recipient)) fail('Use one email or an international number and approved template name.')
      return {...record,title,channel:input.channel,template:input.template,recipient:input.recipient,time:input.time,
        message:String(input.message).slice(0,1500),sql:String(input.sql).slice(0,3000),repeat:input.repeat,enabled:!!input.enabled}
    case 'console':
      if(rest.some(r=>r.kind==='console'))fail('A console copy already exists. Refresh operations.')
      if(!input.tables || Object.values(input.tables).some(t=>!Array.isArray(t)))fail('Invalid snapshot.')
      return {...record,tables:input.tables}
    default: fail('Unsupported record.')
  }
}
