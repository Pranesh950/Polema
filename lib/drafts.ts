/**
 * Drafts: text an agent wrote that could be posted. A draft is never sent. The
 * owner reads it, may edit it, and marks it approved. The store is an interface
 * so the rules can be tested without a database (scripts/test-drafts.ts).
 */

import type { JobRecord } from './jobs'
import type { PublishStatus } from './publish/types'
import type { BrandProfile } from './brand'
import { brandBlock } from './brand.ts'

export type DraftChannel = 'substack_note' | 'substack_post' | 'linkedin' | 'email' | 'other'
export type DraftStatus = 'draft' | 'approved' | 'archived'

export const DRAFT_CHANNELS: DraftChannel[] = ['substack_note', 'substack_post', 'linkedin', 'email', 'other']

export type DraftRecord = {
  id: string
  userId: string
  /** The brand this draft belongs to. */
  brandId: string | null
  jobId: string | null
  role: string
  title: string
  body: string
  channel: DraftChannel
  status: DraftStatus
  plannedAt: string | null
  createdAt: string
  updatedAt: string
  approvedAt: string | null
  publishStatus: PublishStatus
  publishError: string | null
  publishedAt: string | null
  sentCopy: string | null
  destination: string | null
  attempts: number
  nextAttemptAt: string | null
  /** The brand brief this draft was written with. Kept forever. */
  brandName: string | null
  brandSnapshot: string | null
}

export type DraftCreate = {
  userId: string
  brandId?: string | null
  jobId?: string | null
  role?: string
  title: string
  body: string
  channel: DraftChannel
  plannedAt?: Date | null
  brandName?: string | null
  brandSnapshot?: string | null
}

export type DraftStore = {
  create(input: DraftCreate): Promise<DraftRecord>
  list(userId: string, brandId: string): Promise<DraftRecord[]>
  get(userId: string, id: string): Promise<DraftRecord | null>
  update(userId: string, id: string, patch: { title?: string; body?: string }, at: Date): Promise<DraftRecord | null>
  setStatus(userId: string, id: string, status: DraftStatus, at: Date): Promise<DraftRecord | null>
}

export type CreatedDraft = { id: string; title: string; channel: DraftChannel }

/** The CMO's draft tool, bound to one owner. */
export type DraftToolkit = {
  save(input: { title: string; body: string; channel: string }): Promise<DraftRecord>
}

export function channelLabel(channel: string): string {
  switch (channel) {
    case 'substack_note':
      return 'Substack note'
    case 'substack_post':
      return 'Substack post'
    case 'linkedin':
      return 'LinkedIn'
    case 'email':
      return 'Email'
    default:
      return 'Other'
  }
}

export function validChannel(value: unknown): DraftChannel {
  const text = String(value ?? '').trim().toLowerCase()
  return (DRAFT_CHANNELS as string[]).includes(text) ? (text as DraftChannel) : 'other'
}

/** Guess the channel from the job or the ask. A note is not a post. */
export function channelFromText(raw: string): DraftChannel {
  const text = String(raw ?? '').toLowerCase()
  if (/\blinkedin\b/.test(text)) return 'linkedin'
  if (/\b(email|newsletter|subject line|inbox)\b/.test(text)) return 'email'
  if (/\bsubstack\b/.test(text)) return /\bnote\b/.test(text) ? 'substack_note' : 'substack_post'
  return 'other'
}

/** Split one agent document into a draft title and body. */
export function splitDraftOutput(output: string, fallbackTitle: string): { title: string; body: string } {
  const text = String(output ?? '')
    .replace(/^```(?:markdown|md)?\s*/i, '')
    .replace(/\s*```\s*$/, '')
    .trim()
  const lines = text.split('\n')
  const heading = lines.findIndex((line) => /^#\s+\S/.test(line))
  if (heading >= 0) {
    const title = lines[heading].replace(/^#\s+/, '').trim().slice(0, 120)
    const body = lines.slice(heading + 1).join('\n').trim()
    if (title && body) return { title, body }
  }
  return { title: String(fallbackTitle || 'Draft').slice(0, 120), body: text }
}

/**
 * Copy must be ready to paste. Replace common bracketed placeholders with
 * plain words rather than leaving a hole the owner has to clean up.
 */
export function scrubPlaceholders(body: string): string {
  const text = String(body ?? '')
  if (!/\[[^\]\n]{1,80}\]/.test(text)) return text
  const lines = text.split('\n').map((line) => {
    const trimmed = line.trim()
    if (/^\[[^\]\n]*(link|url|signup|sign-up|cta)[^\]\n]*\]$/i.test(trimmed)) {
      return 'Reply to this email and we will send you the sign-up link.'
    }
    return line
      .replace(/\b(hi|hey|hello)\s+\[(?:first name|name)\]/gi, '$1 there')
      .replace(/\[(?:first name|name)\]/gi, 'there')
      .replace(/\[(?:your name|sender name|signature)\]/gi, 'The team')
      .replace(/\[(?:company|your company|company name|brand)\]/gi, 'our team')
      .replace(/\[(?:date|deadline)\]/gi, 'soon')
      .replace(/\[[^\]\n]{1,80}\]/g, '')
  })
  return lines
    .join('\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
}

/** A job run turns its document into one draft, linked to the job and the run. */
export function createDraftFromRun(
  store: DraftStore,
  input: {
    userId: string
    job: Pick<JobRecord, 'id' | 'role' | 'title' | 'instruction' | 'brandId'>
    output: string
    plannedAt: Date
    /** The brief the agent read. Its text is kept on the draft. */
    brand?: BrandProfile | null
  },
): Promise<DraftRecord> {
  const { title, body } = splitDraftOutput(input.output, input.job.title)
  const channel = channelFromText(`${input.job.title} ${input.job.instruction}`)
  return store.create({
    userId: input.userId,
    brandId: input.job.brandId ?? null,
    jobId: input.job.id,
    role: input.job.role,
    title,
    body: scrubPlaceholders(body),
    channel,
    plannedAt: input.plannedAt,
    brandName: input.brand?.name?.trim() || null,
    brandSnapshot: brandBlock(input.brand, channel) || null,
  })
}

/** The owner read it and said yes. The only thing this does is record that. */
export function approveDraft(store: DraftStore, userId: string, id: string, at = new Date()) {
  return store.setStatus(userId, id, 'approved', at)
}

export function reopenDraft(store: DraftStore, userId: string, id: string, at = new Date()) {
  return store.setStatus(userId, id, 'draft', at)
}

/** A file name a person would recognise. */
export function draftFileName(title: string, channel: DraftChannel, ext: 'md' | 'csv', at = new Date()): string {
  const slug =
    String(title ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'draft'
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
  return `${slug}-${channel}-${day}.${ext}`
}

function csvCell(value: string): string {
  const text = String(value ?? '').trim()
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * A CSV version when the body is tabular: a markdown table, or a list where
 * every row carries commas. Null when the text is prose.
 */
export function csvFromMarkdown(body: string): string | null {
  const lines = String(body ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
  if (!lines.length) return null

  const table = lines.filter((line) => line.startsWith('|'))
  if (table.length >= 2) {
    const rows = table
      .filter((line) => !/^\|?[\s:|-]+\|?$/.test(line))
      .map((line) =>
        line
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map(csvCell),
      )
    if (rows.length >= 2) return rows.map((row) => row.join(',')).join('\n')
  }

  if (lines.length >= 2 && lines.every((line) => line.includes(','))) {
    return lines
      .map((line) =>
        line
          .split(',')
          .map(csvCell)
          .join(','),
      )
      .join('\n')
  }

  return null
}
