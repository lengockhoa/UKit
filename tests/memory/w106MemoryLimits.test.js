// @test-size medium
// Wave 10 (N=6) V5-17: bounded worker context, interrupted migration, source/packaged policy parity and earlier stored
// records. Temp dirs + temp HOME only.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeSandbox } from './w92Harness.js';
import { getContextInjection, search } from '../../src/core/memory/retrieval.js';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { needsMigration, runMigration } from '../../src/core/memory/migrate.js';
import { loadRecords } from '../../src/core/memory/storeV2.js';
import * as srcPolicy from '../../src/core/memory/policy.js';
import * as shipped from '../../template_project/.claude/ukit/runtime/memory-policy.mjs';

let sb;
afterEach(() => { vi.restoreAllMocks(); sb?.cleanup(); sb = null; });
const idOf = async (root) => (await resolveProjectIdentity(root, { homeDir: sb.home })).projectId;

describe('w106 V5-17 bounded context, interruption, parity, earlier data', () => {
  // V5-17 #304
  it('a worker assignment with a small limit gets a bounded context that is smaller than the unbounded one', async () => {
    sb = makeSandbox('w106-bound-');
    const root = sb.project('a');
    for (let i = 0; i < 12; i++) await sb.add(root, `cobalt pipeline rule number ${i} requires the shared fixture ${'detail '.repeat(20)}`);
    for (let i = 0; i < 12; i++) await sb.add(root, `unrelated gardening note ${i} about tomato soil`);
    const projectId = await idOf(root);
    const small = await getContextInjection('cobalt pipeline rule', projectId, { projectRoot: root, homeDir: sb.home, limit: 2, maxTokens: 200 });
    const big = await getContextInjection('cobalt pipeline rule', projectId, { projectRoot: root, homeDir: sb.home, limit: 12, maxTokens: 4000 });
    const text = (x) => (typeof x === 'string' ? x : x?.text ?? x?.context ?? JSON.stringify(x));
    expect(text(small).length).toBeGreaterThan(0);
    expect(text(small).length).toBeLessThan(text(big).length);
    expect(((text(small).match(/cobalt pipeline rule number/g)) || []).length).toBeLessThanOrEqual(2);
    expect(((text(big).match(/cobalt pipeline rule number/g)) || []).length).toBeGreaterThan(2);
  });

  // V5-17 #386
  it('an interrupted migration (unreadable source) writes no marker, retries cleanly and never duplicates records', async () => {
    sb = makeSandbox('w106-interrupt-');
    const root = sb.project('a');
    const mem = path.join(root, '.ukit', 'storage', 'memory');
    fs.mkdirSync(path.join(mem, 'projects'), { recursive: true });
    fs.writeFileSync(path.join(mem, 'projects', 'app.json'), JSON.stringify({ id: 'app', conventions: ['interrupt keeps the lemon rule'], decisions: [], patternCandidates: [], updatedAt: 1 }));
    fs.writeFileSync(path.join(mem, 'projects', 'broken.json'), '{trunc');
    await resolveProjectIdentity(root, { homeDir: sb.home });
    const first = await runMigration(root, { homeDir: sb.home });
    expect(first.corruptFiles).toBe(1);
    expect(await needsMigration(root)).toBe(true);
    // the interruption is repaired, the retry completes and the merge is idempotent
    fs.rmSync(path.join(mem, 'projects', 'broken.json'));
    await runMigration(root, { homeDir: sb.home });
    expect(await needsMigration(root)).toBe(false);
    const recs = (await loadRecords(root, { homeDir: sb.home })).filter((r) => r.text.includes('lemon rule'));
    expect(recs).toHaveLength(1);
    await runMigration(root, { homeDir: sb.home });
    expect((await loadRecords(root, { homeDir: sb.home })).filter((r) => r.text.includes('lemon rule'))).toHaveLength(1);
  });

  // V5-17 #445
  it('the source policy and the shipped runtime mirror reach the same version and verdicts', () => {
    expect(shipped.POLICY_VERSION).toBe(srcPolicy.POLICY_VERSION);
    const now = 1_700_000_000_000;
    const base = { id: 'm', type: 'project_rule', scope: 'repo', status: 'active', project_id: 'prj_a', valid_until: null, provenance: 'manual' };
    for (const [rec, ctx] of [
      [base, { projectId: 'prj_a', now }],
      [base, { projectId: 'prj_b', now }],
      [{ ...base, status: 'stale' }, { projectId: 'prj_a', now }],
      [{ ...base, scope: 'task' }, { projectId: 'prj_a', now }],
      [{ ...base, valid_until: now - 1 }, { projectId: 'prj_a', now }],
    ]) expect(shipped.eligible(rec, ctx, {})).toEqual(srcPolicy.eligible(rec, ctx, {}));
  });

  // V5-17 #56
  it('records stored by an earlier build without evidence, revision or trust fields still search and stay project-bound', async () => {
    sb = makeSandbox('w106-earlier-');
    const root = sb.project('a');
    const rec = await sb.add(root, 'earlier build stored the plum rule');
    const file = path.join(root, '.ukit', 'storage', 'memory', 'v2', 'records.json');
    const store = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const r of store.records) { delete r.evidence; delete r.revision; delete r.trust_tier; delete r.supersedes; delete r.superseded_by; }
    fs.writeFileSync(file, JSON.stringify(store));
    const projectId = await idOf(root);
    const hits = await search('plum rule', 'all', 5, { projectRoot: root, projectId, homeDir: sb.home, now: Date.now() });
    expect(hits.map((h) => h.id)).toEqual([rec.id]);
    expect(await search('plum rule', 'all', 5, { projectRoot: root, projectId: 'prj_other', homeDir: sb.home, now: Date.now() })).toEqual([]);
  });
});
