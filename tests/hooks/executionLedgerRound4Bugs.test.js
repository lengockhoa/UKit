import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  buildPlaybookTrace,
  completionContinuationTaskId,
  checkpointPredecessorLink,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r4-ledger-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'ignore' });

function writeRoute(route) {
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(route));
}
function readLedger(sessionId) {
  return JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/exec-ledger', `${sessionId}.json`), 'utf8'));
}
async function bash(sessionId, command, extra = {}) {
  return recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: sessionId,
      tool_use_id: `tu-${Math.random().toString(16).slice(2)}`,
      tool_input: { command }, tool_output: { output: 'ok', exitCode: 0 }, ...extra,
    },
    harness: 'claude-code',
  });
}

const trace = (receipts) => buildPlaybookTrace({ startedAt: 1, taskType: 'non-trivial', receipts }, 'bug-fix');
const ids = (t) => t.stepsDone.map((s) => s.id);

describe('buildPlaybookTrace only credits receipts that actually succeeded', () => {
  it('a FAILED Edit is not the fix step, an output, or the write anchor', () => {
    const t = trace([
      { kind: 'write', toolName: 'Edit', success: false, file: 'a.js', ts: 2 },
      { kind: 'verification', toolName: 'Bash', success: true, command: 'yarn test', ts: 3 },
    ]);
    expect(ids(t)).not.toContain('fix');
    expect(t.outputs).toEqual([]);
    // no successful write precedes it, so the green run is not post-fix verification
    expect(t.verification).not.toBe('passed');
  });

  it('a failed write does not turn the earlier failing run into a non-reproduce', () => {
    const t = trace([
      { kind: 'write', toolName: 'Edit', success: false, file: 'a.js', ts: 1 },
      { kind: 'verification', toolName: 'Bash', success: false, command: 'yarn test', ts: 2 },
    ]);
    expect(ids(t)).toContain('reproduce');
  });

  it('a FAILED Read does not satisfy the locate step', () => {
    const t = trace([{ kind: 'source', toolName: 'Read', success: false, file: 'src/missing.js', ts: 2 }]);
    expect(ids(t)).not.toContain('locate');
  });

  it('an exit-status-UNPROVEN run is neither the reproduce step nor a failed verification', () => {
    const t = trace([
      { kind: 'verification', toolName: 'Bash', success: false, exitStatusUnproven: true, command: 'yarn test | tail', ts: 2 },
    ]);
    expect(ids(t)).not.toContain('reproduce');
    expect(t.verification).toBe('pending');
  });
});

describe('completionContinuationTaskId reads the real diagnostics tail', () => {
  const tail = (task) => `[task=${task} contract=CODE accepted-count=0 rejected=none]`;
  it('ignores an earlier [task=...] lookalike inside the reason text', () => {
    const text = `UKit completion gate: quoted [task=evil contract=x] earlier. ${tail('real-1')}`;
    expect(completionContinuationTaskId(text)).toBe('real-1');
  });
  it('control: plain text still yields its id', () => {
    expect(completionContinuationTaskId(`UKit completion gate: missing write. ${tail('t-9')}`)).toBe('t-9');
  });
});

describe('checkpointPredecessorLink background-id match is token-bounded', () => {
  function seed() {
    const dir = path.join(root, '.ukit/storage/cache/exec-ledger');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'sess-p.json'), JSON.stringify({
      sessionId: 'sess-p', sessionKey: 'sess-p', taskInstanceId: 'task-1',
      receipts: [{ kind: 'verification', backgroundTaskId: 'bg_1' }],
    }));
  }
  it('prompt naming bg_12 does not resume the checkpoint that owns bg_1', async () => {
    seed();
    const link = await checkpointPredecessorLink(root, { session_id: 'sess-p' }, 'continue, check bg_12 output', { taskInstanceId: 'task-1' });
    expect(link).toBeNull();
  });
  it('control: prompt naming bg_1 resumes it', async () => {
    seed();
    const link = await checkpointPredecessorLink(root, { session_id: 'sess-p' }, 'continue, check bg_1 output', { taskInstanceId: 'task-1' });
    expect(link?.predecessorTaskInstanceId).toBe('task-1');
  });
});

describe('routed-command scope is not decided by a bare prefix', () => {
  async function scopeFor(command, preferredOrder) {
    writeRoute({ requestKey: 'r1', sessionId: 's-scope', routeSummary: { executionMode: 'local-fix', preferredOrder, executionContract: { completionEvidence: ['verification-evidence'] } } });
    await bash('s-scope', command);
    return readLedger('s-scope').receipts.find((r) => r.kind === 'verification')?.scope;
  }
  it('broad `yarn vitest run` is NOT targeted for a narrow routed file command', async () => {
    expect(await scopeFor('yarn vitest run', ['yarn vitest run tests/core/a.test.js'])).toBe('broad');
  });
  it('`yarn test` is NOT targeted for routed `yarn test:e2e`', async () => {
    expect(await scopeFor('yarn test', ['yarn test:e2e'])).toBe('broad');
  });
  it('`yarn testify` is NOT targeted for routed `yarn test` (no word boundary)', async () => {
    expect(await scopeFor('yarn vitest run tests/a.test.js2', ['yarn vitest run tests/a.test.js'])).toBe('broad');
  });
  it('control: extra file args after the routed command stay targeted', async () => {
    expect(await scopeFor('yarn vitest run tests/a.test.js --reporter=dot', ['yarn vitest run tests/a.test.js'])).toBe('targeted');
  });
});

describe('verifier recognition skips env option values', () => {
  it('`env -u VAR yarn test` records a verification receipt', async () => {
    writeRoute({ requestKey: 'r1', routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['verification-evidence'] } } });
    await bash('s-env', 'env -u FOO yarn test');
    expect(readLedger('s-env').receipts.find((r) => r.kind === 'verification')).toBeTruthy();
  });
  it('`npm run-script test` records a verification receipt', async () => {
    writeRoute({ requestKey: 'r1', routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['verification-evidence'] } } });
    await bash('s-rs', 'npm run-script test');
    expect(readLedger('s-rs').receipts.find((r) => r.kind === 'verification')).toBeTruthy();
  });
});

describe('a mutating Bash that looks read-only is still credited as a write', () => {
  function initRepo() {
    git('init', '-q');
    git('config', 'user.email', 't@example.invalid');
    git('config', 'user.name', 't');
    fs.writeFileSync(path.join(root, 'f.txt'), 'one\n');
    fs.writeFileSync(path.join(root, 'new.txt'), 'two\n');
    git('add', 'f.txt');
    git('commit', '-q', '-m', 'init');
    writeRoute({ requestKey: 'r1', routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence'] } } });
  }
  async function writeCredited(sid, command) {
    await bash(sid, 'ls'); // seeds the workspace baseline
    fs.writeFileSync(path.join(root, 'f.txt'), 'changed\n'); // what the command did to the tree
    await bash(sid, command);
    return readLedger(sid).receipts.some((r) => r.kind === 'write' && r.detail === 'bash-workspace-delta');
  }
  it('control: a truly read-only command gets no write credit', async () => {
    initRepo();
    expect(await writeCredited('s-ro', 'cat f.txt')).toBe(false);
  });
  it('control: an unrecognised mutator gets write credit', async () => {
    initRepo();
    expect(await writeCredited('s-mut', 'cp new.txt f.txt')).toBe(true);
  });
  it('`env cp new.txt f.txt` (env wrapper executes cp)', async () => {
    initRepo();
    expect(await writeCredited('s-env', 'env cp new.txt f.txt')).toBe(true);
  });
  it('`ls & cp new.txt f.txt` (single & backgrounds ls, then runs cp)', async () => {
    initRepo();
    expect(await writeCredited('s-amp', 'ls & cp new.txt f.txt')).toBe(true);
  });
  it('`sort -o f.txt new.txt` (sort writes its output file)', async () => {
    initRepo();
    expect(await writeCredited('s-sort', 'sort -o f.txt new.txt')).toBe(true);
  });
  it('`git diff --output=f.txt` (git writes the diff to a file)', async () => {
    initRepo();
    expect(await writeCredited('s-gd', 'git diff --output=f.txt')).toBe(true);
  });
});
