import {randomBytes} from 'node:crypto'
import {existsSync, readFileSync} from 'node:fs'
import express from 'express'
import {createClient} from '@supabase/supabase-js'

const configFile = new URL('./preview-public.json', import.meta.url)
const cookieName = '__Host-k95-preview'
const cookieOptions = {httpOnly:true, secure:true, sameSite:'lax', path:'/'}
const minute = 60_000
const roles = new Set(['admin','nsm','asm','observer','viewer'])
const denied = 'Sign-in failed. Check your email and password or ask your K95 administrator to confirm your Sales access.'
const unavailable = 'K95 sign-in is temporarily unavailable. Please try again shortly.'

function settings(env) {
  const source = env.SUPABASE_URL || env.SUPABASE_PUBLISHABLE_KEY
    ? env : existsSync(configFile) ? JSON.parse(readFileSync(configFile,'utf8')) : {}
  const {SUPABASE_URL:url, SUPABASE_PUBLISHABLE_KEY:key} = source
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) || !/^sb_publishable_[\w-]+$/.test(key)) return null
  return {url, key}
}

function cookieId(req) {
  return req.headers.cookie?.match(/(?:^|;\s*)__Host-k95-preview=([a-f0-9]{64})(?:;|$)/)?.[1]
}

function checkOrigin(req,res,next) {
  if (req.method === 'GET') return next()
  let origin
  try { origin = new URL(req.get('origin')) } catch {}
  const local = ['localhost','127.0.0.1','[::1]'].includes(origin?.hostname)
  if (!origin || origin.host !== req.get('host') || (origin.protocol !== 'https:' && !local)
      || !req.is('application/json') || req.get('sec-fetch-site') === 'cross-site')
    return res.status(403).json({error:'Open Sales on its secure site and try again.'})
  next()
}

// Use the signed-in user's RLS policies. Never forward tokens, distributor lists
// or arbitrary account metadata to the preview.
async function profile(client,user) {
  if (!user?.email || !user.id || user.is_anonymous) return null
  const email = user.email.toLowerCase()
  const {data:row,error} = await client.from('access_manager')
    .select('user_email,full_name,role_name,tile_permissions')
    .ilike('user_email',email.replace(/[\\%_]/g,'\\$&')).maybeSingle()
  if (error) throw error
  if (row?.user_email?.toLowerCase() !== email) return null
  const permissions = row.tile_permissions || {}
  const until = permissions.account_control?.suspended_until
  if (until && !(Date.parse(until) <= Date.now())) return null
  const role = String(row.role_name || '').trim().toLowerCase()
  const overrides = Object.fromEntries(Object.entries(permissions)
    .filter(([id,p]) => /^[a-z_]+$/.test(id) && ['none','view','edit','write','manage','full'].includes(p?.access))
    .map(([id,p]) => [id,{access:p.access, export:p.export === true}]))
  return {id:user.id, name:row.full_name || email.split('@')[0], roleId:roles.has(role) ? role : 'viewer', overrides}
}

export function previewAuth({env=process.env, authFetch=fetch}={}) {
  const config = settings(env)
  const router = express.Router()
  const sessions = new Map()
  const attempts = new Map()
  // This store belongs to one preview process. Restarting it ends preview sessions.
  function session(req) {
    const sid = cookieId(req)
    const record = sessions.get(sid)
    if (record?.expires > Date.now()) return record
    sessions.delete(sid)
  }
  async function revoke(client) {
    // Scope this to the preview login, leaving the user's other devices alone.
    try { await client.auth.signOut({scope:'local'}) } catch {}
  }
  function clear(req,res) {
    sessions.delete(cookieId(req))
    res.clearCookie(cookieName,cookieOptions)
  }
  function limited(key,max) {
    const now = Date.now()
    const counter = attempts.get(key)
    if (counter?.expires > now) return ++counter.count > max
    if (attempts.size >= 5000) {
      for (const [key,r] of attempts) if (r.expires <= now) attempts.delete(key)
      if (attempts.size >= 5000) return true
    }
    attempts.set(key,{count:1,expires:now+minute})
    return false
  }
  router.use(checkOrigin,express.json({limit:'4kb'}))
  router.post('/login', async (req,res) => {
    if (!config) return res.status(503).json({error:'K95 sign-in has not been configured on this site.'})
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    const password = req.body?.password
    if (limited('ip:'+req.ip,100) || limited('email:'+email,8))
      return res.status(429).set('Retry-After','60').json({error:'Too many attempts. Wait one minute and try again.'})
    if (!/^[^\s@]+@[^\s@]+$/.test(email) || email.length > 254 || typeof password !== 'string' || !password)
      return res.status(400).json({error:'Enter your K95 email address and password.'})
    for (const [id,r] of sessions) if (r.expires <= Date.now()) sessions.delete(id)
    if (sessions.size >= 1000) return res.status(503).json({error:unavailable})
    const client = createClient(config.url,config.key,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},
      global:{fetch:(url,options={})=>authFetch(url,{
        ...options, redirect:'error', signal:AbortSignal.timeout(10000)
      })}
    })
    try {
      const {data,error} = await client.auth.signInWithPassword({email,password})
      if (error?.status === 429) return res.status(429).json({error:'Too many attempts. Please wait and try again.'})
      if (error && (!error.status || error.status >= 500)) throw error
      if (error || !data.session) return res.status(401).json({error:denied})
      const account = await profile(client,data.user)
      if (!account) {
        await revoke(client)
        return res.status(403).json({error:denied})
      }
      const previous = session(req)
      sessions.delete(cookieId(req))
      if (previous) void revoke(previous.client)
      const id = randomBytes(32).toString('hex')
      const remember = req.body.remember === true
      const lifetime = (remember ? 7 * 24 : 8) * 60 * minute
      sessions.set(id,{client,expires:Date.now()+lifetime})
      res.cookie(cookieName,id,remember ? {...cookieOptions,maxAge:lifetime} : cookieOptions)
      res.json({account})
    } catch {
      await revoke(client)
      res.status(503).json({error:unavailable})
    }
  })
  router.get('/session', async (req,res) => {
    const record = session(req)
    if (!record) return res.status(401).json({account:null})
    try {
      // Coalesce simultaneous tab refreshes and refresh short-lived access tokens on demand.
      record.pending ??= (async () => {
        const {data,error} = await record.client.auth.getUser()
        if (error && (!error.status || error.status >= 500)) throw error
        return error ? null : profile(record.client,data.user)
      })().finally(()=>{record.pending=null})
      const account = await record.pending
      if (!account || session(req) !== record) {
        clear(req,res)
        await revoke(record.client)
        return res.status(401).json({account:null})
      }
      res.json({account})
    } catch {
      res.status(503).json({error:unavailable})
    }
  })
  router.post('/logout', async (req,res) => {
    const record = session(req)
    clear(req,res)
    if (record) await revoke(record.client)
    res.status(204).end()
  })
  router.use((err,req,res,next) => res.status(400).json({error:'Invalid sign-in request.'}))
  return {router,hasSession:req=>!!session(req)}
}
