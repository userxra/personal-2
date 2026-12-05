import { describe, expect, it } from 'vitest';
import { loggedInAs, signedUpAgent } from './helpers.js';
import { stores } from './memory.js';
import { publishForTest } from './memory3.js';

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];

const get = (agent: Agent, id: string) =>
  agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(200);
const answer = (agent: Agent, id: string, consent: Record<string, boolean>) =>
  agent.put(`/api/miniapps/apps/${id}/permissions`).send({ consent });
const upload = (agent: Agent, name: string, folderId?: string) => {
  const req = agent
    .post('/api/documents')
    .attach('file', Buffer.from('hello'), { filename: name, contentType: 'text/plain' });
  return folderId ? req.field('folderId', folderId) : req;
};

describe('the owner’s consent to a miniapp’s permissions', () => {
  it('grants normal permissions with the app and asks for the rest', async () => {
    publishForTest('stats', ['app.storage', 'system.apps', 'account.profile']);
    const { agent } = await signedUpAgent();
    await get(agent, 'stats');
    // Normal: works at once.
    await agent.put('/api/miniapps/apps/stats/data').send({ data: 1 }).expect(200);
    // Above normal: not until the owner answers.
    const unasked = await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(403);
    expect(unasked.body.error.code).toBe('MINIAPP_CONSENT');

    const res = await answer(agent, 'stats', {
      'system.apps': true,
      'account.profile': false,
    }).expect(200);
    expect(res.body.state.apps.stats.consent).toEqual({
      'system.apps': 'granted',
      'account.profile': 'denied',
    });
    await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(200);
    const denied = await agent.get('/api/miniapps/apps/stats/gateway/profile').expect(403);
    expect(denied.body.error.code).toBe('MINIAPP_CONSENT');

    // Changing one's mind later (the Store page, Settings).
    await answer(agent, 'stats', { 'account.profile': true }).expect(200);
    await agent.get('/api/miniapps/apps/stats/gateway/profile').expect(200);
    await answer(agent, 'stats', { 'system.apps': false }).expect(200);
    await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(403);
  });

  it('answers only for what review granted, above the normal tier, on the owner’s screen', async () => {
    publishForTest('stats', ['app.storage', 'system.apps']);
    const { agent } = await signedUpAgent();
    // Not on the screen yet.
    await answer(agent, 'stats', { 'system.apps': true }).expect(403);
    await get(agent, 'stats');
    await answer(agent, 'stats', { 'app.storage': true }).expect(400);
    await answer(agent, 'stats', { 'kernel.apps': true }).expect(400);
    await answer(agent, 'stats', { 'made.up': true }).expect(400);
    await answer(agent, 'stats', {}).expect(400);
  });

  it('forgets the answers when the app is taken off the screen', async () => {
    publishForTest('stats', ['system.apps']);
    const { agent } = await signedUpAgent();
    await get(agent, 'stats');
    await answer(agent, 'stats', { 'system.apps': true }).expect(200);
    await agent.put('/api/miniapps/apps/stats').send({ enabled: false }).expect(200);
    const again = (await get(agent, 'stats')).body.state;
    expect(again.apps.stats.consent).toEqual({});
    await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(403);
  });

  it('keeps each account’s answers apart', async () => {
    publishForTest('stats', ['system.apps']);
    const one = (await signedUpAgent(1)).agent;
    const two = (await signedUpAgent(2)).agent;
    await get(one, 'stats');
    await get(two, 'stats');
    await answer(one, 'stats', { 'system.apps': true }).expect(200);
    await one.get('/api/miniapps/apps/stats/gateway/apps').expect(200);
    await two.get('/api/miniapps/apps/stats/gateway/apps').expect(403);
  });

  it('never asks about a system app, which holds what review granted', async () => {
    publishForTest('settings', ['system.apps', 'kernel.apps']);
    (stores.miniappCatalog.get('settings') as { system?: boolean }).system = true;
    publishForTest('stats', ['system.apps']);
    const { agent } = await signedUpAgent();
    await agent.get('/api/miniapps/apps/settings/gateway/apps').expect(200);
    await answer(agent, 'settings', { 'system.apps': false }).expect(400);

    // With kernel.apps, Settings changes another app's answers (its App info page).
    await get(agent, 'stats');
    const set = await agent
      .put('/api/miniapps/apps/settings/gateway/apps/stats/permissions')
      .send({ consent: { 'system.apps': true } })
      .expect(200);
    expect(set.body.state.apps.stats.consent).toEqual({ 'system.apps': 'granted' });
    await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(200);
    // An app without kernel.apps can't.
    await agent
      .put('/api/miniapps/apps/stats/gateway/apps/settings/permissions')
      .send({ consent: { 'system.apps': true } })
      .expect(403);
  });

  it('checks required and asked-when-used permissions at review', async () => {
    const owner = await loggedInAs('superadmin');
    const manifest = (extra: object) => ({
      name: 'X',
      version: '1.0.0',
      description: '',
      category: 'tools',
      author: 'x',
      reasons: {},
      fingerprint: null,
      ...extra,
    });
    const send = (extra: object) =>
      owner.agent.post('/api/miniapps/review/demo').send({
        action: 'publish',
        manifest: manifest(extra),
        requested: ['system.apps', 'documents.read'],
        granted: ['system.apps', 'documents.read'],
        note: '',
      });
    await send({ required: ['account.profile'] }).expect(400);
    await send({ required: ['system.apps'], askWhenUsed: ['system.apps'] }).expect(400);
    const ok = await send({ required: ['system.apps'], askWhenUsed: ['documents.read'] }).expect(
      200,
    );
    expect(ok.body.review.manifest).toMatchObject({
      required: ['system.apps'],
      askWhenUsed: ['documents.read'],
    });
  });
});

describe('documents.read', () => {
  it('reads the owner’s own Documents, never managed folders, only once allowed', async () => {
    publishForTest('reader', ['documents.read']);
    publishForTest('album', ['app.files']);
    const { agent } = await signedUpAgent();
    const folder = (await agent.post('/api/documents/folders').send({ name: 'Trips' }).expect(201))
      .body.folder;
    const sub = (
      await agent
        .post('/api/documents/folders')
        .send({ name: 'Rome', parentId: folder.id })
        .expect(201)
    ).body.folder;
    const top = (await upload(agent, 'top.txt').expect(201)).body.document;
    const inner = (await upload(agent, 'in.txt', sub.id).expect(201)).body.document;
    // Managed: an app's files and an entry's attachments.
    await get(agent, 'album');
    await answer(agent, 'album', { 'app.files': true }).expect(200);
    const appFile = (
      await agent
        .post('/api/miniapps/apps/album/gateway/files')
        .attach('file', Buffer.from('x'), { filename: 'app.txt', contentType: 'text/plain' })
        .expect(201)
    ).body.file;
    const note = (await agent.post('/api/notes').send({ title: 'N', body: 'x' }).expect(201)).body
      .entry;
    const entryFile = (
      await agent
        .post(`/api/notes/${note.id}/attachments`)
        .attach('file', Buffer.from('x'), { filename: 'e.txt', contentType: 'text/plain' })
        .expect(201)
    ).body.document;

    await get(agent, 'reader');
    const base = '/api/miniapps/apps/reader/gateway/documents';
    expect((await agent.get(base).expect(403)).body.error.code).toBe('MINIAPP_CONSENT');
    await answer(agent, 'reader', { 'documents.read': true }).expect(200);

    const root = (await agent.get(base).expect(200)).body;
    expect(root.folder).toBeNull();
    expect(root.folders).toEqual([{ id: folder.id, name: 'Trips' }]);
    expect(root.files.map((f: { name: string }) => f.name)).toEqual(['top.txt']);

    const deep = (await agent.get(base).query({ folder: sub.id }).expect(200)).body;
    expect(deep.folder).toEqual({ id: sub.id, name: 'Rome' });
    expect(deep.path).toEqual([{ id: folder.id, name: 'Trips' }]);
    expect(deep.files.map((f: { id: string }) => f.id)).toEqual([inner.id]);

    const bytes = await agent.get(`${base}/${top.id}/file`).expect(200);
    expect(bytes.text ?? bytes.body.toString()).toBe('hello');
    // Managed files and folders answer like missing ones.
    await agent.get(`${base}/${appFile.id}/file`).expect(404);
    await agent.get(`${base}/${entryFile.id}/file`).expect(404);
    await agent.get(base).query({ folder: 'miniapps-root' }).expect(404);
    await agent.get(base).query({ folder: `miniapps-app-album` }).expect(404);

    // Read only: nothing to write with, and a no turns it off again.
    await answer(agent, 'reader', { 'documents.read': false }).expect(200);
    await agent.get(base).expect(403);
  });
});
