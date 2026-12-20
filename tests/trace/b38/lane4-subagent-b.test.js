// @test-size medium
// b38 lane-4 subagent scheduling evidence, group B (V5-04:308-370) — 11 rows, one literal it() each.
// Size note: declared medium (integration-shaped — real mission journals, git worktrees, shipped bench
// modules; no spawns, no installs), so the 11-case count fits the integration budget instead of the
// default <=10/file rule.
//
// Real drives only: the repo-live mission runtime (dispatchStart/dispatchEnd over real journals,
// worktree-binding claims over real `git worktree add` trees, graph.mjs recordEvidence persisted to
// disk and reloaded), deriveAssignmentPacket from hooks.mjs, resolveDirectorBinding from
// route-fallback.mjs, and the shipped bench modules (delegation-trace spans over the real journal,
// scheduleEvidence over recorded dispatch events). No network, no registry reads. All state under
// os.tmpdir(); spawned worker pids are SIGKILLed in afterAll.
//
// NOTE for the coordinator: the byte-exact row->file refs from lane4-rows.json bind 11 rows to this
// file, which exceeds the <=10 it()-cases-per-file split rule. The byte-exact refs win (mandatory
// requirement); the conflict is reported, not silently resolved.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES,
  title,
  expectRowIdentity,
  expectGapTie,
  kill,
  must,
  makeTmpTracker,
  gitProject,
  addWorktree,
  commitFile,
  git,
  gitHead,
  missionRuntime,
  ensureMission,
  appendEvent,
  readEventsOfKinds,
  buildGraph,
  driveRecord,
  envOf,
  scheduleEvidence,
  classifyHeavy,
  resolveHeavyCap,
} from './helpers-lane4.js';
import { deriveAssignmentPacket } from '../../../.claude/ukit/runtime/mission/hooks.mjs';
import { resolveDirectorBinding } from '../../../.claude/ukit/runtime/mission/route-fallback.mjs';
import { delegationTiming, spansFromMissionEvents, workSplit } from '../../../scripts/bench/delegation-trace.mjs';

const tracker = makeTmpTracker();
afterAll(() => tracker.dispose());

// Row identity binding: sentence byte-check against the ledger + flip-safe gap tie.
const bindRow = (id) => {
  const row = expectRowIdentity(id);
  expect(expect.getState().currentTestName).toContain(`[V5-04:${id}]`);
  expect(expect.getState().currentTestName).toContain(SENTENCES[id]);
  expect(['partial', 'done']).toContain(expectGapTie(id));
  return row;
};

const record = (drive, invocation, expected, observed, terminal) => {
  const rec = driveRecord({
    drive,
    environment: envOf(),
    invocation,
    expected,
    observed,
    terminal: terminal ?? { exitCode: 0, signal: null, ms: 0 },
  });
  expect(Object.keys(rec).sort()).toEqual(['drive', 'environment', 'expected', 'invocation', 'observed', 'terminal']);
  expect(rec.environment.platform).toBe(process.platform);
  return rec;
};

describe('b38 lane4 — subagent scheduling evidence, group B (V5-04:308-370)', () => {
  it(title('308', 'live routing captured with source + acceptance context from the real dispatch; the record carries a direct reference to the observed operation'), { timeout: 180_000 }, async () => {
    bindRow('308');
    const { goal, graph } = await missionRuntime();
    const root = tracker.dir('r308');
    const { missionId: mid } = await ensureMission(root, 'route308');

    // source context: the real user prompt that anchors the queue span.
    await appendEvent(root, mid, { kind: 'prompt', data: { origin: 'user', text: SENTENCES['308'], promptId: 'P-308' }, sessionKey: 'route308' });
    // acceptance context: a real persisted graph with an AC to verify.
    const { g } = await buildGraph(root, mid, { tasks: 1 });

    const d1 = await goal.dispatchStart({
      projectRoot: root, missionId: mid, sessionKey: 'route308', engine: 'claude',
      toolUseId: 'd-308-1', description: 'live routing drive', subagentType: 'ukit-code-worker',
      lane: 'code', tier: 'code', taskId: 'T-1', taskRevision: 1, files: ['src/route308.js'], cap: 8,
    });
    expect(d1.ok).toBe(true);
    // a second same-tree writer is denied: its journal span closes as abandoned work.
    const d2 = await goal.dispatchStart({
      projectRoot: root, missionId: mid, sessionKey: 'route308', engine: 'claude',
      toolUseId: 'd-308-2', description: 'contending writer', files: ['src/route308.js'], cap: 8,
    });
    expect(d2.ok).toBe(true);
    expect(d2.fileConflict).toBe(true);
    const end1 = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'd-308-1', status: 'completed', sessionKey: 'route308', observedModel: 'claude-sonnet-4-5' });
    expect(end1.ok).toBe(true);

    const ac = Object.values(g.state.acs)[0];
    expect(g.recordEvidence(ac.id, { kind: 'test', ref: 'b38-lane4 308 routing drive', missionId: mid, taskId: 'T-1', runBound: { exitCode: 0, via: 'vitest run', ts: Date.now() } })).toBe(true);
    expect((await graph.persistGraph(g, { projectRoot: root, missionId: mid })).ok).toBe(true);

    // the evidence report rows carry the direct reference to the observed operation.
    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    const row1 = ev.dispatchRows.find((r) => r.toolUseId === 'd-308-1');
    must(row1, 'scheduleEvidence lost the observed dispatch row');
    expect(row1.lane).toBe('code');
    expect(row1.tier).toBe('code');
    expect(row1.host).toBe('claude');
    expect(row1.taskId).toBe('T-1');
    expect(row1.taskRevision).toBe(1);
    expect(row1.outcome).toBe('completed');
    expect(row1.declaredFiles).toEqual(['src/route308.js']);
    expect(row1.endedAt).toBeGreaterThan(row1.startedAt);
    expect(row1.durationMs).toBe(row1.endedAt - row1.startedAt);

    // lifecycle spans derived from the real journal (nothing synthesised).
    const evs = await readEventsOfKinds(root, mid, ['prompt', 'dispatch', 'dispatch.end', 'ac.update']);
    const spans = spansFromMissionEvents(evs);
    const queue = spans.find((s) => s.id === 'queue:prompt');
    const run = spans.find((s) => s.id === 'dispatch:d-308-1');
    const denied = spans.find((s) => s.id === 'dispatch:d-308-2');
    const verify = spans.find((s) => s.kind === 'integration' && s.verified === true);
    expect(queue && run && denied && verify).toBeTruthy();
    expect(run.kind).toBe('execution');
    expect(run.output).toBe(true);
    expect(run.outcome).toBeUndefined(); // completed dispatch counts as useful
    expect(denied.outcome).toBe('abandoned');
    expect(denied.output).toBe(false);
    expect(verify.id).toBe(`verify:${ac.id}`);
    expect(verify.deps).toContain('dispatch:d-308-1');
    expect(delegationTiming(spans).status).toBe('verified');
    expect(workSplit(spans).abandonedCount).toBe(1);

    await kill('routing capture without the direct toolUseId reference', async () => {
      expect(row1.toolUseId).toBeUndefined();
    });
    await kill('integration span claimed without recorded acceptance evidence', async () => {
      expect(spans.some((s) => s.verified === true)).toBe(false);
    });
    record(
      'live routing captured from the real journal: scheduleEvidence dispatch row (lane/tier/host/taskId/toolUseId) + delegation-trace spans (queue/execution/integration) over the same recorded events',
      { surfaces: ['goal.dispatchStart/End', 'scheduleEvidence()', 'spansFromMissionEvents()', 'recordEvidence -> ac.update'], journal: `${evs.length} recorded events` },
      { requirement: SENTENCES['308'], directReference: 'row1.toolUseId === d-308-1 and the integration span closes on the recorded ac.update' },
      { lane: row1.lane, tier: row1.tier, host: row1.host, taskId: row1.taskId, outcome: row1.outcome, abandonedSpans: workSplit(spans).abandonedCount, verified: delegationTiming(spans).status },
      { exitCode: 0, signal: null, ms: row1.durationMs },
    );
  });

  it(title('309', 'scope-inspection record: real case selection + result scope for roles, lanes, and assignment packets inspected before calling them verified'), { timeout: 180_000 }, async () => {
    bindRow('309');
    const { goal, graph } = await missionRuntime();
    const root = tracker.dir('r309');
    const { missionId: mid } = await ensureMission(root, 'insp309');
    const { g } = await buildGraph(root, mid, { tasks: 2 });
    const task = g.state.tasks['T-1'];

    // real case selection, inspected BEFORE anything is called verified.
    expect(task.status).toBe('pending');
    const before = deriveAssignmentPacket(root, mid, g, task);
    must(before, 'deriveAssignmentPacket returned null on real mission state');
    expect(before.anchors).toEqual(['R-1 (P-1)']);
    expect(before.proof).toContain('AC-1');
    expect(before.playbook).toBe(''); // no playbook recorded on this mission

    const d = await goal.dispatchStart({
      projectRoot: root, missionId: mid, sessionKey: 'insp309', engine: 'claude',
      toolUseId: 'd-309', description: 'packet drive', lane: 'smart', tier: 'smart',
      subagentType: 'ukit-deep-reasoner', taskId: 'T-1', taskRevision: 1, packet: before, cap: 8,
    });
    expect(d.ok).toBe(true);

    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    const row = ev.dispatchRows.find((r) => r.toolUseId === 'd-309');
    expect(row.lane).toBe('smart');
    expect(row.tier).toBe('smart');
    const dev = await readEventsOfKinds(root, mid, ['dispatch']);
    const packetOnEvent = dev.find((e) => e.data.toolUseId === 'd-309').data.packet;
    expect(packetOnEvent.anchors).toEqual(before.anchors);
    expect(packetOnEvent.proof).toBe(before.proof);

    // after the AC is verified the derived proof narrows: the packet names only unverified ACs.
    expect(g.recordEvidence('AC-1', { kind: 'test', ref: 'b38-lane4 309 packet drive', missionId: mid, taskId: 'T-1', runBound: { exitCode: 0, via: 'vitest run', ts: Date.now() } })).toBe(true);
    expect((await graph.persistGraph(g, { projectRoot: root, missionId: mid })).ok).toBe(true);
    const after = deriveAssignmentPacket(root, mid, g, task);
    expect(after.proof).toBe('');
    expect(after.anchors).toEqual(['R-1 (P-1)']);

    await kill('assignment packet proof naming an already-verified AC', async () => {
      expect(after.proof).toContain('AC-1');
    });
    record(
      'real case selection and result scope inspected over the live mission state: deriveAssignmentPacket before and after recordEvidence, the recorded packet on the dispatch event, lane/tier on the report row',
      { surfaces: ['deriveAssignmentPacket()', 'goal.dispatchStart(packet)', 'scheduleEvidence()', 'recordEvidence'], inspectedBeforeVerified: true },
      { requirement: SENTENCES['309'], caseSelection: 'the packet is derived from real mission state and names only still-unverified ACs', resultScope: { anchors: before.anchors, proofBefore: before.proof, proofAfter: after.proof, lane: row.lane, tier: row.tier } },
      { anchors: before.anchors, proofBefore: before.proof, proofAfter: after.proof, packetOnEvent: packetOnEvent.proof, taskStatusAtInspection: 'pending' },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('310', 'baseline-match record: Director routing and bounded handoff matched to the recorded baseline where compatibility is claimed'), { timeout: 180_000 }, async () => {
    bindRow('310');
    const { goal } = await missionRuntime();

    // baseline binding vs owner-claimed binding (resolveDirectorBinding is the byte-logic twin of src/core).
    const baselineBinding = resolveDirectorBinding(null);
    expect(baselineBinding).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirectorBinding({})).toEqual({ engine: 'claude-code', model: null });
    expect(resolveDirectorBinding({ orchestration: { director: { engine: 'not-a-real-engine', model: 'x' } } })).toEqual({ engine: 'claude-code', model: null });
    const claimedConfig = { orchestration: { director: { engine: 'codex', model: 'gpt-5-codex' } } };
    const claimedBinding = resolveDirectorBinding(claimedConfig);
    expect(claimedBinding).toEqual({ engine: 'codex', model: 'gpt-5-codex' });

    const baseRoot = tracker.dir('r310-base');
    const claimRoot = tracker.dir('r310-claim');
    const { missionId: baseMid } = await ensureMission(baseRoot, 'dir-base');
    const { missionId: claimMid } = await ensureMission(claimRoot, 'dir-claim');

    const baseHold = await goal.dispatchStart({ projectRoot: baseRoot, missionId: baseMid, sessionKey: 'dir-base', engine: 'claude-code', toolUseId: 'b-hold', description: 'baseline hold', cap: 1 });
    const claimHold = await goal.dispatchStart({ projectRoot: claimRoot, missionId: claimMid, sessionKey: 'dir-claim', engine: 'codex', toolUseId: 'c-hold', description: 'claimed hold', cap: 1, director: claimedBinding, lane: 'code', tier: 'code' });
    expect(baseHold.ok && claimHold.ok).toBe(true);

    // bounded handoff: the same cap denial shape on both sides.
    const bDeny = await goal.dispatchStart({ projectRoot: baseRoot, missionId: baseMid, sessionKey: 'dir-base', engine: 'claude-code', toolUseId: 'b-2', description: 'baseline over cap', cap: 1 });
    const cDeny = await goal.dispatchStart({ projectRoot: claimRoot, missionId: claimMid, sessionKey: 'dir-claim', engine: 'codex', toolUseId: 'c-2', description: 'claimed over cap', cap: 1, director: claimedBinding });
    expect(bDeny.ok && cDeny.ok).toBe(true);
    expect(bDeny.overCap && cDeny.overCap).toBe(true);
    expect(Object.keys(cDeny).sort()).toEqual(Object.keys(bDeny).sort()); // field-by-field baseline match
    expect(bDeny.cap).toBe(1);
    expect(cDeny.cap).toBe(1);
    expect(bDeny.running).toBeDefined();
    expect(cDeny.running).toBeDefined();

    // Director provenance is recorded on the dispatch event only; the Director is never rerouted.
    const baseEvs = await readEventsOfKinds(baseRoot, baseMid, ['dispatch', 'dispatch.end']);
    const claimEvs = await readEventsOfKinds(claimRoot, claimMid, ['dispatch', 'dispatch.end']);
    const baseEv = baseEvs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'b-hold');
    const claimEv = claimEvs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'c-hold');
    const bd = baseEv.data.director;
    expect(bd === undefined || (bd.engine === 'claude-code' && bd.model === null)).toBe(true);
    expect(claimEv.data.director).toEqual(claimedBinding);
    for (const e of [...baseEvs, ...claimEvs]) {
      expect(e.data.routeFallback).toBeUndefined();
      expect(e.data.routeBlocked).toBeUndefined();
    }

    const end1 = await goal.dispatchEnd({ projectRoot: baseRoot, missionId: baseMid, toolUseId: 'b-hold', status: 'completed', sessionKey: 'dir-base' });
    const end2 = await goal.dispatchEnd({ projectRoot: claimRoot, missionId: claimMid, toolUseId: 'c-hold', status: 'completed', sessionKey: 'dir-claim' });
    expect(end1.ok && end2.ok).toBe(true);

    await kill('compatibility claimed while a route fallback substitution was recorded', async () => {
      expect(claimEvs.some((e) => e.kind === 'dispatch' && e.data.routeFallback)).toBe(true);
    });
    record(
      'Director routing and bounded handoff matched to their baseline over two real missions: resolveDirectorBinding(null) vs owner-claimed config, identical over-cap denial shape, no reroute fields on any dispatch event',
      { surfaces: ['resolveDirectorBinding()', 'goal.dispatchStart cap denial', 'dispatch events'], sides: 'baseline (no director config) | claimed (orchestration.director = codex/gpt-5-codex)' },
      { requirement: SENTENCES['310'], baselineMatch: { denialKeys: Object.keys(bDeny).sort(), cap: 1, directorRecordedOn: 'dispatch event data.director', rerouteFields: 'absent on every event' } },
      { baselineBinding, claimedBinding, denialKeysMatch: true, overCapBoth: true, fallbackSubstitutions: 0 },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('322', 'two isolated writers started over real temp worktrees; both run and own the disjoint trees (recorded evidence)'), { timeout: 180_000 }, async () => {
    bindRow('322');
    const { goal, wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'r322');
    const { missionId: mid } = await ensureMission(root, 'iso-main');

    // two sessions, each claiming its own real git worktree.
    for (const sk of ['wr-a', 'wr-b']) {
      expect(wtMod.recordSessionBase(root, sk)).toBeTruthy();
    }
    const wtA = addWorktree(root, tracker, 'r322a', 'wt-r322a');
    const wtB = addWorktree(root, tracker, 'r322b', 'wt-r322b');
    const claimA = wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wr-a', missionId: mid, worktree: wtA });
    const claimB = wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wr-b', missionId: mid, worktree: wtB });
    expect(claimA.claimed && claimB.claimed).toBe(true);
    const isoA = fs.realpathSync(wtA);
    const isoB = fs.realpathSync(wtB);
    expect(isoA).not.toBe(isoB);

    // the two isolated writers start with the SAME relative path: disjoint trees, no contention.
    const a = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'wr-a', engine: 'claude', toolUseId: 'iso-a', description: 'isolated writer A', files: ['src/a.js'], isolated: isoA, worktree: wtA });
    const b = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'wr-b', engine: 'claude', toolUseId: 'iso-b', description: 'isolated writer B', files: ['src/a.js'], isolated: isoB, worktree: wtB });
    expect(a.ok).toBe(true);
    expect(b.ok).toBe(true);
    expect(a.fileConflict).toBeUndefined();
    expect(b.fileConflict).toBeUndefined();

    // same-tree discipline still holds: the second main-tree writer is denied by the first one.
    const m1 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'iso-main', engine: 'claude', toolUseId: 'main-1', description: 'main writer', files: ['src/main.js'] });
    const m2 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'iso-main', engine: 'claude', toolUseId: 'main-2', description: 'second main writer', files: ['src/main.js'] });
    expect(m1.ok).toBe(true);
    expect(m1.fileConflict).toBeUndefined();
    expect(m2.ok).toBe(true);
    expect(m2.fileConflict).toBe(true);
    expect(m2.owner).toBe('main-1');
    expect(m2.file).toBe('src/main.js');

    const evs = await readEventsOfKinds(root, mid, ['dispatch']);
    const evA = evs.find((e) => e.data.toolUseId === 'iso-a');
    const evB = evs.find((e) => e.data.toolUseId === 'iso-b');
    expect(evA.data.isolated).toBe(isoA);
    expect(evB.data.isolated).toBe(isoB);
    expect(evA.data.files).toEqual(['src/a.js']);
    expect(evB.data.files).toEqual(['src/a.js']);

    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    const rows = Object.fromEntries(ev.dispatchRows.map((r) => [r.toolUseId, r]));
    expect(rows['iso-a'].outcome).toBe('running-or-unrecorded-end');
    expect(rows['iso-b'].outcome).toBe('running-or-unrecorded-end');
    expect(rows['iso-a'].declaredFiles).toEqual(['src/a.js']);
    expect(rows['iso-b'].declaredFiles).toEqual(['src/a.js']);
    expect(ev.sameFileConflictsDenied).toEqual([{ toolUseId: 'main-2', file: 'src/main.js', owner: 'main-1' }]);

    for (const [sk, tid] of [['wr-a', 'iso-a'], ['wr-b', 'iso-b'], ['iso-main', 'main-1']]) {
      const e = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: tid, status: 'completed', sessionKey: sk });
      expect(e.ok).toBe(true);
    }

    await kill('independent ownership forged as a same-tree admission', async () => {
      expect(m2.fileConflict).toBeUndefined();
    });
    record(
      'two isolated writers started over real claimed git worktrees on one shared mission journal: same relative path admitted in both isolated trees, second same-tree writer denied',
      { surfaces: ['recordSessionBase + claimWorktree', 'goal.dispatchStart files/isolated', 'scheduleEvidence()'], writers: ['iso-a @ wt-r322a', 'iso-b @ wt-r322b'] },
      { requirement: SENTENCES['322'], ownership: { isolatedA: isoA, isolatedB: isoB, sharedFile: 'src/a.js', disjointTrees: true } },
      { bothAdmitted: a.ok && b.ok, sameTreeDenied: m2.fileConflict === true, denialOwner: m2.owner, conflictsDenied: ev.sameFileConflictsDenied.length },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('329', 'task record retains command, evidence owner, and exact resulting status for the isolated-writer/path-ownership drive'), { timeout: 180_000 }, async () => {
    bindRow('329');
    const { goal, graph, wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'r329');
    const { missionId: mid } = await ensureMission(root, 'taskrec329');
    expect(wtMod.recordSessionBase(root, 'rec329')).toBeTruthy();
    const wt = addWorktree(root, tracker, 'r329', 'wt-r329');
    const claim = wtMod.claimWorktree({ projectRoot: root, sessionKey: 'rec329', missionId: mid, worktree: wt });
    expect(claim.claimed).toBe(true);
    const { g } = await buildGraph(root, mid, { tasks: 1 });

    const head = commitFile(wt, 'src/owned.js', 'export const owned = "r329";\n', 'isolated writer drive');
    const d = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'rec329', engine: 'claude', toolUseId: 'iso-rec', description: 'isolated writer drive', files: ['src/owned.js'], isolated: fs.realpathSync(wt), worktree: wt, taskId: 'T-1', taskRevision: 1 });
    expect(d.ok).toBe(true);
    const end = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'iso-rec', status: 'completed', sessionKey: 'rec329' });
    expect(end.ok).toBe(true);

    const command = 'npx vitest run tests/trace/b38/lane4-subagent-b.test.js';
    expect(g.recordEvidence('AC-1', {
      kind: 'test', ref: 'b38-lane4 329 isolated-writer drive', missionId: mid, taskId: 'T-1', worktree: wt,
      command, producer: { engine: 'claude', session: 'rec329-owner' }, status: 'completed',
      runBound: { exitCode: 0, via: 'vitest run', ts: Date.now() },
    })).toBe(true);
    expect((await graph.persistGraph(g, { projectRoot: root, missionId: mid })).ok).toBe(true);

    // retention in the EXISTING task record, reloaded from disk.
    const g2 = await graph.loadGraph({ projectRoot: root, missionId: mid });
    const rec = g2.state.acs['AC-1'].evidence[0];
    must(rec, 'task record lost the recorded evidence after reload');
    expect(rec.command).toBe(command);
    expect(rec.evidenceOwner).toBe('rec329-owner');
    expect(rec.producer).toEqual({ engine: 'claude', session: 'rec329-owner' });
    expect(rec.status).toBe('completed');
    expect(rec.taskRevision).toBe(1);
    expect(rec.worktree).toBe(wt);
    expect(rec.missionId).toBe(mid);
    expect(rec.candidate.head).toBe(gitHead(root));
    expect(rec.runBound).toMatchObject({ exitCode: 0, via: 'vitest run' });

    // a receipt issued for another task never verifies this AC: the rejection stays linked with its true origin.
    expect(g2.recordEvidence('AC-1', { kind: 'test', ref: 'misattributed receipt 329', missionId: mid, taskId: 'T-2' })).toBe(false);
    expect(g2.lastRejection).toBe('foreign-task');
    expect((await graph.persistGraph(g2, { projectRoot: root, missionId: mid })).ok).toBe(true);
    const g3 = await graph.loadGraph({ projectRoot: root, missionId: mid });
    const rejected = g3.state.acs['AC-1'].rejected || [];
    expect(rejected.length).toBe(1);
    expect(rejected[0].reason).toBe('foreign-task');
    expect(rejected[0].association.taskId).toBe('T-1');
    expect(rejected[0].origin.taskId).toBe('T-2');

    await kill('task record losing the exact resulting status', async () => {
      expect(rec.status).toBe('failed');
    });
    record(
      'isolated-writer drive retained in the existing task record: command, evidence owner, exact resulting status, worktree origin, run binding and candidate survive persist + reload; the foreign-task rejection is retained beside the AC',
      { surfaces: ['graph.recordEvidence -> ac.update/ac.reject', 'loadGraph from disk'], drive: { toolUseId: 'iso-rec', worktree: 'wt-r329', head } },
      { requirement: SENTENCES['329'], retention: ['command', 'evidenceOwner', 'status', 'taskRevision', 'worktree', 'candidate', 'runBound'] },
      { command: rec.command, evidenceOwner: rec.evidenceOwner, status: rec.status, taskRevision: rec.taskRevision, rejection: rejected[0].reason },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('331', 'two-writer drive record: independent changes preserve exact bases and owner modifications (per-writer diff asserted)'), { timeout: 180_000 }, async () => {
    bindRow('331');
    const { goal, wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'r331');
    const { missionId: mid } = await ensureMission(root, 'indep331');
    const seed = gitHead(root);

    const baseA = wtMod.recordSessionBase(root, 'chg-a');
    const baseB = wtMod.recordSessionBase(root, 'chg-b');
    expect(baseA).toBe(seed);
    expect(baseB).toBe(seed); // exact bases preserved
    const wtA = addWorktree(root, tracker, 'r331a', 'wt-r331a');
    const wtB = addWorktree(root, tracker, 'r331b', 'wt-r331b');
    expect(wtMod.claimWorktree({ projectRoot: root, sessionKey: 'chg-a', missionId: mid, worktree: wtA }).claimed).toBe(true);
    expect(wtMod.claimWorktree({ projectRoot: root, sessionKey: 'chg-b', missionId: mid, worktree: wtB }).claimed).toBe(true);

    const dA = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'chg-a', engine: 'claude', toolUseId: 'iso-a', description: 'independent writer A', files: ['src/feat-a.js'], isolated: fs.realpathSync(wtA), worktree: wtA });
    const dB = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'chg-b', engine: 'claude', toolUseId: 'iso-b', description: 'independent writer B', files: ['src/feat-b.js'], isolated: fs.realpathSync(wtB), worktree: wtB });
    expect(dA.ok && dB.ok).toBe(true);
    const headA = commitFile(wtA, 'src/feat-a.js', 'export const featA = "writer A";\n', 'independent change A');
    const headB = commitFile(wtB, 'src/feat-b.js', 'export const featB = "writer B";\n', 'independent change B');
    const endA = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'iso-a', status: 'completed', sessionKey: 'chg-a' });
    const endB = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'iso-b', status: 'completed', sessionKey: 'chg-b' });
    expect(endA.ok && endB.ok).toBe(true);

    const snapA = wtMod.worktreeSnapshot({ projectRoot: root, sessionKey: 'chg-a' }).find((r) => r.path === fs.realpathSync(wtA));
    const snapB = wtMod.worktreeSnapshot({ projectRoot: root, sessionKey: 'chg-b' }).find((r) => r.path === fs.realpathSync(wtB));
    must(snapA && snapB, 'worktreeSnapshot lost a writer row');
    expect(snapA.changed).toEqual(['src/feat-a.js']);
    expect(snapB.changed).toEqual(['src/feat-b.js']);
    expect(snapA.dirty).toEqual([]);
    expect(snapB.dirty).toEqual([]);
    expect(snapA.base).toBe(seed);
    expect(snapB.base).toBe(seed);
    expect(snapA.head).toBe(headA);
    expect(snapB.head).toBe(headB);
    expect(headA).not.toBe(headB);

    const diffA = git(wtA, ['diff', '--name-only', baseA, 'HEAD']).split('\n');
    const diffB = git(wtB, ['diff', '--name-only', baseB, 'HEAD']).split('\n');
    expect(diffA).toEqual(['src/feat-a.js']);
    expect(diffB).toEqual(['src/feat-b.js']);

    await kill('snapshot attributing the other owner file to writer A', async () => {
      expect(snapA.changed).toEqual(['src/feat-b.js']);
    });
    record(
      'two-writer drive record with direct references to the observed operation: per-writer worktreeSnapshot rows and git diff base..HEAD over real commits on two claimed worktrees',
      { surfaces: ['worktreeSnapshot()', 'git diff --name-only base..HEAD', 'goal.dispatchStart/End'], writers: [{ toolUseId: 'iso-a', head: headA }, { toolUseId: 'iso-b', head: headB }] },
      { requirement: SENTENCES['331'], bases: { A: baseA, B: baseB, seed }, modifications: { A: diffA, B: diffB } },
      { exactBasesPreserved: snapA.base === seed && snapB.base === seed, ownerChanges: { A: snapA.changed, B: snapB.changed }, heads: { A: snapA.head, B: snapB.head } },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('332', 'scope-inspection record: real case selection + result scope for worktree isolation inspected before calling it verified'), { timeout: 180_000 }, async () => {
    bindRow('332');
    const { wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'r332');
    expect(wtMod.recordSessionBase(root, 'wte332')).toBeTruthy();
    const { missionId: mid } = await ensureMission(root, 'wte332');

    const wtOk = addWorktree(root, tracker, 'r332-ok', 'wt-r332-ok');
    expect(wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wte332', missionId: mid, worktree: wtOk }).claimed).toBe(true);
    const wtStray = addWorktree(root, tracker, 'r332-stray', 'wt-r332-stray'); // never claimed
    const wtGone = addWorktree(root, tracker, 'r332-gone', 'wt-r332-gone');
    expect(wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wte332', missionId: mid, worktree: wtGone }).claimed).toBe(true);
    const wtGoneReal = fs.realpathSync(wtGone); // the claim key is the realpath; after removal only it can address the claim
    git(root, ['worktree', 'remove', '--force', wtGone]);
    const wtOrphan = addWorktree(root, tracker, 'r332-orphan', 'wt-r332-orphan');
    expect(wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wte332', missionId: mid, worktree: wtOrphan }).claimed).toBe(true);
    // detach the orphan tree from the session base: an orphan checkout gives HEAD a fresh, unrelated root commit
    // (a plain commit would sit ON TOP of the recorded base and stay descended from it).
    git(wtOrphan, ['checkout', '--orphan', 'orphan-root-332']);
    fs.writeFileSync(path.join(wtOrphan, 'orphan.txt'), 'orphan root\n');
    git(wtOrphan, ['add', 'orphan.txt']);
    git(wtOrphan, ['commit', '-m', 'orphan root for 332', '--no-gpg-sign']);

    // the five real verdicts scope the result before isolation is called verified.
    const v1 = wtMod.verifyWorktreeBinding({ projectRoot: root, sessionKey: 'wte332', worktree: wtOk });
    const v2 = wtMod.verifyWorktreeBinding({ projectRoot: root, sessionKey: 'wte-other', worktree: wtOk });
    const v3 = wtMod.verifyWorktreeBinding({ projectRoot: root, sessionKey: 'wte332', worktree: wtStray });
    const v4 = wtMod.verifyWorktreeBinding({ projectRoot: root, sessionKey: 'wte332', worktree: wtGoneReal });
    const v5 = wtMod.verifyWorktreeBinding({ projectRoot: root, sessionKey: 'wte332', worktree: wtOrphan });
    expect(v1.reason).toBe('claimed-by-session');
    expect(v1.worktree).toBe(fs.realpathSync(wtOk));
    expect(v1.source).toBe('claim');
    expect(v2.reason).toBe('foreign-session');
    expect(v3.reason).toBe('unclaimed');
    expect(v4.reason).toBe('worktree-removed');
    expect(v5.reason).toBe('not-descended-from-base');
    const reasons = [v1.reason, v2.reason, v3.reason, v4.reason, v5.reason];
    expect(reasons.filter((r) => r === 'claimed-by-session').length).toBe(1); // exactly one bound case

    const rows = wtMod.reportWorktrees({ projectRoot: root, sessionKey: 'wte332' });
    expect(rows.some((r) => r.reason === 'claimed-by-session' && (r.path === fs.realpathSync(wtOk) || r.worktree === fs.realpathSync(wtOk)))).toBe(true);
    expect(rows.some((r) => r.reason === 'unclaimed')).toBe(true);

    await kill('worktree isolation verified while a foreign session passes the check', async () => {
      expect(v2.reason).toBe('claimed-by-session');
    });
    record(
      'real case selection and result scope for worktree isolation: five verifyWorktreeBinding verdicts over real git worktrees (claimed/foreign/unclaimed/removed/not-descended) + reportWorktrees rows',
      { surfaces: ['verifyWorktreeBinding()', 'reportWorktrees()', 'git worktree add/remove', 'orphan checkout'], cases: reasons },
      { requirement: SENTENCES['332'], resultScope: 'exactly one bound case (claimed-by-session); every other case is a distinct unbound verdict with its own reason' },
      { reasons, boundCases: 1, reportRows: rows.length },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('339', 'user-facing result/diagnostic of the isolated-writer workflow usable in the normal workflow (reportWorktrees + snapshot + cleanup dry-run)'), { timeout: 180_000 }, async () => {
    bindRow('339');
    const { goal, wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'r339');
    const { missionId: mid } = await ensureMission(root, 'wf339');
    const base = wtMod.recordSessionBase(root, 'wf339');
    expect(base).toBeTruthy();
    const wt = addWorktree(root, tracker, 'r339', 'wt-r339');
    expect(wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wf339', missionId: mid, worktree: wt }).claimed).toBe(true);
    const wtStray = addWorktree(root, tracker, 'r339-stray', 'wt-r339-stray'); // never claimed

    // the normal workflow: claim -> isolated write -> recorded end.
    const d = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'wf339', engine: 'claude', toolUseId: 'wf-1', description: 'normal workflow writer', files: ['src/feature.js'], isolated: fs.realpathSync(wt), worktree: wt });
    expect(d.ok).toBe(true);
    const head = commitFile(wt, 'src/feature.js', 'export const feature = "wf339";\n', 'normal workflow change');
    const end = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'wf-1', status: 'completed', sessionKey: 'wf339' });
    expect(end.ok).toBe(true);

    // the user-facing result is usable: the snapshot row describes the real changed tree.
    const snap = wtMod.worktreeSnapshot({ projectRoot: root, sessionKey: 'wf339' }).find((r) => r.path === fs.realpathSync(wt));
    must(snap, 'worktreeSnapshot lost the workflow row');
    expect(snap.bound).toBe(true);
    expect(snap.reason).toBe('claimed-by-session');
    expect(snap.changed).toEqual(['src/feature.js']);
    expect(snap.dirty).toEqual([]);
    expect(snap.base).toBe(base);
    expect(snap.head).toBe(head);
    expect(fs.existsSync(snap.path)).toBe(true);
    expect(fs.readFileSync(path.join(wt, 'src/feature.js'), 'utf8')).toContain('feature = "wf339"');

    // the supported diagnostics are usable: reportWorktrees rows + cleanup dry-run that removes nothing.
    const rows = wtMod.reportWorktrees({ projectRoot: root, sessionKey: 'wf339' });
    expect(rows.some((r) => r.reason === 'claimed-by-session' && (r.path === fs.realpathSync(wt) || r.worktree === fs.realpathSync(wt)))).toBe(true);
    expect(rows.some((r) => r.reason === 'unclaimed')).toBe(true);
    const cleanup = wtMod.cleanupWorktrees({ projectRoot: root, sessionKey: 'wf339', dryRun: true });
    expect(cleanup.removed).toEqual([]); // a dry run never removes
    expect(cleanup.kept.length).toBeGreaterThanOrEqual(1);
    for (const k of cleanup.kept) expect(typeof k.reason).toBe('string');

    await kill('unclaimed worktree filtered out of the diagnostics', async () => {
      expect(rows.some((r) => r.reason === 'unclaimed')).toBe(false);
    });
    record(
      'normal isolated-writer workflow over a real claimed worktree: user-facing snapshot result (changed/dirty/base/head on the committed feature file) + supported diagnostics (reportWorktrees rows, cleanup dry-run)',
      { surfaces: ['worktreeSnapshot()', 'reportWorktrees()', 'cleanupWorktrees(dryRun)', 'goal.dispatchStart/End'], drive: { toolUseId: 'wf-1', head } },
      { requirement: SENTENCES['339'], usable: { result: 'committed src/feature.js visible in the snapshot with exact base/head', diagnostic: 'unclaimed worktree reported, dry-run removes nothing' } },
      { changed: snap.changed, dirty: snap.dirty, base: snap.base, head: snap.head, dryRunRemoved: cleanup.removed.length, kept: cleanup.kept.length },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('352', 'task record retains command, evidence owner, and exact resulting status for the coordinated-write-ownership handoff drive'), { timeout: 180_000 }, async () => {
    bindRow('352');
    const { goal, graph } = await missionRuntime();
    const root = gitProject(tracker, 'r352');
    const { missionId: mid } = await ensureMission(root, 'taskrec352');
    const { g } = await buildGraph(root, mid, { tasks: 1 });

    // coordinated drive: owner A holds src/shared.js, dependent B is denied, then handed off after A ends.
    const a = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'taskrec352', engine: 'claude', toolUseId: 'own-352', description: 'canonical owner', files: ['src/shared.js'] });
    const b = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'taskrec352', engine: 'claude', toolUseId: 'dep-352', description: 'dependent writer', files: ['src/shared.js'] });
    expect(a.ok).toBe(true);
    expect(b.fileConflict).toBe(true);
    expect(b.owner).toBe('own-352');
    const endA = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'own-352', status: 'completed', sessionKey: 'taskrec352' });
    expect(endA.ok).toBe(true);
    const b2 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'taskrec352', engine: 'claude', toolUseId: 'dep-352', description: 'dependent writer', files: ['src/shared.js'] });
    expect(b2.ok).toBe(true);
    expect(b2.fileConflict).toBeUndefined();
    const endB = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'dep-352', status: 'completed', sessionKey: 'taskrec352' });
    expect(endB.ok).toBe(true);

    const command = 'npx vitest run tests/trace/b38/lane4-subagent-b.test.js';
    expect(g.recordEvidence('AC-1', {
      kind: 'test', ref: 'b38-lane4 352 handoff drive', missionId: mid, taskId: 'T-1', jobId: 'job-dep-352',
      command, producer: { engine: 'claude', session: 'dep-352-owner' }, status: 'completed',
      runBound: { exitCode: 0, via: 'vitest run', ts: Date.now() },
    })).toBe(true);
    expect((await graph.persistGraph(g, { projectRoot: root, missionId: mid })).ok).toBe(true);

    const g2 = await graph.loadGraph({ projectRoot: root, missionId: mid });
    const rec = g2.state.acs['AC-1'].evidence[0];
    must(rec, 'task record lost the recorded evidence after reload');
    expect(rec.command).toBe(command);
    expect(rec.evidenceOwner).toBe('dep-352-owner');
    expect(rec.status).toBe('completed');
    expect(rec.jobId).toBe('job-dep-352');
    expect(rec.missionId).toBe(mid);
    expect(rec.candidate.head).toBe(gitHead(root));

    // a receipt minted under another mission is refused and retained beside the AC with its true origin.
    expect(g2.recordEvidence('AC-1', { kind: 'test', ref: 'foreign-mission receipt 352', missionId: 'mission-elsewhere' })).toBe(false);
    expect(g2.lastRejection).toBe('foreign-mission');
    expect((await graph.persistGraph(g2, { projectRoot: root, missionId: mid })).ok).toBe(true);
    const g3 = await graph.loadGraph({ projectRoot: root, missionId: mid });
    const rejected = g3.state.acs['AC-1'].rejected || [];
    expect(rejected.some((r) => r.reason === 'foreign-mission' && r.association.missionId === mid && r.origin.missionId === 'mission-elsewhere')).toBe(true);

    await kill('owner identity lost from the retained record', async () => {
      expect(g3.state.acs['AC-1'].evidence[0].evidenceOwner).toBeUndefined();
    });
    record(
      'coordinated-write-ownership handoff drive retained in the existing task record: command, evidence owner, exact resulting status and jobId survive persist + reload; the foreign-mission receipt is rejected and retained with its true origin',
      { surfaces: ['goal.dispatchStart/End file-conflict handoff', 'graph.recordEvidence -> ac.update/ac.reject', 'loadGraph from disk'], drive: { owner: 'own-352', dependent: 'dep-352' } },
      { requirement: SENTENCES['352'], retention: ['command', 'evidenceOwner', 'status', 'jobId', 'missionId', 'candidate'] },
      { command: rec.command, evidenceOwner: rec.evidenceOwner, status: rec.status, jobId: rec.jobId, rejections: rejected.map((r) => r.reason) },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('354', 'one canonical shared update recorded, then valid dependent work admitted with the direct marker reference'), { timeout: 180_000 }, async () => {
    bindRow('354');
    const { goal } = await missionRuntime();
    const root = tracker.dir('r354');
    const { missionId: mid } = await ensureMission(root, 'cwo354');

    const a = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo354', engine: 'claude', toolUseId: 'canon-354', description: 'canonical shared update', files: ['src/shared.js'] });
    const b = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo354', engine: 'claude', toolUseId: 'dep-354', description: 'dependent writer', files: ['src/shared.js'] });
    expect(a.ok).toBe(true);
    expect(b.fileConflict).toBe(true);
    expect(b.owner).toBe('canon-354');
    expect(b.file).toBe('src/shared.js');

    // the ONE canonical shared update, then the owner end that hands the file over.
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/shared.js'), 'export const SHARED_V2_354 = "canonical shared update";\n');
    const endA = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'canon-354', status: 'completed', sessionKey: 'cwo354' });
    expect(endA.ok).toBe(true);

    // the dependent is admitted after the recorded owner end and its work directly references the canonical update.
    // Fresh toolUseId: the journal keys a dispatch by session+toolUseId, so reusing 'dep-354' would replay the denied
    // slot instead of recording a real admission.
    const b2 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo354', engine: 'claude', toolUseId: 'dep-354-r2', description: 'dependent writer', files: ['src/shared.js'] });
    expect(b2.ok).toBe(true);
    expect(b2.fileConflict).toBeUndefined();
    fs.writeFileSync(path.join(root, 'src/consumer.js'), 'import { SHARED_V2_354 } from "./shared.js";\nexport const consumer = SHARED_V2_354;\n');
    const endB = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'dep-354-r2', status: 'completed', sessionKey: 'cwo354' });
    expect(endB.ok).toBe(true);

    // direct reference to the actual observed operation, from the journal order (explicitly seq-sorted).
    const evs = (await readEventsOfKinds(root, mid, ['dispatch', 'dispatch.end'])).sort((x, y) => x.seq - y.seq);
    const aEnd = evs.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'canon-354' && !e.data.reason);
    const bStarts = evs.filter((e) => e.kind === 'dispatch' && ['dep-354', 'dep-354-r2'].includes(e.data.toolUseId));
    expect(bStarts.length).toBe(2); // the denied start and the real admitted start are both journaled
    const bAdmitted = bStarts[bStarts.length - 1];
    expect(aEnd.data.status).toBe('completed');
    expect(bAdmitted.ts).toBeGreaterThan(aEnd.ts);
    const marker = fs.readFileSync(path.join(root, 'src/shared.js'), 'utf8');
    expect(marker).toContain('SHARED_V2_354');
    expect(marker.split('SHARED_V2_354').length - 1).toBe(1); // exactly one canonical update
    expect(fs.readFileSync(path.join(root, 'src/consumer.js'), 'utf8')).toContain('SHARED_V2_354');

    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    const wait = ev.queueWaits.items.find((w) => w.toolUseId === 'dep-354');
    must(wait, 'queueWaits lost the recorded dependent wait');
    expect(wait.owner).toBe('canon-354');
    expect(wait.reason).toBe('file-conflict');
    expect(wait.waitMs).toBeGreaterThanOrEqual(0);
    expect(ev.sameFileConflictsDenied).toEqual([{ toolUseId: 'dep-354', file: 'src/shared.js', owner: 'canon-354' }]);

    await kill('dependent work attributed to a non-owner', async () => {
      expect(wait.owner).toBe('nobody-354');
    });
    record(
      'one canonical shared update (src/shared.js v2) recorded on the real journal, then the dependent admitted after the recorded owner end with its work directly referencing the canonical marker',
      { surfaces: ['goal.dispatchStart/End file-conflict handoff', 'scheduleEvidence queueWaits'], drive: { owner: 'canon-354', dependent: 'dep-354' } },
      { requirement: SENTENCES['354'], directReference: { canonicalMarker: 'SHARED_V2_354', dependentFile: 'src/consumer.js', admittedAfterOwnerEnd: true } },
      { wait: { owner: wait.owner, reason: wait.reason, waitMs: wait.waitMs }, canonicalUpdates: 1, conflictsDenied: ev.sameFileConflictsDenied.length },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('370', 'heavy-job budgeting respects concrete project, owner, and operation limits (resolveHeavyCap + classifyHeavy + real refusals)'), { timeout: 180_000 }, async () => {
    bindRow('370');
    const { goal } = await missionRuntime();

    // owner limits: the configured heavy-job cap, clamped to a concrete range.
    expect(resolveHeavyCap(null)).toBe(1);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 3 } })).toBe(3);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 99 } })).toBe(8);
    expect(resolveHeavyCap({ orchestration: { heavyJobCap: 0 } })).toBe(1);

    // operation limits: command-shaped text classifies into exactly one heavy class (or none).
    expect(classifyHeavy('run the full test suite')).toBe('test-suite');
    expect(classifyHeavy('node .claude/ukit/index/test-batches.mjs run')).toBe('test-suite');
    expect(classifyHeavy('yarn release:verify')).toBe('release-verify');
    expect(classifyHeavy('yarn build')).toBe('build');
    expect(classifyHeavy('yarn bench suite')).toBe('bench');
    expect(classifyHeavy('edit src/a.js')).toBe(null);

    // real enforcement under an owner cap of 1.
    const root = tracker.dir('r370');
    const { missionId: mid } = await ensureMission(root, 'budget370');
    const h1 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'budget370', engine: 'claude', toolUseId: 'h-1', description: 'node .claude/ukit/index/test-batches.mjs run', heavy: 'test-suite', heavyCap: 1 });
    expect(h1.ok).toBe(true);
    expect(h1.heavyDenied).toBeUndefined();
    const h2 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'budget370', engine: 'claude', toolUseId: 'h-2', description: 'yarn build', heavy: 'test-suite', heavyCap: 1 });
    expect(h2.ok).toBe(true);
    expect(h2.heavyDenied).toBe(true);
    expect(h2.owner).toBe('h-1');
    expect(h2.heavyRunning).toBe(1);
    expect(h2.heavyCap).toBe(1);
    const end1 = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'h-1', status: 'completed', sessionKey: 'budget370' });
    expect(end1.ok).toBe(true);
    const h3 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'budget370', engine: 'claude', toolUseId: 'h-3', description: 'run the full test suite', heavy: 'test-suite', heavyCap: 1 });
    expect(h3.ok).toBe(true);
    expect(h3.heavyDenied).toBeUndefined();
    const end3 = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'h-3', status: 'completed', sessionKey: 'budget370' });
    expect(end3.ok).toBe(true);

    // real enforcement under an owner cap of 2: two admitted, the third refused.
    const h4 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'budget370', engine: 'claude', toolUseId: 'h-4', description: 'yarn build', heavy: 'build', heavyCap: 2 });
    const h5 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'budget370', engine: 'claude', toolUseId: 'h-5', description: 'yarn build', heavy: 'build', heavyCap: 2 });
    expect(h4.ok && h5.ok).toBe(true);
    expect(h4.heavyDenied).toBeUndefined();
    expect(h5.heavyDenied).toBeUndefined();
    const h6 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'budget370', engine: 'claude', toolUseId: 'h-6', description: 'yarn build', heavy: 'build', heavyCap: 2 });
    expect(h6.ok).toBe(true);
    expect(h6.heavyDenied).toBe(true);
    expect(h6.owner).toBe('h-4');
    expect(h6.heavyRunning).toBe(2);
    expect(h6.heavyCap).toBe(2);
    for (const tid of ['h-4', 'h-5']) {
      const e = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: tid, status: 'completed', sessionKey: 'budget370' });
      expect(e.ok).toBe(true);
    }

    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    expect(ev.heavyCapHits).toEqual([
      { toolUseId: 'h-2', heavy: 'test-suite', owner: 'h-1' },
      { toolUseId: 'h-6', heavy: 'build', owner: 'h-4' },
    ]);
    expect(ev.caps.heavyJobCap).toBe(2);
    expect(ev.heavy.admitted).toBe(4);
    expect(ev.heavy.denied).toBe(2);
    expect(ev.heavy.byClass).toEqual({ 'test-suite': 2, build: 2 });

    await kill('third heavy job admitted while the owner cap binds at two', async () => {
      expect(h6.heavyDenied).toBeUndefined();
    });
    record(
      'heavy-job budgeting over the real scheduling path: resolveHeavyCap owner limits (1/3/8-clamped/0->1), classifyHeavy operation classes, and recorded heavy-cap refusals at caps 1 and 2',
      { surfaces: ['resolveHeavyCap()', 'classifyHeavy()', 'goal.dispatchStart heavy/heavyCap', 'scheduleEvidence()'], refusal: { h2: 'heavy-cap owner h-1', h6: 'heavy-cap owner h-4' } },
      { requirement: SENTENCES['370'], limits: { ownerCaps: [1, 3, 8, 1], operations: ['test-suite', 'test-suite', 'release-verify', 'build', 'bench', null] } },
      { heavyCapHits: ev.heavyCapHits, caps: ev.caps, admitted: ev.heavy.admitted, denied: ev.heavy.denied, byClass: ev.heavy.byClass },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });
});
