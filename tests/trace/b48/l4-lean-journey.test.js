// @test-size large
// b48 lane 4: what the lean change did to the product, to its callers and to its tests (V5-13, V5-15). The recorded comparison installs
// the packages before and after the change; one run of this checkout repeats the steps here. Statements about time are recomputed from
// the raw samples, and most of them say that no difference is supported. Cases: 9.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareEfficiency } from '../../../template_project/.claude/ukit/runtime/mission/metrics.mjs';
import { GROUPS, NONE, compareRanges, report } from './l4-lean-report.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
const E = json('docs/release/evidence/v5-b48-l4-lean-journey.json'); const J = E.scenarios; const C = json('docs/release/evidence/v5-b48-l4-lean-contract.json');
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }).stdout; const min = (v) => Math.min(...v); const byId = (r) => Object.fromEntries(r.steps.map((s) => [s.id, s]));
const shas = (arm) => Object.fromEntries(Object.entries(arm.queue).map(([k, q]) => [k, [q.exit, q.sha]]));
/** A step without what differs between two correct runs: time, identifiers and printed ids. */
const outcome = (r) => r.steps.map(({ ms, out, mission, start, end, denied, ...s }) => ({ ...s, ...(denied ? { denied: denied.length > 0 } : {}), ...(start ? { start: start.exit, end: end.exit } : {}) }));
let now; let dir;

describe('b48 l4: one lean change through the installed product', () => {
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-lean-')); const out = path.join(dir, 'now.json');
    const r = spawnSync(process.execPath, [path.join(REPO, 'scripts/e2e/v5-b48-lean-journey.mjs'), '--only', 'now', '--out', out], { cwd: REPO, encoding: 'utf8', timeout: 280_000 }); if (r.status !== 0) throw new Error(r.stderr.slice(-800)); now = JSON.parse(fs.readFileSync(out, 'utf8')).scenarios.now;
  }, 300_000);
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('V5-13:002 two definitions of the same functions became one, every caller gets the same answer, no case is lost, and less is kept and shipped', () => {
    const { base, delete: d } = J.variants.arms; expect(J.variants.shared).toHaveLength(C.baseline.duplicate.functions); expect(Object.values(base.definitions).every((v) => v.length === 2)).toBe(true); expect(Object.values(d.definitions).every((v) => v.length === 1)).toBe(true);
    expect(shas(d)).toEqual(shas(base)); expect(d.stop).toEqual(base.stop); expect(Object.keys(J.guard.arms.after.cases).sort()).toEqual(Object.keys(J.guard.arms.before.cases).sort());
    expect(E.report.size).toEqual(report(J).size); expect(E.report.size.runtimeBytes).toBeLessThan(-20_000); expect(E.report.size.testLines).toBeLessThan(-400);
    // this checkout still does the same
    expect(now.definitions).toEqual({ classifyTaskStatus: ['stop-coordinator.mjs'], parseRunCursor: ['stop-coordinator.mjs'], classifyQueuedBlueprints: ['stop-coordinator.mjs'] }); expect(shas(now)).toEqual(shas(base)); expect(now.stop).toEqual(base.stop);
  });

  it('V5-13:094 V5-13:216 the code that stays was picked by the rule of the contract, from alternating runs that gave equal answers', () => {
    const { arms, timing, rule } = J.variants; const t = timing.queueStatusMs; for (const a of ['base', 'delete', 'owner']) expect(t[a]).toHaveLength(9); const same = Object.fromEntries(['delete', 'owner'].map((a) => [a, JSON.stringify([shas(arms[a]), arms[a].stop]) === JSON.stringify([shas(arms.base), arms.base.stop])])); expect(rule.sameAnswers).toEqual(same); expect(same).toEqual({ delete: true, owner: true });
    const pick = (o, d) => (same.owner && min(o) <= 0.8 * min(d) ? 'owner' : 'delete'); expect(C.rule).toContain('at least 20% below'); expect(pick(t.owner, t.delete)).toBe(rule.chosen); expect(rule.chosen).toBe('delete'); expect(pick([20], [33])).toBe('owner');
    // the retained function is what the ordinary caller really loads, and the whole task runs the same with it
    expect(Object.values(arms.delete.definitions).flat().every((f) => f === 'stop-coordinator.mjs')).toBe(true); expect(outcome(now.run)).toEqual(outcome(J.journey.runs[0])); for (const r of J.journey.runs) expect(outcome(r)).toEqual(outcome(J.journey.runs[0]));
  });

  it('V5-13:210 input and failure answers stay: broken, circular, future and scoped queues, a refused edit and a failing check', () => {
    const q = J.variants.arms.base.queue; expect(Object.keys(q)).toEqual(['empty', 'pending', 'future', 'superseded', 'invalid', 'scoped']); expect(q.invalid.out).toContain('"invalid"'); expect(q.future.out).toContain('deliberate-future'); expect(shas(now)).toEqual(shas(J.variants.arms.base));
    for (const r of [now.run, ...J.journey.runs]) { const s = byId(r); expect(s['claim-taken'].exit).toBe(3); expect(s['claim-taken'].out).toContain('active-claim'); expect(s['verify-failing'].exit).toBe(1); expect(s['verify-failing'].out).toMatch(/exited 1 .*no evidence recorded/s); expect(s['close-after-failure']).toMatchObject({ exit: 1, satisfied: 0, goalClosed: false }); }
  });

  it('V5-13:218 each check comes before the effect it guards: owner before the edit, result before the record, open work before the close', () => {
    const s = byId(now.run); const at = (id) => now.run.steps.findIndex((x) => x.id === id);
    expect(s['denied-edit']).toMatchObject({ bytesChanged: false }); expect(s['denied-edit'].denied).toHaveLength(1); expect(at('claim-own')).toBeLessThan(at('alternative-edit')); expect(s['alternative-edit']).toMatchObject({ denied: [], bytesChanged: true });
    expect(s['close-before-work']).toMatchObject({ goalClosed: false, satisfied: 0 }); expect(s['close-while-job-runs']).toMatchObject({ satisfied: 2, total: 2, goalClosed: false, items: ['open job job-1'] }); expect(s.close).toMatchObject({ goalClosed: true, items: [] });
  });

  it('V5-13:260 V5-15:202 V5-15:260 V5-15:435 a time is compared only between runs of the same task, host, mode and result; another task is named as not comparable', () => {
    expect(new Set(J.journey.runs.map((r) => r.metrics.workload.hash)).size).toBe(1); expect(J.journey.runs.map((r) => r.arm)).toEqual(['base', 'cand', 'cand', 'base', 'base', 'cand']); const last = (a) => J.journey.runs.filter((r) => r.arm === a).at(-1).metrics; expect(now.run.metrics.workload).toEqual(last('cand').workload);
    const c = compareEfficiency(last('base'), last('cand')); expect(c).toEqual(J.journey.compare); expect(c).toMatchObject({ comparable: true, caveats: [] }); expect(J.journey.compareOther).toMatchObject({ comparable: false, caveats: ['acceptance-differs'] });
    const other = (p) => compareEfficiency(last('base'), { ...last('cand'), ...p }); expect(other({ workload: { requirements: 5, hash: 'other' } })).toMatchObject({ comparable: false, caveats: ['workload-differs'] }); expect(other({ observation: 'live' })).toMatchObject({ comparable: false, caveats: ['observation-differs'] }); expect(other({ host: { ...last('cand').host, cpus: 2 } })).toMatchObject({ comparable: false, caveats: ['host-differs'] });
    expect(E.report.journey).toEqual(report(J).journey); expect(E.report.journey.total.says).toBe(NONE); for (const r of J.journey.runs) expect(r.load).toHaveLength(2);
    // the steps these statements are about: finding the callers, and binding the prompt to the mission of this project
    const ms = (arm, id) => J.journey.runs.filter((r) => r.arm === arm).map((r) => byId(r)[id].ms); for (const id of ['inventory-build', 'inventory-query', 'binding']) { expect(ms('base', id)).toHaveLength(3); expect(compareRanges(ms('base', id), ms('cand', id)).says, id).toBe(NONE); }
  });

  it('V5-15:066 V5-15:203 the time of a task counts launch, search, edits, rework, checks, waiting, review and integration, and leaves no step out', () => {
    const ids = Object.values(GROUPS).flat(); expect(new Set(ids).size).toBe(ids.length); for (const r of [now.run, ...J.journey.runs]) { expect(r.steps.map((s) => s.id).sort()).toEqual([...ids].sort()); const sum = r.steps.reduce((n, s) => n + s.ms, 0); expect(sum).toBeLessThanOrEqual(r.wallMs + r.steps.length); expect(sum).toBeGreaterThan(0.8 * r.wallMs); }
    for (const k of ['launch', 'verification', 'review', 'rework', 'integration']) { const g = E.report.journey.groups[k]; expect(g.before[0], k).toBeGreaterThan(0); expect(g.after[0], k).toBeGreaterThan(0); }
    const s = byId(J.journey.runs[0]); expect(s.review).toMatchObject({ kind: 'scope and whitespace check of the diff, no model', files: ['src/round.js'], exit: 0 }); expect(s['rework-edit'].bytesChanged).toBe(true); expect(s['final-check'].exit).toBe(0); // the review of a model is not in these numbers
  });

  it('V5-15:221 the state before the change, its expected effect, the recorded proof and the result for the owner are known and agree', () => {
    expect(C.baseline.duplicate.functions).toBe(26); expect(C.baseline.shippedCallers['handoff-queue.mjs']).toEqual([]); expect(git('grep', '-l', 'handoff-queue.mjs', C.baseCommit, '--', 'template_project/.claude/hooks', 'template_project/.omp', 'src', 'bin').trim().split('\n').filter(Boolean).map((l) => l.split(':')[1]).filter((f) => f !== 'template_project/.claude/hooks/handoff-resume.sh')).toEqual([]);
    const s = byId(now.run); expect(s.binding.promptStored).toBe(true); expect(s.verify.out).toContain('verified AC-1, AC-2 by test npm test'); expect(s.close).toMatchObject({ verdict: 'closable', satisfied: 2, total: 2, goalClosed: true }); expect(now.run.metrics.completion.closed).toBe(true); expect(s.review.files).toEqual(['src/round.js']);
  });

  it('V5-15:436 what the result covers is written with its limits, and the recorded runs do not go beyond them', () => {
    expect(Object.keys(E.limits)).toEqual(['platform', 'mode', 'configuration', 'policy', 'cache', 'load']); expect(new Set(Object.values(J).map((s) => `${s.run.host.platform} ${s.run.host.node.split('.')[0]}`))).toEqual(new Set(['darwin-arm64 v22'])); expect(E.limits.platform).toMatch(/darwin-arm64, Node 22; nothing here speaks for Linux or Windows/);
    expect(new Set(J.journey.runs.map((r) => r.metrics.observation))).toEqual(new Set(['replay'])); expect(E.limits.mode).toMatch(/without a model \(replay\)/); for (const r of [now.run, ...J.journey.runs]) { expect(r.stateKept).toBe(true); expect(r.kept).toContain('.claude/settings.json'); } expect(J.update.after.permissionsSha).toBe(J.update.before.permissionsSha); expect(E.limits.policy).toMatch(/no push, no publish/);
  });

  it('V5-13:441 V5-15:441 V5-15:002 one task goes from the prompt to a closed goal through the installed commands, by the shortest path that holds, and touches only its own file', () => {
    expect(now.run.steps.map((s) => s.id)).toEqual(['launch', 'inventory-build', 'inventory-query', 'binding', 'close-before-work', 'dispatch', 'claim-other', 'denied-edit', 'claim-own', 'claim-taken', 'alternative-edit', 'verify-failing', 'close-after-failure', 'rework-edit', 'verify', 'job-start', 'close-while-job-runs', 'independent-work', 'job-end', 'review', 'integration', 'final-check', 'close']);
    const s = byId(now.run); for (const id of ['launch', 'inventory-build', 'inventory-query', 'verify', 'job-start', 'independent-work', 'job-end', 'integration', 'final-check', 'close']) expect(s[id].exit, id).toBe(0); expect(s['inventory-query'].callers).toEqual(['src/format.js', 'src/invoice.js', 'src/round.js', 'tests/round.test.mjs']);
    expect(s['verify-failing'].exit).toBe(1); expect(s['rework-edit'].bytesChanged).toBe(true); expect(s.verify.exit).toBe(0); expect(s['final-check'].out).toContain('nothing to verify'); // recovery after a wrong edit; the accepted result is not checked twice
    expect(s.review.files).toEqual(['src/round.js']); expect(now.run.stateKept).toBe(true); expect(s['denied-edit'].bytesChanged).toBe(false); expect(s.close.goalClosed).toBe(true); expect(now.definitions.classifyTaskStatus).toEqual(['stop-coordinator.mjs']);
    expect(J.variants.rule.chosen).toBe('delete'); expect(J.variants.arms.delete.runtimeBytes).toBeLessThan(J.variants.arms.owner.runtimeBytes); // the smaller of the two ways, with equal answers
  });
});
