import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  recordExecutionReceipt,
  readExecutionLedger,
  evaluateCompletion,
  evaluateFeatureAcceptance,
  featureRunReport,
  playbookStatus,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Round 5 — Playbook execution vertical slice, driven through the REAL hook path
// (recordExecutionReceipt on a tmp project + seeded route state), not through
// hand-built ledgers. Host lifecycle is simulated with PostToolUse payloads:
//   Claude Code  → subagent tool payloads carry agent_id; Agent tool_response carries agentId
//   OMP / Codex  → no agent_id anywhere (attribution UNSUPPORTED)
// Scenario numbers refer to the Round 5 brief.

const TASK = 'task-r5-A';
const SESSION = 'sess-r5';

let root;

const routeState = (over = {}) => ({
  sessionId: SESSION,
  taskInstanceId: TASK,
  requestKey: 'req-r5',
  routingContext: { lastExplicitUserPromptText: 'implement the export button' },
  routeSummary: {
    executionMode: 'local-build',
    taskType: 'non-trivial',
    playbookId: 'feature-implementation',
    playbookReason: 'task-type-match',
    tierLane: { policy: 'allow-by-default', delegationRequired: true },
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    ...(over.routeSummary || {}),
  },
  ...Object.fromEntries(Object.entries(over).filter(([k]) => k !== 'routeSummary')),
});

const seed = (over) => {
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(routeState(over)));
};

const write = (rel, text = 'export const x = 1;\n') => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};

let useId = 0;
const record = (toolName, toolInput, { output = { output: 'ok' }, agentId, extra = {}, harness = 'claude-code', toolUseId } = {}) =>
  recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: toolName,
      session_id: SESSION,
      tool_use_id: toolUseId || `tu-${++useId}`,
      tool_input: toolInput,
      tool_response: output,
      ...(agentId ? { agent_id: agentId, agent_type: 'feature-implementer' } : {}),
      ...extra,
    },
    harness,
  });

const dispatch = (input, response, opts = {}) => record('Agent', input, { output: response, ...opts });
const workerEdit = (agentId, rel) => { write(rel); return record('Edit', { file_path: rel }, { agentId }); };
const workerTest = (agentId, exit = 0) => record('Bash', { command: 'yarn vitest run tests/a' }, { agentId, output: { output: exit ? 'fail' : 'pass', exitCode: exit } });
const rootTest = (exit = 0) => record('Bash', { command: 'yarn vitest run tests/a' }, { output: { output: exit ? 'fail' : 'pass', exitCode: exit } });
const rootEdit = (rel) => { write(rel); return record('Edit', { file_path: rel }); };

const implementerReply = (agentId, text = 'Implemented. All tests pass.') => ({ agentId, content: [{ type: 'text', text }], totalDurationMs: 1200, totalToolUseCount: 4, usage: { input_tokens: 100, output_tokens: 50 } });
const implementerCall = (extra = {}) => ({ subagent_type: 'feature-implementer', description: 'implement export', prompt: `[ukit-task ${TASK}] [ukit-steps implement,verify] implement the export button`, ...extra });

const ledger = () => readExecutionLedger(root, { session_id: SESSION });
const acceptance = async (over) => {
  const l = await ledger();
  return evaluateFeatureAcceptance({ state: routeState(over), ledger: l, cwd: root });
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r5-'));
  seed();
  write('src/analog.js');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

// A complete delegated happy path, reused by several scenarios.
async function fullDelegatedRun() {
  await record('Read', { file_path: 'src/analog.js' });
  await workerEdit('agent-w1', 'src/export.js');
  await workerTest('agent-w1');
  await dispatch(implementerCall(), implementerReply('agent-w1'));
  await rootTest(0);
}

describe('handback semantics (Phase 2)', () => {
  it('records an Agent result as a handback receipt with identity, tier, task binding and no evidence by itself', async () => {
    await dispatch(implementerCall({ model: 'sonnet', effort: 'medium' }), implementerReply('agent-w1'));
    const l = await ledger();
    const hb = l.playbookRun.handbacks[0];
    expect(hb).toMatchObject({
      agentId: 'agent-w1', agentType: 'feature-implementer', logicalTier: 'code', role: 'executor',
      attribution: 'native', taskBinding: 'marker', outcome: 'completed', claimedPass: true,
      assignedSteps: ['implement', 'verify'],
    });
    expect(hb.requested).toEqual({ model: 'sonnet', effort: 'medium' });
    expect(hb.observed).toEqual({ model: null, effort: null }); // never invented
    expect(hb.tokens).toMatchObject({ input: 100, output: 50, provenance: 'PROVIDER' });
    // a handback is not a write / verification: it never becomes plain evidence
    expect(l.writeAttempted).not.toBe(true);
    expect(l.playbookRun.inlineWrites).toBe(0);
  });

  // Scenario 6
  it('S6: worker text PASS without attributed receipts is claim-only → NOT_PASS, never VERIFIED', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await dispatch(implementerCall(), implementerReply('agent-w1', 'All tests pass, status: done'));
    await rootTest(0);
    const a = await acceptance();
    expect(a.delegated).toBe(true);
    expect(a.facts.workerExecution).toMatchObject({ ok: false, claimOnly: 1 });
    expect(a.verdict).toBe('NOT_PASS');
    expect(a.reasons).toContain('worker-claim-without-evidence');
  });

  // Scenario 7
  it('S7: a handback marked for another task is rejected and recorded nowhere', async () => {
    const result = await dispatch(
      implementerCall({ prompt: '[ukit-task task-OTHER] implement something else' }),
      implementerReply('agent-x'),
    );
    expect(result.rejected).toBe(true);
    const l = await ledger();
    expect(l?.playbookRun?.handbacks || []).toEqual([]);
  });

  it('S7: a ledger carried from another task exposes none of its handbacks or verification to this task', async () => {
    await fullDelegatedRun();
    const l = await ledger();
    const a = evaluateFeatureAcceptance({
      state: routeState({ taskInstanceId: 'task-r5-B' }), ledger: l, cwd: root,
    });
    expect(a.delegated).toBe(false);
    expect(a.facts.workerExecution.workers).toBe(0);
  });

  it('dedupes a repeated delivery of the same tool result and counts the duplicate', async () => {
    await workerEdit('agent-w1', 'src/export.js');
    await dispatch(implementerCall(), implementerReply('agent-w1'), { toolUseId: 'tu-dup' });
    await dispatch(implementerCall(), implementerReply('agent-w1'), { toolUseId: 'tu-dup' });
    const run = (await ledger()).playbookRun;
    expect(run.handbacks).toHaveLength(1);
    expect(run.duplicates).toBe(1);
  });

  it('concurrent delivery of two different workers keeps both handbacks (no lost update)', async () => {
    await Promise.all([
      dispatch(implementerCall({ description: 'a' }), implementerReply('agent-w1')),
      dispatch(implementerCall({ description: 'b' }), implementerReply('agent-w2')),
      dispatch(implementerCall({ description: 'a' }), implementerReply('agent-w1'), { toolUseId: 'tu-same' }),
      dispatch(implementerCall({ description: 'a' }), implementerReply('agent-w1'), { toolUseId: 'tu-same' }),
    ]);
    const run = (await ledger()).playbookRun;
    const ids = run.handbacks.map((h) => h.agentId).sort();
    expect(ids).toContain('agent-w2');
    expect(run.handbacks.filter((h) => h.key === 't:tu-same')).toHaveLength(1);
  });

  it('a failed dispatch is outcome=failed and counts as a retry, never evidence', async () => {
    await dispatch(implementerCall(), { agentId: 'agent-w1', is_error: true, content: 'boom' });
    const l = await ledger();
    expect(l.playbookRun.handbacks[0].outcome).toBe('failed');
  });

  it('attributes a worker write to the worker and records a content fingerprint', async () => {
    await workerEdit('agent-w1', 'src/export.js');
    const run = (await ledger()).playbookRun;
    expect(Object.keys(run.workers['agent-w1'].files)).toEqual(['src/export.js']);
    expect(run.workers['agent-w1'].files['src/export.js']).toMatch(/^[0-9a-f]{16}$/);
    expect(run.inlineWrites).toBe(0);
  });
});

describe('integration verification (Phase 3)', () => {
  // Scenario 11
  it('S11: valid full execution → PASS (worker evidenced, integration verified, steps complete)', async () => {
    await fullDelegatedRun();
    const a = await acceptance();
    expect(a.facts.workerExecution.ok).toBe(true);
    expect(a.facts.integration).toMatchObject({ ok: true, status: 'verified' });
    expect(a.facts.requiredSteps.ok).toBe(true);
    expect(a.reasons).toEqual([]);
    expect(a.verdict).toBe('PASS');
  });

  // Scenario 5
  it('S5: a missing required step (no verify at all) → NOT_PASS even with an evidenced worker', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    const a = await acceptance();
    expect(a.verdict).toBe('NOT_PASS');
    expect(a.facts.requiredSteps.missing).toContain('verify');
    expect(a.reasons.some((r) => r.startsWith('missing-required-step'))).toBe(true);
  });

  // Scenario 8
  it('S8: worker passes but integration verification fails → NOT_PASS', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await workerTest('agent-w1', 0);
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    await rootTest(1);
    const a = await acceptance();
    expect(a.facts.workerExecution.ok).toBe(true);
    expect(a.facts.integration.status).toBe('failed');
    expect(a.verdict).toBe('NOT_PASS');
  });

  // Scenario 9
  it('S9: a root verification that predates the worker handback is stale, not valid', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await workerTest('agent-w1');
    await rootTest(0); // ran BEFORE the integrated handback
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    const a = await acceptance();
    expect(a.facts.integration.status).toBe('stale');
    expect(a.reasons).toContain('verification-predates-integrated-changes');
    expect(a.verdict).toBe('NOT_PASS');
  });

  it('a worker-only verification (worker identity) never satisfies integration', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await workerTest('agent-w1');
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    const a = await acceptance();
    expect(a.facts.integration.status).toBe('pending');
    expect(a.verdict).toBe('NOT_PASS');
  });

  // Scenario 10
  it('S10: a new relevant edit after integration verification invalidates it; a bookkeeping write does not', async () => {
    await fullDelegatedRun();
    expect((await acceptance()).facts.integration.status).toBe('verified');

    await rootEdit('docs/WORKLOG.md'); // bookkeeping — must not invalidate
    expect((await acceptance()).facts.integration.status).toBe('verified');

    await rootEdit('src/export.js'); // relevant product edit
    const a = await acceptance();
    expect(a.facts.integration.status).toBe('stale');
    expect(a.reasons).toContain('edited-after-verification');
    expect(a.verdict).toBe('NOT_PASS');

    await rootTest(0); // re-verified after the edit → valid again
    expect((await acceptance()).facts.integration.status).toBe('verified');
  });

  it('detects conflicting writes: two workers changing the same file', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await workerEdit('agent-w2', 'src/export.js');
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    await dispatch(implementerCall({ description: 'second' }), implementerReply('agent-w2'));
    await rootTest(0);
    const a = await acceptance();
    expect(a.facts.integration.status).toBe('conflict');
    expect(a.verdict).toBe('NOT_PASS');
  });

  it('detects work missing from the integrated tree (worker file absent at integration)', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await workerTest('agent-w1');
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    await rootTest(0);
    fs.rmSync(path.join(root, 'src/export.js'));
    const a = await acceptance();
    expect(a.facts.integration.status).toBe('missing');
    expect(a.verdict).toBe('NOT_PASS');
  });
});

describe('Stop gate integration (scenario 14: no false demands, no new loops)', () => {
  const complete = async (over) => evaluateCompletion({ state: routeState(over), ledger: await ledger(), cwd: root });

  it('requests integration-verification once for an evidenced worker, and releases after it', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await workerTest('agent-w1');
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    const blocked = await complete();
    expect(blocked.missingEvidence).toContain('integration-verification');

    await rootTest(0);
    const released = await complete();
    expect(released.missingEvidence).not.toContain('integration-verification');
    expect(released.complete).toBe(true);
    expect(released.playbookAcceptance.verdict).toBe('PASS');
  });

  it('never demands integration-verification when nothing was delegated (inline run)', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await rootEdit('src/export.js');
    await rootTest(0);
    const result = await complete();
    expect(result.missingEvidence).toEqual([]);
    expect(result.complete).toBe(true);
    expect(result.playbookAcceptance.delegated).toBe(false);
  });

  it('does not demand integration-verification for a claim-only or unattributed worker (nothing to verify)', async () => {
    await dispatch(implementerCall(), implementerReply(null, 'done'));
    const result = await complete();
    expect(result.missingEvidence).not.toContain('integration-verification');
  });

  it('the integration demand is capped by the existing continuation cap (no unbounded Stop loop)', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await workerEdit('agent-w1', 'src/export.js');
    await dispatch(implementerCall(), implementerReply('agent-w1'));
    const base = await ledger();
    const first = evaluateCompletion({ state: routeState(), ledger: { ...base, continuationCount: 0 }, cwd: root });
    expect(first.continue).toBe(true);
    expect(first.missingEvidence).toContain('integration-verification');
    // at the cap: one final notice, then the existing cap terminates the demand
    const notice = evaluateCompletion({ state: routeState(), ledger: { ...base, continuationCount: 6 }, cwd: root });
    expect(notice).toMatchObject({ capped: true, finalNotice: true });
    const stopped = evaluateCompletion({ state: routeState(), ledger: { ...base, continuationCount: 6, notified: true }, cwd: root });
    expect(stopped).toMatchObject({ continue: false, capped: true });
  });
});

describe('host parity and unsupported coverage (scenario 13)', () => {
  it('OMP/Codex: no agent_id anywhere → worker attribution UNSUPPORTED → UNVERIFIED, never PASS', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    write('src/export.js');
    await record('Edit', { file_path: 'src/export.js' }, { harness: 'omp' }); // un-attributed
    await dispatch(implementerCall(), implementerReply(null), { harness: 'omp' });
    await rootTest(0);
    const l = await ledger();
    expect(l.playbookRun.handbacks[0].attribution).toBe('unsupported');
    const a = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'omp' }, cwd: root });
    expect(a.unsupported).toContain('worker-attribution');
    expect(a.verdict).not.toBe('PASS');
  });

  it('OMP task-tool shape (agent + task, no agent id) still records a handback with logical tier, flagged unsupported', async () => {
    await record('Task', { agent: 'feature-implementer', task: `[ukit-task ${TASK}] implement the export` }, { harness: 'omp', output: 'Implemented, tests pass' });
    const hb = (await ledger()).playbookRun.handbacks[0];
    expect(hb).toMatchObject({ agentType: 'feature-implementer', logicalTier: 'code', role: 'executor', attribution: 'unsupported', taskBinding: 'marker' });
  });

  // Real omp 18.x shape (observed in ~/.omp session logs): input {context, tasks:[{agent,name,task}]};
  // result details {results:[], progress:[{id:<the caller's own name>, agent, status:'pending'}], async}.
  const ompTask = (name = 'Worker01') => ({ context: `[ukit-task ${TASK}] export button`, tasks: [{ agent: 'feature-implementer', name, task: 'implement the export button' }] });
  const ompSpawnAck = (name = 'Worker01') => ({ output: `Spawned agent \`${name}\` (job \`${name}\`).`, details: { results: [], async: { state: 'running' }, progress: [{ index: 0, id: name, agent: 'feature-implementer', status: 'pending' }] }, progress: [{ id: name, agent: 'feature-implementer', status: 'pending' }] });

  it('OMP asynchronous spawn acknowledgement is not a completed worker handback', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await record('Task', ompTask('agent-w1'), { harness: 'omp', output: ompSpawnAck('agent-w1') });
    const l = await ledger();
    expect(l.playbookRun?.handbacks ?? []).toEqual([]);
    const a = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'omp' }, cwd: root });
    expect(a.unsupported).toContain('executor-attribution');
    expect(a.verdict).not.toBe('PASS');
  });

  it('unsupported completed handback cannot excuse OMP inline implementation', async () => {
    await rootEdit('src/export.js');
    await dispatch(implementerCall(), implementerReply(null), { harness: 'omp' });
    await rootTest(0);
    const a = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...(await ledger()), harness: 'omp' }, cwd: root });
    expect(a.reasons).toContain('delegation-required-not-performed');
    expect(a.verdict).toBe('NOT_PASS');
  });

  it('OMP: a worker-impersonating payload (agent_id / tool name text) cannot attribute another task\'s edits', async () => {
    await record('Task', ompTask('agent-w1'), { harness: 'omp', output: ompSpawnAck('agent-w1') });
    await record('Task', { context: '[ukit-task task-OTHER] other', tasks: [{ agent: 'feature-implementer', name: 'agent-w1', task: 'x' }] }, { harness: 'omp', output: ompSpawnAck('agent-w1') });
    expect((await ledger())?.playbookRun?.handbacks ?? []).toEqual([]);
  });

  it('OMP duplicate delivery of a spawn acknowledgement records no handback', async () => {
    await record('Task', ompTask(), { harness: 'omp', output: ompSpawnAck(), toolUseId: 'task:0#dup' });
    await record('Task', ompTask(), { harness: 'omp', output: ompSpawnAck(), toolUseId: 'task:0#dup' });
    expect((await ledger())?.playbookRun?.handbacks?.length ?? 0).toBe(0);
  });

  it('a mixed-agent omp fan-out is not recognised as one dispatch', async () => {
    await record('Task', { context: `[ukit-task ${TASK}]`, tasks: [{ agent: 'feature-implementer', name: 'a', task: 'x' }, { agent: 'code-reviewer', name: 'b', task: 'y' }] }, { harness: 'omp', output: ompSpawnAck() });
    expect((await ledger())?.playbookRun?.handbacks?.length ?? 0).toBe(0);
  });

  it('Claude Code and OMP agree on every host-independent fact (steps, integration status) for the same evidence', async () => {
    await fullDelegatedRun();
    const l = await ledger();
    const cc = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'claude-code' }, cwd: root });
    const omp = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'omp' }, cwd: root });
    expect(omp.facts.integration).toEqual(cc.facts.integration);
    expect(omp.facts.requiredSteps).toEqual(cc.facts.requiredSteps);
    expect(cc.verdict).toBe('PASS');
    // Relabeling Claude-native receipts cannot establish OMP executor attribution.
    expect(omp.verdict).toBe('UNVERIFIED');
    expect(omp.unsupported).toContain('executor-attribution');
  });

  it('inline orchestrator writes are NOT_PASS on Claude Code and on OMP (session-keyed ledger); OMP without them stays UNVERIFIED', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await rootEdit('src/export.js');
    await rootTest(0);
    const l = await ledger();
    const cc = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'claude-code' }, cwd: root });
    expect(cc.reasons).toContain('delegation-required-not-performed');
    expect(cc.verdict).toBe('NOT_PASS');
    // Live omp run: the worker ran in its own session/ledger, so inline writes in THIS ledger are the
    // orchestrator's own — negative attribution is provable even though positive attribution is not.
    const omp = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'omp' }, cwd: root });
    expect(omp.reasons).toContain('delegation-required-not-performed');
    expect(omp.verdict).toBe('NOT_PASS');
    // No inline write and no attributable worker: omp cannot prove delegation happened → UNVERIFIED, never PASS.
    const quiet = evaluateFeatureAcceptance({ state: routeState(), ledger: { ...l, harness: 'omp', playbookRun: { ...(l.playbookRun || {}), inlineWrites: 0 } }, cwd: root });
    expect(quiet.reasons).not.toContain('delegation-required-not-performed');
    expect(quiet.unsupported).toContain('executor-attribution');
    expect(quiet.verdict).not.toBe('PASS');
  });
});

describe('unrelated playbooks keep their behavior (scenario 15)', () => {
  it('a non-feature playbook still rejects Agent results and has no playbookRun', async () => {
    seed({ routeSummary: { playbookId: 'bug-fix', tierLane: { policy: 'allow-by-default' } } });
    const result = await dispatch(implementerCall(), implementerReply('agent-w1'));
    expect(result.rejected).toBe(true);
    await record('Read', { file_path: 'src/analog.js' });
    const l = await ledger();
    expect(l.playbookRun ?? null).toBeNull();
    const a = evaluateFeatureAcceptance({ state: routeState({ routeSummary: { playbookId: 'bug-fix' } }), ledger: l, cwd: root });
    expect(a).toMatchObject({ applicable: false, verdict: 'NOT_APPLICABLE' });
    expect(featureRunReport({ state: routeState({ routeSummary: { playbookId: 'bug-fix' } }), ledger: l, cwd: root })).toEqual({ applicable: false });
  });

  it('a non-delegated feature-implementation run is unchanged: no acceptance noise, no integration demand', async () => {
    await record('Read', { file_path: 'src/analog.js' });
    await rootEdit('src/export.js');
    await rootTest(0);
    const status = await playbookStatus(root, { session_id: SESSION });
    expect(status.summary).toBe('playbook feature-implementation: 3/3 steps');
    const result = evaluateCompletion({ state: routeState({ routeSummary: { tierLane: { policy: 'disallow-by-default' } } }), ledger: await ledger(), cwd: root });
    expect(result.missingEvidence).toEqual([]);
    expect(result.playbookAdvisory ?? null).toBeNull();
  });
});
