import { useState } from 'react';
import {
  Button,
  formatBytes,
  useAppManager,
  useConfirm,
  useMiniapp,
  useOpenPlace,
  usePermissionInfo,
  useToast,
  type MiniappPermission,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import { Group, PageHead, Row, type AppList, type Nav, type Storage } from './nav';

const errorText = (err: unknown) =>
  err instanceof Error && err.message ? err.message : 'Something went wrong';

/** One app: what it is, what it may do, what it keeps, and what can be done with it. */
export function AppPage({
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
  const go = useOpenPlace();
  const manager = useAppManager();
  const confirm = useConfirm();
  const toast = useToast();
  const info = usePermissionInfo();
  const [busy, setBusy] = useState(false);
  const app = list.data?.find((a) => a.id === id);
  const kept = storage.data?.apps.find((a) => a.id === id);

  if (!app)
    return (
      <div className="pb-6">
        <PageHead title="App" nav={nav} back="Apps" />
        <p className="text-sm text-ink-muted">{list.data ? 'This app is gone.' : ''}</p>
      </div>
    );

  const live = app.status === 'published';
  const self = app.id === definition.id;
  // Settings may change other apps (kernel.apps), never system apps' place or itself.
  const canManage = !manager.denied && !self;
  const asked = Object.keys(app.about?.permissions ?? {}) as MiniappPermission[];
  const labelOf = (p: MiniappPermission) => info?.permissions.find((x) => x.id === p);
  const notGranted = asked.filter((p) => !app.granted.includes(p));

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

  const clear = async () => {
    const ok = await confirm({
      title: `Delete ${app.name}’s data and files?`,
      message: 'Everything it saved, and every file it keeps in Documents, is deleted for good.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (ok) await run(() => manager.clearApp(app.id), 'Data and files deleted');
  };

  return (
    <div className="pb-6">
      <PageHead title={app.name} nav={nav} back="Apps" />
      <div className="-mt-3 mb-7 flex items-center gap-4">
        <AppIcon icon={app.icon} size={56} />
        <div className="min-w-0 text-sm">
          <p className="text-ink-muted">
            {app.system
              ? 'System app'
              : live
                ? app.installed
                  ? 'On your screen'
                  : 'Not on your screen'
                : 'Not in the Store'}
          </p>
          <p className="text-xs text-ink-faint">
            {[app.version ? `Version ${app.version}` : null, app.about?.author]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </div>

      <div className="space-y-7">
        {app.about?.description && (
          <p className="text-sm text-ink-muted">{app.about.description}</p>
        )}

        <div className="flex flex-wrap gap-2">
          {live && app.installed && !self && (
            <Button variant="primary" onClick={() => go(`app:${app.id}`)}>
              Open
            </Button>
          )}
          {live && <Button onClick={() => go(`store:${app.id}`)}>Store page</Button>}
          {canManage && live && !app.system && (
            <Button busy={busy} onClick={() => void setOnScreen(!app.installed)}>
              {app.installed ? 'Remove from screen' : 'Add to screen'}
            </Button>
          )}
        </div>

        <Group title="Storage">
          <Row label="Saved data" value={kept ? formatBytes(kept.dataBytes) : '—'} />
          <Row
            label="Files"
            detail={kept?.files ? 'In Documents › Miniapps' : undefined}
            value={kept ? `${kept.files} · ${formatBytes(kept.fileBytes)}` : '—'}
          />
          {canManage && (
            <Row
              label="Delete data and files"
              danger
              onClick={
                busy || !kept || kept.dataBytes + kept.fileBytes === 0
                  ? undefined
                  : () => void clear()
              }
              detail={kept && kept.dataBytes + kept.fileBytes === 0 ? 'Nothing kept' : undefined}
            />
          )}
        </Group>

        <Group title="Permissions" note="Granted when the app was reviewed. Only these work.">
          {app.granted.length ? (
            app.granted.map((p) => (
              <Row
                key={p}
                label={labelOf(p)?.label ?? p}
                detail={app.about?.permissions[p] ?? labelOf(p)?.description}
                value={
                  <span className="text-2xs uppercase tracking-wide text-ink-faint">
                    {labelOf(p) ? info?.tiers[labelOf(p)!.tier].label : ''}
                  </span>
                }
              />
            ))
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
    </div>
  );
}
