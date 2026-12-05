import type { Response } from 'express';
import { pipeline } from 'node:stream/promises';
import type { StoredFile } from '../data/storage.js';

/** `bytes=start-` or `bytes=start-end`; anything else (suffix, multi-range) gets the whole file. */
export function parseRange(
  header: string | undefined,
): { start: number; end?: number } | undefined {
  const m = header?.match(/^bytes=(\d+)-(\d*)$/);
  if (!m) return undefined;
  const start = Number(m[1]);
  const end = m[2] ? Number(m[2]) : undefined;
  return end === undefined || end >= start ? { start, end } : undefined;
}

/**
 * Streams a stored Documents file. Only safe types are shown inline; everything else (HTML, SVG,
 * scripts…) is always a download so it can't run on this origin. Byte ranges are honoured so
 * audio and video can seek. A stored file never changes (an upload always gets a new id), so the
 * browser may keep it for good.
 */
export async function sendStoredFile(
  res: Response,
  f: StoredFile & { mime: string; name: string; inline: boolean },
  download: boolean,
) {
  const attach = download || !f.inline;
  res.set({
    'Content-Type': f.mime,
    'Content-Disposition': `${attach ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
    'Cache-Control': 'private, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Accept-Ranges': 'bytes',
    ...(f.mime === 'text/plain' && { 'Content-Security-Policy': 'sandbox' }),
  });
  if (f.range) {
    res.status(206).set({
      'Content-Range': `bytes ${f.range.start}-${f.range.end}/${f.size}`,
      'Content-Length': String(f.range.end - f.range.start + 1),
    });
  }
  await pipeline(f.stream, res);
}
