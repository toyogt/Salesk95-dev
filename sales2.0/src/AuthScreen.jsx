import { useState } from 'react'
import Icon from './Icons.jsx'
import { Button, Field } from './ui.jsx'

export default function AuthScreen({ mode = 'login', error, onSignIn, onSignUp, onForgot, onResetPassword, onSandbox, onRetry, onSignOut }) {
  const [screen, setScreen] = useState(mode === 'recover' ? 'recover' : 'signin')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const preview = mode === 'preview'
  const [rememberMe, setRememberMe] = useState(!preview)
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  function switchScreen(next) {
    setScreen(next)
    setMessage(null)
  }

  async function retry() {
    if (busy) return
    setMessage(null)
    setBusy(true)
    try {
      const result = await onRetry()
      if (result?.message) setMessage({ tone: result.ok ? 'success' : 'error', text: result.message })
    } catch (failure) {
      setMessage({ tone: 'error', text: failure.message || 'Cannot reach K95 Sales. Check your network and try again.' })
    } finally {
      setBusy(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage(null)
    try {
      let result
      if (screen === 'signup') {
        if (!name.trim()) return setMessage({ tone: 'error', text: 'Enter your full name.' })
        if (password.length < 6) return setMessage({ tone: 'error', text: 'Password must be at least 6 characters.' })
        result = await onSignUp?.(name.trim(), email.trim(), password)
      } else if (screen === 'forgot') {
        result = await onForgot?.(email.trim())
      } else if (screen === 'recover') {
        if (password.length < 6) return setMessage({ tone: 'error', text: 'Password must be at least 6 characters.' })
        if (password !== confirmation) return setMessage({ tone: 'error', text: 'The password confirmation does not match.' })
        result = await onResetPassword?.(password)
      } else {
        result = await onSignIn?.(email.trim(), password, rememberMe)
      }
      if (result?.message) setMessage({ tone: result.ok ? 'success' : 'error', text: result.message })
      if (result?.ok && screen === 'signup' && !result.session) {
        setEmail(email.trim())
        setPassword('')
        setScreen('signin')
      }
      if (result?.ok && screen === 'forgot') setPassword('')
    } catch (submitError) {
      setMessage({ tone: 'error', text: submitError.message || 'Unable to complete this request.' })
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'loading') return <main className="auth-screen"><section className="auth-card"><div className="auth-brand"><span className="brand-mark">K<span>95</span></span><span><b>K95 FOODS</b><small>SALES PLATFORM</small></span></div><div className="auth-loading" role="status"><span className="auth-spinner" /> Checking your Sales session…</div></section></main>

  const title = screen === 'signup' ? 'Create your K95 account' : screen === 'forgot' ? 'Reset your password' : screen === 'recover' ? 'Set a new password' : 'Sign in to Sales 2.0'
  const subtitle = preview ? 'Use your existing K95 email and password.' : screen === 'signup' ? 'Create an account to continue with K95 Sales.' : screen === 'forgot' ? 'We’ll email a reset link if an account exists.' : screen === 'recover' ? 'Choose a new password for your K95 account.' : 'Use your existing K95 account to load live sales data.'

  return <main className="auth-screen">
    <section className={preview ? 'auth-card preview-login' : 'auth-card'}>
      <div className="auth-brand"><span className="brand-mark">K<span>95</span></span><span><b>K95 FOODS</b><small>SALES PLATFORM</small></span></div>
      <div className="auth-heading"><span className="auth-icon"><Icon name="shield" size={20} /></span><div><span className="eyebrow">SALES 2.0</span><h1>{title}</h1><p>{subtitle}</p></div></div>
      {(message || (screen === 'signin' && error)) && <div className={`auth-error ${message?.tone === 'success' ? 'auth-success' : ''}`} role={message?.tone === 'success' ? 'status' : 'alert'}><Icon name={message?.tone === 'success' ? 'check' : 'warning'} size={16} /><span>{message?.text || error}</span></div>}
      <form className="auth-form" onSubmit={submit}>
        {screen === 'signup' && <Field label="Full name"><input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Your name" /></Field>}
        {(screen !== 'recover') && <Field label="Email address"><input type="email" required autoComplete={screen === 'signup' ? 'email' : 'username'} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" /></Field>}
        {(screen === 'signin' || screen === 'signup' || screen === 'recover') && <Field label={screen === 'recover' ? 'New password' : 'Password'}><span className="auth-password-control"><input type={showPassword ? 'text' : 'password'} required autoComplete={screen === 'signin' ? 'current-password' : 'new-password'} minLength={screen === 'signin' ? undefined : 6} value={password} onChange={(event) => setPassword(event.target.value)} /><button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? 'Hide' : 'Show'}</button></span></Field>}
        {screen === 'recover' && <Field label="Confirm new password"><input type="password" required autoComplete="new-password" minLength="6" value={confirmation} onChange={(event) => setConfirmation(event.target.value)} /></Field>}
        {screen === 'signin' && <label className="auth-remember"><input type="checkbox" checked={rememberMe} onChange={(event) => setRememberMe(event.target.checked)} />Remember me on this device</label>}
        <Button type="submit" variant="primary" icon={screen === 'signin' ? 'arrow' : screen === 'forgot' ? 'mail' : 'check'} disabled={busy}>{busy ? 'Working…' : screen === 'signin' ? 'Sign in with K95 account' : screen === 'signup' ? 'Create account' : screen === 'forgot' ? 'Send reset link' : 'Save new password'}</Button>
      </form>
      <div className="auth-boundary"><Icon name="shield" size={17} /><span>{preview ? <><b>Sample data only</b>Changes in this preview stay in this tab and disappear on refresh or sign-out.</> : 'Live records use the existing database rules and permissions. Changes made here appear in the current Sales site.'}</span></div>
      {!preview && <div className="auth-secondary">
        {screen === 'signin' && <><button onClick={() => switchScreen('signup')}>Create account</button><button onClick={() => switchScreen('forgot')}>Forgot password?</button></>}
        {screen === 'signup' && <button onClick={() => switchScreen('signin')}>Already have an account? Sign in</button>}
        {screen === 'forgot' && <button onClick={() => switchScreen('signin')}>Back to sign in</button>}
        {screen === 'recover' && <span className="auth-secondary-note">Open this screen from the password reset email.</span>}
      </div>}
      {screen === 'signin' && (onSandbox || onRetry || onSignOut) && <div className="auth-secondary auth-utility-links">{onSandbox && <button onClick={onSandbox}>Open isolated demo workspace</button>}{onRetry && <button onClick={retry} disabled={busy}>Retry connection</button>}{onSignOut && <button onClick={onSignOut} disabled={busy}>Sign out of saved session</button>}</div>}
    </section>
  </main>
}
