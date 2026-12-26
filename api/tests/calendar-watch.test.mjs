// Runs against the compiled modules: `npm run build` first.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeCalendar } from '../dist/jobs/calendar-watch.js';
import { calendarYearOf, parseExplicitDates } from '../dist/scrapers/sector1.js';

const base = { pageYear: 2026, pageRowsWithLists: 669, dbThrough: '2026-12-30', today: '2026-12-26' };

test('same year, dates still ahead: nothing to do', () => {
  const v = judgeCalendar(base);
  assert.equal(v.state, 'current'); assert.equal(v.alert, false);
});

test('loaded calendar ended, operator still shows the old year: wait, no alert', () => {
  const v = judgeCalendar({ ...base, today: '2027-01-04' });
  assert.equal(v.state, 'waiting'); assert.equal(v.alert, false);
});

test('operator publishes a newer year than the database holds: alert', () => {
  const v = judgeCalendar({ ...base, pageYear: 2027, today: '2027-01-04' });
  assert.equal(v.state, 'new_calendar'); assert.equal(v.alert, true);
});

test('page without a year or without date lists: alert, never a guess', () => {
  assert.equal(judgeCalendar({ ...base, pageYear: null }).state, 'unreadable');
  assert.equal(judgeCalendar({ ...base, pageRowsWithLists: 0 }).state, 'unreadable');
});

test('empty database and a readable page: alert to load', () => {
  assert.equal(judgeCalendar({ ...base, dbThrough: null }).state, 'new_calendar');
});

test('the calendar year comes from the page heading', () => {
  assert.equal(calendarYearOf('umede. Calendarul programului de colectare - 2026Artera cadastrala'), 2026);
  assert.equal(calendarYearOf('Calendarul   programului\n de colectare 2027'), 2027);
  assert.equal(calendarYearOf('©2026 COMPANIA ROMPREST SERVICE S.A.'), null);
});

test('dates take the year they are given, not the clock year', () => {
  assert.deepEqual(parseExplicitDates('miercuri din saptamana para ;Ianuarie: 14, 28 | Februarie: 11', 2026), ['2026-01-14', '2026-01-28', '2026-02-11']);
  assert.deepEqual(parseExplicitDates('Decembrie: 5, 19', 2027), ['2027-12-05', '2027-12-19']);
});
