/**
 * Scheduled jobs: time maths, plain words and the tick loop.
 *
 * This module has no database code and no network code, so the tick loop can be
 * tested with an in-memory store (scripts/test-jobs.ts). The Neon store lives in
 * lib/jobs-store.ts.
 */

export type JobStatus = 'active' | 'paused'
export type RunStatus = 'running' | 'done' | 'failed'

export type JobRecord = {
  id: string
  userId: string
  /** The brand this job writes for. A run reads this, not the brand on screen. */
  brandId: string | null
  title: string
  instruction: string
  role: string
  cadence: string
  minute: number
  hour: number
  days: number[] | null
  timezone: string
  status: JobStatus
  nextRunAt: string
  lastRunAt: string | null
  createdAt: string
}

export type JobRunRecord = {
  id: string
  jobId: string
  startedAt: string
  endedAt: string | null
  status: RunStatus
  output: string | null
  error: string | null
  /** The slot this run was planned for, when the row has one. */
  plannedAt: string | null
  late: boolean
  /** The draft this run wrote, when it wrote one. */
  draftId: string | null
}

/** A job the CMO just made, in the shape the chat card and the reply need. */
export type CreatedJob = {
  id: string
  title: string
  role: string
  when: string
  nextRunAt: string
}

export type JobToolkit = {
  create(input: {
    title: string
    instruction: string
    role: string
    cadence: string
    times: string[]
    timezone?: string
  }): Promise<CreatedJob[]>
  list(): Promise<JobRecord[]>
  setStatus(id: string, status: JobStatus): Promise<boolean>
  remove(id: string): Promise<boolean>
}

/* ------------------------------ words ------------------------------ */

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DAY_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const DAY_TOKENS: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
}

export function plainTime(hour: number, minute: number): string {
  const h = Math.max(0, Math.min(23, Math.round(hour)))
  const m = Math.max(0, Math.min(59, Math.round(minute)))
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
}

/** "9", "9am", "09:30", "17:00", "1 PM" → { hour, minute }. Null when unreadable. */
export function parseTime(raw: string): { hour: number; minute: number } | null {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase()
  const match = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(text)
  if (!match) return null
  let hour = Number(match[1])
  const minute = match[2] ? Number(match[2]) : 0
  const suffix = match[3]
  if (minute > 59) return null
  if (suffix === 'pm' && hour < 12) hour += 12
  if (suffix === 'am' && hour === 12) hour = 0
  if (hour > 23) return null
  return { hour, minute }
}

/** A cadence preset from words. "weekdays" and "mon,wed,fri" are accepted. */
export function parseCadence(raw: string): { cadence: 'daily' | 'weekly' | 'hourly'; days: number[] | null } {
  const text = String(raw ?? '')
    .trim()
    .toLowerCase()
  if (/hour/.test(text)) return { cadence: 'hourly', days: null }
  const days: number[] = []
  for (const token of text.split(/[^a-z]+/)) {
    if (token && token in DAY_TOKENS) days.push(DAY_TOKENS[token])
  }
  if (days.length) return { cadence: 'weekly', days: Array.from(new Set(days)).sort((a, b) => a - b) }
  if (/\bweekday/.test(text)) return { cadence: 'weekly', days: [1, 2, 3, 4, 5] }
  if (/\bweekend/.test(text)) return { cadence: 'weekly', days: [0, 6] }
  if (/\bweek/.test(text)) return { cadence: 'weekly', days: [1] }
  return { cadence: 'daily', days: null }
}

const DAY_WORD_RE = /\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)\b/i

/**
 * Use the cadence the model sent, but if it sent a bare "weekly" and the task
 * names a day, read that day. "Every Friday" must not become every Monday.
 */
export function cadenceFromAsk(raw: string, text = ''): { cadence: 'daily' | 'weekly' | 'hourly'; days: number[] | null } {
  const parsed = parseCadence(raw)
  if (
    parsed.cadence === 'weekly' &&
    !DAY_WORD_RE.test(raw) &&
    !/\b(weekday|weekend|workday)\b/i.test(raw) &&
    DAY_WORD_RE.test(text)
  ) {
    return parseCadence(text)
  }
  return parsed
}

/** "Every day at 09:00" / "Every Mon, Wed at 09:00" / "Every hour at :15". */
export function cadenceWords(job: Pick<JobRecord, 'cadence' | 'minute' | 'hour' | 'days'>): string {
  if (job.cadence === 'hourly') return `Every hour at :${String(job.minute).padStart(2, '0')}`
  const time = plainTime(job.hour, job.minute)
  if (job.cadence === 'weekly' && job.days && job.days.length) {
    const days = job.days.slice().sort((a, b) => a - b)
    const isWeekdays = days.length === 5 && days.every((d, i) => d === i + 1)
    const label = isWeekdays ? 'weekday' : days.map((d) => DAY_SHORT[d] ?? String(d)).join(', ')
    return `Every ${label} at ${time}`
  }
  return `Every day at ${time}`
}

export function dayWords(day: number): string {
  return DAY_NAMES[day] ?? String(day)
}

/** A readable moment in the job's own timezone. */
export function zonedWords(iso: string | Date, timezone: string): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso
  if (Number.isNaN(date.getTime())) return 'unknown'
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone || 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(date)
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ')
  }
}

/* ------------------------------ time maths ------------------------------ */

function partsInZone(date: Date, timeZone: string) {
  const format = new Intl.DateTimeFormat('en-US', {
    timeZone: timeZone || 'UTC',
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
  const parts: Record<string, string> = {}
  for (const part of format.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value
  }
  const rawHour = Number(parts.hour)
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(parts.minute),
    second: Number(parts.second),
  }
}

function zoneOffsetMs(date: Date, timeZone: string): number {
  const parts = partsInZone(date, timeZone)
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second)
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/** A wall-clock moment in a zone, as a real UTC date. */
export function wallTimeToDate(
  year: number,
  month: number,
  day: number,
  hour: number,
  minute: number,
  timeZone: string,
): Date {
  const wall = Date.UTC(year, month - 1, day, hour, minute)
  let stamp = wall - zoneOffsetMs(new Date(wall), timeZone)
  stamp = wall - zoneOffsetMs(new Date(stamp), timeZone)
  return new Date(stamp)
}

function localDayOfWeek(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay()
}

function addDays(year: number, month: number, day: number, offset: number) {
  const next = new Date(Date.UTC(year, month - 1, day + offset))
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() }
}

/**
 * The next run after `from`. Missed slots are skipped, never replayed, and the
 * result is always later than `from`.
 */
export function nextRunAt(job: Pick<JobRecord, 'cadence' | 'minute' | 'hour' | 'days' | 'timezone'>, from: Date): Date {
  const zone = job.timezone || 'UTC'
  const local = partsInZone(from, zone)
  const minute = Math.max(0, Math.min(59, job.minute))
  const hour = Math.max(0, Math.min(23, job.hour))
  const allowed = job.cadence === 'weekly' && job.days && job.days.length ? job.days : null
  const minimum = from.getTime() + 60_000

  if (job.cadence === 'hourly') {
    let candidate = wallTimeToDate(local.year, local.month, local.day, local.hour, minute, zone)
    if (candidate.getTime() < minimum) {
      candidate = wallTimeToDate(local.year, local.month, local.day, local.hour + 1, minute, zone)
    }
    for (let step = 0; step < 3 && candidate.getTime() < minimum; step += 1) {
      candidate = new Date(candidate.getTime() + 3_600_000)
    }
    return candidate
  }

  for (let offset = 0; offset <= 9; offset += 1) {
    const date = addDays(local.year, local.month, local.day, offset)
    if (allowed && !allowed.includes(localDayOfWeek(date.year, date.month, date.day))) continue
    const candidate = wallTimeToDate(date.year, date.month, date.day, hour, minute, zone)
    if (candidate.getTime() >= minimum) return candidate
  }
  return new Date(minimum)
}

/* ------------------------------ tick loop ------------------------------ */

/** A slot started later than this is marked as a late run. */
export const LATE_GRACE_MS = 10 * 60_000

export type JobRunStart = { jobId: string; at: Date; plannedAt: Date; late: boolean }

export type RunContext = { plannedAt: Date; late: boolean }

export type JobStore = {
  dueJobs(now: Date, limit: number): Promise<JobRecord[]>
  /** Compare-and-swap on next_run_at. False means another tick owns this job. */
  claim(job: JobRecord, next: Date, now: Date): Promise<boolean>
  startRun(start: JobRunStart): Promise<string>
  /** Point the run row at the draft it wrote. */
  linkRun(runId: string, draftId: string): Promise<void>
  finishRun(
    runId: string,
    patch: { status: 'done' | 'failed'; output?: string | null; error?: string | null; endedAt: Date },
  ): Promise<void>
  touchJob(jobId: string, at: Date): Promise<void>
}

export type TickResult = { due: number; ran: number; failed: number; skipped: number; late: number }

/**
 * Run every due job once. A job is claimed before its run starts, so two ticks
 * can overlap without firing the same job twice.
 */
export async function runDueJobs(options: {
  store: JobStore
  now: Date
  limit: number
  run: (job: JobRecord, context: RunContext) => Promise<{ output: string; draftId?: string | null }>
}): Promise<TickResult> {
  const { store, now, limit, run } = options
  const due = await store.dueJobs(now, Math.max(1, limit))
  let ran = 0
  let failed = 0
  let skipped = 0
  let late = 0

  for (const job of due) {
    // The slot the job was planned for. A tick that arrives after it runs the
    // job once and records the planned time; missed slots are never replayed.
    const plannedAt = new Date(job.nextRunAt)
    const isLate = now.getTime() - plannedAt.getTime() > LATE_GRACE_MS
    const next = nextRunAt(job, now)
    const claimed = await store.claim(job, next, now)
    if (!claimed) {
      skipped += 1
      continue
    }

    const runId = await store.startRun({ jobId: job.id, at: now, plannedAt, late: isLate })
    try {
      const result = await run(job, { plannedAt, late: isLate })
      if (result.draftId) await store.linkRun(runId, result.draftId)
      await store.finishRun(runId, { status: 'done', output: result.output, error: null, endedAt: new Date() })
      ran += 1
    } catch (error) {
      const message = error instanceof Error ? error.message.slice(0, 500) : 'unknown error'
      await store.finishRun(runId, { status: 'failed', output: null, error: message, endedAt: new Date() })
      failed += 1
    }
    if (isLate) late += 1
    await store.touchJob(job.id, new Date())
  }

  return { due: due.length, ran, failed, skipped, late }
}
