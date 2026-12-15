/**
 * Proves the schedule fallback. A long sentence with a clear time becomes a
 * job even when the model is slow or empty.
 *
 *   npm run test:schedule
 */

import assert from 'node:assert/strict'
import { parseScheduleRequest } from '../lib/schedule.ts'

function main() {
  const first = parseScheduleRequest(
    'Schedule a daily job called Morning pipeline check at 03:27 UTC that writes one short email to new trial users and saves it as a draft.',
  )
  assert.ok(first, 'the first long sentence is read')
  assert.equal(first.title, 'Morning pipeline check', 'the called title is kept')
  assert.equal(first.role, 'email', 'an email ask goes to the email desk')
  assert.equal(first.cadence, 'daily', 'daily is read')
  assert.deepEqual(first.times, ['03:27'], 'the UTC clock is read')
  assert.equal(first.timezone, 'UTC', 'UTC is kept')

  const second = parseScheduleRequest(
    'Every weekday at 9:15 AM UTC, write a short LinkedIn post about a customer win and save it as a draft.',
  )
  assert.ok(second, 'the weekday sentence is read')
  assert.equal(second.role, 'social', 'LinkedIn goes to the social desk')
  assert.equal(second.cadence, 'mon,tue,wed,thu,fri', 'weekdays are five days')
  assert.deepEqual(second.times, ['09:15'], 'the AM time is read once')
  assert.equal(second.timezone, 'UTC', 'UTC is kept')

  const third = parseScheduleRequest(
    "Please create a weekly job called Friday recap every Friday at 4:30 PM UTC that writes a Substack note about the week's lessons.",
  )
  assert.ok(third, 'the weekly sentence is read')
  assert.equal(third.title, 'Friday recap', 'the called title is kept')
  assert.equal(third.role, 'content', 'a Substack note goes to content')
  assert.equal(third.cadence, 'fri', 'Friday is read')
  assert.deepEqual(third.times, ['16:30'], 'the PM time is read once')
  assert.equal(third.timezone, 'UTC', 'UTC is kept')

  const list = parseScheduleRequest('Write three Substack notes every day at 9, 13 and 17.')
  assert.ok(list, 'the list of times is read')
  assert.deepEqual(list.times, ['09:00', '13:00', '17:00'], 'all three times are kept')
  assert.equal(list.cadence, 'daily', 'daily is read')

  assert.equal(parseScheduleRequest('Write a launch email.'), null, 'no time means no job')
  assert.equal(parseScheduleRequest(''), null, 'an empty ask means no job')

  console.log('PASS: 6 schedule checks')
}

main()
