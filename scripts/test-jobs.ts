/**
 * Proves the scheduler: a due job runs exactly once, writes a run row with the
 * planned time, and gets its next run. A late job runs once and says it ran
 * late; it does not replay the missed slots. Runs against an in-memory store,
 * so no database is needed.
 *
 *   npm run test:jobs
 */

import assert from 'node:assert/strict'
import { cadenceFromAsk, nextRunAt, runDueJobs, type JobRecord, type JobRunRecord, type JobStore } from '../lib/jobs.ts'

const JOB: JobRecord = {
  id: 'job-1',
  userId: 'user-1',
  brandId: 'brand-1',
  title: 'Post a Substack note · 9:00 AM',
  instruction: 'Write one short Substack note about the trial.',
  role: 'content',
  cadence: 'daily',
  minute: 0,
  hour: 9,
  days: null,
  timezone: 'UTC',
  status: 'active',
  nextRunAt: '2026-12-11T09:00:00.000Z',
  lastRunAt: null,
  createdAt: '2026-12-10T08:00:00.000Z',
}

function memoryStore(initial: JobRecord) {
  let current: JobRecord = { ...initial }
  const runs: JobRunRecord[] = []
  let seq = 0

  const store: JobStore = {
    async dueJobs(now, limit) {
      return new Date(current.nextRunAt).getTime() <= now.getTime() ? [{ ...current }].slice(0, limit) : []
    },
    async claim(_job, next, now) {
      if (current.status !== 'active') return false
      if (new Date(current.nextRunAt).getTime() > now.getTime()) return false
      current = { ...current, nextRunAt: next.toISOString() }
      return true
    },
    async startRun({ jobId, at, plannedAt, late }) {
      seq += 1
      const id = `run-${seq}`
      runs.push({
        id,
        jobId,
        startedAt: at.toISOString(),
        endedAt: null,
        status: 'running',
        output: null,
        error: null,
        plannedAt: plannedAt.toISOString(),
        late,
        draftId: null,
      })
      return id
    },
    async linkRun(runId, draftId) {
      const run = runs.find((item) => item.id === runId)
      if (run) run.draftId = draftId
    },
    async finishRun(runId, patch) {
      const run = runs.find((item) => item.id === runId)
      assert.ok(run, 'the run row must exist before it is finished')
      run.status = patch.status
      run.output = patch.output ?? null
      run.error = patch.error ?? null
      run.endedAt = patch.endedAt.toISOString()
    },
    async touchJob(_jobId, at) {
      current = { ...current, lastRunAt: at.toISOString() }
    },
  }

  return { store, runs, job: () => current }
}

/** A reader that hands out the same stale snapshot to every tick, to test the claim. */
function staleStore(initial: JobRecord, runs: JobRunRecord[], live: { nextRunAt: string; lastRunAt: string | null }) {
  const store: JobStore = {
    async dueJobs() {
      return [{ ...initial }]
    },
    async claim(_job, next, now) {
      if (new Date(live.nextRunAt).getTime() > now.getTime()) return false
      live.nextRunAt = next.toISOString()
      return true
    },
    async startRun({ jobId, at, plannedAt, late }) {
      const id = `stale-${runs.length + 1}`
      runs.push({
        id,
        jobId,
        startedAt: at.toISOString(),
        endedAt: null,
        status: 'running',
        output: null,
        error: null,
        plannedAt: plannedAt.toISOString(),
        late,
        draftId: null,
      })
      return id
    },
    async linkRun(runId, draftId) {
      const run = runs.find((item) => item.id === runId)
      if (run) run.draftId = draftId
    },
    async finishRun(runId, patch) {
      const run = runs.find((item) => item.id === runId)!
      run.status = patch.status
      run.output = patch.output ?? null
      run.error = patch.error ?? null
      run.endedAt = patch.endedAt.toISOString()
    },
    async touchJob(_jobId, at) {
      live.lastRunAt = at.toISOString()
    },
  }
  return store
}

async function main() {
  const now = new Date('2026-12-11T09:05:00.000Z')

  // 1. A due job runs once, writes a run row and sets the next run.
  {
    const { store, runs, job } = memoryStore(JOB)
    let calls = 0
    const first = await runDueJobs({
      store,
      now,
      limit: 5,
      run: async () => {
        calls += 1
        return { output: '# Draft\n\nA short note about the trial.' }
      },
    })
    assert.deepEqual(first, { due: 1, ran: 1, failed: 0, skipped: 0, late: 0 }, 'the first tick runs one job')
    assert.equal(calls, 1, 'the agent runs once')
    assert.equal(runs.length, 1, 'one run row is written')
    assert.equal(runs[0].status, 'done', 'the run row is done')
    assert.match(runs[0].output ?? '', /^# Draft/, 'the run row keeps the draft')
    assert.ok(runs[0].endedAt, 'the run row has an end time')
    assert.equal(runs[0].plannedAt, '2026-12-11T09:00:00.000Z', 'the run row keeps the planned slot')
    assert.equal(runs[0].late, false, 'five minutes after the slot is not late')
    assert.equal(job().nextRunAt, '2026-12-12T09:00:00.000Z', 'the next run is tomorrow at 9')
    assert.ok(job().lastRunAt, 'the last run is recorded')

    const second = await runDueJobs({ store, now, limit: 5, run: async () => ({ output: 'again' }) })
    assert.deepEqual(second, { due: 0, ran: 0, failed: 0, skipped: 0, late: 0 }, 'the second tick at the same minute has nothing due')
    assert.equal(runs.length, 1, 'no second run row')
    assert.equal(calls, 1, 'the agent did not run again')
    console.log('ok 1: a due job runs once, writes a run and moves its next run')
  }

  // 2. Two overlapping ticks claim the same job once.
  {
    const runs: JobRunRecord[] = []
    const live = { nextRunAt: JOB.nextRunAt, lastRunAt: null as string | null }
    const store = staleStore(JOB, runs, live)
    let calls = 0
    const work = () =>
      runDueJobs({
        store,
        now,
        limit: 5,
        run: async () => {
          calls += 1
          return { output: '# Draft\n\none note' }
        },
      })
    const [a, b] = await Promise.all([work(), work()])
    assert.equal(a.due + b.due, 2, 'both ticks saw the job as due')
    assert.equal(a.ran + b.ran, 1, 'only one tick runs the job')
    assert.equal(a.skipped + b.skipped, 1, 'the other tick skips it')
    assert.equal(calls, 1, 'the agent ran once')
    assert.equal(runs.length, 1, 'one run row')
    console.log('ok 2: overlapping ticks run the job once')
  }

  // 3. A failed run keeps the error and still moves the next run, so it cannot loop.
  {
    const { store, runs, job } = memoryStore(JOB)
    const result = await runDueJobs({
      store,
      now,
      limit: 5,
      run: async () => {
        throw new Error('The model did not answer.')
      },
    })
    assert.deepEqual(result, { due: 1, ran: 0, failed: 1, skipped: 0, late: 0 }, 'the failure is counted')
    assert.equal(runs[0].status, 'failed', 'the run row says failed')
    assert.equal(runs[0].error, 'The model did not answer.', 'the error is kept')
    assert.equal(job().nextRunAt, '2026-12-12T09:00:00.000Z', 'the next run still moves')
    console.log('ok 3: a failed run keeps its error and moves on')
  }

  // 4. A late job runs once, says it ran late, and does not replay the slot.
  {
    const { store, runs, job } = memoryStore(JOB)
    const lateNow = new Date('2026-12-11T14:30:00.000Z')
    let calls = 0
    const first = await runDueJobs({
      store,
      now: lateNow,
      limit: 5,
      run: async () => {
        calls += 1
        return { output: '# Draft\n\nA note written late.' }
      },
    })
    assert.deepEqual(first, { due: 1, ran: 1, failed: 0, skipped: 0, late: 1 }, 'the late run is counted once')
    assert.equal(calls, 1, 'the agent ran once, not once per missed slot')
    assert.equal(runs.length, 1, 'one run row for one missed slot')
    assert.equal(runs[0].late, true, 'the run row says it ran late')
    assert.equal(runs[0].plannedAt, '2026-12-11T09:00:00.000Z', 'the run row keeps the planned time')
    assert.equal(job().nextRunAt, '2026-12-12T09:00:00.000Z', 'the next run is the next real slot')

    const again = await runDueJobs({ store, now: new Date(lateNow.getTime() + 60_000), limit: 5, run: async () => ({ output: 'again' }) })
    assert.deepEqual(again, { due: 0, ran: 0, failed: 0, skipped: 0, late: 0 }, 'a second late tick does nothing')
    assert.equal(calls, 1, 'no second late run')
    console.log('ok 4: a late job runs once and records the planned time')
  }

  // 5. Time maths: zones, weekly days and missed slots.
  {
    const daily = { cadence: 'daily', minute: 0, hour: 9, days: null, timezone: 'UTC' }
    assert.equal(nextRunAt(daily, now).toISOString(), '2026-12-12T09:00:00.000Z', 'a missed 9am slot is skipped')

    const london = { ...daily, timezone: 'Europe/London' }
    assert.equal(nextRunAt(london, now).toISOString(), '2026-12-12T09:00:00.000Z', 'London is UTC in December')

    const newYork = { ...daily, timezone: 'America/New_York' }
    // 09:05 UTC is 04:05 in New York, so its 9am is still ahead today.
    assert.equal(nextRunAt(newYork, now).toISOString(), '2026-12-11T14:00:00.000Z', 'New York at 9am is 14:00 UTC')

    const weekdays = { cadence: 'weekly', minute: 30, hour: 10, days: [1, 2, 3, 4, 5], timezone: 'UTC' }
    // 2026-12-11 is a Friday; the next weekday slot is Friday 10:30, then Monday.
    assert.equal(nextRunAt(weekdays, new Date('2026-12-11T09:00:00.000Z')).toISOString(), '2026-12-11T10:30:00.000Z', 'the same Friday can still run')
    assert.equal(nextRunAt(weekdays, new Date('2026-12-11T11:00:00.000Z')).toISOString(), '2026-12-14T10:30:00.000Z', 'after Friday it waits for Monday')

    const friday = cadenceFromAsk('weekly', 'Please set up a recurring job for every Friday at 16:30 UTC')
    assert.deepEqual(friday, { cadence: 'weekly', days: [5] }, 'a bare weekly with a named day uses that day')
    const monday = cadenceFromAsk('weekly', 'Write a recap every week')
    assert.deepEqual(monday, { cadence: 'weekly', days: [1] }, 'a bare weekly with no day still defaults to Monday')
    console.log('ok 5: time maths holds for zones and weekdays')
  }

  console.log('PASS: 5 checks')
}

main().catch((error) => {
  console.error('FAIL:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
