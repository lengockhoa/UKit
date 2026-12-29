// @test-size medium
// b29 lane R (V5-09:208): the notification-ownership half of the sentence, through the REAL hook —
// the execution-ledger.mjs hook binary run with stdin payloads in a temp project. Earlier data (the
// ledger's own launch receipt recorded by an earlier --record hook run) is re-checked against the
// CURRENT behavior of notification ownership at every Stop evaluation: while the transcript holds no
// host task-notification the stored launch keeps the job pending (WAIT release naming the job id, and
// the "no ingested completion" diagnostic); once the host notification lands in the transcript the
// same stored receipt flips — the WAIT is gone, and the recovery diagnostic reads the notification's
// exit code. Host-side delivery of diagnostics is out of scope (the transcript mirror IS the host
// write, per the b28 lifecycle precedent). Cases: 2
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const HOOK = path.join(REPO, 'template_project', '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');
const SESSION = 's-b29r208';

const mkProject = (completionEvidence) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b29r208-')));
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  // the persisted route state the real router writes (contract + session ownership)
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
    sessionId: SESSION,
    routeSummary: { executionMode: 'local-build', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence } },
  }));
  const transcript = path.join(root, 'session.jsonl');
  fs.writeFileSync(transcript, '');
  const hook = (args, payload) => {
    const r = spawnSync('node', [HOOK, ...args], {
      cwd: root, encoding: 'utf8', timeout: 30000, input: `${JSON.stringify({ session_id: SESSION, transcript_path: transcript, ...payload })}\n`,
      env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    });
    if (r.error || (r.status !== 0 && r.status !== null)) throw new Error(`hook ${args.join(' ')} failed: ${r.stderr?.slice(0, 400)}`);
    const out = (r.stdout || '').split('\n').filter((l) => l.trim().startsWith('{')).map((l) => JSON.parse(l));
    return { out, stderr: r.stderr || '' };
  };
  const launch = (id) => hook(['--record'], {
    tool_name: 'Bash', tool_input: { command: 'yarn vitest run tests/a.test.js', run_in_background: true },
    tool_response: { stdout: '', stderr: '', interrupted: false, backgroundTaskId: id },
  });
  const stop = () => hook(['--evaluate-stop'], {});
  const hostNotification = (id, exitCode) => fs.appendFileSync(transcript, `${JSON.stringify({
    type: 'queue-operation', operation: 'enqueue',
    content: `<task-notification> <task-id>${id}</task-id> <status>${exitCode === 0 ? 'completed' : 'failed'}</status> <summary>x (exit code ${exitCode})</summary> </task-notification>`,
  })}\n`);
  const close = () => fs.rmSync(root, { recursive: true, force: true });
  return { root, launch, stop, hostNotification, close };
};

describe('b29 R: stored launch receipts depend on the CURRENT notification-ownership pass (real hook runs)', () => {
  it('[v5-09-208-pending] the earlier launch receipt stays pending while the transcript holds no host notification, and stops being pending once the host notification lands', () => {
    const p = mkProject(['write-evidence']);
    try {
      p.launch('bg7'); // earlier data: a real --record hook run stores the launch receipt
      const wait = p.stop();
      const waitMsg = wait.out.find((o) => o.systemMessage) || {};
      // no host task-notification yet: the pending state comes from the LIVE notification scan, not the receipt alone
      expect(waitMsg.systemMessage).toContain('UKit WAIT: background job bg7 is pending');
      expect(waitMsg.systemMessage).toContain('Wait for the same job');
      // the host delivers the task-notification into the session transcript (host-written, not runner-writable)
      p.hostNotification('bg7', 0);
      const after = p.stop();
      const blocked = after.out.find((o) => o.decision === 'block') || {};
      // the SAME stored receipt is re-checked against the current notification behavior: no longer pending
      expect(blocked.decision).toBe('block');
      expect(blocked.reason).toContain('missing write-evidence');
      expect(blocked.reason).not.toContain('background job bg7');
      expect(blocked.reason).not.toContain('still pending');
      expect(blocked.reason).not.toContain('UKit WAIT');
    } finally { p.close(); }
  });

  it('[v5-09-208-exit-diagnostic] the recovery diagnostic reads the notification only when the ownership scan finds it: no notification -> no ingested completion; notification -> host exit code', () => {
    const p = mkProject(['verification-evidence']);
    try {
      p.launch('bgA');
      expect(p.stop().out.some((o) => (o.systemMessage || '').includes('background job bgA is pending'))).toBe(true); // first WAIT release
      const pendingDiagnostic = p.stop().out.find((o) => o.decision === 'block') || {};
      // the WAIT was released once, so the gate now falls to the verification diagnostic — the scan still finds no notification
      expect(pendingDiagnostic.reason).toContain('no ingested completion (pending or unsupported host evidence)');
      expect(pendingDiagnostic.reason).toContain('do not launch a duplicate');
    } finally { p.close(); }
    // The gate refuses once per owner prompt (that refusal was the diagnostic above), so the notified half runs on its own
    // project: the WAIT release spends no refusal, and the first refusal after the notification names the host exit code.
    const q = mkProject(['verification-evidence']);
    try {
      q.launch('bgA');
      expect(q.stop().out.some((o) => (o.systemMessage || '').includes('background job bgA is pending'))).toBe(true);
      q.hostNotification('bgA', 0);
      const notified = q.stop().out.find((o) => o.decision === 'block') || {};
      // the same receipt now diagnoses the notification's OWN exit code, captured by the ownership pass
      expect(notified.reason).toContain('has host completion exit 0');
      expect(notified.reason).not.toContain('pending or unsupported host evidence');
    } finally { q.close(); }
  });
});
