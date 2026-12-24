#!/usr/bin/env node
// Repo-only: what a real npmjs consumer gets, recorded as raw observations (tests/trace/b48/l4-registry-journey*.test.js
// judge them against docs/release/evidence/v5-b48-l4-registry-expectations.json). Every install uses the public registry
// with its own prefix, HOME, CODEX_HOME and npm cache and a PATH that holds only node, npm, git and base system tools
// (no compiler, no Rust). Modes: "live-registry" (public npmjs), "live-cli" (installed CLI), "controlled" (a condition
// set up by this harness). Nothing is published.
// Usage: node scripts/e2e/v5-b48-registry-journey.mjs --out <json> [--only state,fresh,native,update,claims,candidate,cost] [--keep]
import { spawnSync, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { redactEvidence } from './registry-consumer.mjs';
import { PKG, META, sha256, sriOf, readJson, readText, exists, walk, mkWorld, envFor, sh, globalPkgDir, globalVersion, projectVersion, mkProject, tree, changedPaths, prompt } from './lib/update-world.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2); const opt = (n, d = null) => { const i = argv.indexOf(n); return i < 0 ? d : argv[i + 1]; };
const ONLY = (opt('--only') || 'state,fresh,native,update,claims,candidate,cost').split(','); const OUT = opt('--out');
const FROM = '5.2.81'; const TARGET = '5.2.83';
const BASE = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rj-')));
const rec = { kind: 'ukit-v5-b48-registry-journey', startedAt: new Date().toISOString(), scenarios: {} };
const cap = (s, n = 1200) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}...[+${t.length - n}]` : t; };
const say = (m) => console.error(`[registry +${((Date.now() - Date.parse(rec.startedAt)) / 1000).toFixed(0)}s] ${m}`);
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)]; const stats = (a) => ({ n: a.length, median: median(a), min: Math.min(...a), max: Math.max(...a) });

// A consumer PATH: named tools only. /usr/bin and /bin are not on it, so cc, clang, make, cargo and rustc cannot be reached.
const TOOLS = ['node', 'npm', 'npx', 'git', 'sh', 'bash', 'env', 'uname', 'tar', 'cat', 'ls', 'mkdir', 'rm', 'cp', 'mv', 'dirname', 'basename', 'sed', 'grep', 'ps', 'which', 'chmod', 'ln', 'readlink', 'head', 'tail', 'tr', 'cut', 'sort', 'wc', 'date', 'sleep', 'touch', 'find', 'xargs', 'awk', 'id', 'hostname'];
const toolDir = path.join(BASE, 'tools'); fs.mkdirSync(toolDir);
for (const t of TOOLS) { const p = String(spawnSync('/bin/sh', ['-c', `command -v ${t}`], { timeout: 120_000, encoding: 'utf8' }).stdout).trim(); if (p.startsWith('/')) fs.symlinkSync(fs.realpathSync(p), path.join(toolDir, t)); }
const cenv = (w, extra = {}) => { const e = envFor(w, extra); e.PATH = [path.join(w.prefix, 'bin'), toolDir].join(path.delimiter); return e; };
const world = (name) => { const w = mkWorld(BASE, name); w.cache = path.join(w.root, 'cache'); fs.mkdirSync(w.cache); return w; };
const run = (w, cmd, args, { cwd = w.root, env = {}, mode = 'live-cli', n = 700 } = {}) => { const r = sh(cmd, args, { cwd, env: cenv(w, env), timeout: 600000 }); return { command: [cmd, ...args].join(' '), mode, exit: r.exit, ms: r.ms, out: cap(r.out, n), raw: r.out, stdout: r.stdout }; };
const ob = ({ raw, stdout, ...r }) => r;
const npmI = (w, spec) => run(w, 'npm', ['install', '-g', spec, '--no-audit', '--no-fund'], { mode: 'live-registry' });
const files = (dir, skip = /^node_modules\//) => Object.fromEntries(walk(dir).map((f) => path.relative(dir, f).split(path.sep).join('/')).filter((f) => !skip.test(f)).map((f) => [f, sha256(fs.readFileSync(path.join(dir, f)))]));
const diff = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]).sort();
const untar = (tgz, name) => { const d = path.join(BASE, name); fs.mkdirSync(d); execFileSync('tar', ['-xzf', tgz, '-C', d], { timeout: 120_000 }); return path.join(d, 'package'); };
const pull = (w, v) => { const r = run(w, 'npm', ['pack', `${PKG}@${v}`, '--json', '--pack-destination', w.root], { mode: 'live-registry' }); const f = path.join(w.root, `ngockhoale-ukit-${v}.tgz`); return { r: { ...ob(r), out: cap(r.out, 60) }, file: f }; };
let published;
const publishedPkg = () => { if (!published) { const w = world('pull'); const p = pull(w, TARGET); const buf = fs.readFileSync(p.file); published = { pull: p.r, sri: sriOf(buf), bytes: buf.length, dir: untar(p.file, 'published') }; } return published; };
const fakeHost = (w, name, body) => { fs.writeFileSync(path.join(BASE, name), body); return path.join(BASE, name); };

// ---------------------------------------------------------------- scenarios
function state() {
  const w = world('state'); const v = (...a) => run(w, 'npm', ['view', ...a], { mode: 'live-registry' }); const o = {};
  const tags = v(PKG, 'dist-tags', '--json'); o.distTags = { ...ob(tags), value: JSON.parse(tags.stdout) };
  const dist = v(`${PKG}@${TARGET}`, 'dist', 'version', 'gitHead', '--json'); const j = JSON.parse(dist.stdout); o.served = { command: dist.command, mode: dist.mode, exit: dist.exit, version: j.version, integrity: j.dist.integrity, fileCount: j.dist.fileCount, gitHeadPublished: j.gitHead ?? null };
  const cand = readJson(path.join(REPO, 'package.json')).version; const miss = v(`${PKG}@${cand}`, 'version'); o.candidate = { version: cand, ...ob(miss), code: /\bE404\b/.exec(miss.raw)?.[0] ?? null };
  const P = publishedPkg(); o.tarball = { ...P.pull, sri: P.sri, bytes: P.bytes, equalsRegistry: P.sri === j.dist.integrity };
  const tag = execFileSync('git', ['rev-parse', `v${TARGET}^{commit}`], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).trim(); const src = path.join(BASE, 'tag'); fs.mkdirSync(src);
  execFileSync('/bin/sh', ['-c', `git archive ${tag} | tar -x -C "${src}"`], { timeout: 120_000, cwd: REPO }); const a = files(P.dir); const b = files(src);
  o.provenance = { tag: `v${TARGET}`, commit: tag, tarballFiles: Object.keys(a).length, differentFromTag: Object.keys(a).filter((f) => a[f] !== b[f]) };
  // The package file of every supported target, read from the published tarball: header kind, digest and executable bit.
  const man = readJson(path.join(P.dir, 'prebuilds/manifest.json')); o.targets = Object.fromEntries(Object.keys(man.targets).map((k) => { const f = path.join(P.dir, 'prebuilds', k, k.startsWith('win32') ? 'ukit-native.exe' : 'ukit-native'); if (!exists(f)) return [k, { present: false }]; const x = fs.readFileSync(f); return [k, { file: path.relative(P.dir, f), kind: kindOf(x), bytes: x.length, digestMatchesManifest: sha256(x) === man.targets[k].sha256, executable: Boolean(fs.statSync(f).mode & 0o111) }]; }));
  return o;
}
function kindOf(b) {
  if (b.readUInt32LE(0) === 0xfeedfacf) return `Mach-O ${{ 0x0100000c: 'arm64', 0x01000007: 'x86_64' }[b.readUInt32LE(4)]}`;
  if (b.subarray(0, 4).equals(Buffer.from([0x7f, 0x45, 0x4c, 0x46]))) return `ELF ${{ 62: 'x86_64', 183: 'aarch64' }[b.readUInt16LE(18)]}`;
  if (b.subarray(0, 2).toString() === 'MZ') return `PE ${{ 0x8664: 'x86_64', 0xaa64: 'arm64' }[b.readUInt16LE(b.readUInt32LE(0x3c) + 4)]}`;
  return 'unknown';
}
function fresh() {
  const w = world('fresh'); const P = publishedPkg(); const o = { path: 'node, npm, git and base system tools only' };
  o.compilers = Object.fromEntries(['cc', 'gcc', 'clang', 'c++', 'make', 'cargo', 'rustc', 'cmake', 'python3', 'xcrun'].map((c) => [c, run(w, 'sh', ['-c', `command -v ${c}`]).exit === 0]));
  o.install = ob(npmI(w, `${PKG}@${TARGET}`)); const dir = globalPkgDir(w); o.version = ob(run(w, 'ukit', ['--version'])); const a = files(dir); const b = files(P.dir);
  o.package = { files: Object.keys(a).length, differentFromTarball: diff(a, b), lockIntegrity: readJson(path.join(w.prefix, 'lib/node_modules/.package-lock.json'))?.packages?.[`node_modules/${PKG}`]?.integrity ?? null };
  const p = mkProject(w, 'app'); o.projectInstall = ob(run(w, 'ukit', ['install'], { cwd: p })); o.projectVersion = projectVersion(p); o.doctor = ob(run(w, 'ukit', ['doctor'], { cwd: p }));
  o.index = ob(run(w, 'node', ['.claude/ukit/index/build-index.mjs'], { cwd: p })); o.query = ob(run(w, 'node', ['.claude/ukit/index/query-index.mjs', 'add'], { cwd: p })); o.route = ob(run(w, 'node', ['.claude/ukit/index/route-task.mjs', 'fix the failing add test in a.js'], { cwd: p }));
  o.hook = prompt(w, p, 'reg-1', 'fix the failing add test in a.js').map((h) => ({ exit: h.exit, out: cap(h.out, 300) }));
  const before = tree(p); const again = run(w, 'ukit', ['install'], { cwd: p }); o.second = { ...ob(again), changed: changedPaths(before, tree(p)) };
  const texts = [...walk(p), ...walk(dir)].filter((f) => { const s = fs.statSync(f, { throwIfNoEntry: false }); return s?.isFile() && s.size < 2e6; }); // a background worker may remove its lock file during the walk
  o.checkoutPathSeen = texts.filter((f) => readText(f).includes(REPO)).map((f) => path.relative(w.root, f));
  o.actualCaller = { ukit: path.relative(w.root, fs.realpathSync(path.join(w.prefix, 'bin/ukit'))), packageVersion: globalVersion(w) };
  FW = { w, p }; return o;
}
let FW;
function native() {
  const { w, p } = FW; const P = publishedPkg(); const o = {}; const nd = path.join(p, '.claude/ukit/native'); const man = readJson(path.join(nd, 'manifest.json')); const bin = path.join(nd, 'ukit-native'); const sha = () => (exists(bin) ? sha256(fs.readFileSync(bin)) : null);
  o.selected = { host: `${process.platform}-${process.arch}`, target: man?.target, version: man?.version, sha: sha(), published: readJson(path.join(P.dir, 'prebuilds/manifest.json')).targets[man?.target]?.sha256, onlyFiles: fs.readdirSync(nd).sort(), packageTargets: Object.keys(readJson(path.join(P.dir, 'prebuilds/manifest.json')).targets) };
  o.binary = ob(run(w, bin, ['--handshake']));
  fs.mkdirSync(path.join(p, 'lib'), { recursive: true }); for (let i = 0; i < 400; i += 1) fs.writeFileSync(path.join(p, 'lib', `m${i}.js`), Array.from({ length: 40 }, (_, k) => `export function fn_${i}_${k}(a) { return a + ${k}; }`).join('\n'));
  sh('git', ['add', '.'], { cwd: p, env: envFor(w) });
  const probe = 'const {pathToFileURL}=await import("node:url");const m=await import(pathToFileURL(process.cwd()+"/.claude/ukit/index/lib/native.mjs"));const d=await m.describeNativeCapability({});const h=await m.nativeHashFiles(process.cwd(),["a.js"]);console.log(JSON.stringify({capability:d,hashedByNative:!!h}))';
  const backend = (env) => { const r = run(w, 'node', ['--input-type=module', '-e', probe], { cwd: p, env }); try { return JSON.parse(r.stdout); } catch { return cap(r.raw, 300); } }; o.backend = { on: backend({}), off: backend({ UKIT_NATIVE: '0' }) };
  const build = (env) => { fs.rmSync(path.join(p, '.cache/index'), { recursive: true, force: true }); return run(w, 'node', ['.claude/ukit/index/build-index.mjs'], { cwd: p, env }); };
  const ask = (env) => ['fn_7_3', 'fn_399_39', 'add'].map((q) => run(w, 'node', ['.claude/ukit/index/query-index.mjs', q], { cwd: p, env }).raw);
  const t = { on: [], off: [] }; const exits = []; for (let i = 0; i < 6; i += 1) { for (const k of i % 2 ? ['off', 'on'] : ['on', 'off']) { const r = build(k === 'off' ? { UKIT_NATIVE: '0' } : {}); t[k].push(r.ms); exits.push(r.exit); if (i === 5) o[`answers_${k}`] = ask(k === 'off' ? { UKIT_NATIVE: '0' } : {}).map((s) => sha256(s)); if (i === 5 && k === 'on') o.answer = cap(ask({})[0], 300); } }
  o.build = { workload: '401 JavaScript files, 16000 functions, index removed before each build, 6 alternating pairs', exits: [...new Set(exits)], on: stats(t.on), off: stats(t.off) };
  const good = sha(); fs.appendFileSync(bin, 'x'); const bad = sha(); o.damaged = { changed: bad !== good, doctor: ob(run(w, 'ukit', ['doctor'], { cwd: p, n: 9000 })), query: ob(run(w, 'node', ['.claude/ukit/index/query-index.mjs', 'fn_7_3'], { cwd: p })), build: ob(build({})), repair: ob(run(w, 'ukit', ['install'], { cwd: p })), repaired: sha() === good };
  // controlled: the same published CLI told that it runs on a host without a prebuild
  const pre = fakeHost(w, 'host.mjs', 'Object.defineProperty(process,"arch",{value:"riscv64"});'); const p2 = mkProject(w, 'other'); const r = run(w, 'ukit', ['install'], { cwd: p2, env: { NODE_OPTIONS: `--import=${pre}` }, mode: 'controlled', n: 6000 });
  o.unsupported = { ...ob(r), line: (r.raw.match(/^.*native backend.*$/m) || [])[0] ?? null, binary: exists(path.join(p2, '.claude/ukit/native/ukit-native')), index: ob(run(w, 'node', ['.claude/ukit/index/build-index.mjs'], { cwd: p2, env: { NODE_OPTIONS: `--import=${pre}` }, mode: 'controlled' })), query: ob(run(w, 'node', ['.claude/ukit/index/query-index.mjs', 'add'], { cwd: p2, mode: 'controlled' })) };
  return o;
}
function update() {
  const w = world('update'); const o = {}; o.install = ob(npmI(w, `${PKG}@${FROM}`)); const p = mkProject(w, 'app'); o.projectInstall = ob(run(w, 'ukit', ['install'], { cwd: p })); o.before = { global: globalVersion(w), project: projectVersion(p) };
  const cm = path.join(p, 'CLAUDE.md'); fs.appendFileSync(cm, '\n## Owner section\nkeep this owner line\n'); const cf = path.join(p, '.ukit/storage/config.json'); const c = readJson(cf); c.router = { ...c.router, model: 'owner-model-x' }; fs.writeFileSync(cf, JSON.stringify(c, null, 2)); fs.writeFileSync(path.join(p, 'owner-private.log'), 'private\n');
  const dead = run(w, 'ukit', ['update'], { cwd: p, env: { 'npm_config_@ngockhoale:registry': 'http://127.0.0.1:9/', npm_config_registry: 'http://127.0.0.1:9/', npm_config_fetch_retries: '0' }, mode: 'controlled' }); o.dead = { ...ob(dead), global: globalVersion(w), project: projectVersion(p), stillRuns: run(w, 'ukit', ['doctor'], { cwd: p }).exit };
  const t0 = tree(p); const up = run(w, 'ukit', ['update'], { cwd: p, mode: 'live-registry', n: 1500 }); const t1 = tree(p); const ch = changedPaths(t0, t1);
  o.update = { ...ob(up), global: globalVersion(w), project: projectVersion(p), changedFiles: ch.length, ownerFilesChanged: ['a.js', '.gitignore', 'owner-private.log'].filter((f) => ch.includes(f)), note: readText(cm).includes('keep this owner line'), setting: readJson(cf)?.router?.model, doctor: run(w, 'ukit', ['doctor'], { cwd: p }).exit, native: readJson(path.join(p, '.claude/ukit/native/manifest.json'))?.version };
  const up2 = run(w, 'ukit', ['update'], { cwd: p, mode: 'live-registry', n: 900 }); o.again = { ...ob(up2), global: globalVersion(w), project: projectVersion(p), changed: changedPaths(t1, tree(p)) };
  o.sameAsFresh = diff(files(globalPkgDir(w)), files(publishedPkg().dir)); return o;
}
let CAND;
function candidate() {
  const o = {}; const commit = execFileSync('git', ['rev-parse', 'HEAD'], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).trim(); const src = path.join(BASE, 'cand-src'); fs.mkdirSync(src); execFileSync('/bin/sh', ['-c', `git archive HEAD | tar -x -C "${src}"`], { timeout: 120_000, cwd: REPO });
  const w = world('cand'); const pk = run(w, 'npm', ['pack', src, '--json', '--ignore-scripts', '--pack-destination', w.root]); const v = readJson(path.join(src, 'package.json')).version; const f = path.join(w.root, `ngockhoale-ukit-${v}.tgz`); const buf = fs.readFileSync(f);
  o.packed = { commit, version: v, exit: pk.exit, sri: sriOf(buf), bytes: buf.length }; rec.candidate = o.packed;
  const w2 = world('cand-reg'); o.fromRegistry = ob(npmI(w2, `${PKG}@${v}`)); o.fromRegistry.code = (/\bE(TARGET|404)\b/.exec(o.fromRegistry.out) || [])[0] ?? null; o.installedFromRegistry = globalVersion(w2);
  o.fromTarball = ob(npmI(w, f)); o.version = ob(run(w, 'ukit', ['--version'])); const p = mkProject(w, 'app'); o.projectInstall = ob(run(w, 'ukit', ['install'], { cwd: p })); o.doctor = run(w, 'ukit', ['doctor'], { cwd: p }).exit; CAND = { w, p, v };
  const bin = path.join(p, '.claude/ukit/native/ukit-native'); const good = sha256(fs.readFileSync(bin)); fs.appendFileSync(bin, 'x'); const doc = run(w, 'ukit', ['doctor'], { cwd: p }); o.damaged = { doctor: { command: doc.command, mode: doc.mode, exit: doc.exit, line: (doc.raw.match(/^.*Native binary.*$/m) || [])[0] ?? null }, repair: ob(run(w, 'ukit', ['install'], { cwd: p })), repaired: sha256(fs.readFileSync(bin)) === good, doctorAfter: run(w, 'ukit', ['doctor'], { cwd: p }).exit };
  return o;
}
function claims() {
  if (!CAND) rec.scenarios.candidate = candidate(); const { w, v } = CAND; const o = {};
  const mk = (name) => { const p = mkProject(w, name); fs.writeFileSync(path.join(p, 'package.json'), JSON.stringify({ name: PKG, version: v })); run(w, 'ukit', ['install'], { cwd: p }); return p; };
  const m = (p, args, env, n = 1600) => run(w, 'ukit', ['mission', '--session', 's1', ...args], { cwd: p, env, n });
  const p = mk('ship'); m(p, ['capture', `Publish ${PKG}@${v} to npm latest and prove a consumer install and ukit update work.`]);
  const closing = () => { const r = m(p, ['close-check'], {}, 2500); return { exit: r.exit, codes: [...new Set(r.raw.match(/\brelease-(?:receipt|registry-proof|consumer-proof)-missing\b/g) || [])], out: r.out }; };
  fs.writeFileSync(path.join(p, 'plan.json'), JSON.stringify({ objective: 'ship it', milestones: [{ id: 'M1', title: 'publish and prove' }] })); o.setup = [ob(m(p, ['plan', 'set', 'plan.json'])), ob(m(p, ['plan', 'candidate', rec.candidate.commit, v]))];
  const reply = (text) => { const f = path.join(p, 'reply.txt'); fs.writeFileSync(f, text); const r = m(p, ['reply-check', '--owner-report', '--file', 'reply.txt'], {}, 1200); return { exit: r.exit, flagged: /unobserved-release-claim/.test(r.raw), out: r.out }; };
  const REPORT = `Đã làm: bản sửa đã publish lên npm ${PKG}@${v}.\nĐã kiểm chứng: cài thử thành công.\nCần làm thêm: không có.`; o.stages = {};
  o.stages.packagedOnly = { ...closing(), reply: reply(REPORT) };
  m(p, ['plan', 'intent', 'pub1', `npm publish ${PKG}@${v}`, `${PKG}@${v}`]); o.stages.intentOnly = { ...closing(), reconcile: ob(m(p, ['plan', 'reconcile'])), next: ob(m(p, ['plan', 'show'])) };
  o.offline = ob(m(p, ['plan', 'reconcile', '--version', v], { npm_config_registry: 'http://127.0.0.1:9/', 'npm_config_@ngockhoale:registry': 'http://127.0.0.1:9/', npm_config_fetch_retries: '0' }));
  m(p, ['plan', 'receipt', 'pub1', 'success', 'npm-exit-0']); o.stages.receiptOnly = { ...closing(), reply: reply(REPORT) };
  m(p, ['plan', 'release', v, 'latest', rec.candidate.commit]); o.recordWithoutRegistry = ob(m(p, ['plan', 'reconcile', '--version', v])); o.stages.recordUnverified = closing();
  m(p, ['plan', 'release', v, 'latest', rec.candidate.commit, '--verified-ref', 'verify-release-post-publish-exit-0']); o.stages.registryProof = { ...closing(), reply: reply(REPORT) };
  m(p, ['plan', 'release', v, 'latest', rec.candidate.commit, '--verified-ref', 'verify-release-post-publish-exit-0', '--consumer-ref', 'registry-consumer-exit-0']); o.stages.consumerProof = closing();
  const q = mk('served'); m(q, ['capture', `Publish ${PKG}@${TARGET} to npm.`]); fs.writeFileSync(path.join(q, 'plan.json'), JSON.stringify({ objective: 'ship the earlier version', milestones: [{ id: 'M1', title: 'publish' }] })); m(q, ['plan', 'set', 'plan.json']); m(q, ['plan', 'intent', 'pub1', `npm publish ${PKG}@${TARGET}`, `${PKG}@${TARGET}`]);
  o.servedReconcile = { ...ob(m(q, ['plan', 'reconcile', '--version', TARGET], {}, 6000)), mode: 'live-registry' }; o.servedDecision = ob(m(q, ['plan', 'reconcile', '--version', TARGET, '--registry-version', TARGET], {}, 6000)); return o;
}

// The same operations timed on the published version and on the candidate, alternating; the registry question is also timed alone.
function cost() {
  if (!FW) rec.scenarios.fresh = fresh(); if (!CAND) rec.scenarios.candidate = candidate(); const N = 6; const o = { samples: N, order: 'alternating' }; const sides = { published: FW.w, candidate: CAND.w }; const P = {};
  const mis = (k, args) => run(sides[k], 'ukit', ['mission', '--session', 's1', ...args], { cwd: P[k], mode: 'live-registry', n: 3000 });
  for (const k of Object.keys(sides)) { const p = P[k] = mkProject(sides[k], 'cost'); fs.writeFileSync(path.join(p, 'package.json'), JSON.stringify({ name: PKG, version: TARGET })); run(sides[k], 'ukit', ['install'], { cwd: p }); mis(k, ['capture', `Publish ${PKG}@${TARGET} to npm.`]); fs.writeFileSync(path.join(p, 'plan.json'), JSON.stringify({ objective: 'ship', milestones: [{ id: 'M1', title: 'publish' }] })); mis(k, ['plan', 'set', 'plan.json']); mis(k, ['plan', 'intent', 'pub1', `npm publish ${PKG}@${TARGET}`, `${PKG}@${TARGET}`]); }
  const ops = { reconcile: (k) => mis(k, ['plan', 'reconcile', '--version', TARGET]), closeCheck: (k) => mis(k, ['close-check']), showPlan: (k) => mis(k, ['plan', 'show']), repeatedInstall: (k) => run(sides[k], 'ukit', ['install'], { cwd: P[k] }) };
  for (const [name, f] of Object.entries(ops)) { const t = { published: [], candidate: [] }; const exits = { published: [], candidate: [] }; const last = {}; for (let i = 0; i < N; i += 1) for (const k of i % 2 ? ['candidate', 'published'] : ['published', 'candidate']) { const r = f(k); t[k].push(r.ms); exits[k].push(r.exit); last[k] = cap(r.out, 1200); } o[name] = { published: { ...stats(t.published), exits: [...new Set(exits.published)] }, candidate: { ...stats(t.candidate), exits: [...new Set(exits.candidate)] }, ...(name === 'reconcile' || name === 'closeCheck' ? { answers: last } : {}) }; }
  const first = []; for (let i = 0; i < N; i += 1) { const p = mkProject(CAND.w, `first${i}`); first.push(run(CAND.w, 'ukit', ['install'], { cwd: p }).ms); } o.firstInstall = stats(first);
  const ask = []; for (let i = 0; i < N; i += 1) ask.push(run(CAND.w, 'npm', ['view', `${PKG}@${TARGET}`, 'version'], { mode: 'live-registry' }).ms); o.registryQuestion = { command: `npm view ${PKG}@${TARGET} version`, ...stats(ask) };
  const probe = "const m=await import(process.argv[1]+'/src/native/prebuilds.js');const fs=await import('node:fs');const a=[];for(let i=0;i<6;i++){fs.rmSync(process.argv[2]+'/.claude/ukit/native',{recursive:true,force:true});for(const s of ['copy','again']){const t=performance.now();const r=await m.installNativePrebuild({packageRoot:process.argv[1],projectRoot:process.argv[2]});a.push([s,r.status,Math.round((performance.now()-t)*10)/10])}}console.log(JSON.stringify(a))";
  const np = run(CAND.w, 'node', ['--input-type=module', '-e', probe, globalPkgDir(CAND.w), P.candidate]); const rows = JSON.parse(np.stdout); o.nativeStep = Object.fromEntries(['copy', 'again'].map((s) => [s, { ...stats(rows.filter((x) => x[0] === s).map((x) => x[2])), status: [...new Set(rows.filter((x) => x[0] === s).map((x) => x[1]))] }]));
  o.packageBytes = { all: walk(globalPkgDir(CAND.w)).reduce((n, f) => n + fs.statSync(f).size, 0), prebuilds: walk(path.join(globalPkgDir(CAND.w), 'prebuilds')).reduce((n, f) => n + fs.statSync(f).size, 0) };
  return o;
}

const FNS = { state, fresh, native, update, candidate, claims, cost }; let code = 0;
try {
  rec.host = { platform: `${process.platform}-${process.arch}`, node: process.version, npm: String(spawnSync('npm', ['--version'], { timeout: 120_000, encoding: 'utf8' }).stdout).trim(), registry: 'https://registry.npmjs.org/', load: os.loadavg()[0] }; rec.headCommit = execFileSync('git', ['rev-parse', 'HEAD'], { timeout: 120_000, cwd: REPO, encoding: 'utf8' }).trim();
  for (const [n, f] of Object.entries(FNS)) if (ONLY.includes(n) || (n === 'fresh' && ONLY.includes('native'))) { if (rec.scenarios[n]) continue; say(n); try { rec.scenarios[n] = f(); } catch (e) { rec.scenarios[n] = { error: cap(e.stack, 900) }; code = 1; } }
} finally {
  rec.finishedAt = new Date().toISOString(); let text = JSON.stringify(rec, null, 1).split(BASE).join('<BASE>').split(REPO).join('<REPO>'); text = redactEvidence(`${text}\n`);
  if (OUT) fs.writeFileSync(OUT, text); else console.log(text);
  if (argv.includes('--keep')) console.error(`kept ${BASE}`); else fs.rmSync(BASE, { recursive: true, force: true, maxRetries: 12, retryDelay: 400 });
}
process.exit(code);
