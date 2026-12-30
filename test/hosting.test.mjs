import assert from 'node:assert/strict'
import {test} from 'node:test'
import {once} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSite,publicSettings} from '../hosting.mjs'

const settings = {SUPABASE_URL:'https://staging.example.org',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_demo'}
test('only explicitly enabled public settings reach the client', () => {
  assert.deepEqual(publicSettings(settings), {})
  const active = {...settings,SALES_CONNECTED:'yes',SUPABASE_SECRET_KEY:'ignore-me'}
  assert.deepEqual(publicSettings(active), {url: settings.SUPABASE_URL, key:settings.SUPABASE_PUBLISHABLE_KEY})
  for (const key of ['sb_secret_test','', 'a.'+Buffer.from('{"role":"service_role"}').toString('base64url')+'.b']) {
    assert.throws(()=>publicSettings({...active, SUPABASE_PUBLISHABLE_KEY:key}))
  }
})
async function start(t,env={}) {
  const previous=process.env
  process.env = {...previous,SALES_CONNECTED:'no',SALES_ENABLE_DELIVERY:'no',...env}
  t.after(()=>{process.env=previous})
  const site=await createSite()
  const server=site.app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await once(server,'close')
    site.close()
  })
  return (path,options={})=>fetch('http://127.0.0.1:'+server.address().port+path,options)
}
test('preview serves compiled files only, with no Sales backend',async t=>{
  const request=await start(t,settings)
  assert.deepEqual(await (await request('/healthz')).json(),{status:'ok',mode:'preview'})
  const root=await request('/',{redirect:'manual'})
  assert.equal(root.headers.get('location'),'/sales2.0/')
  const home=await request('/')
  const html=await home.text()
  assert.match(html,/K95 Sales 2.0/)
  assert.match(html,/src="\/sales2\.0\/config\.js"/)
  for(const [,url] of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
    assert.ok(url.startsWith('/sales2.0/'))
    const response=await request(url)
    assert.equal(response.status,200)
    assert.ok(!response.headers.get('content-type').includes('text/html'))
  }
  assert.equal(await (await request('/sales2.0/config.js')).text(),'globalThis.K95_SALES_CONFIG = {};')
  for (const path of ['/sales/proxy.php?type=auth&path=health','/sales2.0/operations'])
    assert.equal((await request(path,{method:'POST'})).status,403)
  for(const path of ['/server/.env','/sales2.0/.env','/sales2.0/src/App.jsx','/package.json','/outputs/K95_Dec2026/K95%20Sales%20Review.xlsx','/sales/index.html'])
    assert.equal((await request(path)).status,404)
})
test('connected host handles operations without exposing local demo queries',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'sales-host-test-'))
  const request=await start(t,{...settings,SALES_CONNECTED:'yes',SALES_DATA_DIR:dir})
  t.after(()=>rmSync(dir,{force:true,recursive:true}))
  assert.equal((await (await request('/healthz')).json()).mode,'connected')
  const r=await request('/sales2.0/operations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'demoQuery'})})
  assert.match((await r.json()).error,/Sign in/)
  assert.equal((await request('/sales/proxy.php?type=unknown')).status,405)
})
