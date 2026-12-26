import type { ApiSchedule } from './api.js';

/** Azi (YYYY-MM-DD) în ora Bucureștiului, indiferent de fusul dispozitivului. */
export function todayBucharest(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Bucharest' }).format(now);
}

export interface EndedCalendar {
  wasteType: ApiSchedule['wasteType'];
  /** Ultima dată din calendarul publicat de operator (YYYY-MM-DD). */
  through: string;
  operator: string | null;
  sourceUrl: string | null;
}

/**
 * Programele publicate de operator ca listă de date (un calendar pe o perioadă) care s-au terminat.
 * După ultima dată nu știm nimic până apare calendarul următor: o spunem, nu estimăm.
 * Un rând per tip de deșeu; dacă pentru același tip există și un program încă valabil, nu apare.
 */
export function endedCalendars(schedules: ApiSchedule[], today: string = todayBucharest()): EndedCalendar[] {
  const byType = new Map<string, { ended: EndedCalendar | null; alive: boolean }>();
  for (const s of schedules) {
    const slot = byType.get(s.wasteType) ?? { ended: null, alive: false };
    const dates = s.overrideDates;
    if (!dates || dates.length === 0) {
      slot.alive = true;
    } else {
      const last = dates.reduce((a, b) => (a > b ? a : b));
      if (last >= today) slot.alive = true;
      else if (!slot.ended || last > slot.ended.through) {
        slot.ended = { wasteType: s.wasteType, through: last, operator: s.operator ?? null, sourceUrl: s.sourceUrl ?? null };
      }
    }
    byType.set(s.wasteType, slot);
  }
  return [...byType.values()].filter((x) => x.ended && !x.alive).map((x) => x.ended!);
}

/** „19 decembrie 2026” dintr-un YYYY-MM-DD, fără conversii de fus. */
export function formatDateRo(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
  if (!y || !m || !d || !MONTHS[m - 1]) return key;
  return `${d} ${MONTHS[m - 1]} ${y}`;
}
