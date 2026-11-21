// Background verification lifecycle: launch ack (unproven) -> host-written task output file read back by the
// agent -> completion receipt bound to the launch by backgroundTaskId, with the runner's exit status taken from
// the host footer "[exited with code N]". Replay, not a live host: it proves what the ledger accepts.
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root; let tasks; let transcript; let n = 0;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-bgc-'));
  tasks = path.join(root, 'tmp', 'tasks'); fs.mkdirSync(tasks, { recursive: true });
  transcript = path.join(root, 'session.jsonl'); fs.writeFileSync(transcript, '');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
const rec = (payload, sid = 'S') => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
  payload: { session_id: sid, transcript_path: transcript, tool_use_id: `u${++n}`, ...payload } });
const launch = (id, command = 'yarn vitest run', sid = 'S') => rec({ tool_name: 'Bash', tool_input: { command, run_in_background: true },
  tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id } }, sid);
// The host delivers a task-notification (transcript, not runner-writable) when a backgrounded run exits; mirror
// it for any output body that ends with the host footer.
const out = (id, body) => {
  const f = path.join(tasks, `${id}.output`); fs.writeFileSync(f, body);
  const m = /\[exited with code (-?\d+)\]\s*$/.exec(body);
  if (m) fs.appendFileSync(transcript, `${JSON.stringify({ type: 'queue-operation', operation: 'enqueue',
    content: `<task-notification> <task-id>${id}</task-id> <status>${m[1] === '0' ? 'completed' : 'failed'}</status> <summary>x (exit code ${m[1]})</summary> </task-notification>` })}\n`);
  return f;
};
const read = (file, sid = 'S', response) => rec({ tool_name: 'Read', tool_input: { file_path: file },
  tool_response: response ?? { file: { content: fs.readFileSync(file, 'utf8') } } }, sid);
const verifs = async (sid = 'S') => ((await readExecutionLedger(root, { session_id: sid })) || {}).receipts?.filter((r) => r.kind === 'verification') || [];

const state = { sessionId: 'S', routingContext: { mutationOrder: true }, routeSummary: {
  executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['verification-evidence'] },
} };
const gate = async () => evaluateCompletion({ state, ledger: await readExecutionLedger(root, { session_id: 'S' }), cwd: root });

describe('background recovery diagnostics', () => {
  it('pending launch asks to wait for the SAME job, never calls it a pipeline or requests a duplicate', async () => {
    await launch('pending', 'yarn release:verify');
    const r = await gate();
    expect(r.reason).toContain('pending');
    expect(r.reason).toContain('Wait for the same job');
    expect(r.reason).not.toContain('ran in a pipeline');
    expect(r.reason).not.toContain('Re-run');
  });
  it('host completion plus Bash/grep is not ingestion; recovery names Read, then Read releases Stop', async () => {
    await launch('bk1n4wpks', 'yarn release:verify');
    const f = out('bk1n4wpks', 'passed\n[exited with code 0]\n');
    await rec({ tool_name: 'Bash', tool_input: { command: `grep passed ${f}` }, tool_response: { stdout: 'passed', exitCode: 0 } });
    expect(await verifs()).toHaveLength(1);
    const r = await gate();
    expect(r.reason).toContain('host completion exit 0');
    expect(r.reason).toContain('Read');
    expect(r.reason).not.toContain('pipeline');
    await read(f);
    expect((await gate()).complete).toBe(true);
    // A later unproven launch cannot mask an already valid completion.
    await launch('next');
    expect((await gate()).complete).toBe(true);
  });
  it('failed runner gets failure recovery, not pending or pipeline', async () => {
    await launch('failed');
    await read(out('failed', 'FAIL\n[exited with code 1]\n'));
    expect((await gate()).reason).toContain('failed verification output');
    expect((await gate()).complete).not.toBe(true);
  });
  it('completion stays bound to launch content: analysis docs stale it, living STATUS does not', async () => {
    const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
    fs.mkdirSync(path.join(root, 'docs/analysis'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/analysis/checkpoint.md'), 'before\n');
    fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\ntmp/\nsession.jsonl\n');
    git('init', '-q'); git('config', 'user.email', 'test@example.invalid'); git('config', 'user.name', 'Test');
    git('add', '.'); git('commit', '-qm', 'fixture');
    await launch('fresh');
    await read(out('fresh', 'ok\n[exited with code 0]\n'));
    expect((await gate()).complete).toBe(true);
    fs.writeFileSync(path.join(root, 'docs/STATUS.md'), 'bookkeeping\n');
    expect((await gate()).complete).toBe(true);
    fs.writeFileSync(path.join(root, 'docs/analysis/checkpoint.md'), 'after\n');
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.reason).toContain('stale');
    expect(r.reason).not.toContain('pipeline');
  });
  it('a masked wrapper is not called a pipeline without actual pipeline evidence', async () => {
    await rec({ tool_name: 'Bash', tool_input: { command: 'yarn test; true' }, tool_response: { exitCode: 0 } });
    expect((await gate()).reason).toContain('shell wrapper');
    expect((await gate()).reason).not.toContain('ran in a pipeline');
  });
});

describe('background completion capture', () => {
  it('launch ack alone is unproven; the host output footer exit 0 then proves a pass for THAT launch', async () => {
    await launch('b1');
    expect((await verifs()).map((r) => r.verdict.kind)).toEqual(['unproven']);
    await read(out('b1', 'Tests 9 passed\n\n[exited with code 0]\n'));
    const v = await verifs();
    expect(v).toHaveLength(2);
    expect(v[1]).toMatchObject({ success: true, exitCode: 0, backgroundCompletion: 'b1', command: 'yarn vitest run' });
    expect(v[1].verdict.kind).toBe('test-verified');
  });
  it('a failing footer is a failed verdict, never a pass', async () => {
    await launch('b2');
    await read(out('b2', '2 failed\n\n[exited with code 1]\n'));
    const v = await verifs();
    expect(v[1]).toMatchObject({ success: false, exitCode: 1 });
    expect(v[1].verdict.kind).toBe('failed');
  });
  it('a "passed" text line without the host footer is not proof (partial / still running)', async () => {
    await launch('b3');
    await read(out('b3', 'Tests 9 passed\n'));
    expect(await verifs()).toHaveLength(1);
  });
  it('duplicate completion is counted once', async () => {
    await launch('b4');
    const f = out('b4', 'ok\n\n[exited with code 0]\n');
    await read(f); await read(f);
    expect(await verifs()).toHaveLength(2);
  });
  it('a completion with no matching launch (other task / unknown id) is rejected', async () => {
    await launch('b5');
    await read(out('zz', 'ok\n\n[exited with code 0]\n'));
    expect((await verifs()).filter((r) => r.backgroundCompletion)).toHaveLength(0);
  });
  it('a completion read in another session finds no launch', async () => {
    await launch('b6', 'yarn vitest run', 'A');
    await read(out('b6', 'ok\n\n[exited with code 0]\n'), 'B');
    expect((await verifs('B')).filter((r) => r.backgroundCompletion)).toHaveLength(0);
  });
  it('a late completion keeps the LAUNCH tree fingerprint, not the current tree', async () => {
    await launch('b7');
    const [l] = await verifs();
    fs.writeFileSync(path.join(root, 'late-change.txt'), 'changed after launch');
    await read(out('b7', 'ok\n\n[exited with code 0]\n'));
    const v = await verifs();
    expect(v[1].workspaceFp).toBe(l.workspaceFp);
  });
  it('output file older than the launch is rejected (stale file reused under the same id)', async () => {
    const f = out('b8', 'ok\n\n[exited with code 0]\n');
    const old = new Date(Date.now() - 3600_000); fs.utimesSync(f, old, old);
    await launch('b8');
    await read(f);
    expect((await verifs()).filter((r) => r.backgroundCompletion)).toHaveLength(0);
  });
  it('reading an unrelated file is untouched', async () => {
    const f = path.join(root, 'notes.txt'); fs.writeFileSync(f, 'x\n[exited with code 0]\n');
    await read(f);
    expect(await verifs()).toHaveLength(0);
  });
  it('Stop gate: ack alone blocks, footer exit 0 satisfies verification, footer exit 1 keeps blocking', async () => {
    const state = { sessionId: 'S', routingContext: { mutationOrder: true, lastExplicitUserPromptText: 'Fix src/a.js and add tests' },
      routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } };
    const gate = async () => evaluateCompletion({ state, ledger: (await readExecutionLedger(root, { session_id: 'S' })) || {}, cwd: root });
    await rec({ tool_name: 'Edit', tool_input: { file_path: path.join(root, 'src/a.js') } });
    await launch('g1');
    expect((await gate()).missingEvidence).toContain('verification-evidence');
    await read(out('g1', 'FAIL\n\n[exited with code 1]\n'));
    expect((await gate()).missingEvidence).toContain('verification-evidence');
    await launch('g2');
    await read(out('g2', 'ok\n\n[exited with code 0]\n'));
    const r = await gate();
    expect({ m: r.missingEvidence, c: r.complete }).toEqual({ m: [], c: true });
  });
});

describe('background log wrapper `<runner> > F 2>&1; echo TAG=$? >> F`', () => {
  const wrapped = (log) => `yarn vitest run > ${log} 2>&1; echo EXIT=$? >> ${log}`;
  const run = async (id, logBody, mkCmd = wrapped) => {
    const log = path.join(root, 'run.log');
    if (logBody !== null) fs.writeFileSync(log, logBody);
    await launch(id, mkCmd(log));
    await read(out(id, 'x\n[exited with code 0]\n'));
    return log;
  };
  it('EXIT=0 in the log proves success', async () => {
    await run('lw0', 'tests ok\nEXIT=0\n');
    expect((await gate()).complete).toBe(true);
  });
  it('EXIT=1 in the log proves failure', async () => {
    await run('lw1', 'FAIL\nEXIT=1\n');
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.reason).toContain('failed verification output');
  });
  it('missing log stays unproven and guidance names the log file, not a full rerun', async () => {
    await run('lw2', null);
    const r = await gate();
    expect(r.complete).not.toBe(true);
    expect(r.reason).toContain('Use Read on the log file');
    expect(r.reason).toContain('run.log');
  });
  it('a directory at the log path is never followed', async () => {
    const dir = path.join(root, 'd.log'); fs.mkdirSync(dir);
    await launch('lw3', wrapped(dir));
    await read(out('lw3', 'x\n[exited with code 0]\n'));
    expect((await gate()).complete).not.toBe(true);
  });
  it('different append file is not the same shape and stays unproven', async () => {
    const a = path.join(root, 'a.log'); fs.writeFileSync(a, 'EXIT=0\n');
    await launch('lw4', `yarn vitest run > ${a} 2>&1; echo EXIT=$? >> ${path.join(root, 'b.log')}`);
    await read(out('lw4', 'x\n[exited with code 0]\n'));
    expect((await gate()).complete).not.toBe(true);
  });
});
