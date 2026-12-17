'use client'

import { useCallback, useEffect, useState } from 'react'
import type {
  ComposioConnectResult,
  ComposioStatus,
} from '@/lib/composio-types'

const TOOLKIT_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/

const BADGE: Record<ComposioStatus['state'], string> = {
  needs_key: 'Needs API key',
  ready: 'Server connected',
  auth_failed: 'Key rejected',
  error: 'Error',
}

function looksLikeStatus(value: unknown): value is ComposioStatus {
  return Boolean(value) && typeof value === 'object' && 'state' in (value as Record<string, unknown>)
}

export function ComposioConnections() {
  const [status, setStatus] = useState<ComposioStatus | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [toolkit, setToolkit] = useState('')
  const [busy, setBusy] = useState(false)
  const [connectResult, setConnectResult] = useState<ComposioConnectResult | null>(null)
  const [connectedApps, setConnectedApps] = useState<string[]>([])
  const [actionError, setActionError] = useState('')

  const loadStatus = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const response = await fetch('/api/composio', { cache: 'no-store' })
      const data: unknown = await response.json()
      if (looksLikeStatus(data)) {
        setStatus(data)
      } else {
        const message =
          data && typeof data === 'object' && 'error' in data
            ? String((data as { error?: unknown }).error ?? '')
            : ''
        setStatus(null)
        setLoadError(message || 'Could not check Composio. Refresh the page or try again.')
      }
    } catch {
      setStatus(null)
      setLoadError('Could not check Composio. Refresh the page or try again.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadStatus()
  }, [loadStatus])

  async function sendAction(action: 'connect' | 'check') {
    if (busy) return
    const slug = (action === 'check' && connectResult ? connectResult.toolkit : toolkit)
      .trim()
      .toLowerCase()
    if (!TOOLKIT_RE.test(slug)) {
      setActionError('Enter a valid app name, for example gmail, slack or github.')
      return
    }

    setBusy(true)
    setActionError('')
    try {
      const response = await fetch('/api/composio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, toolkit: slug }),
      })
      const data: unknown = await response.json()
      if (!data || typeof data !== 'object' || !('status' in data)) {
        const message =
          data && typeof data === 'object' && 'message' in data
            ? String((data as { message?: unknown }).message ?? '')
            : ''
        setActionError(message || 'Composio could not start the connection. Try again.')
        return
      }
      const result = data as ComposioConnectResult
      setConnectResult(result)
      if (!response.ok) {
        setActionError(result.message || 'Composio could not start the connection. Try again.')
        return
      }
      if (result.status === 'active') {
        setToolkit(result.toolkit)
        setConnectedApps((previous) =>
          previous.includes(result.toolkit) ? previous : [...previous, result.toolkit],
        )
      } else if (result.status === 'failed') {
        setActionError(result.message || 'Composio could not start the connection.')
      } else if (result.status === 'initiated' && !result.redirectUrl) {
        setActionError('Composio did not return a secure sign-in link. Try again.')
      }
    } catch {
      setActionError('Could not reach the Composio route. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const toolNames = status?.tools.slice(0, 6).map((tool) => tool.name) ?? []
  const moreTools = (status?.toolCount ?? 0) - toolNames.length

  return (
    <section aria-label="Composio Connect">
      <p className="hq__label">Composio Connect</p>

      {loading && <p className="hq__muted">Checking Composio…</p>}

      {!loading && loadError && <p className="hq__muted">{loadError}</p>}

      {!loading && status && (
        <>
          <div className="hq__channel hq__channel--stack">
            <div className="hq__channel-row">
              <div className="hq__card-text">
                <b>Composio MCP server</b>
                <small>{status.endpoint}</small>
              </div>
              <span className={status.state === 'ready' ? 'hq__tool hq__tool--on' : 'hq__tool'}>
                {BADGE[status.state]}
              </span>
            </div>
          </div>

          <p className="hq__muted">{status.message}</p>

          {status.state === 'needs_key' && (
            <>
              <p className="hq__muted">
                On Vercel, add <b>COMPOSIO_API_KEY</b> in the project environment variables, then
                reload this screen. Do not put the key in this app or in chat.
              </p>
              <p className="hq__muted">{status.oauthNote}</p>
            </>
          )}

          {status.state === 'ready' && (
            <>
              <p className="hq__muted">
                Tools available: {status.toolCount}
                {toolNames.length > 0
                  ? ` (${toolNames.join(', ')}${moreTools > 0 ? `, +${moreTools} more` : ''})`
                  : ''}
              </p>

              <p className="hq__muted">
                {connectedApps.length > 0
                  ? `Apps confirmed connected in this session: ${connectedApps.join(', ')}.`
                  : 'Apps: none are connected through Polema yet.'}
              </p>

              <div className="hq__channel-row">
                <div className="hq__card-text">
                  <label className="hq__label" htmlFor="composio-toolkit">
                    App to connect
                  </label>
                  <input
                    id="composio-toolkit"
                    className="hq__rename"
                    value={toolkit}
                    onChange={(event) => setToolkit(event.target.value)}
                    placeholder="gmail, slack, github"
                    maxLength={40}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                  />
                </div>
                <button
                  className="hq__mini"
                  type="button"
                  onClick={() => void sendAction(connectResult?.status === 'initiated' ? 'check' : 'connect')}
                  disabled={busy}
                >
                  {busy
                    ? 'Working…'
                    : connectResult?.status === 'initiated'
                      ? 'Check connection'
                      : 'Start connect'}
                </button>
              </div>

              <p className="hq__muted">
                Use a Composio app name, such as gmail, slack or github. Polema asks Composio for a
                hosted sign-in link. Opening the link does not mean the app is connected. Come back
                and check the connection after you sign in.
              </p>

              {connectResult?.status === 'initiated' && connectResult.redirectUrl && (
                <div className="hq__channel-row">
                  <div className="hq__card-text">
                    <b>Finish sign-in for {connectResult.toolkit}</b>
                    <small>{connectResult.message}</small>
                  </div>
                  <a
                    className="hq__mini hq__composio-link"
                    href={connectResult.redirectUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open sign-in
                  </a>
                </div>
              )}

              {connectResult?.status === 'active' && (
                <p className="hq__muted">
                  {connectResult.toolkit} is connected. {status.oauthNote}
                </p>
              )}

              <p className="hq__muted">{status.oauthNote}</p>
            </>
          )}

          {status.state !== 'needs_key' && status.state !== 'ready' && (
            <p className="hq__muted">{status.oauthNote}</p>
          )}

          {actionError && <p className="hq__muted">{actionError}</p>}
        </>
      )}
    </section>
  )
}
