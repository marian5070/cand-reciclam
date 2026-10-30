// Runs against the compiled module: `npm run build` first (dist/ is the artefact
// pm2 serves, so the test exercises exactly what runs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localNow, nextDay, rruleHasWeekday, hasPickupOn } from '../dist/jobs/schedule-dates.js';

test('localNow reports the Bucharest hour and date, not the process (UTC) clock', () => {
  // 2026-10-30T22:30Z = 2026-10-31 00:30 EET (UTC+2 after the 25 Oct DST end)
  assert.deepEqual(localNow(new Date('2026-10-30T22:30:00Z')), { hour: 0, dateKey: '2026-10-31' });
  // 2026-07-01T15:00Z = 18:00 EEST (UTC+3)
  assert.deepEqual(localNow(new Date('2026-07-01T15:00:00Z')), { hour: 18, dateKey: '2026-07-01' });
});

test('nextDay is calendar arithmetic (month end, leap day, DST change day)', () => {
  assert.deepEqual(nextDay('2026-10-31'), { dateKey: '2026-11-01', weekday: 0 }); // Sunday
  assert.deepEqual(nextDay('2028-02-28'), { dateKey: '2028-02-29', weekday: 2 });
  assert.deepEqual(nextDay('2026-10-24'), { dateKey: '2026-10-25', weekday: 0 }); // DST end day
  assert.deepEqual(nextDay('2026-12-31'), { dateKey: '2027-01-01', weekday: 5 });
});

test('rruleHasWeekday reads BYDAY', () => {
  assert.equal(rruleHasWeekday('FREQ=WEEKLY;BYDAY=MO,TH', 1), true);
  assert.equal(rruleHasWeekday('FREQ=WEEKLY;BYDAY=MO,TH', 2), false);
  assert.equal(rruleHasWeekday('FREQ=WEEKLY', 1), false);
});

test('override_dates replace the rrule when present, like the PWA calendar', () => {
  const tue = { dateKey: '2026-11-03', weekday: 2 };
  const thu = { dateKey: '2026-11-05', weekday: 4 };
  const byRule = { rrule: 'FREQ=WEEKLY;BYDAY=TU', override_dates: null };
  assert.equal(hasPickupOn(byRule, tue), true);
  assert.equal(hasPickupOn(byRule, thu), false);
  const overridden = { rrule: 'FREQ=WEEKLY;BYDAY=TU', override_dates: ['2026-11-05'] };
  assert.equal(hasPickupOn(overridden, tue), false, 'rrule day ignored when overrides exist');
  assert.equal(hasPickupOn(overridden, thu), true, 'override date fires');
  const emptyOverride = { rrule: 'FREQ=WEEKLY;BYDAY=TU', override_dates: [] };
  assert.equal(hasPickupOn(emptyOverride, tue), true, 'empty list falls back to the rrule');
});
