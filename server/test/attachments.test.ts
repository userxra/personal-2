import { describe, expect, it } from 'vitest';
import { signedUpAgent } from './helpers.js';

type Agent = Awaited<ReturnType<typeof signedUpAgent>>['agent'];

const attach = (agent: Agent, path: string, name = 'notes.txt', text = 'hello') =>
  agent
    .post(`${path}/attachments`)
    .attach('file', Buffer.from(text), { filename: name, contentType: 'text/plain' });

async function folderPath(agent: Agent, folderId: string): Promise<string[]> {
  const all = (await agent.get('/api/documents/folders').expect(200)).body.items as {
    id: string;
    name: string;
    parentId: string | null;
  }[];
  const out: string[] = [];
  for (let at: string | null = folderId; at;) {
    const f = all.find((x) => x.id === at)!;
    out.unshift(f.name);
    at = f.parentId;
  }
  return out;
}

describe('entry attachments', () => {
  it('uploads into Entries / <kind> / <title>, creating the folders once', async () => {
    const { agent } = await signedUpAgent();
    const entry = (
      await agent
        .post('/api/journal')
        .send({ title: 'Trip to Prague', body: 'x', date: '2026-12-01' })
        .expect(201)
    ).body.entry;
    const path = `/api/journal/${entry.id}`;
    const empty = (await agent.get(`${path}/attachments`).expect(200)).body;
    expect(empty).toMatchObject({ folder: null, items: [] });

    const a = (await attach(agent, path, 'a.txt').expect(201)).body.document;
    await attach(agent, path, 'b.txt').expect(201);
    const list = (await agent.get(`${path}/attachments`).expect(200)).body;
    expect(list.items.map((d: { name: string }) => d.name)).toEqual(['a.txt', 'b.txt']);
    expect(list.folder.reservedFor).toBe(`journal:${entry.id}`);
    expect(await folderPath(agent, a.folderId)).toEqual(['Entries', 'Journal', 'Trip to Prague']);

    // A second entry reuses Entries/Journal.
    const other = (
      await agent.post('/api/writing').send({ title: '', body: 'An essay on rain' }).expect(201)
    ).body.entry;
    const b = (await attach(agent, `/api/writing/${other.id}`).expect(201)).body.document;
    expect(await folderPath(agent, b.folderId)).toEqual(['Entries', 'Writing', 'An essay on rain']);
    const folders = (await agent.get('/api/documents/folders').expect(200)).body.items;
    expect(folders.filter((f: { name: string }) => f.name === 'Entries')).toHaveLength(1);
  });

  it('names an untitled journal entry by its date and adopts a hand-made Entries folder', async () => {
    const { agent } = await signedUpAgent();
    const mine = (await agent.post('/api/documents/folders').send({ name: 'entries' }).expect(201))
      .body.folder;
    const entry = (
      await agent.post('/api/journal').send({ body: 'x', date: '2026-11-30' }).expect(201)
    ).body.entry;
    const doc = (await attach(agent, `/api/journal/${entry.id}`).expect(201)).body.document;
    const folders = (await agent.get('/api/documents/folders').expect(200)).body.items;
    const parent = folders.find((f: { id: string }) => f.id === doc.folderId);
    expect(parent.name).toBe('2026-11-30');
    const kind = folders.find((f: { id: string }) => f.id === parent.parentId);
    expect(kind.parentId).toBe(mine.id);
  });

  it('follows the title and protects the reserved folders in Documents', async () => {
    const { agent } = await signedUpAgent();
    const entry = (await agent.post('/api/writing').send({ title: 'Draft', body: 'x' }).expect(201))
      .body.entry;
    const doc = (await attach(agent, `/api/writing/${entry.id}`).expect(201)).body.document;
    await agent
      .patch(`/api/writing/${entry.id}`)
      .send({ title: 'Final title', rev: entry.rev })
      .expect(200);
    expect((await folderPath(agent, doc.folderId)).at(-1)).toBe('Final title');

    const rename = await agent
      .patch(`/api/documents/folders/${doc.folderId}`)
      .send({ name: 'Mine now' })
      .expect(409);
    expect(rename.body.error.code).toBe('FOLDER_RESERVED');
    await agent
      .post('/api/documents/move')
      .send({ folderIds: [doc.folderId], targetId: null })
      .expect(409);
    // Files inside are ordinary files: they can be renamed.
    await agent.patch(`/api/documents/${doc.id}`).send({ name: 'renamed.txt' }).expect(200);
  });

  it('touches only the entry’s own files', async () => {
    const { agent } = await signedUpAgent();
    const a = (await agent.post('/api/notes').send({ title: 'A', body: 'x' }).expect(201)).body
      .entry;
    const b = (await agent.post('/api/notes').send({ title: 'B', body: 'x' }).expect(201)).body
      .entry;
    const fileA = (await attach(agent, `/api/notes/${a.id}`).expect(201)).body.document;
    const loose = (
      await agent
        .post('/api/documents')
        .attach('file', Buffer.from('x'), { filename: 'loose.txt', contentType: 'text/plain' })
        .expect(201)
    ).body.document;
    await agent.delete(`/api/notes/${b.id}/attachments/${fileA.id}`).expect(403);
    await agent.delete(`/api/notes/${a.id}/attachments/${loose.id}`).expect(403);
    await agent.delete(`/api/notes/${a.id}/attachments/${fileA.id}`).expect(204);
    await agent.get(`/api/documents/${fileA.id}`).expect(404);
    await agent.get(`/api/documents/${loose.id}`).expect(200);
    await agent.get('/api/notes/nope/attachments').expect(404);
    await agent.post(`/api/notes/${a.id}/attachments`).expect(400);
  });

  it('keeps the files when the entry is deleted, unless asked to delete them', async () => {
    const { agent } = await signedUpAgent();
    const one = (await agent.post('/api/writing').send({ title: 'One', body: 'x' }).expect(201))
      .body.entry;
    const two = (await agent.post('/api/writing').send({ title: 'Two', body: 'x' }).expect(201))
      .body.entry;
    const kept = (await attach(agent, `/api/writing/${one.id}`).expect(201)).body.document;
    const gone = (await attach(agent, `/api/writing/${two.id}`).expect(201)).body.document;

    await agent.delete(`/api/writing/${one.id}`).expect(204);
    await agent.get(`/api/documents/${kept.id}`).expect(200);
    const folders = (await agent.get('/api/documents/folders').expect(200)).body.items;
    const released = folders.find((f: { id: string }) => f.id === kept.folderId);
    expect(released).toMatchObject({ name: 'One', reservedFor: null });

    await agent.delete(`/api/writing/${two.id}?attachments=delete`).expect(204);
    await agent.get(`/api/documents/${gone.id}`).expect(404);
    const after = (await agent.get('/api/documents/folders').expect(200)).body.items;
    expect(after.find((f: { id: string }) => f.id === gone.folderId)).toBeUndefined();
  });
});
