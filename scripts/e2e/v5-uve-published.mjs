#!/usr/bin/env node
// Does the package on npm carry the verification engine, and does it work in a project right after `ukit install`?
//   node scripts/e2e/v5-uve-published.mjs --spec @ngockhoale/ukit@<v> | <file.tgz> --out <record.json>
// Everything happens in one new temporary folder with its own HOME and npm prefix; it is removed at the end.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const arg = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const spec = arg('--spec'); const out = arg('--out');
if (!spec || !out) { console.error('usage: v5-uve-published.mjs --spec <package@version|tgz> --out <record.json>'); process.exit(2); }

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-uve-pub-')));
const home = path.join(base, 'home'); const prefix = path.join(base, 'prefix'); const proj = path.join(base, 'proj');
for (const d of [home, prefix, path.join(proj, 'src'), path.join(proj, 'tests')]) fs.mkdirSync(d, { recursive: true });
const env = { PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}`, HOME: home, USERPROFILE: home, TMPDIR: base, CODEX_HOME: path.join(home, '.codex'),
  UKIT_CODEX_PLUGIN: 'off', npm_config_prefix: prefix, npm_config_cache: path.join(base, 'cache'), npm_config_update_notifier: 'false', npm_config_audit: 'false', npm_config_fund: 'false' };
const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: proj, env, encoding: 'utf8', timeout: 300_000, maxBuffer: 64e6 }); return { status: r.status, out: `${r.stdout ?? ''}`, err: `${r.stderr ?? ''}` }; };
const must = (r, what) => { if (r.status !== 0) throw new Error(`${what}: exit ${r.status} ${(r.err || r.out).slice(-600)}`); return r; };
const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const put = (f, text) => fs.writeFileSync(path.join(proj, f), text);
const NAMES = ['add', 'sub', 'mul', 'div'];

try {
  put('package.json', JSON.stringify({ name: 'sample', version: '1.0.0', type: 'module', private: true, scripts: { test: 'vitest run' } }, null, 2));
  put('.gitignore', 'node_modules\n');
  for (const n of NAMES) {
    put(`src/${n}.js`, `export const ${n} = 1;\n`);
    put(`tests/${n}.test.js`, `import { expect, test } from 'vitest';\nimport { ${n} } from '../src/${n}.js';\ntest('${n}', () => { expect(${n}).toBeTruthy(); });\n`);
  }
  must(run('git', ['init', '-q']), 'git init');
  must(run('npm', ['install', '-D', '--prefix', proj, 'vitest@3']), 'npm install vitest');
  must(run('npm', ['install', '-g', '--ignore-scripts', spec]), 'npm install');
  const pkg = path.join(prefix, 'lib/node_modules/@ngockhoale/ukit');
  const version = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  must(run('ukit', ['install', '--tools=claude']), 'ukit install');
  const git = ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'];
  must(run('git', ['add', '-A']), 'git add'); must(run('git', [...git, 'commit', '-qm', 'start']), 'git commit');
  const entry = '.claude/ukit/index/test-batches.mjs';
  const batches = (...args) => { const r = run(process.execPath, [entry, ...args, '--json']); let body = null; try { body = JSON.parse(r.out); } catch { /* shown below */ } return { exit: r.status, body, tail: (r.err || r.out).slice(-400) }; };
  must(run(process.execPath, ['.claude/ukit/index/refresh-index.mjs']), 'index');
  const full = batches('run');
  put('src/mul.js', 'export const mul = 2;\n'); must(run(process.execPath, ['.claude/ukit/index/refresh-index.mjs']), 'index');
  const changed = batches('run', '--changed');
  put('src/mul.js', 'export const mul = 0;\n'); must(run(process.execPath, ['.claude/ukit/index/refresh-index.mjs']), 'index');
  const broken = batches('run', '--changed');
  const seen = (r) => ({ exit: r.exit, verdict: r.body?.verdict ?? null, counts: r.body?.counts ?? null, status: Object.fromEntries(Object.entries(r.body?.plan?.files ?? {}).map(([f, v]) => [f, v.status])), why: Object.fromEntries(Object.entries(r.body?.plan?.files ?? {}).map(([f, v]) => [f, v.reasons ?? []])), ...(r.body?.counts ? {} : { tail: r.tail }) });
  const native = path.join(proj, '.claude/ukit/native');
  const record = { kind: 'ukit-v5-uve-published', spec: path.basename(spec), version, recordedAt: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, node: process.version,
    entryPoints: Object.fromEntries(['uve.mjs', 'test-batches.mjs', 'lib/native.mjs'].map((f) => [f, sha(path.join(proj, '.claude/ukit/index', f)) === sha(path.join(pkg, 'template_project/.claude/ukit/index', f))])),
    native: { target: JSON.parse(fs.readFileSync(path.join(native, 'manifest.json'), 'utf8')).target, sha256: sha(path.join(native, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native')) },
    full: seen(full), changed: seen(changed), broken: seen(broken) };
  fs.writeFileSync(out, `${JSON.stringify(record, null, 1)}\n`);
  console.log(JSON.stringify(record, null, 1));
} finally { fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
