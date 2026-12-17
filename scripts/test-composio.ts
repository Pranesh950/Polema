/**
 * Proves the Composio MCP client against a local mock server.
 *
 * Checked here:
 * 1. no key fails clearly and makes no network request;
 * 2. initialize, session headers, SSE parsing and tools/list work;
 * 3. tools/call sends the tool name and arguments, then parseComposioConnectResult
 *    reads initiated, active and failed connection states.
 *
 *   npm run test:composio
 */

import assert from 'node:assert/strict'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  ComposioMcpClient,
  ComposioNotConfiguredError,
  parseComposioConnectResult,
  type McpCallResult,
} from '../lib/composio-mcp.ts'

type Rpc = {
  jsonrpc?: string
  id?: number
  method?: string
  params?: Record<string, unknown>
}

async function readBody(request: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(Buffer.from(chunk))
  return Buffer.concat(chunks).toString('utf8')
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

function sse(res: ServerResponse, body: unknown) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-store',
    'mcp-session-id': 'mock-session-1',
  })
  // Pretty JSON keeps line breaks between tokens, so it can legally span
  // several SSE data lines and exercise the multi-line SSE parser.
  const lines = JSON.stringify(body, null, 2).split('\n')
  res.write('event: message\n')
  for (const line of lines) res.write(`data: ${line}\n`)
  res.end('\n')
}

async function main() {
  // 1. Without a key the client refuses before it touches the network.
  {
    let called = false
    const client = new ComposioMcpClient({
      apiKey: '',
      endpoint: 'http://127.0.0.1:1/mcp',
      fetchImpl: (async () => {
        called = true
        throw new Error('network should not be called')
      }) as typeof fetch,
    })
    assert.equal(client.configured, false)
    await assert.rejects(
      () => client.listTools(),
      (error: unknown) => error instanceof ComposioNotConfiguredError,
      'a missing key gives a clear not-connected error',
    )
    assert.equal(called, false, 'no network request is made without a key')
    console.log('ok 1: no key is honest and makes no request')
  }

  const seen: Array<{
    method?: string
    apiKey: string | string[] | undefined
    session: string | string[] | undefined
    protocol: string | string[] | undefined
    params?: Record<string, unknown>
  }> = []

  const server = createServer(async (request, response) => {
    const raw = await readBody(request)
    const rpc = JSON.parse(raw) as Rpc
    seen.push({
      method: rpc.method,
      apiKey: request.headers['x-consumer-api-key'],
      session: request.headers['mcp-session-id'],
      protocol: request.headers['mcp-protocol-version'],
      params: rpc.params,
    })

    if (rpc.method === 'initialize') {
      sse(response, {
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          protocolVersion: '2025-06-18',
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: 'mock-composio', version: '1.0.0' },
        },
      })
      return
    }

    if (rpc.method === 'notifications/initialized') {
      response.writeHead(202)
      response.end()
      return
    }

    if (rpc.method === 'tools/list') {
      if (request.headers['mcp-session-id'] !== 'mock-session-1') {
        json(response, 400, { error: 'missing session' })
        return
      }
      json(response, 200, {
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          tools: [
            {
              name: 'COMPOSIO_SEARCH_TOOLS',
              description: 'Search app tools.',
              inputSchema: { type: 'object', properties: {} },
            },
            {
              name: 'COMPOSIO_MANAGE_CONNECTIONS',
              description: 'Check or start an app connection.',
              inputSchema: { type: 'object', properties: {} },
            },
          ],
        },
      })
      return
    }

    if (rpc.method === 'tools/call') {
      const args = (rpc.params?.arguments as Record<string, unknown> | undefined) ?? {}
      const toolkit = String((args.toolkits as string[] | undefined)?.[0] ?? 'gmail')
      const mode = String(args.mode ?? '')
      const status = mode || toolkit
      const result =
        status === 'active'
          ? {
              toolkit,
              status: 'active',
              redirect_url: null,
            }
          : status === 'failed'
            ? {
                toolkit,
                status: 'failed',
                error_message: 'Sign-in failed.',
              }
            : {
                toolkit,
                status: 'initiated',
                redirect_url: 'https://connect.composio.dev/link/ln_mock',
              }
      json(response, 200, {
        jsonrpc: '2.0',
        id: rpc.id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                successful: true,
                data: { message: 'Connection result.', results: { [toolkit]: result } },
              }),
            },
          ],
          isError: false,
        },
      })
      return
    }

    json(response, 404, { error: 'unknown method' })
  })

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = (server.address() as AddressInfo).port
  const endpoint = `http://127.0.0.1:${port}/mcp`

  try {
    // 2. Initialize, headers, session id, SSE reply and tools/list.
    const client = new ComposioMcpClient({ apiKey: 'test-consumer-key', endpoint, timeoutMs: 5_000 })
    const tools = await client.listTools()

    assert.deepEqual(
      tools.map((tool) => tool.name),
      ['COMPOSIO_SEARCH_TOOLS', 'COMPOSIO_MANAGE_CONNECTIONS'],
    )
    assert.equal(tools[1].description, 'Check or start an app connection.')

    const initialize = seen.find((item) => item.method === 'initialize')
    assert.ok(initialize, 'initialize was sent')
    assert.equal(initialize.apiKey, 'test-consumer-key', 'key is sent in x-consumer-api-key')
    assert.equal(initialize.session, undefined, 'no session on initialize')

    const initialized = seen.find((item) => item.method === 'notifications/initialized')
    assert.ok(initialized, 'initialized notification was sent')
    assert.equal(initialized.session, 'mock-session-1', 'session id is reused')
    assert.equal(initialized.protocol, '2025-06-18', 'protocol version is reused')

    const listed = seen.find((item) => item.method === 'tools/list')
    assert.ok(listed, 'tools/list was sent')
    assert.equal(listed.session, 'mock-session-1', 'tools/list uses the session')
    assert.equal(listed.apiKey, 'test-consumer-key', 'tools/list uses the consumer key')
    console.log('ok 2: initialize, session, SSE parse and tools/list work')

    // 3. tools/call plus connection result parsing for initiated, active and failed.
    const called = await client.callTool('COMPOSIO_MANAGE_CONNECTIONS', {
      toolkits: ['gmail'],
      mode: 'initiated',
    })
    const call = seen.find((item) => item.method === 'tools/call')
    assert.ok(call, 'tools/call was sent')
    assert.deepEqual(call.params, {
      name: 'COMPOSIO_MANAGE_CONNECTIONS',
      arguments: { toolkits: ['gmail'], mode: 'initiated' },
    })

    const initiated = parseComposioConnectResult(called, 'gmail')
    assert.equal(initiated.length, 1)
    assert.equal(initiated[0].toolkit, 'gmail')
    assert.equal(initiated[0].status, 'initiated')
    assert.equal(initiated[0].redirectUrl, 'https://connect.composio.dev/link/ln_mock')

    const activeRaw: McpCallResult = {
      structuredContent: {
        successful: true,
        data: { results: { slack: { toolkit: 'slack', status: 'active', redirect_url: null } } },
      },
    }
    const active = parseComposioConnectResult(activeRaw, 'slack')
    assert.equal(active[0].status, 'active')
    assert.equal(active[0].redirectUrl, null)

    const failedRaw: McpCallResult = {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            successful: true,
            data: {
              results: {
                github: { toolkit: 'github', status: 'failed', error_message: 'Sign-in failed.' },
              },
            },
          }),
        },
      ],
    }
    const failed = parseComposioConnectResult(failedRaw, 'github')
    assert.equal(failed[0].status, 'failed')
    assert.equal(failed[0].errorMessage, 'Sign-in failed.')

    // An unsafe (non-https) link is never returned as a sign-in URL.
    const unsafe = parseComposioConnectResult(
      {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              data: {
                results: {
                  gmail: {
                    toolkit: 'gmail',
                    status: 'initiated',
                    redirect_url: 'javascript:alert(1)',
                  },
                },
              },
            }),
          },
        ],
      },
      'gmail',
    )
    assert.equal(unsafe[0].redirectUrl, null, 'non-https sign-in links are dropped')
    console.log('ok 3: tools/call and connection result parsing work')
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }

  console.log('PASS: 3 checks')
}

main().catch((error) => {
  console.error('FAIL:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
