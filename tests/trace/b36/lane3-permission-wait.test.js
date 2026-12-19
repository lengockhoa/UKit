// @test-size small
// Lane 3 / permission-wait rows (V5-14:161, V5-14:169, V5-14:321).
// Every row drives the REAL shipped runtimes: the mission approval-wait hook step
// (template_project/.claude/ukit/runtime/mission/hooks.mjs approvalDelayStep), the real delay
// queue (mission/delay.mjs), the goal continuation owner (mission/goal.mjs goalSupport), and the
// mission plan authorization fold (mission/plan.mjs grantRelease/publishDecision/explainMissing/
// guardCommand) over real temp-root missions. In-process; no child processes.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { approvalWaitDrive, expectGapTie, forgedApprovalDrive, ledgerRow, sentenceOf, sha16 } from './lane3-helpers.mjs';

beforeAll(() => { vi.spyOn(fs, 'fsyncSync').mockImplementation(() => {}); });
afterAll(() => { vi.restoreAllMocks(); });

const assertRowIdentity = (ws, id) => {
  const sentence = sentenceOf(ws, id);
  const row = ledgerRow(ws, id);
  expect(sha16(sentence), `${ws}:${id} master sentence sha16 === ledger textSha`).toBe(row.textSha);
  expectGapTie(ws, id, `${ws}:${id} row identity`);
  return sentence;
};

describe('b36 lane 3 — permission wait (V5-14:161/169/321)', () => {
  it('V5-14:161 — "[Implement Permission wait and independent progress] Establish the current implementation and expected effect of task state, queue, and continuation owner." (permission wait state, queue, owner)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '161');
    const d = await approvalWaitDrive();
    // Task state: the permission prompt opens a real approval wait for the active mission —
    // the hook step returns the started delay and writes the mission-bound marker file.
    expect(d.open).toBeTruthy();
    expect(d.markerOpen).toBe(true);
    expect(d.markerMissionId).toBe(d.missionId);
    // Queue: the auto-approval delay is queued under the typed approval id and stays open
    // across a non-permission Notification (which is skipped, not resolved).
    expect(d.queueOpen).toEqual(['auto-approval:approval-session']);
    expect(d.nonPrompt.ok).toBe(true);
    expect(d.nonPrompt.skipped).toBe('not-permission');
    expect(d.markerAfterNonPrompt).toBe(true);
    // Continuation owner: progress without the permission prompt names who carries it.
    expect(d.ukitOwner.mode).toBe('ukit-continuation');
    expect(d.ukitOwner.continuationOwner).toBe('ukit-executor');
    expect(d.ukitOwner.adapterVersion).toBe(2);
    expect(d.nativeOwner.mode).toBe('native');
    expect(d.nativeOwner.continuationOwner).toBe('host-native-goal');
    expect(d.nativeOwner.host).toBe('claude');
  });

  it('V5-14:169 — "Specify how task state, queue, and continuation owner hands off a verified result or precise outstanding prerequisite to the next real caller." (wait resolution handoff)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '169');
    const d = await approvalWaitDrive();
    // Handoff of the verified result: the next real hook event of the same session resolves the
    // open wait — the marker is removed and every queued auto-approval delay is closed with the
    // resolution note recorded in the journal.
    expect(d.resolved.ok).toBe(true);
    expect(d.resolved.closed).toBe(1);
    expect(d.markerClosed).toBe(false);
    expect(d.queueClosed).toEqual([]);
    const summaryJson = JSON.stringify(d.summary);
    expect(summaryJson).toContain('auto-approval:approval-session');
    expect(summaryJson).toContain('approval');
    expect(summaryJson).toContain('resolved');
    // Handoff to the next real caller: the continuation owner contract names who proceeds in
    // each support mode (executor continuation vs host-native goal).
    expect(d.ukitOwner.continuationOwner).toBe('ukit-executor');
    expect(d.ukitOwner.fallbackReason).toBe('native-goal-not-probed');
    expect(d.nativeOwner.continuationOwner).toBe('host-native-goal');
    expect(d.nativeOwner.operation).toBe('goal_status');
  });

  it('V5-14:321 — "[Verify Authentic effect authorization] Prove genuine approval remains exact and independently enforced at the actual support level claimed by this workstream." (authentic authorization exactness)', { timeout: 30_000 }, async () => {
    assertRowIdentity('V5-14', '321');
    const d = await forgedApprovalDrive();
    // A grant that exists but binds another version's ref never authorizes the wanted release:
    // the fold refuses and the refusal line names the exact ref mismatch.
    expect(d.forged.decision.decision).toBe('not-eligible');
    expect(d.forged.decision.missing).toContain('release-grant');
    const forgedExplain = JSON.stringify(d.forged.explain);
    expect(forgedExplain).toContain('granted for publish@9.9.9');
    expect(forgedExplain).toContain('not publish@1.2.3');
    // The genuine grant — exact ref publish@1.2.3 on the live candidate — is the only thing
    // that makes the publish decision eligible.
    expect(d.genuineGrant.ok).toBe(true);
    expect(d.genuine.decision.decision).toBe('eligible');
    // Owner steering that changes the candidate makes every prior grant stale; the refusal names
    // the superseded candidate explicitly.
    expect(d.superseded.decision.decision).toBe('not-eligible');
    const supersededExplain = JSON.stringify(d.superseded.explain);
    expect(supersededExplain).toContain('bound to superseded candidate cand-1, current is cand-2');
    expect(d.superseded.decision.missing).toContain('release-grant');
    // Independently enforced at the claimed support level: the side-effect fence answers without
    // any plan state at all — owner STOP fences publish and git side effects, read-only passes.
    expect(d.guardStopPublish.allowed).toBe(false);
    expect(d.guardStopPublish.kind).toBe('publish');
    expect(d.guardStopPublish.reason).toBe('owner-stop');
    expect(d.guardStopPush.allowed).toBe(false);
    expect(d.guardStopPush.kind).toBe('git');
    expect(d.guardReadOnly.allowed).toBe(true);
  });
});
