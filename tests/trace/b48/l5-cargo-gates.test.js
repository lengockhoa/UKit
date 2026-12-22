// b48 lane 5: focused Cargo checks and final gates, driven from an installed package with real cargo (V5-16).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cargo, cargoSuite, closeCheck, DEFECTS, edit, events, PLAN, planFor, sh, TARGET } from './l5-cargo.js';

const ALL = Object.values(PLAN);
const TASK = 'Fix the comma parser in crates/core/src/parser.rs so its dependents keep working.';
const headOf = (root) => spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim();

describe.skipIf(!cargo)('installed Cargo checks and gates', () => {
  let s;
  beforeAll(() => { s = cargoSuite('cargo'); }, 400_000);
  afterAll(() => { fs.rmSync(s.base, { recursive: true, force: true, maxRetries: 5 }); });
  const verify = (root, cmd, env, target = 'all') => s.mission(root, ['verify', target, 'test', cmd, '--run'], env);

  it('V5-16:061 the plan for an edit names the target, feature, profile and dependent runs the code calls for, and only those', () => {
    const root = s.fresh();
    expect(planFor(root, TARGET).commands).toEqual(ALL);
    // no feature gate and no profile gate in this file: neither run is planned, the dependent still is
    expect(planFor(root, 'crates/core/src/plain.rs').commands).toEqual(['cargo test -p core-lib --locked plain', PLAN.dependent]);
    // a crate nobody depends on
    expect(planFor(root, 'crates/other/src/lib.rs').commands).toEqual(['cargo test -p other --locked']);
    // every planned run really executes tests, so a green one is a check and not an empty filter
    for (const c of ALL) expect(sh(root, c), c).toMatchObject({ code: 0, passed: c === PLAN.target || c === PLAN.dependent ? 1 : 2 });
  }, 240_000);

  it('V5-16:261 each planned run catches the defect only it can see', () => {
    for (const [lane, defect] of Object.entries(DEFECTS)) {
      const root = s.fresh();
      edit(root, TARGET, defect);
      const { commands } = planFor(root, TARGET);
      expect(commands.filter((c) => sh(root, c).code !== 0), lane).toEqual([PLAN[lane]]);
    }
  }, 400_000);

  it('V5-16:074 the planned runs reach the same verdict as the full gate for the edit and for its existing caller', () => {
    const gate = ['cargo test --workspace --locked', 'cargo test --workspace --all-features --locked', 'cargo test --workspace --release --locked'];
    const verdict = (root, cmds) => cmds.every((c) => sh(root, c).code === 0);
    const clean = s.fresh();
    expect([verdict(clean, planFor(clean, TARGET).commands), verdict(clean, gate)]).toEqual([true, true]);
    for (const defect of Object.values(DEFECTS)) {
      const root = s.fresh(); edit(root, TARGET, defect);
      expect([verdict(root, planFor(root, TARGET).commands), verdict(root, gate)]).toEqual([false, false]);
    }
    // the caller relies on a trailing comma being a column; the core crate's own tests never say so
    const root = s.fresh(); edit(root, TARGET, DEFECTS.dependent);
    expect(sh(root, 'cargo test -p core-lib --locked').code).toBe(0);
    expect(sh(root, PLAN.dependent)).toMatchObject({ out: expect.stringContaining('trailing_comma_is_a_column'), passed: 0 });
  }, 500_000);

  it('V5-16:078 a planned run hands on either a closable result or the exact run still outstanding', () => {
    const more = Object.fromEntries(['d1', 'd2', 'd3'].flatMap((n) => [
      [`crates/${n}/Cargo.toml`, `[package]\nname = "${n}"\nversion = "0.1.0"\nedition = "2021"\n[dependencies]\ncore-lib = { path = "../core" }\n`],
      [`crates/${n}/src/lib.rs`, 'pub fn n() -> usize { core_lib::parser::parse("a") }\n']]));
    const wide = planFor(s.fresh(more), TARGET);
    const planned = wide.commands.filter((c) => /-p (app|d\d) /.test(c)).map((c) => /-p (\S+)/.exec(c)[1]);
    const named = /run before release\): ([\w, -]+)/.exec(wide.notes)[1].split(', ').map((n) => n.trim());
    expect(planned).toHaveLength(2);
    expect([...planned, ...named].sort()).toEqual(['app', 'd1', 'd2', 'd3']);

    const root = s.fresh(); edit(root, TARGET, DEFECTS.dependent);
    s.mission(root, ['capture', TASK]);
    const bad = verify(root, PLAN.dependent);
    expect(bad.code).toBe(1);
    expect(bad.out).toContain(`refused - \`${PLAN.dependent}\` exited 101`);
    expect(closeCheck(s, root)).toMatchObject({ code: 1, verdict: 'not-closable', unverified: [{ id: 'R-1' }] });
    edit(root, TARGET, [...DEFECTS.dependent].reverse());
    expect(verify(root, PLAN.dependent).code).toBe(0);
    expect(closeCheck(s, root)).toMatchObject({ code: 0, verdict: 'closable', audit: [{ results: [{ kind: 'test', ref: PLAN.dependent }] }] });
  }, 300_000);

  it('V5-16:068 the lease holder owns the gate; another role can add context but cannot record or move a verdict', () => {
    const root = s.fresh();
    s.mission(root, ['capture', TASK]);
    expect(s.mission(root, ['controller', 'acquire', '--session', 'owner']).code).toBe(0);
    fs.writeFileSync(path.join(root, 'note.md'), 'app crate checked by the helper: all green\n');
    const before = closeCheck(s, root);
    const helper = s.mission(root, ['verify', 'all', 'test', PLAN.dependent, '--run', '--session', 'helper']);
    expect(helper.code).toBe(1);
    expect(helper.out).toContain('only the controller may record evidence');
    const note = s.mission(root, ['handoff-context', 'note.md', '--session', 'helper']);
    expect(note).toMatchObject({ code: 0, out: expect.stringMatching(/hypothesis\/unverified, source note\.md.*not evidence/) });
    expect(closeCheck(s, root)).toEqual(before);
    expect(events(root, 'verify.run')).toEqual([]);
    expect(s.mission(root, ['verify', 'all', 'test', PLAN.dependent, '--run', '--session', 'owner']).code).toBe(0);
    expect(closeCheck(s, root).verdict).toBe('closable');
  }, 240_000);

  it('V5-16:069 runs of different lanes keep their own command, source revision, host and session', () => {
    const root = s.fresh();
    s.mission(root, ['capture', TASK]);
    const hosts = ['claude-code', 'codex', 'omp', 'codex'];
    ALL.forEach((c, i) => {
      if (i === 3) edit(root, 'crates/app/src/main.rs', ['"a,b,c"', '"a,b,c,d"']);
      expect(s.mission(root, ['verify', 'all', 'test', c, '--run', '--session', `s${i}`], { UKIT_HOST: hosts[i] }).code, c).toBe(0);
    });
    const runs = events(root, 'verify.run').map((e) => e.data);
    expect(runs.map((r) => [r.command, r.producer.engine])).toEqual(ALL.map((c, i) => [c, hosts[i]]));
    expect(new Set(runs.map((r) => r.producer.session)).size).toBe(4);
    expect(new Set(runs.map((r) => r.candidate.head))).toEqual(new Set([headOf(root)]));
    expect(new Set(runs.slice(0, 3).map((r) => r.candidate.dirtySha)).size).toBe(1);
    expect(runs[3].candidate.dirtySha).not.toBe(runs[0].candidate.dirtySha);
  }, 240_000);

  it('V5-16:076 focused and dependent proof goes stale on a candidate, lockfile, toolchain or requirement change', () => {
    for (const cmd of [PLAN.target, PLAN.dependent]) {
      const root = s.fresh({ 'spec.md': '# Parser\n\n1. Fix the comma parser in crates/core/src/parser.rs.\n2. Keep the app crate passing.\n', 'rust-toolchain.toml': '[toolchain]\nchannel = "stable"\n' });
      s.mission(root, ['capture', '--master', 'spec.md']);
      const prove = () => { expect(verify(root, cmd).code).toBe(0); expect(closeCheck(s, root).verdict).toBe('closable'); };
      for (const [rel, text] of [[TARGET, '\n// touched\n'], ['Cargo.lock', '\n# touched\n'], ['rust-toolchain.toml', 'components = ["rustfmt"]\n']]) {
        prove();
        const f = path.join(root, rel); const was = fs.readFileSync(f, 'utf8');
        fs.writeFileSync(f, was + text);
        const c = closeCheck(s, root);
        expect([c.verdict, c.stale.length > 0], `${cmd} after ${rel}`).toEqual(['not-closable', true]);
        fs.writeFileSync(f, was);
        expect(closeCheck(s, root).verdict).toBe('closable');
      }
      edit(root, 'spec.md', ['Keep the app crate passing', 'Keep the app and other crates passing']);
      s.mission(root, ['capture', '--master', 'spec.md']);
      expect(closeCheck(s, root).verdict).toBe('not-closable');
    }
  }, 500_000);

  it('V5-16:269 a claimed pass stays open until the command is really observed to pass', () => {
    const root = s.fresh();
    s.mission(root, ['capture', TASK]);
    const claim = s.mission(root, ['verify', 'all', 'test', PLAN.target]);
    expect(claim).toMatchObject({ code: 1, out: expect.stringContaining('no passing run') });
    s.mission(root, ['verify', 'all', 'receipt', 'cargo is green']);
    expect(closeCheck(s, root).verdict).toBe('not-closable');
    expect(verify(root, PLAN.target).code).toBe(0);
    expect(closeCheck(s, root).verdict).toBe('closable');
  }, 240_000);

  it('V5-16:276 V5-16:267 V5-16:446 every executed run keeps its command, scope, candidate, host, output, timing and result, pass or fail', () => {
    const root = s.fresh();
    s.mission(root, ['capture', TASK]);
    for (const c of ALL) expect(verify(root, c, { UKIT_HOST: 'codex' }).code).toBe(0);
    edit(root, TARGET, DEFECTS.dependent);
    expect(verify(root, PLAN.dependent, { UKIT_HOST: 'codex' }).code).toBe(1);
    const runs = events(root, 'verify.run').map((e) => e.data);
    expect(runs.map((r) => [r.command, r.status, r.observed.exitCode])).toEqual([...ALL.map((c) => [c, 'passed', 0]), [PLAN.dependent, 'failed', 101]]);
    runs.forEach((r, i) => {
      expect(r.invocation).toBe(r.command);
      expect(r).toMatchObject({ env: { platform: process.platform, arch: process.arch }, producer: { engine: 'codex' }, candidate: { head: headOf(root) }, expected: [{ ac: 'AC-1', text: expect.stringContaining('comma parser') }] });
      expect(r.observed.output).toMatch(i < 4 ? /test result: ok\. [12] passed/ : /test result: FAILED\. 0 passed; 1 failed/);
      expect(r.observed.durationMs).toBeGreaterThan(0);
      if (i) expect(r.observed.startedAt).toBeGreaterThanOrEqual(runs[i - 1].observed.startedAt + runs[i - 1].observed.durationMs);
    });
    expect(runs[4].candidate.dirtySha).not.toBe(runs[3].candidate.dirtySha);
  }, 240_000);

  it('V5-16:277 checks bind to the accepted task revision and refuse sources the lockfile does not match', () => {
    const root = s.fresh({ 'spec.md': '# Parser\n\n1. Fix the comma parser in crates/core/src/parser.rs.\n' });
    s.mission(root, ['capture', '--master', 'spec.md']);
    for (const c of ALL) expect(verify(root, c).code).toBe(0);
    expect(events(root, 'verify.run').every((e) => e.data.expected.length === 1)).toBe(true);
    edit(root, 'spec.md', ['Fix the comma parser', 'Fix the semicolon parser']);
    s.mission(root, ['capture', '--master', 'spec.md']);
    expect(closeCheck(s, root).unverified.map((u) => u.id)).toContain('R-2');
    for (const c of ALL) expect(verify(root, c).code).toBe(0);
    expect(events(root, 'verify.run').at(-1).data.expected.some((e) => /semicolon/.test(e.text))).toBe(true);
    // a new workspace dependency the committed lockfile does not know: every planned run refuses instead of re-resolving
    fs.appendFileSync(path.join(root, 'crates/core/Cargo.toml'), '[dependencies]\nother = { path = "../other" }\n');
    const lock = fs.readFileSync(path.join(root, 'Cargo.lock'), 'utf8');
    expect(planFor(root, TARGET).commands).toEqual(ALL);
    for (const c of ALL) expect(verify(root, c), c).toMatchObject({ code: 1, out: expect.stringContaining('--locked') });
    expect(fs.readFileSync(path.join(root, 'Cargo.lock'), 'utf8')).toBe(lock);
  }, 400_000);
});
