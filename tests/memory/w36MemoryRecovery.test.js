// V5-17 wave-3 (N=6): freshness revalidation, truthful unknown metrics, revision conflicts,
// interrupted forget, incompatible schema, index rebuild and restored approval boundaries.
// Temp dirs and temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { addRecord, updateRecord, loadRecords, loadRecordsDetailed } from '../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../src/core/memory/store.js';
import { mutateMemory } from '../../src/core/memory/mutateMemory.js';
import { search, getContextInjection } from '../../src/core/memory/retrieval.js';
import { diagnoseRecall, formatRecallDiagnosis } from '../../src/core/memory/recallDiagnose.js';
import { fileFingerprint } from '../../src/core/memory/memoryFreshness.js';
import { bm25IndexPath } from '../../src/core/memory/bm25Cache.js';
import { buildRuntimePaths } from '../../src/core/runtimePaths.js';

const REPO = path.resolve(import.meta.dirname, '../..');
let base; let home; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w36r-')); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));

function project(parent = `p${n++}`, name = `app${n++}`) {
  const dir = path.join(base, parent, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name }));
  return dir;
}
const idOf = async (root, mint = true) => (await resolveProjectIdentity(root, { homeDir: home, mint })).projectId;
async function add(root, text, extra = {}) {
  return addRecord(root, { type: 'derived_fact', scope: 'repo', text, createdBy: 'tester', projectId: await idOf(root), ...extra }, { homeDir: home });
}
async function recall(root, q, o = {}) {
  return search(q, 'all', 8, { projectRoot: root, projectId: await idOf(root, false), homeDir: home, ...o });
}
async function fileEvidence(root, rel) {
  return [{ kind: 'file', locator: rel, observed_at: 1, trust_tier: 'verified', fingerprint: await fileFingerprint(path.join(root, rel)) }];
}
const target = (root) => ({ kind: 'project', projectRoot: root, homeDir: home });

describe('V5-17 freshness revalidation on changed source', () => {
  // V5-17 #166 #365 #76
  it('only the record whose cited source changed is revalidated to stale, an unrelated record stays fresh', async () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'a.cfg'), 'timeout=30');
    fs.writeFileSync(path.join(root, 'b.cfg'), 'retries=3');
    const a = await add(root, 'gamma timeout is thirty seconds', { evidence: await fileEvidence(root, 'a.cfg') });
    const b = await add(root, 'gamma retries are three', { evidence: await fileEvidence(root, 'b.cfg') });
    const before = Object.fromEntries((await recall(root, 'gamma timeout retries')).map((h) => [h.id, h.freshness.state]));
    expect(before).toEqual({ [a.id]: 'fresh', [b.id]: 'fresh' });
    fs.writeFileSync(path.join(root, 'a.cfg'), 'timeout=45');
    const after = Object.fromEntries((await recall(root, 'gamma timeout retries')).map((h) => [h.id, h.freshness]));
    expect(after[a.id]).toEqual({ state: 'stale', detail: 'file-changed' });
    expect(after[b.id].state).toBe('fresh');
  });

  // V5-17 #166 #365
  it('injected context tags the changed task fact as stale so it is revalidated before use', async () => {
    const root = project();
    fs.writeFileSync(path.join(root, 'flags.json'), '{"beta":true}');
    await add(root, 'delta beta flag is enabled', { scope: 'task', meta: { taskId: 'T-1' }, evidence: await fileEvidence(root, 'flags.json') });
    const fresh = await getContextInjection('delta beta flag', await idOf(root, false), { projectRoot: root, homeDir: home, taskId: 'T-1' });
    expect(fresh).toContain('delta beta flag is enabled (task T-1)');
    expect(fresh).not.toContain('[stale]');
    fs.writeFileSync(path.join(root, 'flags.json'), '{"beta":false}');
    const stale = await getContextInjection('delta beta flag', await idOf(root, false), { projectRoot: root, homeDir: home, taskId: 'T-1' });
    expect(stale).toMatch(/delta beta flag is enabled \(task T-1\) \[stale\]/);
  });

  // V5-17 #205
  it('a record without evidence reports freshness unknown with its reason, never fresh, and adds no stale tag', async () => {
    const root = project();
    const rec = await add(root, 'epsilon queue uses fifo ordering');
    const hit = (await recall(root, 'epsilon queue fifo')).find((h) => h.id === rec.id);
    expect(hit.freshness).toEqual({ state: 'unknown', detail: 'no-evidence' });
    const diag = await diagnoseRecall('epsilon queue fifo', { projectRoot: root, projectId: await idOf(root, false), homeDir: home });
    expect(diag.hits[0].freshness).toBe('unknown');
    expect(formatRecallDiagnosis(diag)).toContain('freshness=unknown');
    const text = await getContextInjection('epsilon queue fifo', await idOf(root, false), { projectRoot: root, homeDir: home });
    expect(text).toContain('epsilon queue uses fifo ordering');
    expect(text).not.toContain('[stale]');
  });
});

describe('V5-17 scope and revision across incremental updates', () => {
  // V5-17 #144 #88
  it('an incremental text update keeps the exact task scope and task binding and bumps the revision', async () => {
    const root = project();
    const rec = await add(root, 'zeta cache ttl is ten minutes', { scope: 'task', meta: { taskId: 'T-2' } });
    const upd = await updateRecord(root, rec.id, { text: 'zeta cache ttl is twenty minutes' }, { homeDir: home });
    expect(upd).toMatchObject({ id: rec.id, scope: 'task', meta: { taskId: 'T-2' }, revision: 2 });
    expect((await recall(root, 'zeta cache ttl', { taskId: 'T-9' })).map((h) => h.id)).toEqual([]);
    const hit = (await recall(root, 'zeta cache ttl', { taskId: 'T-2' }))[0];
    expect(hit).toMatchObject({ id: rec.id, taskId: 'T-2', snippet: 'zeta cache ttl is twenty minutes' });
  });

  // V5-17 #50 #77
  it('a write decided against an older revision is refused as a conflict and the newer text survives', async () => {
    const root = project();
    const rec = await add(root, 'eta deploy window is friday');
    await updateRecord(root, rec.id, { text: 'eta deploy window is monday' }, { homeDir: home });
    const res = await mutateMemory(target(root), { op: 'update', payload: { id: rec.id, patch: { text: 'eta deploy window is sunday' } }, expectedRevision: 1 });
    expect(res).toEqual({ status: 'conflict', reason: 'revision-mismatch' });
    const stored = (await loadRecords(root, { homeDir: home })).find((r) => r.id === rec.id);
    expect(stored).toMatchObject({ text: 'eta deploy window is monday', revision: 2 });
  });

  // V5-17 #75
  it('a concurrent forget and add on the same store both land without losing either write', async () => {
    const root = project();
    const keep = await add(root, 'theta logs rotate daily');
    const gone = await add(root, 'theta logs keep debug output');
    const [, added] = await Promise.all([
      forgetMemoryItem(root, gone.id, { homeDir: home }),
      add(root, 'theta logs ship to the collector'),
    ]);
    const byId = Object.fromEntries((await loadRecords(root, { homeDir: home })).map((r) => [r.id, r.status]));
    expect(byId).toEqual({ [keep.id]: 'active', [gone.id]: 'archived', [added.id]: 'active' });
  });
});

describe('V5-17 recovery after interruption and incompatible schema', () => {
  // V5-17 #127 #145 #186
  it('a forget interrupted before the store rename leaves the record intact and a rerun completes the forget', async () => {
    const root = project();
    const keep = await add(root, 'iota backups run nightly');
    const gone = await add(root, 'iota backups include the scratch volume');
    const script = path.join(base, `forget${n++}.mjs`);
    fs.writeFileSync(script, [
      `import { forgetMemoryItem } from ${JSON.stringify(path.join(REPO, 'src/core/memory/store.js'))};`,
      'await forgetMemoryItem(process.argv[2], process.argv[3], { homeDir: process.argv[4] });',
    ].join('\n'));
    const crashed = spawnSync(process.execPath, [script, root, gone.id, home], { encoding: 'utf8', env: { ...process.env, UKIT_TEST_CRASH_AT: 'pre-rename' }, timeout: 30000 });
    expect(crashed.status).not.toBe(0);
    const mid = await loadRecordsDetailed(root, { homeDir: home });
    expect(mid.state).toBe('ok');
    expect(Object.fromEntries(mid.records.map((r) => [r.id, r.status]))).toEqual({ [keep.id]: 'active', [gone.id]: 'active' });
    const rerun = spawnSync(process.execPath, [script, root, gone.id, home], { encoding: 'utf8', timeout: 30000 });
    expect(rerun.status).toBe(0);
    expect((await recall(root, 'iota backups scratch volume')).map((h) => h.id)).toEqual([keep.id]);
  }, 60000);

  // V5-17 #148 #145
  it('a records doc from a newer schema yields no records, refuses writes, and keeps the original bytes plus a quarantine copy', async () => {
    const root = project();
    await add(root, 'kappa feature flags live in config');
    const recordsPath = buildRuntimePaths(root).memoryV2RecordsPath;
    const foreign = JSON.stringify({ schemaVersion: 999, records: [{ id: 'x' }] });
    fs.writeFileSync(recordsPath, foreign);
    expect((await loadRecordsDetailed(root, { homeDir: home })).state).toBe('unsupported-schema');
    expect(await recall(root, 'kappa feature flags')).toEqual([]);
    expect((await diagnoseRecall('kappa feature flags', { projectRoot: root, projectId: await idOf(root, false), homeDir: home })).store).toBe('unsupported-schema');
    await expect(add(root, 'kappa new write')).rejects.toThrow(/unsupported-schema/);
    expect(fs.readFileSync(recordsPath, 'utf8')).toBe(foreign);
    expect(fs.readdirSync(path.join(path.dirname(recordsPath), 'quarantine')).length).toBeGreaterThan(0);
  });

  // V5-17 #185 #145
  it('a corrupt derived lexical index is rebuilt from the primary records and returns the same hit', async () => {
    const root = project();
    const rec = await add(root, 'lambda thumbnails are cached for a week');
    const first = (await recall(root, 'lambda thumbnails cached')).map((h) => h.id);
    expect(first).toEqual([rec.id]);
    fs.writeFileSync(bm25IndexPath(root), '{torn');
    expect((await recall(root, 'lambda thumbnails cached')).map((h) => h.id)).toEqual(first);
    const rebuilt = JSON.parse(fs.readFileSync(bm25IndexPath(root), 'utf8'));
    expect(Object.keys(rebuilt.entries)).toContain(rec.id);
  });
});

describe('V5-17 restored memory keeps approval boundaries', () => {
  // V5-17 #165 #184
  it('restore brings back verified records but pending and candidate records stay out of recall', async () => {
    const root = project();
    const pid = await idOf(root);
    const mk = (id, text, extra = {}) => ({
      id, type: 'derived_fact', scope: 'repo', text, status: 'active', project_id: pid,
      created_at: 1, created_by: 'tester', revision: 1, evidence: [], ...extra,
    });
    const res = await mutateMemory(target(root), { op: 'restore', payload: { records: [
      mk('mem_a00000000001', 'mu release notes need owner approval'),
      mk('mem_a00000000002', 'mu release notes may skip approval', { meta: { legacyStatus: 'pending' } }),
      mk('mem_a00000000003', 'mu release notes auto approve', { trust_tier: 'candidate' }),
    ] } });
    expect(res.status).toBe('ok');
    expect(res.added).toBe(3);
    expect((await recall(root, 'mu release notes approval')).map((h) => h.id)).toEqual(['mem_a00000000001']);
    const diag = await diagnoseRecall('mu release notes approval', { projectRoot: root, projectId: pid, homeDir: home });
    expect(diag.excluded.byReason).toMatchObject({ 'pending-approval': 1, 'non-authority-trust-tier': 1 });
  });

  // V5-17 #127
  it('a restore never resurrects a purged record even when the backup still holds it', async () => {
    const root = project();
    const rec = await add(root, 'nu api token is printed in logs');
    const snapshot = (await loadRecords(root, { homeDir: home })).find((r) => r.id === rec.id);
    await mutateMemory(target(root), { op: 'purge', payload: { id: rec.id } });
    const res = await mutateMemory(target(root), { op: 'restore', payload: { records: [snapshot] } });
    expect(res).toMatchObject({ status: 'ok', added: 0 });
    expect((await loadRecords(root, { homeDir: home })).find((r) => r.id === rec.id)).toBeUndefined();
  });
});

describe('V5-17 task rejoin after a project move', () => {
  // V5-17 #263 #363 #424
  it('after a move the same task id recovers its task fact and the independent repo record, another task does not', async () => {
    const orig = project(`mv${n++}`, 'svcmove');
    const task = await add(orig, 'xi migration step two is pending', { scope: 'task', meta: { taskId: 'T-7' } });
    const repo = await add(orig, 'xi migrations run inside a transaction');
    const moved = path.join(base, `moved${n++}`, 'svcmove');
    fs.mkdirSync(path.dirname(moved), { recursive: true });
    fs.renameSync(orig, moved);
    const ids = (await recall(moved, 'xi migration step transaction', { taskId: 'T-7' })).map((h) => h.id).sort();
    expect(ids).toEqual([task.id, repo.id].sort());
    expect((await recall(moved, 'xi migration step transaction', { taskId: 'T-8' })).map((h) => h.id)).toEqual([repo.id]);
  });
});
