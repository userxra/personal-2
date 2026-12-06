import { describe, expect, it, vi } from 'vitest';
import type * as Dns from 'node:dns';

// DNS answers with a private address for a public-looking name (as a rebinding attack would).
vi.mock('node:dns', async (load) => {
  const real = await load<typeof Dns>();
  return {
    ...real,
    lookup: (_host: string, _opts: unknown, cb: (e: null, a: object[]) => void) =>
      cb(null, [{ address: '127.0.0.1', family: 4 }]),
  };
});
const { webRequest } = await import('../src/lib/webRequest.js');

describe('webRequest', () => {
  it('never connects to an address that isn’t public, whatever the name', async () => {
    await expect(
      webRequest(new URL('https://api.example.com/x'), { method: 'GET', headers: {} }),
    ).rejects.toMatchObject({ code: 'NOT_PUBLIC' });
  });
});
