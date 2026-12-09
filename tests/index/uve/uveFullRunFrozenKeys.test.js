import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';

// Review findings F1/F3 (2026-12-09): a full `run` freezes evidence keys before execution, and an UNSAFE run records nothing.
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
});
