import { call, setErrorMaker } from './bridge';

/**
 * The toolkit's requests to the site's API, through the bridge: the frame has no network of its
 * own. The site sends a request only to this app's own routes (`/miniapps/apps/<id>/data` and
 * `.../gateway/...`) and the permission catalog, signed in as the owner, and refuses the rest.
 */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

setErrorMaker((e) => new ApiError(e.status, e.code, e.message, e.details));

export interface FetchOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  /** Sent as JSON. */
  body?: unknown;
  /** A file to upload instead of a body (sent as the form field `file`). */
  file?: File;
}

/** An API path relative to `/api`, like the site's own `apiFetch`. */
export function apiFetch<T = void>(path: string, opts: FetchOptions = {}): Promise<T> {
  const [route = '', query = ''] = path.split('?');
  return call<T>('fetch', {
    path: route,
    query,
    method: opts.method ?? 'GET',
    body: opts.body,
    file: opts.file,
  });
}

/** A sentence for the owner, for any thrown value. */
export function errorMessage(err: unknown, fallback = 'Something went wrong. Try again.'): string {
  if (err instanceof ApiError) return err.message;
  return fallback;
}
