// omp 18.12.6 bash contract: details.exitCode is set only for a non-zero exit; an undefined exit, timeout and cancel throw
// (isError). So a foreground PostToolUse with isError:false and no exit field is native exit 0. A background launch, a
// proc:// read, a failure or a result without host details never is.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root; let n = 0;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ompexit-')); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
// Same shape the omp bridge builds in runToolResult.
const ompRec = (command, { details, isError = false, text = '' } = {}) => {
  const toolOutput = { ...(details || {}), output: text, stdout: text, exitCode: details?.exitCode, isError, details };
  // The bridge hands the payload to hooks as JSON, which drops an undefined exitCode.
  const wire = (v) => JSON.parse(JSON.stringify(v));
  return recordExecutionReceipt({ projectRoot: root, harness: 'omp', payload: wire({
    session_id: 'S', hook_event_name: isError ? 'PostToolUseFailure' : 'PostToolUse', tool_name: 'Bash', tool_use_id: `u${++n}`,
    tool_input: { command }, tool_output: toolOutput, tool_response: { ...toolOutput, content: [{ type: 'text', text }] },
    tool_result: { content: [{ type: 'text', text }], details, isError } }) });
};
const last = async () => ((await readExecutionLedger(root, { session_id: 'S' })) || {}).receipts?.filter((r) => r.kind === 'verification').pop();

describe('omp foreground bash exit mapping', () => {
  it('isError:false, details without exitCode -> host-proven exit 0 (test-verified)', async () => {
    await ompRec('npm test', { details: { meta: {} }, text: '12 passed' });
    const r = await last();
    expect(r.success).toBe(true);
    expect(r.exitProof).toBe('host-contract');
    expect(r.verdict.kind).toBe('test-verified');
  });
  it('empty output with a clean foreground result is still exit 0 only because of the host contract', async () => {
    await ompRec('npm test', { details: {}, text: '' });
    expect((await last()).exitProof).toBe('host-contract');
  });
  it('non-zero native exit -> failed, no proof of success', async () => {
    await ompRec('npm test', { details: { exitCode: 1 }, text: '1 failed', isError: true });
    const r = await last();
    expect(r.success).toBe(false);
    expect(r.exitProof).toBeUndefined();
    expect(r.verdict.kind).toBe('failed');
  });
  it('isError with no exit field (timeout / cancel / missing status) -> failed, never exit 0', async () => {
    await ompRec('npm test', { details: {}, isError: true, text: 'Command timed out' });
    const r = await last();
    expect(r.success).toBe(false);
    expect(r.exitProof).toBeUndefined();
  });
  it('background launch ack -> unproven, no exit proof', async () => {
    await ompRec('npm test', { details: { async: { state: 'running', jobId: 'bg_1' } }, text: 'Backgrounded early' });
    const r = await last();
    expect(r.success).toBe(false);
    expect(r.exitStatusUnproven).toBe(true);
    expect(r.exitProof).toBeUndefined();
    expect(r.verdict.kind).toBe('unproven');
  });
  it('a result with no host details object carries no proof', async () => {
    await ompRec('npm test', { text: 'ok' });
    expect((await last()).exitProof).toBeUndefined();
  });
  it('another harness never gets the omp mapping', async () => {
    await recordExecutionReceipt({ projectRoot: root, harness: 'codex', payload: { session_id: 'S', hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: 'c1',
      tool_input: { command: 'npm test' }, tool_output: { isError: false, details: {}, output: 'ok' }, tool_response: { output: 'ok' } } });
    expect((await last()).exitProof).toBeUndefined();
  });
});
