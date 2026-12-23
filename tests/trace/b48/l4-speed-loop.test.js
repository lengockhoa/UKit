// V5-12 developer feedback: an edit, the tests it needs and the whole suite, measured with the installed 5.2.83 and the packed tree, and driven here with the shipped selection. Cases: 17. Of a run of named files 5.2.83 repeated each file once per batch; the packed tree runs it once, and the record keeps both counts.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chooseApproach } from '../../../scripts/bench/speed-compare.mjs';
import { ARMS, L, M, Q, R, VER, X, med, num, range, uniq } from './l4-speed-record.mjs';
import { speedDrive } from './l4-speed-drive.mjs';

let o; beforeAll(async () => { o = await speedDrive(); }, 170000); afterAll(() => o?.cleanup());
const green = (r) => r.exit === 0 && r.verdict === 'PASS'; const leafs = ARMS.flatMap((a) => L.leaf[a]);

describe('V5-12 developer feedback', () => {
  it('V5-12:122 each repeated edit has the tests it really needs', () => {
    expect(o.pick.leaf).toMatchObject({ ok: true, tests: ['tests/leaf.test.js'] }); expect(o.pick.shared.tests.sort()).toEqual(['tests/shared.test.js', 'tests/two.test.js']); expect(o.pick.docs).toMatchObject({ ok: true, tests: [] });
    expect(uniq(leafs.map((e) => e.selection.tests.join()))).toHaveLength(1); for (const a of ARMS) expect(L.shared[a].selection.tests).not.toEqual(L.leaf[a][0].selection.tests);
  });
  it('V5-12:123 the time from the same edit to the first relevant pass is measured in both versions', () => {
    for (const a of ARMS) { expect(L.leaf[a].length).toBeGreaterThanOrEqual(2); expect(L.leaf[a].every((e) => green(e.scoped) && num(e.toScopedPassMs) && e.toScopedPassMs >= e.scoped.ms)).toBe(true); } expect(uniq(leafs.map((e) => e.file))).toHaveLength(1);
  });
  it('V5-12:124 the compile cache, the index refresh and the start of the run are inside the measured time', () => {
    for (const k of ['on', 'off']) { expect(L.compileCache[k].length).toBeGreaterThanOrEqual(2); expect(L.compileCache[k].every((r) => green(r) && num(r.phases.beforeFirstListingMs) && r.phases.listingMs.length > 0)).toBe(true); } for (const e of leafs) { expect(e.refreshMs).toBeGreaterThan(0); expect(e.hooks.preMs + e.hooks.postMs).toBeGreaterThan(0); expect(e.feedbackMs).toBeGreaterThanOrEqual(e.refreshMs + e.selectMs + e.scoped.ms - 50); }
  });
  it('V5-12:132 a cache is judged by the whole check with it and without it', () => {
    const c = L.compileCache; expect(uniq([...c.on, ...c.off].map((r) => r.casesSha))).toHaveLength(1); const opt = ['on', 'off'].map((name) => ({ name, totalMs: med(c[name].map((r) => r.ms)), endToEndProof: c[name].every(green) ? 'pass' : 'fail' })); const best = chooseApproach(opt); expect(best.chosen).toBe(opt[0].totalMs <= opt[1].totalMs ? 'on' : 'off'); expect(chooseApproach([opt[0], { ...opt[1], totalMs: 1, endToEndProof: 'fail' }]).chosen).toBe('on');
  });
  it('V5-12:321 the scoped check answers before the whole suite, and the whole suite still passes on the same code', () => {
    for (const e of leafs) { expect(green(e.scoped)).toBe(true); expect(green(e.gate)).toBe(true); expect(e.scoped.distinctCases).toBeLessThan(e.gate.distinctCases); expect(Date.parse(e.scoped.finishedAt)).toBeLessThan(Date.parse(e.gate.finishedAt)); }
    for (const e of L.leaf.cand) expect([e.scoped.cases, e.gate.cases]).toEqual([e.scoped.distinctCases, e.gate.distinctCases]); for (const e of L.leaf.prev) expect(e.scoped.cases).toBeGreaterThan(e.scoped.distinctCases);
    for (const e of L.leaf.cand) expect(e.toScopedPassMs).toBeLessThan(e.gateMs); // the edit, its index refresh and its tests end sooner than the whole suite alone
  });
  it('V5-12:322 the same edit is followed by the same normal check in both versions', () => {
    const [p, c] = ARMS.map((a) => L.leaf[a][0]); expect(c.file).toBe(p.file); expect(c.scoped.casesSha).toBe(p.scoped.casesSha); expect(c.gate.casesSha).toBe(p.gate.casesSha); expect(c.scoped.command).toBe(p.scoped.command); expect(Q.comparator.version).toBe('5.2.83');
  });
  it('V5-12:324 the chosen scope is kept with the run, and a check that must run again is planned', () => {
    for (const e of leafs) { expect(e.selection.listed).toBeGreaterThanOrEqual(e.selection.tests.length); expect(e.scoped.files).toBe(e.selection.tests.length); } expect(o.changed.selection.execute).toBe(3); expect(o.same.selection.cached).toBe(2); expect(o.same.selection.execute).toBe(3);
  });
  it('V5-12:325 the time a developer waits is kept apart from the time of the selection alone', () => {
    for (const e of leafs) { expect(num(e.selectMs)).toBe(true); expect(e.feedbackMs).toBeGreaterThan(e.selectMs + e.scoped.ms); expect(e.hooks.post).toEqual([0]); expect(e.hooks.postMs).toBeGreaterThan(0); }
  });
  it('V5-12:326 a shared file needs more tests, and they were run', () => {
    expect(o.pick.shared.tests.length).toBeGreaterThan(o.pick.leaf.tests.length); for (const a of ARMS) { expect(L.shared[a].selection.tests.length).toBeGreaterThan(L.leaf[a][0].selection.tests.length); expect(green(L.shared[a].scoped)).toBe(true); expect(L.shared[a].scoped.files).toBe(L.shared[a].selection.tests.length); }
  });
  it('V5-12:328 an edit that no test covers is a different answer from a missing index', () => {
    expect(X.loop.docsEdit).toMatch(/distinct from a missing index/); expect(o.pick.docs).toMatchObject({ ok: true, tests: [] }); expect(o.pick.noIndex).toMatchObject({ ok: false, reason: 'index-unavailable' }); for (const a of ARMS) expect(L.docs[a].selection).toMatchObject({ ok: true, tests: [] });
  });
  it('V5-12:329 the check of the edit is in the task record with its command, its author and its result', () => {
    const e = M.cand.detail.evidence[0]; expect(e).toMatchObject({ kind: 'test', status: 'passed', producer: expect.any(Object), evidenceOwner: expect.any(String) }); expect(e.command).toMatch(/test-batches\.mjs run/); expect(M.cand.verify.exit).toBe(0); expect(M.cand.refusedRef.exit).toBe(1); expect(M.cand.refusedRef.out).toMatch(/no passing run/);
  });
  it('V5-12:331 the faster answer and the whole suite are named runs of the same installed version', () => {
    const ids = leafs.flatMap((e) => [e.scoped.runId, e.gate.runId]); expect(uniq(ids)).toHaveLength(ids.length); expect(ids.every((x) => /^run-/.test(x))).toBe(true); expect(Q.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(Q.candidate.sha256).toMatch(/^[0-9a-f]{64}$/); expect(Q.candidate.sha256).not.toBe(R.candidate.sha256); expect(Q.candidate.installedVersion).toBe(Q.candidate.version); expect(Q.comparator.installedVersion).toBe('5.2.83'); expect(leafs.every((e) => e.gate.verdict === 'PASS')).toBe(true);
  });
  it('V5-12:332 the tests that were chosen are the tests that ran', () => {
    for (const e of [...leafs, ...ARMS.map((a) => L.shared[a])]) { expect(e.selection.ok).toBe(true); for (const t of e.selection.tests) expect(e.scoped.command).toContain(t); } expect(o.pick.leaf.authority).toBeTruthy(); expect(o.changed.counts).toMatchObject({ passed: 3, failed: 0 }); expect(o.changed.selection.execute).toBe(3);
  });
  it('V5-12:333 the new version chooses the same tests and gives the same results as the old one', () => {
    for (const k of ['leaf', 'shared', 'docs']) { const [p, c] = ARMS.map((a) => (k === 'leaf' ? L.leaf[a][0] : L[k][a])); expect(c.selection.tests, k).toEqual(p.selection.tests); if (p.scoped) expect([c.scoped.verdict, c.scoped.casesSha], k).toEqual([p.scoped.verdict, p.scoped.casesSha]); } expect(L.broken.cand.scoped.verdict).toBe(L.broken.prev.scoped.verdict); for (const a of ARMS) expect(range(L.leaf[a].map((e) => e.feedbackMs))[0]).toBeGreaterThan(0);
  });
  it('V5-12:336 the installed edit hooks and runner gave the feedback', () => {
    for (const a of ARMS) { expect(L.index[a].exit).toBe(0); for (const e of L.leaf[a]) { expect(e.hooks.pre).toEqual([0, 0]); expect(e.hooks.post).toEqual([0]); expect(e.scoped.command).toContain('.claude/ukit/index/test-batches.mjs'); } }
  });
  it('V5-12:337 when the code changes again both the scoped check and the whole suite give a new answer', () => {
    for (const a of ARMS) expect(L.broken[a].scoped).toMatchObject({ exit: 1, verdict: 'FAIL' }); expect(green(L.repairedAfterBroken.scoped)).toBe(true); expect([o.broken.verdict, o.brokenAll.verdict, o.repaired.verdict]).toEqual(['FAIL', 'FAIL', 'PASS']); expect(o.plannedBroken.shared.key).not.toBe(o.plannedAfter.shared.key);
  });
  it('V5-12:193 the compile cache of the runner is kept or not by the time of the whole check with it and without it', () => {
    const c = L.compileCache; expect(c.on.length).toBe(c.off.length); expect(c.on.length).toBeGreaterThanOrEqual(2); expect(uniq([...c.on, ...c.off].map((r) => `${r.command}|${r.verdict}|${r.casesSha}`))).toHaveLength(1); const opt = (name) => ({ name, totalMs: med(c[name].map((r) => r.ms)), endToEndProof: c[name].every(green) ? 'pass' : 'fail' });
    const pick = chooseApproach([opt('on'), opt('off')]); expect(['on', 'off']).toContain(pick.chosen); expect(pick.rows.every((r) => r.eligible)).toBe(true); expect(chooseApproach([{ ...opt('on'), endToEndProof: 'missing' }, opt('off')]).chosen).toBe('off'); expect(o.cache).toEqual({ normal: true, off: false, owner: false });
  });
});
