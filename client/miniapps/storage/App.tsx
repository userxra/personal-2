import { ChevronRight, Image } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  cn,
  formatBytes,
  SectionLabel,
  useMiniappList,
  useOpenPlace,
  useStorageInfo,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import { meterTone, plural, share } from './logic';

/** Storage: what miniapps keep, all together and app by app, against their limits. */
export default function StorageApp() {
  const info = useStorageInfo();
  const list = useMiniappList();
  const go = useOpenPlace();

  if (info.denied)
    return (
      <p className="text-sm text-ink-muted">
        This app needs the permission to read storage use, and it wasn’t granted.
      </p>
    );
  if (info.isLoading) return <div className="h-64" />;
  if (info.error || !info.data)
    return <p className="text-sm text-bad">Couldn’t load storage use. Try again in a moment.</p>;

  const s = info.data;
  const { limits } = s;
  const apps = new Map((list.data ?? []).map((a) => [a.id, a]));
  const wallpaper = s.apps.find((a) => a.id === 'wallpaper');
  const others = s.apps.filter((a) => a.id !== 'wallpaper' && (a.dataBytes || a.files));
  const total = s.total.dataBytes + s.total.fileBytes;

  return (
    <div className="space-y-10 pb-6">
      <div>
        <p className="font-serif text-[2.75rem] leading-none tabular-nums text-ink">
          {formatBytes(total)}
        </p>
        <p className="mt-2 text-sm text-ink-muted">
          kept by miniapps: {formatBytes(s.total.dataBytes)} of data,{' '}
          {plural(s.total.files, 'file')}
        </p>
        <div className="mt-5">
          <Meter label="Files of all miniapps" used={s.total.fileBytes} limit={limits.allBytes} />
        </div>
      </div>

      <section>
        <SectionLabel>By app</SectionLabel>
        <ul className="divide-y divide-line/70">
          <AppRow
            icon={
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-[#7d8db0] to-[#46557a] text-white">
                <Image className="h-[62%] w-[62%]" strokeWidth={2.25} />
              </span>
            }
            name="Wallpaper"
            bytes={wallpaper?.fileBytes ?? 0}
            onOpen={() => go('wallpaper')}
            bars={[
              {
                label: `${wallpaper?.files ?? 0} of ${limits.wallpapers} pictures`,
                used: wallpaper?.files ?? 0,
                of: limits.wallpapers,
              },
            ]}
          />
          {others.map((a) => {
            const app = apps.get(a.id);
            return (
              <AppRow
                key={a.id}
                icon={<AppIcon icon={app?.icon ?? null} />}
                name={app?.name ?? a.id}
                bytes={a.dataBytes + a.fileBytes}
                onOpen={app ? () => go(`store:${a.id}`) : undefined}
                bars={[
                  {
                    label: `Data ${formatBytes(a.dataBytes)} of ${formatBytes(limits.dataBytes)}`,
                    used: a.dataBytes,
                    of: limits.dataBytes,
                  },
                  ...(a.files
                    ? [
                        {
                          label: `Files ${formatBytes(a.fileBytes)} of ${formatBytes(limits.bytes)} · ${a.files} of ${limits.files}`,
                          used: Math.max(a.fileBytes / limits.bytes, a.files / limits.files),
                          of: 1,
                        },
                      ]
                    : []),
                ]}
              />
            );
          })}
        </ul>
        {!others.length && (
          <p className="py-3 text-sm text-ink-muted">No app keeps anything yet.</p>
        )}
      </section>

      <section>
        <SectionLabel>Limits</SectionLabel>
        <ul className="space-y-1.5 text-sm text-ink-muted">
          <li>Saved data: up to {formatBytes(limits.dataBytes)} for each app.</li>
          <li>
            Files: up to {formatBytes(limits.bytes)} and {limits.files} files for each app,{' '}
            {formatBytes(limits.fileBytes)} a file.
          </li>
          <li>All miniapps’ files together: up to {formatBytes(limits.allBytes)}.</li>
          <li>Wallpaper: up to {limits.wallpapers} pictures of your own.</li>
        </ul>
        <p className="mt-3 text-xs text-ink-faint">
          Sizes and counts only. An app’s files are in Documents › Miniapps, managed by the app;
          delete them from the app or its Store page.
        </p>
      </section>
    </div>
  );
}

function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-ink">{label}</span>
        <span className="tabular-nums text-ink-muted">
          {formatBytes(used)} <span className="text-ink-faint">of {formatBytes(limit)}</span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-2">
        <div
          className={cn('h-full rounded-full', meterTone(used, limit))}
          style={{ width: `${share(used, limit)}%` }}
        />
      </div>
    </div>
  );
}

function AppRow({
  icon,
  name,
  bytes,
  bars,
  onOpen,
}: {
  icon: ReactNode;
  name: string;
  bytes: number;
  /** Each limit the app is measured against: a caption and a bar. */
  bars: { label: string; used: number; of: number }[];
  onOpen?: () => void;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-3">
          <span className="min-w-0 flex-1 truncate text-sm text-ink">{name}</span>
          <span className="shrink-0 text-sm tabular-nums text-ink-muted">{formatBytes(bytes)}</span>
        </span>
        {bars.map((b) => (
          <span key={b.label} className="mt-1.5 block">
            <span className="block truncate text-xs text-ink-faint">{b.label}</span>
            <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-2">
              <span
                className={cn('block h-full rounded-full', meterTone(b.used, b.of))}
                style={{ width: `${share(b.used, b.of)}%` }}
              />
            </span>
          </span>
        ))}
      </span>
      {onOpen && <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />}
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-3 text-left hover:bg-surface/70 active:bg-surface"
        >
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-3">{body}</div>
      )}
    </li>
  );
}
