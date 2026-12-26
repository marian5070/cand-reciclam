import { CalendarX } from 'lucide-react';
import { WASTE_LABEL } from '../lib/types.js';
import { formatDateRo, type EndedCalendar } from '../lib/calendar.js';

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Operatorul publică unele programe ca listă de date pe o perioadă. După ultima dată nu există
 * program oficial până la calendarul următor. Spunem asta pe față; nu estimăm date.
 */
export function CalendarEndedNote({ ended }: { ended: EndedCalendar[] }) {
  if (ended.length === 0) return null;
  return (
    <section className="mx-auto max-w-2xl px-6 mt-8" aria-live="polite">
      {ended.map((e) => (
        <div
          key={e.wasteType}
          className="rounded-3xl border border-[color:var(--color-border)] bg-[color:var(--color-surface)] p-5 flex items-start gap-3"
        >
          <span className="shrink-0 inline-flex items-center justify-center size-9 rounded-full bg-[color:var(--color-avatar-bg)] text-[color:var(--color-avatar-fg)]">
            <CalendarX size={17} />
          </span>
          <div className="flex-1 min-w-0">
            <h3 className="text-base font-semibold">
              {capitalize(WASTE_LABEL[e.wasteType])}: programul următor nu e publicat încă
            </h3>
            <p className="mt-1 text-sm text-[color:var(--color-muted)]">
              Calendarul publicat de {e.operator ?? 'operator'} se termină pe {formatDateRo(e.through)}. Operatorul nu a
              publicat încă datele pentru perioada următoare, iar noi nu estimăm date. Le afișăm aici imediat ce apar.
            </p>
            {e.sourceUrl && (
              <a
                href={e.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block text-sm underline underline-offset-2"
              >
                Vezi sursa oficială
              </a>
            )}
          </div>
        </div>
      ))}
    </section>
  );
}
