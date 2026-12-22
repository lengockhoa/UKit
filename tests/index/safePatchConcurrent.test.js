// S28 finding: parallel safe-patch processes on one file lost updates (a process reported "patched" but its edit was
// overwritten by another). Writers are now serialized by a cross-process lock; every reported patch must be present.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'template_project', '.claude', 'ukit', 'index', 'safe-patch.mjs');
const dirs = [];
const mk = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-conc-')); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const run = (cwd, args) => new Promise((resolve) => {
  const c = spawn(process.execPath, [SCRIPT, ...args], { cwd, env: { ...process.env, CLAUDE_PROJECT_DIR: cwd } });
  let out = ''; c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { out += b; });
  c.on('close', (code) => resolve({ code, out }));
});

describe('safe-patch concurrent writers', () => {
  it('every patch reported as patched is present in the final file', async () => {
    const d = mk();
    const N = 8;
    fs.writeFileSync(path.join(d, 'race.txt'), Array.from({ length: 40 }, (_, i) => `line${i} marker${i}`).join('\n') + '\n');
    const results = await Promise.all(Array.from({ length: N }, (_, i) => run(d, ['--file', 'race.txt', '--anchor', `line${i * 5} `, '--old', `marker${i * 5}`, '--new', `PATCHED${i * 5}`])));
    const text = fs.readFileSync(path.join(d, 'race.txt'), 'utf8');
    const reported = results.filter((r) => r.code === 0).length;
    const present = (text.match(/PATCHED\d+/g) || []).length;
    expect(present).toBe(reported);
    expect(reported).toBe(N);
  }, 60000);

  it('the lock lives in the project runtime storage so every engine shares it', async () => {
    const d = mk();
    fs.writeFileSync(path.join(d, 'a.txt'), 'one two\n');
    const r = await run(d, ['--file', 'a.txt', '--anchor', 'one', '--old', 'two', '--new', 'X']);
    expect(r.code, r.out).toBe(0);
    expect(fs.statSync(path.join(d, '.ukit', 'storage', 'locks', 'safe-patch')).isDirectory()).toBe(true);
  }, 30000);

  it('a nested safe patch on the same file in one process is refused at once, not after the lock wait', async () => {
    const { applySafePatch } = await import(SCRIPT);
    const d = mk();
    const f = path.join(d, 'n.txt');
    fs.writeFileSync(f, 'alpha beta\ngamma delta\n');
    let inner;
    const t0 = Date.now();
    const outer = await applySafePatch({
      projectRoot: d, filePath: 'n.txt', anchor: 'alpha', oldString: 'beta', newString: 'B',
      beforeCommit: async () => { inner = await applySafePatch({ projectRoot: d, filePath: 'n.txt', anchor: 'gamma', oldString: 'delta', newString: 'D' }).catch((e) => e); },
    });
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(inner).toBeInstanceOf(Error);
    expect(inner.message).toMatch(/already running in this process/);
    expect(outer.status).toBe('patched');
    expect(fs.readFileSync(f, 'utf8')).toBe('alpha B\ngamma delta\n');
  }, 30000);

  it('independent patches on one file in one process take turns, also when one starts while another is writing', async () => {
    const { applySafePatch } = await import(SCRIPT);
    const d = mk();
    const f = path.join(d, 'p.txt');
    fs.writeFileSync(f, 'k0 old\nk1 old\nk2 old\nk3 old\n');
    let inside; const entered = new Promise((r) => { inside = r; });
    let release; const gate = new Promise((r) => { release = r; });
    const patch = (i, extra = {}) => applySafePatch({ projectRoot: d, filePath: 'p.txt', anchor: `k${i}`, oldString: `k${i} old`, newString: `k${i} new`, ...extra });
    const first = patch(0, { beforeCommit: async () => { inside(); await gate; } });
    await entered; // the first patch now holds the file
    const rest = [1, 2, 3].map((i) => patch(i));
    setTimeout(release, 50);
    const done = await Promise.all([first, ...rest]);
    expect(done.map((r) => r.status)).toEqual(Array(4).fill('patched'));
    expect(fs.readFileSync(f, 'utf8')).toBe('k0 new\nk1 new\nk2 new\nk3 new\n');
  }, 30000);

  it('a refused patch leaves the file byte-identical and releases the lock', async () => {
    const d = mk();
    const f = path.join(d, 'a.txt');
    fs.writeFileSync(f, 'one two\n');
    const bad = await run(d, ['--file', 'a.txt', '--anchor', 'zzz', '--old', 'two', '--new', 'X']);
    expect(bad.code).toBe(1);
    expect(fs.readFileSync(f, 'utf8')).toBe('one two\n');
    const ok = await run(d, ['--file', 'a.txt', '--anchor', 'one', '--old', 'two', '--new', 'X']);
    expect(ok.code).toBe(0);
    expect(fs.readFileSync(f, 'utf8')).toBe('one X\n');
  }, 30000);
});
