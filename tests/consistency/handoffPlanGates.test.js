import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const AMEND = path.resolve(HERE, '../../template_project/.claude/ukit/index/amend-guard.mjs');
const PLANCOUNT = path.resolve(HERE, '../../template_project/.claude/ukit/index/plan-count.mjs');

function run(script, args) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

describe('amend-guard.mjs (CR-10 — overwrite guard for PLAN/SPEC/LEDGER)', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'amend-guard-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('blocks overwriting PLAN.md when no amendments/rev copy exists', () => {
    write(path.join(dir, 'PLAN.md'), '# plan v1');
    const r = run(AMEND, [dir, 'PLAN.md']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/overwrite blocked: PLAN\.md has no amendments\/rev/);
  });

  it('allows the rewrite once an amendments/rev-01 copy exists', () => {
    write(path.join(dir, 'PLAN.md'), '# plan v1');
    write(path.join(dir, 'amendments/rev-01/PLAN.md'), '# plan v1');
    const r = run(AMEND, [dir, 'PLAN.md']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/AMEND_GUARD: ok/);
  });

  it('finds the copy in any rev dir (rev-03), not only rev-01', () => {
    write(path.join(dir, 'amendments/rev-03/SPEC.md'), '# spec v2');
    const r = run(AMEND, [dir, 'SPEC.md']);
    expect(r.status).toBe(0);
  });

  it('a brand-new file (nothing at top level yet) needs no copy', () => {
    const r = run(AMEND, [dir, 'LEDGER.md']);
    expect(r.status).toBe(0);
  });

  it('checks every named file and reports each blocked one', () => {
    write(path.join(dir, 'PLAN.md'), '# p');
    write(path.join(dir, 'SPEC.md'), '# s');
    write(path.join(dir, 'amendments/rev-01/SPEC.md'), '# s');
    const r = run(AMEND, [dir, 'PLAN.md', 'SPEC.md']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/overwrite blocked: PLAN.md /);
    expect(r.stdout).not.toMatch(/overwrite blocked: SPEC\.md /);
  });

  // --- Reproducer 3: rev copy must match subpath, be byte-identical, non-empty, regular ---
  it('RED: a root rev copy does not authorise overwriting queued/foo/PLAN.md', () => {
    write(path.join(dir, 'queued/foo/PLAN.md'), '# new plan');
    write(path.join(dir, 'amendments/rev-01/PLAN.md'), '# root plan v1');
    const r = run(AMEND, [dir, 'queued/foo/PLAN.md']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/overwrite blocked: queued\/foo\/PLAN\.md/);
  });

  it('RED: a rev copy that differs from the current file (stale) does not authorise overwrite', () => {
    write(path.join(dir, 'PLAN.md'), '# plan current');
    write(path.join(dir, 'amendments/rev-01/PLAN.md'), '# some older unrelated text');
    const r = run(AMEND, [dir, 'PLAN.md']);
    expect(r.status).toBe(1);
  });

  it('RED: a 0-byte rev copy does not authorise overwrite', () => {
    write(path.join(dir, 'PLAN.md'), '# plan current');
    write(path.join(dir, 'amendments/rev-01/PLAN.md'), '');
    const r = run(AMEND, [dir, 'PLAN.md']);
    expect(r.status).toBe(1);
  });

  it('RED: a dangling-symlink rev copy does not authorise overwrite', () => {
    write(path.join(dir, 'PLAN.md'), '# plan current');
    fs.mkdirSync(path.join(dir, 'amendments/rev-01'), { recursive: true });
    fs.symlinkSync(path.join(dir, 'nowhere.md'), path.join(dir, 'amendments/rev-01/PLAN.md'));
    const r = run(AMEND, [dir, 'PLAN.md']);
    expect(r.status).toBe(1);
  });

  it('RED: an existing queued/<slug> directory collision with no amendment copy is denied', () => {
    write(path.join(dir, 'queued/foo/PLAN.md'), '# existing queued plan');
    const r = run(AMEND, [dir, 'queued/foo/PLAN.md']);
    expect(r.status).toBe(1);
  });

  it('a byte-identical, same-subpath, non-empty rev copy still authorises the owner-requested rewrite', () => {
    write(path.join(dir, 'queued/foo/PLAN.md'), '# plan v2');
    write(path.join(dir, 'amendments/rev-02/queued/foo/PLAN.md'), '# plan v2');
    const r = run(AMEND, [dir, 'queued/foo/PLAN.md']);
    expect(r.status).toBe(0);
  });
});

describe('plan-count.mjs (CR-11 — owner-stated N plans are N real units)', () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-count-'));
  });
  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('root plan alone satisfies N=1', () => {
    write(path.join(dir, 'PLAN.md'), '# plan');
    write(path.join(dir, 'INDEX.md'), '# index');
    const r = run(PLANCOUNT, [dir, '1']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/PLAN_COUNT: ok \(1\/1\)/);
  });

  it('a queued blueprint with its own PLAN.md+INDEX.md counts as a unit', () => {
    write(path.join(dir, 'PLAN.md'), '# plan');
    write(path.join(dir, 'INDEX.md'), '# index');
    write(path.join(dir, 'queued/slug-b/PLAN.md'), '# plan b');
    write(path.join(dir, 'queued/slug-b/INDEX.md'), '# index b');
    const r = run(PLANCOUNT, [dir, '2']);
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/PLAN_COUNT: ok \(2\/2\)/);
  });

  it('group labels inside one PLAN.md never satisfy a stated count', () => {
    write(path.join(dir, 'PLAN.md'), '# plan\n\n## Group A\n## Group B\n');
    write(path.join(dir, 'INDEX.md'), '# index');
    const r = run(PLANCOUNT, [dir, '2']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/plan count: 1 real plan units found, owner stated 2/);
  });

  it('a queued dir without its own PLAN.md+INDEX.md is not a unit', () => {
    write(path.join(dir, 'PLAN.md'), '# plan');
    write(path.join(dir, 'INDEX.md'), '# index');
    write(path.join(dir, 'queued/half/SPEC.md'), '# spec only');
    const r = run(PLANCOUNT, [dir, '2']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/plan count: 1 real plan units found, owner stated 2/);
  });

  it('missing root PLAN.md means zero units', () => {
    const r = run(PLANCOUNT, [dir, '1']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/plan count: 0 real plan units found, owner stated 1/);
  });

  it('rejects a non-numeric expected count with exit 2', () => {
    const r = run(PLANCOUNT, [dir, 'two']);
    expect(r.status).toBe(2);
  });

  // --- Reproducer 4: symlink dedupe, non-empty heading-bearing files, complete units only ---
  it('RED: a symlinked queued dir pointing at an existing unit is counted once', () => {
    write(path.join(dir, 'PLAN.md'), '# plan\n');
    write(path.join(dir, 'INDEX.md'), '# index\n');
    write(path.join(dir, 'real-b/PLAN.md'), '# plan b\n');
    write(path.join(dir, 'real-b/INDEX.md'), '# index b\n');
    fs.mkdirSync(path.join(dir, 'queued'), { recursive: true });
    fs.symlinkSync(dir, path.join(dir, 'queued/alias'));
    const r = run(PLANCOUNT, [dir, '3']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/plan count: 1 real plan units found, owner stated 3/);
  });

  it('RED: an empty (0-byte) PLAN.md+INDEX.md pair is not a real plan unit', () => {
    write(path.join(dir, 'PLAN.md'), '# plan\n');
    write(path.join(dir, 'INDEX.md'), '# index\n');
    write(path.join(dir, 'queued/empty/PLAN.md'), '');
    write(path.join(dir, 'queued/empty/INDEX.md'), '');
    const r = run(PLANCOUNT, [dir, '2']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/plan count: 1 real plan units found, owner stated 2/);
  });

  it('RED: a non-empty PLAN.md without any heading is not a real plan unit', () => {
    write(path.join(dir, 'PLAN.md'), '# plan\n');
    write(path.join(dir, 'INDEX.md'), '# index\n');
    write(path.join(dir, 'queued/noheading/PLAN.md'), 'just some words, no heading\n');
    write(path.join(dir, 'queued/noheading/INDEX.md'), 'also words\n');
    const r = run(PLANCOUNT, [dir, '2']);
    expect(r.status).toBe(1);
  });

  it('RED: an incomplete queued unit (PLAN.md only) is reported and never satisfies the count', () => {
    write(path.join(dir, 'PLAN.md'), '# plan\n');
    write(path.join(dir, 'INDEX.md'), '# index\n');
    write(path.join(dir, 'queued/partial/PLAN.md'), '# plan partial\n');
    const r = run(PLANCOUNT, [dir, '2']);
    expect(r.status).toBe(1);
    expect(r.stdout).toMatch(/plan unit incomplete -> .*partial/);
  });
});
