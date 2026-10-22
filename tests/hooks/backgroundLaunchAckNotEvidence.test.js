// Regression: a host-backgrounded Bash call answers with a launch acknowledgement
// (Claude Code: tool_response.backgroundTaskId / "Command running in background with ID: …").
// The command has not finished, so that response carries no exit status and must not mint
// verification evidence. A foreground run with a real exit status still does.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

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
});
