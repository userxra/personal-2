import { lookup as dnsLookup } from 'node:dns';
import type { LookupAddress, LookupOptions } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP } from 'node:net';

/**
 * One HTTPS request to the public internet, for a miniapp's `app.internet` (the gateway checks
 * which app and which host first). Built on `node:https` so that every address the host name
 * resolves to is checked when connecting: nothing private, local or reserved is ever reached,
 * whatever the DNS says (no rebinding past the check). No redirects are followed, no cookies or
 * credentials of the site are sent, and the answer is limited in time and size.
 */

/** Addresses never reached: private, loopback, link-local, shared, reserved, multicast. */
const BLOCKED = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const)
  BLOCKED.addSubnet(net, prefix, 'ipv4');
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['100::', 64],
  ['2001:db8::', 32],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  BLOCKED.addSubnet(net, prefix, 'ipv6');

/** Whether an address is on the public internet (not one of `BLOCKED`). */
export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (!family) return false;
  if (family === 6) {
    // An IPv4 address written as IPv6 (::ffff:10.0.0.1) is judged as the IPv4 one.
    const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
    if (mapped) return isPublicAddress(mapped);
    if (/^::ffff:/i.test(address)) return false;
    return !BLOCKED.check(address, 'ipv6');
  }
  return !BLOCKED.check(address, 'ipv4');
}

type LookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | LookupAddress[],
  family?: number,
) => void;

/** `dns.lookup`, refusing a host any of whose addresses isn't public. */
function safeLookup(hostname: string, options: LookupOptions, callback: LookupCallback) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '');
    const list = addresses as LookupAddress[];
    if (!list.length || !list.every((a) => isPublicAddress(a.address))) {
      const refused = new Error(
        `${hostname} isn’t on the public internet`,
      ) as NodeJS.ErrnoException;
      refused.code = 'ENOTPUBLIC';
      return callback(refused, '');
    }
    if (options.all) return callback(null, list);
    callback(null, list[0]!.address, list[0]!.family);
  });
}

export const WEB_LIMITS = {
  /** The whole exchange, connecting included. */
  timeoutMs: 10_000,
  /** The answer's body. */
  maxBytes: 1024 * 1024,
} as const;

export interface WebAnswer {
  status: number;
  contentType: string;
  body: string;
}

export class WebRequestError extends Error {
  constructor(
    message: string,
    public readonly code: 'TIMEOUT' | 'TOO_LARGE' | 'NOT_PUBLIC' | 'NETWORK',
  ) {
    super(message);
    this.name = 'WebRequestError';
  }
}

export function webRequest(
  url: URL,
  init: { method: string; headers: Record<string, string>; body?: string },
): Promise<WebAnswer> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (e: WebRequestError) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      req.destroy();
      reject(e);
    };
    const req = request(
      url,
      {
        method: init.method,
        headers: {
          ...init.headers,
          'user-agent': 'Notebook-miniapp/1.0',
          'accept-encoding': 'identity',
          ...(init.body !== undefined && { 'content-length': Buffer.byteLength(init.body) }),
        },
        lookup: safeLookup as never,
        // No connection pooling: each request is checked and closed on its own.
        agent: false,
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on('data', (c: Buffer) => {
          size += c.length;
          if (size > WEB_LIMITS.maxBytes)
            fail(new WebRequestError('The answer is larger than 1 MB', 'TOO_LARGE'));
          else chunks.push(c);
        });
        res.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimeout(deadline);
          resolve({
            status: res.statusCode ?? 0,
            contentType: String(res.headers['content-type'] ?? '').slice(0, 200),
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
        res.on('error', () => fail(new WebRequestError('The answer broke off', 'NETWORK')));
      },
    );
    const deadline = setTimeout(
      () => fail(new WebRequestError('It took longer than 10 seconds', 'TIMEOUT')),
      WEB_LIMITS.timeoutMs,
    );
    req.on('error', (e: NodeJS.ErrnoException) =>
      fail(
        e.code === 'ENOTPUBLIC'
          ? new WebRequestError(e.message, 'NOT_PUBLIC')
          : new WebRequestError('It couldn’t be reached', 'NETWORK'),
      ),
    );
    if (init.body !== undefined) req.write(init.body);
    req.end();
  });
}
