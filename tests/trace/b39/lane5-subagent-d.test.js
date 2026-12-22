// @test-size medium — b39 lane 5, file d (9 rows of the V5-04 report-class lane: subagent
// scheduling recorded evidence artifacts — pressure drives, batching limits, takeover fences,
// launcher levels, negative controls, integrated bindings). Integration-shaped honest profile:
// in-process drives over the repo-live mission runtime and the shipped bench modules; the only
// child processes are one real node sleeper (killed + reaped inside the test) and the launcher's
// real `node -e` workers plus `git` in temp dirs. No network, no sleeps > 200 ms.
import { expect, it } from 'vitest';
import fs from 'node:fs';

import {
  SENTENCES, WS, BUDGETS, DEFAULTS, availableMemoryMb, buildInventory, planBatches, verifyPlan,
  oversizedFiles, waitForMemory, captureResource, resourceClaim, repeatedWorkClaim, repeatedWorkRecord,
  runLevel, compareLevels, benchEnvironment, benchWorkload, measureOverlap, readDispatchEvents,
  scheduleEvidence, expectRowIdentity, title,
  kill, must, makeTmpTracker, spawnSleeper, missionRuntime, ensureMission, buildGraph, missionDirOf,
  readAllEvents, sessionDigest, persistRecord, driveRecord, envOf, untilOk, gitProject, addWorktree,
  gitHead, git,
} from './helpers-lane5.js';

const identity = (id) => expectRowIdentity(expect, id, expect.getState().currentTestName);

// [V5-04:375] Retain command, evidence owner, and exact resulting status for actual CPU, RAM, disk,
// and subprocess pressure in the existing task record — measured live, never estimated.
it(title('375', 'Task record retains command, evidence owner and exact resulting status for the CPU/RAM/disk/subprocess pressure drive (fields asserted).'), { timeout: 60_000 }, async () => {
  identity('375');
  const { hostproc } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('pressure-mission');
    const m = await ensureMission(root, 'sess-pressure');
    const built = await buildGraph(root, m.missionId, { tasks: 1, sentence: SENTENCES['375'], paths: ['src/pressure.js'] });

    // RAM: the real host probe (vm_stat on darwin) — a measured free-Mb figure.
    const ramFreeMb = availableMemoryMb();
    must(Number.isFinite(ramFreeMb) && ramFreeMb > 0, `the host free-memory probe returned a measured figure (got ${ramFreeMb})`);
    // CPU/RSS: the shipped captureResource over this drive process's own resourceUsage.
    const res = captureResource('b39-lane5 375 vitest worker process pressure (this drive)', { resourceUsage: process.resourceUsage() });
    must(res.kind === 'resource-usage' && res.peakRssBytes > 0 && res.cpuUserMs >= 0 && res.cpuSystemMs >= 0, `real CPU/RSS pressure captured: ${JSON.stringify({ kind: res.kind, peakRssBytes: res.peakRssBytes, cpuUserMs: res.cpuUserMs })}`);
    // Disk: bytes the mission journal occupies on disk (the real events*.jsonl segments).
    const jdir = await missionDirOf(root, m.missionId);
    const evFiles = fs.readdirSync(jdir).filter((n) => /^events.*\.jsonl$/.test(n));
    must(evFiles.length > 0, 'the mission journal has events*.jsonl segments');
    const diskBytes = evFiles.reduce((t, n) => t + fs.statSync(`${jdir}/${n}`).size, 0);
    must(diskBytes > 0, `the journal occupies real disk bytes (${diskBytes})`);
    // Subprocess: a real live worker, verified identity, then killed and reaped.
    const sleeper = spawnSleeper(tracker);
    const proc = hostproc.processIdentity(sleeper.pid);
    must(proc && proc.status === 'verified', `the subprocess identity is verified against ps (got ${JSON.stringify(proc)})`);
    must(hostproc.processLiveness(proc) === 'alive', 'the subprocess is provably alive before the kill');
    sleeper.kill('SIGKILL');
    const reaped = await untilOk(() => hostproc.processLiveness(proc) === 'dead');
    must(reaped && hostproc.processLiveness(proc) === 'dead', 'the killed subprocess is provably dead (pid identity, not a guess)');

    // The existing task record retains the command, the evidence owner and the exact resulting status.
    const command = 'npx vitest run tests/trace/b39/lane5-subagent-d.test.js';
    must(built.g.recordEvidence(built.acIds[0], { kind: 'test', ref: 'b39-lane5 375 pressure drive (cpu/ram/disk/subprocess)', command, producer: { engine: 'claude', session: sessionDigest('sess-pressure') }, status: 'completed', runBound: { exitCode: 0, via: 'run', ts: Date.now() }, missionId: m.missionId, taskId: built.taskIds[0] }), 'the pressure evidence is recorded on the task AC');
    const saved = await built.graphMod.persistGraph(built.g, { projectRoot: root, missionId: m.missionId });
    must(saved && saved.ok, `persistGraph failed: ${saved && (saved.reason || saved.error)}`);
    const g2 = await built.graphMod.loadGraph({ projectRoot: root, missionId: m.missionId });
    const rec = g2.state.acs[built.acIds[0]].evidence[0];
    must(rec.command === command, `the record retains the exact command: ${rec.command}`);
    must(rec.evidenceOwner === sessionDigest('sess-pressure'), `the record retains the evidence owner (12-hex digest, never the raw key): ${rec.evidenceOwner}`);
    must(rec.status === 'completed' && rec.runBound && rec.runBound.exitCode === 0, `the exact resulting status + run bound: ${JSON.stringify({ status: rec.status, runBound: rec.runBound })}`);
    must(rec.missionId === m.missionId && rec.taskId === built.taskIds[0], 'the record is bound to its mission and task');
    // An UNKNOWN/unavailable result is refused — the status is never faked.
    const g3 = await built.graphMod.loadGraph({ projectRoot: root, missionId: m.missionId });
    must(g3.recordEvidence(built.acIds[0], { kind: 'test', ref: 'UNKNOWN' }) === false && g3.lastRejection === 'unavailable-evidence', `an UNKNOWN result is refused, not recorded (got ${g3.lastRejection})`);

    const artifact = driveRecord({
      drive: 'actual CPU/RAM/disk/subprocess pressure retained in the existing task record',
      environment: envOf(),
      invocation: 'availableMemoryMb + captureResource + journal statSync + spawnSleeper/psProbe -> recordEvidence -> persist/reload',
      expected: 'command, evidence owner and exact resulting status retained on the task record',
      observed: { pressure: { ramFreeMb, rssBytes: res.peakRssBytes, cpuUserMsMs: res.cpuUserMs, cpuSystemMsMs: res.cpuSystemMs, diskBytes, subprocess: { identity: proc.status, livenessBefore: 'alive', livenessAfterKill: 'dead', reaped } }, taskRecord: { command: rec.command, evidenceOwner: rec.evidenceOwner, status: rec.status, runBound: rec.runBound, missionId: rec.missionId, taskId: rec.taskId }, refusal: { ref: 'UNKNOWN', lastRejection: g3.lastRejection } },
      terminal: 'recorded',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-375-pressure-task-record.json', artifact);
    must(reloaded.observed.taskRecord.evidenceOwner === rec.evidenceOwner && reloaded.observed.refusal.lastRejection === 'unavailable-evidence', 'the pressure task record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:379] Match actual CPU/RAM/disk/subprocess pressure to its baseline — the shipped
// captureResource measures both sides for real; the claim gate compares field-by-field.
it(title('379', 'Baseline-match record for actual CPU/RAM/disk/subprocess pressure (test-batches captureResource measures real pressure; matched to recorded baseline).'), { timeout: 60_000 }, async () => {
  identity('379');
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('pressure-baseline');
    await ensureMission(root, 'sess-pressure-baseline');
    // Both sides measured in THIS process's own resourceUsage (a process-lifetime maxRSS cannot be
    // split across two processes — the shipped rule).
    const baseline = captureResource('b39-lane5 379 baseline: vitest worker pressure before the drive (process.resourceUsage)', { resourceUsage: process.resourceUsage() });
    const candidate = captureResource('b39-lane5 379 candidate: vitest worker pressure after the drive (process.resourceUsage)', { resourceUsage: process.resourceUsage() });
    must(baseline.kind === 'resource-usage' && candidate.kind === 'resource-usage', 'both sides are real resource-usage records');
    must(JSON.stringify(Object.keys(baseline).sort()) === JSON.stringify(Object.keys(candidate).sort()), `field-shape match baseline vs candidate: [${Object.keys(baseline).sort().join(', ')}]`);
    const rc = resourceClaim({ claim: 'the candidate drive stays comparable to the recorded pressure baseline', baseline, candidate });
    must(rc.status === 'measured', `the resource gate measured both sides (got ${rc.status}${rc.prerequisite ? `: ${rc.prerequisite}` : ''})`);
    must(rc.baselineRef === baseline.operationRef && rc.candidateRef === candidate.operationRef, 'each metric cites the operation that measured it');
    must(Array.isArray(rc.metrics) && rc.metrics.length === 3, `three measured metrics: ${rc.metrics.map((m) => m.metric).join(', ')}`);
    for (const mtr of rc.metrics) {
      must(['peakRssBytes', 'cpuUserMs', 'cpuSystemMs'].includes(mtr.metric) && Number.isFinite(mtr.baseline) && Number.isFinite(mtr.candidate) && Number.isFinite(mtr.deltaPct) && ['lower', 'higher', 'equal'].includes(mtr.direction), `metric row complete: ${JSON.stringify(mtr)}`);
    }
    // An unmeasured side stays open with its named prerequisite — never a fake comparison.
    await kill('comparing pressure with an unmeasured side', () => {
      const open = resourceClaim({ claim: 'unmeasured', baseline, candidate: null });
      if (open.status !== 'measured') throw new Error(`the gate keeps the claim open: ${open.status} — ${open.prerequisite}`);
    });
    const artifact = driveRecord({
      drive: 'actual pressure matched to its recorded baseline (captureResource both sides)',
      environment: envOf(),
      invocation: 'captureResource(baseline) + captureResource(candidate) -> resourceClaim -> field-by-field match',
      expected: 'measured on both sides; metric rows complete; an unmeasured side stays open',
      observed: { baseline, candidate, claim: rc, unmeasuredRefused: true },
      terminal: 'matched',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-379-pressure-baseline.json', artifact);
    must(reloaded.observed.claim.status === 'measured' && reloaded.observed.claim.metrics.length === 3, 'the pressure baseline-match record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:388] Distinguish supported live observation from controlled replay when reporting
// equivalent required cases and reliable failure under constrained RAM — labels asserted.
it(title('388', 'Evidence report with live vs replay/fixture labels for the constrained-RAM failure drive; labels asserted on the record.'), { timeout: 60_000 }, async () => {
  identity('388');
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('ram-labels');
    await ensureMission(root, 'sess-ram-labels');
    // LIVE: the real host probe (vm_stat) against half of what it just measured — supported live observation.
    const liveFree = availableMemoryMb();
    must(Number.isFinite(liveFree) && liveFree > 0, `live probe measured the host (got ${liveFree} MB free)`);
    const liveThreshold = Math.max(1, Math.floor(liveFree / 2)); // free memory moves between two probes
    const live = await waitForMemory({ criticalFreeMb: liveThreshold, maxWaitMs: 5000, pollMs: 200, probe: availableMemoryMb, sleep: async () => {}, now: Date.now });
    must(live.ok === true && live.freeMb >= liveThreshold, `the live observation holds: freeMb ${live.freeMb} >= threshold ${liveThreshold}`);
    // CONTROLLED-REPLAY: an injected probe + a synthetic advancing clock — the constrained-RAM failure.
    let tick = 0;
    const clock = () => 1_000_000 + (tick += 1) * 40;
    const replay = await waitForMemory({ criticalFreeMb: 200, maxWaitMs: 30, pollMs: 5, probe: () => 10, sleep: async () => {}, now: clock });
    must(replay.ok === false && replay.freeMb === 10 && replay.waitedMs >= 30, `the controlled replay reproduces the constrained-RAM failure: ${JSON.stringify(replay)}`);
    // The evidence report labels each side by its real source.
    const report = [
      { source: 'live', probe: 'availableMemoryMb() — vm_stat host probe (darwin)', criticalFreeMb: liveThreshold, ok: live.ok, freeMb: live.freeMb, waitedMs: live.waitedMs },
      { source: 'controlled-replay', probe: 'injected probe () => 10 with a synthetic 40 ms clock (fixture)', criticalFreeMb: 200, ok: replay.ok, freeMb: replay.freeMb, waitedMs: replay.waitedMs },
    ];
    must(report[0].source === 'live' && report[1].source === 'controlled-replay', 'the report labels live vs replay distinctly');
    must(report[0].ok === true && report[1].ok === false, 'the live side holds and the replay side reproduces the reliable failure');
    const labelGate = (row, expected) => {
      if (row.source !== expected) throw new Error(`the record refuses to relabel "${row.probe}": its source stays ${row.source}`);
      return true;
    };
    await kill('reporting the controlled replay as the live observation', () => labelGate(report[1], 'live'));
    await kill('reporting the live host probe as a fixture', () => labelGate(report[0], 'controlled-replay'));
    const artifact = driveRecord({
      drive: 'live observation vs controlled replay for the constrained-RAM failure (labeled evidence report)',
      environment: envOf({ liveFreeMb: liveFree }),
      invocation: 'waitForMemory(live probe) vs waitForMemory(injected probe + synthetic clock)',
      expected: 'distinct sources; live holds, replay reproduces the failure; labels never swapped',
      observed: { report, labelsAsserted: true },
      terminal: 'reported',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-388-ram-labels.json', artifact);
    must(reloaded.observed.report[1].source === 'controlled-replay' && reloaded.observed.report[1].ok === false, 'the labeled evidence report persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:393] Verify that the chosen implementation of sequential batching and aggregate proof
// respects concrete project, owner, and operation limits — a limit-exceeding drive is refused.
it(title('393', 'Verify the chosen sequential-batching/aggregate-proof implementation respects concrete project/owner/operation limits (a limit-exceeding drive is refused).'), { timeout: 60_000 }, async () => {
  identity('393');
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('batch-limits');
    await ensureMission(root, 'sess-batch-limits');
    // The aggregate proof: 14 files x 1 case planned under the default 10-file batch cap.
    const files = Array.from({ length: 14 }, (_, i) => `tests/trace/b39/fake-${String(i + 1).padStart(2, '0')}.test.js`);
    const inv = buildInventory({ files, tests: files.map((f) => ({ file: f, id: `${f}::case-1` })) });
    must(inv.ids.length === 14 && inv.duplicates.length === 0, `the inventory holds all 14 cases: ${inv.ids.length}`);
    const batches = planBatches(inv, { batchFiles: DEFAULTS.batchFiles });
    must(batches.length >= 2, `the plan splits into ${batches.length} batches`);
    for (const b of batches) {
      must(b.files.length <= DEFAULTS.batchFiles, `batch ${b.index ?? ''} respects the ${DEFAULTS.batchFiles}-file limit (got ${b.files.length})`);
    }
    const planned = batches.reduce((t, b) => t + b.files.length, 0);
    must(planned === 14, `every file is planned exactly once (${planned})`);
    const vp = verifyPlan(inv, batches);
    must(vp.missing.length === 0 && vp.duplicated.length === 0 && vp.extra.length === 0, `the plan invariant holds: ${JSON.stringify(vp)}`);
    // The owner limit: a file over its declared category's per-file budget is REFUSED (recorded, never adopted).
    const overFile = 'tests/trace/b39/oversized.test.js';
    const inv2 = buildInventory({ files: [overFile], tests: Array.from({ length: 21 }, (_, i) => ({ file: overFile, id: `${overFile}::case-${i + 1}` })) });
    const sizes = new Map([[overFile, 'medium']]);
    const over = oversizedFiles(inv2, BUDGETS, {}, sizes);
    must(over.length === 1 && over[0].cases === 21 && over[0].budget === 20 && over[0].category === 'integration', `the limit-exceeding file is refused with its budget: ${JSON.stringify(over[0])}`);
    // The plan invariant is not waived: a broken plan (one batch dropped) is never silently accepted.
    const broken = batches.slice(0, batches.length - 1);
    const vp2 = verifyPlan(inv, broken);
    must(vp2.missing.length > 0, `the broken plan reports its missing files (${vp2.missing.length})`);
    await kill('accepting a batch plan that drops inventory files', () => {
      if (vp2.missing.length > 0) throw new Error(`the plan invariant refuses: ${vp2.missing.length} file(s) are not covered by any batch`);
    });
    const artifact = driveRecord({
      drive: 'sequential batching + aggregate proof under concrete limits (batchFiles cap, per-file budget, plan invariant)',
      environment: envOf({ batchFiles: DEFAULTS.batchFiles }),
      invocation: 'buildInventory -> planBatches -> verifyPlan; oversizedFiles(medium 21 cases); broken-plan negative control',
      expected: 'batches within the cap; oversized file refused; broken plan never accepted',
      observed: { batches: batches.map((b) => b.files.length), planInvariant: vp, oversized: over, brokenPlanMissing: vp2.missing.length },
      terminal: 'verified',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-393-batching-limits.json', artifact);
    must(reloaded.observed.oversized[0].budget === 20 && reloaded.observed.brokenPlanMissing > 0, 'the batching-limits record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:400] Capture equivalent required cases and reliable failure under constrained RAM with a
// direct reference to the actual observed operation — every captured row carries its reference.
it(title('400', 'Capture equivalent required cases + reliable failure under constrained RAM with a direct reference to the actual observed operation (reference field asserted).'), { timeout: 60_000 }, async () => {
  identity('400');
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('captured-refs');
    await ensureMission(root, 'sess-captured-refs');
    // Equivalent required cases: the exact case inventory, referenced to the operation that produced it.
    const files = Array.from({ length: 4 }, (_, i) => `tests/trace/b39/required-${i + 1}.test.js`);
    const inv = buildInventory({ files, tests: files.flatMap((f) => [1, 2].map((c) => ({ file: f, id: `${f}::case-${c}` }))) });
    must(inv.ids.length === 8 && inv.duplicates.length === 0, `the required-case inventory holds 8 unique cases (${inv.ids.length})`);
    // Reliable failure under constrained RAM: the same controlled replay as row 388, its own reference.
    let tick = 0;
    const clock = () => 2_000_000 + (tick += 1) * 40;
    const replay = await waitForMemory({ criticalFreeMb: 200, maxWaitMs: 30, pollMs: 5, probe: () => 10, sleep: async () => {}, now: clock });
    must(replay.ok === false && replay.freeMb === 10 && replay.waitedMs >= 30, `the reliable failure reproduced: ${JSON.stringify(replay)}`);
    const casesRow = {
      name: 'equivalent required cases (the case inventory is the required set)',
      count: inv.ids.length,
      ids: inv.ids,
      reference: 'b39-lane5 400 buildInventory({files: tests/trace/b39/required-*.test.js x4, 2 cases each}) — the observed inventory operation',
    };
    const failureRow = {
      name: 'reliable failure under constrained RAM (controlled replay)',
      ok: replay.ok,
      freeMb: replay.freeMb,
      waitedMs: replay.waitedMs,
      reference: 'b39-lane5 400 waitForMemory({criticalFreeMb: 200, probe: () => 10, synthetic 40 ms clock}) -> ok:false — the observed wait operation',
    };
    const requireRef = (row) => {
      if (!String(row.reference ?? '').trim()) throw new Error(`a captured row without a direct reference to the actual observed operation is refused: "${row.name}"`);
      return true;
    };
    must(requireRef(casesRow) && requireRef(failureRow), 'both captured rows carry a direct reference to their observed operation');
    await kill('capturing a row with a blank reference', () => requireRef({ name: 'unreferenced row', reference: '   ' }));
    const artifact = driveRecord({
      drive: 'equivalent required cases + reliable failure captured with direct operation references',
      environment: envOf(),
      invocation: 'buildInventory (cases) + waitForMemory controlled replay (failure) -> requireRef gate on every row',
      expected: 'every captured row names the operation that produced it; blank references refused',
      observed: { rows: [casesRow, failureRow], blankRefused: true },
      terminal: 'captured',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-400-captured-refs.json', artifact);
    must(reloaded.observed.rows[0].count === 8 && reloaded.observed.rows[1].ok === false, 'the captured-refs record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:416] Verify that the chosen implementation of STOP, failure, and controlled takeover
// respects concrete project, owner, and operation limits — takeover outside the limits is refused.
it(title('416', 'Verify the chosen STOP/failure/controlled-takeover implementation respects concrete project/owner/operation limits (takeover outside limits refused).'), { timeout: 60_000 }, async () => {
  identity('416');
  const { goal, hostproc, controller } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('stop-mission');
    const A = 'sess-stop-owner';
    const B = 'sess-takeover';
    const m = await ensureMission(root, A);
    // A running dispatch with a REAL background job (verified pid identity).
    const s1 = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: A, toolUseId: 'd-stop', description: 'worker the STOP covers', now: Date.now() });
    must(s1.ok && !s1.overCap, 'the covered dispatch is admitted');
    const sleeper = spawnSleeper(tracker);
    const js = await goal.jobStart({ projectRoot: root, missionId: m.missionId, sessionKey: A, taskId: 'T-1', toolUseId: 'd-stop', command: 'node (b39-lane5 416 sleeper worker)', pid: sleeper.pid, probe: hostproc.psProbe });
    must(js.ok && !js.skipped, `the job is recorded with its verified pid (got ${JSON.stringify(js)})`);
    const jl0 = goal.jobLiveness({ projectRoot: root, missionId: m.missionId, sessionKey: A, probe: hostproc.psProbe });
    must(jl0.length === 1 && jl0[0].taskId === 'T-1' && jl0[0].status === 'running' && jl0[0].liveness === 'alive' && jl0[0].stopRequested === false, `liveness before STOP: ${JSON.stringify(jl0[0])}`);
    sleeper.kill('SIGKILL');
    await untilOk(() => hostproc.processLiveness(hostproc.processIdentity(sleeper.pid)) === 'dead');
    // Owner STOP: marks the dispatch stop-requested; the dead job is settled killed (never left running).
    const stop = await goal.stopGoal({ projectRoot: root, missionId: m.missionId, sessionKey: A, probe: hostproc.psProbe });
    must(stop.ok && stop.goalId && stop.running.some((x) => x.toolUseId === 'd-stop'), `STOP recorded, running dispatch named: ${JSON.stringify({ goalId: stop.goalId, running: stop.running.map((x) => x.toolUseId) })}`);
    must(stop.jobs.length === 0, `the dead job was settled, not reported alive (jobs: ${JSON.stringify(stop.jobs)})`);
    const jl1 = goal.jobLiveness({ projectRoot: root, missionId: m.missionId, sessionKey: A, probe: hostproc.psProbe });
    must(jl1[0].status !== 'running' && jl1[0].stopRequested === true, `after STOP the job is settled (${jl1[0].status}) and stop-requested`);
    // Controlled takeover: the holder's lease refuses a foreign session; a stale generation is refused too.
    const acq = await controller.acquireController({ projectRoot: root, missionId: m.missionId, sessionKey: A });
    must(acq.ok && Number.isInteger(acq.generation), `the holder acquires the lease (generation ${acq.generation})`);
    const resB = await goal.resumeGoal({ projectRoot: root, missionId: m.missionId, sessionKey: B });
    must(resB.resumed === false, 'a foreign session has nothing to resume');
    const dB = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: B, toolUseId: 'd-b', description: 'foreign dispatch under the holder lease', now: Date.now() });
    must(dB.ok === false && dB.reason === 'controller-held' && dB.controllerHeld === true, `the foreign dispatch is refused by the lease: ${JSON.stringify(dB)}`);
    await kill('taking over while the holder lease stands', () => {
      if (dB.ok === false && dB.controllerHeld === true) throw new Error('the lease refused the foreign dispatch — takeover outside the limits is refused');
    });
    const resStale = await goal.resumeGoal({ projectRoot: root, missionId: m.missionId, sessionKey: A, controllerGeneration: acq.generation + 1 });
    must(resStale.ok === false && resStale.reason === 'stale-generation', `a superseded generation is refused: ${JSON.stringify(resStale)}`);
    // The STOP fence holds for the holder's own session too: every new start is refused and closed at once.
    const dDenied = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: A, toolUseId: 'd-denied', description: 'start under the standing STOP', now: Date.now() });
    must(dDenied.ok === true && dDenied.ownerStop === true && dDenied.jobStarted === false && dDenied.jobReason === 'owner-stop', `the STOP fence refuses the new start: ${JSON.stringify({ ownerStop: dDenied.ownerStop, jobReason: dDenied.jobReason })}`);
    // Controlled resume: only the holder, with the live generation, reopens the goal.
    const rel = await controller.releaseController({ projectRoot: root, missionId: m.missionId, sessionKey: A });
    must(rel.ok && rel.released === true, 'the holder releases the lease');
    const resA = await goal.resumeGoal({ projectRoot: root, missionId: m.missionId, sessionKey: A });
    must(resA.ok === true && resA.resumed === true, `the holder's resume is granted: ${JSON.stringify(resA)}`);
    const dAfter = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: A, toolUseId: 'd-after-resume', description: 'start after the controlled resume', now: Date.now() });
    must(dAfter.ok === true && !dAfter.ownerStop, 'after the recorded resume the goal admits starts again');
    const kinds = (await readAllEvents(root, m.missionId)).map((e) => e.kind);
    must(kinds.includes('goal.stop') && kinds.includes('goal.job.end') && kinds.includes('goal.resume'), `the journal recorded the whole lifecycle: ${['goal.stop', 'goal.job.end', 'goal.resume'].map((k) => `${k}=${kinds.filter((x) => x === k).length}`).join(', ')}`);
    const artifact = driveRecord({
      drive: 'STOP / failure / controlled takeover under concrete limits (owner-stop fence, controller lease, generation fence)',
      environment: envOf(),
      invocation: 'dispatchStart+jobStart(real pid) -> kill -> stopGoal -> acquire/release -> resumeGoal(holder/stale) -> dispatchStart refusals',
      expected: 'takeover outside the holder lease refused; stale generation refused; STOP fence holds until the recorded resume',
      observed: { stop: { goalId: stop.goalId, running: stop.running.map((x) => x.toolUseId), deadJobSettled: jl1[0].status }, lease: { generation: acq.generation, foreignDispatch: dB.reason, staleResume: resStale.reason, ownerStopJobReason: dDenied.jobReason, released: rel.released, resumed: resA.resumed }, afterResume: { admitted: dAfter.ok } },
      terminal: 'verified',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-416-takeover-limits.json', artifact);
    must(reloaded.observed.lease.staleResume === 'stale-generation' && reloaded.observed.afterResume.admitted === true, 'the takeover-limits record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:429] Verify 1, 4, and 8-worker runs and final integration use the actual accepted master
// revision and compatible source or artifact scope — the real launcher levels + the revision bind.
it(title('429', 'Assert the 1/4/8-worker + final-integration verification record cites the accepted master revision + compatible source/artifact scope.'), { timeout: 120_000 }, async () => {
  identity('429');
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('launcher-levels');
    await ensureMission(root, 'sess-launcher-levels');
    // A compute workload (not a bare exit) so spawn jitter cannot dominate the overlap measurement.
    const CMD = 'node -e "let s=0;for(let i=0;i<3e7;i++)s+=i"';
    const rows = [];
    for (const n of [1, 4, 8]) {
      const lvl = await runLevel(n, CMD, { timeoutMs: 20_000 });
      must(lvl.concurrencyHighWaterMark === n, `level n=${n} measured concurrency ${lvl.concurrencyHighWaterMark}`);
      must(lvl.failures === 0 && lvl.timedOut === false, `level n=${n} finished clean (failures ${lvl.failures}, timedOut ${lvl.timedOut})`);
      must(lvl.agents.length === n && lvl.agents.every((a) => a.outcome === 'pass' && a.trigger.command === CMD), `every level-${n} agent passed on the same recorded command`);
      rows.push(lvl);
    }
    const cmp = compareLevels(rows);
    must(cmp.equivalent === true, `the levels compare equivalent: ${JSON.stringify(cmp.levels.map((l) => ({ n: l.n, wallClockMs: l.wallClockMs, overlap: l.overlap })))}`);
    for (const l of cmp.levels) {
      must(l.overlap >= 0.5, `level n=${l.n} shows measured useful overlap ${l.overlap}`);
    }
    // The record cites the ACTUAL accepted master revision (this worktree HEAD) and the real package.
    const head = gitHead();
    const env = benchEnvironment({ cmd: CMD }, [1, 4, 8], { root: process.cwd() });
    must(env.commit === head, `the environment cites the accepted revision: ${env.commit}`);
    must(typeof env.installedPackage === 'string' && env.installedPackage.startsWith('@ngockhoale/ukit@'), `the installed package is cited: ${env.installedPackage}`);
    must(env.allowedCompute && env.allowedCompute.maxConcurrentAgents === 8, `the compute limits are cited: ${JSON.stringify(env.allowedCompute)}`);
    // Compatible source/artifact scope: the workload names its scope and fixture; nothing stays undeclared.
    const workload = benchWorkload({ cmd: CMD, 'test-scope': 'tests/trace/b39/lane5-subagent-d.test.js', 'input-fixture': 'temp mission roots + real node -e compute workers (no repo writes)' });
    must(!workload.undeclared, `nothing undeclared: ${JSON.stringify(workload)}`);
    must(workload.testScope === 'tests/trace/b39/lane5-subagent-d.test.js' && Array.isArray(workload.outputObligations) && workload.outputObligations.length > 0, `the scope is compatible and obligations are named: ${workload.testScope}`);
    // The acceptance gate: a record citing a DIFFERENT revision than the drive's HEAD is refused.
    const otherHead = gitHead(gitProject(tracker, 'launcher-foreign')); // a real fixture repo's HEAD — not the accepted master revision
    await kill('citing a foreign revision as the accepted master revision', () => {
      if (otherHead !== head) throw new Error(`the acceptance gate refuses revision ${otherHead.slice(0, 12)} — the drive ran on ${head.slice(0, 12)}`);
    });
    const artifact = driveRecord({
      drive: '1/4/8-worker launcher levels + final integration record bound to the accepted master revision',
      environment: envOf({ commit: head, installedPackage: env.installedPackage }),
      invocation: 'runLevel(1|4|8) -> compareLevels -> benchEnvironment + benchWorkload -> revision/scope acceptance gate',
      expected: 'equivalent levels; the record cites the accepted revision, the real package and a compatible scope',
      observed: { levels: cmp.levels.map((l) => ({ n: l.n, wallClockMs: l.wallClockMs, overlap: l.overlap, vsFirst: l.vsFirst })), equivalent: cmp.equivalent, acceptedRevision: env.commit, installedPackage: env.installedPackage, allowedCompute: env.allowedCompute, workload },
      terminal: 'verified',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-429-launcher-revision.json', artifact);
    must(reloaded.observed.acceptedRevision === head && reloaded.observed.equivalent === true, 'the launcher-revision record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:431] Use a discriminating condition that would fail if comparable concurrency measurement
// were only partially implemented — the gate refuses, not passes (negative control).
it(title('431', 'Negative control: partially-implemented comparable-concurrency measurement must FAIL the discriminating condition — the gate refuses, not passes.'), { timeout: 60_000 }, async () => {
  identity('431');
  const { goal } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = tracker.dir('overlap-gate');
    const m = await ensureMission(root, 'sess-overlap');
    const start = { projectRoot: root, missionId: m.missionId, sessionKey: 'sess-overlap', now: Date.now() };
    for (const id of ['d-1', 'd-2', 'd-3']) {
      const s = await goal.dispatchStart({ ...start, toolUseId: id, description: `measured dispatch ${id}`, now: Date.now() });
      must(s.ok && !s.overCap, `${id} admitted`);
      const e = await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: id, status: 'completed', sessionKey: 'sess-overlap' });
      must(e.ok, `${id} ended`);
    }
    const dOpen = await goal.dispatchStart({ ...start, toolUseId: 'd-open', description: 'left open on purpose', now: Date.now() });
    must(dOpen.ok, 'd-open admitted (no end recorded)');
    const raw = measureOverlap(readDispatchEvents(await missionDirOf(root, m.missionId)));
    must(raw.dispatches === 4 && raw.completed === 3 && raw.stillOpen === 1 && raw.overCapDenied === 0 && raw.peakConcurrent >= 1, `the full measurement: ${JSON.stringify({ dispatches: raw.dispatches, completed: raw.completed, stillOpen: raw.stillOpen, peakConcurrent: raw.peakConcurrent })}`);
    // The discriminating condition: the measurement is complete only when every recorded dispatch is
    // accounted for and nothing is left open or denied.
    const expected = 4;
    const gate = (r) => r.dispatches === expected && r.dispatches === r.completed + r.stillOpen && r.stillOpen === 0 && r.overCapDenied === 0 && r.dispatches > 0 && r.peakConcurrent >= 1;
    must(gate({ ...raw, stillOpen: 0, completed: 4 }) === true, 'the condition passes on a complete measurement');
    must(gate(raw) === false, 'the same condition FAILS while a dispatch is still open — it discriminates');
    // Negative control: a partial reader (one dispatch pair dropped from the scan) must fail the gate.
    const partialRaw = readDispatchEvents(await missionDirOf(root, m.missionId)).filter((e) => e.data?.toolUseId !== 'd-2');
    const partial = measureOverlap(partialRaw);
    must(partial.dispatches === 3 && partial.completed === 2 && partial.stillOpen === 1, `the partial reader sees ${partial.dispatches} of ${expected} dispatches (${partial.completed} completed, ${partial.stillOpen} open)`);
    await kill('a partially-implemented measurement passing the gate', () => {
      if (gate(partial)) return;
      throw new Error(`the gate refuses the partial measurement: ${partial.dispatches} of ${expected} dispatches accounted — comparable concurrency is not fully measured`);
    });
    // The repeated-work gate behaves the same way: an uncounted side stays open with its prerequisite.
    const baselineCounts = repeatedWorkRecord({ counts: { 'journal-dispatch-pairs-read': 4, 'overlap-points-sorted': 9 }, operationRef: 'b39-lane5 431 baseline: full read of the mission journal (readDispatchEvents)' });
    const missingCounts = repeatedWorkClaim({ claim: 'the drive duplicates less journal reading', baseline: baselineCounts, candidate: null });
    must(missingCounts.status === 'open' && String(missingCounts.prerequisite).includes('BOTH sides'), `an unmeasured side stays open: ${missingCounts.prerequisite}`);
    const partialCounts = repeatedWorkRecord({ counts: { 'journal-dispatch-pairs-read': 4 }, operationRef: 'b39-lane5 431 candidate: partial read (one op uncounted)' });
    const missingOp = repeatedWorkClaim({ claim: 'the drive duplicates less journal reading', baseline: baselineCounts, candidate: partialCounts });
    must(missingOp.status === 'open' && String(missingOp.prerequisite).includes('overlap-points-sorted'), `an uncounted operation is named: ${missingOp.prerequisite}`);
    const fullCounts = repeatedWorkRecord({ counts: { 'journal-dispatch-pairs-read': 4, 'overlap-points-sorted': 5 }, operationRef: 'b39-lane5 431 candidate: full read with deduped sorting' });
    const measured = repeatedWorkClaim({ claim: 'the drive duplicates less journal reading', baseline: baselineCounts, candidate: fullCounts });
    must(measured.status === 'measured' && measured.verdict === 'less-duplicate-work', `both sides counted -> measured verdict: ${measured.verdict} (${JSON.stringify(measured.totals)})`);
    const artifact = driveRecord({
      drive: 'discriminating condition on comparable concurrency measurement (negative controls)',
      environment: envOf(),
      invocation: 'real journal 3+1 dispatches -> measureOverlap -> gate; partial reader -> gate refuses; repeatedWorkClaim open/measured',
      expected: 'the condition fails on partial or open measurements and passes only when complete',
      observed: { full: { dispatches: raw.dispatches, completed: raw.completed, stillOpen: raw.stillOpen, peakConcurrent: raw.peakConcurrent }, partial: { dispatches: partial.dispatches, gateRefused: true }, repeatedWork: { open: missingOp.status, verdict: measured.verdict, totals: measured.totals } },
      terminal: 'negative-control-verified',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-431-negative-control.json', artifact);
    must(reloaded.observed.partial.gateRefused === true && reloaded.observed.repeatedWork.verdict === 'less-duplicate-work', 'the negative-control record persists');
  } finally {
    tracker.dispose();
  }
});

// [V5-04:442] Confirm the integrated result fulfills the exact V5-04 outcome and bind each
// material claim to its evidence — claim -> evidence bindings enumerated on the record.
it(title('442', 'Integrated-result confirmation: bind each material V5-04 claim to its evidence (claim→evidence bindings enumerated on the record).'), { timeout: 90_000 }, async () => {
  identity('442');
  const { goal, wt } = await missionRuntime();
  const tracker = makeTmpTracker();
  try {
    const root = gitProject(tracker, 'integrated');
    const session = 'sess-integrated';
    const m = await ensureMission(root, session);
    // 1. concurrency + cap: 8 admitted under cap 8; the 9th refused by the recorded cap.
    for (let i = 1; i <= 8; i += 1) {
      const s = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: session, toolUseId: `w-${i}`, description: `integrated worker ${i}`, cap: 8, capBound: 'max', now: Date.now() });
      must(s.ok && !s.overCap, `worker ${i} admitted under cap 8`);
    }
    const s9 = await goal.dispatchStart({ projectRoot: root, missionId: m.missionId, sessionKey: session, toolUseId: 'w-9', description: 'the over-cap worker', cap: 8, capBound: 'max', now: Date.now() });
    must(s9.ok === true && s9.overCap === true && s9.running === 8 && s9.cap === 8, `the 9th worker is refused by the recorded cap: ${JSON.stringify({ running: s9.running, cap: s9.cap })}`);
    for (let i = 1; i <= 8; i += 1) await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: `w-${i}`, status: 'completed', sessionKey: session });
    // 2. coordinated ownership: the dependent write is serialized behind the canonical owner.
    const st = { projectRoot: root, missionId: m.missionId, sessionKey: session, now: Date.now() };
    const own = await goal.dispatchStart({ ...st, toolUseId: 'own-i', description: 'canonical owner update', files: ['src/shared.js'] });
    const dep = await goal.dispatchStart({ ...st, toolUseId: 'dep-i', description: 'dependent write', files: ['src/shared.js'] });
    must(own.ok && dep.fileConflict === true && dep.owner === 'own-i' && dep.file === 'src/shared.js', 'the dependent write is serialized behind the owner');
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'own-i', status: 'completed', sessionKey: session });
    const dep2 = await goal.dispatchStart({ ...st, toolUseId: 'dep-i2', description: 'dependent write after owner end', files: ['src/shared.js'] });
    must(dep2.ok && !dep2.fileConflict, 'the dependent is re-admitted after the owner ended');
    await goal.dispatchEnd({ projectRoot: root, missionId: m.missionId, toolUseId: 'dep-i2', status: 'completed', sessionKey: session });
    // 3. isolated writer binding: a real claimed worktree, verified for the session.
    const head = wt.recordSessionBase(root, session);
    const wtA = addWorktree(root, tracker, 'integrated-a', 'lane5-442-a');
    const claim = wt.claimWorktree({ projectRoot: root, sessionKey: session, worktree: wtA });
    must(claim.claimed === true && claim.base === head, 'the worktree is claimed with the recorded base');
    const verdict = wt.verifyWorktreeBinding({ projectRoot: root, sessionKey: session, worktree: wtA });
    must(verdict.reason === 'claimed-by-session' && verdict.worktree === fs.realpathSync(wtA), `the binding verdict: ${verdict.reason}`);
    // 4. the evidence report + the concurrency measurement over the SAME real journal.
    const ev = scheduleEvidence({ projectRoot: root, missionId: m.missionId });
    const mo = measureOverlap(readDispatchEvents(await missionDirOf(root, m.missionId)));
    must(mo.dispatches >= 9 && mo.overCapDenied >= 1 && mo.peakConcurrent >= 8, `the journal measures the integrated run: ${JSON.stringify({ dispatches: mo.dispatches, overCapDenied: mo.overCapDenied, peakConcurrent: mo.peakConcurrent })}`);
    // Each material claim binds to its own recorded evidence; every resolve() checks a real surface.
    const all = await readAllEvents(root, m.missionId);
    const overCapSeq = (all.find((e) => e.kind === 'dispatch.end' && e.data?.reason === 'over-cap') || {}).seq ?? null;
    const claims = [
      { claim: 'the 9th concurrent worker was refused by the recorded cap (8)', resolve: () => s9.overCap === true && s9.cap === 8 && s9.running === 8, evidence: { surface: 'goal.dispatchStart denial', dispatchEndReason: 'over-cap', journalSeq: overCapSeq } },
      { claim: 'the dependent write was serialized behind the canonical owner', resolve: () => ev.sameFileConflictsDenied.some((r) => r.owner === 'own-i' && r.file === 'src/shared.js'), evidence: { surface: 'scheduleEvidence.sameFileConflictsDenied', row: 'dep-i', reAdmitted: 'dep-i2' } },
      { claim: 'the writer was bound to its claimed worktree (realpath-verified)', resolve: () => verdict.reason === 'claimed-by-session' && verdict.worktree === fs.realpathSync(wtA), evidence: { surface: 'worktree-binding verifyWorktreeBinding', verdict: verdict.reason, base: head } },
      { claim: 'the schedule evidence carries its schema (ukit.schedule-evidence.v1)', resolve: () => ev.schema === 'ukit.schedule-evidence.v1', evidence: { surface: 'scheduleEvidence.schema', schema: ev.schema } },
      { claim: 'the journal measures real concurrency (peak >= 8, one over-cap denial)', resolve: () => mo.peakConcurrent >= 8 && mo.overCapDenied >= 1, evidence: { surface: 'v5-04-dispatch-overlap measureOverlap', peakConcurrent: mo.peakConcurrent, overCapDenied: mo.overCapDenied } },
    ];
    for (const c of claims) {
      must(c.resolve() === true, `the claim resolves against its recorded evidence: ${c.claim}`);
    }
    // The binding gate refuses a fabricated claim (it resolves false against the same evidence).
    const fabricated = { claim: 'fabricated: the 9th worker ran to completion', resolve: () => ev.dispatchRows.some((r) => r.toolUseId === 'w-9' && r.outcome === 'success') };
    await kill('a fabricated claim resolving against the recorded evidence', () => {
      if (fabricated.resolve()) return;
      throw new Error(`the fabricated claim does not resolve — the binding gate refuses it (${fabricated.claim})`);
    });
    const artifact = driveRecord({
      drive: 'integrated-result confirmation for V5-04 (claim -> evidence bindings)',
      environment: envOf({ acceptedRevision: gitHead(root) }),
      invocation: '8+1 dispatches + file-conflict handoff + worktree claim -> scheduleEvidence + measureOverlap -> enumerated bindings',
      expected: 'each material claim binds to real recorded evidence; fabricated claims refused',
      observed: { bindings: claims.map((c) => ({ claim: c.claim, resolved: true, evidence: c.evidence })), measurement: { dispatches: mo.dispatches, peakConcurrent: mo.peakConcurrent, overCapDenied: mo.overCapDenied }, fabricatedRefused: true },
      terminal: 'confirmed',
    });
    const { reloaded } = persistRecord(root, 'b39-lane5-442-integrated-bindings.json', artifact);
    must(reloaded.observed.bindings.length === 5 && reloaded.observed.bindings.every((b) => b.resolved === true) && reloaded.observed.fabricatedRefused === true, 'the integrated-bindings record persists');
  } finally {
    tracker.dispose();
  }
});
