// b21 lane 5: memory distinguishes owner decisions, verified facts, tentative observations and obsolete guidance;
// explicitly superseded guidance is kept as history, not as current guidance. Temp dirs and temp HOME only.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resolveProjectIdentity } from '../../../src/core/memory/projectIdentity.js';
import { addRecord, loadRecords } from '../../../src/core/memory/storeV2.js';
import { search, expand, getContextInjection } from '../../../src/core/memory/retrieval.js';
import { diagnoseRecall } from '../../../src/core/memory/recallDiagnose.js';

let base; let home; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b21l5-mem-')); home = path.join(base, 'home'); fs.mkdirSync(home); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
function project() { const dir = path.join(base, `p${n++}`); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: path.basename(dir) })); return dir; }
const idOf = async (root, mint = true) => (await resolveProjectIdentity(root, { homeDir: home, mint })).projectId;
const add = async (root, text, extra = {}) => addRecord(root, { type: 'derived_fact', scope: 'repo', text, createdBy: 'tester', projectId: await idOf(root), ...extra }, { homeDir: home });
const ctx = async (root) => ({ projectRoot: root, projectId: await idOf(root, false), homeDir: home, now: 1 });

describe('four kinds of remembered guidance stay distinguishable', () => {
  it('[V5-17:046] owner decision, verified fact, tentative observation and obsolete guidance each come back with a different, correct standing', async () => {
    const root = project();
    const decision = await add(root, 'zeta releases always ship through npm publish', { type: 'project_rule' });
    const fact = await add(root, 'zeta releases build the bundle with esbuild');
    const tentative = await add(root, 'zeta releases may need a node 18 shim', { trustTier: 'legacy-unverified' });
    const draft = await add(root, 'zeta releases seem slow on monday', { trustTier: 'observation' });
    const oldRule = await add(root, 'zeta releases ship through a manual tarball upload', { type: 'project_rule' });
    const newRule = await add(root, 'zeta releases ship through the release script', { type: 'project_rule', supersedes: [oldRule.id] });

    const hits = await search('zeta releases ship npm publish bundle esbuild shim node tarball upload release script', 'all', 10, await ctx(root));
    const byId = Object.fromEntries(hits.map((h) => [h.id, h]));
    // owner decision: a governing project rule.
    expect(byId[decision.id]).toMatchObject({ type: 'project_rule', authority: 'governing', trustTier: 'verified' });
    // verified fact: governing but a derived fact, not a rule.
    expect(byId[fact.id]).toMatchObject({ type: 'derived_fact', authority: 'governing', trustTier: 'verified' });
    // tentative: returned, but explicitly unendorsed and labelled as such where it is injected.
    expect(byId[tentative.id]).toMatchObject({ authority: 'unendorsed', trustTier: 'legacy-unverified' });
    const text = await getContextInjection('zeta releases node shim npm publish', await idOf(root, false), { projectRoot: root, homeDir: home });
    expect(text).toContain('zeta releases may need a node 18 shim (legacy-unverified)');
    expect(text).not.toContain('npm publish (legacy-unverified)');
    // a raw observation-tier note never surfaces as a current fact; the diagnosis names why.
    expect(byId[draft.id]).toBeUndefined();
    // obsolete guidance: not current, only its replacement is; the diagnosis says it was superseded and by what.
    expect(byId[oldRule.id]).toBeUndefined();
    expect(byId[newRule.id]).toMatchObject({ type: 'project_rule', authority: 'governing' });
    const diag = await diagnoseRecall('zeta releases ship manual tarball upload slow monday', await ctx(root));
    expect(diag.excluded.superseded).toContainEqual(expect.objectContaining({ id: oldRule.id, supersededBy: newRule.id, reason: 'superseded' }));
    expect(JSON.stringify(diag.excluded)).toContain('non-authority-trust-tier');
  });
});

describe('explicit supersession keeps history', () => {
  it('[V5-17:084] the superseded guidance is retained and readable as archived history while only the replacement is current; an unrelated record is untouched', async () => {
    const root = project();
    const old = await add(root, 'eta api timeout is five seconds');
    const unrelated = await add(root, 'eta api logs every request id');
    const next = await add(root, 'eta api timeout is thirty seconds', { supersedes: [old.id] });
    // current guidance: only the replacement on this topic.
    const current = (await search('eta api timeout seconds', 'all', 8, await ctx(root))).map((h) => h.id);
    expect(current).toContain(next.id);
    expect(current).not.toContain(old.id);
    const inj = await getContextInjection('eta api timeout seconds', await idOf(root, false), { projectRoot: root, homeDir: home });
    expect(inj).toContain('thirty seconds');
    expect(inj).not.toContain('five seconds');
    // history: still stored, archived, linked to its replacement and readable in full.
    const stored = (await loadRecords(root, { homeDir: home })).find((r) => r.id === old.id);
    expect(stored).toMatchObject({ status: 'archived', superseded_by: next.id, text: 'eta api timeout is five seconds' });
    const hist = await expand(old.id, await ctx(root));
    expect(hist.fullContent).toContain('five seconds');
    expect(hist.hit).toMatchObject({ status: 'archived', supersededBy: next.id, statusReason: 'superseded' });
    // counterfactual: a record nobody superseded stays active and current.
    expect((await loadRecords(root, { homeDir: home })).find((r) => r.id === unrelated.id).status).toBe('active');
  });
});
