/**
 * Read a schedule from a plain sentence. This is the safety net for the CMO:
 * when the model is slow or empty, a clear request still becomes a real job.
 *
 * Pure functions only, so scripts/test-schedule.ts can prove the common shapes.
 */

import { parseTime } from './jobs.ts'

export type ParsedSchedule = {
  title: string
  instruction: string
  role: string
  cadence: string
  times: string[]
  timezone: string
}

const DAY_TOKENS: Record<string, string> = {
  mon: 'mon',
  monday: 'mon',
  tue: 'tue',
  tues: 'tue',
  tuesday: 'tue',
  wed: 'wed',
  wednesday: 'wed',
  thu: 'thu',
  thur: 'thu',
  thurs: 'thu',
  thursday: 'thu',
  fri: 'fri',
  friday: 'fri',
  sat: 'sat',
  saturday: 'sat',
  sun: 'sun',
  sunday: 'sun',
}

const ZONE_ALIASES: Record<string, string> = {
  utc: 'UTC',
  gmt: 'UTC',
  et: 'America/New_York',
  est: 'America/New_York',
  edt: 'America/New_York',
  ct: 'America/Chicago',
  cst: 'America/Chicago',
  cdt: 'America/Chicago',
  mt: 'America/Denver',
  mst: 'America/Denver',
  mdt: 'America/Denver',
  pt: 'America/Los_Angeles',
  pst: 'America/Los_Angeles',
  pdt: 'America/Los_Angeles',
  bst: 'Europe/London',
  cet: 'Europe/Paris',
  cest: 'Europe/Paris',
}

function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone }).format(new Date())
    return true
  } catch {
    return false
  }
}

function readZone(text: string): string {
  const iana = /\b([A-Za-z]+(?:\/[A-Za-z_]+)+)\b/.exec(text)
  if (iana && validZone(iana[1])) return iana[1]

  const alias = /\b(utc|gmt|et|est|edt|ct|cst|cdt|mt|mst|mdt|pt|pst|pdt|bst|cet|cest)\b/i.exec(text)
  if (alias) return ZONE_ALIASES[alias[1].toLowerCase()] ?? 'UTC'

  return 'UTC'
}

function readTimes(text: string): string[] {
  const found: { hour: number; minute: number }[] = []

  const withSuffix = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/gi
  for (const match of text.matchAll(withSuffix)) {
    const parsed = parseTime(match[0])
    if (parsed) found.push(parsed)
  }

  const clock = /\b(\d{1,2}):(\d{2})\b(?!\s*(?:am|pm))/gi
  for (const match of text.matchAll(clock)) {
    const parsed = parseTime(match[0])
    if (parsed) found.push(parsed)
  }

  // "at 9, 13 and 17" has no colon and no suffix. Read the list after "at".
  if (!found.length) {
    const at = /\bat\s+([^.!?]*)/i.exec(text)
    if (at) {
      for (const match of at[1].matchAll(/\b\d{1,2}(?::\d{2})?\b/g)) {
        const parsed = parseTime(match[0])
        if (parsed) found.push(parsed)
      }
    }
  }

  const unique = new Map<string, { hour: number; minute: number }>()
  for (const time of found) {
    unique.set(`${time.hour}:${time.minute}`, time)
  }

  return Array.from(unique.values())
    .sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute))
    .map((time) => `${String(time.hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`)
}

function readCadence(text: string): string {
  const lower = text.toLowerCase()
  if (/\b(hourly|every hour|each hour)\b/.test(lower)) return 'hourly'

  const days = new Set<string>()
  for (const token of lower.split(/[^a-z]+/)) {
    const day = DAY_TOKENS[token]
    if (day) days.add(day)
  }
  if (days.size) return Array.from(days).join(',')

  if (/\b(weekday|weekdays|workday|workdays)\b/.test(lower)) return 'mon,tue,wed,thu,fri'
  if (/\b(weekend|weekends)\b/.test(lower)) return 'sat,sun'
  if (/\b(weekly|every week|each week|once a week)\b/.test(lower)) return 'weekly'
  return 'daily'
}

function readRole(text: string): string {
  const lower = text.toLowerCase()
  if (/\b(email|newsletter|inbox|subject line|drip)\b/.test(lower)) return 'email'
  if (/\b(linkedin|twitter|x post|instagram|social|tweet)\b/.test(lower)) return 'social'
  if (/\b(seo|search engine|keyword|organic)\b/.test(lower)) return 'seo'
  if (/\b(ad|ads|paid|ppc|campaign|media buy)\b/.test(lower)) return 'paid'
  if (/\b(analytics|report|metrics|dashboard)\b/.test(lower)) return 'analytics'
  if (/\b(video|clip|reel|short)\b/.test(lower)) return 'video'
  if (/\b(brand|positioning|naming)\b/.test(lower)) return 'brand'
  if (/\b(landing page|headline|copy|sales page)\b/.test(lower)) return 'copy'
  return 'content'
}

function channelWord(role: string, text: string): string {
  const lower = text.toLowerCase()
  if (role === 'email') return 'email'
  if (role === 'social') return /\blinkedin\b/.test(lower) ? 'LinkedIn post' : 'social post'
  if (role === 'seo') return 'SEO brief'
  if (role === 'paid') return 'ad copy'
  if (role === 'analytics') return 'analytics report'
  if (role === 'video') return 'video plan'
  if (role === 'brand') return 'brand brief'
  if (role === 'copy') return 'copy'
  if (/\bsubstack\b/.test(lower)) return /\bnote\b/.test(lower) ? 'Substack note' : 'Substack post'
  return 'marketing draft'
}

function cadenceWord(cadence: string): string {
  if (cadence === 'hourly') return 'Hourly'
  if (cadence === 'weekly' || cadence.includes(',')) return 'Weekly'
  return 'Daily'
}

function readTitle(text: string, role: string, cadence: string): string {
  const called = /(?:called|named)\s+["“']?([^"”'\n]+)/i.exec(text)
  if (called) {
    const title = called[1]
      .replace(/\s+(?:at|every|each|on)\s+.*$/i, '')
      .replace(/[.,;:]+$/, '')
      .trim()
    if (title.length >= 3) return title.slice(0, 90)
  }
  return `${cadenceWord(cadence)} ${channelWord(role, text)}`.slice(0, 90)
}

/**
 * A schedule request, or null when no run time is clear. The caller can then
 * ask one short question instead of guessing a time.
 */
export function parseScheduleRequest(message: string): ParsedSchedule | null {
  const text = String(message ?? '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return null

  const times = readTimes(text)
  if (!times.length) return null

  const cadence = readCadence(text)
  const role = readRole(text)
  return {
    title: readTitle(text, role, cadence),
    instruction: text.slice(0, 2000),
    role,
    cadence,
    times,
    timezone: readZone(text),
  }
}
