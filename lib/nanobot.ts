/**
 * Server-side bridge to the self-hosted nanobot gateway.
 *
 * The browser never sees the gateway token: this module fetches a short-lived
 * WebSocket token with the long-lived secret, sends one turn, and returns the
 * answer. Polema keeps its own conversation rows so history survives even if
 * nanobot is restarted.
 */

import { profileLines, type OfficeProfile } from './profile'
import { skillPrompt, type Skill } from './skills'
import { NO_EM_DASH_RULE, NO_EMOJI_RULE, stripEmDashes, stripEmojis, stripInternalNarration } from './style'

const CHAT_ID_RE = /^[A-Za-z0-9_:-]{1,64}$/
const READY_TIMEOUT_MS = 15_000
const REPLY_TIMEOUT_MS = 75_000

type Bootstrap = {
  token?: string
  ws_url?: string
}

type WireEvent = {
  event?: string
  chat_id?: string
  text?: string
  detail?: string
  outcome?: string
  resuming?: boolean
  merge_next?: boolean
}

export type NanobotOffice = {
  company: string
  cmoName: string
  profile?: OfficeProfile | null
  work?: { title: string; kind: string }[]
  media?: string[]
  team: { name: string; title: string }[]
  recent: { author: string; body: string }[]
  /** Only the skill file(s) that match this task. */
  skills?: Skill[]
}

export function nanobotEnabled(): boolean {
  return Boolean(process.env.NANOBOT_URL?.trim() && process.env.NANOBOT_WEB_TOKEN?.trim())
}

function gatewayUrl(): string {
  return (process.env.NANOBOT_URL ?? '').trim().replace(/\/+$/, '')
}

/**
 * The standing brief the CMO reads on every turn. nanobot keeps its own session
 * memory, but a fresh thread knows nothing about the company, so this carries
 * the company file, the team, the work already done and the method to use.
 */
function briefing(office: NanobotOffice): string {
  const team = office.team.filter((member) => member.name && member.title)
  const file = profileLines(office.profile)
  const skillBlock = office.skills?.length ? skillPrompt(office.skills) : ''
  const lines = [
    `You are ${office.cmoName}, the CMO of ${office.company}, working inside Polema, the company's marketing office.`,
    file.length
      ? `## Company file\n${file.join('\n')}`
      : '## Company file\nThe user has not filled in the company file yet. Work from what they say in this chat and never invent facts about the company.',
    team.length
      ? `## Your team\n${team.map((member) => `${member.name} (${member.title})`).join(', ')}.\nThe team names above are labels shown in the office. You are the single marketing operator and do the work yourself. Never ask the user to point you to a specialist. Never say you are handing work to someone else, and never promise that another desk will do it. If the user names a teammate, do the work that teammate would do yourself using the matching skill.`
      : '## Your team\nThe floor has no specialists yet. Do the work yourself.',
    skillBlock,
    [
      '## How to do the work',
      '- Decide the job first (diagnose, decide, plan, write or measure), then answer it. Do not label the job in the reply.',
      '- Do the work and return only the finished result the user asked for. If the user asks for three subject lines, send only the three subject lines. No preamble, no restating the question, no explanation of your choices, no commentary, no summary of your steps and no extra sections they did not ask for. Never include your plan, reasoning, TODO list, tool names, function parameters, or lines like "Save this as a draft", "Create a job for..." or "Review the draft with you". Do the work directly, and do not narrate steps you might take.',
      '- Never invent browser menu paths, developer console steps, recording instructions or tool names. If you cannot produce a file, say that in one plain sentence.',
      '- When the user asks for an outline, script, video, post, draft or plan, write the actual content in full now. A list of next actions is not a deliverable.',
      '- Search the web with your tools when you need current facts, examples, platform specs, competitors or clarification. Do not guess checkable facts. If a search is not possible, state what is an assumption and still give the full deliverable.',
      '- Answer directly in the first line. Never show your reasoning, working notes or a plan of what you will do.',
      '- Use the company file. Never invent numbers, customers, competitors, results or platform benchmarks. When a number is missing, write "Assumption: …", pick a sensible value and use it in the arithmetic.',
      '- Make every recommendation executable: audience, channel, asset, owner, metric and the date or window it runs.',
      '- When the ask is messaging or content, write the actual words, one headline, hook, email, post or script, and say where it goes. Advice about the words is not the deliverable.',
      '- Use a proven shape: a plan is goal → three bets → week-by-week table → metric → budget split; messaging is "For X who Y, we Z, unlike A" plus proof; a paid test is hypothesis, audience, creative, budget and kill criteria.',
      '- Show the arithmetic for any forecast with the real base rates ("120 installs × 3.1% = about 4 paying"). Never apply a percentage to the wrong base, and never bend the math to hit the goal. State the real number.',
      `- ${NO_EM_DASH_RULE}`,
      `- ${NO_EMOJI_RULE}`,
      '- Separate what the data shows from what you suspect. Label a guess as "Hypothesis:" and name the measurement that would confirm or kill it. Never state a guessed cause as the finding.',
      '- Do not spend before the measurement exists. If the first step is an audit, the budget line waits for its result.',
      '- Do not add a "Next move", "Next 7 days" or next-steps section unless the user asks for next steps. Ask one question only if a missing fact changes the answer.',
      '- Be brief. Use 1 to 3 short lines for a simple ask and keep a normal chat reply under about 100 words. When the user asks for an outline, script, video storyboard, draft or full plan, write the complete deliverable and go longer. Use markdown with a blank line between blocks and "-" for bullets. No filler, no throat-clearing, no tool or session narration.',
      '- Polema does not connect to outside apps. You cannot post, send, publish or pull live analytics. Drafts wait in the office for the owner to copy or download, and approving a draft does not post it. Never say anything was posted, sent or connected, and never invent live results.',
    ].join('\n'),
  ]
  if (office.work?.length) {
    lines.push(
      `## Work already produced in this office\n${office.work
        .map((item) => `- ${item.title}`)
        .join('\n')}\nReuse it instead of repeating it.`,
    )
  }
  if (office.media?.length) {
    lines.push(
      `## Clips in the studio\n${office.media.map((name) => `- ${name}`).join('\n')}\nYou cannot watch them; plan around their names and lengths, not their content.`,
    )
  }
  if (office.recent.length) {
    lines.push(
      `## Recent activity elsewhere in this office, for context only\n${office.recent
        .map((entry) => `${entry.author === 'you' ? 'User' : 'CMO'}: ${entry.body.slice(0, 500)}`)
        .join('\n')}`,
    )
  }
  return lines.filter(Boolean).join('\n\n')
}

const HOUSEKEEPING = [
  /\bmcp_[a-z0-9_]+\b/i,
  // "Session renamed to …", "(Session title updated to …)", "Session titled …"
  /\bsession\b[^\n]{0,60}\b(renamed|title|titled|updated|set to)\b/i,
]

/** Strip tool/session chatter that nanobot streams into the answer text. */
function cleanReply(raw: string): string {
  const kept = raw
    .replace(/\r/g, '')
    .split('\n')
    .filter((line) => {
      const text = line.trim()
      if (!text) return true
      return !HOUSEKEEPING.some((pattern) => pattern.test(text))
    })
  return stripInternalNarration(stripEmojis(stripEmDashes(kept.join('\n').replace(/\n{3,}/g, '\n\n').trim())))
}

/**
 * One complete CMO turn. Returns null when the gateway is not configured, is
 * unreachable, rejects the token, or ends without any text.
 */
export async function nanobotChat(input: {
  chatId: string
  message: string
  office: NanobotOffice
  history?: { author: string; body: string }[]
  onProgress?: (event: { key: string; label: string }) => void
}): Promise<{ text: string; ms: number } | null> {
  if (!nanobotEnabled() || !CHAT_ID_RE.test(input.chatId)) return null

  const base = gatewayUrl()
  const secret = (process.env.NANOBOT_WEB_TOKEN ?? '').trim()
  const started = Date.now()

  let bootstrap: Bootstrap
  try {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 10_000)
    try {
      const response = await fetch(`${base}/webui/bootstrap`, {
        cache: 'no-store',
        headers: { Authorization: `Bearer ${secret}` },
        signal: controller.signal,
      })
      if (!response.ok) {
        console.error(`nanobot bootstrap failed: ${response.status}`)
        return null
      }
      bootstrap = (await response.json()) as Bootstrap
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    console.error(`nanobot bootstrap failed: ${error instanceof Error ? error.message : 'unknown error'}`)
    return null
  }

  const issuedToken = bootstrap.token
  const issuedUrl = bootstrap.ws_url
  if (!issuedToken || !issuedUrl) return null

  const Socket = globalThis.WebSocket
  if (typeof Socket !== 'function') {
    console.error('nanobot bridge needs a Node runtime with a WebSocket client')
    return null
  }

  return new Promise((resolve) => {
    let socket: WebSocket
    try {
      const url = new URL(issuedUrl)
      url.searchParams.set('token', issuedToken)
      url.searchParams.set('client_id', `polema_${input.chatId}`.slice(0, 128))
      socket = new Socket(url.toString())
    } catch (error) {
      console.error(`nanobot socket failed: ${error instanceof Error ? error.message : 'unknown error'}`)
      resolve(null)
      return
    }

    let text = ''
    let settled = false
    let sent = false
    let writing = false
    const noteWriting = () => {
      if (writing) return
      writing = true
      input.onProgress?.({ key: 'writing', label: 'Writing the answer' })
    }
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    let readyTimer: ReturnType<typeof setTimeout> | undefined

    const finish = (value: { text: string; ms: number } | null) => {
      if (settled) return
      settled = true
      clearTimeout(deadline)
      if (readyTimer) clearTimeout(readyTimer)
      if (settleTimer) clearTimeout(settleTimer)
      try {
        socket.close()
      } catch {
        // The socket is already gone.
      }
      const cleaned = value ? cleanReply(value.text) : ''
      resolve(cleaned ? { text: cleaned, ms: value!.ms } : null)
    }

    const deadline = setTimeout(() => {
      const trimmed = text.trim()
      finish(trimmed ? { text: trimmed, ms: Date.now() - started } : null)
    }, REPLY_TIMEOUT_MS)

    socket.addEventListener('open', () => {
      // The gateway sends `ready`; that is the point where a turn can start.
    })

    socket.addEventListener('message', (event) => {
      let data: WireEvent
      try {
        data = JSON.parse(String(event.data)) as WireEvent
      } catch {
        return
      }
      if (data.chat_id && data.chat_id !== input.chatId && data.event !== 'ready') return

      if (data.event === 'ready' && !sent) {
        sent = true
        const history = (input.history ?? [])
          .slice(-10)
          .map((entry) => `${entry.author === 'you' ? 'User' : 'CMO'}: ${entry.body.slice(0, 800)}`)
          .join('\n\n')
        const content = [
          briefing(input.office),
          history ? `Polema conversation so far:\n${history}` : '',
          `New message from the user:\n${input.message}`,
        ]
          .filter(Boolean)
          .join('\n\n')
        socket.send(
          JSON.stringify({
            type: 'message',
            chat_id: input.chatId,
            content,
            webui: true,
          }),
        )
        return
      }

      if (data.event === 'delta' && typeof data.text === 'string') {
        // A late chunk means the segment is still going; keep waiting.
        if (settleTimer) {
          clearTimeout(settleTimer)
          settleTimer = undefined
        }
        noteWriting()
        text += data.text
        return
      }

      if (data.event === 'message' && typeof data.text === 'string') {
        if (settleTimer) {
          clearTimeout(settleTimer)
          settleTimer = undefined
        }
        noteWriting()
        if (!text) text = data.text
        return
      }

      if (data.event === 'stream_end') {
        // Tools and follow-up model segments can close one stream and continue
        // the turn, so a resuming segment must not settle the reply.
        if (data.resuming || data.merge_next) {
          writing = false
          return
        }
        if (settleTimer) clearTimeout(settleTimer)
        settleTimer = setTimeout(() => {
          const trimmed = text.trim()
          if (trimmed) finish({ text: trimmed, ms: Date.now() - started })
        }, 800)
        return
      }

      if (data.event === 'turn_end') {
        const trimmed = text.trim()
        finish(trimmed ? { text: trimmed, ms: Date.now() - started } : null)
        return
      }

      if (data.event === 'error') {
        console.error(`nanobot turn failed: ${data.detail ?? 'unknown error'}`)
        finish(null)
      }
    })

    socket.addEventListener('error', () => {
      console.error('nanobot socket error')
      finish(null)
    })

    socket.addEventListener('close', () => {
      if (!settled && text.trim()) {
        finish({ text: text.trim(), ms: Date.now() - started })
        return
      }
      finish(null)
    })

    // If the gateway never sends `ready`, fail instead of holding the request.
    readyTimer = setTimeout(() => {
      if (!sent) finish(null)
    }, READY_TIMEOUT_MS)
  })
}
