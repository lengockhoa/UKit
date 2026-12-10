// Wave 3 (N=1): V5-06 mandatory / conditional / advisory effects, evidence scope and closure obligations.
// closureCheck backs `ukit mission close-check` (Codex) and the Stop hook (Claude Code / omp); the acceptance evaluator is host-neutral.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  addEvidence, explainMissing, grantRelease, guardCommand, intendMutation, nextStep, publishDecision, readPlan, reconcile,
  recordRelease, setCandidate, setPlan, setPlanBlocker, startJob, updateMilestone,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import {
  evaluatePlaybookAcceptance, FEATURE_UNMAPPED_MD_STEPS, resolveStepEffort,
} from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

afterEach(cleanRoots);
const FEATURE = 'feature-implementation';
const check = (c) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
const P = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const write = (c, rel, text) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };

// one prompt -> one requirement -> one task with one AC; evidence is optional so callers control its scope
async function req(c, text, evidence = { kind: 'test', ref: 'vitest#1' }, paths = ['src/a.js']) {
  const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
  const g = await loadGraph(c);
  const rq = g.addRequirement({ promptId: r.prompt.promptId, text });
  const t = g.addTask({ reqIds: [rq.id], title: 'impl', paths });
  const ac = g.addAc({ taskId: t.id, reqId: rq.id });
  const accepted = evidence ? g.recordEvidence(ac.id, evidence) : null;
  const rejection = g.lastRejection;
  await persistGraph(g, c);
  return { rq, t, ac, accepted, rejection };
}
const ship = (c, extra = {}) => setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'm1', title: 'build' }, { id: 'm2', title: 'publish' }], ...extra });

describe('mandatory, conditional and advisory rules have different effects', () => {
  // V5-06 #82
  it('a mandatory step blocks, an active conditional gate blocks only when demanded and guidance never blocks', () => {
    const base = { playbookId: FEATURE, contractEvidence: { required: [], missing: [] } };
    expect(evaluatePlaybookAcceptance(base).verdict).toBe('PASS');
    const mandatory = evaluatePlaybookAcceptance({ ...base, requiredSteps: ['implement', 'verify'], missingSteps: ['verify'] });
    expect(mandatory).toMatchObject({ verdict: 'NOT_PASS', reasons: ['missing-required-step:verify'] });
    const gate = evaluatePlaybookAcceptance({ ...base, contractEvidence: { required: ['impact-evidence'], missing: ['impact-evidence'] } });
    expect(gate.verdict).toBe('NOT_PASS');
    expect(gate.reasons).toEqual(['contract-evidence-missing:impact-evidence']);
    expect(gate.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: 'missing' }]);
    // guidance steps (1 and 3) are reported but never turn into reasons
    const guidance = evaluatePlaybookAcceptance(base);
    expect(guidance.coverage.guidance).toEqual([1, 3]);
    expect(guidance.reasons).toEqual([]);
  });
  // V5-06 #92
  it('required action, optional guidance and inapplicability produce three observably different outcomes', () => {
    const required = evaluatePlaybookAcceptance({ playbookId: FEATURE, missingSteps: ['implement'], contractEvidence: { required: [], missing: [] } });
    const guidanceOnly = evaluatePlaybookAcceptance({ playbookId: FEATURE, contractEvidence: { required: [], missing: [] } });
    const otherPlaybook = evaluatePlaybookAcceptance({ playbookId: 'bug-fix', missingSteps: ['implement'] });
    expect([required.verdict, guidanceOnly.verdict, otherPlaybook.verdict]).toEqual(['NOT_PASS', 'PASS', 'NOT_APPLICABLE']);
    expect(otherPlaybook).toMatchObject({ applicable: false, reasons: [] });
    expect(guidanceOnly.coverage.advisory).toMatch(/never block and never count as verified/);
  });
  // V5-06 #224
  it('a context-specific rule that does not apply keeps an explicit inapplicability status and basis', () => {
    const notDemanded = evaluatePlaybookAcceptance({ playbookId: FEATURE, contractEvidence: { required: ['tests'], missing: [] } });
    expect(notDemanded.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: 'not-applicable' }]);
    expect(notDemanded.verdict).toBe('PASS');
    const demanded = evaluatePlaybookAcceptance({ playbookId: FEATURE, contractEvidence: { required: ['impact-evidence'], missing: [] } });
    expect(demanded.coverage.conditional[0].status).toBe('verified');
    expect(FEATURE_UNMAPPED_MD_STEPS.find((m) => m.mdStep === 6).basis).toMatch(/otherwise the route named no surface/);
  });
  // V5-06 #95
  it('an obligation an adapter cannot observe stays UNVERIFIED with the gap named, never PASS', () => {
    const args = { playbookId: FEATURE, delegationRequired: true, contractEvidence: { required: [], missing: [] }, run: { inlineWrites: 0 } };
    expect(evaluatePlaybookAcceptance({ ...args, host: 'codex' })).toMatchObject({ verdict: 'UNVERIFIED', unsupported: ['executor-attribution'] });
    expect(evaluatePlaybookAcceptance({ ...args, host: 'omp' })).toMatchObject({ verdict: 'UNVERIFIED', unsupported: ['executor-attribution'] });
    // where it is observable the same input is a real failure, not a gap
    expect(evaluatePlaybookAcceptance({ ...args, host: 'claude-code', run: { inlineWrites: 2 } })).toMatchObject({ verdict: 'NOT_PASS', reasons: ['delegation-required-not-performed'] });
    // an unknown route contract is also a named gap
    expect(evaluatePlaybookAcceptance({ playbookId: FEATURE })).toMatchObject({ verdict: 'UNVERIFIED', unsupported: ['contract-evidence-unknown'] });
  });
  // V5-06 #133
  it('host effort binding differences are preserved: Codex suppresses high effort instead of faking it', () => {
    const step = { complexity: 'high' };
    expect(resolveStepEffort(step, { host: 'claude-code' })).toMatchObject({ effort: 'high', binding: 'dispatch-param', suppressed: false });
    expect(resolveStepEffort(step, { host: 'omp' })).toMatchObject({ effort: 'high', binding: 'dispatch-param' });
    expect(resolveStepEffort(step, { host: 'codex' })).toEqual({ effort: 'medium', binding: 'none', justified: true, suppressed: true });
    expect(resolveStepEffort({}, { host: 'claude-code' })).toMatchObject({ effort: 'medium', justified: false });
  });
});

describe('evidence scope keeps obligations honest', () => {
  // V5-06 #325
  it('wrong-scope or stale evidence leaves the obligation open', async () => {
    const foreign = await setup();
    const f = await req(foreign, 'Add the export button.', { kind: 'test', ref: 'vitest#x', missionId: 'other-mission' });
    expect(f).toMatchObject({ accepted: false, rejection: 'foreign-mission' });
    expect((await check(foreign)).unverified).toEqual([{ id: f.rq.id, reason: 'unverified-ac' }]);

    const stale = await setup();
    write(stale, 'src/a.js', 'v1');
    const s = await req(stale, 'Add the export button.', { kind: 'test', ref: 'vitest#a', files: ['src/a.js'] });
    expect((await check(stale)).verdict).toBe('closable');
    write(stale, 'src/a.js', 'v2');
    const r = await check(stale);
    expect(r.verdict).toBe('not-closable');
    expect(r.stale).toEqual([{ id: s.rq.id, files: ['src/a.js'] }]);

    const cand = await setup();
    const k = await req(cand, 'Add the export button.', { kind: 'test', ref: 'vitest#c', candidate: { head: 'old-head', dirtySha: 'abc' } });
    expect((await check(cand)).stale).toEqual([{ id: k.rq.id, files: [], reason: 'candidate-changed' }]);
  });
  // V5-06 #126
  it('one trusted file-bound evidence covers two obligations and goes stale for both together', async () => {
    const c = await setup();
    write(c, 'src/btn.js', 'v1');
    const a = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text: 'Add the export button.' });
    const b = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text: 'Add the import button.' });
    const g = await loadGraph(c);
    const r1 = g.addRequirement({ promptId: a.prompt.promptId, text: 'Add the export button.' });
    const r2 = g.addRequirement({ promptId: b.prompt.promptId, text: 'Add the import button.' });
    const t = g.addTask({ reqIds: [r1.id, r2.id], title: 'buttons', paths: ['src/btn.js'] });
    const ev = { kind: 'test', ref: 'vitest#buttons', files: ['src/btn.js'] };
    for (const reqId of [r1.id, r2.id]) expect(g.recordEvidence(g.addAc({ taskId: t.id, reqId }).id, ev)).toBe(true);
    await persistGraph(g, c);
    expect(await check(c)).toMatchObject({ verdict: 'closable', requirements: { total: 2, satisfied: 2 } });
    write(c, 'src/btn.js', 'v2');
    expect((await check(c)).stale.map((x) => x.id).sort()).toEqual([r1.id, r2.id].sort());
  });
  // V5-06 #450
  it('proof from independent unaffected work stays valid when a sibling file changes', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'a1');
    write(c, 'src/b.js', 'b1');
    const A = await req(c, 'Add the export button.', { kind: 'test', ref: 'vitest#a', files: ['src/a.js'] }, ['src/a.js']);
    const B = await req(c, 'Add the import button.', { kind: 'test', ref: 'vitest#b', files: ['src/b.js'] }, ['src/b.js']);
    write(c, 'src/a.js', 'a2');
    const r = await check(c);
    expect(r.stale.map((x) => x.id)).toEqual([A.rq.id]);
    expect(r.requirements.satisfied).toBe(1);
    expect(r.stale.map((x) => x.id)).not.toContain(B.rq.id);
  });
  // V5-06 #125
  it('a recorded check is bound to the current mission, task revision, candidate and executed files', async () => {
    const c = await setup();
    write(c, 'src/a.js', 'v1');
    const { ac } = await req(c, 'Add the export button.', { kind: 'test', ref: 'vitest#bind', files: ['src/a.js'], candidate: { head: null, dirtySha: null } });
    const g = await loadGraph(c);
    const rec = g.state.acs[ac.id].evidence[0];
    expect(rec).toMatchObject({ missionId: c.missionId, taskRevision: 1, candidate: { head: null, dirtySha: null }, files: ['src/a.js'] });
    expect(rec.hashes['src/a.js']).toMatch(/^[0-9a-f]{40}$/);
    // the binding is what invalidates it: same evidence, changed executed file -> not verified anymore
    write(c, 'src/a.js', 'v2');
    expect((await check(c)).stale[0].files).toEqual(['src/a.js']);
  });
  // V5-06 #93
  it('a gate decision is valid only for the candidate it was recorded on', async () => {
    const c = await setup();
    await ship(c);
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    for (const kind of ['release-verify', 'review']) await addEvidence({ ...P(c), kind, ref: `${kind}.json` });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    await setCandidate({ ...P(c), id: 'cand-2', version: '1.0.0' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0' })).toEqual({ decision: 'not-eligible', missing: ['release-verify', 'review'] });
  });
  // V5-06 #448
  it('a result from an earlier candidate keeps its scope and is named as superseded, not reused', async () => {
    const c = await setup();
    await ship(c);
    await setCandidate({ ...P(c), id: 'worker-cand-1111', version: '1.0.0' });
    await addEvidence({ ...P(c), kind: 'review', ref: 'review.md' });
    await setCandidate({ ...P(c), id: 'integrated-cand-2222', version: '1.0.0' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(st.evidence.find((x) => x.kind === 'review')).toMatchObject({ candidate: 'worker-cand-1111', stale: true });
    expect(explainMissing(st, { version: '1.0.0' })).toEqual(['release-verify: none recorded', 'review: bound to superseded candidate worker-cand-1111, current is integrated-cand-2222']);
  });
  // V5-06 #138
  it('a mismatched candidate identity is a reconcile item before any recorded result is used', async () => {
    const c = await setup();
    await ship(c);
    await setCandidate({ ...P(c), id: 'aaaaaaaaaaaa1', version: '1.0.0' });
    const rc = reconcile(readPlan(c.projectRoot, c.missionId), { candidate: 'bbbbbbbbbbbb2' });
    expect(rc.mismatches).toEqual(['candidate changed (aaaaaaaaaaaa -> bbbbbbbbbbbb)']);
    expect(rc.actions[0]).toMatch(/become stale; rerun required verification\/review/);
    expect(reconcile(readPlan(c.projectRoot, c.missionId), { candidate: 'aaaaaaaaaaaa1' }).mismatches).toEqual([]);
  });
});

describe('closure obligations by task kind', () => {
  // V5-06 #285
  it('a developer-only task closes on its own proof; adding a publish request is what creates the obligation', async () => {
    const c = await setup();
    await req(c, 'Add the export button to the report page.');
    const dev = await check(c);
    expect(dev).toMatchObject({ verdict: 'closable', status: 'ok' });
    expect(dev.release).toBeUndefined();
    await req(c, 'Then publish it to npm.');
    expect((await check(c)).release).toMatchObject({ code: 'release-receipt-missing' });
  });
  // V5-06 #405
  it('a skill or playbook result never synthesizes the omitted release receipt', async () => {
    const c = await setup();
    await req(c, 'Fix the parser and publish to npm.');
    await ship(c);
    await addEvidence({ ...P(c), kind: 'playbook-reply', ref: 'release:reply', summary: 'Published 1.0.0 to npm' });
    await addEvidence({ ...P(c), kind: 'skill-result', ref: 'release-skill', summary: 'npm publish done' });
    await updateMilestone({ ...P(c), id: 'm2', status: 'done', note: 'published', evidenceRefs: ['npm@1.0.0'] });
    await intendMutation({ ...P(c), id: 'pub', action: 'npm publish', target: 'registry' });
    const r = await check(c);
    expect(r.verdict).toBe('not-closable');
    expect(r.release).toMatchObject({ code: 'release-receipt-missing', unreceipted: 'pub' });
    // only the real receipt path moves it on
    await recordRelease({ ...P(c), version: '1.0.0', verifiedRef: 'post-publish.json' });
    expect((await check(c)).release).toBeUndefined();
  });
  // V5-06 #87
  it('an owner STOP holds independently of fully verified ACs and of every release gate', async () => {
    const c = await setup();
    await req(c, 'Add the export button.');
    expect((await check(c)).verdict).toBe('closable');
    await ship(c);
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    for (const kind of ['release-verify', 'review']) await addEvidence({ ...P(c), kind, ref: `${kind}.json` });
    expect(guardCommand('npm publish', { st: readPlan(c.projectRoot, c.missionId) })).toMatchObject({ allowed: true });
    await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text: 'stop', ownerStop: true });
    const r = await check(c);
    expect(r).toMatchObject({ verdict: 'not-closable', status: 'stopped' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.0' }).decision).toBe('stopped');
    expect(guardCommand('git commit -m x', { st })).toEqual({ allowed: false, kind: 'git', reason: 'owner-stop' });
  });
  // V5-06 #403
  it('an independently restricted publish stays gated even when the work is verified', async () => {
    const c = await setup();
    await req(c, 'Add the export button.');
    await ship(c);
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    const st = readPlan(c.projectRoot, c.missionId);
    expect((await check(c)).verdict).toBe('closable');
    expect(guardCommand('npm publish --access public', { st })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-verify', 'review'] });
    expect(guardCommand('yarn test', { st })).toEqual({ allowed: true, kind: null });
  });
  // V5-06 #459
  it('a genuine outstanding prerequisite is reported with its exact next safe condition', async () => {
    const c = await setup();
    await ship(c);
    await setPlanBlocker({ ...P(c), id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'npm login as the package owner' });
    const st = readPlan(c.projectRoot, c.missionId);
    const n = nextStep(st);
    expect(n.kind).toBe('blocked');
    expect(n.blockers).toEqual([expect.objectContaining({ id: 'npm-auth', cause: 'npm credential missing', prerequisite: 'npm login as the package owner' })]);
  });
  // V5-06 #470
  it('independent preparation continues while a milestone waits on a missing approval', async () => {
    const c = await setup();
    await ship(c);
    await setPlanBlocker({ ...P(c), id: 'grant', cause: 'publish approval pending', prerequisite: 'owner grant', milestone: 'm2' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId))).toMatchObject({ kind: 'milestone', milestone: 'm1' });
    await updateMilestone({ ...P(c), id: 'm1', status: 'done' });
    expect(nextStep(readPlan(c.projectRoot, c.missionId)).kind).toBe('blocked');
  });
  // V5-06 #454
  it('a pending job on one milestone does not stop independent eligible verification', async () => {
    const c = await setup();
    await setPlan({ ...P(c), objective: 'ship', milestones: [{ id: 'verify', title: 'unit tests' }, { id: 'review', title: 'independent review' }] });
    await startJob({ ...P(c), jobId: 'j-review', kind: 'review', blocks: 'review' });
    const n = nextStep(readPlan(c.projectRoot, c.missionId));
    expect(n.kind).toBe('await-job');
    expect(n.ready).toEqual({ milestone: 'verify', action: 'Start verify: unit tests' });
  });
  // V5-06 #345
  it('a duplicate activation does not launch a second identical verification job', async () => {
    const c = await setup();
    await ship(c);
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    expect((await startJob({ ...P(c), jobId: 'v1', kind: 'release-verify' })).ok).toBe(true);
    expect(await startJob({ ...P(c), jobId: 'v2', kind: 'release-verify' })).toEqual({ ok: false, reason: 'already-running' });
    expect(await startJob({ ...P(c), jobId: 'v1', kind: 'release-verify' })).toEqual({ ok: false, reason: 'duplicate-job-id' });
    expect(readPlan(c.projectRoot, c.missionId).jobs.map((j) => j.jobId)).toEqual(['v1']);
  });
  // V5-06 #469
  it('an existing grant is reused only while the exact action, version and candidate still match', async () => {
    const c = await setup();
    await ship(c);
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    for (const kind of ['release-verify', 'review']) await addEvidence({ ...P(c), kind, ref: `${kind}.json` });
    await grantRelease({ ...P(c), version: '1.0.0', by: 'owner' });
    const gates = ['release-verify', 'review', 'release-grant'];
    const st = readPlan(c.projectRoot, c.missionId);
    expect(publishDecision(st, { version: '1.0.0', requiredEvidence: gates }).decision).toBe('eligible');
    expect(publishDecision(st, { version: '1.0.1', requiredEvidence: gates })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    expect(explainMissing(st, { version: '1.0.1', requiredEvidence: gates })).toEqual(['release-grant: granted for publish@1.0.0, not publish@1.0.1']);
  });
  // V5-06 #471
  it('a source change re-evaluates every proof and the authority bound to the old candidate', async () => {
    const c = await setup();
    await ship(c);
    await setCandidate({ ...P(c), id: 'cand-1', version: '1.0.0' });
    for (const kind of ['release-verify', 'review']) await addEvidence({ ...P(c), kind, ref: `${kind}.json` });
    await grantRelease({ ...P(c), version: '1.0.0' });
    const gates = ['release-verify', 'review', 'release-grant'];
    await setCandidate({ ...P(c), id: 'cand-2', version: '1.0.0' });
    expect(publishDecision(readPlan(c.projectRoot, c.missionId), { version: '1.0.0', requiredEvidence: gates })).toEqual({ decision: 'not-eligible', missing: gates });
  });
});

describe('distinct task states', () => {
  // V5-06 #453
  it('active, waiting, blocked, failed and verified stay distinct and only evidence makes verified', async () => {
    const c = await setup();
    const r = await recordPrompt({ ...P(c), sessionKey: c.sessionKey, text: 'Add the five report exports.' });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text: 'Add the five report exports.' });
    const ids = ['active', 'waiting', 'blocked', 'failed', 'verified'].map((title) => g.addTask({ reqIds: [rq.id], title, paths: [] }).id);
    const acs = ids.map((taskId) => g.addAc({ taskId, reqId: rq.id }).id);
    expect(g.setTaskStatus(ids[0], 'in_progress')).toBe(true);
    expect(g.setTaskStatus(ids[1], 'done_unverified')).toBe(true);
    expect(g.setTaskStatus(ids[2], 'blocked')).toBe(true);
    expect(g.setTaskStatus(ids[3], 'invalidated')).toBe(true);
    expect(g.setTaskStatus(ids[4], 'verified')).toBe(false);
    expect(g.recordEvidence(acs[4], { kind: 'test', ref: 'vitest#5' })).toBe(true);
    await persistGraph(g, c);
    const back = await loadGraph(c);
    expect(ids.map((id) => back.state.tasks[id].status)).toEqual(['in_progress', 'done_unverified', 'blocked', 'invalidated', 'verified']);
    expect(back.isComplete().complete).toBe(false);
    expect((await check(c)).unverified).toEqual([{ id: rq.id, reason: 'unverified-ac' }]);
  });
});
