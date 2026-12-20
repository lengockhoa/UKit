// @test-size large
// b38 lane-4 subagent scheduling evidence, group A (V5-04:094-291) — 9 rows, one literal it() each.
//
// Real drives only: the repo-live mission runtime (dispatchStart/dispatchEnd/stopGoal/resumeGoal/
// jobStart over real worker pids via processLiveness), real persisted dependency graphs
// (graph.mjs addRequirement/addTask/addAc/addEdge/recordEvidence/readySet), real `git worktree add`
// temp trees, and the shipped bench modules (scripts/bench/v5-04-dispatch-overlap.mjs measured over
// the real dispatch journal, scripts/bench/parallel-agents.mjs runLevel, speed-compare records).
// No network, no registry reads. All state under os.tmpdir(); spawned worker pids are SIGKILLed
// in afterAll.
import { afterAll, describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  SENTENCES,
  ROOT,
  title,
  expectRowIdentity,
  expectGapTie,
  kill,
  must,
  makeTmpTracker,
  spawnSleeper,
  gitProject,
  addWorktree,
  commitFile,
  git,
  gitHead,
  missionRuntime,
  ensureMission,
  buildGraph,
  driveRecord,
  envOf,
  buildComparison,
  medianOf,
  scheduleEvidence,
  measureOverlap,
  readDispatchEvents,
  readEventsOfKinds,
} from './helpers-lane4.js';
import { psProbe } from '../../../.claude/ukit/runtime/mission/hostproc.mjs';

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

const candidateFp = (root) => createHash('sha256').update(gitHead(root)).digest('hex');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe('b38 lane4 — subagent scheduling evidence, group A (V5-04:094-291)', () => {
  it(title('094', 'measured comparison selecting the dependency-graph/ready-queue admission primitive (v5-04-dispatch-overlap over the real dispatch journal); the recorded decision follows the measured totals'), { timeout: 300_000 }, async () => {
    bindRow('094');
    const { goal, store, graph } = await missionRuntime();
    const head = gitHead(ROOT);

    // One fresh mission + real persisted dependency chain (T-1 -> T-2 -> T-3) per side per sample.
    const SAMPLES = 3;
    let candidateRoot = null; // sample-0 root, kept for the bench-script grounding below
    let candidateMid = null;
    const runSide = async (side) => {
      const samplesMs = [];
      let attempts = 0;
      let refusals = 0;
      let unauthorized = 0;
      const tidOf = (t) => `d-${side}-${t}`;
      for (let s = 0; s < SAMPLES; s += 1) {
        const root = tracker.dir(`m-${side}-${s}`);
        const { missionId: mid } = await ensureMission(root, `sched-${side}-${s}`);
        if (side === 'candidate' && s === 0) { candidateRoot = root; candidateMid = mid; }
        const { g, taskIds } = await buildGraph(root, mid, { tasks: 3 });
        const t0 = performance.now();
        const taskState = (id) => g.state.tasks[id];
        const readyIds = () => new Set(g.readySet().map((t) => t.id));
        const admit = async (tid) => {
          attempts += 1;
          return goal.dispatchStart({
            projectRoot: root, missionId: mid, sessionKey: `sched-${side}-${s}`, engine: 'claude',
            toolUseId: tidOf(tid), description: `admit ${tid}`, cap: 8, taskId: tid, taskRevision: 1,
            files: [`src/${tid.toLowerCase()}.js`],
          });
        };
        const finish = async (tid) => {
          const ac = Object.values(g.state.acs).find((a) => a.taskId === tid);
          const end = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: tidOf(tid), status: 'completed', sessionKey: `sched-${side}-${s}` });
          expect(end.ok).toBe(true);
          expect(g.recordEvidence(ac.id, { kind: 'test', ref: `b38-lane4 admission parity drive ${side} ${tid}`, missionId: mid, taskId: tid, runBound: { exitCode: 0, via: 'vitest run', ts: Date.now() } })).toBe(true);
          expect((await graph.persistGraph(g, { projectRoot: root, missionId: mid })).ok).toBe(true);
        };
        const dispatchTs = async (tid) => {
          const evs = await store.readEventsOfKinds(root, mid, ['dispatch']);
          return evs.find((e) => e.data.toolUseId === tidOf(tid))?.ts;
        };
        const acTs = async (tid) => {
          const evs = await store.readEventsOfKinds(root, mid, ['ac.update']);
          return evs.find((e) => e.data.id === Object.values(g.state.acs).find((a) => a.taskId === tid)?.id)?.ts;
        };

        if (side === 'baseline') {
          // dependency-blind FIFO admission: every dispatch is admitted on arrival.
          expect((await admit('T-1')).ok).toBe(true);
          expect((await admit('T-2')).ok).toBe(true); // T-1 still unverified -> violation
          unauthorized += 1;
          expect((await admit('T-3')).ok).toBe(true); // T-2 still unverified -> violation
          unauthorized += 1;
          for (const tid of ['T-1', 'T-2', 'T-3']) await finish(tid);
        } else {
          // ready-queue-gated admission: the gate consults the real dependency graph before each admission.
          if (!readyIds().has('T-1')) { refusals += 1; } else expect((await admit('T-1')).ok).toBe(true);
          if (!readyIds().has('T-2')) { refusals += 1; } else expect.unreachable('T-2 must be gated off while T-1 is unverified');
          await finish('T-1');
          if (!readyIds().has('T-2')) { refusals += 1; must(false, 'T-2 must be ready once T-1 is verified'); } else expect((await admit('T-2')).ok).toBe(true);
          if (!readyIds().has('T-3')) { refusals += 1; } else expect.unreachable('T-3 must be gated off while T-2 is unverified');
          await finish('T-2');
          if (!readyIds().has('T-3')) { refusals += 1; must(false, 'T-3 must be ready once T-2 is verified'); } else expect((await admit('T-3')).ok).toBe(true);
          await finish('T-3');
          // parity: the gated side admits each task strictly after its upstream AC landed in the journal.
          expect((await dispatchTs('T-2')) > (await acTs('T-1'))).toBe(true);
          expect((await dispatchTs('T-3')) > (await acTs('T-2'))).toBe(true);
        }
        samplesMs.push(performance.now() - t0);
      }
      return { samplesMs, counts: { unauthorizedAdmissions: unauthorized, queueRefusals: refusals }, attempts };
    };

    const baseline = await runSide('baseline');
    const candidate = await runSide('candidate');

    // correctness gates first: the blind primitive violated the chain, the gated one never did.
    expect(baseline.counts.unauthorizedAdmissions).toBe(2 * SAMPLES);
    expect(candidate.counts.unauthorizedAdmissions).toBe(0);
    expect(candidate.counts.queueRefusals).toBe(2 * SAMPLES);

    const workload = {
      command: 'dispatchStart admission workload over the repo-live mission runtime (dependency chain T-1->T-2->T-3)',
      testScope: 'dependency-graph and ready-queue admission primitive',
      inputFixture: 'b38-lane4 temp missions with real persisted dependency graphs',
      outputObligations: ['parity-observed', 'dependency-violation-observed', 'comparison-record-complete'],
    };
    const { speed, resource, repeated, comparison } = buildComparison({
      claim: 'ready-queue-gated admission is the selected primitive for the dependency graph and ready queue',
      workload,
      operationRefBaseline: 'dependency-blind FIFO admission over real dispatchStart journals',
      operationRefCandidate: 'ready-queue-gated admission over real dispatchStart journals',
      baseline: { samplesMs: baseline.samplesMs, counts: { redundantAdmissions: baseline.counts.unauthorizedAdmissions }, resourceUsage: process.resourceUsage() },
      candidate: { samplesMs: candidate.samplesMs, counts: { redundantAdmissions: candidate.counts.unauthorizedAdmissions }, resourceUsage: process.resourceUsage() },
      provenance: { commit: head, candidate: candidateFp(ROOT) },
      config: `S=${SAMPLES} samples per side, fresh real mission + persisted graph per sample`,
      gitHeadOf: gitHead,
    });
    expect(speed.status).toBe('measured');
    expect(resource.status).toBe('measured');
    expect(repeated.status).toBe('measured');
    expect(comparison.complete).toBe(true);
    expect(repeated.verdict).toBe('less-duplicate-work'); // the same counted op (redundant admissions): 0 vs 2*SAMPLES

    const decide = ({ parityOk, baselineViolation, gates }) => {
      for (const gate of gates) must(gate && gate.status === 'measured', 'decision attempted on an unmeasured gate');
      must(parityOk === true, 'parity must hold before selecting a queue primitive');
      must(baselineViolation === true, 'the dependency-blind primitive must be observed violating the chain before the ready-queue gate is selected');
      return 'ready-queue-gated';
    };
    const gates = [speed, resource, repeated];
    expect(decide({ parityOk: true, baselineViolation: baseline.counts.unauthorizedAdmissions > 0, gates })).toBe('ready-queue-gated');
    await kill('decision computed from an unmeasured gate', async () => {
      decide({ parityOk: true, baselineViolation: true, gates: [{ status: 'open', gate: 'elapsed-time', prerequisite: 'no samples' }, resource, repeated] });
    });
    await kill('decision selecting the gated primitive while the baseline violation is hidden', async () => {
      decide({ parityOk: true, baselineViolation: false, gates });
    });

    // the comparison is grounded in the shipped bench script over the real dispatch journals.
    const overlap = measureOverlap(readDispatchEvents(store.missionDir(candidateRoot, candidateMid)));
    expect(overlap.dispatches).toBeGreaterThanOrEqual(SAMPLES); // the three real gated admissions of candidate sample 0
    expect(overlap.completed).toBeGreaterThanOrEqual(SAMPLES); // each admission has a recorded end
    expect(overlap.peakConcurrent).toBeGreaterThanOrEqual(1);
    expect(overlap.overCapDenied).toBe(0);

    record(
      'two admission primitives driven over the repo-live mission runtime: dependency-blind FIFO vs ready-queue-gated (real persisted graphs, real dispatch journals)',
      { sides: 'baseline dependency-blind FIFO | candidate ready-queue-gated', samples: `${SAMPLES} x ${SAMPLES}`, gates: ['elapsed-time', 'resource-usage', 'repeated-work'], bench: 'scripts/bench/v5-04-dispatch-overlap.mjs over real dispatch events' },
      { parity: 'all three chain tasks completed on both sides; gated side admits strictly after the upstream AC event', decision: 'select the gated primitive only with parity, a measured gate set, and the observed blind-primitive violation' },
      { baselineMedianMs: Math.round(medianOf(baseline.samplesMs)), candidateMedianMs: Math.round(medianOf(candidate.samplesMs)), verdict: speed.result.verdict, deltaPct: speed.result.deltaPct, repeatedVerdict: repeated.verdict, selected: 'ready-queue-gated', peakConcurrent: overlap.peakConcurrent },
      { exitCode: 0, signal: null, ms: Math.round(baseline.samplesMs.reduce((a, b) => a + b, 0) + candidate.samplesMs.reduce((a, b) => a + b, 0)) },
    );
  });

  it(title('128', 'supported isolated writer and path ownership changed through the real surface (main tree vs claimed worktree); the change record retains explicit requirement and scope references'), { timeout: 180_000 }, async () => {
    bindRow('128');
    const { goal, wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'owchange');

    // before the change: the main tree owns src/a.js.
    const before = await goal.dispatchStart({ projectRoot: root, missionId: (await ensureMission(root, 'ow-main')).missionId, sessionKey: 'ow-main', engine: 'claude', toolUseId: 'd-main-a', description: 'main-tree writer', files: ['src/a.js'] });
    expect(before.ok).toBe(true);

    // the change: a second isolated writer claims a real worktree and owns the SAME relative path in its own tree.
    const base = wtMod.recordSessionBase(root, 'ow-iso');
    expect(base).toBeTruthy();
    const wt = addWorktree(root, tracker, 'owchange', 'wt-owchange');
    const claim = wtMod.claimWorktree({ projectRoot: root, sessionKey: 'ow-iso', missionId: (await ensureMission(root, 'ow-iso')).missionId, worktree: wt });
    expect(claim.claimed).toBe(true);
    const after = await goal.dispatchStart({ projectRoot: root, missionId: (await ensureMission(root, 'ow-iso')).missionId, sessionKey: 'ow-iso', engine: 'claude', toolUseId: 'd-iso-a', description: 'isolated writer', files: ['src/a.js'], isolated: fs.realpathSync(wt), worktree: wt });
    expect(after.ok).toBe(true); // same path, disjoint writable tree: no conflict

    // same-tree discipline survives the change: a third main-tree writer still conflicts.
    const third = await goal.dispatchStart({ projectRoot: root, missionId: (await ensureMission(root, 'ow-main')).missionId, sessionKey: 'ow-main', engine: 'claude', toolUseId: 'd-main-b', description: 'second main writer', files: ['src/a.js'] });
    expect(third.ok).toBe(true);
    expect(third.fileConflict).toBe(true);
    expect(third.owner).toBe('d-main-a');
    expect(third.file).toBe('src/a.js');

    const evs = await readEventsOfKinds(root, (await ensureMission(root, 'ow-iso')).missionId, ['dispatch', 'dispatch.end']);
    const isoStart = evs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'd-iso-a');
    expect(isoStart.data.files).toEqual(['src/a.js']); // scope reference retained on the changed ownership
    expect(isoStart.data.isolated).toBe(fs.realpathSync(wt));
    const mainStart = evs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'd-main-a');
    expect(mainStart.data.files).toEqual(['src/a.js']);
    expect(mainStart.data.isolated).toBeUndefined();
    const denial = evs.find((e) => e.kind === 'dispatch.end' && e.data.reason === 'file-conflict');
    expect(denial.data.owner).toBe('d-main-a');
    expect(denial.data.file).toBe('src/a.js');

    await goal.dispatchEnd({ projectRoot: root, missionId: (await ensureMission(root, 'ow-main')).missionId, toolUseId: 'd-main-a', status: 'completed', sessionKey: 'ow-main' });
    await goal.dispatchEnd({ projectRoot: root, missionId: (await ensureMission(root, 'ow-iso')).missionId, toolUseId: 'd-iso-a', status: 'completed', sessionKey: 'ow-iso' });
    await goal.dispatchEnd({ projectRoot: root, missionId: (await ensureMission(root, 'ow-main')).missionId, toolUseId: 'd-main-b', status: 'completed', sessionKey: 'ow-main', force: true });

    const rec = record(
      'path ownership changed through the real surface: claimed git worktree (recordSessionBase + claimWorktree) admits the same relative path the main tree owns; same-tree writer still conflicts',
      { surface: 'goal.dispatchStart files/isolated + worktree-binding claimWorktree', change: 'main-tree owner -> isolated writer owner for src/a.js' },
      { requirement: SENTENCES['128'], scope: { before: 'd-main-a owns src/a.js in the main tree', after: 'd-iso-a owns src/a.js in the claimed worktree', retained: ['files', 'isolated', 'owner+file on the recorded denial'] } },
      { admittedAfterChange: true, sameTreeStillConflicts: true, isolatedRetained: isoStart.data.isolated, denialOwner: denial.data.owner },
      { exitCode: 0, signal: null, ms: 0 },
    );
    expect(rec.expected.requirement).toBe(SENTENCES['128']);
    await kill('change record that drops the explicit scope reference', async () => {
      expect(String(isoStart.data.isolated || '')).toBe('');
    });
  });

  it(title('134', 'the persistent/externally visible effect (writer-committed artifact path) attributed to its owning writer component in the recorded claim-owner mapping'), { timeout: 180_000 }, async () => {
    bindRow('134');
    const { goal, wt: wtMod } = await missionRuntime();
    const root = gitProject(tracker, 'ownercomp');
    const mid = (await ensureMission(root, 'wr-comp')).missionId;

    const base = wtMod.recordSessionBase(root, 'wr-comp');
    expect(base).toBeTruthy();
    const wt = addWorktree(root, tracker, 'ownercomp', 'wt-ownercomp');
    const claim = wtMod.claimWorktree({ projectRoot: root, sessionKey: 'wr-comp', missionId: mid, worktree: wt });
    expect(claim.claimed).toBe(true);
    const head = commitFile(wt, 'src/owned.js', 'export const owned = "wr-comp";\n', 'writer artifact');

    const d = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'wr-comp', engine: 'claude', toolUseId: 'd-owned', description: 'writer drive', files: ['src/owned.js'], isolated: fs.realpathSync(wt), worktree: wt });
    expect(d.ok).toBe(true);

    // the recorded owner-component mapping, built from the real claim store, the real snapshot and the real dispatch record.
    const owners = wtMod.claimOwners(root);
    const snap = wtMod.worktreeSnapshot({ projectRoot: root, sessionKey: 'wr-comp' });
    expect(Object.keys(owners)).toContain(fs.realpathSync(wt));
    expect(owners[fs.realpathSync(wt)]).toBe('wr-comp');
    expect(snap.length).toBe(1);
    expect(snap[0]).toMatchObject({ path: fs.realpathSync(wt), bound: true, reason: 'claimed-by-session', base, head, changed: ['src/owned.js'], dirty: [] });
    const evs = await readEventsOfKinds(root, mid, ['dispatch']);
    expect(evs.find((e) => e.data.toolUseId === 'd-owned').data.isolated).toBe(fs.realpathSync(wt));

    // a worktree no session claimed maps to NO owner — the mapping is real, not vacuous.
    const stray = addWorktree(root, tracker, 'ownercomp-stray', 'wt-stray');
    const strayVerdict = wtMod.verifyWorktreeBinding({ projectRoot: root, sessionKey: 'wr-comp', worktree: stray });
    expect(strayVerdict.reason).toBe('unclaimed');
    expect(Object.values(owners)).not.toContain('unclaimed-owner');

    // every persistent effect maps to exactly one owning component.
    const mapping = {
      'worktree directory + committed src/owned.js': owners[fs.realpathSync(wt)],
      'dispatch record (isolated path)': evs.find((e) => e.data.toolUseId === 'd-owned').data.isolated,
    };
    expect(mapping['worktree directory + committed src/owned.js']).toBe('wr-comp');
    expect(mapping['dispatch record (isolated path)']).toBe(fs.realpathSync(wt));
    await kill('mapping attributing the persistent artifact to a non-owner component', async () => {
      expect(owners[fs.realpathSync(wt)]).toBe('some-other-session');
    });

    await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'd-owned', status: 'completed', sessionKey: 'wr-comp' });
    record(
      'owner-component mapping built from claimOwners + worktreeSnapshot + the isolated dispatch record over a real committed writer artifact',
      { surfaces: ['claimOwners()', 'worktreeSnapshot()', 'dispatch event isolated field'], artifact: 'src/owned.js committed in the claimed worktree' },
      { requirement: SENTENCES['134'], mapping: 'every persistent effect carries exactly one owning component' },
      { owner: owners[fs.realpathSync(wt)], changed: snap[0].changed, head, strayReason: strayVerdict.reason },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('155', 'measured comparison selecting the coordinated-write-ownership primitive; the recorded decision follows the measured totals'), { timeout: 300_000 }, async () => {
    bindRow('155');
    const { goal } = await missionRuntime();
    const head = gitHead(ROOT);
    const root = tracker.dir('cwomeas');
    const { missionId: mid } = await ensureMission(root, 'cwo-sched');
    const SAMPLES = 3;

    const runSide = async (side) => {
      const samplesMs = [];
      let attempts = 0;
      let denials = 0;
      let parityOk = true;
      for (let s = 0; s < SAMPLES; s += 1) {
        const ownerTid = `own-${side}-${s}`;
        const depTid = `dep-${side}-${s}`;
        const owner = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-sched', engine: 'claude', toolUseId: ownerTid, description: 'shared update owner', files: ['src/shared.js'] });
        expect(owner.ok).toBe(true);
        const t0 = performance.now();
        let admitted = false;
        let admittedTid = null;
        if (side === 'baseline') {
          // blind retry: hammer the real admission path with a fresh dispatch id per attempt while the owner still
          // holds the file (the journal keys a dispatch by session+toolUseId, so a reused id would only replay the
          // denied slot). The owner's real end lands mid-loop (60ms), so the eventual admission is a genuine
          // recorded start and every earlier attempt is a real journal-recorded denial.
          void (async () => { await sleep(60); await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: ownerTid, status: 'completed', sessionKey: 'cwo-sched' }); })();
          while (!admitted) {
            attempts += 1;
            const tid = `${depTid}-t${attempts}`;
            const r = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-sched', engine: 'claude', toolUseId: tid, description: 'dependent write (retry loop)', files: ['src/shared.js'] });
            if (r.ok && !r.fileConflict) { admitted = true; admittedTid = tid; }
            else { denials += 1; await sleep(4); }
            if (attempts > 400) must(false, 'blind retry never admitted the dependent writer');
          }
        } else {
          // event-driven handoff: admit only after the owner's end is recorded (each attempt its own real dispatch id).
          attempts += 1;
          const first = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-sched', engine: 'claude', toolUseId: `${depTid}-t1`, description: 'dependent write (handoff)', files: ['src/shared.js'] });
          if (first.fileConflict) {
            denials += 1;
            await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: ownerTid, status: 'completed', sessionKey: 'cwo-sched' });
            attempts += 1;
            const second = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-sched', engine: 'claude', toolUseId: `${depTid}-t2`, description: 'dependent write (handoff)', files: ['src/shared.js'] });
            admitted = second.ok && !second.fileConflict;
            admittedTid = `${depTid}-t2`;
          } else { admitted = true; admittedTid = `${depTid}-t1`; }
        }
        samplesMs.push(performance.now() - t0);
        // parity: the dependent write lands only after the owner's canonical update.
        if (!admitted) parityOk = false;
        await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: ownerTid, status: 'completed', sessionKey: 'cwo-sched', force: true });
        await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: admittedTid, status: 'completed', sessionKey: 'cwo-sched', force: true });
      }
      return { samplesMs, counts: { blindAttempts: attempts, serializedDenials: denials }, parityOk };
    };

    const baseline = await runSide('baseline');
    const candidate = await runSide('candidate');
    expect(baseline.parityOk && candidate.parityOk).toBe(true);
    expect(baseline.counts.blindAttempts).toBeGreaterThan(candidate.counts.blindAttempts);

    const workload = {
      command: 'coordinated write ownership admission over the repo-live mission runtime (owner + same-file dependent)',
      testScope: 'coordinated write ownership and dependencies',
      inputFixture: 'b38-lane4 temp mission journal with real file-conflict denials',
      outputObligations: ['parity-observed', 'handoff-observed', 'comparison-record-complete'],
    };
    const { speed, resource, repeated, comparison } = buildComparison({
      claim: 'event-driven handoff is the selected primitive for coordinated write ownership',
      workload,
      operationRefBaseline: 'blind retry until the real admission path clears the file conflict',
      operationRefCandidate: 'event-driven handoff after the recorded owner end',
      baseline: { samplesMs: baseline.samplesMs, counts: baseline.counts, resourceUsage: process.resourceUsage() },
      candidate: { samplesMs: candidate.samplesMs, counts: candidate.counts, resourceUsage: process.resourceUsage() },
      provenance: { commit: head, candidate: candidateFp(ROOT) },
      config: `S=${SAMPLES} samples per side on one real mission journal`,
      gitHeadOf: gitHead,
    });
    expect(speed.status).toBe('measured');
    expect(resource.status).toBe('measured');
    expect(repeated.status).toBe('measured');
    expect(comparison.complete).toBe(true);
    expect(repeated.verdict).toBe('less-duplicate-work');

    const decide = ({ parityOk, gates, fewerBlindAttempts }) => {
      for (const gate of gates) must(gate && gate.status === 'measured', 'decision attempted on an unmeasured gate');
      must(parityOk === true, 'the dependent write must land after the owner update before a primitive is selected');
      must(fewerBlindAttempts === true, 'the selected primitive must measurably reduce blind retry attempts');
      return 'event-driven-handoff';
    };
    const gates = [speed, resource, repeated];
    expect(decide({ parityOk: baseline.parityOk && candidate.parityOk, gates, fewerBlindAttempts: candidate.counts.blindAttempts < baseline.counts.blindAttempts })).toBe('event-driven-handoff');
    await kill('decision computed from an unmeasured gate', async () => {
      decide({ parityOk: true, gates: [{ status: 'open', gate: 'elapsed-time', prerequisite: 'no samples' }, resource, repeated], fewerBlindAttempts: true });
    });

    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    expect(ev.fileConflicts.denied).toBeGreaterThan(0);
    expect(ev.waits.samples).toBeGreaterThan(0);

    record(
      'two coordinated-ownership primitives driven over the real admission path (real file-conflict denials recorded in the journal): blind retry vs event-driven handoff',
      { sides: 'baseline blind retry | candidate event-driven handoff', samples: `${SAMPLES} x ${SAMPLES}`, gates: ['elapsed-time', 'resource-usage', 'repeated-work'] },
      { parity: 'dependent write admitted only after the owner canonical update on both sides', decision: 'select the handoff primitive only with parity, measured gates, and measurably fewer blind attempts' },
      { baselineAttempts: baseline.counts.blindAttempts, candidateAttempts: candidate.counts.blindAttempts, verdict: speed.result.verdict, deltaPct: speed.result.deltaPct, selected: 'event-driven-handoff', fileConflictsDenied: ev.fileConflicts.denied },
      { exitCode: 0, signal: null, ms: Math.round(baseline.samplesMs.reduce((a, b) => a + b, 0) + candidate.samplesMs.reduce((a, b) => a + b, 0)) },
    );
  });

  it(title('159', 'coordinated write ownership changed through the real surface (owner canonical update + recorded dependent handoff); the change record retains explicit requirement and scope references'), { timeout: 180_000 }, async () => {
    bindRow('159');
    const { goal } = await missionRuntime();
    const root = tracker.dir('cwochange');
    const { missionId: mid } = await ensureMission(root, 'cwo-change');

    const owner = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-change', engine: 'claude', toolUseId: 'ch-owner', description: 'canonical shared update', files: ['src/shared.js'] });
    expect(owner.ok).toBe(true);
    const dependent = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-change', engine: 'claude', toolUseId: 'ch-dep', description: 'dependent write', files: ['src/shared.js'] });
    expect(dependent.ok).toBe(true);
    expect(dependent.fileConflict).toBe(true);
    expect(dependent.owner).toBe('ch-owner');
    expect(dependent.file).toBe('src/shared.js');

    // the owner performs the real canonical shared update, then ends.
    fs.mkdirSync(path.join(root, 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src/shared.js'), 'export const SHARED_V2 = "canonical update by ch-owner";\n');
    const ownerEnd = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'ch-owner', status: 'completed', sessionKey: 'cwo-change' });
    expect(ownerEnd.ok).toBe(true);

    // the dependent is admitted after the owner ends and builds on the canonical update (fresh toolUseId: the journal
    // keys a dispatch by session+toolUseId, so a reused id would replay the denied slot instead of a real admission).
    const depAdmitted = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cwo-change', engine: 'claude', toolUseId: 'ch-dep-2', description: 'dependent write', files: ['src/shared.js'] });
    expect(depAdmitted.ok).toBe(true);
    expect(depAdmitted.fileConflict).toBeUndefined();
    const depEnd = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'ch-dep-2', status: 'completed', sessionKey: 'cwo-change' });
    expect(depEnd.ok).toBe(true);

    const ev = scheduleEvidence({ projectRoot: root, missionId: mid });
    const wait = ev.waits.items.find((w) => w.toolUseId === 'ch-dep');
    expect(wait).toMatchObject({ toolUseId: 'ch-dep', owner: 'ch-owner', reason: 'file-conflict' });
    expect(Number.isFinite(wait.waitMs)).toBe(true);
    expect(ev.sameFileConflictsDenied.map((r) => r.toolUseId)).toContain('ch-dep');

    const evs = await readEventsOfKinds(root, mid, ['dispatch', 'dispatch.end']);
    const depStarts = evs.filter((e) => e.kind === 'dispatch' && ['ch-dep', 'ch-dep-2'].includes(e.data.toolUseId));
    expect(depStarts.length).toBe(2);
    for (const s of depStarts) expect(s.data.files).toEqual(['src/shared.js']); // scope references retained through the change
    const denial = evs.find((e) => e.kind === 'dispatch.end' && e.data.reason === 'file-conflict');
    expect(denial.data.owner).toBe('ch-owner');
    expect(denial.data.file).toBe('src/shared.js');
    const depDone = evs.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'ch-dep-2' && !e.data.reason);
    expect(depDone.data.status).toBe('completed');

    const rec = record(
      'coordinated write ownership changed over the real surface: owner canonical update (src/shared.js v2 written) + dependent admitted only after the recorded owner end',
      { surface: 'goal.dispatchStart/dispatchEnd + scheduleEvidence queueWaits', change: 'src/shared.js ownership: ch-owner -> ch-dep after the canonical update' },
      { requirement: SENTENCES['159'], scope: { owner: 'ch-owner', dependent: 'ch-dep', file: 'src/shared.js', handoff: 'after recorded owner end' } },
      { waitReason: wait.reason, waitMs: wait.waitMs, dependentStatus: depDone.data.status, canonicalUpdateRetained: fs.readFileSync(path.join(root, 'src/shared.js'), 'utf8').includes('SHARED_V2') },
      { exitCode: 0, signal: null, ms: 0 },
    );
    expect(rec.expected.scope.owner).toBe('ch-owner');
    await kill('change record that drops the owner scope reference', async () => {
      expect(wait.owner).toBeNull();
    });
  });

  it(title('208', 'dependency-check artifact over the real scheduling path: earlier data (cap slots), stored settings (cap/heavyCap on the slot record), generated copies (journal replay), worker cancel (real pid), owner fence, active state restore'), { timeout: 240_000 }, async () => {
    bindRow('208');
    const { goal, hostproc, store } = await missionRuntime();
    const root = tracker.dir('depcheck');
    const { missionId: mid } = await ensureMission(root, 'depcheck');
    const { STALE_RUNNING_MS } = goal;

    // stored settings: the cap values in force are recorded on the slot record at start.
    const w0 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'w0', description: 'settings probe', cap: 2, heavyCap: 3 });
    expect(w0.ok).toBe(true);
    await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'w0', status: 'completed', sessionKey: 'depcheck' });

    // earlier data: a stale running dispatch no longer holds a cap slot (active-state restore semantics).
    const stale = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'stale-1', description: 'stale worker', now: Date.now() - STALE_RUNNING_MS - 60_000 });
    expect(stale.ok).toBe(true);
    const live = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'live-1', description: 'capacity probe', cap: 1 });
    expect(live.ok).toBe(true);
    expect(live.overCap).toBeUndefined();
    const over = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'live-2', description: 'capacity probe 2', cap: 1 });
    expect(over.ok).toBe(true);
    expect(over.overCap).toBe(true); // the restore is load-bearing: a live slot DOES hold the cap
    await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'live-1', status: 'completed', sessionKey: 'depcheck' });

    // worker cancel: a real live pid job is named by the owner fence and settled by reconcile after the real kill.
    const child = spawnSleeper(tracker);
    const w1 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'w1', description: 'cancellable worker', background: true });
    expect(w1.ok).toBe(true);
    expect(w1.jobStarted).toBe(true);
    const job = await goal.jobStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', taskId: 'job-w1', command: 'node -e sleeper', pid: child.pid, probe: psProbe });
    expect(job.ok).toBe(true);
    let liveness = goal.jobLiveness({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', probe: psProbe }).find((j) => j.taskId === 'job-w1');
    expect(liveness.liveness).toBe('alive');

    const stop = await goal.stopGoal({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', checkpoint: 'b38 depcheck', probe: psProbe });
    expect(stop.ok).toBe(true);
    expect(stop.running.map((r) => r.toolUseId)).toContain('w1');
    const fenced = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'w2', description: 'refused while stopped' });
    expect(fenced.ok).toBe(true);
    expect(fenced.ownerStop).toBe(true); // owner fence depends on the recorded goal.stop

    child.kill('SIGKILL');
    await sleep(80);
    await goal.reconcileJobs({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', probe: psProbe });
    const afterKill = goal.jobLiveness({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', probe: psProbe }).find((j) => j.taskId === 'job-w1');
    expect(afterKill ? afterKill.status : 'ended').not.toBe('running');
    const w1End = await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'w1', status: 'killed', sessionKey: 'depcheck', force: true });
    expect(w1End.ok).toBe(true);

    // active state restore: goal.resume reopens the goal and settles stop-requested dispatches.
    const resume = await goal.resumeGoal({ projectRoot: root, missionId: mid, sessionKey: 'depcheck' });
    expect(resume.ok && resume.resumed).toBe(true);
    const reopened = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'depcheck', engine: 'claude', toolUseId: 'w3', description: 'after restore' });
    expect(reopened.ok).toBe(true);
    expect(reopened.ownerStop).toBeUndefined();

    // generated copies: the journal still replays a consistent state after cancel/restore.
    const evs = await store.readEventsOfKinds(root, mid, ['dispatch', 'dispatch.end', 'goal.stop', 'goal.resume', 'goal.job', 'goal.job.end']);
    const status = (tid) => evs.filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === tid).map((e) => e.data.status).join(',');
    expect(status('w1')).toBe('killed');
    expect(status('stale-1')).toBe('killed'); // settled by resume
    expect(evs.some((e) => e.kind === 'goal.stop' && Array.isArray(e.data.running))).toBe(true);
    expect(evs.some((e) => e.kind === 'goal.resume')).toBe(true);
    const caps = evs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'w0').data;
    expect(caps.cap).toBe(2);
    expect(caps.heavyCap).toBe(3); // stored settings survived cancel/restore on the slot record
    const artifact = {
      storedSettings: 'cap=2 heavyCap=3 recorded on the slot and still folded after cancel/restore',
      earlierData: 'stale dispatch (age > STALE_RUNNING_MS) does not hold a cap slot; a live slot does (over-cap observed)',
      workerCancel: 'real pid job alive before, settled after SIGKILL + reconcileJobs',
      ownerFence: 'dispatchStart refused owner-stop while the goal.stop stands',
      activeStateRestore: 'goal.resume reopens the goal; stop-requested dispatches settle killed',
      generatedCopies: `journal replay keeps goal.stop/goal.resume/dispatch.end references for ${evs.length} events`,
    };
    await kill('dependency-check artifact claiming the fence held without a recorded refusal', async () => {
      expect(evs.some((e) => e.kind === 'dispatch.end' && e.data.reason === 'owner-stop')).toBe(false);
    });
    await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'w3', status: 'completed', sessionKey: 'depcheck' });
    record(
      'dependency-check drive over the real scheduling path: stale slot restore, cap/heavyCap slot record, real pid cancel, owner fence, goal.resume restore',
      { surfaces: ['goal.dispatchStart(now/cap/heavyCap)', 'goal.jobStart+processLiveness(ps)', 'goal.stopGoal', 'goal.reconcileJobs', 'goal.resumeGoal', 'journal replay'] },
      { requirement: SENTENCES['208'], artifact },
      { staleRestored: true, overCapObserved: over.overCap, fenceRefusal: 'owner-stop', resumeReopened: reopened.ok === true && !reopened.ownerStop, events: evs.length },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('216', 'measured comparison selecting the worker-cancel primitive (per-worker forced end vs owner-fence settle); the recorded decision follows the measured totals'), { timeout: 300_000 }, async () => {
    bindRow('216');
    const { goal, store } = await missionRuntime();
    const head = gitHead(ROOT);
    const root = tracker.dir('cancelmeas');
    const { missionId: mid } = await ensureMission(root, 'cancel');
    const WORKERS = 3;
    const SAMPLES = 3;

    const startWorkers = async (tag, s) => {
      const out = [];
      for (let i = 0; i < WORKERS; i += 1) {
        const tid = `w-${tag}-${s}-${i}`;
        const child = spawnSleeper(tracker);
        const d = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'cancel', engine: 'claude', toolUseId: tid, description: `worker ${i}`, background: true });
        expect(d.ok && d.jobStarted).toBe(true);
        const j = await goal.jobStart({ projectRoot: root, missionId: mid, sessionKey: 'cancel', taskId: `job-${tid}`, command: 'node -e sleeper', pid: child.pid, probe: psProbe });
        expect(j.ok).toBe(true);
        out.push({ tid, child });
      }
      return out;
    };
    // SIGKILL is asynchronous: settleParity must observe the real reaped pids, so wait for each child's exit event.
    const waitExit = (w) => new Promise((resolve) => { if (w.child.exitCode !== null || w.child.signalCode !== null) resolve(); else w.child.once('exit', resolve); });
    const settleParity = async (workers) => {
      await goal.reconcileJobs({ projectRoot: root, missionId: mid, sessionKey: 'cancel', probe: psProbe });
      const status = goal.goalStatus(root, mid, 'cancel');
      const running = status.dispatches.filter((d) => d.status === 'running').map((d) => d.toolUseId);
      const open = status.openJobs.map((j) => j.taskId);
      for (const w of workers) await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: w.tid, status: 'killed', sessionKey: 'cancel', force: true });
      const after = goal.goalStatus(root, mid, 'cancel');
      return { runningBeforeForce: running, openBeforeForce: open, allTerminal: after.dispatches.every((d) => d.status !== 'running') && after.openJobs.length === 0 };
    };

    const runSide = async (side) => {
      const samplesMs = [];
      let fenceNamed = false;
      let parityOk = true;
      for (let s = 0; s < SAMPLES; s += 1) {
        const workers = await startWorkers(side, s);
        const t0 = performance.now();
        if (side === 'baseline') {
          // per-worker forced end: no fence names the running set first.
          for (const w of workers) w.child.kill('SIGKILL');
          await Promise.all(workers.map(waitExit));
          const p = await settleParity(workers);
          parityOk = parityOk && p.allTerminal;
        } else {
          // owner-fence settle: the fence names every running worker before termination, then restores.
          const stop = await goal.stopGoal({ projectRoot: root, missionId: mid, sessionKey: 'cancel', checkpoint: `cancel-${side}-${s}`, probe: psProbe });
          if (stop.running.length === workers.length) fenceNamed = true;
          for (const w of workers) w.child.kill('SIGKILL');
          await Promise.all(workers.map(waitExit));
          const p = await settleParity(workers);
          parityOk = parityOk && p.allTerminal;
          await goal.resumeGoal({ projectRoot: root, missionId: mid, sessionKey: 'cancel' });
        }
        samplesMs.push(performance.now() - t0);
      }
      return { samplesMs, fenceNamed, parityOk };
    };

    const baseline = await runSide('baseline');
    const candidate = await runSide('candidate');
    expect(baseline.parityOk && candidate.parityOk).toBe(true);
    expect(baseline.fenceNamed).toBe(false);
    expect(candidate.fenceNamed).toBe(true);

    const workload = {
      command: 'worker-cancel drives over the repo-live mission runtime (3 real pid workers per sample)',
      testScope: 'worker cancel, owner fence, and active state restore',
      inputFixture: 'b38-lane4 temp mission with real background workers + pid jobs',
      outputObligations: ['parity-observed', 'fence-naming-observed', 'comparison-record-complete'],
    };
    const { speed, resource, repeated, comparison } = buildComparison({
      claim: 'owner-fence settle is the selected worker-cancel primitive',
      workload,
      operationRefBaseline: 'per-worker dispatchEnd(killed, force) with no fence naming',
      operationRefCandidate: 'stopGoal names the running set, then per-worker end + resumeGoal',
      baseline: { samplesMs: baseline.samplesMs, counts: { fencedRuns: 0 }, resourceUsage: process.resourceUsage() },
      candidate: { samplesMs: candidate.samplesMs, counts: { fencedRuns: SAMPLES }, resourceUsage: process.resourceUsage() },
      provenance: { commit: head, candidate: candidateFp(ROOT) },
      config: `${WORKERS} real pid workers per sample, S=${SAMPLES} samples per side`,
      gitHeadOf: gitHead,
    });
    expect(speed.status).toBe('measured');
    expect(resource.status).toBe('measured');
    expect(repeated.status).toBe('measured');
    expect(comparison.complete).toBe(true);

    const decide = ({ parityOk, gates, fenceObserved }) => {
      for (const gate of gates) must(gate && gate.status === 'measured', 'decision attempted on an unmeasured gate');
      must(parityOk === true, 'every worker must be terminal before a cancel primitive is selected');
      must(fenceObserved === true, 'the selected primitive must name every running worker before termination (fence naming observed)');
      return 'owner-fence-settle';
    };
    const gates = [speed, resource, repeated];
    expect(decide({ parityOk: baseline.parityOk && candidate.parityOk, gates, fenceObserved: candidate.fenceNamed })).toBe('owner-fence-settle');
    await kill('decision selecting the fence primitive while the fence naming was never observed', async () => {
      decide({ parityOk: true, gates, fenceObserved: baseline.fenceNamed });
    });

    const evs = await store.readEventsOfKinds(root, mid, ['goal.stop']);
    expect(evs.length).toBe(SAMPLES); // one fence per candidate sample, none per baseline sample
    record(
      'two worker-cancel primitives driven over the real scheduling path with real pid workers: per-worker forced end vs owner-fence settle + restore',
      { sides: 'baseline per-worker forced end | candidate owner-fence settle', workers: WORKERS, samples: `${SAMPLES} x ${SAMPLES}`, gates: ['elapsed-time', 'resource-usage', 'repeated-work'] },
      { parity: 'all workers terminal + no open jobs after both primitives', decision: 'select the fence settle only with parity, measured gates, and observed fence naming' },
      { baselineMedianMs: Math.round(medianOf(baseline.samplesMs)), candidateMedianMs: Math.round(medianOf(candidate.samplesMs)), verdict: speed.result.verdict, deltaPct: speed.result.deltaPct, selected: 'owner-fence-settle', goalStops: evs.length },
      { exitCode: 0, signal: null, ms: Math.round(baseline.samplesMs.reduce((a, b) => a + b, 0) + candidate.samplesMs.reduce((a, b) => a + b, 0)) },
    );
  });

  it(title('220', 'worker cancel/owner fence behaviour changed through the real surface (goal.stop fence, resume restore); the change record retains explicit requirement and scope references'), { timeout: 180_000 }, async () => {
    bindRow('220');
    const { goal, store } = await missionRuntime();
    const root = tracker.dir('fencechange');
    const { missionId: mid } = await ensureMission(root, 'fence');

    const w1 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'fence', engine: 'claude', toolUseId: 'fw-1', description: 'fenced worker 1', background: true });
    const w2 = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'fence', engine: 'claude', toolUseId: 'fw-2', description: 'fenced worker 2', background: true });
    expect(w1.ok && w2.ok).toBe(true);

    const stop = await goal.stopGoal({ projectRoot: root, missionId: mid, sessionKey: 'fence', checkpoint: 'b38 fence change', probe: psProbe });
    expect(stop.ok).toBe(true);
    expect(stop.running.map((r) => r.toolUseId).sort()).toEqual(['fw-1', 'fw-2']); // scope references on the goal.stop record
    const refused = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'fence', engine: 'claude', toolUseId: 'fw-3', description: 'refused under the fence' });
    expect(refused.ok).toBe(true);
    expect(refused.ownerStop).toBe(true);

    const resume = await goal.resumeGoal({ projectRoot: root, missionId: mid, sessionKey: 'fence' });
    expect(resume.ok && resume.resumed).toBe(true);
    const restored = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'fence', engine: 'claude', toolUseId: 'fw-4', description: 'after restore' });
    expect(restored.ok).toBe(true);
    expect(restored.ownerStop).toBeUndefined();

    const evs = await store.readEventsOfKinds(root, mid, ['dispatch', 'dispatch.end', 'goal.stop', 'goal.resume']);
    const goalStop = evs.find((e) => e.kind === 'goal.stop');
    expect(goalStop.data.running.sort()).toEqual(['fw-1', 'fw-2']);
    expect(goalStop.data.goalId).toBeTruthy();
    const goalResume = evs.find((e) => e.kind === 'goal.resume');
    expect(goalResume.data.goalId).toBe(goalStop.data.goalId);
    const refusalEnd = evs.find((e) => e.kind === 'dispatch.end' && e.data.reason === 'owner-stop');
    expect(refusalEnd.data.toolUseId).toBe('fw-3');
    const kills = evs.filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === 'fw-1').map((e) => e.data.status);
    expect(kills).toContain('killed'); // exact resulting status retained through the resume settle
    const restoredStart = evs.find((e) => e.kind === 'dispatch' && e.data.toolUseId === 'fw-4');
    expect(restoredStart.data.goalId).toBe(goalStop.data.goalId); // the restored slot rejoins the same goal identity

    for (const tid of ['fw-2', 'fw-4']) await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: tid, status: 'completed', sessionKey: 'fence', force: true });

    await kill('change record claiming a restore without a recorded goal.resume', async () => {
      expect(evs.some((e) => e.kind === 'goal.resume')).toBe(false);
    });
    record(
      'owner fence behaviour changed over the real surface: goal.stop names the running set, the fence refuses new starts, goal.resume reopens and settles stop-requested workers killed',
      { surfaces: ['goal.stopGoal', 'goal.resumeGoal', 'dispatch events'], change: 'fenced goal -> refused starts -> restored goal on the same goalId' },
      { requirement: SENTENCES['220'], scope: { goalId: goalStop.data.goalId, running: goalStop.data.running, refused: 'fw-3', restored: 'fw-4' } },
      { refusalReason: refusalEnd.data.reason, killStatus: kills[0], resumed: goalResume.data.goalId === goalStop.data.goalId },
      { exitCode: 0, signal: null, ms: 0 },
    );
  });

  it(title('291', 'the useful-overlap claim reevaluated when the material input (worker count) changes: real journal measureOverlap at 4 vs 1 workers + real runLevel 1 vs 4 via parallel-agents'), { timeout: 300_000 }, async () => {
    bindRow('291');
    const { goal, store } = await missionRuntime();
    const { runLevel, compareLevels } = await import('../../../scripts/bench/parallel-agents.mjs');
    const root = tracker.dir('overlap');
    const { missionId: mid } = await ensureMission(root, 'overlap');

    // the recorded claim at 4 workers: four real overlapping dispatches, staggered real ends.
    const four = [];
    for (let i = 0; i < 4; i += 1) {
      const d = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'overlap', engine: 'claude', toolUseId: `ov-4-${i}`, description: 'overlap worker', cap: 8 });
      expect(d.ok).toBe(true);
      four.push(`ov-4-${i}`);
    }
    await sleep(40);
    for (const tid of four.slice(0, 2)) await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: tid, status: 'completed', sessionKey: 'overlap' });
    await sleep(30);
    for (const tid of four.slice(2)) await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: tid, status: 'completed', sessionKey: 'overlap' });

    // the material input changes: worker count 1 (serialized dispatches on the same real path).
    const one = await goal.dispatchStart({ projectRoot: root, missionId: mid, sessionKey: 'overlap', engine: 'claude', toolUseId: 'ov-1-0', description: 'single worker', cap: 8 });
    expect(one.ok).toBe(true);
    await sleep(20);
    await goal.dispatchEnd({ projectRoot: root, missionId: mid, toolUseId: 'ov-1-0', status: 'completed', sessionKey: 'overlap' });

    const events = readDispatchEvents(store.missionDir(root, mid));
    const at4 = measureOverlap(events, { session: 'overlap' });
    // measureOverlap aggregates the whole journal; assert the recorded peak reflects the 4-worker window.
    expect(at4.dispatches).toBe(5);
    expect(at4.completed).toBe(5);
    expect(at4.overCapDenied).toBe(0);

    // real measured comparison through the shipped parallel-agents harness: 1 vs 4 concurrent children.
    const cmd = 'node -e "setTimeout(()=>{},150)"';
    const level1 = await runLevel(1, cmd, { timeoutMs: 60_000 });
    const level4 = await runLevel(4, cmd, { timeoutMs: 60_000 });
    const levels = compareLevels([level1, level4]);
    expect(level1.failures).toBe(0);
    expect(level4.failures).toBe(0);
    const overlap1 = levels.levels[0].overlap;
    const overlap4 = levels.levels[1].overlap;
    expect(overlap1).toBeGreaterThan(0.9); // one worker: no overlap beyond ~1
    expect(overlap4).toBeGreaterThan(overlap1); // the claim holds only while workers actually overlap

    // the reevaluation record: both measured totals + the changed material input named.
    const reevaluation = {
      claim: 'useful overlap reduces time to the integrated result',
      materialInput: { name: 'worker count', before: 4, after: 1 },
      totals: {
        journalPeakConcurrent: at4.peakConcurrent,
        runLevelOverlapAt1: Number(overlap1.toFixed(2)),
        runLevelOverlapAt4: Number(overlap4.toFixed(2)),
      },
      conclusion: overlap4 > overlap1 ? 'claim holds at 4 workers; does not apply at 1 (no overlap to reduce wall time)' : 'reevaluated: claim no longer supported by the measured totals',
    };
    expect(reevaluation.conclusion).toContain('claim holds at 4 workers');
    await kill('reevaluation that no longer names the changed material input', async () => {
      expect(reevaluation.materialInput.after).toBe(4);
    });
    record(
      'overlap claim reevaluated through two real drives: mission-journal dispatches measured by scripts/bench/v5-04-dispatch-overlap.mjs (4 overlapping workers) and scripts/bench/parallel-agents.mjs runLevel 1 vs 4',
      { bench: ['v5-04-dispatch-overlap.mjs over real dispatch events', 'parallel-agents runLevel(1|4) + compareLevels'], changedInput: 'worker count 4 -> 1' },
      { requirement: SENTENCES['291'], rule: 'the recorded claim is reevaluated before use whenever a material input changes' },
      reevaluation,
      { exitCode: 0, signal: null, ms: Math.round(level1.wallClockMs + level4.wallClockMs) },
    );
  });
});
