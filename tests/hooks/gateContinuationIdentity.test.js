// Regression: the completion gate's own block reason
// ("UKit completion gate: missing ... [task=<id> contract=<kind> accepted-count=N rejected=...]")
// can be re-injected by a harness as the next prompt (omp emits it as an agent-attributed
// session-stop-continuation; the bridge maps before_agent_start prompt -> UserPromptSubmit and
// stamps ukit_harness/ukit_prompt_origin). Reproduced risk shape when that synthetic text is
// routed as a NEW user task: a fresh taskInstanceId is minted, the contract is re-classified from
// the gate's own wording, and the gate text is stamped as the explicit user prompt — evidence
// recorded under the original task then fails ownership and the gate can loop on its own
// feedback. The tests below pin the desired behavior generally; the historical origin of any
// specific past incident is unknown and is not asserted.
//
// Contract under test:
//   1. a gate continuation resumes the SAME task (same id, same contract, explicit prompt
//      untouched, evidence still accepted) only on POSITIVE provenance: native adapter metadata
//      (ukit_harness=omp + ukit_prompt_origin=system), or the gate's own pending marker
//      (session + task + EXACT reason hash, TTL-bounded, single-use) consumed under a
//      host-declared system origin;
//   2. a marker is a correlation binding, never proof of the speaker: WITHOUT positive
//      provenance the exact gate envelope is INERT (neither resumed nor minted as a new task —
//      see CONTRACT CHANGE below); text that merely quotes it beside real content is a user task;
//   3. a user-declared origin (ukit_prompt_origin=user) never consumes a marker;
//   4. a diagnostic that only reports which configuration changed is not a config mutation
//      (standalone or embedded), while a forward order with a relative past clause still is;
//      a docs-only review owes no verification evidence — an explicit rerun still does;
//   5. a genuinely new task resets instead of borrowing the previous contract/evidence;
//   6. the pending-continuation record is bounded metadata (no prompt text) and its
//      read-modify-write is serialized (concurrent takes: exactly one wins);
//   7. route state carries bounded audit fields (taskIdOrigin / contractOrigin).
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion, isCompletionGateContinuationText, recordPendingCompletionContinuation, takePendingCompletionContinuation } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { reuseOrMintTaskInstanceId, isCompletionGateContinuationText as mirrorDetector } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { classifyTaskSemantics, applyTaskSemantics } from '../../template_project/.claude/ukit/index/route-resolver.mjs';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const CLI = path.resolve('template_project/.claude/ukit/index/route-task.mjs');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const RUNTIME = path.resolve('template_project/.claude/ukit/runtime');
const LEDGER = path.join(RUNTIME, 'execution-ledger.mjs');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
const shared = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const gateBlock = (sessionId) => {
  const child = spawnSync('node', [LEDGER, '--evaluate-stop'], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    input: JSON.stringify({ session_id: sessionId }),
    encoding: 'utf8',
  });
  const lines = String(child.stdout || '').trim().split('\n').filter(Boolean);
  return JSON.parse(lines[0] || '{}');
};
const pendingPath = () => path.join(root, '.ukit', 'storage', 'cache', 'completion-continuation.json');

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-gate-cont-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  // Simulate an installed project: the router consumes the gate marker through the project's
  // own runtime copy (full dir — the ledger imports sibling modules).
  fs.cpSync(RUNTIME, path.join(root, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  // The shipped ledger imports this index helper when the router consumes a marker.
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'publication-intent.mjs'), path.join(root, '.claude/ukit/index/publication-intent.mjs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('completion-gate continuation turns keep task identity', () => {
  it('positive provenance (system origin + the gate marker) resumes the same task, contract and explicit prompt', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    expect(first.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(first.taskIdOrigin).toBe('fresh');

    const block = gateBlock('S1');
    expect(block.decision).toBe('block');
    expect(block.reason).toMatch(/^UKit completion gate:/);
    // The gate recorded a bounded pending marker binding its own feedback to the task.
    const pending = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    const marker = (pending.entries || []).find((e) => e.taskInstanceId === first.taskInstanceId);
    expect(marker).toBeTruthy();
    expect(marker.sessionId).toBe('S1');
    expect(typeof marker.reasonHash).toBe('string');
    expect(marker.reasonHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(pending)).not.toContain('login.js');

    // The harness re-injects the reason verbatim as the next prompt and DECLARES the
    // system origin (positive provenance — no harness field needed; the marker plus
    // the declared origin is what resumes the task).
    route({ session_id: 'S1', prompt: block.reason, ukit_prompt_origin: 'system' });
    const resumed = shared();
    expect(resumed.taskInstanceId).toBe(first.taskInstanceId);
    // Bounded audit: this turn resumed the system-injected task and carried its contract.
    expect(resumed.taskIdOrigin).toBe('system');
    expect(resumed.contractOrigin).toBe('carried-system');
    expect(resumed.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(resumed.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(resumed.routingContext.lastExplicitUserPromptText).toBe(CODING);

    // Evidence recorded for the real task stays accepted after the continuation turn.
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'S1', tool_name: 'Edit', tool_input: { file_path: 'src/auth/login.js' }, tool_response: 'ok', tool_use_id: 'c-1' } });
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'S1', tool_name: 'Bash', tool_input: { command: 'yarn vitest run src/auth' }, tool_response: { exitCode: 0, output: 'passed' }, tool_use_id: 'c-2' } });
    const verdict = evaluateCompletion({ state: resumed, ledger: (await readExecutionLedger(root, { session_id: 'S1' })) || {}, cwd: root });
    expect(verdict.diagnostics.acceptedEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(verdict.diagnostics.rejectedEvidence).toEqual([]);
    expect(verdict.complete).toBe(true);
  });

  // CONTRACT CHANGE (owner STOP / continuation incident, P0): the exact gate envelope is UKit's own hook
  // output. Without bound system provenance (replayed, consumed, expired, mutated, or host-stamped "user")
  // it is INERT: no route, no fresh task, no resume, no evidence reset. The earlier contract treated such
  // text as a fresh user request; the incident proved that harmful (a queued/replayed continuation minted
  // a new task after the owner STOPPED and dropped the original task's evidence). Invariants kept below:
  // never resume without provenance, never consume the marker for a non-system origin, single use, and a
  // user message that merely QUOTES the gate text beside real content is still a fresh request.
  const rawState = () => fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8');

  it('exact gate text without provenance is inert: no fresh task, no resume, state untouched, marker kept', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const block = gateBlock('S1');
    const before = rawState();
    route({ session_id: 'S1', prompt: block.reason });
    expect(rawState()).toBe(before);
    expect(shared().taskIdOrigin).toBe('fresh');
    expect(shared().routingContext.lastExplicitUserPromptText).toBe(CODING);
    const pending = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    expect((pending.entries || []).some((e) => e.taskInstanceId === first.taskInstanceId)).toBe(true);
  });

  it('the continuation marker is single-use: a replay after consumption is inert (no new task, no second resume)', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const block = gateBlock('S1');
    route({ session_id: 'S1', prompt: block.reason, ukit_prompt_origin: 'system' });
    expect(shared().taskIdOrigin).toBe('system');
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
    const pending = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    expect((pending.entries || []).some((e) => e.taskInstanceId === first.taskInstanceId)).toBe(false);
    const before = rawState();
    route({ session_id: 'S1', prompt: block.reason, ukit_prompt_origin: 'system' });
    route({ session_id: 'S1', prompt: block.reason });
    expect(rawState()).toBe(before);
  });

  it('a user-declared origin never consumes the marker and never mints or resumes a task', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const block = gateBlock('S1');
    const before = rawState();
    route({ session_id: 'S1', prompt: block.reason, ukit_prompt_origin: 'user' });
    expect(rawState()).toBe(before);
    expect(shared().taskIdOrigin).toBe('fresh');
    // The marker must NOT be consumed (an attribution lie must not burn the binding for a later replay).
    const pending = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    expect((pending.entries || []).some((e) => e.taskInstanceId === first.taskInstanceId)).toBe(true);
    // ...so the genuine system continuation still resumes the same task afterwards.
    route({ session_id: 'S1', prompt: block.reason, ukit_prompt_origin: 'system' });
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
    expect(shared().taskIdOrigin).toBe('system');
  });

  it('a different gate-shaped text about the same task never resumes it (exact reason hash) and mints nothing', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const block = gateBlock('S1');
    const mutated = block.reason.replace('accepted-count=0', 'accepted-count=1');
    expect(isCompletionGateContinuationText(mutated)).toBe(true);
    const before = rawState();
    route({ session_id: 'S1', prompt: mutated });
    route({ session_id: 'S1', prompt: mutated, ukit_prompt_origin: 'system' });
    expect(rawState()).toBe(before);
    expect(shared().taskInstanceId).toBe(first.taskInstanceId);
    expect(shared().taskIdOrigin).toBe('fresh');
  });

  it('a real request that quotes the gate text beside its own content is a fresh user task', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    const block = gateBlock('S1');
    const own = `Log excerpt:\n${block.reason}\nNow add a retry option to src/net/client.js and a unit test`;
    route({ session_id: 'S1', prompt: own, ukit_prompt_origin: 'user' });
    expect(shared().taskInstanceId).not.toBe(first.taskInstanceId);
    expect(shared().routingContext.lastExplicitUserPromptText).toBe(own);
  });

  it('native omp bridge metadata resumes the task even when no marker survived', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    gateBlock('S1');
    fs.rmSync(pendingPath(), { force: true });
    route({ session_id: 'S1', prompt: 'UKit completion gate: missing write-evidence. [task=not-the-task contract=CONFIGURATION accepted-count=0 rejected=none]', ukit_harness: 'omp', ukit_prompt_origin: 'system' });
    const resumed = shared();
    expect(resumed.taskInstanceId).toBe(first.taskInstanceId);
    expect(resumed.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(resumed.routingContext.lastExplicitUserPromptText).toBe(CODING);
  });
});

describe('pending-marker record/take is serialized (lock-owned read-modify-write)', () => {
  it('concurrent records all retain (ring capacity 4); concurrent takes of one marker: exactly one wins', async () => {
    // Three simultaneous recorders must not clobber each other down to one entry.
    const recorded = await Promise.all(['task-a', 'task-b', 'task-c'].map((taskInstanceId) =>
      recordPendingCompletionContinuation(root, { sessionId: 'S9', taskInstanceId, contract: 'CODE_IMPLEMENTATION', reason: `gate reason for ${taskInstanceId}` })));
    expect(recorded.filter(Boolean)).toHaveLength(3);
    let store = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    expect(store.entries).toHaveLength(3);

    // Re-record task-a with the exact reason the gate would bind (hash from that text).
    const reason = 'UKit completion gate: missing write-evidence. [task=task-a contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none]';
    await recordPendingCompletionContinuation(root, { sessionId: 'S9', taskInstanceId: 'task-a', contract: 'CODE_IMPLEMENTATION', reason });
    store = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    expect(store.entries).toHaveLength(3);
    const reasonHash = store.entries.find((e) => e.taskInstanceId === 'task-a').reasonHash;

    // N concurrent takers of the same marker: exactly one wins, the entry is gone once.
    const takes = await Promise.all([
      takePendingCompletionContinuation(root, { sessionId: 'S9', taskInstanceId: 'task-a', reasonHash }),
      takePendingCompletionContinuation(root, { sessionId: 'S9', taskInstanceId: 'task-a', reasonHash }),
      takePendingCompletionContinuation(root, { sessionId: 'S9', taskInstanceId: 'task-a', reasonHash }),
    ]);
    expect(takes.filter(Boolean)).toHaveLength(1);
    store = JSON.parse(fs.readFileSync(pendingPath(), 'utf8'));
    expect(store.entries.some((e) => e.taskInstanceId === 'task-a')).toBe(false);
    expect(store.entries).toHaveLength(2);
  });
});

describe('end-to-end: request, block, synthetic continuation, task-route refresh, release, reset', () => {
  const cliRoute = (...args) => {
    const child = spawnSync('node', [CLI, '--root', root, '--session-id', 'S1', ...args], {
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, encoding: 'utf8',
    });
    if (child.status !== 0) throw new Error(`route-task CLI failed: ${child.stderr}`);
    return shared();
  };
  const continuationCount = async () => (await readExecutionLedger(root, { session_id: 'S1' }))?.continuationCount ?? 0;

  it('task id, accepted receipt ownership and cap count persist across the synthetic turn; a real new user request resets', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();

    // Stop blocks with no evidence; the block records a continuation (cap counter starts).
    const block = gateBlock('S1');
    expect(block.decision).toBe('block');
    const countAfterBlock = await continuationCount();
    expect(countAfterBlock).toBeGreaterThan(0);

    // The harness re-injects the reason (native omp bridge metadata, marker present).
    route({ session_id: 'S1', prompt: block.reason, ukit_harness: 'omp', ukit_prompt_origin: 'system' });
    const resumed = shared();
    expect(resumed.taskInstanceId).toBe(first.taskInstanceId);

    // A later route-task refresh of the same request keeps the id (and the task).
    const refreshed = cliRoute(CODING);
    expect(refreshed.taskInstanceId).toBe(first.taskInstanceId);

    // Receipts recorded under the task are owned by it and satisfy the gate.
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'S1', tool_name: 'Edit', tool_input: { file_path: 'src/auth/login.js' }, tool_response: 'ok', tool_use_id: 'e2e-1' } });
    await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 'S1', tool_name: 'Bash', tool_input: { command: 'yarn vitest run src/auth' }, tool_response: { exitCode: 0, output: 'passed' }, tool_use_id: 'e2e-2' } });
    const verdict = evaluateCompletion({ state: refreshed, ledger: (await readExecutionLedger(root, { session_id: 'S1' })) || {}, cwd: root });
    expect(verdict.diagnostics.acceptedEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    expect(verdict.diagnostics.rejectedEvidence).toEqual([]);
    expect(verdict.complete).toBe(true);

    // The synthetic turn + refresh never reset the cap counter (no ledger rekey).
    expect(await continuationCount()).toBe(countAfterBlock);

    // The authoritative stop now releases. A satisfied route is a SILENT success by
    // design (no decision line — that protocol is not changed here), so the release is
    // asserted by: the evaluator ran cleanly, emitted no gate block and no defensive
    // gate fallback, and the durable outcome — accepted evidence in the ledger —
    // survived the run.
    const releaseRun = spawnSync('node', [LEDGER, '--evaluate-stop'], {
      cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ session_id: 'S1' }), encoding: 'utf8',
    });
    expect(releaseRun.status).toBe(0);
    expect(String(releaseRun.stdout || '')).not.toContain('"decision"');
    expect(String(releaseRun.stdout || '')).not.toContain('UKit completion gate:');
    const durableLedger = (await readExecutionLedger(root, { session_id: 'S1' })) || {};
    const durableVerdict = evaluateCompletion({ state: refreshed, ledger: durableLedger, cwd: root });
    expect(durableVerdict.complete).toBe(true);
    expect(durableVerdict.diagnostics.acceptedEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));

    // A genuinely new user request resets: fresh id, none of the old task's identity.
    route({ session_id: 'S1', prompt: 'hello there' });
    const fresh = shared();
    expect(fresh.taskInstanceId).toBeTruthy();
    expect(fresh.taskInstanceId).not.toBe(first.taskInstanceId);
  });
});

describe('diagnostic request that only QUOTES configuration in its report is not a config mutation', () => {
  const DIAG = 'Điều tra vì sao gate bị kẹt; báo cáo: root cause, bằng chứng, và tham số/cấu hình nào đã thay đổi, nếu có. Không sửa code, không git push, không npm publish, không bypass permission.';
  it('routes READ_ONLY (no CONFIGURATION contract, no config write demand) from the hook', () => {
    route({ session_id: 'S1', prompt: DIAG });
    const c = shared().routeSummary?.executionContract ?? {};
    expect(c.taskKind).toBe('READ_ONLY');
    expect(c.configurationScope).toBeUndefined();
    expect(c.completionEvidence ?? []).not.toContain('operation-verification');
  });
  it('a forward config order stays a CONFIGURATION contract', () => {
    expect(classifyTaskSemantics({ promptText: 'enable dark mode in .ukit/storage/config.json' }).taskKind).toBe('CONFIGURATION');
  });
  it('a forward order with a relative past clause is still a config mutation', () => {
    // "that has changed" names WHICH config — the imperative "set ... to" is the predicate.
    expect(classifyTaskSemantics({ promptText: 'Set the config that has changed to dark mode' }).taskKind).toBe('CONFIGURATION');
  });
  it('a standalone reporting question about what changed is a diagnostic READ_ONLY', () => {
    const standalone = classifyTaskSemantics({ promptText: 'Tham số/cấu hình nào đã thay đổi, nếu có.' });
    expect(standalone.taskKind).toBe('READ_ONLY');
    expect(standalone.statusReport).toBe(true);
    expect(classifyTaskSemantics({ promptText: 'Which configuration has changed, if any?' }).taskKind).toBe('READ_ONLY');
  });
  it('a reporting clause does not strip a real mutation order of its contract or evidence', () => {
    // Hook-routed mixed request: names a source target so the public hook builds a contract
    // (an unmatched bare sentence routes to no contract at all in this fixture). The exact
    // sentence 'Add a dark-mode button; report which configuration changed' is pinned at the
    // classifier level below.
    const mixedPrompt = 'Fix the bug in src/auth/login.js; report which configuration changed';
    route({ session_id: 'S1', prompt: mixedPrompt });
    const contract = shared().routeSummary?.executionContract ?? {};
    expect(contract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(contract.completionEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    // The gate must not release an evidence-free mutation: with no receipts it blocks.
    const block = gateBlock('S1');
    expect(block.decision).toBe('block');
    expect(block.reason).toMatch(/missing/);
    expect(classifyTaskSemantics({ promptText: 'Create a login page and report which config changed' }).taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('a question about a past config change is READ_ONLY, never a forward order', () => {
    const question = classifyTaskSemantics({ promptText: 'Report what change was made to the config' });
    expect(question.taskKind).toBe('READ_ONLY');
    expect(question.configurationScope).toBeUndefined();
    // Control: the real forward imperative keeps its mutation contract.
    expect(classifyTaskSemantics({ promptText: 'Set the config that has changed to dark mode' }).taskKind).toBe('CONFIGURATION');
  });
});

describe('docs-only review owes no verification debt; an explicit rerun still does', () => {
  const DOCS_REVIEW = 'Independent integration-evidence review of existing partial evidence in docs/AI_HANDOFF/reviews/r1.md; no source edits, no provider probes or test execution; report missing acceptance separately';
  it('a docs-only review routes READ_ONLY without verification evidence from the hook', () => {
    route({ session_id: 'S1', prompt: DOCS_REVIEW });
    const c = shared().routeSummary?.executionContract ?? {};
    expect(c.taskKind).toBe('READ_ONLY');
    expect(c.completionEvidence ?? []).not.toContain('verification-evidence');
    expect(c.completionEvidence ?? []).not.toContain('operation-verification');
  });
  it('apply keeps verification evidence only for verify-only reruns, never inherited by plain READ_ONLY', () => {
    expect(classifyTaskSemantics({ promptText: 're-run the auth suite to verify the fix' }))
      .toMatchObject({ taskKind: 'READ_ONLY', verificationOnly: true });
    const inherited = { completionEvidence: ['verification-evidence'] };
    expect(applyTaskSemantics(inherited, { taskKind: 'READ_ONLY', verificationOnly: true }).completionEvidence)
      .toEqual(['verification-evidence']);
    expect(applyTaskSemantics(inherited, classifyTaskSemantics({ promptText: DOCS_REVIEW })).completionEvidence)
      .not.toContain('verification-evidence');
  });
});

describe('a genuinely new task resets instead of borrowing', () => {
  it('a new no-route turn does not carry the previous contract under a fresh task id', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'hello there' });
    const next = shared();
    expect(next.taskInstanceId).toBeTruthy();
    if (next.taskInstanceId !== first.taskInstanceId) {
      const carried = next.routeSummary?.executionContract;
      expect(carried?.taskKind ?? null).not.toBe('CODE_IMPLEMENTATION');
    }
  });
});

describe('bounded pure detectors and identity mirror', () => {
  const SAMPLE = 'UKit completion gate: missing write-evidence, verification-evidence. [task=task-38b9582f0f7b1ea13e32e1f798a4206d contract=CONFIGURATION accepted-count=0 rejected=none]';
  it('the gate envelope detector is exact and mirrored across runtime and route-task', () => {
    for (const detector of [isCompletionGateContinuationText, mirrorDetector]) {
      expect(detector(SAMPLE)).toBe(true);
      expect(detector(`  ${SAMPLE}  `)).toBe(true);
      expect(detector('UKit completion gate: missing write-evidence.')).toBe(false);
      expect(detector('please fix the login crash in src/auth/login.js')).toBe(false);
      expect(detector(SAMPLE.replace('accepted-count=0', 'accepted-count=2'))).toBe(true);
      expect(detector('UKit completion gate: missing evidence [task=abc contract=CODE accepted-count=x rejected=none]')).toBe(false);
      expect(detector('')).toBe(false);
      expect(detector(null)).toBe(false);
    }
  });
  it('task-route refresh rights honor hook-established origins; the CLI is not a provenance source', () => {
    // The hook stamped a verified system continuation: a same-prompt refresh (e.g. the
    // route-task CLI) keeps the task — real supported usage, no manual flag.
    const systemResumed = { taskInstanceId: 'task-prev', source: 'task-route', taskIdOrigin: 'system', routingContext: { lastExplicitUserPromptText: CODING } };
    expect(reuseOrMintTaskInstanceId({ previousState: systemResumed, promptText: CODING })).toEqual({ id: 'task-prev', origin: 'hook' });
    // Raw gate text against a state the hook never verified is just a new request:
    // the CLI consumes no markers and derives no provenance from prompt content.
    const unverified = { taskInstanceId: 'task-prev', source: 'task-route', taskIdOrigin: 'fresh', routingContext: { lastExplicitUserPromptText: CODING } };
    expect(reuseOrMintTaskInstanceId({ previousState: unverified, promptText: 'UKit completion gate: missing write-evidence. [task=task-prev contract=CODE_IMPLEMENTATION accepted-count=0 rejected=none]' }).id)
      .not.toBe('task-prev');
  });
  it('a system-originated refresh keeps the same task across later same-prompt turns', () => {
    const systemResumed = { taskInstanceId: 'task-prev', source: 'task-route', taskIdOrigin: 'system', routingContext: { lastExplicitUserPromptText: CODING } };
    expect(reuseOrMintTaskInstanceId({ previousState: systemResumed, promptText: CODING }).id).toBe('task-prev');
    expect(reuseOrMintTaskInstanceId({ previousState: systemResumed, promptText: 'a different request' }).id).not.toBe('task-prev');
  });
});
