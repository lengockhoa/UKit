import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';
import { writeShadow, goodResults } from '../../helpers/uveGateLedger.mjs';
import { evaluateGate } from '../../../template_project/.claude/ukit/index/uve.mjs';

const CLI = path.resolve('template_project/.claude/ukit/index/test-batches.mjs');
const REFRESH = path.resolve('template_project/.claude/ukit/index/refresh-index.mjs');
const NM = path.resolve('node_modules');
const projects = [];
afterEach(() => { while (projects.length) projects.pop().cleanup(); });

function repo() {
  const p = makeProject({ 'package.json': '{"name":"uve-fx","type":"module"}\n', 'vitest.config.js': 'export default {};\n', 'src/v.js': 'export const v = 1;\n',
    'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('a', () => expect(v).toBe(1));\n" });
  projects.push(p);
  fs.symlinkSync(NM, path.join(p.root, 'node_modules'));
  const g = (...a) => spawnSync('git', a, { cwd: p.root, encoding: 'utf8' });
  g('init', '-q'); g('config', 'user.email', 'a@b.c'); g('config', 'user.name', 'x');
  fs.writeFileSync(path.join(p.root, '.gitignore'), 'node_modules\n.cache\n.ukit\n');
  g('add', '-A'); g('commit', '-qm', 'base');
  spawnSync(process.execPath, [REFRESH, '--root', p.root], { cwd: p.root, encoding: 'utf8', timeout: 120000 });
  return p;
}
const cli = (p, args, env = {}) => spawnSync(process.execPath, [CLI, ...args, '--root', p.root], { cwd: p.root, encoding: 'utf8', timeout: 240000, env: { ...process.env, UKIT_RELEASE_VERIFY: '', UKIT_VERIFY_PROGRESS_FILE: '', ...env } });

describe('test-batches uve gate (CLI)', () => {
  it('--evaluate without evidence writes a CLOSED gate and says why; status reads it back', () => {
    const p = repo();
    fs.mkdirSync(path.join(p.root, 'docs/release/uve-evidence'), { recursive: true }); // a repo with a committed ledger keeps using it
    const r = cli(p, ['uve', 'gate', '--evaluate']); expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/CLOSED/); expect(r.stdout).toMatch(/comparison/);
    expect(fs.existsSync(path.join(p.root, 'docs/release/uve-evidence/gate.json'))).toBe(true);
    expect(cli(p, ['uve', 'gate']).stdout).toMatch(/CLOSED/);
  });
  it('rejects a bare `uve` without subcommand', () => { const p = repo(); expect(cli(p, ['uve']).status).toBe(2); });
});

describe('release ignores the gate', () => {
  it('open gate: daily plan --changed reports gateOpen, release-verify env forces the full set', async () => {
    const p = repo(); writeShadow(p.root, goodResults()); await evaluateGate(p.root, { nativeProbe: async () => true });
    fs.writeFileSync(path.join(p.root, 'src/v.js'), 'export const v = 1; // x\n');
    spawnSync(process.execPath, [REFRESH, '--root', p.root, '--changed', 'src/v.js'], { cwd: p.root, encoding: 'utf8', timeout: 120000 });
    const daily = JSON.parse(cli(p, ['plan', '--changed', '--framework', 'vitest', '--json']).stdout);
    expect(daily.selection.gateOpen).toBe(true);
    const rel = JSON.parse(cli(p, ['plan', '--changed', '--framework', 'vitest', '--json'], { UKIT_RELEASE_VERIFY: '1' }).stdout);
    expect(rel.selection.gateOpen).toBe(false); expect(rel.selection.skipped).toBe(0); expect(rel.selection.gateReason).toMatch(/release/);
  });
  it('verify-release marks every phase env as release purpose', () => {
    expect(fs.readFileSync(path.resolve('scripts/release/verify-release.mjs'), 'utf8')).toMatch(/UKIT_RELEASE_VERIFY: '1'/);
  });
});
