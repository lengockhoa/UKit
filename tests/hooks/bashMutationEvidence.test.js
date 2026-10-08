import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  evaluateCompletion,
  readExecutionLedger,
  recordExecutionReceipt,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

// P1: a tracked-file change made through Bash (sed / python / git commit) used to leave
// writeAttempted=false because only Edit/Write were recognised, so the Stop gate demanded
// write-evidence for work that had really happened. A Bash command now counts as a write
// ONLY when the git workspace fingerprint verifiably changed across it.
const SESSION = 'sess-bash-mutation';
const PAYLOAD = { session_id: SESSION };
const STATE = {
  requestKey: 'req-bash-mutation',
  routingContext: { lastExplicitUserPromptText: 'fix the bug in app.js' },
  routeSummary: {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence'] },
  },
};

describe('Bash mutation evidence (verifiable workspace change only)', () => {
  let repo;
  let root;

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
  const read = () => record('Read', { file_path: path.join(root, 'app.js') });

  beforeEach(() => {
    repo = makeGitRepo('ukit-bash-mut-');
    root = repo.root;
    repo.commitFile('app.js', 'export const a = 1;\n', 'init');
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(
      path.join(root, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({ ...STATE, sessionId: SESSION }),
    );
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('records a sed-style tracked-file edit made through Bash as write evidence', async () => {
    await read(); // first observation seeds the workspace baseline
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 2;\n');
    await bash("sed -i '' 's/1/2/' app.js");

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(true);
    expect(ledger.writeSucceeded).toBe(true);
    expect(evaluateCompletion({ state: STATE, ledger, cwd: root }).complete).toBe(true);
  });

  it('records a Bash git commit (HEAD moved, tree clean) as write evidence', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 3;\n');
    repo.git(['add', 'app.js']);
    repo.git(['commit', '-q', '-m', 'bash commit']);
    await bash('git commit -am "bash commit"');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
  });

  it('does NOT treat a read-only Bash command as a write', async () => {
    await read();
    await bash('ls -la');
    await bash('git status');
    await bash('cat app.js');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(false);
    expect(ledger.writeSucceeded).toBe(false);
    const result = evaluateCompletion({ state: STATE, ledger, cwd: root });
    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('write-evidence');
  });

  it('does NOT count a change that predates the Bash command (no fabricated attribution)', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 9;\n');
    await bash('ls'); // observes the already-changed tree: this call changed nothing... but the
    // fingerprint moved since the seed, so it is attributed; the NEXT no-op must not be.
    const afterFirst = await readExecutionLedger(root, PAYLOAD);
    const bankedBefore = Object.keys(afterFirst.bankedWrites || {}).length;
    await bash('ls');
    await bash('pwd');
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(Object.keys(ledger.bankedWrites || {}).length).toBe(bankedBefore);
  });

  it('records nothing without a baseline (fail-closed on first observation)', async () => {
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 4;\n');
    await bash('python3 -c "print(1)"');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger?.writeAttempted ?? false).toBe(false);
  });

  it('records nothing outside a git repository', async () => {
    fs.rmSync(path.join(root, '.git'), { recursive: true, force: true });
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 5;\n');
    await bash('sed -i s/4/5/ app.js');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(false);
  });

  it('keeps a failing verification blocking (verification gate not weakened)', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 6;\n');
    await bash("sed -i '' 's/5/6/' app.js");
    await bash('npx vitest run', { exitCode: 1 });

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.verificationFailed).toBe(true);
    const state = {
      ...STATE,
      routeSummary: {
        ...STATE.routeSummary,
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    };
    const result = evaluateCompletion({ state, ledger, cwd: root });
    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toContain('verification-evidence');
  });
});
