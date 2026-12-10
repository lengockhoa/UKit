// Wave 4 (N=2): V5-06 requirement evaluator for the feature-implementation playbook — step conditions, worker
// evidence vs claims, integration currency, review obligation and the final acceptance verdict, folded from the
// same receipts the Claude Code / omp hooks and the Codex CLI ledger record.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  activeFeatureSteps, buildHandbackRecord, sanitizeHandback, foldPlaybookRun, emptyPlaybookRun, assessWorkers,
  assessIntegration, executionMode, playbookReviewInputs, reviewObligation, evaluatePlaybookAcceptance, formatAcceptance,
} from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const dirs = [];
afterEach(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w42-ev-')); dirs.push(d); return d; };
const AID = 'agent-0001';
const hb = (prompt, resp = {}, agent = 'feature-implementer') => buildHandbackRecord({ toolInput: { subagent_type: agent, prompt }, toolResponse: { agentId: AID, content: [{ type: 'text', text: 'all tests passed' }], ...resp } });
const fold = (receipts) => receipts.reduce((run, [r, opts], i) => foldPlaybookRun(run, r, { seq: i + 1, ...opts }), emptyPlaybookRun());
const write = (file, agentId = AID) => [{ kind: 'write', success: true, agentId, file, contentSha: `sha-${file}` }];
const handback = (h, id = 't1') => [{ kind: 'handback', handback: h, toolUseId: id }];
const rootVerify = (success = true) => [{ kind: 'verification', success, command: 'npx vitest run tests/a.test.js', verdict: { kind: 'test-verified' } }];
const ids = (steps) => steps.map((s) => s.id);

describe('step conditions and dependencies', () => {
  // V5-06 #83
  it('each conditional step is attached to its real condition: integrate-verify to delegation, review to the review policy', () => {
    expect(ids(activeFeatureSteps())).toEqual(['analog-search', 'implement', 'verify']);
    expect(ids(activeFeatureSteps({ delegated: true }))).toEqual(['analog-search', 'implement', 'verify', 'integrate-verify']);
    expect(ids(activeFeatureSteps({ reviewRequired: true }))).toEqual(['analog-search', 'implement', 'verify', 'review']);
  });
  // V5-06 #131
  it('every active step depends only on steps that are active before it', () => {
    const steps = activeFeatureSteps({ delegated: true, reviewRequired: true });
    const seen = new Set();
    for (const s of steps) { for (const d of s.dependsOn) expect(seen.has(d)).toBe(true); seen.add(s.id); }
    expect(steps.find((s) => s.id === 'review').dependsOn).toEqual(['integrate-verify']);
    expect(steps.find((s) => s.id === 'integrate-verify').dependsOn).toEqual(['implement', 'verify']);
  });
  // V5-06 #98
  it('a missing required step is named by id in the reason and kept in the requiredSteps fact', () => {
    const a = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', requiredSteps: ['implement', 'verify'], missingSteps: ['verify'], contractEvidence: { required: [], missing: [] } });
    expect(a.verdict).toBe('NOT_PASS');
    expect(a.reasons).toContain('missing-required-step:verify');
    expect(a.facts.requiredSteps).toEqual({ ok: false, required: ['implement', 'verify'], missing: ['verify'] });
  });
  // V5-06 #135
  it('a playbook other than feature-implementation keeps its old behaviour: not applicable and nothing to report', () => {
    const a = evaluatePlaybookAcceptance({ playbookId: 'bug-fix', missingSteps: ['verify'] });
    expect(a).toMatchObject({ applicable: false, verdict: 'NOT_APPLICABLE', reasons: [] });
    expect(formatAcceptance(a)).toBeNull();
    const notDelegated = assessIntegration(emptyPlaybookRun(), {});
    expect(playbookReviewInputs({ run: emptyPlaybookRun(), workers: assessWorkers(emptyPlaybookRun()), integration: notDelegated })).toMatchObject({ applicable: false, signals: {} });
  });
});

describe('worker evidence, provenance and scope', () => {
  // V5-06 #116
  it('a worker is ready only on attributed receipts: a passing claim alone stays claim-only', () => {
    const claim = assessWorkers(fold([handback(hb('do it'))]));
    expect(claim.workers[0]).toMatchObject({ state: 'claim-only', claimedPass: true });
    expect(claim.evidenced).toBe(false);
    const real = assessWorkers(fold([write('src/a.js'), handback(hb('do it'))]));
    expect(real.workers[0].state).toBe('evidenced');
    const bash = assessWorkers(fold([write('bash-workspace:1'), handback(hb('do it'))]));
    expect(bash.workers[0].state).toBe('bash-unattributed');
  });
  // V5-06 #130
  it('provider token counts keep PROVIDER provenance and a forged persisted provenance is downgraded to UNKNOWN', () => {
    const h = hb('x', { usage: { input_tokens: 10, output_tokens: 5 } });
    expect(h.tokens).toMatchObject({ input: 10, output: 5, provenance: 'PROVIDER' });
    expect(hb('x').tokens).toBeNull();
    expect(sanitizeHandback({ ...h, tokens: { ...h.tokens, provenance: 'MEASURED' } }).tokens.provenance).toBe('UNKNOWN');
  });
  // V5-06 #117
  it('a persisted handback is re-validated: native attribution without an agent id and an unknown verdict are dropped', () => {
    const s = sanitizeHandback({ agentType: 'code-reviewer', attribution: 'native', agentId: null, reviewVerdict: 'LGTM', outcome: 'weird', role: 'executor' });
    expect(s).toMatchObject({ attribution: 'unsupported', reviewVerdict: null, outcome: 'completed', role: 'reviewer' });
    expect(sanitizeHandback({ agentType: '' })).toBeNull();
  });
  // V5-06 #113
  it('worker writes outside the briefed scope are flagged and raise the wider-than-goal review signal', () => {
    const h = buildHandbackRecord({ projectRoot: '/repo', toolInput: { subagent_type: 'feature-implementer', prompt: '[ukit-scope src/export]' }, toolResponse: { agentId: AID, content: 'done' } });
    const run = fold([write('src/export/csv.js'), write('src/auth/login.js'), handback(h), rootVerify()]);
    const workers = assessWorkers(run);
    expect(workers.outOfScope).toEqual(['src/auth/login.js']);
    const inputs = playbookReviewInputs({ run, workers, integration: assessIntegration(run, {}) });
    expect(inputs.signals['wider-than-goal']).toBe(true);
  });
  // V5-06 #134
  it('only an orchestrator verification in the session root becomes integration evidence; a worker or workspace run does not', () => {
    const worker = fold([write('src/a.js'), [{ kind: 'verification', success: true, agentId: AID, command: 'npm test', verdict: { kind: 'test-verified' } }]]);
    expect(worker.integration).toBeNull();
    expect(worker.workers[AID].verifications).toHaveLength(1);
    const ws = fold([[{ kind: 'verification', success: true, workspaceRoot: '/wt', command: 'npm test', verdict: { kind: 'test-verified' } }]]);
    expect(ws.integration).toBeNull();
    expect(fold([rootVerify()]).integration).toMatchObject({ status: 'verified', verdictKind: 'test-verified' });
  });
});

describe('integration currency and concurrency', () => {
  // V5-06 #137
  it('an edit after the integration verification or a changed source state makes it stale', () => {
    const base = [write('src/a.js'), handback(hb('x')), rootVerify()];
    expect(assessIntegration(fold(base), {}).status).toBe('verified');
    const edited = assessIntegration(fold([...base, [{ kind: 'write', success: true, file: 'src/b.js' }]]), {});
    expect(edited).toMatchObject({ status: 'stale', reasons: ['edited-after-verification'] });
    const moved = assessIntegration(fold(base), { verdictCurrent: () => ({ current: false }) });
    expect(moved).toMatchObject({ status: 'stale', reasons: ['source-state-changed-since-verification'] });
    const bookkeeping = assessIntegration(fold([...base, [{ kind: 'write', success: true, file: 'docs/WORKLOG.md' }, { bookkeeping: true }]]), {});
    expect(bookkeeping.status).toBe('verified');
  });
  // V5-06 #136
  it('two workers writing the same file are a conflict, and overlapping handback intervals are concurrent', () => {
    const run = fold([write('src/a.js', 'agent-aaaa'), write('src/a.js', 'agent-bbbb'), handback(hb('x')), rootVerify()]);
    expect(assessIntegration(run, {})).toMatchObject({ status: 'conflict', conflicts: ['src/a.js'] });
    const span = (ts, d) => ({ ...hb('x'), durationMs: d });
    const mk = (a, b) => fold([[{ kind: 'handback', handback: span(), toolUseId: 'a', ts: a }], [{ kind: 'handback', handback: span(), toolUseId: 'b', ts: b }]]);
    const withDur = (a, b) => { const r = mk(a, b); r.handbacks = r.handbacks.map((h) => ({ ...h, durationMs: 100 })); return r; };
    expect(executionMode(withDur(1000, 1050))).toBe('concurrent');
    expect(executionMode(withDur(1000, 1200))).toBe('sequential');
    expect(executionMode(mk(1000, 1050))).toBe('unknown');
  });
  // V5-06 #139
  it('a delegated run without root verification hands back the exact prerequisite, and a removed worker file is named', () => {
    const cwd = tmp();
    const pending = assessIntegration(fold([write('src/a.js'), handback(hb('x'))]), { cwd });
    expect(pending).toMatchObject({ status: 'missing', missing: ['src/a.js'] });
    fs.mkdirSync(path.join(cwd, 'src')); fs.writeFileSync(path.join(cwd, 'src/a.js'), 'x');
    expect(assessIntegration(fold([write('src/a.js'), handback(hb('x'))]), { cwd })).toMatchObject({ status: 'pending', reasons: ['no-integration-verification'] });
  });
});

describe('review obligation and final verdict', () => {
  const review = (text) => buildHandbackRecord({ toolInput: { subagent_type: 'code-reviewer', prompt: 'review' }, toolResponse: { agentId: 'agent-rev1', content: [{ type: 'text', text }] } });
  const D = { action: 'independent-review', namedCheck: 'delegated change touches auth', signalsHit: ['wider-than-goal'], round: 1 };
  // V5-06 #86
  it('a reviewer approval counts only when it follows the last change, and a negated verdict word mints nothing', () => {
    expect(review('There are no CRITICAL issues here.').reviewVerdict).toBeNull();
    const approved = fold([write('src/a.js'), handback(review('Verdict: APPROVED'), 'r1')]);
    expect(reviewObligation(approved, D)).toMatchObject({ satisfied: true, state: 'approved' });
    const thenEdited = fold([write('src/a.js'), handback(review('Verdict: APPROVED'), 'r1'), [{ kind: 'write', success: true, file: 'src/a.js' }]]);
    expect(reviewObligation(thenEdited, D)).toMatchObject({ satisfied: false, state: 'review-stale' });
    expect(reviewObligation(fold([handback(review('Verdict: CHANGES-REQUESTED'), 'r2')]), D).state).toBe('changes-requested');
  });
  // V5-06 #128
  it('the review decision keeps its named check, signals and round on the folded run', () => {
    const run = fold([[{ kind: 'review', review: D }]]);
    expect(run.reviewDecision).toMatchObject({ action: 'independent-review', namedCheck: 'delegated change touches auth', signalsHit: ['wider-than-goal'], round: 1, atSeq: 1 });
  });
  // V5-06 #96
  it('required delegation is validated at acceptance: inline writes fail on Claude Code and omp, Codex stays unverified', () => {
    const run = fold([[{ kind: 'write', success: true, file: 'src/a.js' }]]);
    const at = (host) => evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, delegationRequired: true, host, contractEvidence: { required: [], missing: [] } });
    expect(at('claude-code')).toMatchObject({ verdict: 'NOT_PASS' });
    expect(at('claude-code').reasons).toContain('delegation-required-not-performed');
    expect(at('omp').reasons).toContain('delegation-required-not-performed');
    expect(at('codex')).toMatchObject({ verdict: 'UNVERIFIED', unsupported: ['executor-attribution'] });
  });
  // V5-06 #100
  it('runtime-slice proof and route-contract proof are reported separately, and an unknown contract is never PASS', () => {
    const run = fold([write('src/a.js'), handback(hb('x')), rootVerify()]);
    const unknown = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run });
    expect(unknown.runtimeSlice.verdict).toBe('PASS');
    expect(unknown).toMatchObject({ verdict: 'UNVERIFIED', unsupported: ['contract-evidence-unknown'] });
    expect(formatAcceptance(unknown)).toBe('playbook acceptance: UNVERIFIED (runtime slice: PASS) — unsupported: contract-evidence-unknown');
    const missing = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, contractEvidence: { required: ['impact-evidence'], missing: ['impact-evidence'] } });
    expect(missing.verdict).toBe('NOT_PASS');
    expect(missing.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: 'missing' }]);
    const ok = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, contractEvidence: { required: [], missing: [] } });
    expect(ok.verdict).toBe('PASS');
  });
});
