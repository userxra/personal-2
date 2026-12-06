import { afterEach, describe, expect, it } from 'vitest';
import { LIMITS } from '../src/services/miniappFileService.js';
import { answerForTest, loggedInAs, signedUpAgent, systemAppForTest } from './helpers.js';
import { publishForTest } from './memory3.js';

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];

const put = (agent: Agent, appId: string, name = 'a.txt', text = 'hello') =>
  agent
    .post(`/api/miniapps/apps/${appId}/gateway/files`)
    .attach('file', Buffer.from(text), { filename: name, contentType: 'text/plain' });

/** Gets an app and, as its first-launch sheet would, allows what it was granted. */
async function install(agent: Agent, id: string) {
  const { state } = (
    await agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(200)
  ).body;
  const asked = (state.catalog[id].granted as string[]).filter((p) => state.tiers[p] !== 'normal');
  if (asked.length && !state.catalog[id].system)
    await answerForTest(agent, id, Object.fromEntries(asked.map((p) => [p, true]))).expect(200);
}

const saved = { ...LIMITS };
afterEach(() => Object.assign(LIMITS, saved));

describe('miniapp files (app.files)', () => {
  it('keeps an app’s files in its own managed folder, out of every other app’s reach', async () => {
    publishForTest('album', ['app.files']);
    publishForTest('other', ['app.files']);
    publishForTest('plain', ['app.storage']);
    const { agent } = await signedUpAgent();
    for (const id of ['album', 'other', 'plain']) await install(agent, id);

    const denied = await put(agent, 'plain').expect(403);
    expect(denied.body.error.code).toBe('MINIAPP_PERMISSION');
    await agent.get('/api/miniapps/apps/plain/gateway/files').expect(403);
    await agent.post('/api/miniapps/apps/review/gateway/files').expect(400);

    const file = (await put(agent, 'album', 'note.txt').expect(201)).body.file;
    const folders = (await agent.get('/api/documents/folders').expect(200)).body.items;
    expect(folders.find((f: { id: string }) => f.id === file.folderId)).toMatchObject({
      name: 'album',
      reservedFor: 'miniapps:album',
    });
    const list = (await agent.get('/api/miniapps/apps/album/gateway/files').expect(200)).body;
    expect(list).toMatchObject({ used: { files: 1, bytes: 5 }, allUsed: 5, limits: LIMITS });
    expect(list.items.map((d: { id: string }) => d.id)).toEqual([file.id]);
    const content = await agent.get(`/api/miniapps/apps/album/gateway/files/${file.id}/file`);
    expect(content.status).toBe(200);
    expect(content.text).toBe('hello');

    // Another app, or any other file, is unreachable.
    await agent.get(`/api/miniapps/apps/other/gateway/files/${file.id}/file`).expect(404);
    await agent.delete(`/api/miniapps/apps/other/gateway/files/${file.id}`).expect(404);
    const loose = (
      await agent
        .post('/api/documents')
        .attach('file', Buffer.from('x'), { filename: 'mine.txt', contentType: 'text/plain' })
        .expect(201)
    ).body.document;
    await agent.get(`/api/miniapps/apps/album/gateway/files/${loose.id}/file`).expect(404);
    await agent.delete(`/api/miniapps/apps/album/gateway/files/${loose.id}`).expect(404);

    // Documents can't change it; the app can.
    await agent.delete(`/api/documents/${file.id}`).expect(409);
    await agent.delete(`/api/miniapps/apps/album/gateway/files/${file.id}`).expect(204);
    await agent.get(`/api/documents/${file.id}`).expect(404);

    // Off the screen: no files.
    await agent.put('/api/miniapps/apps/album').send({ enabled: false }).expect(200);
    await agent.get('/api/miniapps/apps/album/gateway/files').expect(403);
  });

  it('limits each app and all apps together', async () => {
    publishForTest('one', ['app.files']);
    publishForTest('two', ['app.files']);
    const { agent } = await signedUpAgent();
    await install(agent, 'one');
    await install(agent, 'two');
    Object.assign(LIMITS, { files: 2, bytes: 12, allBytes: 20, fileBytes: 8 });

    await put(agent, 'one', 'big.txt', 'x'.repeat(9)).expect(409);
    await put(agent, 'one', 'a.txt', 'x'.repeat(6)).expect(201);
    const tooMuch = await put(agent, 'one', 'b.txt', 'x'.repeat(7)).expect(409);
    expect(tooMuch.body.error.code).toBe('MINIAPP_FILE_LIMIT');
    await put(agent, 'one', 'b.txt', 'x'.repeat(6)).expect(201);
    await put(agent, 'one', 'c.txt', 'x').expect(409);
    await put(agent, 'two', 'a.txt', 'x'.repeat(8)).expect(201);
    // 12 + 8 = 20 bytes used by all apps: nothing more fits.
    await put(agent, 'two', 'b.txt', 'x').expect(409);
  });

  it('lets a reviewer’s trial read but never write, and the Store’s delete clears files', async () => {
    publishForTest('album', ['app.files', 'app.storage']);
    const owner = await loggedInAs('superadmin');
    await put(owner.agent, 'newapp').expect(403);
    await owner.agent.get('/api/miniapps/apps/newapp/gateway/files?preview=1').expect(200);
    await owner.agent
      .post('/api/miniapps/apps/newapp/gateway/files?preview=1')
      .attach('file', Buffer.from('x'), { filename: 'a.txt', contentType: 'text/plain' })
      .expect(403);

    await install(owner.agent, 'album');
    const file = (await put(owner.agent, 'album').expect(201)).body.file;
    await owner.agent.delete('/api/miniapps/apps/album/data').expect(204);
    await owner.agent.get(`/api/documents/${file.id}`).expect(404);
  });
});

describe('storage info (system.storage)', () => {
  it('reports only what miniapps keep, by app, never contents or anything outside', async () => {
    publishForTest('disk', ['system.storage']);
    publishForTest('album', ['app.files', 'app.storage']);
    const { agent } = await signedUpAgent();
    await install(agent, 'album');
    await agent.get('/api/miniapps/apps/disk/gateway/storage').expect(403);
    await install(agent, 'disk');

    await put(agent, 'album', 'a.txt', 'x'.repeat(10)).expect(201);
    await agent
      .put('/api/miniapps/apps/album/data')
      .send({ data: { a: 1 } })
      .expect(200);
    await agent
      .post('/api/documents')
      .attach('file', Buffer.from('x'.repeat(3)), { filename: 'm.txt', contentType: 'text/plain' })
      .expect(201);
    const entry = (await agent.post('/api/notes').send({ title: 'N', body: 'x' }).expect(201)).body
      .entry;
    await agent
      .post(`/api/notes/${entry.id}/attachments`)
      .attach('file', Buffer.from('x'.repeat(5)), { filename: 'n.txt', contentType: 'text/plain' })
      .expect(201);

    const info = (await agent.get('/api/miniapps/apps/disk/gateway/storage').expect(200)).body;
    // Documents' own file and the entry attachment stay out of it.
    expect(info.total).toEqual({ dataBytes: 7, fileBytes: 10, files: 1 });
    expect(Object.keys(info).sort()).toEqual(['apps', 'limits', 'total']);
    expect(info.apps).toContainEqual({ id: 'album', dataBytes: 7, fileBytes: 10, files: 1 });
    expect(info.limits).toMatchObject({
      wallpapers: 15,
      allBytes: LIMITS.allBytes,
      dataBytes: 300_000,
    });
    expect(JSON.stringify(info)).not.toContain('m.txt');
    expect(JSON.stringify(info)).not.toContain('a.txt');
  });
});

describe('system apps and kernel.apps', () => {
  it('pre-installs a published system app and keeps it on the screen', async () => {
    const owner = await loggedInAs('superadmin');
    const { agent } = await signedUpAgent();
    await owner.agent
      .post('/api/miniapps/review/settings')
      .send({
        action: 'publish',
        manifest: {
          name: 'Settings',
          version: '1.0.0',
          description: '',
          category: 'tools',
          author: 'x',
          reasons: {},
          fingerprint: null,
          system: true,
        },
        requested: ['system.apps'],
        granted: ['system.apps'],
        note: '',
      })
      .expect(200);
    const state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state.catalog.settings).toMatchObject({ status: 'published', system: true });
    expect(state.apps.settings).toMatchObject({ enabled: true });
    // Works without being got from the Store, and can't be removed.
    await agent.get('/api/miniapps/apps/settings/gateway/apps').expect(200);
    const removed = await agent
      .put('/api/miniapps/apps/settings')
      .send({ enabled: false })
      .expect(409);
    expect(removed.body.error.code).toBe('MINIAPP_SYSTEM');
  });

  it('lets a kernel app add, remove and clear other apps', async () => {
    // Kernel permissions are system apps' only.
    systemAppForTest('admin', ['kernel.apps']);
    publishForTest('album', ['app.files', 'app.storage', 'app.widget']);
    publishForTest('weak', ['system.apps']);
    const { agent } = await signedUpAgent();
    await install(agent, 'admin');
    await install(agent, 'weak');
    await agent
      .put('/api/miniapps/apps/weak/gateway/apps/album')
      .send({ enabled: true })
      .expect(403);

    const on = await agent
      .put('/api/miniapps/apps/admin/gateway/apps/album')
      .send({ enabled: true })
      .expect(200);
    expect(on.body.state.apps.album).toMatchObject({ enabled: true });
    // Its widget on Home, from the Store app.
    const home = await agent
      .put('/api/miniapps/apps/admin/gateway/apps/album')
      .send({ onHome: true })
      .expect(200);
    expect(home.body.state.apps.album).toMatchObject({ onHome: true });
    await agent.put('/api/miniapps/apps/admin/gateway/apps/album').send({}).expect(400);
    await answerForTest(agent, 'album', { 'app.files': true }).expect(200);
    const file = (await put(agent, 'album').expect(201)).body.file;
    await agent
      .put('/api/miniapps/apps/album/data')
      .send({ data: { a: 1 } })
      .expect(200);

    const cleared = await agent
      .delete('/api/miniapps/apps/admin/gateway/apps/album/data')
      .expect(200);
    expect(cleared.body.state.apps.album).toMatchObject({ hasData: false });
    await agent.get(`/api/documents/${file.id}`).expect(404);
    const off = await agent
      .put('/api/miniapps/apps/admin/gateway/apps/album')
      .send({ enabled: false })
      .expect(200);
    expect(off.body.state.apps.album).toMatchObject({ enabled: false });

    // Never the wallpaper's pictures, nor itself.
    await agent.delete('/api/miniapps/apps/admin/gateway/apps/wallpaper/data').expect(403);
    await agent
      .put('/api/miniapps/apps/admin/gateway/apps/admin')
      .send({ enabled: false })
      .expect(403);
    // Nor a trial run.
    const owner = await loggedInAs('superadmin');
    await owner.agent
      .put('/api/miniapps/apps/admin/gateway/apps/album?preview=1')
      .send({ enabled: true })
      .expect(403);
  });
});
