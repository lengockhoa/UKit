// @test-size medium — b39 lane 5, file c (11 rows of the V5-04 report-class lane: subagent
// scheduling recorded evidence artifacts). Integration-shaped honest profile: the drives are
// in-process over the repo-live mission runtime and real temp git fixtures; the only child
// processes are the launcher's real `node -e` workers (one runLevel level, workers exit 0 in
// milliseconds) and `git` in temp dirs. 11 rows > the default 10/file budget, so this file declares
// the integration category explicitly (budget 20/file) instead of splitting the workstream's
// byte-exact rows across artificial files. No network, no sleeps > 200 ms.
import { expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES, WS, buildGraph, driveRecord, envOf, ensureMission, expectEntryPoints, expectRowIdentity,
  git, gitHead, gitOk, gitProject, appendEvent, commitFile, kill, makeTmpTracker, missionRuntime, title,
  persistRecord, readAllEvents, readEventsOfKinds, sessionDigest, sleepMs, sourceContains,
  addWorktree, scheduleEvidence, runLevel, spansFromMissionEvents, criticalPath, lateCompletionControl,
  workSplit, must,
} from './helpers-lane5.js';

const identity = (id) => expectRowIdentity(expect, id, expect.getState().currentTestName);

// The real handoff drive: an owner holds a relative file for writing in the shared tree; a second
// dispatch on the same file is denied (serialized), and a fresh one is admitted only after the
// owner's recorded end (and, with a dependency chain, after the owner's AC evidence). Returns the
// schedule evidence the runtime derived from the journal.
async function handoffDrive(root, mid, session, { withDeps = false, sentence = SENTENCES['356'] } = {}) {
  const { goal } = await missionRuntime();
  const built = withDeps
    ? await buildGraph(root, mid, { tasks: 2, sentence, paths: ['src/shared.js', 'src/consumer.js'] })
    : null;
  const taskIds = built ? built.taskIds : null;
  const st = { projectRoot: root, missionId: mid, sessionKey: session, now: Date.now() };
  const o = await goal.dispatchStart({ ...st, now: Date.now(), toolUseId: 'owner-w', description: 'canonical owner update', files: ['src/shared.js'], ...(taskIds ? { taskId: taskIds[0], taskRevision: 1 } : {}) });
  must(o && o.ok && !o.fileConflict, 'owner dispatch admitted');
  const d = await goal.dispatchStart({ ...st, now: Date.now(), toolUseId: 'dep-w', description: 'dependent write', files: ['src/shared.js'], ...(taskIds ? { taskId: taskIds[1], taskRevision: 1 } : {}) });
  must(d && d.fileConflict === true && d.owner === 'owner-w' && d.file === 'src/shared.js', `dependent denied by the owner (got ${JSON.stringify(d)})`);
  must(d.jobStarted === false && d.jobReason === 'file-conflict', 'the denied dispatch holds no slot');
  await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'owner-w', status: 'completed', sessionKey: session });
  let evidenceTs = null;
  if (withDeps) {
    const gCur = await built.graphMod.loadGraph({ projectRoot: root, missionId: mid });
    must(gCur.recordEvidence(built.acIds[0], { kind: 'test', ref: 'b39-lane5 356: owner update landed (targeted drive)', command: 'npx vitest run tests/trace/b39/lane5-subagent-c.test.js', producer: { engine: 'claude', session: sessionDigest(session) }, status: 'completed', missionId: mid, taskId: taskIds[0] }), 'owner AC verified through the evidence road');
    const saved = await built.graphMod.persistGraph(gCur, { projectRoot: root, missionId: mid });
    must(saved && saved.ok, `persistGraph failed: ${saved && (saved.reason || saved.error)}`);
    const g2 = await built.graphMod.loadGraph({ projectRoot: root, missionId: mid });
    must(g2.state.acs[built.acIds[0]].status === 'verified', 'the owner AC is verified after reload');
    evidenceTs = g2.state.acs[built.acIds[0]].evidence[0].ts;
  }
  const d2 = await goal.dispatchStart({ ...st, now: Date.now(), toolUseId: 'dep-w2', description: 'dependent write after owner end', files: ['src/shared.js'], ...(taskIds ? { taskId: taskIds[1], taskRevision: 1 } : {}) });
  must(d2 && d2.ok && !d2.fileConflict, 'dependent re-admitted after the owner ended');
  await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'dep-w2', status: 'completed', sessionKey: session });
  const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
  must(ev.schema === 'ukit.schedule-evidence.v1', 'the evidence report carries its schema');
  return { ev, evidenceTs, taskIds };
}

// Field-by-field projection of the handoff evidence (stable across drives; wall-clock ms excluded).
const handoffProjection = (ev) => JSON.stringify({
  schema: ev.schema,
  conflicts: ev.sameFileConflictsDenied,
  denials: ev.dispatchRows.filter((r) => r.denial).map((r) => ({ id: r.toolUseId, reason: r.denial.reason, owner: r.denial.owner, file: r.denial.file, declaredFiles: r.declaredFiles })),
  waits: ev.queueWaits.items.map(({ toolUseId, owner, reason }) => ({ toolUseId, owner, reason })),
  admittedOrder: ev.dispatchRows.filter((r) => !r.denial).map((r) => r.toolUseId),
});

// ---------------------------------------------------------------------------
// [V5-04:041] Effective concurrency baseline: canonical worker launcher + supported host limits
// per engine, from the real launcher drive (per-engine limit artifact).
it(title('041', '[Implement] Effective concurrency baseline: record canonical worker launcher + supported host limits per engine from the real launcher drive (per-engine limit artifact).'), { timeout: 120_000 }, async () => {
  identity('041');
  must(expectEntryPoints(), 'the lane real entry points exist');
  must(sourceContains('.claude/ukit/runtime/mission/goal.mjs', 'resolveEffectiveCap', 'hostSubagentLimits', 'capBound'), 'the launcher surface resolves');
  must(sourceContains('scripts/bench/parallel-agents.mjs', 'concurrencyHighWaterMark'), 'the launcher drive surface resolves');
  const { goal } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    // (a) the canonical launcher resolves the task cap (clamped, never guessed) and the per-engine
    // host limits from config; a host that admits fewer children keeps its lower limit.
    must(goal.resolveSubagentCap(null) === goal.MAX_SUBAGENTS, 'no config resolves to MAX_SUBAGENTS');
    must(goal.resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 0 } }) === 1, '0 clamps up to 1');
    must(goal.resolveSubagentCap({ orchestration: { maxConcurrentSubagents: 99 } }) === goal.MAX_SUBAGENTS, '99 clamps down to MAX_SUBAGENTS');
    const cfg = { orchestration: { maxConcurrentSubagents: 6, hostSubagentLimits: { claude: 2, codex: 3, omp: 4 } } };
    const eff = (engine) => goal.resolveEffectiveCap(cfg, engine);
    must(eff('claude').cap === 2 && eff('claude').bound === 'host:claude', `claude host limit binds: ${JSON.stringify(eff('claude'))}`);
    must(eff('codex').cap === 3 && eff('codex').bound === 'host:codex', `codex host limit binds: ${JSON.stringify(eff('codex'))}`);
    must(eff('omp').cap === 4 && eff('omp').bound === 'host:omp', `omp host limit binds: ${JSON.stringify(eff('omp'))}`);
    must(goal.resolveEffectiveCap({ orchestration: { maxConcurrentSubagents: 2, hostSubagentLimits: { claude: 4 } } }, 'claude').bound === 'config', 'a host limit above the task cap never binds');
    must(goal.resolveEffectiveCap(null, 'claude').bound === 'max', 'no config reports the max bound');

    // (b) real launcher drive: two concurrent workers; the high-water mark is measured, not estimated.
    const CMD = 'node -e "0"';
    const lvl = await runLevel(2, CMD, { timeoutMs: 20_000 });
    must(lvl.concurrencyHighWaterMark === 2, `launcher reached concurrency 2 (got ${lvl.concurrencyHighWaterMark})`);
    must(lvl.failures === 0 && lvl.timedOut === false, `all launcher workers passed (${JSON.stringify({ failures: lvl.failures, timedOut: lvl.timedOut })})`);

    // (c) the journal records the launcher's cap WITH its binding: the third start over cap 2 is
    // denied and closed at once, naming the bound that controls it.
    const root = tracker.dir('cap-mission');
    const m = await ensureMission(root, 'sess-cap-owner');
    const start = { projectRoot: root, missionId: m.missionId, sessionKey: 'sess-cap-owner', engine: 'claude', cap: 2, capBound: 'host:claude', now: Date.now() };
    const s1 = await goal.dispatchStart({ ...start, toolUseId: 'w-1', description: 'worker 1' });
    const s2 = await goal.dispatchStart({ ...start, toolUseId: 'w-2', description: 'worker 2' });
    must(s1.ok && !s1.overCap && s2.ok && !s2.overCap, 'the first two starts are admitted under cap 2');
    const s3 = await goal.dispatchStart({ ...start, toolUseId: 'w-3', description: 'worker 3' });
    must(s3.ok === true && s3.overCap === true && s3.running === 2 && s3.cap === 2 && s3.capBound === 'host:claude', `the over-cap start is denied with its bound (got ${JSON.stringify(s3)})`);
    must(s3.jobStarted === false && s3.jobReason === 'over-cap', 'the denied worker holds no slot');
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'w-1', status: 'completed', sessionKey: 'sess-cap-owner' });
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'w-2', status: 'completed', sessionKey: 'sess-cap-owner' });
    const dispEv = (await readEventsOfKinds(root, m.missionId, ['dispatch'])).find((e) => e.data.toolUseId === 'w-1');
    must(dispEv.data.cap === 2 && dispEv.data.capBound === 'host:claude' && dispEv.data.host === 'claude', 'each dispatch event records the cap and the bound that admitted it');

    // (d) the per-engine limit artifact survives as a file another session could read.
    const artifact = {
      schema: 'ukit.b39-lane5.concurrency-baseline.v1',
      row: `${WS}:041`,
      launcher: 'goal.dispatchStart (mission journal) + parallel-agents.runLevel (real children)',
      taskCap: { default: goal.MAX_SUBAGENTS, clampLow: 1, clampHigh: goal.MAX_SUBAGENTS },
      perEngineLimits: { claude: { cap: 2, bound: 'host:claude' }, codex: { cap: 3, bound: 'host:codex' }, omp: { cap: 4, bound: 'host:omp' } },
      launcherDrive: { workers: 2, concurrencyHighWaterMark: lvl.concurrencyHighWaterMark, failures: lvl.failures, timedOut: lvl.timedOut },
      journalDrive: { cap: 2, capBound: 'host:claude', overCapDenied: { running: s3.running, cap: s3.cap, capBound: s3.capBound } },
      environment: envOf({ workers: 'node -e "0"' }),
    };
    const { file, reloaded } = persistRecord(root, 'b39-lane5-041-concurrency-baseline.json', artifact);
    must(reloaded.perEngineLimits.claude.cap === 2 && reloaded.launcherDrive.concurrencyHighWaterMark === 2 && fs.existsSync(file), 'the limit artifact persists and reloads');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:083] Prioritize scoped evidence that unblocks the critical path — the real journal folded
// into spans; the critical path must rank the unblocking worker first (recorded ordering artifact).
it(title('083', 'Critical-path prioritization artifact: seed a scoped evidence set, run the real prioritization path, assert critical-path-unblocking items rank first (recorded ordering).'), { timeout: 60_000 }, async () => {
  identity('083');
  const { goal } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('prio-mission');
    const m = await ensureMission(root, 'sess-prio');
    await appendEvent(root, m.missionId, { kind: 'prompt', dedupeKey: 'prompt:sess-prio:1', sessionKey: 'sess-prio', data: { origin: 'user', text: SENTENCES['083'] } });
    // dispatchEnd stamps the real clock, so both synthetic starts sit in the PAST: a start after the real end
    // (the old t0 + 5 on a fast machine) made the short span's interval negative and check() threw.
    const t0 = Date.now();
    await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: 'sess-prio', toolUseId: 'd-long', description: 'critical path build', now: t0 - 20 });
    await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: 'sess-prio', toolUseId: 'd-short', description: 'scoped side evidence', now: t0 - 10 });
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'd-short', status: 'completed', sessionKey: 'sess-prio' });
    await sleepMs(40); // real gap: the scoped side evidence ends FIRST, the critical-path worker LAST
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'd-long', status: 'completed', sessionKey: 'sess-prio' });
    // the verification that consumes both workers' evidence (integration span)
    const built = await buildGraph(root, m.missionId, { tasks: 1, sentence: SENTENCES['083'] });
    must(built.g.recordEvidence(built.acIds[0], { kind: 'test', ref: 'b39-lane5 083: scoped evidence prioritization drive', command: 'npx vitest run tests/trace/b39/lane5-subagent-c.test.js', producer: { engine: 'claude', session: sessionDigest('sess-prio') }, status: 'completed', missionId: m.missionId, taskId: built.taskIds[0] }), 'the AC records its evidence');
    const saved = await built.graphMod.persistGraph(built.g, { projectRoot: root, missionId: m.missionId });
    must(saved && saved.ok, `persistGraph failed: ${saved && (saved.reason || saved.error)}`);

    const spans = spansFromMissionEvents(await readAllEvents(root, m.missionId));
    const ids = spans.map((s) => s.id);
    must(ids.includes('queue:prompt') && ids.includes('dispatch:d-long') && ids.includes('dispatch:d-short') && ids.some((x) => x.startsWith('verify:')), `spans folded from the real journal: ${ids.join(', ')}`);
    const cp = criticalPath(spans);
    must(cp.path[0] === 'queue:prompt' && cp.path[1] === 'dispatch:d-long' && cp.path[2].startsWith('verify:'), `critical path ranks the unblocking worker first: ${cp.path.join(' -> ')}`);
    must(cp.totalMs > 0, 'the critical path carries real recorded wall time');
    const lc = lateCompletionControl(spans);
    must(lc.controller === 'dispatch:d-long', `the late-completion control is the critical-path worker (got ${lc.controller})`);
    const split = workSplit(spans);
    must(split.abandonedCount === 0 && split.duplicateCount === 0, 'no abandoned or duplicate work in the folded spans');
    // prioritization inversion is refused: the short side evidence never controls the critical path
    await kill('claiming the scoped side evidence unblocks the critical path', () => {
      if (lc.controller === 'dispatch:d-short' || cp.path[1] === 'dispatch:d-short') return;
      throw new Error(`the recorded ordering is ${cp.path.join(' -> ')}; the side evidence does not unblock the critical path`);
    });
    const artifact = driveRecord({
      drive: 'critical-path prioritization of scoped evidence (real mission journal)',
      environment: envOf(),
      invocation: 'dispatchStart d-long + d-short -> dispatchEnd both -> recordEvidence -> spansFromMissionEvents/criticalPath',
      expected: 'the critical-path-unblocking dispatch ranks first and controls late completion',
      observed: { criticalPath: cp.path, totalMs: cp.totalMs, controller: lc.controller, workSplit: split },
      terminal: 'recorded',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-083-prioritization.json', artifact);
    must(reloaded.observed.controller === 'dispatch:d-long', 'the prioritization artifact persists with the recorded ordering');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:312] Recheck accepted proof for Director routing and bounded handoff after a corrective
// change — fresh logs replace the invalidated result; the stale binding is never re-cited.
it(title('312', 'Inject a corrective change to Director routing inputs, then RE-RUN the routing verification; fresh logs replace the invalidated result.'), { timeout: 60_000 }, async () => {
  identity('312');
  const { goal, route } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    // baseline (accepted proof): the default binding + its bounded handoff packet, recorded on mission A.
    const base = route.resolveDirectorBinding(null);
    must(base.engine === 'claude-code' && base.model === null, `default director binding: ${JSON.stringify(base)}`);
    const invalid = route.resolveDirectorBinding({ orchestration: { director: { engine: 'not-an-engine' } } });
    must(invalid.engine === 'claude-code', 'an invalid engine falls back instead of being adopted');
    const rootA = tracker.dir('dir-a');
    const mA = await ensureMission(rootA, 'sess-dir-a');
    const packet = { anchors: ['R-1 (P-1)'], proof: 'evidence for AC-1 Director routing verdict' };
    const sa = await goal.dispatchStart({ projectRoot: rootA, missionId: mA.missionId, sessionKey: 'sess-dir-a', toolUseId: 'd-dir-a', description: 'director-routed dispatch', director: { engine: base.engine, model: base.model }, packet, now: Date.now() });
    must(sa.ok && !sa.ownerStop, 'mission A dispatch admitted');
    const evA = (await readEventsOfKinds(rootA, mA.missionId, ['dispatch'])).find((e) => e.data.toolUseId === 'd-dir-a');
    must(evA.data.director.engine === 'claude-code' && evA.data.packet.anchors[0] === 'R-1 (P-1)' && evA.data.packet.proof.includes('AC-1'), 'mission A records the accepted binding with its bounded handoff packet');

    // corrective change: the director binding itself moves.
    const cfg = { orchestration: { director: { engine: 'codex', model: 'gpt-5-codex' } } };
    const changed = route.resolveDirectorBinding(cfg);
    must(changed.engine === 'codex' && changed.model === 'gpt-5-codex', `corrected binding: ${JSON.stringify(changed)}`);

    // RE-RUN the routing verification on a fresh mission: fresh logs only.
    const rootB = tracker.dir('dir-b');
    const mB = await ensureMission(rootB, 'sess-dir-b');
    const sb = await goal.dispatchStart({ projectRoot: rootB, missionId: mB.missionId, sessionKey: 'sess-dir-b', toolUseId: 'd-dir-b', description: 'director-routed dispatch after corrective change', director: { engine: changed.engine, model: changed.model }, packet, now: Date.now() });
    must(sb.ok, 'mission B dispatch admitted');
    const evsB = await readEventsOfKinds(rootB, mB.missionId, ['dispatch', 'dispatch.end']);
    const evB = evsB.find((e) => e.kind === 'dispatch');
    must(evB.data.director.engine === 'codex' && evB.data.director.model === 'gpt-5-codex', 'the fresh record cites the corrected binding');
    must(!evsB.some((e) => e.data.director && e.data.director.engine === 'claude-code'), 'no fresh event carries the pre-change binding');
    await goal.dispatchEnd({ projectRoot: rootB, missionId: mB.missionId, toolUseId: 'd-dir-b', status: 'completed', sessionKey: 'sess-dir-b' });
    // the stale claim is refused: the pre-change proof is invalidated by the corrective change.
    await kill('reusing the pre-change director binding as the post-change proof', () => {
      if (evB.data.director.engine === base.engine && evB.data.director.model === base.model) return;
      throw new Error(`the binding changed (${base.engine}/${String(base.model)} -> ${evB.data.director.engine}/${String(evB.data.director.model)}); the accepted proof had to be rechecked, not reused`);
    });
    const artifact = driveRecord({
      drive: 'Director routing + bounded handoff recheck after a corrective change',
      environment: envOf(),
      invocation: 'resolveDirectorBinding(before/after) -> dispatchStart with director+packet on missions A and B',
      expected: 'fresh logs cite the corrected binding; the stale result is never reused',
      observed: { before: base, after: evB.data.director, boundedHandoff: evB.data.packet, staleCited: false },
      terminal: 'rechecked',
    });
    const { reloaded } = persistRecord(rootB, 'b39-lane5-312-director-recheck.json', artifact);
    must(reloaded.observed.after.engine === 'codex' && reloaded.observed.staleCited === false, 'the recheck artifact persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:314] Reevaluate live routing with source and acceptance context if material inputs change
// before final integration — a real tier failure re-routes; the refusal is recorded, not silent.
it(title('314', 'Change a material input (routing source/acceptance context) and re-evaluate live routing before final integration; updated record asserted.'), { timeout: 60_000 }, async () => {
  identity('314');
  const { goal, route } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('route-mission');
    const m = await ensureMission(root, 'sess-route');
    await appendEvent(root, m.missionId, { kind: 'prompt', dedupeKey: 'prompt:sess-route:1', sessionKey: 'sess-route', data: { origin: 'user', text: SENTENCES['314'] } }); // source context
    const built = await buildGraph(root, m.missionId, { tasks: 1, sentence: SENTENCES['314'] });
    const acceptanceContext = built.g.state.acs[built.acIds[0]].text;
    must(acceptanceContext === 'AC for task 1', `acceptance context on the graph: ${acceptanceContext}`);

    // live routing: the tier is eligible.
    const r1 = route.resolveWorkerRoute({ config: null, tier: 'code', observed: null });
    must(r1.ok === true && r1.substituted === false && r1.tier === 'code', `eligible route: ${JSON.stringify(r1)}`);
    const s1 = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: 'sess-route', toolUseId: 'w-1', description: 'code-tier worker', tier: 'code', now: Date.now() });
    must(s1.ok && !s1.routeBlocked, 'the live worker is admitted on its tier');

    // material input change: the tier really fails (429) — the runtime records the unavailability itself.
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'w-1', status: 'failed', sessionKey: 'sess-route', resultText: 'HTTP 429 rate limit exceeded, retry later' });
    const routeEvs = await readEventsOfKinds(root, m.missionId, ['route.unavailable', 'route.available']);
    const un = routeEvs.find((e) => e.kind === 'route.unavailable');
    must(un && un.data.tier === 'code' && un.data.reason === 'capacity' && Number.isFinite(un.data.until), `the runtime recorded the live unavailability: ${JSON.stringify(un && un.data)}`);
    const observed = route.observedUnavailable(routeEvs, Date.now());
    must(observed.code && observed.code.reason === 'capacity', 'the observed view holds the changed input');

    // re-evaluation BEFORE final integration: the same tier is no longer eligible; a fallback is substituted.
    const r2 = route.resolveWorkerRoute({ config: null, tier: 'code', observed });
    must(r2.ok === true && r2.substituted === true && r2.fallback.from === 'code' && r2.fallback.reason === 'capacity' && typeof r2.fallback.to === 'string' && r2.fallback.to !== 'code', `re-evaluated route: ${JSON.stringify(r2)}`);
    const refused = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: 'sess-route', toolUseId: 'w-2', description: 'blocked on the changed input', tier: 'code', routeBlocked: { preferred: 'code', reason: 'capacity', retryAt: observed.code.until }, now: Date.now() });
    must(refused.ok === true && refused.routeBlocked === true && refused.jobStarted === false && refused.jobReason === 'route-blocked', `the blocked start is recorded and closed at once: ${JSON.stringify(refused)}`);

    // ordering: the re-evaluation landed before the final integration (the AC's evidence).
    must(built.g.recordEvidence(built.acIds[0], { kind: 'test', ref: 'b39-lane5 314: re-routed live drive after the material input change', command: 'npx vitest run tests/trace/b39/lane5-subagent-c.test.js', producer: { engine: 'claude', session: sessionDigest('sess-route') }, status: 'completed', missionId: m.missionId, taskId: built.taskIds[0] }), 'the AC records its evidence after the re-evaluation');
    const saved = await built.graphMod.persistGraph(built.g, { projectRoot: root, missionId: m.missionId });
    must(saved && saved.ok, 'persistGraph ok');
    const all = await readAllEvents(root, m.missionId);
    const seqOf = (pred) => { const e = all.find(pred); return e ? e.seq : null; };
    const seqUn = seqOf((e) => e.kind === 'route.unavailable');
    const seqAc = seqOf((e) => e.kind === 'ac.update' && e.data && e.data.evidence);
    must(seqUn !== null && seqAc !== null && seqUn < seqAc, `routing re-evaluation (seq ${seqUn}) precedes final integration (seq ${seqAc})`);
    // the stale pre-change eligibility is invalidated by the changed input.
    await kill('reusing the pre-change eligibility after the material input change', () => {
      const stale = route.resolveWorkerRoute({ config: null, tier: 'code', observed: null });
      if (!(stale.substituted === false && observed.code)) return;
      throw new Error('the stale view reports the tier eligible while the observed state has it unavailable');
    });
    const artifact = driveRecord({
      drive: 'live routing re-evaluation with source + acceptance context (real 429 failure)',
      environment: envOf(),
      invocation: 'resolveWorkerRoute(before/after) -> dispatchEnd failed(429) -> observedUnavailable -> routeBlocked dispatch',
      expected: 'the changed input re-routes before final integration; the refusal is recorded',
      observed: { before: r1, observedUnavailable: observed.code, after: { substituted: r2.substituted, fallback: r2.fallback }, refusal: refused.jobReason, ordering: { unavailableSeq: seqUn, acUpdateSeq: seqAc }, acceptanceContext },
      terminal: 're-evaluated',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-314-route-reeval.json', artifact);
    must(reloaded.observed.after.substituted === true, 'the re-evaluation artifact persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:333] Match the behavior of supported isolated writer and path ownership to its baseline —
// two real claimed worktrees, same relative path, no cross-tree contention; same-tree writers still
// serialize; the candidate drive matches the recorded baseline field-by-field.
it(title('333', 'Baseline-match record for supported isolated writer/path ownership: two temp-worktree writers driven against the recorded baseline.'), { timeout: 90_000 }, async () => {
  identity('333');
  const { goal, wt } = await missionRuntime();
  const tracker = makeTmpTracker();
  const isolationDrive = async (label) => {
    const root = gitProject(tracker, label);
    const sessions = { a: `sess-iso-a-${label}`, b: `sess-iso-b-${label}`, main: `sess-main-${label}` };
    const head = gitHead(root);
    for (const sk of Object.values(sessions)) must(wt.recordSessionBase(root, sk) === head, `base recorded for ${sk}`);
    const wtA = addWorktree(root, tracker, `${label}-a`, `lane5-333-${label}-a`);
    const wtB = addWorktree(root, tracker, `${label}-b`, `lane5-333-${label}-b`);
    const cA = wt.claimWorktree({ projectRoot: root, sessionKey: sessions.a, worktree: wtA });
    const cB = wt.claimWorktree({ projectRoot: root, sessionKey: sessions.b, worktree: wtB });
    must(cA.claimed && cB.claimed && cA.base === head && cB.base === head, 'both trees claimed with the recorded base');
    const m = await ensureMission(root, sessions.main);
    const st = { projectRoot: root, missionId: m.missionId, now: Date.now() };
    const wA = await goal.dispatchStart({ ...st, sessionKey: sessions.a, toolUseId: 'w-a', description: 'isolated writer A', files: ['src/shared.js'], isolated: wtA, worktree: wtA });
    const wB = await goal.dispatchStart({ ...st, sessionKey: sessions.b, toolUseId: 'w-b', description: 'isolated writer B', files: ['src/shared.js'], isolated: wtB, worktree: wtB });
    must(wA.ok && !wA.fileConflict && wB.ok && !wB.fileConflict, 'the same relative path is admitted in BOTH isolated trees');
    const m1 = await goal.dispatchStart({ ...st, sessionKey: sessions.main, toolUseId: 'm-1', description: 'main-tree writer', files: ['src/shared.js'] });
    const m2 = await goal.dispatchStart({ ...st, sessionKey: sessions.main, toolUseId: 'm-2', description: 'main-tree second writer', files: ['src/shared.js'] });
    must(m1.ok && m2.fileConflict === true && m2.owner === 'm-1' && m2.file === 'src/shared.js', 'writers sharing one tree still serialize');
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'm-1', status: 'completed', sessionKey: sessions.main });
    const m2b = await goal.dispatchStart({ ...st, sessionKey: sessions.main, toolUseId: 'm-2b', description: 'main-tree second writer after owner end', files: ['src/shared.js'] });
    must(m2b.ok && !m2b.fileConflict, 're-admitted after the owner ended');
    const vA = wt.verifyWorktreeBinding({ projectRoot: root, sessionKey: sessions.a, worktree: wtA });
    const foreign = wt.verifyWorktreeBinding({ projectRoot: root, sessionKey: sessions.b, worktree: wtA });
    must(vA.reason === 'claimed-by-session' && vA.worktree === fs.realpathSync(wtA), `binding verdict: ${JSON.stringify(vA)}`);
    must(foreign.reason === 'foreign-session', 'a foreign session cannot borrow the claim');
    const snap = wt.worktreeSnapshot({ projectRoot: root, sessionKey: sessions.a });
    must(snap.length === 1 && snap[0].path === fs.realpathSync(wtA) && snap[0].bound === true && snap[0].base === head && snap[0].branch === `lane5-333-${label}-a`, `snapshot: ${JSON.stringify(snap)}`);
    const ev = scheduleEvidence({ projectRoot: root, missionId: m.missionId });
    return {
      admittedIsolatedPair: true,
      sameTreeDenied: { owner: 'm-1', file: 'src/shared.js', id: 'm-2' },
      readmitted: 'm-2b',
      verdict: { reason: vA.reason, bound: true },
      foreignVerdict: foreign.reason,
      snapshot: { bound: snap[0].bound, baseMatchesHead: snap[0].base === head, reason: snap[0].reason },
      conflicts: ev.sameFileConflictsDenied,
    };
  };
  try {
    const baseline = await isolationDrive('base');
    const candidate = await isolationDrive('cand');
    must(JSON.stringify(baseline) === JSON.stringify(candidate), `candidate matched the baseline field-by-field:\n  baseline ${JSON.stringify(baseline)}\n  candidate ${JSON.stringify(candidate)}`);
    must(baseline.sameTreeDenied.owner === 'm-1' && baseline.verdict.reason === 'claimed-by-session' && baseline.foreignVerdict === 'foreign-session', 'the matched baseline carries the real verdicts');
    const rootArt = tracker.dir('iso-art');
    const { reloaded } = persistRecord(rootArt, 'b39-lane5-333-isolation-baseline.json', { schema: 'ukit.b39-lane5.baseline-match.v1', row: `${WS}:333`, baseline, candidate: 'matched (field-by-field, wall-clock excluded)' });
    must(reloaded.baseline.sameTreeDenied.file === 'src/shared.js', 'the baseline-match record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:335] Recheck accepted proof for supported isolated writer and path ownership after a
// corrective change — the worktree is really removed; the fresh verdict replaces the stale one.
it(title('335', 'Inject a corrective change to writer-ownership inputs, then RE-RUN the two-writer verification; fresh logs replace the invalidated result.'), { timeout: 90_000 }, async () => {
  identity('335');
  const { wt } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = gitProject(tracker, 'recheck');
    const session = 'sess-iso-recheck';
    const head = wt.recordSessionBase(root, session);
    const wtA = addWorktree(root, tracker, 'recheck-a', 'lane5-335-a');
    const realA = fs.realpathSync(wtA); // resolved BEFORE the corrective change — the path is gone after removal
    must(wt.claimWorktree({ projectRoot: root, sessionKey: session, worktree: wtA }).claimed, 'worktree claimed');
    const v1 = wt.verifyWorktreeBinding({ projectRoot: root, sessionKey: session, worktree: wtA });
    must(v1.reason === 'claimed-by-session' && v1.worktree === fs.realpathSync(wtA), `accepted proof: ${JSON.stringify(v1)}`);
    const rootArt = tracker.dir('recheck-art');
    persistRecord(rootArt, 'b39-lane5-335-accepted-proof.json', { row: `${WS}:335`, acceptedProof: v1, stage: 'before corrective change' });

    // corrective change: the claimed tree is really removed from the repo.
    git(root, ['worktree', 'remove', '--force', wtA]);
    const v2 = wt.verifyWorktreeBinding({ projectRoot: root, sessionKey: session, worktree: wtA });
    must(v2.reason === 'worktree-removed' && v2.worktree === null, `fresh verdict after the corrective change: ${JSON.stringify(v2)}`);
    await kill('reusing the accepted claimed-by-session verdict after the corrective change', () => {
      if (v2.reason === 'claimed-by-session') return;
      throw new Error(`the accepted verdict is invalidated by the corrective change: ${v2.reason}`);
    });
    // fresh proof replaces the invalidated result: a new claim verifies again.
    const wtC = addWorktree(root, tracker, 'recheck-c', 'lane5-335-c');
    const cC = wt.claimWorktree({ projectRoot: root, sessionKey: session, worktree: wtC });
    must(cC.claimed === true, 'the fresh tree claims cleanly');
    const v3 = wt.verifyWorktreeBinding({ projectRoot: root, sessionKey: session, worktree: wtC });
    must(v3.reason === 'claimed-by-session' && v3.worktree === fs.realpathSync(wtC), 'the fresh proof holds');
    const bound = wt.bindSessionWorktree({ projectRoot: root, sessionKey: session });
    must(bound.worktree === fs.realpathSync(wtC) && bound.reason === 'claimed-by-session', `exactly one provable claim binds: ${JSON.stringify(bound)}`);
    const snap = wt.worktreeSnapshot({ projectRoot: root, sessionKey: session });
    const rowA = snap.find((r) => r.path === realA);
    const rowC = snap.find((r) => r.path === fs.realpathSync(wtC));
    must(rowA && rowA.bound === false && rowA.reason === 'worktree-removed' && rowA.head === null, `removed tree reported, never hidden: ${JSON.stringify(rowA)}`);
    must(rowC && rowC.bound === true && rowC.reason === 'claimed-by-session', 'the fresh tree is bound');
    persistRecord(rootArt, 'b39-lane5-335-recheck.json', { row: `${WS}:335`, before: v1, after: v2, freshProof: v3, bound, snapshot: snap.map((r) => ({ path: r.path, bound: r.bound, reason: r.reason })), base: head });
  } finally {
    tracker.dispose();
  }
});

// [V5-04:337] Reevaluate independent changes preserve exact bases and owner modifications if
// material inputs change before final integration — real commits, exact bases, no silent rebase.
it(title('337', 'Change a material input (base revision/owner modification) and re-evaluate independent-changes-preserve-exact-bases before final integration; updated record asserted.'), { timeout: 90_000 }, async () => {
  identity('337');
  const { wt } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = gitProject(tracker, 'bases');
    const seed1 = gitHead(root);
    const wtA = addWorktree(root, tracker, 'bases-a', 'lane5-337-a');
    const wtB = addWorktree(root, tracker, 'bases-b', 'lane5-337-b');
    must(wt.recordSessionBase(root, 'sess-a') === seed1, 'session A base recorded');
    must(wt.recordSessionBase(root, 'sess-b') === seed1, 'session B base recorded');
    must(wt.claimWorktree({ projectRoot: root, sessionKey: 'sess-a', worktree: wtA }).claimed, 'A claimed');
    must(wt.claimWorktree({ projectRoot: root, sessionKey: 'sess-b', worktree: wtB }).claimed, 'B claimed');
    const hA1 = commitFile(wtA, 'src/writer-a.js', 'writer a 1\n', 'A: independent change');
    const hB1 = commitFile(wtB, 'src/writer-b.js', 'writer b 1\n', 'B: independent change');

    // material input change before final integration: the main base moves on.
    const seed2 = commitFile(root, 'docs/material-change.md', 'material\n', 'main moves on');
    must(seed2 !== seed1, 'the base really changed');
    const wtC = addWorktree(root, tracker, 'bases-c', 'lane5-337-c');
    must(wt.recordSessionBase(root, 'sess-c') === seed2, 'the fresh session records the CHANGED base');
    must(wt.claimWorktree({ projectRoot: root, sessionKey: 'sess-c', worktree: wtC }).claimed, 'C claimed');
    const hC1 = commitFile(wtC, 'src/writer-c.js', 'writer c 1\n', 'C: independent change on the new base');
    // owner modification: writer B adds a follow-up commit on its own tree.
    const hB2 = commitFile(wtB, 'src/writer-b.js', 'writer b 1\nwriter b 2\n', 'B: owner modification');
    must(hA1 !== hB1 && hB1 !== hB2 && hC1 !== seed2, 'every independent change is its own commit');

    // exact bases: earlier sessions never move (recorded once), the fresh one carries the new base.
    must(wt.recordSessionBase(root, 'sess-a') === seed1, 'session A base never moves on later prompts');
    const snapA = wt.worktreeSnapshot({ projectRoot: root, sessionKey: 'sess-a' })[0];
    const snapB = wt.worktreeSnapshot({ projectRoot: root, sessionKey: 'sess-b' })[0];
    const snapC = wt.worktreeSnapshot({ projectRoot: root, sessionKey: 'sess-c' })[0];
    must(snapA.base === seed1 && snapB.base === seed1 && snapC.base === seed2, `exact bases preserved per session: ${JSON.stringify({ a: snapA.base, b: snapB.base, c: snapC.base })}`);
    // independent changes preserve: each writer's diff touches exactly its own file.
    must(git(wtA, ['diff', '--name-only', `${seed1}..HEAD`]) === 'src/writer-a.js', 'writer A changed only its own file');
    must(git(wtB, ['diff', '--name-only', `${seed1}..HEAD`]) === 'src/writer-b.js', 'writer B (with its owner modification) changed only its own file');
    must(git(wtC, ['diff', '--name-only', `${seed2}..HEAD`]) === 'src/writer-c.js', 'writer C changed only its own file on the new base');
    // each writer descends from ITS recorded base; A was never silently rebased onto the moved base.
    must(gitOk(root, ['merge-base', '--is-ancestor', seed1, hA1]), 'A descends from its recorded base');
    must(gitOk(root, ['merge-base', '--is-ancestor', seed1, hB2]), 'B descends from its recorded base');
    must(gitOk(root, ['merge-base', '--is-ancestor', seed2, hC1]), 'C descends from the changed base');
    must(!gitOk(root, ['merge-base', '--is-ancestor', seed2, hA1]), 'writer A was NOT silently rebased onto the moved base');
    const reeval = driveRecord({
      drive: 'exact bases + owner modifications re-evaluated after a material base change',
      environment: envOf({ seed1, seed2 }),
      invocation: 'addWorktree x3 -> commits -> main moves -> fresh session + owner modification',
      expected: 'exact base per session; per-writer scope; no silent rebase',
      observed: { bases: { A: snapA.base, B: snapB.base, C: snapC.base }, heads: { A: hA1, B: hB2, C: hC1 }, silentRebase: false },
      terminal: 're-evaluated before final integration',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-337-bases-reeval.json', reeval);
    must(reloaded.observed.bases.C === seed2 && reloaded.observed.silentRebase === false, 'the re-evaluation record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:355] Inspect real case selection and result scope BEFORE calling shared contracts and
// integration order verified — pending inspection, packet narrowing, topological one-at-a-time.
it(title('355', 'Scope-inspection record: real case selection + result scope for shared contracts/integration order inspected before calling it verified.'), { timeout: 60_000 }, async () => {
  identity('355');
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('scope-mission');
    const m = await ensureMission(root, 'sess-scope-owner');
    const built = await buildGraph(root, m.missionId, { tasks: 3, sentence: SENTENCES['355'], paths: ['src/shared-contract.js', 'src/integration-order.js', 'src/integration-final.js'] });
    const { g, graphMod, taskIds, acIds } = built;
    // BEFORE any verification: every task pending, the ready set names ONLY the chain root.
    must(Object.values(g.state.tasks).every((t) => t.status === 'pending'), 'inspection happens before anything is called verified');
    const ready0 = g.readySet().map((t) => t.id);
    must(JSON.stringify(ready0) === JSON.stringify([taskIds[0]]), `integration order starts at the chain root: ${JSON.stringify(ready0)}`);
    // real case selection: the assignment packet narrows to this task's requirement + unverified ACs.
    const { hooks } = await missionRuntime();
    const p1 = hooks.deriveAssignmentPacket(root, m.missionId, g, g.state.tasks[taskIds[1]]);
    must(p1 && p1.anchors.length === 1 && p1.anchors[0].startsWith('R-1'), `packet anchors: ${JSON.stringify(p1 && p1.anchors)}`);
    must(p1.proof.includes('AC-2') && p1.proof.includes('AC for task 2'), `packet proof names the UNVERIFIED AC: ${p1.proof}`);
    await kill('integrating task 2 before its dependency task 1 is verified', () => {
      const ready = g.readySet().map((t) => t.id);
      if (!ready.includes(taskIds[1])) throw new Error(`task 2 is not ready while task 1 is unverified (ready: ${JSON.stringify(ready)}) — the order gate refuses`);
    });
    // verify the chain through the real evidence road, one at a time; the ready set advances.
    const readyOrder = [ready0];
    for (let i = 0; i < 3; i += 1) {
      const gCur = await graphMod.loadGraph({ projectRoot: root, missionId: m.missionId });
      must(gCur.recordEvidence(acIds[i], { kind: 'test', ref: `b39-lane5 355 case selection: ${taskIds[i]} targeted drive (${['shared contract', 'integration order', 'integration final'][i]})`, command: 'npx vitest run tests/trace/b39/lane5-subagent-c.test.js', producer: { engine: 'claude', session: sessionDigest('sess-scope-owner') }, status: 'completed', missionId: m.missionId, taskId: taskIds[i] }), `AC ${i + 1} verified`);
      const saved = await graphMod.persistGraph(gCur, { projectRoot: root, missionId: m.missionId });
      must(saved && saved.ok, `persistGraph ${i + 1} ok`);
      const g2 = await graphMod.loadGraph({ projectRoot: root, missionId: m.missionId });
      const ready = g2.readySet().map((t) => t.id);
      readyOrder.push(ready);
      const expected = i < 2 ? [taskIds[i + 1]] : [];
      must(JSON.stringify(ready) === JSON.stringify(expected), `ready set after verifying task ${i + 1}: ${JSON.stringify(ready)}`);
      if (i === 2) {
        const p3 = hooks.deriveAssignmentPacket(root, m.missionId, g2, g2.state.tasks[taskIds[2]]);
        must(p3.proof === '', 'after the last AC is verified the packet proof empties — nothing unverified remains in scope');
      }
    }
    const artifact = driveRecord({
      drive: 'real case selection + result scope inspected before calling the shared contracts verified',
      environment: envOf(),
      invocation: 'deriveAssignmentPacket + readySet between each recordEvidence/persist/reload',
      expected: 'pending inspection first; dependency-first integration order; packet narrows as ACs verify',
      observed: { caseSelection: acIds.map((ac, i) => ({ ac, ref: `${taskIds[i]} targeted drive` })), resultScope: readyOrder, packetBefore: p1, pendingAtInspection: true },
      terminal: 'inspected',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-355-scope-inspection.json', artifact);
    must(JSON.stringify(reloaded.observed.resultScope[0]) === JSON.stringify([taskIds[0]]) && reloaded.observed.pendingAtInspection === true, 'the scope-inspection record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:356] Match the behavior of coordinated write ownership and dependencies to its baseline —
// the recorded handoff evidence must reproduce field-by-field, and the dependent is admitted only
// after the upstream AC landed.
it(title('356', 'Baseline-match record for coordinated write ownership/dependencies; real drive matched to recorded baseline.'), { timeout: 90_000 }, async () => {
  identity('356');
  const tracker = makeTmpTracker();
  try {
    // baseline: the handoff record without the dependency chain.
    const rootA = tracker.dir('handoff-base');
    const mA = await ensureMission(rootA, 'sess-handoff');
    const baseline = await handoffDrive(rootA, mA.missionId, 'sess-handoff');
    // candidate: the same coordination WITH the dependency chain (owner AC verified before re-admission).
    const rootB = tracker.dir('handoff-cand');
    const mB = await ensureMission(rootB, 'sess-handoff-2');
    const candidate = await handoffDrive(rootB, mB.missionId, 'sess-handoff-2', { withDeps: true });
    must(handoffProjection(baseline.ev) === handoffProjection(candidate.ev), `the candidate drive matched the recorded baseline field-by-field:\n  baseline ${handoffProjection(baseline.ev)}\n  candidate ${handoffProjection(candidate.ev)}`);
    must(baseline.ev.sameFileConflictsDenied.length === 1 && baseline.ev.sameFileConflictsDenied[0].owner === 'owner-w' && baseline.ev.sameFileConflictsDenied[0].file === 'src/shared.js', 'the baseline records the serialized handoff');
    must(baseline.ev.queueWaits.items.length === 1 && baseline.ev.queueWaits.items[0].owner === 'owner-w' && baseline.ev.queueWaits.items[0].reason === 'file-conflict' && Number.isFinite(baseline.ev.queueWaits.items[0].waitMs), 'the wait is measured on the real journal, never estimated');
    // dependency-aware admission on the candidate: owner end -> upstream AC evidence -> dependent admitted.
    const all = await readAllEvents(rootB, mB.missionId);
    const ownerEnd = all.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'owner-w');
    const acUpd = all.find((e) => e.kind === 'ac.update' && e.data && e.data.evidence);
    const dep2Row = candidate.ev.dispatchRows.find((r) => r.toolUseId === 'dep-w2');
    must(ownerEnd && acUpd && dep2Row, 'all ordering anchors present');
    must(ownerEnd.ts <= acUpd.ts && acUpd.ts <= dep2Row.startedAt, `dependent work admitted only after owner end (${ownerEnd.ts}) and the upstream AC evidence (${acUpd.ts}): dep started ${dep2Row.startedAt}`);
    const artifact = driveRecord({
      drive: 'coordinated write ownership + dependencies matched to its recorded baseline',
      environment: envOf(),
      invocation: 'handoffDrive(baseline) vs handoffDrive(candidate with dependency chain)',
      expected: 'field-by-field match; dependent admitted only after owner end + upstream AC evidence',
      observed: { baseline: JSON.parse(handoffProjection(baseline.ev)), candidateDeps: { ownerEndTs: ownerEnd.ts, acUpdateTs: acUpd.ts, dependentStartedAt: dep2Row.startedAt, evidenceTs: candidate.evidenceTs }, waitMs: baseline.ev.queueWaits.items[0].waitMs },
      terminal: 'matched',
    });
    const { reloaded } = persistRecord(rootB, 'b39-lane5-356-ownership-baseline.json', artifact);
    must(reloaded.observed.candidateDeps.acUpdateTs >= reloaded.observed.candidateDeps.ownerEndTs, 'the baseline-match record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:358] Recheck accepted proof for coordinated write ownership and dependencies after a
// corrective change — the corrected file set governs; the stale denial is never re-cited.
it(title('358', 'Inject a corrective change to coordinated-write inputs, then RE-RUN the ownership verification; fresh logs replace the invalidated result.'), { timeout: 60_000 }, async () => {
  identity('358');
  const { goal } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    // accepted proof on mission A: the dependent is denied by owner 'own-a' holding src/shared.js.
    const rootA = tracker.dir('own-a');
    const mA = await ensureMission(rootA, 'sess-own-a');
    const stA = { projectRoot: rootA, missionId: mA.missionId, sessionKey: 'sess-own-a', now: Date.now() };
    await goal.dispatchStart({ ...stA, toolUseId: 'own-a', description: 'owner holds the old file', files: ['src/shared.js'] });
    const dA = await goal.dispatchStart({ ...stA, toolUseId: 'dep-a', description: 'dependent on the old file', files: ['src/shared.js'] });
    must(dA.fileConflict === true && dA.owner === 'own-a', 'accepted proof recorded: the denial names its owner');
    const evA = scheduleEvidence({ projectRoot: rootA, missionId: mA.missionId });
    must(evA.sameFileConflictsDenied.length === 1 && evA.sameFileConflictsDenied[0].toolUseId === 'dep-a', 'the accepted denial row exists on mission A');

    // corrective change: the owner's declared file set is corrected to src/shared-v2.js.
    // RE-RUN the verification on a fresh mission with the corrected inputs: fresh rows only.
    const rootB = tracker.dir('own-b');
    const mB = await ensureMission(rootB, 'sess-own-b');
    const stB = { projectRoot: rootB, missionId: mB.missionId, sessionKey: 'sess-own-b', now: Date.now() };
    const b1 = await goal.dispatchStart({ ...stB, toolUseId: 'own-b', description: 'corrected owner file set', files: ['src/shared-v2.js'] });
    const b2 = await goal.dispatchStart({ ...stB, toolUseId: 'dep-b', description: 'dependent on the corrected file', files: ['src/shared-v2.js'] });
    must(b1.ok && b2.fileConflict === true && b2.owner === 'own-b' && b2.file === 'src/shared-v2.js', `the corrected ownership governs: ${JSON.stringify({ b1: b1.ok, b2 })}`);
    const b3 = await goal.dispatchStart({ ...stB, toolUseId: 'dep-old', description: 'dependent on the OLD file', files: ['src/shared.js'] });
    must(b3.ok && !b3.fileConflict, 'the old file has no owner under the corrected inputs — no stale denial is replayed');
    await goal.dispatchEnd({ projectRoot: rootB, missionId: mB.missionId, toolUseId: 'own-b', status: 'completed', sessionKey: 'sess-own-b' });
    const b4 = await goal.dispatchStart({ ...stB, toolUseId: 'dep-b2', description: 'dependent re-admitted after owner end', files: ['src/shared-v2.js'] });
    must(b4.ok && !b4.fileConflict, 'the corrected handoff completes');
    const evB = scheduleEvidence({ projectRoot: rootB, missionId: mB.missionId });
    must(evB.sameFileConflictsDenied.length === 1 && evB.sameFileConflictsDenied[0].toolUseId === 'dep-b' && evB.sameFileConflictsDenied[0].file === 'src/shared-v2.js' && evB.sameFileConflictsDenied[0].owner === 'own-b', `fresh denial rows only: ${JSON.stringify(evB.sameFileConflictsDenied)}`);
    must(!evB.dispatchRows.some((r) => r.toolUseId === 'dep-a' || (r.denial && r.denial.owner === 'own-a')), 'the stale pre-correction row is not cited anywhere in the fresh evidence');
    must(evB.dispatchRows.every((r) => ['own-b', 'dep-b', 'dep-old', 'dep-b2'].includes(r.toolUseId)), `every fresh row belongs to the re-run: ${evB.dispatchRows.map((r) => r.toolUseId).join(', ')}`);
    await kill('citing the stale pre-correction denial (dep-a/own-a) as the current ownership proof', () => {
      if (evB.dispatchRows.some((r) => r.toolUseId === 'dep-a')) return;
      throw new Error('the fresh record carries no dep-a row — the stale governance was replaced, not reused');
    });
    const artifact = driveRecord({
      drive: 'coordinated write ownership rechecked after the corrective (file-set) change',
      environment: envOf(),
      invocation: 'mission A accepted denial -> corrected inputs -> fresh mission B re-run',
      expected: 'fresh denial names the corrected owner/file; no stale row cited',
      observed: { acceptedBefore: evA.sameFileConflictsDenied, freshAfter: evB.sameFileConflictsDenied, staleCited: false, rows: evB.dispatchRows.map((r) => r.toolUseId) },
      terminal: 'rechecked',
    });
    const { reloaded } = persistRecord(rootB, 'b39-lane5-358-ownership-recheck.json', artifact);
    must(reloaded.observed.staleCited === false && reloaded.observed.freshAfter[0].file === 'src/shared-v2.js', 'the recheck artifact persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:360] Reevaluate one canonical shared update followed by valid dependent work if material
// inputs change before final integration — the canonical target moves; each cycle stays ordered.
it(title('360', 'Change a material input (shared update target) and re-evaluate one-canonical-update-then-dependent-work; updated record asserted.'), { timeout: 60_000 }, async () => {
  identity('360');
  const { goal } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('canonical-mission');
    const m = await ensureMission(root, 'sess-canonical');
    const cycles = [];
    const canonicalCycle = async (n, target, marker) => {
      const st = { projectRoot: root, missionId: m.missionId, sessionKey: 'sess-canonical', now: Date.now() };
      const o = await goal.dispatchStart({ ...st, now: Date.now(), toolUseId: `canon-${n}`, description: `canonical update of ${target}`, files: [target] });
      must(o.ok && !o.fileConflict, `canonical owner admitted on ${target}`);
      const d = await goal.dispatchStart({ ...st, now: Date.now(), toolUseId: `dep-${n}`, description: `dependent write to ${target}`, files: [target] });
      must(d.fileConflict === true && d.owner === `canon-${n}` && d.file === target, `the dependent is serialized behind the canonical owner (got ${JSON.stringify(d)})`);
      // THE one canonical update for this target: the marker is written exactly once.
      fs.mkdirSync(path.dirname(path.join(root, target)), { recursive: true });
      fs.writeFileSync(path.join(root, target), `${marker}\n`);
      await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: `canon-${n}`, status: 'completed', sessionKey: 'sess-canonical' });
      const d2 = await goal.dispatchStart({ ...st, now: Date.now(), toolUseId: `dep2-${n}`, description: `valid dependent work on ${target}`, files: [target] });
      must(d2.ok && !d2.fileConflict, `valid dependent work admitted after the canonical owner ended (got ${JSON.stringify(d2)})`);
      const consumed = fs.readFileSync(path.join(root, target), 'utf8');
      must(consumed === `${marker}\n`, `the dependent consumed the canonical update (${consumed.trim()})`);
      await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: `dep2-${n}`, status: 'completed', sessionKey: 'sess-canonical' });
      return { cycle: n, target, marker };
    };
    // cycle 1: the original canonical target.
    cycles.push(await canonicalCycle(1, 'src/shared.js', 'UKIT_SHARED_MARKER_V1'));
    // material input change before final integration: the canonical target itself moves.
    cycles.push(await canonicalCycle(2, 'src/shared-v2.js', 'UKIT_SHARED_MARKER_V2'));
    // each target still holds exactly its one canonical update — the first was never rewritten.
    must(fs.readFileSync(path.join(root, 'src/shared.js'), 'utf8') === 'UKIT_SHARED_MARKER_V1\n', 'target 1 kept its single canonical update');
    must(fs.readFileSync(path.join(root, 'src/shared-v2.js'), 'utf8') === 'UKIT_SHARED_MARKER_V2\n', 'the changed target got exactly its own canonical update');
    // journal ordering per cycle: denial before owner end; dependent admitted after the owner ended.
    const ev = scheduleEvidence({ projectRoot: root, missionId: m.missionId });
    for (const c of cycles) {
      const owner = ev.dispatchRows.find((r) => r.toolUseId === `canon-${c.cycle}`);
      const dep = ev.dispatchRows.find((r) => r.toolUseId === `dep-${c.cycle}`);
      const dep2 = ev.dispatchRows.find((r) => r.toolUseId === `dep2-${c.cycle}`);
      must(dep.denial && dep.denial.reason === 'file-conflict' && dep.denial.owner === `canon-${c.cycle}`, `cycle ${c.cycle}: denial recorded`);
      must(dep.startedAt < owner.endedAt && dep2.startedAt >= owner.endedAt, `cycle ${c.cycle} ordering: dependent denied before owner end (${dep.startedAt} < ${owner.endedAt}), re-admitted after (${dep2.startedAt})`);
    }
    await kill('rewriting the canonical target a second time under the changed inputs', () => {
      const content = fs.readFileSync(path.join(root, 'src/shared.js'), 'utf8');
      if (content === 'UKIT_SHARED_MARKER_V1\n') throw new Error('the first target still holds exactly its one canonical update — a second write would be duplicate canonical work');
    });
    const artifact = driveRecord({
      drive: 'one canonical shared update + valid dependent work, re-evaluated after the target moved',
      environment: envOf(),
      invocation: 'canonicalCycle(src/shared.js, V1) -> material change -> canonicalCycle(src/shared-v2.js, V2)',
      expected: 'exactly one canonical update per target; dependent work ordered after the owner',
      observed: { cycles, scheduleRows: ev.dispatchRows.map((r) => ({ id: r.toolUseId, outcome: r.outcome, denial: r.denial })) },
      terminal: 're-evaluated',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-360-canonical-reeval.json', artifact);
    must(reloaded.observed.cycles.length === 2 && reloaded.observed.cycles[1].target === 'src/shared-v2.js', 'the re-evaluation record persists');
  } finally {
    tracker.dispose();
  }
});
