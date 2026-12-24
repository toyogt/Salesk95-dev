import test from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'
import { createSalesTransport } from '../src/salesTransport.js'

const project = 'https://example.supabase.co'
const publicKey = 'test-public-key'
const origin = 'http://localhost:5180'
const token = project + '/auth/v1/token?grant_type=password'
const localHealth = origin + '/sales/proxy.php?type=auth&path=health'
const healthy = () => Response.json({ name: 'GoTrue', version: 'v2.0' })
const offline = () => Response.json({code:'SALES_DNS'},{status:502})
const build = request => createSalesTransport({project, publicKey, origin, request})

test('a healthy local proxy shares one preflight across concurrent requests and preserves query filters', async () => {
  const calls=[]
  const t=build(async (url,options)=>{
    calls.push([url,options])
    return url===localHealth ? healthy() : Response.json([])
  })
  await Promise.all([
    t.fetchSales(project+'/rest/v1/orders?date=gte.2026-01-01&date=lte.2026-01-31',{method:'GET'}),
    t.fetchSales(project+'/auth/v1/user',{method:'GET',headers:{authorization:'Bearer example'}})
  ])
  assert.equal(calls.length,3)
  assert.equal(calls[0][0],localHealth)
  assert.deepEqual(calls[0][1].headers,{})
  assert.equal(calls[0][1].body,undefined)
  const orders=new URL(calls[1][0])
  assert.equal(orders.origin,origin)
  assert.equal(orders.searchParams.get('path'),'orders')
  assert.deepEqual(orders.searchParams.getAll('date'),['gte.2026-01-01','lte.2026-01-31'])
  assert.equal(calls[2][1].headers.authorization,'Bearer example')
})

test('local outage can use the same HTTPS project for Supabase sign-in and workspace reads, then recover', async () => {
  let restored=false
  const calls=[]
  const t=build(async (url,options)=>{
    calls.push([url,options])
    if (url===localHealth) return restored ? healthy() : offline()
    if (url===project+'/auth/v1/health') return healthy()
    if (url===token) return Response.json({
      access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,token_type:'bearer',
      user:{id:'qa',email:'user@example.test'}
    })
    return Response.json([])
  })
  const client=createClient(project,publicKey,{global:{fetch:t.fetchSales},auth:{
    persistSession:false,autoRefreshToken:false,detectSessionInUrl:false
  }})
  const login=await client.auth.signInWithPassword({email:'user@example.test',password:'fixture'})
  assert.equal(login.error,null)
  assert.equal(login.data.session.user.id,'qa')
  assert.deepEqual(calls.map(([url])=>url),[localHealth,project+'/auth/v1/health',token])
  assert.deepEqual(calls[1][1].headers,{apikey:publicKey})
  assert.equal(calls[1][1].body,undefined)
  assert.equal(calls[2][1].method,'POST')
  assert.equal(calls[2][1].redirect,'error')
  const {error}=await client.from('access_manager').select('user_email')
  assert.equal(error,null)
  assert.ok(calls[3][0].startsWith(project+'/rest/v1/access_manager?'))
  assert.equal(new Headers(calls[3][1].headers).get('authorization'),'Bearer test-token')
  restored=true
  assert.equal(await t.checkConnection(true),'proxy')
  assert.equal(calls.at(-1)[0],localHealth)
})

test('two unavailable routes return a DNS diagnosis without submitting credentials and Retry probes again',async()=>{
  let restored=false
  const calls=[]
  const t=build(async (url,options)=>{
    calls.push([url,options])
    if (url===localHealth) return restored ? healthy() : offline()
    throw new TypeError('Failed to fetch')
  })
  await assert.rejects(t.fetchSales(token,{method:'POST',body:'fixture'}),/DNS/)
  assert.ok(calls.every(([,opts])=>opts.method==='GET' && !opts.body))
  restored=true
  assert.equal(await t.checkConnection(true),'proxy')
  assert.equal(calls.length,3)
})

test('a rejected or interrupted sign-in never replays the password through another route',async()=>{
  for(const status of [400,401,403,429,502,0]){
    let posts=0
    const t=build(async (url,options)=>{
      if (url===localHealth) return healthy()
      assert.equal(new URL(url).origin,origin)
      assert.equal(options.method,'POST')
      posts++
      if (!status) throw new TypeError('lost response')
      return Response.json({message:'test rejection'},{status})
    })
    const result=t.fetchSales(token,{method:'POST',body:'fixture'})
    if (status) assert.equal((await result).status,status)
    else await assert.rejects(result,/lost response/)
    assert.equal(posts,1)
  }
})

test('proxy access refusals and unexpected origins fail closed',async()=>{
  let probes=0
  const t=build(async url=>{
    assert.equal(url,localHealth)
    probes++
    return Response.json({error:'Forbidden'},{status:403})
  })
  await assert.rejects(t.checkConnection(),/connection check failed/)
  await assert.rejects(t.fetchSales('https://other.example/auth/v1/token'),/Unexpected/)
  assert.equal(probes,1)
})

test('hosted Sales still uses the original PHP route with no local checks or direct fallbacks',async()=>{
  const calls=[]
  const t=createSalesTransport({project,publicKey,origin:'https://sales.example',request:async url=>{
    calls.push(url)
    return offline()
  }})
  await t.fetchSales(token,{method:'POST'})
  assert.deepEqual(calls,['https://sales.example/sales/proxy.php?type=auth&path=token&grant_type=password'])
})
