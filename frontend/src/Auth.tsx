import { useState, type FormEvent } from 'react'
import { supabase } from './supabase'

type Mode = 'signin' | 'signup' | 'forgot' | 'reset'
const titles: Record<Mode, string> = { signin: 'Welcome back', signup: 'Start your story', forgot: 'Reset your password', reset: 'Choose a new password' }

export default function Auth({ initial = 'signin' }: { initial?: Mode }) {
  const [mode, setMode] = useState<Mode>(initial)
  const [message, setMessage] = useState('')
  const [messageType, setMessageType] = useState<'success' | 'error'>('success')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '')
    const password = String(form.get('password') ?? '')
    setBusy(true)
    try {
      const result = mode === 'signin' ? await supabase.auth.signInWithPassword({ email, password })
        : mode === 'signup' ? await supabase.auth.signUp({ email, password })
        : mode === 'forgot' ? await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/reset` })
        : await supabase.auth.updateUser({ password })
      const done: Record<Mode, string> = { signin: '', signup: 'You’re on your way. Check your email to verify your account.', forgot: 'If that email has an account, a reset link is on its way.', reset: 'Your password has been updated.' }
      setMessage(result.error ? result.error.message : done[mode])
      setMessageType(result.error ? 'error' : 'success')
    } catch (error) {
      setMessage((error as Error).message || 'Something went wrong. Please try again.')
      setMessageType('error')
    } finally {
      setBusy(false)
    }
  }

  const changeMode = (next: Mode) => { setMode(next); setMessage('') }
  return (
    <main className="auth-screen">
      <section className="auth-art-panel">
        <a href="/" className="brand-lockup auth-brand"><span className="brand-mark">n</span><span><strong>ninaivora</strong><small>make room for your life</small></span></a>
        <div className="auth-art-copy"><span className="eyebrow">A LIFE, WELL NOTICED</span><h1>Keep close<br />to what <em>matters.</em></h1><p>A quiet place for your thoughts, the things you’re growing, and the moments you want to keep.</p></div>
        <div className="auth-landscape" aria-hidden="true"><span className="auth-sun" /><span className="auth-hill auth-hill-one" /><span className="auth-hill auth-hill-two" /><span className="auth-plant plant-a">✳</span><span className="auth-plant plant-b">✳</span></div>
        <p className="auth-art-footer">YOUR STORY, AT YOUR OWN PACE</p>
      </section>
      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <span className="eyebrow">{mode === 'signup' ? 'A GOOD PLACE TO BEGIN' : mode === 'signin' ? 'YOUR SPACE IS HERE' : 'ACCOUNT HELP'}</span>
          <h2>{titles[mode]}</h2>
          <p className="auth-subtitle">{mode === 'signin' ? 'Sign in to pick up where you left off.' : mode === 'signup' ? 'Make a little space for the life you’re living.' : mode === 'forgot' ? 'Enter your email and we’ll send a reset link.' : 'Set a new password for your account.'}</p>
          <form onSubmit={submit} className="auth-form">
            {mode !== 'reset' && <label className="form-label">Email address<input className="form-control" name="email" type="email" placeholder="you@example.com" autoComplete="email" required /></label>}
            {mode !== 'forgot' && <label className="form-label">Password<input className="form-control" name="password" type="password" placeholder={mode === 'reset' ? 'At least 8 characters' : 'Enter your password'} minLength={8} autoComplete={mode === 'signup' || mode === 'reset' ? 'new-password' : 'current-password'} required /></label>}
            {mode === 'signin' && <button type="button" className="forgot-link" onClick={() => changeMode('forgot')}>Forgot password?</button>}
            <button className="button button-primary auth-submit" disabled={busy}>{busy ? 'One moment…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create your account' : mode === 'forgot' ? 'Send reset link' : 'Update password'}<span aria-hidden="true">↗</span></button>
            {message && <p className={`auth-message ${messageType === 'error' ? 'auth-message-error' : ''}`} role="status">{message}</p>}
          </form>
          {mode !== 'reset' && <div className="auth-switch">{mode === 'signin' ? <>New to Ninaivora? <button onClick={() => changeMode('signup')}>Create an account</button></> : mode === 'signup' ? <>Already have a Ninaivora account? <button onClick={() => changeMode('signin')}>Sign in</button></> : <>Remembered it? <button onClick={() => changeMode('signin')}>Back to sign in</button></>}</div>}
          {mode === 'reset' && <button className="auth-back" onClick={() => changeMode('signin')}>← Back to sign in</button>}
          <p className="auth-privacy">A personal space, just for you.</p>
        </div>
      </section>
    </main>
  )
}
