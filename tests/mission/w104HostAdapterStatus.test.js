// @test-size small
// V5-10 wave-10: what the playbook run records per handback and which gates an installed host adapter cannot observe stay named.
import { describe, it, expect } from 'vitest';
import {
  buildHandbackRecord, foldPlaybookRun, assessWorkers, evaluatePlaybookAcceptance, summarizePlaybookRun,
  resolveStepEffort, normalizeHost, HOST_EFFORT_BINDING, FEATURE_IMPLEMENTATION_STEPS,
} from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const FEATURE = 'feature-implementation';
const brief = '[ukit-task T-1] [ukit-steps implement] [ukit-scope src] build it';
const hb = (response = {}, input = {}) => buildHandbackRecord({
  toolInput: { subagent_type: 'feature-implementer', prompt: brief, model: 'sonnet', effort: 'high', ...input },
  toolResponse: { agentId: 'agent-w1', content: 'done', totalDurationMs: 5, ...response }, projectRoot: '/tmp',
});
const runOf = (h) => foldPlaybookRun(null, { kind: 'handback', toolUseId: 'tu-1', success: true, handback: h }, { seq: 1 });
const accept = (host, run = null, extra = {}) => evaluatePlaybookAcceptance({ playbookId: FEATURE, host, run, contractEvidence: { required: [], missing: [] }, ...extra });

describe('the handback records the trigger, input representation, return value and effects', () => {
  // V5-10 #152
  it('one record keeps the dispatch trigger (agent type, task marker), the input (requested model, effort, scope) and the return (outcome, observed)', () => {
    const h = hb();
    expect(h).toMatchObject({
      agentType: 'feature-implementer', taskBinding: 'marker', markerTaskId: 'T-1', assignedSteps: ['implement'], scope: ['src'],
      requested: { model: 'sonnet', effort: 'high' }, outcome: 'completed', observed: { model: null, effort: null }, durationMs: 5,
    });
    expect(h.digest).toMatch(/^[0-9a-f]{16}$/);
  });
  // V5-10 #152
  it('the side effects are recorded per worker in the run, separately from the claim in the return value', () => {
    let run = foldPlaybookRun(null, { kind: 'write', success: true, file: 'src/a.js', agentId: 'agent-w1', contentSha: 'abc' }, { seq: 1 });
    run = foldPlaybookRun(run, { kind: 'handback', toolUseId: 'tu-1', success: true, handback: hb({ content: undefined, result: 'All tests pass.' }) }, { seq: 2 });
    expect(Object.keys(run.workers['agent-w1'].files)).toEqual(['src/a.js']);
    expect(run.handbacks[0].claimedPass).toBe(true);
    // same claim with no recorded effect is claim-only, never evidenced
    const claimOnly = foldPlaybookRun(null, { kind: 'handback', toolUseId: 'tu-2', success: true, handback: hb({ content: undefined, result: 'All tests pass.' }) }, { seq: 1 });
    expect(assessWorkers(claimOnly)).toMatchObject({ claimOnly: 1, evidenced: false });
    expect(assessWorkers(run)).toMatchObject({ claimOnly: 0, evidenced: true });
  });
  // V5-10 #152
  it('a failed return value is recorded as failed and counts as a retry', () => {
    const run = runOf(hb({ is_error: true, content: 'crash' }));
    expect(run.handbacks[0].outcome).toBe('failed');
    expect(assessWorkers(run)).toMatchObject({ failed: 1, retries: 1 });
  });
});

describe('a part an installed adapter cannot observe keeps a clear status', () => {
  // V5-10 #156 #217
  it('without a native agent id the worker is unsupported and the verdict names worker-attribution instead of passing', () => {
    const h = hb({ agentId: undefined });
    expect(h).toMatchObject({ agentId: null, attribution: 'unsupported' });
    const acc = accept('codex', runOf(h));
    expect(acc.unsupported).toContain('worker-attribution');
    expect(acc.verdict).not.toBe('PASS');
  });
  // V5-10 #156 #217
  it.each(['omp', 'codex'])('on %s a required executor delegation without attribution is UNVERIFIED with executor-attribution named', (host) => {
    const acc = accept(host, null, { delegationRequired: true });
    expect(acc.verdict).toBe('UNVERIFIED');
    expect(acc.unsupported).toEqual(['executor-attribution']);
  });
  // V5-10 #156 #217
  it('Claude Code, which can attribute, has no such unsupported entry for the same input', () => {
    const acc = accept('claude-code', null, { delegationRequired: true });
    expect(acc.unsupported).not.toContain('executor-attribution');
  });
  // V5-10 #156
  it('an unknown contract is reported as contract-evidence-unknown, never silently satisfied', () => {
    const acc = evaluatePlaybookAcceptance({ playbookId: FEATURE, host: 'codex', run: null });
    expect(acc.unsupported).toContain('contract-evidence-unknown');
    expect(acc.verdict).toBe('UNVERIFIED');
  });
  // V5-10 #156 #217
  it('an isolated worker whose effects are not observed is unobservable and blocks a PASS', () => {
    const run = runOf({ ...hb(), isolated: true });
    expect(assessWorkers(run).unobservable).toBe(1);
    expect(accept('claude-code', run).unsupported).toContain('worker-attribution');
  });
});

describe('host notification and output follow the installed adapter', () => {
  // V5-10 #65
  it('host names normalize per adapter and effort binding differs: dispatch-param on Claude Code and omp, none on Codex', () => {
    expect([normalizeHost('claude-code'), normalizeHost('Oh-My-Pi'), normalizeHost('omp'), normalizeHost('codex-cli')]).toEqual(['claude-code', 'omp', 'omp', 'codex']);
    expect(HOST_EFFORT_BINDING).toEqual({ 'claude-code': 'dispatch-param', omp: 'dispatch-param', codex: 'none' });
    const high = { ...FEATURE_IMPLEMENTATION_STEPS[0], complexity: 'high' };
    expect(resolveStepEffort(high, { host: 'omp' })).toMatchObject({ effort: 'high', suppressed: false });
    expect(resolveStepEffort(high, { host: 'codex' })).toMatchObject({ effort: 'medium', suppressed: true, binding: 'none' });
  });
  // V5-10 #65
  it('the run summary reports effort as UNSUPPORTED on Codex and UNKNOWN on hosts that bind it but did not report', () => {
    const run = runOf(hb());
    const sum = (host) => summarizePlaybookRun({ playbookId: FEATURE, run, host, acceptance: accept(host, run) });
    expect(sum('codex')).toMatchObject({ host: 'codex', effective: { model: 'UNKNOWN', effort: 'UNSUPPORTED' }, resolved: { effortBinding: 'none' } });
    expect(sum('omp')).toMatchObject({ host: 'omp', effective: { model: 'UNKNOWN', effort: 'UNKNOWN' }, resolved: { effortBinding: 'dispatch-param' } });
    expect(sum('claude-code').requested).toMatchObject({ model: 'sonnet', effort: 'high' });
  });
});
