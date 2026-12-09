// UVE requirement 772: two whole `run --changed` controllers racing on one project both reach an honest verdict,
// leave only integrity-valid evidence and no tmp files, and a genuine failure is never masked by the other run.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { evidenceDir, integrityOf } from '../../../template_project/.claude/ukit/index/uve.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const REFRESH = path.resolve('template_project/.claude/ukit/index/refresh-index.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterAll(() => { while (projects.length) projects.pop().cleanup(); });

const sh = (args, cwd) => new Promise((resolve) => {
  const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
  c.stdin?.end();
});

function setup(files) {
  const p = makeProject({ 'package.json': '{"name":"uve-race","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...files });
  projects.push(p);
  fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8', timeout: 30000 });
  g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
  fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  return p;
}
const run = (p) => sh([CLI, 'run', '--changed', '--framework', 'vitest', '--root', p.root, '--json'], p.root).then((r) => ({ ...r, j: JSON.parse(r.stdout) }));
const evidenceFiles = (p) => { try { return fs.readdirSync(evidenceDir(p.root)); } catch { return []; } };

describe('two concurrent uve run controllers on one project (772)', () => {
  it('both PASS, every stored record is integrity-valid and no tmp file is left', async () => {
    const p = setup({ 'src/a.js': 'export const a = 1;\n', 'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { a } from '../src/a.js';\nit('a', () => expect(a).toBe(2));\n", 'tests/b.test.js': "import { it, expect } from 'vitest';\nimport { a } from '../src/a.js';\nit('b', () => expect(a + 1).toBe(3));\n" });
    fs.writeFileSync(path.join(p.root, 'src/a.js'), 'export const a = 2;\n');
    await sh([REFRESH, '--root', p.root], p.root);
    const [r1, r2] = await Promise.all([run(p), run(p)]);
    for (const r of [r1, r2]) { expect(r.j.verdict).toBe('PASS'); expect(r.status).toBe(0); }
    const names = evidenceFiles(p);
    expect(names.filter((n) => !n.endsWith('.json'))).toEqual([]);
    for (const n of names) { const rec = JSON.parse(fs.readFileSync(path.join(evidenceDir(p.root), n), 'utf8')); expect(rec.integrity).toBe(integrityOf(rec)); }
  }, 240000);

  it('a genuine failure fails both racing runs and is never stored as passing evidence', async () => {
    const p = setup({ 'src/a.js': 'export const a = 1;\n', 'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { a } from '../src/a.js';\nit('a', () => expect(a).toBe(1));\n" });
    fs.writeFileSync(path.join(p.root, 'src/a.js'), 'export const a = 5;\n');
    await sh([REFRESH, '--root', p.root], p.root);
    const [r1, r2] = await Promise.all([run(p), run(p)]);
    for (const r of [r1, r2]) { expect(r.j.verdict).not.toBe('PASS'); expect(r.status).not.toBe(0); }
    const again = await sh([CLI, 'plan', '--changed', '--framework', 'vitest', '--root', p.root, '--json'], p.root);
    expect(JSON.parse(again.stdout).plan.files['tests/a.test.js'].status).toBe('required');
  }, 240000);
});
