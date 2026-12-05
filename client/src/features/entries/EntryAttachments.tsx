import {
  ChevronLeft,
  ChevronRight,
  Download,
  FolderOpen,
  Paperclip,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import type { DocumentFile, EntryKind } from '../../../../shared/types';
import { Loading } from '../../components/ui/misc';
import { useConfirm } from '../../context/ConfirmContext';
import { useToast } from '../../context/ToastContext';
import { errorMessage } from '../../lib/apiFetch';
import { useBackToClose } from '../../lib/backClose';
import { useHoldWork } from '../../lib/busy';
import { cn } from '../../lib/cn';
import { fileKind, fileUrl, formatSize } from '../documents/api';
import { FileThumb } from '../documents/FileIcons';
import {
  uploadAttachment,
  useAttachments,
  useDeleteAttachment,
  useRefreshAfterAttach,
} from './attachmentsApi';

/** The server's limit for one file (it says so again if a file is bigger). */
const FILE_LIMIT = 25 * 1024 * 1024;

const isPicture = (f: DocumentFile) => f.mime.startsWith('image/') && f.previewable;

export interface AttachmentsHandle {
  /** Opens the system's file chooser. */
  pick: () => void;
  /** Uploads these files into the entry (creating it first if it isn't saved yet). */
  add: (files: File[]) => Promise<DocumentFile[]>;
}

interface Pending {
  key: string;
  name: string;
  picture: boolean;
}

/**
 * Files uploaded into this entry: pictures as a grid, other files as rows, and a viewer inside
 * the entry for any of them (pictures as large as the screen allows). They are stored in
 * Documents, in the entry's own folder (Entries / Journal / <entry id>), so they can be found and
 * managed there too. Not the same thing as "Linked": linking points at a file that lives
 * anywhere; attaching puts the file in the entry.
 */
export const EntryAttachments = forwardRef<
  AttachmentsHandle,
  {
    kind: EntryKind;
    id: string | null;
    /** Saves a new entry first, so files have somewhere to go. */
    ensureId: () => Promise<string | null>;
    locked?: boolean;
    /** Files are being dragged over the editor (it takes the drop and calls `add`). */
    highlight?: boolean;
    className?: string;
  }
>(function EntryAttachments({ kind, id, ensureId, locked, highlight, className }, ref) {
  const attachments = useAttachments(kind, id);
  const del = useDeleteAttachment(kind, id);
  const refresh = useRefreshAfterAttach();
  const toast = useToast();
  const confirm = useConfirm();
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  // While files are uploading, pull to refresh can't reload the page under them.
  useHoldWork(pending.length > 0);

  const items = attachments.data?.items ?? [];
  const pictures = items.filter(isPicture);
  const others = items.filter((f) => !isPicture(f));
  // The viewer steps through pictures first, then the other files, as shown.
  const ordered = [...pictures, ...others];

  const add = async (files: File[]): Promise<DocumentFile[]> => {
    if (!files.length) return [];
    const tooBig = files.filter((f) => f.size > FILE_LIMIT);
    if (tooBig.length)
      toast({
        message: `${tooBig.map((f) => f.name).join(', ')} ${tooBig.length === 1 ? 'is' : 'are'} over 25 MB`,
        tone: 'error',
      });
    const ok = files.filter((f) => f.size <= FILE_LIMIT);
    if (!ok.length) return [];
    const entryId = id ?? (await ensureId());
    if (!entryId) {
      toast({ message: 'Write something first, so the entry exists.', tone: 'error' });
      return [];
    }
    const queued = ok.map((f, i) => ({
      file: f,
      key: `${Date.now()}-${i}-${f.name}`,
      name: f.name,
      picture: f.type.startsWith('image/'),
    }));
    setPending((p) => [...p, ...queued]);
    const done: DocumentFile[] = [];
    // One at a time: the server checks the entry's limits against what is already there.
    for (const q of queued) {
      try {
        done.push(await uploadAttachment(kind, entryId, q.file));
      } catch (err) {
        toast({ message: `${q.name}: ${errorMessage(err)}`, tone: 'error' });
      } finally {
        setPending((p) => p.filter((x) => x.key !== q.key));
        refresh();
      }
    }
    return done;
  };

  useImperativeHandle(ref, () => ({ pick: () => input.current?.click(), add }));

  const remove = async (f: DocumentFile) => {
    const ok = await confirm({
      title: `Delete ${f.name}?`,
      message: 'It is deleted from this entry and from Documents, for good.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return false;
    del.mutate(f.id, {
      onSuccess: () => toast({ message: 'Deleted' }),
      onError: (err) => toast({ message: errorMessage(err), tone: 'error' }),
    });
    return true;
  };

  const folder = attachments.data?.folder;
  const hasAny = items.length > 0 || pending.length > 0;
  const pendingPictures = pending.filter((p) => p.picture);
  const pendingFiles = pending.filter((p) => !p.picture);

  return (
    <section
      aria-labelledby="attached-heading"
      className={cn(
        '-mx-2 rounded px-2 transition-colors',
        highlight && 'bg-accent/[0.07] ring-1 ring-inset ring-accent/40',
        className,
      )}
    >
      <div className="mb-1 flex items-center gap-3">
        <h2 id="attached-heading" className="section-label flex-1">
          Attached
        </h2>
        {folder && (
          <Link
            to={`/documents?folder=${folder.id}`}
            aria-label="Open its folder in Documents"
            title="Open its folder in Documents"
            className="-my-1 inline-flex h-9 items-center gap-1 rounded px-2 text-[0.8125rem] text-ink-muted hover:bg-surface-2 hover:text-ink active:bg-surface-2/60 sm:h-7"
          >
            <FolderOpen className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden />
            <span className="hidden sm:inline">In Documents</span>
          </Link>
        )}
        <button
          type="button"
          onClick={() => input.current?.click()}
          className="-my-1 inline-flex h-9 items-center gap-1 rounded px-2 text-[0.8125rem] text-ink-muted hover:bg-surface-2 active:bg-surface-2/60 hover:text-ink sm:h-7"
        >
          <Plus className="h-3.5 w-3.5" /> Attach
        </button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            void add(files);
          }}
        />
      </div>

      {!hasAny && (attachments.isSuccess || !id) && (
        <p className="py-1.5 text-sm text-ink-faint">
          No files yet. Attach pictures or files, or drop them here; they are kept in Documents
          under Entries.
        </p>
      )}
      {locked && hasAny && (
        <p className="pb-2 text-2xs text-ink-faint">
          Attached files are stored like any file in Documents: they are not encrypted.
        </p>
      )}

      {(pictures.length > 0 || pendingPictures.length > 0) && (
        <ul className="mt-2 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
          {pictures.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => setViewing(f.id)}
                aria-label={`View ${f.name}`}
                className="block aspect-square w-full overflow-hidden rounded-sm bg-surface-2 hover:opacity-90 active:opacity-80"
              >
                <img
                  src={fileUrl(f.id, { thumb: f.hasThumb })}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className="h-full w-full object-cover"
                />
              </button>
            </li>
          ))}
          {pendingPictures.map((p) => (
            <li
              key={p.key}
              className="flex aspect-square items-center justify-center rounded-sm bg-surface-2 text-2xs text-ink-faint"
            >
              Uploading…
            </li>
          ))}
        </ul>
      )}

      {(others.length > 0 || pendingFiles.length > 0) && (
        <ul className="mt-2">
          {others.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => setViewing(f.id)}
                className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded px-2 py-2 text-left hover:bg-surface/70 active:bg-surface"
              >
                <FileThumb doc={f} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-ink">{f.name}</span>
                  <span className="block truncate text-2xs text-ink-faint">
                    {fileKind(f.mime, f.name)} · {formatSize(f.size)}
                  </span>
                </span>
              </button>
            </li>
          ))}
          {pendingFiles.map((p) => (
            <li key={p.key} className="flex items-center gap-3 py-2">
              <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-2 text-ink-faint">
                <Paperclip className="h-4 w-4" />
              </span>
              <span className="min-w-0 flex-1 truncate text-sm text-ink-muted">{p.name}</span>
              <span className="text-2xs text-ink-faint">Uploading…</span>
            </li>
          ))}
        </ul>
      )}

      {viewing && (
        <AttachmentViewer
          files={ordered}
          id={viewing}
          onId={setViewing}
          onClose={() => setViewing(null)}
          onDelete={async (f) => {
            const i = ordered.findIndex((x) => x.id === f.id);
            if (!(await remove(f))) return;
            const next = ordered[i + 1] ?? ordered[i - 1];
            setViewing(next && next.id !== f.id ? next.id : null);
          }}
        />
      )}
    </section>
  );
});

/**
 * One attachment at a time over the entry: pictures as large as the screen allows, video and
 * audio playable, PDFs and text shown, anything else offered for download. ←/→ (or a swipe)
 * steps through the entry's files; Esc closes.
 */
function AttachmentViewer({
  files,
  id,
  onId,
  onClose,
  onDelete,
}: {
  files: DocumentFile[];
  id: string;
  onId: (id: string) => void;
  onClose: () => void;
  onDelete: (f: DocumentFile) => void;
}) {
  const navigate = useNavigate();
  const closeRef = useRef<HTMLButtonElement>(null);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const index = files.findIndex((f) => f.id === id);
  const file = files[index];
  const go = (step: -1 | 1) => {
    const next = files[index + step];
    if (next) onId(next.id);
  };
  const goRef = useRef(go);
  goRef.current = go;
  const closeFn = useRef(onClose);
  closeFn.current = onClose;
  useHoldWork(true);
  // Back closes the viewer, not the entry under it.
  useBackToClose(true, () => closeFn.current());

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement | null)?.closest?.('video, audio')) return;
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        closeFn.current();
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        e.preventDefault();
        goRef.current(1);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        e.preventDefault();
        goRef.current(-1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = '';
      before?.focus?.({ preventScroll: true });
    };
  }, []);

  // The neighbours' pictures load in the background, so stepping is instant.
  useEffect(() => {
    for (const n of [files[index - 1], files[index + 1]])
      if (n && isPicture(n)) new Image().src = fileUrl(n.id);
  }, [files, index]);

  useEffect(() => {
    if (!file) onClose();
  }, [file, onClose]);
  if (!file) return null;

  const bar =
    'flex h-10 w-10 items-center justify-center rounded text-white/80 hover:bg-white/10 hover:text-white active:bg-white/15 sm:h-9 sm:w-9';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={file.name}
      className="fixed inset-0 z-50 flex flex-col bg-[rgb(8_11_16)] pb-safe pt-safe text-white"
    >
      <div className="flex h-14 shrink-0 items-center gap-1 px-2 sm:px-4">
        <button ref={closeRef} type="button" aria-label="Close" onClick={onClose} className={bar}>
          <X className="h-5 w-5" />
        </button>
        <div className="ml-1 min-w-0 flex-1">
          <p className="truncate text-sm text-white">{file.name}</p>
          <p className="truncate text-2xs text-white/55">
            {files.length > 1 && `${index + 1} of ${files.length} · `}
            {fileKind(file.mime, file.name)} · {formatSize(file.size)}
          </p>
        </div>
        <button
          type="button"
          aria-label="Open in Documents"
          title="Open in Documents"
          onClick={() => navigate(`/documents?doc=${file.id}`)}
          className={bar}
        >
          <FolderOpen className="h-4 w-4" />
        </button>
        <a
          href={fileUrl(file.id, { download: true })}
          aria-label="Download"
          title="Download"
          className={bar}
        >
          <Download className="h-4 w-4" />
        </a>
        <button
          type="button"
          aria-label="Delete"
          title="Delete"
          onClick={() => onDelete(file)}
          className={bar}
        >
          <Trash2 className="h-4 w-4" />
        </button>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center"
        onTouchStart={(e) => {
          const t = e.touches[0];
          touch.current = t ? { x: t.clientX, y: t.clientY } : null;
        }}
        onTouchEnd={(e) => {
          const start = touch.current;
          const t = e.changedTouches[0];
          touch.current = null;
          if (!start || !t) return;
          const dx = t.clientX - start.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - start.y) * 1.5)
            go(dx < 0 ? 1 : -1);
        }}
        onClick={(e) => {
          // A tap on the dark area around a picture closes it.
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <Content key={file.id} file={file} />
        {index > 0 && (
          <button
            type="button"
            aria-label="Previous"
            onClick={() => go(-1)}
            className="absolute left-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white/85 hover:bg-black/60 sm:flex"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}
        {index < files.length - 1 && (
          <button
            type="button"
            aria-label="Next"
            onClick={() => go(1)}
            className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-black/40 text-white/85 hover:bg-black/60 sm:flex"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
}

function Content({ file }: { file: DocumentFile }) {
  const url = fileUrl(file.id);
  const [loaded, setLoaded] = useState(false);
  if (isPicture(file))
    return (
      <>
        {!loaded && <Loading className="absolute text-white/60" />}
        <img
          src={url}
          alt={file.name}
          onLoad={() => setLoaded(true)}
          draggable={false}
          className="max-h-full max-w-full select-none object-contain"
        />
      </>
    );
  if (file.previewable && file.mime.startsWith('video/'))
    return (
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        className="max-h-full max-w-full bg-black"
      >
        <track kind="captions" />
      </video>
    );
  if (file.previewable && file.mime.startsWith('audio/'))
    return (
      <div className="w-full max-w-md px-6">
        <audio src={url} controls preload="metadata" className="w-full" />
      </div>
    );
  if (file.mime === 'application/pdf' || file.mime === 'text/plain')
    return (
      <iframe src={url} title={file.name} className="h-full w-full max-w-4xl border-0 bg-white" />
    );
  return (
    <div className="flex flex-col items-center gap-3 px-6 text-center text-sm text-white/70">
      <p>This kind of file can&apos;t be shown here.</p>
      <a
        href={fileUrl(file.id, { download: true })}
        className="inline-flex h-10 items-center gap-2 rounded border border-white/25 px-4 text-white hover:bg-white/10"
      >
        <Download className="h-4 w-4" /> Download
      </a>
    </div>
  );
}
