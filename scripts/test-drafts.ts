/**
 * Proves the drafts rules without a database:
 * 1. a job run writes one draft and links the run row to it;
 * 2. approve records the owner's yes and the time;
 * 3. one owner never sees another owner's draft, in any query.
 *
 *   npm run test:drafts
 */

import assert from 'node:assert/strict'
import {
  approveDraft,
  createDraftFromRun,
  csvFromMarkdown,
  reopenDraft,
  scrubPlaceholders,
  type DraftRecord,
  type DraftStore,
} from '../lib/drafts.ts'
import { runDueJobs, type JobRecord, type JobRunRecord, type JobStore } from '../lib/jobs.ts'

const BRAND_ID = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const OWNER = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'

const JOB: JobRecord = {
  id: 'job-note',
  userId: OWNER,
  brandId: BRAND_ID,
  title: 'Post a Substack note · 9:00 AM',
  instruction: 'Write one short note about the private beta.',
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

/** An in-memory stand-in for the SQL store. Every read and write takes a user id. */
function memoryDrafts() {
  const rows: DraftRecord[] = []
  let seq = 0

  const store: DraftStore = {
    async create({ userId, brandId, jobId, role, title, body, channel, plannedAt }) {
      seq += 1
      const at = new Date('2026-12-11T09:05:00.000Z').toISOString()
      const row: DraftRecord = {
        id: `draft-${seq}`,
        userId,
        brandId: brandId ?? null,
        jobId: jobId ?? null,
        role: role ?? '',
        title,
        body,
        channel,
        status: 'draft',
        plannedAt: plannedAt ? plannedAt.toISOString() : null,
        createdAt: at,
        updatedAt: at,
        approvedAt: null,
        publishStatus: 'not_queued',
        publishError: null,
        publishedAt: null,
        sentCopy: null,
        destination: null,
        attempts: 0,
        nextAttemptAt: null,
        brandName: null,
        brandSnapshot: null,
      }
      rows.unshift(row)
      return { ...row }
    },
    async list(userId) {
      return rows.filter((row) => row.userId === userId && row.status !== 'archived').map((row) => ({ ...row }))
    },
    async get(userId, id) {
      const row = rows.find((item) => item.userId === userId && item.id === id)
      return row ? { ...row } : null
    },
    async update(userId, id, patch, at) {
      const row = rows.find((item) => item.userId === userId && item.id === id)
      if (!row) return null
      if (patch.title !== undefined) row.title = patch.title
      if (patch.body !== undefined) row.body = patch.body
      row.updatedAt = at.toISOString()
      return { ...row }
    },
    async setStatus(userId, id, status, at) {
      const row = rows.find((item) => item.userId === userId && item.id === id)
      if (!row) return null
      row.status = status
      row.approvedAt = status === 'approved' ? at.toISOString() : null
      row.updatedAt = at.toISOString()
      return { ...row }
    },
  }

  return { store, rows }
}

/** A job store that keeps run rows in memory and records the draft link. */
function memoryJobs() {
  let next = JOB.nextRunAt
  const runs: JobRunRecord[] = []
  const linked: { runId: string; draftId: string }[] = []
  let seq = 0

  const store: JobStore = {
    async dueJobs(now) {
      return new Date(next).getTime() <= now.getTime() ? [{ ...JOB, nextRunAt: next }] : []
    },
    async claim(_job, at, now) {
      if (new Date(next).getTime() > now.getTime()) return false
      next = at.toISOString()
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
      assert.ok(run, 'the run row must exist before it is linked')
      run.draftId = draftId
      linked.push({ runId, draftId })
    },
    async finishRun(runId, patch) {
      const run = runs.find((item) => item.id === runId)!
      run.status = patch.status
      run.output = patch.output ?? null
      run.error = patch.error ?? null
      run.endedAt = patch.endedAt.toISOString()
    },
    async touchJob() {},
  }

  return { store, runs, linked, nextRun: () => next }
}

async function main() {
  const now = new Date('2026-12-11T09:05:00.000Z')

  // 1. A run turns its document into a draft and links the run to it.
  {
    const drafts = memoryDrafts()
    const jobs = memoryJobs()
    let draftId: string | null = null

    const output = '# The beta is open\n\nWe opened 12 seats this week. Here is what we learned.'
    const result = await runDueJobs({
      store: jobs.store,
      now,
      limit: 5,
      run: async (job, context) => {
        const draft = await createDraftFromRun(drafts.store, {
          userId: job.userId,
          job,
          output,
          plannedAt: context.plannedAt,
        })
        draftId = draft.id
        return { output, draftId: draft.id }
      },
    })

    assert.deepEqual(result, { due: 1, ran: 1, failed: 0, skipped: 0, late: 0 }, 'the run is counted once')
    assert.equal(drafts.rows.length, 1, 'one run writes one draft')
    const draft = drafts.rows[0]
    assert.equal(draft.userId, OWNER, 'the draft belongs to the owner')
    assert.equal(draft.jobId, JOB.id, 'the draft points back at the job')
    assert.equal(draft.role, 'content', 'the draft keeps the desk that wrote it')
    assert.equal(draft.channel, 'substack_note', 'a Substack note is not a post')
    assert.equal(draft.title, 'The beta is open', 'the heading becomes the title')
    assert.match(draft.body, /^We opened 12 seats/, 'the body is the text under the heading')
    assert.equal(draft.plannedAt, '2026-12-11T09:00:00.000Z', 'the draft keeps the planned slot')
    assert.equal(draft.status, 'draft', 'a new draft is not approved')

    assert.equal(jobs.linked.length, 1, 'the run is linked to the draft')
    assert.equal(jobs.linked[0].runId, jobs.runs[0].id, 'the link is on this run')
    assert.equal(jobs.linked[0].draftId, draftId, 'the link points at this draft')
    assert.equal(jobs.runs[0].draftId, draftId, 'the run row and the draft agree')
    assert.equal(jobs.runs[0].output, output, 'the run keeps its own copy of the text')
    assert.equal(jobs.nextRun(), '2026-12-12T09:00:00.000Z', 'the job moved to its next slot')
    console.log('ok 1: a job run writes one draft and links the run to it')
  }

  // 2. Approve records the status and the time. Editing the text withdraws it.
  {
    const { store } = memoryDrafts()
    const draft = await store.create({
      userId: OWNER,
      jobId: null,
      role: 'cmo',
      title: 'Launch note',
      body: 'The beta is open.',
      channel: 'substack_note',
    })

    const at = new Date('2026-12-11T10:30:00.000Z')
    const approved = await approveDraft(store, OWNER, draft.id, at)
    assert.ok(approved, 'the owner can approve their draft')
    assert.equal(approved.status, 'approved', 'approve sets the status')
    assert.equal(approved.approvedAt, at.toISOString(), 'approve records the time')
    assert.equal((await store.get(OWNER, draft.id))?.status, 'approved', 'the store holds the status')

    const back = await reopenDraft(store, OWNER, draft.id, at)
    assert.equal(back?.status, 'draft', 'reopening returns it to draft')
    assert.equal(back?.approvedAt, null, 'reopening clears the approve time')
    console.log('ok 2: approve sets the status and the time')
  }

  // 3. One owner never sees another owner's draft.
  {
    const { store } = memoryDrafts()
    const draft = await store.create({
      userId: OWNER,
      title: 'Owner A only',
      body: 'Private text.',
      channel: 'linkedin',
    })

    assert.equal((await store.list(OTHER, BRAND_ID)).length, 0, 'the other owner lists nothing')
    assert.equal(await store.get(OTHER, draft.id), null, 'the other owner cannot read it by id')
    assert.equal(await approveDraft(store, OTHER, draft.id), null, 'the other owner cannot approve it')
    assert.equal(await store.update(OTHER, draft.id, { body: 'changed' }, new Date()), null, 'the other owner cannot edit it')
    assert.equal((await store.get(OWNER, draft.id))?.body, 'Private text.', 'the text is unchanged')
    assert.equal((await store.list(OWNER, BRAND_ID)).length, 1, 'the owner still sees their draft')
    console.log('ok 3: another user_id sees no drafts')
  }

  // 4. A CSV is offered only for rows, never for prose.
  {
    const table = '| Day | Note |\n| --- | --- |\n| Mon | Launch |\n| Tue | Follow up |'
    assert.equal(csvFromMarkdown(table), 'Day,Note\nMon,Launch\nTue,Follow up', 'a markdown table becomes CSV')

    const rows = 'Mon, launch post, 9am\nTue, follow up, 9am'
    assert.equal(csvFromMarkdown(rows), 'Mon,launch post,9am\nTue,follow up,9am', 'comma rows become CSV')

    assert.equal(csvFromMarkdown('A short note about the beta. No rows here.'), null, 'prose offers no CSV')
    console.log('ok 4: CSV is offered for rows only')
  }

  // 5. Copy saved from the model has no bracketed placeholders.
  {
    const raw = 'Hi [First name],\n\n[Insert your signup link]\n\n[Your name]\n[Company]'
    const clean = scrubPlaceholders(raw)
    assert.ok(!clean.includes('[') && !clean.includes(']'), 'no brackets remain')
    assert.ok(clean.includes('Hi there,'), 'the greeting is plain')
    assert.ok(clean.includes('we will send you the sign-up link'), 'the link line becomes a plain call to action')
    assert.equal(scrubPlaceholders('No placeholders here.'), 'No placeholders here.', 'plain copy is unchanged')
    console.log('ok 5: saved copy has no bracketed placeholders')
  }

  console.log('PASS: 5 checks')
}

main().catch((error) => {
  console.error('FAIL:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
