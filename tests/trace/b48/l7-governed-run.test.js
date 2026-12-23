// @test-size medium
// V5-10:159, V5-10:350, V5-10:352 and V5-10:355: a recorded check says which request, task type, Playbook and policy it ran under, and
// a run that executed no test is not a pass, whatever its exit code.
// Plan: 5 cases (one table). The variation cases use one fully installed sandbox (router, Playbooks, CLI); the rest the installed hook chain.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CHAINS, installBase, project, removeTmp, REPO } from '../../mission/w94InstalledStopHarness.js';
import { cleanupAll, cloneSandbox, disposeGolden, installGolden, runInstalledHook, ukit } from '../../e2e/journeys/_harness.js';
import { executedTests } from '../../../template_project/.claude/ukit/runtime/mission/test-selection.mjs';

const S = 's1'; let p; let saved;
const BUG = 'Fix the bug: add(1, 2) in src/add.js returns -1 instead of 3. Reproduce it with a failing test first.';
const REFACTOR = 'Refactor src/report.js to split the parsing helper out, keep behavior the same';
const REVIEW = 'Review the diff of src/report.js and list problems';
const CRASH = 'The export crashes with TypeError when the report is empty, please fix this bug';
const runner = (...a) => `node ${JSON.stringify(path.join(REPO, 'node_modules/vitest/vitest.mjs')).replaceAll('\\\\', '/')} run --globals --root . ${a.join(' ')}`;
const runs = () => p.kinds('verify.run').map((e) => e.data);
const verify = (cmd, target = 'all') => p.cli('verify', target, 'test', cmd, '--run', '--session', S);
const ledger = () => JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/cache/exec-ledger', `${S}.json`), 'utf8'));

let golden;
beforeAll(() => { installBase(); golden = installGolden('claude'); }, 120_000); afterAll(() => { disposeGolden(golden); removeTmp(); });
beforeEach(() => {
  saved = { ...process.env }; p = project();
  for (const k of ['VITEST', 'VITEST_POOL_ID', 'VITEST_WORKER_ID', 'VITEST_MODE', 'TEST', 'NODE_ENV']) delete process.env[k];
  const home = path.join(p.root, 'home'); fs.mkdirSync(path.join(home, '.ukit'), { recursive: true }); fs.cpSync(path.join(REPO, 'template_user/playbooks'), path.join(home, '.ukit/playbooks'), { recursive: true });
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  fs.mkdirSync(path.join(p.root, 'src')); fs.writeFileSync(path.join(p.root, 'src/add.js'), 'export const add = (a, b) => a - b;\n');
  fs.writeFileSync(path.join(p.root, 'package.json'), '{"name":"demo","version":"1.0.0","type":"module"}\n');
  // 2026-12-23: the skipped case is text of the fixture project, not a skipped test of this suite.
  fs.writeFileSync(path.join(p.root, 'add.test.js'), "import { add } from './src/add.js';\nit('adds two numbers', () => { expect(typeof add).toBe('function'); });\nit.skip('adds later', () => {});\n");
});
afterEach(() => { process.env = saved; cleanupAll(); });

describe('V5-10 what a check ran under', () => {
  it('V5-10:355 a run that selected or executed no test is refused although it exited 0, and the reason is recorded', () => {
    p.say(BUG);
    for (const cmd of [runner('-t', '"no such name"'), runner('-t', '"adds later"'), runner('--passWithNoTests', 'missing.test.js')]) { const r = verify(cmd); expect(r.out).toContain('executed no test'); expect(r.code).toBe(1); }
    expect(runs().map((d) => [d.status, d.reason, d.observed.exitCode, d.observed.executedTests])).toEqual(Array(3).fill(['failed', 'no-test-executed', 0, 0]));
    expect(p.cli('close-check', '--session', S).out).toContain('not-closable');
    expect(verify(runner('-t', '"adds two"')).code).toBe(0);
  }, 90_000);

  it('the same check run by the agent counts only when the runner says a test ran, and an unknown runner stays accepted', () => {
    p.say(BUG); let n = 0;
    const seen = (command, stdout) => { const r = p.chain(CHAINS.bashPost, { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_use_id: `b${n += 1}`, tool_input: { command }, tool_response: { stdout, stderr: '', interrupted: false } }); return [ledger().receipts.at(-1).success, /executed no test/.test(r.raw)]; };
    expect(seen('npx vitest run -t nothing', ' Test Files  1 skipped (1)\n      Tests  2 skipped (2)\n')).toEqual([false, true]);
    expect(seen('npx vitest run -t adds', ' Test Files  1 passed (1)\n      Tests  1 passed | 1 skipped (2)\n')).toEqual([true, false]);
    expect(seen('npm test', 'all good\n')).toEqual([true, false]);
  }, 60_000);
});

describe('V5-10 the work a check ran under, in an installed project', () => {
  it('V5-10:350 V5-10:159 V5-10:352 a change of task type, Playbook or policy is recorded with each run, next to its own requirement', () => {
    const s = cloneSandbox(golden); const sid = 'e2e-session';
    const say = (prompt) => expect(runInstalledHook(s, 'UserPromptSubmit', null, { session_id: sid, prompt }).status).toBe(0);
    const check = (code) => ukit(s, ['mission', 'verify', 'all', 'test', `node -e "process.exit(${code})"`, '--run', '--session', sid]);
    say(CRASH); expect(check(3).status).toBe(1); expect(check(0).status).toBe(0);
    say(REFACTOR); expect(check(0).status).toBe(0);
    say(REVIEW); expect(check(0).status).toBe(0);
    const dir = path.join(s.project, '.ukit/storage/mission'); const m = fs.readdirSync(dir).find((n) => n.startsWith('M-'));
    const all = fs.readFileSync(path.join(dir, m, 'events.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((e) => e.kind === 'verify.run').map((e) => e.data);
    const [bad, bug, refactor] = all;
    expect(bug.governing).toEqual({ playbook: 'bug-fix', taskType: 'CODE_IMPLEMENTATION', mode: 'find-cause', policy: 'root-cause-then-targeted' });
    expect(refactor.governing).toEqual({ playbook: 'refactor', taskType: 'CODE_IMPLEMENTATION', mode: 'shared-edit', policy: 'targeted-then-widen-on-risk' });
    expect(all[3].governing).toEqual({ taskType: 'READ_ONLY', mode: 'review-release', policy: 'evidence-first' });
    expect(all.map((r) => r.scopeRef.promptId)).toEqual(['P-1', 'P-1', 'P-2', 'P-3']);
    expect(refactor.scopeRef.requirements.filter((r) => bug.scopeRef.requirements.includes(r))).toEqual([]);
    expect(bad).toMatchObject({ command: 'node -e "process.exit(3)"', status: 'failed', observed: { exitCode: 3 }, governing: bug.governing, evidenceOwner: expect.stringMatching(/^[0-9a-f]{12}$/) });
    expect(bug).toMatchObject({ command: 'node -e "process.exit(0)"', status: 'passed', observed: { exitCode: 0 }, evidenceOwner: bad.evidenceOwner });
  }, 120_000);
});

it.each([
  ['jest', 'Tests:       1 skipped, 2 passed, 3 total', 2], ['jest told to pass', 'No tests found, exiting with code 0', 0], ['node', '# tests 1\n# pass 0\n# fail 0\n# skipped 1', 0], ['node spec', 'ℹ pass 3\nℹ fail 1', 4],
  ['pytest filtered', '==== 3 deselected in 0.01s ====', 0], ['pytest quiet', '3 passed in 0.02s', 3], ['pytest empty', 'no tests ran in 0.00s', 0],
  ['cargo, one empty crate', 'test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured\ntest result: ok. 2 passed; 0 failed; 0 ignored; 0 measured', 2],
  ['mocha', '  0 passing (1ms)', 0], ['unittest', 'Ran 0 tests in 0.000s', 0], ['go, nothing to run', 'ok  \tm/x\t0.1s [no tests to run]\n?   \tm/y\t[no test files]', 0], ['go', 'ok  \tm/x\t(cached)', 1],
  ['coloured, CRLF', '\u001b[32m      Tests  5 passed (5)\u001b[39m\r\n', 5], ['a build', 'built in 3s', null], ['prose', 'Tests are fine', null], ['nothing', undefined, null],
])('V5-10:355 reads the executed count: %s', (_n, text, want) => { expect(executedTests(text)).toBe(want); });
