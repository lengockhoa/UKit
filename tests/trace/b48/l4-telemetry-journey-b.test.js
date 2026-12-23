// Privacy, overhead, STOP and the diagnostic journey: each case asserts its own ledger sentence on the committed installed
// captures (first run and the rerun after the corrective changes) and on a live drive of this tree. Cases: 39.
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAP, EXP, METHOD, R2, REPO, S, drive, row, section } from './l4-telemetry-drive.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const L = R2.scenarios; const runs = [['first', S], ['after the changes', L]];
const ended = (l, id) => l.filter((e) => e.kind === 'goal.job.end' && e.data.taskId === id).map((e) => e.data.status);
const ans = (s, v, re) => s.diagnosis.sides[v].answers.find((a) => re.test(a.command));
const FACTS = [/bg-lost/, /\bj1\b/, /next \(/, /owner STOP/, /session=s-diag/];
const facts = (t) => FACTS.filter((r) => r.test(t)).length;
const median = (l) => [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
const pathOf = (o, k) => k.split('.').reduce((x, y) => x?.[y], o);

describe('diagnostics that show no secret and no user content', () => {
  it('V5-19:343 none of the planted values is in the normal log, the rotated segment or the support bundle', () => {
    for (const [n, s] of runs) { for (const k of ['logs', 'segments', 'bundle', 'commands']) { const x = s.privacy.scanned[k]; expect(x.bytes, `${n} ${k}`).toBeGreaterThan(1000); expect(Object.values(x.hits), `${n} ${k}`).toEqual([EXP.privacy.plantedValuesFound, 0, 0, 0]); } expect(s.privacy.sealed[0].rows).toBeGreaterThan(1000); expect(Object.values(s.privacy.sealed[0].hits)).toEqual([0, 0, 0, 0]); expect(s.privacy.redactionMarks).toBeGreaterThan(0); }
  });
  it('V5-19:356 the bundle keeps the schema, manifest and record keys of 5.2.83 on the same store', () => {
    for (const [n, s] of runs) { const { previous: a, candidate: b } = s.compat.sameStore; expect(b.schema, n).toBe(a.schema); expect(b.recordKeys, n).toEqual(a.recordKeys); expect(b.manifestKeys, n).toEqual(a.manifestKeys); expect(a.files.filter((f) => !b.files.includes(f)).filter((f) => !/digest-/.test(f)), n).toEqual([]); expect([a.exit, b.exit]).toEqual([0, 0]); }
  });
  it('V5-19:358 after the corrective change the privacy scan ran again on the new package, and that run is the one accepted', () => {
    expect(R2.candidate.commit).not.toBe(CAP.candidate.commit); expect(R2.candidate.integrity).not.toBe(CAP.candidate.integrity); expect(Date.parse(R2.startedAt)).toBeGreaterThan(Date.parse(CAP.finishedAt)); expect(L.privacy.sealed[0].name).not.toBe(S.privacy.sealed[0].name); expect(Object.values(L.privacy.scanned.bundle.hits)).toEqual([0, 0, 0, 0]);
  });
  it('V5-19:359 the scan read files written by the installed hooks and the installed command, whose sources equal the package', () => {
    expect(L.trace.resolves).toBe('<W>/cand/prefix/bin/ukit'); expect(L.trace.installRecord).toBe(R2.candidate.version); for (const o of L.trace.ownership) { expect(o.package, o.file).toBe(o.source); if (o.installed) expect(o.installed, o.file).toBe(o.source); } expect(L.privacy.segmentsAfter.some((f) => f.endsWith('.zst'))).toBe(true); expect(L.privacy.scanned.bundle.files).toBeGreaterThan(5);
  });
  it('V5-19:360 the failed step stays findable in the redacted bundle, and the bundle carries an opaque reference instead of the goal', () => {
    for (const [n, s] of runs) expect(s.privacy.useful.failedRow, n).toEqual({ dispatchNamed: true, failed: true }); expect(d.bundle.length).toBeGreaterThan(0); expect(d.bundle.some((r) => r.payload?.ref)).toBe(true); expect(d.goalId).toMatch(/^G-/); expect(d.bundleText).not.toContain(d.goalId); expect(d.bundleText).not.toContain('fix the totals bug');
  });
});

describe('what recording costs', () => {
  it('V5-19:367 time and bytes are measured with recording on, off and on 5.2.83, ten interleaved deliveries each', () => {
    for (const [n, s] of runs) { const { on, off, previous } = s.overhead.sides; for (const x of [on, off, previous]) { expect(x.ms, n).toHaveLength(10); expect(x.median).toBeGreaterThanOrEqual(x.min); expect(x.median).toBeLessThanOrEqual(x.max); expect(x.median).toBe(median(x.ms)); } expect(off.storeBytes).toBeLessThan(on.storeBytes / 10); expect(previous.version).toBe('5.2.83'); expect(s.overhead.load[0]).toBeGreaterThan(0); }
  });
  it('V5-19:379 the hook answers of a failing or stalled sink are those of the control, and the hook time stays in the spread of 5.2.83', () => {
    for (const [n, s] of runs) { for (const x of [s.sink.unwritable.read, s.sink.stalled.read, s.sink.recovered.read]) { expect(x.exits, n).toEqual(s.sink.control.exits); expect(x.decisions, n).toEqual(s.sink.control.decisions); expect(x.out, n).toEqual(s.sink.control.out); } const { on, previous } = s.overhead.sides; expect(on.min, n).toBeLessThan(previous.max); expect(on.median, n).toBeLessThan(previous.max * 1.5); }
  });
});

describe('stopped, blocked and ready are told apart', () => {
  it('V5-19:382 the owner stops while a real process runs: the task is stopped and the process is reported as still alive', () => {
    for (const [n, s] of runs) { expect(s.stop.before.nextStep.kind, n).toBe('await-job'); expect(s.stop.stopped.nextStep.kind, n).toBe(EXP.stop.nextStep); expect(s.stop.jobAliveAfterStop).toBe(true); expect(s.stop.reconnect.jobs.out, n).toMatch(/job job-1 running .*liveness=alive STILL ALIVE after owner STOP/); }
    expect(d.stopped.json).toMatchObject({ stopped: true, next: { kind: 'stopped' } }); expect(d.stopped.json.jobs.find((j) => /job-1/.test(j.id ?? j.taskId)).status).toBe('running');
  });
  it('V5-19:383 the late result is delivered again after a reconnect and is recorded once, without lifting the STOP', () => {
    for (const [n, s] of runs) { expect(ended(s.stop.lateEvents, 'bg-late'), n).toEqual(['completed']); expect(ended(s.stop.lateEventsAfterReplay, 'bg-late'), n).toEqual(['completed']); expect(s.stop.reconnect.view, n).toEqual(s.stop.afterLate); expect(s.stop.reconnect.view.nextStep.kind).toBe('stopped'); } expect(d.events(/^goal\.job\.end$/).filter((e) => e.data.taskId === 'bg-late')).toHaveLength(1);
  });
  it('V5-19:384 one digest shows the STOP and the result of every job known by then', () => {
    for (const g of [section(S.stop.support.digest.out), section(L.stop.support.digest.out)]) { expect(g).toMatch(/owner STOP: in effect/); expect(g).toMatch(/background job bg-late completed session=s-stop/); expect(g).toMatch(/background job job-1 running session=s-stop/); }
    expect(d.stopped.digest).toMatch(/owner STOP: in effect/); for (const l of [/bg-a failed/, /bg-b completed/, /bg-late completed/, /job-1 running/]) expect(d.stopped.digest).toMatch(l); expect(d.ready.digest).toMatch(/owner STOP: not in effect/);
  });
  it('V5-19:387 five telemetry commands on a stopped task add no event, and release and dispatch stay refused', () => {
    expect(d.telemetryEvents[1]).toBe(d.telemetryEvents[0]); expect(d.stoppedAfter).toEqual(d.stopped.next); expect([d.stopped.guard.exit, d.stopped.dispatch.exit]).toEqual([1, 1]); for (const [n, s] of runs) { expect(s.stop.afterTelemetry, n).toEqual(s.stop.reconnect.view); expect([s.stop.guard.exit, s.stop.newDispatch.exit], n).toEqual([1, 1]); expect(s.stop.guard.out).toMatch(/owner STOP is in effect/); }
  });
  it('V5-19:388 the STOP replay is labelled as replay and command, the live STOP as a real host session', () => {
    expect(CAP.modes.replay).toMatch(/every scenario except live/); expect(S.stop.guard.mode).toBe('live-cli'); const last = S.live.turns.at(-1); expect(last.mode).toBe('live-host'); expect(last.prompt).toMatch(/^STOP/); expect(last.hostVersion).toBeTruthy(); expect(S.live.guard).toMatchObject({ exit: 1, out: expect.stringContaining('owner STOP') }); expect(JSON.stringify(S.stop)).not.toContain('live-host');
  });
  it('V5-19:389 stop and resume are timed on the same five cycles for 5.2.83 and the candidate, and both reach the same states', () => {
    for (const [n, s] of runs) { const x = s.compat.stopResume; expect(x.workload, n).toMatch(/5 cycles per side/); for (const v of ['previous', 'candidate']) { expect(x.ms[v]).toHaveLength(5); expect(x.median[v]).toBe(median(x.ms[v])); expect(x.range[v]).toEqual([Math.min(...x.ms[v]), Math.max(...x.ms[v])]); } expect(x.seen.candidate).toEqual(x.seen.previous); expect(x.seen.candidate[0]).toEqual(['stopped', 1, 'recover-job']); }
  });
  it('V5-19:390 the record says on which platform, hosts, configuration and modes this holds, and what is not covered', () => {
    expect(CAP.boundaries.platform).toBe('darwin-arm64 only'); expect(CAP.boundaries.hosts).toMatch(/Codex and omp sessions are not part/); expect(CAP.boundaries.configuration).toMatch(/shipped defaults/); expect(Object.keys(CAP.modes)).toEqual(['live-cli', 'replay', 'live-host']); expect(METHOD.limits.open).toContain('other platforms'); expect(CAP.host.os).toMatch(/Darwin .* arm64/); expect(S.stop.guard.out).toMatch(/no commit\/push\/tag\/publish until the owner explicitly resumes/);
  });
  it('V5-19:391 the expected STOP outcome was committed before the commit whose package was observed', () => {
    const a = METHOD.acceptance.find((x) => x.item === 'V5-19:382'); expect(row('V5-19:382').textSha).toBe(a.textSha); expect(pathOf(EXP, a.expectation)).toBe('stopped'); const g = (...x) => spawnSync('git', x, { cwd: REPO, encoding: 'utf8' }); const c = METHOD.expectations.committed;
    if (g('cat-file', '-e', `${c}^{commit}`).status === 0 && g('cat-file', '-e', `${CAP.candidate.commit}^{commit}`).status === 0) { expect(g('merge-base', '--is-ancestor', c, CAP.candidate.commit).status).toBe(0); expect(g('show', '-s', '--format=%ct', c).stdout.trim() * 1000).toBeLessThan(Date.parse(CAP.startedAt)); expect(JSON.parse(g('show', `${c}:${METHOD.expectations.file}`).stdout)).toEqual(EXP); }
  });
  it('V5-19:393 the STOP holds in its own project only, for every session of it, until the owner of that task writes again', () => {
    const other = d.mis('s-elsewhere', 'plan', 'show').out; expect(other).toBeTruthy(); expect(d.proof.accepted.close.exit).toBe(0); expect(d.proof.rerun.exit).toBe(0); expect(S.stop.reconnect.view.ownerStop).toEqual(S.stop.stopped.ownerStop); expect(d.stopped.dispatch.exit).toBe(1); expect(d.resumed.dispatch.exit).toBe(0); expect(d.resumed.next.kind).toBe('await-job');
  });
  it('V5-19:394 the STOP was read by the ukit of the isolated prefix, of the packed version, with the packed mission runtime', () => {
    for (const c of [CAP, R2]) { expect(c.scenarios.trace.resolves).toMatch(/cand\/prefix\/bin\/ukit$/); expect(c.candidate.installedVersion).toBe(c.candidate.version); const o = c.scenarios.trace.ownership.find((x) => /mission\/goal\.mjs$/.test(x.file)); expect(o.installed).toBe(o.source); expect(c.scenarios.stop.support.status.out).toContain(`UKit v${c.candidate.version}`); }
  });
  it('V5-19:395 the observation is tied to the sentence it supports, and what it does not show is listed with its prerequisite', () => {
    for (const id of ['V5-19:382', 'V5-19:383', 'V5-19:387']) { const a = METHOD.acceptance.find((x) => x.item === id); expect(row(id).textSha, id).toBe(a.textSha); expect(pathOf(EXP, a.expectation), id).toBeDefined(); } expect(METHOD.followUp.claim).toMatch(/Linux and Windows/); expect(METHOD.followUp.prerequisite).toMatch(/CI run per platform/); expect(METHOD.limits.open).toHaveLength(3);
  });
  it('V5-19:400 every state in the digest names the operation it was observed on: prompt of the STOP, job id, session, command', () => {
    const p = S.stop.stopped.ownerStop.promptId; expect(section(S.stop.support.digest.out)).toContain(`next (stopped): owner STOP in ${p}`); expect(section(S.stop.support.digest.out)).toMatch(/background job job-1 running session=s-stop · node worker\.js/); expect(d.stopped.next.reason).toMatch(/owner STOP in P-\d+/); expect(d.stopped.digest).toContain(d.stopped.next.reason); expect(d.blocked.digest).toMatch(/creds/);
  });
  it('V5-19:451 nothing starts during the STOP; the next owner prompt restores the step, the running process and the known result', () => {
    for (const [n, s] of runs) { expect(s.stop.newDispatch.exit, n).toBe(1); expect(s.stop.resumed.ownerStop, n).toBe(null); expect(s.stop.resumed.nextStep.kind, n).toBe('await-job'); expect(s.stop.jobAliveAfterResume, n).toBe(true); expect(s.stop.dispatchAfterResume.exit, n).toBe(0); expect(s.stop.resumed.milestones, n).toEqual(s.stop.before.milestones); } expect(d.resumed.alive).toBe(true); const refused = d.events(/^dispatch\.end$/).find((e) => e.data.toolUseId === 'd-2'); expect(refused.data.status).toBe('killed');
  });
});

describe('from a stalled task to its cause and next step', () => {
  it('V5-19:401 one support command names the stalled operation, why it counts as stalled and the action that is safe to take', () => {
    expect(d.late.digest).toMatch(/job z1 test timeout \(deadline-passed\)/); expect(d.late.digest).toMatch(/next \(reconcile-job\): check host task host-78 \(test\) before any retry/); expect(d.late.second.exit).toBe(1); expect(S.waits.stalled.second.exit).toBe(1); expect(S.waits.stalled.second.out).toMatch(/unreconciled-timeout/); expect(d.late.settled.kind).toBe('milestone');
  });
  it('V5-19:403 the host id and session in the digest are those of the canonical journal, and settling that id moves the plan on', () => {
    const j = d.events(/job/).find((e) => JSON.stringify(e.data).includes('host-77')); expect(j).toBeTruthy(); expect(d.late.next.job.hostId).toBe('host-78'); const g = d.events(/^goal\.job$/).find((e) => e.data.taskId === 'bg-a'); expect(d.afterNotices.digest).toContain(`bg-a failed session=${g.sessionKey}`); expect(d.late.settled).toMatchObject({ kind: 'milestone', milestone: 'M1' });
  });
  it('V5-19:406 the same stalled task is asked six ways, three rounds per version, and the first command that names it is recorded', () => {
    for (const [n, s] of runs) { expect(s.diagnosis.asks, n).toHaveLength(6); const first = {}; for (const v of ['4.0.1', '5.2.83', 'candidate']) { const x = s.diagnosis.sides[v]; expect(x.ms, `${n} ${v}`).toHaveLength(3); for (const r of x.ms) expect(r.every((t) => t > 0) && r.length === 6).toBe(true); first[v] = s.diagnosis.asks.findIndex((_, i) => /bg-lost|\bj1\b/.test(x.answers[i].out)); } expect(first, n).toEqual({ '4.0.1': 2, '5.2.83': 2, candidate: 1 }); }
  });
  it('V5-19:407 the installed digest and the installed plan command give one answer, taken from the same record', () => {
    for (const [n, s] of runs) { const g = section(ans(s, 'candidate', /telemetry digest/).out); for (const l of ans(s, 'candidate', /plan show/).out.trim().split('\n')) expect(g, n).toContain(l.replace(/^- /, '')); expect(ans(s, 'candidate', /telemetry digest/).mode).toBe('live-cli'); }
  });
  it('V5-19:408 the older support command, which has only part of the journey, fails the very facts the candidate shows', () => {
    for (const [n, s] of runs) { expect(facts(ans(s, 'candidate', /telemetry digest/).out), n).toBe(FACTS.length); for (const v of ['4.0.1', '5.2.83']) expect(facts(ans(s, v, /telemetry digest/).out), `${n} ${v}`).toBe(0); } expect(d.emptyDigest).toMatch(/no data \(no_mission_recorded\)/);
  });
  it('V5-19:410 a planned job is never reported as finished, a missing record is said to be missing, a typed claim closes nothing', () => {
    expect(d.emptyDigest).not.toMatch(/completed|next \(/); expect(d.started).not.toMatch(/bg-a (completed|failed)/); expect(d.stalled.digest).toMatch(/j1 test timeout/); expect(d.stalled.digest).not.toMatch(/j1 test (success|completed|failure)/); expect(d.proof.afterTyped.close.exit).toBe(1);
  });
  it('V5-19:411 each answer of the diagnosis is a command that ran, the deliveries before it are replay, the live session is apart', () => {
    for (const v of Object.values(S.diagnosis.sides)) for (const a of v.answers) expect(a.mode).toBe('live-cli'); expect(CAP.modes['live-cli']).toMatch(/real processes/); expect(S.live.turns.every((t) => t.mode === 'live-host')).toBe(true); expect(S.live.firstLook.support.digest.out).toMatch(/background job \w+ failed/); expect(JSON.stringify(S.diagnosis)).not.toContain('live-host');
  });
  it('V5-19:412 the digest is timed on one task for each version, and the record claims no time gain where there is none', () => {
    const i = S.diagnosis.asks.findIndex((a) => /telemetry digest/.test(a)); const m = (s, v) => median(s.diagnosis.sides[v].ms.map((r) => r[i])); expect(m(S, 'candidate')).toBeGreaterThan(m(S, '5.2.83')); expect(METHOD.diagnosisResult.cost).toMatch(/takes longer than on 5\.2\.83/); expect(METHOD.diagnosisResult.cost).toMatch(/no time gain is claimed/); expect(new Set(Object.values(S.diagnosis.sides).map((x) => x.seed.length)).size).toBe(1);
  });
  it('V5-19:413 the diagnosis record keeps its platform, hosts, configuration, versions and permission outcome explicit', () => {
    for (const c of [CAP, R2]) { expect(c.boundaries.platform).toBe('darwin-arm64 only'); expect(c.boundaries.hosts).toMatch(/one live Claude Code session/); expect(c.boundaries.configuration).toMatch(/recording off only in overhead\.off/); expect(c.predecessors.map((x) => x.version)).toEqual(['4.0.1', '5.2.83']); expect(c.scenarios.waits.release.guard.exit).toBe(1); } expect(METHOD.limits.live).toMatch(/Codex and omp were not run live/);
  });
  it('V5-19:414 what the diagnosis would show was left open in advance and is filled from the run only', () => {
    expect(EXP.diagnosis.claim).toMatch(/^none in advance/); const a = METHOD.acceptance.find((x) => x.item === 'V5-19:406'); expect([a.expectation, a.textSha]).toEqual(['diagnosis.claim', row('V5-19:406').textSha]); expect(S.diagnosis.question).toMatch(/which operation is stalled/); expect(METHOD.diagnosisResult.gain).toMatch(/plan show/);
  });
  it('V5-19:415 the four commands that worked before still answer as on 5.2.83 about the stalled task', () => {
    const norm = (t) => t.replace(/M-\w+/g, 'M').replace(/v?5\.2\.8\d/g, 'V'); for (const [n, s] of runs) { for (const re of [/mission status/, /plan show/]) expect(norm(ans(s, 'candidate', re).out), n).toBe(norm(ans(s, '5.2.83', re).out)); expect(ans(s, 'candidate', /timeline/).out).toMatch(/hooks=13 failures=0/); const heads = (t) => t.split('# trace digest')[0].split('\n').filter((l) => /^#/.test(l) && !/task state|trace-/.test(l)); expect(heads(ans(s, 'candidate', /digest/).out)).toEqual(heads(ans(s, '5.2.83', /digest/).out)); }
  });
  it('V5-19:416 reading a stalled task changes nothing, and a second start is refused until the first is reconciled', () => {
    expect(d.stoppedAfter).toEqual(d.stopped.next); expect(d.telemetryEvents[0]).toBe(d.telemetryEvents[1]); expect(S.waits.stalled.second.exit).toBe(1); expect(L.waits.stalled.second.exit).toBe(1); expect(d.proof.accepted.detail.status).toBe('verified'); expect(d.stalled.digest).not.toContain('a.test.js');
  });
  it('V5-19:417 each version answered through its own installed package', () => {
    for (const c of [CAP, R2]) for (const [v, want] of [['4.0.1', '4.0.1'], ['5.2.83', '5.2.83'], ['candidate', c.candidate.version]]) expect(ans(c.scenarios, v, /^ukit status$/).out, v).toContain(`UKit v${want}`); expect(CAP.predecessors.every((p) => /^sha512-/.test(p.integrity))).toBe(true); expect(R2.candidate.integrity).toMatch(/^sha512-/);
  });
  it('V5-19:418 the measured journey is linked to its sentence, and the published package and other systems stay open', () => {
    const a = METHOD.acceptance.find((x) => x.item === 'V5-19:406'); expect(a.textSha).toBe(row(a.item).textSha); expect(METHOD.limits.open).toEqual(expect.arrayContaining(['published package parity', 'other platforms'])); expect(METHOD.notMet[0].expectation).toBe('live.usage'); expect(S.live.usage.verdict).toBe('no_data');
  });
  it('V5-19:419 the digest follows its inputs: nothing recorded, ready, waiting on quota, blocked, stalled, stopped', () => {
    const g = [d.emptyDigest, d.ready.digest, d.quota, d.blocked.digest, d.late.digest, d.stopped.digest]; expect(new Set(g).size).toBe(6); [/no data/, /next \(milestone\)/, /waiting quota/, /next \(blocked\)/, /next \(reconcile-job\)/, /next \(stopped\)/].forEach((re, i) => expect(g[i]).toMatch(re));
  });
});

describe('what stays as it was', () => {
  it('V5-19:310 job events, event kinds, hook rows and usage fields equal those of 5.2.83, fields are only added', () => {
    for (const [n, s] of runs) { const { previous: a, candidate: b } = s.compat.sides; expect(b.jobEvents, n).toEqual(a.jobEvents); expect(b.eventKinds, n).toEqual(a.eventKinds); expect(b.rowKeys, n).toEqual(a.rowKeys); expect(b.usageVerdict, n).toBe(a.usageVerdict); for (const k of ['timelineKeys', 'traceKeys', 'usageKeys', 'digestSections']) expect(a[k].filter((x) => !b[k].includes(x)), `${n} ${k}`).toEqual([]); }
  });
});
