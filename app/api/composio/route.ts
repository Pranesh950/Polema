import { NextResponse } from 'next/server'
import { currentUser } from '@/lib/auth'
import {
  COMPOSIO_MCP_URL,
  ComposioMcpClient,
  ComposioMcpError,
  ComposioNotConfiguredError,
  composioConfig,
  parseComposioConnectResult,
  toolResultText,
} from '@/lib/composio-mcp'
import type {
  ComposioConnectResult,
  ComposioServerState,
  ComposioStatus,
  ComposioToolSummary,
} from '@/lib/composio-types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const NO_KEY_MESSAGE =
  'Composio is not connected yet. Add COMPOSIO_API_KEY (or COMPOSIO_CONSUMER_API_KEY) on the server to connect the Composio MCP server.'
const OAUTH_NOTE =
  'Browser sign-in is not set up for this app yet. It needs a Composio OAuth client and a callback URL, and this project has neither.'
const TOOLKIT_RE = /^[a-z0-9][a-z0-9_-]{1,39}$/

function needsKey(): ComposioStatus {
  return {
    ok: true,
    state: 'needs_key',
    configured: false,
    serverConnected: false,
    appsConnected: false,
    tools: [],
    toolCount: 0,
    endpoint: COMPOSIO_MCP_URL,
    message: NO_KEY_MESSAGE,
    oauthNote: OAUTH_NOTE,
    needs: ['COMPOSIO_API_KEY'],
  }
}

function failure(error: unknown, action?: 'connect' | 'check', toolkit?: string) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : 'Composio could not be reached. Try again.'
  const authFailed =
    error instanceof ComposioMcpError && (error.status === 401 || error.status === 403)

  if (action) {
    const result: ComposioConnectResult = {
      ok: false,
      action,
      toolkit: toolkit ?? '',
      status: 'failed',
      redirectUrl: null,
      message,
      error: message,
    }
    return NextResponse.json(result, { status: 502 })
  }

  const state: ComposioServerState = authFailed ? 'auth_failed' : 'error'
  const status: ComposioStatus = {
    ok: false,
    state,
    configured: true,
    serverConnected: false,
    appsConnected: false,
    tools: [],
    toolCount: 0,
    endpoint: COMPOSIO_MCP_URL,
    message,
    oauthNote: OAUTH_NOTE,
    needs: authFailed ? ['COMPOSIO_API_KEY'] : [],
    error: message,
  }
  return NextResponse.json(status, { status: 502 })
}

export async function GET() {
  const user = await currentUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Sign in to view connections.' }, { status: 401 })
  }

  const config = composioConfig()
  if (!config.configured) return NextResponse.json(needsKey())

  const client = new ComposioMcpClient()
  try {
    const tools = await client.listTools()
    const summaries: ComposioToolSummary[] = tools.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description ? tool.description.slice(0, 240) : null,
    }))
    const status: ComposioStatus = {
      ok: true,
      state: 'ready',
      configured: true,
      serverConnected: true,
      appsConnected: false,
      tools: summaries,
      toolCount: summaries.length,
      endpoint: config.endpoint,
      message: `Composio MCP server is connected. ${summaries.length} tools are available. No app accounts are confirmed connected yet.`,
      oauthNote: OAUTH_NOTE,
      needs: [],
    }
    return NextResponse.json(status)
  } catch (error) {
    if (error instanceof ComposioNotConfiguredError) return NextResponse.json(needsKey())
    return failure(error)
  }
}

export async function POST(request: Request) {
  const user = await currentUser()
  if (!user) {
    return NextResponse.json({ ok: false, error: 'Sign in to connect apps.' }, { status: 401 })
  }

  let payload: unknown
  try {
    payload = await request.json()
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid request.' }, { status: 400 })
  }

  const body = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {}
  const action: 'connect' | 'check' = body.action === 'check' ? 'check' : 'connect'
  const toolkit = String(body.toolkit ?? '').trim().toLowerCase()

  if (!TOOLKIT_RE.test(toolkit)) {
    return NextResponse.json(
      {
        ok: false,
        action,
        toolkit,
        status: 'failed',
        redirectUrl: null,
        message: 'Enter a valid app name, for example gmail, slack or github.',
        error: 'Enter a valid app name, for example gmail, slack or github.',
      } satisfies ComposioConnectResult,
      { status: 400 },
    )
  }

  const config = composioConfig()
  if (!config.configured) {
    return NextResponse.json(
      {
        ok: false,
        action,
        toolkit,
        status: 'failed',
        redirectUrl: null,
        message: NO_KEY_MESSAGE,
        error: NO_KEY_MESSAGE,
      } satisfies ComposioConnectResult,
      { status: 503 },
    )
  }

  const client = new ComposioMcpClient()
  try {
    const toolResult = await client.callTool('COMPOSIO_MANAGE_CONNECTIONS', {
      toolkits: [toolkit],
    })
    const connections = parseComposioConnectResult(toolResult, toolkit)
    const found =
      connections.find((item) => item.toolkit.toLowerCase() === toolkit) ?? connections[0]

    if (!found) {
      const text = toolResultText(toolResult)
      const message = text
        ? `Composio did not return a connection result: ${text.slice(0, 240)}`
        : 'Composio did not return a connection result.'
      const missing: ComposioConnectResult = {
        ok: false,
        action,
        toolkit,
        status: 'failed',
        redirectUrl: null,
        message,
        error: message,
      }
      return NextResponse.json(missing)
    }

    let message: string
    let ok = true
    if (found.status === 'active') {
      message = `${found.toolkit} is connected through Composio.`
    } else if (found.status === 'initiated') {
      if (!found.redirectUrl) {
        ok = false
        message = `Composio started a connection for ${found.toolkit} but did not return a secure sign-in link. Try again.`
      } else {
        message =
          action === 'check'
            ? `${found.toolkit} is not connected yet. Finish sign-in on the Composio page, then check again.`
            : `Open the Composio sign-in page to connect ${found.toolkit}. Then come back and check the connection.`
      }
    } else if (found.status === 'failed') {
      ok = false
      message = found.errorMessage
        ? `Composio could not connect ${found.toolkit}: ${found.errorMessage}`
        : `Composio could not connect ${found.toolkit}.`
    } else {
      ok = false
      message = `Composio returned an unknown connection status for ${found.toolkit}.`
    }

    const result: ComposioConnectResult = {
      ok,
      action,
      toolkit: found.toolkit,
      status: found.status,
      redirectUrl: found.status === 'initiated' ? found.redirectUrl : null,
      message,
      ...(ok ? {} : { error: message }),
    }
    return NextResponse.json(result)
  } catch (error) {
    if (error instanceof ComposioNotConfiguredError) {
      return NextResponse.json(
        {
          ok: false,
          action,
          toolkit,
          status: 'failed',
          redirectUrl: null,
          message: NO_KEY_MESSAGE,
          error: NO_KEY_MESSAGE,
        } satisfies ComposioConnectResult,
        { status: 503 },
      )
    }
    return failure(error, action, toolkit)
  }
}
