// b48 lane 5: one platform/runtime cell of the installed product. Standalone on purpose (no repo imports) so the same file
// runs under any Node, in a bare container, against a packed UKit:
//   node l5-platform-cell.mjs <ukit.tgz> <expected prebuild key> <empty workdir>
// It installs the tarball with npm, runs `ukit install` in a fresh consumer and reports what that consumer really did as
// one JSON line; exit 0 only when every property below held. Nothing here is simulated except `injected`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const [tgz, expected, work] = process.argv.slice(2);
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const [home, prefix, root] = ['home', 'prefix', 'project'].map((d) => { const p = path.join(work, d); fs.mkdirSync(p, { recursive: true }); return p; });
const env = { PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH}`, HOME: home, CODEX_HOME: `${home}/.codex`, CLAUDE_PROJECT_DIR: root, npm_config_prefix: prefix, npm_config_cache: `${work}/cache`, npm_config_update_notifier: 'false', TMPDIR: work };
const run = (cmd, args, o = {}) => spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8', maxBuffer: 1e9, timeout: 300_000, ...o });
const must = (label, r) => { if (r.status !== 0) throw new Error(`${label}: ${r.status} ${String(r.stderr).slice(-600)}`); return r.stdout; };

must('npm install', run('npm', ['install', '-g', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund', tgz]));
const pkg = path.join(prefix, 'lib/node_modules/@ngockhoale/ukit');
const ukit = (...args) => run(path.join(prefix, 'bin/ukit'), args);
fs.mkdirSync(`${root}/src`);
fs.writeFileSync(`${root}/package.json`, '{"name":"consumer","type":"module"}');
for (let i = 0; i < 260; i += 1) fs.writeFileSync(`${root}/src/m${i}.js`, `import { f0 } from './m0.js';\r\n/* "q" é */ export function g${i}(a) { return 'a//b' + a; } // tail 😀\nexport const f${i} = f0;\n/* ${'plain words about nothing\n'.repeat(200)} */\n`); // 260 files of 5 KB: from this size the shipped rule picks native without an override
spawnSync('git', ['init', '-q'], { cwd: root });
must('ukit install', ukit('install'));

const dir = `${root}/.claude/ukit/native`; const manifest = json(`${dir}/manifest.json`);
fs.writeFileSync(`${work}/observe.mjs`, `import cp from 'node:child_process';import fs from 'node:fs';import { syncBuiltinESMExports } from 'node:module';
const log = (o) => fs.appendFileSync(process.env.OBS, JSON.stringify(o) + '\\n'); const real = cp.spawn;
cp.spawn = (c, a, o) => { const p = real(c, a, o); if (!/ukit-native/.test(c)) return p; let op; const end = p.stdin.end.bind(p.stdin);
  p.stdin.end = (b) => { op = JSON.parse(b).op; return end(b); }; p.on('close', (code) => log({ op, code })); return p; }; syncBuiltinESMExports();
const d = process.dlopen; process.dlopen = function (...a) { log({ addon: true }); return d.apply(this, a); };`);
const build = (extra = {}) => {
  const OBS = `${work}/obs.jsonl`; for (const p of [OBS, `${root}/.cache/index`]) fs.rmSync(p, { recursive: true, force: true });
  must('index', run(process.execPath, ['--import', pathToFileURL(`${work}/observe.mjs`).href, `${root}/.claude/ukit/index/build-index.mjs`], { env: { ...env, OBS, ...extra } }));
  const h = crypto.createHash('sha256');
  for (const f of ['symbols', 'imports', 'calls', 'files', 'tests-map', 'relations']) h.update(JSON.stringify(json(`${root}/.cache/index/${f}.json`), (k, v) => (/generatedAt|mtime|builtAt|updatedAt/i.test(k) ? undefined : v)));
  const log = fs.existsSync(OBS) ? fs.readFileSync(OBS, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { ops: log.filter((l) => l.op).map((l) => `${l.op}:${l.code}`), addons: log.filter((l) => l.addon).length, index: h.digest('hex') };
};
const js = build({ UKIT_NATIVE: '0' }); const native = build();
const keep = fs.readFileSync(`${dir}/manifest.json`);
fs.writeFileSync(`${dir}/manifest.json`, JSON.stringify({ ...manifest, platform: 'other-cpu' })); const foreign = build(); fs.writeFileSync(`${dir}/manifest.json`, keep);

// adapters: what each host reads from this install, driven with the same prompt
const prompt = 'Fix the crash in src/m1.js when the argument is empty';
const submit = json(`${root}/.claude/settings.json`).hooks.UserPromptSubmit[0].hooks[0].command;
const claude = run('sh', ['-c', submit], { input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's1', cwd: root, prompt }) });
const capture = ukit('mission', 'capture', prompt); const restore = ukit('mission', 'restore');
const doctor = ukit('doctor').stdout; const ticked = (re) => doctor.split('\n').some((l) => /✓/.test(l) && re.test(l));
const adapters = {
  claude: claude.status === 0 && /debugging-toolkit|bug-fix/.test(claude.stdout),
  codex: capture.status === 0 && restore.stdout.includes('src/m1.js') && fs.readFileSync(`${root}/AGENTS.md`, 'utf8').includes('ukit mission capture') && ticked(/Codex fallback present/),
  omp: fs.readdirSync(`${root}/.omp/hooks/pre`).length > 0 && ticked(/omp bridge session_start order/),
};
const bash = (process.env.PATH ?? '').split(path.delimiter).some((d) => fs.existsSync(path.join(d, 'bash')));
const packaged = json(`${pkg}/prebuilds/manifest.json`).targets[expected];
const result = {
  status: 'PASS', cell: expected, node: process.version, tarballSha256: sha(tgz), version: json(`${pkg}/package.json`).version,
  target: manifest.target, binary: sha(`${dir}/${process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native'}`),
  live: { nativeOps: native.ops, jsOps: js.ops, sameIndex: native.index === js.index, addonLoads: native.addons + js.addons, bash, doctorNamesMissingBash: /bash on PATH \(warning\)/.test(doctor), adapters },
  injected: { foreignPlatformOps: foreign.ops, sameIndex: foreign.index === js.index },
};
const ok = result.target === expected && result.binary === packaged?.sha256 && native.ops.includes('strip:0') && !js.ops.length && !foreign.ops.length
  && result.live.sameIndex && result.injected.sameIndex && adapters.codex && adapters.omp
  && adapters.claude === bash && result.live.doctorNamesMissingBash === !bash; // without bash the shell hooks cannot run; doctor must say so
if (!ok) result.status = 'FAIL';
console.log(JSON.stringify(result));
// the line a bounded record keeps
console.log(`${result.status} ${result.target} node ${process.version} package ${result.tarballSha256.slice(0, 12)} binary ${result.binary.slice(0, 12)}; live: native index = JavaScript index, bash ${bash}, adapters ${Object.keys(adapters).filter((k) => adapters[k]).join('+')}; injected: foreign-platform manifest`);
process.exit(ok ? 0 : 1);
