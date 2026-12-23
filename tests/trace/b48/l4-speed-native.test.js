// V5-12 native path: the index build of the installed release with the native program and with JavaScript only, and the shipped loader driven here. Cases: 21.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chooseApproach, compareRuns } from '../../../scripts/bench/speed-compare.mjs';
import { ARMS, CHG, D, G, M, N, R, VER, X, asRecord, at, git, known, med, num, range } from './l4-speed-record.mjs';
import { row } from './l4-memory-drive.mjs';
import { speedDrive } from './l4-speed-drive.mjs';

let o; beforeAll(async () => { o = await speedDrive(); }, 170000); afterAll(() => o?.cleanup());
const F = N.refresh; const cpu = (k) => med(F[k].map((r) => r.cpuMs)); const both = (a) => [F[`${a}-native`], F[`${a}-js`]];
const viaRecord = (k, over) => asRecord('cand', F[k].map((r, i) => ({ command: 'node .claude/ukit/index/refresh-index.mjs', files: N.index.files, cases: 0, casesSha: 'same index', runId: `${k}-${i}`, verdict: r.exit === 0 ? 'PASS' : 'FAIL', exit: r.exit, ms: r.ms, workers: 1 })), over);

describe('V5-12 native path', () => {
  it('V5-12:141 the present cost of the index build is measured on a copy of UKit itself, with and without the native program', () => {
    for (const a of ARMS) for (const l of both(a)) { expect(l.length).toBeGreaterThanOrEqual(3); expect(l.every((r) => r.exit === 0 && r.ms > 0 && r.cpuMs > 0 && num(r.load))).toBe(true); } expect(N.hash.files).toBeGreaterThan(1000); expect(CHG.notChanged.native).toContain('native');
  });
  it('V5-12:142 the functions that take the time are named before the language of any part is changed', () => {
    const p = N.profile[0]; expect(p.totalMs).toBeGreaterThan(0); expect(p.top.length).toBeGreaterThan(5); expect(p.top.map((x) => x.ms)).toEqual(p.top.map((x) => x.ms).sort((x, y) => y - x)); expect(p.top.some((x) => /index-core\.mjs/.test(x.fn))).toBe(true); if (known(CHG.baseCommit) && known(CHG.headCommit)) expect(git('diff', '--name-only', CHG.baseCommit, CHG.headCommit, '--', ...CHG.notChanged.native).stdout).toBe('');
  });
  it('V5-12:143 start, request size, time in the program and data volume of a native call are measured', () => {
    const h = N.hash; expect(h.oneFileMs).toBeGreaterThan(0); expect(h.requestBytes).toBeGreaterThan(1000); expect(h.bytes).toBeGreaterThan(1e6); expect(h.status).toMatchObject({ op: 'hash', backend: 'native', ms: expect.any(Number) }); expect(Math.min(...h.native)).toBeGreaterThan(0); expect(N.profile[0].top.some((x) => /index-core/.test(x.fn))).toBe(true);
  });
  it('V5-12:146 there is one result whichever program made it, and one place decides which program runs', () => {
    expect(N.index.differNativeJs).toEqual([]); expect(o.index.js).toEqual(o.index.native); expect(o.why.off.resolved.reason).toBe('disabled'); expect(o.why.broken.used || o.why.absent.used).toBe(false); expect(N.hash.same).toBe(N.hash.files);
  });
  it('V5-12:147 memory, time and data per second are compared for the same files', () => {
    const [n, j] = both('cand'); expect(range(n.map((r) => r.rssMb))[0]).toBeGreaterThan(0); expect(range(j.map((r) => r.rssMb))[0]).toBeGreaterThan(0); const rate = (l) => N.hash.bytes / med(l); expect(rate(N.hash.native)).toBeGreaterThan(0); expect(rate(N.hash.js)).toBeGreaterThan(0); expect(cpu('cand-native')).toBeLessThan(cpu('cand-js'));
  });
  it('V5-12:150 the build and an update leave the owner files and settings alone', () => {
    expect(o.settingsSame).toBe(true); expect(G.olderState.settingsShaAfter).toBe(G.olderState.settingsSha); expect(D.every((d) => d.kept.ownerKey === 'mine' && d.kept.ownerRule && d.kept.ownerSkill)).toBe(true); expect(o.index.native.files.some(([f]) => f.startsWith('.ukit/'))).toBe(false);
  });
  it('V5-12:153 the native build costs less processor time and gives the same index, also when the program fails', () => {
    for (const a of ARMS) expect(cpu(`${a}-native`), a).toBeLessThan(cpu(`${a}-js`)); expect(N.index.differNativeJs).toEqual([]); for (const k of ['missing', 'corrupt']) expect(N.recovery[k]).toMatchObject({ exit: 0, differFromGood: [] }); expect([o.index.broken.exit, o.index.absent.exit]).toEqual([0, 0]);
  });
  it('V5-12:155 the program is chosen by the measured whole build, not by a proof that is missing', () => {
    const opt = ['native', 'js'].map((name) => ({ name, isolatedMs: med(N.hash[name]), totalMs: med(F[`cand-${name}`].map((r) => r.ms)), endToEndProof: N.index.differNativeJs.length ? 'fail' : 'pass' })); const best = chooseApproach(opt); expect(best.chosen).toBe(opt[0].totalMs <= opt[1].totalMs ? 'native' : 'js'); expect(chooseApproach([{ ...opt[0], endToEndProof: 'fail' }, opt[1]]).chosen).toBe('js'); expect(both('cand').every((l) => l.length === F['prev-native'].length)).toBe(true);
  });
  it('V5-12:160 the loader owns which program runs, and another record cannot replace the result', () => {
    expect(N.resolved.cand.describe).toMatchObject({ backend: 'native', reason: 'installed' }); expect(o.why.absent.resolved.reason).toBe('not-installed'); const base = viaRecord('cand-native'); expect(() => viaRecord('cand-native', { acceptedEvidence: [{ check: 'another check', ref: 'x' }] })).toThrow(/unselected check/); expect(compareRuns(base, viaRecord('cand-js', { acceptedEvidence: [{ check: 'suite', ref: 'x', ok: false }] })).verdict).toBe('not-accepted');
  });
  it('V5-12:341 the gain and the equal behaviour are stated for the one platform that was measured', () => {
    expect(cpu('cand-native')).toBeLessThan(cpu('cand-js')); expect(R.boundaries.platform).toBe('darwin-arm64 only'); expect(R.host.os).toMatch(/arm64$/); expect(CHG.speedClaims.find((c) => c.item === 'V5-12:341').limit).toMatch(/other platforms need their own run/); expect(N.hash.edge.big).toEqual([null, null]); expect(N.hash.edge.gone).toEqual([null, null]);
  });
  it('V5-12:344 the time of hashing alone is apart from the time of the whole build', () => {
    expect(med(N.hash.native)).toBeLessThan(med(F['cand-native'].map((r) => r.ms))); expect(med(N.hash.js)).toBeLessThan(med(F['cand-js'].map((r) => r.ms))); expect(N.hash.native.length).toBeGreaterThanOrEqual(3); expect(N.hash.js).toHaveLength(N.hash.native.length);
  });
  it('V5-12:347 A27 has its changed caller and equal result: the index build, native and JavaScript', () => {
    const a = CHG.a27; const c = a.changedCaller; expect(row(a.item).textSha).toBe(a.textSha); const src = (rev) => git('show', `${rev}:${c.file}`).stdout; expect(src(`${c.commit}^`)).not.toContain(`${c.function}(`); expect(src(c.commit)).toContain(`${c.function}(`); const now = src('HEAD'); expect(now).toContain('await hashInBatch(rootDir, pendingHash'); expect(/async function hashInBatch\([\s\S]*?\n\}/.exec(now)[0]).toContain(`${c.function}(root, relPaths`);
    expect(at(a.parity)).toEqual([]); expect(at(a.effect)).toBe(F); expect(F['cand-native'].every((r) => /refresh\] completed/.test(r.out))).toBe(true); expect(o.index.js.symbols).toEqual(o.index.native.symbols);
  });
  it('V5-12:348 the measured caller is the installed module, with the version of the package', () => {
    for (const a of ARMS) { const r = N.resolved[a]; expect([r.packageVersion, r.projectVersion]).toEqual([VER[a], VER[a]]); expect(r.module).toBe(`<W>/${a}/native/.claude/ukit/index/lib/native.mjs`); expect(r.backend).toMatchObject({ ok: true, source: 'installed', version: VER[a] }); } expect(N.binary).toBe('.claude/ukit/native/ukit-native');
  });
  it('V5-12:349 the gain is tied to its requirement and names what is still open', () => {
    const c = CHG.speedClaims.find((x) => x.item === 'V5-12:341'); expect(row(c.item).textSha).toBe(c.textSha); expect(row('V5-12:342').textSha).not.toBe(c.textSha); expect(at(c.capture)).toBe(F); expect(at(`${c.capture}.wrong`)).toBeUndefined(); expect(c.limit).toMatch(/other platforms/);
  });
  it('V5-12:352 the command, the author and the result of a check are kept in the plan of the task', () => {
    const p = M.cand.planJson; expect(M.cand.planEvidence.exit).toBe(0); expect(p.evidence[0]).toMatchObject({ kind: 'test', ok: true, by: expect.anything() }); expect(p.evidence[0].ref).toMatch(/test-batches\.mjs run/); expect(M.cand.detail.evidence[0]).toMatchObject({ status: 'passed', runBound: { exitCode: 0 } });
  });
  it('V5-12:353 the asked scope, the program that answered and the result agree before the row is closed', () => {
    expect(N.hash.same).toBe(N.hash.files); expect(N.hash.status.backend).toBe('native'); expect(N.recovery.goodCall).toMatchObject({ result: 'value', status: { backend: 'native' } }); expect(o.receipt.missing.verdict).toBe('INCOMPLETE'); expect(o.receipt.full.verdict).toBe('PASS'); expect(o.why.absent.used).toBe(false);
  });
  it('V5-12:354 normal, too large, missing and failed cases of the measured build give the same answer', () => {
    expect(X.native.materialFiles).toMatch(/same answer/); expect(N.hash.edge).toEqual({ big: [null, null], gone: [null, null] }); expect(o.index.broken).toEqual(o.index.native); expect(o.index.absent).toEqual(o.index.native); expect(o.index.native.files.length).toBeGreaterThan(5); expect(F['cand-native'].length).toBe(F['cand-js'].length);
  });
  it('V5-12:357 a failure names its cause and its return to normal', () => {
    const r = N.recovery; expect(r.missing.call.describe).toMatchObject({ backend: 'js-fallback', reason: 'not-installed' }); expect(r.corrupt.call.describe).toMatchObject({ backend: 'js-fallback', reason: 'checksum-mismatch' }); expect(r.restored.call).toMatchObject({ result: 'value', describe: { backend: 'native' } }); expect(r.timeout).toMatchObject({ result: null, status: { reason: 'timeout' } }); expect(o.why.broken.status.reason).toBe('crashed'); expect(o.why.off.resolved.reason).toBe('disabled');
  });
  it('V5-12:358 the build was measured again after the source index changed, and the older runs do not stand for it', () => {
    expect(CHG.changes.some((c) => c.slice === 'source-index')).toBe(true); expect(N.resolved.cand.packageVersion).not.toBe(N.resolved.prev.packageVersion); const now = viaRecord('cand-native'); expect(compareRuns(viaRecord('cand-native', { samplesMs: [] }), now).verdict).toBe('unmeasured'); expect(compareRuns(asRecord('prev', G.levels[1].prev), now).verdict).toBe('not-comparable'); expect(F['cand-native'].every((r) => r.exit === 0)).toBe(true);
  });
  it('V5-12:359 the installed package used its own native program', () => {
    expect(N.resolved.cand.backend.bin).toBe('<W>/cand/native/.claude/ukit/native/ukit-native'); expect(N.resolved.cand.describe.ops).toEqual(expect.arrayContaining(['discover', 'hash'])); expect(R.candidate.installedVersion).toBe(N.resolved.cand.backend.version);
  });
  it('V5-12:360 a program that is gone or damaged is judged again on the next build, and the result stays the same', () => {
    for (const k of ['missing', 'corrupt', 'restored']) expect(N.recovery[k].differFromGood, k).toEqual([]); expect(N.recovery.corrupt.call.result).toBeNull(); expect(N.recovery.restored.call.result).toBe('value'); expect(o.why.broken.used).toBe(false); expect(o.index.broken.symbols).toEqual(o.index.js.symbols);
  });
});
