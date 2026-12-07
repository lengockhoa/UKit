import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const REFRESH = path.resolve('template_project/.claude/ukit/index/refresh-index.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });

function repo(files) {
  const p = makeProject({ 'package.json': '{"name":"uve-fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n', ...files });
  projects.push(p);
  fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
  g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
  fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  spawnSync(process.execPath, [REFRESH, '--root', p.root], { cwd: p.root, encoding: 'utf8', timeout: 120000 });
  return p;
}
// Editing a file makes the index stale (by design: UVE then forces everything); refreshing is the normal flow.
const edit = (p, rel, text) => { fs.writeFileSync(path.join(p.root, rel), text); spawnSync(process.execPath, [REFRESH, '--root', p.root, '--changed', rel], { cwd: p.root, encoding: 'utf8', timeout: 120000 }); };
const cli = (p, args) => spawnSync(process.execPath, [CLI, ...args, '--framework', 'vitest', '--root', p.root, '--json'], { cwd: p.root, encoding: 'utf8', timeout: 240000 });
const T = (n) => `import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('t${n}', () => expect(v).toBe(1));\n`;
const FILES = { 'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n', 'tests/a.test.js': T('a'), 'tests/b.test.js': "import { it, expect } from 'vitest';\nimport { w } from '../src/w.js';\nit('b', () => expect(w).toBe(1));\n" };

describe('plan/run --changed end to end (real vitest, fixture repo)', () => {
  it('plan --changed --json: closed gate runs everything, reports would-skip, nothing executes', () => {
    const p = repo(FILES); edit(p, 'src/v.js', 'export const v = 1; // x\n');
    const r = cli(p, ['plan', '--changed']); expect(r.status).toBe(0);
    const j = JSON.parse(r.stdout);
    // No native-authority proof in this fixture (cold/unavailable): the JS closure is only a hint, nothing is proven unaffected.
    expect(j.plan.authority).toBe('conservative-fallback');
    expect(j.plan.counts).toMatchObject({ required: 2, unaffected: 0, cached: 0, executed: 0 });
    expect(j.plan.files['tests/b.test.js'].jsHint).toBe('unaffected');
    expect(j.selection).toMatchObject({ gateOpen: false, execute: 2, wouldSkip: 0, skipped: 0 });
  });
  it('run --changed passes, writes evidence; evidence is reused after (cached) when closure unchanged', () => {
    const p = repo(FILES); edit(p, 'src/v.js', 'export const v = 1; // x\n');
    const r = cli(p, ['run', '--changed']); expect(r.status).toBe(0);
    expect(JSON.parse(r.stdout).verdict).toBe('PASS');
    const ev = fs.readdirSync(path.join(p.root, '.ukit/storage/uve/evidence'));
    expect(ev.length).toBe(2);
    const rec = JSON.parse(fs.readFileSync(path.join(p.root, '.ukit/storage/uve/evidence', ev[0]), 'utf8'));
    expect(rec.receipt).toMatchObject({ exitCode: 0, projectId: expect.any(String) });
    const again = JSON.parse(cli(p, ['plan', '--changed']).stdout);
    expect(again.plan.counts.cached).toBe(1);
  });
  it('failed collection (syntax error in a test) is never PASS', () => {
    const p = repo(FILES); fs.writeFileSync(path.join(p.root, 'tests/a.test.js'), "import { it } from 'vitest';\nit('x', () => {\n");
    const r = cli(p, ['run', '--changed']); expect(r.status).not.toBe(0);
    expect(JSON.parse(r.stdout).verdict).not.toBe('PASS');
    expect(fs.existsSync(path.join(p.root, '.ukit/storage/uve/evidence/')) ? fs.readdirSync(path.join(p.root, '.ukit/storage/uve/evidence')).length : 0).toBeLessThanOrEqual(1);
  });
  it('a failing test gives exit 1 and writes no evidence for it', () => {
    const p = repo(FILES); edit(p, 'tests/a.test.js', T('a').replace('toBe(1)', 'toBe(2)'));
    const r = cli(p, ['run', '--changed']); expect(r.status).toBe(1);
    const dir = path.join(p.root, '.ukit/storage/uve/evidence');
    const recs = fs.existsSync(dir) ? fs.readdirSync(dir).map((n) => JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')).testFile) : [];
    expect(recs).not.toContain('tests/a.test.js');
  });
  it('a brand-new test file absent from the index is required and runs', () => {
    const p = repo(FILES); fs.writeFileSync(path.join(p.root, 'tests/new.test.js'), T('new')) // deliberately NOT indexed;
    const j = JSON.parse(cli(p, ['plan', '--changed']).stdout);
    expect(j.plan.files['tests/new.test.js'].status).toBe('required');
  });
  it('default full `plan` mode is unchanged (no UVE keys)', () => {
    const p = repo(FILES); const j = JSON.parse(cli(p, ['plan']).stdout);
    expect(j.plan).toBeUndefined(); expect(j.files).toBe(2);
  });
});
