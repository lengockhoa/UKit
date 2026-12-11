// @test-size medium
// Wave 12 (N=1) V5-17: access limits across roles, current-context ordering, freshness status the
// adapter cannot observe, controller attribution on precedence, provenance through a store hand-off.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { makeSandbox } from './w92Harness.js';
import { expand, getContextInjection } from '../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { diagnoseRecall, formatRecallDiagnosis } from '../../src/core/memory/recallDiagnose.js';
import { resolveRecordFreshness } from '../../src/core/memory/memoryFreshness.js';
import { createBackup, restoreBackup } from '../../src/core/memory/storeBackup.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';
import { search } from '../../src/core/memory/retrieval.js';

let sb;
afterEach(() => { sb?.cleanup(); sb = null; });
const idOf = (root) => resolveProjectIdentity(root, { homeDir: sb.home }).then((r) => r.projectId);

describe('w121 V5-17 access limits and current context', () => {
  // V5-17 #107
  it('expand never hands a record to a caller bound to another project or another task', async () => {
    sb = makeSandbox('w121-acc-');
    const a = sb.project('a');
    const b = sb.project('b', 'other');
    const rule = await sb.add(a, 'zebra export rule lives in the alpha ledger');
    const task = await sb.add(a, 'zebra task note for T-1 only', { scope: 'task', meta: { taskId: 'T-1' } });
    const idA = await idOf(a);
    const idB = await idOf(b);
    const own = await expand(rule.id, { projectRoot: a, projectId: idA, homeDir: sb.home });
    expect(own.fullContent).toContain('alpha ledger');
    // another project role: same store, different binding -> not found, no content
    const foreign = await expand(rule.id, { projectRoot: a, projectId: idB, homeDir: sb.home });
    expect(foreign).toEqual({ id: rule.id, fullContent: '', relatedItems: [] });
    // task role: the owning task reads it, another task does not
    expect((await expand(task.id, { projectRoot: a, projectId: idA, homeDir: sb.home, taskId: 'T-1' })).fullContent).toContain('T-1 only');
    expect(await expand(task.id, { projectRoot: a, projectId: idA, homeDir: sb.home, taskId: 'T-2' }))
      .toEqual({ id: task.id, fullContent: '', relatedItems: [] });
    // the CLI expand honours the same task limit
    expect(await sb.cli(a, ['expand', task.id, '--task', 'T-1'])).toContain(task.id);
    expect(await sb.cli(a, ['expand', task.id, '--task', 'T-2'])).not.toContain(task.id);
    // the CLI search lane for the other project returns nothing either
    expect(await sb.cli(b, ['search', 'zebra', 'export', 'rule'])).toBe('[UKit] No memory matches found.');
  });

  // V5-17 #106
  it('context for dependent work carries the current verified rule and omits superseded and candidate-tier ones', async () => {
    sb = makeSandbox('w121-cur-');
    const root = sb.project('a');
    const old = await sb.add(root, 'okapi deploy window is thursday evening');
    const cur = await sb.add(root, 'okapi deploy window is monday morning', { supersedes: [old.id] });
    await sb.add(root, 'okapi deploy window might be sunday night guess', { trustTier: 'candidate' });
    const out = await getContextInjection('okapi deploy window', await idOf(root), { projectRoot: root, homeDir: sb.home, inputCompression: false });
    expect(out).toContain('monday morning');
    expect(out).not.toContain('thursday evening');
    expect(out).not.toContain('sunday night');
    const hits = await search('okapi deploy window', 'all', 5, { projectRoot: root, projectId: await idOf(root), homeDir: sb.home });
    expect(hits.map((h) => h.id)).toEqual([cur.id]);
  });
});

describe('w121 V5-17 status the adapter cannot observe', () => {
  // V5-17 #95
  it('evidence that cannot be observed resolves to unknown with a distinct detail and never to fresh', async () => {
    sb = makeSandbox('w121-unk-');
    const root = sb.project('a');
    const ev = (extra) => ({ kind: 'file', observed_at: 1, trust_tier: 'verified', fingerprint: null, ...extra });
    const noEvidence = await resolveRecordFreshness({ evidence: [] }, { projectRoot: root });
    const outside = await resolveRecordFreshness({ evidence: [ev({ locator: '../escape.txt', fingerprint: 'fs:1:1' })] }, { projectRoot: root });
    fs.writeFileSync(path.join(root, 'present.txt'), 'x');
    const unfingerprinted = await resolveRecordFreshness({ evidence: [ev({ locator: 'present.txt' })] }, { projectRoot: root });
    const command = await resolveRecordFreshness({ evidence: [{ kind: 'command', locator: 'abc1234', observed_at: 1, fingerprint: null, trust_tier: 'verified' }] }, { projectRoot: root });
    expect(noEvidence).toEqual({ state: 'unknown', detail: 'no-evidence' });
    expect(outside).toEqual({ state: 'unknown', detail: 'locator-unverifiable' });
    expect(unfingerprinted).toEqual({ state: 'unknown', detail: 'file-unverified' });
    expect(command).toEqual({ state: 'unknown', detail: 'watermark-missing' });
    // an observable change in the same record still outranks the unknown part
    const mixed = await resolveRecordFreshness({ evidence: [ev({ locator: '../escape.txt' }), ev({ locator: 'gone.txt', fingerprint: 'fs:1:1' })] }, { projectRoot: root });
    expect(mixed).toEqual({ state: 'stale', detail: 'file-missing' });
  });

  // V5-17 #217
  it('recall diagnosis labels a hit whose freshness cannot be observed as unknown and a disabled lane as not live', async () => {
    sb = makeSandbox('w121-diag-');
    const root = sb.project('a');
    const rec = await sb.add(root, 'tapir cache invalidation rule is documented nowhere');
    const projectId = await idOf(root);
    const d = await diagnoseRecall('tapir cache invalidation', { projectRoot: root, projectId, homeDir: sb.home, now: 1 });
    expect(d.hits.map((h) => h.id)).toEqual([rec.id]);
    expect(d.hits[0].freshness).toBe('unknown');
    expect(formatRecallDiagnosis(d)).toContain('freshness=unknown');
    expect(formatRecallDiagnosis(d)).not.toContain('freshness=fresh');
    // kill switch: the v2 lane is not live; diagnosis reports that state instead of an ordinary success
    const cfgPath = path.join(root, '.ukit', 'storage', 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.memoryV2 = { killSwitch: true };
    fs.writeFileSync(cfgPath, JSON.stringify(cfg));
    const off = await diagnoseRecall('tapir cache invalidation', { projectRoot: root, projectId, homeDir: sb.home, now: 1 });
    expect(off.store).toBe('missing');
    expect(off.hits.map((h) => h.id)).not.toContain(rec.id);
  });
});

describe('w121 V5-17 attribution and hand-off provenance', () => {
  // V5-17 #90
  it('a superseded rule stays attributed to its original controller and the diagnosis names the replacing controller', async () => {
    sb = makeSandbox('w121-ctl-');
    const root = sb.project('a');
    const old = await sb.add(root, 'lynx release train ships fridays', { createdBy: 'controller-alpha' });
    const cur = await sb.add(root, 'lynx release train ships tuesdays', { createdBy: 'controller-beta', supersedes: [old.id] });
    const stored = await loadRecords(root, { homeDir: sb.home });
    const oldStored = stored.find((r) => r.id === old.id);
    expect(oldStored).toMatchObject({ created_by: 'controller-alpha', status: 'archived', superseded_by: cur.id, reason: 'superseded' });
    expect(stored.find((r) => r.id === cur.id)).toMatchObject({ created_by: 'controller-beta', supersedes: [old.id] });
    const d = await diagnoseRecall('lynx release train', { projectRoot: root, projectId: await idOf(root), homeDir: sb.home, now: 1 });
    expect(d.excluded.superseded).toEqual([{ id: old.id, supersededBy: cur.id, reason: 'superseded', replacedByCreator: 'controller-beta' }]);
  });

  // V5-17 #224
  it('a backup restored into another worker store keeps creator, evidence, trust tier, fingerprint and project binding', async () => {
    sb = makeSandbox('w121-hand-');
    const src = sb.project('a');
    const dst = sb.project('b', 'other');
    const ev = [{ kind: 'file', locator: 'docs/hand.md', observed_at: 5, fingerprint: 'sha1:abc', trust_tier: 'verified' }];
    const rec = await sb.add(src, 'handoff rule uses the ibex ledger', { createdBy: 'worker-9', evidence: ev });
    const { backupDir } = await createBackup({ projectRoot: src, homeDir: sb.home, includeUser: false });
    const res = await restoreBackup(backupDir, { projectRoot: dst, homeDir: sb.home });
    expect(res.restored).toBeGreaterThan(0);
    const before = (await loadRecords(src, { homeDir: sb.home })).find((r) => r.id === rec.id);
    const after = (await loadRecords(dst, { homeDir: sb.home })).find((r) => r.id === rec.id);
    expect(after).toBeTruthy();
    for (const field of ['created_by', 'evidence', 'trust_tier', 'source_fingerprint', 'project_id', 'created_at', 'scope', 'type']) {
      expect(after[field]).toEqual(before[field]);
    }
    expect(after.created_by).toBe('worker-9');
    expect(after.evidence).toEqual(ev);
  });
});
