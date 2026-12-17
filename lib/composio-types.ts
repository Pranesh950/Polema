/** Shared shapes for the Composio Connect screen and API. */

export type ComposioServerState = 'needs_key' | 'ready' | 'auth_failed' | 'error'

export type ComposioToolSummary = {
  name: string
  title: string | null
  description: string | null
}

export type ComposioStatus = {
  ok: boolean
  state: ComposioServerState
  configured: boolean
  serverConnected: boolean
  appsConnected: boolean
  tools: ComposioToolSummary[]
  toolCount: number
  endpoint: string
  message: string
  oauthNote: string
  needs: string[]
  error?: string
}

export type ComposioConnectState = 'active' | 'initiated' | 'failed' | 'unknown'

export type ComposioConnectResult = {
  ok: boolean
  action: 'connect' | 'check'
  toolkit: string
  status: ComposioConnectState
  redirectUrl: string | null
  message: string
  error?: string
}
