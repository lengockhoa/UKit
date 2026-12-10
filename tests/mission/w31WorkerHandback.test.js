// Wave 3 (N=1): V5-06 scoped worker guidance and handback: the brief markers a worker receives, what its result
// may claim, and how integration and review turn it into a verified result or a precise outstanding prerequisite.
// The fold is host-neutral: Claude Code / omp feed it from hooks, Codex through the ledger CLI receipts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup, loadGraph, persistGraph } from './_wp3-helpers.js';
import {
  assessIntegration, assessWorkers, buildHandbackRecord, evaluatePlaybookAcceptance, foldPlaybookRun, reviewDispatchHint, reviewObligation,
} from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { candidateOf } from '../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { confirmMutation, intendMutation, readPlan, reconcile, setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

afterEach(cleanRoots);
const brief = (extra = '') => `[ukit-task T-7] [ukit-steps implement, verify] [ukit-scope src/export] ${extra}implement the CSV export`;
const hb = (root, { agentId = 'agent-w1', text = 'done', prompt = brief(), type = 'feature-implementer', resp = {} } = {}) => buildHandbackRecord({
  toolInput: { subagent_type: type, prompt }, toolResponse: { agentId, content: [{ type: 'text', text }], ...resp }, projectRoot: root,
});
const write = (root, rel, text = 'x') => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
// worker writes `file`, hands back, then the orchestrator runs a root verification
function delegatedRun(root, { file = 'src/export/csv.js', verify = true } = {}) {
  let run = foldPlaybookRun(null, { kind: 'write', success: true, file, agentId: 'agent-w1', contentSha: 'abc' }, { seq: 1 });
  run = foldPlaybookRun(run, { kind: 'handback', toolUseId: 'tu-1', success: true, handback: hb(root) }, { seq: 2 });
  if (verify) run = foldPlaybookRun(run, { kind: 'verification', success: true, command: 'npx vitest run tests/export', verdict: { kind: 'test-verified' } }, { seq: 3 });
  return run;
}

describe('what a worker receives', () => {
  // V5-06 #104
  it('the task identifier and assigned step ids in the brief survive into the worker result', () => {
    const root = mkRoot();
    const h = hb(root);
    expect(h).toMatchObject({ taskBinding: 'marker', markerTaskId: 'T-7', assignedSteps: ['implement', 'verify'], scope: ['src/export'] });
    const unmarked = hb(root, { prompt: 'implement the CSV export' });
    expect(unmarked).toMatchObject({ taskBinding: 'live-state', markerTaskId: null, assignedSteps: [], scope: [] });
  });
  // V5-06 #105
  it('the scope in the brief is the exclusion boundary: writes outside it are reported against the worker', () => {
    const root = mkRoot();
    let run = foldPlaybookRun(null, { kind: 'write', success: true, file: 'src/export/csv.js', agentId: 'agent-w1' }, { seq: 1 });
    run = foldPlaybookRun(run, { kind: 'write', success: true, file: 'src/auth/login.js', agentId: 'agent-w1' }, { seq: 2 });
    run = foldPlaybookRun(run, { kind: 'handback', toolUseId: 'tu-1', success: true, handback: hb(root) }, { seq: 3 });
    expect(assessWorkers(run).outOfScope).toEqual(['src/auth/login.js']);
  });
});

describe('what a worker result may claim', () => {
  // V5-06 #90
  it('accepted work stays attributable to the agent and operation that produced it; a redelivery is a no-op', () => {
    const root = mkRoot();
    let run = delegatedRun(root, { verify: false });
    run = foldPlaybookRun(run, { kind: 'handback', toolUseId: 'tu-1', success: true, handback: hb(root) }, { seq: 9 });
    expect(run.handbacks).toHaveLength(1);
    expect(run.duplicates).toBe(1);
    expect(run.handbacks[0]).toMatchObject({ key: 't:tu-1', agentId: 'agent-w1', attribution: 'native', seq: 2 });
    expect(Object.keys(run.workers['agent-w1'].files)).toEqual(['src/export/csv.js']);
  });
  // V5-06 #217
  it('a host that cannot attribute worker effects keeps an explicit unsupported status', () => {
    const root = mkRoot();
    const noId = buildHandbackRecord({ toolInput: { agent: 'feature-implementer', prompt: brief() }, toolResponse: { result: 'All tests pass.' }, projectRoot: root });
    expect(noId).toMatchObject({ agentId: null, attribution: 'unsupported', claimedPass: true });
    // an omp async spawn ACK is not a result at all
    expect(buildHandbackRecord({ toolInput: { agent: 'feature-implementer', prompt: 'x' }, toolResponse: { details: { async: { state: 'running' } } } })).toBeNull();
    let run = foldPlaybookRun(null, { kind: 'handback', toolUseId: 'tu-9', success: true, handback: noId }, { seq: 1 });
    expect(assessWorkers(run)).toMatchObject({ unobservable: 1, evidenced: false });
    run = foldPlaybookRun(run, { kind: 'verification', success: true, command: 'npx vitest run', verdict: { kind: 'test-verified' } }, { seq: 2 });
    const acc = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, contractEvidence: { required: [], missing: [] } });
    expect(acc.unsupported).toContain('worker-attribution');
    expect(acc.verdict).not.toBe('PASS');
  });
  // V5-06 #446
  it('the requested and observed model and effort are recorded separately and the observed side stays null when unreported', () => {
    const root = mkRoot();
    const asked = buildHandbackRecord({ toolInput: { subagent_type: 'feature-implementer', prompt: brief(), model: 'sonnet', effort: 'high' }, toolResponse: { agentId: 'agent-w1', content: 'done', totalDurationMs: 1200 }, projectRoot: root });
    expect(asked).toMatchObject({ requested: { model: 'sonnet', effort: 'high' }, observed: { model: null, effort: null }, durationMs: 1200, outcome: 'completed' });
    const failed = buildHandbackRecord({ toolInput: { subagent_type: 'feature-implementer', prompt: brief() }, toolResponse: { agentId: 'agent-w1', is_error: true, content: 'crash' }, success: true });
    expect(failed.outcome).toBe('failed');
  });
});

describe('handing the result to the next caller', () => {
  // V5-06 #108
  it('integration hands back either verified or the precise outstanding prerequisite', () => {
    const root = mkRoot();
    write(root, 'src/export/csv.js');
    expect(assessIntegration(delegatedRun(root), { cwd: root })).toMatchObject({ status: 'verified', reasons: [], command: 'npx vitest run tests/export' });
    expect(assessIntegration(delegatedRun(root, { verify: false }), { cwd: root })).toMatchObject({ status: 'pending', reasons: ['no-integration-verification'] });
    expect(assessIntegration(delegatedRun(root, { file: 'src/export/gone.js' }), { cwd: root })).toMatchObject({ status: 'missing', reasons: ['missing-from-integration:src/export/gone.js'] });
  });
  // V5-06 #111
  it('an edit between the verification decision and handoff makes the verified result stale', () => {
    const root = mkRoot();
    write(root, 'src/export/csv.js');
    const run = foldPlaybookRun(delegatedRun(root), { kind: 'write', success: true, file: 'src/export/csv.js' }, { seq: 4 });
    expect(assessIntegration(run, { cwd: root })).toMatchObject({ status: 'stale', reasons: ['edited-after-verification'] });
    // a bookkeeping write (WORKLOG/STATUS) is not a change to the verified candidate
    const book = foldPlaybookRun(delegatedRun(root), { kind: 'write', success: true, file: 'docs/WORKLOG.md' }, { seq: 4 });
    const bookRun = foldPlaybookRun(delegatedRun(root), { kind: 'write', success: true, file: 'docs/WORKLOG.md' }, { seq: 4, bookkeeping: true });
    expect(assessIntegration(book, { cwd: root }).status).toBe('stale');
    expect(assessIntegration(bookRun, { cwd: root }).status).toBe('verified');
  });
  // V5-06 #124
  it('the review dispatch names the rule that caused it and the review counts only after the last change', () => {
    const root = mkRoot();
    write(root, 'src/export/csv.js');
    const run = delegatedRun(root);
    const decision = { action: 'independent-review', namedCheck: 'risk: auth surface touched', signalsHit: [] };
    const hint = reviewDispatchHint({ decision, workers: assessWorkers(run), integration: assessIntegration(run, { cwd: root }) });
    expect(hint).toMatchObject({ subagent_type: 'code-reviewer', reason: 'risk: auth surface touched' });
    expect(reviewDispatchHint({ decision: { action: 'finish' }, workers: assessWorkers(run), integration: assessIntegration(run, { cwd: root }) })).toBeNull();
    const reviewed = foldPlaybookRun(run, { kind: 'handback', toolUseId: 'rv', success: true, handback: hb(root, { agentId: 'agent-rv', type: 'code-reviewer', text: 'Verdict: APPROVED' }) }, { seq: 5 });
    expect(reviewObligation(reviewed, decision)).toMatchObject({ satisfied: true, state: 'approved' });
    const edited = foldPlaybookRun(reviewed, { kind: 'write', success: true, file: 'src/export/csv.js' }, { seq: 6 });
    expect(reviewObligation(edited, decision)).toMatchObject({ satisfied: false, state: 'review-stale' });
  });
});

describe('reuse and reconcile', () => {
  // V5-06 #97
  it('evidence on unchanged content is reused after the verified diff is committed', async () => {
    const c = await setup();
    const git = (...a) => execFileSync('git', a, { cwd: c.projectRoot, stdio: 'ignore' });
    git('init', '-q'); git('config', 'user.email', 't@t'); git('config', 'user.name', 't');
    write(c.projectRoot, 'src/a.js', 'v1'); git('add', 'src/a.js'); git('commit', '-qm', 'base');
    write(c.projectRoot, 'src/a.js', 'v2');
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Change a.' });
    const g = await loadGraph(c);
    const rq = g.addRequirement({ promptId: r.prompt.promptId, text: 'Change a.' });
    const t = g.addTask({ reqIds: [rq.id], title: 'a', paths: ['src/a.js'] });
    g.recordEvidence(g.addAc({ taskId: t.id, reqId: rq.id }).id, { kind: 'test', ref: 'vitest#a', candidate: candidateOf(c.projectRoot) });
    await persistGraph(g, c);
    git('commit', '-qam', 'verified change');
    const check = () => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect((await check()).verdict).toBe('closable');
    write(c.projectRoot, 'src/a.js', 'v3');
    expect((await check()).stale).toEqual([{ id: rq.id, files: [], reason: 'candidate-changed' }]);
  });
  // V5-06 #452
  it('an uncertain operation is reconciled with the destination before its effect is repeated', async () => {
    const c = await setup();
    const P = { projectRoot: c.projectRoot, missionId: c.missionId };
    await setPlan({ ...P, objective: 'ship', milestones: [{ id: 'm1', title: 'push' }] });
    await intendMutation({ ...P, id: 'tag-1', action: 'git tag v1.0.0', target: 'origin', head: 'aaaaaaaa1' });
    expect(await intendMutation({ ...P, id: 'tag-1', action: 'git tag v1.0.0' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    const rc = reconcile(readPlan(c.projectRoot, c.missionId), { head: 'bbbbbbbb2' });
    expect(rc.mismatches[0]).toMatch(/tag-1 .*no receipt; HEAD moved since the intent .*it probably happened/);
    expect(await confirmMutation({ ...P, id: 'never-intended', outcome: 'success' })).toEqual({ ok: false, reason: 'unknown-mutation' });
    await confirmMutation({ ...P, id: 'tag-1', outcome: 'success', ref: 'origin/v1.0.0' });
    expect(await intendMutation({ ...P, id: 'tag-1', action: 'git tag v1.0.0' })).toEqual({ ok: false, reason: 'already-done' });
  });
});
