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

  it('does NOT attribute an external change (background process / subagent) to a read-only Bash', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 9;\n'); // not made by Bash
    await bash('ls -la');
    await bash('git status --short && git diff --stat | head -5');
    await bash('cat app.js | wc -l');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeAttempted).toBe(false);
    expect(ledger.writeSucceeded).toBe(false);
  });

  it('absorbs the external change at the read-only Bash so a later real mutation is still attributed once', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 9;\n');
    await bash('ls');
    expect((await readExecutionLedger(root, PAYLOAD)).writeAttempted).toBe(false);
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 10;\n');
    await bash("sed -i '' 's/9/10/' app.js");

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
    expect(Object.keys(ledger.bankedWrites || {})).toHaveLength(1);
  });

  it('labels a workspace-delta write as inferred (supporting) — never a direct tool write', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 11;\n');
    await bash('python3 fix.py');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.inferredWrite).toBe(true);
    expect(ledger.directWrite).toBeFalsy();
    const result = evaluateCompletion({ state: STATE, ledger, cwd: root });
    expect(result.complete).toBe(true);
    expect(result.evidenceTier).toBe('inferred');
  });

  it('a direct Edit/Write receipt is not downgraded to inferred', async () => {
    await read();
    await record('Edit', { file_path: path.join(root, 'app.js') });

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.directWrite).toBe(true);
    const result = evaluateCompletion({ state: STATE, ledger, cwd: root });
    expect(result.complete).toBe(true);
    expect(result.evidenceTier).toBeUndefined();
  });

  it('does NOT attribute an external change to a later verification command', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 12;\n'); // external
    await bash('npx vitest run');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.verificationSucceeded).toBe(true);
    expect(ledger.writeAttempted).toBe(false);
  });

  it('credits the in-place edit of a command that edits and then runs the tests, also when they fail', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 13;\n');
    await bash("sed -i '' 's/1/13/' app.js && git diff; npm test", { exitCode: 1 });
    let ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.writeSucceeded).toBe(true);
    expect(ledger.directWrite).not.toBe(true);
    expect(ledger.verificationSucceeded).not.toBe(true);
    await bash('npm test');
    ledger = await readExecutionLedger(root, PAYLOAD);
    expect(evaluateCompletion({ state: STATE, ledger, cwd: root }).complete).toBe(true);
  });

  it.each([
    ["node -e '\nconst fs=require(\"fs\");fs.writeFileSync(\"app.js\",\"x\")' && npm test"],
    ["python3 - <<'EOF'\nfrom pathlib import Path\nPath('app.js').write_text('x')\nEOF\nnpm test"],
    ["python3 -c \"open('app.js', 'w').write('x')\"; npm test"],
    ["cat > app.js <<'EOF'\nx\nEOF\nnpm test"],
  ])('credits an inline script that writes a file and then runs the tests: %s', async (command) => {
    await read();
    await bash(command); // tree not moved: no credit from the command text alone
    expect((await readExecutionLedger(root, PAYLOAD)).writeAttempted).toBe(false);
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 14;\n');
    await bash(command);
    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect([ledger.writeSucceeded, ledger.inferredWrite, Boolean(ledger.directWrite)]).toEqual([true, true, false]);
  });

  it.each([
    ["node -e 'console.log(require(\"fs\").readFileSync(\"app.js\",\"utf8\"))' && npm test"],
    ["python3 -c \"print(open('app.js', 'r').read())\"; npm test"],
    ['cat app.js; npm test'],
  ])('does not credit an inline script that only reads before the tests: %s', async (command) => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 15;\n'); // external
    await bash(command);
    expect((await readExecutionLedger(root, PAYLOAD)).writeAttempted).toBe(false);
  });

  it('credits nothing to an edit-and-test command that left the tree unchanged', async () => {
    await read();
    await bash("sed -i '' 's/zzz/y/' app.js && npm test");
    expect((await readExecutionLedger(root, PAYLOAD)).writeAttempted).toBe(false);
  });

  it('an inferred write never becomes directWrite nor satisfies verification-evidence', async () => {
    await read();
    fs.writeFileSync(path.join(root, 'app.js'), 'export const a = 13;\n');
    await bash('python3 fix.py');

    const ledger = await readExecutionLedger(root, PAYLOAD);
    expect(ledger.inferredWrite).toBe(true);
    expect(ledger.directWrite).toBeFalsy();
    expect(ledger.verificationSucceeded).toBe(false);
    const state = {
      ...STATE,
      routeSummary: {
        ...STATE.routeSummary,
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    };
    const result = evaluateCompletion({ state, ledger, cwd: root });
    expect(result.continue).toBe(true);
    expect(result.missingEvidence).toEqual(['verification-evidence']);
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
