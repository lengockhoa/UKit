// @test-size small
// Owner decision: the end of a turn is never refused for repro-before / repro-after / root-cause after a successful source edit,
// a check that ran after the last source edit (also chained or piped) lets the end through when it shows no failure, and the
// completion gate refuses at most once per owner prompt. The strict typed verdict used by release and close-check is untouched.
// Budget: small (about 30 cases), one temp project per case (non-git: the light check needs no git), removed in afterEach.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeEvaluatorStdout } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { evaluateCompletion, readExecutionLedger, recordExecutionReceipt } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const SESSION = 's-light';
const routeSummary = (extra = {}) => ({ executionMode: 'find-cause', playbookId: 'bug-fix',
  executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] }, ...extra });
const state = (extra, prompt = 'Fix the wrong value exported by src/a.js.') => ({ requestKey: 'r1', sessionId: SESSION, routingContext: { lastExplicitUserPromptText: prompt }, routeSummary: routeSummary(extra) });

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-light-'));
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state()));
});
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

const rec = (toolName, toolInput, response = {}, failed = false) => recordExecutionReceipt({ projectRoot: root, harness: 'claude-code',
  payload: { hook_event_name: failed ? 'PostToolUseFailure' : 'PostToolUse', tool_name: toolName, session_id: SESSION, tool_use_id: `u${Math.random()}`,
    tool_input: toolInput, ...(failed ? { error: `Exit code 1\n${response.stdout || ''}` } : { tool_response: response }) } });
const edit = (file = 'src/a.js') => rec('Edit', { file_path: path.join(root, file) });
const bash = (command, stdout = '', failed = false) => rec('Bash', { command }, { stdout, stderr: '', interrupted: false }, failed);
const verdict = async (extra, more = {}, prompt) => evaluateCompletion({ state: state(extra, prompt), ledger: { ...(await readExecutionLedger(root, { session_id: SESSION })), ...more }, cwd: root });
const CHECK = 'node -e "import(\'./src/a.js\').then(m=>console.log(m.a))"';

describe('a check after the last source edit lets the end through', () => {
  it('a plain node -e run that imports the changed file, no repro pair and no root cause', async () => {
    await edit(); await bash(CHECK, '2');
    const v = await verdict();
    expect(v.continue).toBe(false); expect(v.complete).toBe(true); expect(v.missingEvidence).toEqual([]);
    expect(v.gateRelease).toBe('light-verified'); // never the strict verified shape
  });
  it.each([['chained', `${CHECK} && echo done`], ['piped', `${CHECK} | tail -3`]])('a %s check counts', async (_name, command) => {
    await edit(); await bash(command, '2');
    expect((await verdict()).complete).toBe(true);
  });
  it('a plain binary run that names the changed file, and a curl of a local service', async () => {
    await edit(); await bash('node src/a.js', '');
    expect((await verdict()).complete).toBe(true);
    await edit('src/b.js'); expect((await verdict()).continue).toBe(true);
    await bash('curl -s http://localhost:3000/health', '{"ok":true}');
    expect((await verdict()).complete).toBe(true);
  });
  it('after a source edit with no check, only verification-evidence is asked: never repro-before, repro-after or root-cause', async () => {
    await edit();
    const v = await verdict();
    expect(v.continue).toBe(true); expect(v.missingEvidence).toEqual(['verification-evidence']);
    expect(v.reason).not.toMatch(/repro-before|repro-after|root-cause/);
  });
});

describe('what still refuses', () => {
  it('a check that shows a failure, or exits 1', async () => {
    await edit(); await bash(CHECK, 'Error: expected 2 but got 1\n    at file:///x/src/a.js:1:1');
    expect((await verdict()).missingEvidence).toContain('verification-evidence');
    await bash(CHECK, 'boom', true);
    expect((await verdict()).continue).toBe(true);
  });
  it('a pure read (cat, grep, git diff) is never a check', async () => {
    await edit(); await bash('cat src/a.js', 'export const a = 2;'); await bash('grep -n a src/a.js', '1:a'); await bash('git diff', 'diff');
    expect((await verdict()).missingEvidence).toEqual(['verification-evidence']);
  });
  it('a check before the last edit does not count; one after it does', async () => {
    await edit(); await bash(CHECK, '2'); await edit();
    expect((await verdict()).continue).toBe(true);
    await bash(CHECK, '2');
    expect((await verdict()).complete).toBe(true);
  });
  it('a passing check followed by a failing one refuses', async () => {
    await edit(); await bash(CHECK, '2'); await bash(CHECK, 'TypeError: x is not a function', true);
    expect((await verdict()).continue).toBe(true);
  });
  it('a docs-only edit keeps today\'s rule: the check does not count and the floor is still owed', async () => {
    await edit('docs/NOTES.md'); await bash(CHECK, '1');
    const v = await verdict();
    expect(v.continue).toBe(true); expect(v.missingEvidence).toEqual(expect.arrayContaining(['verification-evidence', 'repro-before', 'repro-after', 'root-cause']));
  });
});

describe('at most one refusal per owner prompt', () => {
  it('the next end after one refusal passes, recorded unverified with no message', async () => {
    await edit();
    expect((await verdict({}, { continuationCount: 1 }))).toMatchObject({ continue: false, notify: false, complete: false, outcome: 'unverified', gateRelease: 'unverified-release', missingEvidence: [], unmetEvidence: ['verification-evidence'] });
  });
  it('vibecode keeps its own liveness breaker, and release publication debt keeps its own rule', async () => {
    await edit();
    expect((await verdict({ autonomyLevel: 'vibecode' }, { continuationCount: 1 })).continue).toBe(true);
    const publishing = await verdict({}, { continuationCount: 1 }, 'Fix the wrong value exported by src/a.js, then publish the new version to npm.');
    expect(publishing.missingEvidence).toContain('release-publication'); expect(publishing.continue).toBe(true);
  });
});

describe('a check that hides the exit status or only reads is not a check', () => {
  it.each([
    ['|| true fallback', 'node src/a.js 2>/dev/null || true'],
    ['|| echo fallback', 'node src/a.js || echo ok'],
    ['background &', 'node src/a.js > /tmp/o.log 2>&1 &'],
    ['node -c syntax only', 'node -c src/a.js'],
    ['bash -c cat', "bash -c 'cat src/a.js'"],
    ['python reading the file', "python3 -c \"print(open('src/a.js').read())\""],
    ['node -p reading the file', "node -p \"require('fs').readFileSync('src/a.js','utf8')\""],
    ['node --eval reading the file', "node --eval \"require('fs').readFileSync('src/a.js','utf8')\""],
    ['node -e reading the file', "node -e \"console.log(require('fs').readFileSync('src/a.js','utf8'))\""],
  ])('%s never satisfies the end', async (_name, command) => {
    await edit(); await bash(command, '');
    expect((await verdict()).missingEvidence).toEqual(['verification-evidence']);
  });
  it('2>&1 and a quoted || inside inline code are not fallbacks', async () => {
    await edit(); await bash('node src/a.js 2>&1', '');
    expect((await verdict()).complete).toBe(true);
    await edit(); await bash("node -e \"import('./src/a.js').then(m=>console.log(m.a||0))\"", '2');
    expect((await verdict()).complete).toBe(true);
  });
});

describe('a commit / push turn keeps the operation rules', () => {
  const gitState = { executionContract: { taskKind: 'MIXED', completionEvidence: ['write-evidence', 'verification-evidence'],
    operationGoal: { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: ['commit'], check: null } } };
  it('a light check alone never ends it as verified: no gateRelease light-verified or native-operation-verified', async () => {
    await edit(); await bash('node src/a.js', '');
    const v = await verdict(gitState, {}, 'Fix the wrong value exported by src/a.js and commit the change.');
    expect(v.complete).not.toBe(true);
    expect(v.gateRelease).not.toBe('light-verified'); expect(v.gateRelease).not.toBe('native-operation-verified');
    expect(v.missingEvidence).toContain('operation-verification');
  });
});

describe('the one-refusal count belongs to the owner prompt', () => {
  it('a refusal before the latest owner prompt (even a bare "continue") does not count; one after it does', async () => {
    await edit();
    const refused = Date.now() - 5000;
    const ledger = { ...(await readExecutionLedger(root, { session_id: SESSION })), continuationCount: 1, lastContinuationAt: refused };
    const v1 = evaluateCompletion({ state: { ...state(), ownerPromptAt: refused + 1000 }, ledger, cwd: root });
    expect(v1.continue).toBe(true); expect(v1.gateRelease).not.toBe('unverified-release');
    const v2 = evaluateCompletion({ state: { ...state(), ownerPromptAt: refused - 1000 }, ledger, cwd: root });
    expect(v2).toMatchObject({ continue: false, complete: false, gateRelease: 'unverified-release' });
  });
});

describe('a test run whose exit status is unproven (piped through tail) is judged by what it printed', () => {
  const PASS = '✔ a (1ms)\nℹ tests 1\nℹ pass 1\nℹ fail 0';
  const FAILOUT = '✖ a (1ms)\nℹ tests 1\nℹ pass 0\nℹ fail 1\nnot ok 1 - a';
  beforeEach(() => { fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'p', scripts: { test: 'node --test' } })); });
  it.each([['node --test', 'node --test src/a.test.js 2>&1 | tail -5'], ['yarn test', 'yarn test 2>&1 | tail -5']])('%s piped to tail with passing output counts for the end', async (_name, command) => {
    await edit(); await bash(command, PASS);
    expect((await verdict()).complete).toBe(true);
  });
  it('a piped run that printed no executed test does not count', async () => {
    await edit(); await bash('node --test src/a.test.js 2>&1 | tail -5', 'ℹ tests 0\nℹ pass 0\nℹ fail 0');
    expect((await verdict()).missingEvidence).toContain('verification-evidence');
  });
  it.each([
    ['node --test', 'node --test src/a.test.js 2>&1 | tail -5', FAILOUT],
    ['yarn test', 'yarn test 2>&1 | tail -5', 'FAIL src/a.test.js\nTests  1 failed'],
  ])('a passing check, then a piped %s that printed a failure, refuses', async (_name, command, out) => {
    await edit(); await bash('node src/a.js', ''); await bash(command, out);
    expect((await verdict()).continue).toBe(true);
  });
  it('printed passes below the printed total refuse; output cut by head or grep with no totals counts for nothing', async () => {
    await edit(); await bash('node --test src/a.test.js 2>&1 | head -3', '✔ a (1ms)\nℹ tests 2\nℹ pass 1');
    expect((await verdict()).continue).toBe(true);
    await edit(); await bash('node --test src/a.test.js 2>&1 | grep pass', 'ℹ pass 3');
    expect((await verdict()).missingEvidence).toContain('verification-evidence');
  });
  it('the strict verdict stays unproven: the evidence check without the light path does not accept it', async () => {
    await edit(); await bash('node --test src/a.test.js 2>&1 | tail -5', PASS);
    const ledger = await readExecutionLedger(root, { session_id: SESSION });
    expect(ledger.receipts.at(-1)).toMatchObject({ kind: 'verification', success: false, exitStatusUnproven: true });
  });
});

describe('the stop coordinator hands the unverified light release to the mission gate', () => {
  it('light-verified survives normalisation as a silent completion, so open mission items are not blocked on it', () => {
    expect(normalizeEvaluatorStdout('{"gateRelease":"light-verified"}')).toEqual({ kind: 'complete', gateRelease: 'light-verified' });
    expect(normalizeEvaluatorStdout('{"outcome":"blocked","complete":false,"gateRelease":"unverified-release"}')).toEqual({ kind: 'none', outcome: 'blocked', complete: false });
  });
});
