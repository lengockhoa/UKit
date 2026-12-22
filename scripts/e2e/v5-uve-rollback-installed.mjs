#!/usr/bin/env node
// Repo-only live harness: can a project that verified with this UKit go back to the published predecessor, and forward again?
// Two real installs (npm pack of the COMMITTED tree; the predecessor from the registry) take turns on ONE disposable project
// and HOME. After every switch the engine then installed must pass the healthy tree and must fail a planted defect, although
// the state on disk was written by the other version.
//   node scripts/e2e/v5-uve-rollback-installed.mjs --out <json> [--previous <version>]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRODUCT } from './v5-uve-language-installed.mjs';
import { redactDeep } from './v5-director-playbook-live.mjs';
import { redactEvidence } from './registry-consumer.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const opt = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-roll-'))); const HOME = path.join(W, 'home'); const root = path.join(W, 'workforce');
const prefix = { previous: path.join(W, 'previous'), candidate: path.join(W, 'candidate') };
for (const d of [path.join(HOME, '.codex'), root, ...Object.values(prefix)]) fs.mkdirSync(d, { recursive: true });
const envOf = (side) => ({ PATH: `${path.join(prefix[side], 'bin')}${path.delimiter}${process.env.PATH}`, HOME, USERPROFILE: HOME, CODEX_HOME: path.join(HOME, '.codex'), CLAUDE_CONFIG_DIR: path.join(HOME, '.claude'), npm_config_cache: path.join(W, 'npm'), npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false', LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR ?? os.tmpdir() });
const sh = (side, cmd, args, o = {}) => spawnSync(cmd, args, { cwd: root, env: envOf(side), encoding: 'utf8', timeout: 600_000, maxBuffer: 256 << 20, input: '', ...o });
const must = (label, r) => { if (r.status !== 0) throw new Error(`${label}: exit ${r.status} ${(r.stderr || r.stdout || '').slice(-800)}`); return r; };
const commit = must('head', sh('candidate', 'git', ['rev-parse', 'HEAD'], { cwd: REPO })).stdout.trim();
const src = path.join(W, 'src'); fs.mkdirSync(src);
must('archive', sh('candidate', 'git', ['archive', '-o', path.join(W, 'src.tar'), commit], { cwd: REPO })); must('untar', sh('candidate', 'tar', ['-xf', path.join(W, 'src.tar'), '-C', src]));
must('pack', sh('candidate', 'npm', ['pack', src, '--pack-destination', W, '--silent'], { cwd: W })); const tgz = path.join(W, fs.readdirSync(W).find((f) => f.endsWith('.tgz')));
const wanted = opt('--previous', 'latest');
must('install candidate', sh('candidate', 'npm', ['install', '-g', '--prefix', prefix.candidate, tgz], { cwd: W }));
must('install previous', sh('previous', 'npm', ['install', '-g', '--prefix', prefix.previous, `@ngockhoale/ukit@${wanted}`], { cwd: W }));
const version = Object.fromEntries(Object.keys(prefix).map((s) => [s, must('version', sh(s, 'ukit', ['--version'])).stdout.trim()]));

for (const [rel, text] of Object.entries(PRODUCT)) { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text.replace('Math.floor(hours / HOURS_PER_DAY)', 'hours / HOURS_PER_DAY')); }
const nm = path.join(REPO, 'node_modules'); fs.mkdirSync(path.join(root, 'node_modules'));
for (const n of fs.readdirSync(nm)) if (!['.vite', '.cache', 'left-lib'].includes(n) && fs.statSync(path.join(nm, n)).isDirectory()) fs.symlinkSync(fs.realpathSync(path.join(nm, n)), path.join(root, 'node_modules', n));
for (const a of [['init', '-q'], ['config', 'user.email', 'a@example.invalid'], ['config', 'user.name', 'x']]) sh('candidate', 'git', a);

const cli = path.join(root, '.claude/ukit/index/test-batches.mjs'); const file = path.join(root, 'src/manday.js'); const healthy = fs.readFileSync(file, 'utf8');
const state = path.join(root, '.ukit/storage/test-batches');
const count = (d) => { try { return fs.readdirSync(d, { recursive: true }).filter((f) => String(f).endsWith('.json')).length; } catch { return 0; } };
const line = (out, n) => out.split('\n').find((l) => l.startsWith(`${n}:`)) ?? null;
const run = (side, ...a) => { const t0 = Date.now(); const r = sh(side, process.execPath, [cli, 'run', '--changed', ...a]); const out = r.stdout + r.stderr;
  return { exit: r.status, verdict: /\[test-batches\] (PASS|FAIL|[A-Z_-]+)/.exec(out)?.[1] ?? null, failed: line(out, 'Failed'), reused: line(out, 'Valid reusable evidence'), namesDefect: /tests\/manday\.test\.js/.test(out), crashed: /SyntaxError|TypeError|ReferenceError|at file:\/\//.test(r.stderr), ms: Date.now() - t0, tail: out.trim().split('\n').slice(-3).join('\n') }; };
const steps = [];
for (const [i, side] of ['previous', 'candidate', 'previous', 'candidate'].entries()) {
  const before = count(state);
  const ins = sh(side, 'ukit', ['install']);
  const engine = crypto.createHash('sha256').update(fs.readFileSync(cli)).digest('hex');
  const shipped = crypto.createHash('sha256').update(fs.readFileSync(path.join(prefix[side], 'lib/node_modules/@ngockhoale/ukit/template_project/.claude/ukit/index/test-batches.mjs'))).digest('hex');
  if (i === 0) { sh(side, 'git', ['add', '-A']); must('commit', sh(side, 'git', ['commit', '-qm', 'base'])); }
  const green = run(side); const again = run(side);
  fs.writeFileSync(file, healthy.replace('hours / HOURS_PER_DAY', 'hours * HOURS_PER_DAY')); const red = run(side);
  fs.writeFileSync(file, healthy); const back = run(side);
  steps.push({ step: i + 1, side, version: version[side], install: { exit: ins.status, tail: (ins.stdout + ins.stderr).trim().split('\n').slice(-3).join('\n') }, engineIsThisVersion: engine === shipped, engineSha256: engine, stateFilesBefore: before, stateFilesAfter: count(state), green, again, red, back });
  console.log(JSON.stringify(steps.at(-1)));
}
const rec = { kind: 'uve-rollback-installed', schema: 1, date: new Date().toISOString(), command: `node scripts/e2e/v5-uve-rollback-installed.mjs --previous ${wanted}`, platform: `${process.platform}-${process.arch}`, node: process.version,
  candidate: { commit, version: version.candidate, integrity: `sha512-${crypto.createHash('sha512').update(fs.readFileSync(tgz)).digest('base64')}` }, previous: { version: version.previous, source: 'npm registry' }, steps };
fs.writeFileSync(path.resolve(opt('--out', 'uve-rollback.json')), redactEvidence(`${JSON.stringify(redactDeep(rec, { root: W }), null, 1)}\n`));
fs.rmSync(W, { recursive: true, force: true });
