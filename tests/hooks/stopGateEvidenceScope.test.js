import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateCompletion,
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
    await bash(`cd ${sibling} && node_modules/.bin/vitest run tests/a.test.js; echo VITEST_EXIT=$?`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.verdict?.kind).toBe('test-verified');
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
    await bash(`cd ${sibling} && node_modules/.bin/vitest run new.test.js; echo EXIT=$?`);
    const result = await evaluate();
    expect(result.continue).toBe(false);
    expect(result.complete).toBe(true);
  });
});
