'use client'

import { useRouter } from 'next/navigation'
import { useState, type FormEvent } from 'react'

export type AuthMode = 'login' | 'signup'

export function AuthForm({ mode, onSwitch }: { mode: AuthMode; onSwitch: (mode: AuthMode) => void }) {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [company, setCompany] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const isSignup = mode === 'signup'

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)

    try {
      const response = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          isSignup
            ? { type: 'signup', email, password, company }
            : { type: 'login', email, password },
        ),
      })
      const result = (await response.json()) as { ok?: boolean; error?: string }

      if (!response.ok || !result.ok) {
        setError(result.error ?? 'That did not work. Try again.')
        setBusy(false)
        return
      }

      const next = new URLSearchParams(window.location.search).get('next')
      router.replace(next && next.startsWith('/office') ? next : '/office')
      router.refresh()
    } catch {
      setError('The office is unreachable right now. Try again in a moment.')
      setBusy(false)
    }
  }

  return (
    <form className="auth__card panel" onSubmit={submit}>
      <p className="eyebrow">{isSignup ? 'New account' : 'Welcome back'}</p>
      <h1>{isSignup ? 'Create your account' : 'Log in'}</h1>
      <p className="muted">
        {isSignup ? 'Four quick picks and your CMO starts.' : 'Back to your office and your threads.'}
      </p>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {isSignup && (
        <label className="field">
          <span>Company</span>
          <input
            name="company"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            placeholder="Acme"
            autoComplete="organization"
            autoFocus
            maxLength={60}
            required
          />
        </label>
      )}

      <label className="field">
        <span>Email</span>
        <input
          name="email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="you@company.com"
          autoComplete="email"
          inputMode="email"
          autoFocus={!isSignup}
          required
        />
      </label>

      <label className="field">
        <span>Password</span>
        <input
          name="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder={isSignup ? 'At least 8 characters' : 'Your password'}
          autoComplete={isSignup ? 'new-password' : 'current-password'}
          minLength={8}
          required
        />
        {isSignup && <small className="field__hint">8 characters or more.</small>}
      </label>

      <button className="home__button auth__submit" type="submit" disabled={busy} aria-busy={busy}>
        {busy ? 'Opening…' : isSignup ? 'Create account' : 'Log in'}
      </button>

      <p className="auth__foot">
        {isSignup ? (
          <>
            Already have an office?{' '}
            <button className="auth__switch" type="button" onClick={() => onSwitch('login')}>
              Log in
            </button>
          </>
        ) : (
          <>
            No office yet?{' '}
            <button className="auth__switch" type="button" onClick={() => onSwitch('signup')}>
              Sign up free
            </button>
          </>
        )}
      </p>
    </form>
  )
}
