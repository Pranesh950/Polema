/**
 * Proves more than one brand per owner, without a database:
 * 1. two brands keep their own briefs, jobs and drafts;
 * 2. another owner cannot see or open either brand;
 * 3. a job run writes its draft under the job's brand, not the brand on screen;
 * 4. archiving hides a brand, and restore brings it back with its drafts;
 * 5. the old single profile becomes the owner's first brand on migration.
 *
 *   npm run test:brands
 */

import assert from 'node:assert/strict'
import {
  channelNote,
  saveBrand,
  type BrandProfile,
  type BrandStore,
  type BrandVersion,
} from '../lib/brand.ts'
import {
  createBrandFromForm,
  legacyFirstBrand,
  pickBrand,
  switchRows,
  talkingAs,
  type BrandListStore,
  type BrandRecord,
  type BrandRow,
} from '../lib/brands.ts'
import { createDraftFromRun, type DraftRecord, type DraftStore } from '../lib/drafts.ts'
import type { JobRecord } from '../lib/jobs.ts'

const OWNER = '11111111-1111-1111-1111-111111111111'
const OTHER = '22222222-2222-2222-2222-222222222222'

const BRIEF_A: BrandProfile = {
  name: 'Northwind',
  does: 'Books a plumber in under ten minutes.',
  audience: 'Homeowners with a burst pipe, usually after 6 pm.',
  voice: 'Plain words. Short sentences.',
  offer: 'A booked plumber for a fixed call-out fee.',
  proof: '1,250 jobs booked last month.',
  banned: 'game-changing, revolutionary',
  sample: 'Your pipe is leaking. We can have someone there tonight.',
  channelNotes: 'linkedin: 2 short paragraphs, no hashtags.',
}

const BRIEF_B: BrandProfile = {
  name: 'The Pipe Show',
  does: 'A weekly podcast for tradespeople.',
  audience: 'Plumbers and heating engineers who run a small team.',
  voice: 'Dry, funny, concrete.',
  offer: 'One 30-minute episode every Tuesday.',
  proof: '',
  banned: '',
  sample: '',
  channelNotes: 'linkedin: one clip and one line.',
}

/** Brands, briefs, versions, drafts and the remembered choice, in memory. */
function memory() {
  const rows: BrandRecord[] = []
  const versions: (BrandVersion & { userId: string; brandId: string })[] = []
  const drafts: DraftRecord[] = []
  let shared: string | null = null
  let sequence = 0

  const briefs: BrandStore = {
    async get(userId, brandId) {
      const row = rows.find((item) => item.userId === userId && item.id === brandId)
      if (!row) return null
      const { id: _id, userId: _user, createdAt: _c, archivedAt: _a, ...brief } = row
      return brief
    },
    async save(userId, brandId, profile, at) {
      const row = rows.find((item) => item.userId === userId && item.id === brandId)
      if (!row) throw new Error('That brand is not here.')
      Object.assign(row, profile)
      versions.push({ id: `version-${versions.length + 1}`, brandId, userId, savedAt: at.toISOString(), snapshot: { ...profile } })
      return { ...profile }
    },
    async versions(userId, brandId) {
      return versions
        .filter((item) => item.userId === userId && item.brandId === brandId)
        .slice()
        .reverse()
    },
    async getVersion(userId, brandId, id) {
      return (
        versions.find(
          (item) => item.id === id && item.userId === userId && item.brandId === brandId,
        ) ?? null
      )
    },
  }

  const list: BrandListStore = {
    async list(userId, options) {
      return rows
        .filter((row) => row.userId === userId)
        .filter((row) => (options?.archived ? row.archivedAt !== null : row.archivedAt === null))
        .map(({ id, userId: user, name, createdAt, archivedAt }) => ({ id, userId: user, name, createdAt, archivedAt }))
    },
    async create(userId, input, at) {
      sequence += 1
      const brief: BrandProfile = { ...BRIEF_A, ...input, name: input.name ?? '' }
      const row: BrandRecord = {
        ...brief,
        id: `brand-${sequence}`,
        userId,
        createdAt: at.toISOString(),
        archivedAt: null,
      }
      rows.push(row)
      return { ...row }
    },
    async archive(userId, id) {
      const row = rows.find((item) => item.userId === userId && item.id === id && item.archivedAt === null)
      if (!row) return null
      row.archivedAt = '2026-12-11T10:00:00.000Z'
      return rowRow(row)
    },
    async restore(userId, id) {
      const row = rows.find((item) => item.userId === userId && item.id === id && item.archivedAt !== null)
      if (!row) return null
      row.archivedAt = null
      return rowRow(row)
    },
    async remembered(userId) {
      return userId === OWNER ? shared : null
    },
    async select(userId, id) {
      const row = rows.find((item) => item.userId === userId && item.id === id && item.archivedAt === null)
      if (!row) return null
      if (row.userId === OWNER) shared = row.id
      return rowRow(row)
    },
    async get(userId, id) {
      const row = rows.find((item) => item.userId === userId && item.id === id)
      return row ? rowRow(row) : null
    },
  }

  const draftsStore: DraftStore = {
    async create(input) {
      sequence += 1
      const at = '2026-12-11T09:00:00.000Z'
      const row: DraftRecord = {
        id: `draft-${sequence}`,
        userId: input.userId,
        brandId: input.brandId ?? null,
        jobId: input.jobId ?? null,
        role: input.role ?? '',
        title: input.title,
        body: input.body,
        channel: input.channel,
        status: 'draft',
        plannedAt: input.plannedAt ? input.plannedAt.toISOString() : null,
        createdAt: at,
        updatedAt: at,
        approvedAt: null,
        brandName: input.brandName ?? null,
        brandSnapshot: input.brandSnapshot ?? null,
        publishStatus: 'not_queued',
        publishError: null,
        publishedAt: null,
        sentCopy: null,
        destination: null,
        attempts: 0,
        nextAttemptAt: null,
      }
      drafts.push(row)
      return { ...row }
    },
    async list(userId, brandId) {
      return drafts
        .filter((row) => row.userId === userId && row.brandId === brandId)
        .map((row) => ({ ...row }))
    },
    async get(userId, id) {
      return drafts.find((row) => row.userId === userId && row.id === id) ?? null
    },
    async update() {
      return null
    },
    async setStatus() {
      return null
    },
  }

  return { rows, versions, drafts, briefs, list, draftsStore, shared: () => shared }
}

function rowRow(row: BrandRecord): BrandRow {
  return { id: row.id, userId: row.userId, name: row.name, createdAt: row.createdAt, archivedAt: row.archivedAt }
}

function job(brandId: string, title: string): JobRecord {
  return {
    id: `job-${brandId}-${title.length}`,
    userId: OWNER,
    brandId,
    title,
    instruction: 'Write the post.',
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
}

async function main() {
  const shop = memory()
  const first = await createBrandFromForm(shop.list, OWNER, BRIEF_A, new Date('2026-12-01T09:00:00.000Z'))
  await shop.list.select(OWNER, first.id)

  // 5. The old single profile becomes the first brand, named from its name.
  {
    assert.equal(first.name, 'Northwind', 'the profile name becomes the brand name')
    assert.equal(first.audience, BRIEF_A.audience, 'the brief comes with it')
    assert.equal(shop.rows.length, 1, 'the migration makes one brand')

    const unnamed = legacyFirstBrand({ audience: 'Founders' })
    assert.equal(unnamed.name, 'My brand', 'an empty profile name becomes My brand')
    assert.equal(unnamed.audience, 'Founders', 'the rest of the brief is kept')

    const named = legacyFirstBrand(BRIEF_A)
    assert.equal(named.name, 'Northwind', 'a named profile keeps its name')
    console.log('ok 5: the single profile becomes the first brand')
  }

  const second = await createBrandFromForm(shop.list, OWNER, BRIEF_B, new Date('2026-12-02T09:00:00.000Z'))
  await saveBrand(shop.briefs, OWNER, first.id, BRIEF_A, new Date('2026-12-02T10:00:00.000Z'))
  await saveBrand(shop.briefs, OWNER, second.id, BRIEF_B, new Date('2026-12-02T11:00:00.000Z'))

  // 1. Two brands keep their own briefs, jobs and drafts.
  {
    assert.equal((await shop.briefs.get(OWNER, first.id))?.name, 'Northwind', 'brand A keeps its name')
    assert.equal((await shop.briefs.get(OWNER, second.id))?.name, 'The Pipe Show', 'brand B is its own brand')
    assert.equal(channelNote(await shop.briefs.get(OWNER, second.id), 'linkedin')?.note, 'one clip and one line.', 'each brand keeps its own channel note')
    assert.equal((await shop.list.list(OWNER)).length, 2, 'the switcher lists both')

    const jobA = job(first.id, 'Post a Substack note')
    const jobB = job(second.id, 'Write a LinkedIn post')
    assert.notEqual(jobA.brandId, jobB.brandId, 'the two jobs sit under different brands')

    const draftA = await createDraftFromRun(shop.draftsStore, {
      userId: OWNER,
      job: jobA,
      output: '# A booked plumber\n\nWe booked 1,250 jobs last month.',
      plannedAt: new Date('2026-12-11T09:00:00.000Z'),
      brand: await shop.briefs.get(OWNER, first.id),
    })
    const draftB = await createDraftFromRun(shop.draftsStore, {
      userId: OWNER,
      job: jobB,
      output: '# The pipe show\n\nEpisode 12 is out.',
      plannedAt: new Date('2026-12-11T09:00:00.000Z'),
      brand: await shop.briefs.get(OWNER, second.id),
    })

    assert.equal(draftA.brandId, first.id, 'draft A belongs to brand A')
    assert.equal(draftB.brandId, second.id, 'draft B belongs to brand B')
    assert.equal((await shop.draftsStore.list(OWNER, first.id)).length, 1, 'brand A lists one draft')
    assert.equal((await shop.draftsStore.list(OWNER, first.id))[0].title, 'A booked plumber', 'brand A sees only its own draft')
    assert.equal((await shop.draftsStore.list(OWNER, second.id))[0].title, 'The pipe show', 'brand B sees only its own draft')
    assert.match(draftA.brandSnapshot ?? '', /Northwind/, 'draft A keeps its brand brief')
    assert.match(draftB.brandSnapshot ?? '', /The Pipe Show/, 'draft B keeps its brand brief')
    assert.equal((await shop.list.list(OWNER)).length, 2, 'two brands, one owner')
    console.log('ok 1: two brands keep separate jobs, drafts and briefs')
  }

  // 2. Another owner cannot see or open either brand.
  {
    assert.equal((await shop.list.list(OTHER)).length, 0, 'the other owner lists no brands')
    assert.equal(await shop.list.select(OTHER, first.id), null, 'the other owner cannot open brand A')
    assert.equal(await shop.list.select(OTHER, second.id), null, 'the other owner cannot open brand B')
    assert.equal(await shop.briefs.get(OTHER, first.id), null, 'the other owner cannot read the brief')
    assert.equal((await shop.draftsStore.list(OTHER, first.id)).length, 0, 'the other owner sees no drafts')
    assert.equal(await shop.list.archive(OTHER, first.id, new Date()), null, 'the other owner cannot archive brand A')
    assert.equal(shop.rows.length, 2, 'nothing was added for the other owner')
    console.log('ok 2: another owner cannot see or open either brand')
  }

  // 3. A job run writes under its own brand, whatever is on screen.
  {
    // The owner is looking at brand B while brand A's job is due.
    await shop.list.select(OWNER, second.id)
    assert.equal(shop.shared(), second.id, 'the screen shows brand B')

    const due = job(first.id, 'Post a Substack note about the fee')
    const written = await createDraftFromRun(shop.draftsStore, {
      userId: OWNER,
      job: due,
      output: '# Fixed fee\n\nOne price, booked tonight.',
      plannedAt: new Date('2026-12-12T09:00:00.000Z'),
      brand: await shop.briefs.get(OWNER, due.brandId as string),
    })

    assert.equal(written.brandId, first.id, 'the draft landed under the job brand')
    assert.equal((await shop.draftsStore.list(OWNER, second.id)).length, 1, 'brand B did not grow')
    assert.equal((await shop.draftsStore.list(OWNER, first.id)).length, 2, 'brand A has both of its drafts')
    assert.match(written.brandSnapshot ?? '', /Northwind/, 'the draft read brand A, not brand B')
    assert.doesNotMatch(written.brandSnapshot ?? '', /The Pipe Show/, 'the brand on screen never enters the draft')
    console.log('ok 3: a job run writes under its own brand')
  }

  // 4. Archive hides a brand. Restore brings it back with its drafts.
  {
    const archived = await shop.list.archive(OWNER, first.id, new Date('2026-12-11T10:00:00.000Z'))
    assert.ok(archived, 'brand A is archived')
    assert.deepEqual((await shop.list.list(OWNER)).map((row) => row.id), [second.id], 'the switcher hides it')
    assert.deepEqual((await shop.list.list(OWNER, { archived: true })).map((row) => row.id), [first.id], 'the archived row holds it')
    assert.equal((await shop.draftsStore.list(OWNER, first.id)).length, 2, 'its drafts are still there')
    assert.match((await shop.briefs.get(OWNER, first.id))?.name ?? '', /Northwind/, 'its brief is still there')
    assert.equal(shop.versions.filter((item) => item.brandId === first.id).length, 1, 'its history is still there')

    // The remembered choice falls back to a live brand.
    const active = await shop.list.list(OWNER)
    assert.equal(pickBrand(active, first.id)?.id, second.id, 'an archived brand is never the current one')
    assert.equal(pickBrand(active, null)?.id, second.id, 'with no memory the first brand shows')
    assert.equal(switchRows(active, second.id)[0].current, true, 'the switcher ticks the current brand')

    const back = await shop.list.restore(OWNER, first.id)
    assert.ok(back, 'brand A comes back')
    assert.deepEqual((await shop.list.list(OWNER)).map((row) => row.id), [first.id, second.id], 'it is in the list again')
    assert.equal((await shop.list.list(OWNER, { archived: true })).length, 0, 'and out of the archived list')
    assert.equal((await shop.draftsStore.list(OWNER, first.id)).length, 2, 'it still has its drafts')
    console.log('ok 4: archiving hides a brand and restore brings it back')
  }

  // The line under the composer names the brand on screen.
  {
    assert.equal(talkingAs('Northwind'), 'Talking as Northwind', 'the line names the brand')
    assert.equal(talkingAs(''), 'No brand set', 'with no brand the line says so')
    console.log('ok 6: the composer names the brand')
  }

  console.log('PASS: 6 checks')
}

main().catch((error) => {
  console.error('FAIL:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
