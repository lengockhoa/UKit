import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  recordExecutionReceipt,
  recordLedgerEvent,
  noteWaitReleased,
  noteStopProgress,
  incrementContinuation,
} from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let root;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r8-ledger-'));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const SID = 's-r8';
const payload = { session_id: SID };
const route = (requestKey) => ({
  sessionId: SID, taskInstanceId: 'T1', prompt: 'fix the thing', requestKey,
  routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['verification-evidence'] } },
});
function writeRoute(requestKey) {
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(route(requestKey)));
}
const readLedger = () => JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/cache/exec-ledger', `${SID}.json`), 'utf8'));
const bash = (command) => recordExecutionReceipt({
  projectRoot: root,
  payload: {
    hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: SID,
    tool_use_id: `tu-${Math.random().toString(16).slice(2)}`,
    tool_input: { command }, tool_output: { output: 'ok', exitCode: 0 },
  },
  harness: 'claude-code',
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The router re-keys requestKey on every tool call; carriedEvidenceLedger must keep every
// request-scoped field across that re-key.
describe('same-prompt re-key keeps request-scoped ledger state', () => {
  async function seedThenRekey(seed) {
    writeRoute('r1');
    await bash('yarn test');
    await seed();
    await sleep(25);
    const before = readLedger();
    writeRoute('r2');
    await bash('yarn test');
    const after = readLedger();
    expect(after.requestKey).toBe('r2');
    return { before, after };
  }

  it('keeps startedAt (pendingAsyncAgent compares agent launch time to it)', async () => {
    const { before, after } = await seedThenRekey(async () => {});
    expect(after.startedAt).toBe(before.startedAt);
  });

  it('keeps waitReleasedFor so WAIT is released only once per job', async () => {
    const { after } = await seedThenRekey(() => noteWaitReleased(root, payload, 'job1'));
    expect(after.waitReleasedFor).toEqual(['job1']);
  });

  it('keeps the resumableRun pointer', async () => {
    const { after } = await seedThenRekey(() => recordLedgerEvent(
      { type: 'resumable-run', run: { taskId: 'T1', updatedAt: 5 } }, { projectRoot: root, payload },
    ));
    expect(after.resumableRun?.taskId).toBe('T1');
  });

  it('keeps the reentrant-stop fingerprint', async () => {
    const { before, after } = await seedThenRekey(() => noteStopProgress(root, payload));
    expect(typeof before.stopProgressFingerprint).toBe('string');
    expect(after.stopProgressFingerprint).toBe(before.stopProgressFingerprint);
  });

  it('keeps lastContinuationAt (sidecar overlay compares against it)', async () => {
    const { before, after } = await seedThenRekey(async () => {
      await incrementContinuation(root, payload, readLedger(), 'r1', null, {});
    });
    expect(before.lastContinuationAt).toBeGreaterThan(0);
    expect(after.lastContinuationAt).toBe(before.lastContinuationAt);
  });
});
