// Regression: a host-backgrounded Bash call answers with a launch acknowledgement
// (Claude Code: tool_response.backgroundTaskId / "Command running in background with ID: …").
// The command has not finished, so that response carries no exit status and must not mint
// verification evidence. A foreground run with a real exit status still does.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bgack-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
let n = 0;
const rec = (command, response, extra = {}) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
  payload: { session_id: 'S', tool_name: 'Bash', tool_use_id: `u${++n}`, tool_input: { command, ...extra }, tool_response: response } });
const verifs = async () => ((await readExecutionLedger(root, { session_id: 'S' })) || {}).receipts?.filter((r) => r.kind === 'verification') || [];

describe('background launch acknowledgement is not verification evidence', () => {
  it('structured backgroundTaskId ack: unproven, not test-verified', async () => {
    await rec('yarn vitest run', { stdout: '', stderr: '', interrupted: false, backgroundTaskId: 'b1' }, { run_in_background: true });
    const [r] = await verifs();
    expect(r.success).toBe(false);
    expect(r.exitStatusUnproven).toBe(true);
    expect(r.verdict.kind).toBe('unproven');
  });
  it('text ack form is also unproven', async () => {
    await rec('yarn vitest run', 'Command running in background with ID: b2. Output is being written to: /tmp/x');
    const [r] = await verifs();
    expect(r.exitStatusUnproven).toBe(true);
    expect(r.verdict.kind).toBe('unproven');
  });
  it('negative control: foreground run with exit 0 still verifies', async () => {
    await rec('yarn vitest run', { stdout: 'ok', stderr: '', interrupted: false, exitCode: 0 });
    const [r] = await verifs();
    expect(r.success).toBe(true);
    expect(r.verdict.kind).toBe('test-verified');
  });
  it('negative control: foreground failure is still failed, not unproven', async () => {
    await rec('yarn vitest run', { stdout: 'x', stderr: '', exitCode: 1 });
    const [r] = await verifs();
    expect(r.success).toBe(false);
    expect(r.exitStatusUnproven).toBeUndefined();
  });
  it('mentioning the ack text in ordinary output is not an ack', async () => {
    await rec('yarn vitest run', { stdout: 'see: Command running in background with ID: z', exitCode: 0 });
    const [r] = await verifs();
    expect(r.verdict.kind).toBe('test-verified');
  });
  // Live omp 18.12.6 evidence (/tmp/p0r5 seq 189): "Backgrounded early to handle an incoming message…", details.async.state running.
  it('omp backgrounded bash (details.async running, no exit status) is unproven, not test-verified', async () => {
    const response = { output: 'Backgrounded early to handle an incoming message; the command keeps running: job bg_1', isError: false,
      details: { async: { state: 'running', jobId: 'bg_1' } } };
    await rec('npm test', response);
    const [r] = await verifs();
    expect(r.success).toBe(false);
    expect(r.exitStatusUnproven).toBe(true);
    expect(r.backgroundTaskId).toBe('bg_1');
    expect(r.verdict.kind).toBe('unproven');
  });
  it('omp foreground pass whose details carry no exitCode keeps the host convention (still verifies); async finished is not an ack', async () => {
    await rec('npm test', { output: 'ok', isError: false, details: { wallTimeMs: 40 } });
    await rec('npm test', { output: 'ok', isError: false, details: { async: { state: 'completed', jobId: 'bg_1' } } });
    const rs = await verifs();
    expect(rs.map((r) => r.verdict.kind)).toEqual(['test-verified', 'test-verified']);
  });
});

// Blocker: an omp background `npm test` exposes no exit status anywhere (ack, proc:// read, async-result message).
describe('omp background verification is UNSUPPORTED_EVIDENCE with a foreground steer', () => {
  const ack = { output: 'Backgrounded early to handle an incoming message; job bg_2', isError: false, details: { async: { state: 'running', jobId: 'bg_2' } } };
  const state = () => ({ sessionId: 'S', taskInstanceId: 'task-1', routeSummary: { playbookId: 'bug-fix',
    executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['verification-evidence'] } } });
  const writeState = () => {
    fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state()));
  };
  it('the ack is never a reproduced failure (floor banks no repro-before) and the gate names UNSUPPORTED_EVIDENCE', async () => {
    writeState();
    await rec('npm test', ack);
    const ledger = await readExecutionLedger(root, { session_id: 'S' });
    expect(ledger.bugFixFloor?.reproBefore || {}).toEqual({});
    const verdict = evaluateCompletion({ state: state(), ledger, cwd: root });
    expect(verdict.reason).toMatch(/UNSUPPORTED_EVIDENCE/);
    expect(verdict.reason).toMatch(/foreground/);
    expect(verdict.reason).not.toMatch(/docs\/WORKLOG|tasks\/bg_2\.output/);
  });
  it('a foreground run with a native failing exit still banks repro-before (obligation of a genuine bug-fix is kept)', async () => {
    writeState();
    await rec('npm test', { output: 'FAIL', isError: true, details: { exitCode: 1 } });
    const ledger = await readExecutionLedger(root, { session_id: 'S' });
    expect(Object.values(ledger.bugFixFloor?.reproBefore || {})).toContain(true);
  });
});
