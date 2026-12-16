// @test-size medium
// b26 lane D, family 14: one material input of X changes, the state that depends on it is invalidated, and an unaffected
// sibling record stays usable and byte-identical (compared by sha256 digest). Real mission runtime / route accept path. 3 cases.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph } from '../../mission/_wp3-helpers.js';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { mutateGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { closureCheck } from '../../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { acquireController, releaseController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { setPlan, setCandidate, addEvidence, recordDecision, decisionValidity, readPlan, publishDecision, intendMutation, confirmMutation, reconcile } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { applyRouteDecisionAccept, writeAcceptCachedResult, ACCEPT_KEY } from '../../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const MASTER = 'Add a CSV export to the reports page.\nAdd an audit log viewer to the admin page.';
const STEER = 'Update the CSV export on the reports page to use semicolons.';
const digest = (v) => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');
const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const send = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const record = (c, acId, ref) => mutateGraph(lib(c), (g) => g.recordEvidence(acId, { kind: 'test', ref }));
// route accept path: the real dispatcher over the real accept cache under <root>/.ukit/storage/cache
const CFG = (preferences) => ({ decisionPlane: { enabled: true, stage: 'default', accept: { enabled: true, ...(preferences ? { preferences } : {}) } } });
const ans = (value, probabilities) => ({ status: 'accepted', contractVersion: 'c1', observedModel: 'stub-model', answers: [{ decisionKey: ACCEPT_KEY, value, confidence: probabilities[value], validationStatus: 'valid', probabilities }] });
const CONFIDENT = { review: 0.9, mutation: 0.05, informational: 0.05 };
const TIE = { investigation: 0.46, review: 0.45, mutation: 0.05 };
async function route(root, prompt, config) {
  const rs = { intent: { kind: 'mutation' }, riskFloor: { floor: 'normal' } };
  const outcome = applyRouteDecisionAccept({ rootDir: root, config, routeSummary: rs, promptText: prompt });
  await outcome?.logged;
  return { kind: rs.intent.kind, outcome };
}
const cacheEntries = (root) => JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'cache', 'accept-decisions.json'), 'utf8')).entries;

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('family 14: valid unaffected state stays usable when a material input changes', () => {
  it('[V5-03:274] steering, a changed owner default and a changed repository release policy each invalidate only their dependants; unaffected proof, decisions and cached answers stay byte-identical', async () => {
    const c = await setup('s1');
    await send(c, MASTER);
    expect((await setPlan({ ...lib(c), objective: 'reports', milestones: [{ id: 'A', title: 'export' }], releaseGates: ['release-verify', 'review'] })).ok).toBe(true);
    await setCandidate({ ...lib(c), id: 'cand-1', version: '1.0.0' });
    await record(c, 'AC-1', 'csv PASS r1');
    await record(c, 'AC-2', 'viewer PASS');
    await recordDecision({ ...lib(c), id: 'D1', decision: 'comma separator', taskId: 'T-1', reqId: 'R-1' });
    await recordDecision({ ...lib(c), id: 'D2', decision: 'paged viewer', taskId: 'T-2', reqId: 'R-2' });
    await addEvidence({ ...lib(c), kind: 'release-verify', ref: 'rv PASS' });
    await addEvidence({ ...lib(c), kind: 'review', ref: 'APPROVED' });
    const ac2 = digest((await loadGraph(c)).state.acs['AC-2']);
    const d2 = digest(readPlan(c.projectRoot, c.missionId).decisions.find((d) => d.id === 'D2'));
    const ev = digest(readPlan(c.projectRoot, c.missionId).evidence);
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });

    // (1) owner steering on T-1: T-1's proof and decision are invalidated; T-2's are served unchanged
    await send(c, STEER);
    const g = await loadGraph(c);
    expect(g.state.acs['AC-1'].status).toBe('stale');
    expect(digest(g.state.acs['AC-2'])).toBe(ac2);
    const v = await decisionValidity(lib(c));
    expect(v.find((d) => d.id === 'D1')).toMatchObject({ valid: false, reasons: ['task-revised'] });
    expect(v.find((d) => d.id === 'D2')).toMatchObject({ valid: true, reasons: [] });
    expect(digest(readPlan(c.projectRoot, c.missionId).decisions.find((d) => d.id === 'D2'))).toBe(d2);
    expect((await closureCheck({ ...lib(c), sessionKey: 's1' })).audit.find((a) => a.id === 'R-2')).toMatchObject({ outcome: 'satisfied', results: [{ acId: 'AC-2', ref: 'viewer PASS' }] });

    // (2) repository release policy gains a gate: only the new gate is missing; the existing gate evidence still counts unchanged
    expect((await setPlan({ ...lib(c), objective: 'reports', milestones: [{ id: 'A', title: 'export' }], releaseGates: ['release-verify', 'review', 'security-scan'] })).ok).toBe(true);
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['security-scan'] });
    expect(digest(readPlan(c.projectRoot, c.missionId).evidence)).toBe(ev);

    // (3) established owner default changes: the tie that followed it re-resolves, the confident cached answer stays served
    writeAcceptCachedResult(c.projectRoot, 'p-confident', ans('review', CONFIDENT), null);
    writeAcceptCachedResult(c.projectRoot, 'p-tie', ans('investigation', TIE), null);
    const before = cacheEntries(c.projectRoot);
    expect(await route(c.projectRoot, 'p-tie', CFG({ [ACCEPT_KEY]: 'investigation' }))).toMatchObject({ kind: 'investigation', outcome: { reason: 'saved-preference' } });
    expect(await route(c.projectRoot, 'p-tie', CFG({ [ACCEPT_KEY]: 'review' }))).toMatchObject({ kind: 'review', outcome: { reason: 'saved-preference' } });
    expect(await route(c.projectRoot, 'p-confident', CFG({ [ACCEPT_KEY]: 'review' }))).toMatchObject({ kind: 'review', outcome: { applied: true } });
    expect(digest(cacheEntries(c.projectRoot))).toBe(digest(before));
  });

  it('[V5-09:297] a controller takeover and a candidate change re-open only the unreceipted operation; the settled operation keeps its owner and receipt byte-identical', async () => {
    const c = await setup('s1');
    const s1 = { ...lib(c), sessionKey: 's1' };
    expect((await acquireController({ ...s1, ttlMs: 60000 })).generation).toBe(1);
    await setPlan({ ...s1, objective: 'release', milestones: [{ id: 'R', title: 'release' }] });
    await setCandidate({ ...s1, id: 'cand-1', version: '1.0.0' });
    expect((await intendMutation({ ...s1, id: 'op-tag', action: 'git tag v1.0.0', target: 'v1.0.0', head: 'aaaa1111' })).ok).toBe(true);
    expect((await intendMutation({ ...s1, id: 'op-pub', action: 'npm publish', target: 'registry', head: 'aaaa1111' })).ok).toBe(true);
    expect((await confirmMutation({ ...s1, id: 'op-tag', outcome: 'success', ref: 'tag pushed' })).ok).toBe(true);
    const settled = () => readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === 'op-tag');
    const tagDigest = digest(settled());
    expect(settled()).toMatchObject({ status: 'success', by: { session: 's1', generation: 1 }, receiptBy: { session: 's1', generation: 1 } });

    // material inputs change: operation ownership moves to s2 (generation 2) and the candidate the operations were made on is superseded
    expect((await releaseController({ ...s1, generation: 1 })).ok).toBe(true);
    const s2 = { ...lib(c), sessionKey: 's2' };
    expect(await acquireController({ ...s2, ttlMs: 60000 })).toMatchObject({ ok: true, generation: 2, tookOver: true });
    await setCandidate({ ...s2, id: 'cand-2', version: '1.0.1' });

    // the dependent state is invalidated: reconciliation lists the unreceipted publish, made on a superseded candidate
    const rec = reconcile(readPlan(c.projectRoot, c.missionId), { head: 'bbbb2222' });
    expect(rec.mismatches).toHaveLength(1);
    expect(rec.mismatches[0]).toMatch(/^mutation op-pub \(npm publish\) has an intent but no receipt; HEAD moved .*; intent made on superseded candidate cand-1 \(current cand-2\)/);
    // the unaffected settled operation is still served unchanged and still usable: no replay, no re-listing
    expect(digest(settled())).toBe(tagDigest);
    expect(rec.mismatches.join('\n')).not.toContain('op-tag');
    expect(await intendMutation({ ...s2, id: 'op-tag', action: 'git tag v1.0.0' })).toEqual({ ok: false, reason: 'already-done' });
    // the former owner can no longer settle the open operation; the new owner can, and is named on the receipt
    expect(await confirmMutation({ ...s1, id: 'op-pub', outcome: 'absent' })).toMatchObject({ ok: false, controllerHeld: true });
    expect((await confirmMutation({ ...s2, id: 'op-pub', outcome: 'absent', ref: 'registry has no 1.0.0' })).ok).toBe(true);
    expect(readPlan(c.projectRoot, c.missionId).mutations.find((m) => m.id === 'op-pub')).toMatchObject({ status: 'absent', by: { session: 's1', generation: 1 }, receiptBy: { session: 's2', generation: 2 } });
    expect(digest(settled())).toBe(tagDigest);
  });

  it('[V5-14:251] a changed latest owner choice and a new current recommendation re-resolve only their own prompt; another prompt\'s cached answer and the valid default stay served', async () => {
    const c = await setup('s1');
    const root = c.projectRoot;
    writeAcceptCachedResult(root, 'p-one', ans('review', CONFIDENT), null);
    writeAcceptCachedResult(root, 'p-two', ans('investigation', TIE), null);
    const oneKey = Object.keys(cacheEntries(root))[0];
    const one = digest(cacheEntries(root)[oneKey]);
    // baseline: p-one follows its confident recommendation, p-two follows the owner's saved choice on the tie, p-three has no answer
    expect(await route(root, 'p-one', CFG({ [ACCEPT_KEY]: 'investigation' }))).toMatchObject({ kind: 'review', outcome: { applied: true } });
    expect(await route(root, 'p-two', CFG({ [ACCEPT_KEY]: 'investigation' }))).toMatchObject({ kind: 'investigation', outcome: { reason: 'saved-preference' } });
    expect((await route(root, 'p-three', CFG({ [ACCEPT_KEY]: 'investigation' }))).outcome.applied).toBe(false);

    // (1) the latest owner choice changes: p-two re-resolves to it
    expect(await route(root, 'p-two', CFG({ [ACCEPT_KEY]: 'review' }))).toMatchObject({ kind: 'review', outcome: { reason: 'saved-preference' } });
    // (2) the current recommendation for p-two changes (a fresh confident answer replaces only p-two's entry)
    writeAcceptCachedResult(root, 'p-two', ans('mutation', { mutation: 0.9, review: 0.05, informational: 0.05 }), null);
    expect(await route(root, 'p-two', CFG({ [ACCEPT_KEY]: 'review' }))).toMatchObject({ kind: 'mutation' });

    // unaffected: p-one's cached answer is byte-identical and still applied; p-three keeps the deterministic default
    expect(digest(cacheEntries(root)[oneKey])).toBe(one);
    expect(await route(root, 'p-one', CFG({ [ACCEPT_KEY]: 'review' }))).toMatchObject({ kind: 'review', outcome: { applied: true } });
    const three = await route(root, 'p-three', CFG({ [ACCEPT_KEY]: 'review' }));
    expect([three.kind, three.outcome.applied]).toEqual(['mutation', false]);
    expect(Object.keys(cacheEntries(root))).toHaveLength(2);
  });
});
