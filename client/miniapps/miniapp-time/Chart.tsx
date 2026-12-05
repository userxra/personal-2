import { useState } from 'react';
import { cn, dateOf } from '@miniapp/sdk';
import { formatDuration } from './logic';

export interface DayBar {
  date: string;
  seconds: number;
  /** "Most in Brush". */
  detail: string;
}

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'narrow' });
const long = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

/** Time per day as bars (tap or hover one for its numbers), or the same as a table. */
export function DaysChart({ days }: { days: DayBar[] }) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const max = Math.max(60, ...days.map((d) => d.seconds));
  const a = active === null ? null : days[active];

  return (
    <figure>
      <div className="mb-3 flex justify-end">
        <button
          type="button"
          onClick={() => setTable((t) => !t)}
          className="text-xs text-ink-faint hover:text-ink"
        >
          {table ? 'Show as bars' : 'Show as a table'}
        </button>
      </div>
      {table ? (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-2xs uppercase tracking-wide text-ink-faint">
              <th className="pb-1 font-normal">Day</th>
              <th className="pb-1 text-right font-normal">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line/70">
            {[...days].reverse().map((d) => (
              <tr key={d.date}>
                <td className="py-1.5 text-ink-muted">{long.format(dateOf(d.date))}</td>
                <td className="py-1.5 text-right tabular-nums text-ink">
                  {d.seconds ? formatDuration(d.seconds) : '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <>
          <div
            className="relative flex h-32 items-end gap-[2px] border-b border-line-strong"
            onMouseLeave={() => setActive(null)}
          >
            {days.map((d, i) => (
              <button
                key={d.date}
                type="button"
                aria-label={`${long.format(dateOf(d.date))}: ${d.seconds ? formatDuration(d.seconds) : 'nothing recorded'}`}
                onMouseEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(i)}
                className="relative flex h-full min-w-0 flex-1 items-end justify-center"
              >
                {active === i && (
                  <span className="absolute inset-0 rounded-sm bg-surface-2/70" aria-hidden />
                )}
                {d.seconds > 0 && (
                  <span
                    className="relative w-full max-w-[1.25rem] rounded-t-[4px] bg-chart-1"
                    style={{ height: `${Math.max(2, (d.seconds / max) * 100)}%` }}
                  />
                )}
              </button>
            ))}
            {a && active !== null && (
              <div
                role="status"
                className="pointer-events-none absolute bottom-full z-10 mb-2 whitespace-nowrap rounded border border-line bg-raised px-3 py-2 text-[0.8125rem] shadow-[0_8px_24px_-8px_rgb(0_0_0/0.5)]"
                style={{
                  left: `${((active + 0.5) / days.length) * 100}%`,
                  transform: `translateX(${active < days.length / 4 ? '-15%' : active > (days.length * 3) / 4 ? '-85%' : '-50%'})`,
                }}
              >
                <div className="font-medium tabular-nums text-ink">
                  {a.seconds ? formatDuration(a.seconds) : 'Nothing recorded'}
                </div>
                <div className="mt-0.5 text-ink-muted">{long.format(dateOf(a.date))}</div>
                {a.detail && <div className="text-2xs text-ink-faint">{a.detail}</div>}
              </div>
            )}
          </div>
          <div className="mt-1.5 flex gap-[2px]">
            {days.map((d, i) => (
              <span
                key={d.date}
                className={cn(
                  'flex-1 text-center text-2xs text-ink-faint',
                  i === days.length - 1 && 'font-medium text-ink-muted',
                )}
              >
                {weekday.format(dateOf(d.date))}
              </span>
            ))}
          </div>
        </>
      )}
    </figure>
  );
}
