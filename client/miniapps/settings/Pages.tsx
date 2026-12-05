import { HardDrive } from 'lucide-react';
import {
  formatBytes,
  useMiniapp,
  useOpenPlace,
  usePermissionInfo,
  type MiniappListItem,
  type MiniappPermissionTier,
} from '@miniapp/sdk';
import { AppIcon } from './AppIcon';
import { Group, PageHead, Row, Tile, type AppList, type Nav, type Storage } from './nav';

const TIERS: MiniappPermissionTier[] = ['normal', 'sensitive', 'system', 'kernel'];
const TIER_TONE: Record<MiniappPermissionTier, string> = {
  normal: 'text-ink-faint',
  sensitive: 'text-accent',
  system: 'text-warn',
  kernel: 'text-bad',
};

function Loading({ list }: { list: AppList }) {
  if (list.denied)
    return <p className="text-sm text-ink-muted">Seeing your apps wasn’t granted to Settings.</p>;
  if (list.error) return <p className="text-sm text-bad">Couldn’t load your apps.</p>;
  return <div className="h-40" />;
}

const statusNote = (a: MiniappListItem) =>
  a.status === 'published'
    ? a.system
      ? 'System app'
      : a.installed
        ? `Version ${a.version}`
        : 'Not on your screen'
    : a.status === null
      ? 'Waiting for review'
      : a.status === 'rejected'
        ? 'Not approved'
        : 'Taken out of the Store';

/** Every app in this build: on the screen, system apps, and the rest. */
export function AppsPage({ nav, list }: { nav: Nav; list: AppList }) {
  const apps = list.data;
  const groups: [string, MiniappListItem[]][] = apps
    ? [
        ['On your screen', apps.filter((a) => a.installed && !a.system)],
        ['System apps', apps.filter((a) => a.system)],
        ['Not on your screen', apps.filter((a) => !a.installed && !a.system)],
      ]
    : [];
  return (
    <div className="pb-6">
      <PageHead title="Apps" nav={nav} />
      {!apps ? (
        <Loading list={list} />
      ) : (
        <div className="space-y-7">
          {groups
            .filter(([, items]) => items.length)
            .map(([title, items]) => (
              <Group key={title} title={title}>
                {items.map((a) => (
                  <Row
                    key={a.id}
                    icon={<AppIcon icon={a.icon} size={28} />}
                    label={a.name}
                    detail={statusNote(a)}
                    onClick={() => nav.open({ kind: 'app', id: a.id })}
                  />
                ))}
              </Group>
            ))}
        </div>
      )}
    </div>
  );
}

/** What miniapps keep, at a glance; the Storage app has each app against its limits. */
export function StoragePage({ nav, list, storage }: { nav: Nav; list: AppList; storage: Storage }) {
  const go = useOpenPlace();
  const s = storage.data;
  const storageApp = list.data?.find((a) => a.id === 'storage' && a.installed);
  const names = new Map((list.data ?? []).map((a) => [a.id, a]));
  return (
    <div className="pb-6">
      <PageHead title="Storage" nav={nav} />
      {storage.denied ? (
        <p className="text-sm text-ink-muted">Reading storage use wasn’t granted to Settings.</p>
      ) : !s ? (
        storage.error ? (
          <p className="text-sm text-bad">Couldn’t load storage use.</p>
        ) : (
          <div className="h-40" />
        )
      ) : (
        <div className="space-y-7">
          <div>
            <p className="font-serif text-4xl tabular-nums text-ink">
              {formatBytes(s.total.dataBytes + s.total.fileBytes)}
            </p>
            <p className="mt-1 text-sm text-ink-muted">kept by miniapps</p>
          </div>
          <Group>
            <Row
              label="Files"
              detail={`${s.total.files} ${s.total.files === 1 ? 'file' : 'files'}, all apps together`}
              value={`${formatBytes(s.total.fileBytes)} of ${formatBytes(s.limits.allBytes)}`}
            />
            <Row label="Saved data" value={formatBytes(s.total.dataBytes)} />
          </Group>
          <Group title="Largest apps">
            {s.apps
              .filter((a) => a.dataBytes + a.fileBytes > 0)
              .slice(0, 5)
              .map((a) => (
                <Row
                  key={a.id}
                  icon={<AppIcon icon={names.get(a.id)?.icon ?? null} size={28} />}
                  label={a.id === 'wallpaper' ? 'Wallpaper' : (names.get(a.id)?.name ?? a.id)}
                  value={formatBytes(a.dataBytes + a.fileBytes)}
                  onClick={
                    a.id === 'wallpaper'
                      ? () => go('wallpaper')
                      : names.has(a.id)
                        ? () => nav.open({ kind: 'app', id: a.id })
                        : undefined
                  }
                />
              ))}
          </Group>
          {storageApp && (
            <Group>
              <Row
                icon={<Tile glyph={HardDrive} color="#2a8aa1" />}
                label="Open Storage"
                detail="Every app against its limits"
                onClick={() => go('app:storage')}
              />
            </Group>
          )}
        </div>
      )}
    </div>
  );
}

/** Each permission, by tier, with the apps holding it. Permissions are granted in Review. */
export function PermissionsPage({ nav, list }: { nav: Nav; list: AppList }) {
  const info = usePermissionInfo();
  const apps = (list.data ?? []).filter((a) => a.status === 'published');
  return (
    <div className="pb-6">
      <PageHead title="Permissions" nav={nav} />
      {!info || !list.data ? (
        <Loading list={list} />
      ) : (
        <div className="space-y-7">
          {TIERS.map((tier) => {
            const perms = info.permissions.filter((p) => p.tier === tier);
            return (
              <Group
                key={tier}
                title={info.tiers[tier].label}
                note={<span className={TIER_TONE[tier]}>{info.tiers[tier].description}</span>}
              >
                {perms.map((p) => {
                  // Holding it: granted in review and, above normal, allowed by you.
                  const holders = apps.filter(
                    (a) =>
                      a.granted.includes(p.id) &&
                      (p.tier === 'normal' || a.system || a.consent[p.id] === 'granted'),
                  );
                  return (
                    <li key={p.id} className="px-3 py-2.5">
                      <p className="text-sm text-ink">{p.label}</p>
                      <p className="mt-0.5 text-xs text-ink-muted">{p.description}</p>
                      <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
                        {holders.length
                          ? holders.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => nav.open({ kind: 'app', id: a.id })}
                                className="inline-flex items-center gap-1.5 rounded border border-line px-1.5 py-0.5 text-ink-muted hover:bg-surface-2"
                              >
                                <AppIcon icon={a.icon} size={16} />
                                {a.name}
                              </button>
                            ))
                          : 'No app holds it'}
                      </p>
                    </li>
                  );
                })}
              </Group>
            );
          })}
          <p className="text-xs text-ink-faint">
            An app holds a permission when review granted it and, beyond the normal tier, you
            allowed it (when you first opened it, or when it first needed it). Change your answers
            on each app’s page.
          </p>
        </div>
      )}
    </div>
  );
}

export function AboutPage({ nav, list }: { nav: Nav; list: AppList }) {
  const { definition } = useMiniapp();
  const apps = list.data ?? [];
  return (
    <div className="pb-6">
      <PageHead title="About" nav={nav} />
      <div className="space-y-7">
        <Group>
          <Row label="Settings" value={definition.version} />
          <Row label="Miniapps in this site" value={list.data ? apps.length : undefined} />
          <Row
            label="In the Store"
            value={list.data ? apps.filter((a) => a.status === 'published').length : undefined}
          />
          <Row
            label="On your screen"
            value={list.data ? apps.filter((a) => a.installed).length : undefined}
          />
        </Group>
        <p className="px-1 text-xs text-ink-faint">
          Miniapps are small apps built into this site. Each one runs only with what its review
          granted, keeps its data in your account, and keeps its files in Documents › Miniapps.
        </p>
      </div>
    </div>
  );
}
