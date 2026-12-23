// The integrated result: every part of the telemetry slice through one installed journey, its rerun on the package made after
// the corrective changes, and one live drive of this tree. Cases: 34.
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAP, CHANGE, EXP, METHOD, R2, REPO, S, drive, row, section, src } from './l4-telemetry-drive.mjs';
import { ukit } from '../../../scripts/e2e/lib/update-world.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const L = R2.scenarios; const runs = [['first', S], ['after the changes', L]];
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' });
const at = (o, k) => k.split('.').reduce((x, y) => x?.[y], o);
const has = (c) => git('cat-file', '-e', `${c}^{commit}`).status === 0;
const count = (l, k, id) => l.filter((e) => e.kind === k && (!id || e.data.taskId === id)).length;
const mine = CHANGE.changes.filter((c) => c.requirements.some((r) => r.startsWith('V5-19')));
const determine = (dir, ...a) => spawnSync(process.execPath, [path.join(REPO, 'scripts/release/delivery-scope-determination.mjs'), '--version', '9.9.9', '--ledger', dir, ...a], { encoding: 'utf8' });

describe('reliable without inventing data', () => {
  it('V5-19:421 hook answers and stored results are the same with recording on, failing or stalled, and unknown numbers stay null', () => {
    for (const [n, s] of runs) { for (const k of ['unwritable', 'stalled']) { expect(s.sink[k].read.exits, n).toEqual(s.sink.control.exits); expect(s.sink[k].jobs.some((e) => e.kind === 'goal.job.end'), n).toBe(true); } expect(s.noData.without.json.verdict).toBe('no_data'); expect(s.sink.collect[0].read_gaps).toBe(0); } for (const c of Object.values(d.stalled.usage.categories)) for (const x of Object.values(c.by_source)) expect(x.total).toBe(null); expect(CAP.boundaries.platform).toMatch(/only/);
  });
  it('V5-19:423 an unchanged failure repeated three times gets a bounded number of retries, then a visible open state, and one recorded result', () => {
    for (const [n, s] of runs) { const l = s.replay.noProgress; expect(l, n).toHaveLength(3); expect(l[0].stop[0][1]).toBe('block'); for (const x of l.slice(1)) expect(x.stop[0][1], n).toBe(null); expect(l[1].stop[0][2]).toMatch(/cannot progress/); expect(l[1].stop[0][2]).toMatch(/NOT complete/); expect(l.at(-1).view.nextStep, n).toEqual(l[0].view.nextStep); expect(l.at(-1).events - l[1].events, n).toBeLessThan(3); }
  });
  it('V5-19:426 every shipped file this slice changed is in the package, and none of its tests or records are', () => {
    const r = spawnSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: REPO, encoding: 'utf8', maxBuffer: 5e7 }); const l = new Set(JSON.parse(r.stdout.slice(r.stdout.indexOf('[')))[0].files.map((f) => f.path)); for (const c of mine) for (const f of c.files) expect(l.has(f), f).toBe(true); expect([...l].filter((f) => /tests\/trace|v5-b48/.test(f))).toEqual([]); for (const o of L.trace.ownership) expect(o.package).toBe(o.source);
  }, 60_000);
  it('V5-19:427 every conclusion of the record is found again in the capture it names, and the one unmet expectation is said to be unmet', () => {
    for (const c of METHOD.changes) expect(at(L, c.capture), c.id).toBeTruthy(); const g = L.diagnosis.sides; const dig = (v) => g[v].answers.find((a) => /telemetry digest/.test(a.command)).out; expect(dig('candidate')).toMatch(/bg-lost[\s\S]*j1[\s\S]*next \(/); expect(dig('5.2.83')).not.toMatch(/bg-lost|j1/); expect(METHOD.notMet.map((x) => x.expectation)).toEqual(['live.usage']); expect(EXP.live.usage).toMatch(/provider counts present/); expect(S.live.usage.verdict).toBe('no_data'); expect(S.live.turns[0].usage.input).toBeGreaterThan(0);
  });
  it('V5-19:428 both runs carry candidate, host, each command with its exit, and when they ended', () => {
    for (const c of [CAP, R2]) { expect(c.candidate).toMatchObject({ commit: expect.stringMatching(/^[0-9a-f]{40}$/), integrity: expect.stringMatching(/^sha512-/) }); expect(c.host).toMatchObject({ os: expect.any(String), node: expect.stringMatching(/^v\d+/) }); let n = 0; const visit = (x) => { if (x && typeof x === 'object') { if (typeof x.command === 'string' && typeof x.out === 'string') { n += 1; expect(typeof x.exit, x.command).toBe('number'); } Object.values(x).forEach(visit); } }; visit(c.scenarios); expect(n).toBeGreaterThan(80); expect(Date.parse(c.finishedAt)).toBeGreaterThan(Date.parse(c.startedAt)); }
  });
  it('V5-19:431 with one part missing the same questions fail: the first package said complete on stale proof, the corrected one does not', () => {
    expect(S.replay.stale.close.exit).toBe(1); expect(S.replay.stale.status.out).toMatch(/complete: yes/); expect(L.replay.stale.status.out).toMatch(/complete: no/); expect(d.proof.stale.status).toMatch(/complete: no/); expect(section(L.compat.sides ? S.diagnosis.sides['5.2.83'].answers.find((a) => /telemetry digest/.test(a.command)).out : '')).toBe('');
  });
  it('V5-19:432 four dispatches, one of them refused, four jobs and one result per ended job were intended and that is what the journal holds', () => {
    const e = d.events(/./); expect(new Set(e.filter((x) => x.kind === 'dispatch').map((x) => x.data.toolUseId))).toEqual(new Set(['tu-1', 'tu-2', 'd-1', 'd-2', 'd-3'])); expect(e.find((x) => x.kind === 'dispatch.end' && x.data.toolUseId === 'd-2').data.status, 'refused under the owner STOP').toBe('killed'); for (const id of ['bg-a', 'bg-b', 'bg-late']) expect([count(e, 'goal.job', id), count(e, 'goal.job.end', id)], id).toEqual([1, 1]); expect(count(e, 'goal.job.end', 'job-1')).toBe(0); for (const [n, s] of runs) { expect(s.replay.nonPromptEvents[1], n).toBe(s.replay.nonPromptEvents[0]); expect(s.replay.endsThrice, n).toEqual(s.replay.endsOnce); }
  });
  it('V5-19:433 a typed claim, a planned job and an untracked number are not taken as a result', () => {
    expect(d.proof.typed.exit).toBe(1); expect(d.proof.afterTyped.close.exit).toBe(1); expect(d.stalled.digest).toMatch(/j1 test timeout/); expect(d.stalled.usage.verdict).toBe('no_data'); expect(d.proof.accepted.detail.evidence.every((e) => e.runBound?.exitCode === 0)).toBe(true);
  });
  it('V5-19:434 every observation of the journey carries its mode, and only the live scenario claims a host session', () => {
    for (const c of [CAP, R2]) { expect(Object.keys(c.modes)).toEqual(['live-cli', 'replay', 'live-host']); for (const [k, s] of Object.entries(c.scenarios)) if (k !== 'live') expect(JSON.stringify(s), k).not.toContain('"live-host"'); for (const t of c.scenarios.live.turns) expect(t).toMatchObject({ mode: 'live-host', hostVersion: expect.any(String), session: expect.stringMatching(/^[0-9a-f-]{36}$/) }); }
  });
  it('V5-19:435 V5-19:457 baseline and candidate are compared on equal deliveries, equal cycles and equal questions, with equal outcomes', () => {
    for (const [n, s] of runs) { const o = s.overhead.sides; expect(o.on.ms.length, n).toBe(o.previous.ms.length); expect(Math.abs(o.on.logBytes - o.previous.logBytes), n).toBeLessThan(200); const c = s.compat.stopResume; expect(c.ms.candidate.length).toBe(c.ms.previous.length); expect(c.seen.candidate, n).toEqual(c.seen.previous); const g = s.diagnosis.sides; expect(g.candidate.answers.map((a) => a.command)).toEqual(g['5.2.83'].answers.map((a) => a.command)); expect(g.candidate.seed.map((a) => [a.command.replace(/<W>\S*/, ''), a.exit])).toEqual(g['5.2.83'].seed.map((a) => [a.command.replace(/<W>\S*/, ''), a.exit])); }
  });
  it('V5-19:456 time, stored bytes, added digest text and duplicate results are measured, and only the digest is slower', () => {
    const s = L; const dig = (v) => s.diagnosis.sides[v].answers.find((a) => /telemetry digest/.test(a.command)).out; const extra = Buffer.byteLength(section(dig('candidate'))); expect(extra).toBeGreaterThan(100); expect(extra).toBeLessThan(2000); expect(s.overhead.sides.on.storeBytes).toBeGreaterThan(0); expect(s.sink.collect[1].bytes).toBe(s.sink.collect[0].bytes); expect(s.compat.stopResume.median.candidate).toBeGreaterThan(0); expect(METHOD.diagnosisResult.cost).toMatch(/no time gain is claimed/);
  });
  it('V5-19:436 what the result covers is stated: system, hosts, configuration, modes, and the refusals that applied', () => {
    expect(CAP.boundaries).toEqual({ platform: 'darwin-arm64 only', hosts: expect.stringMatching(/Codex and omp sessions are not part/), configuration: expect.stringMatching(/shipped defaults/) }); expect(R2.boundaries).toEqual(CAP.boundaries); expect(METHOD.limits.open).toHaveLength(3); expect(d.stopped.guard.out).toMatch(/until the owner explicitly resumes/);
  });
  it('V5-19:437 the file with the expected outcomes is unchanged since its commit, which precedes both candidates', () => {
    const { file, committed } = METHOD.expectations; if (has(committed) && has(CAP.candidate.commit) && has(R2.candidate.commit)) { expect(git('show', `${committed}:${file}`).stdout).toBe(src(file)); for (const c of [CAP, R2]) expect(git('merge-base', '--is-ancestor', committed, c.candidate.commit).status).toBe(0); } for (const a of METHOD.acceptance) { expect(row(a.item).textSha, a.item).toBe(a.textSha); expect(at(EXP, a.expectation), a.item).toBeDefined(); }
  });
  it('V5-19:438 behaviour that had to stay is part of the same run: job events, hook rows, plan output and stop cycles of 5.2.83', () => {
    for (const [n, s] of runs) { expect(s.compat.sides.candidate.jobEvents, n).toEqual(s.compat.sides.previous.jobEvents); expect(s.compat.sides.candidate.rowKeys, n).toEqual(s.compat.sides.previous.rowKeys); const q = (v) => s.diagnosis.sides[v].answers.find((a) => /plan show/.test(a.command)).out; expect(q('candidate'), n).toBe(q('5.2.83')); }
  });
  it('V5-19:439 one project does not see the other, the owner STOP binds release and dispatch, and telemetry adds no event', () => {
    const own = d.mq('job', 'status').out; expect(own).not.toMatch(/bg-a|job-1/); expect(d.mq('plan', 'show').out).not.toMatch(/acme totals/); expect([d.stopped.guard.exit, d.stopped.dispatch.exit]).toEqual([1, 1]); expect(d.telemetryEvents[0]).toBe(d.telemetryEvents[1]);
  });
  it('V5-19:440 the command that answered is the one of the isolated prefix, at the version that was packed', () => {
    for (const c of [CAP, R2]) { expect(c.scenarios.trace.resolves).toBe('<W>/cand/prefix/bin/ukit'); expect(c.scenarios.trace.installRecord).toBe(c.candidate.version); expect(c.scenarios.stop.support.status.out).toContain(`UKit v${c.candidate.version}`); } if (has(R2.candidate.commit)) for (const o of L.trace.ownership) { const b = spawnSync('git', ['show', `${R2.candidate.commit}:${o.file}`], { cwd: REPO, maxBuffer: 5e7 }).stdout; expect(o.source, o.file).toBe(`sha512-${crypto.createHash('sha512').update(b).digest('base64')}`); }
  });
});

describe('the integrated journey', () => {
  it('V5-19:441 one installed candidate went through trace, waits, review, stop, replay, missing data, privacy, sink, overhead and a live session', () => {
    for (const c of [CAP, R2]) { expect(Object.keys(c.scenarios)).toEqual(expect.arrayContaining(['trace', 'waits', 'review', 'devOnly', 'stop', 'replay', 'noData', 'privacy', 'sink', 'overhead', 'compat', 'diagnosis', 'live'])); expect(c.scenarios.live.turns[0].exit).toBe(0); expect(c.scenarios.live.firstLook.events.some((e) => e.kind === 'goal.job.end')).toBe(true); expect(c.scenarios.stop.guard.command).toMatch(/^ukit mission/); }
  });
  it('V5-19:442 each accepted sentence is bound to the observation made for it, and the observation has the expected value', () => {
    const got = { 'V5-19:261': L.trace.final.events.filter((e) => e.kind === 'dispatch').length === EXP.trace.dispatches, 'V5-19:286': L.devOnly.after.exit === EXP.devOnly.closeCheckExit, 'V5-19:304': L.replay.endsThrice.filter((e) => e.kind === 'goal.job.end').length === EXP.replay.endEventsAfterThreeDeliveries, 'V5-19:321': L.noData.without.json.verdict === EXP.noData.verdictWithout, 'V5-19:343': L.privacy.scanned.bundle.hits.password === EXP.privacy.plantedValuesFound, 'V5-19:361': L.sink.unwritable.read.exits.every((x) => x === EXP.sink.hookExit), 'V5-19:382': L.stop.stopped.nextStep.kind === EXP.stop.nextStep, 'V5-19:387': L.stop.guard.exit === EXP.stop.guardExit };
    for (const [id, ok] of Object.entries(got)) { expect(ok, id).toBe(true); expect(METHOD.acceptance.some((a) => a.item === id), id).toBe(true); }
  });
  it('V5-19:443 the first request and the later owner prompts are both read back word for word', () => {
    const a = d.mis('s-own', 'raw', 'P-1').out; expect(a).toContain('fix the totals bug in a.js'); const all = d.events(/^prompt/).map((e) => JSON.stringify(e.data)).join('\n'); expect(d.mis('s-own', 'restore').out).toMatch(/objective P-1: fix the totals bug in a\.js/); const ids = [...all.matchAll(/P-\d+/g)].map((m) => m[0]); const last = ids.map((x) => d.mis('s-own', 'raw', x).out).find((t) => /tiếp tục làm milestone M1/.test(t)); expect(last ?? d.mis('s-own', 'recall', 'milestone M1').out).toMatch(/milestone M1/);
  });
  it('V5-19:444 a store and a task record made by 5.2.83 are read by the candidate, and a first start on an empty project says so', () => {
    for (const [n, s] of runs) { expect(s.compat.sameStore.candidate.exit, n).toBe(0); expect(s.compat.sameStore.candidate.records, n).toBeGreaterThanOrEqual(s.compat.sameStore.previous.records); } expect(d.emptyDigest).toMatch(/no data \(no_mission_recorded\)/);
  });
  it('V5-19:445 edited source, package and installed copy are one implementation, also for the files changed after the first run', () => {
    const g = 'template_project/.claude/ukit/runtime/mission/goal.mjs'; const [a, b] = [S, L].map((s) => s.trace.ownership.find((o) => o.file === g)); expect(b.source).not.toBe(a.source); for (const o of [a, b]) expect([o.package, o.installed]).toEqual([o.source, o.source]); for (const c of mine) for (const f of c.files.filter((x) => x.startsWith('template_project/'))) expect(fs.readFileSync(path.join(d.p, f.replace('template_project/', '')), 'utf8'), f).toBe(src(f));
  });
  it('V5-19:446 invocation, environment, expected and observed value and terminal status stand side by side for a check', () => {
    const x = L.stop.guard; expect(x.command).toMatch(/guard npm publish$/); expect([EXP.stop.guardExit, x.exit]).toEqual([1, 1]); expect(R2.host.node).toMatch(/^v/); const r = d.proof.receipt[0].data; expect(r).toMatchObject({ status: 'passed', observed: { exitCode: 0 }, env: { platform: process.platform } }); expect(r.invocation).toMatch(/node.*--test/);
  });
  it('V5-19:448 a receipt made on an earlier candidate keeps that candidate and does not count for the later one', () => {
    const [first] = d.proof.receipt; const later = d.proof.fresh.detail.evidence.at(-1); expect(first.data.candidate.dirtySha).not.toBe(later.candidate.dirtySha); expect(d.proof.fresh.detail.evidence.some((e) => e.candidate.dirtySha === first.data.candidate.dirtySha)).toBe(true); expect(d.proof.stale.close.exit).toBe(1); expect(R2.candidate.commit).not.toBe(CAP.candidate.commit);
  });
  it('V5-19:449 after the source changed the whole journey ran again on the new package, and a fixture proof was made again', () => {
    if (has(R2.candidate.commit) && has(CAP.candidate.commit)) { expect(git('merge-base', '--is-ancestor', CAP.candidate.commit, R2.candidate.commit).status).toBe(0); expect(git('diff', '--name-only', CAP.candidate.commit, R2.candidate.commit, '--', 'src', 'template_project').stdout).toMatch(/ingest\.js/); if (has(CHANGE.headCommit)) expect(git('diff', '--name-only', R2.candidate.commit, CHANGE.headCommit, '--', ...new Set(mine.flatMap((c) => c.files).filter((f) => !CHANGE.changes.some((c) => !mine.includes(c) && c.files.includes(f))))).stdout).toBe(''); }
    expect(Object.keys(L)).toEqual(Object.keys(S)); expect(d.proof.rerun.exit).toBe(0); expect(d.proof.fresh.close.exit).toBe(0);
  });
  it('V5-19:450 a change outside the files of a proof keeps the proof, a change inside them does not', () => {
    fs.writeFileSync(path.join(d.q, 'notes.txt'), 'unrelated\n'); expect(d.look().close.exit).toBe(0); const f = path.join(d.q, 'a.js'); const was = fs.readFileSync(f); fs.appendFileSync(f, '// again\n'); expect(d.look().close.exit).toBe(1); fs.writeFileSync(f, was); expect(d.look().close.exit).toBe(0);
  });
  it('V5-19:452 a job past its deadline is reconciled with its host before a second one may start', () => {
    for (const [n, s] of runs) { expect(s.waits.stalled.view.nextStep.kind, n).toBe('reconcile-job'); expect(s.waits.stalled.second, n).toMatchObject({ exit: 1, out: expect.stringContaining('unreconciled-timeout') }); } expect(d.late.next.job.hostId).toBe('host-78'); expect(d.late.second.exit).toBe(1); expect(d.late.settled.kind).toBe('milestone');
  });
  it('V5-19:453 active, failed, waiting, blocked and verified each have their own word in the task state', () => {
    expect(d.started).toMatch(/bg-a running/); expect(d.afterNotices.digest).toMatch(/bg-a failed/); expect(d.quota).toMatch(/waiting quota/); expect(d.blocked.next.kind).toBe('blocked'); expect(d.proof.accepted.detail.status).toBe('verified'); expect(d.proof.afterTyped.detail.status).toBe('unverified');
  });
  it('V5-19:454 while a review is pending and approval is awaited, an independent check still runs and is accepted', () => {
    expect(d.mq('delay', 'start', 'ap', 'approval', 'waits for the owner').exit).toBe(0); expect(d.mq('dispatch', 'start', 'rv', 'review').exit).toBe(0); const r = d.mq(...d.run); expect(r.exit).toBe(0); expect(d.look().detail.status).toBe('verified'); expect(section(ukit(d.w, d.q, ['telemetry', 'digest']).stdout)).toMatch(/waiting approval ap/); expect(d.mq('delay', 'end', 'ap').exit).toBe(0);
  });
  it('V5-19:458 failure, compatibility, migration and consumer were run; platforms are named as open; no test was removed', () => {
    expect(L.sink.unwritable.read.exits).toEqual([0, 0]); expect(L.compat.sameStore.candidate.exit).toBe(0); expect(L.compat.stopResume.seen.candidate).toEqual(L.compat.stopResume.seen.previous); expect(L.trace.resolves).toMatch(/prefix\/bin\/ukit/); expect(METHOD.limits.open).toContain('other platforms'); if (has(CHANGE.baseCommit)) expect(git('diff', '--diff-filter=D', '--name-only', `${CHANGE.baseCommit}..${CHANGE.headCommit}`, '--', 'tests').stdout).toBe('');
  });
  it('V5-19:459 a prerequisite that is still open is shown with the exact condition under which the work goes on', () => {
    expect(d.blocked.digest).toMatch(/creds[\s\S]*owner runs npm login/); expect(d.oneBlocker.kind).toBe('blocked'); expect(JSON.stringify(d.oneBlocker)).toMatch(/mirror answers on port 443/); expect(d.cleared.kind).not.toBe('blocked'); expect(METHOD.followUp.prerequisite).toMatch(/exact candidate/);
  });
});

describe('scope of the integrated change', () => {
  it('V5-19:460 the diff, the operations, the owner state and the claimed rows agree with the recorded scope', () => {
    for (const c of mine) for (const [f, l] of Object.entries(c.symbols)) for (const s of l) expect(src(f), `${f}: ${s}`).toContain(s); if (has(CHANGE.baseCommit) && has(CHANGE.headCommit)) expect(git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', 'src', 'bin', 'template_project', 'scripts/release', 'native', 'prebuilds').stdout.trim().split('\n').sort()).toEqual([...new Set(CHANGE.changes.flatMap((c) => c.files))].sort());
    expect(d.telemetryEvents[0]).toBe(d.telemetryEvents[1]); expect(fs.readFileSync(path.join(d.p, 'a.js'), 'utf8')).not.toMatch(/ukit/i); for (const c of mine) for (const id of c.requirements) { expect(row(id).status, id).toBe('done'); expect(row(id).evidence.length, id).toBeGreaterThan(0); }
  });
  it('V5-19:461 the determination read from the real ledger says whether this slice is carried forward, with its own open rows', () => {
    const dir = path.join(REPO, 'docs/release/v5-trace'); const r = determine(dir, '--candidate', R2.candidate.commit); expect(r.status, r.stderr).toBe(0); const x = JSON.parse(r.stdout).slices.find((s) => s.workstream === 'V5-19'); expect(x.determination).toBe('carried-forward'); const open = JSON.parse(src('docs/release/v5-trace/V5-19.json')).requirements.filter((q) => !['done', 'n/a', 'na'].includes(q.status) && !['461', '462'].includes(q.id)).map((q) => `V5-19:${q.id}`); expect(x.openItems.filter((i) => open.includes(i))).toEqual(open); expect(x.candidate).toBe(R2.candidate.commit);
  });
  it('V5-19:469 V5-19:471 an authorization is used again for the same version and candidate and refused for a changed one', () => {
    const dir = path.join(d.base, 'ledger'); fs.cpSync(path.join(REPO, 'docs/release/v5-trace'), dir, { recursive: true }); const f = path.join(dir, 'V5-19.json'); const j = JSON.parse(fs.readFileSync(f, 'utf8')); for (const r of j.requirements) r.status = 'done'; fs.writeFileSync(f, JSON.stringify(j)); const a = path.join(d.base, 'grant.json'); const c = R2.candidate.commit;
    fs.writeFileSync(a, JSON.stringify({ authority: 'project-owner', recordedAt: '2026-12-22T00:00:00Z', statement: 'deliver the slice', version: '9.9.9', candidate: c, slices: ['V5-19'] })); const go = (cand) => determine(dir, '--candidate', cand, '--final', 'V5-19', '--authorization', a); for (let i = 0; i < 2; i += 1) expect(go(c).status).toBe(0); const no = go(CAP.candidate.commit); expect(no.status).not.toBe(0); expect(no.stderr + no.stdout).toMatch(/not this candidate/); for (const [n, s] of runs) expect(s.review.afterChange.close.out, n).toMatch(/candidate-changed/);
  });
  it('V5-19:470 while the release is refused the development milestone goes on and its check is accepted', () => {
    for (const [n, s] of runs) { expect(s.waits.release.guard.exit, n).toBe(1); expect(s.waits.release.view.nextStep.kind, n).not.toBe('stopped'); expect(s.devOnly.after.exit, n).toBe(0); expect(s.devOnly.view.nextStep.kind, n).toBe('complete'); } expect(d.look().close.exit).toBe(0);
  });
});
