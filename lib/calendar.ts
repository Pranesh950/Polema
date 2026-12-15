/**
 * The content calendar. Drafts already carry a planned slot, a channel and a
 * state, so the month is a grouping problem, not a new store.
 *
 * Pure functions only: scripts/test-calendar.ts calls them directly.
 */

import { wallTimeToDate } from './jobs.ts'

export type CalendarState = 'draft' | 'approved' | 'sent' | 'failed'

/** The draft fields the calendar reads. A DraftData fits this shape. */
export type CalendarDraft = {
  id: string
  brandId?: string | null
  title: string
  channel: string
  status: 'draft' | 'approved'
  plannedAt: string | null
  publishStatus: 'not_queued' | 'queued' | 'sending' | 'sent' | 'failed'
}

export type CalendarItem = CalendarDraft & {
  state: CalendarState
  /** Minutes after midnight, UTC. Used to sort one day. */
  minutes: number
}

export type CalendarDay = {
  /** YYYY-MM-DD */
  key: string
  day: number
  inMonth: boolean
}

export type MonthCounts = { total: number; approved: number; sent: number }

export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** YYYY-MM for a real date. */
export function monthKeyOf(date: Date): string {
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}`
}

/** A month from the URL, or this month when it is missing or wrong. */
export function readMonth(raw: string | null | undefined, now = new Date()): string {
  const text = String(raw ?? '').trim()
  const match = /^(\d{4})-(\d{2})$/.exec(text)
  if (!match) return monthKeyOf(now)
  const year = Number(match[1])
  const month = Number(match[2])
  if (year < 2000 || year > 2100 || month < 1 || month > 12) return monthKeyOf(now)
  return `${year}-${pad(month)}`
}

export function monthParts(key: string): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec(key)
  if (!match) {
    const now = new Date()
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1 }
  }
  return { year: Number(match[1]), month: Number(match[2]) }
}

/** "December 2026". */
export function monthTitle(key: string): string {
  const { year, month } = monthParts(key)
  return `${MONTHS[month - 1]} ${year}`
}

/** One month forward or back. */
export function shiftMonth(key: string, delta: number): string {
  const { year, month } = monthParts(key)
  const index = year * 12 + (month - 1) + delta
  return `${Math.floor(index / 12)}-${pad((index % 12) + 1)}`
}

/**
 * The grid: Monday first, whole weeks, so the month reads as a month at any
 * width. Days outside the month are drawn muted and are not clickable.
 */
export function monthGrid(key: string): CalendarDay[] {
  const { year, month } = monthParts(key)
  const first = new Date(Date.UTC(year, month - 1, 1))
  const lead = (first.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const total = Math.ceil((lead + daysInMonth) / 7) * 7

  const days: CalendarDay[] = []
  for (let step = 0; step < total; step += 1) {
    const date = new Date(Date.UTC(year, month - 1, 1 - lead + step))
    days.push({
      key: `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`,
      day: date.getUTCDate(),
      inMonth: date.getUTCMonth() === month - 1,
    })
  }
  return days
}

/** The state as colour only: the square in the calendar. */
export function draftState(draft: Pick<CalendarDraft, 'status' | 'publishStatus'>): CalendarState {
  if (draft.publishStatus === 'sent') return 'sent'
  if (draft.publishStatus === 'failed') return 'failed'
  return draft.status === 'approved' ? 'approved' : 'draft'
}

function plannedDate(draft: Pick<CalendarDraft, 'plannedAt'>): Date | null {
  if (!draft.plannedAt) return null
  const date = new Date(draft.plannedAt)
  return Number.isNaN(date.getTime()) ? null : date
}

/** The viewer's clock parts for one moment. Bad zones fall back to UTC. */
function zoneParts(date: Date, timeZone: string): { year: number; month: number; day: number; hour: number; minute: number } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date)
    const value = (type: string) => Number(parts.find((part) => part.type === type)?.value)
    const hour = value('hour')
    return {
      year: value('year'),
      month: value('month'),
      day: value('day'),
      hour: hour === 24 ? 0 : hour,
      minute: value('minute'),
    }
  } catch {
    return {
      year: date.getUTCFullYear(),
      month: date.getUTCMonth() + 1,
      day: date.getUTCDate(),
      hour: date.getUTCHours(),
      minute: date.getUTCMinutes(),
    }
  }
}

/** The local day key for a moment, in the viewer's zone. */
export function dayKeyOfDate(date: Date, timeZone = 'UTC'): string {
  const parts = zoneParts(date, timeZone)
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

/** The local month key for a moment, in the viewer's zone. */
export function monthKeyOfDate(date: Date, timeZone = 'UTC'): string {
  const parts = zoneParts(date, timeZone)
  return `${parts.year}-${pad(parts.month)}`
}

/** The local day key for a draft's planned slot. */
export function dayKeyOf(draft: Pick<CalendarDraft, 'plannedAt'>, timeZone = 'UTC'): string | null {
  const date = plannedDate(draft)
  if (!date) return null
  return dayKeyOfDate(date, timeZone)
}

/**
 * The drafts of one brand in one month, in time order. A draft with no
 * `planned_at` never appears, and another brand's draft never appears.
 */
export function calendarDrafts(
  drafts: CalendarDraft[],
  key: string,
  brandId: string | null,
  timeZone = 'UTC',
): CalendarItem[] {
  return drafts
    .filter((draft) => (brandId ? draft.brandId === undefined || draft.brandId === brandId : true))
    .map((draft) => {
      const date = plannedDate(draft)
      if (!date) return null
      const parts = zoneParts(date, timeZone)
      if (`${parts.year}-${pad(parts.month)}` !== key) return null
      return {
        ...draft,
        state: draftState(draft),
        minutes: parts.hour * 60 + parts.minute,
      }
    })
    .filter((item): item is CalendarItem => item !== null)
    .sort((a, b) => a.minutes - b.minutes || a.title.localeCompare(b.title))
}

/** The month, grouped by day. Only days inside the month get a key. */
export function calendarByDay(
  drafts: CalendarDraft[],
  key: string,
  brandId: string | null,
  timeZone = 'UTC',
): Record<string, CalendarItem[]> {
  const byDay: Record<string, CalendarItem[]> = {}
  for (const item of calendarDrafts(drafts, key, brandId, timeZone)) {
    const day = dayKeyOf(item, timeZone)
    if (!day) continue
    if (!byDay[day]) byDay[day] = []
    byDay[day].push(item)
  }
  return byDay
}

/**
 * Every loaded draft, grouped by day, including the days outside the month.
 * The grid draws those cells muted, so nothing loaded stays invisible.
 */
export function draftsByDay(
  drafts: CalendarDraft[],
  brandId: string | null,
  timeZone = 'UTC',
): Record<string, CalendarItem[]> {
  const byDay: Record<string, CalendarItem[]> = {}
  for (const draft of drafts) {
    if (brandId && draft.brandId !== undefined && draft.brandId !== brandId) continue
    const day = dayKeyOf(draft, timeZone)
    const date = plannedDate(draft)
    if (!day || !date) continue
    const parts = zoneParts(date, timeZone)
    const item: CalendarItem = {
      ...draft,
      state: draftState(draft),
      minutes: parts.hour * 60 + parts.minute,
    }
    if (!byDay[day]) byDay[day] = []
    byDay[day].push(item)
  }
  for (const day of Object.keys(byDay)) {
    byDay[day].sort((a, b) => a.minutes - b.minutes || a.title.localeCompare(b.title))
  }
  return byDay
}

/** Approved counts every approved draft; sent counts what went out. */
export function monthCounts(items: CalendarItem[]): MonthCounts {
  return {
    total: items.length,
    approved: items.filter((item) => item.status === 'approved').length,
    sent: items.filter((item) => item.publishStatus === 'sent').length,
  }
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

/** "12 drafts this month · 5 approved · 3 sent". */
export function calendarLine(counts: MonthCounts): string {
  return `${plural(counts.total, 'draft')} this month · ${counts.approved} approved · ${counts.sent} sent`
}

/** A short label for one item: the channel, then the title. */
export function itemChannel(channel: string): string {
  switch (channel) {
    case 'substack_note':
      return 'Note'
    case 'substack_post':
      return 'Post'
    case 'linkedin':
      return 'LinkedIn'
    case 'email':
      return 'Email'
    default:
      return 'Other'
  }
}

/**
 * The range the month grid covers: from the Monday before the 1st to the
 * Sunday after the last day. The store loads exactly this window.
 */
export function monthRange(key: string): { from: string; to: string } {
  const days = monthGrid(key)
  return { from: days[0].key, to: days[days.length - 1].key }
}

/** A sent draft is history and cannot move. */
export function canMove(draft: Pick<CalendarDraft, 'publishStatus'>): boolean {
  return draft.publishStatus !== 'sent'
}

/** The clock time of a planned slot, in the brand's zone. */
function zoneClock(iso: string, timeZone: string): { hour: number; minute: number } | null {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date)
    const hour = Number(parts.find((part) => part.type === 'hour')?.value)
    const minute = Number(parts.find((part) => part.type === 'minute')?.value)
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null
    return { hour: hour === 24 ? 0 : hour, minute }
  } catch {
    return null
  }
}

/**
 * The new planned slot. A draft keeps its time of day; a draft with no time
 * gets 09:00 in the brand's zone.
 */
export function movedPlannedAt(
  draft: Pick<CalendarDraft, 'plannedAt'>,
  dayKey: string,
  timeZone = 'UTC',
): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dayKey ?? ''))
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])

  const clock = draft.plannedAt ? zoneClock(draft.plannedAt, timeZone) : null
  const hour = clock?.hour ?? 9
  const minute = clock?.minute ?? 0

  return wallTimeToDate(year, month, day, hour, minute, timeZone || 'UTC').toISOString()
}

/** Every movable draft of a day, with its new slot. Sent drafts are left out. */
export function moveDay(
  drafts: CalendarDraft[],
  dayKey: string,
  timeZone = 'UTC',
): { id: string; plannedAt: string }[] {
  return drafts
    .filter((draft) => canMove(draft))
    .map((draft) => {
      const plannedAt = movedPlannedAt(draft, dayKey, timeZone)
      return plannedAt ? { id: draft.id, plannedAt } : null
    })
    .filter((item): item is { id: string; plannedAt: string } => item !== null)
}
