import { ChevronLeft, ChevronRight, Settings2, ShieldCheck } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import {
  Button,
  cn,
  SectionLabel,
  useAppManager,
  useBackToClose,
  useConfirm,
  useMiniapp,
  useMiniappList,
  useOpenPlace,
  usePermissionInfo,
  useToast,
  useView,
  type MiniappListItem,
  type MiniappPermission,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import { CATEGORY, groupsOf, hasUpdate, isLive } from './logic';

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'Something went wrong';

/** One change at a time, with a message when it is done or fails. */
function useRun() {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, work: () => Promise<void>, done: string) => {
    setBusy(key);
    try {
      await work();
      toast({ message: done });
    } catch (err) {
      toast({ message: errorText(err), tone: 'error' });
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

/**
 * The Store: every app approved in Review, in three groups (to get, on the screen, system apps),
 * each opening its page. Getting and removing go through `kernel.apps`; permissions are
 * Settings', so an app's page only shows them and links there.
 */
export default function StoreApp() {
  const { opened } = useMiniapp();
  const [page, setPage] = useState<string | null>(() =>
    opened?.startsWith('app:') ? opened.slice(4) : null,
  );
  // Opened straight on an app's page, the phone's Back leaves the Store from it.
  const [first] = useState(page);
  const list = useMiniappList();
  const motion = usePageMotion(page ? 1 : 0);

  if (list.denied)
    return (
      <p className="text-sm text-ink-muted">
        The Store needs the permission to see your miniapps, and it wasn’t granted.
      </p>
    );
  if (list.isLoading) return <div className="h-64" />;
  if (list.error || !list.data)
    return <p className="text-sm text-bad">Couldn’t load the Store. Try again in a moment.</p>;

  return (
    <div key={page ?? ''} className={motion}>
      {page ? (
        <AppPage
          id={page}
          apps={list.data}
          canReview={list.canReview}
          onBack={() => setPage(null)}
          stacked={page !== first}
        />
      ) : (
        <ListPage apps={list.data} canReview={list.canReview} onOpen={setPage} />
      )}
    </div>
  );
}

function ListPage({
  apps,
  canReview,
  onOpen,
}: {
  apps: MiniappListItem[];
  canReview: boolean;
  onOpen: (id: string) => void;
}) {
  const go = useOpenPlace();
  const { available, installed, system } = groupsOf(apps);
  const updates = apps.filter(hasUpdate).length;
  return (
    <div className="space-y-10 pb-6">
      {canReview && (
        <button
          type="button"
          onClick={() => go('review')}
          className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-2 text-left text-sm text-ink hover:bg-surface/70"
        >
          <ShieldCheck className="h-4 w-4 text-accent" aria-hidden />
          <span className="flex-1">
            Review
            {updates > 0 && (
              <span className="ml-2 text-ink-faint">
                {updates} {updates === 1 ? 'update' : 'updates'} waiting
              </span>
            )}
          </span>
          <ChevronRight className="h-4 w-4 text-ink-faint" aria-hidden />
        </button>
      )}
      {!available.length && !installed.length && !system.length && (
        <p className="text-sm text-ink-muted">There are no miniapps in the Store yet.</p>
      )}
      {available.length > 0 && <Group title="Available" apps={available} onOpen={onOpen} />}
      {installed.length > 0 && <Group title="On your screen" apps={installed} onOpen={onOpen} />}
      {system.length > 0 && (
        <Group
          title="System apps"
          note="Pre-installed with the site. They can’t be removed."
          apps={system}
          onOpen={onOpen}
        />
      )}
    </div>
  );
}

function Group({
  title,
  note,
  apps,
  onOpen,
}: {
  title: string;
  note?: string;
  apps: MiniappListItem[];
  onOpen: (id: string) => void;
}) {
  return (
    <section>
      <SectionLabel>{title}</SectionLabel>
      {note && <p className="-mt-1 text-xs text-ink-faint">{note}</p>}
      <ul className="divide-y divide-line/70">
        {apps.map((a) => (
          <Row key={a.id} app={a} onOpen={() => onOpen(a.id)} />
        ))}
      </ul>
    </section>
  );
}

function Row({ app, onOpen }: { app: MiniappListItem; onOpen: () => void }) {
  const go = useOpenPlace();
  const manager = useAppManager();
  const { busy, run } = useRun();
  return (
    <li className="flex items-center gap-3 py-3">
      <button
        type="button"
        onClick={onOpen}
        className="-mx-2 flex min-w-0 flex-1 items-center gap-4 rounded px-2 py-1 text-left hover:bg-surface/70 active:bg-surface"
      >
        <AppIcon icon={app.icon} size={48} />
        <span className="min-w-0 flex-1">
          <span className="block font-medium text-ink">{app.name}</span>
          <span className="line-clamp-2 text-sm text-ink-muted">{app.about?.description}</span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
      </button>
      {app.installed ? (
        <Button size="sm" onClick={() => go(`app:${app.id}`)}>
          Open
        </Button>
      ) : (
        <Button
          size="sm"
          variant="primary"
          busy={busy === 'get'}
          disabled={manager.denied}
          onClick={() =>
            void run(
              'get',
              () => manager.setInstalled(app.id, true),
              `${app.name} added to your screen`,
            )
          }
        >
          Get
        </Button>
      )}
    </li>
  );
}

/**
 * A page change within the app: the new page slides in from the side it comes from, starts at
 * its top, and the page returned to is where it was left.
 */
function usePageMotion(depth: number): string {
  const last = useRef(depth);
  const motion = useRef('');
  const scrolls = useRef<number[]>([]);
  if (depth !== last.current)
    motion.current = depth > last.current ? 'page-in-forward' : 'page-in-back';
  useLayoutEffect(() => {
    const from = last.current;
    if (depth === from) return;
    if (depth > from) {
      scrolls.current[from] = window.scrollY;
      window.scrollTo(0, 0);
    } else window.scrollTo(0, scrolls.current[depth] ?? 0);
    last.current = depth;
  }, [depth]);
  return motion.current;
}

/** One page on the stack: Back closes it. */
function BackStep({ onBack }: { onBack: () => void }) {
  useBackToClose(true, onBack);
  return null;
}

/** One app's page: get or open it, what it does, what it may do, its widget and its data. */
function AppPage({
  id,
  apps,
  canReview,
  onBack,
  stacked,
}: {
  id: string;
  apps: MiniappListItem[];
  canReview: boolean;
  onBack: () => void;
  stacked: boolean;
}) {
  useView('app');
  const go = useOpenPlace();
  const manager = useAppManager();
  const confirm = useConfirm();
  const info = usePermissionInfo();
  const { busy, run } = useRun();
  const app = apps.find((a) => a.id === id);
  const back = (
    <>
      {stacked && <BackStep onBack={onBack} />}
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 mb-4 inline-flex h-9 items-center gap-0.5 rounded px-2 text-sm text-accent hover:bg-surface/70"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
        Store
      </button>
    </>
  );
  if (!app?.about)
    return (
      <div>
        {back}
        <p className="text-sm text-ink-muted">There is no miniapp called “{id}”.</p>
      </div>
    );

  const about = app.about;
  const live = isLive(app);
  const update = hasUpdate(app);
  const asked = Object.keys(about.permissions) as MiniappPermission[];
  const infoOf = (p: MiniappPermission) => info?.permissions.find((x) => x.id === p);
  const widget = about.hasWidget && app.granted.includes('app.widget');

  const remove = async () => {
    const ok = await confirm({
      title: `Remove ${app.name}?`,
      message: 'It leaves your screen and forgets what you allowed. Its data stays.',
      confirmLabel: 'Remove',
    });
    if (ok) await run('remove', () => manager.setInstalled(app.id, false), `${app.name} removed`);
  };
  const clear = async () => {
    const ok = await confirm({
      title: `Delete ${app.name}’s data?`,
      message: 'Everything it saved, and any files it keeps, is deleted for good.',
      confirmLabel: 'Delete data',
      danger: true,
    });
    if (ok) await run('clear', () => manager.clearApp(app.id), 'Data deleted');
  };

  return (
    <div className="pb-6">
      {back}
      <div className="flex items-center gap-5">
        <AppIcon icon={app.icon} size={72} />
        <div className="min-w-0">
          <h2 className="font-serif text-2xl leading-tight text-ink">{app.name}</h2>
          <p className="mt-1 text-sm text-ink-faint">
            {app.system ? 'System app' : (CATEGORY[about.category] ?? about.category)}
            {widget && ' · Widget'}
            {live && app.installed && <span className="text-ok"> · On your screen</span>}
          </p>
          <p className="mt-0.5 text-xs text-ink-faint">
            Version {app.version ?? about.version} · By {about.author}
          </p>
        </div>
      </div>

      {!live && (
        <p className="mt-6 rounded-md border border-line bg-surface px-4 py-3 text-sm text-ink-muted">
          {app.status === 'rejected'
            ? 'This app wasn’t approved for the Store.'
            : app.status === 'unpublished'
              ? 'This app was taken out of the Store.'
              : 'This app is waiting for review and isn’t in the Store yet.'}
          {app.installed && ' It stays on your account, with its data, and comes back as it was.'}
        </p>
      )}
      {update && canReview && (
        <p className="mt-6 text-sm text-ink-muted">
          Version {about.version} is waiting for review.{' '}
          <button
            type="button"
            onClick={() => go(`review:${app.id}`)}
            className="text-accent hover:underline"
          >
            Review it
          </button>
        </p>
      )}

      {live && (
        <div className="mt-6 flex gap-2">
          {app.installed ? (
            <>
              <Button variant="primary" className="flex-1" onClick={() => go(`app:${app.id}`)}>
                Open
              </Button>
              {app.system ? (
                <p className="flex flex-1 items-center justify-center text-center text-xs text-ink-faint">
                  Pre-installed: system apps can’t be removed
                </p>
              ) : (
                <Button
                  className="flex-1"
                  busy={busy === 'remove'}
                  disabled={manager.denied}
                  onClick={() => void remove()}
                >
                  Remove
                </Button>
              )}
            </>
          ) : (
            <Button
              variant="primary"
              className="flex-1"
              busy={busy === 'get'}
              disabled={manager.denied}
              onClick={() =>
                void run(
                  'get',
                  () => manager.setInstalled(app.id, true),
                  `${app.name} added to your screen`,
                )
              }
            >
              Get
            </Button>
          )}
        </div>
      )}
      {live && app.installed && widget && (
        <label className="mt-4 flex cursor-pointer select-none items-center gap-3 text-sm text-ink-muted">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[rgb(var(--accent-strong))]"
            checked={app.onHome}
            disabled={manager.denied || busy === 'home'}
            onChange={(e) => {
              const on = e.target.checked;
              void run(
                'home',
                () => manager.setOnHome(app.id, on),
                on ? 'Widget added to Home' : 'Widget removed from Home',
              );
            }}
          />
          Show the widget on Home
        </label>
      )}

      <section className="mt-10">
        <SectionLabel>About this app</SectionLabel>
        <p className="text-[0.9375rem] leading-7 text-ink">{about.description}</p>
        {about.features.length > 0 && (
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm leading-6 text-ink-muted marker:text-ink-faint">
            {about.features.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <SectionLabel>What it may do</SectionLabel>
        {asked.length ? (
          <ul className="divide-y divide-line/70">
            {asked.map((p) => {
              const pi = infoOf(p);
              const granted = app.granted.includes(p);
              return (
                <li key={p} className="py-3">
                  <div className="flex items-baseline gap-3">
                    <span className={cn('flex-1 text-sm', granted ? 'text-ink' : 'text-ink-faint')}>
                      {pi?.label ?? p}
                    </span>
                    <span className="shrink-0 text-xs text-ink-faint">
                      {statusOf(app, p, pi?.tier, granted)}
                    </span>
                  </div>
                  {about.permissions[p] && (
                    <p className="mt-0.5 text-xs text-ink-muted">{about.permissions[p]}</p>
                  )}
                  {pi?.tier && (
                    <p
                      className={cn(
                        'mt-1 text-2xs uppercase tracking-wide',
                        pi.tier === 'kernel'
                          ? 'text-bad'
                          : pi.tier === 'system'
                            ? 'text-warn'
                            : 'text-ink-faint',
                      )}
                    >
                      {info?.tiers[pi.tier].label}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">Nothing beyond its own screen.</p>
        )}
        <button
          type="button"
          onClick={() => go(`info:${app.id}`)}
          className="mt-3 inline-flex items-center gap-2 text-sm text-accent hover:underline"
        >
          <Settings2 className="h-4 w-4" aria-hidden />
          Manage in Settings
        </button>
        <p className="mt-1 text-xs text-ink-faint">
          {app.system
            ? 'A system app comes with the site and holds what review granted it.'
            : 'Review decides what it may ask for; you turn each one on or off in Settings.'}
        </p>
      </section>

      {(app.hasData || about.dataUse) && (
        <section className="mt-10">
          <SectionLabel>Data</SectionLabel>
          {about.dataUse && <p className="text-sm text-ink-muted">{about.dataUse}</p>}
          {app.hasData && !app.system && (
            <>
              <p className="mt-2 text-sm text-ink-muted">
                Your data is saved to your account
                {app.installed
                  ? '.'
                  : ', and kept while the app is off your screen: getting it again brings it back.'}
              </p>
              <button
                type="button"
                disabled={manager.denied || busy === 'clear'}
                className="mt-2 text-sm text-bad hover:underline disabled:opacity-50"
                onClick={() => void clear()}
              >
                Delete data
              </button>
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** Where a permission stands for this app, in a few words. */
function statusOf(
  app: MiniappListItem,
  p: MiniappPermission,
  tier: string | undefined,
  granted: boolean,
): string {
  if (!granted) return 'Not granted in review';
  if (tier === 'normal' || app.system) return 'Comes with the app';
  if (!app.installed) return 'Asked once on your screen';
  if (p === 'documents.read' && app.consent[p] === 'granted') {
    const n = app.documentScope.folders.length + app.documentScope.files.length;
    return n ? `Allowed · ${n} picked` : 'Allowed · nothing picked';
  }
  const answer = app.consent[p];
  return answer === 'granted' ? 'Allowed' : answer === 'denied' ? 'Not allowed' : 'Not asked yet';
}
