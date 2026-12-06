import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CatalogRecord } from '../src/data/miniappCatalogRepo.js';
import type * as WebRequestModule from '../src/lib/webRequest.js';
import { loggedInAs, signedUpAgent } from './helpers.js';
import { stores } from './memory.js';
import { publishForTest } from './memory3.js';

// The network itself is never used in tests: the request is faked, the address check is real.
const sent = vi.hoisted(() => [] as { url: string; init: unknown }[]);
vi.mock('../src/lib/webRequest.js', async (load) => {
  const real = await load<typeof WebRequestModule>();
  return {
    ...real,
    webRequest: vi.fn(async (url: URL, init: unknown) => {
      sent.push({ url: url.toString(), init });
      if (url.pathname === '/slow') throw new real.WebRequestError('It took too long', 'TIMEOUT');
      return { status: 200, contentType: 'application/json', body: '{"price":1}' };
    }),
  };
});
const { isPublicAddress } = await import('../src/lib/webRequest.js');

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];
const HOST = 'pro-api.coinmarketcap.com';

/** A published app granted `app.internet` for these hosts. */
function publishOnline(appId: string, hosts: string[], granted = ['app.storage', 'app.internet']) {
  publishForTest(appId, granted as CatalogRecord['granted']);
  (stores.miniappCatalog.get(appId) as CatalogRecord).hosts = hosts;
}
const ask = (agent: Agent, appId: string, body: object) =>
  agent.post(`/api/miniapps/apps/${appId}/gateway/internet`).send(body);

beforeEach(() => {
  sent.length = 0;
});

describe('app.internet', () => {
  it('relays a request to an approved host, with the app’s headers', async () => {
    publishOnline('prices', [HOST]);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/prices').send({ enabled: true }).expect(200);
    const res = await ask(agent, 'prices', {
      url: `https://${HOST}/v2/simple/price?id=1,2`,
      headers: { 'X-CMC_PRO_API_KEY': 'k', Accept: 'application/json' },
    }).expect(200);
    expect(res.body).toEqual({ status: 200, contentType: 'application/json', body: '{"price":1}' });
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toBe(`https://${HOST}/v2/simple/price?id=1,2`);
    expect(sent[0]!.init).toMatchObject({
      method: 'GET',
      headers: { 'x-cmc_pro_api_key': 'k', accept: 'application/json' },
    });
  });

  it('refuses hosts that weren’t approved, plain http, other ports and credentials', async () => {
    publishOnline('prices', [HOST]);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/prices').send({ enabled: true }).expect(200);
    const other = await ask(agent, 'prices', { url: 'https://evil.example.com/x' }).expect(403);
    expect(other.body.error.code).toBe('MINIAPP_HOST');
    // A look-alike host is another host.
    await ask(agent, 'prices', { url: `https://${HOST}.evil.example.com/` }).expect(403);
    await ask(agent, 'prices', { url: `http://${HOST}/` }).expect(400);
    await ask(agent, 'prices', { url: `https://${HOST}:8443/` }).expect(400);
    await ask(agent, 'prices', { url: `https://user:pw@${HOST}/` }).expect(400);
    await ask(agent, 'prices', { url: 'not a url' }).expect(400);
    expect(sent).toHaveLength(0);
  });

  it('refuses headers that belong to the connection or the site', async () => {
    publishOnline('prices', [HOST]);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/prices').send({ enabled: true }).expect(200);
    for (const name of ['Cookie', 'Host', 'X-Forwarded-For', 'Origin'])
      await ask(agent, 'prices', { url: `https://${HOST}/`, headers: { [name]: 'x' } }).expect(400);
    await ask(agent, 'prices', { url: `https://${HOST}/`, headers: { 'X-A': 'a\r\nb' } }).expect(
      400,
    );
    expect(sent).toHaveLength(0);
  });

  it('needs the permission, the app on the screen, and is never a trial run or a kernel app', async () => {
    publishOnline('nonet', [HOST], ['app.storage']);
    publishOnline('prices', [HOST]);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/nonet').send({ enabled: true }).expect(200);
    const denied = await ask(agent, 'nonet', { url: `https://${HOST}/` }).expect(403);
    expect(denied.body.error.code).toBe('MINIAPP_PERMISSION');
    const notOn = await ask(agent, 'prices', { url: `https://${HOST}/` }).expect(403);
    expect(notOn.body.error.code).toBe('MINIAPP_NOT_INSTALLED');
    await ask(agent, 'launcher', { url: `https://${HOST}/` }).expect(403);

    const { agent: reviewer } = await loggedInAs('superadmin');
    const trial = await reviewer
      .post(`/api/miniapps/apps/prices/gateway/internet?preview=1`)
      .send({ url: `https://${HOST}/` })
      .expect(403);
    expect(trial.body.error.code).toBe('MINIAPP_PREVIEW');
    expect(sent).toHaveLength(0);
  });

  it('says what went wrong when the host can’t answer', async () => {
    publishOnline('prices', [HOST]);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/prices').send({ enabled: true }).expect(200);
    const res = await ask(agent, 'prices', { url: `https://${HOST}/slow` }).expect(502);
    expect(res.body.error).toMatchObject({
      code: 'MINIAPP_INTERNET',
      details: { reason: 'TIMEOUT' },
    });
  });
});

describe('reviewing app.internet', () => {
  const decision = (granted: string[], hosts?: string[]) => ({
    action: 'publish',
    manifest: {
      name: 'Prices',
      version: '1.0.0',
      description: '',
      category: 'tools',
      author: 'test',
      reasons: { 'app.internet': 'Prices', 'app.storage': 'Data' },
      fingerprint: null,
      ...(hosts && { hosts }),
    },
    requested: ['app.storage', 'app.internet'],
    granted,
    note: '',
  });

  it('approves the listed hosts with the permission, and only with it', async () => {
    const { agent } = await loggedInAs('superadmin');
    const res = await agent
      .post('/api/miniapps/review/prices')
      .send(decision(['app.storage', 'app.internet'], [HOST]))
      .expect(200);
    expect(res.body.review.hosts).toEqual([HOST]);
    const state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state.catalog.prices.hosts).toEqual([HOST]);

    const without = await agent
      .post('/api/miniapps/review/prices')
      .send(decision(['app.storage'], [HOST]))
      .expect(200);
    expect(without.body.review.hosts).toEqual([]);
    const after = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(after.catalog.prices.hosts).toBeUndefined();
  });

  it('refuses the permission without hosts, and hosts that aren’t public names', async () => {
    const { agent } = await loggedInAs('superadmin');
    await agent
      .post('/api/miniapps/review/prices')
      .send(decision(['app.storage', 'app.internet']))
      .expect(400);
    for (const bad of ['localhost', '127.0.0.1', 'example.com:443', 'Example.com', 'printer.local'])
      await agent
        .post('/api/miniapps/review/prices')
        .send(decision(['app.storage', 'app.internet'], [bad]))
        .expect(400);
  });
});

describe('isPublicAddress', () => {
  it('refuses private, local and reserved addresses', () => {
    for (const a of [
      '127.0.0.1',
      '10.1.2.3',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      '::',
      'fd00::1',
      'fe80::1',
      '::ffff:10.0.0.1',
      '::ffff:127.0.0.1',
      'not an ip',
    ])
      expect(isPublicAddress(a), a).toBe(false);
  });
  it('allows public ones', () => {
    for (const a of ['104.16.1.1', '8.8.8.8', '2606:4700::1111', '::ffff:8.8.8.8'])
      expect(isPublicAddress(a), a).toBe(true);
  });
});
