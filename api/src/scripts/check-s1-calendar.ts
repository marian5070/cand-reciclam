/**
 * Daily: has Romprest published a new collection calendar for Sector 1?
 *   node dist/scripts/check-s1-calendar.js        (cron, once a day)
 *
 * Reads the operator's public page (one GET) and one number from the database; writes nothing.
 * Pings HC_PING_S1_CALENDAR when set: success while there is nothing to do, /fail (with the reason
 * in the body) when a new calendar is published or the page no longer reads as expected.
 */
import 'dotenv/config';
import * as cheerio from 'cheerio';
import { sql } from 'drizzle-orm';
import { db } from '../db/index.js';
import { makeClient } from '../scrapers/_client.js';
import { calendarYearOf, S1_SOURCE_URL } from '../scrapers/sector1.js';
import { judgeCalendar, type CalendarFacts } from '../jobs/calendar-watch.js';
import { localNow } from '../jobs/schedule-dates.js';

const DATE_LIST = /(ianuarie|februarie|martie|aprilie|mai|iunie|iulie|august|septembrie|octombrie|noiembrie|decembrie)\s*:\s*\d/i;

async function ping(suffix: string, body: string): Promise<void> {
  const url = process.env.HC_PING_S1_CALENDAR;
  if (!url) return;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url + suffix, { method: 'POST', body, signal: AbortSignal.timeout(10_000) });
      if (res.ok) return;
    } catch { /* retry */ }
  }
  console.error('healthcheck ping failed after 3 attempts');
}

let exit = 0;
try {
  const { client } = makeClient();
  const res = await client.get(S1_SOURCE_URL);
  const $ = cheerio.load(res.body);
  let rowsWithLists = 0;
  $('table tr').each((_i, tr) => { if (DATE_LIST.test($(tr).text())) rowsWithLists++; });

  const rows = await db.execute<{ through: string | null }>(
    sql`SELECT max(d) AS through FROM schedules, unnest(override_dates) AS d`,
  );
  const facts: CalendarFacts = {
    pageYear: calendarYearOf($('body').text()),
    pageRowsWithLists: rowsWithLists,
    dbThrough: rows[0]?.through ?? null,
    today: localNow(new Date()).dateKey,
  };
  const verdict = judgeCalendar(facts);
  const lastModified = res.headers['last-modified'] ?? 'not stated';
  const body = `${verdict.state}: ${verdict.message}\npage last-modified: ${lastModified}\nsource: ${S1_SOURCE_URL}`;
  console.log(`${new Date().toISOString()} ${body.replace(/\n/g, ' | ')}`);
  await ping(verdict.alert ? '/fail' : '', body);
} catch (err) {
  exit = 1;
  const body = `error: the check itself failed: ${err instanceof Error ? err.message : String(err)}`;
  console.error(`${new Date().toISOString()} ${body}`);
  await ping('/fail', body);
}
process.exit(exit);
