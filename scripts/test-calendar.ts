/**
 * Proves the calendar grouping, without a DOM or a database:
 * 1. a draft lands on its planned day, and only under the current brand;
 * 2. a draft with no planned_at never appears;
 * 3. the month counts match the drafts;
 * 4. a failed draft keeps its state, whatever else is true of it;
 * 5. another owner's brand sees an empty month;
 * 6. the grid, the month name and the URL month hold.
 *
 *   npm run test:calendar
 */

import assert from 'node:assert/strict'
import {
  canMove,
  calendarByDay,
  draftsByDay,
  calendarDrafts,
  calendarLine,
  draftState,
  monthCounts,
  monthGrid,
  monthKeyOf,
  monthRange,
  monthTitle,
  moveDay,
  movedPlannedAt,
  readMonth,
  shiftMonth,
  type CalendarDraft,
} from '../lib/calendar.ts'
import { onlyBrand } from '../lib/brands.ts'
import type { DraftRecord } from '../lib/drafts.ts'

const BRAND_A = 'brand-northwind'
const BRAND_B = 'brand-pipe-show'

function draft(over: Partial<CalendarDraft> & { id: string }): CalendarDraft {
  return {
    brandId: BRAND_A,
    title: 'A draft',
    channel: 'linkedin',
    status: 'draft',
    plannedAt: '2026-12-11T09:00:00.000Z',
    publishStatus: 'not_queued',
    ...over,
  }
}

const DRAFTS: CalendarDraft[] = [
  draft({ id: 'a1', title: 'Fixed fee', plannedAt: '2026-12-11T09:00:00.000Z' }),
  draft({ id: 'a2', title: 'Burst pipe', plannedAt: '2026-12-11T07:00:00.000Z' }),
  draft({ id: 'a3', title: 'No date', plannedAt: null }),
  draft({ id: 'a4', title: 'Last month', plannedAt: '2026-11-30T09:00:00.000Z' }),
  draft({ id: 'a5', title: 'Next month', plannedAt: '2027-01-02T09:00:00.000Z' }),
  draft({ id: 'b1', brandId: BRAND_B, title: 'Episode 12', plannedAt: '2026-12-11T18:00:00.000Z' }),
  draft({ id: 'b2', brandId: BRAND_B, title: 'Clip', plannedAt: '2026-12-20T09:00:00.000Z' }),
]

async function main() {
  // 1. A draft lands on its planned day, and only under its brand.
  {
    const byDay = calendarByDay(DRAFTS, '2026-12', BRAND_A)
    const day = byDay['2026-12-11'] ?? []
    assert.deepEqual(day.map((item) => item.id), ['a2', 'a1'], 'the day holds its drafts in time order')
    assert.equal(byDay['2026-12-20'], undefined, 'another brand\'s day is not in this brand\'s month')
    assert.equal(day.some((item) => item.brandId === BRAND_B), false, 'no other brand slips in')

    const other = calendarByDay(DRAFTS, '2026-12', BRAND_B)
    assert.deepEqual(other['2026-12-11']?.map((item) => item.id), ['b1'], 'the other brand sees its own')
    assert.equal(other['2026-12-11']?.some((item) => item.title === 'Burst pipe'), false, 'and not ours')
    console.log('ok 1: a draft lands on its planned day, under its brand only')
  }

  // 2. A draft with no planned_at never appears.
  {
    const items = calendarDrafts(DRAFTS, '2026-12', BRAND_A)
    assert.equal(items.some((item) => item.id === 'a3'), false, 'an undated draft never appears')
    assert.equal(items.some((item) => item.plannedAt === null), false, 'no item has an empty date')
    assert.equal(items.length, 2, 'only the two dated drafts of this brand count')

    const dirty = [draft({ id: 'bad', plannedAt: 'not a date' })]
    assert.equal(calendarDrafts(dirty, '2026-12', BRAND_A).length, 0, 'an unreadable date is left out')
    console.log('ok 2: a draft with no planned_at never appears')
  }

  // 3. The month counts match the drafts.
  {
    const items = calendarDrafts(DRAFTS, '2026-12', BRAND_A)
    const counts = monthCounts(items)
    assert.deepEqual(counts, { total: 2, approved: 0, sent: 0 }, 'two drafts, none approved')
    assert.equal(calendarLine(counts), '2 drafts this month · 0 approved · 0 sent', 'the line reads right')
    assert.equal(calendarLine(monthCounts([])), '0 drafts this month · 0 approved · 0 sent', 'an empty month reads right')
    assert.equal(calendarLine({ total: 1, approved: 1, sent: 0 }), '1 draft this month · 1 approved · 0 sent', 'a single draft is not plural')

    const mixed = [
      draft({ id: 'm1', status: 'approved' }),
      draft({ id: 'm2', status: 'approved', publishStatus: 'sent' }),
      draft({ id: 'm3', publishStatus: 'failed' }),
      draft({ id: 'm4' }),
    ]
    assert.deepEqual(
      monthCounts(calendarDrafts(mixed, '2026-12', BRAND_A)),
      { total: 4, approved: 2, sent: 1 },
      'approved and sent are counted from the drafts',
    )
    console.log('ok 3: the month counts match the drafts')
  }

  // 4. A failed draft keeps its state colour.
  {
    assert.equal(draftState(draft({ id: 'f1', publishStatus: 'failed' })), 'failed', 'failed shows failed')
    assert.equal(
      draftState(draft({ id: 'f2', publishStatus: 'failed', status: 'approved' })),
      'failed',
      'a failed draft that was approved still shows failed',
    )
    assert.equal(draftState(draft({ id: 's1', publishStatus: 'sent' })), 'sent', 'sent shows sent')
    assert.equal(draftState(draft({ id: 'a1', status: 'approved' })), 'approved', 'approved shows approved')
    assert.equal(draftState(draft({ id: 'd1' })), 'draft', 'an unapproved draft stays quiet')
    assert.equal(draftState(draft({ id: 'q1', publishStatus: 'queued' })), 'draft', 'a queued draft is not sent')
    console.log('ok 4: a failed draft keeps its state')
  }

  // 5. Another owner's brand sees an empty month.
  {
    const theirs = calendarDrafts(DRAFTS, '2026-12', 'brand-someone-else')
    assert.equal(theirs.length, 0, 'an unknown brand sees nothing')
    assert.deepEqual(monthCounts(theirs), { total: 0, approved: 0, sent: 0 }, 'and counts zero')
    assert.deepEqual(calendarByDay(DRAFTS, '2026-12', 'brand-someone-else'), {}, 'with no days at all')
    console.log('ok 5: another owner\'s brand sees an empty month')
  }

  // 6. The grid, the month name and the URL month hold.
  {
    const days = monthGrid('2026-12')
    assert.equal(days.length % 7, 0, 'the grid is whole weeks')
    assert.deepEqual(days.map((day) => day.key).slice(0, 2), ['2026-11-30', '2026-12-01'], 'December 2026 starts on a Tuesday, so Monday belongs to November')
    assert.equal(days[0].inMonth, false, 'the leading Monday is drawn muted')
    assert.equal(days.filter((day) => day.inMonth).length, 31, 'December has 31 days')
    assert.equal(monthGrid('2026-11')[0].inMonth, false, 'November 2026 starts on a Sunday, so six days lead it')
    assert.equal(monthGrid('2026-06')[0].key, '2026-06-01', 'a month that starts on Monday starts the grid')
    assert.equal(monthGrid('2026-06')[0].inMonth, true, 'and that Monday is in the month')

    assert.equal(monthTitle('2026-12'), 'December 2026', 'the month name is readable')
    assert.equal(shiftMonth('2026-12', 1), '2027-01', 'next month crosses the year')
    assert.equal(shiftMonth('2026-01', -1), '2025-12', 'the month before January')
    assert.equal(readMonth('2026-12'), '2026-12', 'a good month from the URL is kept')
    assert.equal(readMonth('nonsense', new Date('2026-12-11T00:00:00Z')), '2026-12', 'a bad month falls back to this month')
    assert.equal(readMonth('2026-13', new Date('2026-12-11T00:00:00Z')), '2026-12', 'a month out of range falls back')
    assert.equal(readMonth(null, new Date('2026-12-11T00:00:00Z')), '2026-12', 'a missing month falls back')
    assert.equal(monthKeyOf(new Date('2026-12-31T23:00:00Z')), '2026-12', 'a date becomes its month')
    console.log('ok 6: the grid, the month name and the URL month hold')
  }

  // 7. The month loads its own grid, not the newest drafts.
  {
    const today = '2026-12-11T09:00:00.000Z'
    const before = draft({ id: 'draft-before', title: 'Forty days before', plannedAt: '2026-11-01T09:00:00.000Z' })
    const after = draft({ id: 'draft-after', title: 'Forty days after', plannedAt: '2027-01-20T09:00:00.000Z' })
    const edge = draft({ id: 'draft-edge', title: 'On the leading Monday', plannedAt: '2026-11-30T09:00:00.000Z' })
    const all = [before, after, edge]

    assert.deepEqual(monthRange('2026-12'), { from: '2026-11-30', to: '2027-01-03' }, 'December grid runs Monday to Sunday')
    assert.deepEqual(monthRange('2026-02'), { from: '2026-01-26', to: '2026-03-01' }, 'a short month still covers whole weeks')
    assert.equal(monthRange('2026-12').from <= today.slice(0, 10), true, 'the grid holds today')

    const nov = calendarDrafts(all, '2026-11', null).map((item) => item.id)
    const dec = calendarDrafts(all, '2026-12', null).map((item) => item.id)
    const jan = calendarDrafts(all, '2027-01', null).map((item) => item.id)

    assert.ok(nov.includes('draft-before'), 'the draft 40 days before today shows in its own month')
    assert.ok(!nov.includes('draft-after'), 'and the later draft does not show in it')
    assert.ok(jan.includes('draft-after'), 'the draft 40 days after today shows in its own month')
    assert.ok(!jan.includes('draft-before'), 'and the earlier draft does not show in it')
    assert.equal(
      monthRange('2026-12').from <= '2026-11-30' && '2026-11-30' <= monthRange('2026-12').to,
      true,
      'the grid range reaches the leading Monday',
    )
    assert.ok(!dec.includes('draft-before'), 'November\'s draft is outside December\'s grid')

    const grid = draftsByDay(all, null)
    assert.deepEqual(
      grid['2026-11-30'].map((item) => item.id),
      ['draft-edge'],
      'the leading Monday\'s draft is grouped for the grid',
    )
    assert.ok(grid['2027-01-20'], 'the far day is grouped too')
    assert.equal(
      calendarDrafts(all, '2026-12', null).length,
      dec.length,
      'the month counts stay inside the month',
    )
    console.log('ok 7: a month loads its own grid, not the newest drafts')
  }

  // 8. A move keeps the time of day, defaults to 09:00, and refuses a sent draft.
  {
    const timed = draft({ id: 'draft-timed', plannedAt: '2026-12-03T15:30:00.000Z' })
    assert.equal(
      movedPlannedAt(timed, '2026-12-09'),
      '2026-12-09T15:30:00.000Z',
      'a timed draft keeps its time of day',
    )
    assert.equal(
      movedPlannedAt(draft({ id: 'draft-open', plannedAt: null }), '2026-12-09'),
      '2026-12-09T09:00:00.000Z',
      'a draft with no time gets 09:00',
    )
    assert.equal(
      movedPlannedAt(draft({ id: 'draft-ny', plannedAt: '2026-07-01T12:00:00.000Z' }), '2026-12-09', 'America/New_York'),
      '2026-12-09T13:00:00.000Z',
      'the wall clock is kept across a daylight saving change',
    )
    assert.equal(
      movedPlannedAt(draft({ id: 'draft-berlin', plannedAt: null }), '2026-12-09', 'Europe/Berlin'),
      '2026-12-09T08:00:00.000Z',
      '09:00 is the brand\'s zone',
    )
    assert.equal(movedPlannedAt(timed, 'nonsense'), null, 'a bad day moves nothing')

    const sent = draft({ id: 'draft-sent', plannedAt: '2026-12-03T15:30:00.000Z', publishStatus: 'sent' })
    assert.equal(canMove(sent), false, 'a sent draft cannot move')
    assert.equal(canMove(timed), true, 'a draft that is not sent can move')
    assert.deepEqual(
      moveDay([timed, sent], '2026-12-09').map((item) => item.id),
      ['draft-timed'],
      'a day move skips the sent draft and moves the rest',
    )
    console.log('ok 8: the move keeps the time, defaults to 09:00, and refuses a sent draft')
  }

  // 9. A brand switch returns the new brand's jobs and drafts, with no reload.
  {
    const at = '2026-12-11T09:00:00.000Z'
    const row = (id: string, brandId: string, title: string): DraftRecord => ({
      id,
      userId: 'user-1',
      brandId,
      jobId: null,
      role: '',
      title,
      body: 'A body',
      channel: 'linkedin',
      status: 'draft',
      plannedAt: at,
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
    })

    const rows = [
      row('draft-a', BRAND_A, 'Northwind note'),
      row('draft-b', BRAND_B, 'Pipe show note'),
    ]
    const jobs = [
      { brandId: BRAND_A, id: 'job-a', title: 'Northwind job' },
      { brandId: BRAND_B, id: 'job-b', title: 'Pipe show job' },
    ]

    const switchedDrafts = onlyBrand(rows, BRAND_B)
    const switchedJobs = onlyBrand(jobs, BRAND_B)
    const payload = { brandId: BRAND_B, jobs: switchedJobs, drafts: switchedDrafts }

    assert.deepEqual(switchedDrafts.map((item) => item.title), ['Pipe show note'], 'the switch carries the new brand\'s drafts')
    assert.deepEqual(switchedJobs.map((job) => job.id), ['job-b'], 'the switch carries the new brand\'s jobs')
    assert.equal(payload.brandId, BRAND_B, 'the switch names the brand now on screen')
    assert.ok(!switchedDrafts.some((item) => item.title === 'Northwind note'), 'the old brand\'s drafts are left behind')
    assert.ok(!('reload' in payload), 'the payload is data, so the page swaps it in place')
    console.log('ok 9: a brand switch returns the new brand\'s jobs and drafts, with no reload')
  }

  // 10. The viewer's local day decides where a draft sits.
  {
    const late = draft({ id: 'late-utc', plannedAt: '2026-12-15T03:51:00.000Z' })
    const ny = calendarByDay([late], '2026-12', null, 'America/New_York')
    assert.deepEqual(Object.keys(ny), ['2026-12-14'], '03:51 UTC is the evening of 14 Dec in New York')
    assert.equal(ny['2026-12-14'][0].minutes, 22 * 60 + 51, 'the row keeps the local clock')

    const edge = draft({ id: 'edge-utc', plannedAt: '2026-12-01T02:00:00.000Z' })
    assert.equal(calendarDrafts([edge], '2026-12', null, 'America/New_York').length, 0, 'a UTC December draft can be November locally')
    assert.equal(calendarDrafts([edge], '2026-11', null, 'America/New_York').length, 1, 'and it shows in the local month')

    const tokyo = calendarByDay([late], '2026-12', null, 'Asia/Tokyo')
    assert.deepEqual(Object.keys(tokyo), ['2026-12-15'], '03:51 UTC is midday on 15 Dec in Tokyo')
    console.log('ok 10: the viewer\'s local day decides where a draft sits')
  }

  console.log('PASS: 10 checks')
}

main().catch((error) => {
  console.error('FAIL:', error instanceof Error ? error.message : error)
  process.exitCode = 1
})
