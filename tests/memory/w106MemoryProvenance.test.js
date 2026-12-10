// @test-size medium
// Wave 10 (N=6) V5-17: provenance through worker handoff, evidence producer linkage, status when diagnosis cannot
// observe the store, and retrieval of current verified context before dependent work. Temp dirs + temp HOME only.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeSandbox } from './w92Harness.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { diagnoseRecall, formatRecallDiagnosis } from '../../src/core/memory/recallDiagnose.js';
import { expand, search } from '../../src/core/memory/retrieval.js';
import { runMigration } from '../../src/core/memory/migrate.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';

let sb;
afterEach(() => { vi.restoreAllMocks(); sb?.cleanup(); sb = null; });
const EV = [{ kind: 'file', locator: 'docs/limits.md', observed_at: 7, trust_tier: 'verified' }];
const idOf = (root) => resolveProjectIdentity(root, { homeDir: sb.home, mint: false }).then((r) => r.projectId);

describe('w106 V5-17 provenance and evidence producer', () => {
  // V5-17 #224
  it('a worker handoff through expand keeps creator evidence locator observation time trust tier and project binding', async () => {
    sb = makeSandbox('w106-prov-');
    const root = sb.project('a');
    const rec = await sb.add(root, 'handoff rule uses the mango ledger', { evidence: EV, createdBy: 'worker-7' });
    const view = await expand(rec.id, { projectRoot: root, projectId: await idOf(root), homeDir: sb.home });
    expect(view.hit).toMatchObject({ projectId: rec.project_id, trustTier: 'verified', observedAt: 7, citation: { kind: 'file', locator: 'docs/limits.md', observedAt: 7 } });
    const stored = (await loadRecords(root, { homeDir: sb.home })).find((r) => r.id === rec.id);
    expect(stored).toMatchObject({ created_by: 'worker-7', evidence: EV });
    // the hand-off through the ordinary CLI lane names the same source
    expect(await sb.cli(root, ['search', 'mango', 'ledger'])).toContain('(file:docs/limits.md)');
  });

  // V5-17 #114
  it('recall diagnosis links every hit to the producing evidence locator and the producing record id', async () => {
    sb = makeSandbox('w106-diag-');
    const root = sb.project('a');
    const rec = await sb.add(root, 'diagnosis rule uses the papaya index', { evidence: EV });
    const d = await diagnoseRecall('papaya index diagnosis', { projectRoot: root, projectId: await idOf(root), homeDir: sb.home, now: 1 });
    expect(d.hits).toHaveLength(1);
    expect(d.hits[0]).toMatchObject({ id: rec.id, source: { kind: 'file', ref: 'docs/limits.md' } });
    expect(formatRecallDiagnosis(d)).toContain('source=file:docs/limits.md');
  });

  // V5-17 #217
  it('diagnosis of a store it cannot read reports a corrupt status with no hits instead of an empty success', async () => {
    sb = makeSandbox('w106-corrupt-');
    const root = sb.project('a');
    await sb.add(root, 'corrupt probe rule about kiwi tables');
    const projectId = await idOf(root);
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json'), '{bad');
    const d = await diagnoseRecall('kiwi tables', { projectRoot: root, projectId, homeDir: sb.home });
    expect(d).toMatchObject({ store: 'corrupt', returned: 0 });
    expect(formatRecallDiagnosis(d)).toContain('store=corrupt');
  });

  // V5-17 #217
  it('diagnosis with no project identity marks hits as wrong scope instead of hiding the limit', async () => {
    sb = makeSandbox('w106-noid-');
    const root = sb.project('a');
    await sb.add(root, 'unbound probe rule about lychee tables');
    const d = await diagnoseRecall('lychee tables', { projectRoot: root, projectId: null, homeDir: sb.home, now: 1 });
    expect(d.projectId).toBeNull();
    expect(d.hits.every((h) => h.wrongScope === true || h.projectMatch !== 'match')).toBe(true);
    expect(formatRecallDiagnosis(d)).toContain('project=none');
  });
});

describe('w106 V5-17 current verified context first and retained references', () => {
  // V5-17 #106
  it('the current superseding rule is chosen and the superseded one is excluded before dependent work reads context', async () => {
    sb = makeSandbox('w106-current-');
    const root = sb.project('a');
    const old = await sb.add(root, 'durian release train ships on fridays');
    const cur = await sb.add(root, 'durian release train ships on tuesdays', { supersedes: [old.id] });
    const projectId = await idOf(root);
    const hits = await search('durian release train ships', 'all', 5, { projectRoot: root, projectId, homeDir: sb.home, now: Date.now() });
    expect(hits.map((h) => h.id)).toEqual([cur.id]);
    const d = await diagnoseRecall('durian release train', { projectRoot: root, projectId, homeDir: sb.home });
    expect(d.excluded.superseded).toEqual([expect.objectContaining({ id: old.id, supersededBy: cur.id })]);
  });

  // V5-17 #189
  it('a predecessor store upgrade keeps the legacy id and the task reference of a migrated session', async () => {
    sb = makeSandbox('w106-ref-');
    const root = sb.project('a');
    const mem = path.join(root, '.ukit', 'storage', 'memory');
    fs.mkdirSync(path.join(mem, 'sessions'), { recursive: true });
    fs.mkdirSync(path.join(mem, 'projects'), { recursive: true });
    fs.writeFileSync(path.join(mem, 'projects', 'app.json'), JSON.stringify({ id: 'app', conventions: ['upgrade keeps the guava rule'], decisions: [], patternCandidates: [], updatedAt: 1 }));
    fs.writeFileSync(path.join(mem, 'sessions', 's9.json'), JSON.stringify({ id: 's9', projectId: 'app', taskDescription: 'TASK-77 migrate guava rule', outcome: 'in progress', keyActions: ['started'], startedAt: Date.now() - 1000 }));
    await resolveProjectIdentity(root, { homeDir: sb.home });
    await runMigration(root, { homeDir: sb.home });
    const recs = await loadRecords(root, { homeDir: sb.home });
    const session = recs.find((r) => r.meta?.legacyId === 's9');
    expect(session.text).toContain('TASK-77');
    expect(recs.some((r) => r.text.includes('guava rule'))).toBe(true);
    expect(recs.every((r) => r.schema_version === 2 && typeof r.project_id === 'string')).toBe(true);
  });
});
