import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  evaluateCompletion,
  readExecutionLedger,
  recordExecutionReceipt,
  verificationCommandLabel,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { seedGitRepo } from '../helpers/gitSeed.js';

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

describe.concurrent('Stop gate receipt capture — command shapes that really ran', () => {
  // Each case builds its own repo (golden .git cloned, not re-initialised) so cases run concurrently.
  const roots = [];
  afterAll(() => { for (const r of roots) fs.rmSync(r, { recursive: true, force: true }); });
  const mk = () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-capture-')));
    roots.push(root);
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 1;\n');
    seedGitRepo(root, { message: 'init' });
    fs.appendFileSync(path.join(root, '.git', 'config'), '[user]\n\temail = ukit-test@example.com\n\tname = ukit-test\n[commit]\n\tgpgsign = false\n');
    const repo = { root, git: (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim() };
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({ ...STATE, sessionId: SESSION }));
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 2;\n');
    const post = (toolName, toolInput, session = SESSION, output = { output: 'ok', exitCode: 0 }) => recordExecutionReceipt({
      projectRoot: root,
      payload: { hook_event_name: 'PostToolUse', tool_name: toolName, session_id: session, tool_input: toolInput, tool_output: output },
      harness: 'claude-code',
    });
    const bash = (command, output) => post('Bash', { command }, SESSION, output);
    const verdict = async () => evaluateCompletion({ state: STATE, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });
    const write = () => post('Edit', { file_path: path.join(root, 'app.js') });
    return { repo, root, post, bash, verdict, write };
  };

  // Recognize grouped runners without crediting a consumer's exit as the runner's.
  it.each([
    '(yarn release:verify > /tmp/g.log 2>&1)',
    '(npx vitest run tests/a.test.js)',
    '{ yarn test:handoff; }',
    'cd ROOT && (yarn test:handoff > /tmp/g.log 2>&1)',
    'FOO=1 npx vitest run tests/a.test.js',
  ])('records a subshell/group/env-prefixed runner as verification: %s', async (cmd) => {
    const { repo, root, post, bash, verdict, write } = mk();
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
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash(cmd.replace('ROOT', root));
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationAttempted).toBe(true);
    expect(ledger.verificationSucceeded).toBe(false);
    expect(ledger.receipts.at(-1).exitStatusUnproven).toBe(true);
    expect((await verdict()).continue).toBe(true);
  });

  it('valid direct test with exit 0 → Stop allowed', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash('npx vitest run tests/a.test.js');
    expect((await verdict()).continue).toBe(false);
  });

  it('genuine failed test → blocked with the failure instruction', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash('npx vitest run tests/a.test.js', { output: 'FAIL', exitCode: 1 });
    const r = await verdict();
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
    expect(JSON.stringify(r)).toMatch(/failed verification/);
  });

  // Field telemetry (3.4.81 audit): sessions repeated the same masked shape because the gate named the gap
  // but no command that closes it. The instruction now carries one rerun the classifier itself accepts.
  it.each([
    ['npx vitest run tests/a.test.js 2>&1 | tail -5', 'set -o pipefail; npx vitest run tests/a.test.js 2>&1 | tail -5'],
    ['npx vitest run tests/a.test.js > /tmp/x.log 2>&1; echo "exit=$?"', 'npx vitest run tests/a.test.js > /tmp/x.log 2>&1'],
    // The suggestion keeps the leading `cd` / env prefix: the bare runner would run in the wrong place.
    ['cd ROOT && FOO=1 npx vitest run tests/a.test.js; echo $?', 'cd ROOT && FOO=1 npx vitest run tests/a.test.js'],
  ])('unproven %s names a provable rerun, and that rerun satisfies the gate', async (maskedShape, rerunShape) => {
    const { repo, root, post, bash, verdict, write } = mk();
    const [masked, rerun] = [maskedShape, rerunShape].map((cmd) => cmd.replace('ROOT', root));
    await write();
    await bash(masked);
    const blocked = await verdict();
    expect(blocked.continue).toBe(true);
    expect(JSON.stringify(blocked)).toMatch(/exit status is unproven/);
    expect(blocked.instruction ?? JSON.stringify(blocked)).toContain(`Run exactly this once, in the foreground: \`${rerun}\``);
    await bash(rerun);
    expect((await verdict()).continue).toBe(false);
  });

  // Field report (BAGuide, 3.4.81): the label was cut at 80 chars, exactly in front of the runner, so the
  // message read `… venv/bin/python3.12 -` — a command the agent never ran — and the pipe was invisible.
  it('the unproven message names the runner and the masking pipe of a long real command', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    const masked = `cd ${root} && PYTHONPATH=. venv/bin/python3.12 -m pytest tests/project_intel/test_pip_telemetry_api.py -q -p no:cacheprovider -k rate_limit --tb=long 2>&1 | grep -vE "Warning|warn\\(" | tail -40`;
    await write();
    await bash(masked);
    const text = (await verdict()).instruction ?? JSON.stringify(await verdict());
    expect(text).toMatch(/exit status is unproven/);
    expect(text).toContain('-m pytest tests/project_intel/test_pip_telemetry_api.py');
    expect(text).toContain('| tail -40');
    expect(text).not.toMatch(/python3\.12 -`/);
  });

  it('the command label stays bounded, single-line, keeps both ends and cannot break its code span', () => {
    const long = `cd /repo && npx vitest run ${Array.from({ length: 80 }, (_, i) => `tests/f${i}.test.js`).join(' ')}\n  2>&1 | tee \`date +%s\`.log | tail -5`;
    const label = verificationCommandLabel(long);
    expect(label.length).toBeLessThanOrEqual(242);
    expect(label).not.toMatch(/[\n`]/);
    expect(label.startsWith('cd /repo && npx vitest run tests/f0.test.js')).toBe(true);
    expect(label.endsWith('| tail -5')).toBe(true);
    expect(verificationCommandLabel('npx vitest run a.test.js | tail -3')).toBe('npx vitest run a.test.js | tail -3');
    expect(verificationCommandLabel(undefined)).toBe('');
  });

  it.each([
    ['for i in 1 2; do npx vitest run tests/a.test.js; done'],
    // Two runners: a suggestion naming only the first would silently drop the second.
    ['yarn lint; npx vitest run tests/a.test.js; echo $?'],
  ])('offers no rerun when none is provable (generic wording kept): %s', async (masked) => {
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash(masked);
    const r = await verdict();
    expect(r.continue).toBe(true);
    expect(JSON.stringify(r)).not.toMatch(/Run exactly this once/);
  });

  it('pipeline-masked status is rejected and says why in the ledger', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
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
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash('set -o pipefail; npx vitest run tests/a.test.js 2>&1 | tail -5');
    expect((await verdict()).continue).toBe(false);
  });

  it('a failed masked run does not evict an earlier real pass (verdict history bound)', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash('npx vitest run tests/a.test.js');
    // 9 masked runs + the pass = 10 verdicts > the 8-entry history bound, so a naive FIFO would
    // evict the pass (12 runs proved nothing more and cost ~1/3 more native receipt captures).
    for (let i = 0; i < 9; i += 1) await bash(`npx vitest run tests/${i}.test.js 2>&1 | tail -3`);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verdict.kind).toBe('unproven');
    expect(ledger.verdictHistory).toHaveLength(8);
    expect(ledger.verdictHistory.some((v) => v.kind === 'test-verified')).toBe(true);
    expect((await verdict()).continue).toBe(false);
    // Each receipt capture fingerprints this real Git fixture (~0.35 s idle, >1 s at load ~8 on the
    // external volume). The budget covers that load; no receipt/proof shortcut or mock.
  }, 40_000);

  it('PASS followed by a source edit → stale/blocked', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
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
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await post('Bash', { command: 'npx vitest run tests/a.test.js' }, 'someone-else');
    expect((await verdict()).continue).toBe(true);
  });

  it('missing write evidence names write-evidence precisely', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    await bash('npx vitest run tests/a.test.js');
    const r = await evaluateCompletion({ state: STATE, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });
    expect(r.missingEvidence).toEqual(['write-evidence']);
  });

  it('repeated Stop after valid evidence does not flip back to a rejection', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash('npx vitest run tests/a.test.js');
    for (let i = 0; i < 3; i += 1) expect((await verdict()).continue).toBe(false);
  });

  it('PASS followed by a doc-only commit → stale-recoverable with a precise re-run instruction; re-run restores', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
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
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await recordExecutionReceipt({
      projectRoot: root,
      payload: { hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SESSION, agent_id: 'child-1', agent_type: 'feature-implementer', tool_input: { command: 'npx vitest run tests/a.test.js' }, tool_output: { output: 'ok', exitCode: 0 } },
      harness: 'claude-code',
    });
    expect((await verdict()).continue).toBe(false);
  });

  it('planning-only route needs no implementation evidence', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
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
    const { repo, root, post, bash, verdict, write } = mk();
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
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash(cmd);
    expect((await readExecutionLedger(root, PAYLOAD)).verificationSucceeded).toBe(true);
  });

  it('an unproven pipeline never replaces an earlier valid PASS', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    await write();
    await bash('npx vitest run tests/a.test.js');
    await bash('npx vitest run tests/a.test.js | tail -3');
    expect((await verdict()).continue).toBe(false);
  });

  it('a documentation-only check satisfies the documentation contract', async () => {
    const { repo, root, post, bash, verdict, write } = mk();
    const docs = { ...STATE, routeSummary: { executionMode: 'local-build', executionContract: { completionEvidence: ['write-evidence'] } } };
    await write();
    const r = await evaluateCompletion({ state: docs, ledger: await readExecutionLedger(root, PAYLOAD), cwd: root });
    expect(r.continue).toBe(false);
  });
});
