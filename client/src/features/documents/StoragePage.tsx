import { ChevronLeft, ChevronRight, FolderOpen } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { DocumentStorage, StorageFileType } from '../../../../shared/types';
import { Page } from '../../components/shell/PageHeader';
import { ErrorNote } from '../../components/ui/misc';
import { Skeleton, SkeletonBlock, SkeletonText, skeletonWidth } from '../../components/ui/Skeleton';
import { errorMessage } from '../../lib/apiFetch';
import { cn } from '../../lib/cn';
import { formatSize, useDocumentStorage, useFolders } from './api';
import { FileThumb, FolderGlyph } from './FileIcons';
import { buildTree, locationLabel, type FolderTree } from './folderTree';

const TYPE_LABEL: Record<StorageFileType, string> = {
  images: 'Pictures',
  videos: 'Videos',
  audio: 'Audio',
  pdf: 'PDFs',
  office: 'Office documents',
  text: 'Text',
  archives: 'Archives',
  other: 'Other',
};

const share = (part: number, whole: number) =>
  whole > 0 ? Math.min(100, Math.max(part > 0 ? 1 : 0, (part / whole) * 100)) : 0;
const files = (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`;

/**
 * Where the owner's own files take space, against their allowance, so they can see what to clear:
 * by type, folder by folder (`?in=<folder id>` walks down, so Back walks up), and the largest
 * files. Managed folders (entries, miniapps) have their own room and are shown apart.
 */
export default function StoragePage() {
  const storage = useDocumentStorage();
  const folders = useFolders();
  const navigate = useNavigate();
  const tree = useMemo(() => buildTree(folders.data ?? []), [folders.data]);
  const s = storage.data;

  return (
    <Page width="narrow">
      <div className="pt-safe flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center lg:mt-4">
        <button
          type="button"
          onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/documents'))}
          className="-ml-2 flex h-10 items-center gap-1 rounded pl-1 pr-2 text-sm text-ink-muted hover:bg-surface-2 hover:text-ink active:bg-surface-2/60 sm:h-8"
        >
          <ChevronLeft className="h-5 w-5 sm:h-4 sm:w-4" /> Documents
        </button>
      </div>
      <h1 className="page-title">Storage</h1>

      {storage.isError ? (
        <div className="mt-4">
          <ErrorNote onRetry={() => void storage.refetch()}>
            {errorMessage(storage.error)}
          </ErrorNote>
        </div>
      ) : !s || folders.isLoading ? (
        <Skeleton className="mt-6 space-y-4">
          <SkeletonBlock className="h-10 w-40" />
          <SkeletonBlock className="h-2 w-full" />
          {[0, 1, 2, 3, 4].map((i) => (
            <SkeletonText key={i} width={skeletonWidth(i)} className="text-sm" />
          ))}
        </Skeleton>
      ) : (
        <div className="mt-6 space-y-10">
          <Overview s={s} />
          {s.types.length > 0 && <Types s={s} />}
          <Folders s={s} tree={tree} />
          {s.largest.length > 0 && <Largest s={s} tree={tree} />}
          <Apart s={s} />
          <p className="text-2xs text-ink-faint">
            The Private Vault isn’t counted here: it is encrypted in your browser and kept apart.
          </p>
        </div>
      )}
    </Page>
  );
}

function Meter({ used, quota, className }: { used: number; quota: number; className?: string }) {
  const pct = share(used, quota);
  return (
    <div
      className={cn('h-2 overflow-hidden rounded-full bg-surface-2', className)}
      role="meter"
      aria-valuemin={0}
      aria-valuemax={quota}
      aria-valuenow={used}
      aria-label={`${formatSize(used)} of ${formatSize(quota)}`}
    >
      <div
        className={cn(
          'h-full rounded-full',
          used >= quota ? 'bg-bad' : pct > 90 ? 'bg-warn' : 'bg-accent-strong',
        )}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

function Overview({ s }: { s: DocumentStorage }) {
  const { bytes, quota } = s.documents;
  const left = Math.max(0, quota - bytes);
  return (
    <section>
      <p className="font-serif text-[2.5rem] leading-none tabular-nums text-ink">
        {formatSize(bytes)}
      </p>
      <p className="mt-2 text-sm text-ink-muted">
        of {formatSize(quota)} for your files · {files(s.documents.files)}
      </p>
      <Meter used={bytes} quota={quota} className="mt-4" />
      <p className={cn('mt-2 text-xs', bytes >= quota ? 'text-bad' : 'text-ink-faint')}>
        {bytes >= quota
          ? 'Full: new uploads wait until you delete something.'
          : `${formatSize(left)} left.`}{' '}
        Entry attachments and miniapps’ files have their own room and aren’t counted here.
      </p>
    </section>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="section-label mb-2">{title}</h2>
      {children}
    </section>
  );
}

/** A row with a share bar under its name. */
function Row({
  icon,
  label,
  detail,
  bytes,
  of,
  onClick,
  to,
}: {
  icon?: ReactNode;
  label: ReactNode;
  detail?: string;
  bytes: number;
  of: number;
  onClick?: () => void;
  to?: string;
}) {
  const body = (
    <>
      {icon}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-ink">{label}</span>
        {detail && <span className="block truncate text-xs text-ink-faint">{detail}</span>}
        <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-surface-2">
          <span
            className="block h-full rounded-full bg-accent/70"
            style={{ width: `${share(bytes, of)}%` }}
          />
        </span>
      </span>
      <span className="w-16 shrink-0 text-right text-sm tabular-nums text-ink-muted">
        {formatSize(bytes)}
      </span>
      {(onClick || to) && <ChevronRight className="h-4 w-4 shrink-0 text-ink-faint" aria-hidden />}
    </>
  );
  const cls =
    '-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-2.5 text-left hover:bg-surface-2/60 active:bg-surface-2';
  return (
    <li>
      {to ? (
        <Link to={to} className={cls}>
          {body}
        </Link>
      ) : onClick ? (
        <button type="button" onClick={onClick} className={cls}>
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-2.5">{body}</div>
      )}
    </li>
  );
}

function Types({ s }: { s: DocumentStorage }) {
  const list = [...s.types].sort((a, b) => b.bytes - a.bytes);
  return (
    <Section title="By type">
      <ul className="divide-y divide-line/70">
        {list.map((t) => (
          <Row
            key={t.type}
            label={TYPE_LABEL[t.type]}
            detail={files(t.files)}
            bytes={t.bytes}
            of={s.documents.bytes}
          />
        ))}
      </ul>
    </Section>
  );
}

/** Folder by folder, largest first; a folder opens its own subfolders here. */
function Folders({ s, tree }: { s: DocumentStorage; tree: FolderTree }) {
  const [params, setParams] = useSearchParams();
  const at = params.get('in');
  const here = at ? tree.byId.get(at) : undefined;
  const parentId = here ? here.id : null;
  const total = here ? (s.folders[here.id]?.bytes ?? 0) : s.documents.bytes;
  const kids = tree
    .children(parentId)
    .filter((f) => !f.reservedFor && s.folders[f.id])
    .sort((a, b) => s.folders[b.id]!.bytes - s.folders[a.id]!.bytes);
  const inKids = kids.reduce((n, f) => n + s.folders[f.id]!.bytes, 0);
  const inKidsFiles = kids.reduce((n, f) => n + s.folders[f.id]!.files, 0);
  const direct = here
    ? {
        bytes: total - inKids,
        files: (s.folders[here.id]?.files ?? 0) - inKidsFiles,
      }
    : s.topLevel;
  const open = (id: string | null) =>
    setParams((p) => {
      const next = new URLSearchParams(p);
      if (id) next.set('in', id);
      else next.delete('in');
      return next;
    });
  const docsLink = `/documents${here ? `?folder=${here.id}` : ''}`;

  return (
    <Section title="Folders">
      {here && (
        <nav className="mb-2 flex flex-wrap items-center gap-1 text-sm" aria-label="Folder">
          <button type="button" onClick={() => open(null)} className="text-accent hover:underline">
            My files
          </button>
          {tree.path(here.id).map((f) => (
            <span key={f.id} className="flex items-center gap-1">
              <ChevronRight className="h-3.5 w-3.5 text-ink-faint" aria-hidden />
              {f.id === here.id ? (
                <span className="text-ink">{f.name}</span>
              ) : (
                <button
                  type="button"
                  onClick={() => open(f.id)}
                  className="text-accent hover:underline"
                >
                  {f.name}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}
      {!kids.length && !direct.files ? (
        <p className="py-2 text-sm text-ink-muted">Nothing stored here.</p>
      ) : (
        <ul className="divide-y divide-line/70">
          {kids.map((f) => (
            <Row
              key={f.id}
              icon={<FolderGlyph className="h-6 w-6" />}
              label={f.name}
              detail={files(s.folders[f.id]!.files)}
              bytes={s.folders[f.id]!.bytes}
              of={total}
              onClick={() => open(f.id)}
            />
          ))}
          {direct.files > 0 && (
            <Row
              label={here ? 'Files directly in this folder' : 'Files not in a folder'}
              detail={files(direct.files)}
              bytes={direct.bytes}
              of={total}
              to={docsLink}
            />
          )}
        </ul>
      )}
      <Link
        to={docsLink}
        className="mt-2 inline-flex items-center gap-1.5 text-sm text-accent hover:underline"
      >
        <FolderOpen className="h-4 w-4" aria-hidden />
        Open {here ? `“${here.name}”` : 'My files'} in Documents
      </Link>
    </Section>
  );
}

function Largest({ s, tree }: { s: DocumentStorage; tree: FolderTree }) {
  return (
    <Section title="Largest files">
      <ul className="divide-y divide-line/70">
        {s.largest.map((d) => (
          <Row
            key={d.id}
            icon={<FileThumb doc={d} />}
            label={d.name}
            detail={locationLabel(tree, d.folderId)}
            bytes={d.size}
            of={s.largest[0]!.size}
            to={`/documents?${d.folderId ? `folder=${d.folderId}&` : ''}doc=${d.id}`}
          />
        ))}
      </ul>
      <p className="mt-2 text-xs text-ink-faint">
        Open a file to see it, download it or delete it.
      </p>
    </Section>
  );
}

function Apart({ s }: { s: DocumentStorage }) {
  return (
    <Section title="Kept apart">
      <ul className="space-y-4">
        <li>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink">Entry attachments</span>
            <span className="tabular-nums text-ink-muted">
              {formatSize(s.entries.bytes)}{' '}
              <span className="text-ink-faint">of {formatSize(s.entries.quota)}</span>
            </span>
          </div>
          <Meter used={s.entries.bytes} quota={s.entries.quota} className="mt-1.5 h-1.5" />
          <p className="mt-1 text-xs text-ink-faint">
            {files(s.entries.files)}, managed from each entry.
          </p>
        </li>
        <li>
          <div className="flex items-baseline justify-between text-sm">
            <span className="text-ink">Miniapps’ files</span>
            <span className="tabular-nums text-ink-muted">
              {formatSize(s.miniapps.bytes)}{' '}
              <span className="text-ink-faint">of {formatSize(s.miniapps.quota)}</span>
            </span>
          </div>
          <Meter used={s.miniapps.bytes} quota={s.miniapps.quota} className="mt-1.5 h-1.5" />
          <p className="mt-1 text-xs text-ink-faint">
            {files(s.miniapps.files)}, managed by each app.{' '}
            <Link to="/miniapps" className="text-accent hover:underline">
              Miniapps
            </Link>
          </p>
        </li>
      </ul>
    </Section>
  );
}
