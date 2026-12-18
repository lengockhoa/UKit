import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Field telemetry 11-14..11-20: "OK" success emitted 798x and the out-of-project refusal 157x
// for OS temp scratch files. Success is silent (exit 0, no output); OS temp targets skip silently;
// real out-of-project targets are still reported.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = path.join(ROOT, 'template_project', '.claude', 'ukit', 'index', 'post-edit-verify.mjs');
let proj; let realOutside;

const run = (filePath, extra = {}, env = {}) => spawnSync(process.execPath, [SCRIPT], {
  cwd: proj, env: { ...process.env, CLAUDE_PROJECT_DIR: proj, ...env },
  input: JSON.stringify({ tool_name: 'Write', tool_input: { file_path: filePath }, ...extra }), encoding: 'utf8',
});

beforeAll(() => {
  proj = fs.mkdtempSync(path.join(ROOT, '.tmp-quiet-proj-'));
  realOutside = fs.mkdtempSync(path.join(ROOT, '.tmp-quiet-out-'));
  spawnSync('git', ['init', '-q'], { cwd: proj }); // isolate from the enclosing repo's linked-worktree list
  // A nested repo before any file lands: the enclosing checkout lists it as one `dir/` entry, so this fixture never
  // shows up as an untracked candidate file (release:verify's fingerprint would see a mid-run drift).
  spawnSync('git', ['init', '-q'], { cwd: realOutside });
  fs.writeFileSync(path.join(realOutside, 'a.txt'), 'x\n');
});
afterAll(() => {
  fs.rmSync(proj, { recursive: true, force: true });
  fs.rmSync(realOutside, { recursive: true, force: true });
});

describe('safe patch noise', () => {
  it.each([
    ['/tmp/ukit-scratch.txt'],
    ['/private/tmp/ukit-scratch.txt'],
    // stable label: os.tmpdir() differs per runner process, so it must not be in the test id
    ['os.tmpdir()', path.join(os.tmpdir(), 'ukit-scratch.txt')],
  ].map((row) => (row.length === 1 ? [row[0], row[0]] : row)))('OS temp target %s is skipped silently', (_label, target) => {
    const r = run(target);
    expect(r.status).toBe(0);
    expect(r.stdout).toBe('');
    expect(r.stderr).toBe('');
  });

  it('$TMPDIR target is skipped silently', () => {
    const dir = fs.mkdtempSync(path.join(ROOT, '.tmp-quiet-tmpdir-'));
    try {
      const r = run(path.join(dir, 'x.txt'), {}, { TMPDIR: dir });
      expect(r.status).toBe(0);
      expect(r.stdout).toBe('');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });

  it('non-temp out-of-project target is still reported', () => {
    const r = run(path.join(realOutside, 'a.txt'));
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/refused an out-of-project edit target/);
  });

  it('tmp-lookalike prefix is not treated as temp', () => {
    const r = run('/tmpfoo/x.txt');
    expect(r.status).not.toBe(0);
    expect(r.stdout).toMatch(/refused an out-of-project/);
  });

  it('successful verification is silent (no systemMessage, no stdout) on Claude Code and omp', () => {
    const r = run('src/never-backed-up.js');
    expect(r.stdout).toBe('');
  });
});
