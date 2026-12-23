// The agent often looks at a finished background job with `cat`, or just trusts the host's notification. The
// result is real either way: the Stop evaluation ingests it from the host's own <task-notification>.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const SCRIPT = path.resolve('template_project/.claude/ukit/runtime/execution-ledger.mjs');
let root; let tasks; let transcript; let n = 0;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bgs-'));
  tasks = path.join(root, 'tmp', 'tasks'); fs.mkdirSync(tasks, { recursive: true });
  transcript = path.join(root, 'session.jsonl'); fs.writeFileSync(transcript, '');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const rec = (payload) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
  payload: { session_id: 'S', transcript_path: transcript, tool_use_id: `u${++n}`, ...payload } });
const launch = (id, command = 'yarn vitest run') => rec({ tool_name: 'Bash', tool_input: { command, run_in_background: true },
  tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id } });
const out = (id, body) => { const f = path.join(tasks, `${id}.output`); fs.writeFileSync(f, body); return f; };
// Both wordings are copied from Claude Code 2.1.332.
const notify = (id, code) => fs.appendFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue',
  content: `<task-notification>\n<task-id>${id}</task-id>\n<output-file>${path.join(tasks, `${id}.output`)}</output-file>\n<status>${code ? 'failed' : 'completed'}</status>\n<summary>Background command "x" ${code ? `failed with exit code ${code}` : 'completed (exit code 0)'}</summary>\n</task-notification>` })}\n`);
const stop = () => spawnSync(process.execPath, [SCRIPT, '--evaluate-stop'], { cwd: root, encoding: 'utf8',
  env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'S', transcript_path: transcript }) });
const done = async () => (((await readExecutionLedger(root, { session_id: 'S' })) || {}).receipts || []).filter((r) => r.backgroundCompletion);

describe('background result is credited at Stop', () => {
  it('a pass the agent only looked at with cat is recorded once, for the tree tested at launch', async () => {
    await launch('s1');
    const launched = (await readExecutionLedger(root, { session_id: 'S' })).receipts[0];
    const f = out('s1', 'ok\n\n[exited with code 0]\n');
    notify('s1', 0);
    await rec({ tool_name: 'Bash', tool_input: { command: `cat ${f}` }, tool_response: { stdout: 'ok', exitCode: 0 } });
    expect(await done()).toHaveLength(0);
    stop(); stop();
    const d = await done();
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ success: true, exitCode: 0, command: 'yarn vitest run', verdict: { kind: 'test-verified' } });
    expect(d[0].workspaceFp).toBe(launched.workspaceFp);
  });
  it('a failure in the host wording "failed with exit code 1" is recorded as failed', async () => {
    await launch('s2'); out('s2', 'boom\n\n[exited with code 1]\n'); notify('s2', 1);
    stop();
    expect(await done()).toMatchObject([{ success: false, exitCode: 1, verdict: { kind: 'failed' } }]);
  });
  it('no notification, a footer that disagrees, or a masked runner never becomes a pass', async () => {
    await launch('s3'); out('s3', 'ok\n[exited with code 0]\n');
    await launch('s4'); out('s4', 'ok\n[exited with code 0]\n'); notify('s4', 1);
    await launch('s5', 'yarn test | tail -1'); out('s5', 'x\n[exited with code 0]\n'); notify('s5', 0);
    stop();
    const d = await done();
    expect(d.map((r) => r.backgroundCompletion)).toEqual(['s5']);
    expect(d[0]).toMatchObject({ success: false, exitStatusUnproven: true });
  });
});
