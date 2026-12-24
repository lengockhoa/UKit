// @test-size heavy
// Registry and consumer: the captured live journey against the npm registry, and one drive of this tree against a local one.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CAP, CHANGE, EXP, METHOD, NAME, REPO, S, V, codes, native, noQuestion, row, sha256, src, stages, world } from './l4-registry-drive.mjs';
import { probeRegistryDestination } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { NATIVE_TARGETS, binaryNameFor } from '../../../src/native/prebuilds.js';

let k; let s; let n; let q; const IGN = ['template_project/.gitignore', 'template_project/.npmignore'];
beforeAll(async () => { k = await world(); s = stages(k); n = native(k); q = noQuestion(k); }, 180_000);
afterAll(() => k?.close());
const hasPrebuild = () => Boolean(n.published);

describe('canonical package files and the native implementation', () => {
  it('V5-11:122 the package has one canonical file per supported Windows, macOS and Linux target', () => {
    const man = JSON.parse(src('prebuilds/manifest.json')).targets; expect(Object.keys(man).sort()).toEqual([...NATIVE_TARGETS].map((t) => t.key ?? t).sort()); expect(Object.keys(man).sort()).toEqual(Object.keys(EXP.addedBeforeFinalRun.targets).sort());
    for (const [t, kind] of Object.entries(EXP.addedBeforeFinalRun.targets)) { const x = S.state.targets[t]; expect(x, t).toMatchObject({ kind, digestMatchesManifest: true, executable: true, file: `prebuilds/${t}/${binaryNameFor(t.split('-')[0])}` }); expect(sha256(fs.readFileSync(path.join(REPO, x.file))), t).toBe(man[t].sha256); }
  });
  it('V5-11:129 install owns the native directory; mission, index and route only read it', () => {
    const [[dir, owner]] = Object.entries(METHOD.owners.canonical); expect(src(METHOD.owners.caller)).toContain('installNativePrebuild'); expect(src(owner)).toMatch(/writeFile|copyFile|rename/); const name = path.basename(dir);
    for (const f of METHOD.owners.readers) expect(src(f), f).not.toMatch(new RegExp(`(?:writeFile|copyFile|rename)\\w*\\([^\\n]*${name}`)); if (hasPrebuild()) { expect(n.roles).toMatchObject({ mission: 0, index: 0, route: 0, sha: n.published }); expect(n.repairedFiles).toEqual([`${dir}/${binaryNameFor(n.manifest.target)}`]); }
  });
  it('V5-11:132 measured workflow cost decides about a cache: one registry question less per run, none for the native copy', () => {
    const [ask, copy] = METHOD.choices; const c = S.cost; expect(ask.gain).toContain(`${c.reconcile.candidate.median} ms against ${c.reconcile.published.median} ms`); expect(c.reconcile.candidate.max).toBeLessThan(c.reconcile.published.min); expect(c.nativeStep.copy.median).toBeLessThan(c.firstInstall.median / 100); expect(copy.gain).toContain(`${c.nativeStep.copy.median} ms`); expect(copy.gain).toContain(`${c.firstInstall.median} ms`); expect(s.served.requests).toHaveLength(1);
  });
  it('V5-11:135 the callers that rely on the native files get the same answer from either implementation', () => {
    expect(S.native.answers_on).toEqual(S.native.answers_off); expect(S.native.answer).toMatch(/fn_/); expect(n.answerOn).toEqual(n.answerOff); expect(n.answerOn.exit).toBe(0); expect(n.answerOn.answer).toContain('a.js'); for (const [f, callers] of Object.entries(METHOD.callers)) for (const c of callers) expect(src(c), c).toContain(path.basename(f).replace('plan.mjs', 'reconcile').replace('prebuilds.js', 'prebuilds'));
  });
  it('V5-11:406 a host without a compiler gets the published binary of its own platform', () => {
    expect(Object.values(S.fresh.compilers).every((x) => x === false)).toBe(true); expect(Object.keys(S.fresh.compilers).length).toBeGreaterThan(8); expect(S.native.selected).toMatchObject({ target: S.native.selected.host, sha: S.native.selected.published, version: '5.2.83' }); expect(S.native.binary.exit).toBe(0); expect(S.native.backend.on.hashedByNative).toBe(true); expect(S.native.backend.off).toMatchObject({ hashedByNative: false, capability: { backend: 'js-fallback' } });
    if (hasPrebuild()) { expect(n.sha).toBe(n.published); expect(n.on).toMatchObject({ backend: 'native', hashedByNative: true }); expect(n.off).toMatchObject({ backend: 'js-fallback', hashedByNative: false }); }
  });
  it('V5-11:419 a damaged binary and a host without a prebuild each change the result in the documented way', () => {
    expect(S.native.unsupported).toMatchObject({ exit: 0, binary: false, line: expect.stringContaining('skipped (unsupported-platform)') }); expect(n.unsupported).toMatchObject({ exit: 0, binary: false, index: 0, out: expect.stringContaining(METHOD.inapplicable[2].answer) }); expect(S.candidate.damaged).toMatchObject({ doctor: { exit: 1 }, repaired: true, doctorAfter: 0 }); expect(S.update.dead).toMatchObject({ exit: 1, global: '5.2.81', stillRuns: 0 });
    if (hasPrebuild()) { expect(n.damaged.backend).toMatchObject({ backend: 'js-fallback', hashedByNative: false }); expect(n.damaged.answer).toEqual(n.answerOn); expect(n.damaged.doctor).toMatchObject({ exit: 1, out: expect.stringContaining('checksum-mismatch') }); expect(n.repairedSha).toBe(n.published); expect(n.doctorAfter.exit).toBe(0); }
  });
  it('V5-11:423 the native consumer case ran on the installed registry package and covers selection, answer, damage and repair', () => {
    expect(METHOD.coverage.A34).toMatchObject({ scenario: 'native' }); expect(S.native.binary.command).toMatch(/fresh\/app\/\.claude\/ukit\/native\/ukit-native/); expect(S.native.damaged).toMatchObject({ changed: true, query: { exit: 0 }, build: { exit: 0 }, repaired: true }); expect(S.native.build.exits).toEqual([0]);
  });
});

describe('the registry package and its source', () => {
  it('V5-11:345 registry integrity, downloaded package and tagged source are the same bytes', () => {
    expect(S.state.tarball.sri).toBe(S.state.served.integrity); expect(S.state.provenance).toMatchObject({ tag: 'v5.2.83', differentFromTag: [], tarballFiles: S.state.served.fileCount }); expect(S.state.provenance.tarballFiles).toBeGreaterThan(900);
    if (spawnSync('git', ['cat-file', '-e', 'v5.2.83^{commit}'], { cwd: REPO }).status === 0) expect(spawnSync('git', ['rev-parse', 'v5.2.83^{commit}'], { cwd: REPO, encoding: 'utf8' }).stdout.trim()).toBe(S.state.provenance.commit);
  });
  it('V5-11:346 the packed candidate was installed and used locally before any publication', () => {
    expect(S.candidate.packed).toMatchObject({ commit: CAP.headCommit, version: '5.2.84', exit: 0, sri: expect.stringMatching(/^sha512-/) }); expect(S.candidate.fromTarball).toMatchObject({ exit: 0, command: expect.stringContaining('.tgz') }); expect(S.candidate.version.out).toContain('5.2.84'); expect([S.candidate.projectInstall.exit, S.candidate.doctor]).toEqual([0, 0]); expect(S.state.candidate.code).toBe('E404');
  });
  it('V5-11:403 a fresh install from the registry works without a source checkout', () => {
    expect(S.fresh.install).toMatchObject({ exit: 0, mode: 'live-registry', command: expect.stringContaining('@ngockhoale/ukit@5.2.83') }); expect(S.fresh.checkoutPathSeen).toEqual([]); for (const x of ['projectInstall', 'doctor', 'index', 'route', 'second']) expect(S.fresh[x].exit, x).toBe(0); expect(S.fresh.hook[0].out).toMatch(/ukit-skill-router/); expect(S.fresh.package.differentFromTarball).toEqual(IGN); // npm renames .gitignore on install
  });
  it('V5-11:407 every consumer step keeps its command, its real exit and the exact version it ran', () => {
    const all = [S.fresh.install, S.fresh.version, S.fresh.projectInstall, S.fresh.doctor, S.update.install, S.update.dead, S.update.update, S.update.again, S.candidate.fromRegistry, S.candidate.fromTarball]; for (const x of all) { expect(x.command).toBeTruthy(); expect(Number.isInteger(x.exit)).toBe(true); } expect(all.map((x) => x.exit)).toEqual([0, 0, 0, 0, 0, 1, 0, 0, 1, 0]); expect(S.fresh.version.out.trim()).toBe('ukit 5.2.83'); expect(S.fresh.projectVersion).toBe('5.2.83'); expect(CAP.host).toMatchObject({ registry: 'https://registry.npmjs.org/', platform: METHOD.boundaries.platform });
  });
  it('V5-11:417 the command that ran resolves to the package installed from the registry, not to a checkout', () => {
    expect(S.fresh.actualCaller).toEqual({ ukit: 'prefix/lib/node_modules/@ngockhoale/ukit/bin/ukit', packageVersion: S.state.served.version }); expect(S.fresh.checkoutPathSeen).toEqual([]); expect(S.update.update.global).toBe(S.update.update.project);
  });
  it('V5-11:416 the consumer kept to its own prefix and project; the owner content and the registry were left as they were', () => {
    expect(S.update.update).toMatchObject({ ownerFilesChanged: [], note: true, setting: 'owner-model-x' }); expect(S.state.distTags.value.latest).toBe(EXP.state.latest); expect(METHOD.boundaries.policy).toMatch(/nothing was published/); const text = JSON.stringify(CAP); expect(text).not.toMatch(/"command":"npm (?:publish|dist-tag|deprecate|unpublish)/); expect(text).not.toMatch(/\/Users\/(?!<user>)|_authToken/);
  });
  it('V5-11:409 one update changes one version once and a repeated one changes nothing', () => {
    expect(S.update.before).toEqual({ global: '5.2.81', project: '5.2.81' }); expect(S.update.update).toMatchObject({ exit: 0, global: '5.2.83', project: '5.2.83' }); expect(S.update.update.changedFiles).toBeGreaterThan(0); expect(S.update.again).toMatchObject({ exit: 0, global: '5.2.83', changed: [] }); expect(S.fresh.second.changed).toEqual([]); if (hasPrebuild()) expect(n.untouched).toBe(true);
  });
  it('V5-11:415 install, repeated install, update and the state after a failed update behave as on the predecessor', () => {
    expect(S.update.sameAsFresh).toEqual(IGN); expect(S.update.dead).toMatchObject({ project: '5.2.81', stillRuns: 0 }); expect(S.update.update.doctor).toBe(0); expect(S.cost.reconcile.answers.candidate).toBe(S.cost.reconcile.answers.published); expect(S.cost.closeCheck.answers.candidate).toBe(S.cost.closeCheck.answers.published);
  });
});

describe('expectations and measurements', () => {
  it('V5-11:414 the expected observations were recorded first and each is compared; the one unmet is named', () => {
    expect(sha256(src(METHOD.expectations.file))).toBe(METHOD.expectations.sha256); expect(S.state.distTags.value.latest).toBe(EXP.state.latest); expect(S.state.candidate.code).toBe(EXP.state.candidateRegistryCode); expect(S.state.tarball.equalsRegistry).toBe(EXP.state.tarballSriEqualsRegistry); expect([S.fresh.install.exit, S.fresh.doctor.exit, S.fresh.index.exit, S.fresh.route.exit, S.fresh.second.changed.length]).toEqual([EXP.fresh.installExit, EXP.fresh.doctorExit, EXP.fresh.indexExit, EXP.fresh.routeExit, EXP.fresh.secondInstallChanges]); expect(S.update.update.global).toBe(EXP.update.to);
    const [u] = METHOD.expectations.unmet; expect(u.expectation).toBe('native.damagedBinary'); expect(S.native.damaged.doctor).toMatchObject({ exit: 0 }); expect(S.native.damaged.doctor.out).not.toMatch(/checksum-mismatch/); expect(S.candidate.damaged.doctor.exit).toBe(1);
    const at = (c) => spawnSync('git', ['log', '--format=%ct', '--diff-filter=A', '--', c], { cwd: REPO, encoding: 'utf8' }).stdout.trim().split('\n').at(-1); const [a, b] = [METHOD.expectations.file, 'docs/release/evidence/v5-b48-l4-registry-journey.json'].map(at); if (a && b) expect(Number(a)).toBeLessThanOrEqual(Number(b));
  });
  it('V5-11:018 the faster reconcile gives the same answer as the slower one and still sees a new registry state', () => {
    const r = S.cost.reconcile; expect(r.candidate.median).toBeLessThan(r.published.median); expect(r.answers.candidate).toBe(r.answers.published); expect(r.candidate.exits).toEqual(r.published.exits); expect(s.absent.out).toContain('does NOT show the effect'); expect(s.served.out).toContain('SHOWS the effect'); expect(s.servedAgain.requests).toHaveLength(1);
  });
  it('V5-11:193 the measured answer: reuse inside one reconcile, no answer kept for the next', () => {
    const c = METHOD.choices[0]; expect(c.limit).toMatch(/nothing is kept/); expect(S.cost.registryQuestion.median).toBeGreaterThan(S.cost.showPlan.candidate.median); for (const x of [s.absent, s.failing, s.served, s.servedAgain]) expect(x.requests).toEqual([`GET /${NAME}`]); expect(CHANGE.changes.find((x) => x.slice === 'registry-asked-once').requirements).toContain('V5-11:193');
  });
  it('V5-11:389 the time of an uncertain publish check is compared on the same workload, alternating', () => {
    const r = S.cost.reconcile; expect([r.published.n, r.candidate.n, S.cost.order]).toEqual([6, 6, 'alternating']); expect(METHOD.cost.workload).toContain('6 alternating'); expect(r.candidate.max).toBeLessThan(r.published.min);
  });
  it('V5-11:412 consumer costs are compared on the same operation and no gain is claimed where the ranges overlap', () => {
    for (const x of METHOD.cost.equal) { const { published: a, candidate: b } = S.cost[x]; expect(a.n, x).toBe(b.n); expect(a.min <= b.max && b.min <= a.max, x).toBe(true); } const { on, off } = S.native.build; expect(on.min <= off.max && off.min <= on.max).toBe(true); expect(METHOD.choices[2].gain).toBe(`${on.median} ms against ${off.median} ms, the ranges overlap`);
  });
  it('V5-11:351 V5-11:397 V5-11:420 cases that do not apply are recorded with the condition that makes them so, and it holds', () => {
    const [removal, nameless, host] = METHOD.inapplicable; for (const x of METHOD.inapplicable) expect(x.condition.length).toBeGreaterThan(30); expect(removal.case).toMatch(/unpublish/); expect(q.removal.requests).toEqual([]); expect(q.removal.out).not.toMatch(/destination consulted/); expect(nameless.case).toMatch(/without a package name/); expect(q.nameless.requests).toEqual([]); expect(q.nameless.out).not.toMatch(/destination consulted/); expect(q.named.requests).toHaveLength(1); expect(q.named.out).toMatch(/SHOWS the effect/); expect(host.answer).toBe('skipped (unsupported-platform); JavaScript fallback in use'); expect(S.native.selected.packageTargets).not.toContain('linux-riscv64');
  });
  it('V5-11:390 V5-11:413 platform, mode, configuration and policy limits of the claim match what really ran', () => {
    const b = METHOD.boundaries; expect(b.platform).toBe(CAP.host.platform); expect(b.configuration).toContain(CAP.host.registry); expect(b.mode).toMatch(/isolated prefix/); expect(METHOD.limits.open.join()).toMatch(/other seven targets/); expect(Object.keys(S.state.targets).filter((t) => t !== CAP.host.platform)).toHaveLength(7); expect(s.offline.requests).toEqual([]); expect(s.offline.out).not.toMatch(/destination consulted/);
  });
  it('the registry question on Windows goes through the command processor with a checked package name', () => {
    const calls = []; const spy = (...a) => { calls.push(a); return { status: 0, stdout: '1.4.0\n', stderr: '' }; }; const env = { ComSpec: ['C:', 'Windows', 'system32', 'cmd.exe'].join('\\') };
    expect(probeRegistryDestination(`${NAME}@${V}`, { spawnSync: spy, platform: 'win32', env })).toMatchObject({ consulted: true, exists: true }); expect(calls[0].slice(0, 2)).toEqual([env.ComSpec, ['/d', '/s', '/c', `npm view ${NAME}@${V} version`]]); expect(probeRegistryDestination('a@1.0.0&calc', { spawnSync: spy, platform: 'win32', env }).consulted).toBe(false); expect(calls).toHaveLength(1);
  });
});
