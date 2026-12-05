import { afterEach, describe, expect, it } from 'vitest';
import { STORAGE_QUOTAS, storageQuota } from '../src/permissions.js';
import { loggedInAs, signedUpAgent } from './helpers.js';
import { publishForTest } from './memory3.js';

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];

const upload = (agent: Agent, bytes: number, name = 'a.txt', folderId?: string) => {
  const req = agent
    .post('/api/documents')
    .attach('file', Buffer.alloc(bytes, 97), { filename: name, contentType: 'text/plain' });
  return folderId ? req.field('folderId', folderId) : req;
};

const saved = structuredClone(STORAGE_QUOTAS);
afterEach(() => Object.assign(STORAGE_QUOTAS, structuredClone(saved)));

describe('storage allowances', () => {
  it('gives 5 GB to the superadmin and 1 GB to everyone else; an unknown role gets 1 GB', () => {
    const GB = 1024 ** 3;
    expect(storageQuota({ role: 'superadmin' })).toEqual({ documents: 5 * GB, entries: 5 * GB });
    expect(storageQuota({ role: 'admin' }).documents).toBe(GB);
    expect(storageQuota({ role: 'user' }).documents).toBe(GB);
    expect(storageQuota({}).documents).toBe(GB);
    expect(storageQuota({ role: 'root' as never }).documents).toBe(GB);
  });

  it('refuses an upload past the role’s allowance, checked by the server', async () => {
    STORAGE_QUOTAS.user.documents = 100;
    STORAGE_QUOTAS.superadmin.documents = 300;
    const { agent } = await signedUpAgent();
    const first = (await upload(agent, 60).expect(201)).body.document;
    const full = await upload(agent, 50).expect(413);
    expect(full.body.error.code).toBe('STORAGE_FULL');
    // Deleting makes room again (the cached use is forgotten).
    await agent.delete(`/api/documents/${first.id}`).expect(204);
    await upload(agent, 50).expect(201);

    // The superadmin has more room; the role comes from the server, not the request.
    const boss = (await loggedInAs('superadmin')).agent;
    await upload(boss, 250).expect(201);
    await upload(boss, 60).expect(413);
  });

  it('leaves managed files out: miniapps and entries have their own limits', async () => {
    STORAGE_QUOTAS.user.documents = 100;
    STORAGE_QUOTAS.user.entries = 120;
    publishForTest('album', ['app.files']);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/album').send({ enabled: true }).expect(200);
    await agent
      .put('/api/miniapps/apps/album/permissions')
      .send({ consent: { 'app.files': true } })
      .expect(200);
    await agent
      .post('/api/miniapps/apps/album/gateway/files')
      .attach('file', Buffer.alloc(90, 97), { filename: 'm.txt', contentType: 'text/plain' })
      .expect(201);
    const note = (await agent.post('/api/notes').send({ title: 'N', body: 'x' }).expect(201)).body
      .entry;
    const attach = (n: number) =>
      agent
        .post(`/api/notes/${note.id}/attachments`)
        .attach('file', Buffer.alloc(n, 97), { filename: 'e.txt', contentType: 'text/plain' });
    await attach(90).expect(201);
    // Neither counts against Documents.
    await upload(agent, 95).expect(201);
    // Entry attachments have their own allowance.
    expect((await attach(40).expect(413)).body.error.code).toBe('STORAGE_FULL');
    await attach(30).expect(201);

    const s = (await agent.get('/api/documents/storage').expect(200)).body.storage;
    expect(s.documents).toEqual({ bytes: 95, files: 1, quota: 100 });
    expect(s.entries).toMatchObject({ bytes: 120, files: 2, quota: 120 });
    expect(s.miniapps).toMatchObject({ bytes: 90, files: 1 });
    expect(Object.keys(s.folders)).toEqual([]);
    expect(s.topLevel).toEqual({ bytes: 95, files: 1 });
  });

  it('shows where the owner’s own files are: per folder, by type, the largest', async () => {
    const { agent } = await signedUpAgent();
    const outer = (await agent.post('/api/documents/folders').send({ name: 'Outer' }).expect(201))
      .body.folder;
    const inner = (
      await agent
        .post('/api/documents/folders')
        .send({ name: 'Inner', parentId: outer.id })
        .expect(201)
    ).body.folder;
    await upload(agent, 10, 'top.txt').expect(201);
    await upload(agent, 20, 'o.txt', outer.id).expect(201);
    await upload(agent, 30, 'i.txt', inner.id).expect(201);
    const s = (await agent.get('/api/documents/storage').expect(200)).body.storage;
    expect(s.documents).toMatchObject({ bytes: 60, files: 3 });
    expect(s.topLevel).toEqual({ bytes: 10, files: 1 });
    expect(s.folders[outer.id]).toEqual({ bytes: 50, files: 2 });
    expect(s.folders[inner.id]).toEqual({ bytes: 30, files: 1 });
    expect(s.types).toEqual([{ type: 'text', bytes: 60, files: 3 }]);
    expect(s.largest.map((d: { name: string }) => d.name)).toEqual(['i.txt', 'o.txt', 'top.txt']);
  });

  it('counts an entry’s kept files as the owner’s own once the entry is deleted', async () => {
    const { agent } = await signedUpAgent();
    const note = (await agent.post('/api/notes').send({ title: 'N', body: 'x' }).expect(201)).body
      .entry;
    await agent
      .post(`/api/notes/${note.id}/attachments`)
      .attach('file', Buffer.alloc(40, 97), { filename: 'e.txt', contentType: 'text/plain' })
      .expect(201);
    expect(
      (await agent.get('/api/documents/storage').expect(200)).body.storage.documents.bytes,
    ).toBe(0);
    await agent.delete(`/api/notes/${note.id}?attachments=keep`).expect(204);
    expect(
      (await agent.get('/api/documents/storage').expect(200)).body.storage.documents.bytes,
    ).toBe(40);
  });
});
