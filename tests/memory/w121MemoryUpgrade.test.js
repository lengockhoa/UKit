// @test-size medium
// Wave 12 (N=1) V5-17: persistent memory formats and the normal upgrade path: concurrent access,
// mismatched source identity, and several predecessor layouts. Temp dirs + temp HOME only.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeSandbox } from './w92Harness.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { needsMigration, runMigration } from '../../src/core/memory/migrate.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';

let sb;
afterEach(() => { vi.restoreAllMocks(); sb?.cleanup(); sb = null; });
const memDir = (root) => path.join(root, '.ukit', 'storage', 'memory');
function legacy(root, rel, data) {
  const file = path.join(memDir(root), rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

describe('w121 V5-17 persistent memory formats and update', () => {
  // V5-17 #197
  it('two concurrent upgrades of one store land each legacy record exactly once', async () => {
    sb = makeSandbox('w121-conc-');
    const root = sb.project('a');
    legacy(root, 'projects/app.json', { id: 'app', conventions: ['concurrent upgrade keeps the plum rule', 'second plum convention'], decisions: [], patternCandidates: [], updatedAt: 1 });
    await resolveProjectIdentity(root, { homeDir: sb.home });
    await Promise.all([runMigration(root, { homeDir: sb.home }), runMigration(root, { homeDir: sb.home })]);
    const recs = (await loadRecords(root, { homeDir: sb.home })).filter((r) => r.text.includes('plum'));
    expect(recs.map((r) => r.text).sort()).toEqual(['concurrent upgrade keeps the plum rule', 'second plum convention']);
    expect(new Set(recs.map((r) => r.id)).size).toBe(2);
    expect(await needsMigration(root)).toBe(false);
  });

  // V5-17 #199
  it('a legacy project name that is registered to another project is reported as a conflict and never rebound', async () => {
    sb = makeSandbox('w121-conf-');
    const other = sb.project('o', 'shop');
    const mine = sb.project('m', 'app');
    const otherId = await resolveProjectIdentity(other, { homeDir: sb.home }).then((r) => r.projectId);
    const myId = await resolveProjectIdentity(mine, { homeDir: sb.home }).then((r) => r.projectId);
    legacy(mine, 'projects/shop.json', { id: 'shop', conventions: ['foreign shop convention pear'], decisions: [], patternCandidates: [], updatedAt: 1 });
    const res = await runMigration(mine, { homeDir: sb.home, dryRun: true });
    expect(res.plan).toEqual([expect.objectContaining({ action: 'conflict', reason: `alias-collision:${otherId}` })]);
    expect(res.migrated).toBe(0);
    await runMigration(mine, { homeDir: sb.home });
    const recs = await loadRecords(mine, { homeDir: sb.home });
    expect(recs.some((r) => r.text.includes('pear'))).toBe(false);
    expect(recs.some((r) => r.project_id === otherId)).toBe(false);
    expect(myId).not.toBe(otherId);
  });

  // V5-17 #189
  it('each predecessor layout (projects only, sessions only, user only) upgrades to v2 records with the legacy provenance', async () => {
    sb = makeSandbox('w121-layout-');
    const onlyProject = sb.project('p1', 'one');
    const onlySession = sb.project('p2', 'two');
    const onlyUser = sb.project('p3', 'three');
    legacy(onlyProject, 'projects/one.json', { id: 'one', conventions: ['layout one keeps the fig rule'], decisions: [], patternCandidates: [], updatedAt: 1 });
    legacy(onlySession, 'sessions/s1.json', { id: 's1', projectId: 'two', taskDescription: 'TASK-5 fig session', outcome: 'done', keyActions: ['a'], startedAt: Date.now() - 1000 });
    legacy(onlyUser, 'user.json', { rules: ['layout three user fig rule'], preferences: {}, updatedAt: 1 });
    const prov = {};
    for (const [name, root] of [['project', onlyProject], ['session', onlySession], ['user', onlyUser]]) {
      await resolveProjectIdentity(root, { homeDir: sb.home });
      expect(await needsMigration(root)).toBe(true);
      await runMigration(root, { homeDir: sb.home });
      expect(await needsMigration(root)).toBe(false);
      prov[name] = (await loadRecords(root, { homeDir: sb.home })).filter((r) => r.text.includes('fig')).map((r) => [r.provenance, r.schema_version, r.created_by]);
    }
    expect(prov.project).toEqual([['legacy:conventions', 2, 'migration']]);
    expect(prov.session).toEqual([['legacy:session', 2, 'migration']]);
    expect(prov.user).toEqual([['legacy:user-rules', 2, 'migration']]);
  });
});
