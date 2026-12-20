// @test-size large — honest resource profile: 9 cases over the real entry points (the a/3
// part of the lane-2 file split — see lane2-adapter-b/c.test.js for the rest of the lane).
// The V5-02 native-Goal rows are in-process over fixture transcripts and an injected fake
// app-server (no host binaries, no sleeps — the adapter's own bounded 200 ms wait is the only
// timed failure path). Row V5-02:290 alone pays for child processes (npm pack →
// `npm i -g` → real `ukit install` → the installed adapter child + the probe child, memoized
// once per worker). No process.env mutation, no real-user paths, no unseeded randomness —
// every child gets an explicit env object.
//
// Batch 37 lane 2 (pool-plan §"Lane 2 — Native Goal adapter clauses + index/safe-patch
// (V5-02+V5-18)", part a/3): one literal it() per ledger row, every title byte-contains
// `[V5-WS:NNN]` and the exact master sentence; the identity bar (sha16(sentence) === ledger
// textSha, flip-safe gap tie) is asserted in-test via expectRowIdentity. This part carries the
// entry-point sanity it, row V5-02:081 and rows V5-02:288-294; rows 295-300 live in
// lane2-adapter-b.test.js and the V5-18 rows in lane2-adapter-c.test.js. The stale batch-23
// "no native adapter" gap text on rows 288-300 is superseded by the shipped adapter
// (template_project/.claude/ukit/runtime/mission/native-goal.mjs) — the rows drive it for real.
import { afterEach, afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  NATIVE_GOAL_ADAPTER_VERSION, NATIVE_GOAL_MAX_CONDITION, NATIVE_HOSTS,
  readClaudeNativeGoal, readCodexNativeGoal, ompNativeGoal, toNativeSupport,
  decideContinuationOwner, buildGoalCondition,
} from '../../../template_project/.claude/ukit/runtime/mission/native-goal.mjs';
import {
  GOAL_ADAPTER_VERSION, GOAL_LIFECYCLE_LIMITS, NATIVE_GOAL_LIMITS, goalSupport,
  dispatchStart, dispatchEnd, closeGoal, goalStatus,
} from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import {
  MID, SENTENCES, ensureInstalled, disposeInstalled, expectEntryPoints, expectRowIdentity,
  goalAttachmentRecord, goalLocalCommandRecord, installedAdapterPath, idOf, makeCodexSpawnImpl,
  makeConsumerProject, makeTmpTracker, nonGoalRecord, readMissionEvents, rowTitle, runNodeChild,
  runProbeChild, seedMission, writeClaudeTranscript,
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

describe('b37 lane 2 (a/3) — native Goal adapter clauses (V5-02)', () => {
  it('entry points: every real entry point the lane drives exists, and the adapter/goal version pins hold', () => {
    expect(expectEntryPoints(), 'every named real entry point (adapter/goal/plan/journal/probe/index/safe-patch/prebuilds/loader/ledgers) is present').toBe(true);
    expect(NATIVE_GOAL_ADAPTER_VERSION, 'the shipped native Goal adapter is the real drive target (v1)').toBe(1);
    expect(GOAL_ADAPTER_VERSION, 'the goal.mjs adapter layer is v2 over the v1 reader').toBe(2);
    expect(NATIVE_GOAL_MAX_CONDITION, 'the host condition bound is a real limit').toBe(4000);
    expect(Object.keys(NATIVE_HOSTS).sort(), 'the adapter covers exactly the three exercised hosts').toEqual(['claude', 'codex', 'omp']);
  });

  it(rowTitle('V5-02:081', 'driven on the real adapter: Claude transcript + Codex app-server fixtures and the omp refusal each read to an honest host state, toNativeSupport carries the operation per host, and goalSupport records the current vs expected effect (native mode with its limits, fallback with its reason)'), async () => {
    identity('V5-02:081');
    const dir = tmp('b37-l2-081-');
    const transcript = activeClaudeFixture(dir);
    // Claude: the installed host adapter reads the transcript record shapes the real host writes
    const claude = readClaudeNativeGoal(transcript);
    expect(claude).toMatchObject({ host: 'claude', source: 'transcript', adapterVersion: 1, status: 'active', condition: 'ship the retry flag', met: false, observedAt: T_C, version: '2.1.332', entrypoint: 'cli' });
    // Codex: the installed host adapter reads the goal from the app-server JSON-RPC surface
    const codex = await readCodexNativeGoal({ threadId: 'th-b37-081', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ goal: { status: 'active', objective: 'ship the retry flag', threadId: 'th-b37-081' } }) });
    expect(codex).toMatchObject({ host: 'codex', source: 'app-server', adapterVersion: 1, status: 'active', condition: 'ship the retry flag', nativeStatus: 'active', version: '0.172.0' });
    // omp: the installed host leaves no readable state — recorded as unobservable, never guessed
    const omp = ompNativeGoal();
    expect(omp).toEqual({ host: 'omp', source: 'none', adapterVersion: 1, status: 'unobservable', reason: 'omp-goal-interactive-only-no-readable-state' });
    // the expected effect per host: the support shape each host can offer
    const sClaude = toNativeSupport(claude);
    expect(sClaude).toMatchObject({ available: true, verified: true, operation: 'transcript:goal_status', version: '2.1.332' });
    expect(sClaude.state).toMatchObject({ status: 'active', condition: 'ship the retry flag', observedAt: T_C });
    const sCodex = toNativeSupport(codex);
    expect(sCodex).toMatchObject({ available: true, verified: true, operation: 'app-server:thread/goal/get', version: '0.172.0' });
    const sOmp = toNativeSupport(omp);
    expect(sOmp.available, 'omp offers no observable operation').toBe(false);
    expect(sOmp.verified, 'omp state was never read from the host').toBe(false);
    // the goal layer records the effect: native mode with the policy limits, fallback with its reason
    const nativeSupport = goalSupport('claude', sClaude);
    expect(nativeSupport).toMatchObject({ host: 'claude', adapterVersion: 2, mode: 'native', operation: 'transcript:goal_status', nativeVersion: '2.1.332', continuationOwner: 'host-native-goal' });
    expect(nativeSupport.fallbackReason, 'a verified active host goal needs no fallback reason').toBeUndefined();
    expect(nativeSupport.limits, 'native mode still holds the policy limits').toEqual(NATIVE_GOAL_LIMITS);
    const ompSupport = goalSupport('omp', sOmp);
    expect(ompSupport).toMatchObject({ host: 'omp', adapterVersion: 2, mode: 'ukit-continuation', fallbackReason: 'native-unavailable', operation: 'dispatchStart', probe: 'none', continuationOwner: 'ukit-executor' });
  }, 30_000);

  it(rowTitle('V5-02:288', 'driven on the real adapter: every failure mode is captured as its actual status + reason — missing/no transcript, codex spawn throw/error/exit/timeout/thread-not-found/unsupported-method, omp unobservable — and each maps to its goalSupport fallback reason, never to a pass'), async () => {
    identity('V5-02:288');
    const dir = tmp('b37-l2-288-');
    // claude: the actual error statuses for missing observations
    const noPath = readClaudeNativeGoal(undefined);
    expect(noPath).toMatchObject({ host: 'claude', status: 'unknown', reason: 'no-transcript-path' });
    const missing = readClaudeNativeGoal(path.join(dir, 'nope.jsonl'));
    expect(missing).toMatchObject({ host: 'claude', status: 'unknown', reason: 'transcript-missing' });
    // codex: wait, error, and recovery statuses, each the adapter's actual captured reason
    const spawnThrow = await readCodexNativeGoal({ threadId: 'th-b37-288', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ mode: 'throw' }) });
    expect(spawnThrow).toMatchObject({ host: 'codex', status: 'unavailable', reason: 'codex-not-runnable' });
    const spawnError = await readCodexNativeGoal({ threadId: 'th-b37-288', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ mode: 'error' }) });
    expect(spawnError).toMatchObject({ status: 'unavailable', reason: 'codex-not-runnable' });
    const exited = await readCodexNativeGoal({ threadId: 'th-b37-288', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ mode: 'exit' }) });
    expect(exited).toMatchObject({ status: 'unknown', reason: 'app-server-exited' });
    const timedOut = await readCodexNativeGoal({ threadId: 'th-b37-288', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ mode: 'silent' }) });
    expect(timedOut).toMatchObject({ status: 'unknown', reason: 'app-server-timeout' });
    const threadNotFound = await readCodexNativeGoal({ threadId: 'th-b37-288', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ error: { message: 'thread not found: th-b37-288' } }) });
    expect(threadNotFound).toMatchObject({ status: 'unknown', reason: 'thread-not-found' });
    const unsupported = await readCodexNativeGoal({ threadId: 'th-b37-288', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ error: { message: 'unknown variant `thread/goal/get`' } }) });
    expect(unsupported).toMatchObject({ status: 'unavailable', reason: 'goal-api-unsupported' });
    // omp: the actual status is that the state is not observable at all
    expect(ompNativeGoal()).toMatchObject({ status: 'unobservable', reason: 'omp-goal-interactive-only-no-readable-state' });
    // every captured status maps to its honest goalSupport fallback (never a native pass)
    const unavailable = goalSupport('codex', toNativeSupport(spawnThrow));
    expect(unavailable).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-unavailable', continuationOwner: 'ukit-executor' });
    const unknownState = goalSupport('claude', toNativeSupport(missing));
    expect(unknownState).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-state-unknown' });
    expect(unknownState.nativeState, 'the captured prerequisite stays attached to the support').toMatchObject({ status: 'unknown', reason: 'transcript-missing' });
    const decideNone = decideContinuationOwner({ native: { status: 'unknown' } });
    expect(decideNone.owner, 'an unobserved native state starts nothing').toBe('none');
  }, 30_000);

  it(rowTitle('V5-02:289', 'driven on the real adapter: after the corrective change (the transcript gains a cleared record, then a corrected set; the codex server replies cleared) a re-read returns the new observedAt and state — the invalidated earlier result is not reused'), async () => {
    identity('V5-02:289');
    const dir = tmp('b37-l2-289-');
    const transcript = activeClaudeFixture(dir);
    const first = readClaudeNativeGoal(transcript);
    expect(first).toMatchObject({ status: 'active', condition: 'ship the retry flag', observedAt: T_C });
    // the corrective change: the owner clears the goal, then re-sets the corrected condition
    writeClaudeTranscript(transcript, [
      nonGoalRecord({ ts: T_A, text: 'plain turn with no goal record' }),
      goalLocalCommandRecord({ ts: T_B, stdout: 'Goal set: ship the retry flag', args: 'ship the retry flag' }),
      goalAttachmentRecord({ ts: T_C, condition: 'ship the retry flag' }),
      goalAttachmentRecord({ ts: T_D, met: true, sentinel: true, condition: '' }),
      goalLocalCommandRecord({ ts: '2026-12-20T10:00:05.000Z', stdout: 'Goal set: ship the retry flag with backoff', args: 'ship the retry flag with backoff' }),
    ]);
    const rechecked = readClaudeNativeGoal(transcript);
    expect(rechecked.status, 'the recheck follows the corrective change (active again, new condition)').toBe('active');
    expect(rechecked.condition).toBe('ship the retry flag with backoff');
    expect(rechecked.observedAt, 'the recheck carries the NEW observation time, not the invalidated one').toBe('2026-12-20T10:00:05.000Z');
    expect(rechecked.observedAt).not.toBe(first.observedAt);
    // the intermediate cleared state was honestly readable too (a corrective step, not a pass)
    const midTranscript = path.join(dir, 'mid.jsonl');
    writeClaudeTranscript(midTranscript, [
      goalAttachmentRecord({ ts: T_C, condition: 'ship the retry flag' }),
      goalAttachmentRecord({ ts: T_D, met: true, sentinel: true, condition: '' }),
    ]);
    const cleared = readClaudeNativeGoal(midTranscript);
    expect(cleared).toMatchObject({ status: 'cleared', observedAt: T_D });
    expect(goalSupport('claude', toNativeSupport(cleared))).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-goal-not-set' });
    // codex: the corrective change is the server's new reply — the re-read is a real second read
    const before = await readCodexNativeGoal({ threadId: 'th-b37-289', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ goal: { status: 'active', objective: 'ship the retry flag', threadId: 'th-b37-289' } }) });
    expect(before).toMatchObject({ status: 'active', condition: 'ship the retry flag' });
    const after = await readCodexNativeGoal({ threadId: 'th-b37-289', timeoutMs: 200, spawnImpl: makeCodexSpawnImpl({ goal: { status: 'complete', objective: 'ship the retry flag with backoff', threadId: 'th-b37-289' } }) });
    expect(after).toMatchObject({ status: 'met', condition: 'ship the retry flag with backoff', nativeStatus: 'complete', met: true });
    expect(after.status).not.toBe(before.status);
    expect(after.nativeStatus, 'the codex recheck carries the NEW native status, not the invalidated one').toBe('complete');
  }, 30_000);

  it(rowTitle('V5-02:290', 'driven on the ordinary installed path: npm pack → isolated npm i -g → real ukit install into a consumer project, the installed adapter copy reads the fixture transcripts with byte-parity to the repo adapter, and the real probe harness records the same adapter behavior'), async () => {
    identity('V5-02:290');
    const dir = tmp('b37-l2-290-');
    const t1 = activeClaudeFixture(dir);
    const t2 = writeClaudeTranscript(path.join(dir, 'session-met.jsonl'), [
      goalAttachmentRecord({ ts: '2026-12-20T10:05:00.000Z', met: true, condition: 'ship the retry flag' }),
    ]);
    // the ordinary installed path: pack the real package, global-install it in an isolated
    // prefix+HOME, run the real `ukit install` into a disposable consumer project
    const ctx = await ensureInstalled();
    const consumer = makeConsumerProject(ctx, 'b37-l2-consumer');
    const installedAdapter = installedAdapterPath(consumer.root);
    expect(fs.existsSync(installedAdapter), 'the installed consumer ships the native Goal adapter at its ordinary path').toBe(true);
    expect(JSON.parse(fs.readFileSync(ctx.installedPackageJson, 'utf8')).version, 'the installed package is the packed current version').toBe(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', 'package.json'), 'utf8')).version);
    // the INSTALLED adapter (not the repo copy) reads the fixtures, through a real node child
    const driver = `(async () => {
      const ng = await import(${JSON.stringify(pathToFileURL(installedAdapter).href)});
      const paths = ${JSON.stringify([t1, t2])};
      const read = (p) => { const r = ng.readClaudeNativeGoal(p, { maxBytes: 1 << 30 }); return { status: r.status, condition: r.condition ?? null, observedAt: r.observedAt ?? null, host: r.host, source: r.source, adapterVersion: r.adapterVersion, version: r.version ?? null }; };
      process.stdout.write(JSON.stringify({ adapterVersion: ng.NATIVE_GOAL_ADAPTER_VERSION, maxCondition: ng.NATIVE_GOAL_MAX_CONDITION, hosts: Object.keys(ng.NATIVE_HOSTS), reads: paths.map(read), omp: ng.ompNativeGoal(), support: ng.toNativeSupport(read(paths[0])) }));
    })().catch((e) => { console.error(String(e && e.stack || e)); process.exit(1); });`;
    const installedOut = runNodeChild(driver, { cwd: consumer.root });
    // byte-parity: the installed adapter answers exactly what the repo adapter answers
    expect(installedOut.adapterVersion).toBe(NATIVE_GOAL_ADAPTER_VERSION);
    expect(installedOut.hosts).toEqual(Object.keys(NATIVE_HOSTS));
    [t1, t2].map((p, i) => {
      const repo = readClaudeNativeGoal(p, { maxBytes: 1 << 30 });
      expect(installedOut.reads[i]).toEqual({ status: repo.status, condition: repo.condition ?? null, observedAt: repo.observedAt ?? null, host: repo.host, source: repo.source, adapterVersion: repo.adapterVersion, version: repo.version ?? null });
      expect(installedOut.reads[i].status, 'the installed adapter reads the live lifecycle (active then met)').toBe(i === 0 ? 'active' : 'met');
      return true;
    });
    expect(installedOut.omp).toEqual(ompNativeGoal());
    expect(installedOut.support).toMatchObject({ available: true, verified: true, operation: 'transcript:goal_status' });
    // the real probe harness (repo tree — scripts/bench/** is not in the npm package) records
    // the same adapter behavior over the same fixtures, host-independently
    const probe = runProbeChild({ transcripts: [t1, t2] });
    expect(probe.probe).toBe('v5-02-native-goal');
    expect(probe.adapterVersion).toBe(NATIVE_GOAL_ADAPTER_VERSION);
    expect(probe.claude.maxCondition).toBe(NATIVE_GOAL_MAX_CONDITION);
    expect(probe.claude.transcripts.map((t) => t.transcript)).toEqual(['session-active.jsonl', 'session-met.jsonl']);
    expect(probe.claude.transcripts.map((t) => t.adapterDefault.status)).toEqual(['active', 'met']);
    expect(probe.claude.transcripts[0].adapterFullScan.status).toBe('active');
    expect(Object.keys(probe.claude.transcripts[0].records)).toEqual(expect.arrayContaining(['local_command:goal <condition>', 'goal_status:not-met']));
    expect(probe.claude.transcripts[0].lifecycle[0]).toBe('local_command:goal <condition>');
    expect(probe.claude.transcripts[0].host).toEqual({ entrypoint: 'cli', version: '2.1.332' });
    expect(probe.codex, 'the PATH-stubbed probe reports the codex host honestly uninstalled').toMatchObject({ host: 'codex', installed: false });
    expect(probe.omp).toMatchObject({ host: 'omp', installed: false });
  }, 900_000);

  it(rowTitle('V5-02:291', 'driven on the real dispatch chain: the same fixture state with a changed material input (host version 2.1.332 → 2.1.999) is reevaluated at the next activation, and each exercised mode (claude native, codex unknown-state, omp unavailable) records its own support'), async () => {
    identity('V5-02:291');
    const root = tmp('b37-l2-291-');
    seedMission(root, ['s1', 's2', 's3']);
    // mode 1: verified native activation records the host version it was verified against
    const stateOld = { host: 'claude', status: 'active', condition: 'ship the retry flag', observedAt: T_C, version: '2.1.332' };
    const first = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', nativeGoal: toNativeSupport(stateOld), now: NOW });
    expect(first).toMatchObject({ ok: true, activated: true });
    // the material input changes (host upgrade) before final integration: close and re-activate
    expect((await closeGoal({ projectRoot: root, missionId: MID, sessionKey: 's1', reason: 'host-upgrade' })).ok).toBe(true);
    const stateNew = { ...stateOld, version: '2.1.999', observedAt: T_D };
    const second = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't2', nativeGoal: toNativeSupport(stateNew), now: NOW + 10 });
    expect(second.ok).toBe(true);
    expect(second.activated, 'the changed input reevaluates at a NEW activation, not the old one').toBe(true);
    expect(second.goalId).not.toBe(first.goalId);
    // mode 2: codex with a state the adapter could not verify — its own fallback reason
    const codexSupport = goalSupport('codex', toNativeSupport({ host: 'codex', status: 'unknown', reason: 'thread-not-found' }));
    expect(codexSupport).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-state-unknown', continuationOwner: 'ukit-executor' });
    expect(codexSupport.limits).toEqual([GOAL_LIFECYCLE_LIMITS[0], 'native-goal-state-unknown', GOAL_LIFECYCLE_LIMITS[2]]);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's2', engine: 'codex', toolUseId: 't3', nativeGoal: toNativeSupport({ host: 'codex', status: 'unknown', reason: 'thread-not-found' }), now: NOW + 20 });
    // mode 3: omp stays unobservable — unavailable is its own exercised mode
    const ompSupport = goalSupport('omp', toNativeSupport(ompNativeGoal()));
    expect(ompSupport).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-unavailable' });
    expect(ompSupport.limits).toEqual([GOAL_LIFECYCLE_LIMITS[0], 'native-goal-api-unavailable', GOAL_LIFECYCLE_LIMITS[2]]);
    await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's3', engine: 'omp', toolUseId: 't4', nativeGoal: toNativeSupport(ompNativeGoal()), now: NOW + 30 });
    // every exercised mode's recorded support, re-read from the real goal.activate events
    const supports = readMissionEvents(root).filter((e) => e.kind === 'goal.activate').map((e) => e.data.support);
    expect(supports).toHaveLength(4);
    expect(supports[0]).toMatchObject({ host: 'claude', mode: 'native', nativeVersion: '2.1.332' });
    expect(supports[1], 'the reevaluated activation records the CHANGED host version, not the stale one').toMatchObject({ host: 'claude', mode: 'native', nativeVersion: '2.1.999' });
    expect(supports[1].nativeState.observedAt).toBe(T_D);
    expect(supports[2]).toMatchObject({ host: 'codex', mode: 'ukit-continuation', fallbackReason: 'native-state-unknown' });
    expect(supports[3]).toMatchObject({ host: 'omp', mode: 'ukit-continuation', fallbackReason: 'native-unavailable', probe: 'none' });
    expect(supports.map((s) => s.mode)).toEqual(['native', 'native', 'ukit-continuation', 'ukit-continuation']);
  }, 30_000);

  it(rowTitle('V5-02:292', 'driven on the real goal layer: a claimed native effect (bounded-scan unknown, unavailable host) stays an open ukit-continuation until an authoritative read exists — the recorded goal.activate support never claims native mode, and nothing continues the turn on the unobserved claim'), async () => {
    identity('V5-02:292');
    const root = tmp('b37-l2-292-');
    seedMission(root, ['s1']);
    // the claim: "a native goal was set" — but the adapter's bounded scan did not observe it
    // (the record sits BEFORE the 4 KiB tail window, so the scan genuinely cannot see it)
    const claimedTranscript = path.join(root, 'session-beyond-bound.jsonl');
    fs.writeFileSync(claimedTranscript, `${JSON.stringify(goalLocalCommandRecord({ ts: T_B, stdout: 'Goal set: ship the retry flag', args: 'ship the retry flag' }))}\n${Array.from({ length: 8 }, (_, i) => JSON.stringify(nonGoalRecord({ ts: T_A, text: `noise ${i} ${'x'.repeat(900)}` }))).join('\n')}\n`);
    expect(fs.statSync(claimedTranscript).size).toBeGreaterThan(4096);
    const boundedUnknown = readClaudeNativeGoal(claimedTranscript, { maxBytes: 4096 });
    expect(boundedUnknown).toMatchObject({ status: 'unknown', reason: 'no-goal-record-in-scanned-tail' });
    const claimedSupport = toNativeSupport(boundedUnknown);
    expect(claimedSupport.verified, 'a claimed effect is not a verified one').toBe(false);
    const support = goalSupport('claude', claimedSupport);
    expect(support).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-state-unknown', continuationOwner: 'ukit-executor' });
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', nativeGoal: claimedSupport, now: NOW });
    expect(st).toMatchObject({ ok: true, activated: true });
    // the authoritative result is also never claimed for a host that cannot be observed
    const unavailableSupport = goalSupport('claude', toNativeSupport({ host: 'claude', status: 'unavailable', reason: 'codex-not-runnable' }));
    expect(unavailableSupport).toMatchObject({ mode: 'ukit-continuation', fallbackReason: 'native-unavailable' });
    // the recorded goal.activate events carry only open (non-native) supports
    const supports = readMissionEvents(root).filter((e) => e.kind === 'goal.activate').map((e) => e.data.support);
    expect(supports.length).toBeGreaterThan(0);
    expect(supports.every((s) => s.mode === 'ukit-continuation'), 'no recorded support claims native mode for an unobserved claim').toBe(true);
    expect(supports[0].nativeState).toMatchObject({ status: 'unknown', reason: 'no-goal-record-in-scanned-tail' });
    // the continuation owner fold agrees: nothing starts on an unobserved claim
    expect(decideContinuationOwner({ native: { status: 'unknown' } })).toMatchObject({ owner: 'none', inputs: ['ukit-stop:release', 'native-goal:unknown'] });
    expect(decideContinuationOwner({ ukitBlocks: true, ukitPolicy: 'guard', native: { status: 'unknown' } }).owner).toBe('ukit-stop-gate');
  }, 30_000);

  it(rowTitle('V5-02:293', 'driven on the real adapter + journal: buildGoalCondition composes the user-facing condition from the recorded user prompt (authorized:false, owner sets it), the owner-set condition round-trips through a real transcript record to an active native state, and goalSupport accepts it'), async () => {
    identity('V5-02:293');
    const root = tmp('b37-l2-293-');
    seedMission(root, ['s1']);
    expect((await recordPrompt({ projectRoot: root, missionId: MID, sessionKey: 's1', origin: 'user', text: 'Add a retry flag to the deploy script.' })).ok).toBe(true);
    // the user-facing result: a compact authorized-only condition tied to the original task
    const cond = buildGoalCondition({ projectRoot: root, missionId: MID, sessionKey: 's1' });
    expect(cond.authorized, 'UKit only proposes the condition; the owner authorizes it').toBe(false);
    expect(cond.summarySource).toBe('original');
    expect(cond.maxLength).toBe(NATIVE_GOAL_MAX_CONDITION);
    expect(cond.length).toBeLessThanOrEqual(NATIVE_GOAL_MAX_CONDITION);
    expect(cond.condition.startsWith(`UKit mission ${MID} prompt `)).toBe(true);
    expect(cond.condition).toContain('Add a retry flag to the deploy script.');
    expect(cond.condition).toContain('`ukit mission close-check` reports closable');
    expect(cond.setBy).toContain('owner (/goal <condition>');
    // the normal workflow: the owner sets it with /goal; the adapter reads the exact condition back
    const transcript = writeClaudeTranscript(path.join(root, 'goal-set.jsonl'), [
      goalLocalCommandRecord({ ts: T_B, stdout: `Goal set: ${cond.condition}`, args: cond.condition }),
    ]);
    const readBack = readClaudeNativeGoal(transcript);
    expect(readBack.status).toBe('active');
    expect(readBack.condition, 'the round-trip preserves the owner-set condition (up to the adapter read bound)').toBe(cond.condition.slice(0, 600));
    // the read-back flows through the real goal layer as a verified native state
    const support = goalSupport('claude', toNativeSupport(readBack));
    expect(support).toMatchObject({ mode: 'native', operation: 'transcript:goal_status', continuationOwner: 'host-native-goal' });
    // the supported diagnostic for a workflow without a prompt: the condition says exactly what is missing
    const emptyRoot = tmp('b37-l2-293-empty-');
    seedMission(emptyRoot, ['s9']);
    const diag = buildGoalCondition({ projectRoot: emptyRoot, missionId: MID, sessionKey: 's9' });
    expect(diag.summarySource, 'without any recorded user prompt the summary source is honestly none').toBe('none');
    expect(diag.condition).toContain('no user prompt recorded');
    expect(diag.condition).toContain('`ukit mission close-check` reports closable');
  }, 30_000);

  it(rowTitle('V5-02:294', 'driven on the real dispatch chain over a seeded mission store: goal.activate records the native support with the intended policy (NATIVE_GOAL_LIMITS verbatim), the dispatch carries its host, and decideContinuationOwner owns the next action per policy'), async () => {
    identity('V5-02:294');
    const root = tmp('b37-l2-294-');
    seedMission(root, ['s1']);
    const transcript = activeClaudeFixture(root);
    // a supported runtime boundary: the real dispatchStart entry, with the intended fixture state
    // and the intended policy, through the nativeGoal seam the real host path uses
    const st = await dispatchStart({ projectRoot: root, missionId: MID, sessionKey: 's1', engine: 'claude', toolUseId: 't1', description: 'b37 fixture dispatch', subagentType: 'worker', nativeGoal: () => toNativeSupport(readClaudeNativeGoal(transcript)), now: NOW });
    expect(st).toMatchObject({ ok: true, activated: true });
    expect(st.goalId).toMatch(/^G-/);
    const events = readMissionEvents(root);
    const activate = events.find((e) => e.kind === 'goal.activate');
    expect(activate.data).toMatchObject({ goalId: st.goalId, sessionKey: 's1', engine: 'claude' });
    expect(activate.data.support).toMatchObject({ host: 'claude', adapterVersion: 2, mode: 'native', operation: 'transcript:goal_status', continuationOwner: 'host-native-goal' });
    expect(activate.data.support.limits, 'the intended policy rides on the recorded support').toEqual(NATIVE_GOAL_LIMITS);
    expect(NATIVE_GOAL_LIMITS, 'the policy is the real one: UKit never sets/clears, native met is not closure, state read at activation+stop').toEqual(['ukit-never-sets-or-clears-the-native-goal', 'native-met-is-not-ukit-closure', 'native-state-read-at-activation-and-claude-stop']);
    const disp = events.find((e) => e.kind === 'dispatch');
    expect(disp.data).toMatchObject({ goalId: st.goalId, toolUseId: 't1', host: 'claude', subagentType: 'worker' });
    expect(goalStatus(root, MID, 's1').goalId).toBe(st.goalId);
    // the owner decision along the same policy
    expect(decideContinuationOwner({ native: { status: 'active' } })).toMatchObject({ owner: 'host-native-goal', inputs: ['ukit-stop:release', 'native-goal:active'] });
    expect(decideContinuationOwner({ ukitBlocks: true, ukitPolicy: 'verify-failed', native: { status: 'active' } })).toMatchObject({ owner: 'ukit-stop-gate', inputs: ['ukit-stop:block(verify-failed)', 'native-goal:active'] });
    expect((await dispatchEnd({ projectRoot: root, missionId: MID, sessionKey: 's1', toolUseId: 't1', status: 'completed' })).ok).toBe(true);
    expect(readMissionEvents(root).find((e) => e.kind === 'dispatch.end').data).toMatchObject({ goalId: st.goalId, toolUseId: 't1', status: 'completed' });
  }, 30_000);
});
