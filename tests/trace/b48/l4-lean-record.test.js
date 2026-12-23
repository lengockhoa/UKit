// @test-size light
// b48 lane 4: what the lean change did to the product, to its callers and to its tests (V5-13, V5-15). The recorded comparison installs
// the packages before and after the change; l4-lean-journey.test.js repeats the steps with this checkout. Statements about time are recomputed from
// the raw samples, and most of them say that no difference is supported. Cases: 9.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { benchReuseDecision } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { NONE, compareRanges, report } from './l4-lean-report.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
const E = json('docs/release/evidence/v5-b48-l4-lean-journey.json'); const J = E.scenarios; const C = json('docs/release/evidence/v5-b48-l4-lean-contract.json');
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }).stdout; const min = (v) => Math.min(...v);
const shas = (arm) => Object.fromEntries(Object.entries(arm.queue).map(([k, q]) => [k, [q.exit, q.sha]]));

describe('b48 l4: the recorded comparison of one lean change', () => {
  it('V5-13:065 V5-15:031 the existing characterization tests were kept, but only after they were pointed at the code that runs; a fault there was hardly seen before', () => {
    const f = J.guard.faults['done-not-delivered']; expect(f.file).toBe('template_project/.claude/ukit/runtime/stop-coordinator.mjs'); expect(f.before.failed).toHaveLength(1); expect(f.after.failed.length).toBeGreaterThanOrEqual(5); expect(f.after.failed).toEqual(expect.arrayContaining(f.before.failed));
    expect(Object.values(J.guard.arms.after.cases).flat().every((s) => s === 'passed')).toBe(true); expect(E.note).toContain('one case'); // the contract expected none, and the difference is written down
    for (const t of ['claimCycleFencing', 'queueLifecycleAcceptance', 'queueLifecycleRepro', 'scopeQueueRuntime']) { const text = fs.readFileSync(path.join(REPO, `tests/handoff/${t}.test.mjs`), 'utf8'); expect(text).toContain('stop-coordinator.mjs'); expect(text).not.toMatch(/import[^;]*handoff-queue\.mjs/); }
    // the second gap that this work found in the product got one case of its own, in the file that owns that behaviour
    const fix = git('log', '--format=%H', '-1', '--grep=^fix(hooks): a small edit in a very large shared-risk file').trim(); const files = git('show', '--format=', '--name-only', fix).trim().split('\n'); expect(files).toEqual(expect.arrayContaining(['template_project/.claude/ukit/index/post-edit-verify.mjs', 'tests/hooks/safePatchProtocol.test.js']));
    expect(git('show', '--format=', '-U0', fix, '--', 'tests/hooks/safePatchProtocol.test.js').split('\n').filter((l) => /^\+\s+(it|test)\(/.test(l))).toHaveLength(1);
  });

  it('V5-13:125 four copies of one test harness became one, the same cases pass, and each planted fault fails the same cases', () => {
    const own = J.guard.files.filter((f) => f.startsWith('tests/hooks/autoPermissionHooks')); expect(own).toHaveLength(4); expect(C.baseline.fixtures.files.map((f) => f.file).sort()).toEqual([...own].sort());
    for (const f of own) expect(fs.readFileSync(path.join(REPO, f), 'utf8')).toContain('_autoPermissionHarness.js'); const { before, after } = J.guard.arms; const twice = Object.keys(before.cases).filter((k) => Array.isArray(before.cases[k])); expect(twice).toEqual(['node > classifyTaskStatus separates delivered / review-obligation / cancelled / unresolved / history']); expect({ ...before.cases, [twice[0]]: 'passed' }).toEqual(after.cases); // one case ran once per copy of the code, and there is one copy now
    const hooks = Object.entries(J.guard.faults).filter(([k]) => k !== 'done-not-delivered'); expect(hooks).toHaveLength(4); for (const [k, f] of hooks) { expect(f.before.failed.length, k).toBeGreaterThan(0); expect(f.after.failed, k).toEqual(f.before.failed); } expect(new Set(hooks.flatMap(([, f]) => f.after.failed.map((c) => c.split(' > ')[0]))).size).toBe(3);
  });

  it('V5-13:126 one narrow test went into the native parity suite, which still sees each planted fault, and its time was measured', () => {
    const { before, after } = J.parity.arms; const ids = (a) => a.cases.map((c) => c.id); const gone = ids(before).filter((i) => !ids(after).includes(i)); expect(gone).toHaveLength(1); expect(gone[0]).toContain('buildCodeIndex imports are identical'); expect(ids(after).filter((i) => !ids(before).includes(i))).toEqual([]); expect([...before.cases, ...after.cases].every((c) => c.status === 'passed')).toBe(true);
    const f = Object.entries(J.parity.faults); expect(f).toHaveLength(4); for (const [k, x] of f) { expect(x.after.some((c) => c.startsWith('nativeAdoptionParity')), k).toBe(true); expect(x.before.filter((c) => !gone.includes(c) && !x.after.includes(c)), k).toEqual([]); } expect(J.parity.faults['answers-cut-in-half'].before.some((c) => c.startsWith('nativeAdoptionParity'))).toBe(false); // the parity suite did not see this one before
    expect(J.parity.timing.ms.before).toHaveLength(5); expect(E.report.parityTests).toEqual(compareRanges(J.parity.timing.ms.before, J.parity.timing.ms.after)); expect(E.report.parityTests.says).toBe(NONE); // one case less, not faster
  });

  it('V5-13:202 the whole time of the changed tests is reported with its spread, and the callers of the changed code answer the same', () => {
    const t = J.guard.timing.totalMs; expect([t.before.length, t.after.length]).toEqual([3, 3]); expect(E.report.guardTests).toEqual(compareRanges(t.before, t.after)); expect(E.report.guardTests.says).toBe(NONE); expect(J.guard.timing.load).toHaveLength(2);
    expect(Object.keys(C.baseline.shippedCallers)).toContain('stop-coordinator.mjs'); expect(shas(J.variants.arms.delete)).toEqual(shas(J.variants.arms.base)); expect(Object.keys(J.variants.arms.base.queue)).toHaveLength(6); expect(J.variants.arms.delete.stop).toEqual(J.variants.arms.base.stop);
    // the checks that a task itself waits for, through the installed command
    const v = E.report.journey.groups.verification; expect(v).toEqual(report(J).journey.groups.verification); expect(v.before[0]).toBeGreaterThan(0); expect(v.says).toBe(NONE);
    // the report cannot turn a wide spread into a gain
    expect(compareRanges([10, 20], [9, 11]).says).toBe(NONE); expect(compareRanges([10, 20], [5, 9]).says).toBe('lower'); expect(compareRanges([5, 9], [10, 20]).says).toBe('higher');
  });

  it.each([['V5-13:071 V5-15:132', 'characterization'], ['V5-13:132', 'audit'], ['V5-13:193', 'packaged']])('%s a cache for the step "%s" is decided by its measured effect in the real workflow', (_, step) => {
    const c = J.caching[step]; const { off, on } = c.samples; expect(off.length).toBeGreaterThanOrEqual(3); expect(on.length).toBe(off.length); const id = (x) => JSON.stringify([x.exit, x.result]); expect(c.command).toContain({ characterization: 'test-batches.mjs run --json --', audit: 'test-batches.mjs audit --changed', packaged: '<installed package>' }[step]); expect(new Set([...off, ...on].map(id)).size).toBe(1); // same answer with and without it
    const input = { batchMs: off.map((x) => x.ms), reuseMs: on.map((x) => x.ms), orderDiffs: { reuseVsFresh: [], reuseForwardVsReversed: [] }, batchCode: off[0].exit, reuseCodes: on.map((x) => x.exit) };
    const d = benchReuseDecision(input); expect(d).toEqual(c.decision); expect(d.persistentReuse).toBe(min(input.reuseMs) < 0.8 * min(input.batchMs)); expect(E.report.caches[step]).toBe(d.persistentReuse);
    expect(benchReuseDecision({ ...input, reuseMs: [1], orderDiffs: { ...input.orderDiffs, reuseVsFresh: ['other answer'] } }).persistentReuse).toBe(false); // never bought with another result
  });

  it('V5-13:208 V5-15:208 work saved by the earlier package, stored settings and installed copies were checked: the state still reads the same, only the unused copy goes', () => {
    const u = J.update; expect(u.before).toMatchObject({ retired: true, missionExit: 0 }); expect(u.after).toMatchObject({ retired: false, missionExit: 0 }); expect(u.after.queue).toEqual(u.before.queue); for (const k of ['mission', 'runSha', 'permissionsSha', 'ownerKey', 'deny', 'ownerRule', 'ownerSkill', 'notes']) expect([u.after[k], u.again[k]], k).toEqual([u.before[k], u.before[k]]);
    expect(u.update.out).toMatch(/Pruned 1 obsolete managed path/); expect(u.update.out).toMatch(/backups under/); expect(u.after.definitions).toEqual(u.fresh.definitions); expect(u.again.queue).toEqual(u.before.queue); // a second update changes nothing
    // measured as part of the whole flow, not only as one command
    expect(E.report.queueStatus.says).toBe(NONE); expect(E.report.journey.total.says).toBe(NONE);
  });

  it('V5-15:205 the effect of the change is followed to the first feedback and to the end of the task: neither got measurably faster or slower', () => {
    const r = report(J); expect(E.report.journey.firstFeedback).toEqual(r.journey.firstFeedback); expect(r.journey.firstFeedback.says).toBe(NONE); expect(r.journey.total.says).toBe(NONE); expect(C.expected.time).toMatch(/No gain is promised/);
    const slower = structuredClone(J); for (const x of slower.journey.runs) if (x.arm === 'cand') { x.wallMs *= 3; for (const s of x.steps) s.ms *= 3; } const bad = report(slower).journey; expect([bad.total.says, bad.firstFeedback.says]).toEqual(['higher', 'higher']); // a slower change would show
  });
});
