import {
  File,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Folder,
  FolderCog,
  Settings2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { DocumentFile } from '../../../../shared/types';
import { cn } from '../../lib/cn';
import { fileKind, fileUrl } from './api';

const KIND_ICON: Record<string, LucideIcon> = {
  Image: FileImage,
  PDF: FileText,
  Text: FileText,
  Document: FileText,
  Slides: FileText,
  Audio: FileAudio,
  Video: FileVideo,
  Spreadsheet: FileSpreadsheet,
  Archive: FileArchive,
};

export const fileIcon = (doc: Pick<DocumentFile, 'mime' | 'name'>): LucideIcon =>
  KIND_ICON[fileKind(doc.mime, doc.name)] ?? File;

/**
 * The thumbnail when there is one, otherwise an icon for the kind of file. `managed` (a file an
 * entry or miniapp manages): outlined in the managed colour, with a small cog badge.
 */
export function FileThumb({
  doc,
  size = 'sm',
  managed,
}: {
  doc: DocumentFile;
  size?: 'sm' | 'lg';
  managed?: boolean;
}) {
  if (!managed) return <Thumb doc={doc} size={size} />;
  return (
    <span className={cn('relative block shrink-0', size === 'lg' && 'w-full')}>
      <Thumb doc={doc} size={size} className="ring-1 ring-inset ring-managed/70" />
      <span
        className={cn(
          'absolute flex items-center justify-center rounded-full bg-managed text-bg',
          size === 'sm' ? '-bottom-1 -right-1 h-4 w-4' : 'bottom-1.5 right-1.5 h-5 w-5',
        )}
        aria-hidden
      >
        <Settings2 className={size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3'} strokeWidth={2.5} />
      </span>
    </span>
  );
}

function Thumb({
  doc,
  size,
  className,
}: {
  doc: DocumentFile;
  size: 'sm' | 'lg';
  className?: string;
}) {
  const box = cn(size === 'sm' ? 'h-10 w-10' : 'aspect-[4/3] w-full', className);
  if (doc.hasThumb) {
    return (
      <img
        src={fileUrl(doc.id, { thumb: true })}
        alt=""
        loading="lazy"
        draggable={false}
        className={cn(box, 'shrink-0 rounded-sm bg-surface-2 object-cover')}
      />
    );
  }
  const Icon = fileIcon(doc);
  return (
    <div
      className={cn(
        box,
        'flex shrink-0 items-center justify-center rounded-sm bg-surface-2 text-ink-faint',
      )}
    >
      <Icon className={size === 'sm' ? 'h-4 w-4' : 'h-7 w-7'} strokeWidth={1.5} />
    </div>
  );
}

/** Folders get a filled, accent-tinted glyph so they never read as files. */
/** A folder; `managed` (kept for entries or miniapps) in its own colour, with a cog. */
export function FolderGlyph({ className, managed }: { className?: string; managed?: boolean }) {
  const Glyph = managed ? FolderCog : Folder;
  return (
    <Glyph
      className={cn(
        'h-5 w-5 shrink-0',
        managed ? 'fill-managed/20 text-managed' : 'fill-accent/25 text-accent',
        className,
      )}
      strokeWidth={1.5}
      aria-hidden
    />
  );
}
