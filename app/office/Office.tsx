'use client'

import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { AgentSprite } from '@/components/AgentSprite'
import { OfficeChat } from '@/components/OfficeChat'
import { RunTrace } from '@/components/RunTrace'
import type { LiveWork, TeamAgent } from '@/components/RunProgress'
import { OfficeRadio } from '@/components/OfficeRadio'
import { Onboarding } from '@/components/Onboarding'
import { PixelOffice, SPOTS } from '@/components/PixelOffice'
import { Rich } from '@/components/Rich'
import { Thinking } from '@/components/Thinking'
import { DECOR_SETS } from '@/lib/decor'
import { MAX_CLIP_BYTES, CHUNK_BYTES, aspectLabel, formatBytes, formatSeconds } from '@/lib/media'
import { ROLE_MAP } from '@/lib/roles'
import { cadenceWords, plainTime, zonedWords } from '@/lib/jobs'
import { channelLabel, csvFromMarkdown, draftFileName, type DraftChannel } from '@/lib/drafts'
import {
  WEEKDAYS,
  calendarByDay,
  calendarDrafts,
  calendarLine,
  canMove,
  dayKeyOfDate,
  draftsByDay,
  itemChannel,
  monthCounts,
  monthGrid,
  monthKeyOfDate,
  monthTitle,
  readMonth,
  shiftMonth,
  type CalendarDraft,
} from '@/lib/calendar'
import {
  BRAND_LIMITS,
  brandComplete,
  brandCredit,
  brandThin,
  cutFields,
  EMPTY_BRAND,
  mergeImportedBrief,
  type BrandProfile,
} from '@/lib/brand'
import type {
  AgentData,
  ConversationData,
  DocData,
  DraftData,
  JobData,
  JobRunData,
  MediaData,
  MessageData,
  OfficeData,
  OfficeProfileData,
} from '@/lib/types'

type Result = { ok: boolean; error?: string } & Record<string, unknown>
type WorkMode = 'brief' | 'research'

/** Mirrors the server rule: a link or a lookup gets the web tools. */
const RESEARCH_RE = /(https?:\/\/\S+|\b(look up|search the web|google|browse|visit|open the (site|page|link)|check (their|the|our) (site|website|pricing|page))\b)/i
export type Panel = 'studio' | 'team' | 'settings' | 'jobs' | 'drafts' | 'calendar' | 'connections' | 'brand' | null

/** The panels that have a real address. */
const PANEL_PATHS: Record<Exclude<Panel, null>, string> = {
  studio: '/office',
  team: '/office',
  settings: '/office',
  jobs: '/office/jobs',
  drafts: '/office/drafts',
  calendar: '/office/calendar',
  connections: '/office/connections',
  brand: '/office/brand',
}

function panelFromPath(pathname: string): Panel {
  const match = /^\/office\/(jobs|drafts|calendar|connections|brand)\/?$/.exec(pathname)
  return (match?.[1] as Panel | undefined) ?? null
}
/** A job line under a reply, in the shape the chat card needs. */
type JobCard = { id: string; title: string; when: string }
type DraftCard = { id: string; title: string; channel: string }
type DraftFilter = 'all' | 'draft' | 'approved'
type View = 'office' | 'chat'
type Handoff = { agentId: string; role: string; message: string; doc?: DocData }
type QueuedPrompt = { id: string; text: string }
type TrailStep = { key: string; label: string; detail?: string }
type ReplyMeta = { ms: number | null; usedAi: boolean; trail: TrailStep[]; note: string | null }
type AiCheck = {
  ok: boolean
  provider: string | null
  model: string | null
  ms: number | null
  sample: string | null
  error: string | null
  tried: { provider: string; message: string }[]
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const step = 0x8000
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...Array.from(bytes.subarray(i, i + step)))
  }
  return btoa(binary)
}

/** Read the real length and shape of the file before it leaves the machine. */
function probeVideo(file: File): Promise<{ seconds: number | null; width: number | null; height: number | null }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file)
    const video = document.createElement('video')
    let settled = false
    const finish = (value: { seconds: number | null; width: number | null; height: number | null }) => {
      if (settled) return
      settled = true
      URL.revokeObjectURL(url)
      resolve(value)
    }
    video.preload = 'metadata'
    video.onloadedmetadata = () =>
      finish({
        seconds: Number.isFinite(video.duration) && video.duration > 0 ? video.duration : null,
        width: video.videoWidth || null,
        height: video.videoHeight || null,
      })
    video.onerror = () => finish({ seconds: null, width: null, height: null })
    window.setTimeout(() => finish({ seconds: null, width: null, height: null }), 4000)
    video.src = url
  })
}

async function call(payload: Record<string, unknown>, signal?: AbortSignal): Promise<Result> {
  try {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal,
    })
    return (await response.json()) as Result
  } catch {
    if (signal?.aborted) return { ok: false, aborted: true, error: 'Stopped.' }
    return { ok: false, error: 'The office is not reachable right now.' }
  }
}

type ProgressEvent = { key: string; label: string; agentId?: string }

/** A chat turn streams real progress lines, then one final result line. */
async function callChat(
  payload: Record<string, unknown>,
  signal: AbortSignal | undefined,
  onProgress: (event: ProgressEvent) => void,
): Promise<Result> {
  try {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, stream: true }),
      signal,
    })
    if (!response.ok) {
      const text = await response.text().catch(() => '')
      try {
        return JSON.parse(text) as Result
      } catch {
        return { ok: false, error: 'The office is not reachable right now.' }
      }
    }
    if (!response.body) return (await response.json()) as Result

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    let final: Result | null = null

    const take = (line: string) => {
      const trimmed = line.trim()
      if (!trimmed) return
      try {
        const data = JSON.parse(trimmed) as Result & {
          progress?: { key?: unknown; label?: unknown; agentId?: unknown }
        }
        if (data.progress && typeof data.progress === 'object') {
          const key = typeof data.progress.key === 'string' ? data.progress.key : ''
          const label = typeof data.progress.label === 'string' ? data.progress.label : ''
          const agentId = typeof data.progress.agentId === 'string' ? data.progress.agentId : undefined
          if (key && label) onProgress({ key, label, agentId })
          return
        }
        if (typeof data.ok === 'boolean') final = data
      } catch {
        // Ignore a broken progress line; the final line carries the result.
      }
    }

    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      let newline = buffer.indexOf('\n')
      while (newline >= 0) {
        take(buffer.slice(0, newline))
        buffer = buffer.slice(newline + 1)
        newline = buffer.indexOf('\n')
      }
    }
    buffer += decoder.decode()
    if (buffer.trim()) take(buffer)
    if (final) return final
    if (signal?.aborted) return { ok: false, aborted: true, error: 'Stopped.' }
    return { ok: false, error: 'The office stopped before it finished. Try again.' }
  } catch {
    if (signal?.aborted) return { ok: false, aborted: true, error: 'Stopped.' }
    return { ok: false, error: 'The office is not reachable right now.' }
  }
}

/** The brand form: one field at a time, each with the line that explains it. */
const BRAND_FIELDS: { key: keyof BrandProfile; label: string; help: string; rows: number }[] = [
  {
    key: 'name',
    label: 'Brand name',
    help: 'Used on every draft: “Written with …’s brief”.',
    rows: 0,
  },
  {
    key: 'does',
    label: 'What the company does',
    help: 'One line. Every agent opens with this.',
    rows: 0,
  },
  {
    key: 'audience',
    label: 'Audience (ICP)',
    help: 'Who the writing is for. Agents use it to decide what matters.',
    rows: 0,
  },
  {
    key: 'voice',
    label: 'Voice rules',
    help: 'Do’s and don’ts, one per line. Every agent follows them.',
    rows: 3,
  },
  {
    key: 'offer',
    label: 'Offer or products',
    help: 'What the brand sells. Drives every call to action.',
    rows: 3,
  },
  {
    key: 'proof',
    label: 'Proof points',
    help: 'The only numbers an agent may quote. One per line.',
    rows: 3,
  },
  {
    key: 'banned',
    label: 'Banned words',
    help: 'Words and phrases no agent may use. Comma separated.',
    rows: 2,
  },
  {
    key: 'sample',
    label: 'A sample of good writing',
    help: 'Every agent copies its rhythm and length. The first 600 characters go into the prompt.',
    rows: 4,
  },
  {
    key: 'channelNotes',
    label: 'Channel notes',
    help: 'One line per channel, e.g. “linkedin: 2 short paragraphs, no hashtags”. Only the line for the channel is used.',
    rows: 4,
  },
]

/** One day of the calendar: Thu 11 Dec. */
function dayWords(key: string): string {
  const [year, month, day] = key.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  if (Number.isNaN(date.getTime())) return key
  return date.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** History rows are short: 11 Mar, 14:20. */
function savedWords(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'Saved'
  return date.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** A created time in the owner's own zone, short and plain. */
function whenWords(iso: string | null): string {
  if (!iso) return '-'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

/** The state on a draft. Approval is the only state a draft has here. */
function draftState(draft: DraftData): string {
  return draft.status === 'approved' ? 'Approved' : 'Draft'
}

/** One line about a run: a draft, a failure, or work in progress. */
function runLine(run: JobRunData): string {
  const late = run.late ? 'Late · ' : ''
  if (run.status === 'failed') return `${late}Failed: ${(run.error ?? 'unknown error').slice(0, 100)}`
  if (run.status === 'running') return `${late}Running now.`
  const text = (run.output ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^#+\s*/gm, '')
    .replace(/[*_`>]/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  return `${late}Draft: ${(text[0] ?? 'empty draft').slice(0, 100)}`
}

function Dot({ agent, working }: { agent: AgentData; working: boolean }) {
  const tone = agent.paused ? 'wait' : working ? 'busy' : 'idle'
  return <span className={`hq__dot hq__dot--${tone}`} aria-hidden="true" />
}

/** Only a live task counts as work. Everything else rests. */
function statusText(agent: AgentData, working: boolean): string {
  if (agent.paused) return 'Paused'
  return working ? 'Working' : 'Not working'
}

function timeAgo(value: string): string {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000))
  if (seconds < 60) return 'just now'
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.round(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

/** One idle frame of a character sheet, drawn as a CSS background. */
function CharThumb({ sheet, size = 18 }: { sheet: number | null; size?: number }) {
  const frame = sheet ?? 0
  const scale = size / 16
  return (
    <span
      className="hq__char"
      aria-hidden="true"
      style={{
        width: size,
        height: size * 2,
        backgroundImage: `url(/pixel-agents/characters/char-${frame}.png)`,
        backgroundSize: `${128 * scale}px ${96 * scale}px`,
        backgroundPosition: `${-7 * 16 * scale}px 0`,
      }}
    />
  )
}

export function Office({ data, initialPanel = null }: { data: OfficeData; initialPanel?: Panel }) {
  const router = useRouter()
  const [agents, setAgents] = useState<AgentData[]>(data.agents)
  const [messages, setMessages] = useState<MessageData[]>(data.messages)
  const [documents, setDocuments] = useState<DocData[]>(data.documents)
  const [jobs, setJobs] = useState<JobData[]>(data.jobs)
  const [openJob, setOpenJob] = useState<string | null>(null)
  const [openRun, setOpenRun] = useState<string | null>(null)
  const [jobCards, setJobCards] = useState<Record<string, JobCard[]>>({})
  const [drafts, setDrafts] = useState<DraftData[]>(data.drafts)
  const [draftCards, setDraftCards] = useState<Record<string, DraftCard[]>>({})
  const [openDraft, setOpenDraft] = useState<string | null>(null)
  const [draftFilter, setDraftFilter] = useState<DraftFilter>('all')
  const [editingDraft, setEditingDraft] = useState<string | null>(null)
  const [editBody, setEditBody] = useState('')
  const [copied, setCopied] = useState(false)
  const [brand, setBrand] = useState<BrandProfile | null>(data.brand)
  const [brandForm, setBrandForm] = useState<BrandProfile>(data.brand ?? EMPTY_BRAND)
  const [brandNote, setBrandNote] = useState('')
  const [brandBusy, setBrandBusy] = useState(false)
  const [brandVersions, setBrandVersions] = useState(data.brandVersions ?? [])
  const [brandView, setBrandView] = useState<string | null>(null)
  const [brandMode, setBrandMode] = useState<'edit' | 'new'>('edit')
  const [importUrl, setImportUrl] = useState('')
  const [importError, setImportError] = useState('')
  const [importBusy, setImportBusy] = useState(false)
  const [calendarMonth, setCalendarMonth] = useState(() => data.calendarMonth)
  const [calendarRows, setCalendarRows] = useState<DraftData[]>(data.calendarDrafts)
  const [calendarTotal, setCalendarTotal] = useState(data.calendarTotal)
  const [calendarDayKey, setCalendarDayKey] = useState<string | null>(null)
  const [calendarDrag, setCalendarDrag] = useState<string | null>(null)
  const [calendarOver, setCalendarOver] = useState<string | null>(null)
  const [calendarMove, setCalendarMove] = useState('')
  const [brandError, setBrandError] = useState('')
  const [brandList, setBrandList] = useState(data.brands)
  const [archivedList, setArchivedList] = useState(data.archivedBrands)
  const calendarUrlSeen = useRef(false)
  const [decor, setDecor] = useState<string[]>(data.decor)
  const [clips, setClips] = useState<MediaData[]>(data.media)
  const [conversations, setConversations] = useState<ConversationData[]>(data.conversations)
  const [company, setCompany] = useState<OfficeProfileData | null>(data.profile ?? null)
  // Onboarding runs once, at sign-up (/start). It never opens on its own here.
  const [brief, setBrief] = useState<'first' | 'edit' | null>(null)
  const [activeConversationId, setActiveConversationId] = useState<string | null>(() => {
    const cmoId = data.agents.find((agent) => agent.role === 'cmo')?.id
    return data.conversations.find((conversation) => conversation.agentId === cmoId)?.id ?? null
  })
  const [sideOpen, setSideOpen] = useState(false)
  const stopRef = useRef<AbortController | null>(null)
  const [uploading, setUploading] = useState<{ name: string; pct: number } | null>(null)
  const [dropping, setDropping] = useState(false)
  const [studioDoc, setStudioDoc] = useState<DocData | null>(null)
  const [check, setCheck] = useState<AiCheck | null>(null)
  const [sdkCheck, setSdkCheck] = useState<{ ok: boolean; ms: number | null; sample: string | null; tried: AiCheck['tried'] } | null>(null)
  const [toolsCheck, setToolsCheck] = useState<{ ok: boolean; called: boolean; ms: number | null; tried: AiCheck['tried'] } | null>(null)
  const [checking, setChecking] = useState(false)
  const [panel, setPanel] = useState<Panel>(initialPanel)
  // Chat is the product. The floor is one click away, not the front door.
  const [view, setView] = useState<View>('chat')
  const [meta, setMeta] = useState<Record<string, ReplyMeta>>({})
  const [profileId, setProfileId] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [chatError, setChatError] = useState('')
  const [failed, setFailed] = useState<{ id: string; text: string } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [live, setLive] = useState<LiveWork | null>(null)
  const [queuedPrompts, setQueuedPrompts] = useState<QueuedPrompt[]>([])
  const sendLock = useRef(false)
  const queueSeq = useRef(0)
  const [starter, setStarter] = useState<{ text: string; nonce: number } | null>(null)
  const [timeZone, setTimeZone] = useState<string | null>(null)
  const [calendarBusy, setCalendarBusy] = useState(false)
  const [confirmDeleteDraft, setConfirmDeleteDraft] = useState<string | null>(null)
  const [workMode, setWorkMode] = useState<WorkMode>('brief')
  const [delegate, setDelegate] = useState<{ agentId: string; nonce: number } | null>(null)
  // Who is on a task right now. The CMO does the work; a specialist is shown while a handoff runs.
  const [workingIds, setWorkingIds] = useState<string[]>([])
  const workingTimer = useRef<number | null>(null)

  function setWorking(ids: string[], holdMs = 0) {
    if (workingTimer.current) window.clearTimeout(workingTimer.current)
    workingTimer.current = null
    setWorkingIds(ids)
    if (holdMs > 0) {
      workingTimer.current = window.setTimeout(() => setWorkingIds([]), holdMs)
    }
  }

  useEffect(() => () => {
    if (workingTimer.current) window.clearTimeout(workingTimer.current)
  }, [])

  const isWorking = (agent: AgentData) => workingIds.includes(agent.id)
  // The room sits any agent with no task in the rest frame; the floor paints z's over them.
  const floorAgents = useMemo(
    () => agents.map((agent) => ({ ...agent, approved: agent.approved || !workingIds.includes(agent.id) })),
    [agents, workingIds],
  )

  const cmo = useMemo(() => agents.find((agent) => agent.role === 'cmo') ?? null, [agents])
  const team = useMemo<TeamAgent[]>(
    () =>
      agents.map((agent) => {
        const role = ROLE_MAP[agent.role]
        return {
          id: agent.id,
          name: agent.name,
          role: agent.role,
          title: role?.title ?? agent.role,
          color: role?.color ?? '#f2e0ce',
        }
      }),
    [agents],
  )
  const specialists = useMemo(() => agents.filter((agent) => agent.role !== 'cmo'), [agents])
  const cmoConversations = useMemo(
    () =>
      conversations
        .filter((conversation) => conversation.agentId === cmo?.id)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [cmo, conversations],
  )
  const cmoMessages = useMemo(
    () =>
      cmo
        ? messages.filter(
            (message) =>
              message.agentId === cmo.id &&
              (activeConversationId
                ? message.conversationId === activeConversationId
                : !message.conversationId),
          )
        : [],
    [cmo, messages, activeConversationId],
  )
  const profile = useMemo(
    () => (profileId ? agents.find((agent) => agent.id === profileId) ?? null : null),
    [agents, profileId],
  )
  const profileMessages = useMemo(
    () => (profile ? messages.filter((message) => message.agentId === profile.id && message.author === 'agent') : []),
    [profile, messages],
  )
  const profileDoc = useMemo(
    () => (profile ? documents.find((doc) => doc.agentId === profile.id) ?? null : null),
    [profile, documents],
  )
  const document = useMemo(
    () => (preview ? documents.find((doc) => doc.id === preview) ?? null : null),
    [documents, preview],
  )
  /** Agents added before characters were pickable wear the sheet for their desk. */
  const spriteOf = (agent: AgentData) => agent.sprite ?? agents.findIndex((item) => item.id === agent.id)

  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setPanel(null)
      setProfileId(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!cmo) return
    if (activeConversationId && cmoConversations.some((conversation) => conversation.id === activeConversationId)) {
      return
    }
    const latest = cmoConversations[0]
    if (latest) setActiveConversationId(latest.id)
  }, [cmo, cmoConversations, activeConversationId])

  function togglePanel(next: Exclude<Panel, null>) {
    setError('')
    setProfileId(null)
    setPanel((current) => (current === next ? null : next))
  }

  function showView(next: View) {
    setError('')
    setPanel(null)
    setProfileId(null)
    setView(next)
  }

  function openAgent(agent: AgentData) {
    setError('')
    if (agent.role === 'cmo') {
      setProfileId(null)
      setPanel(null)
      setView('chat')
      setSideOpen(false)
      return
    }
    setPanel(null)
    setView('office')
    setProfileId((current) => (current === agent.id ? null : agent.id))
  }

  async function newChat() {
    if (!cmo || busy) return
    setBusy('new-chat')
    setError('')
    const result = await call({ type: 'new-chat', agentId: cmo.id })
    setBusy(null)
    if (!result.ok) {
      setError(result.error ?? 'That chat could not start.')
      return
    }
    const conversation = result.conversation as ConversationData
    setConversations((prev) => [conversation, ...prev])
    setActiveConversationId(conversation.id)
    setPreview(null)
    setPanel(null)
    setProfileId(null)
    setSideOpen(false)
    setView('chat')
  }

  function openConversation(conversation: ConversationData) {
    setActiveConversationId(conversation.id)
    setPreview(null)
    setPanel(null)
    setProfileId(null)
    setSideOpen(false)
    setView('chat')
  }

  function queuePrompt(raw: string) {
    const value = raw.trim()
    if (!cmo || !value) return
    if (busy || sendLock.current) {
      queueSeq.current += 1
      setQueuedPrompts((prev) => [
        ...prev,
        { id: `queued-${Date.now()}-${queueSeq.current}`, text: value },
      ])
      return
    }
    void send(value)
  }

  function removeQueuedPrompt(id: string) {
    setQueuedPrompts((prev) => prev.filter((item) => item.id !== id))
  }

  function reorderQueuedPrompt(fromId: string, toId: string) {
    setQueuedPrompts((prev) => {
      const from = prev.findIndex((item) => item.id === fromId)
      const to = prev.findIndex((item) => item.id === toId)
      if (from < 0 || to < 0 || from === to) return prev
      const next = prev.slice()
      const [moved] = next.splice(from, 1)
      next.splice(to, 0, moved)
      return next
    })
  }

  async function send(raw: string) {
    const value = raw.trim()
    if (!cmo || !value || sendLock.current) return
    sendLock.current = true
    setChatError('')
    setFailed(null)

    let conversationId = activeConversationId
    if (!conversationId) {
      setBusy('new-chat')
      const created = await call({ type: 'new-chat', agentId: cmo.id })
      if (!created.ok) {
        sendLock.current = false
        setBusy(null)
        setError(created.error ?? 'That chat could not start.')
        return
      }
      const conversation = created.conversation as ConversationData
      conversationId = conversation.id
      setConversations((prev) => [conversation, ...prev])
      setActiveConversationId(conversation.id)
    }

    const startedAt = Date.now()
    setBusy('chat')
    setLive({ startedAt, activeAgentId: cmo.id, steps: [] })
    setWorking([cmo.id])
    setError('')
    setChatError('')
    setWorkMode(RESEARCH_RE.test(value) ? 'research' : 'brief')
    setPanel(null)
    setView('chat')

    const optimistic: MessageData = {
      id: `sent-${Date.now()}`,
      agentId: cmo.id,
      conversationId,
      author: 'you',
      body: value,
    }
    setMessages((prev) => [...prev, optimistic])

    const controller = new AbortController()
    stopRef.current = controller
    const result = await callChat(
      { type: 'chat', agentId: cmo.id, conversationId, message: value },
      controller.signal,
      (event) => {
        setLive((prev) => {
          const base = prev ?? { startedAt, activeAgentId: cmo.id, steps: [] }
          const last = base.steps[base.steps.length - 1]
          const agentId = event.agentId
          if (last && last.key === event.key && last.label === event.label) {
            if (!agentId || base.activeAgentId === agentId) return base
            return { ...base, activeAgentId: agentId }
          }
          return {
            ...base,
            activeAgentId: agentId ?? base.activeAgentId,
            steps: [
              ...base.steps,
              { key: event.key, label: event.label, agentId: agentId ?? base.activeAgentId ?? undefined },
            ],
          }
        })
      },
    )
    stopRef.current = null
    sendLock.current = false
    setBusy(null)
    setLive(null)

    if (!result.ok) {
      setWorking([])
      if (result.aborted) {
        // A stop is not a failed send. Keep the message, but do not dim it.
        setChatError('Stopped.')
        return
      }
      // The message stays in the thread, dimmed, with Retry beside it.
      setChatError(result.error ?? 'The message was not sent. Try again.')
      setFailed({ id: optimistic.id, text: value })
      return
    }

    setConversations((prev) =>
      prev
        .map((conversation) =>
          conversation.id === conversationId
            ? {
                ...conversation,
                title:
                  conversation.title === 'New chat' ? value.slice(0, 60) : conversation.title,
                updatedAt: new Date().toISOString(),
              }
            : conversation,
        )
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    )

    if (result.body) {
      const replyId = `reply-${Date.now()}`
      setMessages((prev) => [
        ...prev,
        {
          id: replyId,
          agentId: cmo.id,
          conversationId,
          author: 'agent',
          body: String(result.body),
          action:
            result.action && typeof result.action === 'object'
              ? (result.action as { type: 'brand'; label: string })
              : undefined,
        },
      ])
      const trail = Array.isArray(result.trail) ? (result.trail as TrailStep[]) : []
      setMeta((prev) => ({
        ...prev,
        [replyId]: {
          ms: typeof result.ms === 'number' ? result.ms : null,
          usedAi: Boolean(result.usedAi),
          trail,
          note: typeof result.note === 'string' ? result.note : null,
        },
      }))
      const created = Array.isArray(result.created) ? (result.created as JobCard[]) : []
      if (created.length) {
        setJobCards((prev) => ({ ...prev, [replyId]: created }))
      }
      const savedDrafts = Array.isArray(result.createdDrafts) ? (result.createdDrafts as DraftCard[]) : []
      if (savedDrafts.length) {
        setDraftCards((prev) => ({ ...prev, [replyId]: savedDrafts }))
      }
    }

    if (Array.isArray(result.drafts)) {
      setDrafts(result.drafts as DraftData[])
    }

    if (Array.isArray(result.jobs)) {
      const list = result.jobs as (Omit<JobData, 'runs'> & { runs?: JobRunData[] })[]
      setJobs((prev) =>
        list.map((job) => ({ ...job, runs: job.runs ?? prev.find((item) => item.id === job.id)?.runs ?? [] })),
      )
    }

    const handoff = result.delegate as Handoff | null | undefined
    if (handoff) {
      setMessages((prev) => [
        ...prev,
        {
          id: `handoff-${Date.now()}`,
          agentId: handoff.agentId,
          conversationId,
          author: 'agent',
          body: handoff.message,
        },
      ])
      if (handoff.doc) {
        const doc = handoff.doc
        setDocuments((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)])
        setPreview(doc.id)
      }
      setDelegate({ agentId: handoff.agentId, nonce: Date.now() })
      // The specialist just did the work. Show it for a short, real window, then let them rest.
      setWorking([handoff.agentId], 45000)
    } else {
      setWorking([])
    }
  }

  useEffect(() => {
    if (busy || sendLock.current || !queuedPrompts.length || !cmo) return
    const next = queuedPrompts[0]
    setQueuedPrompts((prev) => prev.slice(1))
    void send(next.text)
  }, [busy, queuedPrompts, cmo])

  function stopChat() {
    stopRef.current?.abort()
  }

  function retryChat(text: string) {
    if (busy) return
    setChatError('')
    if (failed) {
      setMessages((prev) => prev.filter((message) => message.id !== failed.id))
      setFailed(null)
    }
    void send(text)
  }

  async function runPlaybook(agentId: string, playbookId: string) {
    if (busy) return
    setBusy(`playbook-${playbookId}`)
    setWorking([agentId])
    setError('')

    const result = await call({ type: 'playbook', agentId, playbookId })
    setBusy(null)
    setWorking([])

    if (!result.ok) {
      setError(result.error ?? 'That playbook could not be pulled.')
      return
    }

    const doc = result.doc as DocData | undefined
    if (doc) {
      setDocuments((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)])
      setPreview(doc.id)
      setPanel(null)
      setView('chat')
    }
  }

  async function setFlag(kind: 'approve' | 'pause', agent: AgentData, value: boolean) {
    if (busy) return
    setBusy(`${kind}-${agent.id}`)
    setError('')

    const result = await call({
      type: kind,
      agentId: agent.id,
      ...(kind === 'approve' ? { approved: value } : { paused: value }),
    })
    setBusy(null)

    if (!result.ok) {
      setError(result.error ?? 'That change did not stick.')
      return
    }

    setAgents((prev) =>
      prev.map((item) =>
        item.id === agent.id
          ? kind === 'approve'
            ? { ...item, approved: value }
            : { ...item, paused: value }
          : item,
      ),
    )
  }

  async function styleAgent(agent: AgentData, patch: { name?: string; sprite?: number }) {
    if (busy) return
    setBusy(`style-${agent.id}`)
    setError('')

    const result = await call({ type: 'style', agentId: agent.id, ...patch })
    setBusy(null)

    if (!result.ok) {
      setError(result.error ?? 'That change did not stick.')
      return
    }

    setAgents((prev) =>
      prev.map((item) =>
        item.id === agent.id
          ? {
              ...item,
              name: String(result.name ?? item.name),
              sprite: result.sprite === null || result.sprite === undefined ? null : Number(result.sprite),
            }
          : item,
      ),
    )
  }

  async function toggleDecor(id: string) {
    if (busy) return
    const previous = decor
    const next = decor.includes(id) ? decor.filter((item) => item !== id) : [...decor, id]
    setDecor(next)
    setBusy(`decor-${id}`)
    setError('')

    const result = await call({ type: 'decor', sets: next })
    setBusy(null)

    if (!result.ok) {
      setDecor(previous)
      setError(result.error ?? 'That set did not stick.')
    }
  }

  async function setJobStatus(job: JobData, status: 'active' | 'paused') {
    if (busy) return
    setBusy(`job-${job.id}`)
    setError('')

    const result = await call({ type: 'job-status', jobId: job.id, status })
    setBusy(null)

    if (!result.ok) {
      setError(result.error ?? 'That job did not change.')
      return
    }
    setJobs((prev) => prev.map((item) => (item.id === job.id ? { ...item, status } : item)))
  }

  async function deleteJob(job: JobData) {
    if (busy) return
    setBusy(`job-delete-${job.id}`)
    setError('')

    const result = await call({ type: 'job-delete', jobId: job.id })
    setBusy(null)

    if (!result.ok) {
      setError(result.error ?? 'That job was not deleted.')
      return
    }
    setJobs((prev) => prev.filter((item) => item.id !== job.id))
    setOpenJob(null)
    setOpenRun(null)
  }

  function openJobs() {
    setView('chat')
    setProfileId(null)
    setPanel('jobs')
    setOpenRun(null)
    setOpenJob(null)
  }

  function openDrafts() {
    setView('chat')
    setProfileId(null)
    setPanel('drafts')
    setOpenDraft(null)
    setEditingDraft(null)
    setCopied(false)
    setConfirmDeleteDraft(null)
  }

  function openConnections() {
    setView('chat')
    setProfileId(null)
    setPanel('connections')
    setOpenDraft(null)
    setEditingDraft(null)
  }

  function openBrand() {
    setView('chat')
    setProfileId(null)
    setPanel('brand')
    setOpenDraft(null)
    setEditingDraft(null)
    setBrandForm(brand ?? EMPTY_BRAND)
    setBrandNote('')
    setBrandView(null)
    setImportError('')
    setBrandMode(brand ? 'edit' : 'new')
  }

  /** Fill the composer from an empty state, then let the owner send it. */
  function startAsk(text: string) {
    setPanel(null)
    setProfileId(null)
    setView('chat')
    setStarter({ text, nonce: Date.now() })
  }

  function openCalendar() {
    setView('chat')
    setProfileId(null)
    setPanel('calendar')
    setOpenDraft(null)
    setEditingDraft(null)
    setCalendarDayKey(null)
  }

  /** One month from the store, for the current brand. */
  async function loadMonth(key: string) {
    setCalendarDayKey(null)
    setCalendarBusy(true)
    const result = await call({ type: 'calendar-month', month: key })
    setCalendarBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'That month did not load.')
      return
    }
    setCalendarMonth(String(result.calendarMonth ?? key))
    setCalendarRows((result.calendarDrafts as DraftData[]) ?? [])
    setCalendarTotal(Number(result.calendarTotal ?? 0))
  }

  function goMonth(delta: number) {
    void loadMonth(shiftMonth(calendarMonth, delta))
  }

  function goToday() {
    void loadMonth(readMonth(null))
  }

  /** Move drafts to another day. A sent draft never moves. */
  async function moveDrafts(ids: string[], day: string) {
    if (!ids.length) return
    const result = await call({
      type: 'draft-move',
      draftIds: ids,
      day,
      month: calendarMonth,
      timeZone: timeZone ?? 'UTC',
    })
    if (!result.ok) {
      setError(result.error ?? 'That draft did not move.')
      return
    }

    setCalendarMonth(String(result.calendarMonth ?? calendarMonth))
    setCalendarRows((result.calendarDrafts as DraftData[]) ?? [])
    setCalendarTotal(Number(result.calendarTotal ?? 0))
    setCalendarMove('')
    setCalendarDayKey(null)

    // Keep the drafts panel's planned line in step with the move.
    const moves = Array.isArray(result.moves) ? (result.moves as { id: string; plannedAt: string }[]) : []
    if (moves.length) {
      setDrafts((prev) =>
        prev.map((draft) => {
          const moved = moves.find((item) => item.id === draft.id)
          return moved ? { ...draft, plannedAt: moved.plannedAt } : draft
        }),
      )
    }
  }

  /** One brand's data, swapped in place so nothing typed is lost. */
  function applyBrandSlice(result: Record<string, unknown>) {
    setBrand((result.brand as BrandProfile | null) ?? null)
    setBrandVersions((result.brandVersions as typeof brandVersions | undefined) ?? [])
    setBrandList((result.brands as typeof brandList | undefined) ?? [])
    setArchivedList((result.archivedBrands as typeof archivedList | undefined) ?? [])
    setJobs((result.jobs as JobData[] | undefined) ?? [])
    setDrafts((result.drafts as DraftData[] | undefined) ?? [])
    setCalendarMonth(String(result.calendarMonth ?? calendarMonth))
    setCalendarRows((result.calendarDrafts as DraftData[] | undefined) ?? [])
    setCalendarTotal(Number(result.calendarTotal ?? 0))
    setOpenDraft(null)
    setEditingDraft(null)
    setOpenJob(null)
    setCalendarDayKey(null)
    setCalendarDrag(null)
    setCalendarOver(null)
    setBrandError('')
  }

  /** The panel and the month live in the URL, so a reload lands in the same place. */
  useEffect(() => {
    const url = new URL(window.location.href)
    const pathPanel = panelFromPath(url.pathname)

    if (!calendarUrlSeen.current) {
      calendarUrlSeen.current = true
      const raw = url.searchParams.get('month')
      if (!pathPanel && raw) {
        setPanel('calendar')
        url.pathname = '/office/calendar'
        window.history.replaceState(null, '', url.toString())
        return
      }
      if (pathPanel && panel !== pathPanel) setPanel(pathPanel)
      return
    }

    const path = panel && PANEL_PATHS[panel] ? PANEL_PATHS[panel] : '/office'
    const pathChanged = url.pathname !== path
    const month = panel === 'calendar' ? calendarMonth : null
    const currentMonth = url.searchParams.get('month')
    url.pathname = path
    if (month) url.searchParams.set('month', month)
    else url.searchParams.delete('month')

    if (pathChanged) {
      window.history.pushState({ panel }, '', url.toString())
    } else if (currentMonth !== month) {
      window.history.replaceState(null, '', url.toString())
    }
  }, [panel, calendarMonth])

  /** Back and forward move between panels, not just between pages. */
  useEffect(() => {
    const onPop = () => {
      const url = new URL(window.location.href)
      const next = panelFromPath(url.pathname)
      setPanel(next)
      setProfileId(null)
      setSideOpen(false)
      if (next === 'calendar') {
        const raw = url.searchParams.get('month')
        if (raw) setCalendarMonth(readMonth(raw))
      }
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])

  /** The viewer's own clock. The calendar and every draft row use it. */
  useEffect(() => {
    let zone = 'UTC'
    try {
      zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
    } catch {
      zone = 'UTC'
    }
    setTimeZone(zone)

    const params = new URLSearchParams(window.location.search)
    if (!params.get('month')) {
      const localMonth = monthKeyOfDate(new Date(), zone)
      if (localMonth !== calendarMonth) {
        setCalendarMonth(localMonth)
        void loadMonth(localMonth)
      }
    }
  }, [])

  /** A second brand: name first, brief later if the owner wants. */
  function openNewBrand() {
    setView('chat')
    setProfileId(null)
    setPanel('brand')
    setOpenDraft(null)
    setEditingDraft(null)
    setBrandMode('new')
    setBrandForm(EMPTY_BRAND)
    setBrandNote('')
    setBrandView(null)
    setImportError('')
  }

  /** Switch, archive and restore all reload the page for that brand. */
  async function pickBrand(brandId: string) {
    if (brandBusy) return
    setBrandBusy(true)
    setError('')
    setBrandError('')
    const result = await call({ type: 'brand-select', brandId, month: calendarMonth })
    setBrandBusy(false)
    if (!result.ok) {
      setBrandError('Could not switch. Try again.')
      return
    }
    applyBrandSlice(result)
  }

  async function archiveBrand(brandId: string) {
    if (brandBusy) return
    setBrandBusy(true)
    setError('')
    setBrandError('')
    const result = await call({ type: 'brand-archive', brandId, month: calendarMonth })
    setBrandBusy(false)
    if (!result.ok) {
      setBrandError('Could not switch. Try again.')
      return
    }
    applyBrandSlice(result)
  }

  async function restoreBrandRow(brandId: string) {
    if (brandBusy) return
    setBrandBusy(true)
    setError('')
    setBrandError('')
    const result = await call({ type: 'brand-unarchive', brandId, month: calendarMonth })
    setBrandBusy(false)
    if (!result.ok) {
      setBrandError('Could not switch. Try again.')
      return
    }
    applyBrandSlice(result)
  }

  /** One save for the whole form. No wizard, no partial step. */
  async function saveBrandForm() {
    if (brandBusy) return
    if (brandMode === 'new' && !brandForm.name.trim()) {
      setBrandNote('Add a name first.')
      return
    }
    setBrandBusy(true)
    setError('')
    setBrandNote('')

    const result = await call({
      type: brandMode === 'new' ? 'brand-create' : 'brand-save',
      month: calendarMonth,
      name: brandForm.name,
      does: brandForm.does,
      audience: brandForm.audience,
      voice: brandForm.voice,
      offer: brandForm.offer,
      proof: brandForm.proof,
      banned: brandForm.banned,
      sample: brandForm.sample,
      channelNotes: brandForm.channelNotes,
    })
    setBrandBusy(false)
    if (!result.ok) {
      setError(result.error ?? (brandMode === 'new' ? 'The brand was not made.' : 'The brief was not saved.'))
      return
    }

    // A new brand becomes the brand on screen, without a reload.
    if (brandMode === 'new') {
      applyBrandSlice(result)
      setPanel(null)
      setBrandMode('edit')
      return
    }

    const saved = (result.brand as BrandProfile | undefined) ?? brandForm
    setBrand(saved)
    setBrandForm(saved)
    setBrandVersions((result.versions as typeof brandVersions | undefined) ?? brandVersions)
    setBrandView(null)
    setBrandNote('Saved. Every agent reads it from the next message.')
  }

  function cancelBrand() {
    setBrandForm(brand ?? EMPTY_BRAND)
    setBrandNote('')
    setBrandView(null)
    setImportError('')
    setBrandMode('edit')
  }

  /** Read a site into the form. The form changes only when the read worked. */
  async function readSite() {
    if (importBusy) return
    setImportBusy(true)
    setImportError('')
    setBrandNote('')

    const result = await call({ type: 'brand-import', url: importUrl })
    setImportBusy(false)
    if (!result.ok) {
      setImportError(result.error ?? 'The site could not be read.')
      return
    }

    const draft = (result.draft ?? null) as Partial<Record<keyof BrandProfile, unknown>> | null
    setBrandForm((prev) => mergeImportedBrief(prev, draft))
    setBrandNote(draft ? 'Filled from the site. Check it, then Save.' : '')
  }

  /** An old brief comes back as a new version. Nothing is deleted. */
  async function restoreBrandVersion(id: string) {
    if (brandBusy) return
    setBrandBusy(true)
    setError('')
    setBrandNote('')

    const result = await call({ type: 'brand-restore', versionId: id })
    setBrandBusy(false)
    if (!result.ok) {
      setError(result.error ?? 'That version was not restored.')
      return
    }

    const saved = result.brand as BrandProfile
    setBrand(saved)
    setBrandForm(saved)
    setBrandVersions((result.versions as typeof brandVersions | undefined) ?? brandVersions)
    setBrandView(null)
    setBrandNote('Restored as a new version. The older versions are still here.')
  }

  function openDraftById(id: string) {
    setView('chat')
    setProfileId(null)
    setPanel('drafts')
    setOpenDraft(id)
    setEditingDraft(null)
    setCopied(false)
    setConfirmDeleteDraft(null)
  }

  /** The one meaning of approve: the owner read it and said yes. */
  async function setDraftStatus(draft: DraftData, status: 'approved' | 'draft') {
    if (busy) return
    setBusy(`draft-${draft.id}`)
    setError('')

    const result = await call({ type: 'draft-status', draftId: draft.id, status })
    setBusy(null)
    if (!result.ok) {
      setError(result.error ?? 'That draft did not change.')
      return
    }

    const next = result.draft as DraftData | undefined
    setDrafts((prev) =>
      prev.map((item) =>
        item.id === draft.id
          ? {
              ...item,
              status: next?.status === 'approved' ? 'approved' : 'draft',
              approvedAt: next?.approvedAt ?? null,
              updatedAt: next?.updatedAt ?? item.updatedAt,
            }
          : item,
      ),
    )
  }

  async function deleteDraft(draft: DraftData) {
    if (busy) return
    setBusy(`draft-delete-${draft.id}`)
    setError('')
    const result = await call({ type: 'draft-delete', draftId: draft.id })
    setBusy(null)
    if (!result.ok) {
      setError(result.error ?? 'That draft was not deleted.')
      return
    }
    setDrafts((prev) => prev.filter((item) => item.id !== draft.id))
    setCalendarRows((prev) => prev.filter((item) => item.id !== draft.id))
    setCalendarTotal((count) => Math.max(0, count - 1))
    setOpenDraft(null)
    setEditingDraft(null)
    setConfirmDeleteDraft(null)
  }

  async function saveDraftBody(draft: DraftData) {
    if (busy) return
    const body = editBody.trim()
    if (!body) {
      setError('The draft needs some text.')
      return
    }

    setBusy(`draft-save-${draft.id}`)
    setError('')
    const result = await call({ type: 'draft-save', draftId: draft.id, title: draft.title, body })
    setBusy(null)
    if (!result.ok) {
      setError(result.error ?? 'That draft was not saved.')
      return
    }

    const next = result.draft as DraftData | undefined
    setDrafts((prev) =>
      prev.map((item) =>
        item.id === draft.id
          ? {
              ...item,
              title: next?.title ?? item.title,
              body: next?.body ?? body,
              status: next?.status === 'approved' ? 'approved' : 'draft',
              approvedAt: next?.approvedAt ?? null,
              updatedAt: next?.updatedAt ?? item.updatedAt,
            }
          : item,
      ),
    )
    setEditingDraft(null)
  }

  async function copyDraft(draft: DraftData) {
    const text = `# ${draft.title}\n\n${draft.body}`
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('This browser did not allow the copy. Select the text and copy it by hand.')
    }
  }

  function downloadDraft(draft: DraftData, ext: 'md' | 'csv') {
    const csv = ext === 'csv' ? csvFromMarkdown(draft.body) : null
    if (ext === 'csv' && !csv) return
    const text = ext === 'csv' ? `${csv}\n` : `# ${draft.title}\n\n${draft.body}\n`
    const type = ext === 'csv' ? 'text/csv;charset=utf-8' : 'text/markdown;charset=utf-8'
    const url = URL.createObjectURL(new Blob([text], { type }))
    const link = window.document.createElement('a')
    link.href = url
    link.download = draftFileName(draft.title, draft.channel as DraftChannel, ext)
    link.click()
    URL.revokeObjectURL(url)
  }

  async function uploadClip(file: File) {
    if (uploading) return
    if (!file.type.startsWith('video/')) {
      setError('That is not a video file.')
      return
    }
    if (file.size > MAX_CLIP_BYTES) {
      setError('Clips are capped at 60 MB. Trim it down first.')
      return
    }

    setError('')
    setStudioDoc(null)
    setUploading({ name: file.name, pct: 3 })

    try {
      const facts = await probeVideo(file)
      const start = await fetch('/api/media', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: file.name, mime: file.type, size: file.size, ...facts }),
      })
      const created = (await start.json()) as { ok: boolean; id?: string; error?: string }
      if (!created.ok || !created.id) throw new Error(created.error ?? 'The studio could not take that file.')
      const id = created.id

      const total = Math.max(1, Math.ceil(file.size / CHUNK_BYTES))
      for (let index = 0; index < total; index += 1) {
        const slice = file.slice(index * CHUNK_BYTES, Math.min(file.size, (index + 1) * CHUNK_BYTES))
        const response = await fetch(`/api/media/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ index, data: toBase64(await slice.arrayBuffer()), last: index === total - 1 }),
        })
        const chunk = (await response.json()) as { ok: boolean; error?: string }
        if (!chunk.ok) throw new Error(chunk.error ?? 'A part of that clip did not land.')
        setUploading({ name: file.name, pct: Math.round(((index + 1) / total) * 100) })
      }

      setClips((prev) => [
        {
          id,
          name: file.name,
          mime: file.type,
          size: file.size,
          seconds: facts.seconds,
          width: facts.width,
          height: facts.height,
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ])
    } catch (error) {
      setError(error instanceof Error ? error.message : 'That clip did not upload.')
    } finally {
      setUploading(null)
    }
  }

  async function removeClip(clip: MediaData) {
    if (busy) return
    setBusy(`clip-${clip.id}`)
    setError('')
    const response = await fetch(`/api/media/${clip.id}`, { method: 'DELETE' })
    setBusy(null)
    if (!response.ok) {
      setError('That clip could not be removed.')
      return
    }
    setClips((prev) => prev.filter((item) => item.id !== clip.id))
    setStudioDoc((current) => (current ? current : current))
  }

  async function briefClip(clip: MediaData) {
    const editor = agents.find((agent) => agent.role === 'video')
    if (!editor) {
      setError('The studio has no editor yet.')
      return
    }
    if (busy) return

    setBusy(`brief-${clip.id}`)
    setWorking([editor.id])
    setError('')
    setPanel('studio')
    setStudioDoc(null)

    const result = await call({ type: 'video-brief', agentId: editor.id, mediaId: clip.id })
    setBusy(null)
    setWorking([])

    if (!result.ok) {
      setError(result.error ?? 'The editor could not pick that up.')
      return
    }

    const doc = result.doc as DocData | undefined
    if (doc) {
      setDocuments((prev) => [doc, ...prev.filter((item) => item.id !== doc.id)])
      setStudioDoc(doc)
    }
  }

  async function checkConnection() {
    if (checking) return
    setChecking(true)
    setCheck(null)
    setSdkCheck(null)
    setToolsCheck(null)
    setError('')
    try {
      const response = await fetch('/api/ai-check', { cache: 'no-store' })
      const data = (await response.json()) as {
        ok: boolean
        check?: AiCheck
        sdk?: { ok: boolean; ms: number | null; sample: string | null; tried: AiCheck['tried'] }
        tools?: { ok: boolean; called: boolean; ms: number | null; tried: AiCheck['tried'] }
        error?: string
      }
      if (!data.ok || !data.check) throw new Error(data.error ?? 'That check did not run.')
      setCheck(data.check)
      setSdkCheck(data.sdk ?? null)
      setToolsCheck(data.tools ?? null)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'That check did not run.')
    } finally {
      setChecking(false)
    }
  }

  async function signOut() {
    await call({ type: 'logout' })
    router.push('/')
    router.refresh()
  }

  const viewerZone = timeZone ?? 'UTC'
  const calendarItems = calendarDrafts(calendarRows as unknown as CalendarDraft[], calendarMonth, null, viewerZone)
  const calendarCounts = monthCounts(calendarItems)
  const calendarGroups = calendarByDay(calendarRows as unknown as CalendarDraft[], calendarMonth, null, viewerZone)
  // The grid also draws the days outside the month, so it groups every row.
  const calendarGridGroups = draftsByDay(calendarRows as unknown as CalendarDraft[], null, viewerZone)
  const calendarDays = monthGrid(calendarMonth)
  const calendarToday = dayKeyOfDate(new Date(), viewerZone)
  const calendarDayItems = calendarDayKey ? calendarGroups[calendarDayKey] ?? [] : []
  const firstRun = jobs.length === 0 && drafts.length === 0 && calendarTotal === 0

  const title =
    panel === 'brand'
      ? brandMode === 'new'
        ? 'New brand'
        : 'Brand'
      : panel === 'connections'
        ? 'Connections'
      : panel === 'drafts'
        ? 'Drafts'
        : panel === 'calendar'
        ? 'Calendar'
        : panel === 'jobs'
        ? 'Jobs'
      : panel === 'studio'
        ? 'The studio'
        : panel === 'team'
          ? `${agents.length} on the floor`
          : 'Customise the office'

  const eyebrow =
    panel === 'brand'
      ? brandMode === 'new'
        ? 'One brand, one brief'
        : 'The brief every agent reads'
      : panel === 'connections'
        ? 'Outside apps'
      : panel === 'drafts'
        ? 'Written by agents'
        : panel === 'calendar'
        ? 'The month ahead'
        : panel === 'jobs'
        ? 'Scheduled work'
      : panel === 'studio'
        ? 'Clips & cuts'
        : panel === 'team'
          ? 'The roster'
          : 'Office settings'

  const openJobRow = openJob ? jobs.find((job) => job.id === openJob) ?? null : null
  const openRunRow = openJobRow && openRun ? openJobRow.runs.find((run) => run.id === openRun) ?? null : null
  const openDraftRow = openDraft ? drafts.find((draft) => draft.id === openDraft) ?? null : null
  const draftList = drafts.filter((draft) => draftFilter === 'all' || draft.status === draftFilter)

  const editor = agents.find((agent) => agent.role === 'video') ?? null

  return (
    <div
      className={panel ? 'hq hq--panel' : 'hq'}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return
        setPanel(null)
        setProfileId(null)
      }}
    >
      {view === 'office' && (
      <div
        className="hq__room"
        onClick={() => {
          setPanel(null)
          setProfileId(null)
        }}
      >
        <PixelOffice agents={floorAgents} decor={decor} delegate={delegate} />

        <div className="hq__spots">
          {SPOTS.map((spot, index) => {
            const agent = index === 0 ? cmo : specialists[index - 1]
            const position = { left: `${spot.left}%`, top: `${spot.top + 13.2}%` }

            if (!agent) {
              return (
                <Fragment key={spot.key}>
                  <button
                    className="hq__spot hq__spot--ghost"
                    style={position}
                    onClick={(event) => {
                      event.stopPropagation()
                      togglePanel('team')
                    }}
                    aria-label="Open a desk"
                  >
                    <span className="hq__plate" aria-hidden="true">
                      +
                    </span>
                  </button>
                </Fragment>
              )
            }

            const active = profileId === agent.id
            return (
              <Fragment key={spot.key}>
                <button
                  className={[
                    'hq__spot',
                    active ? 'hq__spot--on' : '',
                    isWorking(agent) ? 'hq__spot--live' : '',
                    agent.paused ? 'hq__spot--wait' : '',
                  ].join(' ')}
                  style={position}
                  onClick={(event) => {
                    event.stopPropagation()
                    openAgent(agent)
                  }}
                  aria-label={index === 0 ? `Talk to ${agent.name}` : `What ${agent.name} is doing`}
                >
                  <span className={index === 0 ? 'hq__plate hq__plate--cmo' : 'hq__plate'}>
                    {index === 0 && <span className="hq__crown" aria-hidden="true" />}
                    {agent.name}
                  </span>
                  {!agent.paused && !isWorking(agent) && (
                    <span className="hq__sleep" aria-hidden="true">
                      <i>z</i>
                      <i>z</i>
                      <i>z</i>
                    </span>
                  )}
                </button>
                <button
                  className="hq__hit"
                  style={{ left: `${spot.left}%`, top: `${spot.top + 0.5}%` }}
                  onClick={(event) => {
                    event.stopPropagation()
                    openAgent(agent)
                  }}
                  aria-hidden="true"
                  tabIndex={-1}
                />
              </Fragment>
            )
          })}
        </div>

      </div>
      )}

      {view === 'chat' && (
        <OfficeChat
          name={cmo?.name ?? 'Your CMO'}
          company={data.me.company}
          messages={cmoMessages}
          conversations={cmoConversations}
          activeId={activeConversationId}
          busy={busy === 'chat'}
          live={live}
          team={team}
          queued={queuedPrompts}
          onRemoveQueued={removeQueuedPrompt}
          onReorderQueued={reorderQueuedPrompt}
          failedIds={failed ? [failed.id] : []}
          error={chatError || null}
          documents={documents}
          uploading={uploading}
          renderTrace={(id) => (meta[id] && cmo ? <RunTrace meta={meta[id]} name={cmo.name} /> : null)}
          documentNode={
            document ? (
              <article className="hq__paper hq__paper--chat">
                <div className="hq__paper-head">
                  <b>{document.title}</b>
                  <button className="hq__close" onClick={() => setPreview(null)} aria-label="Close deliverable">
                    ×
                  </button>
                </div>
                <div className="hq__paper-body">
                  <Rich text={document.body} />
                </div>
              </article>
            ) : null
          }
          onSend={queuePrompt}
          onStop={stopChat}
          onRetry={retryChat}
          onNewChat={() => void newChat()}
          onOpenConversation={(id) => {
            const next = cmoConversations.find((item) => item.id === id)
            if (next) openConversation(next)
          }}
          onOpenOffice={() => showView('office')}
          onOpenStudio={() => {
            setView('chat')
            togglePanel('studio')
          }}
          onOpenSettings={() => {
            setView('chat')
            togglePanel('settings')
          }}
          onOpenDoc={(id) => {
            setPreview(id)
            setView('chat')
          }}
          onOpenJobs={openJobs}
          jobCards={jobCards}
          onOpenDraft={openDraftById}
          onOpenBrand={openBrand}
          firstRun={firstRun}
          hasBrand={Boolean(brand)}
          starter={starter}
          draftCards={draftCards}
          onUpload={(file) => void uploadClip(file)}
        />
      )}

      {view === 'office' && (
      <header className="hq__bar">
        <div className="hq__views" role="group" aria-label="Switch view">
          <button className="hq__view hq__view--on" onClick={() => showView('chat')}>
            Chat
          </button>
        </div>
        <div className="hq__bar-actions">
          <button
            className={panel === 'team' ? 'hq__pill hq__pill--on' : 'hq__pill'}
            onClick={() => togglePanel('team')}
          >
            Team <span>{agents.length}</span>
          </button>
          <button
            className={panel === 'studio' ? 'hq__pill hq__pill--on' : 'hq__pill'}
            onClick={() => togglePanel('studio')}
          >
            Studio <span>{clips.length}</span>
          </button>
          <button
            className={panel === 'settings' ? 'hq__pill hq__pill--on' : 'hq__pill'}
            onClick={() => togglePanel('settings')}
          >
            Settings
          </button>
          <Link className="hq__pill hq__pill--site" href="/?from=office" aria-label="Back to the landing page">
            Site
          </Link>
        </div>
      </header>
      )}

      {error && (
        <p className="hq__error" role="alert">
          {error}
        </p>
      )}

      {panel && (
        <aside className={panel === 'calendar' ? 'hq__panel hq__panel--wide' : 'hq__panel'} aria-label={eyebrow}>
          <div className="hq__panel-head">
            <div>
              <p className="hq__eyebrow">{eyebrow}</p>
              <h2 className="hq__panel-title">{title}</h2>
            </div>
            <button className="hq__close" onClick={() => setPanel(null)} aria-label="Close panel">
              ×
            </button>
          </div>

          {panel === 'team' && (
            <div className="hq__panel-body">
              <p className="hq__label">On the floor</p>
              <div className="hq__cards">
                {agents.map((agent) => {
                  const role = ROLE_MAP[agent.role] ?? null
                  return (
                    <article key={agent.id} className="hq__card">
                      <AgentSprite roleSlug={agent.role} name={agent.name} size={2} />
                      <div className="hq__card-text">
                        <b>{agent.name}</b>
                        <small>{role?.title ?? agent.role}</small>
                        <span className="hq__state">
                          <Dot agent={agent} working={isWorking(agent)} />
                          {statusText(agent, isWorking(agent))}
                        </span>
                      </div>
                      <div className="hq__card-actions">
                        <button className="hq__mini" onClick={() => openAgent(agent)}>
                          {agent.role === 'cmo' ? 'Talk' : 'View'}
                        </button>
                        {!agent.approved && (
                          <button
                            className="hq__mini hq__mini--ghost"
                            onClick={() => setFlag('approve', agent, true)}
                            disabled={busy === `approve-${agent.id}`}
                          >
                            Approve
                          </button>
                        )}
                        <button
                          className="hq__mini hq__mini--ghost"
                          onClick={() => setFlag('pause', agent, !agent.paused)}
                          disabled={busy === `pause-${agent.id}`}
                        >
                          {agent.paused ? 'Resume' : 'Pause'}
                        </button>
                      </div>
                    </article>
                  )
                })}
              </div>

              <p className="hq__label">Account</p>
              <p className="hq__muted">{data.me.email}</p>
              <button className="hq__mini hq__mini--ghost" onClick={signOut}>
                Sign out
              </button>
            </div>
          )}

          {panel === 'studio' && (
            <div className="hq__panel-body hq__studio">
              <div className="hq__channel">
                <AgentSprite roleSlug="video" name={editor?.name ?? 'Video Editor'} size={2} />
                <div className="hq__card-text">
                  <b>{editor ? editor.name : 'No Video Editor yet'}</b>
                  <small>{editor ? 'Writes edit plans for your clips' : 'No editor on the floor'}</small>
                </div>
                {editor ? (
                  <span className="hq__state">
                    <Dot agent={editor} working={isWorking(editor)} />
                    {statusText(editor, isWorking(editor))}
                  </span>
                ) : (
                  <span className="hq__muted">-</span>
                )}
              </div>

              <p className="hq__muted">
                The Video Editor reads the clip&apos;s name, length and shape and writes an edit plan
                you can follow. Polema does not cut or export video yet.
              </p>

              <label
                className={dropping ? 'studio__drop studio__drop--over' : 'studio__drop'}
                onDragOver={(event) => {
                  event.preventDefault()
                  setDropping(true)
                }}
                onDragLeave={() => setDropping(false)}
                onDrop={(event) => {
                  event.preventDefault()
                  setDropping(false)
                  const file = event.dataTransfer.files?.[0]
                  if (file) void uploadClip(file)
                }}
              >
                <input
                  type="file"
                  accept="video/*"
                  className="studio__file"
                  onChange={(event) => {
                    const file = event.target.files?.[0]
                    event.currentTarget.value = ''
                    if (file) void uploadClip(file)
                  }}
                />
                <span className="studio__drop-title">
                  {uploading ? `Uploading ${uploading.name}` : 'Drop a clip, or choose one'}
                </span>
                <span className="studio__drop-note">MP4, WebM or MOV · up to 60 MB</span>
                {uploading && (
                  <span className="studio__bar" aria-hidden="true">
                    <i style={{ width: `${uploading.pct}%` }} />
                  </span>
                )}
              </label>

              {uploading && (
                <p className="studio__progress">{uploading.pct}% sent</p>
              )}

              {clips.length === 0 && !uploading && <p className="hq__muted">No clips yet.</p>}

              {clips.map((clip) => (
                <article className="studio__clip" key={clip.id}>
                  <video className="studio__player" src={`/api/media/${clip.id}`} controls preload="metadata" playsInline />
                  <div className="studio__clip-head">
                    <b>{clip.name}</b>
                    <small>
                      {formatSeconds(clip.seconds)} · {aspectLabel(clip.width, clip.height)} · {formatBytes(clip.size)}
                    </small>
                  </div>
                  <div className="studio__clip-actions">
                    <button
                      className="hq__mini"
                      onClick={() => void briefClip(clip)}
                      disabled={Boolean(busy)}
                    >
                      {busy === `brief-${clip.id}` ? 'Cutting…' : 'Brief the editor'}
                    </button>
                    <button
                      className="hq__mini hq__mini--ghost"
                      onClick={() => void removeClip(clip)}
                      disabled={Boolean(busy)}
                    >
                      {busy === `clip-${clip.id}` ? 'Removing…' : 'Remove'}
                    </button>
                  </div>
                  {busy === `brief-${clip.id}` && (
                    <Thinking
                      label={`${editor?.name ?? 'The editor'} is on it`}
                      steps={['reading the clip', 'choosing the hook', 'timing the cuts', 'writing the export list']}
                    />
                  )}
                </article>
              ))}

              {studioDoc && (
                <article className="hq__paper hq__paper--chat">
                  <div className="hq__paper-head">
                    <b>{studioDoc.title}</b>
                    <button className="hq__close" onClick={() => setStudioDoc(null)} aria-label="Close edit plan">
                      ×
                    </button>
                  </div>
                  <div className="hq__paper-body">
                    <Rich text={studioDoc.body} />
                  </div>
                </article>
              )}
            </div>
          )}

          {panel === 'brand' && (
            <div className="hq__panel-body">
              <p className="hq__draft-note">
                {brandComplete(brand)
                  ? 'Complete · every agent reads this brief'
                  : brand
                    ? 'Partial · agents use what is here'
                    : 'No brief yet · agents work without one'}
              </p>
              <div className="hq__form">
                <div className="hq__form-field">
                  <label className="hq__label" htmlFor="brand-website">
                    Website
                  </label>
                  <div className="hq__form-inline">
                    <input
                      id="brand-website"
                      className="hq__rename"
                      placeholder="yourcompany.com"
                      value={importUrl}
                      onChange={(event) => {
                        setImportUrl(event.target.value)
                        setImportError('')
                      }}
                    />
                    <button
                      className="hq__mini hq__mini--ghost"
                      onClick={() => void readSite()}
                      disabled={importBusy || !importUrl.trim()}
                    >
                      {importBusy ? 'Reading…' : 'Read site'}
                    </button>
                  </div>
                  <p className="hq__draft-note">
                    Reads the page and one about page, then fills the fields below. Nothing is saved until you press Save.
                  </p>
                  {importError && <p className="hq__draft-note">{importError}</p>}
                </div>

                {BRAND_FIELDS.map((field) => {
                  const cut = cutFields(brandForm).includes(field.key)
                  return (
                    <div className="hq__form-field" key={field.key}>
                      <label className="hq__label" htmlFor={`brand-${field.key}`}>
                        {field.label}
                      </label>
                      {field.rows > 0 ? (
                        <textarea
                          id={`brand-${field.key}`}
                          className="hq__form-text"
                          rows={field.rows}
                          value={brandForm[field.key]}
                          onChange={(event) =>
                            setBrandForm((prev) => ({ ...prev, [field.key]: event.target.value }))
                          }
                        />
                      ) : (
                        <input
                          id={`brand-${field.key}`}
                          className="hq__rename"
                          value={brandForm[field.key]}
                          onChange={(event) =>
                            setBrandForm((prev) => ({ ...prev, [field.key]: event.target.value }))
                          }
                        />
                      )}
                      <p className="hq__draft-note">{field.help}</p>
                      {cut && (
                        <p className="hq__draft-note">
                          Cut at {BRAND_LIMITS[field.key]} characters. The rest is not saved.
                        </p>
                      )}
                    </div>
                  )
                })}
              </div>

              <div className="hq__card-actions hq__job-actions">
                <button className="hq__mini" onClick={() => void saveBrandForm()} disabled={brandBusy}>
                  {brandBusy ? 'Saving…' : brandMode === 'new' ? 'Create brand' : 'Save'}
                </button>
                <button className="hq__mini hq__mini--ghost" onClick={cancelBrand} disabled={brandBusy}>
                  Cancel
                </button>
              </div>
              {brandNote && <p className="hq__draft-note">{brandNote}</p>}

              {brandThin(brandForm) &&
                Boolean(
                  brandForm.name.trim() ||
                    brandForm.does.trim() ||
                    brandForm.audience.trim() ||
                    brandForm.voice.trim(),
                ) && (
                  <p className="hq__draft-note">
                    This brief is thin: audience or voice is under 20 characters. You can still save.
                  </p>
                )}

              {brandMode === 'edit' && (
              <div className="hq__form-field">
                <p className="hq__label">History</p>
                {brandVersions.length === 0 ? (
                  <p className="hq__draft-note">No saved brief yet. Save once and it shows here.</p>
                ) : (
                  <ul className="hq__form-list">
                    {brandVersions.map((version) => (
                      <li className="hq__form-row" key={version.id}>
                        <span className="hq__draft-note">{savedWords(version.savedAt)}</span>
                        <button
                          className="hq__mini hq__mini--ghost"
                          onClick={() => setBrandView(brandView === version.id ? null : version.id)}
                        >
                          {brandView === version.id ? 'Hide' : 'View'}
                        </button>
                        <button
                          className="hq__mini hq__mini--ghost"
                          onClick={() => void restoreBrandVersion(version.id)}
                          disabled={brandBusy}
                        >
                          Restore
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {brandVersions
                  .filter((version) => version.id === brandView)
                  .map((version) => (
                    <div className="hq__form-view" key={version.id}>
                      {(
                        [
                          ['Brand name', version.snapshot.name],
                          ['What the company does', version.snapshot.does],
                          ['Audience', version.snapshot.audience],
                          ['Voice', version.snapshot.voice],
                          ['Offer', version.snapshot.offer],
                          ['Proof points', version.snapshot.proof],
                          ['Banned words', version.snapshot.banned],
                          ['Channel notes', version.snapshot.channelNotes],
                          ['Sample', version.snapshot.sample],
                        ] as [string, string][]
                      ).map(([label, value]) => (
                        <p className="hq__draft-note" key={label}>
                          <span className="hq__form-key">{label}</span> {value || '-'}
                        </p>
                      ))}
                    </div>
                  ))}
              </div>
              )}
            </div>
          )}

          {panel === 'connections' && (
            <div className="hq__panel-body">
              <p className="hq__muted">
                Polema does not connect to other apps yet. Nothing is sent to Substack, LinkedIn, X,
                Instagram or email, and there is no sign-in for those apps here.
              </p>
              <p className="hq__label">What works today</p>
              <p className="hq__muted">
                Your CMO and the desks write plans and drafts in your brand voice. Jobs run on a
                schedule and put drafts on the calendar. You edit, approve, copy and download them.
              </p>
              <p className="hq__label">Not live yet</p>
              <p className="hq__muted">
                Connecting outside apps, automatic posting and live analytics. Copy a draft or
                download it, then post it yourself.
              </p>
            </div>
          )}

          {panel === 'drafts' && (
            <div className="hq__panel-body hq__jobs">
              {openDraftRow ? (
                <>
                  <button
                    className="hq__mini hq__mini--ghost hq__job-back"
                    onClick={() => {
                      setOpenDraft(null)
                      setEditingDraft(null)
                      setCopied(false)
                      setConfirmDeleteDraft(null)
                    }}
                  >
                    Back to drafts
                  </button>

                  <h3 className="hq__job-title">{openDraftRow.title}</h3>
                  <p className="hq__job-meta">
                    {channelLabel(openDraftRow.channel)} ·{' '}
                    {ROLE_MAP[openDraftRow.role]?.title ?? openDraftRow.role ?? 'CMO'} ·{' '}
                    {whenWords(openDraftRow.createdAt)}
                  </p>
                  <p className="hq__job-meta">
                    <span className="hq__chip">{draftState(openDraftRow)}</span>{' '}
                    {openDraftRow.status === 'approved'
                      ? `Approved on ${whenWords(openDraftRow.approvedAt)}`
                      : 'Not approved yet'}
                    {openDraftRow.plannedAt ? ` · Planned ${whenWords(openDraftRow.plannedAt)}` : ''}
                  </p>
                  <p className="hq__draft-note">
                    {openDraftRow.status === 'approved'
                      ? 'Approved · ready to copy or download. Polema does not post to other apps.'
                      : 'Draft · edit it, then approve it. Polema does not post to other apps.'}
                  </p>

                  <div className="hq__card-actions hq__job-actions">
                    <button
                      className="hq__mini"
                      onClick={() => void setDraftStatus(openDraftRow, 'approved')}
                      disabled={openDraftRow.status === 'approved' || busy === `draft-${openDraftRow.id}`}
                    >
                      {openDraftRow.status === 'approved'
                        ? 'Approved'
                        : busy === `draft-${openDraftRow.id}`
                          ? 'Approving…'
                          : 'Approve'}
                    </button>
                    <button
                      className="hq__mini hq__mini--ghost"
                      onClick={() => {
                        if (editingDraft === openDraftRow.id) {
                          setEditingDraft(null)
                          return
                        }
                        setEditBody(openDraftRow.body)
                        setEditingDraft(openDraftRow.id)
                      }}
                    >
                      {editingDraft === openDraftRow.id ? 'Stop editing' : 'Edit'}
                    </button>
                    <button className="hq__mini hq__mini--ghost" onClick={() => void copyDraft(openDraftRow)}>
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button className="hq__mini hq__mini--ghost" onClick={() => downloadDraft(openDraftRow, 'md')}>
                      Download
                    </button>
                    {csvFromMarkdown(openDraftRow.body) ? (
                      <button className="hq__mini hq__mini--ghost" onClick={() => downloadDraft(openDraftRow, 'csv')}>
                        Download .csv
                      </button>
                    ) : null}
                    <button
                      className="hq__mini hq__mini--ghost"
                      onClick={() => setConfirmDeleteDraft(openDraftRow.id)}
                      disabled={busy === `draft-delete-${openDraftRow.id}`}
                    >
                      Delete
                    </button>
                  </div>

                  {confirmDeleteDraft === openDraftRow.id && (
                    <div className="hq__confirm" role="alert">
                      <p className="hq__draft-note">Delete this draft? This cannot be undone.</p>
                      <div className="hq__card-actions hq__job-actions">
                        <button
                          className="hq__mini"
                          onClick={() => void deleteDraft(openDraftRow)}
                          disabled={busy === `draft-delete-${openDraftRow.id}`}
                        >
                          {busy === `draft-delete-${openDraftRow.id}` ? 'Deleting…' : 'Delete draft'}
                        </button>
                        <button className="hq__mini hq__mini--ghost" onClick={() => setConfirmDeleteDraft(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {editingDraft === openDraftRow.id ? (
                    <div className="hq__edit">
                      <textarea
                        className="hq__edit-body"
                        value={editBody}
                        rows={16}
                        aria-label="Draft text"
                        onChange={(event) => setEditBody(event.target.value)}
                      />
                      <div className="hq__card-actions hq__job-actions">
                        <button
                          className="hq__mini"
                          onClick={() => void saveDraftBody(openDraftRow)}
                          disabled={busy === `draft-save-${openDraftRow.id}`}
                        >
                          {busy === `draft-save-${openDraftRow.id}` ? 'Saving…' : 'Save'}
                        </button>
                        <button className="hq__mini hq__mini--ghost" onClick={() => setEditingDraft(null)}>
                          Cancel
                        </button>
                      </div>
                      <p className="hq__draft-note">
                        Editing an approved draft returns it to Draft, so approve always means the text you read.
                      </p>
                    </div>
                  ) : (
                    <article className="hq__paper hq__paper--chat">
                      <div className="hq__paper-body">
                        <div className="oc__text">
                          <Rich text={openDraftRow.body} />
                        </div>
                      </div>
                    </article>
                  )}
                  {openDraftRow.brandName ? (
                    <p className="hq__draft-note">{brandCredit(openDraftRow.brandName)}</p>
                  ) : null}
                </>
              ) : (
                <>
                  <p className="hq__draft-note">
                    Drafts stay here. Polema does not post to other apps yet. Copy or download a
                    draft and post it yourself.
                  </p>
                  <div className="hq__seg" role="group" aria-label="Filter drafts">
                    {(['all', 'draft', 'approved'] as DraftFilter[]).map((key) => (
                      <button
                        key={key}
                        className={draftFilter === key ? 'hq__seg-btn hq__seg-btn--on' : 'hq__seg-btn'}
                        onClick={() => setDraftFilter(key)}
                      >
                        {key === 'all' ? 'All' : key === 'draft' ? 'Drafts' : 'Approved'}
                      </button>
                    ))}
                  </div>

                  {draftList.length === 0 ? (
                    <>
                      <p className="hq__muted">
                        {drafts.length === 0 ? 'No drafts yet.' : 'Nothing in this filter.'}
                      </p>
                      {drafts.length === 0 ? (
                        <button
                          className="hq__mini"
                          onClick={() => startAsk('Write a launch email and save it as a draft.')}
                        >
                          Ask for a draft
                        </button>
                      ) : (
                        <button className="hq__mini hq__mini--ghost" onClick={() => setDraftFilter('all')}>
                          Show all drafts
                        </button>
                      )}
                    </>
                  ) : (
                    <div className="hq__cards">
                      {draftList.map((draft) => (
                        <article key={draft.id} className="hq__card hq__job">
                          <button
                            className="hq__job-main"
                            onClick={() => {
                              setOpenDraft(draft.id)
                              setEditingDraft(null)
                              setCopied(false)
                              setConfirmDeleteDraft(null)
                            }}
                          >
                            <span className="hq__job-name">{draft.title}</span>
                            <span className="hq__job-meta">
                              {channelLabel(draft.channel)} ·{' '}
                              {ROLE_MAP[draft.role]?.title ?? draft.role ?? 'CMO'} · {whenWords(draft.createdAt)}
                            </span>
                            <span className="hq__job-meta">
                              {draftState(draft)}
                              {draft.status === 'approved' && draft.approvedAt
                                ? ` · ${whenWords(draft.approvedAt)}`
                                : ''}
                            </span>
                          </button>
                        </article>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {panel === 'calendar' && (
            <div className="hq__panel-body hq__cal">
              <div className="hq__cal-nav">
                <button
                  className="hq__cal-arrow"
                  onClick={() => goMonth(-1)}
                  aria-label="Previous month"
                  title="Previous month"
                >
                  ‹
                </button>
                <span className="hq__cal-month">{monthTitle(calendarMonth)}</span>
                <button
                  className="hq__cal-arrow"
                  onClick={() => goMonth(1)}
                  aria-label="Next month"
                  title="Next month"
                >
                  ›
                </button>
                <button className="hq__mini hq__mini--ghost hq__cal-today" onClick={goToday}>
                  Today
                </button>
              </div>

              {calendarDayKey ? (
                <>
                  <button className="hq__mini hq__mini--ghost hq__job-back" onClick={() => setCalendarDayKey(null)}>
                    Back to calendar
                  </button>
                  <h3 className="hq__job-title">{dayWords(calendarDayKey)}</h3>
                  {calendarDayItems.length === 0 ? (
                    <p className="hq__draft-note">Nothing planned on this day.</p>
                  ) : (
                    <>
                      <div className="hq__cal-list">
                        {calendarDayItems.map((item) => (
                          <button key={item.id} className="hq__cal-row" onClick={() => openDraftById(item.id)}>
                            <i className={`hq__cal-sq hq__cal-sq--${item.state}`} />
                            <span className="hq__cal-ch">{itemChannel(item.channel)}</span>
                            <span className="hq__cal-title">{item.title}</span>
                          </button>
                        ))}
                      </div>

                      <label className="hq__cal-move">
                        <span>Move to…</span>
                        <input
                          type="date"
                          className="hq__rename"
                          value={calendarMove}
                          onChange={(event) => {
                            const day = event.target.value
                            setCalendarMove(day)
                            if (!day) return
                            const ids = calendarDayItems.filter((item) => canMove(item)).map((item) => item.id)
                            void moveDrafts(ids, day)
                          }}
                        />
                      </label>
                      <p className="hq__draft-note">Moves this day&apos;s drafts to the date you pick.</p>
                    </>
                  )}
                </>
              ) : calendarBusy || timeZone === null ? (
                <div className="hq__cal-empty" aria-busy="true">
                  <p className="hq__cal-empty-line">Loading the month…</p>
                  <p className="hq__cal-empty-note">Reading your drafts in your own time zone.</p>
                </div>
              ) : calendarCounts.total === 0 ? (
                <div className="hq__cal-empty">
                  <p className="hq__cal-empty-line">Nothing planned this month yet.</p>
                  <button
                    className="hq__mini"
                    onClick={() => startAsk('Write a launch email and save it as a draft.')}
                  >
                    Ask for a draft
                  </button>
                </div>
              ) : (
                <>
                  <p className="hq__cal-count">{calendarLine(calendarCounts)}</p>
                  {calendarRows.length >= 80 && (
                    <p className="hq__draft-note">Showing the first 80 drafts in this view.</p>
                  )}
                  <div className="hq__cal-head">
                    {WEEKDAYS.map((day) => (
                      <span key={day}>{day}</span>
                    ))}
                  </div>
                  <div className="hq__cal-grid">
                    {calendarDays.map((day) => {
                      const items = calendarGridGroups[day.key] ?? []
                      const cell = (
                        <>
                          <span className="hq__cal-day">
                            {day.day}
                            {day.key === calendarToday && <i className="hq__cal-dot" aria-hidden="true" />}
                          </span>
                          <span className="hq__cal-items">
                            {items.map((item) => (
                              <button
                                key={item.id}
                                className="hq__cal-item"
                                draggable={canMove(item)}
                                onDragStart={() => setCalendarDrag(item.id)}
                                onDragEnd={() => {
                                  setCalendarDrag(null)
                                  setCalendarOver(null)
                                }}
                                onClick={(event) => {
                                  event.stopPropagation()
                                  openDraftById(item.id)
                                }}
                                title={item.title}
                              >
                                <i className={`hq__cal-sq hq__cal-sq--${item.state}`} />
                                <span className="hq__cal-ch">{itemChannel(item.channel)}</span>
                                <span className="hq__cal-title">{item.title}</span>
                              </button>
                            ))}
                          </span>
                        </>
                      )

                      if (!day.inMonth) {
                        return (
                          <div className="hq__cal-cell hq__cal-cell--out" key={day.key}>
                            {cell}
                          </div>
                        )
                      }

                      return (
                        <div
                          key={day.key}
                          className={['hq__cal-cell', calendarOver === day.key ? 'is-drop' : ''].join(' ').trim()}
                          role="button"
                          tabIndex={0}
                          onClick={() => setCalendarDayKey(day.key)}
                          onDragOver={(event) => {
                            if (!calendarDrag) return
                            event.preventDefault()
                            setCalendarOver(day.key)
                          }}
                          onDragLeave={() => setCalendarOver((key) => (key === day.key ? null : key))}
                          onDrop={(event) => {
                            event.preventDefault()
                            const id = calendarDrag
                            setCalendarDrag(null)
                            setCalendarOver(null)
                            if (id) void moveDrafts([id], day.key)
                          }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' || event.key === ' ') {
                              event.preventDefault()
                              setCalendarDayKey(day.key)
                            }
                          }}
                        >
                          {cell}
                        </div>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {panel === 'jobs' && (
            <div className="hq__panel-body hq__jobs">
              {openJobRow ? (
                <>
                  <button
                    className="hq__mini hq__mini--ghost hq__job-back"
                    onClick={() => {
                      setOpenJob(null)
                      setOpenRun(null)
                    }}
                  >
                    Back to jobs
                  </button>

                  <h3 className="hq__job-title">{openJobRow.title}</h3>
                  <p className="hq__job-meta">
                    {ROLE_MAP[openJobRow.role]?.title ?? openJobRow.role} · {cadenceWords(openJobRow)} ·{' '}
                    {openJobRow.timezone}
                  </p>
                  <p className="hq__job-meta">
                    {openJobRow.status === 'paused' ? 'Paused' : `Next ${zonedWords(openJobRow.nextRunAt, openJobRow.timezone)}`}
                    {openJobRow.lastRunAt ? ` · Last ${zonedWords(openJobRow.lastRunAt, openJobRow.timezone)}` : ''}
                  </p>
                  <div className="hq__card-actions hq__job-actions">
                    <button
                      className="hq__mini"
                      onClick={() => void setJobStatus(openJobRow, openJobRow.status === 'active' ? 'paused' : 'active')}
                      disabled={busy === `job-${openJobRow.id}`}
                    >
                      {busy === `job-${openJobRow.id}`
                        ? 'Saving…'
                        : openJobRow.status === 'active'
                          ? 'Pause'
                          : 'Resume'}
                    </button>
                    <button
                      className="hq__mini hq__mini--ghost"
                      onClick={() => void deleteJob(openJobRow)}
                      disabled={busy === `job-delete-${openJobRow.id}`}
                    >
                      {busy === `job-delete-${openJobRow.id}` ? 'Deleting…' : 'Delete'}
                    </button>
                  </div>

                  {openRunRow ? (
                    <article className="hq__paper hq__paper--chat hq__draft">
                      <div className="hq__paper-head">
                        <div className="hq__draft-head">
                          <b>{openJobRow.title}</b>
                          <small className="hq__draft-note">Draft · nothing was published</small>
                          {openRunRow.late && openRunRow.plannedAt ? (
                            <small className="hq__draft-note">
                              Ran late. Planned for {zonedWords(openRunRow.plannedAt, openJobRow.timezone)}.
                            </small>
                          ) : null}
                        </div>
                        <button className="hq__close" onClick={() => setOpenRun(null)} aria-label="Close draft">
                          ×
                        </button>
                      </div>
                      <div className="hq__paper-body">
                        {openRunRow.status === 'failed' ? (
                          <p className="hq__error">{openRunRow.error ?? 'That run failed.'}</p>
                        ) : openRunRow.output ? (
                          <Rich text={openRunRow.output} />
                        ) : (
                          <p className="hq__muted">This run is still going.</p>
                        )}
                      </div>
                    </article>
                  ) : (
                    <>
                      <p className="hq__label">Runs</p>
                      {openJobRow.runs.length === 0 ? (
                        <p className="hq__muted">No runs yet. The first run writes a draft here.</p>
                      ) : (
                        <ul className="hq__runs">
                          {openJobRow.runs.map((run) => (
                            <li key={run.id}>
                              <button className="hq__run" onClick={() => setOpenRun(run.id)}>
                                <span className="hq__run-row">
                                  <span className="hq__run-when">
                                    {zonedWords(run.startedAt, openJobRow.timezone)}
                                    {run.late && run.plannedAt
                                      ? ` · ran late · planned ${zonedWords(run.plannedAt, openJobRow.timezone)}`
                                      : ''}
                                  </span>
                                  <span className={run.status === 'failed' ? 'hq__chip hq__chip--bad' : 'hq__chip'}>
                                    {run.status === 'failed' ? 'Failed' : run.status === 'running' ? 'Running' : 'Draft'}
                                  </span>
                                </span>
                                <span className="hq__run-line">{runLine(run)}</span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                </>
              ) : jobs.length === 0 ? (
                <>
                  <p className="hq__muted">No jobs yet.</p>
                  <button
                    className="hq__mini"
                    onClick={() => startAsk('Write one short LinkedIn post every day at 9am.')}
                  >
                    Ask for a schedule
                  </button>
                </>
              ) : (
                <>
                  <p className="hq__label">Scheduled</p>
                  <div className="hq__cards">
                    {jobs.map((job) => (
                      <article key={job.id} className="hq__card hq__job">
                        <button
                          className="hq__job-main"
                          onClick={() => {
                            setOpenJob(job.id)
                            setOpenRun(null)
                          }}
                        >
                          <span className="hq__job-name">{job.title}</span>
                          <span className="hq__job-meta">
                            {ROLE_MAP[job.role]?.title ?? job.role} · {cadenceWords(job)}
                          </span>
                          <span className="hq__job-meta">
                            {job.status === 'paused' ? 'Paused' : `Next ${zonedWords(job.nextRunAt, job.timezone)}`}
                          </span>
                          <span className="hq__job-last">{job.runs[0] ? runLine(job.runs[0]) : 'No runs yet.'}</span>
                        </button>
                        <button
                          className="hq__mini hq__mini--ghost"
                          onClick={() => void setJobStatus(job, job.status === 'active' ? 'paused' : 'active')}
                          disabled={busy === `job-${job.id}`}
                        >
                          {busy === `job-${job.id}` ? 'Saving…' : job.status === 'active' ? 'Pause' : 'Resume'}
                        </button>
                      </article>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          {panel === 'settings' && (
            <div className="hq__panel-body">
              

              <p className="hq__label">Company brief</p>
              <div className="hq__channel hq__channel--stack">
                <div className="hq__channel-row">
                  <div className="hq__card-text">
                    <b>{company?.complete ? 'Your CMO knows the company' : 'Not written yet'}</b>
                    <small>
                      {company?.sells
                        ? company.sells
                        : 'Four short screens: what you sell, who buys it, the quarter goal and your numbers.'}
                    </small>
                  </div>
                  <button className="hq__mini" onClick={() => setBrief('edit')}>
                    Edit
                  </button>
                </div>
              </div>

              <p className="hq__label">AI connection</p>
              <div className="hq__channel hq__channel--stack">
                <div className="hq__channel-row">
                  <div className="hq__card-text">
                    <b>{check ? (check.ok ? 'Live' : 'Not answering') : 'OpenRouter'}</b>
                    <small>
                      {check
                        ? check.ok
                          ? `${check.provider} · ${check.model} · ${check.ms} ms · “${check.sample}”`
                          : check.error
                        : 'Sends one real request.'}
                    </small>
                  </div>
                  <button className="hq__mini" onClick={() => void checkConnection()} disabled={checking}>
                    {checking ? 'Checking…' : 'Test'}
                  </button>
                </div>
                {check && check.tried.length > 0 && (
                  <p className="hq__muted">
                    {check.tried.map((item) => `${item.provider}: ${item.message}`).join(' · ')}
                  </p>
                )}
              </div>

              <p className="hq__label">Agent tools</p>
              <div className="hq__channel hq__channel--stack">
                <div className="hq__channel-row">
                  <div className="hq__card-text">
                    <b>Web search</b>
                    <small>
                      {data.tools.search
                        ? `${data.tools.searchProvider} key is live`
                        : 'Off · add TAVILY_API_KEY, BRAVE_SEARCH_API_KEY or SERPER_API_KEY'}
                    </small>
                  </div>
                  <span className={data.tools.search ? 'hq__tool hq__tool--on' : 'hq__tool'}>
                    {data.tools.search ? 'On' : 'Off'}
                  </span>
                </div>
                <div className="hq__channel-row">
                  <div className="hq__card-text">
                    <b>Page fetch</b>
                    <small>Reads a public page as text. No key needed.</small>
                  </div>
                  <span className="hq__tool hq__tool--on">On</span>
                </div>
                <div className="hq__channel-row">
                  <div className="hq__card-text">
                    <b>Headless browser</b>
                    <small>
                      {data.tools.browser
                        ? 'Connected · click, type and read JS-heavy pages'
                        : 'Off · set BROWSER_WS_ENDPOINT to a CDP WebSocket'}
                    </small>
                  </div>
                  <span className={data.tools.browser ? 'hq__tool hq__tool--on' : 'hq__tool'}>
                    {data.tools.browser ? 'On' : 'Off'}
                  </span>
                </div>
                <p className="hq__muted">The nanobot can use the same tools at /api/mcp.</p>
              </div>

              <p className="hq__label">People</p>
              {agents.map((agent) => (
                <div className="hq__person" key={agent.id}>
                  <div className="hq__person-head">
                    <CharThumb sheet={spriteOf(agent)} size={20} />
                    <div className="hq__card-text">
                      <input
                        key={agent.name}
                        className="hq__rename"
                        defaultValue={agent.name}
                        maxLength={24}
                        aria-label={`Name for ${agent.name}`}
                        onBlur={(event) => {
                          const value = event.target.value.trim()
                          if (value && value !== agent.name) void styleAgent(agent, { name: value })
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') event.currentTarget.blur()
                        }}
                      />
                      <small>{ROLE_MAP[agent.role]?.title ?? agent.role}</small>
                    </div>
                  </div>

                  <div className="hq__sprite-grid">
                    {Array.from({ length: 9 }, (_, n) => (
                      <button
                        key={n}
                        className={spriteOf(agent) === n ? 'hq__sprite hq__sprite--on' : 'hq__sprite'}
                        onClick={() => void styleAgent(agent, { sprite: n })}
                        disabled={busy === `style-${agent.id}`}
                        aria-label={`Character ${n + 1} for ${agent.name}`}
                      >
                        <CharThumb sheet={n} size={16} />
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              <p className="hq__label">Furniture sets</p>
              <div className="hq__cards">
                {DECOR_SETS.map((set) => {
                  const on = decor.includes(set.id)
                  return (
                    <article className="hq__set" key={set.id}>
                      <div className="hq__card-text">
                        <b>{set.name}</b>
                        <small>{set.blurb}</small>
                      </div>
                      <button
                        className={on ? 'hq__mini hq__mini--ghost' : 'hq__mini'}
                        onClick={() => void toggleDecor(set.id)}
                        disabled={busy === `decor-${set.id}`}
                      >
                        {on ? 'Remove' : 'Add'}
                      </button>
                    </article>
                  )
                })}
              </div>

              <p className="hq__label">Office radio</p>
              <OfficeRadio />
            </div>
          )}
        </aside>
      )}

      {brief && (
        <Onboarding
          mode={brief}
          initial={company}
          company={data.me.company}
          onClose={() => setBrief(null)}
          onSaved={(next) => {
            setCompany(next)
            setBrief(null)
          }}
        />
      )}

      {view === 'office' && profile && (
        <section className="hq__profile" aria-label={`${profile.name}, ${statusText(profile, isWorking(profile))}`}>
          <div className="hq__profile-head">
            <AgentSprite roleSlug={profile.role} name={profile.name} size={2} />
            <div className="hq__card-text">
              <b>{profile.name}</b>
              <small>{ROLE_MAP[profile.role]?.title ?? profile.role}</small>
            </div>
            <span className="hq__state">
              <Dot agent={profile} working={isWorking(profile)} />
              {statusText(profile, isWorking(profile))}
            </span>
            <button className="hq__close" onClick={() => setProfileId(null)} aria-label="Close">
              ×
            </button>
          </div>

          <div className="hq__profile-body">
            {profileDoc && (
              <details className="hq__profile-doc">
                <summary>
                  Latest deliverable: <b>{profileDoc.title}</b>
                </summary>
                <div className="hq__profile-paper">
                  <Rich text={profileDoc.body} />
                </div>
              </details>
            )}
            {profileMessages.length > 0 ? (
              <Rich text={profileMessages[profileMessages.length - 1].body} />
            ) : (
              <p className="hq__muted">No brief yet. Ask your CMO for work.</p>
            )}
          </div>
        </section>
      )}
    </div>
  )
}
