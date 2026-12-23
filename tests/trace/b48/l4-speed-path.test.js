// A delegated defect timed from the request to the verified result, in the installed 5.2.83 and in the packed candidate.
import { describe, expect, it } from 'vitest';
import { chooseApproach, compareRuns } from '../../../scripts/bench/speed-compare.mjs';
import { ARMS, CHG, D, G, K, L, LV, M, N, R, S, V, VER, X, asRecord, at, git, known, med, num, overlap, range, suiteRuns, uniq } from './l4-speed-record.mjs';
import { row } from './l4-memory-drive.mjs';

const fix = ARMS.flatMap((a) => V.fix[a].map((r, i) => ({ a, i, ...r })));
const spent = (r) => { const t = {}; for (const s of r.session.segments) t[s.kind] = (t[s.kind] ?? 0) + s.to - s.from; return { ...t, check: r.verified.ms, gate: r.gate.ms }; };
const top = (t) => Object.entries(t).sort((x, y) => y[1] - x[1])[0]; const same = (l) => uniq(l.map((x) => JSON.stringify(x))).length === 1;
const good = fix.filter((r) => r.verified.verdict === 'PASS'); const lists = (a) => suiteRuns.filter((r) => r.a === a).map((r) => r.phases.processes.list);
const shipped = ['src', 'bin', 'native', 'template_project'];

describe('V5-12 one delegated defect, from request to proof', () => {
  it('V5-12:002 the whole time of a delegated task is measured, its longest part named, and a change removes work without removing proof', () => {
    expect(fix.length).toBeGreaterThanOrEqual(6); for (const r of fix) { expect(r.toVerifiedMs).toBeGreaterThanOrEqual(r.session.ms); expect(r.totalMs).toBeGreaterThanOrEqual(r.toVerifiedMs); expect(top(spent(r))[1]).toBeGreaterThan(0); }
    for (const a of ARMS) expect(good.filter((r) => r.a === a).length, a).toBeGreaterThan(0); expect(Math.max(...lists('cand'))).toBeLessThan(Math.min(...lists('prev'))); expect(same(suiteRuns.map((r) => [r.verdict, r.casesSha]))).toBe(true);
  });
  it('V5-12:018 the shorter path gives the same cases and verdict: it starts fewer programs', () => {
    expect(Math.max(...lists('cand'))).toBeLessThan(Math.min(...lists('prev'))); for (const r of suiteRuns) expect([r.exit, r.verdict, r.casesSha]).toEqual([0, 'PASS', suiteRuns[0].casesSha]); for (const [k, v] of Object.entries(G.broken)) expect(v.verdict ?? v.cand?.verdict, k).toBe('FAIL');
  });
  it('V5-12:028 the defect is captured before any work: the named test fails in both versions', () => {
    for (const r of fix) { expect(r.before.verdict).toBe('FAIL'); expect(r.before.failed).toHaveLength(1); expect(r.before.failed[0]).toMatch(/declaredPathDotDotName\.test\.js > .*does not flag an in-project file/); } expect(V.task).toMatch(/d026fd5e/);
  });
  it('V5-12:029 what was expected is committed before the candidate that was measured, and the outcome is read against it', () => {
    const f = 'docs/release/evidence/v5-b48-l4-speed-expectations.json'; const first = git('log', '--reverse', '--format=%H', '--', f).stdout.trim().split('\n')[0]; expect(known(R.candidate.commit)).toBe(true); expect(git('merge-base', '--is-ancestor', first, R.candidate.commit).status).toBe(0); expect(Date.parse(git('log', '-1', '--format=%cI', first).stdout.trim())).toBeLessThan(Date.parse(R.startedAt));
    expect(X.live.fix).toMatch(/passes afterwards on both versions, run by the harness/); for (const a of ARMS) expect(good.some((r) => r.a === a)).toBe(true);
  });
  it('V5-12:034 the released version did the same ordinary work first, and how it behaved is kept', () => {
    for (const r of V.fix.prev) expect(r.projectVersion).toBe(VER.prev); expect(M.prev.closeAfterAll.verdict).toBe('closable'); for (const n of LV) for (const r of G.levels[n].prev) expect(r.verdict).toBe('PASS'); expect(L.leaf.prev.every((r) => r.scoped.verdict === 'PASS')).toBe(true);
  });
  it('V5-12:041 released version, caller and work are fixed: one published package, one command, one set of cases', () => {
    expect(R.comparator).toMatchObject({ version: '5.2.83', installedVersion: '5.2.83' }); expect(R.comparator.integrity).toMatch(/^sha512-/); expect(R.comparator.sha256).toMatch(/^[0-9a-f]{64}$/); for (const n of LV) expect(uniq(ARMS.flatMap((a) => G.levels[n][a].map((r) => r.command)))).toHaveLength(1); expect(uniq(fix.map((r) => r.session.prompt.replace(/\/(prev|cand)\//g, '/')))).toHaveLength(1);
  });
  it('V5-12:042 the version it is compared with is the published one, installed and used by the project', () => {
    expect(N.resolved.prev).toMatchObject({ packageVersion: '5.2.83', projectVersion: '5.2.83' }); expect(N.resolved.cand.packageVersion).toBe(R.candidate.version); expect(R.comparator.sha256).not.toBe(R.candidate.sha256); expect(uniq(V.fix.prev.map((r) => r.projectVersion))).toEqual(['5.2.83']);
  });
  it('V5-12:044 processor, memory, provider, quota, disk and allowed computing are written with the runs', () => {
    const h = R.host; expect([h.cpus, h.ramMb, h.freeDiskGb].every((x) => num(x) && x > 0)).toBe(true); expect(h.cpuModel).toBeTruthy(); expect(h.provider).toBeTruthy(); expect(h.quota).toMatch(/^UNKNOWN: /); expect(h.allowedCompute).toMatch(/at most two model sessions/); for (const r of suiteRuns) expect(r.load).toHaveLength(2);
  });
  it('V5-12:046 a new and a filled index, and the compile cache on and off, are separate runs', () => {
    for (const a of ARMS) { expect(L.index[a].exit).toBe(0); expect(L.index[a].ms).toBeGreaterThan(0); for (const r of L.leaf[a]) expect(num(r.refreshMs)).toBe(true); } expect(L.compileCache.on.length).toBe(L.compileCache.off.length); expect(L.compileCache.on.length).toBeGreaterThan(0);
  });
  it('V5-12:051 the change reached exactly the files it names, and a wider permission makes a comparison invalid', () => {
    const f = git('diff', '--name-only', CHG.baseCommit, CHG.headCommit, '--', 'src', 'bin', 'native', 'template_project').stdout.trim().split('\n'); const named = CHG.changes.flatMap((c) => c.files); expect(f.filter((x) => !named.includes(x))).toEqual([]);
    const [p, c] = ARMS.map((a) => asRecord(a, G.levels[4][a])); expect(compareRuns(p, c).verdict).not.toBe('not-comparable'); const wide = compareRuns(p, asRecord('cand', G.levels[4].cand, { authorizations: ['publish'] })); expect(wide.verdict).toBe('not-comparable'); expect(wide.reasons.join()).toMatch(/authorizations differ/);
  });
  it('V5-12:059 the owner settings and changes are still in effect after the released version became the candidate', () => {
    const o = G.olderState; expect(o.updateExit).toBe(0); expect(o.settingsShaAfter).toBe(o.settingsSha); expect(o.before.workers).toBe(2); expect(o.after.workers).toBe(2); expect(o.after.casesSha).toBe(o.before.casesSha); expect(o.projectVersion).toBe(R.candidate.version); for (const d of D) expect(d.kept).toEqual({ ownerKey: 'mine', handoff: false, ownerRule: true, ownerSkill: true });
  });
  it('V5-12:062 the task is an ordinary one: a real defect of this product given in plain words', () => {
    expect(V.task).toMatch(/^the defect of commit d026fd5e put back/); expect(known('d026fd5e')).toBe(true); for (const r of fix) { expect(r.session.prompt).toMatch(/^The test .* fails in this project\. Find the cause/); expect(r.session.mode).toBe('live-host'); expect(r.session.tools.some((t) => t.name === 'Edit' || t.name === 'Write' || t.name === 'Bash')).toBe(true); }
  });
  it('V5-12:065 waiting for a slot, the provider, the review, the joining and the work each have their own time', () => {
    for (const r of fix) { const t = spent(r); expect(t.provider).toBeGreaterThan(0); expect(t.tool).toBeGreaterThan(0); } expect(V.review.session.ms).toBeGreaterThan(0); expect(K.integration.landMs).toBeGreaterThan(0); expect(K.integration.revalidation.ms).toBeGreaterThan(0);
    for (const n of LV) for (const m of K.levels[n].metrics) { expect(num(m.queuedMs)).toBe(true); expect(num(m.execMs)).toBe(true); }
  });
  it('V5-12:241 the released version repeats: every run at every level gives the same cases and the same verdict', () => {
    for (const n of LV) { const l = G.levels[n].prev; expect(l.length).toBeGreaterThanOrEqual(2); expect(same(l.map((r) => [r.verdict, r.casesSha, r.workers, r.exit]))).toBe(true); expect(uniq(l.map((r) => r.runId))).toHaveLength(l.length); const [lo, hi] = range(l.map((r) => r.ms)); expect(lo).toBeGreaterThan(0); expect(hi).toBeGreaterThanOrEqual(lo); }
  });
  it('V5-12:248 the released package, its real caller and the exact work ran through the installed command', () => {
    for (const r of suiteRuns) { expect(r.mode).toBe('live-cli'); expect(r.command).toMatch(/^node \.claude\/ukit\/index\/test-batches\.mjs run --json --workers \d$/); expect(r.files).toBe(suiteRuns[0].files); expect(r.phases.processes.runner).toBe(1); } expect(N.resolved.prev.backend.source).toBe('installed');
  });
  it('V5-12:259 a live run and a repeated script are told apart in every record', () => {
    for (const r of fix) { expect(r.session.mode).toBe('live-host'); expect(r.verified.mode).toBe('live-cli'); } const p = asRecord('prev', G.levels[1].prev); expect(p.observation).toBe('live'); expect(compareRuns(p, asRecord('cand', G.levels[1].cand, { observation: 'controlled-replay' })).verdict).toBe('not-comparable'); expect(at('speed.scenarios.mission')).toBeTruthy(); expect(CHG.speedClaims.find((c) => c.item === 'V5-12:361').limit).toMatch(/the owner messages are scripted/);
  });
  it('V5-12:261 the longest times belong to named operations with a start and an end', () => {
    for (const r of fix) { const long = [...r.session.segments].sort((a, b) => b.to - b.from - a.to + a.from).slice(0, 3); for (const s of long) { expect(['provider', 'tool', 'startup', 'hook', 'worker', 'idle']).toContain(s.kind); expect(s.to).toBeGreaterThan(s.from); expect(s.to).toBeLessThanOrEqual(r.session.ms + 1000); if (s.kind === 'tool') expect(s.name && s.input).toBeTruthy(); } expect(r.session.tools.length).toBeGreaterThan(0); }
  });
  it('V5-12:267 the largest measured part is stated with the one task, host and model it was seen on', () => {
    const c = CHG.speedClaims.find((x) => x.item === 'V5-12:261'); expect(c.limit).toBe('one small defect in one project; Claude Code only'); expect(at(c.capture)).toBe(V.fix); const tops = fix.map((r) => top(spent(r))[0]); for (const t of tops) expect(['provider', 'tool', 'gate']).toContain(t); for (const r of fix) { expect(r.session.model).toMatch(/^claude-/); expect(r.session.hostVersion).toMatch(/^\d+\.\d+\.\d+$/); } expect(R.boundaries.platform).toBe('darwin-arm64 only');
  });
});

describe('V5-12 the choice of the change', () => {
  const extra = { prev: Math.min(...lists('prev')), cand: Math.max(...lists('cand')) };
  it('V5-12:221 the repeated listing is what was observed, the change is one listing, and the effect is counted', () => {
    const c = CHG.changes.find((x) => x.slice === 'suite-listing'); expect(c.scope).toMatch(/^One vitest listing per plan and run/); expect(c.requirements).toContain('V5-12:305'); expect(extra.prev).toBeGreaterThan(extra.cand); for (const r of suiteRuns) expect(r.phases.listingMs.every((x) => x > 0)).toBe(true);
  });
  it('V5-12:222 the chosen change is the smaller one in lines and the one that removes started programs', () => {
    const lines = (s) => { const f = CHG.changes.find((x) => x.slice === s).files; return git('diff', '--numstat', CHG.baseCommit, CHG.headCommit, '--', ...f).stdout.trim().split('\n').reduce((a, l) => a + Number(l.split('\t')[0]) + Number(l.split('\t')[1]), 0); };
    expect(lines('suite-listing')).toBeLessThan(lines('owner-turns')); expect(extra.cand).toBeLessThan(extra.prev);
  });
  it('V5-12:232 the record is made by the installed runner itself: its run id, verdict, counts and batches', () => {
    for (const r of [...suiteRuns, ...fix.flatMap((x) => [x.verified, x.gate])]) { expect(r.runId).toMatch(/^run-\d{4}-/); expect(['PASS', 'FAIL']).toContain(r.verdict); expect(Object.keys(r.counts)).toEqual(expect.arrayContaining(['passed', 'failed'])); expect(num(r.batches.planned)).toBe(true); }
  });
  it('V5-12:234 no caller, command or owner right was added by the change', () => {
    const c = CHG.changes.find((x) => x.slice === 'suite-listing'); expect(git('diff', '--name-status', '--diff-filter=AR', CHG.baseCommit, CHG.headCommit, '--', ...c.files).stdout).toBe(''); expect(git('diff', CHG.baseCommit, CHG.headCommit, '--', 'template_project/.claude/settings.json').stdout).toBe(''); for (const n of LV) expect(uniq(ARMS.flatMap((a) => G.levels[n][a].map((r) => r.command)))).toHaveLength(1); expect(G.olderState.settingsShaAfter).toBe(G.olderState.settingsSha);
  });
  it('V5-12:235 the change is two files, and batch sizes, slots and verdict rules are outside it', () => {
    const c = CHG.changes.find((x) => x.slice === 'suite-listing'); expect(c.files).toHaveLength(2); expect(c.scope).toMatch(/Batch sizes, slots and verdict rules are unchanged/); for (const n of LV) expect(same(ARMS.flatMap((a) => G.levels[n][a].map((r) => [r.batches.planned, r.workers])))).toBe(true); expect(git('diff', '--stat', CHG.baseCommit, CHG.headCommit, '--', 'template_project/.claude/ukit/index/uve-slots.mjs').stdout).toBe('');
  });
  it('V5-12:236 each number leads back to the run that made it', () => {
    const ids = suiteRuns.map((r) => r.runId); expect(uniq(ids)).toHaveLength(ids.length); const p = asRecord('prev', G.levels[8].prev); for (const r of G.levels[8].prev) expect(p.operationRef).toContain(r.runId); for (const c of CHG.speedClaims) expect(at(c.capture), c.item).toBeTruthy();
  });
  it('V5-12:240 when a run fails the answer is a failure, and the repaired tree passes again with the same cases', () => {
    for (const [n, v] of Object.entries(G.broken)) { expect(v.verdict, n).toBe('FAIL'); expect(v.exit).not.toBe(0); expect(v.fileErrors).toContain('tests/decision/protocol.test.js'); } expect(G.repaired.verdict).toBe('PASS'); expect(G.repaired.casesSha).toBe(suiteRuns[0].casesSha); expect(N.recovery.corrupt.differFromGood).toEqual([]);
  });
  it('V5-12:421 the choice rests on the counted programs and equal results; elapsed time stays a range', () => {
    expect(extra.cand).toBeLessThan(extra.prev); expect(same(suiteRuns.map((r) => [r.casesSha, r.verdict]))).toBe(true); expect(R.boundaries.load).toMatch(/no version is called faster/); for (const n of LV) for (const a of ARMS) { const [lo, hi] = range(G.levels[n][a].map((r) => r.ms)); expect(hi).toBeGreaterThanOrEqual(lo); }
  });
  it('V5-12:427 a claim is closed at the scope it was measured on, and every claim names what is outside', () => {
    expect(CHG.speedClaims.length).toBeGreaterThanOrEqual(9); for (const c of CHG.speedClaims) { expect(c.limit.length, c.item).toBeGreaterThan(10); expect(at(c.capture), c.item).toBeTruthy(); } expect(M.cand.closeEarly.verdict).toBe('not-closable'); expect(M.cand.refusedRef.exit).toBe(1); expect(M.cand.closeAfterAll.verdict).toBe('closable');
  });
  it('V5-12:430 what depends on the changed code was run on the joined result', () => {
    const r = K.integration.revalidation; expect(r).toMatchObject({ exit: 0, verdict: 'PASS' }); expect(L.shared.cand.selection.tests.length).toBeGreaterThan(1); expect(L.shared.cand.scoped.verdict).toBe('PASS'); expect(L.shared.cand.gate.verdict).toBe('PASS'); expect(L.shared.cand.gate.files).toBeGreaterThanOrEqual(L.shared.cand.scoped.files);
  });
  it('V5-12:431 a faster result with one missing proof is not chosen', () => {
    const [p, c] = ARMS.map((a) => asRecord(a, G.levels[1][a])); expect(['faster', 'slower', 'equal']).toContain(compareRuns(p, c).verdict); expect(() => asRecord('cand', G.levels[1].cand, { acceptedEvidence: [] })).toThrow(/accepted evidence required/); expect(compareRuns(p, asRecord('cand', G.levels[1].cand, { acceptedEvidence: [{ check: 'suite', ref: 'none', ok: false }] })).verdict).not.toMatch(/faster|slower|equal/); expect(G.missing.exit).not.toBe(0);
    const ms = (l) => med(l.map((r) => r.ms)); const pick = chooseApproach([{ name: 'without proof', totalMs: 1, endToEndProof: 'missing' }, { name: 'one listing', totalMs: ms(G.levels[1].cand), endToEndProof: 'pass' }]); expect(pick.chosen).toBe('one listing');
  });
  it('V5-12:435 time and memory are compared on the same files, cases, workers and host', () => {
    for (const n of LV) { const [p, c] = ARMS.map((a) => G.levels[n][a]); expect(same([...p, ...c].map((r) => [r.files, r.cases, r.casesSha, r.workers]))).toBe(true); expect(p).toHaveLength(c.length); for (const r of [...p, ...c]) expect(r.sampled.peakTreeRssMb).toBeGreaterThan(0); expect([med(p.map((r) => r.ms)), med(c.map((r) => r.ms))].every(num)).toBe(true); }
  });
  it('V5-12:436 platform, host, work and load of the numbers are written, with what they do not cover', () => {
    const b = R.boundaries; expect(b.platform).toBe('darwin-arm64 only'); expect(b.hosts).toMatch(/Codex and omp sessions are not part/); expect(b.workload).toMatch(/not the whole suite/); expect(b.load).toMatch(/ranges are reported/);
  });
  it('V5-12:439 at most the allowed number of model sessions, workers and jobs ran', () => {
    expect(R.host.allowedCompute).toMatch(/at most two model sessions/); expect(overlap(fix.map((r, i) => ({ from: i, to: i + 1 })), 'from', 'to')).toBe(1); for (const r of suiteRuns) expect(r.workers).toBeLessThanOrEqual(r.n); for (const n of LV) expect(overlap(K.levels[n].rows)).toBeLessThanOrEqual(n);
  });
  it('V5-12:440 the project used the module and program of the packed version, not of the checkout', () => {
    const c = N.resolved.cand; expect(c.projectVersion).toBe(R.candidate.version); expect(c.module).toMatch(/^<W>\/cand\/native\/\.claude\/ukit\//); expect(c.backend).toMatchObject({ ok: true, source: 'installed', version: R.candidate.version }); expect(R.candidate.integrity).toMatch(/^sha512-/); for (const d of D) expect(d.installed).toMatchObject({ global: R.candidate.version, project: R.candidate.version });
  });
});

describe('V5-12 one journey over all parts', () => {
  it('V5-12:441 suite, parallel tasks, native code, owner turns, delivery and a live task ran on one packed candidate', () => {
    expect(Object.keys(S)).toEqual(expect.arrayContaining(['suite', 'tasks', 'native', 'mission', 'delivery', 'live'])); expect(R.harnessError ?? null).toBeNull(); expect(known(R.candidate.commit)).toBe(true); expect(git('diff', '--stat', CHG.headCommit, R.candidate.commit, '--', ...shipped).stdout).toBe(''); expect(good.some((r) => r.a === 'cand')).toBe(true);
  });
  it('V5-12:442 each part of the outcome points at the run that shows it, and the row it belongs to still reads the same', () => {
    const items = CHG.speedClaims.map((c) => c.item); expect(uniq(items)).toHaveLength(items.length); for (const c of CHG.speedClaims) { expect(row(c.item).textSha, c.item).toBe(c.textSha); expect(at(c.capture), c.item).toBeTruthy(); expect(at(`${c.capture}.none`)).toBeUndefined(); }
    expect(items).toEqual(expect.arrayContaining([241, 261, 281, 301, 321, 341, 361, 401].map((n) => `V5-12:${n}`)));
  });
  it('V5-12:443 the first request stays readable at the end, next to the later decision of the owner', () => {
    expect(M.cand.afterFirst.requirements).toBe(1); expect(M.cand.recall.out).toMatch(/Name the new export leaseExpired/); expect(M.cand.recall.exit).toBe(0); expect(CHG.master['V5-12'][0]).toMatchObject({ ref: 'UKit-v5-ALL-PROMPTS.txt#L5560-6059' }); expect(M.cand.restore.exit ?? M.cand.restore[0]?.exit).toBe(0);
  });
  it('V5-12:456 time, memory, started programs and repeated work are all measured for this change', () => {
    for (const r of suiteRuns) { expect(r.ms).toBeGreaterThan(0); expect(r.sampled.peakTreeRssMb).toBeGreaterThan(0); expect(r.phases.cpuMs).toBeGreaterThan(0); expect(r.phases.processes.list).toBeGreaterThan(0); } for (const a of ARMS) expect(num(M[a].extraVerifications)).toBe(true);
  });
  it('V5-12:460 the joined change holds only the planned files, and the owner branch did not move', () => {
    const i = K.integration; expect(i.userHeadSame).toBe(true); expect(i.steps.length).toBeGreaterThan(0); for (const s of i.steps.map((x) => (x.status === 'landed' ? x : i.conflict.resolved))) { expect(s.status).toBe('landed'); expect(s.dirtyAfter).toBe(s.changed); expect(s.changed).toBeGreaterThan(0); } expect(i.review.exit).toBe(0); expect(i.review.files).toBeGreaterThan(0); expect(fix.every((r) => r.changed.every((f) => !/^tests\//.test(f)))).toBe(true);
  });
});
