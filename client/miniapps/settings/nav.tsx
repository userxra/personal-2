import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  cn,
  type Glyph,
  type MiniappListItem,
  type MiniappPermission,
  type Reach,
  type StorageInfo,
} from '@miniapp/sdk';

/** The pages of Settings. */
export type Page =
  | { kind: 'apps' }
  | { kind: 'app'; id: string }
  | { kind: 'appData'; id: string }
  | { kind: 'storage' }
  | { kind: 'permissions' }
  | { kind: 'about' }
  /** An app's request (`ask:<id>:<p1>+<p2>`). */
  | { kind: 'ask'; id: string; perms: MiniappPermission[] }
  /** Choosing what an app may read (`pick:<id>`). */
  | { kind: 'pick'; id: string };

export interface Nav {
  open: (p: Page) => void;
  back: () => void;
}

export type AppList = Reach<MiniappListItem[]>;
export type Storage = Reach<StorageInfo>;

/** A page's top: a way back and its title. */
export function PageHead({
  title,
  nav,
  back = 'Settings',
}: {
  title: string;
  nav: Nav;
  back?: string;
}) {
  return (
    <div className="mb-6">
      <button
        type="button"
        onClick={nav.back}
        className="-ml-2 inline-flex h-9 items-center gap-0.5 rounded px-2 text-sm text-accent hover:bg-surface/70"
      >
        <ChevronLeft className="h-4 w-4" aria-hidden />
        {back}
      </button>
      <h2 className="mt-1 font-serif text-2xl text-ink">{title}</h2>
    </div>
  );
}

/** A rounded group of rows, as in a phone's settings. */
export function Group({
  title,
  children,
  note,
}: {
  title?: string;
  children: ReactNode;
  note?: ReactNode;
}) {
  return (
    <section>
      {title && <h3 className="section-label mb-2">{title}</h3>}
      <ul className="divide-y divide-line/70 overflow-hidden rounded-md border border-line bg-surface">
        {children}
      </ul>
      {note && <p className="mt-2 px-1 text-xs text-ink-faint">{note}</p>}
    </section>
  );
}

/** One row: a small coloured icon, a label, a value on the right and, when it opens, an arrow. */
export function Row({
  icon,
  label,
  detail,
  value,
  onClick,
  danger,
}: {
  icon?: ReactNode;
  label: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-sm', danger ? 'text-bad' : 'text-ink')}>
          {label}
        </span>
        {detail && <span className="block truncate text-xs text-ink-faint">{detail}</span>}
      </span>
      {value !== undefined && (
        <span className="shrink-0 text-sm tabular-nums text-ink-muted">{value}</span>
      )}
      {onClick && !danger && (
        <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />
      )}
    </>
  );
  return (
    <li>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          className="flex min-h-[3rem] w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-2/60 active:bg-surface-2"
        >
          {body}
        </button>
      ) : (
        <div className="flex min-h-[3rem] items-center gap-3 px-3 py-2">{body}</div>
      )}
    </li>
  );
}

/** A row's icon: a glyph on a small coloured square. */
export function Tile({ glyph: Picture, color }: { glyph: Glyph; color: string }) {
  return (
    <span
      aria-hidden
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] text-white"
      style={{ background: color }}
    >
      <Picture className="h-4 w-4" strokeWidth={2.25} />
    </span>
  );
}
