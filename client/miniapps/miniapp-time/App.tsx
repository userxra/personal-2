import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import {
  addDays,
  cn,
  dateOf,
  dayKey,
  SectionLabel,
  useAppData,
  useMiniappList,
  useMiniappUsage,
  useNow,
  type MiniappListItem,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import { DaysChart, type DayBar } from './Chart';
import {
  formatDuration,
  PERIODS,
  placesBetween,
  summarize,
  type AppTime,
  type Period,
  type TimeData,
} from './logic';

const longDate = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});

export default function TimeApp() {
  const { data, update, isLoading } = useAppData<TimeData>();
  const today = dayKey(useNow());
  // The last 30 days in one request: every period and the chart come from it (all time from
  // the running totals that come with it).
  const usage = useMiniappUsage({ from: addDays(today, -29), to: today });
  const list = useMiniappList();

  if (usage.denied)
    return (
      <p className="text-sm text-ink-muted">
        This app needs the permission to read time in miniapps, and it wasn’t granted.
      </p>
    );
  if (isLoading || usage.isLoading) return <div className="h-64" />;
  if (usage.error || !usage.data)
    return <p className="text-sm text-bad">Couldn’t load the time. Try again in a moment.</p>;

  const u = usage.data;
  const period = data.period;
  const days = PERIODS.find((p) => p.id === period)?.days ?? null;
  const places = days === null ? u.totals : placesBetween(u.days, addDays(today, 1 - days), today);
  const sum = summarize(places);
  const apps = new Map((list.data ?? []).map((a) => [a.id, a]));
  const nameOf = (id: string) => apps.get(id)?.name ?? id;

  const bars: DayBar[] = Array.from({ length: 14 }, (_, i) => {
    const date = addDays(today, i - 13);
    const s = summarize(placesBetween(u.days, date, date));
    return {
      date,
      seconds: s.total,
      detail: s.apps[0] ? `Most in ${nameOf(s.apps[0].id)}` : '',
    };
  });

  return (
    <div className="space-y-10 pb-6">
      <div>
        <div role="tablist" aria-label="Period" className="flex gap-1">
          {PERIODS.map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={period === p.id}
              onClick={() => update((d) => ({ ...d, period: p.id as Period }))}
              className={cn(
                'h-8 flex-1 rounded text-sm transition-colors',
                period === p.id
                  ? 'bg-surface-2 font-medium text-ink'
                  : 'text-ink-muted hover:bg-surface-2/60 hover:text-ink',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <p className="mt-6 font-serif text-[2.75rem] leading-none tabular-nums text-ink">
          {formatDuration(sum.total)}
        </p>
        <p className="mt-2 text-sm text-ink-muted">
          {sum.total === 0
            ? 'Nothing recorded in this period yet.'
            : `in miniapps${sum.apps.length ? `, across ${sum.apps.length} ${sum.apps.length === 1 ? 'app' : 'apps'}` : ''}`}
        </p>
      </div>

      {sum.apps.length > 0 && (
        <section>
          <SectionLabel>By app</SectionLabel>
          <ul className="divide-y divide-line/70">
            {sum.apps.map((a) => (
              <AppRow
                key={a.id}
                a={a}
                info={apps.get(a.id)}
                top={sum.apps[0]!.seconds}
                name={nameOf(a.id)}
              />
            ))}
          </ul>
        </section>
      )}

      {sum.around.length > 0 && (
        <section>
          <SectionLabel>Around the apps</SectionLabel>
          <ul className="divide-y divide-line/70 text-sm">
            {sum.around.map((p) => (
              <li key={p.key} className="flex items-baseline gap-3 py-2">
                <span className="flex-1 text-ink">{p.label}</span>
                <span className="text-xs text-ink-faint">
                  {p.visits} {p.visits === 1 ? 'visit' : 'visits'}
                </span>
                <span className="w-20 text-right tabular-nums text-ink">
                  {formatDuration(p.seconds)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section>
        <SectionLabel>Last 14 days</SectionLabel>
        <DaysChart days={bars} />
      </section>

      <p className="text-xs text-ink-faint">
        {u.since ? `Recorded by app since ${longDate.format(dateOf(u.since.slice(0, 10)))}. ` : ''}
        Only active time counts: a screen left open in the background does not.
      </p>
    </div>
  );
}

function AppRow({
  a,
  info,
  name,
  top,
}: {
  a: AppTime;
  info: MiniappListItem | undefined;
  name: string;
  top: number;
}) {
  const [open, setOpen] = useState(false);
  const status =
    info && !info.installed
      ? info.status === 'published'
        ? 'Not on your screen'
        : 'Not in the Store'
      : null;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-3 text-left hover:bg-surface/70"
      >
        <AppIcon icon={info?.icon ?? null} />
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline gap-2">
            <span className="truncate font-medium text-ink">{name}</span>
            {status && <span className="shrink-0 text-2xs text-ink-faint">{status}</span>}
          </span>
          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-2">
            <span
              className="block h-full rounded-full bg-chart-1"
              style={{ width: `${top ? Math.max(2, (a.seconds / top) * 100) : 0}%` }}
            />
          </span>
          <span className="mt-1 block text-xs text-ink-faint">
            Opened {a.opens} {a.opens === 1 ? 'time' : 'times'}
          </span>
        </span>
        <span className="shrink-0 tabular-nums text-ink">{formatDuration(a.seconds)}</span>
        <ChevronDown
          className={cn(
            'h-4 w-4 shrink-0 text-ink-faint transition-transform',
            open && 'rotate-180',
          )}
          aria-hidden
        />
      </button>
      {open && (
        <ul className="mb-3 ml-11 space-y-1 text-sm">
          {a.parts.map((p) => (
            <li key={p.key} className="flex items-baseline gap-3">
              <span className="flex-1 text-ink-muted">{p.label}</span>
              <span className="text-xs text-ink-faint">
                {p.visits} {p.visits === 1 ? 'visit' : 'visits'}
              </span>
              <span className="w-20 text-right tabular-nums text-ink">
                {formatDuration(p.seconds)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}
