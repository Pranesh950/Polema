import type { Sql } from './db'
import {
  cadenceFromAsk,
  cadenceWords,
  nextRunAt,
  parseTime,
  plainTime,
  type CreatedJob,
  type JobRecord,
  type JobRunRecord,
  type JobStatus,
  type JobStore,
  type JobToolkit,
} from './jobs'
import { ROLE_MAP } from './roles'

type Row = Record<string, any>

function iso(value: unknown): string {
  return new Date(String(value)).toISOString()
}

function days(value: unknown): number[] | null {
  if (Array.isArray(value)) return value.map((item) => Number(item)).filter((item) => Number.isInteger(item))
  if (typeof value === 'string' && value.startsWith('{')) {
    const inner = value.slice(1, -1).trim()
    if (!inner) return []
    return inner
      .split(',')
      .map((item) => Number(item))
      .filter((item) => Number.isInteger(item))
  }
  return null
}

export function jobFromRow(row: Row): JobRecord {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    brandId: row.brand_id ? String(row.brand_id) : null,
    title: String(row.title),
    instruction: String(row.instruction),
    role: String(row.role),
    cadence: String(row.cadence),
    minute: Number(row.minute),
    hour: Number(row.hour),
    days: days(row.days),
    timezone: String(row.timezone),
    status: String(row.status) === 'paused' ? 'paused' : 'active',
    nextRunAt: iso(row.next_run_at),
    lastRunAt: row.last_run_at ? iso(row.last_run_at) : null,
    createdAt: iso(row.created_at),
  }
}

export function runFromRow(row: Row): JobRunRecord {
  return {
    id: String(row.id),
    jobId: String(row.job_id),
    startedAt: iso(row.started_at),
    endedAt: row.ended_at ? iso(row.ended_at) : null,
    status: String(row.status) === 'done' || String(row.status) === 'failed' ? (String(row.status) as 'done' | 'failed') : 'running',
    output: row.output === null || row.output === undefined ? null : String(row.output),
    error: row.error === null || row.error === undefined ? null : String(row.error),
    plannedAt: row.planned_at ? iso(row.planned_at) : null,
    late: Boolean(row.late),
    draftId: row.draft_id ? String(row.draft_id) : null,
  }
}

/** The store the tick route uses. Claim is a single UPDATE, so it is atomic. */
export function jobStore(sql: Sql): JobStore {
  return {
    async dueJobs(now, limit) {
      const rows = await sql`
        select id, user_id, brand_id, title, instruction, role, cadence, minute, hour, days, timezone, status,
               next_run_at, last_run_at, created_at
        from jobs
        where status = 'active' and next_run_at <= ${now.toISOString()}
        order by next_run_at asc
        limit ${limit}
      `
      return rows.map(jobFromRow)
    },

    async claim(job, next, now) {
      const rows = await sql`
        update jobs set next_run_at = ${next.toISOString()}
        where id = ${job.id} and status = 'active' and next_run_at <= ${now.toISOString()}
        returning id
      `
      return rows.length > 0
    },

    async startRun({ jobId, at, plannedAt, late: isLate }) {
      const rows = await sql`
        insert into job_runs (job_id, started_at, status, planned_at, late)
        values (${jobId}, ${at.toISOString()}, 'running', ${plannedAt.toISOString()}, ${isLate})
        returning id
      `
      return String(rows[0].id)
    },

    async linkRun(runId, draftId) {
      await sql`update job_runs set draft_id = ${draftId} where id = ${runId}`
    },

    async finishRun(runId, patch) {
      await sql`
        update job_runs
        set status = ${patch.status},
            output = ${patch.output ?? null},
            error = ${patch.error ?? null},
            ended_at = ${patch.endedAt.toISOString()}
        where id = ${runId}
      `
    },

    async touchJob(jobId, at) {
      await sql`update jobs set last_run_at = ${at.toISOString()} where id = ${jobId}`
    },
  }
}

/** Every job of one brand, newest first, each with its runs. */
export async function loadJobsWithRuns(
  sql: Sql,
  userId: string,
  brandId: string,
): Promise<{ job: JobRecord; runs: JobRunRecord[] }[]> {
  const jobRows = await sql`
    select id, user_id, brand_id, title, instruction, role, cadence, minute, hour, days, timezone, status,
           next_run_at, last_run_at, created_at
    from jobs
    where user_id = ${userId} and brand_id = ${brandId}
    order by created_at desc
    limit 50
  `
  const jobs = jobRows.map(jobFromRow)
  if (!jobs.length) return []

  const runRows = await sql`
    select r.id, r.job_id, r.started_at, r.ended_at, r.status, r.output, r.error, r.planned_at, r.late, r.draft_id
    from job_runs r
    join jobs j on j.id = r.job_id
    where j.user_id = ${userId} and j.brand_id = ${brandId}
    order by r.started_at desc
    limit 200
  `
  const runs = runRows.map(runFromRow)
  return jobs.map((job) => ({ job, runs: runs.filter((run) => run.jobId === job.id) }))
}

function validZone(zone: string): string {
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone }).format(new Date())
    return zone
  } catch {
    return 'UTC'
  }
}

/** The CMO's job tools, bound to one owner and one brand. Every query carries both. */
export function jobToolkit(sql: Sql, userId: string, brandId: string): JobToolkit {
  return {
    async create(input): Promise<CreatedJob[]> {
      const title = String(input.title ?? '')
        .replace(/[\u0000-\u001f]/g, ' ')
        .trim()
        .slice(0, 90)
      const instruction = String(input.instruction ?? '')
        .replace(/\u0000/g, ' ')
        .trim()
        .slice(0, 2000)
      if (title.length < 3) throw new Error('A job needs a title.')
      if (instruction.length < 8) throw new Error('A job needs an instruction.')
      const role = String(input.role ?? '').toLowerCase()
      if (!ROLE_MAP[role] || role === 'cmo') throw new Error('A job must go to a specialist.')

      const times = (Array.isArray(input.times) ? input.times : [String(input.times ?? '')])
        .map((value) => parseTime(String(value)))
        .filter((value): value is { hour: number; minute: number } => Boolean(value))
      if (!times.length) throw new Error('No run time could be read.')
      if (times.length > 8) throw new Error('Use eight times or fewer.')

      // A bare "weekly" from the model has no day. Read the day from the task
      // text so "every Friday" does not silently become every Monday.
      const { cadence, days } = cadenceFromAsk(String(input.cadence ?? 'daily'), `${instruction} ${title}`)
      const timezone = validZone(String(input.timezone ?? 'UTC').trim() || 'UTC')
      const created: CreatedJob[] = []

      for (const time of times) {
        const jobTitle = times.length > 1 ? `${title} · ${plainTime(time.hour, time.minute)}` : title
        const shape = { cadence, minute: time.minute, hour: time.hour, days, timezone }
        const next = nextRunAt(shape, new Date())
        const rows = await sql`
          insert into jobs (user_id, brand_id, title, instruction, role, cadence, minute, hour, days, timezone, status, next_run_at)
          values (
            ${userId}, ${brandId}, ${jobTitle}, ${instruction}, ${role}, ${cadence},
            ${time.minute}, ${time.hour}, ${days && days.length ? `{${days.join(',')}}` : null}::int[],
            ${timezone}, 'active', ${next.toISOString()}
          )
          returning id, created_at
        `
        created.push({
          id: String(rows[0].id),
          title: jobTitle,
          role,
          when: `${cadenceWords(shape)} (${timezone})`,
          nextRunAt: next.toISOString(),
        })
      }

      return created
    },

    async list(): Promise<JobRecord[]> {
      const rows = await sql`
        select id, user_id, brand_id, title, instruction, role, cadence, minute, hour, days, timezone, status,
               next_run_at, last_run_at, created_at
        from jobs
        where user_id = ${userId} and brand_id = ${brandId}
        order by created_at desc
        limit 50
      `
      return rows.map(jobFromRow)
    },

    async setStatus(id, status: JobStatus): Promise<boolean> {
      const rows = await sql`
        update jobs set status = ${status}
        where id = ${id} and user_id = ${userId} and brand_id = ${brandId}
        returning id
      `
      return rows.length > 0
    },

    async remove(id): Promise<boolean> {
      const rows = await sql`
        delete from jobs
        where id = ${id} and user_id = ${userId} and brand_id = ${brandId}
        returning id
      `
      return rows.length > 0
    },
  }
}
