import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';

// `run --changed` must never report PASS when discovery found no test files (nothing ran).
const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });

describe('run --changed with an empty inventory', () => {
  it('is INCOMPLETE with a non-zero exit, never PASS', () => {
    const p = makeProject({ 'package.json': '{"name":"uve-empty","type":"module"}\n', 'vitest.config.js': 'export default {};\n', 'src/v.js': 'export const v = 1;\n' });
    projects.push(p);
    fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
    const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
    g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
    fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
    g('add', '-A'); g('commit', '-qm', 'base');
    fs.writeFileSync(path.join(p.root, 'src/v.js'), 'export const v = 2;\n');
    const r = spawnSync(process.execPath, [CLI, 'run', '--changed', '--framework', 'vitest', '--root', p.root, '--json'], { cwd: p.root, encoding: 'utf8', timeout: 240000 });
    expect(r.status).not.toBe(0);
    const j = JSON.parse(r.stdout);
    expect(j.verdict).not.toBe('PASS');
  }, 300000);
});
