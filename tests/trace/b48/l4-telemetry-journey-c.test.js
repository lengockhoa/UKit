// How the lifecycle-diagnosis slice was worked: baseline, owners, scope and measured choices. The method record is only the
// statement; each case checks it against the source tree, the captured runs and a live drive. Cases: 31.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAP, CHANGE, METHOD, R2, REPO, S, change, drive, row, section, src } from './l4-telemetry-drive.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const L = R2.scenarios; const runs = [['first', S], ['after the changes', L]];
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' });
const at = (o, k) => k.split('.').reduce((x, y) => x?.[y], o);
const ans = (s, v, re) => s.diagnosis.sides[v].answers.find((a) => re.test(a.command));
const digest = (s, v) => ans(s, v, /telemetry digest/).out;
const FACTS = [/bg-lost/, /\bj1\b/, /next \(/, /owner STOP/, /session=s-diag/]; const facts = (t) => FACTS.filter((r) => r.test(t)).length;
const jobsNamed = (t) => (t.match(/ job bg-\w+/g) ?? []).length;
const median = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
const WRITES = /writeFileSync|appendFileSync|fs\.writeFile\(|fs\.appendFile\(|appendEvents?Locked|renameSync/;
const { owners } = METHOD; const OWNED = [owners.taskState, owners.plan, owners.jobs, owners.hookRows, owners.supportView];
const mine = CHANGE.changes.filter((c) => c.requirements.some((r) => r.startsWith('V5-19')));
const files = mine.flatMap((c) => c.files);
const pure = (f) => expect(src(f), f).not.toMatch(WRITES);
const inTree = (c, rx) => { for (const [f, l] of Object.entries(c.symbols)) for (const s of l) expect(src(f), `${f} ${s}`).toContain(s); if (rx) expect(c.scope).toMatch(rx); };

describe('baseline and owners', () => {
  it('V5-19:021 the stalled task was reproduced on published versions, its owners exist, and no event field was added to diagnose it', () => {
    for (const [n, s] of runs) { expect(s.diagnosis.task, n).toMatch(/never returned/); expect(facts(digest(s, '5.2.83')), n).toBe(0); expect(ans(s, '5.2.83', /job status/).out).toMatch(/no goal jobs/); const { previous, candidate } = s.compat.sides; expect(candidate.rowKeys, n).toEqual(previous.rowKeys); expect(candidate.eventKinds, n).toEqual(previous.eventKinds); }
    for (const f of OWNED) expect(fs.existsSync(path.join(REPO, f)), f).toBe(true); expect(METHOD.reproduced.eventFieldsAdded).toBe('none');
  });
  it('V5-19:034 the caller that already worked, plan show, was observed on 5.2.83 and answers word for word the same afterwards', () => {
    for (const [n, s] of runs) { const a = ans(s, '5.2.83', /plan show/); expect(a.exit, n).toBe(0); expect(a.out).toMatch(/job j1 test timeout/); expect(ans(s, 'candidate', /plan show/).out, n).toBe(a.out); }
  });
  it('V5-19:035 writes belong to the mission runtime and the hook logger, the readers write nothing, and permission is refused under STOP', () => {
    for (const f of owners.readers) pure(f); for (const f of [owners.taskState, owners.hookRows, owners.supportView]) expect(src(f), f).toMatch(/writeFileSync|appendFileSync|writeFile|renameSync|appendFile/); expect(owners.controller).toMatch(/mission runtime/); expect(d.telemetryEvents[0]).toBe(d.telemetryEvents[1]); expect(d.stopped.guard.exit).toBe(1); expect(d.stopped.dispatch.exit).toBe(1);
  });
  it('V5-19:042 each owner file is found in the installed project or package with the bytes of the source', () => {
    for (const c of [CAP, R2]) { const l = c.scenarios.trace.ownership; expect(l.length).toBeGreaterThan(2); for (const o of l) { expect(o.package, o.file).toBe(o.source); if (o.file.startsWith('template_project')) expect(o.installed, o.file).toBe(o.source); } expect(l.map((o) => o.file)).toEqual(expect.arrayContaining([owners.jobs, owners.hookRows, owners.readers[1]])); }
    for (const f of [owners.taskState, owners.plan, owners.jobs, owners.hookRows]) expect(fs.readFileSync(path.join(d.p, f.replace('template_project/', '')), 'utf8'), f).toBe(src(f));
  });
  it('V5-19:046 the failure named first is concrete: two commands of 5.2.83 say nothing about work that is stalled', () => {
    expect(METHOD.reproduced.beforeAnyChange).toMatch(/no section about the task/); const s = S.diagnosis; expect(s.sides['5.2.83'].seed.length).toBeGreaterThan(1); expect(digest(S, '5.2.83')).not.toMatch(/task state|bg-lost|j1/); expect(ans(S, '5.2.83', /job status/).out.trim()).toBe('[UKit] mission: no goal jobs.'); expect(ans(S, '5.2.83', /plan show/).out).toMatch(/bg-lost/);
  });
  it('V5-19:243 the digest and the canonical journal agree on every job and on the position of the task', () => {
    const own = Object.fromEntries(d.events(/^goal\.job\.end$/).map((e) => [e.data.taskId, e.data.status])); expect(Object.keys(own).length).toBeGreaterThan(2); for (const [id, st] of Object.entries(own)) expect(d.stopped.digest, id).toMatch(new RegExp(`background job ${id} ${st}`)); const j = d.stopped.json; expect(j.next).toEqual(d.stopped.next); expect(j.stopped).toBe(true); expect(j.jobs).toHaveLength(new Set(d.events(/^goal\.job$/).map((e) => e.data.taskId)).size);
  });
  it('V5-19:247 the baseline holds the time of each command in three rounds and which facts that version could show', () => {
    for (const v of ['4.0.1', '5.2.83']) { const x = S.diagnosis.sides[v]; expect(x.ms).toHaveLength(3); for (const r of x.ms) { expect(r).toHaveLength(S.diagnosis.asks.length); for (const t of r) expect(t).toBeGreaterThan(20); } expect(x.answers.map((a) => /\bj1\b|bg-lost/.test(a.out))).toEqual([false, false, true, false, false, false]); }
  });
});

describe('scope and reassessment', () => {
  it('V5-19:051 the digest gained a second source of jobs, was reassessed, and reuses the existing goal reader', () => {
    const r = METHOD.reassessed[0]; expect(r.result).toMatch(/no second fold/); expect(at(S, r.capture)).toBeTruthy(); const t = src(owners.readers[0]); expect(t).toMatch(/predecessorGoals/); expect(t).not.toMatch(/function fold\w*/); expect(src(owners.jobs)).toMatch(/export function predecessorGoals|export async function predecessorGoals/); expect(d.stopped.digest).toMatch(/background job/);
  });
  it('V5-19:052 the ownership change is one reader and its three callers, all named in the change record and present in the source', () => {
    const c = change('task-state-in-digest'); expect(c.requirements).toContain('V5-19:243'); expect(c.files).toContain(owners.readers[0]); expect(c.files.length).toBeLessThan(7); inTree(c, /unchanged|as before/i);
    const users = ['src/cli/commands/telemetry.js', owners.readers[1]].filter((f) => /taskState\.js/.test(src(f))); expect(users.length).toBeGreaterThan(0); pure(owners.readers[0]);
  });
  it('V5-19:054 another session finds the task, its children, open job, next step and evidence state in one restore', () => {
    for (const [n, s] of runs) { const t = s.stop.restore.out; for (const re of [/objective P-1/, /OWNER STOP \/ BLOCKERS/, /PLAN r1/, /open job job-1/, /CHILDREN \(\d\)/, /AC-1 unverified/, /next \(stopped\)/]) expect(t, n).toMatch(re); } const back = d.mis('s-third', 'restore').out; expect(back).toMatch(/PLAN r1: fix the acme totals/); expect(back).toMatch(/fix the totals bug in a\.js/);
  });
  it('V5-19:112 status was found to disagree with close-check on stale proof, and was changed to ask it instead of judging itself', () => {
    const r = METHOD.reassessed[1]; expect(r.result).toMatch(/no rule of its own/); expect(S.replay.stale.close.exit).toBe(1); expect(S.replay.stale.status.out).toMatch(/complete: yes/); expect(L.replay.stale.close.exit).toBe(1); expect(L.replay.stale.status.out).toMatch(/complete: no/); expect(d.proof.stale.status).toMatch(/complete: no/); expect(src('src/cli/commands/mission.js')).toMatch(/same judgement as close-check/);
  });
  it('V5-19:173 the collector turned out to have a second caller, and both save the read position only after the flush', () => {
    expect(METHOD.reassessed[3].grew).toMatch(/self-improvement/); for (const f of METHOD.changes.find((c) => c.id === 'undelivered-rows-read-again').files.slice(1)) expect(src(f), f).toMatch(/flush: (store|\(\) => recorder\.flush)/); expect(src('src/core/observability/adapters/ingest.js')).toMatch(/undelivered/); for (const [n, s] of runs) { expect(s.sink.recovered.after, n).toBeGreaterThan(s.sink.recovered.before); expect(s.sink.collect[1], n).toEqual(s.sink.collect[0]); }
  });
  it('V5-19:234 a goal id became visible in support output, so the redaction owner was reassessed and the id leaves only as a reference', () => {
    expect(METHOD.reassessed[2].result).toMatch(/opaque reference/); for (const [n, s] of runs) expect(s.compat.sameStore.candidate.records, n).toBeGreaterThan(s.compat.sameStore.previous.records); expect(d.bundle.some((r) => r.payload?.ref)).toBe(true); expect(d.bundleText).not.toContain(d.goalId); expect(src(owners.supportView)).toMatch(/goalAsRef/);
  });
  it('V5-19:235 every shipped file this slice changed is named for a requirement of it, and none only for tests or the record', () => {
    expect(mine.length).toBeGreaterThan(3); for (const c of mine) { inTree(c, /unchanged|as before|prints what it printed before/i); for (const r of c.requirements) expect(row(r), r).toBeTruthy(); for (const f of c.files) expect(f).toMatch(/^(src|template_project)\//); }
    if (git('cat-file', '-e', `${CHANGE.baseCommit}^{commit}`).status === 0) { const diff = git('diff', '--name-only', `${CHANGE.baseCommit}..${CHANGE.headCommit}`, '--', 'src/core/observability', 'src/learning', 'template_project/.claude/ukit/runtime/hook-telemetry.mjs', 'src/cli/commands/telemetry.js').stdout.trim().split('\n').filter(Boolean); expect(diff.length).toBeGreaterThan(3); expect(diff.filter((f) => !files.includes(f) && !CHANGE.changes.some((c) => c.files.includes(f)))).toEqual([]); }
  });
});

describe('who owns the state', () => {
  it('V5-19:068 only the mission runtime writes job and dispatch events; hooks and commands hand their evidence to it', () => {
    for (const f of [...owners.readers, 'src/cli/commands/telemetry.js']) expect(src(f), f).not.toMatch(/appendEvents/); const own = d.events(/^goal\.job\.end$/).find((e) => e.data.taskId === 'bg-b'); expect(own.sessionKey).toBe('s-own'); expect(own.data.goalId).toBe(d.goalId); expect(d.reconnect).toMatch(/bg-b \(started by session s-own\) completed/);
  });
  it('V5-19:160 the support projector is the one place that writes the bundle and applies the redaction, other parts only read', () => {
    expect(src(owners.supportView)).toMatch(/goalAsRef/); for (const f of owners.readers) { pure(f); expect(src(f)).not.toMatch(/UKit Support/); } for (const [n, s] of runs) { expect(s.privacy.scanned.mission.hits.person, n).toBeGreaterThan(0); expect(s.privacy.scanned.bundle.hits.person, n).toBe(0); }
  });
});

describe('choices made on a measurement', () => {
  it('V5-19:094 job status was chosen over a new command because on the same task it names the stalled job where 5.2.83 names none', () => {
    const c = METHOD.changes.find((x) => x.id === 'jobs-of-other-sessions'); expect(c.primitive).toMatch(/predecessorGoals/); for (const [n, s] of runs) { const a = ans(s, '5.2.83', /job status/); const b = ans(s, 'candidate', /job status/); expect([jobsNamed(a.out), jobsNamed(b.out)], n).toEqual([0, 1]); expect(a.command).toBe(b.command); expect(s.diagnosis.sides.candidate.seed.map((x) => x.command.replace(/<W>\S*/, ''))).toEqual(s.diagnosis.sides['5.2.83'].seed.map((x) => x.command.replace(/<W>\S*/, ''))); }
  });
  it('V5-19:155 the opaque reference was chosen on the number of records that survive redaction from one and the same store', () => {
    for (const [n, s] of runs) { const { previous: a, candidate: b } = s.compat.sameStore; expect(b.records, n).toBeGreaterThan(a.records); expect(b.recordKeys, n).toEqual(a.recordKeys); expect(b.validates, n).toBe(a.validates); expect(Object.values(s.privacy.scanned.bundle.hits), n).toEqual([0, 0, 0, 0]); } expect(METHOD.changes.find((x) => x.id === 'goal-as-opaque-reference').capture).toBe('compat.sameStore');
  });
  it('V5-19:216 the task section was chosen on the facts it adds, five against none, with its extra time reported', () => {
    const i = S.diagnosis.asks.findIndex((a) => /telemetry digest/.test(a)); const m = (s, v) => median(s.diagnosis.sides[v].ms.map((r) => r[i])); for (const [n, s] of runs) expect([facts(digest(s, '5.2.83')), facts(digest(s, 'candidate'))], n).toEqual([0, 5]); expect(m(S, 'candidate') - m(S, '5.2.83')).toBeGreaterThan(0); expect(m(S, 'candidate') - m(S, '5.2.83')).toBeLessThan(500); expect(METHOD.diagnosisResult.cost).toMatch(/longer than on 5\.2\.83/);
  });
  it('V5-19:071 no cache, option or abstraction was added for correlation: its cost is inside the spread of 5.2.83', () => {
    expect(METHOD.noExtraMachinery.decision).toMatch(/no cache, option or abstraction/); for (const [n, s] of runs) { const { on, previous } = s.overhead.sides; expect(on.min, n).toBeLessThan(previous.max); expect(previous.min, n).toBeLessThan(on.max); expect(Math.abs(on.logBytes - previous.logBytes), n).toBeLessThan(200); }
    expect(src(owners.readers[1])).not.toMatch(/new Map\(\)\s*;?\s*\/\/ cache|UKIT_\w*TIMELINE/); expect(src(owners.readers[0])).not.toMatch(/process\.env/);
  });
  it('V5-19:132 the missing-data answer is recomputed from the store on each call: it changes with the data and keeps no copy', () => {
    for (const [n, s] of runs) expect([s.noData.without.json.verdict, s.noData.with.json.verdict], n).toEqual(['no_data', 'categorized']); expect(METHOD.noExtraMachinery.why).toMatch(/no longer true/); expect(src('src/core/observability/analytics/usageReadiness.js')).not.toMatch(WRITES); expect(METHOD.noExtraMachinery.captures.every((c) => at(S, c))).toBe(true);
  });
  it('V5-19:260 the ownership change is timed on equal stop and resume cycles, and no gain is claimed because the ranges overlap', () => {
    for (const [n, s] of runs) { const { range: r, median: m } = s.compat.stopResume; expect(r.candidate[0], n).toBeLessThan(r.previous[1]); expect(r.previous[0], n).toBeLessThan(r.candidate[1]); expect(m.candidate).toBeGreaterThan(0); } expect(METHOD.diagnosisResult.cost).toMatch(/no time gain is claimed/);
  });
});

describe('the final package and what it hands on', () => {
  it('V5-19:221 the expected effect was written as unknown in advance, and package and overhead were then observed', () => {
    const e = JSON.parse(src(METHOD.expectations.file)); expect(e.overhead.claim).toMatch(/^none in advance/); for (const c of [CAP, R2]) { expect(c.candidate.files).toBeGreaterThan(900); expect(c.candidate.integrity).toMatch(/^sha512-/); expect(Object.keys(c.scenarios.overhead.sides)).toEqual(['on', 'off', 'previous']); expect(c.scenarios.overhead.workload).toMatch(/interleaved, same host/); }
  });
  it('V5-19:227 package evidence rests on what the installed package did: its own digest, its own version, its own runtime files', () => {
    expect(L.trace.installRecord).toBe(R2.candidate.installedVersion); expect(section(L.stop.support.digest.out)).toMatch(/owner STOP: in effect/); expect(L.stop.support.digest.mode).toBe('live-cli'); for (const o of L.trace.ownership) expect(o.source, o.file).toBe(o.package);
  });
  it('V5-19:229 a review and a run made for another candidate are refused until they are made again', () => {
    for (const [n, s] of runs) { expect(s.review.afterChange.close, n).toMatchObject({ exit: 1, out: expect.stringContaining('candidate-changed') }); expect(s.review.afterChange.again.exit, n).toBe(1); } expect(d.proof.stale.close.exit).toBe(1); expect(d.proof.fresh.close.exit).toBe(0);
  });
  it('V5-19:230 the open part names its prerequisite and its next caller, and that caller refuses the slice while rows are open', () => {
    const f = METHOD.followUp; expect(f.prerequisite).toMatch(/published version, and a CI run per platform/); const auth = path.join(d.base, 'auth.json'); const candidate = R2.candidate.commit; fs.writeFileSync(auth, JSON.stringify({ authority: 'project-owner', recordedAt: '2026-12-22T00:00:00Z', statement: 'x', version: '9.9.9', candidate, slices: ['V5-19'] }));
    const led = path.join(d.base, 'led'); fs.cpSync(path.join(REPO, 'docs/release/v5-trace'), led, { recursive: true }); const lf = path.join(led, 'V5-19.json'); const j = JSON.parse(fs.readFileSync(lf, 'utf8')); j.requirements.at(-1).status = 'partial'; fs.writeFileSync(lf, JSON.stringify(j));
    const run = (...a) => spawnSync(process.execPath, [path.join(REPO, f.nextCaller), '--version', '9.9.9', '--candidate', candidate, '--ledger', led, ...a], { encoding: 'utf8' }); expect(run().status).toBe(0); const no = run('--final', 'V5-19', '--authorization', auth); expect(no.status).not.toBe(0); expect(no.stderr + no.stdout).toMatch(/V5-19 cannot be final: \d+ open row/);
  });
  it('V5-19:231 from the command on PATH to the file that owns the state: prefix, package file, installed runtime, journal', () => {
    expect(L.trace.resolves).toBe('<W>/cand/prefix/bin/ukit'); const g = L.trace.ownership.find((o) => o.file === owners.jobs); expect(g.installed).toBe(g.source); expect(src('src/cli/commands/telemetry.js')).toMatch(/taskState\.js/); expect(src(owners.readers[0])).toMatch(/goal/); expect(L.trace.final.events.some((e) => e.kind === 'goal.job.end')).toBe(true);
  });
  it('V5-19:233 a STOP between the plan step and its dispatch, and a store that turns unwritable, change what happens next', () => {
    for (const [n, s] of runs) { expect(s.stop.before.nextStep.kind, n).toBe('await-job'); expect(s.stop.newDispatch.exit, n).toBe(1); expect(s.sink.unwritable.read.exits, n).toEqual([0, 0]); expect(s.sink.unwritable.view.nextStep.kind, n).toBe('recover-job'); expect(s.sink.recovered.after, n).toBeGreaterThan(s.sink.recovered.before); }
  });
  it('V5-19:239 a store, settings and a generated copy of 5.2.83 are read by the candidate with the same keys', () => {
    for (const [n, s] of runs) { const { previous: a, candidate: b } = s.compat.sameStore; expect(b.exit, n).toBe(0); expect(b.schema, n).toBe(a.schema); expect(b.manifestKeys, n).toEqual(a.manifestKeys); expect(b.recordKeys, n).toEqual(a.recordKeys); expect(s.compat.sides.candidate.usageKeys, n).toEqual(expect.arrayContaining(s.compat.sides.previous.usageKeys)); }
  });
  it('V5-19:259 a live observation and a replay of one state are both labelled, and agree', () => {
    expect(S.live.turns.every((t) => t.mode === 'live-host')).toBe(true); expect(S.live.guard.out).toBe(S.stop.guard.out); expect(CAP.modes.replay).toMatch(/piped to the installed hook commands/); expect(S.live.firstLook.jobs.out).toMatch(/job \w+ failed pid=none liveness=ended/); expect(d.afterNotices.own).toMatch(/job bg-a failed pid=none liveness=ended/);
  });
  it('V5-19:278 V5-19:430 the readers of the task record were run on the rebuilt package before the result was accepted, each with the same task', () => {
    const t = L.trace.final; expect(t.support.timeline.exit).toBe(0); expect(t.support.digest.exit).toBe(0); expect(t.support.status.exit).toBe(0); expect(t.support.digest.out).toMatch(/bg-a failed[\s\S]*bg-b completed/); const goal = t.events.find((e) => e.kind === 'goal.activate').data.goalId; expect(t.support.timeline.out).toContain(goal); expect(Date.parse(R2.finishedAt)).toBeGreaterThan(Date.parse(CAP.finishedAt)); expect(METHOD.changes.every((c) => at(L, c.capture))).toBe(true);
  });
});
