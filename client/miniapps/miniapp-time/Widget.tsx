import { dayKey, useMiniapp, useMiniappList, useMiniappUsage, useNow } from '@miniapp/sdk';
import { formatDuration, placesBetween, summarize } from './logic';

/** Home widget: today's time in miniapps, and where most of it went. */
export default function TimeWidget() {
  const { open } = useMiniapp();
  const today = dayKey(useNow());
  const usage = useMiniappUsage({ from: today, to: today });
  const list = useMiniappList();
  if (usage.denied) return <p className="text-sm text-ink-muted">Not allowed to read time.</p>;
  if (usage.isLoading || !usage.data) return <div className="h-14" />;
  const s = summarize(placesBetween(usage.data.days, today, today));
  const topApp = s.apps[0];
  const name = topApp ? (list.data?.find((a) => a.id === topApp.id)?.name ?? topApp.id) : null;
  return (
    <button type="button" onClick={open} className="flex w-full items-center gap-4 text-left">
      <div>
        <p className="font-serif text-[1.75rem] leading-none tabular-nums text-ink">
          {formatDuration(s.total)}
        </p>
        <p className="mt-1 text-2xs uppercase tracking-wide text-ink-faint">in miniapps today</p>
      </div>
      <div className="min-w-0 flex-1 text-sm text-ink-muted">
        {topApp && name ? (
          <>
            Most in {name}
            <span className="block text-xs">{formatDuration(topApp.seconds)}</span>
          </>
        ) : (
          'Nothing yet today.'
        )}
      </div>
    </button>
  );
}
