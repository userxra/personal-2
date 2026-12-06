import { describe, expect, it } from 'vitest';
import { KERNEL_APPS } from '../src/permissions.js';
import { answerForTest, app, loggedInAs, signedUpAgent } from './helpers.js';
import request from 'supertest';
import { stores } from './memory.js';
import { publishForTest } from './memory3.js';
import type { FolderRecord } from '../src/data/folderRepo.js';

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];

const get = (agent: Agent, id: string) =>
  agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(200);

describe('kernel apps', () => {
  it('hold every permission without review, install or consent', async () => {
    expect(KERNEL_APPS).toEqual(['launcher', 'system-ui', 'permission-controller']);
    publishForTest('teeth', ['app.storage']);
    const { agent } = await signedUpAgent();
    await get(agent, 'teeth');
    // Not in the catalog, not on the screen, never asked: still allowed, as the framework.
    await agent.get('/api/miniapps/apps/launcher/gateway/apps').expect(200);
    await agent.get('/api/miniapps/apps/launcher/gateway/profile').expect(200);
    await agent.get('/api/miniapps/apps/launcher/gateway/storage').expect(200);
    await agent.get('/api/miniapps/apps/system-ui/gateway/wallpaper').expect(200);
    await agent.get('/api/miniapps/apps/launcher/gateway/documents').expect(200);
    await agent
      .put('/api/miniapps/apps/launcher/data')
      .send({ data: { x: 1 } })
      .expect(200);
    // It manages miniapps.
    await agent
      .put('/api/miniapps/apps/launcher/gateway/apps/teeth')
      .send({ onHome: false })
      .expect(200);
    // Nothing lists it as a miniapp.
    const state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state.catalog.launcher).toBeUndefined();
    expect(state.apps.launcher).toBeUndefined();
  });

  it('are never reviewed, got, asked or managed like a miniapp', async () => {
    const { agent } = await loggedInAs('superadmin', 0);
    const manifest = {
      name: 'Launcher',
      version: '1.0.0',
      description: '',
      category: 'tools',
      author: 'x',
      reasons: {},
      fingerprint: null,
    };
    for (const id of KERNEL_APPS) {
      await agent
        .post(`/api/miniapps/review/${id}`)
        .send({ action: 'publish', manifest, requested: [], granted: [] })
        .expect(400);
      await agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(400);
      await answerForTest(agent, id, { 'system.apps': true }).expect(403);
      await agent.get(`/api/miniapps/apps/${id}/gateway/apps?preview=1`).expect(400);
    }
    // A miniapp with kernel tools still can't reach into a kernel app.
    publishForTest('admin', ['kernel.apps', 'kernel.appData']);
    await get(agent, 'admin');
    await answerForTest(agent, 'admin', { 'kernel.apps': true, 'kernel.appData': true }).expect(
      200,
    );
    await agent.get('/api/miniapps/apps/admin/gateway/data/launcher').expect(403);
    await agent.delete('/api/miniapps/apps/admin/gateway/apps/launcher/data').expect(403);
    // Review is not an app at all.
    await agent.get('/api/miniapps/apps/review/gateway/apps').expect(400);
  });
});

describe('managed folders in Documents', () => {
  it('renames the old "Miniapps" folder to AppData and lists managed folders last', async () => {
    const { agent, user } = await signedUpAgent();
    const now = new Date().toISOString();
    const folder = (id: string, name: string, reservedFor: string | null = null) => ({
      id,
      name,
      parentId: null,
      createdAt: now,
      updatedAt: now,
      reservedFor,
    });
    const mine = new Map<string, FolderRecord>([
      ['a', folder('a', 'Zebra')],
      ['m', folder('miniapps-root', 'Miniapps (2)', 'miniapps')],
      ['b', folder('b', 'Miniapps')],
      ['c', folder('c', 'Apple')],
    ]);
    stores.folders.set(user.id, new Map([...mine.values()].map((f) => [f.id, f])));

    const items = (await agent.get('/api/documents/folders').expect(200)).body.items;
    expect(items.map((f: { name: string }) => f.name)).toEqual([
      'Apple',
      'Miniapps',
      'Zebra',
      'AppData',
    ]);
    expect(stores.folders.get(user.id)!.get('miniapps-root')!.name).toBe('AppData');
  });
});

describe('sandboxed frames', () => {
  it('refuse requests from an opaque origin, signed in or not', async () => {
    publishForTest('teeth', ['app.storage']);
    const { agent } = await signedUpAgent();
    await get(agent, 'teeth');
    // What the site's own page sends works...
    await agent.get('/api/miniapps/apps/teeth/data').expect(200);
    // ...and the same request from a sandboxed frame (Origin: null) never reaches a route.
    const res = await agent.get('/api/miniapps/apps/teeth/data').set('Origin', 'null').expect(403);
    expect(res.body.error.code).toBe('OPAQUE_ORIGIN');
    await request(app).post('/api/auth/login').set('Origin', 'null').send({}).expect(403);
  });
});
