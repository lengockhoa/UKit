// b48 lane 5: the Rust slice's verification state in an installed project: real cargo runs, recorded by the installed
// `ukit mission` commands, across integration, STOP, pending approvals and unmet prerequisites (V5-16).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cargo, cargoSuite, closeCheck, DEFECTS, edit, events, PLAN, planFor, sh, TARGET } from './l5-cargo.js';
import { commitAll, write } from './l5-installed.js';

const TASK = 'Fix the comma parser in crates/core/src/parser.rs so its dependents keep working.';
const git = (root, ...args) => { const r = spawnSync('git', ['-c', 'user.email=f@example.invalid', '-c', 'user.name=f', ...args], { cwd: root, encoding: 'utf8' }); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };

describe.skipIf(!cargo)('installed Rust slice state', () => {
  let s;
  beforeAll(() => { s = cargoSuite('cargom'); }, 400_000);
  afterAll(() => { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 5 }); });
  const start = (over = {}, files) => {
    const root = s.fresh(files);
    const m = (...args) => s.mission(root, args);
    m('capture', TASK);
    write(root, 'docs/plan.json', JSON.stringify({ objective: 'cargo verification', milestones: [{ id: 'M1', title: 'Focused runs' }, { id: 'M2', title: 'Dependent run' }], ...over }));
    expect(m('plan', 'set', 'docs/plan.json').code).toBe(0);
    m('plan', 'candidate', git(root, 'rev-parse', 'HEAD'), '1.0.0');
    return { root, m, plan: () => JSON.parse(m('plan', 'json').out), prove: (cmd) => m('verify', 'all', 'test', cmd, '--run') };
  };
  const runs = (root) => events(root, 'verify.run').map((e) => e.data);

  it('V5-16:448 a result from an earlier worker candidate keeps that scope and does not prove the integrated one', () => {
    const p = start();
    const earlier = git(p.root, 'rev-parse', 'HEAD');
    p.m('plan', 'job', 'start', 'worker', 'verify', '--scope', 'core-lib parser');
    expect(p.prove(PLAN.target).code).toBe(0);
    fs.appendFileSync(path.join(p.root, TARGET), '// integrated\n'); commitAll(p.root);
    const now = git(p.root, 'rev-parse', 'HEAD');
    p.m('plan', 'candidate', now, '1.0.0');
    p.m('plan', 'job', 'end', 'worker', 'success', 'worker.log', '--scope', 'core-lib parser', '--candidate', earlier);
    expect(p.plan().jobs[0]).toMatchObject({ candidate: earlier, scope: 'core-lib parser', status: 'success', stale: true });
    expect(runs(p.root).map((r) => [r.command, r.candidate.head])).toEqual([[PLAN.target, earlier]]);
    expect(closeCheck(s, p.root)).toMatchObject({ verdict: 'not-closable', stale: [{ reason: 'candidate-changed' }] });
    expect(p.prove(PLAN.target).code).toBe(0);
    expect(runs(p.root).map((r) => r.candidate.head)).toEqual([earlier, now]);
    expect(closeCheck(s, p.root).verdict).toBe('closable');
  }, 240_000);

  it('V5-16:449 integration, a source change and owner steering each force a real re-run', () => {
    const p = start();
    const again = (why) => {
      expect(closeCheck(s, p.root).verdict, why).toBe('not-closable');
      const n = runs(p.root).length;
      expect(p.prove(PLAN.dependent).code, why).toBe(0);
      expect([runs(p.root).length, closeCheck(s, p.root).verdict], why).toEqual([n + 1, 'closable']);
    };
    again('first proof');
    git(p.root, 'checkout', '-q', '-b', 'lane'); fs.appendFileSync(path.join(p.root, 'crates/other/src/lib.rs'), '// lane\n'); commitAll(p.root);
    git(p.root, 'checkout', '-q', '-'); git(p.root, 'merge', '-q', '--no-ff', '-m', 'integrate', 'lane');
    again('integration');
    fs.appendFileSync(path.join(p.root, TARGET), '// source\n');
    again('source change');
    p.m('capture', 'Also make the comma parser in crates/core/src/parser.rs keep trailing empty columns.');
    again('owner steering');
    // the re-run is real: with the dependent broken it reports the failure instead of the earlier pass
    edit(p.root, TARGET, DEFECTS.dependent);
    expect(p.prove(PLAN.dependent).code).toBe(1);
    expect(closeCheck(s, p.root).verdict).toBe('not-closable');
  }, 400_000);

  it('V5-16:450 a passing crate keeps its proof while an unrelated crate changes, and loses it with its own source', () => {
    const p = start(); const own = ['--files', `${TARGET},crates/core/Cargo.toml`];
    expect(p.m('verify', 'all', 'test', PLAN.target, '--run', ...own).code).toBe(0);
    fs.appendFileSync(path.join(p.root, 'crates/other/src/lib.rs'), '// other work\n'); commitAll(p.root);
    p.m('plan', 'candidate', git(p.root, 'rev-parse', 'HEAD'), '1.0.1');
    expect(closeCheck(s, p.root)).toMatchObject({ verdict: 'closable', stale: [] });
    expect(runs(p.root)).toHaveLength(1);
    fs.appendFileSync(path.join(p.root, TARGET), '// own work\n');
    expect(closeCheck(s, p.root)).toMatchObject({ verdict: 'not-closable', stale: [expect.anything()] });
  }, 240_000);

  it('V5-16:451 an owner STOP holds new Cargo work, keeps the recorded state through recovery, and resume continues from it', () => {
    const p = start();
    p.m('plan', 'job', 'start', 'dep', 'verify', '--blocks', 'M2');
    expect(p.prove(PLAN.target).code).toBe(0);
    const state = () => { const { jobs, milestones, candidate, evidence } = p.plan(); return { jobs, milestones, candidate, evidence }; };
    const before = state();
    p.m('capture', 'stop');
    expect(p.plan()).toMatchObject({ nextStep: { kind: 'stopped' } });
    for (const cmd of [['plan', 'job', 'start', 'late', 'verify'], ['guard', 'git', 'commit', '-m', 'x']]) expect(p.m(...cmd), cmd.join(' ')).toMatchObject({ code: 1, out: expect.stringContaining('owner STOP is in effect') });
    const recovered = p.m('restore', '--session', 'fresh-session');
    expect(recovered.out).toMatch(/OWNER STOP[\s\S]*does not re-authorize|OWNER STOP \/ BLOCKERS \(context refresh does not re-authorize\)/);
    expect(state()).toEqual(before);
    p.m('capture', 'resume the parser work now');
    expect(p.plan().nextStep.kind).toBe('await-job');
    expect(p.m('plan', 'job', 'end', 'dep', 'success', 'dep.log').code).toBe(0);
    expect(p.plan().jobs).toMatchObject([{ jobId: 'dep', status: 'success', attempt: 1 }]);
    expect(p.m('plan', 'job', 'start', 'late', 'verify', '--key', 'k2').code).toBe(0);
  }, 240_000);

  it('V5-16:453 active, failed, waiting, blocked and verified outcomes stay distinct in the task state', () => {
    const p = start({ milestones: ['active', 'blocked', 'verified', 'open'].map((id) => ({ id, title: id })) });
    p.m('plan', 'job', 'start', 'waiting', 'verify', '--key', 'a', '--blocks', 'open');
    p.m('plan', 'job', 'start', 'failed', 'verify', '--key', 'b');
    edit(p.root, TARGET, DEFECTS.dependent);
    const bad = p.prove(PLAN.dependent);
    expect(bad.code).toBe(1);
    p.m('plan', 'job', 'end', 'failed', 'failure', 'dep.log');
    edit(p.root, TARGET, [...DEFECTS.dependent].reverse());
    p.m('plan', 'milestone', 'active', 'in_progress');
    p.m('plan', 'milestone', 'blocked', 'blocked', 'linker missing');
    expect(p.prove(PLAN.target).code).toBe(0);
    p.m('plan', 'milestone', 'verified', 'done');
    const st = p.plan();
    expect(Object.fromEntries(st.milestones.map((m) => [m.id, m.status]))).toEqual({ active: 'in_progress', blocked: 'blocked', verified: 'done', open: 'pending' });
    expect(Object.fromEntries(st.jobs.map((j) => [j.jobId, j.status]))).toEqual({ waiting: 'running', failed: 'failure' });
    expect(st.complete).toBe(false);
    expect(runs(p.root).map((r) => [r.command, r.status])).toEqual([[PLAN.dependent, 'failed'], [PLAN.target, 'passed']]);
    const shown = p.m('plan', 'show').out;
    for (const t of ['active:in_progress', 'blocked:blocked', 'verified:done', /job waiting verify running/, /job failed verify failure/]) expect(shown).toMatch(t);
  }, 240_000);

  it('V5-16:454 V5-16:470 preparation and verification finish while a job, capability, reviewer or publish approval is pending', () => {
    const pending = {
      job: { set: (p) => p.m('plan', 'job', 'start', 'slow', 'verify', '--blocks', 'M2'), still: (p) => expect(p.plan().jobs[0].status).toBe('running') },
      capability: { set: (p) => p.m('plan', 'blocker', 'set', 'b1', 'no linux runner', 'attach a linux runner', '--milestone', 'M2'), still: (p) => expect(p.plan().blockers).toMatchObject([{ id: 'b1' }]) },
      reviewer: { gates: ['release-verify', 'review'], set: (p) => p.m('plan', 'evidence', 'release-verify', 'run-1'), still: (p) => expect(p.m('guard', 'npm', 'publish')).toMatchObject({ code: 1, out: expect.stringMatching(/missing: review\)/) }) },
      grant: { gates: ['release-grant'], set: () => {}, still: (p) => expect(p.m('guard', 'npm', 'publish')).toMatchObject({ code: 1, out: expect.stringMatching(/missing: release-grant\)/) }) },
    };
    for (const [what, c] of Object.entries(pending)) {
      const p = start(c.gates ? { releaseGates: c.gates } : {});
      c.set(p);
      expect(JSON.stringify(p.plan().nextStep), what).toContain('"M1"'); // the plan offers the independent work
      expect(p.prove('cargo build --release --locked').code, what).toBe(0); // preparation
      expect(fs.existsSync(path.join(p.root, 'target/release', process.platform === 'win32' ? 'app.exe' : 'app')), what).toBe(true);
      edit(p.root, TARGET, DEFECTS.dependent);
      expect(p.prove(PLAN.dependent).code, what).toBe(1); // a real verdict, both ways
      edit(p.root, TARGET, [...DEFECTS.dependent].reverse());
      for (const cmd of [PLAN.target, PLAN.dependent]) expect(p.prove(cmd).code, what).toBe(0);
      p.m('plan', 'milestone', 'M1', 'done');
      expect([closeCheck(s, p.root).requirements, p.plan().milestones[0].status], what).toEqual([{ total: 1, satisfied: 1 }, 'done']);
      c.still(p); // nothing above was taken for the missing approval, reviewer, capability or job result
    }
  }, 500_000);

  it('V5-16:459 an unmet prerequisite is handed on as the exact condition that makes the last check safe to run', () => {
    const p = start();
    p.m('plan', 'milestone', 'M1', 'done');
    const check = 'cargo test -p app --locked --features gpu';
    expect(p.prove(check).code).toBe(1); // the crate has no such feature yet: a genuine prerequisite
    p.m('plan', 'blocker', 'set', 'gpu', 'crate app has no gpu feature', `declare feature gpu in crates/app/Cargo.toml, then run ${check}`, '--milestone', 'M2');
    const seen = p.m('restore', '--session', 'next').out;
    expect(seen).toContain(`blocked: gpu needs declare feature gpu in crates/app/Cargo.toml, then run ${check}\n`);
    expect(p.plan()).toMatchObject({ nextStep: { kind: 'blocked' }, blockers: [{ id: 'gpu', cause: 'crate app has no gpu feature' }] });
    expect(closeCheck(s, p.root).verdict).toBe('not-closable');
    // meeting exactly that condition clears it
    fs.appendFileSync(path.join(p.root, 'crates/app/Cargo.toml'), '[features]\ngpu = []\n');
    expect(p.prove(check).code).toBe(0);
    p.m('plan', 'blocker', 'clear', 'gpu');
    expect([closeCheck(s, p.root).verdict, p.plan().nextStep.kind]).toEqual(['closable', 'milestone']);
  }, 240_000);

  it('V5-16:241 V5-16:255 the owning crate and its dependents are found and verified in standalone, workspace and mixed projects', () => {
    const nested = (name) => ({
      [`${name}/Cargo.toml`]: '[package]\nname = "engine"\nversion = "0.1.0"\nedition = "2021"\n[workspace]\n',
      [`${name}/src/scan.rs`]: 'pub fn n() -> usize { 3 }\n#[cfg(test)]\nmod tests { #[test] fn n() { assert_eq!(super::n(), 3); } }\n',
      [`${name}/src/lib.rs`]: 'pub mod scan;\n',
    });
    const alone = nested('.');
    const shapes = {
      standalone: { root: s.bare(alone), target: 'src/scan.rs', commands: ['cargo test -p engine --locked scan'] },
      workspace: { root: s.fresh(), target: TARGET, commands: Object.values(PLAN) },
      mixed: { root: s.bare({ 'package.json': '{"name":"web","type":"module"}', 'src/scan.js': 'export const n = 3;\n', ...nested('native') }), target: 'native/src/scan.rs', commands: ['cargo test -p engine --manifest-path native/Cargo.toml --locked scan'] },
    };
    for (const [shape, c] of Object.entries(shapes)) {
      const got = planFor(c.root, c.target).commands;
      expect(got, shape).toEqual(c.commands);
      for (const cmd of got) { const r = sh(c.root, cmd); expect([r.code, r.passed > 0], `${shape}: ${cmd}\n${r.out}`).toEqual([0, true]); }
    }
    // the JavaScript file of the mixed project is not handed to cargo
    expect(planFor(shapes.mixed.root, 'src/scan.js', 'fix scan').commands).toEqual([]);
    // acceptance on the integrated workspace waits for the dependent the ownership names
    const root = shapes.workspace.root; edit(root, TARGET, DEFECTS.dependent);
    const verdict = planFor(root, TARGET).commands.map((cmd) => [cmd, sh(root, cmd).code === 0]);
    expect(verdict.filter(([, ok]) => !ok)).toEqual([[PLAN.dependent, false]]);
  }, 400_000);

  it('V5-16:258 a log, a plan or a guess never stands in for the ownership the manifests give', () => {
    const p = start();
    write(p.root, 'docs/ownership.md', 'crates/core/src/parser.rs is owned by crate other.\n');
    write(p.root, 'cargo.log', 'Running tests for -p other: crates/core/src/parser.rs ok\n');
    p.m('plan', 'decision', 'own', 'crates/core/src/parser.rs belongs to crate other');
    expect(planFor(p.root, TARGET, 'fix parser.rs, owned by crate other').commands).toEqual(Object.values(PLAN));
    p.m('verify', 'all', 'receipt', 'cargo.log says crate other owns parser.rs and passed');
    expect(closeCheck(s, p.root).verdict).toBe('not-closable');
    // only the manifest moves it
    edit(p.root, 'crates/core/Cargo.toml', ['name = "core-lib"', 'name = "columns"']);
    expect(planFor(p.root, TARGET).commands[0]).toBe('cargo test -p columns --locked parser');
  }, 240_000);

  it('V5-16:299 the Rust support the installed router and planner select is captured with candidate, host, inputs and result', () => {
    const p = start();
    const ROUTE = (prompt) => `node .claude/ukit/index/route-task.mjs "${prompt}" | grep '^skills:'`;
    const VERIFY = `node .claude/ukit/index/verify-context.mjs --target ${TARGET} "fix parser bug" | grep -iE '^(commands|moreCommands):'`;
    const rust = ROUTE(`fix the comma parser bug in ${TARGET}`);
    for (const c of [rust, VERIFY, ROUTE('fix the typo in README.md')]) p.m('verify', 'all', 'test', c, '--run');
    expect(p.prove('cargo test -p nosuch --locked').code).toBe(1);
    const got = runs(p.root);
    expect(got.map((r) => r.command)).toEqual([rust, VERIFY, ROUTE('fix the typo in README.md'), 'cargo test -p nosuch --locked']);
    for (const r of got) expect(r).toMatchObject({ env: { platform: process.platform, arch: process.arch }, candidate: { head: git(p.root, 'rev-parse', 'HEAD') }, observed: { exitCode: expect.any(Number) } });
    expect(got[0]).toMatchObject({ status: 'passed', observed: { output: expect.stringMatching(/^skills: .*\brust\b/) } });
    expect(got[1].observed.output).toContain(PLAN.dependent);
    expect(got[2].observed.output).not.toMatch(/\brust\b/);
    expect(got[3]).toMatchObject({ status: 'failed', observed: { exitCode: 101 } });
    // what was selected is actionable: the guidance is in the project and its commands run here
    expect(fs.readFileSync(path.join(p.root, '.claude/skills/rust/SKILL.md'), 'utf8')).toMatch(/-p <crate>/);
    expect(sh(p.root, PLAN.dependent)).toMatchObject({ code: 0, passed: 1 });
  }, 240_000);
});
