// Edits, the native program, the update and the live sessions of the packed tree beside 5.2.83, against outcomes committed
// before the run, and the claims that rest on them. Cases: 27.
import { describe, expect, it } from 'vitest';
import { row, src } from './l4-memory-drive.mjs';
import { CHG, E, F, L, M, R, S, U, V, W, X, at, digestAt, git, hit, known, med, range } from './l4-source-record.mjs';

const refused = ['stale', 'ambiguous', 'occurrence', 'missing', 'outside', 'symlink']; const all = (op) => Object.entries(F.runs).map(([k, r]) => [k, r[op]]); const cpu = (k, op) => F.runs[k][op].map((s) => s.cpuMs);

describe('a deterministic edit', () => {
  it('V5-18:321 only the authorized current target is changed; six other targets are refused with nothing written', () => {
    expect(E.authorized).toMatchObject({ exit: 0, changed: ['src/price.js'] }); for (const k of refused) { expect(E[k].exit, k).toBe(1); expect(E[k].error, k).toMatch(/ERROR/); expect(E[k].changed, k).toEqual([]); } expect([E.outsideSame, E.outsideSame2, E.notTextSame]).toEqual([true, true, true]); expect(E.notText.receipt.status).toBe('inapplicable');
  });
  it('V5-18:340 V5-18:394 path, occurrence, revision and transformation were each asked of the installed command', () => {
    expect(E.outside.error).toMatch(/Path escapes project root/); expect(E.occurrence.error).toMatch(/occurrence is 2/); expect(E.stale.error).toMatch(/Stale snapshot/); expect(E.authorized.receipt.sha256.after).toBe(E.authorized.after); expect(E.crlf.receipt.after.profile).toMatchObject({ hasBom: true, newline: 'CRLF' }); expect(E.crlfExact).toBe(true); expect(E.crlfMode).toBe('755'); expect(L.projectVersion).toBe(R.candidate.version);
  });
  it('V5-18:336 through the installed hooks a right edit passes the tests it affects and a wrong one fails them', () => {
    for (const k of ['hostRight', 'hostWrong']) { expect(E[k].selection.tests).toEqual(expect.arrayContaining(['tests/price.test.js', 'tests/cart.test.js'])); expect([...E[k].pre, ...E[k].post].every(([exit]) => exit === 0)).toBe(true); } expect(E.hostRight.testExit).toBe(0); expect(E.hostWrong.testExit).toBe(1);
  });
  it('V5-18:327 the A30 record names the affected checks and the action that follows a failure', () => {
    expect(E.runner.changed.counts).toMatchObject({ passed: 3, failed: 0 }); expect(Object.keys(E.runner.broken.plan)).toEqual(expect.arrayContaining(['tests/price.test.js', 'tests/cart.test.js'])); expect(E.runner.broken).toMatchObject({ verdict: 'FAIL', counts: { passed: 1, failed: 2 } }); expect(E.runner.restored.verdict).toBe('PASS'); expect(E.stale.error).toMatch(/re-read before patching/);
  });
  it('V5-18:132 V5-18:193 the checks before a write cost a fraction of a second in a session of a minute, so nothing was cached or configured for them', () => {
    const ms = ['authorized', ...refused].map((k) => E[k].ms); const session = Math.min(...V.runs.map((r) => r.session.ms)); expect(Math.max(...ms) * 20).toBeLessThan(session); expect(CHG.notChanged.editing).toHaveLength(3); if (known(CHG.baseCommit) && known(CHG.headCommit)) expect(git('diff', '--name-only', CHG.baseCommit, CHG.headCommit, '--', ...CHG.notChanged.editing).stdout).toBe('');
  });
  it('V5-18:388 the refusals are commands of the installed package, the hook payloads are replayed, and the sessions are live', () => {
    expect(R.boundaries.mode).toMatch(/installed commands are live observations; the hook payloads are replayed by the harness/); expect(V.runs.every((r) => r.session.mode === 'live-host')).toBe(true); expect(V.replay.mode).toBe('controlled-replay');
  });
  it('V5-18:390 V5-18:413 V5-18:436 platform, mode, configuration and policy limits are written into the capture', () => {
    expect(R.boundaries).toMatchObject({ platform: 'darwin-arm64 only', hosts: expect.stringMatching(/no Codex or omp session/), configuration: expect.stringMatching(/index\.fusion off/), policy: expect.stringMatching(/no owner grant/), load: expect.stringMatching(/no version is called faster/) });
  });
});

describe('the native program', () => {
  it('V5-18:361 V5-18:018 the installed native program writes the same index as JavaScript with less processor time and bounded memory, so it is the default', () => {
    expect(new Set(Object.values(F.shas)).size).toBe(1); expect(F.native.cand).toMatchObject({ ok: true, source: 'installed', version: R.candidate.version }); for (const v of ['prev', 'cand']) { expect(med(cpu(`${v}-native`, 'cold'))).toBeLessThan(med(cpu(`${v}-js`, 'cold'))); expect(med(cpu(`${v}-native`, 'query'))).toBeLessThan(med(cpu(`${v}-js`, 'query'))); } for (const op of ['cold', 'incremental', 'query']) for (const [k, l] of all(op)) for (const s of l) expect(s.rssMb, k).toBeLessThan(1500);
  });
  it('V5-18:367 only the cold build and the query count as a native improvement; the incremental refresh overlaps and is reported as such', () => {
    const apart = (op) => range(cpu('cand-native', op))[1] < range(cpu('cand-js', op))[0]; expect(apart('cold')).toBe(true); expect(apart('query')).toBe(true); expect(apart('incremental')).toBe(false); expect(hit(L.symbols[0].got)).toBe('src/price.js:2'); expect(new Set(Object.values(F.shas)).size).toBe(1);
  });
  it('V5-18:368 what the comparison should show was committed before it ran, without predicting a winner', () => {
    expect(X.native).toMatchObject({ parity: expect.stringMatching(/same index/), selection: expect.any(String), memory: expect.stringMatching(/1\.5 GB/) }); expect(X.purpose).toMatch(/No faster version or backend is predicted/); if (known(R.candidate.commit)) expect(git('show', `${R.candidate.commit}:docs/release/evidence/v5-b48-l4-source-expectations.json`).stdout).toBe(src('docs/release/evidence/v5-b48-l4-source-expectations.json'));
  });
  it('V5-18:371 the program that ran is the one inside the installed project, at the version of the package', () => {
    for (const [k, v] of [['prev', R.comparator.version], ['cand', R.candidate.version]]) { expect(F.native[k].bin).toMatch(new RegExp(`/${k}/.*/\\.claude/ukit/native/ukit-native$`)); expect(F.native[k].version).toBe(v); expect(F.native[k].sha).toMatch(/^[0-9a-f]{64}$/); }
  });
  it('V5-18:377 every number belongs to one run with its end, its load and its memory', () => {
    for (const op of ['cold', 'incremental', 'query']) for (const [k, l] of all(op)) { expect(l.length, k).toBeGreaterThanOrEqual(3); for (const s of l) expect(s).toMatchObject({ exit: 0, ms: expect.any(Number), cpuMs: expect.any(Number), rssMb: expect.any(Number), load: expect.any(Number) }); }
  });
});

describe('installed and updated', () => {
  it('V5-18:401 V5-18:216 after the update the ordinary command finds what the version before could not, and the edit still works', () => {
    expect(U.before.lookup.none).toBe(true); expect(hit(U.after.lookup)).toMatch(/^src\/cart\.js:\d+$/); expect(U.before.literal.text).toBe(false); expect(U.after.literal.text).toBe(true); for (const k of ['before', 'after']) expect(U[k].patch).toMatchObject({ exit: 0, exact: true });
  });
  it('V5-18:402 V5-18:444 the packed tree was installed over 5.2.83 in its own home and kept the settings of the owner', () => {
    expect(U.before).toMatchObject({ project: '5.2.83', global: '5.2.83' }); expect(U.update.exit).toBe(0); expect(U.after).toMatchObject({ project: R.candidate.version, global: R.candidate.version }); expect(U.settings).toEqual({ fusion: false, ownerKey: 'mine' }); expect(U.sourceChanged.every((f) => /^(AGENTS|CLAUDE)\.md$/.test(f))).toBe(true);
  });
  it('V5-18:404 V5-18:417 V5-18:440 the modules that answered are the modules of the package, and the package is the recorded commit', () => {
    expect(Object.values(U.sameAsPacked)).toHaveLength(8); expect(Object.values(U.sameAsPacked).every(Boolean)).toBe(true); expect(U.after.modules).toEqual(L.modules); for (const r of V.runs) expect(r.modules).toEqual(L.modules); for (const [m, d] of Object.entries(U.after.modules)) { const c = digestAt(R.candidate.commit, m); if (c) expect(c, m).toBe(d); }
  });
  it('V5-18:414 V5-18:437 the outcome of update, live and speed was written down first, and nothing was promised for the live part', () => {
    expect(X.update).toEqual({ from: '5.2.83', settings: 'kept', lookupAndEdit: 'both work after the update' }); expect(X.live.claim).toBe('none in advance'); expect(R.comparator.version).toBe(X.update.from);
  });
  it('V5-18:420 the cases that do not apply are named with the condition, and what replaces them was run', () => {
    expect(E.notText.receipt).toMatchObject({ reason: 'not-strict-utf8-text', scope: 'target:invalid-utf8-bytes' }); expect(U.limits.noNative.exit).toBe(0); expect(U.limits.noNative.lookup.hits.length).toBeGreaterThan(0); expect(U.limits.jsOnly.hits).toEqual(U.limits.noNative.lookup.hits); expect(U.limits.big.patchExit).toBe(0);
  });
});

describe('the report of the slice', () => {
  it('V5-18:221 V5-18:232 lookup, edit scope and measurements come from the entry points a project already has', () => {
    expect(hit(L.symbols[0].got)).toBe('src/price.js:2'); expect(L.symbols[0].got.command).toMatch(/^node \.claude\/ukit\/index\/query-index\.mjs/); expect(E.authorized.receipt.command).toMatch(/^safe-patch --file/); expect(L.incremental.edit.command).toMatch(/^refresh-index\.mjs/); expect(Object.keys(F.runs)).toHaveLength(4);
  });
  it('V5-18:426 case outcomes and memory come from the same runs', () => {
    expect(F.precision.cand.filter((c) => c.ok).length).toBeGreaterThanOrEqual(F.precision.prev.filter((c) => c.ok).length); for (const [, l] of all('query')) for (const s of l) { expect(s.found).toEqual(F.runs['cand-native'].query[0].found); expect(s.rssMb).toBeGreaterThan(20); }
  });
  it('V5-18:429 the capture belongs to one commit, and its modules are the modules of that commit', () => {
    expect(R.candidate.commit).toMatch(/^[0-9a-f]{40}$/); if (known(R.candidate.commit) && known(CHG.headCommit)) expect(git('diff', '--name-only', CHG.headCommit, R.candidate.commit, '--', 'src', 'bin', 'native', 'template_project').stdout).toBe(''); expect(CHG.claims.every((c) => row(c.item).textSha === c.textSha)).toBe(true);
  });
  it('V5-18:439 what is claimed stays inside what was run', () => {
    for (const c of CHG.claims) { expect(at(c.capture), c.item).toBeTruthy(); expect(c.limit.length, c.item).toBeGreaterThan(10); } expect(R.boundaries.load).toMatch(/ranges are reported/); expect(R.host.load).toHaveLength(3);
  });
  it('V5-18:441 V5-18:442 lookup, worktree, refresh, native, edit, goal, update and a live session were one journey on one package', () => {
    expect(Object.keys(S)).toEqual(expect.arrayContaining(['lab', 'worktree', 'edit', 'speed', 'mission', 'update', 'live'])); expect(R.harnessError).toBeUndefined(); expect(R.candidate.integrity).toMatch(/^sha512-/); expect(W.staleInB.exit).toBe(1); expect(M.closed.verdict ?? JSON.stringify(M.closed)).toMatch(/closable/); for (const r of V.runs) { expect(r.projectVersion).toBe(R.candidate.version); expect(r.changed).toEqual(['src/order.js']); expect(r.line).toMatch(/lines\.length \+ 1/); expect(r.session.tools[0].input).toMatch(/query-index\.mjs --symbol Order\.total/); }
  });
  it('V5-18:456 V5-18:457 both versions did the same work, with the load of every run', () => {
    expect(F.runs['prev-native'].cold.length).toBe(F.runs['cand-native'].cold.length); expect(new Set(Object.values(F.shas)).size).toBe(1); expect(S.lab.prev.symbols.map((s) => s.q)).toEqual(L.symbols.map((s) => s.q)); for (const op of ['cold', 'incremental', 'query']) for (const [, l] of all(op)) expect(l.every((s) => s.load > 0)).toBe(true); expect(X.purpose).toMatch(/reported as measured/);
  });
  it('V5-18:458 failure, missing native program, very large file, update and consumer are each covered', () => {
    expect(E.hostWrong.testExit).toBe(1); expect(U.limits.noNative.exit).toBe(0); expect(U.limits.big.refresh.exit).toBe(0); expect(U.limits.big.query.hits.length).toBe(1); expect(U.update.exit).toBe(0); expect(V.runs.length).toBeGreaterThanOrEqual(2);
  });
});
