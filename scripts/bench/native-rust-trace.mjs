#!/usr/bin/env node
// V5-16 #500 / #407: trace standalone, workspace and mixed-language Rust entry points on REAL cargo fixtures,
// measure native vs JS with the existing scripts/native/bench-*.mjs, CPU-profile the index build, and only then
// record a decision. Everything in the output is measured in this run; anything not measured is "UNKNOWN".
//   node scripts/bench/native-rust-trace.mjs [--out <file>] [--runs N] [--keep] [--skip-bench]
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : def; };
const outFile = opt('--out', null);
const runs = Number(opt('--runs', 7)) || 7;
const keep = argv.includes('--keep');
const skipBench = argv.includes('--skip-bench');
const UNKNOWN = 'UNKNOWN';
// This run is the canonical producer of everything below; each diagnostic observation carries `producedBy: runId`.
const self = fileURLToPath(import.meta.url);
const producer = {
  script: path.relative(repo, self).split(path.sep).join('/'),
  scriptSha256: crypto.createHash('sha256').update(fs.readFileSync(self)).digest('hex'),
  commit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', timeout: 30_000 }).stdout?.trim() || UNKNOWN,
  runId: `native-rust-trace-${crypto.randomUUID()}`,
  startedAt: new Date().toISOString(),
};
const producedBy = producer.runId;
const exe = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
const { prebuildKeyFor } = await import(pathToFileURL(path.join(repo, 'src/native/prebuilds.js')).href);
const hostKey = prebuildKeyFor();
const bin = process.env.UKIT_NATIVE_BIN
  || [path.join(repo, 'native/target/release', exe), hostKey && path.join(repo, 'prebuilds', hostKey, exe)].filter(Boolean).find((p) => fs.existsSync(p));
if (!bin) { console.error('no native binary (prebuild or native/target/release)'); process.exit(1); }

const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 20 * 60 * 1000, ...o });
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const rounded = (n, d = 2) => +Number(n).toFixed(d);
const cargoVersion = sh('cargo', ['--version']).stdout?.trim() || UNKNOWN;

// ---- 1. fixtures (real crates; built and tested with cargo) ---------------------------------------------------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-rust-trace-'));
const put = (root, rel, body) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), body); };
const lib = (fn) => `pub fn ${fn}() -> u32 { 1 }\n#[cfg(test)]\nmod tests { #[test] fn works() { assert_eq!(super::${fn}(), 1); } }\n`;
const fixtures = {
  standalone: {
    root: path.join(tmp, 'standalone'),
    files: {
      'Cargo.toml': '[package]\nname = "solo"\nversion = "0.1.0"\nedition = "2021"\n',
      'src/lib.rs': 'pub mod parser;\n' + lib('top'),
      'src/parser.rs': lib('parse'),
      'src/main.rs': 'fn main() { println!("{}", solo::parser::parse()); }\n',
      'tests/api.rs': '#[test]\nfn api() { assert_eq!(solo::parser::parse(), 1); }\n',
    },
    targets: ['src/parser.rs', 'tests/api.rs'],
    expect: { 'src/parser.rs': 'cargo test -p solo parser', 'tests/api.rs': 'cargo test -p solo --test api' },
  },
  workspace: {
    root: path.join(tmp, 'workspace'),
    files: {
      'Cargo.toml': '[workspace]\nmembers = ["crates/core-lib", "crates/cli-app"]\nresolver = "2"\n',
      'crates/core-lib/Cargo.toml': '[package]\nname = "core-lib"\nversion = "0.1.0"\nedition = "2021"\n',
      'crates/core-lib/src/lib.rs': 'pub mod parser;\n',
      'crates/core-lib/src/parser.rs': lib('parse'),
      'crates/cli-app/Cargo.toml': '[package]\nname = "cli-app"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\ncore-lib = { path = "../core-lib" }\n',
      'crates/cli-app/src/main.rs': 'fn main() { println!("{}", core_lib::parser::parse()); }\n',
      'crates/cli-app/src/args.rs': lib('args'),
    },
    targets: ['crates/core-lib/src/parser.rs', 'crates/cli-app/src/args.rs'],
    expect: { 'crates/core-lib/src/parser.rs': 'cargo test -p core-lib parser', 'crates/cli-app/src/args.rs': 'cargo test -p cli-app args' },
  },
  mixed: {
    root: path.join(tmp, 'mixed'),
    files: {
      'package.json': JSON.stringify({ name: 'mixed-demo', version: '1.0.0', main: 'src/index.js', scripts: { test: 'vitest run' } }, null, 2),
      'src/index.js': 'export const answer = 42;\n',
      'native/Cargo.toml': '[package]\nname = "fastcore"\nversion = "0.1.0"\nedition = "2021"\n',
      'native/src/lib.rs': 'pub mod hash;\n',
      'native/src/hash.rs': lib('h'),
    },
    targets: ['native/src/hash.rs'],
    expect: { 'native/src/hash.rs': 'cargo test -p fastcore --manifest-path native/Cargo.toml hash' },
  },
};
const cargoManifest = { standalone: 'Cargo.toml', workspace: 'Cargo.toml', mixed: 'native/Cargo.toml' };
const sumPassed = (s) => [...s.matchAll(/test result: ok\. (\d+) passed/g)].reduce((a, m) => a + Number(m[1]), 0);

const plan = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/verification-plan.mjs')).href);
const intel = await import(pathToFileURL(path.join(repo, 'template_project/.claude/ukit/index/project-intel.mjs')).href);
const buildIndex = path.join(repo, 'template_project/.claude/ukit/index/build-index.mjs');

const fixtureReport = {};
for (const [name, fx] of Object.entries(fixtures)) {
  for (const [rel, body] of Object.entries(fx.files)) put(fx.root, rel, body);
  put(fx.root, '.gitignore', 'target/\n.cache/\n');
  const manifest = path.join(fx.root, cargoManifest[name]);
  const build = sh('cargo', ['build', '--manifest-path', manifest, ...(name === 'workspace' ? ['--workspace'] : [])]);
  const test = sh('cargo', ['test', '--manifest-path', manifest, ...(name === 'workspace' ? ['--workspace'] : [])]);
  const real = { cargoBuildExit: build.status, cargoTestExit: test.status, cargoTestsPassed: sumPassed(`${test.stdout}\n${test.stderr}`) };

  // Real repos are git repos; the bench scripts and project-intel list files through git.
  sh('git', ['init', '-q'], { cwd: fx.root });
  sh('git', ['add', '-A'], { cwd: fx.root });
  const lockPresent = fs.existsSync(path.join(fx.root, name === 'mixed' ? 'native/Cargo.lock' : 'Cargo.lock'));
  const verification = {};
  for (const target of fx.targets) {
    const p = await plan.deriveVerificationPlan({ rootDir: fx.root, targetFile: target, taskType: 'simple' });
    verification[target] = { commands: p.commands, fallbackCommands: p.fallbackCommands ?? [], omittedDependents: p.omittedDependents ?? [] };
    // cargo build wrote Cargo.lock, so UKit correctly appends --locked; the expectation is the same command with it.
    const want = lockPresent ? fx.expect[target].replace(/ (parser|args|hash|--test api)$/, ' --locked $1') : fx.expect[target];
    verification[target].expected = want;
    verification[target].matchesExpected = p.commands.includes(want);
  }
  const collected = intel.collect(fx.root);
  const ib = sh(process.execPath, [buildIndex, '--root', fx.root], { env: { ...process.env, UKIT_NATIVE: '0' } });
  const nb = sh(process.execPath, [buildIndex, '--root', fx.root], { env: { ...process.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin } });
  const stat = (out, k) => Number((new RegExp(`^${k}: (\\d+)`, 'm').exec(out) || [])[1] ?? NaN);
  fixtureReport[name] = {
    producedBy,
    root: fx.root,
    shape: Object.keys(fx.files),
    cargo: { ...real, cargoLockPresent: lockPresent },
    entryPoints: { verificationPlan: verification, projectIntel: collected.entryPoints, projectIntelLanguages: collected.inventory.languages, projectIntelManifests: collected.manifests },
    indexBuild: { exitJs: ib.status, exitNative: nb.status, symbols: stat(ib.stdout, 'symbols'), imports: stat(ib.stdout, 'imports') },
  };
}

// ---- 2. benches: existing scripts, same inputs for native and JS, median of N warm runs ---------------------------
const benchEnv = { ...process.env, UKIT_NATIVE_BIN: bin };
function bench(op, root) {
  const r = sh(process.execPath, [path.join(repo, 'scripts/native', `bench-${op}.mjs`), root, '--runs', String(runs)], { env: benchEnv });
  try { return JSON.parse(r.stdout); } catch { return { error: (r.stderr || r.stdout || `exit ${r.status}`).slice(0, 300) }; }
}
// A mismatch can also come from the working tree changing between the JS pass and the native pass (this repo is
// edited while benchmarked), so a mismatching run is retried up to twice and every attempt's count is recorded.
function e2e(root, n) {
  const attemptMismatches = [];
  let r;
  for (let a = 0; a < 3; a += 1) { r = e2eOnce(root, n); attemptMismatches.push(r.mismatches); if (r.mismatches === 0) break; }
  return { ...r, attemptMismatches };
}
function e2eOnce(root, n) {
  const r = sh(process.execPath, [path.join(repo, 'scripts/native/bench-e2e.mjs'), root, '--runs', String(n)], { env: benchEnv });
  const phases = {};
  for (const line of r.stdout.split('\n')) {
    const m = /^(build-index|query:[a-z-]+)\s+(\d+)\s+(\d+)$/.exec(line.trim());
    if (m) phases[m[1]] = { jsMedianMs: +m[2], nativeMedianMs: +m[3], speedup: rounded(+m[2] / +m[3]) };
  }
  return { phases, mismatches: Number((/mismatches: (\d+)/.exec(r.stdout) || [])[1] ?? NaN), runsPerPhase: n };
}
const benchReport = { runs, warmup: 'first run of each op is discarded (OS file cache warm); cold-cache runs are UNKNOWN (not measured)', roots: {} };
if (!skipBench) {
  const roots = { repo, workspaceFixture: fixtures.workspace.root, mixedFixture: fixtures.mixed.root };
  for (const [label, root] of Object.entries(roots)) {
    const ops = {};
    for (const op of ['discover', 'hash', 'grep', 'strip']) {
      const j = bench(op, root);
      ops[op] = j.error ? { error: j.error }
        : { files: j.files ?? j.js?.files, jsMedianMs: j.js.medianMs, jsMinMs: j.js.minMs, nativeMedianMs: j.native.medianMs, nativeMinMs: j.native.minMs, speedup: j.speedup, mismatches: j.mismatches ?? null };
    }
    benchReport.roots[label] = { producedBy, ops };
  }
  benchReport.roots.repo.e2e = e2e(repo, Math.max(3, Math.min(runs, 5)));
  benchReport.roots.mixedFixture.e2e = e2e(fixtures.mixed.root, runs);
}

// ---- 3. CPU profile of the index build (recorded BEFORE any decision) ---------------------------------------------
const REFERENCE_FN_TO_OP = { stripCommentsStringAware: 'strip', discoverProjectFiles: 'discover', scanContentLane: 'grep' };
function profile(label, root, env) {
  const dir = fs.mkdtempSync(path.join(tmp, `prof-${label}-`));
  const r = sh(process.execPath, ['--cpu-prof', '--cpu-prof-dir', dir, buildIndex, '--root', root], { env: { ...process.env, ...env } });
  const f = fs.readdirSync(dir).find((n) => n.endsWith('.cpuprofile'));
  if (!f) return { producedBy, error: (r.stderr || '').slice(0, 300) };
  const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const byId = new Map(p.nodes.map((n) => [n.id, n]));
  const self = new Map();
  p.samples.forEach((id, i) => {
    const cf = byId.get(id).callFrame;
    const key = `${cf.functionName || '(anonymous)'} ${cf.url ? path.relative(repo, cf.url.replace(/^file:\/\//, '')) || cf.url : ''}:${cf.lineNumber + 1}`;
    const cat = classify(cf);
    const cur = self.get(key) ?? { ms: 0, category: cat };
    cur.ms += p.timeDeltas[i] / 1000;
    self.set(key, cur);
  });
  // Inclusive time of the JS reference functions that the four native ops replace (regex frames called by
  // stripCommentsStringAware are attributed to the strip op, not to 'some regex').
  const children = new Map(p.nodes.map((n) => [n.id, n.children ?? []]));
  const selfById = new Map();
  p.samples.forEach((id, i) => selfById.set(id, (selfById.get(id) ?? 0) + p.timeDeltas[i] / 1000));
  const incl = (id) => (selfById.get(id) ?? 0) + (children.get(id) ?? []).reduce((a, c) => a + incl(c), 0);
  const nativeOpInclusiveMs = {};
  for (const n of p.nodes) {
    const fn = n.callFrame.functionName;
    const op = REFERENCE_FN_TO_OP[fn];
    if (op) nativeOpInclusiveMs[op] = rounded((nativeOpInclusiveMs[op] ?? 0) + incl(n.id), 1);
  }
  const total = [...self.values()].reduce((a, v) => a + v.ms, 0);
  const cats = {};
  for (const v of self.values()) cats[v.category] = (cats[v.category] ?? 0) + v.ms;
  const frames = [...self].map(([frame, v]) => ({ frame, selfMs: rounded(v.ms, 1), category: v.category })).sort((a, b) => b.selfMs - a.selfMs);
  const busy = frames.filter((x) => x.category !== 'runtime-idle-gc');
  return {
    producedBy, root: label, env: Object.keys(env), totalSampledMs: rounded(total, 1),
    categoryShare: Object.fromEntries(Object.entries(cats).map(([k, v]) => [k, rounded(v / total, 3)])),
    topFrames: frames.slice(0, 12), topBusyFrame: busy[0], nativeOpInclusiveMs,
  };
}
// Categories: runtime-idle-gc | fs-io | native-op-js-path (hash/strip/discover reference code) | js-cpu (everything else).
function classify(cf) {
  const fn = cf.functionName || '';
  if (/^\((idle|garbage collector|program|root)\)$/.test(fn)) return 'runtime-idle-gc';
  if (/^node:(fs|internal\/fs)/.test(cf.url) || /^(read|readFile|readFileSync|readdir|readdirSync|stat|statSync|lstatSync|openSync|closeSync|spawnSync)$/.test(fn)) return 'fs-io';
  if (/crypto|hash/.test(cf.url) || /^(discoverProjectFiles|stripCommentsStringAware|scanContentLane|hashFileStreamed)$/.test(fn)) return 'native-op-js-path';
  return 'js-cpu';
}
// cold = generated index cache removed first (full rebuild); warm = rerun against the cache the cold run wrote.
// Works on a copy of the tracked files: the checkout's own index is in use by the session and by other tests.
const repoCopy = path.join(tmp, 'repo-copy');
for (const rel of sh('git', ['ls-files', '-z'], { cwd: repo }).stdout.split('\0').filter(Boolean)) {
  const from = path.join(repo, rel);
  if (!fs.existsSync(from) || !fs.lstatSync(from).isFile()) continue;
  fs.mkdirSync(path.dirname(path.join(repoCopy, rel)), { recursive: true });
  fs.copyFileSync(from, path.join(repoCopy, rel));
}
sh('git', ['init', '-q'], { cwd: repoCopy });
sh('git', ['add', '-A'], { cwd: repoCopy });
const coldCache = () => fs.rmSync(path.join(repoCopy, '.cache', 'index'), { recursive: true, force: true, maxRetries: 5 });
const profiles = {};
for (const [mode, env] of [['jsReference', { UKIT_NATIVE: '0' }], ['nativeEnabled', { UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin }]]) {
  coldCache();
  profiles[`${mode}Cold`] = profile(`repo-${mode}-cold`, repoCopy, env);
  profiles[`${mode}Warm`] = profile(`repo-${mode}-warm`, repoCopy, env);
}
// Unprofiled cold full-build wall clock (cache removed before each run), same binary/inputs. The two backends take
// turns, so a machine that slows down slows both; 3 pairs, and 7 when those do not all point the same way.
const coldRun = (env) => { coldCache(); const t = performance.now(); sh(process.execPath, [buildIndex, '--root', repoCopy], { env: { ...process.env, ...env } }); return performance.now() - t; };
const coldSamples = { js: [], native: [] };
const summary = (xs) => ({ medianMs: rounded(median(xs), 0), minMs: rounded(Math.min(...xs), 0) });
const agree = () => new Set(coldSamples.js.map((ms, i) => ms > coldSamples.native[i])).size === 1;
for (let i = 0, pairs = 3; i < pairs; i += 1) {
  coldSamples.js.push(coldRun({ UKIT_NATIVE: '0' })); coldSamples.native.push(coldRun({ UKIT_NATIVE: '', UKIT_NATIVE_BIN: bin }));
  if (i === 2 && !agree()) pairs = 7;
}
const coldJs = summary(coldSamples.js);
const coldNative = summary(coldSamples.native);
const coldBuildWallMs = { producedBy, runs: coldSamples.js.length, jsMedianMs: coldJs.medianMs, jsMinMs: coldJs.minMs, nativeMedianMs: coldNative.medianMs, nativeMinMs: coldNative.minMs };
coldBuildWallMs.speedup = rounded(coldBuildWallMs.jsMedianMs / coldBuildWallMs.nativeMedianMs);
const profiledAt = new Date().toISOString();

// ---- 4. decision (derived only from the measurements above) ---------------------------------------------------------
const { decideNewNative, decideOp } = await import('./native-trace-decision.mjs');
const decidedAt = new Date().toISOString();
const decisionOps = {};
const repoOps = benchReport.roots.repo?.ops ?? {};
for (const [op, m] of Object.entries(repoOps)) {
  if (m.error) { decisionOps[op] = { decision: UNKNOWN, reason: m.error }; continue; }
  decisionOps[op] = { ...decideOp({ js: { medianMs: m.jsMedianMs, minMs: m.jsMinMs }, native: { medianMs: m.nativeMedianMs, minMs: m.nativeMinMs }, mismatches: m.mismatches }), jsMedianMs: m.jsMedianMs, nativeMedianMs: m.nativeMedianMs };
}
const jsCold = profiles.jsReferenceCold;
const [hotOp, hotOpMs] = Object.entries(jsCold.nativeOpInclusiveMs ?? {}).sort((x, y) => y[1] - x[1])[0] ?? [null, 0];
const residual = profiles.nativeEnabledCold.topBusyFrame;
const { newNativeReplacement, candidate } = decideNewNative({ residual, totalSampledMs: profiles.nativeEnabledCold.totalSampledMs, buildTimings: coldNative });
const decision = {
  producedBy, decidedAt, profiledAt,
  // Profile of the JS reference build: the dominant cost, attributed by inclusive time to the native op it belongs to.
  jsReferenceHotSpot: { nativeOp: hotOp ?? UNKNOWN, inclusiveMs: hotOpMs, shareOfSampled: rounded(hotOpMs / jsCold.totalSampledMs, 3), isExistingNativeOp: Boolean(hotOp) },
  // Profile with native enabled: what is left after the existing ops took over.
  residualHotSpotWithNative: { ...residual, shareOfSampled: rounded(residual.selfMs / profiles.nativeEnabledCold.totalSampledMs, 3) },
  ops: decisionOps,
  newNativeReplacement, newNativeCandidate: candidate,
  slowerThanJs: Object.entries(benchReport.roots).flatMap(([root, r]) => [
    ...Object.entries(r.ops ?? {}).filter(([, m]) => m.speedup < 1).map(([op, m]) => ({ root, op, speedup: m.speedup })),
    ...Object.entries(r.e2e?.phases ?? {}).filter(([, m]) => m.speedup < 1).map(([op, m]) => ({ root, op: `e2e:${op}`, speedup: m.speedup })),
  ]),
  smallInputCrossover: UNKNOWN,
  rationale: `${hotOp ? `The cold-build JS profile puts ${hotOpMs} ms of ${jsCold.totalSampledMs} ms sampled inside the existing '${hotOp}' op, which is already native and measured above.` : 'No existing native op shows up in the cold-build JS profile.'} With native enabled the top remaining frame is ${residual.frame.split(' ')[0]} (${residual.category}, ${residual.selfMs} ms self): ${candidate.status} - ${candidate.reason}.${newNativeReplacement === 'none' ? ' So no new native op is selected.' : ''}`,
};

const findings = [];
for (const [name, f] of Object.entries(fixtureReport)) {
  const rustEntries = (f.entryPoints.projectIntel || []).filter((e) => /\.rs$/.test(e.path || ''));
  const hasMain = Object.keys(fixtures[name].files).some((x) => /(^|\/)(main|lib)\.rs$/.test(x));
  if (hasMain && rustEntries.length === 0) findings.push({ fixture: name, finding: 'project-intel reports no Rust entry point although the crate has src/main.rs or src/lib.rs (conventional entry points are matched only up to 3 path segments; Cargo [lib]/[[bin]] targets are not parsed)' });
  for (const [t, v] of Object.entries(f.entryPoints.verificationPlan)) if (!v.matchesExpected) findings.push({ fixture: name, target: t, finding: 'verification-plan command differs from the expected cargo command', got: v.commands, expected: v.expected });
}
for (const f of findings) f.producedBy = producedBy;
const evidence = {
  producer,
  recordedAt: decidedAt,
  requirement: ['V5-16 #500', 'V5-16 #407', 'V5-16 #002', 'V5-16 #018', 'V5-16 #327'],
  platform: { os: process.platform, arch: process.arch, prebuildKey: hostKey, nativeBinary: path.relative(repo, bin), other_targets: UNKNOWN },
  node: process.version,
  cargo: cargoVersion,
  ukitVersion: JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')).version,
  fixtures: fixtureReport,
  bench: benchReport,
  coldBuildWallMs,
  profile: profiles,
  decision,
  findings,
};
const text = JSON.stringify(evidence, null, 2) + '\n';
if (outFile) { fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true }); fs.writeFileSync(outFile, text); console.error(`wrote ${outFile}`); } else process.stdout.write(text);
if (!keep) fs.rmSync(tmp, { recursive: true, force: true });
