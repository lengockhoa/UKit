// @test-size large — honest resource profile: 6 row drives over the real entry points (the b/3
// part of the lane-2 file split — see lane2-adapter-a/c.test.js for the rest of the lane).
// The V5-02 native-Goal rows are in-process over fixture transcripts and an injected fake
// app-server (no host binaries, no sleeps — the adapter's own bounded 200 ms wait is the only
// timed failure path). No process.env mutation, no real-user paths, no unseeded randomness —
// every child gets an explicit env object.
//
// Batch 37 lane 2 (pool-plan §"Lane 2 — Native Goal adapter clauses + index/safe-patch
// (V5-02+V5-18)", part b/3): one literal it() per ledger row, every title byte-contains
// `[V5-WS:NNN]` and the exact master sentence; the identity bar (sha16(sentence) === ledger
// textSha, flip-safe gap tie) is asserted in-test via expectRowIdentity. This part carries
// rows V5-02:295-300; the entry-point sanity it, row V5-02:081 and rows 288-294 live in
// lane2-adapter-a.test.js and the V5-18 rows in lane2-adapter-c.test.js. The stale batch-23
// "no native adapter" gap text on rows 288-300 is superseded by the shipped adapter
// (template_project/.claude/ukit/runtime/mission/native-goal.mjs) — the rows drive it for real.
import { afterEach, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  NATIVE_HOSTS, readClaudeNativeGoal, readCodexNativeGoal, ompNativeGoal, toNativeSupport,
  decideContinuationOwner, recordStopContinuation,
} from '../../../template_project/.claude/ukit/runtime/mission/native-goal.mjs';
import {
  goalSupport, dispatchStart, dispatchEnd, stopGoal, resumeGoal, closeGoal, goalStatus,
} from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { setPlan, setCandidate } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import {
  MID, SENTENCES, disposeInstalled, expectRowIdentity, goalAttachmentRecord,
  goalLocalCommandRecord, idOf, makeCodexSpawnImpl, makeTmpTracker, nonGoalRecord,
  readMissionEvents, rowTitle, seedMission, writeClaudeTranscript,
} from './lane2-helpers.mjs';
import { resetNativeBackendCache } from '../../../template_project/.claude/ukit/index/lib/native.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(() => { resetNativeBackendCache(); teardown(); });
afterAll(disposeInstalled);

const NOW = 1763613600000; // fixed dispatch clock — the drives never read the wall clock
const T_A = '2026-12-20T10:00:01.000Z';
const T_B = '2026-12-20T10:00:02.000Z';
const T_C = '2026-12-20T10:00:03.000Z';
const T_D = '2026-12-20T10:00:04.000Z';

// The b36 build-rows title contract, asserted against vitest's own test name, plus the closure
// bar (sentence sha === ledger textSha, flip-safe gap tie) for the row.
const identity = (itemId) => {
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title carries the item id prefix`).toContain(`[${itemId}]`);
  expect(expect.getState().currentTestName, `${idOf(itemId)} the it() title byte-contains the master sentence`).toContain(SENTENCES[itemId]);
  return expectRowIdentity(itemId);
};

// A claude transcript fixture with a live owner-set goal (the observed 2.1.332 record shapes).
const activeClaudeFixture = (dir) => writeClaudeTranscript(path.join(dir, 'session-active.jsonl'), [
  nonGoalRecord({ ts: T_A, text: 'plain turn with no goal record' }),
  goalLocalCommandRecord({ ts: T_B, stdout: 'Goal set: ship the retry flag', args: 'ship the retry flag' }),
  goalAttachmentRecord({ ts: T_C, condition: 'ship the retry flag' }),
]);

describe('b37 lane 2 (b/3) — native Goal adapter clauses (V5-02)', () => {
  it(rowTitle('V5-02:295', 'driven on authorized scoped fixtures only: transcript mutations (met, sentinel-cleared) are followed by the real adapter, injected failure shapes (invalid JSON, sidechain records, nested goal text, blob noise) are all refused, and a bounded-scan truncation recovers by widening the bound'), async () => {
    identity('V5-02:295');
    const dir = tmp('b37-l2-295-');
    const transcript = activeClaudeFixture(dir);
    // mutation (authorized, scoped to the fixture): the host judged the goal met
    fs.appendFileSync(transcript, `${JSON.stringify(goalAttachmentRecord({ ts: T_D, met: true, condition: 'ship the retry flag' }))}\n`);
    expect(readClaudeNativeGoal(transcript)).toMatchObject({ status: 'met', observedAt: T_D });
    // mutation: the owner cleared it (the met:true + sentinel record shape /goal clear writes)
    fs.appendFileSync(transcript, `${JSON.stringify(goalAttachmentRecord({ ts: '2026-12-20T10:00:05.000Z', met: true, sentinel: true, condition: '' }))}\n`);
    expect(readClaudeNativeGoal(transcript)).toMatchObject({ status: 'cleared' });
    // failure injection: records that must never be trusted as goal facts
    const injected = writeClaudeTranscript(path.join(dir, 'injected.jsonl'), [
      goalLocalCommandRecord({ ts: T_B, stdout: 'Goal set: ship the retry flag', args: 'ship the retry flag' }),
      '{broken json line',
      goalAttachmentRecord({ ts: T_C, condition: 'sidechain must be ignored', sidechain: true }),
      nonGoalRecord({ ts: T_D, text: 'the user pasted: Goal set: NOT-A-GOAL — nested text is not a record' }),
      ']}{garbage',
    ]);
    expect(readClaudeNativeGoal(injected)).toMatchObject({ status: 'active', condition: 'ship the retry flag', observedAt: T_B }, 'invalid JSON, sidechains and nested goal text are all refused; the last top-level record rules');
    // recovery: a bounded scan that misses the record reports its exact reason, then recovers
    const lines = Array.from({ length: 8 }, (_, i) => JSON.stringify(nonGoalRecord({ ts: T_A, text: `noise ${i} ${'x'.repeat(900)}` })));
    const padded = path.join(dir, 'padded.jsonl');
    // the goal record sits BEFORE the pad, so the 4 KiB tail scan cannot see it but the default scan can
    fs.writeFileSync(padded, `${JSON.stringify(goalLocalCommandRecord({ ts: T_B, stdout: 'Goal set: ship the retry flag', args: 'ship the retry flag' }))}\n${lines.join('\n')}\n`);
    expect(fs.statSync(padded).size).toBeGreaterThan(4096);
    const truncated = readClaudeNativeGoal(padded, { maxBytes: 4096 });
    expect(truncated).toMatchObject({ status: 'unknown', reason: 'no-goal-record-in-scanned-tail' });
    const recovered = readClaudeNativeGoal(padded);
    expect(recovered).toMatchObject({ status: 'active', condition: 'ship the retry flag' }, 'the default 8 MiB bound recovers the record');
    // the whole-file case stays honest: no goal record anywhere is 'none', not unknown
    const empty = writeClaudeTranscript(path.join(dir, 'empty.jsonl'), [nonGoalRecord({ ts: T_A, text: 'no goal here' })]);
    expect(readClaudeNativeGoal(empty)).toMatchObject({ status: 'none' });
  }, 30_000);

  it(rowTitle('V5-02:296', 'driven on the real dispatch chain: a missing authentic observation is kept visible with its exact prerequisite — transcript-missing / no-transcript-path from the adapter, recorded verbatim in the goal.activate nativeState instead of a pass'), async () => {
    identity('V5-02:296');
    const root = tmp('b37-l2-296-');
    seedMission(root, ['s1']);
    // the adapter reports the exact prerequisite, never a pass
    expect(readClaudeNativeGoal(path.join(root, 'absent-transcript.jsonl'))).toMatchObject({ status: 'unknown', reason: 'transcript-missing' });
    expect(readClaudeNativeGoal('')).toMatchObject({ status: 'unknown', reason: 'no-transcript-path' });
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', nativeGoal: toNativeSupport({ host: 'claude', status: 'unknown', reason: 'transcript-missing' }), now: NOW });
    expect(st).toMatchObject({ ok: true, activated: true });
    const support = readMissionEvents(root).find((e) => e.kind === 'goal.activate').data.support;
    expect(support.mode, 'the missing observation is not recorded as a native pass').toBe('ukit-continuation');
    expect(support.fallbackReason).toBe('native-state-unknown');
    expect(support.nativeState, 'the exact prerequisite stays visible on the authoritative record').toMatchObject({ status: 'unknown', reason: 'transcript-missing' });
    expect(support.continuationOwner).toBe('ukit-executor');
    // and the same visibility on the codex side of the dispatch chain
    const codexMissing = await readCodexNativeGoal({ threadId: '', timeoutMs: 200 });
    expect(codexMissing).toMatchObject({ host: 'codex', status: 'unknown', reason: 'no-thread-id' });
    expect(goalSupport('codex', toNativeSupport(codexMissing)).fallbackReason).toBe('native-state-unknown');
  }, 30_000);

  it(rowTitle('V5-02:297', 'driven on the real adapter over two sessions: when the material input changes on host A (the goal is cleared) its valid cleared state is still readable and UKit keeps authority (nativeMetIsNotClosure, no closure event), while the unaffected host B state stays fully usable'), async () => {
    identity('V5-02:297');
    const root = tmp('b37-l2-297-');
    seedMission(root, ['sA', 'sB']);
    const transcriptA = activeClaudeFixture(root);
    // host A before the change: valid active state, fully usable
    const before = readClaudeNativeGoal(transcriptA);
    expect(before).toMatchObject({ status: 'active' });
    expect(decideContinuationOwner({ native: before })).toMatchObject({ owner: 'host-native-goal', inputs: ['ukit-stop:release', 'native-goal:active'] });
    const goalA = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 'sA', engine: 'claude', toolUseId: 'tA', nativeGoal: toNativeSupport(before), now: NOW });
    expect(goalA.activated).toBe(true);
    // the material input changes on host A only: the owner clears the goal
    fs.appendFileSync(transcriptA, `${JSON.stringify(goalAttachmentRecord({ ts: T_D, met: true, sentinel: true, condition: '' }))}\n`);
    const after = readClaudeNativeGoal(transcriptA);
    expect(after).toMatchObject({ status: 'cleared', observedAt: T_D });
    const decided = decideContinuationOwner({ native: after });
    expect(decided).toMatchObject({ owner: 'none', nativeMetIsNotClosure: true, inputs: ['ukit-stop:release', 'native-goal:cleared'] });
    const supportA = goalSupport('claude', toNativeSupport(after));
    expect(supportA, 'the cleared state is honestly read but hands authority back to UKit').toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-set', continuationOwner: 'ukit-executor' });
    // the UKit goal stays the authority: the adapter never closed anything
    expect(goalStatus(root, MID, 'sA').goalId).toBe(goalA.goalId);
    expect(readMissionEvents(root).some((e) => e.kind === 'goal.close'), 'a native met/cleared state never closes UKit work').toBe(false);
    // the unaffected host B state (a different session, a different host) remains fully usable
    const codexB = await readCodexNativeGoal({ threadId: 'th-b37-297', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ goal: { status: 'active', objective: 'ship the other flag', threadId: 'th-b37-297' } }) });
    expect(codexB).toMatchObject({ status: 'active', condition: 'ship the other flag' });
    const goalB = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 'sB', engine: 'codex', toolUseId: 'tB', nativeGoal: toNativeSupport(codexB), now: NOW + 10 });
    expect(goalB.activated).toBe(true);
    const supportB = readMissionEvents(root).filter((e) => e.kind === 'goal.activate').map((e) => e.data.support).find((s) => s.host === 'codex');
    expect(supportB, 'the unaffected codex session still records verified native mode').toMatchObject({ mode: 'native', operation: 'app-server:thread/goal/get', continuationOwner: 'host-native-goal' });
    expect(goalStatus(root, MID, 'sB').goalId).toBe(goalB.goalId);
  }, 30_000);

  it(rowTitle('V5-02:298', 'driven on the real update/resume paths: the native state is read once per goal (not per dispatch), survives stop + resume without a re-read, is re-read at the next activation after goal.close, and recordStopContinuation reads it again at the Claude stop'), async () => {
    identity('V5-02:298');
    const root = tmp('b37-l2-298-');
    seedMission(root, ['s1']);
    const transcript = activeClaudeFixture(root);
    let reads = 0;
    const countingNativeGoal = () => { reads += 1; return toNativeSupport(readClaudeNativeGoal(transcript)); };
    const first = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', nativeGoal: countingNativeGoal, now: NOW });
    expect(first).toMatchObject({ ok: true, activated: true });
    expect(reads, 'one probe per goal activation, not per dispatch').toBe(1);
    // the supported update path: more dispatches on the same goal never re-read the host
    const again = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't2', nativeGoal: countingNativeGoal, now: NOW + 10 });
    expect(again.goalId).toBe(first.goalId);
    expect(reads).toBe(1);
    // the resume path: stop + resume reopens the gate without a re-read either
    expect((await stopGoal({ projectRoot: root, missionId: MID, sessionKey: 's1', checkpoint: 'b37-cp' })).ok).toBe(true);
    expect((await resumeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1' })).ok).toBe(true);
    const resumed = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't3', nativeGoal: countingNativeGoal, now: NOW + 20 });
    expect(resumed.goalId).toBe(first.goalId);
    expect(reads).toBe(1);
    // the next activation (after goal.close) is a new goal and re-reads the host once
    expect((await closeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1', reason: 'b37-298-cycle' })).ok).toBe(true);
    const next = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't4', nativeGoal: countingNativeGoal, now: NOW + 30 });
    expect(next.activated).toBe(true);
    expect(next.goalId).not.toBe(first.goalId);
    expect(reads).toBe(2);
    // the Claude stop path: recordStopContinuation reads the real transcript at the stop hook
    const stopDecision = await recordStopContinuation({ projectRoot: root, payload: { session_id: 's1', transcript_path: transcript }, merged: {} });
    expect(stopDecision).toMatchObject({ owner: 'host-native-goal', inputs: ['ukit-stop:release', 'native-goal:active'] });
    const contEvents = readMissionEvents(root).filter((e) => e.kind === 'goal.continuation');
    expect(contEvents).toHaveLength(1);
    expect(contEvents[0].data).toMatchObject({ owner: 'host-native-goal', native: { status: 'active', condition: 'ship the retry flag', observedAt: T_C } });
    // an owner-blocked stop records the gate as the continuation owner instead
    const blockedDecision = await recordStopContinuation({ projectRoot: root, payload: { session_id: 's1', transcript_path: transcript }, merged: { decision: 'block', policyOwner: 'verify-failed', terminalOutcome: 'stop' } });
    expect(blockedDecision).toMatchObject({ owner: 'ukit-stop-gate', inputs: ['ukit-stop:block(verify-failed)', 'native-goal:active'] });
    expect(readMissionEvents(root).filter((e) => e.kind === 'goal.continuation')).toHaveLength(2);
    // the codex/omp harness never pays for the transcript scan (their stop path records nothing)
    expect(await recordStopContinuation({ projectRoot: root, payload: { session_id: 's1', transcript_path: transcript, ukit_harness: 'codex' }, merged: {} })).toBeNull();
    // a session with no mission store at all records nothing either
    const bareRoot = tmp('b37-l2-298-bare-');
    expect(await recordStopContinuation({ projectRoot: bareRoot, payload: { session_id: 's1', transcript_path: transcript }, merged: {} })).toBeNull();
    expect(readMissionEvents(root).filter((e) => e.kind === 'goal.continuation')).toHaveLength(2);
  }, 30_000);

  it(rowTitle('V5-02:299', 'driven on the real dispatch chain over a planned mission: the dispatch records carry the actual candidate, host, and goal support inputs, and dispatchEnd records the terminal result — for both the verified-native claude mode and the omp continuation mode'), async () => {
    identity('V5-02:299');
    const root = tmp('b37-l2-299-');
    seedMission(root, ['s1', 's2']);
    expect((await setPlan({ projectRoot: root, missionId: MID, objective: 'b37 lane2 candidate capture', scope: 'native-goal' })).ok).toBe(true);
    expect((await setCandidate({ projectRoot: root, missionId: MID, id: 'cand-b37-1', version: '0.0.0-b37', ref: 'tests/trace/b37' })).ok).toBe(true);
    // verified native activation (claude): candidate + host + support inputs on the real records
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', description: 'candidate capture', nativeGoal: toNativeSupport({ host: 'claude', status: 'active', condition: 'ship the retry flag', observedAt: T_C, version: '2.1.332' }), now: NOW });
    expect(st.ok).toBe(true);
    // supported UKit continuation (omp): the same records capture the fallback inputs
    const stOmp = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's2', engine: 'omp', toolUseId: 't2', description: 'omp continuation', nativeGoal: toNativeSupport(ompNativeGoal()), now: NOW + 10 });
    expect(stOmp.ok).toBe(true);
    const events = readMissionEvents(root);
    const dispatches = events.filter((e) => e.kind === 'dispatch');
    expect(dispatches[0].data).toMatchObject({ candidate: 'cand-b37-1', host: 'claude', toolUseId: 't1' });
    expect(dispatches[1].data).toMatchObject({ candidate: 'cand-b37-1', host: 'omp', toolUseId: 't2' });
    const supports = events.filter((e) => e.kind === 'goal.activate').map((e) => e.data.support);
    expect(supports[0]).toMatchObject({ host: 'claude', mode: 'native', nativeVersion: '2.1.332', nativeState: { status: 'active', condition: 'ship the retry flag' } });
    expect(supports[1]).toMatchObject({ host: 'omp', mode: 'ukit-continuation', fallbackReason: 'native-unavailable', operation: 'dispatchStart', probe: 'none', continuationOwner: 'ukit-executor' });
    // the terminal results of both exercised modes are captured on the real dispatch.end records
    expect((await dispatchEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', status: 'completed', resultText: 'b37 capture done' })).ok).toBe(true);
    expect((await dispatchEnd({ projectRoot: root, missionId: MID, sessionKey: 's2', toolUseId: 't2', status: 'failed', resultText: 'omp host ended the turn' })).ok).toBe(true);
    const ends = readMissionEvents(root).filter((e) => e.kind === 'dispatch.end');
    expect(ends).toHaveLength(2);
    expect(ends[0].data).toMatchObject({ toolUseId: 't1', status: 'completed', goalId: st.goalId });
    expect(ends[1].data).toMatchObject({ toolUseId: 't2', status: 'failed', goalId: stOmp.goalId });
  }, 30_000);

  it(rowTitle('V5-02:300', 'driven on the actual accepted master revision: all 14 V5-02 lane rows sha-verify against the live ledger, the adapter binds each host to its compatible source scope (transcript / app-server / none) with adapterVersion 1, and the goal layer binds adapterVersion 2 to the same scopes'), async () => {
    identity('V5-02:300');
    const v5Items = ['V5-02:081', 'V5-02:288', 'V5-02:289', 'V5-02:290', 'V5-02:291', 'V5-02:292', 'V5-02:293', 'V5-02:294', 'V5-02:295', 'V5-02:296', 'V5-02:297', 'V5-02:298', 'V5-02:299', 'V5-02:300'];
    // the actual accepted master revision, per row: sentence sha16 === ledger textSha (+ gap tie)
    const rows = v5Items.map((itemId) => expectRowIdentity(itemId));
    expect(rows.every((r) => typeof r.textSha === 'string' && r.textSha.length === 16), 'every row binds its master sentence by a 16-hex revision').toBe(true);
    const ledger = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'docs', 'release', 'v5-trace', 'V5-02.json'), 'utf8'));
    expect(ledger.sources[0].ref, 'the ledger names the accepted master source range it was reconciled from').toBe('UKit-v5-ALL-PROMPTS.txt#L530-1029');
    expect(ledger.sources[0].requirements).toBe(500);
    // compatible source scope per host: the adapter's own binding, verified from real reads
    const dir = tmp('b37-l2-300-');
    const claudeRead = readClaudeNativeGoal(activeClaudeFixture(dir));
    expect(claudeRead.source).toBe('transcript');
    expect(NATIVE_HOSTS.claude.observe, 'claude binds to the transcript source scope').toBe('transcript:goal_status');
    const codexRead = await readCodexNativeGoal({ threadId: 'th-b37-300', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ goal: { status: 'active', objective: 'ship it', threadId: 'th-b37-300' } }) });
    expect(codexRead.source).toBe('app-server');
    expect(NATIVE_HOSTS.codex.observe, 'codex binds to the app-server source scope').toBe('app-server:thread/goal/get');
    expect(ompNativeGoal().source).toBe('none');
    expect(NATIVE_HOSTS.omp.observe, 'omp has no artifact scope to bind').toBeNull();
    expect([claudeRead, codexRead, ompNativeGoal()].map((r) => r.adapterVersion), 'all three readers carry the same adapter revision').toEqual([1, 1, 1]);
    expect([claudeRead, codexRead, ompNativeGoal()].map((r) => r.host)).toEqual(['claude', 'codex', 'omp']);
    // the artifact scope of the goal layer over the same reads: adapterVersion 2 everywhere
    expect(goalSupport('claude', toNativeSupport(claudeRead)).adapterVersion).toBe(2);
    expect(goalSupport('codex', toNativeSupport(codexRead)).adapterVersion).toBe(2);
    expect(goalSupport('omp', toNativeSupport(ompNativeGoal())).adapterVersion).toBe(2);
    expect(goalSupport('claude', toNativeSupport(claudeRead)).operation).toBe('transcript:goal_status');
    expect(goalSupport('codex', toNativeSupport(codexRead)).operation).toBe('app-server:thread/goal/get');
    expect(goalSupport('omp', toNativeSupport(ompNativeGoal())).probe).toBe('none');
  }, 30_000);
});
