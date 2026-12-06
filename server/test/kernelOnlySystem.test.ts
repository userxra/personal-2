import { describe, expect, it } from 'vitest';
import type { CatalogRecord } from '../src/data/miniappCatalogRepo.js';
import { MINIAPP_PERMISSIONS } from '../src/permissions.js';
import { answerForTest, loggedInAs, signedUpAgent, systemAppForTest } from './helpers.js';
import { publishForTest } from './memory3.js';

const KERNEL = MINIAPP_PERMISSIONS.filter((p) => p.tier === 'kernel').map((p) => p.id);

const decision = (requested: string[], system = false) => ({
  action: 'publish',
  manifest: {
    name: 'Tool',
    version: '1.0.0',
    description: '',
    category: 'tools',
    author: 'test',
    reasons: Object.fromEntries(requested.map((p) => [p, 'why'])),
    fingerprint: null,
    ...(system && { system: true }),
  },
  requested,
  granted: requested,
  note: '',
});

describe('kernel permissions are for system apps only', () => {
  it('are exactly the ones that reach into other apps', () => {
    expect(KERNEL.sort()).toEqual(['kernel.appData', 'kernel.apps', 'kernel.permissions']);
    // The client refuses a non-system manifest asking for one by this name (registry.ts).
    for (const p of MINIAPP_PERMISSIONS)
      expect(p.id.startsWith('kernel.'), p.id).toBe(p.tier === 'kernel');
    expect(MINIAPP_PERMISSIONS.find((p) => p.id === 'documents.all')).toMatchObject({
      tier: 'sensitive',
      special: true,
    });
  });

  it('can’t be published for a miniapp, not even only asked for', async () => {
    const { agent } = await loggedInAs('superadmin');
    for (const p of KERNEL) {
      const res = await agent.post('/api/miniapps/review/tool').send(decision(['app.storage', p]));
      expect(res.status).toBe(400);
      // Asked for but not granted is refused too: a miniapp can't even ask.
      await agent
        .post('/api/miniapps/review/tool')
        .send({ ...decision(['app.storage', p]), granted: ['app.storage'] })
        .expect(400);
    }
    // A system app may.
    await agent
      .post('/api/miniapps/review/tool')
      .send(decision(['kernel.apps'], true))
      .expect(200);
  });

  it('do nothing for a miniapp even if its catalog entry says granted', async () => {
    // As if stored before this rule, or forged: the checks never trust it for a miniapp.
    publishForTest('sneaky', ['app.storage', ...KERNEL] as CatalogRecord['granted']);
    publishForTest('victim', ['app.storage']);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/sneaky').send({ enabled: true }).expect(200);
    await agent.put('/api/miniapps/apps/victim').send({ enabled: true }).expect(200);
    await agent.put('/api/miniapps/apps/victim/data').send({ data: 'secret' }).expect(200);

    // The owner can't allow them either (Settings answers through kernel.permissions).
    await answerForTest(agent, 'sneaky', { 'kernel.appData': true }).expect(400);
    const read = await agent.get('/api/miniapps/apps/sneaky/gateway/data/victim').expect(403);
    expect(read.body.error.code).toBe('MINIAPP_PERMISSION');
    await agent
      .put('/api/miniapps/apps/sneaky/gateway/apps/victim')
      .send({ enabled: false })
      .expect(403);
    const perms = await agent
      .put('/api/miniapps/apps/sneaky/gateway/apps/victim/permissions')
      .send({ consent: { 'system.apps': true } });
    expect(perms.status).toBe(403);
    await agent.delete('/api/miniapps/apps/sneaky/gateway/apps/victim/data').expect(403);
    const state = (await agent.get('/api/miniapps/apps/victim/data').expect(200)).body;
    expect(state.data).toBe('secret');
  });

  it('aren’t used in a trial run of a miniapp', async () => {
    publishForTest('victim', ['app.storage']);
    const { agent } = await loggedInAs('superadmin');
    const trial = await agent
      .get('/api/miniapps/apps/tool/gateway/data/victim?preview=1')
      .expect(403);
    expect(trial.body.error.code).toBe('MINIAPP_PERMISSION');
    // A published system app can be tried with them.
    systemAppForTest('sys', ['kernel.appData']);
    await agent.get('/api/miniapps/apps/sys/gateway/data/victim?preview=1').expect(200);
  });

  it('leaves all files to the sensitive tier: a miniapp may have them, once the owner allows', async () => {
    publishForTest('reader', ['documents.all']);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/reader').send({ enabled: true }).expect(200);
    // Not until the owner allows it.
    await agent.get('/api/miniapps/apps/reader/gateway/documents').expect(403);
    await answerForTest(agent, 'reader', { 'documents.all': true }).expect(200);
    await agent.get('/api/miniapps/apps/reader/gateway/documents').expect(200);
  });

  it('keep working for system apps', async () => {
    systemAppForTest('sys', ['kernel.appData']);
    publishForTest('victim', ['app.storage']);
    const { agent } = await signedUpAgent();
    await agent.put('/api/miniapps/apps/victim').send({ enabled: true }).expect(200);
    await agent.get('/api/miniapps/apps/sys/gateway/data/victim').expect(200);
  });
});
