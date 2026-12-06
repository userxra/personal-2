import { useEffect, useState } from 'react';
import type { ImgHTMLAttributes } from 'react';
import { call } from './frame/bridge';

/**
 * Pictures and files the app may read (its own files, picked Documents, wallpaper pictures).
 * Their sources (`urlOf` in the hooks) aren't web addresses: the frame reaches nothing by
 * itself. The site reads the bytes for the app, after checking it may, and the frame shows them
 * from a local `blob:` address.
 */
const cache = new Map<string, Promise<string>>();

function blobUrlOf(src: string): Promise<string> {
  let p = cache.get(src);
  if (!p) {
    p = call<{ bytes: ArrayBuffer; type: string }>('blob', { path: src }).then(({ bytes, type }) =>
      URL.createObjectURL(new Blob([bytes], { type })),
    );
    // A failure is not kept: the next try asks again.
    p.catch(() => cache.delete(src));
    cache.set(src, p);
  }
  return p;
}

/** A `blob:` address for a source (null while loading or when it can't be read). */
export function useBlobUrl(src: string | null | undefined): string | null {
  const [url, setUrl] = useState<{ src: string; url: string } | null>(null);
  useEffect(() => {
    if (!src) return;
    let live = true;
    blobUrlOf(src).then(
      (u) => live && setUrl({ src, url: u }),
      () => live && setUrl(null),
    );
    return () => {
      live = false;
    };
  }, [src]);
  return src && url?.src === src ? url.url : null;
}

/** An `<img>` for a source from `urlOf` (empty until its bytes arrive). */
export function AppImage({
  src,
  alt = '',
  ...rest
}: Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src: string | null | undefined }) {
  const url = useBlobUrl(src);
  if (!url) return <span aria-hidden className={rest.className} style={rest.style} />;
  return <img src={url} alt={alt} {...rest} />;
}

/** Downloads a file from a source (`urlOf(id, { download: true })`): the site saves it. */
export function downloadFile(src: string): Promise<void> {
  return call('download', { path: src });
}
