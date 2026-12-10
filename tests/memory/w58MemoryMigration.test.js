// W5-8 V5-17: an actual v1 predecessor store (relevant, superseded/rejected and pending memory, a task
// session, a distinct nearby project) upgraded through the normal paths: lazy read-triggered migration,
// the ukit memory migrate command, and re-runs. Temp dirs + temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { runMemory } from '../../src/cli/commands/memory.js';
import { needsMigration, runMigration } from '../../src/core/memory/migrate.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { getContextInjection, search } from '../../src/core/memory/retrieval.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';

let base; let home; let n = 0;
beforeAll(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w58mig-'))); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
afterEach(() => vi.restoreAllMocks());

const MEM = '.ukit/storage/memory';
function project(prefix) {
  const name = `${prefix}${n++}`;
  const root = path.join(base, `p${n}`, name);
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
  return root;
}
function writeJson(root, rel, data) {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), JSON.stringify(data));
}
function seedPredecessor(root, id = path.basename(root)) {
  writeJson(root, `${MEM}/projects/${id}.json`, {
    id,
    conventions: ['invoices use the walrus rounding rule'],
    decisions: [{ what: 'Use quokka queue for exports', why: 'ordering', when: 1713650000000 }],
    patternCandidates: [
      { id: 'pc1', text: 'walrus rounding can be skipped for refunds', status: 'pending' },
      { id: 'pc2', text: 'walrus rounding is disabled', status: 'rejected' },
    ],
    updatedAt: 1713651000000,
  });
  writeJson(root, `${MEM}/sessions/s1.json`, {
    id: 's1', projectId: id, taskDescription: 'TASK-42 migrate walrus rounding', outcome: 'in progress',
    keyActions: ['added walrus rounding helper'], startedAt: Date.now() - 1000,
  });
}
const marker = (root) => path.join(root, MEM, 'v2', 'migrated-from-v1.json');
async function recall(root, q) {
  const id = await resolveProjectIdentity(root, { homeDir: home });
  return search(q, 'all', 10, { projectRoot: root, projectId: id.projectId, projectAliases: id.aliases, homeDir: home, now: Date.now() });
}
async function cli(root, argv) {
  const lines = [];
  vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
  vi.spyOn(console, 'warn').mockImplementation((...a) => lines.push(a.join(' ')));
  try { await runMemory({ projectRoot: root, homeDir: home, argv }); } finally { vi.restoreAllMocks(); }
  return lines.join('\n');
}

describe('V5-17 predecessor store upgrade through the normal read path', () => {
  // V5-17 #382 #383 #381
  it('a first ordinary recall upgrades the v1 store and returns the relevant rule and the task session only', async () => {
    const root = project('billing');
    seedPredecessor(root);
    expect(await needsMigration(root)).toBe(true);
    const hits = await recall(root, 'walrus rounding');
    expect(fs.existsSync(marker(root))).toBe(true);
    expect(hits.map((h) => h.snippet)).toEqual([
      'invoices use the walrus rounding rule',
      'TASK-42 migrate walrus rounding — outcome: in progress — added walrus rounding helper',
    ]);
    expect(hits.map((h) => h.snippet).join('\n')).not.toMatch(/skipped for refunds|is disabled/);
  });

  // V5-17 #182 #183
  it('every supported v1 record kind maps to a v2 record with the documented status and trust tier', async () => {
    const root = project('billing');
    seedPredecessor(root);
    const res = await runMigration(root, { homeDir: home });
    expect(res.migrated).toBe(5);
    const recs = await loadRecords(root, { homeDir: home });
    const view = Object.fromEntries(recs.map((r) => [r.text.split(' — ')[0], [r.type, r.scope, r.status, r.trust_tier]]));
    expect(view).toEqual({
      'invoices use the walrus rounding rule': ['project_rule', 'repo', 'active', 'legacy-unverified'],
      'Use quokka queue for exports': ['derived_fact', 'repo', 'active', 'legacy-unverified'],
      'walrus rounding can be skipped for refunds': ['derived_fact', 'task', 'stale', 'candidate'],
      'walrus rounding is disabled': ['derived_fact', 'task', 'archived', 'legacy-unverified'],
      'TASK-42 migrate walrus rounding': ['episode', 'session', 'active', 'legacy-unverified'],
    });
    for (const r of recs) expect(r.id).toMatch(/^v1-[0-9a-f]{40}$/);
  });

  // V5-17 #392 #400
  it('injected context after the upgrade carries the preserved rule and task session labelled as legacy', async () => {
    const root = project('billing');
    seedPredecessor(root);
    const id = await resolveProjectIdentity(root, { homeDir: home });
    const inj = await getContextInjection('walrus rounding', id.projectId, { projectRoot: root, homeDir: home, projectAliases: id.aliases });
    expect(inj).toContain('project_rule=invoices use the walrus rounding rule (legacy-unverified)');
    expect(inj).toContain('episode=TASK-42 migrate walrus rounding');
    expect(inj).not.toMatch(/skipped for refunds|is disabled/);
  });

  // V5-17 #383 #198
  it('a distinct nearby project never receives the migrated knowledge of its neighbour', async () => {
    const root = project('billing');
    seedPredecessor(root);
    await recall(root, 'walrus rounding');
    const near = path.join(path.dirname(root), `${path.basename(root)}-ledger`);
    fs.mkdirSync(near);
    fs.writeFileSync(path.join(near, 'package.json'), JSON.stringify({ name: path.basename(near) }));
    expect(await recall(near, 'walrus rounding invoices')).toEqual([]);
    expect(fs.existsSync(marker(near))).toBe(false);
  });
});

describe('V5-17 upgrade idempotence, backup and command entry', () => {
  // V5-17 #196 #432
  it('re-running the upgrade adds nothing and leaves the record ids and count unchanged', async () => {
    const root = project('billing');
    seedPredecessor(root);
    await runMigration(root, { homeDir: home });
    const ids = (await loadRecords(root, { homeDir: home })).map((r) => r.id).sort();
    const again = await runMigration(root, { homeDir: home });
    expect(again.migrated).toBe(0);
    expect(again.backupDir).toBeNull();
    fs.rmSync(marker(root));
    const forced = await runMigration(root, { homeDir: home });
    expect(forced.migrated).toBe(0);
    expect((await loadRecords(root, { homeDir: home })).map((r) => r.id).sort()).toEqual(ids);
  });

  // V5-17 #192 #444
  it('the backup holds byte-identical v1 files and the legacy files themselves are never mutated', async () => {
    const root = project('billing');
    seedPredecessor(root);
    const before = fs.readFileSync(path.join(root, MEM, `projects/${path.basename(root)}.json`), 'utf8');
    const res = await runMigration(root, { homeDir: home });
    expect(path.basename(res.backupDir)).toMatch(/^v1-backup-\d+$/);
    expect(fs.readFileSync(path.join(res.backupDir, `projects/${path.basename(root)}.json`), 'utf8')).toBe(before);
    expect(fs.readFileSync(path.join(res.backupDir, 'sessions/s1.json'), 'utf8')).toBe(fs.readFileSync(path.join(root, MEM, 'sessions/s1.json'), 'utf8'));
    expect(fs.readFileSync(path.join(root, MEM, `projects/${path.basename(root)}.json`), 'utf8')).toBe(before);
  });

  // V5-17 #198 #337
  it('a record forgotten after the upgrade is not resurrected by a forced re-migration', async () => {
    const root = project('billing');
    seedPredecessor(root);
    await runMigration(root, { homeDir: home });
    const rule = (await loadRecords(root, { homeDir: home })).find((r) => r.type === 'project_rule');
    await forgetMemoryItem(root, rule.id, { homeDir: home });
    fs.rmSync(marker(root));
    const re = await runMigration(root, { homeDir: home });
    expect(re.migrated).toBe(0);
    const ids = (await recall(root, 'walrus rounding invoices')).map((h) => h.id);
    expect(ids).not.toContain(rule.id);
    expect(ids.length).toBe(1);
  });

  // V5-17 #396
  it('autoMigrate false keeps the read path from upgrading while the explicit command still upgrades', async () => {
    const root = project('billing');
    seedPredecessor(root);
    writeJson(root, '.ukit/storage/config.json', { memoryV2: { autoMigrate: false } });
    await recall(root, 'walrus rounding');
    expect(fs.existsSync(marker(root))).toBe(false);
    expect(await needsMigration(root)).toBe(true);
    await cli(root, ['v2', 'migrate']);
    expect(fs.existsSync(marker(root))).toBe(true);
    expect((await loadRecords(root, { homeDir: home })).length).toBe(5);
  });

  // V5-17 #384 #431
  it('the ukit memory migrate dry run lists per-record actions with ids only and writes nothing', async () => {
    const root = project('billing');
    seedPredecessor(root);
    const out = await cli(root, ['v2', 'migrate', '--dry-run']);
    expect(out).toMatch(/migrate dry-run: add=5 \(migrated=5 skipped=0 corrupt=0\)/);
    expect((out.match(/ add v1-[0-9a-f]{40} /g) ?? []).length).toBe(5);
    expect(out).not.toMatch(/walrus|quokka/);
    expect(fs.existsSync(path.join(root, MEM, 'v2'))).toBe(false);
  });

  // V5-17 #438
  it('records written to v2 before the upgrade survive next to the migrated ones', async () => {
    const root = project('billing');
    const id = await resolveProjectIdentity(root, { homeDir: home });
    const { addRecord } = await import('../../src/core/memory/storeV2.js');
    writeJson(root, '.ukit/storage/config.json', { memoryV2: { autoMigrate: false } });
    const fresh = await addRecord(root, { type: 'project_rule', scope: 'repo', text: 'walrus rounding uses banker mode', createdBy: 'tester', projectId: id.projectId }, { homeDir: home });
    seedPredecessor(root);
    await runMigration(root, { homeDir: home });
    const ids = (await recall(root, 'walrus rounding')).map((h) => h.id);
    expect(ids).toContain(fresh.id);
    expect(ids.some((x) => x.startsWith('v1-'))).toBe(true);
  });
});
