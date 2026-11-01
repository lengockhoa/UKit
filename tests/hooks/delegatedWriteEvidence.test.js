// A worker's write/verification reaches the parent only through host data: the child ledger names the parent
// (host-written session header -> ukit_parent_session_id), the write is after the task began, in this workspace,
// and the file still holds the worker's bytes. Marker text, replies and "completed" never count.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { evaluateCompletion, recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root; let n = 0;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-deleg-'));
  fs.writeFileSync(path.join(root, 'README.md'), 'a teh typo\n');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const route = (taskInstanceId = 'task-P', playbookId = 'bug-fix') => ({
  sessionId: 'PARENT', taskInstanceId, requestKey: 'rk-1', routeSummary: { playbookId, expectedSourceFiles: ['README.md'],
    executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence'] } } });
const setup = (st) => {
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(st));
};
const rec = (session, tool_name, tool_input, extra = {}, tool_response = { exitCode: 0 }) => recordExecutionReceipt({ projectRoot: root, harness: 'omp',
  payload: { session_id: session, tool_name, tool_use_id: `u${++n}`, tool_input, tool_response, ...extra } });
// The child session has its own route state slot (sidecar); the shared slot belongs to the parent.
const childRoute = (child, task) => {
  const dir = path.join(root, '.ukit/storage/cache/route-state'); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${child}.json`), JSON.stringify({ ...route(task), sessionId: child }));
};
const missing = async (st, ledgerSession = 'PARENT') => evaluateCompletion({ state: st, ledger: (await readExecutionLedger(root, { session_id: ledgerSession })) || {}, cwd: root }).missingEvidence;
const fixFile = () => fs.writeFileSync(path.join(root, 'README.md'), 'a the typo\n');

describe('delegated write -> parent evidence', () => {
  it('without any worker the parent still owes write evidence (control)', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    expect(await missing(st)).toContain('write-evidence');
  });
  it('a host-linked worker write after the task began satisfies write-evidence; separate ledgers stay separate', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    fixFile();
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'PARENT' });
    expect(await missing(st)).not.toContain('write-evidence');
    const parent = await readExecutionLedger(root, { session_id: 'PARENT' });
    expect(parent.writeSucceeded).toBe(false);                        // not merged into the parent's own ledger
    expect(parent.receipts.some((r) => r.kind === 'write')).toBe(false);
  });
  it('forged: the marker/model text without a host-linked child ledger proves nothing', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    fixFile();
    await rec('PARENT', 'Task', { prompt: '[ukit-task task-P] fix it' }, {}, { status: 'completed', agentId: 'agent-1' });
    expect(await missing(st)).toContain('write-evidence');
  });
  it('wrong parent: a worker linked to another session does not count', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    fixFile();
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'OTHER' });
    expect(await missing(st)).toContain('write-evidence');
  });
  it('unlinked session writing the same file does not count', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    fixFile();
    await rec('STRANGER', 'Edit', { file_path: path.join(root, 'README.md') });
    expect(await missing(st)).toContain('write-evidence');
  });
  it('wrong task/scope: a worker write to a file the task does not expect does not count', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    fs.writeFileSync(path.join(root, 'other.js'), 'x');
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'other.js') }, { ukit_parent_session_id: 'PARENT' });
    expect(await missing(st)).toContain('write-evidence');
  });
  it('completed but no write: a worker that only read gives nothing', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Read', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'PARENT' }, 'x');
    expect(await missing(st)).toContain('write-evidence');
  });
  it('stale: a source change after the worker wrote invalidates the evidence', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    fixFile();
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'PARENT' });
    expect(await missing(st)).not.toContain('write-evidence');
    fs.writeFileSync(path.join(root, 'README.md'), 'changed later\n');
    expect(await missing(st)).toContain('write-evidence');
  });
  it('duplicate/late: repeating the worker write is idempotent; a worker write that predates the task is ignored', async () => {
    const st = route(); setup(st);
    fixFile();
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'PARENT' });   // before the parent's task ledger exists
    await new Promise((r) => setTimeout(r, 15));
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    expect(await missing(st)).toContain('write-evidence');                                                             // predates the task
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'PARENT' });
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, { ukit_parent_session_id: 'PARENT' });
    expect(await missing(st)).not.toContain('write-evidence');
  });
});

describe('bug-fix floor from a host-linked worker', () => {
  it('worker failing then passing repro + root-cause attestation fill the floor; an unlinked worker does not', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    const link = { ukit_parent_session_id: 'PARENT' };
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 1 });
    fixFile();
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link);
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 });
    await rec('CHILD', 'Bash', { command: 'UKIT_EVIDENCE="class=root-cause;claim=typo teh in README" true' }, link, { exitCode: 0 });
    const m = await missing(st);
    expect(m).not.toContain('repro-before');
    expect(m).not.toContain('repro-after');
    expect(m).not.toContain('root-cause');
  });
  it('no worker: the floor is still owed (not exempt because the work is small)', async () => {
    const st = route(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    const m = await missing(st);
    expect(m).toEqual(expect.arrayContaining(['repro-before', 'repro-after', 'root-cause']));
  });
  it('review: a linked worker that wrote nothing valid cannot supply the floor verification either', async () => {
    const st = { ...route(), routeSummary: { ...route().routeSummary, playbookId: 'bug-fix' } }; setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Bash', { command: 'npm test' }, { ukit_parent_session_id: 'PARENT' }, { exitCode: 1 });
    await rec('CHILD', 'Bash', { command: 'npm test' }, { ukit_parent_session_id: 'PARENT' });
    const verdict = evaluateCompletion({ state: st, ledger: (await readExecutionLedger(root, { session_id: 'PARENT' })) || {}, cwd: root });
    expect(verdict.missingEvidence).toContain('write-evidence');
    expect(verdict.missingEvidence).toEqual(expect.arrayContaining(['repro-before', 'repro-after', 'root-cause']));
  });
});

describe('delegated verification binding (false-PASS regressions)', () => {
  const link = { ukit_parent_session_id: 'PARENT' };
  const tick = () => new Promise((r) => setTimeout(r, 8));
  const withRouted = () => { const st = route(); st.routeSummary.preferredOrder = ['npm test']; return st; };
  const floorMissing = async (st) => (await missing(st)).filter((m) => ['repro-before', 'repro-after', 'root-cause'].includes(m));
  const attest = () => rec('CHILD', 'Bash', { command: 'UKIT_EVIDENCE="class=root-cause;claim=typo teh in README" true' }, link, { exitCode: 0 });

  it('a repro-before failure that precedes the write stays valid; the pass after the write completes the floor', async () => {
    const st = withRouted(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 1 }); await tick();
    fixFile(); await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link); await tick();
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 });
    await attest();
    expect(await floorMissing(st)).toEqual([]);
  });
  it('an unrelated command passing after the write does not certify it, even with its own earlier failure', async () => {
    const st = withRouted(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Bash', { command: 'node unrelated-check.js' }, link, { exitCode: 1 }); await tick();
    fixFile(); await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link); await tick();
    await rec('CHILD', 'Bash', { command: 'node unrelated-check.js' }, link, { exitCode: 0 });
    await attest();
    expect(await floorMissing(st)).toContain('repro-after');
  });
  it('a pass recorded before the write does not certify the state after it', async () => {
    const st = withRouted(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 1 }); await tick();
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 }); await tick();
    fixFile(); await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link);
    await attest();
    expect(await floorMissing(st)).toContain('repro-after');
  });
  it('a pass stamped in the same millisecond as the write is not provably after it (fails closed)', async () => {
    const st = withRouted(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 1 }); await tick();
    fixFile();
    const spy = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 5);
    try {
      await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link);
      await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 });
    } finally { spy.mockRestore(); }
    await attest();
    expect(await floorMissing(st)).toContain('repro-after');
  });
  it('a pass for an earlier revision does not certify a later edit; a fresh pass does', async () => {
    const st = withRouted(); setup(st);
    await rec('PARENT', 'Read', { file_path: path.join(root, 'README.md') }, {}, 'x');
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 1 }); await tick();
    fixFile(); await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link); await tick();
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 }); await tick();
    fs.writeFileSync(path.join(root, 'README.md'), 'a the typo again\n');
    await rec('CHILD', 'Edit', { file_path: path.join(root, 'README.md') }, link);
    await attest();
    expect(await floorMissing(st)).toContain('repro-after');
    await tick();
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 });
    await rec('CHILD', 'Bash', { command: 'npm test' }, link, { exitCode: 0 });   // duplicate/late receipt is idempotent
    expect(await floorMissing(st)).toEqual([]);
  });
});
