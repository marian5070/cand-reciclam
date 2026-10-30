/**
 * Calendar helpers for the push scheduler, pinned to Europe/Bucharest.
 *
 * The API process runs with the VPS clock (Etc/UTC, no TZ env), while users
 * pick `notify_hour` as a local Bucharest hour and the schedules describe
 * Bucharest days. Everything here is pure and DST-safe: the "tomorrow" key is
 * calendar arithmetic on the local date, not now + 24 h.
 */

export const SCHEDULE_TZ = 'Europe/Bucharest';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** RRULE BYDAY → ISO day 0..6 (Sun..Sat) */
const DAY_MAP: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

export interface LocalNow {
  /** Local hour 0..23 */
  hour: number;
  /** Local calendar date, YYYY-MM-DD */
  dateKey: string;
}

/** Local hour and calendar date of an instant in Europe/Bucharest. */
export function localNow(instant: Date, timeZone: string = SCHEDULE_TZ): LocalNow {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(instant);
  const p: Record<string, string> = {};
  for (const x of parts) if (x.type !== 'literal') p[x.type] = x.value;
  return { hour: Number(p.hour), dateKey: `${p.year}-${p.month}-${p.day}` };
}

/** The calendar day after a YYYY-MM-DD key, as a key plus its weekday (0 = Sunday). */
export function nextDay(dateKey: string): { dateKey: string; weekday: number } {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) throw new Error(`bad date key: ${dateKey}`);
  const next = new Date(Date.UTC(y, m - 1, d + 1));
  const key = next.toISOString().slice(0, 10);
  return { dateKey: key, weekday: next.getUTCDay() };
}

/** Whether an RRULE with BYDAY lists the given weekday (0 = Sunday). */
export function rruleHasWeekday(rrule: string, weekday: number): boolean {
  const m = /BYDAY=([A-Z,]+)/.exec(rrule);
  if (!m) return false;
  return m[1]!.split(',').some((code) => DAY_MAP[code] === weekday);
}

export interface ScheduleRow {
  rrule: string;
  override_dates: string[] | null;
}

/**
 * Pickup on `day` for one schedule — the same precedence the PWA applies when
 * it draws the calendar (SchedulePage expandSchedule): a non-empty
 * override_dates list replaces the rrule entirely; otherwise BYDAY decides.
 */
export function hasPickupOn(
  schedule: ScheduleRow,
  day: { dateKey: string; weekday: number },
): boolean {
  if (schedule.override_dates && schedule.override_dates.length > 0) {
    return schedule.override_dates.includes(day.dateKey);
  }
  return rruleHasWeekday(schedule.rrule, day.weekday);
}

export const WEEKDAY_NAMES = WEEKDAYS;
