// The journeys of memory, telemetry, update and registry once more, on one package of the frozen commit after integration.
// The records hold observations only; the outcomes were written down before the first runs (the *-expectations.json files).
// Every check runs a second time on a copy of the record in which one observation is wrong, and must then fail. Cases: 11.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO = path.resolve(import.meta.dirname, '../../..');
const ev = (n) => JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence', `v5-b48-l4-${n}.json`), 'utf8'));
const FINAL = ev('final-candidate'); const COMMIT = '8434dad45203878ac57f325555d66d8f2aa51bca';
const REC = Object.fromEntries(['memory', 'telemetry', 'update', 'registry'].map((k) => [k, ev(`${k}-journey-final`)]));
const EXP = Object.fromEntries(['memory', 'telemetry', 'update', 'registry'].map((k) => [k, ev(`${k}-expectations`)]));
const NONE = '[UKit] No relevant memory context found.\n';
const git = (...a) => spawnSync('git', a, { cwd: REPO, maxBuffer: 5e7 }); const known = git('cat-file', '-e', `${COMMIT}^{commit}`).status === 0;
const shipped = (f) => `sha512-${createHash('sha512').update(git('show', `${COMMIT}:${f}`).stdout).digest('base64')}`;
/** The check holds for the record, and fails for each copy with one wrong observation. */
const holds = (rec, check, wrong) => { check(rec); for (const [name, change] of Object.entries(wrong)) { const copy = structuredClone(rec); change(copy); let caught = null; try { check(copy); } catch (e) { caught = e; } expect(caught?.name, `the check misses: ${name}`).toBe('AssertionError'); } };
const has = (r, re) => expect(r.out).toMatch(re);

const binding = (all) => {
  const seen = { memory: all.memory.candidate, telemetry: all.telemetry.candidate, update: all.update.packages.candidate, registry: { ...all.registry.candidate, integrity: all.registry.candidate.sri } };
  for (const [k, c] of Object.entries(seen)) { expect(c.commit, k).toBe(COMMIT); expect(c.integrity, k).toBe(FINAL.tarball.integrity); expect(c.version, k).toBe(FINAL.version); }
  expect(all.update.packages.candidate.shippedTreeDirty).toBe(false);
  for (const [k, r] of Object.entries(all)) { expect(r.finishedAt > r.startedAt, k).toBe(true); expect(Object.keys(r.scenarios), k).toEqual(FINAL.journeys[k].scenarios); for (const s of Object.values(r.scenarios)) { expect(s).not.toHaveProperty('harnessError'); expect(s).not.toHaveProperty('error'); } expect(FINAL.journeys[k].exit, k).toBe(0); }
};
const paths = ({ scenarios: { learn: l, ownership: o } }) => {
  // write (propose, approve), storage, read (recall, search, explain), retrieval by the task route
  for (const r of [l.approve, l.recall, l.explain, o.show]) expect(r.exit).toBe(0);
  has(l.pending, /lib\/totals\.js/); has(l.recall, /project_rule=lib\/totals\.js needed 3 fix commits/); has(l.sourceMoved.search, /lib\/totals\.js needed 3 fix commits/); expect(l.explain.hits.map((h) => h.id)).toHaveLength(1); expect(l.route).toMatch(/previous-context: \[project_rule\] lib\/totals\.js/);
  expect(JSON.parse(o.show.out)).toMatchObject({ id: o.records[0].id, type: 'project_rule' }); expect(o.after.recall.hits.map((h) => h.id)).toEqual([o.records[1].id]); expect(o.after.search.out).not.toContain(o.records[0].id); expect(o.originStoreSame).toBe(true);
  for (const r of [o.forgetUserFromProject, o.purgeUserFromProject, o.purgeUserNoConfirm]) expect(r.exit).toBe(1);
  const c = l.callers; expect(c.resolves).toBe('<W>/cand/prefix/bin/ukit'); expect(c.installRecord).toBe(FINAL.version); expect(c.files.length).toBeGreaterThan(5);
  for (const f of c.files) { expect(f.package, f.file).toBe(f.source); if (known) expect(f.source, f.file).toBe(shipped(f.file)); }
  expect(c.projectCopy).toBe(c.files.find((f) => f.file.endsWith('memory-recall.mjs')).package);
};
const identity = ({ scenarios: { identity: i } }) => {
  has(i.original, /Tuesday at nine/); expect(i.moved.recall.out).toBe(i.original.out); expect(i.afterBinding.moved.out).toBe(i.original.out);
  for (const r of [i.copyBeside.recall, i.clone, i.cloneAfter, i.afterBinding.copy, i.moved.copyRule, i.reverse.copyAfterBinding]) expect(r.out).toBe(NONE);
  expect(i.copyBeside.explain.excluded.byReason).toEqual({ 'no-project-binding': 1 }); expect(i.moved.explain.projectId).toMatch(/^prj_/); has(i.reverse.movedAfterBinding, /dock crane is serviced on Monday/); expect(i.route.copyRuleSeen).toBe(false); expect(i.reinstall.exit).toBe(0);
};
const precedence = ({ scenarios: { precedence: { candidate: c, previous: p }, learn: { recall, sourceMoved: m } } }) => {
  for (const r of [c.before.recall, c.before.search]) has(r, /cluster-blue/);
  for (const [s, want] of [[c.noted, 'cluster-green'], [c.corrected, 'cluster-teal']]) for (const t of [s.recall.out, s.search.out, s.route, JSON.stringify(s.explain.hits)]) { expect(t).toContain(want); expect(t).not.toContain('cluster-blue'); }
  expect(c.noted.explain.excluded.superseded[0]).toMatchObject({ id: c.record.id, reason: 'project-note' });
  expect(recall.out).not.toMatch(/stale|changed since/); has(m.recall, /\[stale\] \[source changed since noted/); has(m.search, /\[stale\]/); expect(c.expired.out).toBe(NONE);
  expect(c.kept).toMatchObject({ maxInjectionTokens: 321, ownerDoc: true, store: true }); has(c.kept.stillCorrected, /cluster-teal/); expect(p.version).toBe('5.2.83'); has(p.corrected.recall, /cluster-blue/);
};
const taskMemory = ({ scenarios: { gate: g, recovery: r } }) => {
  expect([g.typed, g.failing, g.executed, g.oldRun, g.rerun].map((x) => x.exit)).toEqual([1, 1, 0, 1, 0]); expect([g.afterTyped, g.afterFailing, g.accepted, g.afterChange, g.final].map((x) => x.close.exit)).toEqual([1, 1, 0, 1, 0]); has(g.afterChange.close, /stale evidence/);
  const plain = (v) => [v.nextStep.kind, v.milestones, v.blockers.map((b) => b.id)]; expect(plain(r.before)).toEqual(['blocked', ['M1:done', 'M2:pending'], ['net']]); for (const v of [r.after, r.afterNew]) expect(plain(v)).toEqual(plain(r.before));
  has(r.noState.restore, /none active/); expect(r.siblingChanged).toEqual([]); for (const f of r.changed) expect(f).toMatch(/^\.ukit\/storage\//); expect(r.stopped.view.nextStep.kind).toBe('stopped'); expect(r.stopped.guard.exit).toBe(1); expect(r.resumed.nextStep).toMatchObject({ kind: 'milestone', milestone: 'M2' }); for (const m of r.module) expect(m.installed, m.file).toBe(m.package);
};
const TIME = Object.fromEntries(['memory', 'telemetry', 'update', 'registry'].map((k) => [k, ev(`${k}-timing-final`)]));
const three = (x) => [x.min, x.median, x.max]; const near = (a, b) => a[0] <= b[2] && b[0] <= a[2]; const PREV = '5.2.83';
const onPackage = (k, r) => { const c = k === 'update' ? r.packages.candidate : r.candidate; expect([c.commit, c.integrity ?? c.sri], k).toEqual([COMMIT, FINAL.tarball.integrity]); const t = FINAL.timing[k]; expect(t.exit, k).toBe(0); expect(Number(t.loadAtStart.split(' ')[0]), `${k}: load at the start`).toBeLessThanOrEqual(15); };
const memoryCost = (r) => {
  onPackage('memory', r); const { sizes } = r.scenarios.perf; expect(Object.keys(sizes)).toEqual(['200', '2000', '10000']);
  for (const [n, s] of Object.entries(sizes)) {
    expect(s.answer, n).toBe(s.previousAnswer); expect(s.distinctAnswersAcrossModes, n).toBe(1); for (const k of ['cold', 'warm', 'previousCold', 'previousWarm']) { expect(s.modes[k].cpu.n).toBe(7); expect(FINAL.measured.memorySearchCpuMs[n][k]).toEqual(three(s.modes[k].cpu)); expect(FINAL.measured.memorySearchPeakMb[n][k]).toEqual(three(s.modes[k].rss)); }
    expect(near(three(s.modes.warm.cpu), three(s.modes.previousWarm.cpu)), `${n}: warm search costs as much as before`).toBe(true);
  }
  const m = sizes['10000'].modes; expect(m.cold.rss.max).toBeLessThan(m.previousCold.rss.min); expect(m.warm.rss.max).toBeLessThan(m.previousWarm.rss.min);
};
const overhead = (r) => {
  onPackage('telemetry', r); const { sides } = r.scenarios.overhead; expect([sides.on.version, sides.off.version, sides.previous.version]).toEqual([FINAL.version, FINAL.version, PREV]);
  for (const [k, x] of Object.entries(sides)) { const l = [...x.ms].sort((a, b) => a - b); expect(l, k).toHaveLength(10); expect([x.min, x.max]).toEqual([l[0], l[9]]); expect(l.filter((v) => v <= x.median).length).toBeGreaterThanOrEqual(5); expect(FINAL.measured.hookDeliveryMs[k]).toEqual(three(x)); }
  expect(near(three(sides.on), three(sides.off))).toBe(true); 
  // against the published release the record says what the samples say, also when that is slower; more than a tenth slower is a failure
  const on = three(sides.on); const prev = three(sides.previous); expect(FINAL.measured.hookDeliveryAgainstPrevious.verdict).toBe(on[0] > prev[2] ? 'slower' : on[2] < prev[0] ? 'faster' : 'ranges overlap'); expect(on[1]).toBeLessThan(prev[1] * 1.1);
  expect(sides.off.storeBytes).toBeLessThan(sides.on.storeBytes / 10);
};
const updateTime = (r) => {
  onPackage('update', r); const t = r.scenarios.timing; expect([t.baseline, t.candidate]).toEqual([PREV, FINAL.version]);
  for (const k of ['baseline', 'candidate']) { expect(t.runs[k]).toHaveLength(EXP.update.timing.samplesPerSide); for (const x of t.runs[k]) expect(x).toMatchObject({ exit: 0, landed: t[k] }); const l = t.runs[k].map((x) => x.ms).sort((a, b) => a - b); expect(FINAL.measured.updateMs[k]).toEqual([l[0], l[1], l[2]]); }
};
const registryCost = (r) => {
  onPackage('registry', r); const c = r.scenarios.cost; for (const q of ['reconcile', 'closeCheck', 'showPlan', 'repeatedInstall']) for (const k of ['published', 'candidate']) { expect(c[q][k].n).toBe(c.samples); expect(FINAL.measured.registryMs[q][k]).toEqual(three(c[q][k])); }
  expect(c.reconcile.answers.candidate).toBe(c.reconcile.answers.published); const said = (k) => c.closeCheck.answers[k].trim().split('\n'); expect(said('candidate').filter((l) => !/^\[UKit\] {3}release: /.test(l))).toEqual(said('published')); // the new line only names how to settle it
  for (const q of ['reconcile', 'closeCheck']) { expect(c[q].candidate.exits).toEqual(c[q].published.exits); } expect(c.reconcile.candidate.max).toBeLessThan(c.reconcile.published.min); expect(near(three(c.closeCheck.candidate), three(c.closeCheck.published))).toBe(true);
};
const reuse = ({ candidate: c, scenarios: { live: l } }) => {
  expect([c.commit, c.integrity, c.installedVersion]).toEqual([COMMIT, FINAL.tarball.integrity, FINAL.version]); expect(l.pairs).toHaveLength(3); const wrong = [];
  // each session with the record answers right; a session without it may miss the line, and is then named in the record
  for (const [i, { with: w, without: o }] of l.pairs.entries()) { for (const [k, x] of [['with', w], ['without', o]]) { expect(x.mode).toBe('live-host'); expect(x.exit).toBe(0); if (!/640/.test(x.result)) wrong.push(`${i}:${k}`); } expect(w.result).toMatch(/640/); expect(w.result).toMatch(/gateway/); expect(w.main.calls).toBeLessThan(o.main.calls); expect(w.tools.length).toBeLessThan(o.tools.length); expect(w.main.sum).toBeLessThan(o.main.sum); }
  expect(wrong).toEqual(FINAL.live.wrongAnswers); if (wrong.length) expect(FINAL.live.finding.what).toMatch(/kept as it was/); expect(l.delegated.result).toMatch(/640/); expect(l.delegated.worker.calls).toBeGreaterThan(0); expect(l.direct.result).toMatch(/640/);
};
const kinds = (t, k) => t.filter((e) => e.kind === k); const jobs = (t) => [...t.matchAll(/job (bg-\w) (?:\(started by session s-owner\) )?(\w+)/g)].map((m) => `${m[1]} ${m[2]}`);
const identifiers = ({ scenarios: { trace: t } }) => {
  const x = EXP.telemetry.trace; const want = Object.entries(x.jobs).map((j) => j.join(' ')); const own = t.foreignDelivery; const goal = own[0].data.goalId; expect(goal).toMatch(/^G-/);
  for (const e of own.filter((e) => e.kind.startsWith('goal.job'))) { expect(e.session).toBe('s-owner'); expect(e.data.goalId).toBe(goal); }
  for (const id of ['bg-a', 'bg-b']) { const j = kinds(t.final.events, 'goal.job').filter((e) => e.data.taskId === id); expect(j).toHaveLength(1); expect(j[0].data.command).toBe(x.sameCommand); }
  expect(kinds(t.final.events, 'dispatch').map((e) => e.data.toolUseId)).toEqual(['tu-1', 'tu-2']); expect(t.unknownJob).toEqual([]); expect(jobs(t.final.jobs.out)).toEqual(want); expect(jobs(t.reconnect.jobs.out)).toEqual(want); expect(t.reconnect.jobs.out.match(/started by session s-owner/g)).toHaveLength(2);
  const line = t.final.timeline.find((l) => l.goalId === goal); expect(line.missionId).toMatch(/^M-/); expect(t.final.support.timeline.out).toContain(`goal=${goal} mission=${line.missionId} session=s-owner`);
  expect(t.resolves).toBe('<W>/cand/prefix/bin/ukit'); expect(t.installRecord).toBe(FINAL.version); expect(t.ownership.length).toBeGreaterThan(2); for (const o of t.ownership) { expect(o.package, o.file).toBe(o.source); if (o.installed) expect(o.installed, o.file).toBe(o.source); if (known) expect(o.source, o.file).toBe(shipped(o.file)); }
};
const compatible = ({ scenarios: { trace: t, compat: { sides, sameStore, stopResume } } }) => {
  const { previous: a, candidate: b } = sides; expect([a.version, b.version]).toEqual(['5.2.83', FINAL.version]); for (const k of ['jobEvents', 'eventKinds', 'rowKeys', 'usageVerdict']) expect(b[k], k).toEqual(a[k]); for (const k of ['timelineKeys', 'traceKeys', 'usageKeys', 'digestSections']) expect(a[k].filter((x) => !b[k].includes(x)), k).toEqual([]);
  const { previous: c, candidate: d } = sameStore; expect([c.exit, d.exit]).toEqual([0, 0]); expect(d.schema).toBe(c.schema); expect(d.recordKeys).toEqual(c.recordKeys); expect(d.manifestKeys).toEqual(c.manifestKeys); expect(d.records).toBeGreaterThanOrEqual(c.records);
  expect(stopResume.seen.candidate).toHaveLength(5); for (const s of stopResume.seen.candidate) expect(s).toEqual(['stopped', 1, 'recover-job']); expect(stopResume.seen.candidate).toEqual(stopResume.seen.previous);
  has(t.final.support.status, new RegExp(`UKit v${FINAL.version.replaceAll('.', '\\.')}`)); expect(t.final.support.digest.exit).toBe(0);
};
const ownerSame = (a, b) => { expect(Object.keys(b.files).length).toBeGreaterThan(5); expect(b.files).toEqual(a.files); expect(b.settings).toEqual(a.settings); expect(b.claudeMdSection).toBe(true); };
const updates = ({ packages, scenarios: s }) => {
  const v = FINAL.version; for (const p of packages.predecessors) expect(p.integrity, p.version).toBe(p.registryIntegrity);
  for (const [k, from] of [['v4', '4.0.1'], ['latest', '5.2.83']]) {
    const u = s[k]; expect(EXP.update.routes[k].predecessor).toBe(from); expect(u.before).toMatchObject({ globalVersion: from, projectVersion: from }); expect(u.update).toMatchObject({ command: 'ukit update', exit: 0 }); expect(u.after).toMatchObject({ globalVersion: v, projectVersion: v, journal: 'absent' }); expect(u.after.retired.filter((f) => f.onDisk !== false), 'files of the old release left on disk').toEqual([]);
    ownerSame(u.before.owner, u.after.owner); expect(u.after.owner.editedManaged.liveHasOwnerEdit).toBe(false); has(u.after.memory.recall, /round half-even/);
    const a = u.after.assets; expect([a.missingOnDisk, a.duplicateHooks, a.hookScriptsMissing, a.hookScriptsUnledgered]).toEqual([[], [], [], []]); expect(Object.keys(a.adapters)).toEqual(EXP.update.assets.adapters); expect(a.ledgerFiles).toBe(u.freshLedger);
    expect(u.second).toMatchObject({ update: { exit: 0 }, contentChanged: [], summary: { create: 0, update: 0 } }); expect(u.changedInput.update.exit).toBe(0); expect(u.changedInput.after.settings.env).toBe('owner-9999'); ownerSame(u.changedInput.before, u.changedInput.after);
  }
  for (const k of EXP.update.interrupted.points) { const p = s.interrupted.points[k]; expect(p.killed.exit, k).not.toBe(0); expect(p.rerun.exit, k).toBe(0); expect(p.after, k).toMatchObject({ projectVersion: v, journal: 'absent' }); }
  expect(s.failed.update.exit).not.toBe(0); expect(s.failed.after).toMatchObject({ changed: [], projectVersion: '5.2.83', globalVersion: '5.2.83' }); ownerSame(s.failed.before.owner, s.failed.after.owner); expect(s.failed.retry.exit).toBe(0);
};
const registry = ({ scenarios: s }) => {
  expect(s.state.served.version).toBe(EXP.registry.state.servedVersion); expect(s.state.tarball.equalsRegistry).toBe(true); expect(s.state.provenance.differentFromTag).toEqual([]); expect(s.state.candidate).toMatchObject({ version: FINAL.version, code: 'E404' });
  for (const k of ['install', 'projectInstall', 'doctor', 'index', 'route', 'second']) expect(s.fresh[k].exit, k).toBe(0); expect(s.fresh.checkoutPathSeen).toEqual([]); expect(Object.values(s.fresh.compilers).every((x) => x === false)).toBe(true);
  expect(s.native.answers_on).toEqual(s.native.answers_off); expect(s.native.selected.sha).toBe(s.native.selected.published); expect(s.native.damaged.repaired).toBe(true); expect(s.update.dead.exit).not.toBe(0); expect(s.update.update.exit).toBe(0); expect(s.update.again.exit).toBe(0);
  expect(s.candidate.fromTarball.exit).toBe(0); expect(s.candidate.fromRegistry.exit).not.toBe(0); expect(s.candidate.packed.commit).toBe(COMMIT); expect(s.candidate.damaged).toMatchObject({ doctor: { exit: 1 }, repaired: true, doctorAfter: 0 }); expect(Object.keys(s.claims).length).toBeGreaterThan(5);
};

describe('one package of the frozen commit', () => {
  it('the four journeys ran on the same tarball, packed from the frozen commit, and no scenario ended in an error of the harness', () => {
    holds(REC, binding, {
      'another commit': (r) => { r.telemetry.candidate.commit = 'f'.repeat(40); }, 'another tarball': (r) => { r.registry.candidate.sri = 'sha512-x'; }, 'uncommitted files': (r) => { r.update.packages.candidate.shippedTreeDirty = true; }, 'a scenario less': (r) => { delete r.memory.scenarios.gate; }, 'a scenario of the registry that broke': (r) => { r.registry.scenarios.fresh.error = 'x'; }, 'a broken scenario': (r) => { r.update.scenarios.v4 = { harnessError: 'x' }; } });
    expect(FINAL.commit).toBe(COMMIT); expect(FINAL.tarball.sha256).toMatch(/^[0-9a-f]{64}$/);
    for (const [k, r] of Object.entries(FINAL.earlierRecords)) expect(createHash('sha256').update(fs.readFileSync(path.join(REPO, 'docs/release/evidence', k))).digest('hex'), k).toBe(r);
  });
  it('the shipped files of this version are still the ones the journeys ran on', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')); if (!known || pkg.version !== FINAL.version) return; // a later version has its own records
    const changed = git('diff', '--name-only', COMMIT, 'HEAD', '--', 'bin', 'src', 'template_project', 'manifests', 'native', 'prebuilds').stdout.toString().split('\n').filter(Boolean); expect(changed, 'shipped files changed after the last run: run the journeys again').toEqual([]);
  });
});

describe('project memory on that package', () => {
  it('V5-17:254 storage, write, read and retrieval run from the package of the integrated commit', () => {
    holds(REC.memory, paths, {
      'the written rule is not read': (r) => { r.scenarios.learn.recall.out = NONE; }, 'not in the task route': (r) => { r.scenarios.learn.route = 'skills: none'; }, 'a module of another tree': (r) => { r.scenarios.learn.callers.files[1].package = 'sha512-x'; },
      'a forgotten rule answers': (r) => { r.scenarios.ownership.after.recall.hits.push({ id: r.scenarios.ownership.records[0].id }); }, 'another ukit ran': (r) => { r.scenarios.learn.callers.resolves = 'elsewhere/ukit'; } });
  });
  it('V5-17:277 a moved project keeps its memory and a copy or clone gets none, on the package of the integrated commit', () => {
    holds(REC.memory, identity, {
      'the move loses the rule': (r) => { r.scenarios.identity.moved.recall.out = NONE; }, 'the copy sees the rule': (r) => { r.scenarios.identity.copyBeside.recall.out = r.scenarios.identity.original.out; }, 'the clone sees the rule': (r) => { r.scenarios.identity.cloneAfter.out = r.scenarios.identity.original.out; }, 'the rule of the copy reaches the project': (r) => { r.scenarios.identity.route.copyRuleSeen = true; } });
  });
  it('V5-17:300 the newest direction of the owner replaces the record, and a changed source is marked, on the package of the integrated commit', () => {
    holds(REC.memory, precedence, {
      'the retired text answers': (r) => { r.scenarios.precedence.candidate.corrected.recall.out += 'cluster-blue'; }, 'the correction is missed in search': (r) => { r.scenarios.precedence.candidate.corrected.search.out = 'cluster-green'; }, 'no mark after the source changed': (r) => { r.scenarios.learn.sourceMoved.recall.out = r.scenarios.learn.recall.out; },
      'an expired record answers': (r) => { r.scenarios.precedence.candidate.expired.out = 'x'; }, 'a setting of the owner is lost': (r) => { r.scenarios.precedence.candidate.kept.maxInjectionTokens = 1; } });
  });
  it('proof and recovery that rest on memory hold on the same package', () => {
    holds(REC.memory, taskMemory, { 'a typed claim closes': (r) => { r.scenarios.gate.afterTyped.close.exit = 0; }, 'an old proof stays valid': (r) => { r.scenarios.gate.afterChange.close.exit = 0; }, 'the blocker is lost': (r) => { r.scenarios.recovery.afterNew.blockers = []; }, 'a stop is ignored': (r) => { r.scenarios.recovery.stopped.guard.exit = 0; } });
  });
  it('V5-17:226 the memory tests and real sessions ran again on the integrated commit, with answers, repeated reads, time and memory use compared', () => {
    const m = FINAL.memoryTests; expect([m.commit, m.failed, m.pending]).toEqual([COMMIT, 0, 0]); expect(m.passed).toBe(m.total); expect(m.names).toHaveLength(m.files); expect(m.total).toBeGreaterThan(900);
    holds(ev('memory-live-final'), reuse, {
      'a wrong answer': (r) => { r.scenarios.live.pairs[1].with.result = 'unknown'; }, 'a wrong answer that is not named': (r) => { r.scenarios.live.pairs[0].without.result = 'unknown'; }, 'the record saves no read': (r) => { const p = r.scenarios.live.pairs[2]; p.with.tools = p.without.tools; }, 'another package': (r) => { r.candidate.integrity = 'sha512-x'; } });
    expect(FINAL.live.earlierAttempt).toMatchObject({ valid: false, why: expect.stringContaining('EPERM') });
    holds(TIME.memory, memoryCost, { 'another answer than the published release': (r) => { r.scenarios.perf.sizes['2000'].answer = 'mem_x'; }, 'a slower warm search': (r) => { Object.assign(r.scenarios.perf.sizes['10000'].modes.warm.cpu, { min: 5000, median: 5000, max: 5000 }); }, 'another package': (r) => { r.candidate.integrity = 'sha512-x'; } });
  });
});

describe('telemetry on that package', () => {
  it('V5-19:277 project, task, operation and candidate identifiers are followed on the package of the integrated commit', () => {
    holds(REC.telemetry, identifiers, {
      'the job moves to the session that delivered': (r) => { r.scenarios.trace.foreignDelivery.find((e) => e.kind === 'goal.job').session = 's-other'; }, 'two dispatches share an id': (r) => { r.scenarios.trace.final.events.filter((e) => e.kind === 'dispatch')[1].data.toolUseId = 'tu-1'; }, 'a job is invented': (r) => { r.scenarios.trace.unknownJob.push({}); },
      'the wrong job failed': (r) => { r.scenarios.trace.final.jobs.out = r.scenarios.trace.final.jobs.out.replace('bg-a failed', 'bg-a completed'); }, 'another version is installed': (r) => { r.scenarios.trace.installRecord = '5.2.83'; } });
  });
  it('V5-19:254 events, support path and task state agree with the published release on the package of the integrated commit', () => {
    holds(REC.telemetry, compatible, {
      'an event kind is lost': (r) => { r.scenarios.compat.sides.candidate.eventKinds.pop(); }, 'the support bundle fails': (r) => { r.scenarios.compat.sameStore.candidate.exit = 1; }, 'the bundle has another format': (r) => { r.scenarios.compat.sameStore.candidate.schema = 'x/2'; }, 'a stop is not seen': (r) => { r.scenarios.compat.stopResume.seen.candidate[2][0] = 'milestone'; } });
  });
  it('V5-19:429 the overhead of recording was measured on the final installed package, against recording off and the published release', () => {
    holds(TIME.telemetry, overhead, { 'another package': (r) => { r.candidate.commit = 'f'.repeat(40); }, 'a median that is not of the samples': (r) => { r.scenarios.overhead.sides.on.median = 1; }, 'recording costs clearly more': (r) => { const x = r.scenarios.overhead.sides.on; x.ms = x.ms.map((v) => v + 100); x.min += 100; x.median += 100; x.max += 100; } });
  });
});

describe('update and registry on that package', () => {
  it('V5-11:449 V5-11:429 the update and registry journeys, functional parts and times, ran again on the package of the integrated commit', () => {
    holds(REC.update, updates, {
      'an owner file changed': (r) => { r.scenarios.v4.after.owner.files['docs/PROJECT.md'] = 'x'; }, 'a retired file stays': (r) => { r.scenarios.v4.after.retired[0].onDisk = true; }, 'the second update writes': (r) => { r.scenarios.latest.second.contentChanged.push('a'); }, 'an interrupted update leaves its journal': (r) => { r.scenarios.interrupted.points.apply.after.journal = 'in-progress'; }, 'a failed update moves the version': (r) => { r.scenarios.failed.after.globalVersion = FINAL.version; } });
    holds(REC.registry, registry, {
      'the candidate is called published': (r) => { r.scenarios.state.candidate.code = null; }, 'the native answer differs': (r) => { r.scenarios.native.answers_off = []; }, 'a damaged program is not named': (r) => { r.scenarios.candidate.damaged.doctor.exit = 0; }, 'a compiler was reachable': (r) => { r.scenarios.fresh.compilers.cc = true; } });
    holds(TIME.update, updateTime, { 'a run that landed elsewhere': (r) => { r.scenarios.timing.runs.candidate[0].landed = PREV; }, 'a sample less': (r) => { r.scenarios.timing.runs.baseline.pop(); } });
    holds(TIME.registry, registryCost, { 'another answer': (r) => { r.scenarios.cost.reconcile.answers.candidate = 'x'; }, 'another verdict': (r) => { r.scenarios.cost.closeCheck.answers.candidate = '[UKit] mission close-check: closable'; }, 'the saved question is gone': (r) => { r.scenarios.cost.reconcile.candidate.max = 5000; } });
  });
});
