import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { changedSetStable } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

// Review findings F1/F3 + boundary review 1-3 (2026-12-09): a full `run` freezes evidence keys before execution, and an UNSAFE run records nothing.
const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const REFRESH = path.resolve('template_project/.claude/ukit/index/refresh-index.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterAll(() => { while (projects.length) projects.pop().cleanup(); });

const sh = (args, cwd) => new Promise((resolve) => {
  const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
  c.stdin?.on('error', () => {});
  c.stdin?.end();
});
async function repo(files) {
  const p = makeProject({ 'package.json': '{"name":"uve-fr","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...files });
  projects.push(p);
  fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8', timeout: 30000 });
  g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
  fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  await sh([REFRESH, '--root', p.root], p.root);
  return p;
}
const evidence = (p) => {
  const dir = path.join(p.root, '.ukit/storage/uve/evidence');
  try { return fs.readdirSync(dir).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).testFile).sort(); } catch { return []; }
};
const cli = (p, args) => sh([CLI, 'run', ...args, '--framework', 'vitest', '--root', p.root, '--json'], p.root);
const B = "import { it, expect } from 'vitest';\nimport { w } from '../src/w.js';\nit('b', () => expect(w).toBe(1));\n";

describe.concurrent('full run evidence (frozen keys, UNSAFE)', () => {
  it('a test that edits its own input mid-run passes but gets no evidence; untouched files do', async () => {
    const A = "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\n"
      + "it('a', () => { fs.appendFileSync(new URL('../src/v.js', import.meta.url), '// moved\\n'); expect(v).toBe(1); });\n";
    const p = await repo({ 'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n', 'tests/a.test.js': A, 'tests/b.test.js': B });
    const r = await cli(p, []);
    const j = JSON.parse(r.stdout);
    expect(j.verdict).toBe('PASS');
    expect(j.uveEvidence.invalidated).toContain('tests/a.test.js');
    expect(evidence(p)).toEqual(['tests/b.test.js']);
  });
  it('UNSAFE run (guarded path changed) records no evidence at all', async () => {
    const A = "import fs from 'node:fs';\nimport { it } from 'vitest';\n"
      + "it('a', () => { fs.writeFileSync(new URL('../data/real.txt', import.meta.url), 'touched'); });\n";
    const p = await repo({ 'src/w.js': 'export const w = 1;\n', 'data/real.txt': 'orig', 'tests/a.test.js': A, 'tests/b.test.js': B });
    const r = await cli(p, ['--guard', 'data']);
    const j = JSON.parse(r.stdout);
    expect(j.verdict).toBe('UNSAFE');
    expect(j.uveEvidence).toBeUndefined();
    expect(evidence(p)).toEqual([]);
  });
  it('a runner that exits 1 with every test passing (unhandled error) is FAIL, never PASS, and leaves no evidence', async () => {
    const A = "import { it, expect } from 'vitest';\nit('a', () => { setTimeout(() => { throw new Error('unhandled boom'); }, 0); expect(1).toBe(1); });\nit('a2', async () => { await new Promise((r) => setTimeout(r, 50)); });\n";
    const p = await repo({ 'src/w.js': 'export const w = 1;\n', 'tests/a.test.js': A, 'tests/b.test.js': B });
    const r = await cli(p, []);
    const j = JSON.parse(r.stdout);
    expect(j.verdict).toBe('FAIL');
    expect(r.status).toBe(1);
    expect(evidence(p)).not.toContain('tests/a.test.js');
  });
  it('run --changed with a guarded path changed is UNSAFE and records no evidence', async () => {
    const A = "import fs from 'node:fs';\nimport { it } from 'vitest';\nimport { w } from '../src/w.js';\n"
      + "it('a', () => { fs.writeFileSync(new URL('../data/real.txt', import.meta.url), 'touched' + w); });\n";
    const p = await repo({ 'src/w.js': 'export const w = 1;\n', 'data/real.txt': 'orig', 'tests/a.test.js': A, 'tests/b.test.js': B });
    fs.writeFileSync(path.join(p.root, 'src/w.js'), 'export const w = 1; // x\n');
    await sh([REFRESH, '--root', p.root, '--changed', 'src/w.js'], p.root);
    const r = await cli(p, ['--changed', '--guard', 'data']);
    const j = JSON.parse(r.stdout);
    expect(j.verdict).toBe('UNSAFE');
    expect(evidence(p)).toEqual([]);
  });
  it('changedSetStable: false once a file outside the planned changed set is edited (checkpoint must not commit)', async () => {
    const p = await repo({ 'src/w.js': 'export const w = 1;\n', 'src/z.js': 'export const z = 1;\n', 'tests/b.test.js': B });
    fs.writeFileSync(path.join(p.root, 'src/w.js'), 'export const w = 1; // x\n');
    const head = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: p.root, encoding: 'utf8', timeout: 30000 }).stdout.trim();
    const plan = { head, changed: ['src/w.js'] };
    expect(changedSetStable(p.root, {}, plan)).toBe(true);
    fs.writeFileSync(path.join(p.root, 'src/z.js'), 'export const z = 2;\n');
    expect(changedSetStable(p.root, {}, plan)).toBe(false);
  });
});
