import { Eraser, Minus, Play, Plus } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  addDays,
  cn,
  dayKey,
  formatBytes,
  useAppManager,
  useConfirm,
  useKernel,
  useMiniapp,
  useMiniappUsage,
  useOpenPlace,
  usePermissionInfo,
  usePermissionManager,
  useToast,
  type Glyph,
  type MiniappListItem,
  type MiniappPermission,
  type MiniappPermissionInfo,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import { SpecialDialog, Switch } from './AskPage';
import { formatDuration, isAppPlace } from './logic';
import { Group, PageHead, Row, type AppList, type Nav, type Storage } from './nav';

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'Something went wrong';

/** Running one change at a time, with a message when it is done or fails. */
function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast({ message: done });
    } catch (err) {
      toast({ message: errorText(err), tone: 'error' });
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** Deleting an app's data and files, after asking. */
function useClear(app: MiniappListItem | undefined) {
  const manager = useAppManager();
  const confirm = useConfirm();
  const { busy, run } = useRun();
  const clear = async () => {
    if (!app) return;
    const ok = await confirm({
      title: `Delete ${app.name}’s data and files?`,
      message: 'Everything it saved, and every file it keeps in Documents, is deleted for good.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) await run(() => manager.clearApp(app.id), 'Data and files deleted');
  };
  return { clear, busy, denied: manager.denied };
}

/** Time in the app's own screen: the last 7 days, and all time. */
function useTimeUsed(id: string) {
  const today = dayKey();
  const usage = useMiniappUsage({ from: addDays(today, -6), to: today });
  if (usage.denied || !usage.data) return { denied: usage.denied, week: null, all: null };
  const week = usage.data.days
    .flatMap((d) => d.places)
    .filter((p) => isAppPlace(p.place, id))
    .reduce((n, p) => n + p.seconds, 0);
  const all = usage.data.totals
    .filter((p) => isAppPlace(p.place, id))
    .reduce((n, p) => n + p.seconds, 0);
  return { denied: false, week, all };
}

/** One app, like a phone's "App info": what it is, what it keeps and may do, and actions. */
export function AppPage({
  nav,
  id,
  list,
  storage,
  back = 'Apps',
}: {
  nav: Nav;
  id: string;
  list: AppList;
  storage: Storage;
  back?: string;
}) {
  const { definition } = useMiniapp();
  const go = useOpenPlace();
  const manager = useAppManager();
  const permissions = usePermissionManager();
  const confirm = useConfirm();
  const info = usePermissionInfo();
  const { busy, run } = useRun();
  const [special, setSpecial] = useState<MiniappPermissionInfo | null>(null);
  const app = list.data?.find((a) => a.id === id);
  const kept = storage.data?.apps.find((a) => a.id === id);
  const time = useTimeUsed(id);
  const clearing = useClear(app);

  if (!app)
    return (
      <div className="pb-6">
        <PageHead title="Miniapp info" nav={nav} back={back} />
        <p className="text-sm text-ink-muted">
          {list.denied
            ? 'Seeing your apps wasn’t granted to Settings.'
            : list.data
              ? 'This app is gone.'
              : ''}
        </p>
      </div>
    );

  const live = app.status === 'published';
  const self = app.id === definition.id;
  // Settings may change other apps (kernel.apps), never a system app's place or itself.
  const canManage = !manager.denied && !self;
  const asked = Object.keys(app.about?.permissions ?? {}) as MiniappPermission[];
  const labelOf = (p: MiniappPermission) => info?.permissions.find((x) => x.id === p);
  const notGranted = asked.filter((p) => !app.granted.includes(p));
  const keptBytes = kept ? kept.dataBytes + kept.fileBytes : null;

  const setAnswer = async (p: MiniappPermission, on: boolean) => {
    // Special access warns first, and waits before it can be allowed.
    const pi = labelOf(p);
    if (on && pi?.special) return setSpecial(pi);
    if (!on && app.about?.required.includes(p)) {
      const ok = await confirm({
        title: `Turn off “${labelOf(p)?.label ?? p}”?`,
        message: `${app.name} can’t work without it, and will ask for it again when you open it.`,
        confirmLabel: 'Turn off',
      });
      if (!ok) return;
    }
    await run(
      () => permissions.setPermission(app.id, p, on),
      on ? 'Allowed' : 'Not allowed any more',
    );
  };
  const picked = app.documentScope.folders.length + app.documentScope.files.length;

  const setOnScreen = async (on: boolean) => {
    if (!on) {
      const ok = await confirm({
        title: `Remove ${app.name}?`,
        message: 'It leaves your screen. Its data and files stay until you delete them.',
        confirmLabel: 'Remove',
      });
      if (!ok) return;
    }
    await run(
      () => manager.setInstalled(app.id, on),
      on ? `${app.name} added to your screen` : `${app.name} removed`,
    );
  };

  return (
    <div className="pb-6">
      <PageHead title="Miniapp info" nav={nav} back={back} />
      <div className="mb-6 flex items-center gap-4">
        <AppIcon icon={app.icon} size={64} />
        <div className="min-w-0">
          <p className="truncate font-serif text-2xl text-ink">{app.name}</p>
          <p className="text-sm text-ink-muted">
            {[app.version ? `Version ${app.version}` : null, app.about?.author]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <p className="text-xs text-ink-faint">
            {app.system
              ? 'System app'
              : live
                ? app.installed
                  ? 'On your screen'
                  : 'Not on your screen'
                : 'Not in the Store'}
          </p>
        </div>
      </div>

      <div className="mb-7 grid grid-cols-3 gap-2">
        <Action
          glyph={Play}
          label="Open"
          disabled={!live || !app.installed || self}
          onClick={() => go(`app:${app.id}`)}
        />
        {app.installed ? (
          <Action
            glyph={Minus}
            label="Remove"
            disabled={!canManage || !live || app.system || busy}
            onClick={() => void setOnScreen(false)}
          />
        ) : (
          <Action
            glyph={Plus}
            label="Add"
            disabled={!canManage || !live || busy}
            onClick={() => void setOnScreen(true)}
          />
        )}
        <Action
          glyph={Eraser}
          label="Clear data"
          danger
          disabled={clearing.denied || self || clearing.busy || !keptBytes}
          onClick={() => void clearing.clear()}
        />
      </div>

      <div className="space-y-7">
        <Group>
          <Row
            label="Storage"
            detail="Saved data and files"
            value={keptBytes === null ? undefined : formatBytes(keptBytes)}
            onClick={() => nav.open({ kind: 'appData', id: app.id })}
          />
          {!time.denied && (
            <Row
              label="Time used"
              detail={time.all !== null ? `All time ${formatDuration(time.all)}` : undefined}
              value={time.week !== null ? `${formatDuration(time.week)} this week` : undefined}
            />
          )}
          {live && <Row label="Store page" onClick={() => go(`store:${app.id}`)} />}
        </Group>

        {app.about?.description && (
          <Group title="About">
            <li className="px-3 py-3 text-sm text-ink-muted">{app.about.description}</li>
          </Group>
        )}

        <Group
          title="Permissions"
          note={
            app.system
              ? 'A system app holds what review granted it.'
              : 'Granted in review. Beyond the normal tier, each one also needs your yes.'
          }
        >
          {app.granted.length ? (
            app.granted.map((p) => {
              const tier = labelOf(p)?.tier;
              const answerable =
                !!tier && tier !== 'normal' && !app.system && app.installed && !permissions.denied;
              const answer = app.consent[p];
              // Reading files you pick: what was picked, and a way to change it.
              const picker = p === 'documents.read' && answerable;
              return (
                <Row
                  key={p}
                  label={labelOf(p)?.label ?? p}
                  detail={
                    <>
                      {app.about?.permissions[p] ?? labelOf(p)?.description}
                      <span className="mt-1 block text-2xs uppercase tracking-wide text-ink-faint">
                        {tier ? info?.tiers[tier].label : ''}
                        {tier && ` · ${askLabel(app, p, tier)}`}
                      </span>
                    </>
                  }
                  value={
                    picker ? (
                      <button
                        type="button"
                        onClick={() => nav.open({ kind: 'pick', id: app.id })}
                        className="rounded border border-line-strong px-2.5 py-1 text-xs text-ink hover:bg-surface-2"
                      >
                        {answer === 'granted' ? `${picked} picked · Change` : 'Choose'}
                      </button>
                    ) : answerable ? (
                      <span className="flex flex-col items-end gap-1">
                        <Switch
                          on={answer === 'granted'}
                          label={`Allow ${labelOf(p)?.label ?? p}`}
                          disabled={!canManage || busy}
                          onChange={(on) => void setAnswer(p, on)}
                        />
                        {answer === undefined && (
                          <span className="text-2xs text-ink-faint">Not asked</span>
                        )}
                      </span>
                    ) : undefined
                  }
                />
              );
            })
          ) : (
            <Row label="None" detail="It runs with nothing beyond its own screen." />
          )}
        </Group>

        {notGranted.length > 0 && (
          <Group title="Asked for, not granted">
            {notGranted.map((p) => (
              <Row key={p} label={labelOf(p)?.label ?? p} detail={app.about?.permissions[p]} />
            ))}
          </Group>
        )}
      </div>
      {special && (
        <SpecialDialog
          app={app}
          info={special}
          onCancel={() => setSpecial(null)}
          onAllow={() => {
            const p = special.id;
            setSpecial(null);
            void run(() => permissions.setPermission(app.id, p, true), 'Allowed');
          }}
        />
      )}
    </div>
  );
}

/** When the owner is asked for a permission, in a few words. */
function askLabel(app: MiniappListItem, p: MiniappPermission, tier: string) {
  if (tier === 'normal' || app.system) return 'Comes with the app';
  if (app.about?.required.includes(p)) return 'Needed to work';
  if (app.about?.askWhenUsed.includes(p)) return 'Asked when used';
  return 'Asked at first launch';
}

/** A big button with a glyph over its label, as at the bottom of a phone's App info. */
function Action({
  glyph: Picture,
  label,
  onClick,
  disabled,
  danger,
}: {
  glyph: Glyph;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'flex flex-col items-center gap-1.5 rounded-md border border-line bg-surface px-2 py-3 text-xs',
        'hover:bg-surface-2/60 active:bg-surface-2 disabled:pointer-events-none disabled:opacity-40',
        danger ? 'text-bad' : 'text-ink',
      )}
    >
      <Picture className="h-5 w-5" strokeWidth={1.75} />
      {label}
    </button>
  );
}

const MAX_SHOWN = 200_000;

/** An app's storage: what it keeps, its saved data (read only), and deleting it all. */
export function AppDataPage({
  nav,
  id,
  list,
  storage,
}: {
  nav: Nav;
  id: string;
  list: AppList;
  storage: Storage;
}) {
  const { definition } = useMiniapp();
  const kernel = useKernel();
  const app = list.data?.find((a) => a.id === id);
  const kept = storage.data?.apps.find((a) => a.id === id);
  const limits = storage.data?.limits;
  const clearing = useClear(app);
  const [shown, setShown] = useState<
    | { state: 'loading' }
    | { state: 'error'; message: string }
    | { state: 'ok'; text: string; updatedAt: string | null }
    | null
  >(null);
  const self = id === definition.id;

  const show = async () => {
    setShown({ state: 'loading' });
    try {
      const r = await kernel.readAppData(id);
      const text = r.data === null || r.data === undefined ? '' : JSON.stringify(r.data, null, 2);
      setShown({ state: 'ok', text, updatedAt: r.updatedAt });
    } catch (err) {
      setShown({ state: 'error', message: errorText(err) });
    }
  };

  return (
    <div className="pb-6">
      <PageHead title="Storage and data" nav={nav} back={app?.name ?? 'Back'} />
      <div className="space-y-7">
        <Group
          note={
            kept?.files
              ? `Its files are in Documents › Miniapps › ${id}, managed by the app.`
              : undefined
          }
        >
          <Row
            label="Saved data"
            detail={limits ? `Up to ${formatBytes(limits.dataBytes)}` : undefined}
            value={kept ? formatBytes(kept.dataBytes) : '—'}
          />
          <Row
            label="Files"
            detail={
              limits ? `Up to ${formatBytes(limits.bytes)}, ${limits.files} files` : undefined
            }
            value={
              kept ? (
                <>
                  {kept.files} <span className="text-ink-faint">·</span>{' '}
                  {formatBytes(kept.fileBytes)}
                </>
              ) : (
                '—'
              )
            }
          />
          <Row label="Total" value={kept ? formatBytes(kept.dataBytes + kept.fileBytes) : '—'} />
        </Group>

        <section>
          <h3 className="section-label mb-2">Saved data</h3>
          {kernel.denied ? (
            <p className="text-sm text-ink-muted">Reading apps’ data wasn’t granted to Settings.</p>
          ) : !shown ? (
            <button
              type="button"
              onClick={() => void show()}
              disabled={!kept?.dataBytes}
              className="rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink hover:bg-surface-2/60 disabled:opacity-40"
            >
              {kept && !kept.dataBytes ? 'Nothing saved' : 'Show data'}
            </button>
          ) : shown.state === 'loading' ? (
            <p className="text-sm text-ink-muted">Loading…</p>
          ) : shown.state === 'error' ? (
            <p className="text-sm text-bad">{shown.message}</p>
          ) : (
            <DataView text={shown.text} updatedAt={shown.updatedAt} />
          )}
          <p className="mt-2 text-xs text-ink-faint">
            Read only: what the app saved, as it is stored. Nothing here changes it.
          </p>
        </section>

        {!clearing.denied && !self && (
          <Group>
            <Row
              label="Delete data and files"
              danger
              detail={kept && kept.dataBytes + kept.fileBytes === 0 ? 'Nothing kept' : undefined}
              onClick={
                clearing.busy || !kept || kept.dataBytes + kept.fileBytes === 0
                  ? undefined
                  : () => void clearing.clear()
              }
            />
          </Group>
        )}
      </div>
    </div>
  );
}

function DataView({ text, updatedAt }: { text: string; updatedAt: string | null }): ReactNode {
  if (!text) return <p className="text-sm text-ink-muted">Nothing saved.</p>;
  const cut = text.length > MAX_SHOWN;
  return (
    <div>
      {updatedAt && (
        <p className="mb-2 text-xs text-ink-faint">
          Last saved {new Date(updatedAt).toLocaleString()}
        </p>
      )}
      <pre className="max-h-[60vh] overflow-auto rounded-md border border-line bg-surface p-3 font-mono text-xs leading-relaxed text-ink-muted">
        {cut ? `${text.slice(0, MAX_SHOWN)}\n…` : text}
      </pre>
      {cut && (
        <p className="mt-1 text-xs text-ink-faint">
          Only the first {formatBytes(MAX_SHOWN)} shown.
        </p>
      )}
    </div>
  );
}
