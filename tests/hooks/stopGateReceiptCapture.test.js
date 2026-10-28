import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateCompletion,
  readExecutionLedger,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

const SESSION = 'sess-receipt-capture';
const PAYLOAD = { session_id: SESSION };
const STATE = {
  requestKey: 'req-receipt-capture',
  routingContext: { lastExplicitUserPromptText: 'fix the bug' },
  routeSummary: {
    executionMode: 'local-build',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
};

describe('Stop gate receipt capture — command shapes that really ran', () => {
  let repo;
  let root;
  const post = (toolName, toolInput, session = SESSION, output = { output: 'ok', exitCode: 0 }) => recordExecutionReceipt({
    projectRoot: root,
    payload: { hook_event_name: 'PostToolUse', tool_name: toolName, session_id: session, tool_input: toolInput, tool_output: output },
    harness: 'claude-code',
  });
  const bash = (command, output) => post('Bash', { command }, SESSION, output);
  const verdict = async () => evaluateCompletion({ state: STATE, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });

  beforeEach(() => {
    repo = makeGitRepo('ukit-capture-');
    root = repo.root;
    repo.commitFile('app.js', 'export const a = 1;\n', 'init');
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({ ...STATE, sessionId: SESSION }));
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 2;\n');
  });
  afterEach(() => repo.cleanup());

  const write = () => post('Edit', { file_path: path.join(root, 'app.js') });

  // Recognize grouped runners without crediting a consumer's exit as the runner's.
  it.each([
    '(yarn release:verify > /tmp/g.log 2>&1)',
    '(npx vitest run tests/a.test.js)',
    '{ yarn test:handoff; }',
    'cd ROOT && (yarn test:handoff > /tmp/g.log 2>&1)',
    'FOO=1 npx vitest run tests/a.test.js',
  ])('records a subshell/group/env-prefixed runner as verification: %s', async (cmd) => {
    await write();
    await bash(cmd.replace('ROOT', root));
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationAttempted).toBe(true);
    expect(ledger.verificationSucceeded).toBe(true);
    expect((await verdict()).continue).toBe(false);
  });

  it.each([
    '(yarn release:verify > /tmp/g.log 2>&1; echo "exit $?" >> /tmp/g.log); tail -5 /tmp/g.log',
    '(npx vitest run tests/a.test.js); echo done',
    'cd ROOT && (yarn test:handoff > /tmp/g.log 2>&1; echo "exit $?" >> /tmp/g.log)',
    'if yarn test:handoff; then echo ok; fi',
  ])('records a masked runner attempt but blocks PASS credit: %s', async (cmd) => {
    await write();
    await bash(cmd.replace('ROOT', root));
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationAttempted).toBe(true);
    expect(ledger.verificationSucceeded).toBe(false);
    expect(ledger.receipts.at(-1).exitStatusUnproven).toBe(true);
    expect((await verdict()).continue).toBe(true);
  });

  it('valid direct test with exit 0 → Stop allowed', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js');
    expect((await verdict()).continue).toBe(false);
  });

  it('genuine failed test → blocked with the failure instruction', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js', { output: 'FAIL', exitCode: 1 });
    const r = await verdict();
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
    expect(JSON.stringify(r)).toMatch(/failed verification/);
  });

  it('pipeline-masked status is rejected and says why in the ledger', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js 2>&1 | tail -5');
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationSucceeded).toBe(false);
    expect(ledger.receipts.at(-1).exitStatusUnproven).toBe(true);
    const r = await verdict();
    expect(r.continue).toBe(true);
    expect(JSON.stringify(r)).toMatch(/exit status is unproven/);
    expect(JSON.stringify(r)).not.toMatch(/fix the failure/);
  });

  it('pipefail / PIPESTATUS makes a piped run provable', async () => {
    await write();
    await bash('set -o pipefail; npx vitest run tests/a.test.js 2>&1 | tail -5');
    expect((await verdict()).continue).toBe(false);
  });

  it('a failed masked run does not evict an earlier real pass (verdict history bound)', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js');
    for (let i = 0; i < 12; i += 1) await bash(`npx vitest run tests/${i}.test.js 2>&1 | tail -3`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verdict.kind).toBe('unproven');
    expect(ledger.verdictHistory).toHaveLength(8);
    expect(ledger.verdictHistory.some((v) => v.kind === 'test-verified')).toBe(true);
    expect((await verdict()).continue).toBe(false);
    // Fourteen native receipt captures fingerprint this real Git fixture. Allow bounded
    // external-volume contention in the full suite; no receipt/proof shortcut or mock.
  }, 15_000);

  it('PASS followed by a source edit → stale/blocked', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js');
    repo.git(['add', '-A']);
    repo.git(['commit', '-q', '-m', 'work']);
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 3;\n');
    repo.git(['add', '-A']);
    repo.git(['commit', '-q', '-m', 'more source']);
    const r = await verdict();
    expect(r.continue).toBe(true);
    expect(JSON.stringify(r)).toMatch(/stale/);
  });

  it('foreign session PASS is rejected', async () => {
    await write();
    await post('Bash', { command: 'npx vitest run tests/a.test.js' }, 'someone-else');
    expect((await verdict()).continue).toBe(true);
  });

  it('missing write evidence names write-evidence precisely', async () => {
    await bash('npx vitest run tests/a.test.js');
    const r = await evaluateCompletion({ state: STATE, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });
    expect(r.missingEvidence).toEqual(['write-evidence']);
  });

  it('repeated Stop after valid evidence does not flip back to a rejection', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js');
    for (let i = 0; i < 3; i += 1) expect((await verdict()).continue).toBe(false);
  });

  it('PASS followed by a doc-only commit → stale-recoverable with a precise re-run instruction; re-run restores', async () => {
    await write();
    repo.git(['add', '-A']);
    repo.git(['commit', '-q', '-m', 'work']);
    await bash('npx vitest run tests/a.test.js');
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs', 'NOTES.md'), '# notes\n');
    repo.git(['add', '-A']);
    repo.git(['commit', '-q', '-m', 'docs only']);
    const stale = await verdict();
    expect(stale.continue).toBe(true);
    expect(JSON.stringify(stale)).toMatch(/stale/);
    await bash('npx vitest run tests/a.test.js');
    expect((await verdict()).continue).toBe(false);
  });

  it('verification run by a child agent of the SAME session is attributed to the session', async () => {
    await write();
    await recordExecutionReceipt({
      projectRoot: root,
      payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION, agent_id: 'child-1', agent_type: 'feature-implementer', tool_input: { command: 'npx vitest run tests/a.test.js' }, tool_output: { output: 'ok', exitCode: 0 } },
      harness: 'claude-code',
    });
    expect((await verdict()).continue).toBe(false);
  });

  it('planning-only route needs no implementation evidence', async () => {
    const plan = { ...STATE, routeSummary: { executionMode: 'answer', executionContract: { completionEvidence: [] } } };
    const r = await evaluateCompletion({ state: plan, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });
    expect(r.continue).toBe(false);
  });

  // ── Remaining narrow edge cases (final closure) ──────────────────────────────────────────
  it.each([
    "echo '(jest passed)'",
    "echo '{vitest }'",
    'echo "yarn test passed"',
    "git commit -m 'run yarn test'",
    "grep -r 'vitest' src",
    `git commit -m "fix: sh -c 'yarn test'"`,
    `echo "bash -c 'jest'"`,
    'cat NOTES.md | grep -n "(yarn test"',
  ])('a quoted mention of a runner is not verification: %s', async (cmd) => {
    await write();
    await bash(cmd);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationAttempted).toBeFalsy();
    expect((await verdict()).continue).toBe(true);
  });

  it.each([
    "bash -c 'yarn test'",
    'sh -c "npx vitest run tests/a.test.js"',
    "(cd sub && yarn test)",
    'bash -o pipefail -c "yarn test"',
  ])('a runner really executed inside a quoted shell wrapper still counts: %s', async (cmd) => {
    await write();
    await bash(cmd);
    expect((await readExecutionLedger(root, PAYLOAD)).verificationSucceeded).toBe(true);
  });

  it('an unproven pipeline never replaces an earlier valid PASS', async () => {
    await write();
    await bash('npx vitest run tests/a.test.js');
    await bash('npx vitest run tests/a.test.js | tail -3');
    expect((await verdict()).continue).toBe(false);
  });

  it('a documentation-only check satisfies the documentation contract', async () => {
    const docs = { ...STATE, routeSummary: { executionMode: 'local-build', executionContract: { completionEvidence: ['write-evidence'] } } };
    await write();
    const r = await evaluateCompletion({ state: docs, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });
    expect(r.continue).toBe(false);
  });
});
