#!/usr/bin/env node
// Repo-only harness: a first install on this Mac, then a Node.js project with about 10,000 test cases. Packs the COMMITTED tree,
// installs it into an isolated prefix and HOME, and runs the engine with no Rust tool on PATH and with every connection to
// another machine refused by the OS sandbox. A probe inside the same sandbox shows that the refusal is real.
//   node scripts/e2e/v5-uve-node10k-installed.mjs --cases 10000 --out <json>
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeProject } from '../bench/uve-scale-shipped.mjs';
import { redactDeep } from './v5-director-playbook-live.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const opt = (n, d) => { const i = process.argv.indexOf(n); return i < 0 ? d : process.argv[i + 1]; };
const out = path.resolve(opt('--out', 'uve-node10k.json')); const cases = Number(opt('--cases', '10000'));
const W = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'uve-10k-')));
const HOME = path.join(W, 'home'); const prefix = path.join(W, 'prefix'); const root = path.join(W, 'shop'); const bin = path.join(W, 'bin');
const POLICY = '(version 1)(allow default)(deny network-outbound (remote ip "*:*"))(allow network-outbound (remote ip "localhost:*"))';
try {
  for (const d of [path.join(HOME, '.codex'), prefix, root, bin]) fs.mkdirSync(d, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  // only node, the installed ukit and the system directories: no cargo, no rustc
  const env = { PATH: [path.join(prefix, 'bin'), bin, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':'), HOME, CODEX_HOME: path.join(HOME, '.codex'), LANG: 'en_US.UTF-8', TERM: 'dumb', NO_COLOR: '1', TMPDIR: process.env.TMPDIR ?? os.tmpdir() };
  const must = (label, r) => { if (r.status !== 0) throw new Error(`${label}: exit ${r.status} ${(r.stderr || r.stdout || '').slice(-800)}`); return r; };
  const host = (cmd, args, cwd = W) => spawnSync(cmd, args, { cwd, env: { ...process.env, HOME, CODEX_HOME: env.CODEX_HOME, npm_config_cache: path.join(W, 'npm'), npm_config_audit: 'false', npm_config_fund: 'false' }, encoding: 'utf8', timeout: 900_000, maxBuffer: 256 << 20 });
  const commit = must('head', host('git', ['rev-parse', 'HEAD'], REPO)).stdout.trim();
  const src = path.join(W, 'src'); fs.mkdirSync(src); must('archive', host('git', ['archive', '-o', path.join(W, 'src.tar'), commit], REPO)); must('untar', host('tar', ['-xf', path.join(W, 'src.tar'), '-C', src]));
  must('pack', host('npm', ['pack', src, '--pack-destination', W, '--silent']));
  must('npm install', host('npm', ['install', '-g', '--prefix', prefix, path.join(W, fs.readdirSync(W).find((f) => f.endsWith('.tgz')))]));

  const g = makeProject(root, cases);
  const nm = path.join(root, 'node_modules'); if (fs.lstatSync(nm, { throwIfNoEntry: false })?.isSymbolicLink()) fs.unlinkSync(nm); fs.mkdirSync(nm, { recursive: true });
  const shared = fs.realpathSync(path.join(REPO, 'node_modules')); // one link per package: nothing in the project writes into the shared tree
  for (const n of fs.readdirSync(shared)) if (!['.vite', '.cache', 'left-lib'].includes(n) && !fs.existsSync(path.join(nm, n))) fs.symlinkSync(path.join(shared, n), path.join(nm, n));
  const boxed = (cmd, ...args) => { const t0 = Date.now(); const r = spawnSync('/usr/bin/sandbox-exec', ['-p', POLICY, cmd, ...args], { cwd: root, env, encoding: 'utf8', timeout: 3_600_000, maxBuffer: 512 << 20 }); let json = null; try { json = JSON.parse(r.stdout); } catch { /* text output */ } return { status: r.status, ms: Date.now() - t0, json, stdout: r.stdout, stderr: r.stderr }; };
  const probe = "require('node:net').connect({host:'1.1.1.1',port:443}).on('connect',()=>{console.log('connected');process.exit()}).on('error',(e)=>{console.log(e.code);process.exit()})";
  const absent = ['cargo', 'rustc', 'rustup'].map((t) => [t, boxed('/usr/bin/which', t).status !== 0]);
  const network = boxed('node', '-e', probe).stdout.trim();
  for (const a of [['init', '-q'], ['config', 'user.email', 'a@example.invalid'], ['config', 'user.name', 'x']]) must('git', boxed('/usr/bin/git', ...a));
  const install = must('ukit install', boxed('ukit', 'install'));
  boxed('/usr/bin/git', 'add', '-A'); must('commit', boxed('/usr/bin/git', 'commit', '-qm', 'base'));
  const cli = path.join(root, '.claude/ukit/index/test-batches.mjs'); const engine = (...a) => boxed('node', cli, a[0], '--framework', 'vitest', '--json', ...a.slice(1));
  const pick = (r) => ({ exit: r.status, ms: r.ms, verdict: r.json?.verdict ?? null, tests: r.json?.counts ?? null, files: r.json?.plan?.universe ?? null, selection: r.json?.plan?.counts ?? null, authority: r.json?.plan?.authority ?? null, stderr: r.json ? undefined : r.stderr.slice(-600) });
  const first = pick(engine('run', '--changed'));
  const zone = path.join(root, 'src/zone/rate.js');
  fs.writeFileSync(zone, 'export const rate = (n) => n * 3;\n');
  const planned = pick(engine('plan', '--changed'));
  const wrong = engine('run', '--changed');
  const rec = { schema: 1, kind: 'uve-node10k-installed', date: new Date().toISOString(), platform: `${process.platform}-${process.arch}`, os: os.release(), node: process.version,
    candidate: { commit, installed: 'npm pack of the committed tree, npm install -g into an empty prefix, empty HOME and CODEX_HOME; a disposable directory on a developer Mac, not a new machine' },
    sandbox: POLICY, absent: Object.fromEntries(absent), network, load: os.loadavg()[0], project: { generated: 'scripts/bench/uve-scale-shipped.mjs makeProject', cases: cases + g.extraCases, testFiles: g.files },
    ukitInstall: { exit: install.status, ms: install.ms }, first, afterFault: { file: 'src/zone/rate.js', planned, run: { ...pick(wrong), failedFiles: [...new Set((wrong.json?.failedIds ?? []).map((x) => x.split(' > ')[0]))].sort() } } };
  fs.writeFileSync(out, `${JSON.stringify(redactDeep(rec, { root: W }), null, 1)}\n`);
  process.stdout.write(`${JSON.stringify(rec, null, 1)}\n`);
} finally { fs.rmSync(W, { recursive: true, force: true }); }
