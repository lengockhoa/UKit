#!/usr/bin/env node
// V5-18 native-vs-JS parity + cost harness (measurement only; the hot path is untouched).
//   node scripts/bench/native-parity.mjs [--out file.json] [--scale-root <dir>] [--runs N]
// Overlapping operation: project file discovery (enumerate + stat + sha256) — the
// `discover` op of ukit-native vs discoverProjectFiles() in index-core.mjs with the
// native backend disabled. The native binary has NO outline/symbol/query op, so
// index cold/incremental/query latency is measured for JS only (native = N/A).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixtureDir = path.join(repo, 'tests', 'fixtures', 'native-parity');
const idxLib = path.join(repo, 'template_project/.claude/ukit/index/lib');
const UNKNOWN = 'UNKNOWN';
const EXTENSIONS = ['.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.vue', '.svelte', '.py', '.go', '.java', '.cs', '.php', '.rb', '.rs', '.sql', '.json', '.yaml', '.yml', '.md', '.sh', '.css', '.scss', '.sass', '.less'];

/**
 * Classify a candidate's discovery result against labels.
 * results: [{path, sha256}]; labels: {expected:[rel], absent:[rel]}; truth: {rel: sha256}.
 *  exactCorrect = expected, present, sha matches; missing = expected, not returned;
 *  stale = expected, returned with a wrong/absent sha; misplaced = returned but labeled
 *  absent or unlabeled (should not have been discovered).
 */
export function classifyResults(results, labels, truth) {
  const byPath = new Map((results ?? []).map((r) => [r.path, r]));
  const out = { exactCorrect: 0, missing: [], stale: [], misplaced: [] };
  const expected = new Set(labels.expected);
  for (const rel of labels.expected) {
    const r = byPath.get(rel);
    if (!r) out.missing.push(rel);
    else if (r.sha256 === truth[rel]) out.exactCorrect += 1;
    else out.stale.push(rel);
  }
  for (const rel of byPath.keys()) if (!expected.has(rel)) out.misplaced.push(rel);
  return { ...out, counts: { exactCorrect: out.exactCorrect, missing: out.missing.length, stale: out.stale.length, misplaced: out.misplaced.length } };
}

/** Parity of two classified candidates + error-class parity for malformed input. */
export function comparePair(a, b) {
  const same = (k) => JSON.stringify([...a[k]].sort()) === JSON.stringify([...b[k]].sort());
  return { identical: a.counts.exactCorrect === b.counts.exactCorrect && ['missing', 'stale', 'misplaced'].every(same) };
}

export function parseTimeOutput(stderr, platform = process.platform) {
  const s = String(stderr ?? '');
  let m = /^\s*(\d+)\s+maximum resident set size/m.exec(s); // darwin: bytes
  if (m) return { peakRssKb: Math.round(Number(m[1]) / 1024), source: '/usr/bin/time -l' };
  m = /Maximum resident set size \(kbytes\):\s*(\d+)/.exec(s); // linux GNU time
  if (m) return { peakRssKb: Number(m[1]), source: '/usr/bin/time -v' };
  return { peakRssKb: UNKNOWN, source: UNKNOWN };
}

export function decide({ native, parity }) {
  if (!native || native.status !== 'measured') return { decision: 'keep-js', reason: 'native not measured on this platform (UNKNOWN); nothing to compare' };
  if (!parity.identical) return { decision: 'keep-js', reason: 'native result is not identical to JS on the labeled set' };
  const win = native.coldMs?.medianMs != null && native.jsColdMs?.medianMs != null ? native.jsColdMs.medianMs / native.coldMs.medianMs : null;
  if (win != null && win >= 2) return { decision: 'consider-native', reason: `parity holds and native cold discover is ${win.toFixed(2)}x faster; verify on a large repo before moving the hot path` };
  return { decision: 'keep-js', reason: 'parity holds but no material (>=2x) win on the fixture scale' };
}

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s.length ? +s[Math.floor(s.length / 2)].toFixed(2) : null; };
const timing = (xs) => ({ medianMs: median(xs), minMs: xs.length ? +Math.min(...xs).toFixed(2) : null, samples: xs.length });

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name); const d = path.join(dst, e.name);
    if (e.isDirectory()) copyTree(s, d); else fs.copyFileSync(s, d);
  }
}
function truthOf(root, rels) {
  return Object.fromEntries(rels.map((r) => [r, sha(fs.readFileSync(path.join(root, r)))]));
}
function relList(root, files) {
  return files.map((f) => ({ path: path.relative(root, f.absolutePath ?? path.join(root, f.path)).split(path.sep).join('/'), sha256: f.sha256 ?? null }));
}

// The 10 min timeout keeps the bench from stalling. Under /usr/bin/time it kills `time`, not the measured child, which can
// outlive a timed-out run (spawnSync has no process-group kill; a wrapper would skew the wall times measured here).
// A timed-out run reports timedOut: true.
// `file`: the input comes from that file, for a request the program reads to its end (a pipe's end can arrive late on a busy macOS).
function timeRun(cmd, args, input, file) {
  const fd = file ? fs.openSync(file, 'r') : null; const from = fd === null ? { input } : { stdio: [fd, 'pipe', 'pipe'] };
  const t0 = performance.now();
  let r;
  const wrap = process.platform === 'darwin' ? ['-l'] : process.platform === 'linux' ? ['-v'] : null;
  if (wrap && fs.existsSync('/usr/bin/time')) r = spawnSync('/usr/bin/time', [...wrap, cmd, ...args], { ...from, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 600_000 });
  else r = spawnSync(cmd, args, { ...from, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 600_000 });
  const wallMs = performance.now() - t0; if (fd !== null) fs.closeSync(fd);
  return { wallMs, status: r.status, ...(r.error?.code === 'ETIMEDOUT' ? { timedOut: true } : {}), stdout: r.stdout ?? '', stderr: r.stderr ?? '', ...(wrap ? parseTimeOutput(r.stderr) : { peakRssKb: UNKNOWN, source: UNKNOWN }) };
}

function resolvePrebuild() {
  const key = process.platform === 'win32' ? `win32-${process.arch}` : `${process.platform}-${process.arch}${process.platform === 'linux' ? (fs.existsSync('/etc/alpine-release') ? '-musl' : '-gnu') : ''}`;
  const bin = path.join(repo, 'prebuilds', key, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
  if (!fs.existsSync(bin)) return { key, ok: false, reason: 'no prebuild for this platform' };
  let manifestOk = UNKNOWN;
  try {
    const m = JSON.parse(fs.readFileSync(path.join(repo, 'prebuilds', 'manifest.json'), 'utf8'));
    manifestOk = m.targets?.[key]?.sha256 === sha(fs.readFileSync(bin));
  } catch { /* leave UNKNOWN */ }
  return { key, ok: true, bin, manifestSha256Match: manifestOk };
}

async function jsDiscover(root) {
  process.env.UKIT_NATIVE = 'off';
  const core = await import(pathToFileURL(path.join(idxLib, 'index-core.mjs')).href);
  return core.discoverProjectFiles(root);
}

async function main() {
  const argv = process.argv.slice(2);
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
  if (arg('--child-js')) { // child mode: JS discovery only, for RSS measurement
    const files = await jsDiscover(arg('--child-js'));
    process.stdout.write(JSON.stringify({ count: files.length, maxRSS: process.resourceUsage().maxRSS }));
    return;
  }
  const runs = Number(arg('--runs')) || 5;
  const labels = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'labels.json'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'native-parity-'));
  const root = path.join(tmp, 'project');
  try {
    copyTree(path.join(fixtureDir, 'project'), root);
    const truth = truthOf(root, labels.expected);
    const pre = resolvePrebuild();
    const report = { schema: 'ukit.native-parity/1', platform: `${process.platform}-${process.arch}`, node: process.version, fixture: 'tests/fixtures/native-parity', operation: 'discover (enumerate+stat+sha256)', runs };

    // ---- JS candidate: classification, cold/incremental/query ----
    const jsFiles = relList(root, await jsDiscover(root));
    const jsClass = classifyResults(jsFiles, labels, truth);
    const jsDiscoverMs = [];
    for (let i = 0; i < runs; i++) { const t = performance.now(); await jsDiscover(root); jsDiscoverMs.push(performance.now() - t); }
    const core = await import(pathToFileURL(path.join(idxLib, 'index-core.mjs')).href);
    const coldMs = []; const incMs = []; const queryMs = [];
    let indexError = null;
    try {
      for (let i = 0; i < Math.min(runs, 3); i++) {
        fs.rmSync(path.join(root, '.cache'), { recursive: true, force: true });
        core.clearIndexArtifactCache?.(root);
        const t = performance.now(); await core.buildCodeIndex({ rootDir: root }); coldMs.push(performance.now() - t);
      }
      for (let i = 0; i < runs; i++) {
        fs.appendFileSync(path.join(root, 'src/calc.js'), `// edit ${i}\n`);
        const t = performance.now(); await core.buildCodeIndex({ rootDir: root, changedFiles: ['src/calc.js'] }); incMs.push(performance.now() - t);
      }
      for (let i = 0; i < runs; i++) {
        core.clearIndexArtifactCache?.(root);
        const t = performance.now(); await core.queryCodeIndex({ rootDir: root, query: `calc add ${i}`, contentLane: false }); queryMs.push(performance.now() - t);
      }
    } catch (e) { indexError = String(e?.message ?? e).split('\n')[0]; }
    fs.writeFileSync(path.join(root, 'src/calc.js'), fs.readFileSync(path.join(fixtureDir, 'project/src/calc.js')));
    const jsChild = timeRun(process.execPath, [fileURLToPath(import.meta.url), '--child-js', root]);
    const baseline = timeRun(process.execPath, ['-e', '0']);
    let jsChildOut = null; try { jsChildOut = JSON.parse(jsChild.stdout); } catch { /* ignore */ }
    report.js = {
      status: 'measured', classification: jsClass.counts, details: jsClass,
      discoverMs: timing(jsDiscoverMs),
      coldIndexMs: indexError ? UNKNOWN : timing(coldMs), incrementalUpdateMs: indexError ? UNKNOWN : timing(incMs), queryLatencyMs: indexError ? UNKNOWN : timing(queryMs),
      indexError,
      peakRssKb: { inProcessMaxRSS: process.resourceUsage().maxRSS, childProcess: jsChild.peakRssKb, emptyNodeBaseline: baseline.peakRssKb, source: jsChild.source, note: 'child = fresh node doing discovery only; baseline = node -e 0' },
      childWallMs: +jsChild.wallMs.toFixed(1), childReportedCount: jsChildOut?.count ?? UNKNOWN,
    };

    // ---- Native candidate: real installed prebuild over the process boundary ----
    if (!pre.ok) {
      report.native = { status: UNKNOWN, reason: pre.reason, platformKey: pre.key };
    } else {
      const req = JSON.stringify({ op: 'discover', protocol: 1, root, extensions: EXTENSIONS, excludedDirs: ['node_modules', '.git', '.cache', '.next', '.nuxt', '.output', '.vercel', '.turbo', '.yarn', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor', '.venv', 'venv'], deadlineMs: 30000 });
      const call = (input) => timeRun(pre.bin, [], `${input}\n`);
      const badRequest = path.join(tmp, 'bad-request'); fs.writeFileSync(badRequest, '{not json');
      const parse = (o) => { try { return JSON.parse(o.stdout.trim().split('\n').pop()); } catch { return null; } };
      const first = call(req); const resp = parse(first);
      const natFiles = resp?.ok ? resp.files.map((f) => ({ path: f.path, sha256: f.sha256 })) : [];
      const natClass = classifyResults(natFiles, labels, truth);
      const walls = []; const inner = [];
      for (let i = 0; i < runs; i++) { const r = call(req); walls.push(r.wallMs); const p = parse(r); if (p?.stats?.totalMs != null) inner.push(p.stats.totalMs); }
      const hs = []; for (let i = 0; i < runs; i++) hs.push(timeRun(pre.bin, ['--handshake']).wallMs);
      const nodeSpawn = []; for (let i = 0; i < runs; i++) nodeSpawn.push(timeRun(process.execPath, ['-e', '0']).wallMs);
      // incremental = re-discover after an edit (native has no persistent index; it rescans)
      fs.appendFileSync(path.join(root, 'src/calc.js'), '// edit\n');
      const incWalls = []; for (let i = 0; i < runs; i++) incWalls.push(call(req).wallMs);
      fs.writeFileSync(path.join(root, 'src/calc.js'), fs.readFileSync(path.join(fixtureDir, 'project/src/calc.js')));
      const innerMed = median(inner);
      report.native = {
        status: resp?.ok ? 'measured' : 'failed', platformKey: pre.key, prebuildManifestSha256Match: pre.manifestSha256Match, source: resp?.source ?? null,
        classification: natClass.counts, details: natClass,
        coldMs: timing(walls), jsColdMs: report.js.discoverMs,
        innerDiscoverMs: timing(inner),
        boundaryOverheadMs: innerMed == null ? UNKNOWN : +(median(walls) - innerMed).toFixed(2),
        startupHandshakeMs: timing(hs), emptyNodeSpawnMs: timing(nodeSpawn),
        incrementalRescanMs: timing(incWalls), coldIndexMs: 'N/A (no index op)', queryLatencyMs: 'N/A (no query op)',
        peakRssKb: { value: first.peakRssKb, source: first.source },
      };
      // malformed request parity (native side)
      report.malformedRequest = {
        native: { badJson: parse(timeRun(pre.bin, [], null, badRequest)) ?.error?.code ?? 'no-response', unknownOp: parse(call('{"op":"nope"}'))?.error?.code ?? 'no-response', missingRoot: parse(call(JSON.stringify({ op: 'discover', root: path.join(tmp, 'absent'), extensions: ['.js'] })))?.error?.code ?? 'no-response' },
      };
    }
    // JS side of malformed root
    let jsMissing;
    try { const f = await jsDiscover(path.join(tmp, 'absent')); jsMissing = f.length === 0 ? 'empty-result' : 'files'; } catch (e) { jsMissing = `error:${e?.code ?? e?.name ?? 'Error'}`; }
    report.malformedRequest = { ...(report.malformedRequest ?? {}), js: { missingRoot: jsMissing } };

    // ---- malformed/unsupported file handling parity ----
    const malformedLabeled = labels.expected.filter((r) => /malformed|invalid|truncated|empty/.test(r));
    const pick = (cls) => malformedLabeled.filter((r) => !cls.missing.includes(r) && !cls.stale.includes(r));
    report.malformedFiles = { labeled: malformedLabeled, jsHandledExactly: pick(jsClass), nativeHandledExactly: report.native.status === 'measured' ? pick(natClass_(report)) : UNKNOWN, unsupportedSkippedByJs: labels.absent.filter((r) => !jsFiles.some((f) => f.path === r)), unsupportedSkippedByNative: report.native.status === 'measured' ? labels.absent.filter((r) => !report.native.details.misplaced.includes(r)) : UNKNOWN };

    report.parity = report.native.status === 'measured' ? comparePair(jsClass, report.native.details) : { identical: UNKNOWN };

    // ---- optional scale run (timing only, no labels) ----
    const scale = arg('--scale-root');
    if (scale) {
      const sroot = path.resolve(scale);
      const jsT = []; for (let i = 0; i < runs; i++) { const t = performance.now(); await jsDiscover(sroot); jsT.push(performance.now() - t); }
      const sc = { root: path.relative(repo, sroot) || '.', jsDiscoverMs: timing(jsT), fileCount: (await jsDiscover(sroot)).length };
      if (pre.ok) {
        const sreq = JSON.stringify({ op: 'discover', protocol: 1, root: sroot, extensions: EXTENSIONS, excludedDirs: ['node_modules', '.git', '.cache', 'dist', 'build', 'out', 'coverage', 'tmp', 'temp', 'vendor'], deadlineMs: 60000 });
        const nT = []; let rss = UNKNOWN; for (let i = 0; i < runs; i++) { const r = timeRun(pre.bin, [], `${sreq}\n`); nT.push(r.wallMs); rss = r.peakRssKb; }
        sc.nativeDiscoverMs = timing(nT); sc.nativePeakRssKb = rss;
      }
      const sj = timeRun(process.execPath, [fileURLToPath(import.meta.url), '--child-js', sroot]); sc.jsChildPeakRssKb = sj.peakRssKb;
      report.scaleRun = sc;
    }

    report.decision = decide({ native: report.native.status === 'measured' ? report.native : null, parity: report.parity });
    report.caveats = [
      'Native binary exposes discover/hash/grep/strip/impact only: no outline/symbol/query op, so cold-index/incremental/query numbers exist for JS only.',
      'Fixture is ~12 files: timings are dominated by process startup; they say nothing about large-repo scaling (see scaleRun when present).',
      'JS candidate = discoverProjectFiles with UKIT_NATIVE=off; the JS reference has no AST/grammar transform to compare spans against.',
      'Malformed files are discovered+hashed (not parsed) by both candidates: discovery has no parse step, so syntax errors surface only in the JS index parse, which this harness does not compare against native. A missing root is NOT at parity: native returns error root-unavailable, JS returns an empty list.',
      'Peak RSS from /usr/bin/time on a fresh child (darwin: bytes->KB); in-process maxRSS includes the harness and index build.',
    ];
    const out = arg('--out');
    const text = JSON.stringify(report, null, 2) + '\n';
    if (out) fs.writeFileSync(out, text); else process.stdout.write(text);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
function natClass_(report) { return report.native.details; }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
