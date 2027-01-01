import test, { after, before } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'
import { createServer } from 'vite'
import React, { act, useState } from 'react'
import { createDemoState, createSeedState, MODULES, todayISO } from '../src/data.js'
import { EMPTY_FILTERS } from '../src/filterState.js'

const demo = createDemoState()
const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' })
const { window } = dom
const { document } = window
Object.assign(globalThis, { window, document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
const all = selector => [...document.querySelectorAll(selector)]
const first = selector => document.querySelector(selector)
const button = name => all('button').find(b => b.textContent.trim() === name)
const click = async node => {
  assert.ok(node)
  await act(async () => { node.click() })
}
async function change(node, value) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set.call(node, value)
    node.dispatchEvent(new window.Event(node.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
let server, AnalyticsPage, root
const h = React.createElement
const normalAccess = () => ({ access:'full', export:true })

function TestPage({ accessFor = normalAccess, overview = true }) {
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [home, setHome] = useState(overview)
  return h(AnalyticsPage, { state:demo, user:demo.users[0], filters, setFilters, accessFor, overview:home,
    onNavigate:value => setHome(value === 'dashboard'), isLive:false, cache:{current:new Map()} })
}

before(async () => {
  const { createRoot } = await import('react-dom/client')
  root = createRoot(first('#root'))
  server = await createServer({ configFile:false, server:{ middlewareMode:true, hmr:false, watch:null },
    plugins:[{
      name:'isolated-demo',
      enforce:'pre',
      resolveId(id) { if (id === './live.js') return 'virtual:isolated-demo' },
      load(id) {
        if (id !== 'virtual:isolated-demo') return
        return `export const previewOnly = false
        export const supabase = { auth: {
          onAuthStateChange: () => ({ data:{subscription:{unsubscribe(){}}} }),
          getSession: async () => ({data:{session:null}})
        } }
        export function loadLiveState() { throw new Error('No live reads in demo tests') }
        export function persistLiveDiff() { throw new Error('No live writes in demo tests') }
        export function setAuthPersistence() {}
        export async function checkConnection() { return 'proxy' }`
      }
    }],
    appType:'custom', optimizeDeps:{ noDiscovery:true }, oxc:{ jsx:{ runtime:'automatic' } } })
  AnalyticsPage = (await server.ssrLoadModule('/src/AnalyticsPage.jsx')).default
})
after(async () => {
  await act(async () => root?.unmount())
  await server?.close()
  window.close()
})

test('retry clears the previous sign-in error and checks connectivity without submitting the form again', async () => {
  const { default: AuthScreen } = await server.ssrLoadModule('/src/AuthScreen.jsx')
  let submits=0, checks=0
  await act(async()=>root.render(h(AuthScreen,{
    onSignIn:async()=>{ submits++; return {ok:false,message:'Proxy unavailable'} },
    onRetry:async()=>{
      checks++
      if(checks===1) throw Error('DNS could not reach K95 Sales.')
      return {ok:true,message:'Connection restored.'}
    }
  })))
  await change(first('input[type=email]'),'user@example.test')
  await change(first('input[type=password]'),'fixture')
  await click(button('Sign in with K95 account'))
  assert.match(first('[role=alert]').textContent,/Proxy unavailable/)
  await click(button('Retry connection'))
  assert.match(first('[role=alert]').textContent,/DNS/)
  await click(button('Retry connection'))
  assert.equal(first('[role=alert]'),null)
  assert.match(first('[role=status]').textContent,/Connection restored/)
  assert.equal(first('input[type=email]').value,'user@example.test')
  assert.equal(submits,1)
  assert.equal(checks,2)
})

test('overview filters update charts, chart details and order drill-downs, then reset', async () => {
  await act(async () => root.render(h(TestPage, {key:'overview'})))
  assert.equal(all('.ia-metrics button').length,4)
  const initial = first('.ia-metrics strong').textContent
  await change(first('[aria-label="Report period"]'), '7')
  assert.equal(all('.ia-plot button').length,7)
  await click(all('.ia-metrics button')[3])
  assert.equal(first('.ia-trend h3').textContent,'Visits trend')
  await click(all('.ia-plot button').at(-1))
  assert.equal(first('[role=dialog] h3').textContent,'Visit log')
  await click(first('[aria-label="Close dialog"]'))
  await click(button('Filters'))
  assert.equal(first('input[type=checkbox]').checked,true)
  await click(first('input[type=checkbox]'))
  await click(all('.ia-choices')[1].querySelector('input'))
  await change(first('.ia-filter [list]'),demo.users[2].email)
  await change(all('.ia-filter select')[1], 'buyer')
  await change(all('.ia-filter select')[2], 'Monday')
  await click(button('Apply filters'))
  assert.ok(first('.ia-tags').textContent.includes('Monday'))
  assert.doesNotMatch(first('.ia-tags').textContent,/Draft/)
  await click(button('Reset'))
  assert.equal(first('.ia-metrics strong').textContent,initial)
  await click(button('See breakdown'))
  await click(first('.ia-table td button'))
  assert.ok(first('.ia-lines').textContent.includes('Order total'))
  await click(button('← All orders'))
  await click(first('[aria-label="Close dialog"]'))
  assert.equal(first('[role=dialog]'),null)
})

test('all report tabs, 11 outlet views, sorting, paging, search and financial drill-downs', async () => {
  await act(async () => root.render(h(TestPage, {key:'report'})))
  await click(button('Sales report'))
  assert.equal(all('.ia-tabs button').length,4)
  assert.equal(first('.ia-table h3').textContent,'Distributor performance')
  await click(first('.ia-table td button'))
  assert.ok(first('[role=dialog]'))
  await act(async () => { document.dispatchEvent(new window.KeyboardEvent('keydown',{key:'Escape'})) })
  await click(button("Today's Report"))
  assert.equal(all('.ia-kpis strong').length,8)
  assert.equal(first('.ia-toolbar'),null)
  await click(button('Outlet Analytics'))
  assert.equal(all('.ia-kpis button').length,11)
  for (const node of all('.ia-kpis button')) {
    await click(node)
    assert.equal(first('.ia-table h3').textContent,node.querySelector('span').textContent)
  }
  await click(first('.ia-kpis button'))
  await click(first('[aria-label="Next page"]'))
  assert.match(first('.ia-table footer').textContent,/11–/)
  await click(first('th button'))
  assert.equal(first('th').getAttribute('aria-sort'),'ascending')
  await change(first('input[aria-label="Search records"]'),'City Mart')
  assert.equal(all('tbody tr').length,1)
  assert.doesNotMatch(document.body.textContent,/Archived City Market/)
  await click(button('Product Mix'))
  await change(first('[aria-label="Group sales by"]'),'people')
  assert.equal(first('.ia-table h3').textContent,'Sales by person')
  assert.ok(first('[aria-label="Export matching records"]'))
})

test('outlet-only permission hides revenue, unassigned tiles and export controls', async () => {
  const accessFor = id => ({ access:id === 'non_buyer_report' ? 'view' : 'none', export:false })
  await act(async () => root.render(h(TestPage,{key:'limited',accessFor})))
  assert.equal(all('.ia-launch button').length,1)
  assert.equal(first('.ia-metrics'),null)
  assert.equal(first('[aria-label="Export matching records"]'),null)
  await click(all('.ia-kpis button')[5])
  assert.doesNotMatch(document.body.textContent,/₹|Sales \(INR\)/)
  await act(async () => root.render(h(TestPage,{key:'none',accessFor:() => ({access:'none'})})))
  assert.equal(first('.ia-table'),null)
  assert.equal(first('.ia-launch button'),null)
})

test('sandbox navigation opens all existing modules and applies workspace filters without a live client', async () => {
  window.localStorage.setItem('k95-sales2-sandbox-v1', JSON.stringify(createSeedState()))
  async function waitForPage() {
    for (let i = 0; i < 100 && first('.page-loading'); i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    }
    assert.ok(!first('.page-loading'), 'Page still loading')
  }
  const { default: App } = await server.ssrLoadModule('/src/App.jsx')
  await act(async () => root.render(h(App)))
  await click(all('button').find(b => b.textContent.toLowerCase().includes('demo workspace')))
  await waitForPage()
  const pages = all('.side-nav .nav-link').map(b => b.querySelector('span').textContent)
  assert.equal(pages.length,MODULES.length+1)
  for (const name of pages) {
    const link = all('.side-nav .nav-link').find(b => b.querySelector('span').textContent === name)
    await click(link)
    assert.equal(first('.nav-link.active span').textContent,name)
    await waitForPage()
    assert.ok(first('.page-container').textContent.length > 30, name)
    assert.ok(!first('.restricted-card'), name)
    if (button('Apply & load')) {
      assert.equal(first('.ia-content'),null,name)
      const from = first('.op-filter input[type=date]')
      const initial = from.value
      await change(from,'2099-01-01')
      await click(button('Apply & load'))
      assert.match(first('.op-filter [role=alert]').textContent,/valid past or current dates/,name)
      assert.equal(first('.ia-content'),null,name)
      await change(from,initial)
      await click(button('Apply & load'))
      await waitForPage()
      assert.ok(first('.ia-content'),name)
      assert.equal(first('.op-filter [role=alert]'),null,name)
    }
    if (!first('.workspace-filter-toolbar')) continue
    await click(first('.workspace-filter-toolbar button'))
    const distributor = first('.filter-modal-content select')
    await change(distributor, demo.distributors[0].id)
    await click(button('Apply filters'))
    assert.match(first('.active-filters').textContent,/Manju Distributors/)
    await click(first('.active-filters button'))
    assert.ok(!first('.active-filters'), name)
  }
  async function go(name) {
    await click(all('.nav-link').find(b=>b.querySelector('span').textContent===name))
    await waitForPage()
  }
  await go('Distributor count')
  await change(first('.op-form select'),'MANJU-GURAGON')
  await change(first('.dist-quantity input'),'17')
  await change(all('.dist-quantity input')[1],'5')
  await change(all('.dist-quantity input')[2],'12')
  await click(button('Review count · 1 SKU'))
  assert.match(document.body.textContent,/209 pcs/)
  await click(button('Save count'))
  assert.match(first('.ia-table tbody').textContent,/17/)
  await click(button('History'))
  assert.match(first('.ia-content').textContent,/Monthly stock by SKU/)
  await click(button('Movements'))
  await change(first('.op-form:not(.dist-head) select:nth-of-type(1)'),'Receipt')
  await change(all('.op-form:not(.dist-head) select')[1],'P-101')
  const movementFields=all('.op-form:not(.dist-head) .op-grid input')
  await change(movementFields[0],'Depot')
  await change(movementFields[1],'RCPT-1')
  await change(all('.dist-quantity input')[1],'9')
  assert.match(first('.dist-balance').textContent,/18 bx \+ 2 pcs/)
  await click(button('Review movement'))
  await click(button('Record movement'))
  await click(button('Movements'))
  assert.match(first('.ia-table tbody').textContent,/RCPT-1/)
  await go('Daily checklist')
  await change(first('.op-grid input'),'Stock review')
  await click(button('Assign every day'))
  await click(button('Mark complete'))
  assert.ok(button('Completed').disabled)
  await go('Outlet opportunities')
  await change(all('.op-filter select')[0],'Delhi')
  await click(button('Apply & load'))
  await waitForPage()
  assert.match(first('.ia-content').textContent,/Talwar Agencies/)
  assert.doesNotMatch(first('.ia-content').textContent,/Manju Distributors/)
  await go('Data explorer')
  await click(button('Apply & load'))
  await waitForPage()
  const fields=all('.column-chooser input')
  await click(fields[1])
  assert.equal(all('thead th').length,fields.length-1)
  assert.ok(first('option[value="png"]'))
  await change(first('[aria-label="Preview as user"]'),'U-007')
  await waitForPage()
  await go('Distributor count')
  assert.ok(!first('.op-counts'))
  assert.ok(first('[aria-label="Export matching records"]'))
  await go('Admin Control')
  assert.ok(!button('Add user'))
  assert.ok(first('.ia-table'))
})

async function mountTool(page, report, config = {}) {
  const { default: AdminTools } = await server.ssrLoadModule('/src/AdminTools.jsx')
  const props = { page, report, user:demo.users[0], canEdit:true, canExport:true,
    ops:{entries:[], config:{}, audit:[], deliveries:[]}, ...config }
  await act(async () => root.render(h(AdminTools, {key:page,...props})))
}

test('assistant distinguishes unvisited stores from follow-ups and clears stale answers', async () => {
  const report = {range:{from:todayISO(),to:todayISO()},partners:[],orders:[],visits:[],amount:0,rows:[
    {name:'Green Valley',calls:1,action:'Follow up'},
    {name:'Shop B',calls:0,action:'Plan visit'},
    {name:'Shop C',calls:0,action:'Partner managed'},
    {name:'Shop D',calls:2,action:'Phone buyer'}
  ]}
  await mountTool('assistant',report)
  await click(button('Which non-buyers need a visit?'))
  await click(button('Show summary'))
  assert.match(first('.op-answer').textContent,/Shop B/)
  assert.doesNotMatch(first('.op-answer').textContent,/Green Valley|Shop C|Shop D/)
  await click(button('What should I follow up first?'))
  assert.equal(first('.op-answer'),null)
  await click(button('Show summary'))
  assert.match(first('.op-answer').textContent,/Green Valley \(1 visit\)/)
  assert.doesNotMatch(first('.op-answer').textContent,/Shop B|Shop C|Shop D/)
  await click(button('Summarize sales'))
  await click(button('Show summary'))
  assert.match(first('.op-answer').textContent,/1 to follow up · 1 to visit/)
})

test('query results and audit history have separate empty states and observer queries are read only', async () => {
  const report = {orders:[],visits:[],rows:[],partners:[]}
  let flags = []
  const ops = {entries:[],audit:[],query:async (_,query,language,readOnly)=>{
    flags.push([language,readOnly])
    return {rows:language==='sql'?[{orders:118}]:[]}
  }}
  await mountTool('console',report,{ops,user:demo.users.find(u=>u.roleId==='observer'),canEdit:false})
  assert.doesNotMatch(document.body.textContent,/UPDATE orders|DELETE on/)
  await click(button('Run snapshot query'))
  assert.match(first('tbody').textContent,/118/)
  assert.match(document.body.textContent,/Operations auditNo audit entries yet/)
  assert.doesNotMatch(document.body.textContent,/No rows returned/)
  await change(all('select')[1],'js')
  await click(button('Run snapshot query'))
  assert.match(document.body.textContent,/Query resultNo rows returned/)
  assert.deepEqual(flags,[['sql',true],['js',true]])
})

test('messaging preview clears the previous recipient and stays separate from delivery history',async()=>{
  await mountTool('campaigns',null,{ops:{entries:[],deliveries:[],config:{},query:async()=>({rows:[{reports:1}]})}})
  const recipient=()=>all('.op-grid input')[1]
  await change(recipient(),'tester@example.test')
  await click(button('Preview without sending'))
  assert.match(first('.op-answer').textContent,/Counts recorded — 1/)
  assert.match(document.body.textContent,/Delivery historyNo delivery attempts yet/)
  assert.doesNotMatch(document.body.textContent,/No rows returned/)
  await change(first('select'),'WhatsApp')
  assert.equal(recipient().value,'')
  assert.match(recipient().closest('label').textContent,/International number/)
  assert.equal(first('.op-answer'),null)
  assert.ok(first('input[type=checkbox]').disabled)
})

test('admin preview excludes observers, approved duty and leave ranges, and observer rights stay locked', async () => {
  const { default: AdminPanel } = await server.ssrLoadModule('/src/AdminPanel.jsx')
  const { OperationsProvider } = await server.ssrLoadModule('/src/Operations.jsx')
  const state = createSeedState()
  state.orders=[]
  state.visits=[]
  const year=todayISO().slice(0,4)
  state.attendance=[{userId:'U-003',status:'leave',leaveFromDate:year+'-01-01',leaveToDate:year+'-12-31'}]
  state.operations=[{kind:'correction',date:todayISO(),owner:state.users[1].email,status:'Approved'}]
  const props={state,user:state.users[0],notify:()=>{},logActivity:()=>{}}
  await act(async()=>root.render(h(OperationsProvider,props,h(AdminPanel,props))))
  await click(button('Smart controls'))
  await click(button('Preview eligible users'))
  assert.doesNotMatch(first('tbody').textContent,/Priya Rao|Riya Sharma|Karan Singh/)
  assert.match(first('tbody').textContent,/Meera Iyer/)
  await click(button('Role permissions'))
  await click(all('.role-card').find(b=>b.textContent.includes('Observer')))
  for (const tab of ['roles','tiles']) {
    if (tab==='tiles') {
      await click(button('Tile controls'))
      await change(first('.tile-user-select select'),'U-007')
    }
    assert.equal(all('.permission-row select').length,MODULES.length)
    assert.ok(all('.permission-row select').every(el=>el.disabled && el.value==='view'))
    assert.ok(all('.permission-row input').every(el=>el.disabled && el.checked))
  }
})

test('central PO form validates missing branches, saves selected branches and keeps one order line on the distributor sheet',async()=>{
  const { default: FieldWork }=await server.ssrLoadModule('/src/FieldWork.jsx')
  const { OperationsProvider, useOperations }=await server.ssrLoadModule('/src/Operations.jsx')
  const { prepareRecords }=await server.ssrLoadModule('/src/analytics.js')
  const { decisions }=await server.ssrLoadModule('/src/decisionEngine.js')
  const today=todayISO()
  const state=createDemoState(), user=state.users[0]
  const chain=state.operations.find(r=>r.kind==='chain')
  const [a]=chain.outletIds
  const distributorId=state.outlets.find(o=>o.id===a).distributorId
  state.orders=[{id:'QA-PO',date:today,distributorId,outletId:a,createdByEmail:user.email,status:'Pending',
    lines:[{productId:state.products[0].id,qty:2,rate:68}]}]
  const messages=[]
  let savedReport
  function Form() {
    const ops=useOperations()
    const report=decisions(prepareRecords(state),user,ops.entries,{from:today,to:today},{})
    savedReport=report
    return h(FieldWork,{state,ops,user,report,distributors:state.distributors,page:'channels',canEdit:true,canExport:true})
  }
  function Sandbox() {
    const [data,setState]=useState(state)
    return h(OperationsProvider,{state:data,setState,user,accessFor:normalAccess,notify:s=>messages.push(s)},h(Form))
  }
  await act(async()=>root.render(h(Sandbox)))
  await click(button('QA-PO'))
  await change(first('[role=dialog] select'),'Central PO')
  await change(all('[role=dialog] select')[1],chain.id)
  await change(first('[role=dialog] .field input'),'QA-REFERENCE')
  await click(button('Save source'))
  assert.match(messages.at(-1),/covered branches/)
  const boxes=all('[role=dialog] input[type=checkbox]')
  assert.equal(boxes.length,2)
  for(const box of boxes) await click(box)
  await click(button('Save source'))
  assert.equal(first('[role=dialog]'),null)
  assert.match(first('tbody').textContent,/Central POQA-REFERENCE2/)
  await change(first('.op-form select'),distributorId)
  assert.equal(first('.ia-table h3').textContent,'Order sheet')
  assert.equal(all('tbody')[0].rows.length,1)
  assert.match(first('tbody').textContent,/QA-REFERENCE/)
  assert.equal(savedReport.amount,136)
  assert.equal(savedReport.rows.filter(r=>r.central).length,2)
})
