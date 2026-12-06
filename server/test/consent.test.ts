import { describe, expect, it } from 'vitest';
import { answerForTest, loggedInAs, signedUpAgent, systemAppForTest } from './helpers.js';
import { publishForTest } from './memory3.js';

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];

const get = (agent: Agent, id: string) =>
  agent.put(`/api/miniapps/apps/${id}`).send({ enabled: true }).expect(200);
const answer = (agent: Agent, id: string, consent: Record<string, boolean>) =>
  answerForTest(agent, id, consent);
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
    systemAppForTest('storage', ['system.apps']);
    publishForTest('stats', ['system.apps']);
    const { agent } = await signedUpAgent();
    await agent.get('/api/miniapps/apps/storage/gateway/apps').expect(200);
    await answer(agent, 'storage', { 'system.apps': false }).expect(400);

    // With kernel.permissions, Settings changes another app's answers, never its own.
    await get(agent, 'stats');
    const set = await answer(agent, 'stats', { 'system.apps': true }).expect(200);
    expect(set.body.state.apps.stats.consent).toEqual({ 'system.apps': 'granted' });
    await agent.get('/api/miniapps/apps/stats/gateway/apps').expect(200);
    await answer(agent, 'settings', { 'system.apps': true }).expect(403);
    // An app without kernel.permissions can't, not even with kernel.apps.
    publishForTest('admin', ['kernel.apps']);
    await get(agent, 'admin');
    await answer(agent, 'admin', { 'kernel.apps': true }).expect(200);
    await agent
      .put('/api/miniapps/apps/admin/gateway/apps/stats/permissions')
      .send({ consent: { 'system.apps': false } })
      .expect(403);
    // The site itself takes no answers: only Settings gives them.
    await agent
      .put('/api/miniapps/apps/stats/permissions')
      .send({ consent: { 'system.apps': false } })
      .expect(404);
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

async function documentsSetup() {
  publishForTest('reader', ['documents.read', 'documents.all']);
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
  const other = (await agent.post('/api/documents/folders').send({ name: 'Taxes' }).expect(201))
    .body.folder;
  const top = (await upload(agent, 'top.txt').expect(201)).body.document;
  const loose = (await upload(agent, 'loose.txt').expect(201)).body.document;
  const inner = (await upload(agent, 'in.txt', sub.id).expect(201)).body.document;
  const secret = (await upload(agent, 'tax.txt', other.id).expect(201)).body.document;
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
  return { agent, folder, sub, other, top, loose, inner, secret, appFile, entryFile };
}

const base = '/api/miniapps/apps/reader/gateway/documents';
const pick = (agent: Agent, folders: string[], files: string[]) => {
  systemAppForTest('settings', ['kernel.permissions']);
  return agent
    .put('/api/miniapps/apps/settings/gateway/apps/reader/documents')
    .send({ folders, files });
};

describe('documents.read: only what the owner picked', () => {
  it('reads the picked folders (with everything inside) and files, nothing else', async () => {
    const d = await documentsSetup();
    const { agent } = d;
    expect((await agent.get(base).expect(403)).body.error.code).toBe('MINIAPP_CONSENT');

    // Picking allows documents.read.
    const set = await pick(agent, [d.folder.id], [d.top.id]).expect(200);
    expect(set.body.state.apps.reader.consent).toEqual({ 'documents.read': 'granted' });
    expect(set.body.state.apps.reader.documentScope).toEqual({
      folders: [d.folder.id],
      files: [d.top.id],
    });

    const root = (await agent.get(base).expect(200)).body;
    expect(root).toMatchObject({ scope: 'picked', folder: null, path: [] });
    expect(root.folders).toEqual([{ id: d.folder.id, name: 'Trips' }]);
    expect(root.files.map((f: { id: string }) => f.id)).toEqual([d.top.id]);

    const deep = (await agent.get(base).query({ folder: d.sub.id }).expect(200)).body;
    expect(deep.folder).toEqual({ id: d.sub.id, name: 'Rome' });
    expect(deep.path).toEqual([{ id: d.folder.id, name: 'Trips' }]);
    expect(deep.files.map((f: { id: string }) => f.id)).toEqual([d.inner.id]);

    const bytes = await agent.get(`${base}/${d.top.id}/file`).expect(200);
    expect(bytes.text ?? bytes.body.toString()).toBe('hello');
    await agent.get(`${base}/${d.inner.id}/file`).expect(200);
    // Not picked answers like missing.
    await agent.get(`${base}/${d.loose.id}/file`).expect(404);
    await agent.get(`${base}/${d.secret.id}/file`).expect(404);
    await agent.get(base).query({ folder: d.other.id }).expect(404);
    await agent.get(`${base}/${d.appFile.id}/file`).expect(404);
    await agent.get(`${base}/${d.entryFile.id}/file`).expect(404);

    // A picked folder deeper down: the path stops there.
    await pick(agent, [d.sub.id], []).expect(200);
    const only = (await agent.get(base).query({ folder: d.sub.id }).expect(200)).body;
    expect(only.path).toEqual([]);
    await agent.get(base).query({ folder: d.folder.id }).expect(404);
    await agent.get(`${base}/${d.top.id}/file`).expect(404);

    // A no forgets what was picked.
    await answer(agent, 'reader', { 'documents.read': false }).expect(200);
    await agent.get(base).expect(403);
    await answer(agent, 'reader', { 'documents.read': true }).expect(200);
    expect((await agent.get(base).expect(200)).body).toMatchObject({ folders: [], files: [] });
  });

  it('never lets managed folders or files be picked', async () => {
    const d = await documentsSetup();
    const { agent } = d;
    const folders = (await agent.get('/api/documents/folders').expect(200)).body.items as {
      id: string;
      reservedFor: string | null;
    }[];
    const managed = folders.find((f) => f.reservedFor)!;
    await pick(agent, [managed.id], []).expect(404);
    await pick(agent, [], [d.appFile.id]).expect(404);
    await pick(agent, [], [d.entryFile.id]).expect(404);
    await pick(agent, ['nope'], []).expect(404);
    // Only Settings picks.
    await agent
      .put('/api/miniapps/apps/reader/gateway/apps/reader/documents')
      .send({ folders: [d.folder.id], files: [] })
      .expect(403);
  });
});

describe('documents.all', () => {
  it('reads every own file once allowed, never managed ones', async () => {
    const d = await documentsSetup();
    const { agent } = d;
    await answer(agent, 'reader', { 'documents.all': true }).expect(200);
    const root = (await agent.get(base).expect(200)).body;
    expect(root.scope).toBe('all');
    expect(root.folders.map((f: { name: string }) => f.name)).toEqual(['Taxes', 'Trips']);
    expect(root.files.map((f: { name: string }) => f.name).sort()).toEqual([
      'loose.txt',
      'top.txt',
    ]);
    await agent.get(`${base}/${d.secret.id}/file`).expect(200);
    const deep = (await agent.get(base).query({ folder: d.sub.id }).expect(200)).body;
    expect(deep.path).toEqual([{ id: d.folder.id, name: 'Trips' }]);
    await agent.get(`${base}/${d.appFile.id}/file`).expect(404);
    await agent.get(`${base}/${d.entryFile.id}/file`).expect(404);
    await agent.get(base).query({ folder: 'miniapps-root' }).expect(404);

    await answer(agent, 'reader', { 'documents.all': false }).expect(200);
    await agent.get(base).expect(403);
  });
});
