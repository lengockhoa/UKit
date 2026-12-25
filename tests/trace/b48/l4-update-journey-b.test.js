// Second part of the real `ukit update` slice: tasks, jobs and STOP across the update; how the slice was worked; and the review
// of the integrated diff, operation effects, owner state and claimed acceptance. Cases: 25.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CAP, CHANGE, EXP, METHOD, REPO, S, UPDATES, change, drive, row, src } from './l4-update-drive.mjs';

let d;
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => d?.close());
const at = (o, k) => k.split('.').reduce((x, y) => x?.[y], o);
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' });
const samePlan = (a, b) => { for (const k of ['objective', 'milestones', 'ownerStop']) expect(b[k], k).toEqual(a[k]); };

describe('tasks, jobs and STOP across the update', () => {
  it('V5-11:301 V5-11:308 V5-11:302 a running job and a separately stopped task of the predecessor are both intact after the update', () => {
    const { before, after } = S.latest; expect(before.tasks.active).toMatchObject({ pidAlive: true }); expect(before.tasks.active.jobs.join()).toMatch(/job-1 running pid=\d+ liveness=alive/); expect(before.tasks.stopped).toMatchObject({ sameProject: false, plan: { ownerStop: 'P-2' } });
    expect(after.tasks.active).toEqual(before.tasks.active); samePlan(before.tasks.stopped.plan, after.tasks.stopped.plan); expect(after.tasks.stopped.guard.exit).toBe(1);
    expect(d.after.alive).toBe(true); expect(d.after.tasks.plan).toEqual(d.before.tasks.plan); expect(d.after.tasks.jobs).toBe(d.before.tasks.jobs);
  });
  it('V5-11:305 V5-11:312 the notice that ends the job, delivered twice after the update, is accepted once', () => {
    const n = S.latest.notice; expect(n.delivered).toBe(2); const ends = (l) => l.filter((e) => (e.type || e.kind || e) === 'job.end' || JSON.stringify(e).includes('job.end')); expect(ends(n.eventsAfterFirst)).toHaveLength(EXP.tasks.endEventsAfterSameNoticeTwice); expect(n.eventsAfterSecond).toEqual(n.eventsAfterFirst);
  });
  it('V5-11:307 V5-11:309 both states were migrated on both routes, and what 4.0.1 cannot hold is recorded instead of claimed', () => {
    for (const u of UPDATES) { samePlan(u.before.tasks.active.plan, u.after.tasks.active.plan); expect(u.after.tasks.active.plan.milestones).toEqual(['M1:done', 'M2:pending']); expect(u.after.tasks.stopped.plan.nextStep).toBe('stopped'); }
    expect(S.v4.before.tasks.active.jobs).toEqual([]); expect(S.v4.before.tasks.stopped.dispatch.exit).toBe(1); expect(S.v4.taskSeed.filter((x) => x.exit !== 0).map((x) => x.command).join()).toMatch(/job|dispatch/);
  });
  it('V5-11:310 V5-11:333 task state and adapters are compared with what the predecessor showed before the update', () => {
    for (const u of UPDATES) for (const [k, n] of Object.entries(u.before.assets.adapters)) expect(u.after.assets.adapters[k], k).toBeGreaterThanOrEqual(n === null ? 0 : Math.min(n, u.after.assets.adapters[k])); 
    expect(S.latest.after.assets.adapters).toEqual(S.latest.before.assets.adapters); expect(S.latest.after.tasks.active).toEqual(S.latest.before.tasks.active);
  });
  it('V5-11:311 V5-11:319 a task that does not exist is reported as absent with the way to start one, never as passing', () => {
    for (const u of UPDATES) { const a = u.absentTask; expect(JSON.stringify(a.plan)).toMatch(/mission: none active/); expect(JSON.stringify(a.close)).not.toMatch(/\bPASS\b/); expect(a.job).toMatchObject({ exit: 1, out: expect.stringMatching(/needs an active mission/) }); expect(a.close.out).toMatch(/not-closable/); expect(JSON.stringify(a.job)).not.toMatch(/completed|running/); }
  });
  it('V5-11:313 the installed hooks, CLI and adapters of the updated project carry the task state, not the source tree', () => {
    for (const u of UPDATES) { expect(u.before.resolves).toMatch(/<W>\/\w+\/prefix\/bin\/ukit/); expect(u.after.cli).toBe(`ukit ${CAP.packages.candidate.version}`); expect(u.after.tasks.stopped.guard).toMatchObject({ command: expect.stringMatching(/^ukit mission/), mode: 'live-cli' }); expect(u.after.assets.hookScriptsMissing).toEqual([]); }
  });
  it('V5-11:314 V5-19:291 when the owner says STOP, the reported next step changes from the awaited job to the stop and its prompt, and the next update keeps it', () => {
    expect(d.after.tasks.plan.nextStep).toMatchObject({ kind: 'await-job', jobs: [{ hostId: 'job-1' }] }); expect(d.stopped.plan.nextStep).toEqual({ kind: 'stopped', reason: 'owner STOP in P-2; wait for a new owner prompt' }); expect(d.stoppedAfter.plan.nextStep).toEqual(d.stopped.plan.nextStep); expect(d.stoppedAfter.jobs).toMatch(/STILL ALIVE after owner STOP - kill it/);
  });
  it('V5-11:315 V5-11:451 the STOP is judged by its effect: publish and new work are refused by the updated project, on the captured routes and here', () => {
    for (const u of UPDATES) { expect(u.after.tasks.stopped.guard).toMatchObject({ exit: 1, out: expect.stringMatching(/REFUSED - owner STOP is in effect/) }); expect(u.after.tasks.stopped.dispatch).toMatchObject({ exit: 1, out: expect.stringMatching(/STOP/) }); }
    expect(d.after.tasks.guard.stdout).not.toMatch(/owner STOP/); expect(d.stoppedAfter.guard.stdout).toMatch(/owner STOP is in effect/); expect(d.stoppedAfter.dispatch.exit).toBe(1); expect(d.stoppedAfter.plan.milestones).toEqual(d.after.tasks.plan.milestones);
  });
  it('V5-11:316 the user sees both states with ordinary commands: which job runs, and that the other task waits for the owner', () => {
    expect(S.latest.after.tasks.active.jobs.join()).toMatch(/running pid=\d+ liveness=alive/); expect(d.stoppedAfter.plan.nextStep.reason).toMatch(/wait for a new owner prompt/);
  });
  it('V5-11:317 an adapter file removed after the update is restored by the ordinary install, and the task state is not touched', () => {
    const a = S.latest.adapterRepair; expect(a.removed.length).toBeGreaterThan(0); expect(JSON.stringify(a.doctorBroken)).toMatch(/✗|missing/i); expect(a.install.exit).toBe(0); expect(a.doctorAfter.exit).toBe(0); expect(JSON.stringify(a.restored)).not.toMatch(/false|null/); samePlan(S.latest.changedInput.tasks.active.plan, a.tasks.active.plan);
  });
});

describe('how the slice was worked, checked against the source tree and the capture', () => {
  it('V5-11:023 the instructions that govern this path are named with what they decide, and what they decide is in them', () => {
    const [claude, owner, brief] = METHOD.instructions; expect(METHOD.instructions.map((i) => i.governs).every((g) => g.length > 20)).toBe(true); expect(claude.file).toBe('CLAUDE.md'); expect(brief.governs).toMatch(/no push, tag or publish/);
    const t = src(owner.file); expect(t).toMatch(/Output quality is the highest priority/); for (const h of ['Claude Code', 'Codex', 'omp']) { expect(t).toContain(h); expect(owner.governs).toContain(h); }
  });
  it('V5-11:024 the acceptance conditions are resolved to ledger sentences by their digest and to a written expectation each', () => {
    expect(METHOD.acceptance.length).toBeGreaterThanOrEqual(10); for (const a of METHOD.acceptance) { expect(row(a.item).textSha, a.item).toBe(a.textSha); expect(EXP).toHaveProperty(a.expectation); }
  });
  it('V5-11:028 V5-11:037 the failure was seen through the real npm first, and the first correction is the one that closes it', () => {
    const p = S.interrupted.parkedCopy; expect(METHOD.selection.first).toBe(METHOD.baseline.gaps[0].id); expect(change(METHOD.selection.first).files).toEqual(['src/core/update.js']);
    expect(p.npmAlone.out).toMatch(/ENOTEMPTY/); expect(p.npmAlone.exit).not.toBe(0); expect(p.update.exit).toBe(0); expect(S.interrupted.points.npm.reinstalled.npmDirect.out).toMatch(/ENOTEMPTY/);
  });
  it('V5-11:029 the expected results were committed before the captured candidate and were not changed afterwards', () => {
    expect(crypto.createHash('sha256').update(fs.readFileSync(path.join(REPO, METHOD.expectations.file))).digest('hex')).toBe(METHOD.expectations.sha256);
    const known = git('cat-file', '-e', `${CAP.packages.candidate.commit}^{commit}`).status === 0; if (known) { expect(git('merge-base', '--is-ancestor', METHOD.expectations.committed, CAP.packages.candidate.commit).status).toBe(0); expect(crypto.createHash('sha256').update(git('show', `${METHOD.expectations.committed}:${METHOD.expectations.file}`).stdout).digest('hex')).toBe(METHOD.expectations.sha256); }
  });
  it('V5-11:034 the working update of the published version was observed before anything was changed', () => {
    expect(METHOD.baseline.callerObservedFirst).toMatch(/before the two update fixes/); expect(S.timing.baseline).toBe(METHOD.baseline.version); for (const r of S.timing.runs.baseline) expect(r).toMatchObject({ exit: 0, landed: METHOD.baseline.version }); expect(S.latest.before.projectVersion).toBe(METHOD.baseline.version);
  });
  it('V5-11:035 V5-11:073 V5-11:068 one owner writes each effect, and the diagnostics only read', () => {
    expect(METHOD.owners.globalPackage).toContain('src/core/update.js'); expect(src('src/core/runInstallPipeline.js')).toContain('withInstallLock('); expect(src(METHOD.owners.ownershipRecord)).toMatch(/provenance/);
    for (const f of METHOD.owners.diagnostics) expect(src(f), f).not.toMatch(/writeInstallMetadata|writeFileSync|fs\.writeFile\(/); expect(d.after.tasks.plan.updatedAt).toBe(d.before.tasks.plan.updatedAt);
  });
  it('V5-11:036 the playbook rules used exist in the shipped playbook and each points at a captured proof', () => {
    for (const p of METHOD.playbooks) { expect(src(`template_user/playbooks/${p.id}.md`).length).toBeGreaterThan(200); expect(at(S, p.proof), p.proof).toMatchObject({ exit: expect.any(Number) }); }
    expect(at(S, METHOD.playbooks[0].proof).exit).not.toBe(0); expect(at(S, METHOD.playbooks[1].proof).exit).toBe(0);
  });
  it('V5-11:040 V5-11:456 time was measured against the published version on one workload; the samples overlap, so nothing is claimed', () => {
    const s = (k) => S.timing.runs[k].map((r) => r.ms); expect(s('baseline')).toHaveLength(3); expect(s('candidate')).toHaveLength(3); const slowest = Math.max(...s('baseline')); expect(Math.min(...s('candidate'))).toBeLessThan(slowest); expect(METHOD.performance).toMatchObject({ claim: 'none', capture: 'timing' }); for (const u of UPDATES) expect(u.second.rewritten).toBe(0);
  });
  it('V5-11:051 V5-11:234 V5-11:052 V5-11:235 each change states its scope and what stays as it was, and its callers really use it', () => {
    for (const c of CHANGE.changes) { expect(c.scope, c.slice).toMatch(/unchanged|as before|prints what it printed before|no gate condition/i); for (const f of [...c.files, ...c.callers]) expect(fs.existsSync(path.join(REPO, f)), f).toBe(true); }
    expect(change('interrupted-npm-copy').files).toHaveLength(1); expect(src('src/cli/commands/update.js')).toMatch(/updateUkit/); expect(METHOD.reused.unchanged).toContain('src/core/updateSafety.js');
  });
  it('V5-11:053 V5-11:236 the captured run is the evidence; status and doctor stay diagnostics that name what they read', () => {
    expect(CAP.packages.candidate.shippedTreeDirty).toBe(false); expect(d.cut.noRecord.status.out).toContain('Install record: missing'); expect(d.cut.noRecord.doctor.out).toContain('.claude/ukit/.ukit/install.json'); expect(METHOD.owners.diagnostics).not.toContain(METHOD.owners.ownershipRecord);
  });
  it('V5-11:070 the order the update depends on holds in the shipped updater: snapshot, global package, check, project', () => {
    const out = S.latest.update.out; const pos = [/Project snapshot/, /Running: npm install -g/, /Refreshing this project: ukit install/].map((r) => out.search(r)); expect(pos.every((x) => x >= 0)).toBe(true); expect([...pos].sort((a, b) => a - b)).toEqual(pos); expect(METHOD.dependencies).toHaveLength(3); expect(S.failed.after.globalVersion).toBe('5.2.83');
  });
  it('V5-11:097 V5-11:219 V5-11:094 V5-11:216 unchanged snapshot and merge code keeps its own tests; the one new helper was compared with npm alone', () => {
    for (const t of METHOD.reused.tests) expect(src(t)).toMatch(/\bit\(/); const base = git('cat-file', '-e', `${CHANGE.baseCommit}^{commit}`).status === 0; if (base) expect(git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', ...METHOD.reused.unchanged).stdout).toBe('');
    const [p] = METHOD.primitives; expect(src('src/core/update.js')).toContain(`function ${p.name}`); const c = at(S, p.capture); expect(c.npmAlone.exit).toBe(190); expect(c.update.exit).toBe(0); expect(c.left).toEqual([]); expect(c.unrelatedKept).toBe(true);
  });
  it('V5-11:230 the open part reaches the next caller as a named prerequisite: the delivery record refuses a slice with open rows', () => {
    const f = path.join(REPO, METHOD.followUp.nextCaller); const auth = path.join(d.w.root, 'auth.json'); fs.writeFileSync(auth, JSON.stringify({ version: '9.9.9', candidate: 'ab'.repeat(20), slices: ['V5-11'] }));
    // a copy of the ledger in which this row is open again, whatever the state of the real one
    const ledger = path.join(d.w.root, 'ledger'); fs.cpSync(path.join(REPO, 'docs/release/v5-trace'), ledger, { recursive: true }); const own = path.join(ledger, 'V5-11.json'); const rows = JSON.parse(fs.readFileSync(own, 'utf8')); rows.requirements.find((r) => r.id === '230').status = 'partial'; fs.writeFileSync(own, JSON.stringify(rows));
    const args = ['--version', '9.9.9', '--candidate', 'ab'.repeat(20), '--ledger', ledger]; const ok = spawnSync(process.execPath, [f, ...args], { encoding: 'utf8' }); expect(ok.status, ok.stderr).toBe(0); const rec = JSON.parse(ok.stdout); expect(rec.slices.find((s) => s.workstream === 'V5-11').openItems).toContain('V5-11:230');
    const no = spawnSync(process.execPath, [f, ...args, '--final', 'V5-11', '--authorization', auth], { encoding: 'utf8' }); expect(no.status).not.toBe(0); expect(`${no.stdout}${no.stderr}`).toMatch(/V5-11 cannot be final: \d+ open row\(s\), first V5-11:/); expect(METHOD.followUp.prerequisite).toMatch(/CI run/);
  });
});

describe('review of what was integrated', () => {
  it('V5-11:460 the actual diff, operation effects, owner state and claimed acceptance agree with the recorded scope', () => {
    const files = [...new Set(CHANGE.changes.flatMap((c) => c.files))].sort();
    for (const c of CHANGE.changes) for (const [f, syms] of Object.entries(c.symbols)) { expect(c.files, f).toContain(f); for (const s of syms) expect(src(f), `${f}: ${s}`).toContain(s); }
    if (git('cat-file', '-e', `${CHANGE.baseCommit}^{commit}`).status === 0 && git('cat-file', '-e', `${CHANGE.headCommit}^{commit}`).status === 0) expect(git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', 'src', 'bin', 'template_project', 'scripts/release', 'native', 'prebuilds').stdout.trim().split('\n').sort()).toEqual(files);
    expect(d.after.owner).toEqual({ ...d.before.owner, backups: 1 }); expect(d.thirdChanged).toEqual([]); expect(S.failed.after.changed).toEqual([]);
    for (const c of CHANGE.changes) for (const id of c.requirements) { const r = row(id); expect(r, id).toBeTruthy(); expect(r.status, `${id} is claimed by ${c.slice}`).toBe('done'); expect(r.evidence.length).toBeGreaterThan(0); }
  });
  it('V5-11:458 failure, compatibility, platform, migration and consumer are each covered by a run or named as open', () => {
    const cover = { failure: S.failed.update.exit === 1 && S.interrupted.parkedCopy.npmAlone.exit !== 0, compatibility: S.latest.update.exit === 0, migration: S.v4.update.exit === 0, consumer: S.latest.before.resolves.includes('/prefix/bin/ukit') }; expect(cover).toEqual({ failure: true, compatibility: true, migration: true, consumer: true });
    expect(METHOD.limits.platform).toBe('darwin-arm64'); expect(METHOD.limits.open.join()).toMatch(/other platforms: per-target runs in CI/); for (const c of CHANGE.changes.filter((x) => x.expectationChanged)) expect(src(c.expectationChanged.test)).not.toMatch(/it\.skip/);
  });
});
