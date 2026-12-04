#!/usr/bin/env node
// security-scan-bench.mjs — measures `/ukit:security` scan cost on synthetic small/medium/large projects.
// Offline (no network, no tool acquisition) so numbers reflect UKit's own discovery/builtin providers/cache,
// not internet latency. Each size: cold scan, warm (cache) scan, --changed scan after a 1-file edit.
// Reports wall time and peak RSS of the child process (macOS/Linux via /usr/bin/time when available).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(import.meta.dirname, '../..');
const CLI = path.join(ROOT, 'template_project/.claude/ukit/security/security.mjs');
const SIZES = { small: 50, medium: 800, large: 6000 };

function makeProject(files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'sec-bench-')));
  const git = (...a) => spawnSync('git', a, { cwd: root, stdio: 'ignore', timeout: 60_000 });
  git('init', '-q'); git('config', 'user.email', 'b@b'); git('config', 'user.name', 'b');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'bench', version: '1.0.0', dependencies: { express: '4.18.2' } }));
  fs.writeFileSync(path.join(root, 'Dockerfile'), 'FROM node:22\nUSER node\n');
  for (let i = 0; i < files; i++) {
    const dir = path.join(root, 'src', `m${i % 40}`); fs.mkdirSync(dir, { recursive: true });
    const body = i % 97 === 0 ? 'export const f = (q) => eval(q);\n' : `export function f${i}(a) {\n  return a + ${i};\n}\n`;
    fs.writeFileSync(path.join(dir, `f${i}.js`), body.repeat(1 + (i % 5)));
  }
  git('add', '-A'); git('commit', '-qm', 'init');
  return root;
}

function timed(args, cwd) {
  const gnu = process.platform === 'linux' ? ['-v'] : ['-l'];
  const useTime = fs.existsSync('/usr/bin/time');
  const cmd = useTime ? '/usr/bin/time' : process.execPath;
  const argv = useTime ? [...gnu, process.execPath, CLI, ...args] : [CLI, ...args];
  const t0 = process.hrtime.bigint();
  const r = spawnSync(cmd, argv, { cwd, encoding: 'utf8', env: { ...process.env, HOME: cwd + '-home' }, maxBuffer: 64 << 20, timeout: 600_000 });
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  let rssMb = null;
  const mac = /(\d+)\s+maximum resident set size/.exec(r.stderr || ''); const lin = /Maximum resident set size \(kbytes\):\s*(\d+)/.exec(r.stderr || '');
  if (mac) rssMb = Number(mac[1]) / 1048576; else if (lin) rssMb = Number(lin[1]) / 1024;
  return { ms: Math.round(ms), rssMb: rssMb == null ? null : Math.round(rssMb), exit: r.status };
}

const rows = [];
for (const [name, n] of Object.entries(SIZES)) {
  const root = makeProject(n); fs.mkdirSync(root + '-home', { recursive: true });
  const flags = ['--offline', '--no-acquire', '--json'];
  const cold = timed(['scan', ...flags], root);
  const warm = timed(['scan', ...flags], root);
  fs.appendFileSync(path.join(root, 'src/m0/f0.js'), 'export const g = 1;\n');
  const inc = timed(['scan', '--changed', ...flags], root);
  rows.push({ size: name, files: n, cold, warm, changed: inc });
  fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(root + '-home', { recursive: true, force: true });
}
const fmt = (x) => `${x.ms} ms / ${x.rssMb ?? '?'} MB (exit ${x.exit})`;
console.log('| size | files | cold scan | warm (cache) | --changed |\n|---|---|---|---|---|');
for (const r of rows) console.log(`| ${r.size} | ${r.files} | ${fmt(r.cold)} | ${fmt(r.warm)} | ${fmt(r.changed)} |`);
if (process.argv.includes('--json')) console.log(JSON.stringify(rows));
