export type AgentData = {
  id: string
  role: string
  name: string
  approved: boolean
  paused: boolean
  sprite: number | null
}

export type MessageData = {
  id: string
  agentId: string
  conversationId?: string | null
  author: 'agent' | 'you'
  body: string
  /** A client-only button under a reply, such as "Set up brand". */
  action?: { type: 'brand'; label: string }
}

export type ConversationData = {
  id: string
  agentId: string
  title: string
  createdAt: string
  updatedAt: string
}

export type MediaData = {
  id: string
  name: string
  mime: string
  size: number
  seconds: number | null
  width: number | null
  height: number | null
  createdAt: string
}

export type JobRunData = {
  id: string
  jobId: string
  startedAt: string
  endedAt: string | null
  status: 'running' | 'done' | 'failed'
  output: string | null
  error: string | null
  plannedAt: string | null
  late: boolean
  draftId: string | null
}

/** Text an agent wrote. It is read, edited and approved in the office. Never sent. */
export type DraftData = {
  id: string
  jobId: string | null
  role: string
  title: string
  body: string
  channel: string
  status: 'draft' | 'approved'
  plannedAt: string | null
  createdAt: string
  updatedAt: string
  approvedAt: string | null
  brandName: string | null
  brandSnapshot: string | null
  publishStatus: 'not_queued' | 'queued' | 'sending' | 'sent' | 'failed'
  publishError: string | null
  publishedAt: string | null
  sentCopy: string | null
  destination: string | null
  attempts: number
  nextAttemptAt: string | null
}

/** The owner's brand brief, as the Brand panel edits it. */
export type BrandData = {
  name: string
  does: string
  audience: string
  voice: string
  offer: string
  proof: string
  banned: string
  sample: string
  channelNotes: string
}

/** One brand in the switcher. */
export type BrandSwitchData = {
  id: string
  name: string
  current: boolean
  archivedAt: string | null
}

/** One saved brief, as the Brand panel history shows it. */
export type BrandVersionData = {
  id: string
  savedAt: string
  snapshot: BrandData
}

/** One publish channel, as the Connections panel shows it. */
export type ConnectionData = {
  channel: string
  label: string
  needs: string
  connected: boolean
}

export type JobData = {
  id: string
  title: string
  instruction: string
  role: string
  cadence: string
  minute: number
  hour: number
  days: number[] | null
  timezone: string
  status: 'active' | 'paused'
  nextRunAt: string
  lastRunAt: string | null
  createdAt: string
  runs: JobRunData[]
}

export type DocData = {
  id: string
  agentId: string | null
  title: string
  kind: string
  body: string
  createdAt: string
}

export type { OfficeProfileData } from './profile'
import type { OfficeProfileData } from './profile'

export type OfficeToolsData = {
  search: boolean
  fetch: boolean
  browser: boolean
  searchProvider: string | null
}

export type OfficeData = {
  me: {
    email: string
    company: string
  }
  tools: OfficeToolsData
  profile: OfficeProfileData | null
  agents: AgentData[]
  messages: MessageData[]
  conversations: ConversationData[]
  media: MediaData[]
  documents: DocData[]
  jobs: JobData[]
  drafts: DraftData[]
  connections: ConnectionData[]
  currentBrandId: string | null
  brands: BrandSwitchData[]
  archivedBrands: BrandSwitchData[]
  brand: BrandData | null
  brandVersions: BrandVersionData[]
  /** The month the calendar shows, and the drafts inside its grid. */
  calendarMonth: string
  calendarDrafts: DraftData[]
  calendarTotal: number
  decor: string[]
}
