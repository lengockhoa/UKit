// b42 lane 3 — evidence file B (rows 11-20 of the lane in lane order).
// Grammar (batch brief): exactly one driving it() per row, keyed by full item id through rowTitle;
// every it() drives the real entry points named in the pool plan and records a long-lived evidence
// artifact under docs/release/evidence/ as v5-batch42-lane3-<V5-XX>-<NNN>.json. node:test only.
import { describe, it, afterEach } from '../nodeTestCompat.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { runFeedback } from '../../../src/cli/commands/feedback.js';
import { resolveStage } from '../../../src/core/observability/emit/config.js';
import * as speed from '../../../scripts/bench/speed-compare.mjs';
import * as batches from '../../../.claude/ukit/index/test-batches.mjs';
import * as store from '../../../.claude/ukit/runtime/mission/store.mjs';
import * as journal from '../../../.claude/ukit/runtime/mission/journal.mjs';
import * as goal from '../../../.claude/ukit/runtime/mission/goal.mjs';
import * as schedule from '../../../.claude/ukit/runtime/mission/schedule.mjs';
import {
  must, SENTENCES, assertSentence, rowTitle,
  makeTmpTracker, runNodeChild, runNodeChildAsync, WORKER_CHILD_SOURCE, sha256Hex,
  callFeedback, captureConsole, writeCodexShim, makeSolProj, modUrl,
  recordEvidence, readEvidence, gitCommit, hostId,
  MISSION_STORE_ENTRY, MISSION_JOURNAL_ENTRY, MISSION_GOAL_ENTRY,
} from './helpers-lane3.js';

const r2 = (x) => Math.round(Number(x) * 1000) / 1000;
const fidOf = (stateText) => {
  const m = /"id":"(R-[0-9a-f]{6,16})"/.exec(stateText);
  return m ? m[1] : null;
};

describe('b42 lane3 suite evidence — file B (V5-01 tail + V5-04 rows)', () => {
  let tracker;
  afterEach(() => { if (tracker) { tracker.teardown(); tracker = undefined; } });

  it(rowTitle('V5-01:420', SENTENCES['V5-01:420'], 'driven: the four genuinely inapplicable review drives refuse with their named reasons instead of running'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-01:420', SENTENCES['V5-01:420']);
    const bound = await makeSolProj(tracker, { sessionId: 'sess-l3-420' });
    const bareRoot = tracker.tmp('b42-l3-420-bare-');
    fs.mkdirSync(path.join(bareRoot, '.ukit', 'storage'), { recursive: true });
    // (a) a root with no bound Sol task at all
    const rA = await bound.sol.runReview({ projectRoot: bareRoot, sessionId: 'sess-l3-420-bare', phase: 'final', question: 'unbound probe', evidenceText: 'probe evidence for the boundary row' });
    must(rA.status === 'failed' && rA.reason === 'no-active-task', `unbound root must refuse with no-active-task (got ${rA.status}/${rA.reason})`);
    // (b) a phase the review loop does not implement
    const rB = await bound.sol.runReview({ projectRoot: bound.root, sessionId: 'sess-l3-420', phase: 'verify', question: 'bad phase probe', evidenceText: 'probe evidence' });
    must(rB.status === 'failed' && rB.reason === 'bad-phase', `unsupported phase must refuse with bad-phase (got ${rB.status}/${rB.reason})`);
    // (c) a counter naming a finding id that was never recorded
    const rC = await bound.sol.runReview({ projectRoot: bound.root, sessionId: 'sess-l3-420', phase: 'final', question: 'unknown counter probe', evidenceText: 'probe evidence', counter: [{ id: 'R-00000000', decision: 'ACCEPTED' }] });
    must(/unknown finding id/.test(JSON.stringify(rC)), `unknown counter id must refuse with the usage reason (got ${JSON.stringify(rC).slice(0, 200)})`);
    // (d) the plan phase without any plan text
    const rD = await bound.sol.runReview({ projectRoot: bound.root, sessionId: 'sess-l3-420', phase: 'plan' });
    must(rD.status === 'failed' && rD.reason === 'empty-plan', `plan without text must refuse with empty-plan (got ${rD.status}/${rD.reason})`);
    const recorded = recordEvidence('V5-01:420', {
      item: 'V5-01:420',
      surface: '.claude/ukit/runtime/sol-review.mjs runReview driven at its four genuine boundaries over temp roots (one bound project, one bare root)',
      drove: {
        cases: [
          { case: 'no bound task on a fresh root', phase: 'final', status: rA.status, reason: rA.reason },
          { case: 'phase the loop does not implement', phase: 'verify', status: rB.status, reason: rB.reason },
          { case: 'counter naming a finding id that was never recorded', phase: 'final', status: rC.status, reason: rC.reason || null },
          { case: 'plan phase without plan text', phase: 'plan', status: rD.status, reason: rD.reason },
        ],
        scope: 'these four drives are the inapplicable cases: each refuses before any reviewer runs and nothing is recorded as a review verdict',
      },
      prerequisites: ['recorded boundary behavior for the drives this lane must not run'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-01:420').drove.cases.length === 4 && readEvidence('V5-01:420').drove.cases[0].reason === 'no-active-task', 'persisted artifact must carry the four refused boundaries');
  });

  it(rowTitle('V5-01:434', SENTENCES['V5-01:434'], 'driven: live review rounds spawn the reviewer while the unchanged round replays without one'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-01:434', SENTENCES['V5-01:434']);
    const shim = writeCodexShim(tracker, 'final-objection');
    const sp = await makeSolProj(tracker, { sessionId: 'sess-l3-434', shimDir: path.dirname(shim.file), maxRounds: 3 });
    const Q = 'Does the b42 lane3 run satisfy its recorded scope?';
    const E = 'round evidence: the lane drives and artifacts of file A are on disk';
    const gitDiff = () => String(spawnSync('git', ['-C', sp.root, 'diff', 'HEAD'], { encoding: 'utf8' }).stdout || '');
    const diffBefore = gitDiff();
    const fpBefore = sp.fingerprint();
    const r1 = await sp.runReview({ phase: 'final', question: Q, evidenceText: E });
    must(r1.status === 'done' && r1.verdict === 'CẦN SỬA' && r1.round === 1, `round 1 must be live (got ${r1.status}/${r1.verdict}/round ${r1.round})`);
    must(shim.spawns() === 1, 'round 1 must spawn the reviewer exactly once');
    const st1 = sp.readState();
    const fid = fidOf(JSON.stringify(st1));
    must(/^R-/.test(String(fid)), `the finding must carry a ledger id (got ${fid})`);
    const r2 = await sp.runReview({ phase: 'final', question: Q, evidenceText: E });
    must(r2.status === 'no-material-change', `the unchanged round must replay (got ${r2.status})`);
    must(shim.spawns() === 1, 'the replay must not spawn the reviewer');
    const r3 = await sp.runReview({ phase: 'final', question: Q, evidenceText: E, counter: [{ id: fid, decision: 'ALREADY_RESOLVED', evidence: 'the recorded worker run holds the parsed fixture across passes and the re-check on the current source confirms it' }] });
    must(r3.status === 'done' && r3.round === 2, `the counter round must be a fresh live round (got ${r3.status}/round ${r3.round})`);
    must(shim.spawns() === 2, 'the counter round must spawn the reviewer again (live, not replayed)');
    const diffAfter = gitDiff();
    must(diffAfter === diffBefore, 'the review rounds must leave the tracked sources untouched — only the review ledger state moves');
    const recorded = recordEvidence('V5-01:434', {
      item: 'V5-01:434',
      surface: '.claude/ukit/runtime/sol-review.mjs runReview with a deterministic codex PATH shim (spawn-counting) over a temp git root',
      drove: {
        liveVsReplay: {
          round1: { status: r1.status, verdict: r1.verdict, round: r1.round, reviewerSpawns: 1, live: true },
          round2: { status: r2.status, reviewerSpawns: 1, replay: true, reason: r2.reason || null },
          round3: { status: r3.status, round: r3.round, reviewerSpawns: 2, live: true, verdict: r3.verdict },
        },
        finding: { id: fid, counterDecision: 'ALREADY_RESOLVED' },
        trackedDiffUnchanged: diffAfter === diffBefore,
        fingerprint: { before: fpBefore, after: sp.fingerprint(), movedByUntrackedLedgerState: sp.fingerprint() !== fpBefore, note: 'the review loop writes its ledger state inside the project root, so the untracked-content fingerprint moves while the tracked diff stays byte-identical' },
        spawnCountsProveIt: 'the unchanged round replays with the spawn count frozen at 1; the counter round is live and moves it to 2',
      },
      prerequisites: ['a recorded live-vs-replay distinction with real spawn counts'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-01:434').drove.liveVsReplay.round2.replay === true && readEvidence('V5-01:434').drove.liveVsReplay.round3.reviewerSpawns === 2, 'persisted artifact must carry the live/replay record');
  });

  it(rowTitle('V5-01:435', SENTENCES['V5-01:435'], 'driven: the full mission closure chain runs in two real child processes with time, resource and repeated-work gates'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-01:435', SENTENCES['V5-01:435']);
    const driver = `
import { performance } from 'node:perf_hooks';
const proj = process.argv[2];
const sk = 's-b42-l3-435-child';
const run = async () => {
  const t0 = performance.now();
  const store = await import(${JSON.stringify(modUrl(MISSION_STORE_ENTRY))});
  const journal = await import(${JSON.stringify(modUrl(MISSION_JOURNAL_ENTRY))});
  const goal = await import(${JSON.stringify(modUrl(MISSION_GOAL_ENTRY))});
  const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk });
  const rp = await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk, text: 'b42 lane3 child closure workload: finish the work and close the goal', origin: 'user' });
  const ds = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-435-c', description: 'b42 lane3 closure workload', subagentType: 'ukit-small-task-maintainer' });
  const gw = await goal.recordGoalWork({ projectRoot: proj, sessionKey: sk, work: { kind: 'closure', stage: 'lane3', outcome: 'observed', counts: { steps: 4 }, ref: 'b42-lane3:435:closure' } });
  const end = await goal.dispatchEnd({ projectRoot: proj, missionId, toolUseId: 'tu-l3-435-c', status: 'completed', sessionKey: sk });
  const close = await goal.closeGoal({ projectRoot: proj, missionId, sessionKey: sk, reason: 'b42 lane3 closure workload complete' });
  const elapsedMs = performance.now() - t0;
  const ru = process.resourceUsage();
  console.log(JSON.stringify({ missionOk: Boolean(missionId), promptRecorded: rp.ok === true, dispatchStarted: ds.ok === true, workRecorded: gw.ok === true, dispatchEnded: end.ok === true, goalClosed: close.ok === true, elapsedMs, peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000, pid: process.pid }));
};
run().catch((e) => { console.error(String(e && e.stack || e)); process.exit(3); });
`;
    const projA = tracker.tmp('b42-l3-v01-435-a-');
    const projB = tracker.tmp('b42-l3-v01-435-b-');
    const c1 = runNodeChild(tracker, driver, [projA], { label: 'b42-closure-a' });
    const c2 = runNodeChild(tracker, driver, [projB], { label: 'b42-closure-b' });
    for (const [name, c] of [['child a', c1], ['child b', c2]]) {
      must(c.status === 0 && c.json, `${name} must run the closure chain and print its measured JSON (stderr: ${String(c.stderr).slice(-200)})`);
      must(c.json.missionOk && c.json.promptRecorded && c.json.dispatchStarted && c.json.workRecorded && c.json.dispatchEnded && c.json.goalClosed, `${name} must complete every closure step`);
    }
    const workload = {
      command: 'node b42-closure-driver.mjs <projectRoot>',
      testScope: 'full mission closure chain (prompt, dispatch, work, end, close) in a fresh child process',
      inputFixture: projA,
      outputObligations: ['one JSON line naming every closure step result plus process resource usage'],
    };
    const commit = gitCommit();
    const baseline = speed.baselineRecord({
      workload, selectedChecks: ['closure-parity', 'closure-time'],
      acceptedEvidence: [
        { check: 'closure-parity', ref: 'both children complete every closure step with recorded ok results', ok: true },
        { check: 'closure-time', ref: `measured elapsedMs ${r2(c1.json.elapsedMs)} ms`, ok: true },
      ],
      provenance: { commit, candidate: sha256Hex(driver) }, cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-01:435'], releaseCriteria: ['V5-01:435'],
      samplesMs: [c1.json.elapsedMs], operationRef: 'b42-lane3:435:closure-baseline',
    });
    const candidate = speed.baselineRecord({
      workload, selectedChecks: ['closure-parity', 'closure-time'],
      acceptedEvidence: [
        { check: 'closure-parity', ref: 'both children complete every closure step with recorded ok results', ok: true },
        { check: 'closure-time', ref: `measured elapsedMs ${r2(c2.json.elapsedMs)} ms`, ok: true },
      ],
      provenance: { commit, candidate: sha256Hex(driver) }, cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-01:435'], releaseCriteria: ['V5-01:435'],
      samplesMs: [c2.json.elapsedMs], operationRef: 'b42-lane3:435:closure-candidate',
    });
    const cmp = speed.compareRuns(baseline, candidate);
    must(['faster', 'slower', 'equal'].includes(cmp.verdict), `closure time must be measured (got ${cmp.verdict})`);
    const resA = speed.resourceRecord({ peakRssBytes: c1.json.peakRssBytes, cpuUserMs: c1.json.cpuUserMs, cpuSystemMs: c1.json.cpuSystemMs, operationRef: 'b42-lane3:435:resource-a' });
    const resB = speed.resourceRecord({ peakRssBytes: c2.json.peakRssBytes, cpuUserMs: c2.json.cpuUserMs, cpuSystemMs: c2.json.cpuSystemMs, operationRef: 'b42-lane3:435:resource-b' });
    const rc = speed.resourceClaim({ claim: 'closure work in a fresh child process keeps its own measured resource footprint', baseline: resA, candidate: resB });
    must(rc.status === 'measured', 'the resource gate must be measured on both sides');
    const rwA = speed.repeatedWorkRecord({ counts: { promptRecords: c1.json.promptRecorded ? 1 : 0 }, operationRef: 'b42-lane3:435:repeated-a' });
    const rwB = speed.repeatedWorkRecord({ counts: { promptRecords: c2.json.promptRecorded ? 1 : 0 }, operationRef: 'b42-lane3:435:repeated-b' });
    const rwc = speed.repeatedWorkClaim({ claim: 'each closure chain records exactly one owner prompt', baseline: rwA, candidate: rwB });
    must(rwc.status === 'measured' && rwc.verdict === 'equal', 'the repeated-work gate must be measured and equal');
    const timeGate = speed.speedClaim({ claim: 'closure elapsed time measured on both child runs', baseline, candidate });
    must(timeGate.status === 'measured', 'the elapsed-time gate must be measured');
    const cr = speed.comparisonRecord({ time: timeGate, resource: rc, repeatedWork: rwc });
    must(cr.gates.elapsedTime.status === 'measured' && cr.gates.resourceUsage.status === 'measured' && cr.gates.repeatedWork.status === 'measured', 'every comparison gate must be present and measured');
    const recorded = recordEvidence('V5-01:435', {
      item: 'V5-01:435',
      surface: 'generated closure driver run in two real node child processes over the shipped mission runtime modules, gated through scripts/bench/speed-compare.mjs (time, resource, repeated work)',
      drove: {
        children: [
          { label: 'closure-a', steps: { promptRecorded: c1.json.promptRecorded, dispatchStarted: c1.json.dispatchStarted, workRecorded: c1.json.workRecorded, dispatchEnded: c1.json.dispatchEnded, goalClosed: c1.json.goalClosed }, elapsedMs: r2(c1.json.elapsedMs), peakRssBytes: c1.json.peakRssBytes, cpuUserMs: r2(c1.json.cpuUserMs), cpuSystemMs: r2(c1.json.cpuSystemMs) },
          { label: 'closure-b', steps: { promptRecorded: c2.json.promptRecorded, dispatchStarted: c2.json.dispatchStarted, workRecorded: c2.json.workRecorded, dispatchEnded: c2.json.dispatchEnded, goalClosed: c2.json.goalClosed }, elapsedMs: r2(c2.json.elapsedMs), peakRssBytes: c2.json.peakRssBytes, cpuUserMs: r2(c2.json.cpuUserMs), cpuSystemMs: r2(c2.json.cpuSystemMs) },
        ],
        comparison: { time: timeGate.result, resource: rc.metrics, repeatedWork: rwc.verdict, complete: cr.complete ?? null },
      },
      prerequisites: ['a recorded closure workload with measured time, resource and repeated-work gates'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-01:435').drove.children.length === 2 && readEvidence('V5-01:435').drove.children[0].steps.goalClosed === true, 'persisted artifact must carry the closure record');
  });

  it(rowTitle('V5-01:436', SENTENCES['V5-01:436'], 'driven: platform, mode, configuration and policy boundaries each observed on their real surface, with the uncovered scope named'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-01:436', SENTENCES['V5-01:436']);
    const proj = tracker.tmp('b42-l3-v01-436-');
    const fixture = path.join(proj, 'fixture-436.bin');
    fs.writeFileSync(fixture, Buffer.alloc(64 * 1024, 19));
    const child = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, 2], { label: 'b42-worker-436' });
    must(child.status === 0 && child.json, 'the boundary child must run and print its measured JSON');
    must(child.json.platform === process.platform && child.json.arch === process.arch && child.json.node === process.version, 'the child must report the real observed platform');
    const mode = {
      off: resolveStage(null),
      shadow: resolveStage({ observability: { stage: 'shadow' } }),
      on: resolveStage({ observability: { stage: 'default' } }),
      invalidFallsBackToOff: resolveStage({ observability: { stage: 'bogus' } }),
    };
    must(mode.off === 'off' && mode.on === 'default' && mode.shadow === 'shadow' && mode.invalidFallsBackToOff === 'off', 'the stage resolver must show its fail-safe boundaries');
    const rbDefault = batches.resolveBudgets({});
    const rbOverridden = batches.resolveBudgets({ budgets: { unit: { file: 5 } } });
    must(rbDefault.unit.file === batches.BUDGETS.unit.file && rbDefault.unit.file === 40, 'the default unit file budget must resolve to the frozen 40');
    must(rbOverridden.unit.file === 5, 'a stored override must resolve through the same resolver');
    const pol = await captureConsole(async () => callFeedback(runFeedback, proj, ['note for the boundary row', '--not-a-real-flag']));
    must(pol.result && pol.result.exitCode === 1, `an unknown flag must exit 1 (got ${pol.result && pol.result.exitCode})`);
    must(pol.err.join(' ').trim().length > 0 || pol.out.join(' ').trim().length > 0, 'the policy refusal must carry its recorded output');
    const recorded = recordEvidence('V5-01:436', {
      item: 'V5-01:436',
      surface: 'generated worker child process, src/core/observability/emit/config.js resolveStage, .claude/ukit/index/test-batches.mjs resolveBudgets, and src/cli/commands/feedback.js argv policy over a temp root',
      drove: {
        platform: { child: { platform: child.json.platform, arch: child.json.arch, node: child.json.node }, matchesHost: true },
        mode,
        configuration: { defaultUnitFileBudget: rbDefault.unit.file, overriddenUnitFileBudget: rbOverridden.unit.file, frozenDefault: batches.BUDGETS.unit.file },
        policy: { argv: ['note for the boundary row', '--not-a-real-flag'], exitCode: pol.result.exitCode, diagnosticRecorded: pol.err.length + pol.out.length > 0 },
        notCovered: 'outside this recorded run: cross-platform matrices beyond this host, network-dependent surfaces, and reviewer model behavior — each would need its own recorded drive',
      },
      prerequisites: ['a recorded boundary map naming what each boundary covers and what stays outside'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-01:436').drove.mode.invalidFallsBackToOff === 'off' && readEvidence('V5-01:436').drove.policy.exitCode === 1, 'persisted artifact must carry the boundary map');
  });

  it(rowTitle('V5-04:378', SENTENCES['V5-04:378'], 'driven: heavy jobs admitted and denied against the heavy cap, with the batch case budget flagging an oversized fixture'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-04:378', SENTENCES['V5-04:378']);
    const proj = tracker.tmp('b42-l3-v04-378-');
    const sk = 's-b42-l3-378';
    const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk });
    await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk, text: 'b42 lane3 heavy scheduling: run the full test suite for the lane and hold the heavy budget', origin: 'user' });
    const d1 = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-378-suite', description: 'run the full test suite for the lane', heavy: 'test-suite', heavyCap: 1 });
    must(d1.ok === true && d1.heavyDenied === undefined, 'the first heavy job must be admitted');
    const d2 = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-378-verify', description: 'release-verify gate', heavy: 'release-verify', heavyCap: 1 });
    must(d2.ok === true && d2.heavyDenied === true && d2.jobReason === 'heavy-cap', 'the second heavy job must be denied against the cap');
    must(d2.owner === 'tu-l3-378-suite' && d2.heavyRunning === 1 && d2.heavyCap === 1, 'the denial must name the running owner and the cap');
    const e1 = await goal.dispatchEnd({ projectRoot: proj, missionId, toolUseId: 'tu-l3-378-suite', status: 'completed', sessionKey: sk });
    must(e1.ok === true && e1.duplicate === false, 'the owner must end cleanly');
    const d3 = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-378-build', description: 'full build', heavy: 'build', heavyCap: 1 });
    must(d3.ok === true && d3.heavyDenied === undefined, 'after the owner ends, the freed slot must admit the next heavy job');
    must(schedule.resolveHeavyCap(null) === 1, 'the heavy cap must default to 1');
    must(schedule.resolveHeavyCap({ orchestration: { heavyJobCap: 3 } }) === 3, 'a stored heavyJobCap must resolve through the same resolver');
    must(schedule.classifyHeavy('yarn test') === 'test-suite' && schedule.classifyHeavy('release-verify gate') === 'release-verify' && schedule.classifyHeavy('small fix') === null, 'the heavy classifier must separate heavy classes from ordinary work');
    const fixtureRel = 'tests/trace/b42/b42-oversize-fixture.test.js';
    const inventory = batches.buildInventory({
      files: [fixtureRel],
      tests: Array.from({ length: 60 }, (_, i) => ({ file: fixtureRel, id: `${fixtureRel}::case-${i + 1}` })),
    });
    const over = batches.oversizedFiles(inventory);
    must(over.length === 1 && over[0].file === fixtureRel && over[0].cases === 60 && over[0].budget === 40, `the oversized fixture must be flagged (got ${JSON.stringify(over)})`);
    const planned = batches.planBatches(inventory, {});
    const planCheck = batches.verifyPlan(inventory, planned);
    must(planCheck.missing.length === 0 && planCheck.duplicated.length === 0 && planCheck.extra.length === 0, 'the plan must still cover the inventory exactly');
    const recorded = recordEvidence('V5-04:378', {
      item: 'V5-04:378',
      surface: '.claude/ukit/runtime/mission/{goal,schedule}.mjs dispatchStart/dispatchEnd with the heavy budget, plus .claude/ukit/index/test-batches.mjs buildInventory/planBatches/oversizedFiles over a temp root',
      drove: {
        heavySequence: [
          { toolUseId: 'tu-l3-378-suite', heavy: 'test-suite', admitted: true },
          { toolUseId: 'tu-l3-378-verify', heavy: 'release-verify', denied: true, owner: d2.owner, heavyRunning: d2.heavyRunning, heavyCap: d2.heavyCap, jobReason: d2.jobReason },
          { toolUseId: 'tu-l3-378-build', heavy: 'build', admitted: true, afterOwnerEnded: true },
        ],
        heavyCapResolver: { default: schedule.resolveHeavyCap(null), configured: schedule.resolveHeavyCap({ orchestration: { heavyJobCap: 3 } }) },
        heavyClasses: { yarnTest: schedule.classifyHeavy('yarn test'), releaseVerify: schedule.classifyHeavy('release-verify gate'), ordinary: schedule.classifyHeavy('small fix') },
        batchBudget: { fixtureRel, collectedCases: 60, budget: over[0].budget, flagged: over.length === 1, planBatches: planned.length, planCoveredExactly: planCheck.missing.length === 0 && planCheck.duplicated.length === 0 },
      },
      prerequisites: ['recorded heavy-job budgeting with the admitted/denied sequence and the batch case budget'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-04:378').drove.heavySequence[1].denied === true, 'persisted artifact must carry the heavy denial record');
  });

  it(rowTitle('V5-04:398', SENTENCES['V5-04:398'], 'driven: a real node --test run recorded as goal work with its counts, verdict and the owning tool named'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-04:398', SENTENCES['V5-04:398']);
    const proj = tracker.tmp('b42-l3-v04-398-');
    const sk = 's-b42-l3-398';
    const fixDir = path.join(proj, 'fixtures');
    fs.mkdirSync(fixDir, { recursive: true });
    const fixA = path.join(fixDir, 'b42-398-a.test.js');
    fs.writeFileSync(fixA, "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\ntest('b42 398 fixture passes one', () => { assert.equal(2 + 2, 4); });\ntest('b42 398 fixture passes two', () => { assert.equal('b42' + '398', 'b42398'); });\n");
    const command = `node --test --test-reporter=tap ${fixA}`;
    // A nested `node --test` reports through the runner IPC while NODE_TEST_CONTEXT is set —
    // strip it so the real child runner writes its TAP report to stdout like any bare run.
    const innerEnv = { ...process.env };
    delete innerEnv.NODE_TEST_CONTEXT;
    const t0 = performance.now();
    const run = spawnSyncShell(command, { cwd: proj, env: innerEnv });
    const wallMs = performance.now() - t0;
    must(run.status === 0, `the recorded test run must pass (exit ${run.status})`);
    const okNames = [...String(run.stdout || '').matchAll(/^ok\s+\d+\s+-\s+(.+)$/gm)].map((m) => m[1].trim()).filter((n) => n && !n.startsWith('# '));
    must(okNames.length === 2, `two recorded passing cases expected (got ${okNames.length})`);
    const inv = batches.buildInventory({ files: ['fixtures/b42-398-a.test.js'], tests: [{ file: 'fixtures/b42-398-a.test.js', id: 'fixtures/b42-398-a.test.js::b42 398 fixture passes one' }, { file: 'fixtures/b42-398-a.test.js', id: 'fixtures/b42-398-a.test.js::b42 398 fixture passes two' }] });
    const planned = batches.planBatches(inv, {});
    // The recorded TAP run named both cases as passing; the aggregate results must carry the same
    // case names under their inventory ids so the id-level accounting is honest.
    const results = inv.ids.map((id) => {
      const caseName = id.slice(id.indexOf('::') + 2);
      must(okNames.includes(caseName), `the recorded TAP run must include the passing case ${caseName}`);
      return { id, file: 'fixtures/b42-398-a.test.js', outcome: 'passed' };
    });
    const agg = batches.aggregate({
      inventory: inv, batches: planned,
      batchResults: planned.map((b) => ({ index: b.index, files: ['fixtures/b42-398-a.test.js'], complete: run.status === 0, results, peakRss: null, fileErrors: [] })),
      framework: 'node', version: process.version, runId: 'b42-l3-398',
      startedAt: new Date(Date.now() - Math.round(wallMs)).toISOString(), finishedAt: new Date().toISOString(),
    });
    must(agg.verdict === 'PASS' && agg.counts.passed === 2 && agg.exitCode === 0, `the aggregation must pass (got ${agg.verdict}/${agg.counts.passed}/${agg.exitCode})`);
    const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk });
    await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk, text: 'b42 lane3: record the fixture test run as goal work on the lane goal', origin: 'user' });
    // recordGoalWork attaches only to an existing goal of this session — activate it with a real dispatch first.
    const ds = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-398-a', description: 'b42 lane3 verifier of the fixture test run', subagentType: 'ukit-small-task-maintainer' });
    must(ds.ok === true && ds.activated === true, 'the dispatch must activate the session goal so the test run has a goal to attach to');
    const ref = 'node --test --test-reporter=tap fixtures/b42-398-a.test.js';
    const gw = await goal.recordGoalWork({ projectRoot: proj, sessionKey: sk, work: { kind: 'test-run', stage: 'verify', outcome: 'PASS', counts: { files: 1, passed: 2, failed: 0 }, ref } });
    must(gw.ok === true && gw.goalId === ds.goalId, 'the test run must be recorded as goal work on the activated goal');
    const gs = goal.goalStatus(proj, missionId, sk);
    must(gs && gs.work.length === 1 && gs.work[0].kind === 'test-run' && gs.work[0].outcome === 'PASS' && gs.work[0].counts.passed === 2, 'the recorded goal work must read back with its counts');
    must(gs.work[0].ref === ref, 'the recorded ref must carry the real command');
    const recorded = recordEvidence('V5-04:398', {
      item: 'V5-04:398',
      surface: 'real node --test --test-reporter=tap child run over a lane fixture, aggregated by .claude/ukit/index/test-batches.mjs and recorded onto the session goal via .claude/ukit/runtime/mission/goal.mjs recordGoalWork',
      drove: {
        command,
        exitCode: run.status,
        wallMs: r2(wallMs),
        passedCases: okNames,
        aggregate: { verdict: agg.verdict, counts: agg.counts, exitCode: agg.exitCode },
        owner: { tool: 'node test runner (node ' + process.version + ')', recordedVia: 'recordGoalWork', historySchema: batches.HISTORY_SCHEMA },
        goalWork: { kind: gs.work[0].kind, stage: gs.work[0].stage, outcome: gs.work[0].outcome, counts: gs.work[0].counts, ref: gs.work[0].ref },
      },
      prerequisites: ['a recorded test-run evidence entry naming its owner and counts'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-04:398').drove.goalWork.outcome === 'PASS' && readEvidence('V5-04:398').drove.aggregate.counts.passed === 2, 'persisted artifact must carry the recorded test run');
  });

  it(rowTitle('V5-04:411', SENTENCES['V5-04:411'], 'driven: same-file write ownership denied with its owner, then the schedule report recomputed identically and stale dispatches detected'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-04:411', SENTENCES['V5-04:411']);
    const proj = tracker.tmp('b42-l3-v04-411-');
    const sk = 's-b42-l3-411';
    const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk });
    await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk, text: 'b42 lane3 write ownership: one dispatch owns the lane fixture file at a time', origin: 'user' });
    const tidA = 'tu-l3-411-a';
    const a = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: tidA, description: 'b42 lane3 writer of the fixture file', subagentType: 'ukit-small-task-maintainer', files: ['src/lane3-fixture.js', 'src/lane3-other.js'] });
    must(a.ok === true && a.fileConflict === undefined, 'the first writer must own the files');
    const tidB = 'tu-l3-411-b';
    const b = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: tidB, description: 'b42 lane3 overlapping writer', subagentType: 'ukit-small-task-maintainer', files: ['src/lane3-fixture.js'] });
    must(b.ok === true && b.fileConflict === true && b.jobReason === 'file-conflict', 'the overlapping writer must be denied');
    must(b.owner === tidA && b.file === 'src/lane3-fixture.js', 'the denial must name the owner and the file');
    const endA = await goal.dispatchEnd({ projectRoot: proj, missionId, toolUseId: tidA, status: 'completed', sessionKey: sk });
    must(endA.ok === true && endA.duplicate === false, 'the owner must end and free the files');
    const replayB = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: tidB, description: 'b42 lane3 overlapping writer', subagentType: 'ukit-small-task-maintainer', files: ['src/lane3-fixture.js'] });
    must(replayB.ok === true && replayB.activated === false && replayB.fileConflict === undefined, 'a replayed start must dedupe instead of re-deciding');
    const dispEvents = store.readEventsOfKinds(proj, missionId, ['dispatch']);
    must(dispEvents.filter((e) => e.data.toolUseId === tidB).length === 1, 'still exactly one dispatch event for the denied id');
    const rep = schedule.scheduleReport({ projectRoot: proj, missionId });
    must(rep.dispatches === 2 && rep.admitted === 1 && rep.denied.total === 1 && rep.denied.byReason['file-conflict'] === 1, `the schedule report must count the denial (got ${JSON.stringify(rep.denied)})`);
    must(rep.fileConflicts.denied === 1 && rep.fileConflicts.items[0] && rep.fileConflicts.items[0].owner === tidA && rep.fileConflicts.items[0].file === 'src/lane3-fixture.js', 'the report must name the file-conflict item');
    must(rep.peakConcurrency === 1, 'peak concurrency must stay at one admitted writer');
    const rep2 = schedule.scheduleReport({ projectRoot: proj, missionId });
    assert.deepEqual(rep2, rep, 'a recomputation over the same journal must produce the identical report');
    const gs = goal.goalStatus(proj, missionId, sk);
    const staleReal = goal.staleDispatches({ state: { tasks: {} } }, gs.dispatches);
    must(Array.isArray(staleReal) && staleReal.length === 0, 'real recorded dispatches must not be stale');
    const crafted = goal.staleDispatches({ state: { tasks: { 'T-b42-411': { revision: 2 } } } }, [{ toolUseId: 'tu-stale-411', status: 'running', taskId: 'T-b42-411', taskRevision: 1 }]);
    must(crafted.length === 1 && crafted[0].toolUseId === 'tu-stale-411' && crafted[0].launchedRevision === 1 && crafted[0].currentRevision === 2, 'a dispatch launched on an older task revision must be flagged');
    const recorded = recordEvidence('V5-04:411', {
      item: 'V5-04:411',
      surface: '.claude/ukit/runtime/mission/{goal,schedule}.mjs dispatchStart file ownership, dispatchEnd, scheduleReport recomputation and staleDispatches over a temp root',
      drove: {
        ownership: { firstWriter: tidA, overlappingWriter: tidB, denial: { owner: b.owner, file: b.file, jobReason: b.jobReason }, ownerEnded: true, replayDeduped: replayB.activated === false, dispatchEventsForDeniedId: 1 },
        scheduleReport: { dispatches: rep.dispatches, admitted: rep.admitted, denied: rep.denied, fileConflicts: rep.fileConflicts, peakConcurrency: rep.peakConcurrency, waits: rep.waits },
        recomputationIdentical: true,
        staleDispatches: { realRows: staleReal, craftedFlagged: crafted },
      },
      prerequisites: ['a recorded scheduling report with the file-ownership denial and the stale-dispatch check'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-04:411').drove.scheduleReport.denied.total === 1, 'persisted artifact must carry the schedule report');
  });

  it(rowTitle('V5-04:432', SENTENCES['V5-04:432'], 'driven: concurrent duplicate dispatches and a direct dedupe-key replay recorded with zero observed duplication'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-04:432', SENTENCES['V5-04:432']);
    const proj = tracker.tmp('b42-l3-v04-432-');
    const sk = 's-b42-l3-432';
    const { missionId } = store.ensureMission({ projectRoot: proj, sessionKey: sk });
    await journal.recordPrompt({ projectRoot: proj, missionId, sessionKey: sk, text: 'b42 lane3 dedupe: the intended dispatch must appear exactly once however often the host replays it', origin: 'user' });
    const a = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-432-a', description: 'b42 lane3 first lane worker', subagentType: 'ukit-small-task-maintainer' });
    must(a.ok === true, 'the first dispatch must be admitted');
    const tidC = 'tu-l3-432-c';
    const pair = await Promise.all([
      goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: tidC, description: 'b42 lane3 concurrent duplicate', subagentType: 'ukit-small-task-maintainer' }),
      goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: tidC, description: 'b42 lane3 concurrent duplicate', subagentType: 'ukit-small-task-maintainer' }),
    ]);
    must(pair.every((p) => p.ok === true), 'both concurrent calls must answer ok');
    const dispC = store.readEventsOfKinds(proj, missionId, ['dispatch']).filter((e) => e.data.toolUseId === tidC);
    must(dispC.length === 1, `the concurrent duplicates must record one dispatch event (got ${dispC.length})`);
    const over = await goal.dispatchStart({ projectRoot: proj, missionId, sessionKey: sk, toolUseId: 'tu-l3-432-d', description: 'b42 lane3 over-cap probe', subagentType: 'ukit-small-task-maintainer', cap: 1 });
    must(over.ok === true && over.overCap === true && over.jobReason === 'over-cap' && over.running === 2 && over.cap === 1, 'the over-cap probe must be denied with its observed running count');
    const g = goal.goalStatus(proj, missionId, sk);
    must(g.dispatches.find((d) => d.toolUseId === 'tu-l3-432-d').status !== 'running', 'a denied dispatch must hold no slot');
    const manualData = { goalId: g.goalId, toolUseId: 'tu-l3-432-manual', description: 'b42 lane3 manual dedupe probe' };
    const m1 = await store.appendEvent(proj, missionId, { kind: 'dispatch', dedupeKey: `dispatch:${sk}:tu-l3-432-manual`, sessionKey: sk, data: manualData });
    const m2 = await store.appendEvent(proj, missionId, { kind: 'dispatch', dedupeKey: `dispatch:${sk}:tu-l3-432-manual`, sessionKey: sk, data: manualData });
    must(m1.ok === true && m2.ok === true && m2.duplicate === true, 'the direct replay must be recognized as a duplicate append');
    const manualEvents = store.readEventsOfKinds(proj, missionId, ['dispatch']).filter((e) => e.data.toolUseId === 'tu-l3-432-manual');
    must(manualEvents.length === 1, `the dedupe key must hold the event count at one (got ${manualEvents.length})`);
    const duplication = {
      concurrentDuplicateEvents: dispC.length - 1,
      directReplayEvents: manualEvents.length - 1,
      deniedDispatchSlotsHeld: g.dispatches.filter((d) => d.toolUseId === 'tu-l3-432-d' && d.status === 'running').length,
    };
    must(duplication.concurrentDuplicateEvents === 0 && duplication.directReplayEvents === 0 && duplication.deniedDispatchSlotsHeld === 0, 'observed duplication must be zero on every surface');
    const recorded = recordEvidence('V5-04:432', {
      item: 'V5-04:432',
      surface: '.claude/ukit/runtime/mission/{store,goal}.mjs dispatchStart dedupe under a concurrent pair, over-cap denial, and a direct appendEvent dedupe-key replay over a temp root',
      drove: {
        intendedVsObserved: {
          intendedDispatches: 3,
          observedDispatchEvents: {
            'tu-l3-432-a': store.readEventsOfKinds(proj, missionId, ['dispatch']).filter((e) => e.data.toolUseId === 'tu-l3-432-a').length,
            'tu-l3-432-c': dispC.length,
            'tu-l3-432-manual': manualEvents.length,
          },
          duplication,
        },
        overCapProbe: { denied: over.overCap === true, jobReason: over.jobReason, observedRunning: over.running, cap: over.cap },
        concurrentPairAnswers: pair.map((p) => ({ ok: p.ok, activated: p.activated === true })),
      },
      prerequisites: ['a recorded intended-vs-observed dedupe record with zero duplication'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-04:432').drove.intendedVsObserved.duplication.concurrentDuplicateEvents === 0, 'persisted artifact must carry the zero-duplication record');
  });

  it(rowTitle('V5-04:434', SENTENCES['V5-04:434'], 'driven: two real children measured solo and concurrently, the overlap recorded and the walls replayed through the comparison gate'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-04:434', SENTENCES['V5-04:434']);
    const proj = tracker.tmp('b42-l3-v04-434-');
    const fixture = path.join(proj, 'fixture-434.bin');
    fs.writeFileSync(fixture, Buffer.alloc(1024 * 1024, 23));
    const passes = 200;
    const s1 = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, passes], { label: 'b42-worker-434-solo1' });
    const s2 = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, passes], { label: 'b42-worker-434-solo2' });
    for (const r of [s1, s2]) must(r.status === 0 && r.json, 'each solo child must run and print its measured JSON');
    const t0 = performance.now();
    const pair = await runNodeChildAsync(tracker, WORKER_CHILD_SOURCE, [['batch', fixture, passes], ['batch', fixture, passes]], { label: 'b42-worker-434-pair' });
    const concurrentWallMs = performance.now() - t0;
    for (const p of pair) must(p.status === 0 && p.json, 'each concurrent child must run and print its measured JSON');
    must(pair[0].json.output === pair[1].json.output && pair[0].json.output === s1.json.output, 'all four runs must produce the identical digest');
    const soloSumMs = s1.wallMs + s2.wallMs;
    const overlapMs = soloSumMs - concurrentWallMs;
    must(overlapMs > 0, `the concurrent pair must genuinely overlap (solo sum ${r2(soloSumMs)} ms vs concurrent ${r2(concurrentWallMs)} ms)`);
    const workload = {
      command: 'node b42-worker.mjs batch <fixture> <passes>',
      testScope: 'sha256 over the whole fixture stream, 200 passes, one read held across passes',
      inputFixture: fixture,
      outputObligations: ['one JSON line whose output field is the sha256 hex digest of the fixture bytes'],
    };
    const commit = gitCommit();
    const baseRec = speed.baselineRecord({
      workload, selectedChecks: ['wall-time'],
      acceptedEvidence: [{ check: 'wall-time', ref: `recorded solo walls ${r2(s1.wallMs)} and ${r2(s2.wallMs)} ms`, ok: true }],
      provenance: { commit, candidate: sha256Hex(WORKER_CHILD_SOURCE + '-solo') }, cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-04:434'], releaseCriteria: ['V5-04:434'],
      samplesMs: [s1.wallMs, s2.wallMs], operationRef: 'b42-lane3:434:sequential-solo',
    });
    const candRec = speed.baselineRecord({
      workload, selectedChecks: ['wall-time'],
      acceptedEvidence: [{ check: 'wall-time', ref: `recorded concurrent wall ${r2(concurrentWallMs)} ms`, ok: true }],
      provenance: { commit, candidate: sha256Hex(WORKER_CHILD_SOURCE + '-concurrent') }, cacheState: 'cold', host: hostId(), config: 'b42-l3 default',
      authorizations: ['V5-04:434'], releaseCriteria: ['V5-04:434'],
      samplesMs: [concurrentWallMs], operationRef: 'b42-lane3:434:concurrent-pair',
    });
    const cmp = speed.compareRuns(baseRec, candRec);
    must(['faster', 'slower', 'equal'].includes(cmp.verdict), `the recorded walls must replay through the gate (got ${cmp.verdict})`);
    const recorded = recordEvidence('V5-04:434', {
      item: 'V5-04:434',
      surface: 'generated sha256 worker driver in real node child processes run solo-sequential and as a concurrent pair, walls replayed through scripts/bench/speed-compare.mjs compareRuns without re-running',
      drove: {
        fixtureBytes: 1024 * 1024, passes,
        modes: {
          soloSequentialWallsMs: [r2(s1.wallMs), r2(s2.wallMs)],
          concurrentPairWallMs: r2(concurrentWallMs),
          overlapMs: r2(overlapMs),
          direction: overlapMs > 0 ? 'concurrent-pair-overlaps-the-sequential-sum' : 'no-overlap-observed',
        },
        replayedComparison: { verdict: cmp.verdict, deltaPct: cmp.deltaPct, baselineMs: cmp.baselineMs, candidateMs: cmp.candidateMs, rerunChildren: false },
        digestsEqual: pair[0].json.output === s1.json.output,
      },
      prerequisites: ['a recorded overlap measurement replayed through the comparison gate'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-04:434').drove.modes.overlapMs > 0 && readEvidence('V5-04:434').drove.replayedComparison.rerunChildren === false, 'persisted artifact must carry the overlap record');
  });

  it(rowTitle('V5-04:435', SENTENCES['V5-04:435'], 'driven: three concurrent children against three sequential runs on an equivalent workload, with per-child resource records claimed'), { timeout: 300_000 }, async () => {
    tracker = makeTmpTracker();
    assertSentence('V5-04:435', SENTENCES['V5-04:435']);
    const proj = tracker.tmp('b42-l3-v04-435-');
    const fixture = path.join(proj, 'fixture-435.bin');
    fs.writeFileSync(fixture, Buffer.alloc(1024 * 1024, 29));
    const passes = 120;
    const seqRuns = [];
    const tSeq0 = performance.now();
    for (let i = 0; i < 3; i += 1) {
      const r = runNodeChild(tracker, WORKER_CHILD_SOURCE, ['batch', fixture, passes], { label: `b42-worker-435-seq${i + 1}` });
      must(r.status === 0 && r.json, `sequential child ${i + 1} must run and print its measured JSON`);
      seqRuns.push(r);
    }
    const sequentialWallMs = performance.now() - tSeq0;
    const tPar0 = performance.now();
    const parRuns = await runNodeChildAsync(tracker, WORKER_CHILD_SOURCE, [1, 2, 3].map(() => ['batch', fixture, passes]), { label: 'b42-worker-435-par' });
    const concurrentWallMs = performance.now() - tPar0;
    for (const p of parRuns) must(p.status === 0 && p.json, 'every concurrent child must run and print its measured JSON');
    const digest = seqRuns[0].json.output;
    must(parRuns.every((p) => p.json.output === digest) && seqRuns.every((r) => r.json.output === digest), 'all six runs must produce the identical digest for the same workload');
    const resourceA = speed.resourceRecord({ peakRssBytes: seqRuns[0].json.peakRssBytes, cpuUserMs: seqRuns[0].json.cpuUserMs, cpuSystemMs: seqRuns[0].json.cpuSystemMs, operationRef: 'b42-lane3:435:serial-child' });
    const resourceB = speed.resourceRecord({ peakRssBytes: parRuns[0].json.peakRssBytes, cpuUserMs: parRuns[0].json.cpuUserMs, cpuSystemMs: parRuns[0].json.cpuSystemMs, operationRef: 'b42-lane3:435:concurrent-child' });
    const rc = speed.resourceClaim({ claim: 'concurrent execution spreads the workload across real processes without inflating the per-child measured footprint', baseline: resourceA, candidate: resourceB });
    must(rc.status === 'measured', 'the per-child resource claim must be measured on both sides');
    must(sequentialWallMs > 0 && concurrentWallMs > 0, 'both walls must be measured');
    const direction = concurrentWallMs < sequentialWallMs ? 'concurrent-faster-than-serial' : concurrentWallMs > sequentialWallMs ? 'serial-faster-than-concurrent' : 'equal';
    const recorded = recordEvidence('V5-04:435', {
      item: 'V5-04:435',
      surface: 'generated sha256 worker driver in six real node child processes (three sequential, three concurrent) over an equivalent workload, gated through scripts/bench/speed-compare.mjs resourceClaim',
      drove: {
        fixtureBytes: 1024 * 1024, passes,
        workloadEquivalence: { digest, runsAgree: true, runsTotal: 6 },
        walls: { sequentialWallMs: r2(sequentialWallMs), concurrentWallMs: r2(concurrentWallMs), direction },
        resourceClaim: { status: rc.status, metrics: rc.metrics, baselineRef: rc.baselineRef, candidateRef: rc.candidateRef },
        perChildRecords: [
          { side: 'serial', peakRssBytes: seqRuns[0].json.peakRssBytes, cpuUserMs: r2(seqRuns[0].json.cpuUserMs), cpuSystemMs: r2(seqRuns[0].json.cpuSystemMs) },
          { side: 'concurrent', peakRssBytes: parRuns[0].json.peakRssBytes, cpuUserMs: r2(parRuns[0].json.cpuUserMs), cpuSystemMs: r2(parRuns[0].json.cpuSystemMs) },
        ],
      },
      prerequisites: ['a recorded concurrency comparison with per-child resource records'],
      recordedAt: new Date().toISOString(),
    });
    must(readEvidence('V5-04:435').drove.resourceClaim.status === 'measured' && readEvidence('V5-04:435').drove.workloadEquivalence.runsTotal === 6, 'persisted artifact must carry the concurrency record');
  });
});

// A tiny spawnSync helper for the recorded command row: runs the verbatim command string through a
// shell so the recorded command is exactly what executed.
import { spawnSync } from 'node:child_process';
function spawnSyncShell(command, opts = {}) {
  return spawnSync(command, { encoding: 'utf8', shell: true, timeout: 120_000, ...opts });
}
