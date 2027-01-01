import { useEffect, useState } from 'react'
import AuthScreen from './AuthScreen.jsx'

async function request(action, body) {
  const response = await fetch('/sales2.0/auth/' + action, {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(25000),
    ...(body && {headers:{'Content-Type':'application/json'}, body:JSON.stringify(body)}),
  })
  if (response.status === 204) return {}
  const result = await response.json()
  if (!response.ok && !(action === 'session' && response.status === 401))
    return {error:result.error || 'Please try signing in again.'}
  return result
}

const networkError = 'Unable to reach K95 sign-in. Check your connection and try again.'

export default function PreviewGate({children}) {
  const [account,setAccount] = useState(null)
  const [checking,setChecking] = useState(true)
  const [signingOut,setSigningOut] = useState(false)
  const [retrySignOut,setRetrySignOut] = useState(false)
  const [error,setError] = useState('')
  const accountId = account?.id

  useEffect(() => {
    let active = true
    request('session').catch(() => ({error:networkError})).then(result => {
      if (!active) return
      setAccount(result.account || null)
      setError(result.error || '')
      setChecking(false)
    })
    return () => { active = false }
  }, [])

  useEffect(() => {
    if (!accountId || signingOut) return
    let active = true
    let pending = false
    async function verify() {
      if (document.hidden || pending) return
      pending = true
      const result = await request('session').catch(() => ({error:networkError}))
      pending = false
      if (!active) return
      if (result.account?.id === accountId) setAccount(result.account)
      else {
        setAccount(null)
        setError(result.error || 'Your session has ended. Sign in again to continue.')
      }
    }
    function clear() {
      if (!active) return
      active = false
      setAccount(null)
      setError('')
    }
    const channel = 'BroadcastChannel' in window ? new BroadcastChannel('k95-preview') : null
    if (channel) channel.onmessage = clear
    const timer = window.setInterval(verify, 5 * 60_000)
    document.addEventListener('visibilitychange',verify)
    window.addEventListener('pageshow',verify)
    window.addEventListener('focus',verify)
    return () => {
      active = false
      channel?.close()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange',verify)
      window.removeEventListener('pageshow',verify)
      window.removeEventListener('focus',verify)
    }
  }, [accountId,signingOut])

  async function signIn(email,password,remember) {
    setError('')
    const result = await request('login',{email,password,remember}).catch(() => ({error:networkError}))
    if (!result.account) return {ok:false,message:result.error || networkError}
    setRetrySignOut(false)
    setAccount(result.account)
    return {ok:true}
  }

  async function signOut() {
    setSigningOut(true)
    const result = await request('logout',{}).catch(() => ({error:networkError}))
    if ('BroadcastChannel' in window) {
      const channel = new BroadcastChannel('k95-preview')
      channel.postMessage('logout')
      channel.close()
    }
    setRetrySignOut(!!result.error)
    setError(result.error ? 'Sign-out could not be confirmed. Reconnect and retry sign-out before leaving this device.' : '')
    setAccount(null)
    setSigningOut(false)
  }

  if (checking || signingOut) return <AuthScreen key="checking" mode="loading" />
  if (!account) return <AuthScreen key="preview" mode="preview" error={error} onSignIn={signIn} onSignOut={retrySignOut ? signOut : null} />
  return children(account,signOut)
}
