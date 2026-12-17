import OpenAI from 'openai'
import { Agent, run, setDefaultOpenAIClient, setOpenAIAPI, setTracingDisabled, tool, type Tool } from '@openai/agents'
import { z } from 'zod'
import { profileLines, type OfficeProfile } from './profile'
import { ROLE_MAP } from './roles'
import { runWebTool, webTools } from './web'
import { brandPrompt, type BrandProfile } from './brand'
import { channelLabel, type CreatedDraft, type DraftToolkit } from './drafts'
import { cadenceWords, parseTime, zonedWords, type CreatedJob, type JobRecord, type JobToolkit } from './jobs'
import { selectSkillsForTask, skillPrompt } from './skills'
import { NO_EM_DASH_RULE, NO_EMOJI_RULE, stripEmDashes, stripEmojis } from './style'
import { suggestedRole } from './knowledge'

type Person = {
  id: string
  role: string
  name: string
}

type HistoryMessage = {
  author: string
  body: string
}

export type AiProgressEvent = { key: string; label: string; agentId?: string }
export type AiProgress = (event: AiProgressEvent) => void

export type Delegation = {
  agentId: string
  agentName: string
  role: string
  title: string
  body: string
}

export type AiReply = {
  body: string
  delegation: Delegation | null
  createdJobs?: CreatedJob[]
  createdDrafts?: CreatedDraft[]
}

const MAX_REPLY_CHARS = 12_000
const MAX_HISTORY_CHARS = 1_200

/** A reply that asks the user to do the handoff instead of the CMO. */
export const HANDOFF_ASK_RE =
  /\b(point me to|tell me who|which specialist|hand (him|her|them|this|it|that)|handing (him|her|them|this|it|that)|pass (this|it|that) to|brief (him|her|them)|say the word and i will hand|i'?ll hand|i will hand)\b/i

/** OpenRouter's free auto-router: it picks a free model per request. */
const DEFAULT_OPENROUTER_MODEL = 'openrouter/free'

type AiConfig = {
  label: string
  apiKey: string
  baseURL?: string
  model?: string
  headers?: Record<string, string>
}

export type AiAttemptFailure = { provider: string; message: string }

export type AiProbeResult = {
  ok: boolean
  provider: string | null
  model: string | null
  ms: number | null
  sample: string | null
  error: string | null
  tried: AiAttemptFailure[]
}

let configs: AiConfig[] | null = null
let active: AiConfig | null = null
let activeMode: 'responses' | 'chat_completions' | null = null
let failures: AiAttemptFailure[] = []
let rejected: AiAttemptFailure[] = []

/** A usable key is one token: no spaces, no line breaks, no pasted prose. */
const KEY_RE = /^[A-Za-z0-9._:-]{20,}$/

/**
 * OpenRouter is the desk brain: it speaks the OpenAI API, so one key covers
 * every desk and the Agents SDK talks Chat Completions to it. A second key
 * (OPENROUTER_API_KEY_2) answers when the first refuses or runs dry, and a
 * plain OpenAI key still works when no OpenRouter key is set.
 */
function allConfigs(): AiConfig[] {
  if (configs) return configs

  const list: AiConfig[] = []
  const seen = new Set<string>()
  rejected = []
  const baseURL = process.env.OPENROUTER_BASE_URL?.trim() || 'https://openrouter.ai/api/v1'
  const model = process.env.OPENROUTER_MODEL?.trim() || DEFAULT_OPENROUTER_MODEL
  const headers = {
    'HTTP-Referer': process.env.NEXT_PUBLIC_SITE_URL?.trim() || 'https://polema.studio',
    'X-Title': 'Polema',
  }

  const openrouter = [process.env.OPENROUTER_API_KEY, process.env.OPENROUTER_API_KEY_2]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value))

  for (const [index, key] of openrouter.entries()) {
    if (seen.has(key)) continue
    seen.add(key)
    if (!KEY_RE.test(key)) {
      rejected.push({
        provider: `OpenRouter ${index + 1}`,
        message: 'not a single key value - check that variable for pasted text or a line break',
      })
      continue
    }
    list.push({ label: `OpenRouter ${index + 1}`, apiKey: key, baseURL, model, headers })
  }

  const openai = process.env.OPENAI_API_KEY?.trim()
  if (openai && !seen.has(openai) && KEY_RE.test(openai)) {
    list.push({
      label: 'OpenAI',
      apiKey: openai,
      baseURL: process.env.OPENAI_BASE_URL?.trim() || undefined,
      model: process.env.OPENAI_MODEL?.trim() || undefined,
    })
  }

  configs = list
  return list
}

export function aiEnabled(): boolean {
  return allConfigs().length > 0
}

/** What each key said on the last attempt, for diagnostics. */
export function aiFailures(): AiAttemptFailure[] {
  return failures
}

/** Point the Agents SDK at one key. */
function activate(config: AiConfig) {
  if (active === config) return
  setTracingDisabled(true)
  setDefaultOpenAIClient(
    new OpenAI({
      apiKey: config.apiKey,
      ...(config.baseURL ? { baseURL: config.baseURL } : {}),
      ...(config.headers ? { defaultHeaders: config.headers } : {}),
    }),
  )
  // OpenRouter and other compatible gateways expose Chat Completions only.
  const mode = config.baseURL ? 'chat_completions' : 'responses'
  if (activeMode !== mode) {
    setOpenAIAPI(mode)
    activeMode = mode
  }
  active = config
}

/** Provider errors can quote the request headers, so strip anything key-like. */
function redact(text: string): string {
  return text
    .replace(/sk-[A-Za-z0-9._-]+/g, 'sk-…')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer …')
    .replace(/[A-Za-z0-9_-]{40,}/g, '…')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 240)
}

export function describe(error: unknown): string {
  if (error instanceof Error) {
    const status = (error as { status?: number }).status
    return redact(`${status ? `${status} ` : ''}${error.message}`)
  }
  return 'unknown error'
}

/**
 * Try each configured key in order. The first real answer wins; a refusal, a
 * bad key or an empty completion moves on to the next one.
 */
async function attempt<T>(
  work: (signal: AbortSignal) => Promise<T | null>,
  budget: number,
): Promise<T | null> {
  failures = []
  // One budget for the whole turn, not one per key. A second key must not
  // double the wait when the first one stalls.
  const deadline = Date.now() + budget

  for (const config of allConfigs()) {
    const remaining = deadline - Date.now()
    if (remaining <= 0) break
    activate(config)
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), remaining)
    try {
      const result = await work(controller.signal)
      if (result) return result
      failures.push({ provider: config.label, message: 'empty response' })
    } catch (error) {
      const message = describe(error)
      failures.push({ provider: config.label, message })
      console.error(`AI attempt failed on ${config.label}: ${message}`)
    } finally {
      clearTimeout(timer)
    }
  }

  return null
}

function modelSettings() {
  const model = active?.model
  return model ? { model } : {}
}

export type AiToolsProbeResult = {
  ok: boolean
  called: boolean
  ms: number | null
  sample: string | null
  tried: AiAttemptFailure[]
}

/** Can the model this router picks actually call the CMO's delegation tool? */
export async function aiToolsProbe(): Promise<AiToolsProbeResult> {
  const started = Date.now()
  let called = false

  const value = await attempt(async (signal) => {
    const record = tool({
      name: 'record_ready',
      description: 'Call this once when you are ready. Nothing else will do.',
      parameters: z.object({ word: z.string().describe('The word you are ready with.') }),
      execute: async ({ word }) => {
        called = true
        return `recorded ${word}`
      },
    })

    const agent = new Agent({
      name: 'Tool check',
      instructions: 'You must call record_ready with the word ready, then answer with the word done.',
      tools: [record],
      ...modelSettings(),
    })

    const result = await run(agent, 'Call record_ready with the word ready.', { signal, maxTurns: 3 })
    return asText(result.finalOutput) || null
  }, 60_000)

  return {
    ok: Boolean(value),
    called,
    ms: value ? Date.now() - started : null,
    sample: value ? value.slice(0, 40) : null,
    tried: aiFailures(),
  }
}

export type AiSdkProbeResult = {
  ok: boolean
  ms: number | null
  sample: string | null
  tried: AiAttemptFailure[]
}

/** The same agent runtime the desks use, asked for one word. */
export async function aiSdkProbe(): Promise<AiSdkProbeResult> {
  const started = Date.now()
  const value = await attempt(async (signal) => {
    const agent = new Agent({
      name: 'Connection check',
      instructions: 'Answer with one word.',
      ...modelSettings(),
    })
    const result = await run(agent, 'Reply with one word: ready', { signal, maxTurns: 1 })
    return asText(result.finalOutput) || null
  }, 60_000)

  return {
    ok: Boolean(value),
    ms: value ? Date.now() - started : null,
    sample: value ? value.slice(0, 40) : null,
    tried: aiFailures(),
  }
}

/** A live round trip to the provider, for the connection check in settings. */
export async function aiProbe(): Promise<AiProbeResult> {
  const list = allConfigs()
  if (!list.length) {
    return { ok: false, provider: null, model: null, ms: null, sample: null, error: 'No AI key is set.', tried: [] }
  }

  const tried: AiAttemptFailure[] = [...rejected]
  for (const config of list) {
    const started = Date.now()
    try {
      const client = new OpenAI({
        apiKey: config.apiKey,
        ...(config.baseURL ? { baseURL: config.baseURL } : {}),
        ...(config.headers ? { defaultHeaders: config.headers } : {}),
      })
      const response = await client.chat.completions.create({
        model: config.model ?? DEFAULT_OPENROUTER_MODEL,
        max_tokens: 256,
        messages: [{ role: 'user', content: 'Reply with one word: ready' }],
      })
      const sample = (response.choices[0]?.message?.content ?? '').trim()
      if (sample) {
        return {
          ok: true,
          provider: config.label,
          model: config.model ?? DEFAULT_OPENROUTER_MODEL,
          ms: Date.now() - started,
          sample: sample.slice(0, 40),
          error: null,
          tried,
        }
      }
      tried.push({ provider: config.label, message: 'empty response' })
    } catch (error) {
      const message = describe(error)
      tried.push({ provider: config.label, message })
      console.error(`AI probe failed on ${config.label}: ${message}`)
    }
  }

  return {
    ok: false,
    provider: null,
    model: null,
    ms: null,
    sample: null,
    error: tried[tried.length - 1]?.message ?? 'No key answered.',
    tried,
  }
}

/** Run a web tool and turn a hard failure into words the model can use. */
async function safeWebTool(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    return await runWebTool(name, args)
  } catch (error) {
    const message = error instanceof Error ? error.message.split('\n')[0] : 'unknown error'
    return `The ${name} tool failed: ${message}`
  }
}

const browseAction = z.object({
  do: z.enum(['click', 'type', 'press', 'wait', 'goto']),
  selector: z.string().optional(),
  text: z.string().optional(),
  key: z.string().optional(),
  ms: z.number().optional(),
  url: z.string().optional(),
})

/** Native web tools: search, fetch and a real browser, when configured. */
function webToolset(report?: (key: string, label: string) => void): Tool[] {
  return webTools().map((spec) => {
    if (spec.name === 'web_search') {
      return tool({
        name: 'web_search',
        description: spec.description,
        parameters: z.object({ query: z.string(), limit: z.number().min(1).max(8).optional() }),
        execute: async ({ query, limit }) => {
          report?.('web-search', 'Searching the web')
          const result = await safeWebTool('web_search', { query, limit })
          report?.('web-search-done', 'Got the search results')
          return result
        },
      })
    }
    if (spec.name === 'fetch_page') {
      return tool({
        name: 'fetch_page',
        description: spec.description,
        parameters: z.object({ url: z.string() }),
        execute: async ({ url }) => {
          report?.('web-fetch', 'Opening the page')
          const result = await safeWebTool('fetch_page', { url })
          report?.('web-fetch-done', 'Read the page')
          return result
        },
      })
    }
    return tool({
      name: 'browse_page',
      description: spec.description,
      parameters: z.object({ url: z.string(), actions: z.array(browseAction).max(12).optional() }),
      execute: async ({ url, actions }) => {
        report?.('web-browse', 'Browsing the page')
        const result = await safeWebTool('browse_page', { url, actions })
        report?.('web-browse-done', 'Finished browsing')
        return result
      },
    })
  })
}

/** Find the job the owner named: an id, a title part, or a time such as "9am". */
function matchJob(jobs: JobRecord[], needle: string): JobRecord | null {
  const text = String(needle ?? '').trim().toLowerCase()
  if (!text) return null
  const byId = jobs.find((job) => job.id.toLowerCase() === text)
  if (byId) return byId
  const byTitle = jobs.filter((job) => job.title.toLowerCase() === text)
  if (byTitle.length === 1) return byTitle[0]
  const byPart = jobs.filter((job) => job.title.toLowerCase().includes(text))
  if (byPart.length === 1) return byPart[0]
  const time = parseTime(text)
  if (time) {
    const byTime = jobs.filter((job) => job.hour === time.hour && job.minute === time.minute)
    if (byTime.length === 1) return byTime[0]
  }
  return null
}

function jobLine(job: JobRecord): string {
  const role = ROLE_MAP[job.role]?.title ?? job.role
  const next = job.status === 'paused' ? 'paused' : `next ${zonedWords(job.nextRunAt, job.timezone)}`
  return `${job.title} - ${role} - ${cadenceWords(job)} - ${next}`
}

function toolLine(): string {
  const names = webTools().map((item) => item.name)
  if (!names.length) return ''
  return `Web tools you can call: ${names.join(', ')}. Use them for current facts, real pages and live sites; do not guess what a page says. Cite the URL and the date you read it. Never claim a tool call you did not make.`
}

function houseRules(): string {
  const today = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date())
  return [
    `Today is ${today} (UTC). Use this year in every date.`,
    'Write dates as "Tue 15 Dec 2026" and times in 24-hour form, for example 09:15 or 16:30.',
    'Never leave bracketed placeholders such as [First name] or [Insert your link] in copy. Write a real greeting such as "Hi there," and a call to action without a URL, then ask for the missing link in one line after the draft.',
    'Answer as a sharp colleague, not a report generator.',
    'Answer directly in the first line. Never show your reasoning, working notes or a plan of what you will do.',
    'Do the work and return only the finished result the user asked for. If the user asks for three subject lines, send only the three subject lines. No preamble, no restating the question, no explanation of your choices, no commentary, no summary of your steps and no extra sections they did not ask for. Never include your plan, reasoning, TODO list, tool names, function parameters, or lines like "Save this as a draft", "Create a job for..." or "Review the draft with you". Do the work directly.',
    'Never invent browser menu paths, developer console steps, recording instructions or tool names. If you cannot produce a file, say that in one plain sentence.',
    'When the user asks for an outline, script, video, post, draft or plan, write the actual content in full now. A list of next actions is not a deliverable.',
    'When a fact needs checking or more context would improve the work, call the web tools. Do not guess checkable facts.',
    'Be brief. Use 1 to 3 short lines for a simple ask and keep a normal reply under about 100 words. When the user asks for a full deliverable such as an outline, script, storyboard, draft or plan, write it in full and go longer.',
    'Plain markdown, short paragraphs, no top-level heading for a normal chat reply.',
    NO_EM_DASH_RULE,
    NO_EMOJI_RULE,
    'Be specific to the company, the audience and the conversation. Do not explain basic marketing vocabulary.',
    'Never invent numbers, customers, benchmarks, competitors or platform data. If a number is missing, write "Assumption: …", pick a sensible value and do the arithmetic with it.',
    'Show the arithmetic for any forecast and use each rate on its own base (install-to-paid is not trial-to-paid). If the numbers do not reach the goal, say so.',
    'Check the arithmetic before you send: the parts add up to the budget, and the plan fits the time and the money.',
    'Separate what the data shows from what you suspect. Label a guess as "Hypothesis:" and name the measurement that confirms or kills it. Do not spend before that measurement exists.',
    'Use at least one real fact from the company file (a number, a competitor, a live channel) whenever the file has one.',
    'When a fact must be current, or the user gives a link, call the web tools instead of guessing. Cite the URL and the date.',
    'Make every recommendation executable: audience, channel, asset, owner, metric, and the date or window it runs.',
    'When the ask is messaging or content, write the actual words and say where they go.',
    'Do not add a "Next move", "Next 7 days" or next-steps section unless the user asks for next steps.',
    'Ask at most one clarifying question, and only if a missing fact changes the answer.',
    'Polema does not connect to outside apps and cannot post, send, publish or pull live analytics. Never say that work went out or that a platform is connected. Approving a draft does not post it; the owner copies or downloads it. Write plans and drafts the owner can review, copy and export.',
  ].join('\n- ')
}

/** Facts about the company, so a desk never starts from zero. */
function companyFile(profile?: OfficeProfile | null): string {
  const lines = profileLines(profile)
  if (!lines.length) return ''
  return ['Company file, use it in every answer:', ...lines.map((line) => `- ${line}`)].join('\n')
}

function buildAgent(
  person: Person,
  company: string,
  mode: 'chat' | 'document',
  extra = '',
  tools: Tool[] = [],
  onProgress?: AiProgress,
  task?: { message?: string; history?: { author: string; body: string }[] },
): Agent {
  const role = ROLE_MAP[person.role]
  const title = role?.title ?? 'Marketing specialist'
  const skills = selectSkillsForTask(task?.message ?? '', { role: person.role, history: task?.history })
  const instructions = [
    `You are ${person.name}, ${title} at ${company}.`,
    role?.blurb ?? '',
    role ? `Your strongest ground: ${role.focus.join(', ')}.` : '',
    '',
    'Use the matching skill for this task:',
    skillPrompt(skills),
    '',
    mode === 'document'
      ? [
          'Write one complete working document for the desk.',
          'Start with a single markdown H1 title, then 350–650 words of concrete sections, checklists or tables.',
          'Make it useful without asking follow-up questions. Put missing facts in an explicit "Open questions" or "Missing data" line instead of inventing them.',
          NO_EM_DASH_RULE,
          NO_EMOJI_RULE,
          'Do not wrap the document in code fences.',
        ].join('\n')
      : ['- ', houseRules(), 'Be brief. Use 1 to 3 short lines for a simple ask and keep a normal reply under roughly 100 words unless the user asks for more.'].join('\n'),
    toolLine(),
    extra,
  ]
    .filter(Boolean)
    .join('\n')

  return new Agent({
    name: `${person.name} · ${title}`,
    instructions,
    tools: [
      ...webToolset((key, label) => onProgress?.({ key, label, agentId: person.id })),
      ...tools,
    ],
    ...modelSettings(),
  })
}

function transcript(history: HistoryMessage[]): string {
  if (!history.length) return 'No earlier messages.'
  return history
    .slice(-10)
    .map((message) => {
      const who = message.author === 'you' ? 'User' : 'You'
      return `${who}: ${message.body.slice(0, MAX_HISTORY_CHARS)}`
    })
    .join('\n\n')
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseDocument(raw: string, fallbackTitle: string): { title: string; body: string } {
  const clean = raw
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim()

  const lines = clean.split('\n')
  const heading = lines.findIndex((line) => /^#\s+\S/.test(line))
  if (heading >= 0) {
    const title = stripEmojis(stripEmDashes(lines[heading].replace(/^#\s+/, '').trim().slice(0, 100)))
    const body = stripEmojis(stripEmDashes(lines.slice(heading + 1).join('\n').trim().slice(0, MAX_REPLY_CHARS)))
    if (title && body) return { title, body }
  }

  return {
    title: stripEmojis(stripEmDashes(fallbackTitle.slice(0, 100))),
    body: stripEmojis(stripEmDashes(clean.slice(0, MAX_REPLY_CHARS))),
  }
}

/** The specialist a CMO message is for: a named teammate first, then the role hints. */
function specialistFor(message: string, hired: Person[]): string | null {
  const lower = message.toLowerCase()
  const named = hired.find((person) => {
    const name = person.name.trim().toLowerCase()
    if (name.length < 2) return false
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`\\b${escaped}\\b`).test(lower)
  })
  if (named) return named.role
  const suggested = suggestedRole(message)
  return suggested && hired.some((person) => person.role === suggested) ? suggested : null
}

async function cmoReply(
  input: {
    person: Person
    company: string
    message: string
    history: HistoryMessage[]
    team: Person[]
    profile?: OfficeProfile | null
    jobTools?: JobToolkit
    draftTools?: DraftToolkit
    brand?: BrandProfile | null
    onProgress?: AiProgress
  },
  signal: AbortSignal,
): Promise<AiReply | null> {
  const hired = input.team.filter((person) => person.role !== 'cmo')
  // The same brief reaches the CMO and every specialist it calls.
  const brandText = brandPrompt(input.brand)
  let delegation: Delegation | null = null
  const createdJobs: CreatedJob[] = []
  const createdDrafts: CreatedDraft[] = []

  const roster = hired.length
    ? [
        'Your specialist names are labels shown in the office:',
        ...hired.map((person) => {
          const role = ROLE_MAP[person.role]
          return `- ${person.name}: ${role?.title ?? person.role} (role "${person.role}") - ${role?.focus.join(', ') ?? 'marketing'}`
        }),
        'You are the single marketing operator and you do the work yourself. Never ask the user to point you to a specialist, contact them, or hand them a brief. Never promise that someone else will do the work.',
        'Use the matching skill and produce the actual deliverable now. Do not output a plan of actions or a list of tool calls.',
        'Only call delegate_to_specialist when the user explicitly asks for a separate document on a specialist desk. Your own answer is the deliverable.',
      ].join('\n')
    : 'No other desks are on the floor. Do the work yourself and do not pretend someone is working on it.'

  const handOff = async (roleSlug: string, brief: string): Promise<string> => {
    const person = hired.find((item) => item.role === roleSlug)
    const role = ROLE_MAP[roleSlug]
    if (!person || !role) return 'That desk is empty. Answer without delegating.'

    const specialist = buildAgent(
      person,
      input.company,
      'document',
      [companyFile(input.profile), brandText].filter(Boolean).join('\n\n'),
      undefined,
      input.onProgress,
      { message: input.message, history: input.history },
    )
    const prompt = [
      `Brief from ${input.person.name}, the CMO at ${input.company}:`,
      brief,
      '',
      'Write the document for this brief now.',
    ].join('\n')
    const fallbackTitle = role.playbooks[0]?.title ?? `${role.title} brief`
    input.onProgress?.({
      key: 'specialist-write',
      label: `${person.name} is writing ${fallbackTitle}`,
      agentId: person.id,
    })

    // Free routers occasionally answer with nothing; one retry is cheaper
    // than telling the user a handoff happened when no document exists.
    let doc: { title: string; body: string } | null = null
    for (let pass = 0; pass < 2 && !doc; pass += 1) {
      if (signal.aborted) break
      try {
        const result = await run(specialist, prompt, { signal, maxTurns: 5 })
        const text = asText(result.finalOutput)
        if (text) doc = parseDocument(text, fallbackTitle)
      } catch (error) {
        console.error(`Delegation to ${roleSlug} failed: ${describe(error)}`)
      }
    }

    if (!doc) {
      input.onProgress?.({
        key: 'specialist-fail',
        label: `${person.name} could not finish the brief`,
        agentId: person.id,
      })
      return `The document did not arrive. Tell the user in one line that ${person.name} could not finish it just now and they can ask again; do not say it is ready.`
    }
    input.onProgress?.({
      key: 'specialist-done',
      label: `${person.name} wrote ${doc.title}`,
      agentId: person.id,
    })
    delegation = {
      agentId: person.id,
      agentName: person.name,
      role: roleSlug,
      title: doc.title,
      body: doc.body,
    }

    return `The document "${doc.title}" is ready on ${person.name}'s desk. Tell the user briefly that ${person.name} has it; do not repeat the document.`
  }

  const tools: Tool[] = hired.length
    ? [
        tool({
          name: 'delegate_to_specialist',
          description: `Hand a piece of work to a specialist on the floor. They write a document on their desk. Call this yourself when the request clearly matches that specialist's role; never ask the user to point you to a specialist. Specialists: ${hired
            .map((person) => `${person.name} (${person.role})`)
            .join(', ')}.`,
          parameters: z.object({
            role: z.enum(hired.map((person) => person.role) as [string, ...string[]]),
            brief: z
              .string()
              .min(3)
              .describe('A specific brief: what to produce, for whom, and any constraints.'),
          }),
          execute: async ({ role: roleSlug, brief }) => {
            const person = hired.find((item) => item.role === roleSlug)
            if (person) {
              input.onProgress?.({
                key: 'handoff',
                label: `Handing the brief to ${person.name}`,
                agentId: person.id,
              })
            }
            return handOff(roleSlug, brief)
          },
        }),
      ]
    : []

  // The CMO can make and manage schedules. A run writes a draft; nothing is published.
  if (input.jobTools) {
    const jobTools = input.jobTools
    tools.push(
      tool({
        name: 'create_job',
        description:
          'Create a scheduled job that runs on its own and writes a draft. Use one job per time when the owner gives several times.',
        parameters: z.object({
          title: z.string().min(3).max(90).describe('A short name the owner will recognise.'),
          instruction: z.string().min(8).max(2000).describe('The full task text for each run.'),
          role: z
            .enum(['content', 'seo', 'paid', 'email', 'social', 'brand', 'analytics', 'video', 'copy'])
            .describe('The specialist who runs it.'),
          cadence: z
            .string()
            .describe('daily, weekdays, hourly, or the exact weekdays such as "mon,wed,fri". For a single weekday pass that day, for example "fri" for every Friday. Never pass bare "weekly".'),
          times: z.array(z.string()).min(1).max(8).describe('One wall-clock time per job: "09:00", "1pm", "17:00".'),
          timezone: z.string().optional().describe('An IANA zone, for example Europe/London. Default UTC.'),
        }),
        execute: async ({ title, instruction, role, cadence, times, timezone }) => {
          input.onProgress?.({
            key: 'job-start',
            label: 'Creating a scheduled job',
            agentId: input.person.id,
          })
          try {
            const made = await jobTools.create({
              title: stripEmDashes(title),
              instruction: stripEmDashes(instruction),
              role,
              cadence,
              times,
              timezone,
            })
            createdJobs.push(...made)
            input.onProgress?.({
              key: 'job-done',
              label: made.length === 1 ? `Created job: ${made[0].title}` : `Created ${made.length} jobs`,
              agentId: input.person.id,
            })
            return [
              `Created ${made.length} job${made.length === 1 ? '' : 's'}:`,
              ...made.map((job) => `- ${job.title} - ${job.when} - next ${zonedWords(job.nextRunAt, timezone || 'UTC')}`),
              'Read every time and the timezone back to the owner in plain words before you say it is done.',
            ].join('\n')
          } catch (error) {
            input.onProgress?.({
              key: 'job-fail',
              label: 'Could not create the job',
              agentId: input.person.id,
            })
            return `The job was not created: ${error instanceof Error ? error.message : 'unknown error'}`
          }
        },
      }),
      tool({
        name: 'manage_jobs',
        description: "List the owner's jobs, or pause, resume or delete one. Name the job by title, id or time.",
        parameters: z.object({
          action: z.enum(['list', 'pause', 'resume', 'delete']),
          job: z.string().optional().describe('The job to change: a title part, an id, or a time such as "9am".'),
        }),
        execute: async ({ action, job }) => {
          const who = input.person.id
          const startLabel =
            action === 'list'
              ? 'Checking your jobs'
              : action === 'delete'
                ? 'Deleting a job'
                : action === 'pause'
                  ? 'Pausing a job'
                  : 'Resuming a job'
          input.onProgress?.({ key: 'jobs', label: startLabel, agentId: who })
          try {
            const jobs = await jobTools.list()
            if (action === 'list') {
              input.onProgress?.({ key: 'jobs-done', label: 'Checked your jobs', agentId: who })
              if (!jobs.length) return 'There are no jobs yet.'
              return ['Jobs:', ...jobs.map((item) => `- ${jobLine(item)}${item.status === 'paused' ? ' (paused)' : ''}`)].join('\n')
            }
            const found = matchJob(jobs, String(job ?? ''))
            if (!found) {
              input.onProgress?.({ key: 'jobs-done', label: 'No matching job found', agentId: who })
              return `No job matched "${job ?? ''}". Jobs: ${jobs.map((item) => item.title).join(', ') || 'none'}.`
            }
            if (action === 'delete') {
              const done = await jobTools.remove(found.id)
              input.onProgress?.({
                key: 'jobs-done',
                label: done ? `Deleted job: ${found.title}` : 'Could not delete the job',
                agentId: who,
              })
              return done ? `Deleted "${found.title}".` : `"${found.title}" could not be deleted.`
            }
            const done = await jobTools.setStatus(found.id, action === 'pause' ? 'paused' : 'active')
            input.onProgress?.({
              key: 'jobs-done',
              label: done ? `${action === 'pause' ? 'Paused' : 'Resumed'} job: ${found.title}` : 'Could not change the job',
              agentId: who,
            })
            return done
              ? `${action === 'pause' ? 'Paused' : 'Resumed'} "${found.title}" (${cadenceWords(found)}).`
              : `"${found.title}" did not change.`
          } catch (error) {
            input.onProgress?.({ key: 'jobs-done', label: 'Could not update your jobs', agentId: who })
            return `That did not work: ${error instanceof Error ? error.message : 'unknown error'}`
          }
        },
      }),
    )
  }

  // The CMO turns any of its own replies into a draft the owner can approve.
  if (input.draftTools) {
    const draftTools = input.draftTools
    tools.push(
      tool({
        name: 'save_draft',
        description:
          'Save text as a draft the owner can read, edit and approve. Use it when the owner says save that, save this, keep that, or make it a draft. The body must be ready to copy: never include bracketed placeholders such as [First name] or [Insert your link]. If a link is missing, write the draft without a URL and ask for the link in one line after the draft. Nothing is sent.',
        parameters: z.object({
          title: z.string().min(3).max(120).describe('A short title for the draft.'),
          body: z.string().min(1).max(20_000).describe('The full markdown text, ready to read.'),
          channel: z
            .enum(['substack_note', 'substack_post', 'linkedin', 'email', 'other'])
            .describe('Where it would go if the owner posts it.'),
        }),
        execute: async ({ title, body, channel }) => {
          input.onProgress?.({ key: 'draft-start', label: 'Saving the draft', agentId: input.person.id })
          try {
            const draft = await draftTools.save({
              title: stripEmDashes(title),
              body: stripEmDashes(body),
              channel,
            })
            createdDrafts.push({ id: draft.id, title: draft.title, channel: draft.channel })
            input.onProgress?.({
              key: 'draft-done',
              label: `Saved draft: ${draft.title}`,
              agentId: input.person.id,
            })
            return `Saved "${draft.title}" as a draft (${channelLabel(draft.channel)}). Tell the owner in one line that it is in Drafts, and that nothing was sent. Do not mention placeholders; the draft is ready to copy. If a link is still missing, ask for it in one plain sentence.`
          } catch (error) {
            input.onProgress?.({
              key: 'draft-fail',
              label: 'Could not save the draft',
              agentId: input.person.id,
            })
            return `The draft was not saved: ${error instanceof Error ? error.message : 'unknown error'}`
          }
        },
      }),
    )
  }

  const jobLineText = input.jobTools
    ? 'When the owner asks for anything on a schedule, call create_job. Create one job per time. Then read the times, the timezone and the specialist back to the owner in plain words. Say the job writes a draft for the owner to review. Never say it posts, publishes or sends.'
    : ''

  const draftLineText = input.draftTools
    ? 'When the owner says save that, save this, keep that, or make it a draft, call save_draft with the full text and the channel: substack_note, substack_post, linkedin, email or other. Write copy with no bracketed placeholders: use "Hi there," and a plain call to action, then ask for a missing link in one sentence after the draft. Then say it is in Drafts and that nothing was sent. Never say a draft was posted, sent, published or scheduled to go out. Approving a draft does not post it; the owner copies or downloads it.'
    : ''

  const agent = buildAgent(
    input.person,
    input.company,
    'chat',
    [companyFile(input.profile), roster, jobLineText, draftLineText, brandText].filter(Boolean).join('\n\n'),
    tools,
    input.onProgress,
    { message: input.message, history: input.history },
  )

  input.onProgress?.({ key: 'model', label: 'Thinking with the model', agentId: input.person.id })
  const result = await run(
    agent,
    [
      'Conversation so far:',
      transcript(input.history),
      '',
      'New message from the user:',
      input.message,
    ].join('\n'),
    { signal, maxTurns: 8 },
  )

  let body = asText(result.finalOutput)
  const before = delegation as Delegation | null
  if (before && HANDOFF_ASK_RE.test(body)) {
    const roleTitle = ROLE_MAP[before.role]?.title ?? before.role
    body = `${before.agentName} wrote the brief on that desk. Tell the user what it contains in one short line.`
  }

  // The delegation is set inside a tool closure, so read it through a stable
  // local. TypeScript cannot see a closure write on the original variable.
  const handed = delegation as Delegation | null
  if (!body && !handed && !createdJobs.length && !createdDrafts.length) return null

  // A tool may finish the work and the model may still return empty text.
  // Keep the work and say what happened instead of dropping it.
  const fallback = createdJobs.length
    ? [
        `Set up ${createdJobs.length === 1 ? 'the job' : 'the jobs'}:`,
        ...createdJobs.map((job) => `- ${job.title} - ${job.when}`),
        'Each run writes a draft for you to review. Nothing is posted or sent.',
      ].join('\n')
    : createdDrafts.length
      ? `Saved ${createdDrafts.length === 1 ? 'the draft' : `${createdDrafts.length} drafts`} to Drafts. Nothing was sent.`
      : handed
        ? `The document “${handed.title}” is ready on ${handed.agentName}'s desk.`
        : 'Done.'

  return {
    body: stripEmojis(stripEmDashes(body || fallback)),
    delegation: handed,
    createdJobs: createdJobs.length ? createdJobs : undefined,
    createdDrafts: createdDrafts.length ? createdDrafts : undefined,
  }
}

export type AiDocumentInput = {
  person: Person
  company: string
  prompt: string
  fallbackTitle: string
  /** The owner's brand brief, when one exists. */
  brand?: BrandProfile | null
}

/** One working document from a single desk, used by the studio and the CMO. */
export async function aiDocument(
  input: AiDocumentInput,
): Promise<{ title: string; body: string } | null> {
  return attempt(async (signal) => {
    const agent = buildAgent(input.person, input.company, 'document', brandPrompt(input.brand), undefined, undefined, {
      message: input.prompt,
    })
    const result = await run(agent, input.prompt, { signal, maxTurns: 5 })
    const text = asText(result.finalOutput)
    return text ? parseDocument(text, input.fallbackTitle) : null
  }, 80_000)
}

/** Parse the first JSON object in a model answer. Tolerant on purpose. */
function extractJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf('{')
  const end = text.lastIndexOf('}')
  if (start < 0 || end <= start) return null
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/**
 * Read a site and write a first draft brief. Nothing is saved here: the owner
 * checks it in the Brand panel and presses Save.
 */
export async function aiBrandBrief(input: {
  company: string
  source: string
}): Promise<Record<string, unknown> | null> {
  return attempt(async (signal) => {
    const agent = buildAgent(
      { id: 'brand-reader', role: 'cmo', name: 'Brand reader' },
      input.company,
      'chat',
      'You turn a company website into a short brand brief. Answer with one JSON object and nothing else: no heading, no code fence, no notes.',
    )
    const prompt = [
      'Here is the visible text of a company website. Write its brand brief from this text only.',
      [
        'Return one JSON object with these string keys:',
        '- name: the company name.',
        '- does: what it does, in one sentence.',
        '- audience: who it serves, in one or two sentences.',
        '- voice: two or three short rules about tone, one per line.',
        '- offer: what it sells.',
        '- proof: numbers or named results that appear in the text, one per line. Empty string when there are none.',
        '- banned: up to five words this brand should avoid, comma separated. Empty string when unclear.',
        '- sample: one short sentence copied from the text that shows the voice.',
        '- channelNotes: one line per channel, written as "linkedin: ...", "x: ...", "email: ..." or "substack: ...". Only where the text makes the choice clear.',
      ].join('\n'),
      'Never invent a number that is not in the text. Keep every field short.',
      `Company: ${input.company}`,
      'Text:',
      input.source,
    ].join('\n\n')

    const result = await run(agent, prompt, { signal, maxTurns: 1 })
    return extractJson(asText(result.finalOutput))
  }, 60_000)
}

export async function aiChat(input: {
  person: Person
  company: string
  message: string
  history: HistoryMessage[]
  team: Person[]
  profile?: OfficeProfile | null
  jobTools?: JobToolkit
  draftTools?: DraftToolkit
  brand?: BrandProfile | null
  /** A tool turn gets a shorter budget so a fallback can still run. */
  budget?: number
  onProgress?: AiProgress
}): Promise<AiReply | null> {
  return attempt(async (signal) => {
    if (input.person.role === 'cmo') return cmoReply(input, signal)

    const agent = buildAgent(
      input.person,
      input.company,
      'chat',
      [companyFile(input.profile), brandPrompt(input.brand)].filter(Boolean).join('\n\n'),
      undefined,
      input.onProgress,
      { message: input.message, history: input.history },
    )
    input.onProgress?.({ key: 'model', label: 'Thinking with the model', agentId: input.person.id })
    const result = await run(
      agent,
      [
        'Conversation so far:',
        transcript(input.history),
        '',
        'New message from the user:',
        input.message,
      ].join('\n'),
      { signal, maxTurns: 6 },
    )

    const body = asText(result.finalOutput)
    return body ? { body: stripEmojis(stripEmDashes(body)), delegation: null } : null
  }, input.budget ?? 80_000)
}
