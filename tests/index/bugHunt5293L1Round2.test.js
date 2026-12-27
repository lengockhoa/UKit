import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { installIndexRefreshHooks } from '../../src/index/gitHooks.js';
import { planUpdate } from '../../template_project/.claude/ukit/index/project-intel.mjs';

const TEMPLATE = path.resolve('template_project/.claude/ukit');
const made = [];
afterEach(() => { for (const dir of made.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

// A committed project with the installed index helpers; HOME and TMPDIR stay inside the temp folder.
function project(files) {
  const T = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l1r2-')));
  made.push(T);
  const root = path.join(T, 'p');
  const env = { ...process.env, HOME: T, USERPROFILE: T, TMPDIR: T };
  const put = (rel, body) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), body);
  };
  for (const [rel, body] of Object.entries(files)) put(rel, body);
  for (const dir of ['index', 'runtime']) fs.cpSync(path.join(TEMPLATE, dir), path.join(root, '.claude/ukit', dir), { recursive: true });
  put('.gitignore', '.cache/\n.claude/\n');
  const git = (...args) => execFileSync('git', ['-c', 'user.email=a@b', '-c', 'user.name=n', ...args], { cwd: root, env, encoding: 'utf8' });
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'i');
  const script = (name) => `.claude/ukit/index/${name}.mjs`;
  const cli = (name, ...args) => spawnSync(process.execPath, [script(name), ...args], { cwd: root, env, encoding: 'utf8', timeout: 60000 });
  const artifact = (name) => JSON.parse(fs.readFileSync(path.join(root, '.cache/index', `${name}.json`), 'utf8')).items;
  return { root, env, put, git, cli, script, artifact };
}

describe('bug hunt 5.2.93 lane 1 round 2: index helpers', () => {
  it('an explicit target typed as ./path or absolute is the indexed file', () => {
    const p = project({
      'src/user/auth.js': 'export function loginUser(a) { return a; }\n',
      'tests/auth.test.js': "import { loginUser } from '../src/user/auth.js';\nloginUser(1);\n",
    });
    for (const target of ['./src/user/auth.js', path.join(p.root, 'src/user/auth.js')]) {
      const out = p.cli('resolve-context', '--target', target, '--type', 'trivial', '--no-outline').stdout;
      expect(out).toContain('primaryTargets: src/user/auth.js\n');
      expect(out).toContain('relatedTests: tests/auth.test.js');
    }
  });

  it('a closed pipe ends a helper quietly', async () => {
    const p = project({ 'src/a.js': 'export function handler() {}\n' });
    const run = (name, args) => new Promise((resolve) => {
      const child = spawn(process.execPath, [p.script(name), ...args], { cwd: p.root, env: p.env, timeout: 60000 });
      child.stdout.destroy();
      let err = '';
      child.stderr.on('data', (d) => { err += d; });
      child.on('close', () => resolve(err));
    });
    expect(await run('query-index', ['handler'])).not.toContain('EPIPE');
    expect(await run('resolve-context', ['fix handler', '--target', 'src/a.js'])).not.toContain('EPIPE');
    expect(await run('anchor-search', ['--file', 'src/a.js', '--query', 'handler'])).not.toContain('EPIPE');
  });

  it('a non-positive --limit falls back to the default', () => {
    const p = project({ 'src/a.js': 'export function loginUser() {}\n' });
    for (const limit of ['0', '-3']) expect(p.cli('query-index', 'loginUser', '--limit', limit).stdout).toContain('src/a.js');
  });

  it('resolves extends arrays, inherited baseUrl, .d.ts and bundler queries', () => {
    const p = project({
      'tsconfig.json': '{"extends":["./config/base.json"],"compilerOptions":{"paths":{"#lib/*":["utils/*"]}}}',
      'config/base.json': '{"compilerOptions":{"baseUrl":"../src"}}',
      'src/utils/x.ts': 'export const a = 1;\n',
      'src/utils/types.d.ts': 'export declare const b: number;\n',
      'src/utils/t.js': 'export const c = 1;\n',
      'src/m.ts': "import { a } from '#lib/x';\nimport { b } from './utils/types';\nimport c from './utils/t.js?raw';\nexport const d = [a, b, c];\n",
    });
    p.cli('refresh-index');
    const row = p.artifact('relations').find((i) => i.filePath === 'src/m.ts');
    expect([...row.relations.utils].sort()).toEqual(['src/utils/t.js', 'src/utils/types.d.ts', 'src/utils/x.ts']);
  });

  it('SQL comments neither shift statement offsets nor declare objects', () => {
    const p = project({
      'db/a.sql': `-- ${'x'.repeat(200)}\n/* CREATE VIEW old_view AS SELECT ghost_fn() FROM ghost_table; */\nCREATE VIEW v_orders AS\n  SELECT calc_total(id) FROM orders;\n`,
    });
    p.cli('refresh-index');
    const rows = p.artifact('calls').filter((i) => i.filePath === 'db/a.sql');
    expect(rows.map((r) => r.symbol)).toEqual(['v_orders']);
    expect(rows[0].calls).toEqual(expect.arrayContaining(['orders', 'calc_total']));
  });

  it('embed-index sends nothing for --help or an unknown argument', async () => {
    const p = project({ 'src/a.js': 'export function a() {}\n' });
    p.cli('refresh-index');
    let requests = 0;
    const server = http.createServer((req, res) => { requests += 1; res.statusCode = 500; res.end(); });
    await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
    const env = { ...p.env, UKIT_INDEX_EMBED_URL: `http://127.0.0.1:${server.address().port}/v1` };
    const run = (args) => new Promise((resolve) => {
      spawn(process.execPath, [p.script('embed-index'), ...args], { cwd: p.root, env, stdio: 'ignore', timeout: 30000 }).on('close', resolve);
    });
    try {
      expect(await run(['--help'])).toBe(0);
      expect(await run(['--dry-run'])).toBe(2);
      expect(await run([`--root=${p.root}`])).toBe(2);
      expect(requests).toBe(0);
    } finally {
      server.close();
    }
  });

  it('a hook that is not a shell script is left alone', async () => {
    const p = project({ 'a.txt': 'a\n' });
    const hook = path.join(p.root, '.git/hooks/post-checkout');
    const own = '#!/usr/bin/env node\nconsole.log("mine");\n';
    fs.writeFileSync(hook, own, { mode: 0o755 });
    const result = await installIndexRefreshHooks({ projectRoot: p.root });
    expect(result).toMatchObject({ installed: 2, skipped: 1 });
    expect(fs.readFileSync(hook, 'utf8')).toBe(own);
  });

  it('a hook that names Git for Windows sh.exe is a shell script', async () => {
    const p = project({ 'a.txt': 'a\n' });
    fs.writeFileSync(path.join(p.root, '.git/hooks/post-checkout'), '#!C:/Program Files/Git/usr/bin/sh.exe\necho mine\n', { mode: 0o755 });
    expect(await installIndexRefreshHooks({ projectRoot: p.root })).toMatchObject({ installed: 3 });
  });

  it('plan-update lists non-ASCII changes relative to a root below the work tree', () => {
    const p = project({ 'app/src/đơn-hàng.js': 'export const a = 1;\n' });
    const commit = p.git('rev-parse', 'HEAD').trim();
    p.put('app/src/đơn-hàng.js', 'export const a = 2;\n');
    p.put('app/src/mới.js', 'export const c = 1;\n');
    p.put('doc.md', `---\ncommit: ${commit}\n---\nbody\n`);
    const plan = planUpdate(path.join(p.root, 'doc.md'), { root: path.join(p.root, 'app') });
    expect([...plan.changedSample].sort()).toEqual(['src/mới.js', 'src/đơn-hàng.js']);
  });

  it('triage quotes the test path and offers nothing for the npm init placeholder (L2-09 / L2-10)', () => {
    const test = 'tests/my dir/(group)/$id/a.test.js';
    const files = {
      'src/a.js': 'export function invoiceText() {}\n',
      [test]: "import { invoiceText } from '../../../../src/a.js';\ninvoiceText();\n",
    };
    const line = (script) => project({ ...files, 'package.json': JSON.stringify({ scripts: { test: script } }) })
      .cli('triage', 'invoiceText returns the wrong text').stdout.split('\n').find((l) => l.startsWith('test:'));
    expect(line('node --test')).toBe(`test: npm test -- '${test}'`);
    expect(line('echo "Error: no test specified" && exit 1')).toContain('test: none');
  });
});
