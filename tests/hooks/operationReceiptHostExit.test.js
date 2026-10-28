import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { makeGitRepo } from '../fixtures/gitRepo.js';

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
