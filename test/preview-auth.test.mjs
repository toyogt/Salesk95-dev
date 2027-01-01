import assert from 'node:assert/strict'
import {test} from 'node:test'
import {once} from 'node:events'
import {readdirSync,readFileSync} from 'node:fs'
import {createSite} from '../hosting.mjs'
import {mockAuth,settings} from './preview-fixture.mjs'

async function start(t,overrides={}) {
  const mock = mockAuth()
  const previous = process.env
  process.env = {...previous,SALES_CONNECTED:'no',...settings,...overrides}
  t.after(()=>{process.env=previous})
  const site = await createSite({authFetch:mock.fetch})
  const server = site.app.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async () => {
    server.close()
    server.closeAllConnections()
    await once(server,'close')
    site.close()
    assert.deepEqual(mock.unexpected,[])
  })
  const origin = 'http://127.0.0.1:'+server.address().port
  const request = (path,cookie='') => fetch(origin+path,{headers:{cookie}})
  const post = (action,body,headers={})=>fetch(origin+'/sales2.0/auth/'+action,{
    method:'POST',headers:{origin,'Content-Type':'application/json',...headers},body:JSON.stringify(body)
  })
  const login = (fields={},headers)=>post('login',{email:'Preview@Example.test',password:'sample-password',...fields},headers)
  const getSession = cookie=>request('/sales2.0/auth/session',cookie)
  return {mock,request,login,post,getSession}
}

const cookieFrom = response => response.headers.get('set-cookie')?.split(';')[0]
test('signed-in browser gets sample dashboard assets, no Supabase credentials or business endpoints',async t=>{
  const {mock,request,login,post,getSession} = await start(t)
  const dir=new URL('../sales2.0/dist/assets/',import.meta.url)
  const scripts=readdirSync(dir).filter(file=>file.endsWith('.js'))
  const sample=scripts.filter(file=>readFileSync(new URL(file,dir),'utf8').includes('Olive Market'))
  assert.ok(sample.length,'locate the chunk containing the sample dataset regardless of its generated name')
  const screens=scripts.filter(file=>/^(App|AnalyticsPage|FieldWork)-/.test(file))
  assert.equal(screens.length,3)
  const assets=[...new Set([...screens,...sample])].map(file=>'/sales2.0/assets/'+file)
  for (const path of assets) assert.equal((await request(path)).status,401)
  assert.equal((await getSession()).status,401)
  assert.deepEqual(mock.calls,[])
  const loginResponse = await login()
  assert.equal(loginResponse.status,200)
  const sessionCookie = loginResponse.headers.get('set-cookie')
  assert.match(sessionCookie,/^__Host-k95-preview=[a-f0-9]{64}; Path=\/; HttpOnly; Secure; SameSite=Lax$/)
  const cookie = cookieFrom(loginResponse)
  const account = {id:'sample-user-id',name:'K95 Tester',roleId:'admin',overrides:{sale_report:{access:'view',export:true}}}
  assert.deepEqual(await loginResponse.json(),{account})
  assert.deepEqual(await (await getSession(cookie)).json(),{account})
  assert.ok(mock.calls.includes('GET /auth/v1/user'))
  for (const path of assets) {
    const response=await request(path,cookie)
    assert.equal(response.status,200)
    assert.match(response.headers.get('cache-control'),/no-store/)
  }
  for (const path of ['/sales/proxy.php','/sales2.0/operations']) assert.equal((await request(path,cookie)).status,403)
  const logout = await post('logout',{},{cookie})
  assert.equal(logout.status,204)
  assert.match(logout.headers.get('set-cookie'),/1970/)
  assert.equal(mock.calls.at(-1),'POST /auth/v1/logout')
  assert.equal((await getSession(cookie)).status,401)
  assert.equal((await request(assets[0],cookie)).status,401)
})
test('invalid sign-in, missing profile, suspension and profile errors keep the dashboard locked',async t=>{
  const {mock,login}=await start(t)
  const failure=await login({password:'wrong'})
  assert.equal(failure.status,401)
  assert.equal(cookieFrom(failure),undefined)
  mock.profile.tile_permissions.account_control.suspended_until = new Date(Date.now()+60000).toISOString()
  const suspended=await login()
  assert.equal(suspended.status,403)
  assert.equal(cookieFrom(suspended),undefined)
  assert.equal(mock.calls.at(-1),'POST /auth/v1/logout')
  mock.profile=null
  assert.equal((await login()).status,403)
  mock.unavailable=true
  const unavailable=await login()
  assert.equal(unavailable.status,503)
  assert.equal(cookieFrom(unavailable),undefined)
  assert.doesNotMatch(await unavailable.text(),/Profile service down/)
})
test('remembered sessions recheck role, suspension and token validity',async t=>{
  const {mock,login,getSession}=await start(t)
  const remembered=await login({remember:true})
  assert.match(remembered.headers.get('set-cookie'),/Max-Age=604800/)
  const cookie=cookieFrom(remembered)
  mock.profile.role_name='Observer'
  assert.equal((await (await getSession(cookie)).json()).account.roleId,'observer')
  mock.profile=null
  assert.equal((await getSession(cookie)).status,401)
  mock.profile={user_email:'preview@example.test',role_name:'ASM'}
  assert.equal((await getSession(cookie)).status,401)
  const fresh=cookieFrom(await login())
  mock.expired=true
  assert.equal((await getSession(fresh)).status,401)
})
test('rejects requests from other origins and throttles repeated sign-in attempts',async t=>{
  const {login,mock}=await start(t)
  assert.equal((await login({},{origin:'https://another.example.test'})).status,403)
  assert.equal((await login({},{'Content-Type':'text/plain'})).status,403)
  assert.deepEqual(mock.calls,[])
  for (let i=0;i<8;i++) assert.equal((await login({password:'wrong'})).status,401)
  assert.equal((await login()).status,429)
})
test('invalid public settings cannot fall back to an elevated key or a guest session',async t=>{
  const {login,mock}=await start(t,{SUPABASE_PUBLISHABLE_KEY:'sb_secret_invalid'})
  assert.equal((await login()).status,503)
  assert.deepEqual(mock.calls,[])
})
