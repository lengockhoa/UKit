// V5-12 one, four and eight jobs, and the cost of the test suite: what 5.2.83 and the packed tree measured, and the shipped runner and slots driven here. Cases: 38.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chooseApproach, compareRuns } from '../../../scripts/bench/speed-compare.mjs';
import { ARMS, CHG, D, G, K, LV, R, S, V, VER, X, asRecord, git, known, med, num, overlap, range, suiteRuns, uniq } from './l4-speed-record.mjs';
import { row } from './l4-memory-drive.mjs';
import { speedDrive } from './l4-speed-drive.mjs';

let o; beforeAll(async () => { o = await speedDrive(); }, 600_000); afterAll(() => o?.cleanup());
const T = (n) => K.levels[n]; const green = (r) => r.exit === 0 && r.verdict === 'PASS'; const last = (l) => Math.max(...l.map((r) => r.endMs));

describe('V5-12 one, four and eight jobs', () => {
  it('V5-12:082 the same work runs with one, four and eight jobs, and the limit is the number that ran', () => {
    expect(X.suite.levels).toEqual(LV); for (const n of LV) { for (const a of ARMS) { expect(G.levels[n][a].length).toBeGreaterThanOrEqual(2); expect(G.levels[n][a].every((r) => r.workers === n && r.command.endsWith(`--workers ${n}`) && num(r.ms))).toBe(true); } expect(overlap(T(n).rows)).toBeLessThanOrEqual(n); }
    expect(overlap(T(8).rows)).toBeGreaterThan(overlap(T(1).rows)); expect([1, 4, 8].map((n) => o.slots[n].peak)).toEqual([1, 4, 8]);
  });
  it('V5-12:084 a task is ready when what it depends on is verified, and its wait for a slot is its own number', () => {
    for (const n of LV) { const t = T(n); const { [t.integrationTask]: join, ...first } = t.readyAt; expect(Object.keys(first)).toHaveLength(X.tasks.count); expect(Math.max(...Object.values(first))).toBeLessThan(1000); expect(join).toBeGreaterThanOrEqual(last(t.rows)); expect(t.metrics).toHaveLength(8); expect(t.metrics.every((m) => num(m.queuedMs) && m.execMs > 0)).toBe(true); }
    expect(Math.max(...T(1).metrics.map((m) => m.queuedMs))).toBeGreaterThan(Math.max(...T(8).metrics.map((m) => m.queuedMs))); expect(o.slots[1].waited).toBeGreaterThanOrEqual(7); expect(o.slots[8].waited).toBeLessThan(o.slots[1].waited);
  });
  it('V5-12:085 the total after the parallel work holds the conflict, the review and the check of the joined tree', () => {
    const i = K.integration; expect(i.steps.some((s) => s.status === 'refused' && s.dirtyAfter === 0 && !s.headMoved)).toBe(true); expect(i.conflict.conflicted).toBe(true); expect(i.conflict.resolved.status).toBe('landed'); expect(i.review.exit).toBe(0); expect(i.review.files).toBeGreaterThan(0); expect(green(i.revalidation)).toBe(true);
    expect(i.totalMs).toBeGreaterThanOrEqual(i.landMs + i.conflict.ms + i.review.ms + i.revalidation.ms - 50); expect(Math.min(i.landMs, i.conflict.ms, i.review.ms, i.revalidation.ms)).toBeGreaterThan(0);
  });
  it('V5-12:087 capacity follows the resource that is short and the work that may run', () => {
    const c = o.capacity; expect(c.caps).toEqual({ cpu: 4, memory: 2, owner: 3 }); expect(c.noMemory).toMatchObject({ ok: false, reason: expect.stringMatching(/available 100 MB < needed/) }); expect(c.critical).toMatchObject({ ok: false, reason: expect.stringMatching(/pressure critical/) }); expect(c.sameResource).toMatchObject({ ok: false, reason: 'exclusive resource busy: db' }); expect([c.other.ok, c.again.ok]).toEqual([true, true]);
    expect(G.lowMemory).toMatchObject({ exit: 2, verdict: 'INCOMPLETE', counts: { passed: 0 } });
  });
  it('V5-12:094 the number of jobs is chosen from measured totals of the same eight tasks, and a fast option without a proof is not chosen', () => {
    const opts = LV.map((n) => ({ name: `n${n}`, totalMs: T(n).elapsedMs, endToEndProof: T(n).rows.every(green) ? 'pass' : 'fail' })); const pick = chooseApproach(opts); expect(pick.chosen).toBe(opts.reduce((a, b) => (b.totalMs < a.totalMs ? b : a)).name); expect(pick.chosen).not.toBe('n1');
    expect(chooseApproach([{ name: 'unproved', totalMs: 1 }, ...opts]).chosen).toBe(pick.chosen); expect(o.slots[8].ms).toBeLessThan(o.slots[1].ms);
  });
  it('V5-12:281 the most jobs at once and the elapsed time are compared only between runs of equal quality', () => {
    expect(uniq(suiteRuns.map((r) => r.casesSha))).toHaveLength(1); expect(suiteRuns.every(green)).toBe(true); for (const n of LV) { expect(T(n).rows.every((r) => green(r) && r.evidenceAccepted)).toBe(true); expect(num(T(n).elapsedMs)).toBe(true); for (const a of ARMS) expect(range(G.levels[n][a].map((r) => r.ms))[0]).toBeGreaterThan(0); }
    const base = asRecord('cand', G.levels[1].cand); expect(compareRuns(base, asRecord('cand', G.levels[1].cand, { acceptedEvidence: [{ check: 'suite', ref: 'x', ok: false }] })).verdict).toBe('not-accepted'); expect(R.boundaries.platform).toBe('darwin-arm64 only');
  });
  it('V5-12:282 eight tasks that do not depend on each other pass their own test at every level', () => {
    const shape = (n) => T(n).rows.map((r) => [r.task, r.tests, r.verdict]).sort(); expect(shape(4)).toEqual(shape(1)); expect(shape(8)).toEqual(shape(1)); expect(shape(1)).toHaveLength(8); expect(uniq(LV.map((n) => T(n).base))).toHaveLength(1); for (const n of LV) expect(uniq(T(n).wts)).toHaveLength(8); expect(LV.map((n) => o.slots[n].done)).toEqual([8, 8, 8]);
  });
  it('V5-12:283 the time the tasks were working is counted beside the longest path', () => {
    for (const n of LV) { const t = T(n); const busy = t.metrics.reduce((s, m) => s + m.execMs, 0); const longest = Math.max(...t.metrics.map((m) => m.queuedMs + m.execMs)); expect(t.elapsedMs).toBeGreaterThanOrEqual(longest); expect(busy).toBeGreaterThan(0); expect(busy / t.elapsedMs).toBeLessThanOrEqual(n + 0.01); if (n === 8) expect(busy / t.elapsedMs).toBeGreaterThan(1.5); }
    expect(o.slots[1].ms).toBeGreaterThanOrEqual(8 * 120); expect(o.slots[1].rows).toBe(8);
  });
  it('V5-12:285 joining the work and running it again have their own times', () => {
    const i = K.integration; expect(i.steps).toHaveLength(8); expect(i.steps.every((s) => s.landMs > 0)).toBe(true); expect(i.revalidation).toMatchObject({ exit: 0, verdict: 'PASS', files: G.files + 8 }); expect(i.revalidation.ms).toBeGreaterThan(0); expect(num(i.conflict.resolved.landMs)).toBe(true); expect(i.userHeadSame).toBe(true);
  });
  it('V5-12:289 after a correction the check runs again, and the old proof is not used for the changed code', () => {
    for (const n of LV) expect(G.broken[n]).toMatchObject({ exit: 1, verdict: 'FAIL' }); expect(green(G.repaired)).toBe(true); expect(o.plannedAfter.shared.status).toBe('cached'); expect(o.plannedBroken.shared).toMatchObject({ status: 'required' }); expect(o.plannedBroken.shared.key).not.toBe(o.plannedAfter.shared.key); expect([o.broken.verdict, o.repaired.verdict]).toEqual(['FAIL', 'PASS']);
  });
  it('V5-12:290 the levels were run by the installed commands of both versions', () => {
    expect(G.versions).toEqual(VER); expect(R.candidate.installedVersion).toBe(R.candidate.version); expect(R.comparator.installedVersion).toBe('5.2.83'); expect(suiteRuns.every((r) => r.mode === 'live-cli' && r.command.startsWith('node .claude/ukit/index/test-batches.mjs run'))).toBe(true); for (const n of LV) expect(V.workers[n].session.mode).toBe('live-host');
  });
  it('V5-12:291 a plan made before its input changed is not used, and work on a moved base is refused', () => {
    expect(o.between).toEqual({ before: true, after: false }); expect(K.integration.steps.find((s) => s.status === 'refused').reason).toBeTruthy(); expect(o.plannedBroken.two.status).toBe('required'); expect(G.planThenRun.run.files).toBe(G.files + 1); expect(green(G.planThenRun.run)).toBe(true);
  });
  it('V5-12:292 a level counts as finished only with its own result, and a run without all results is not a pass', () => {
    expect(o.receipt.full).toMatchObject({ verdict: 'PASS', exitCode: 0 }); expect(o.receipt.missing).toMatchObject({ verdict: 'INCOMPLETE', exitCode: 2 }); expect(G.lowMemory.batches.notRun.length).toBe(G.lowMemory.batches.planned); for (const n of LV) { expect(T(n).graph.statuses[T(n).integrationTask]).toBe('pending'); expect(Object.values(T(n).graph.statuses).filter((s) => s === 'verified')).toHaveLength(8); }
  });
  it('V5-12:293 the result a person reads names the verdict, the counts and the failing cases', () => {
    expect(o.broken.failed.sort()).toEqual(['tests/shared.test.js > shared', 'tests/two.test.js > two']); expect(o.broken.counts).toMatchObject({ failed: 2 }); for (const n of LV) { expect(G.broken[n].files).toBe(G.files); expect(G.broken[n].fileErrors).toContain('tests/decision/protocol.test.js'); const s = V.workers[n].schedule; expect(s.admitted).toBe(8); expect(s.dispatches).toBe(8 + s.denied.total); expect(s.peak.concurrency).toBeLessThanOrEqual(n); expect(s.caps.dispatchCap).toBe(n); }
  });
  it('V5-12:294 the owner settings and the slot limit decide what really runs', () => {
    expect(o.full).toMatchObject({ verdict: 'PASS', workers: 1, batches: { planned: 2, completed: 2 } }); for (const n of LV) { expect(o.slots[n].waited).toBeGreaterThanOrEqual(8 - n); expect(o.slots[n].peak).toBe(n); } expect(suiteRuns.every((r) => r.batches.completed === r.batches.planned && r.batches.notRun.length === 0)).toBe(true); expect(LV.map((n) => V.workers[n].schedule.peakConcurrency <= n)).toEqual([true, true, true]);
  });
  it('V5-12:295 the broken input was put in a copy, was repaired there, and the user checkout did not move', () => {
    for (const n of LV) expect(G.broken[n].verdict).toBe('FAIL'); expect(G.repaired.casesSha).toBe(suiteRuns[0].casesSha); expect(K.integration.userHeadSame).toBe(true); expect(LV.flatMap((n) => T(n).wts).every((w) => w.startsWith('<W>/'))).toBe(true); expect(o.brokenAll.verdict).toBe('FAIL'); expect(o.repaired.verdict).toBe('PASS');
  });
  it('V5-12:297 a change of one file leaves the proof of an unrelated test in use', () => {
    expect(o.leafProof[0]).toHaveLength(1); expect(o.leafProof[1]).toEqual(o.leafProof[0]); expect(o.plannedBroken.leaf.key).toBe(o.planned.leaf.key); expect(o.plannedBroken.leaf.why).toMatch(/no import path to changed file/); expect(o.plannedBroken.shared.key).not.toBe(o.planned.shared.key);
  });
  it('V5-12:298 after an update the owner number of workers and the same cases are still used', () => {
    const u = G.olderState; expect(u.updateExit).toBe(0); expect(u.projectVersion).toBe(R.candidate.version); expect(u.settingsShaAfter).toBe(u.settingsSha); expect([u.before.workers, u.after.workers]).toEqual([2, 2]); expect(green(u.after)).toBe(true); expect(u.after.casesSha).toBe(u.before.casesSha);
  });
  it('V5-12:299 each run has its candidate, host, load, input and final result', () => {
    expect(R.candidate).toMatchObject({ commit: expect.stringMatching(/^[0-9a-f]{40}$/), sha256: expect.stringMatching(/^[0-9a-f]{64}$/), integrity: expect.stringMatching(/^sha512-/) }); expect(R.host).toMatchObject({ os: expect.stringMatching(/^Darwin/), node: expect.stringMatching(/^v/), cpus: expect.any(Number), ramMb: expect.any(Number) }); for (const r of suiteRuns) { expect(r.load).toHaveLength(2); expect(r.runId).toMatch(/^run-/); expect(r.verdict).toBe('PASS'); expect(r.casesSha).toMatch(/^[0-9a-f]{64}$/); } expect(uniq(suiteRuns.map((r) => r.runId))).toHaveLength(suiteRuns.length);
  });
  it('V5-12:300 the packed code is the changed code, and the requirement text is the accepted one', () => {
    expect(CHG.speedClaims.every((c) => row(c.item).textSha === c.textSha)).toBe(true); expect(CHG.master['V5-12'][0]).toMatchObject({ ref: expect.stringMatching(/ALL-PROMPTS/), sha256: expect.stringMatching(/^[0-9a-f]{64}$/) }); if (known(R.candidate.commit) && known(CHG.headCommit)) expect(git('diff', '--name-only', CHG.headCommit, R.candidate.commit, '--', 'src', 'bin', 'native', 'template_project').stdout).toBe('');
  });
});

describe('V5-12 test suite and memory', () => {
  it('V5-12:102 a run is split into listing, batches and what is around them', () => {
    for (const r of suiteRuns) { const p = r.phases; expect([p.beforeFirstListingMs, p.firstBatchStartMs, p.afterLastBatchMs].every(num)).toBe(true); expect(p.listingMs.length).toBeGreaterThan(0); expect(p.batchProcessMs).toHaveLength(r.batches.planned); expect(p.processes.run).toBe(r.batches.planned); expect(r.ms).toBeGreaterThanOrEqual(r.runnerMs); }
    expect(G.framework.durationLine).toMatch(/transform .*setup .*collect .*tests .*prepare/); expect(G.framework.exit).toBe(0);
  });
  it('V5-12:103 memory of the whole process tree and swap were sampled during every run', () => {
    for (const { sampled: s, maxBatchRssMb } of suiteRuns) { expect(s.samples).toBeGreaterThan(3); expect(s.peakTreeRssMb).toBeGreaterThanOrEqual(maxBatchRssMb); expect(s.swapPeakMb).toBeGreaterThanOrEqual(Math.max(s.swapBeforeMb, s.swapAfterMb)); expect(s.peakProcesses).toBeGreaterThan(1); } expect(o.full.rss).toBeGreaterThan(0);
  });
  it('V5-12:104 growing memory and a forgotten test run are named, a steady or young one is not', () => {
    expect(o.watch).toEqual({ shells: [[11, 'runner'], [13, 'shell']], growing: ['batch-peak-drift'], steady: [] }); expect(suiteRuns.every((r) => r.load.every(num))).toBe(true);
  });
  it('V5-12:108 the run hands on a verdict, or exactly what is missing', () => {
    expect(o.noTest).toMatchObject({ exit: 2, verdict: 'INCOMPLETE' }); expect(o.noTest.warnings.join()).toMatch(/inventory is empty/); expect(G.missing).toMatchObject({ exit: 2, verdict: 'INCOMPLETE' }); expect(o.receipt.missing.blockers?.[0]?.kind ?? JSON.stringify(o.receipt.missing)).toMatch(/missing-results/); expect(o.full).toMatchObject({ exit: 0, verdict: 'PASS' }); expect(LV.every((n) => T(n).rows.every((r) => r.evidenceAccepted))).toBe(true);
  });
  it('V5-12:109 the installed command started the framework, and the framework ran the files', () => {
    for (const r of suiteRuns) { expect(r.phases.processes).toMatchObject({ runner: 1 }); expect(r.phases.processes.run).toBeGreaterThan(0); expect(r.counts.passed).toBe(r.cases); expect(r.files).toBe(G.files); } expect(o.full.files).toEqual(['tests/leaf.test.js', 'tests/shared.test.js', 'tests/two.test.js']); expect(o.history).toBe(true);
  });
  it('V5-12:111 input or memory that changes between the plan and the run is seen', () => {
    expect(o.between.after).toBe(false); expect(G.planThenRun.run.casesSha).not.toBe(suiteRuns[0].casesSha); expect(G.planThenRun.run.files).toBe(G.files + 1); expect(G.lowMemory.batches.completed).toBe(0); expect(o.capacity.noMemory.ok).toBe(false); expect(o.capacity.again.ok).toBe(true);
  });
  it('V5-12:112 the change is limited to the listing of the suite, and another authority is a new comparison', () => {
    const c = CHG.changes.find((x) => x.slice === 'suite-listing'); expect(c.files).toHaveLength(2); expect(c.scope).toMatch(/verdict rules are unchanged/); const base = asRecord('cand', G.levels[1].cand); const wide = compareRuns(base, asRecord('cand', G.levels[1].cand, { authorizations: ['publish'] })); expect(wide.verdict).toBe('not-comparable'); expect(wide.reasons.join()).toMatch(/authorizations differ/);
    expect(uniq(suiteRuns.map((r) => `${r.casesSha} ${r.verdict}`))).toHaveLength(1);
  });
  it('V5-12:117 settings and history written by the older version are read by the new one', () => {
    const u = G.olderState; expect(u.historyFiles).toBeGreaterThan(0); expect(u.historyFilesAfter).toBeGreaterThanOrEqual(u.historyFiles); expect(u.after.batches.planned).toBe(u.before.batches.planned); expect(o.settingsSame).toBe(true);
  });
  it('V5-12:120 the owner file of runner settings keeps its bytes and still decides', () => {
    expect(o.settingsSame).toBe(true); expect(o.full.batches.planned).toBe(2); expect(G.olderState.settingsShaAfter).toBe(G.olderState.settingsSha); expect(G.olderState.after.workers).toBe(2); expect(D.every((d) => d.kept.ownerKey === 'mine' && d.kept.ownerRule && d.kept.ownerSkill)).toBe(true);
  });
  it('V5-12:305 peak memory and wall time are taken to the last exit in both versions', () => {
    for (const a of ARMS) for (const n of LV) { const l = G.levels[n][a]; expect(range(l.map((r) => r.ms))[0]).toBeGreaterThan(0); expect(range(l.map((r) => r.sampled.peakTreeRssMb))[0]).toBeGreaterThan(0); expect(l.every((r) => Date.parse(r.finishedAt) > Date.parse(r.startedAt) && num(r.phases.afterLastBatchMs))).toBe(true); }
  });
  it('V5-12:308 coverage is the same and the total cost of the suite is lower: fewer listing processes and less processor time', () => {
    const f = (a, g) => LV.flatMap((n) => G.levels[n][a].map(g)); expect(uniq(suiteRuns.map((r) => r.casesSha))).toHaveLength(1); expect(suiteRuns.every(green)).toBe(true); expect(Math.max(...f('cand', (r) => r.phases.processes.list))).toBeLessThan(Math.min(...f('prev', (r) => r.phases.processes.list))); expect(med(f('cand', (r) => r.phases.cpuMs))).toBeLessThan(med(f('prev', (r) => r.phases.cpuMs))); expect(R.boundaries.load).toMatch(/no version is called faster/);
  });
  it('V5-12:312 a pass from before a correction is not the pass of the corrected suite', () => {
    expect([o.plannedAfter.two.status, o.plannedBroken.two.status, o.plannedRepaired.two.status]).toEqual(['cached', 'required', 'cached']); expect(o.plannedRepaired.two.key).toBe(o.plannedAfter.two.key); expect(o.plannedBroken.two.key).not.toBe(o.plannedAfter.two.key); expect(G.broken[1].verdict).toBe('FAIL'); expect(G.repaired.runId).not.toBe(G.broken[1].runId);
  });
  it('V5-12:313 the installed runner of both versions gave the result and its memory', () => {
    expect(G.versions).toEqual(VER); expect(suiteRuns.every((r) => r.command.includes('.claude/ukit/index/') && r.maxBatchRssMb > 0 && green(r))).toBe(true); expect(G.olderState.projectVersion).toBe(R.candidate.version);
  });
  it('V5-12:314 changed input is measured again before the result is used', () => {
    expect(o.between.after).toBe(false); expect(o.plannedBroken.shared.status).toBe('required'); expect(compareRuns(asRecord('cand', G.levels[1].cand), asRecord('cand', [G.planThenRun.run])).verdict).toBe('not-comparable'); expect(green(G.changed.first)).toBe(true); expect(G.changed.brokenInput.verdict).toBe('FAIL');
  });
  it('V5-12:317 the runner is driven with a small project, its owner settings and a real framework', () => {
    expect(o.full).toMatchObject({ verdict: 'PASS', counts: { passed: 3, failed: 0 } }); expect(o.same.selection.cached).toBe(2); expect(o.changed.selection).toMatchObject({ execute: 3, cached: 0 }); expect(o.brokenAll.counts.failed).toBe(2);
  });
  it('V5-12:320 a change of a shared file keeps the proof of the test that does not use it', () => {
    expect(o.leafProof[1]).toEqual(o.leafProof[0]); expect(o.plannedAfter.leaf.key).toBe(o.planned.leaf.key); expect([o.planned.shared.status, o.plannedAfter.shared.status]).toEqual(['required', 'cached']);
  });
  it('V5-12:224 the whole chosen suite finishes in minutes with one job', () => {
    for (const a of ARMS) expect(Math.max(...G.levels[1][a].map((r) => r.ms))).toBeLessThan(10 * 60000); expect(green(G.levels[1].cand[0])).toBe(true); expect(D.every((d) => ['pack', 'installPrevious', 'projectInstall', 'update', 'consumerCheck'].every((k) => d[k].exit === 0))).toBe(true);
  });
  it('V5-12:197 a shared fixture has one user at a time, and eight jobs that write counters lose none', () => {
    expect(o.capacity.sameResource).toMatchObject({ ok: false }); expect(o.capacity.other).toMatchObject({ ok: true }); for (const n of LV) { expect(o.slots[n].rows).toBe(8); expect(o.slots[n].done).toBe(8); }
  });
});
