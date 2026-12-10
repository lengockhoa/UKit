// Wave 7 (N=3): V5-06 rule -> action -> proof trace through the real receipt path (recordExecutionReceipt is what the
// Claude Code / omp hooks and the Codex ledger CLI call). Temp project roots only; no network.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  recordExecutionReceipt,
  readExecutionLedger,
  playbookStatus,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'w73-rap-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const route = (sessionId, over = {}) => ({
  sessionId,
  requestKey: `req-${sessionId}`,
  routingContext: { lastExplicitUserPromptText: 'implement the export button' },
  routeSummary: {
    executionMode: 'local-build',
    taskType: 'non-trivial',
    playbookId: 'feature-implementation',
    playbookReason: 'task-type-match',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    ...over,
  },
});
const seed = (sessionId, over) => {
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(route(sessionId, over)));
};
const record = (sessionId, toolName, toolInput, toolOutput = { output: 'done' }) => recordExecutionReceipt({
  projectRoot: root,
  payload: { hook_event_name: 'PostToolUse', tool_name: toolName, session_id: sessionId, tool_input: toolInput, tool_output: toolOutput },
  harness: 'claude-code',
});
const test = (sid, command, exitCode) => record(sid, 'Bash', { command }, { output: exitCode === 0 ? 'pass' : 'fail', exitCode });
const done = (ledger) => Object.fromEntries(ledger.playbookTrace.stepsDone.map((s) => [s.id, s.evidence]));

describe('rule to action to proof on an installed task', () => {
  // V5-06 #124
  it('the trace records the routing reason that selected the rule next to the action it changed', async () => {
    seed('s1');
    await record('s1', 'Edit', { file_path: 'src/export.tsx' });
    const ledger = await readExecutionLedger(root, { session_id: 's1' });
    expect(ledger.playbookTrace).toMatchObject({ playbookId: 'feature-implementation', reason: 'task-type-match' });
    expect(ledger.playbookTrace.outputs).toEqual(['src/export.tsx']);
    expect(done(ledger).implement).toBe('src/export.tsx');
  });

  // V5-06 #124
  it('a different routing reason is what the trace carries, not a fixed label', async () => {
    seed('s2', { playbookReason: 'fix-loop-escalation' });
    await record('s2', 'Edit', { file_path: 'src/a.ts' });
    const ledger = await readExecutionLedger(root, { session_id: 's2' });
    expect(ledger.playbookTrace.reason).toBe('fix-loop-escalation');
  });

  // V5-06 #327
  it('a plan that only mentions the rule is not proof: reading the playbook loads it but proves no step and leaves verification pending', async () => {
    seed('s3');
    await record('s3', 'Read', { file_path: path.join(root, 'playbooks', 'feature-implementation.md') });
    const ledger = await readExecutionLedger(root, { session_id: 's3' });
    expect(ledger.playbookTrace.loaded).toBe(true);
    expect(ledger.playbookTrace.stepsDone).toEqual([]);
    expect(ledger.playbookTrace.verification).toBe('pending');
    expect(ledger.playbookTrace.outputs).toEqual([]);
  });

  // V5-06 #327
  it('resulting proof is the executed command: the verify step carries the exact command that passed after the write', async () => {
    seed('s4');
    await record('s4', 'Edit', { file_path: 'src/export.tsx' });
    await test('s4', 'yarn vitest run src/export', 0);
    const ledger = await readExecutionLedger(root, { session_id: 's4' });
    expect(done(ledger).verify).toBe('yarn vitest run src/export');
    expect(ledger.playbookTrace.verification).toBe('passed');
  });

  // V5-06 #323
  it('the exit result of the real command decides the proof: a failing exit code is recorded as failed and never as passed', async () => {
    seed('s5');
    await record('s5', 'Edit', { file_path: 'src/export.tsx' });
    await test('s5', 'yarn vitest run src/export', 1);
    const ledger = await readExecutionLedger(root, { session_id: 's5' });
    const verification = ledger.receipts.filter((r) => r.kind === 'verification');
    expect(verification).toHaveLength(1);
    expect(verification[0]).toMatchObject({ success: false, exitCode: 1 });
    expect(ledger.playbookTrace.verification).toBe('failed');
    expect(done(ledger).verify).toBeUndefined();
  });

  // V5-06 #323
  it('a verification that ran before the write does not prove the changed action', async () => {
    seed('s6');
    await test('s6', 'yarn vitest run src/export', 0);
    await record('s6', 'Edit', { file_path: 'src/export.tsx' });
    const ledger = await readExecutionLedger(root, { session_id: 's6' });
    expect(done(ledger).verify).toBeUndefined();
    expect(ledger.playbookTrace.verification).toBe('pending');
  });

  // V5-06 #263
  it('guidance counts as loaded only when that playbook file is read, and a read of another playbook does not load it', async () => {
    seed('s7');
    await record('s7', 'Read', { file_path: path.join(root, 'playbooks', 'bug-fix.md') });
    const other = await readExecutionLedger(root, { session_id: 's7' });
    expect(other.playbookTrace.loaded).toBe(false);
    await record('s7', 'Read', { file_path: path.join(root, 'playbooks', 'feature-implementation.md') });
    const own = await readExecutionLedger(root, { session_id: 's7' });
    expect(own.playbookTrace.loaded).toBe(true);
  });

  it('the status summary of an installed task names the playbook, the reason and exactly which steps still lack proof', async () => {
    seed('s8');
    await record('s8', 'Read', { file_path: 'src/analog.ts' });
    await record('s8', 'Edit', { file_path: 'src/export.tsx' });
    const mid = await playbookStatus(root, { session_id: 's8' });
    expect(mid).toMatchObject({ playbookId: 'feature-implementation', playbookReason: 'task-type-match' });
    expect(mid.summary).toBe('playbook feature-implementation: 2/3 steps, missing: verify');
    await test('s8', 'yarn vitest run src/export', 0);
    const end = await playbookStatus(root, { session_id: 's8' });
    expect(end.summary).toBe('playbook feature-implementation: 3/3 steps');
  });

  it('proof attaches to the session that did the work: another session on the same project does not inherit it', async () => {
    seed('s9a');
    await record('s9a', 'Edit', { file_path: 'src/a.ts' });
    await test('s9a', 'yarn vitest run src/a', 0);
    seed('s9b');
    await record('s9b', 'Edit', { file_path: 'src/b.ts' });
    const b = await readExecutionLedger(root, { session_id: 's9b' });
    expect(b.playbookTrace.outputs).toEqual(['src/b.ts']);
    expect(b.playbookTrace.verification).toBe('pending');
    const a = await readExecutionLedger(root, { session_id: 's9a' });
    expect(a.playbookTrace.verification).toBe('passed');
  });
});
