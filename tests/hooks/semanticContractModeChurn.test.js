// Field telemetry (3.4.81 audit): 170+ Stop blocks "semantic contract invariant violation: unchanged
// authoritative task/prompt/engine produced contradictory contracts" on healthy sessions. Root causes:
//   1. The router re-scores executionMode on every tool event while the contract stays the task's own, and
//      the gate re-derived the contract from the CURRENT mode: a find-cause/map-impact contract under a later
//      local-fix mode compared unequal to itself.
//   2. A new task inherited the previous task's evidence tags (a READ_ONLY task's impact-evidence).
//   3. A system-injected turn after an answer-only turn minted a contract from the wakeup wording but bound
//      it to the owner's prompt identity.
// A genuinely contradictory contract (no mode reproduces it) must still block: see readOnlyContractParity.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { reconcileStaleContract } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import * as engine from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const OWNER_PROMPT = 'Đổi cho tôi thành 300 giây luôn đi. Để 180 sợ có những trường hợp nó không đủ';
const FIND_CAUSE = { maxReadPassesBeforeReassess: 3, verificationPolicy: 'root-cause-then-targeted',
  completionRule: 'never-claim-fixed-without-write-and-verification', delegationPolicy: 'allow-specialized-debug-lane' };

function storedState(contract, executionMode, prompt = OWNER_PROMPT) {
  const taskInstanceId = 'task-a174ee7ab8d37bae9272561fa96ab871';
  return { taskInstanceId, contractOrigin: 'classified',
    routingContext: { lastExplicitUserPromptText: prompt, mutationOrder: true },
    semanticIdentity: engine.semanticContractIdentity({ promptText: prompt, targetFile: '', taskInstanceId }),
    routeSummary: { executionMode, executionContract: contract } };
}

describe('semantic contract reconcile is independent of execution-mode churn', () => {
  it('the reported pair (impact+write+verification stored, mode now local-fix) is not a contradiction', async () => {
    const stored = { ...FIND_CAUSE, completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'], taskKind: 'CODE_IMPLEMENTATION' };
    const reconciled = await reconcileStaleContract('/nonexistent', storedState(stored, 'local-fix'));
    expect(reconciled.semanticDiagnostic?.status).toBe('equal');
    expect(reconciled.routeSummary.executionContract).toEqual(stored);
  });

  it('a MIXED contract derived under find-cause stays consistent after the mode drops to local-fix', async () => {
    const prompt = 'Sửa lỗi trong src/a.js rồi commit và deploy lên production';
    const fresh = engine.classifyTaskSemantics({ promptText: prompt });
    expect(fresh.taskKind).toBe('MIXED');
    const stored = engine.applyTaskSemantics({ ...FIND_CAUSE, completionEvidence: ['write-evidence', 'verification-evidence'] }, fresh);
    expect(stored.completionEvidence).toEqual(['write-evidence', 'verification-evidence', 'operation-verification']);
    const reconciled = await reconcileStaleContract('/nonexistent', storedState(stored, 'local-fix', prompt));
    expect(reconciled.semanticDiagnostic?.status).toBe('equal');
    expect(reconciled.routeSummary.executionContract).toEqual(stored);
  });

  it.each([
    ['evidence no mode produces', { completionEvidence: ['impact-evidence'], taskKind: 'CODE_IMPLEMENTATION' }],
    ['a foreign operation tag', { completionEvidence: ['write-evidence', 'verification-evidence', 'operation-verification'], taskKind: 'CODE_IMPLEMENTATION' }],
    ['a different task kind', { completionEvidence: ['impact-evidence'], taskKind: 'READ_ONLY' }],
  ])('still reports a real contradiction: %s', async (_name, contract) => {
    const stored = { ...FIND_CAUSE, ...contract };
    const reconciled = await reconcileStaleContract('/nonexistent', storedState(stored, 'local-fix'));
    expect(reconciled.semanticDiagnostic?.status).toBe('invariant-violation');
    expect(reconciled.routeSummary.executionContract).toEqual(stored);
  });
});

describe('router never stores a contract that contradicts its own prompt (real hooks)', () => {
  let root;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-mode-churn-'));
    fs.cpSync(path.resolve('template_project/.claude'), path.join(root, '.claude'), { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture-only', version: '1.0.0' }));
    fs.mkdirSync(path.join(root, 'src'));
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 1;\n');
    execFileSync('git', ['init', '-q'], { cwd: root });
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const hook = (name, payload) => spawnSync('bash', [path.join(root, '.claude/hooks', name)], {
    cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(payload), encoding: 'utf8', timeout: 20000 });
  const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const prompt = (text) => { hook('skill-router.sh', { session_id: 'S', hook_event_name: 'UserPromptSubmit', prompt: text }); return state(); };
  const tool = (tool_name, tool_input) => { hook('skill-router.sh', { session_id: 'S', hook_event_name: 'PreToolUse', tool_name, tool_input }); return state(); };
  const stop = () => hook('completion-gate.sh', { session_id: 'S', hook_event_name: 'Stop', stop_hook_active: false }).stdout;

  it('a new order after a read-only investigation does not inherit impact-evidence, across mode churn', () => {
    const review = prompt('Review lại luồng timeout trong src/a.js xem tại sao bị lỗi, chỉ điều tra nguyên nhân, không sửa');
    expect(review.routeSummary.executionContract.completionEvidence).toEqual(['impact-evidence']);
    const order = prompt(OWNER_PROMPT);
    expect(order.routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(order.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    const modes = new Set();
    for (const step of [
      ['Edit', { file_path: path.join(root, 'src/a.js') }],
      ['Edit', { file_path: path.join(root, '.claude/hooks/skill-router.sh') }],
      ['Bash', { command: 'ls -d .venv; python3 -m pytest -q tests/x.py 2>&1 | grep -m3 Error' }],
    ]) {
      const s = tool(...step);
      modes.add(s.routeSummary.executionMode);
      expect(s.semanticDiagnostic?.status).not.toBe('invariant-violation');
      expect(s.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    }
    expect(modes.size).toBeGreaterThan(1); // the churn this test exists for really happened
    const out = stop();
    expect(out).not.toContain('invariant violation');
    expect(JSON.parse(out).reason).toMatch(/missing write-evidence, verification-evidence/);
  }, 60_000);

  it('a system continuation after an answer-only turn mints no contract; the parked order still resumes', () => {
    const order = prompt('Sửa lỗi trong src/a.js rồi commit và deploy lên production');
    expect(order.routeSummary.executionContract.taskKind).toBe('MIXED');
    expect(prompt('vậy là đã giải quyết hết được chưa').routeSummary).toBeUndefined();
    const resumed = prompt('This session is being continued from a previous conversation that ran out of context. Pending: check /tmp/cw_suite.log results, then commit + deploy 1.2.57 per release flow.');
    expect(resumed.routeSummary?.executionContract).toBeUndefined();
    expect(tool('Bash', { command: 'curl -s https://example.invalid/api/version' }).routeSummary?.executionContract).toBeUndefined();
    expect(stop()).not.toContain('invariant violation');
    const back = prompt('tiếp tục');
    expect(back.taskInstanceId).toBe(order.taskInstanceId);
    expect(back.routeSummary.executionContract).toEqual(order.routeSummary.executionContract);
    expect(JSON.parse(stop()).reason).toMatch(/operation-verification/);
  }, 60_000);
});
