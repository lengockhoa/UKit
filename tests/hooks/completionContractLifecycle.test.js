import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger, evaluateCompletion, verdictCurrent } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const HOOK = path.resolve('template_project/.claude/hooks/skill-router.sh');
const CATALOG = path.resolve('template_project/.claude/ukit/index/route-catalog.mjs');
const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
let root;
const route = (input) => spawnSync(HOOK, [], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input: JSON.stringify(input), encoding: 'utf8' });
const shared = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-contract-'));
  fs.mkdirSync(path.join(root, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.mkdirSync(path.join(root, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(CATALOG, path.join(root, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(path.join(path.dirname(CATALOG), 'lane-signals.mjs'), path.join(root, '.claude/ukit/index/lane-signals.mjs'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('completion contract lifecycle', () => {
  it('a coding task that mentions OMP config is CODE_IMPLEMENTATION with write+verification evidence', () => {
    route({ session_id: 'S1', prompt: CODING });
    const c = shared().routeSummary.executionContract;
    expect(c.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(c.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(c.completionEvidence).not.toContain('operation-verification');
  });
  it('an answer-only reroute does not erase the contract: a continuation restores it with the same task id', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared();
    route({ session_id: 'S1', prompt: 'Còn task nào dang dở không?' });
    expect(shared().routeSummary).toBeUndefined();
    expect(shared().suspendedContract?.taskInstanceId).toBe(first.taskInstanceId);
    route({ session_id: 'S1', prompt: 'continue' });
    const resumed = shared();
    expect(resumed.taskInstanceId).toBe(first.taskInstanceId);
    expect(resumed.routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
    expect(resumed.suspendedContract).toBeUndefined();
  });
  it('a mutating tool event restores the parked contract; a read does not resurrect write debt', () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: 'what does the router do?' });
    route({ session_id: 'S1', tool_name: 'Read', tool_input: { file_path: 'src/a.js' } });
    expect(shared().routeSummary).toBeUndefined();
    route({ session_id: 'S1', tool_name: 'Edit', tool_input: { file_path: 'src/a.js' } });
    expect(shared().routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  });
  it('a different session never inherits the parked contract', () => {
    route({ session_id: 'S1', prompt: CODING });
    route({ session_id: 'S1', prompt: 'what does the router do?' });
    route({ session_id: 'S2', tool_name: 'Read', tool_input: { file_path: 'src/a.js' } });
    expect(shared().routeSummary).toBeUndefined();
    expect(shared().sessionId).toBe('S2');
  });
  it('implementation -> forensic with scratch -> new implementation keeps contracts isolated for Claude and omp', async () => {
    for (const harness of ['claude-code', 'omp']) {
      const sid = `chain-${harness}`;
      route({ session_id: sid, prompt: CODING });
      const original = shared();
      route({ session_id: sid, prompt: 'Investigate logs and report the root cause. Không sửa code, git push, npm publish. INSUFFICIENT_EVIDENCE is an acceptable report.' });
      const forensic = shared();
      expect(forensic.taskInstanceId).not.toBe(original.taskInstanceId);
      expect(forensic.routeSummary.executionContract.taskKind).toBe('READ_ONLY');
      const scratch = await recordExecutionReceipt({ projectRoot: root, harness, payload: {
        session_id: sid, tool_name: 'Write', tool_input: { file_path: path.join(os.tmpdir(), 'stall-probe.mjs') }, tool_response: 'ok',
      } });
      expect(scratch.rejected).toBe(true);
      const report = evaluateCompletion({ state: forensic, ledger: {}, cwd: root });
      expect(report.complete).toBe(true);
      expect(evaluateCompletion({ state: forensic, ledger: {}, cwd: root })).toEqual(report);
      route({ session_id: sid, prompt: 'Implement retry handling in src/retry.js and add tests' });
      const next = shared();
      expect(next.taskInstanceId).not.toBe(forensic.taskInstanceId);
      const missing = evaluateCompletion({ state: next, ledger: { taskInstanceId: original.taskInstanceId, writeSucceeded: true, verificationSucceeded: true }, cwd: root });
      expect(missing.complete).not.toBe(true);
      expect(missing.missingEvidence).toEqual(expect.arrayContaining(['write-evidence', 'verification-evidence']));
    }
  });
  it('a fresh implementation prompt replaces the contract with a new task id', () => {
    route({ session_id: 'S1', prompt: CODING });
    const first = shared().taskInstanceId;
    route({ session_id: 'S1', prompt: 'Implement a retry helper in src/util/retry.js and add tests' });
    expect(shared().taskInstanceId).not.toBe(first);
    expect(shared().routeSummary.executionContract.taskKind).toBe('CODE_IMPLEMENTATION');
  });
});

describe('Stop evaluator on coding contracts', () => {
  const state = { sessionId: 'S1', taskInstanceId: 'task-code', requestKey: 'rk',
    routingContext: { mutationOrder: true, lastExplicitUserPromptText: CODING },
    routeSummary: { executionMode: 'find-cause', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } };
  const rec = (tool_name, tool_input, tool_response) => recordExecutionReceipt({ projectRoot: root, payload: { session_id: 'S1', tool_name, tool_input, tool_response, tool_use_id: `c-${Math.random()}` }, harness: 'claude-code' });
  const gate = async (s = state) => evaluateCompletion({ state: s, ledger: (await readExecutionLedger(root, { session_id: 'S1' })) || {}, cwd: root });
  const seedState = () => { fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true }); fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(state)); };
  const initRepo = () => { seedState(); git('init'); git('config', 'user.name', 't'); git('config', 'user.email', 't@example.invalid');
    fs.mkdirSync(path.join(root, 'src')); fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 1;\n'); git('add', '.'); git('commit', '-m', 'base'); };

  it('diagnostics expose task, contract and rejected cross-task ledger without changing the verdict', () => {
    const r = evaluateCompletion({ state, ledger: { taskInstanceId: 'old-task', sourceSucceeded: true, verificationSucceeded: true }, cwd: root });
    expect(r.complete).not.toBe(true);
    expect(r.diagnostics).toMatchObject({ taskInstanceId: 'task-code', contract: 'CODE_IMPLEMENTATION', acceptedEvidence: [], rejectedEvidence: ['ledger-task-ownership-mismatch'] });
    expect(r.reason).toContain('task=task-code contract=CODE_IMPLEMENTATION');
  });
  it('missing contract on a mutation order is reported unverified, never complete', async () => {
    const r = await evaluateCompletion({ state: { routingContext: { mutationOrder: true } }, ledger: {}, cwd: root });
    expect(r.complete).toBe(false);
    expect(r.notify).toBe(true);
    expect(r.reason).toMatch(/no completion contract/);
  });
  it('requested report requires a successful owned artifact write and a real nonempty file, not source tests', async () => {
    initRepo();
    state.routeSummary.executionContract = { taskKind: 'DOCUMENTATION_OUTPUT', reportArtifact: 'docs/report.md', completionEvidence: ['report-artifact'] };
    seedState();
    expect((await gate()).missingEvidence).toContain('report-artifact');
    fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(root, 'docs/report.md'), 'INSUFFICIENT_EVIDENCE\n');
    expect((await gate()).complete).not.toBe(true);
    await rec('Write', { file_path: path.join(root, 'docs/report.md') }, 'ok');
    expect((await gate()).complete).toBe(true);
    fs.unlinkSync(path.join(root, 'docs/report.md'));
    expect((await gate()).complete).not.toBe(true);
    state.routeSummary.executionContract = { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] };
  });
  it('scratch writes outside the workspace cannot satisfy implementation write debt', async () => {
    initRepo();
    const receipt = await rec('Write', { file_path: path.join(os.tmpdir(), 'forensic-report.md') }, 'ok');
    expect(receipt).toMatchObject({ rejected: true, reason: 'outside-product-workspace' });
    expect((await gate()).missingEvidence).toContain('write-evidence');
  });
  it('Safe Patch rejection is never successful write evidence', async () => {
    initRepo();
    await rec('Edit', { file_path: path.join(root, 'src/a.js') }, { error: 'Safe Patch rejected: anchor missing', is_error: true });
    expect((await gate()).missingEvidence).toContain('write-evidence');
  });
  it('source write plus passing test is accepted, with no operation-verification demand', async () => {
    initRepo();
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 2;\n');
    await rec('Edit', { file_path: path.join(root, 'src/a.js') }, 'ok');
    await rec('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    const r = await gate();
    expect(r.missingEvidence).not.toContain('operation-verification');
    expect(r).toMatchObject({ complete: true, continue: false });
  });
  it('same HEAD and snapshot: a read-only continuation keeps evidence valid; a real source change stales it', async () => {
    initRepo();
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 2;\n');
    await rec('Edit', { file_path: path.join(root, 'src/a.js') }, 'ok');
    await rec('Bash', { command: 'yarn test' }, { exitCode: 0, output: 'passed' });
    await rec('Read', { file_path: path.join(root, 'src/a.js') }, 'x');
    expect((await gate()).complete).toBe(true);
    const { verdict } = await readExecutionLedger(root, { session_id: 'S1' });
    expect(verdictCurrent(verdict, { cwd: root }).current).toBe(true);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 3;\n');
    expect(verdictCurrent(verdict, { cwd: root }).current).toBe(false);
    expect((await gate()).complete).not.toBe(true);
  });
});

describe('read-only status continuation (log chain)', () => {
  const STATUS = 'Check /tmp/final5.exit and /tmp/final5.out (full vitest suite); then give the final report';
  it('a status/result lookup is READ_ONLY with no write/verification evidence', () => {
    route({ session_id: 'S1', prompt: STATUS });
    const c = shared().routeSummary.executionContract;
    expect(c).toMatchObject({ taskKind: 'READ_ONLY', statusReport: true, completionEvidence: [] });
  });
  it('implementation -> verified -> status request: new task id, Stop completes with no fake write', async () => {
    route({ session_id: 'S1', prompt: CODING });
    const impl = shared().taskInstanceId;
    route({ session_id: 'S1', prompt: STATUS });
    const st = shared();
    expect(st.taskInstanceId).not.toBe(impl);
    const r = await evaluateCompletion({ state: st, ledger: {}, cwd: root });
    expect(r).toMatchObject({ complete: true, continue: false, missingEvidence: [] });
  });
  it('the running implementation contract survives the status turn and returns on continue', () => {
    route({ session_id: 'S1', prompt: CODING });
    const impl = shared().taskInstanceId;
    route({ session_id: 'S1', prompt: STATUS });
    route({ session_id: 'S1', tool_name: 'Read', tool_input: { file_path: '/tmp/final5.out' } });
    expect(shared().routeSummary.executionContract.statusReport).toBe(true);
    route({ session_id: 'S1', prompt: 'continue' });
    expect(shared().taskInstanceId).toBe(impl);
    expect(shared().routeSummary.executionContract.completionEvidence).toEqual(['write-evidence', 'verification-evidence']);
  });
  it('mutation vocabulary keeps the request fail-closed (never a status report)', () => {
    for (const p of ['Check the suite output and fix the bug in src/auth/login.js', 'Show the status and update the crash handler in src/auth/login.js']) {
      route({ session_id: `M${p.length}`, prompt: p });
      expect(shared().routeSummary.executionContract.statusReport).toBeUndefined();
      expect(shared().routeSummary.executionContract.completionEvidence).toContain('write-evidence');
    }
  });
  it('a status report in one session never relaxes another session', async () => {
    route({ session_id: 'S1', prompt: STATUS });
    route({ session_id: 'S2', prompt: CODING });
    expect(shared().sessionId).toBe('S2');
    expect(shared().routeSummary.executionContract.completionEvidence).toContain('write-evidence');
  });
});
