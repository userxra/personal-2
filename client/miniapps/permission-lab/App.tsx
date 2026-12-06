import { useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  cn,
  dayKey,
  formatBytes,
  SectionLabel,
  useAccountProfile,
  useAppData,
  useAppFiles,
  useAppManager,
  useAskPermission,
  useDocuments,
  useInternet,
  useKernel,
  useMiniapp,
  useMiniappList,
  useMiniappUsage,
  usePermissionInfo,
  usePermissionManager,
  useStorageInfo,
  useToast,
  useWallpaper,
  type MiniappPermission,
} from '@miniapp/sdk';

/**
 * A test bench for the permission system. Each permission has a row: whether it is allowed now,
 * Ask (Settings opens on it) and Try (the hook is used as an app would; a hook that needs a
 * permission it doesn't hold asks once by itself). Nothing here changes or deletes anything.
 */
export default function PermissionLab() {
  const { definition, grants, reviewed } = useMiniapp();
  const info = usePermissionInfo();
  const asked = Object.keys(definition.permissions) as MiniappPermission[];
  const tierOf = (p: MiniappPermission) => info?.permissions.find((x) => x.id === p)?.tier;
  const order = ['normal', 'sensitive', 'system', 'kernel'];
  const sorted = [...asked].sort(
    (a, b) => order.indexOf(tierOf(a) ?? 'kernel') - order.indexOf(tierOf(b) ?? 'kernel'),
  );

  return (
    <div className="space-y-6 pb-6">
      <p className="text-sm text-ink-muted">
        Ask opens Settings on one permission, as when a feature needs it. Try uses it as an app
        would and shows what came back; if it isn’t allowed yet, Settings asks by itself (once each
        time the app is opened). Nothing is ever changed or deleted from here.
      </p>
      <section>
        <SectionLabel>Every permission</SectionLabel>
        <ul className="divide-y divide-line/70 overflow-hidden rounded-md border border-line bg-surface">
          {sorted.map((p) => (
            <PermissionRow
              key={p}
              p={p}
              label={info?.permissions.find((x) => x.id === p)?.label ?? p}
              tier={tierOf(p) ?? ''}
              tierLabel={info && tierOf(p) ? info.tiers[tierOf(p)!].label : ''}
              allowed={grants.has(p)}
              inReview={reviewed.has(p)}
              when={
                definition.required?.includes(p)
                  ? 'Needed to work'
                  : definition.askWhenUsed?.includes(p)
                    ? 'Asked when used'
                    : tierOf(p) === 'normal'
                      ? 'Comes with the app'
                      : 'Asked at first launch'
              }
            />
          ))}
        </ul>
      </section>
    </div>
  );
}

const TONE: Record<string, string> = {
  normal: 'text-ink-faint',
  sensitive: 'text-accent',
  system: 'text-warn',
  kernel: 'text-bad',
};

function PermissionRow({
  p,
  label,
  tier,
  tierLabel,
  allowed,
  inReview,
  when,
}: {
  p: MiniappPermission;
  label: string;
  tier: string;
  tierLabel: string;
  allowed: boolean;
  inReview: boolean;
  when: string;
}) {
  const ask = useAskPermission();
  const [trying, setTrying] = useState(0);
  const [asking, setAsking] = useState(false);
  return (
    <li className="px-3 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm text-ink">
            {label}
            <code className="ml-2 font-mono text-2xs text-ink-faint">{p}</code>
          </p>
          <p className={cn('mt-0.5 text-2xs uppercase tracking-wide', TONE[tier])}>
            {tierLabel} · {when}
          </p>
          <p
            className={cn(
              'mt-1 text-xs',
              allowed ? 'text-ok' : inReview ? 'text-ink-muted' : 'text-ink-faint',
            )}
          >
            {allowed ? 'Allowed' : inReview ? 'Not allowed yet' : 'Not granted in review'}
          </p>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {tier !== 'normal' && (
            <Button
              size="sm"
              variant="ghost"
              disabled={allowed || !inReview || asking}
              onClick={async () => {
                setAsking(true);
                await ask(p);
                setAsking(false);
              }}
            >
              Ask
            </Button>
          )}
          <Button size="sm" onClick={() => setTrying((n) => n + 1)}>
            Try
          </Button>
        </div>
      </div>
      {trying > 0 && (
        <div className="mt-2 rounded border border-line bg-bg/60 px-2.5 py-2 text-xs text-ink-muted">
          <Trial key={trying} p={p} />
        </div>
      )}
    </li>
  );
}

/** Uses the permission's hook, mounted only once Try is tapped. */
function Trial({ p }: { p: MiniappPermission }) {
  switch (p) {
    case 'app.storage':
      return <TryStorage />;
    case 'app.notify':
      return <TryNotify />;
    case 'app.internet':
      return <TryInternet />;
    case 'account.profile':
      return <TryProfile />;
    case 'app.files':
      return <TryFiles />;
    case 'documents.read':
      return <TryPicked />;
    case 'documents.all':
      return <TryAll />;
    case 'system.apps':
      return <TryApps />;
    case 'system.usage.miniapps':
      return <TryUsage />;
    case 'system.storage':
      return <TryDisk />;
    case 'system.wallpaper':
      return <TryWallpaper />;
    case 'kernel.apps':
      return <TryManager />;
    case 'kernel.appData':
      return <TryKernel />;
    case 'kernel.permissions':
      return <TryPermissions />;
    default:
      return <>Nothing to try.</>;
  }
}

function Out({
  denied,
  loading,
  error,
  children,
}: {
  denied?: boolean;
  loading?: boolean;
  error?: unknown;
  children?: ReactNode;
}) {
  if (denied) return <>Not allowed: the hook returned nothing (and asked, if it could).</>;
  if (loading) return <>Loading…</>;
  if (error) return <span className="text-bad">Refused: {String((error as Error).message)}</span>;
  return <>{children}</>;
}

function TryStorage() {
  const d = useAppData<{ tries: number }>();
  const { update } = d;
  // Once per try.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => update((x) => ({ tries: x.tries + 1 })), []);
  return <>Saved. Tried {d.data.tries} times so far.</>;
}

function TryNotify() {
  const toast = useToast();
  // Once per try.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => toast({ message: 'Permission Lab: notifications work' }), []);
  return <>A message was shown at the bottom of the screen.</>;
}

function TryInternet() {
  const net = useInternet();
  const [text, setText] = useState('Asking example.com…');
  useEffect(() => {
    if (net.denied) return;
    net.request('https://example.com/').then(
      (r) => setText(`example.com answered ${r.status}, ${r.text.length} characters.`),
      (e: Error) => setText(`Refused: ${e.message}`),
    );
    // Once per try.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [net.denied]);
  return <Out denied={net.denied}>{text}</Out>;
}

function TryProfile() {
  const r = useAccountProfile();
  return (
    <Out denied={r.denied} loading={r.isLoading} error={r.error}>
      Your name: {r.data?.displayName}
    </Out>
  );
}

function TryFiles() {
  const f = useAppFiles();
  return (
    <Out denied={f.denied} loading={f.isLoading} error={f.error}>
      It keeps {f.files.length} files ({formatBytes(f.used.bytes)}).
    </Out>
  );
}

function useListing(run: () => Promise<{ folders: unknown[]; files: unknown[]; scope: string }>) {
  const [text, setText] = useState('Opening…');
  useEffect(() => {
    run().then(
      (l) =>
        setText(
          `Read ${l.folders.length} folders and ${l.files.length} files at the top (${l.scope === 'all' ? 'all files' : 'only what you picked'}).`,
        ),
      (err: Error) => setText(`Refused: ${err.message}`),
    );
    // Once per try.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return text;
}

function TryPicked() {
  const docs = useDocuments();
  const text = useListing(async () => {
    if (docs.scope !== 'picked' && !(await docs.pick())) throw new Error('Nothing was picked');
    return docs.list();
  });
  return <>{text}</>;
}

function TryAll() {
  const { list } = useDocuments();
  const ask = useAskPermission();
  const text = useListing(async () => {
    if (!(await ask('documents.all'))) throw new Error('All files weren’t allowed');
    return list();
  });
  return <>{text}</>;
}

function TryApps() {
  const r = useMiniappList();
  return (
    <Out denied={r.denied} loading={r.isLoading} error={r.error}>
      {r.data?.filter((a) => a.installed).length} apps on your screen, {r.data?.length} known.
    </Out>
  );
}

function TryUsage() {
  const today = dayKey();
  const r = useMiniappUsage({ from: today, to: today });
  const seconds = r.data?.days.flatMap((d) => d.places).reduce((n, x) => n + x.seconds, 0) ?? 0;
  return (
    <Out denied={r.denied} loading={r.isLoading} error={r.error}>
      {Math.round(seconds / 60)} min in miniapps today.
    </Out>
  );
}

function TryDisk() {
  const r = useStorageInfo();
  return (
    <Out denied={r.denied} loading={r.isLoading} error={r.error}>
      Miniapps keep {formatBytes((r.data?.total.dataBytes ?? 0) + (r.data?.total.fileBytes ?? 0))}.
    </Out>
  );
}

function TryWallpaper() {
  const r = useWallpaper();
  const c = r.data?.current;
  return (
    <Out denied={r.denied} loading={r.isLoading} error={r.error}>
      The wallpaper is {c?.kind === 'template' ? `“${c.id}”` : 'one of your pictures'}, with{' '}
      {r.data?.items.length} pictures kept. It wasn’t changed.
    </Out>
  );
}

function TryManager() {
  const m = useAppManager();
  return (
    <Out denied={m.denied}>Allowed: it could add, remove and clear other apps now. It didn’t.</Out>
  );
}

function TryKernel() {
  const k = useKernel();
  const { denied, readAppData } = k;
  const [text, setText] = useState('Reading…');
  useEffect(() => {
    if (denied) return;
    readAppData('teeth').then(
      (d) => setText(`Another app’s data (Teeth): ${formatBytes(JSON.stringify(d.data).length)}.`),
      (err: Error) => setText(`Refused: ${err.message}`),
    );
  }, [denied, readAppData]);
  return <Out denied={k.denied}>{text}</Out>;
}

function TryPermissions() {
  const m = usePermissionManager();
  return (
    <Out denied={m.denied}>
      Allowed: it could turn other apps’ permissions on and off now. It didn’t.
    </Out>
  );
}
