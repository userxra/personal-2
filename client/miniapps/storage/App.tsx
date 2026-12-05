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
import { AREAS, KIND_LABEL, share } from './logic';

/** Storage: what Documents hold, split by who manages it, and what each miniapp keeps. */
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
  const apps = new Map((list.data ?? []).map((a) => [a.id, a]));
  const miniapps = s.areas.find((a) => a.id === 'miniapps')!;
  const wallpaper = s.apps.find((a) => a.id === 'wallpaper');
  const others = s.apps.filter((a) => a.id !== 'wallpaper' && (a.dataBytes || a.files));

  return (
    <div className="space-y-10 pb-6">
      <div>
        <p className="font-serif text-[2.75rem] leading-none tabular-nums text-ink">
          {formatBytes(s.total.bytes)}
        </p>
        <p className="mt-2 text-sm text-ink-muted">
          in Documents, {s.total.files} {s.total.files === 1 ? 'file' : 'files'}
        </p>
        <div
          className="mt-5 flex h-2.5 overflow-hidden rounded-full bg-surface-2"
          role="img"
          aria-label="Space by area"
        >
          {s.areas.map((a) => (
            <span
              key={a.id}
              className={AREAS[a.id].bar}
              style={{ width: `${share(a.bytes, s.total.bytes)}%` }}
            />
          ))}
        </div>
        <ul className="mt-4 space-y-2 text-sm">
          {s.areas.map((a) => (
            <li key={a.id} className="flex items-baseline gap-3">
              <span className={cn('h-2.5 w-2.5 shrink-0 rounded-full', AREAS[a.id].bar)} />
              <span className="flex-1 text-ink">{AREAS[a.id].label}</span>
              <span className="text-xs text-ink-faint">
                {a.files} {a.files === 1 ? 'file' : 'files'}
              </span>
              <span className="w-16 text-right tabular-nums text-ink-muted">
                {formatBytes(a.bytes)}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <section>
        <SectionLabel>Entry attachments</SectionLabel>
        <ul className="divide-y divide-line/70 text-sm">
          {s.entries.map((k) => (
            <li key={k.kind} className="flex items-baseline gap-3 py-2.5">
              <span className="flex-1 text-ink">{KIND_LABEL[k.kind]}</span>
              <span className="text-xs text-ink-faint">
                {k.files
                  ? `${k.files} ${k.files === 1 ? 'file' : 'files'} in ${k.entries} ${k.entries === 1 ? 'entry' : 'entries'}`
                  : 'None'}
              </span>
              <span className="w-16 text-right tabular-nums text-ink-muted">
                {formatBytes(k.bytes)}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionLabel>Miniapps</SectionLabel>
        <Meter label="Files of all miniapps" used={miniapps.bytes} limit={s.limits.allBytes} />
        <ul className="mt-3 divide-y divide-line/70">
          <AppRow
            icon={
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-gradient-to-br from-[#7d8db0] to-[#46557a] text-white">
                <Image className="h-[62%] w-[62%]" strokeWidth={2.25} />
              </span>
            }
            name="Wallpaper"
            detail={`${wallpaper?.files ?? 0} of ${s.limits.wallpapers} pictures`}
            bytes={wallpaper?.fileBytes ?? 0}
            onOpen={() => go('wallpaper')}
          />
          {others.map((a) => {
            const app = apps.get(a.id);
            return (
              <AppRow
                key={a.id}
                icon={<AppIcon icon={app?.icon ?? null} />}
                name={app?.name ?? a.id}
                detail={[
                  a.dataBytes ? `data ${formatBytes(a.dataBytes)}` : null,
                  a.files ? `${a.files} ${a.files === 1 ? 'file' : 'files'}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                bytes={a.dataBytes + a.fileBytes}
                limit={a.files ? { used: a.fileBytes, of: s.limits.bytes } : undefined}
                onOpen={app ? () => go(`store:${a.id}`) : undefined}
              />
            );
          })}
        </ul>
        <p className="mt-3 text-xs text-ink-faint">
          A miniapp may keep up to {formatBytes(s.limits.bytes)} of files ({s.limits.files} at most,{' '}
          {formatBytes(s.limits.fileBytes)} each), and all of them together{' '}
          {formatBytes(s.limits.allBytes)}. Their files are in Documents › Miniapps, managed by each
          app.
        </p>
      </section>

      <p className="text-xs text-ink-faint">
        Sizes and counts only. The Private Vault isn’t included: it is encrypted in your browser.
      </p>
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
          className={cn('h-full rounded-full', share(used, limit) > 90 ? 'bg-warn' : 'bg-managed')}
          style={{ width: `${share(used, limit)}%` }}
        />
      </div>
    </div>
  );
}

function AppRow({
  icon,
  name,
  detail,
  bytes,
  limit,
  onOpen,
}: {
  icon: ReactNode;
  name: string;
  detail: string;
  bytes: number;
  limit?: { used: number; of: number };
  onOpen?: () => void;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-ink">{name}</span>
        <span className="block truncate text-xs text-ink-faint">{detail || 'Nothing kept'}</span>
        {limit && (
          <span className="mt-1 block h-1 overflow-hidden rounded-full bg-surface-2">
            <span
              className="block h-full rounded-full bg-managed"
              style={{ width: `${share(limit.used, limit.of)}%` }}
            />
          </span>
        )}
      </span>
      <span className="shrink-0 text-sm tabular-nums text-ink-muted">{formatBytes(bytes)}</span>
      {onOpen && <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />}
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button
          type="button"
          onClick={onOpen}
          className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-2.5 text-left hover:bg-surface/70 active:bg-surface"
        >
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-2.5">{body}</div>
      )}
    </li>
  );
}
