import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';
import { preservesNativeOperationExit, stripLeadingCd } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';

// P1-B: Claude Code never puts an exit code in a Bash tool_response — a non-zero exit arrives as
// PostToolUseFailure — so a clean PostToolUse (interrupted:false, no returnCodeInterpretation) is the
// host's proof of exit 0. Hosts without that contract (omp, unknown) stay fail-closed.
const SID = 's-host-exit';
let repo; let root;
const CC = { stdout: 'ok', stderr: '', interrupted: false, isImage: false, noOutputExpected: false };

const record = (command, response, { harness = 'claude-code', event = 'PostToolUse' } = {}) => recordExecutionReceipt({
  projectRoot: root, harness,
  payload: { hook_event_name: event, tool_name: 'Bash', session_id: SID, tool_use_id: `t-${Math.random()}`, tool_input: { command }, tool_response: response },
});
const last = async () => (await readExecutionLedger(root, { session_id: SID })).receipts.at(-1);

beforeEach(() => {
  repo = makeGitRepo('ukit-host-exit-'); root = repo.root;
  repo.commitFile('a.js', 'x\n', 'init');
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
    sessionId: SID, requestKey: 'r', taskInstanceId: 'ti',
    routingContext: { lastExplicitUserPromptText: 'git push origin main' },
    routeSummary: { executionMode: 'local-fix', executionContract: { taskKind: 'OPERATIONAL', completionEvidence: ['operation-verification'],
      operationGoal: { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify' } } },
  }));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('operation receipts and the host exit contract', () => {
  it('claude-code clean PostToolUse proves exit 0 for a git push', async () => {
    await record('git push origin main', CC);
    expect(await last()).toMatchObject({ kind: 'operation', success: true });
    expect((await last()).exitStatusUnproven).toBeFalsy();
  });
  it('claude-code PostToolUseFailure never proves success', async () => {
    await record('git push origin main', { ...CC, stderr: 'rejected' }, { event: 'PostToolUseFailure' });
    expect((await last()).success).toBe(false);
  });
  it('claude-code interrupted or return-code-interpreted responses stay unproven', async () => {
    await record('git push origin main', { ...CC, interrupted: true });
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
    await record('git push origin main', { ...CC, returnCodeInterpretation: 'No matches found' });
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
  });
  it('other hosts without a native exit stay fail-closed', async () => {
    await record('git push origin main', { stdout: 'ok' }, { harness: 'omp' });
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
    await record('git push origin main', CC, { harness: 'unknown' });
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
  });
  it.each([null, false, '', 'invalid'])('malformed explicit exit %j cannot fall back to clean-host inference', async (exitCode) => {
    await record('git push origin main', { ...CC, exitCode });
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
  });
  it('a host background acknowledgement is not native completion', async () => {
    await record('git push origin main', { ...CC, backgroundTaskId: 'pending-operation' });
    expect((await last())?.success).not.toBe(true);
  });
  it('a masked pipeline stays unproven even on claude-code', async () => {
    await record('false | tee /dev/null', CC);
    expect((await last())?.success).not.toBe(true);
    await record('git push origin main | tee /dev/null', CC);
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
  });
  it('a piped push stays masked even on claude-code', async () => {
    await record('git push origin main 2>&1 | tail -3', CC);
    expect((await last()).success).not.toBe(true);
  });
});

// 3.4.72 P0: a clean host response proves the SHELL returned, not that the native operation finished OK.
describe('shell constructs that hide or defer the native exit stay unproven', () => {
  const cases = [
    ['trailing background &', 'git push origin main &'],
    ['background & before wait', 'git push origin main & wait'],
    ['subshell pipeline', '(git push origin main) | cat'],
    ['brace group pipeline', '{ git push origin main; } | cat'],
    ['|| true swallow', 'git push origin main || true'],
    ['|| echo swallow', 'git push origin main || echo failed'],
    ['semicolon sequence', 'git push origin main; echo done'],
    ['newline sequence', 'git push origin main\necho done'],
    ['negation', '! git push origin main'],
    ['command substitution wrapper', 'echo $(git push origin main)'],
    ['backtick wrapper', 'echo `git push origin main`'],
    ['process substitution', 'cat <(git push origin main)'],
    ['stderr pipe |&', 'git push origin main |& cat'],
    ['nohup background', 'nohup git push origin main &'],
  ];
  for (const [name, cmd] of cases) {
    it(`${name} is never a PASS`, async () => {
      await record(cmd, CC);
      const r = await last();
      expect(r?.success, cmd).not.toBe(true);
    });
  }
  it.each(['omp', 'claude-code', 'codex'])('native exit 0 from %s still cannot prove a background child', async (harness) => {
    await record('git push origin main &', { stdout: 'ok', exitCode: 0 }, { harness });
    expect(await last()).toMatchObject({ success: false, exitStatusUnproven: true });
    await record('git push origin main', { stdout: 'ok', exitCode: 0 }, { harness });
    expect(await last()).toMatchObject({ success: true });
    await record('git push origin main', { stdout: 'failed', exitCode: 1 }, { harness });
    expect((await last()).success).toBe(false);
  });
  it.each(['git push origin main &', '(git push origin main) | cat'])('native shell zero is not child proof: %s', async (command) => {
    // Local shell function substitutes a failing Git process; no remote operation is executed.
    const native = spawnSync('/bin/sh', ['-c', `git() { return 7; }; ${command}`], { encoding: 'utf8' });
    expect(native.error).toBeUndefined();
    expect(native.status).toBe(0);
    await record(command, { stdout: native.stdout, stderr: native.stderr, exitCode: native.status });
    expect((await last())?.success).not.toBe(true);
  });
  it.each(['claude-code', 'omp', 'codex'])('test-expression service words never prove a mutation on %s', async (harness) => {
    const stateFile = path.join(root, '.claude/ukit/skill-router-state.json');
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    state.routeSummary.executionContract.operationGoal = {
      domain: 'service-runtime', requiredTargets: ['deploy.sh'],
      desiredState: 'verified', completionSemantics: 'execute-and-verify',
    };
    fs.writeFileSync(stateFile, JSON.stringify(state));
    const command = '[[ -d . && deploy.sh == deploy.sh ]]';
    const native = spawnSync('/bin/bash', ['-c', command], { cwd: root, encoding: 'utf8' });
    expect(native.status).toBe(0); // A true expression; deploy.sh was not executed.
    await record(command, { stdout: native.stdout, exitCode: native.status }, { harness });
    expect((await last())?.success).not.toBe(true);
  });
  it.each([
    'cd "$(git push origin main; printf /tmp)" && echo done',
    'cd "`git push origin main; printf /tmp`" && echo done',
  ])('leading cd cannot erase executable substitutions: %s', (command) => {
    expect(stripLeadingCd(command)).toBe(command);
    expect(preservesNativeOperationExit(command)).toBe(false);
  });
  it('bare and && chained and leading-cd commands keep PASS', async () => {
    await record('git push origin main', CC);
    expect(await last()).toMatchObject({ success: true });
    await record('cd . && git push origin main', CC);
    expect(await last()).toMatchObject({ success: true });
    await record('git push origin main 2>&1', CC);
    expect(await last()).toMatchObject({ success: true });
    await record('git push origin "main&x"', CC);
    expect(await last()).toMatchObject({ success: true });
  });
});
