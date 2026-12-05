import { HardDrive, Image, Info, LayoutGrid, ShieldCheck, ShoppingBag } from 'lucide-react';
import { formatBytes, useAccountProfile, useOpenPlace } from '@miniapp/sdk';
import { Group, Row, Tile, type AppList, type Nav, type Storage } from './nav';

const since = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

export function HomePage({ nav, list, storage }: { nav: Nav; list: AppList; storage: Storage }) {
  const profile = useAccountProfile();
  const go = useOpenPlace();
  const installed = (list.data ?? []).filter((a) => a.installed && a.status === 'published');
  const name = profile.data?.displayName ?? '';

  return (
    <div className="space-y-7 pb-6">
      {!profile.denied && (
        <div className="flex items-center gap-4 rounded-md border border-line bg-surface p-4">
          <span
            aria-hidden
            className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-accent-strong font-serif text-2xl text-accent-ink"
          >
            {name.trim().charAt(0).toUpperCase() || '·'}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-serif text-xl text-ink">
              {name || (profile.isLoading ? '…' : 'You')}
            </span>
            <span className="block text-xs text-ink-faint">
              {profile.data
                ? `Member since ${since.format(new Date(profile.data.memberSince))}`
                : ' '}
            </span>
          </span>
        </div>
      )}

      <Group title="Miniapps">
        <Row
          icon={<Tile glyph={LayoutGrid} color="#3f6fd1" />}
          label="Apps"
          value={list.data ? installed.length : undefined}
          onClick={() => nav.open({ kind: 'apps' })}
        />
        <Row
          icon={<Tile glyph={HardDrive} color="#2a8aa1" />}
          label="Storage"
          value={
            storage.data
              ? formatBytes(storage.data.total.dataBytes + storage.data.total.fileBytes)
              : undefined
          }
          onClick={() => nav.open({ kind: 'storage' })}
        />
        <Row
          icon={<Tile glyph={ShieldCheck} color="#5d8a63" />}
          label="Permissions"
          onClick={() => nav.open({ kind: 'permissions' })}
        />
      </Group>

      <Group title="Screen">
        <Row
          icon={<Tile glyph={Image} color="#6a62c9" />}
          label="Wallpaper"
          onClick={() => go('wallpaper')}
        />
        <Row
          icon={<Tile glyph={ShoppingBag} color="#c46a2f" />}
          label="Store"
          onClick={() => go('store')}
        />
      </Group>

      <Group>
        <Row
          icon={<Tile glyph={Info} color="#6b7385" />}
          label="About"
          onClick={() => nav.open({ kind: 'about' })}
        />
      </Group>
    </div>
  );
}
