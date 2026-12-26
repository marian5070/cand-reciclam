/**
 * Daily watch on the operator's published calendar (Sector 1, Romprest).
 *
 * Some schedules are published as a list of dates for one calendar year. When that list ends,
 * the app shows "not published yet" and estimates nothing. This decides, once a day, whether a
 * human has to do something: load a newly published calendar, or look at a page that changed shape.
 *
 * Pure: no network, no database, no clock of its own.
 */

export interface CalendarFacts {
  /** Year named in the page heading; null when the page does not say. */
  pageYear: number | null;
  /** Rows on the page that carry a list of dates. */
  pageRowsWithLists: number;
  /** Latest explicit date loaded in the database (YYYY-MM-DD); null when there is none. */
  dbThrough: string | null;
  /** Today in Europe/Bucharest (YYYY-MM-DD). */
  today: string;
}

export type CalendarVerdict =
  | { state: 'current'; alert: false; message: string }
  | { state: 'waiting'; alert: false; message: string }
  | { state: 'new_calendar'; alert: true; message: string }
  | { state: 'unreadable'; alert: true; message: string };

export function judgeCalendar(f: CalendarFacts): CalendarVerdict {
  if (f.pageYear === null || f.pageRowsWithLists === 0) {
    return {
      state: 'unreadable',
      alert: true,
      message:
        `The operator page no longer reads as expected (calendar year: ${f.pageYear ?? 'not stated'}, ` +
        `rows with date lists: ${f.pageRowsWithLists}). Check the page by hand before any load.`,
    };
  }
  const dbYear = f.dbThrough ? Number(f.dbThrough.slice(0, 4)) : null;
  if (dbYear === null || f.pageYear > dbYear) {
    return {
      state: 'new_calendar',
      alert: true,
      message:
        `The operator now publishes the ${f.pageYear} calendar (${f.pageRowsWithLists} rows with date lists); ` +
        `the database holds dates through ${f.dbThrough ?? 'nothing'}. Scrape and load: npm run scrape:s1, review, then load.`,
    };
  }
  if (f.dbThrough !== null && f.today > f.dbThrough) {
    return {
      state: 'waiting',
      alert: false,
      message:
        `Loaded calendar ended on ${f.dbThrough}; the operator still publishes ${f.pageYear}. ` +
        'The app says "not published yet" for those schedules. Nothing to load.',
    };
  }
  return {
    state: 'current',
    alert: false,
    message: `Operator publishes ${f.pageYear}; database holds dates through ${f.dbThrough}.`,
  };
}
