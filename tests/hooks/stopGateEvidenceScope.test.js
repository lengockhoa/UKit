import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateCompletion,
  verdictCurrent,
  readExecutionLedger,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// Stop-gate evidence loop (combo #11-12): the session's project root was one checkout while the
// work (heredoc test file + commit, vitest run) happened in a sibling worktree via `cd <path> &&`.
//  1. `node_modules/.bin/vitest run ...` was not recognised as a verification command at all.
//  2. A Bash commit made inside a sibling worktree of the same repo never moved the
//     projectRoot fingerprint, so write-evidence stayed missing.
// Evidence from an UNRELATED repo, or from a command that did not change anything, must not count.
const SESSION = 'sess-evidence-scope';
const PAYLOAD = { session_id: SESSION };
const STATE = {
  requestKey: 'req-evidence-scope',
  routingContext: { lastExplicitUserPromptText: 'add a regression test' },
  routeSummary: {
    executionMode: 'local-build',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

describe('Stop gate evidence scope (session checkout vs sibling worktree)', () => {
  let repo;
  let root;
  let sibling;
  let other;

  const record = (toolName, toolInput, extra = {}) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: toolName,
      session_id: SESSION,
      tool_input: toolInput,
      tool_output: { output: 'ok', exitCode: 0, ...extra },
    },
    harness: 'claude-code',
  });
  const bash = (command, extra) => record('Bash', { command }, extra);
  // The hook fires AFTER the command ran, so the fixture performs the real mutation first.
  const commitIn = (dir, file) => {
    execFileSync('git', ['add', file], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', 'add test'], { cwd: dir });
  };
  const evaluate = async () => evaluateCompletion({
    state: STATE,
    ledger: await readExecutionLedger(root, PAYLOAD),
    cwd: root,
  });

  beforeEach(() => {
    repo = makeGitRepo('ukit-scope-main-');
    root = repo.root;
    repo.commitFile('app.js', 'export const a = 1;\n', 'init');
    sibling = `${root}-wt`;
    repo.git(['worktree', 'add', '-q', '-b', 'wt', sibling]);
    other = makeGitRepo('ukit-scope-other-');
    other.commitFile('x.js', 'export const x = 1;\n', 'init');
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({ ...STATE, sessionId: SESSION }),
    );
  });

  afterEach(() => {
    fs.rmSync(sibling, { recursive: true, force: true });
    repo.cleanup();
    other.cleanup();
  });

  it('records a path-qualified runner (node_modules/.bin/vitest) as verification evidence', async () => {
    await bash(`cd ${sibling} && node_modules/.bin/vitest run tests/a.test.js`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.verdict?.kind).toBe('test-verified');
  });

  it.each(['VITEST_EXIT', 'EXIT'])('does not credit a path runner followed by echo %s=$?', async (label) => {
    await bash(`cd ${sibling} && node_modules/.bin/vitest run tests/a.test.js; echo ${label}=$?`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationAttempted).toBe(true);
    expect(ledger.verificationSucceeded).toBe(false);
    expect(ledger.receipts.at(-1).exitStatusUnproven).toBe(true);
    expect((await evaluate()).continue).toBe(true);
  });

  it('still records nothing for a path that merely contains a runner name', async () => {
    await bash('cat docs/node_modules/.bin/vitest-notes.txt');
    await bash('ls vitest.config.js');
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger?.verificationAttempted ?? false).toBe(false);
  });

  it('counts a commit made via `cd <sibling worktree> &&` as inferred write evidence', async () => {
    await bash(`cd ${sibling} && git status --short`); // seeds the sibling baseline
    fs.writeFileSync(path.join(sibling, 'new.test.js'), 'export {};\n');
    commitIn(sibling, 'new.test.js');
    await bash(`cd ${sibling} && git add new.test.js && git commit -q -m "add test"`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.inferredWrite).toBe(true);
    expect(ledger.directWrite).toBeFalsy();
  });

  it('does not let a sibling checkout change leak into the project baseline (no false delta)', async () => {
    await bash('git status --short'); // project baseline
    await bash(`cd ${sibling} && git status --short`); // sibling baseline
    await bash('git status --short'); // back in project: nothing changed anywhere
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(false);
  });

  it('does NOT count a change in an unrelated repository', async () => {
    await bash(`cd ${other.root} && git status --short`);
    fs.writeFileSync(path.join(other.root, 'x.js'), 'export const x = 2;\n');
    await bash(`cd ${other.root} && python3 fix.py`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger?.writeAttempted ?? false).toBe(false);
  });

  it('does NOT count a read-only command run inside a sibling worktree that changed externally', async () => {
    await bash(`cd ${sibling} && git status --short`);
    fs.writeFileSync(path.join(sibling, 'app.js'), 'export const a = 9;\n'); // external change
    await bash(`cd ${sibling} && git status --short`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(false);
  });

  it('keeps the gate blocking when neither write nor verification really happened', async () => {
    await bash(`cd ${sibling} && git status --short && ls`);
    await bash(`cd ${sibling} && cat app.js`);
    const result = await evaluate();
    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
  });

  it('releases the gate once write (sibling commit) and verification (path runner) both happened', async () => {
    await bash(`cd ${sibling} && git status --short`);
    fs.writeFileSync(path.join(sibling, 'new.test.js'), 'export {};\n');
    commitIn(sibling, 'new.test.js');
    await bash(`cd ${sibling} && git add new.test.js && git commit -q -m "add test"`);
    await bash(`cd ${sibling} && node_modules/.bin/vitest run new.test.js`);
    const result = await evaluate();
    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
  });

  // --- final validation: verdict scope + credit isolation ---------------------------------
  const headOf = (dir) => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8' }).trim();
  const ledgerOf = (sessionId) => readExecutionLedger(root, { session_id: sessionId });
  const recordIn = (sessionId, command, extra = {}) => recordExecutionReceipt({
    projectRoot: root,
    payload: {
      hook_event_name: 'PostToolUse',
      tool_name: 'Bash',
      session_id: sessionId,
      tool_input: { command },
      tool_output: { output: 'ok', exitCode: 0, ...extra },
    },
    harness: 'claude-code',
  });

  it('stamps the verdict with the HEAD of the checkout the runner actually ran in', async () => {
    fs.writeFileSync(path.join(sibling, 'b.js'), 'export {};\n');
    commitIn(sibling, 'b.js'); // sibling HEAD now differs from the primary HEAD
    expect(headOf(sibling)).not.toBe(headOf(root));
    await bash(`cd ${sibling} && yarn vitest run b.test.js`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verdict.headSha).toBe(headOf(sibling));
    expect(ledger.verdict.workspaceRoot).toBe(sibling);
    expect(verdictCurrent(ledger.verdict, { cwd: root }).current).toBe(true);
  });

  it('turns the sibling verdict stale when the sibling HEAD moves after verification', async () => {
    await bash(`cd ${sibling} && yarn vitest run b.test.js`);
    fs.writeFileSync(path.join(sibling, 'c.js'), 'export {};\n');
    commitIn(sibling, 'c.js');
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(verdictCurrent(ledger.verdict, { cwd: root }).current).toBe(false);
    const result = await evaluate();
    expect(result.missingEvidence).toContain('verification-evidence');
  });

  it('does NOT credit a verification run inside an unrelated repository', async () => {
    await bash(`cd ${other.root} && yarn vitest run x.test.js`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger?.verificationSucceeded ?? false).toBe(false);
    expect(ledger?.verdict ?? null).toBeNull();
    expect((await evaluate()).missingEvidence).toContain('verification-evidence');
  });

  it('does NOT credit a verification run inside a plain non-git directory', async () => {
    const plain = fs.mkdtempSync(path.join(fs.realpathSync(path.dirname(root)), 'ukit-scope-plain-'));
    try {
      await bash(`cd ${plain} && yarn vitest run x.test.js`);
      const ledger = await readExecutionLedger(root, PAYLOAD);
      expect(ledger?.verificationSucceeded ?? false).toBe(false);
    } finally {
      fs.rmSync(plain, { recursive: true, force: true });
    }
  });

  it('keeps `cd <subdir of the session repo> &&` on the session baseline (no foreign scope)', async () => {
    fs.mkdirSync(path.join(root, 'sub'));
    await bash('git status --short');
    await bash(`cd ${path.join(root, 'sub')} && yarn vitest run`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.verdict.workspaceRoot).toBeUndefined();
    expect(ledger.workspaceFps ?? {}).toEqual({});
  });

  it('never shares evidence across sessions', async () => {
    await recordIn('sess-A', `cd ${sibling} && yarn vitest run b.test.js`);
    const a = await ledgerOf('sess-A');
    const b = await ledgerOf('sess-B');
    expect(a.verificationSucceeded).toBe(true);
    expect(b?.verificationSucceeded ?? false).toBe(false);
    const result = evaluateCompletion({ state: { ...STATE, sessionId: 'sess-B' }, ledger: b || {}, cwd: root });
    expect(result.complete).not.toBe(true);
  });

  it('an untracked-file-only change (touch / redirect) is not a write', async () => {
    await bash('git status --short');
    fs.writeFileSync(path.join(root, 'scratch.txt'), 'hello\n'); // untracked
    await bash('echo hello > scratch.txt');
    await bash(`cd ${sibling} && git status --short`);
    fs.writeFileSync(path.join(sibling, 'scratch2.txt'), 'hello\n'); // untracked in sibling
    await bash(`cd ${sibling} && echo hello > scratch2.txt`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(false);
    expect(ledger.directWrite).toBeFalsy();
  });

  it('a tracked change made through Bash is never a DIRECT write', async () => {
    await bash(`cd ${sibling} && git status --short`);
    fs.writeFileSync(path.join(sibling, 'app.js'), 'export const a = 2;\n');
    await bash(`cd ${sibling} && sed -i '' s/1/2/ app.js`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.directWrite).toBeFalsy();
    expect(ledger.inferredWrite).toBe(true);
  });
});
