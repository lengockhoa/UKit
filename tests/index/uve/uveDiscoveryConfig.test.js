// UVE requirement 789: changing the runner's test-discovery config (vitest include) never makes a test silently
// disappear from accounting. Every discovered file is accounted in the plan, and a config change forces a full run.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync, execFile } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const REFRESH = path.resolve('template_project/.claude/ukit/index/refresh-index.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterAll(() => { while (projects.length) projects.pop().cleanup(); });

const sh = (args, cwd) => new Promise((resolve) => {
  const c = execFile(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
  c.stdin?.end();
});
const T = (n) => `import { it, expect } from 'vitest';\nit('${n}', () => expect(1).toBe(1));\n`;

describe('test-discovery config changes (789)', () => {
  it('widening the vitest include accounts every newly discovered test and forces all of them required', async () => {
    const p = makeProject({
      'package.json': '{"name":"uve-disc","type":"module"}\n',
      'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js'] } };\n",
      'src/a.js': 'export const a = 1;\n',
      'tests/a.test.js': T('a'), 'tests/b.test.js': T('b'), 'extra/c.test.js': T('c'),
    });
    projects.push(p);
    fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
    const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8', timeout: 30000 });
    g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
    fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
    g('add', '-A'); g('commit', '-qm', 'base');
    await sh([REFRESH, '--root', p.root], p.root);
    const planOf = async () => JSON.parse((await sh([CLI, 'plan', '--changed', '--framework', 'vitest', '--root', p.root, '--json'], p.root)).stdout).plan;

    const before = await planOf();
    expect(Object.keys(before.files).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);

    fs.writeFileSync(path.join(p.root, 'vitest.config.js'), "export default { test: { include: ['tests/**/*.test.js', 'extra/**/*.test.js'] } };\n");
    await sh([REFRESH, '--root', p.root, '--changed', 'vitest.config.js'], p.root);
    const after = await planOf();
    const universe = ['extra/c.test.js', 'tests/a.test.js', 'tests/b.test.js'];
    expect(Object.keys(after.files).sort()).toEqual(universe);
    const c = after.counts;
    expect(c.required + c.cached + c.unaffected + (c.executed ?? 0)).toBe(universe.length);
    for (const f of universe) expect(after.files[f].status).toBe('required');
  }, 240000);

  it('narrowing the include still forces every remaining test required (config change is never proof of no impact)', async () => {
    const p = makeProject({
      'package.json': '{"name":"uve-disc2","type":"module"}\n',
      'vitest.config.js': "export default { test: { include: ['tests/**/*.test.js', 'extra/**/*.test.js'] } };\n",
      'src/a.js': 'export const a = 1;\n',
      'tests/a.test.js': T('a'), 'extra/c.test.js': T('c'),
    });
    projects.push(p);
    fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
    const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8', timeout: 30000 });
    g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
    fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
    g('add', '-A'); g('commit', '-qm', 'base');
    await sh([REFRESH, '--root', p.root], p.root);
    fs.writeFileSync(path.join(p.root, 'vitest.config.js'), "export default { test: { include: ['tests/**/*.test.js'] } };\n");
    await sh([REFRESH, '--root', p.root, '--changed', 'vitest.config.js'], p.root);
    const plan = JSON.parse((await sh([CLI, 'plan', '--changed', '--framework', 'vitest', '--root', p.root, '--json'], p.root)).stdout).plan;
    expect(Object.keys(plan.files)).toEqual(['tests/a.test.js']);
    expect(plan.files['tests/a.test.js'].status).toBe('required');
    expect(plan.files['tests/a.test.js'].reasons.join('\n')).toMatch(/config/i);
  }, 240000);
});
