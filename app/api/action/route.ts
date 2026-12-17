import { NextResponse } from 'next/server'
import { aiChat, aiDocument, aiEnabled, aiFailures, describe as describeAiError, HANDOFF_ASK_RE, type AiReply } from '@/lib/ai'
import { stripEmDashes } from '@/lib/style'
import { createSession, currentUser, destroySession, hashPassword, verifyPassword } from '@/lib/auth'
import { db, dbFailure, dbFailureText, ensureSchema, hasDb } from '@/lib/db'
import { DECOR_IDS } from '@/lib/decor'
import { intro, reply, suggestedRole } from '@/lib/knowledge'
import { nanobotChat, nanobotEnabled } from '@/lib/nanobot'
import { buildPlaybook } from '@/lib/playbooks'
import { profileComplete, profileFromRow, sanitiseProfile } from '@/lib/profile'
import { toolStatus } from '@/lib/web'
import { jobToolkit } from '@/lib/jobs-store'
import type { CreatedJob } from '@/lib/jobs'
import { cadenceWords } from '@/lib/jobs'
import { draftToolkit, draftStore, loadDrafts } from '@/lib/drafts-store'
import { approveDraft, reopenDraft, type CreatedDraft, type DraftStatus } from '@/lib/drafts'
import { queueDraft } from '@/lib/publish/queue'
import { publishStore } from '@/lib/publish/store'
import { tickNow } from '@/lib/tick'
import { brandComplete, brandEmpty, restoreBrand, saveBrand } from '@/lib/brand'
import { importBrandFromSite } from '@/lib/brand-import'
import { loadBrandSlice } from '@/lib/office-brand'
import { loadDraftsForRange, rescheduleDrafts } from '@/lib/drafts-store'
import { canMove, monthRange, movedPlannedAt, readMonth } from '@/lib/calendar'
import type { Sql } from '@/lib/db'
import { brandListStore, brandStore, currentBrand } from '@/lib/brand-store'
import { createBrandFromForm } from '@/lib/brands'
import { pickName, ROLE_MAP } from '@/lib/roles'
import { ensureRoster } from '@/lib/roster'
import { buildEditBrief } from '@/lib/video'
import { parseScheduleRequest } from '@/lib/schedule'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
// A nanobot turn can take most of a minute when the gateway is cold.
export const maxDuration = 120

type Payload = Record<string, unknown> & { type?: string }

const ok = (data: Record<string, unknown> = {}) => NextResponse.json({ ok: true, ...data })
const bad = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status })

/** A slow nanobot must not cost its deadline plus a full backup run. */
const HEDGE_DELAY_MS = 45_000

function delayed<T>(ms: number, work: () => Promise<T>): { promise: Promise<T | null>; cancel: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined
  let cancelled = false
  const promise = new Promise<T | null>((resolve) => {
    timer = setTimeout(() => {
      if (cancelled) {
        resolve(null)
        return
      }
      work().then(resolve).catch(() => resolve(null))
    }, ms)
  })
  return {
    promise,
    cancel: () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    },
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The brand's clock: its newest job's zone, or UTC. */
async function brandTimezone(sql: Sql, userId: string, brandId: string): Promise<string> {
  const rows = await sql`
    select timezone from jobs
    where user_id = ${userId} and brand_id = ${brandId}
    order by created_at desc
    limit 1
  `
  return rows[0]?.timezone ? String(rows[0].timezone) : 'UTC'
}

/** A viewer's zone, when it is real. Bad input falls back to the brand clock. */
function safeZone(value: unknown, fallback: string): string {
  const zone = String(value ?? '').trim()
  if (!zone) return fallback
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone }).format(new Date())
    return zone
  } catch {
    return fallback
  }
}

/** The month grid's drafts, for one brand. */
async function calendarPayload(sql: Sql, userId: string, brandId: string, monthInput: unknown) {
  const month = readMonth(typeof monthInput === 'string' ? monthInput : null)
  const range = monthRange(month)
  const result = await loadDraftsForRange(sql, userId, brandId, range.from, range.to)
  return { calendarMonth: month, calendarDrafts: result.drafts, calendarTotal: result.total }
}

/** A link, a lookup or a live page: the turn needs the web tools, not memory. */
const RESEARCH_RE =
  /(https?:\/\/\S+|\b(look up|search the web|google|browse|visit|open the (site|page|link)|check (their|the|our) (site|website|pricing|page)|competitor'?s? site|current pricing|latest pricing|what does .{1,40} charge)\b)/i

/** A schedule ask needs the job tools, which the nanobot bridge does not have. */
const JOBS_RE =
  /\b(every (day|morning|week|weekday|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday)|each (day|morning|week)|daily|hourly|weekly|schedule|scheduled|recurring|recurrence|at \d{1,2}(:\d{2})?\s?(am|pm)?\b|pause the|resume the|delete the|list (the |my )?jobs|my jobs|no jobs|jobs\b)/i

/** A handoff ask needs the tool runtime, which can call a specialist. */
const HANDOFF_RE =
  /\b(point me to|hand (this|it|that|him|her|them)? ?(to|over)|pass (this|it|that) to|brief (him|her|them)|delegate|video editor)\b/i

/** A save-as-draft ask needs the draft tool, which the nanobot bridge lacks. */
const DRAFTS_RE =
  /\b(save (that|this|it)|keep (that|this)|make (that|this|it) (a|an|into a) draft|turn (that|this|it) into a draft|as a draft|draft (that|this|it)|save as a draft|add (that|it|this) to drafts)\b/i

/** Pausing, resuming, deleting or listing jobs is not a create request. */
const MANAGE_JOBS_RE =
  /\b(pause|resume|delete|remove)\s+(the\s+|my\s+|a\s+)?(job|schedule)\b|\b(list|show|what are|which are|how many)\b[^.\n]{0,40}\bjobs?\b|^\s*(?:please\s+|can you\s+|could you\s+)?(pause|resume|delete|remove|list|show)\b/i

/** A real writing ask. Without a brand, the CMO asks for one first. */
const WORK_RE =
  /\b(write|draft|email|post|note|launch|copy|headline|landing page|ad|newsletter|sequence|script|blog|article|linkedin|substack)\b/i

/** A friendly, optional brand hint shown after the owner has used the office a while. */
const BRAND_NUDGE_TEXT =
  'Tip: when you have a minute, add your brand name, audience and voice so future drafts sound more like you.'
const BRAND_NUDGE_AFTER = 4

type ProgressEvent = { key: string; label: string; agentId?: string }
type ProgressEmit = (event: ProgressEvent) => void

/** One chat turn. It can report real progress through `emit` while it works. */
async function runChat(payload: Payload, emit: ProgressEmit = () => {}): Promise<NextResponse> {
  const sql = db()
  const me = await currentUser()
  if (!me) return bad('Your session expired. Log in again.', 401)

  const message = String(payload.message ?? '').trim().slice(0, 2000)
  if (message.length < 2) return bad('Write a little more than that.')

  const agentId = String(payload.agentId ?? '')
  if (!UUID_RE.test(agentId)) return bad('That desk is empty.', 404)

  const agents = await sql`
    select id, role, name from agents
    where id = ${agentId} and user_id = ${me.id}
    limit 1
  `
  const agent = agents[0]
  if (!agent) return bad('That desk is empty.', 404)

  // Drafts and jobs need a brand row. If the owner has none, make a quiet
  // default so writing never stops at a brand setup gate.
  const useJobRuntime = JOBS_RE.test(message)
  const useDraftRuntime = DRAFTS_RE.test(message)
  let current = await currentBrand(sql, me.id)
  if (!current && (useJobRuntime || useDraftRuntime)) {
    const brands = brandListStore(sql)
    const made = await brands.create(me.id, { name: me.company }, new Date())
    await brands.select(me.id, made.id)
    current = made
  }
  // One brief for this turn: the CMO and any specialist it calls read it.
  // It is the brand on screen, not another brand the owner also runs.
  const brand = current
  const brandId = current?.id ?? null

  const requestedConversationId = String(payload.conversationId ?? '')
  const existingConversations = UUID_RE.test(requestedConversationId)
    ? await sql`
        select id, title, nanobot_chat_id from conversations
        where id = ${requestedConversationId} and user_id = ${me.id} and agent_id = ${agentId}
        limit 1
      `
    : []
  let conversation = existingConversations[0] as
    | { id: string; title: string; nanobot_chat_id: string | null }
    | undefined
  if (!conversation) {
    const created = await sql`
      insert into conversations (user_id, agent_id, title)
      values (${me.id}, ${agentId}, 'New chat')
      returning id, title, nanobot_chat_id
    `
    conversation = created[0] as { id: string; title: string; nanobot_chat_id: string | null }
  }
  const conversationId = String(conversation.id)
  const nanobotChatId =
    conversation.nanobot_chat_id || `polema_${conversationId.replace(/-/g, '')}`
  if (!conversation.nanobot_chat_id) {
    await sql`
      update conversations set nanobot_chat_id = ${nanobotChatId}
      where id = ${conversationId} and user_id = ${me.id}
    `
  }

  let body = ''
  let delegate: Record<string, unknown> | null = null
  let note: string | null = null
  let usedAi = false
  let aiMs: number | null = null
  let handoff: { name: string; role: string; title: string } | null = null
  let made: CreatedJob[] = []
  let draftsMade: CreatedDraft[] = []
  let action: { type: 'brand'; label: string } | null = null
  const started = Date.now()
  const historyRows = await sql`
    select author, body from messages
    where conversation_id = ${conversationId}
    order by id desc
    limit 12
  `
  const history = historyRows
    .slice()
    .reverse()
    .map((row) => ({ author: String(row.author), body: String(row.body) }))

  // The company file rides along with every turn. It is what turns generic
  // marketing advice into work aimed at this company's buyer and stage.
  const profileRows = await sql`
    select website, sells, audience, pain, stage, goal, channels, budget, traction, voice, competitors, complete, updated_at
    from office_profiles where user_id = ${me.id} limit 1
  `
  const profile = profileFromRow(profileRows[0])
  emit({ key: 'read', label: 'Read your brief', agentId })

  // The deployed nanobot is the CMO's brain when it is configured. Other
  // desks still use the small Agents SDK (OpenRouter) + marketing skill
  // pack, and the house replies below keep the office usable if either is
  // down instead of turning a chat into a 500.
  let modelLabel = 'OpenRouter'
  // If the ask needs a real page, the tool runtime answers even when the
  // nanobot is up: the nanobot cannot see the live web from this bridge.
  const tools = toolStatus()
  const useToolRuntime = RESEARCH_RE.test(message) && (tools.search || tools.fetch || tools.browser)
  // A schedule ask goes to the tool runtime: the nanobot bridge has no job tools.
  // A specialist ask goes to the tool runtime: the CMO must hand it off itself.
  const useDelegateRuntime =
    String(agent.role) === 'cmo' && (Boolean(suggestedRole(message)) || HANDOFF_RE.test(message))
  const useTools = useToolRuntime || useJobRuntime || useDraftRuntime || useDelegateRuntime
  if (useTools) emit({ key: 'tools', label: 'Preparing the team tools', agentId })
  const jobTools =
    String(agent.role) === 'cmo' && brandId ? jobToolkit(sql, me.id, brandId) : undefined
  const draftTools =
    String(agent.role) === 'cmo' && brandId ? draftToolkit(sql, me.id, brandId) : undefined


  // A stalled nanobot turn used to wait out its deadline and then start a
  // backup model, which is how one chat spent 109 s. The backup now starts
  // after 45 s in the background and is dropped if nanobot answers first.
  let hedge: { promise: Promise<AiReply | null>; cancel: () => void } | null = null
  let hedgeMs: number | null = null
  if (String(agent.role) === 'cmo' && nanobotEnabled() && aiEnabled() && !useTools && !body) {
    const teamRows = await sql`select id, role, name from agents where user_id = ${me.id}`
    hedge = delayed(HEDGE_DELAY_MS, async () => {
      const startedAt = Date.now()
      emit({ key: 'backup', label: 'Starting a backup model', agentId })
      const answer = await aiChat({
        person: { id: String(agent.id), role: String(agent.role), name: String(agent.name) },
        company: me.company,
        message,
        history,
        profile,
        brand,
        jobTools,
        draftTools,
        team: teamRows.map((row) => ({
          id: String(row.id),
          role: String(row.role),
          name: String(row.name),
        })),
        onProgress: (event) => emit(event),
        budget: 35_000,
      })
      hedgeMs = Date.now() - startedAt
      return answer
    })
  }
  // Schedule, draft and web-tool asks need the Agent SDK tools, so nanobot
  // must not answer them: it has no tool that writes a job or a draft.
  if (String(agent.role) === 'cmo' && nanobotEnabled() && !useTools && !body) {
    try {
      // Nanobot keeps its own session per chat, but a brand-new thread has
      // no idea which company it works for. Send a compact office brief,
      // plus a digest of the other threads when this one is still empty.
      const rosterRows = await sql`
        select role, name from agents where user_id = ${me.id} order by hired_at asc
      `
      const recentRows = history.length === 0
        ? await sql`
            select author, body from messages
            where agent_id = ${agentId} and conversation_id is distinct from ${conversationId}
            order by id desc
            limit 8
          `
        : []
      const workRows = await sql`
        select title from documents where user_id = ${me.id} order by created_at desc limit 8
      `
      const mediaRows = await sql`
        select name from media where user_id = ${me.id} and complete = true order by created_at desc limit 6
      `
      emit({ key: 'model', label: 'Thinking with the model', agentId })
      const nanobot = await nanobotChat({
        chatId: nanobotChatId,
        message,
        history,
        onProgress: (event) => emit({ ...event, agentId }),
        office: {
          company: me.company,
          cmoName: String(agent.name),
          profile,
          work: workRows.map((row) => ({ title: String(row.title), kind: 'doc' })),
          media: mediaRows.map((row) => String(row.name)),
          team: rosterRows
            .filter((row) => String(row.role) !== 'cmo')
            .map((row) => ({
              name: String(row.name),
              title: ROLE_MAP[String(row.role)]?.title ?? String(row.role),
            })),
          recent: recentRows
            .slice()
            .reverse()
            .map((row) => ({ author: String(row.author), body: String(row.body) })),
        },
      })
      if (nanobot && !HANDOFF_ASK_RE.test(nanobot.text)) {
        usedAi = true
        modelLabel = 'Nanobot'
        body = nanobot.text
        aiMs = nanobot.ms
        hedge?.cancel()
      } else if (nanobot) {
        console.warn('Nanobot reply asked for a handoff; using the tool runtime instead.')
      }
    } catch (error) {
      console.error('Nanobot chat failed:', describeAiError(error))
    }
  }

  if (!body && (hedge || aiEnabled())) {
    try {
      const aiStarted = Date.now()
      let ai: AiReply | null = null
      if (hedge) {
        ai = await hedge.promise
        aiMs = hedgeMs ?? Date.now() - aiStarted
      } else {
        const teamRows = await sql`select id, role, name from agents where user_id = ${me.id}`
        ai = await aiChat({
          person: { id: String(agent.id), role: String(agent.role), name: String(agent.name) },
          company: me.company,
          message,
          history,
          profile,
          brand,
          jobTools,
          draftTools,
          team: teamRows.map((row) => ({
            id: String(row.id),
            role: String(row.role),
            name: String(row.name),
          })),
          budget: useJobRuntime ? 55_000 : 80_000,
          onProgress: (event) => emit(event),
        })
        aiMs = Date.now() - aiStarted
      }

      if (ai) {
        usedAi = true
        modelLabel = useToolRuntime ? 'OpenRouter + web' : useDelegateRuntime ? 'OpenRouter + team' : 'OpenRouter'
        body = ai.body
        made = ai.createdJobs ?? []
        draftsMade = ai.createdDrafts ?? []

        if (ai.delegation) {
          const { agentId: specialistId, agentName, role, title, body: docBody } = ai.delegation
          handoff = { name: agentName, role: ROLE_MAP[role]?.title ?? role, title }
          const inserted = await sql`
            insert into documents (user_id, agent_id, title, kind, body)
            values (${me.id}, ${specialistId}, ${title}, 'brief', ${docBody})
            returning id, created_at
          `
          const note = `${agentName} picked up the brief from ${String(agent.name)} and pulled ${title}.`
          await sql`
            insert into messages (agent_id, author, body)
            values (${specialistId}, 'agent', ${note})
          `
          delegate = {
            agentId: specialistId,
            role,
            message: note,
            doc: {
              id: String(inserted[0].id),
              agentId: specialistId,
              title,
              kind: 'brief',
              body: docBody,
              createdAt: new Date(String(inserted[0].created_at)).toISOString(),
            },
          }
        }
      }
    } catch (error) {
      console.error('AI chat failed:', describeAiError(error))
    }
  }

  // The model can be slow, empty, or say "scheduled" without calling the
  // tool. Read the schedule from the message and create the job, so the
  // ask still lands and the reply matches what is really in Jobs.
  if (useJobRuntime && jobTools && (!body || made.length === 0)) {
    const manage = MANAGE_JOBS_RE.test(message)
    const parsed = manage ? null : parseScheduleRequest(message)
    if (parsed) {
      try {
        const existing = await jobTools.list()
        const already = existing.find((job) => {
          if (job.title !== parsed.title) return false
          return parsed.times.some((time) => {
            const [hour, minute] = time.split(':').map(Number)
            return job.hour === hour && job.minute === minute
          })
        })
        if (already) {
          made = [
            {
              id: already.id,
              title: already.title,
              role: already.role,
              when: `${cadenceWords(already)} (${already.timezone})`,
              nextRunAt: already.nextRunAt,
            },
          ]
          body = `The job is already set up: ${already.title}. Each run writes a draft for you to review. Nothing is posted or sent.`
          note = 'The job was already there, so I did not make a second one.'
        } else {
          emit({ key: 'job-start', label: 'Creating a scheduled job', agentId })
          const created = await jobTools.create(parsed)
          made = created
          emit({
            key: 'job-done',
            label: created.length === 1 ? `Created job: ${created[0].title}` : `Created ${created.length} jobs`,
            agentId,
          })
          body = [
            `I read the schedule in your message and set up ${created.length === 1 ? 'the job' : 'the jobs'}:`,
            ...created.map((job) => `- ${job.title} - ${job.when}`),
            'Each run writes a draft for you to review. Nothing is posted or sent.',
          ].join('\n')
          note = 'I read the schedule from your message and created it, so the reply matches Jobs.'
        }
      } catch (error) {
        body = `I could not set that up: ${error instanceof Error ? error.message : 'unknown error'}.`
      }
    } else if (!body) {
      body = 'I can set that up. Give me a day and a time, for example “every day at 09:00 UTC”.'
    }
  }

  if (!body) {
    const why = aiEnabled() ? aiFailures() : []
    if (why.length) note = why.map((item) => `${item.provider}: ${item.message}`).join(' · ')

    const needed = String(agent.role) === 'cmo' ? suggestedRole(message) : null
    if (needed) {
      const role = ROLE_MAP[needed]
      const playbook = role?.playbooks[0]
      const specialists = await sql`
        select id, name from agents
        where user_id = ${me.id} and role = ${needed}
        limit 1
      `
      const specialist = specialists[0]

      if (specialist && role && playbook) {
        emit({
          key: 'handoff',
          label: `Handing the brief to ${String(specialist.name)}`,
          agentId: String(specialist.id),
        })
        const built = buildPlaybook(playbook.id, {
          company: me.company,
          agentName: String(specialist.name),
        })
        if (built) {
          const note = `${String(specialist.name)} picked up the brief from ${String(agent.name)} and pulled ${playbook.title}.`
          const inserted = await sql`
            insert into documents (user_id, agent_id, title, kind, body)
            values (${me.id}, ${String(specialist.id)}, ${playbook.title}, ${playbook.id}, ${built.body})
            returning id, created_at
          `
          await sql`
            insert into messages (agent_id, author, body)
            values (${String(specialist.id)}, 'agent', ${note})
          `
          emit({
            key: 'specialist-done',
            label: `${String(specialist.name)} pulled ${playbook.title}`,
            agentId: String(specialist.id),
          })
          body = `I am handing this to ${String(specialist.name)}, our ${role.title}. ${String(specialist.name)} will pull ${playbook.title}.`
          handoff = { name: String(specialist.name), role: role.title, title: playbook.title }
          delegate = {
            agentId: String(specialist.id),
            role: needed,
            message: note,
            doc: {
              id: String(inserted[0].id),
              agentId: String(specialist.id),
              title: playbook.title,
              kind: playbook.id,
              body: built.body,
              createdAt: new Date(String(inserted[0].created_at)).toISOString(),
            },
          }
        }
      } else if (role) {
        body = `This needs a ${role.title}, but that desk is not on the floor yet.`
      }
    }

    if (!body) {
      emit({ key: 'house', label: 'Writing a house reply', agentId })
      body = reply({
        roleSlug: String(agent.role),
        message,
        company: me.company,
      })
    }
  }

  // After a while, a quiet optional nudge. The reply is already written;
  // the button opens the brand panel and the owner can ignore it.
  const brandThinForWriting = !brand || brandEmpty(brand) || !brandComplete(brand)
  if (brandThinForWriting && (WORK_RE.test(message) || useDraftRuntime || useJobRuntime)) {
    const nudged = await sql`
      select 1 from messages m
      join conversations c on c.id = m.conversation_id
      where c.user_id = ${me.id} and m.author = 'agent' and m.body like ${'%' + BRAND_NUDGE_TEXT + '%'}
      limit 1
    `
    if (!nudged.length) {
      const usageRows = await sql`
        select count(*)::int as total from messages
        where agent_id = ${agentId} and author = 'you'
      `
      const usedBefore = Number(usageRows[0]?.total ?? 0)
      if (usedBefore >= BRAND_NUDGE_AFTER) {
        body = `${body}\n\n${BRAND_NUDGE_TEXT}`
        action = { type: 'brand', label: 'Set up brand' }
      }
    }
  }

  body = stripEmDashes(body)
  emit({ key: 'saved', label: 'Saving to the thread' })

  await sql`
    insert into messages (agent_id, conversation_id, author, body)
    values (${String(agent.id)}, ${conversationId}, 'you', ${message})
  `
  await sql`
    insert into messages (agent_id, conversation_id, author, body)
    values (${String(agent.id)}, ${conversationId}, 'agent', ${body})
  `
  await sql`
    update conversations
    set title = case when title = 'New chat' then ${message.slice(0, 60)} else title end,
        updated_at = now()
    where id = ${conversationId} and user_id = ${me.id}
  `

  const words = message.split(/\s+/).filter(Boolean).length
  const trail: { key: string; label: string; detail?: string }[] = [
    { key: 'read', label: 'Read your brief', detail: `${words} word${words === 1 ? '' : 's'}` },
  ]
  if (usedAi) {
    trail.push({
      key: 'model',
      label: 'Reasoned with the model',
      detail: aiMs === null ? modelLabel : `${(aiMs / 1000).toFixed(1)} s · ${modelLabel}`,
    })
  }
  if (handoff) {
    trail.push({ key: 'handoff', label: `Handed to ${handoff.name}`, detail: `${handoff.role} · “${handoff.title}”` })
  }
  if (!usedAi) {
    trail.push({
      key: 'house',
      label: 'House reply',
      detail: note ? 'the model did not answer' : 'no model connected',
    })
  }
  trail.push({ key: 'saved', label: 'Saved to the thread' })

  return ok({
    body,
    delegate,
    note,
    trail,
    usedAi,
    ms: Date.now() - started,
    conversationId,
    action,
    created: made,
    jobs: jobTools ? await jobTools.list() : [],
    createdDrafts: draftsMade,
    drafts: brandId ? await loadDrafts(sql, me.id, brandId) : [],
  })
}

/** Stream real progress lines as NDJSON, then the final result. */
function streamChat(payload: Payload): Response {
  const encoder = new TextEncoder()
  let open = true
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (value: Record<string, unknown>) => {
        if (!open) return
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`))
        } catch {
          open = false
        }
      }
      const emit: ProgressEmit = (event) => send({ progress: event })
      try {
        const response = await runChat(payload, emit)
        const data = (await response.json()) as Record<string, unknown>
        send(data)
      } catch (error) {
        console.error(`chat stream failed: ${dbFailureText(dbFailure(error))}`)
        send({ ok: false, error: 'The office could not finish that just now. Try again.' })
      } finally {
        open = false
        try {
          controller.close()
        } catch {
          // The client closed the stream first.
        }
      }
    },
    cancel() {
      open = false
    },
  })
  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      'X-Accel-Buffering': 'no',
    },
  })
}

export async function POST(request: Request) {
  let payload: Payload
  try {
    payload = (await request.json()) as Payload
  } catch {
    return bad('That request was malformed.')
  }

  if (!hasDb()) {
    return bad('The office database is not configured yet (DATABASE_URL).', 503)
  }

  try {
    await ensureSchema()
  } catch (error) {
    // The client keeps the plain message. The server log gets the cause.
    console.error(`action: the database schema check failed: ${dbFailureText(dbFailure(error))}`)
    return bad('The office database is not reachable yet. Try again in a moment.', 503)
  }

  const sql = db()

  switch (payload.type) {
    case 'signup': {
      const email = String(payload.email ?? '').trim().toLowerCase()
      const password = String(payload.password ?? '')
      const company = String(payload.company ?? '').trim().slice(0, 60) || 'Your Company'

      if (!EMAIL_RE.test(email)) return bad('That email address does not look right.')
      if (password.length < 8) return bad('Use at least 8 characters for the password.')

      const existing = await sql`select id from users where lower(email) = ${email} limit 1`
      if (existing.length) return bad('That email already has an office. Log in instead.')

      const hash = await hashPassword(password)
      const created = await sql`
        insert into users (email, password_hash, company)
        values (${email}, ${hash}, ${company})
        returning id
      `
      const userId = String(created[0].id)

      const name = pickName('cmo', [])
      const agentRows = await sql`
        insert into agents (user_id, role, name, sprite)
        values (${userId}, 'cmo', ${name}, 0)
        returning id
      `
      const agentId = String(agentRows[0].id)
      // The intro belongs to a fresh conversation, so the first message names
      // the chat instead of landing in a migrated "Earlier chat".
      const conversationRows = await sql`
        insert into conversations (user_id, agent_id, title)
        values (${userId}, ${agentId}, 'New chat')
        returning id
      `
      await sql`
        insert into messages (agent_id, conversation_id, author, body)
        values (${agentId}, ${String(conversationRows[0].id)}, 'agent', ${intro('cmo', company)})
      `
      // The whole team is already on the floor, and the company gets its first brand.
      await ensureRoster(sql, userId)
      await brandListStore(sql).create(userId, { name: company }, new Date())

      await createSession(userId)
      return ok({ agentId })
    }

    case 'login': {
      const email = String(payload.email ?? '').trim().toLowerCase()
      const password = String(payload.password ?? '')
      if (!email || !password) return bad('Fill in both fields.')

      const rows = await sql`select id, password_hash from users where lower(email) = ${email} limit 1`
      const row = rows[0]
      if (!row) return bad('No office for that email. Sign up instead.')

      const valid = await verifyPassword(password, String(row.password_hash))
      if (!valid) return bad('That password does not match.')

      await createSession(String(row.id))
      return ok()
    }

    case 'logout': {
      await destroySession()
      return ok()
    }

    case 'profile-save': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const profile = sanitiseProfile(payload)
      const complete = payload.complete === false ? false : profileComplete(profile)
      const rows = await sql`
        insert into office_profiles (
          user_id, website, sells, audience, pain, stage, goal, channels, budget, traction, voice, competitors, complete
        )
        values (
          ${me.id}, ${profile.website}, ${profile.sells}, ${profile.audience}, ${profile.pain}, ${profile.stage},
          ${profile.goal}, ${profile.channels}, ${profile.budget}, ${profile.traction}, ${profile.voice},
          ${profile.competitors}, ${complete}
        )
        on conflict (user_id) do update set
          website = excluded.website,
          sells = excluded.sells,
          audience = excluded.audience,
          pain = excluded.pain,
          stage = excluded.stage,
          goal = excluded.goal,
          channels = excluded.channels,
          budget = excluded.budget,
          traction = excluded.traction,
          voice = excluded.voice,
          competitors = excluded.competitors,
          complete = excluded.complete,
          updated_at = now()
        returning website, sells, audience, pain, stage, goal, channels, budget, traction, voice, competitors, complete, updated_at
      `
      const saved = profileFromRow(rows[0])

      // A new account needs a brand so the CMO can write drafts for it. The
      // first brief is filled from the onboarding answers, once, while blank.
      if (saved) {
        const brands = brandListStore(sql)
        const active = await brands.list(me.id)
        if (!active.length) {
          const made = await brands.create(
            me.id,
            { name: me.company, does: saved.sells, audience: saved.audience, voice: saved.voice },
            new Date(),
          )
          await brands.select(me.id, made.id)
        } else if (saved.sells || saved.audience || saved.voice) {
          const brand = await currentBrand(sql, me.id)
          const blank =
            brand && !brand.does.trim() && !brand.audience.trim() && !brand.voice.trim() && !brand.offer.trim()
          if (brand && blank) {
            await brandStore(sql).save(
              me.id,
              brand.id,
              {
                name: brand.name.trim() && brand.name !== 'Untitled brand' ? brand.name : me.company,
                does: saved.sells,
                audience: saved.audience,
                voice: saved.voice,
                offer: brand.offer,
                proof: brand.proof,
                banned: brand.banned,
                sample: brand.sample,
                channelNotes: brand.channelNotes,
              },
              new Date(),
            )
          }
        }
      }

      return ok({ profile: saved })
    }

    case 'new-chat': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const agentId = String(payload.agentId ?? '')
      if (!UUID_RE.test(agentId)) return bad('That desk is empty.', 404)

      const agents = await sql`
        select id from agents
        where id = ${agentId} and user_id = ${me.id}
        limit 1
      `
      if (!agents[0]) return bad('That desk is empty.', 404)

      const created = await sql`
        insert into conversations (user_id, agent_id, title)
        values (${me.id}, ${agentId}, 'New chat')
        returning id, agent_id, title, created_at, updated_at
      `
      const row = created[0]
      return ok({
        conversation: {
          id: String(row.id),
          agentId: String(row.agent_id),
          title: String(row.title),
          createdAt: new Date(String(row.created_at)).toISOString(),
          updatedAt: new Date(String(row.updated_at)).toISOString(),
        },
      })
    }

    case 'chat': {
      if (payload.stream === true) return streamChat(payload)
      return runChat(payload)
    }

    case 'video-brief': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const editorId = String(payload.agentId ?? '')
      const mediaId = String(payload.mediaId ?? '')
      if (!UUID_RE.test(editorId) || !UUID_RE.test(mediaId)) return bad('That clip is not in the studio.', 404)

      const editorRows = await sql`
        select id, role, name from agents
        where id = ${editorId} and user_id = ${me.id}
        limit 1
      `
      const editor = editorRows[0]
      if (!editor || String(editor.role) !== 'video') return bad('This clip needs the Video Editor.')

      const clipRows = await sql`
        select name, seconds, width, height from media
        where id = ${mediaId} and user_id = ${me.id} and complete = true
        limit 1
      `
      const clip = clipRows[0]
      if (!clip) return bad('That clip is not in the studio.', 404)

      const facts = {
        name: String(clip.name),
        seconds: clip.seconds === null || clip.seconds === undefined ? null : Number(clip.seconds),
        width: clip.width === null || clip.width === undefined ? null : Number(clip.width),
        height: clip.height === null || clip.height === undefined ? null : Number(clip.height),
      }

      let doc = buildEditBrief({ company: me.company, agentName: String(editor.name), clip: facts })

      // The editor never sees the file itself, so the brief works from its real
      // length and shape and never claims what happens inside a shot.
      if (aiEnabled()) {
        try {
          const ai = await aiDocument({
            person: { id: String(editor.id), role: 'video', name: String(editor.name) },
            company: me.company,
            brand: await currentBrand(sql, me.id),
            prompt: [
              `A client uploaded a clip called "${facts.name}".`,
              facts.seconds ? `It runs ${Math.round(facts.seconds)} seconds.` : 'Its length could not be read.',
              facts.width && facts.height ? `It is ${facts.width}×${facts.height}.` : 'Its dimensions could not be read.',
              'You cannot watch the file, so never describe what happens inside a shot.',
              'Write the edit plan the client can run against this clip: what to do with the first three seconds, the cut structure with timecodes for a clip this long, captions, sound, deliverables and a pre-export checklist.',
              `Start with one H1 title, for example "Edit plan · ${facts.name}".`,
            ].join(' '),
            fallbackTitle: doc.title,
          })
          if (ai) doc = ai
        } catch (error) {
          console.error('Video brief failed:', error instanceof Error ? error.message : 'unknown error')
        }
      }

      const inserted = await sql`
        insert into documents (user_id, agent_id, title, kind, body)
        values (${me.id}, ${String(editor.id)}, ${doc.title}, 'video-brief', ${doc.body})
        returning id, created_at
      `
      const note = `${String(editor.name)} cut a plan for ${facts.name} and left it in the studio.`
      await sql`
        insert into messages (agent_id, author, body)
        values (${String(editor.id)}, 'agent', ${note})
      `

      return ok({
        message: note,
        agent: { id: String(editor.id), name: String(editor.name) },
        doc: {
          id: String(inserted[0].id),
          agentId: String(editor.id),
          title: doc.title,
          kind: 'video-brief',
          body: doc.body,
          createdAt: new Date(String(inserted[0].created_at)).toISOString(),
        },
      })
    }

    case 'approve': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const drivenId = String(payload.agentId ?? '')
      if (!UUID_RE.test(drivenId)) return bad('That desk is empty.', 404)

      const rows = await sql`
        update agents set approved = ${payload.approved !== false}
        where id = ${drivenId} and user_id = ${me.id}
        returning approved
      `
      if (!rows.length) return bad('That desk is empty.', 404)
      return ok({ approved: Boolean(rows[0].approved) })
    }

    case 'pause': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const pausedId = String(payload.agentId ?? '')
      if (!UUID_RE.test(pausedId)) return bad('That desk is empty.', 404)

      const rows = await sql`
        update agents set paused = ${payload.paused !== false}
        where id = ${pausedId} and user_id = ${me.id}
        returning paused
      `
      if (!rows.length) return bad('That desk is empty.', 404)
      return ok({ paused: Boolean(rows[0].paused) })
    }

    case 'playbook': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const playbookAgentId = String(payload.agentId ?? '')
      if (!UUID_RE.test(playbookAgentId)) return bad('That desk is empty.', 404)

      const agents = await sql`
        select id, role, name from agents
        where id = ${playbookAgentId} and user_id = ${me.id}
        limit 1
      `
      const agent = agents[0]
      if (!agent) return bad('That desk is empty.', 404)

      // One brief for this turn: the CMO and any specialist it calls read it.
      // It is the brand on screen, not another brand the owner also runs.
      const current = await currentBrand(sql, me.id)
      const brand = current
      const brandId = current?.id ?? null

      const role = ROLE_MAP[String(agent.role)]
      const playbook = role?.playbooks.find((item) => item.id === String(payload.playbookId ?? ''))
      if (!role || !playbook) return bad('That playbook is not on this desk.')

      const built = buildPlaybook(playbook.id, {
        company: me.company,
        agentName: String(agent.name),
      })
      if (!built) return bad('That playbook could not be pulled right now.')

      const inserted = await sql`
        insert into documents (user_id, agent_id, title, kind, body)
        values (${me.id}, ${String(agent.id)}, ${playbook.title}, ${playbook.id}, ${built.body})
        returning id, created_at
      `

      return ok({
        doc: {
          id: String(inserted[0].id),
          agentId: String(agent.id),
          title: playbook.title,
          kind: playbook.id,
          body: built.body,
          createdAt: new Date(String(inserted[0].created_at)).toISOString(),
        },
      })
    }

    case 'style': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const styleAgentId = String(payload.agentId ?? '')
      if (!UUID_RE.test(styleAgentId)) return bad('That desk is empty.', 404)

      const rows = await sql`
        select id, name, sprite from agents
        where id = ${styleAgentId} and user_id = ${me.id}
        limit 1
      `
      const agent = rows[0]
      if (!agent) return bad('That desk is empty.', 404)

      let name = String(agent.name)
      let sprite = agent.sprite === null || agent.sprite === undefined ? null : Number(agent.sprite)

      if (payload.name !== undefined) {
        const nextName = String(payload.name)
          .replace(/[\u0000-\u001f]/g, '')
          .trim()
          .slice(0, 24)
        if (nextName.length < 2) return bad('Give that agent a name of at least 2 characters.')
        name = nextName
      }

      if (payload.sprite !== undefined) {
        const nextSprite = Number(payload.sprite)
        if (!Number.isInteger(nextSprite) || nextSprite < 0 || nextSprite > 8) {
          return bad('Pick one of the nine characters.')
        }
        sprite = nextSprite
      }

      await sql`
        update agents set name = ${name}, sprite = ${sprite}
        where id = ${styleAgentId} and user_id = ${me.id}
      `

      return ok({ name, sprite })
    }

    case 'job-status': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const jobId = String(payload.jobId ?? '')
      const status = payload.status === 'paused' ? 'paused' : 'active'
      if (!UUID_RE.test(jobId)) return bad('That job is not here.', 404)

      const rows = await sql`
        update jobs set status = ${status}
        where id = ${jobId} and user_id = ${me.id}
        returning id, status
      `
      if (!rows.length) return bad('That job is not here.', 404)
      return ok({ status: String(rows[0].status) })
    }

    case 'job-delete': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const jobId = String(payload.jobId ?? '')
      if (!UUID_RE.test(jobId)) return bad('That job is not here.', 404)

      const rows = await sql`delete from jobs where id = ${jobId} and user_id = ${me.id} returning id`
      if (!rows.length) return bad('That job is not here.', 404)
      return ok()
    }

    /** Approve means the owner read it and said yes. It records that, nothing more. */
    case 'draft-status': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const draftId = String(payload.draftId ?? '')
      if (!UUID_RE.test(draftId)) return bad('That draft is not here.', 404)
      const status: DraftStatus = payload.status === 'approved' ? 'approved' : 'draft'
      const store = draftStore(sql)
      const draft =
        status === 'approved' ? await approveDraft(store, me.id, draftId) : await reopenDraft(store, me.id, draftId)
      if (!draft) return bad('That draft is not here.', 404)
      return ok({ draft })
    }

    case 'draft-save': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const draftId = String(payload.draftId ?? '')
      if (!UUID_RE.test(draftId)) return bad('That draft is not here.', 404)
      const title = String(payload.title ?? '').trim().slice(0, 120)
      const body = String(payload.body ?? '').trim().slice(0, 20_000)
      if (title.length < 3) return bad('The title needs at least 3 characters.')
      if (!body) return bad('The draft needs some text.')

      const store = draftStore(sql)
      const before = await store.get(me.id, draftId)
      if (!before) return bad('That draft is not here.', 404)

      let draft = await store.update(me.id, draftId, { title, body }, new Date())
      if (!draft) return bad('That draft is not here.', 404)
      // Approve points at the text the owner read. New text needs a new yes.
      if (before.status === 'approved' && (before.title !== title || before.body !== body)) {
        draft = (await reopenDraft(store, me.id, draftId)) ?? draft
      }
      return ok({ draft })
    }

    /** Remove one draft for good. The owner confirms in the panel first. */
    case 'draft-delete': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const draftId = String(payload.draftId ?? '')
      if (!UUID_RE.test(draftId)) return bad('That draft is not here.', 404)

      const rows = await sql`
        delete from drafts
        where id = ${draftId} and user_id = ${me.id}
        returning id
      `
      if (!rows.length) return bad('That draft is not here.', 404)
      return ok({ deleted: draftId })
    }

    /** One brief per owner. The panel saves the whole form at once. */
    case 'brand-save': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const current = await currentBrand(sql, me.id)
      if (!current) return bad('Make a brand first.', 404)

      const store = brandStore(sql)
      const saved = await saveBrand(store, me.id, current.id, {
        name: payload.name,
        does: payload.does,
        audience: payload.audience,
        voice: payload.voice,
        offer: payload.offer,
        proof: payload.proof,
        banned: payload.banned,
        sample: payload.sample,
        channelNotes: payload.channelNotes,
      })
      return ok({ brand: saved, versions: await store.versions(me.id, current.id) })
    }

    /** An old brief comes back as a new version. Nothing is deleted. */
    case 'brand-restore': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const versionId = String(payload.versionId ?? '')
      if (!UUID_RE.test(versionId)) return bad('That version is not here.', 404)

      const current = await currentBrand(sql, me.id)
      if (!current) return bad('Make a brand first.', 404)

      const store = brandStore(sql)
      const brand = await restoreBrand(store, me.id, current.id, versionId)
      if (!brand) return bad('That version is not here.', 404)
      return ok({ brand, versions: await store.versions(me.id, current.id) })
    }

    /** A new brand. A name alone is enough; the brief may stay empty. */
    case 'brand-create': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      try {
        const brands = brandListStore(sql)
        const made = await createBrandFromForm(brands, me.id, {
          name: payload.name,
          does: payload.does,
          audience: payload.audience,
          voice: payload.voice,
          offer: payload.offer,
          proof: payload.proof,
          banned: payload.banned,
          sample: payload.sample,
          channelNotes: payload.channelNotes,
        })
        await brands.select(me.id, made.id)
        const slice = await loadBrandSlice(sql, me.id, typeof payload.month === 'string' ? payload.month : null)
        return ok({ brandId: made.id, ...slice })
      } catch (error) {
        return bad(error instanceof Error ? error.message : 'The brand was not made.')
      }
    }

    /** The switcher. The choice is remembered for this owner. */
    case 'brand-select': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const brandId = String(payload.brandId ?? '')
      if (!UUID_RE.test(brandId)) return bad('That brand is not here.', 404)

      const picked = await brandListStore(sql).select(me.id, brandId)
      if (!picked) return bad('That brand is not here.', 404)

      const slice = await loadBrandSlice(sql, me.id, typeof payload.month === 'string' ? payload.month : null)
      return ok({ brandId: picked.id, ...slice })
    }

    /** Archive hides a brand and keeps every job, draft and version. */
    case 'brand-archive': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const brandId = String(payload.brandId ?? '')
      if (!UUID_RE.test(brandId)) return bad('That brand is not here.', 404)

      const brands = brandListStore(sql)
      const archived = await brands.archive(me.id, brandId, new Date())
      if (!archived) return bad('That brand is not here.', 404)

      // If the current brand just went away, point the owner at another one.
      const active = await brands.list(me.id)
      const next = active[0]?.id ?? null
      if (next) await brands.select(me.id, next)

      const slice = await loadBrandSlice(sql, me.id, typeof payload.month === 'string' ? payload.month : null)
      return ok({ archived: archived.id, current: next, ...slice })
    }

    /** Put an archived brand back in the list. Its work never left. */
    case 'brand-unarchive': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const brandId = String(payload.brandId ?? '')
      if (!UUID_RE.test(brandId)) return bad('That brand is not here.', 404)

      const restored = await brandListStore(sql).restore(me.id, brandId)
      if (!restored) return bad('That brand is not here.', 404)

      const slice = await loadBrandSlice(sql, me.id, typeof payload.month === 'string' ? payload.month : null)
      return ok({ brandId: restored.id, ...slice })
    }

    /** The month grid for the current brand. */
    case 'calendar-month': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const current = await currentBrand(sql, me.id)
      if (!current) return ok({ calendarMonth: readMonth(null), calendarDrafts: [], calendarTotal: 0 })

      const payloadOut = await calendarPayload(sql, me.id, current.id, payload.month)
      return ok({ ...payloadOut })
    }

    /** Move one day's drafts to another day. A sent draft never moves. */
    case 'draft-move': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const current = await currentBrand(sql, me.id)
      if (!current) return bad('Make a brand first.', 404)

      const day = String(payload.day ?? '')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return bad('That day is not here.')

      const ids = (Array.isArray(payload.draftIds) ? payload.draftIds : [payload.draftId])
        .map((value) => String(value ?? ''))
        .filter((value) => UUID_RE.test(value))
      if (!ids.length) return bad('That draft is not here.', 404)

      const store = draftStore(sql)
      const timezone = safeZone(payload.timeZone, await brandTimezone(sql, me.id, current.id))
      const moves: { id: string; plannedAt: string }[] = []

      for (const id of ids) {
        const draft = await store.get(me.id, id)
        if (!draft || draft.brandId !== current.id) continue
        if (!canMove(draft)) continue
        const plannedAt = movedPlannedAt(draft, day, timezone)
        if (plannedAt) moves.push({ id: draft.id, plannedAt })
      }

      if (moves.length) await rescheduleDrafts(sql, me.id, current.id, moves)
      return ok({
        moved: moves.length,
        moves,
        ...(await calendarPayload(sql, me.id, current.id, payload.month)),
      })
    }

    /** Read a site into the form. Never saves. */
    case 'brand-import': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      try {
        const draft = await importBrandFromSite(String(payload.url ?? ''))
        return ok({ draft })
      } catch (error) {
        return bad(error instanceof Error ? error.message : 'The site could not be read.')
      }
    }

    /** Queue one approved draft, then send it through the same tick. */
    case 'draft-publish': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const draftId = String(payload.draftId ?? '')
      if (!UUID_RE.test(draftId)) return bad('That draft is not here.', 404)

      const store = draftStore(sql)
      const existing = await store.get(me.id, draftId)
      if (!existing) return bad('That draft is not here.', 404)

      const destination = String(payload.destination ?? existing.destination ?? '').trim()
      const queued = await queueDraft(publishStore(sql), { userId: me.id, id: draftId, destination })
      if (!queued.ok) return bad(queued.error)

      // The tick claims the row before it sends, so a second click or a cron
      // cannot send the same draft twice.
      const report = await tickNow({ publishOnly: true })
      const draft = await store.get(me.id, draftId)
      return ok({ draft: draft ?? queued.draft, report })
    }

    case 'decor': {
      const me = await currentUser()
      if (!me) return bad('Your session expired. Log in again.', 401)

      const raw = Array.isArray(payload.sets) ? payload.sets : []
      const sets = Array.from(
        new Set(raw.map((item) => String(item)).filter((id) => DECOR_IDS.includes(id))),
      )

      await sql`
        insert into office_settings (user_id, decor)
        values (${me.id}, ${JSON.stringify(sets)})
        on conflict (user_id) do update set decor = excluded.decor, updated_at = now()
      `

      return ok({ decor: sets })
    }

    default:
      return bad('Unknown request.')
  }
}
