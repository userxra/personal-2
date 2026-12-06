import request from 'supertest';
import sharp from 'sharp';
import { beforeEach, describe, expect, it } from 'vitest';
import { answerForTest, app, loggedInAs, signedUpAgent, systemAppForTest } from './helpers.js';
import { memoryFiles } from './memory.js';
import { miniappRepo, publishForTest } from './memory3.js';

const pngOf = () =>
  sharp({ create: { width: 40, height: 80, channels: 3, background: '#224466' } })
    .png()
    .toBuffer();

describe('miniapps', () => {
  // Apps run only once reviewed and published (see the review tests below).
  beforeEach(() => ['teeth', 'water', 'mood'].forEach((id) => publishForTest(id)));

  it('requires authentication', async () => {
    await request(app).get('/api/miniapps').expect(401);
    await request(app).get('/api/miniapps/apps/teeth/data').expect(401);
  });

  it('starts empty with the default wallpaper', async () => {
    const { agent } = await signedUpAgent();
    const state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state).toEqual({
      settings: {
        wallpaper: { kind: 'template', id: 'plain' },
        order: [],
        layout: null,
        folders: {},
      },
      apps: {},
      catalog: {
        teeth: expect.objectContaining({
          status: 'published',
          granted: ['app.storage', 'app.widget'],
        }),
        water: expect.anything(),
        mood: expect.anything(),
      },
      canReview: false,
      tiers: expect.objectContaining({ 'app.storage': 'normal', 'kernel.apps': 'kernel' }),
    });
  });

  it('enables and disables apps; disabling takes the widget off Home and keeps the data', async () => {
    const { agent } = await signedUpAgent();
    let state = (await agent.put('/api/miniapps/apps/teeth').send({ enabled: true }).expect(200))
      .body.state;
    expect(state.settings.order).toEqual(['teeth']);
    await agent.put('/api/miniapps/apps/water').send({ enabled: true }).expect(200);
    state = (await agent.put('/api/miniapps/apps/teeth').send({ onHome: true }).expect(200)).body
      .state;
    expect(state.apps.teeth).toMatchObject({ enabled: true, onHome: true, hasData: false });
    await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { n: 1 } })
      .expect(200);
    state = (await agent.put('/api/miniapps/apps/teeth').send({ enabled: false }).expect(200)).body
      .state;
    expect(state.apps.teeth).toMatchObject({ enabled: false, onHome: false, hasData: true });
    expect(state.settings.order).toEqual(['water']);
    expect((await agent.get('/api/miniapps/apps/teeth/data').expect(200)).body.data).toEqual({
      n: 1,
    });
  });

  it('saves the screen layout, and orders apps by it', async () => {
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/teeth').send({ enabled: true }).expect(200);
    await agent.put('/api/miniapps/apps/water').send({ enabled: true }).expect(200);
    const layout = ['widget:clock', 'water', 'store', 'widget:teeth', 'teeth', 'wallpaper'];
    const state = (await agent.put('/api/miniapps/layout').send({ layout }).expect(200)).body.state;
    expect(state.settings.layout).toEqual(layout);
    expect(state.settings.order).toEqual(['water', 'teeth']);
    await agent
      .put('/api/miniapps/layout')
      .send({ layout: ['widget:Bad'] })
      .expect(400);
  });

  it('keeps folders on the screen, orders apps inside them in place, drops unused ones', async () => {
    const { agent } = await signedUpAgent();
    for (const id of ['teeth', 'water', 'mood'])
      await agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(200);
    const folders = {
      fab: { name: 'Health', apps: ['mood', 'teeth', 'mood'] },
      fzz: { name: 'Gone', apps: ['water'] },
    };
    let state = (
      await agent
        .put('/api/miniapps/layout')
        .send({ layout: ['water', 'folder:fab', 'store', 'folder:nope'], folders })
        .expect(200)
    ).body.state;
    expect(state.settings.layout).toEqual(['water', 'folder:fab', 'store']);
    expect(state.settings.folders).toEqual({ fab: { name: 'Health', apps: ['mood', 'teeth'] } });
    expect(state.settings.order).toEqual(['water', 'mood', 'teeth']);
    // An icon in a folder never stays at the top level too.
    state = (
      await agent
        .put('/api/miniapps/layout')
        .send({ layout: ['teeth', 'water', 'folder:fab'] })
        .expect(200)
    ).body.state;
    expect(state.settings.layout).toEqual(['water', 'folder:fab']);
    // Without folders, the saved ones stay.
    state = (
      await agent
        .put('/api/miniapps/layout')
        .send({ layout: ['folder:fab', 'water'] })
        .expect(200)
    ).body.state;
    expect(state.settings.folders.fab.name).toBe('Health');
    expect(state.settings.order).toEqual(['mood', 'teeth', 'water']);
  });

  it('stores any JSON per app with a revision check, and deletes it on request', async () => {
    const { agent } = await signedUpAgent();
    expect((await agent.get('/api/miniapps/apps/teeth/data').expect(200)).body).toEqual({
      data: null,
      rev: 0,
      updatedAt: null,
    });
    const first = await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { days: { '2026-11-11': { m: 'x' } } }, rev: 0 })
      .expect(200);
    expect(first.body.rev).toBe(1);
    const stale = await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { days: {} }, rev: 0 })
      .expect(409);
    expect(stale.body.error).toMatchObject({ code: 'EDIT_CONFLICT', details: { rev: 1 } });
    await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: [1, [2, 3]], rev: 1 })
      .expect(200);
    expect((await agent.get('/api/miniapps/apps/teeth/data').expect(200)).body).toMatchObject({
      data: [1, [2, 3]],
      rev: 2,
    });
    // Another app's data is separate.
    expect((await agent.get('/api/miniapps/apps/water/data').expect(200)).body.data).toBeNull();
    await agent.delete('/api/miniapps/apps/teeth/data').expect(204);
    expect((await agent.get('/api/miniapps/apps/teeth/data').expect(200)).body.data).toBeNull();
    const state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state.apps.teeth.hasData).toBe(false);
  });

  it('validates app ids and data size', async () => {
    const { agent } = await signedUpAgent();
    await agent.get('/api/miniapps/apps/Bad_Id/data').expect(400);
    await agent.put('/api/miniapps/apps/x/data').send({ data: 1 }).expect(400);
    await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: 'x'.repeat(300_001) })
      .expect(400);
  });

  it('keeps users apart', async () => {
    const a = await signedUpAgent(1);
    const b = await signedUpAgent(2);
    await a.agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { mine: true } })
      .expect(200);
    expect((await b.agent.get('/api/miniapps/apps/teeth/data').expect(200)).body.data).toBeNull();
  });

  it('keeps up to 15 wallpaper pictures in Documents / Miniapps / wallpaper', async () => {
    systemAppForTest('wallpaper', ['system.wallpaper']);
    const { agent } = await signedUpAgent();
    const W = '/api/miniapps/apps/wallpaper/gateway/wallpaper';
    const upload = () => agent.post(`${W}/pictures`).attach('file', png, 'w.png');
    const png = await pngOf();
    const first = (await upload().expect(201)).body.file;
    expect(first).toMatchObject({ mime: 'image/png', hasThumb: true });
    const folders = (await agent.get('/api/documents/folders').expect(200)).body.items;
    const folder = folders.find((f: { id: string }) => f.id === first.folderId);
    expect(folder).toMatchObject({ name: 'wallpaper', reservedFor: 'miniapps:wallpaper' });
    expect(folders.find((f: { id: string }) => f.id === folder.parentId)).toMatchObject({
      name: 'Miniapps',
      reservedFor: 'miniapps',
    });

    const set = await agent.put(W).send({ file: first.id }).expect(200);
    expect(set.body.settings.wallpaper).toEqual({ kind: 'file', id: first.id });
    await agent.get(`${W}/pictures/${first.id}/thumb`).expect(200);
    // The screen draws it without an app.
    await agent.get(`/api/miniapps/wallpapers/${first.id}/file`).expect(200);
    await agent.get(`/api/miniapps/wallpapers/${first.id}/thumb`).expect(200);
    await agent.put(W).send({ file: 'nope' }).expect(404);

    for (let i = 1; i < 15; i++) await upload().expect(201);
    const full = await upload().expect(409);
    expect(full.body.error.code).toBe('MINIAPP_FILE_LIMIT');
    const list = (await agent.get(W).expect(200)).body;
    expect(list).toMatchObject({
      legacy: null,
      limit: 15,
      current: { kind: 'file', id: first.id },
    });
    expect(list.items).toHaveLength(15);

    // Deleting the picture in use goes back to the default.
    const after = await agent.delete(`${W}/pictures/${first.id}`).expect(200);
    expect(after.body.settings.wallpaper).toEqual({ kind: 'template', id: 'plain' });
    await agent.get(`/api/miniapps/wallpapers/${first.id}/file`).expect(404);
    // Only pictures; and a document elsewhere is never a wallpaper.
    await agent
      .post(`${W}/pictures`)
      .attach('file', Buffer.from('x'), { filename: 'x.txt', contentType: 'text/plain' })
      .expect(400);
    const loose = (await agent.post('/api/documents').attach('file', png, 'p.png').expect(201)).body
      .document;
    await agent.put(W).send({ file: loose.id }).expect(404);
    await agent.get(`/api/miniapps/wallpapers/${loose.id}/file`).expect(404);
    const tpl = await agent.put(W).send({ template: 'dawn' }).expect(200);
    expect(tpl.body.settings.wallpaper).toEqual({ kind: 'template', id: 'dawn' });
  });

  it('changes the wallpaper only through an app holding system.wallpaper', async () => {
    publishForTest('other', ['app.storage']);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/other').send({ enabled: true }).expect(200);
    const refused = await agent
      .put('/api/miniapps/apps/other/gateway/wallpaper')
      .send({ template: 'dawn' })
      .expect(403);
    expect(refused.body.error.code).toBe('MINIAPP_PERMISSION');
    // Not published yet: nothing to call.
    await agent.get('/api/miniapps/apps/wallpaper/gateway/wallpaper').expect(403);
    // The site itself no longer changes it.
    await agent.put('/api/miniapps/wallpaper').send({ template: 'dawn' }).expect(404);
    await agent.get('/api/miniapps/wallpapers').expect(404);
  });

  it('keeps the first version’s picture, listed and counted, until it is deleted', async () => {
    systemAppForTest('wallpaper', ['system.wallpaper']);
    const { agent, user } = await signedUpAgent();
    const W = '/api/miniapps/apps/wallpaper/gateway/wallpaper';
    const version = 'aaaaaaaaaaaaaaaa';
    const path = `users/${user.id}/miniapps/wallpaper-${version}`;
    memoryFiles.set(path, { data: await pngOf(), contentType: 'image/webp' });
    await miniappRepo.setSettings(user.id, {
      wallpaper: { kind: 'image', version },
      wallpaperPath: path,
    });
    const list = (await agent.get(W).expect(200)).body;
    expect(list.legacy).toEqual({ version });
    await agent.get(`/api/miniapps/wallpaper/${version}`).expect(200);
    await agent.get(`${W}/legacy/${version}`).expect(200);
    // Choosing something else keeps it.
    await agent.put(W).send({ template: 'dawn' }).expect(200);
    await agent.get(`/api/miniapps/wallpaper/${version}`).expect(200);
    const back = await agent.put(W).send({ image: version }).expect(200);
    expect(back.body.settings.wallpaper).toEqual({ kind: 'image', version });
    for (let i = 0; i < 14; i++)
      await agent
        .post(`${W}/pictures`)
        .attach('file', await pngOf(), 'w.png')
        .expect(201);
    await agent
      .post(`${W}/pictures`)
      .attach('file', await pngOf(), 'w.png')
      .expect(409);

    const gone = await agent.delete(`${W}/pictures/legacy`).expect(200);
    expect(gone.body.settings.wallpaper).toEqual({ kind: 'template', id: 'plain' });
    expect(memoryFiles.has(path)).toBe(false);
    await agent.get(`/api/miniapps/wallpaper/${version}`).expect(404);
    await agent.delete(`${W}/pictures/legacy`).expect(404);
  });
});

const manifest = (version = '1.0.0') => ({
  name: 'Brush',
  version,
  description: 'Teeth brushing',
  category: 'health',
  author: 'Claude',
  reasons: { 'app.storage': 'Keeps your log' },
  fingerprint: null,
});
const decision = (
  action: 'publish' | 'reject' | 'unpublish',
  requested: string[],
  granted: string[] = requested,
  version = '1.0.0',
) => ({ action, manifest: manifest(version), requested, granted, note: 'ok' });

describe('miniapp review and permissions', () => {
  it('keeps an unreviewed app out of reach until a reviewer publishes it', async () => {
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/teeth').send({ enabled: true }).expect(403);
    await agent.put('/api/miniapps/apps/teeth/data').send({ data: 1 }).expect(403);
    await agent.get('/api/miniapps/apps/teeth/data').expect(403);
    // Only reviewers see and decide reviews.
    await agent.get('/api/miniapps/review').expect(403);
    await agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage']))
      .expect(403);

    const owner = await loggedInAs('superadmin');
    expect((await owner.agent.get('/api/miniapps').expect(200)).body.state.canReview).toBe(true);
    // The reviewer can read an unreviewed app's data (to try it), not write it.
    await owner.agent.get('/api/miniapps/apps/teeth/data').expect(200);
    await owner.agent.put('/api/miniapps/apps/teeth/data').send({ data: 1 }).expect(403);
    const res = await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage', 'app.widget'], ['app.storage']))
      .expect(200);
    expect(res.body.review).toMatchObject({
      appId: 'teeth',
      status: 'published',
      version: '1.0.0',
      granted: ['app.storage'],
    });
    expect(res.body.review.history[0]).toMatchObject({ action: 'published', note: 'ok' });

    await agent.put('/api/miniapps/apps/teeth').send({ enabled: true }).expect(200);
    await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { n: 1 } })
      .expect(200);
    // The widget wasn't granted.
    await agent.put('/api/miniapps/apps/teeth').send({ onHome: true }).expect(403);
  });

  it('grants only declared, known permissions', async () => {
    const owner = await loggedInAs('superadmin');
    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage'], ['app.storage', 'kernel.appData']))
      .expect(400);
    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage', 'root.everything']))
      .expect(400);
    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send({ ...decision('publish', ['app.storage']), manifest: manifest('one') })
      .expect(400);
  });

  it('takes an app out of the Store and back without touching anyone’s data or screen', async () => {
    const owner = await loggedInAs('superadmin');
    const { agent } = await signedUpAgent();
    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage', 'app.widget']))
      .expect(200);
    await agent.put('/api/miniapps/apps/teeth').send({ enabled: true, onHome: true }).expect(200);
    await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { kept: true } })
      .expect(200);

    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('unpublish', ['app.storage']))
      .expect(200);
    await agent
      .put('/api/miniapps/apps/teeth/data')
      .send({ data: { lost: true } })
      .expect(403);
    let state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state.catalog.teeth.status).toBe('unpublished');
    expect(state.apps.teeth).toMatchObject({ enabled: true, onHome: true, hasData: true });

    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage', 'app.widget']))
      .expect(200);
    state = (await agent.get('/api/miniapps').expect(200)).body.state;
    expect(state.apps.teeth).toMatchObject({ enabled: true, onHome: true });
    expect((await agent.get('/api/miniapps/apps/teeth/data').expect(200)).body.data).toEqual({
      kept: true,
    });
  });

  it('turning down an update keeps the approved version in the Store', async () => {
    const owner = await loggedInAs('superadmin');
    await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('publish', ['app.storage']))
      .expect(200);
    const res = await owner.agent
      .post('/api/miniapps/review/teeth')
      .send(decision('reject', ['app.storage', 'kernel.appData'], [], '1.1.0'))
      .expect(200);
    expect(res.body.review).toMatchObject({
      status: 'published',
      version: '1.0.0',
      decidedVersion: '1.1.0',
      granted: ['app.storage'],
    });
    const fresh = await owner.agent
      .post('/api/miniapps/review/water')
      .send(decision('reject', ['app.storage']))
      .expect(200);
    expect(fresh.body.review.status).toBe('rejected');
    await owner.agent.post('/api/miniapps/review/mood').send(decision('unpublish', [])).expect(404);
  });

  it('opens each gateway only with its permission', async () => {
    const owner = await loggedInAs('superadmin');
    const { agent } = await signedUpAgent();
    const publish = (id: string, perms: string[]) =>
      owner.agent.post(`/api/miniapps/review/${id}`).send(decision('publish', perms)).expect(200);
    await publish('stats', ['app.storage', 'system.usage.miniapps', 'system.apps']);
    await publish('plain', ['app.storage']);
    for (const id of ['stats', 'plain'])
      await agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(200);
    const q = { from: '2026-12-01', to: '2026-12-05' };

    // Above the normal tier, the owner answers too, as on a phone.
    const unasked = await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(403);
    expect(unasked.body.error.code).toBe('MINIAPP_CONSENT');
    await answerForTest(agent, 'stats', {
      'system.apps': true,
      'system.usage.miniapps': true,
    }).expect(200);

    const usage = await agent
      .get('/api/miniapps/apps/stats/gateway/usage/miniapps')
      .query(q)
      .expect(200);
    expect(usage.body.usage).toMatchObject({ totals: [], days: [] });
    const apps = await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(200);
    expect(apps.body.apps).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: 'plain', installed: true, status: 'published' }),
      ]),
    );

    const denied = await agent
      .get('/api/miniapps/apps/plain/gateway/usage/miniapps')
      .query(q)
      .expect(403);
    expect(denied.body.error.code).toBe('MINIAPP_PERMISSION');
    await agent.get('/api/miniapps/apps/plain/gateway/profile').expect(403);
    await agent.get('/api/miniapps/apps/stats/gateway/data/plain').expect(403);
    // Only a reviewer may try an app in review, and a trial never writes.
    await agent.get('/api/miniapps/apps/plain/gateway/profile?preview=1').expect(400);
    const tried = await owner.agent
      .get('/api/miniapps/apps/newapp/gateway/profile?preview=1')
      .expect(200);
    expect(tried.body.displayName).toBeTruthy();
    await owner.agent
      .put('/api/miniapps/apps/newapp/gateway/data/plain?preview=1')
      .send({ data: 1 })
      .expect(403);

    // Taken off the screen: no gateway, even with the permission.
    await agent.put('/api/miniapps/apps/stats').send({ enabled: false }).expect(200);
    await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(403);
  });

  it('lists every permission by tier', async () => {
    const { agent } = await signedUpAgent();
    const { body } = await agent.get('/api/miniapps/permissions').expect(200);
    expect(Object.keys(body.tiers)).toEqual(['normal', 'sensitive', 'system', 'kernel']);
    expect(body.permissions.map((p: { id: string }) => p.id)).toContain('system.usage.miniapps');
  });
});
