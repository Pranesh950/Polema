/**
 * A small server-side MCP client for HTTP streamable servers.
 *
 * It talks to Composio Connect at https://connect.composio.dev/mcp. The
 * consumer API key is read on the server from COMPOSIO_CONSUMER_API_KEY or
 * COMPOSIO_API_KEY and is sent in the x-consumer-api-key header. It is never
 * returned to the browser.
 *
 * The client handles both JSON replies and SSE replies, keeps the session id
 * the server returns, lists tools with pagination and calls tools with
 * JSON-RPC. It uses no third-party MCP package.
 */

export const COMPOSIO_MCP_URL = 'https://connect.composio.dev/mcp'
export const COMPOSIO_PROTOCOL_VERSION = '2025-06-18'

const CLIENT_INFO = { name: 'polema', version: '1.0.0' }
const DEFAULT_TIMEOUT_MS = 25_000

export type ComposioConfig = {
  endpoint: string
  apiKey: string | null
  configured: boolean
}

export type McpTool = {
  name: string
  title: string | null
  description: string
  inputSchema: unknown
}

export type McpCallResult = {
  content?: unknown
  structuredContent?: unknown
  isError?: boolean
  [key: string]: unknown
}

export type ComposioToolkitStatus = 'active' | 'initiated' | 'failed' | 'unknown'

export type ComposioConnectionResult = {
  toolkit: string
  status: ComposioToolkitStatus
  redirectUrl: string | null
  errorMessage: string | null
}

type JsonRpcResponse = {
  jsonrpc?: string
  id?: string | number | null
  result?: unknown
  error?: { code?: number; message?: string; data?: unknown }
}

export class ComposioNotConfiguredError extends Error {
  constructor() {
    super('Composio is not connected yet. Set COMPOSIO_API_KEY on the server.')
    this.name = 'ComposioNotConfiguredError'
  }
}

export class ComposioMcpError extends Error {
  status?: number

  constructor(message: string, status?: number) {
    super(message)
    this.name = 'ComposioMcpError'
    this.status = status
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

/** Read the key from the environment, accepting either common name. */
export function composioConfig(env: NodeJS.ProcessEnv = process.env): ComposioConfig {
  const key =
    (env.COMPOSIO_CONSUMER_API_KEY ?? '').trim() ||
    (env.COMPOSIO_API_KEY ?? '').trim() ||
    (env.COMPOSIO_CONSUMER_KEY ?? '').trim() ||
    null
  return { endpoint: COMPOSIO_MCP_URL, apiKey: key, configured: Boolean(key) }
}

export type ComposioClientOptions = {
  apiKey?: string | null
  endpoint?: string
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

/** Parse one SSE block. Only JSON data lines matter for JSON-RPC. */
function parseSseBlock(block: string): JsonRpcResponse[] {
  const dataLines: string[] = []
  for (const rawLine of block.split('\n')) {
    const line = rawLine.trimEnd()
    if (line.startsWith('data:')) {
      dataLines.push(line.slice(5).replace(/^ /, ''))
    }
  }
  if (dataLines.length === 0) return []
  const data = dataLines.join('\n').trim()
  if (!data || data === '[DONE]') return []
  try {
    const parsed: unknown = JSON.parse(data)
    if (Array.isArray(parsed)) return parsed.filter(isRecord) as JsonRpcResponse[]
    return isRecord(parsed) ? [parsed as JsonRpcResponse] : []
  } catch {
    // Comments and keep-alive events are allowed to be non-JSON.
    return []
  }
}

function matchingMessage(messages: JsonRpcResponse[], id: number): JsonRpcResponse | null {
  for (const message of messages) {
    if (message && typeof message === 'object' && message.id === id) return message
  }
  return null
}

/** Read an SSE response until the JSON-RPC reply with our id arrives. */
async function readSseReply(response: Response, id: number): Promise<JsonRpcResponse> {
  if (!response.body) throw new ComposioMcpError('Composio returned an empty stream.')
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  const takeMessages = (): JsonRpcResponse | null => {
    let boundary = buffer.indexOf('\n\n')
    while (boundary !== -1) {
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const found = matchingMessage(parseSseBlock(block), id)
      if (found) return found
      boundary = buffer.indexOf('\n\n')
    }
    return null
  }

  try {
    while (true) {
      const { value, done } = await reader.read()
      if (value) buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      const found = takeMessages()
      if (found) {
        await reader.cancel().catch(() => {})
        return found
      }
      if (done) break
    }
    buffer += decoder.decode()
    if (buffer.trim()) {
      const found = matchingMessage(parseSseBlock(buffer), id)
      if (found) return found
    }
    throw new ComposioMcpError('Composio closed the stream before it answered.')
  } finally {
    try {
      reader.releaseLock()
    } catch {
      // The reader may already be closed or cancelled.
    }
  }
}

function safeErrorSnippet(text: string): string {
  const trimmed = text.trim()
  if (!trimmed) return ''
  try {
    const parsed: unknown = JSON.parse(trimmed)
    if (isRecord(parsed)) {
      const nested = isRecord(parsed.error) ? parsed.error : parsed
      if (typeof nested.message === 'string') return nested.message.slice(0, 240)
      if (typeof parsed.error === 'string') return parsed.error.slice(0, 240)
      if (typeof parsed.message === 'string') return parsed.message.slice(0, 240)
    }
  } catch {
    // Fall through to a short plain-text snippet.
  }
  return trimmed.replace(/\s+/g, ' ').slice(0, 180)
}

function httpFailure(status: number, body: string): ComposioMcpError {
  if (status === 401 || status === 403) {
    return new ComposioMcpError(
      'Composio did not accept the API key. Check COMPOSIO_API_KEY on the server and try again.',
      status,
    )
  }
  if (status === 404) {
    return new ComposioMcpError('The Composio MCP endpoint was not found.', status)
  }
  const detail = safeErrorSnippet(body)
  return new ComposioMcpError(
    detail ? `Composio answered with status ${status}: ${detail}` : `Composio answered with status ${status}.`,
    status,
  )
}

function parseJson(text: string): unknown {
  const trimmed = text.trim()
  try {
    return JSON.parse(trimmed)
  } catch {
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}

/** Pull the tool result payload from structuredContent or text content. */
function resultCandidates(result: McpCallResult): unknown[] {
  const candidates: unknown[] = []
  if (result.structuredContent !== undefined) candidates.push(result.structuredContent)
  const content = Array.isArray(result.content) ? result.content : []
  for (const part of content) {
    if (!isRecord(part)) continue
    if (typeof part.text === 'string') {
      const parsed = parseJson(part.text)
      if (parsed !== null) candidates.push(parsed)
    }
    if (isRecord(part.json)) candidates.push(part.json)
  }
  candidates.push(result)
  return candidates
}

function resultsMap(candidate: unknown): Record<string, unknown> | null {
  if (!isRecord(candidate)) return null
  if (isRecord(candidate.data) && isRecord(candidate.data.results)) return candidate.data.results
  if (isRecord(candidate.results)) return candidate.results
  return null
}

export function toolResultText(result: McpCallResult): string {
  const content = Array.isArray(result.content) ? result.content : []
  return content
    .filter(isRecord)
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim()
}

/** Turn a COMPOSIO_MANAGE_CONNECTIONS reply into one record per toolkit. */
export function parseComposioConnectResult(
  result: McpCallResult,
  toolkitHint?: string,
): ComposioConnectionResult[] {
  const found: ComposioConnectionResult[] = []

  for (const candidate of resultCandidates(result)) {
    const map = resultsMap(candidate)
    if (!map) continue
    for (const [slug, raw] of Object.entries(map)) {
      if (!isRecord(raw)) continue
      const toolkit =
        typeof raw.toolkit === 'string' && raw.toolkit.trim() ? raw.toolkit.trim() : slug
      const rawStatus = typeof raw.status === 'string' ? raw.status.toLowerCase() : ''
      const status: ComposioToolkitStatus =
        rawStatus === 'active' || rawStatus === 'initiated' || rawStatus === 'failed'
          ? rawStatus
          : 'unknown'
      const rawUrl =
        typeof raw.redirect_url === 'string'
          ? raw.redirect_url
          : typeof raw.redirectUrl === 'string'
            ? raw.redirectUrl
            : ''
      const redirectUrl = /^https:\/\//i.test(rawUrl.trim()) ? rawUrl.trim() : null
      const rawError =
        typeof raw.error_message === 'string'
          ? raw.error_message
          : typeof raw.errorMessage === 'string'
            ? raw.errorMessage
            : null
      found.push({ toolkit, status, redirectUrl, errorMessage: rawError })
    }
    if (found.length > 0) break
  }

  if (found.length === 0 && result.isError) {
    const text = toolResultText(result)
    found.push({
      toolkit: toolkitHint ?? '',
      status: 'failed',
      redirectUrl: null,
      errorMessage: text ? text.slice(0, 240) : 'Composio could not complete the tool call.',
    })
  }

  return found
}

export class ComposioMcpClient {
  private apiKey: string | null
  private endpoint: string
  private timeoutMs: number
  private fetchImpl: typeof fetch
  private sessionId: string | null = null
  private protocolVersion: string | null = null
  private nextId = 1
  private initialized: Promise<void> | null = null

  constructor(options: ComposioClientOptions = {}) {
    if (options.apiKey !== undefined) {
      this.apiKey = options.apiKey?.trim() || null
    } else {
      this.apiKey = composioConfig().apiKey
    }
    this.endpoint = options.endpoint ?? COMPOSIO_MCP_URL
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
    this.fetchImpl = options.fetchImpl ?? fetch
  }

  get configured(): boolean {
    return Boolean(this.apiKey)
  }

  private requireKey(): string {
    if (!this.apiKey) throw new ComposioNotConfiguredError()
    return this.apiKey
  }

  private async send(
    payload: Record<string, unknown>,
    expectId: number | null,
  ): Promise<JsonRpcResponse | null> {
    const apiKey = this.requireKey()
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      'x-consumer-api-key': apiKey,
    }
    if (this.sessionId) headers['MCP-Session-Id'] = this.sessionId
    if (this.protocolVersion) headers['MCP-Protocol-Version'] = this.protocolVersion

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.timeoutMs)
    try {
      let response: Response
      try {
        response = await this.fetchImpl(this.endpoint, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: controller.signal,
          cache: 'no-store',
        })
      } catch (error) {
        if (controller.signal.aborted) {
          throw new ComposioMcpError('Composio did not answer in time. Try again.')
        }
        if (error instanceof ComposioMcpError) throw error
        throw new ComposioMcpError('Cannot reach Composio. Check the network and try again.')
      }

      if (!response.ok) {
        const body = await response.text().catch(() => '')
        throw httpFailure(response.status, body)
      }

      const returnedSession = response.headers.get('mcp-session-id')?.trim()
      if (returnedSession) this.sessionId = returnedSession

      if (expectId === null) {
        // Notifications normally answer 202 with no body.
        await response.text().catch(() => '')
        return null
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
      if (contentType.includes('text/event-stream')) {
        return await readSseReply(response, expectId)
      }

      const text = await response.text()
      if (!text.trim()) throw new ComposioMcpError('Composio returned an empty reply.')

      let parsed: unknown = parseJson(text)
      if (parsed === null && /^(event:|data:)/m.test(text)) {
        let found: JsonRpcResponse | null = null
        for (const block of text.replace(/\r\n/g, '\n').split(/\n\n+/)) {
          found = matchingMessage(parseSseBlock(block), expectId)
          if (found) break
        }
        if (found) return found
      }

      if (Array.isArray(parsed)) {
        const match = matchingMessage(parsed.filter(isRecord) as JsonRpcResponse[], expectId)
        if (match) return match
      }
      if (!isRecord(parsed)) {
        throw new ComposioMcpError('Composio returned a reply that was not valid JSON.')
      }
      return parsed as JsonRpcResponse
    } catch (error) {
      if (controller.signal.aborted && !(error instanceof ComposioMcpError)) {
        throw new ComposioMcpError('Composio did not answer in time. Try again.')
      }
      throw error
    } finally {
      clearTimeout(timer)
    }
  }

  private unwrap(message: JsonRpcResponse | null): unknown {
    if (!message) throw new ComposioMcpError('Composio returned no answer.')
    if (message.error) {
      const text =
        typeof message.error.message === 'string' && message.error.message.trim()
          ? message.error.message.trim().slice(0, 300)
          : 'Composio returned an error.'
      throw new ComposioMcpError(`Composio error: ${text}`)
    }
    return message.result
  }

  private async request(method: string, params?: unknown): Promise<unknown> {
    const id = this.nextId++
    const payload: Record<string, unknown> = { jsonrpc: '2.0', id, method }
    if (params !== undefined) payload.params = params
    return this.unwrap(await this.send(payload, id))
  }

  private async initialize(): Promise<void> {
    this.requireKey()
    const id = this.nextId++
    const reply = await this.send(
      {
        jsonrpc: '2.0',
        id,
        method: 'initialize',
        params: {
          protocolVersion: COMPOSIO_PROTOCOL_VERSION,
          capabilities: {},
          clientInfo: CLIENT_INFO,
        },
      },
      id,
    )
    const result = this.unwrap(reply)
    this.protocolVersion =
      isRecord(result) && typeof result.protocolVersion === 'string' && result.protocolVersion.trim()
        ? result.protocolVersion.trim()
        : COMPOSIO_PROTOCOL_VERSION
    await this.send({ jsonrpc: '2.0', method: 'notifications/initialized' }, null)
  }

  private ensureInitialized(): Promise<void> {
    if (!this.initialized) {
      this.initialized = this.initialize().catch((error) => {
        this.initialized = null
        throw error
      })
    }
    return this.initialized
  }

  async listTools(): Promise<McpTool[]> {
    await this.ensureInitialized()
    const tools: McpTool[] = []
    let cursor: string | undefined

    for (let page = 0; page < 10; page++) {
      const result = await this.request('tools/list', cursor ? { cursor } : {})
      if (!isRecord(result)) break
      const rawTools = Array.isArray(result.tools) ? result.tools : []
      for (const raw of rawTools) {
        if (!isRecord(raw) || typeof raw.name !== 'string' || !raw.name.trim()) continue
        const title =
          typeof raw.title === 'string'
            ? raw.title
            : isRecord(raw.annotations) && typeof raw.annotations.title === 'string'
              ? raw.annotations.title
              : null
        tools.push({
          name: raw.name.trim(),
          title,
          description: typeof raw.description === 'string' ? raw.description : '',
          inputSchema: raw.inputSchema ?? null,
        })
      }
      const nextCursor = typeof result.nextCursor === 'string' ? result.nextCursor.trim() : ''
      if (!nextCursor || nextCursor === cursor) break
      cursor = nextCursor
    }

    return tools
  }

  async callTool(
    name: string,
    args: Record<string, unknown> = {},
  ): Promise<McpCallResult> {
    await this.ensureInitialized()
    if (!name.trim()) throw new ComposioMcpError('A tool name is required.')
    const result = await this.request('tools/call', { name: name.trim(), arguments: args })
    if (isRecord(result)) return result as McpCallResult
    return {
      content: [
        {
          type: 'text',
          text: result === undefined ? '' : typeof result === 'string' ? result : JSON.stringify(result),
        },
      ],
    }
  }
}
