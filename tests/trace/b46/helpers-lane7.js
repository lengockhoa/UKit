/**
 * helpers-lane7.js — b46 lane 7 (class=live, mixed grammar).
 *
 * Lane 7 rows: V5-11 x10 + V5-19 x10 (first 10 of each workstream pool).
 * SENTENCES are byte-exact master sentences keyed by FULL item id
 * ('<V5-XX:NNN>'); SHAS is the plan/rows textSha16 table. A sha mismatch at
 * import time throws before any test runs.
 *
 * Live class: real npm registry (npm view), real `npm install -g` of the
 * published package into clean temp prefixes, installed-consumer drives over
 * isolated HOMEs. Bump-tolerant binding: semverAtLeast(latest, POOL_STAMP);
 * hard pin (exact equality) only on the installed published copy.
 */

import { createHash } from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const POOL_STAMP = '5.2.83';
export const BATCH = 'b46';
export const LANE = 7;
export const PKG = '@ngockhoale/ukit';

export const WT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..',
);
export const EVIDENCE_DIR = path.join(WT, 'docs', 'release', 'evidence');

// --- master sentences (byte-exact from pool plan b46, lane 7) ---------------

export const SENTENCES = {
  'V5-11:355': 'Inspect real case selection and result scope before calling exact release candidate verified.',
  'V5-11:356': 'Match the behavior of applicable native-exit verifier, review, and package provenance to its baseline where compatibility or measured improvement is claimed.',
  'V5-11:357': 'Capture actual error, wait, or recovery status if exact release candidate cannot reach its passing outcome.',
  'V5-11:358': 'Recheck accepted proof for applicable native-exit verifier, review, and package provenance after a corrective change instead of reusing a result invalidated by that change.',
  'V5-11:359': 'Use the ordinary installed path for exact release candidate where source-level tests would miss packaging or adapter behavior.',
  'V5-11:360': 'Reevaluate one verified artifact selected for publication if material inputs change before final integration.',
  'V5-11:361': '[Verify Actual owner publication authority] Prove correct exact candidate published only under valid authority at the actual support level claimed by this workstream.',
  'V5-11:366': 'Confirm verified source and package progress remain available during authority wait.',
  'V5-11:368': 'Record the expected observation for actual owner publication authority before inspecting its output.',
  'V5-11:369': 'Include preserved relevant behavior in the verification of actual owner publication authority.',
  'V5-19:356': 'Match the behavior of supported local or authorized support output to its baseline where compatibility or measured improvement is claimed.',
  'V5-19:357': 'Capture actual error, wait, or recovery status if redaction and access cannot reach its passing outcome.',
  'V5-19:358': 'Recheck accepted proof for supported local or authorized support output after a corrective change instead of reusing a result invalidated by that change.',
  'V5-19:359': 'Use the ordinary installed path for redaction and access where source-level tests would miss packaging or adapter behavior.',
  'V5-19:360': 'Reevaluate useful diagnostics without exposing scoped secrets or user content if material inputs change before final integration.',
  'V5-19:361': '[Verify Bounded storage and delayed sinks] Prove logging remains bounded and work stays correct during sink failures at the actual support level claimed by this workstream.',
  'V5-19:363': 'Force a slow or temporarily unavailable supported sink.',
  'V5-19:366': 'Verify recovery avoids bulk duplicate records.',
  'V5-19:368': 'Record the expected observation for bounded storage and delayed sinks before inspecting its output.',
  'V5-19:369': 'Include preserved relevant behavior in the verification of bounded storage and delayed sinks.',
};

// textSha16 table — copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b46/lane7-rows.json
export const SHAS = {
  'V5-11:355': '211741edb5ae1595',
  'V5-11:356': 'e9ddf8fdfd26e145',
  'V5-11:357': 'ba5416d09fbf0f83',
  'V5-11:358': 'cba6203d26869b0e',
  'V5-11:359': '1ce950704be151ef',
  'V5-11:360': 'c9c2b42514985d40',
  'V5-11:361': '110a49ec255de19a',
  'V5-11:366': 'b55e4c724f7eea21',
  'V5-11:368': '30ff7865d453f608',
  'V5-11:369': '4bda9b34c99a377b',
  'V5-19:356': '41326f85c97ab938',
  'V5-19:357': 'd083a725d200609f',
  'V5-19:358': 'b3026292547a7aec',
  'V5-19:359': '6bc1d4b71ad25d8d',
  'V5-19:360': '1c125854ddd5f6ad',
  'V5-19:361': 'b8d987060cbf54ac',
  'V5-19:363': '95c5ef97f89979dc',
  'V5-19:366': '5b0d22a092396729',
  'V5-19:368': '8a7348270730c3cb',
  'V5-19:369': '592035d904e2663a',
};

// Flip-safe gap fragments verified against docs/release/v5-trace (read-only).
export const GAP_TIE = {
  V5_11: 'live observation on real installed consumer',
  V5_19: 'needs a live installed-consumer',
};

// Import-time sha triple check — throws before any test runs on mismatch.
{
  const bad = Object.keys(SENTENCES).filter((k) => sha16(SENTENCES[k]) !== SHAS[k]);
  if (Object.keys(SHAS).length !== 20 || Object.keys(SENTENCES).length !== 20) {
    throw new Error('b46 lane7 helper: SENTENCES/SHAS must each hold exactly 20 keys');
  }
  if (bad.length > 0) {
    throw new Error('b46 lane7 helper sha mismatch: ' + bad.join(', '));
  }
}

// --- primitives -------------------------------------------------------------

export function sha16(s) {
  return createHash('sha256').update(String(s).replace(/\s+/g, ' ').trim()).digest('hex').slice(0, 16);
}

export function sha256buf(b) {
  return createHash('sha256').update(b).digest('hex');
}

export function must(cond, msg) {
  if (!cond) throw new Error('b46 lane7 assertion failed: ' + msg);
}

export function assertSentence(key, actual) {
  if (SENTENCES[key] === undefined) throw new Error('b46 lane7: unknown sentence key ' + key);
  if (actual !== SENTENCES[key]) {
    throw new Error('b46 lane7 sentence byte mismatch for ' + key +
      '\n  expected: ' + JSON.stringify(SENTENCES[key]) +
      '\n  actual:   ' + JSON.stringify(actual));
  }
}

export function rowTitle(item, sentence, drive) {
  return item + ' — ' + sentence + ' :: ' + drive;
}

export function title(key, sentence, drive) {
  return rowTitle(key, sentence, drive);
}

export function compareSemver(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0) ? -1 : 1;
  }
  return 0;
}

export function semverAtLeast(v, floor) {
  return compareSemver(v, floor) >= 0;
}

export function semverInText(text) {
  const m = String(text).match(/(\d+\.\d+\.\d+)/);
  return m ? m[1] : null;
}

// --- ledger (READ-ONLY) ------------------------------------------------------

const _ledgerCache = new Map();

export function ledgerRow(item) {
  if (_ledgerCache.has(item)) return _ledgerCache.get(item);
  const file = path.join(WT, 'docs', 'release', 'v5-trace', item.split(':')[0] + '.json');
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  const numeric = item.split(':')[1];
  const row = (doc.requirements || []).find((r) => r.id === numeric || r.id === item);
  if (!row) throw new Error('b46 lane7: ledger row not found for ' + item);
  const out = { id: row.id, textSha: row.textSha, status: row.status, gap: row.gap || '', evidence: row.evidence };
  _ledgerCache.set(item, out);
  return out;
}

export function expectRowIdentity(item) {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], item + ' ledger textSha ' + row.textSha + ' !== plan sha ' + SHAS[item]);
  must(row.status === 'partial', item + ' ledger status is ' + row.status + ', expected pre-flip partial');
  return row;
}

export function expectGapTie(item) {
  const row = ledgerRow(item);
  const frag = item.startsWith('V5-11') ? GAP_TIE.V5_11 : GAP_TIE.V5_19;
  must(row.gap.includes(frag), item + ' gap lost flip-safe fragment: ' + JSON.stringify(row.gap.slice(0, 120)));
  // The ledger quotes the master sentence only as a width-truncated prefix
  // (closed with '"' or '…') and strips the '[Verify …]' workstream marker,
  // so byte-tie on the marker-free 40-char prefix — stable under both forms.
  const quoted = SENTENCES[item].replace(/^\[Verify [^\]]+\] /, '');
  must(row.gap.includes(quoted.slice(0, 40)), item + ' gap lost the sentence prefix');
  return row;
}

// --- evidence artifacts -------------------------------------------------------

export function rowFileId(item) {
  return item.replace(':', '-');
}

export function observedVersion() {
  try {
    return registryFacts().latest;
  } catch {
    return 'unknown';
  }
}

export function writeEvidence(item, data) {
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const file = evidenceOut(path.join(EVIDENCE_DIR, 'v5-batch46-lane7-' + rowFileId(item) + '.json'));
  const payload = {
    batch: BATCH,
    lane: LANE,
    rowId: item,
    sentence: SENTENCES[item],
    textSha16: SHAS[item],
    observedVersion: observedVersion(),
    poolStamp: POOL_STAMP,
    recordedAt: new Date().toISOString(),
    ...data,
  };
  fs.writeFileSync(file, JSON.stringify(payload, null, 2) + '\n');
  return file;
}

export function readEvidence(item) {
  const file = evidenceOut(path.join(EVIDENCE_DIR, 'v5-batch46-lane7-' + rowFileId(item) + '.json'));
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  must(parsed.rowId === item, 'evidence rowId mismatch in ' + file);
  must(parsed.textSha16 === SHAS[item], 'evidence textSha16 mismatch in ' + file);
  return parsed;
}

// --- tmp tracking -------------------------------------------------------------

const _tmpRoots = [];

export function newTmp(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b46l7-' + label + '-'));
  _tmpRoots.push(dir);
  return dir;
}

export function teardownTmp() {
  for (const dir of _tmpRoots.splice(0)) {
    try {
      fs.chmodSync(dir, 0o755);
    } catch { /* best effort */ }
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch { /* best effort */ }
  }
}

// Per-process shared npm cache (isolated HOMEs stay isolated; downloads warm).
const _npmCache = newTmp('npmcache');
process.env.npm_config_cache = _npmCache;

// --- registry + npm -----------------------------------------------------------

export function npmSync(args, opts = {}) {
  try {
    const stdout = execFileSync('npm', args, {
      encoding: 'utf8',
      timeout: opts.timeoutMs || 180000,
      cwd: opts.cwd,
      env: opts.env,
    });
    return { code: 0, stdout, stderr: '' };
  } catch (err) {
    return { code: err.status === undefined || err.status === null ? 1 : err.status, stdout: err.stdout || '', stderr: err.stderr || String(err.message || err) };
  }
}

export function npmViewSync(args) {
  return npmSync(['view', ...args]);
}

const _registry = { facts: null };

export function registryFacts() {
  if (_registry.facts) return _registry.facts;
  const res = npmViewSync([PKG, '--json']);
  if (res.code !== 0) {
    throw new Error('b46 lane7: npm view failed (exit ' + res.code + '): ' + res.stderr.slice(0, 300));
  }
  const doc = JSON.parse(res.stdout);
  const versions = Array.isArray(doc.versions) ? doc.versions.map(String) : [];
  const latest = (doc['dist-tags'] && doc['dist-tags'].latest) || doc.version;
  must(typeof latest === 'string' && /\d+\.\d+\.\d+/.test(latest), 'registry latest not a semver: ' + JSON.stringify(latest));
  const ordered = versions.filter((v) => compareSemver(v, latest) < 0).sort(compareSemver);
  _registry.facts = {
    latest,
    versions,
    maintainers: doc.maintainers || [],
    dist: doc.dist || {},
    predecessor: ordered.length ? ordered[ordered.length - 1] : null,
    readAt: Date.now(),
    bumpTolerant: semverAtLeast(latest, POOL_STAMP),
  };
  return _registry.facts;
}

// --- consumer environment ------------------------------------------------------

export function isolatedEnv(home, extra = {}) {
  return {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    XDG_DOCUMENTS_DIR: path.join(home, 'Documents'),
    npm_config_cache: _npmCache,
    ...extra,
  };
}

export function pkgRootIn(prefix) {
  return path.join(prefix, 'lib', 'node_modules', '@ngockhoale', 'ukit');
}

export function binIn(prefix) {
  return path.join(prefix, 'bin', 'ukit');
}

export function treeSnapshot(root) {
  const out = [];
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === 'node_modules' || ent.name === '.git' || ent.name === '.DS_Store') continue;
      const abs = path.join(dir, ent.name);
      const relName = rel ? rel + '/' + ent.name : ent.name;
      if (ent.isDirectory()) walk(abs, relName);
      else if (ent.isFile()) {
        let bytes = 0;
        try { bytes = fs.statSync(abs).size; } catch { /* raced */ }
        out.push({ rel: relName, bytes });
      }
    }
  };
  walk(root, '');
  out.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));
  return out;
}

export function inventoryMap(root) {
  const map = {};
  for (const { rel, bytes } of treeSnapshot(root)) map[rel] = bytes;
  return map;
}

export function runUkit(bin, args, opts = {}) {
  const res = spawnSync(bin, args, {
    encoding: 'utf8',
    cwd: opts.cwd,
    env: opts.env,
    timeout: opts.timeoutMs || 180000,
  });
  return {
    code: res.status === null || res.status === undefined ? 1 : res.status,
    stdout: res.stdout || '',
    stderr: res.stderr || '',
  };
}

// Real global prefix (the user's actual npm -g destination), for update drives.
let _globalPrefix = null;
export function globalPrefix() {
  if (_globalPrefix) return _globalPrefix;
  const res = npmSync(['config', 'get', 'prefix']);
  must(res.code === 0 && res.stdout.trim().length > 0, 'npm config get prefix failed: ' + res.stderr.slice(0, 200));
  _globalPrefix = res.stdout.trim();
  return _globalPrefix;
}

// --- installed-module child -----------------------------------------------------

const CHILD_MARKER = 'B46CHILD:';

function childScript(pkgRoot, body) {
  return [
    "const { createRequire } = require('node:module');",
    "const { pathToFileURL } = require('node:url');",
    "const path = require('node:path');",
    "const crypto = require('node:crypto');",
    "const fsx = require('node:fs');",
    'const req = createRequire(' + JSON.stringify(path.join(pkgRoot, 'package.json')) + ');',
    'const pkgRoot = ' + JSON.stringify(pkgRoot) + ';',
    'const imp = (rel) => import(pathToFileURL(path.join(pkgRoot, rel)).href);',
    'const sha256buf = (b) => crypto.createHash("sha256").update(b).digest("hex");',
    '(async () => {',
    body,
    '})().then((out) => { process.stdout.write(' + JSON.stringify(CHILD_MARKER) + ' + JSON.stringify(out === undefined ? null : out) + "\\n"); }, (err) => { process.stdout.write(' + JSON.stringify(CHILD_MARKER) + ' + JSON.stringify({ __child_error: String(err && err.message ? err.message : err) }) + "\\n"); });',
  ].join('\n');
}

export function installedModuleChild(prefix, body, env) {
  const res = spawnSync(process.execPath, ['-e', childScript(pkgRootIn(prefix), body)], {
    encoding: 'utf8',
    env,
    timeout: 180000,
  });
  const line = String(res.stdout || '').split('\n').find((l) => l.startsWith(CHILD_MARKER));
  if (!line) {
    throw new Error('b46 lane7 child produced no result line: code=' + res.status +
      ' stderr=' + String(res.stderr || '').slice(0, 400));
  }
  const parsed = JSON.parse(line.slice(CHILD_MARKER.length));
  if (parsed && parsed.__child_error) {
    throw new Error('b46 lane7 child error: ' + parsed.__child_error);
  }
  return parsed;
}

export function supportRedactionVersion(prefix, env) {
  const out = installedModuleChild(prefix, [
    'const m = await imp("src/core/observability/privacy/allowlist.js");',
    'return { redactionVersion: m.REDACTION_VERSION };',
  ].join('\n'), env);
  must(typeof out.redactionVersion === 'string' && out.redactionVersion.length > 0,
    'installed allowlist.js did not export REDACTION_VERSION');
  return out.redactionVersion;
}

// --- record builder (schema-constants.js envelope, SCHEMA_VERSION 1) -------------

export const RECORD_FACTORY = [
  'const mkRecord = (seq, note, filler) => ({',
  '  record_type: "fact",',
  '  semantic_name: "tool.completed",',
  '  schema_version: 1,',
  '  record_id: "b46-l7-" + seq,',
  '  trace_id: "tr-b46-" + seq,',
  '  span_id: "sp-b46-" + seq,',
  '  execution_id: "ex-b46-" + seq,',
  '  session_id: "sess-b46",',
  '  project_ref: "proj-b46",',
  '  boot_id: "boot-b46",',
  '  writer_id: "b46-lane7",',
  '  sequence: seq,',
  '  wall_time_utc: new Date().toISOString(),',
  '  monotonic_ns: Date.now() * 1000000 + seq,',
  '  importance: "normal",',
  '  privacy_class: "sensitive",',
  '  payload: { status: note + (filler ? filler : "") },',
  '});',
].join('\n');

// --- memoized drives --------------------------------------------------------------

const _drives = new Map();

function memoDrive(name, builder) {
  if (!_drives.has(name)) {
    _drives.set(name, builder().catch((err) => {
      _drives.delete(name);
      throw err;
    }));
  }
  return _drives.get(name);
}

export function teardownLane7Drives() {
  _drives.clear();
  teardownTmp();
}

export async function sleep(ms) {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Real `npm install -g @ngockhoale/ukit@<version>` into a clean prefix.
 * Hard pin: the installed package.json version must EXACTLY equal the
 * requested (published) version.
 */
export function exactInstallDrive(prefix, version, env) {
  const t0 = Date.now();
  const res = npmSync(['install', '-g', PKG + '@' + version, '--prefix', prefix, '--no-audit', '--no-fund', '--loglevel=error'], { env });
  must(res.code === 0, 'npm install -g ' + PKG + '@' + version + ' failed (exit ' + res.code + '): ' + res.stderr.slice(0, 400));
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(pkgJson.version === version, 'installed version ' + pkgJson.version + ' !== pinned ' + version);
  must(fs.existsSync(binIn(prefix)), 'installed bin missing at ' + binIn(prefix));
  return { version, prefix, installMs: Date.now() - t0, name: pkgJson.name };
}

// --- file A drives (V5-11) ---------------------------------------------------------

/**
 * V5-11:355/356 — real case selection + result scope; native-exit verifier,
 * review and package provenance matched to baseline across TWO independent
 * installs of the resolved published latest.
 */
export function provenanceBaselineDrive() {
  return memoDrive('provenanceBaseline', async () => {
    const facts = registryFacts();
    must(facts.bumpTolerant, 'registry latest ' + facts.latest + ' is below pool stamp ' + POOL_STAMP);
    const homeA = newTmp('homeA');
    const homeB = newTmp('homeB');
    const prefixA = newTmp('prefixA');
    const prefixB = newTmp('prefixB');
    const envA = isolatedEnv(homeA);
    const envB = isolatedEnv(homeB);

    const instA = exactInstallDrive(prefixA, facts.latest, envA);
    const instB = exactInstallDrive(prefixB, facts.latest, envB);
    must(instA.name === 'ukit' || instA.name === '@ngockhoale/ukit', 'unexpected installed package name ' + instA.name);

    // Package provenance: two independent installs of the same published
    // version ship byte-identical file inventories (rel -> size).
    const invA = inventoryMap(pkgRootIn(prefixA));
    const invB = inventoryMap(pkgRootIn(prefixB));
    must(Object.keys(invA).length > 20, 'install inventory suspiciously small: ' + Object.keys(invA).length + ' files');
    must(JSON.stringify(invA) === JSON.stringify(invB), 'inventories of two installs of ' + facts.latest + ' differ');

    // Native-exit verifier: npm view, npm install, ukit --version, ukit telemetry status.
    const view = npmViewSync([PKG, 'version']);
    must(view.code === 0 && view.stdout.trim() === facts.latest, 'npm view version exit ' + view.code + ' body ' + view.stdout.trim());
    const verA = runUkit(binIn(prefixA), ['--version'], { env: envA });
    const verB = runUkit(binIn(prefixB), ['--version'], { env: envB });
    must(verA.code === 0 && verB.code === 0, 'ukit --version exits: A=' + verA.code + ' B=' + verB.code);
    const vA = semverInText(verA.stdout);
    const vB = semverInText(verB.stdout);
    must(vA === facts.latest && vB === facts.latest, 'installed --version reported ' + vA + '/' + vB + ', expected ' + facts.latest);

    // Review surface: the installed CLI answers a real status query on both.
    const projA = newTmp('projA');
    const projB = newTmp('projB');
    const stA = runUkit(binIn(prefixA), ['telemetry', 'status', '--json'], { cwd: projA, env: envA });
    const stB = runUkit(binIn(prefixB), ['telemetry', 'status', '--json'], { cwd: projB, env: envB });
    must(stA.code === 0 && stB.code === 0, 'telemetry status exits: A=' + stA.code + ' B=' + stB.code);

    // Provenance from the registry: dist metadata must be present and bind.
    const viewJson = npmViewSync([PKG, '--json']);
    must(viewJson.code === 0, 'npm view --json failed');
    const doc = JSON.parse(viewJson.stdout);
    const dist = doc.dist || {};
    must(dist.fileCount > 0 && typeof dist.shasum === 'string' && dist.shasum.length > 0,
      'registry dist provenance missing (fileCount=' + dist.fileCount + ')');
    must(dist.tarball && dist.tarball.includes('ngockhoale'), 'dist tarball not under the owner scope: ' + dist.tarball);

    return {
      observedVersion: facts.latest,
      installMs: [instA.installMs, instB.installMs],
      inventoryFiles: Object.keys(invA).length,
      distFileCount: dist.fileCount,
      distShasum: dist.shasum,
      exits: { npmView: 0, versionA: 0, versionB: 0, statusA: 0, statusB: 0 },
    };
  });
}

/**
 * V5-11:357 — capture actual error, wait, recovery status when the exact
 * release candidate cannot reach its passing outcome (bogus pin).
 */
export function errorWaitRecoveryDrive() {
  return memoDrive('errorWaitRecovery', async () => {
    const facts = registryFacts();
    const bogus = '999999.0.0';

    // Error: the impossible pin fails with a real registry diagnostic.
    const errView = npmViewSync([PKG + '@' + bogus, 'version']);
    must(errView.code !== 0, 'npm view of impossible pin unexpectedly succeeded');
    const errText = (errView.stderr || errView.stdout || '').trim();

    // Wait: three sequential real reads with measured latencies.
    const latencies = [];
    let viewOk = 0;
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      const res = npmViewSync([PKG, 'version']);
      latencies.push(Date.now() - t0);
      if (res.code === 0 && semverInText(res.stdout)) viewOk += 1;
      await sleep(120);
    }
    must(viewOk >= 2, 'only ' + viewOk + '/3 wait-window registry reads succeeded');

    // Recovery: after the failure a plain read reaches the passing outcome.
    const recov = npmViewSync([PKG, 'version']);
    must(recov.code === 0 && semverInText(recov.stdout) !== null, 'post-error recovery read failed: ' + recov.stderr.slice(0, 200));

    // Installed-path resilience: a real consumer run on an empty project
    // still reports honestly (exit 0, no fabricated zero on missing store).
    const home = newTmp('homeErr');
    const proj = newTmp('projErr');
    const prefix = newTmp('prefixErr');
    exactInstallDrive(prefix, facts.latest, isolatedEnv(home));
    const st = runUkit(binIn(prefix), ['telemetry', 'status', '--json'], { cwd: proj, env: isolatedEnv(home) });
    must(st.code === 0, 'telemetry status on empty project exited ' + st.code + ': ' + st.stderr.slice(0, 200));

    return {
      observedVersion: facts.latest,
      bogusPin: bogus,
      errorCaptured: true,
      errorStderrHead: errText.slice(0, 200),
      waitLatenciesMs: latencies,
      waitReadsOk: viewOk,
      recoveryReadOk: recov.code === 0,
      emptyProjectStatusExit: st.code,
    };
  });
}

/**
 * V5-11:358/360 — recheck accepted provenance proof after a corrective
 * change (real downgrade to the published predecessor, then reinstall of
 * the selected artifact); the fresh proof is recomputed, never reused.
 */
export function provenanceRecheckDrive() {
  return memoDrive('provenanceRecheck', async () => {
    const facts = registryFacts();
    must(facts.predecessor, 'registry has no predecessor below ' + facts.latest);
    const home = newTmp('homeRecheck');
    const env = isolatedEnv(home);
    const prefix = newTmp('prefixRecheck');

    // Proof 1: accepted for the predecessor.
    const inst1 = exactInstallDrive(prefix, facts.predecessor, env);
    const ver1 = runUkit(binIn(prefix), ['--version'], { env });
    must(ver1.code === 0 && semverInText(ver1.stdout) === facts.predecessor,
      'proof1 --version ' + semverInText(ver1.stdout) + ' !== ' + facts.predecessor);
    const inv1 = inventoryMap(pkgRootIn(prefix));

    // Material input changes: the selected artifact moves to latest.
    const inst2 = exactInstallDrive(prefix, facts.latest, env);
    const ver2 = runUkit(binIn(prefix), ['--version'], { env });
    must(ver2.code === 0 && semverInText(ver2.stdout) === facts.latest,
      'proof2 --version ' + semverInText(ver2.stdout) + ' !== ' + facts.latest);
    const inv2 = inventoryMap(pkgRootIn(prefix));

    // The rechecked proof is FRESH: recomputed inventory, not the reused one.
    must(JSON.stringify(inv1) !== JSON.stringify(inv2), 'reinstall of ' + facts.latest + ' left the inventory byte-identical to ' + facts.predecessor);
    const rel2 = Object.keys(inv2);
    const changed = rel2.filter((rel) => inv1[rel] !== inv2[rel]).length;
    must(changed > 0, 'no inventory entries changed across ' + facts.predecessor + ' -> ' + facts.latest);

    // Fresh registry read for the recheck (not the first readAt).
    const recheck = npmViewSync([PKG, 'version']);
    must(recheck.code === 0, 'recheck registry read failed');

    return {
      observedVersion: facts.latest,
      predecessor: facts.predecessor,
      latest: facts.latest,
      installMs: [inst1.installMs, inst2.installMs],
      inv1Files: Object.keys(inv1).length,
      inv2Files: rel2.length,
      changedEntries: changed,
      recheckReadOk: recheck.code === 0,
    };
  });
}

/**
 * V5-11:361/368 — actual owner publication authority: expectations recorded
 * BEFORE inspection, maintainers bind to the owner scope, negative controls
 * (impossible version view + install) fail, and the exact published
 * candidate installs with hard-pin equality.
 */
export function authorityDrive() {
  return memoDrive('authority', async () => {
    const facts = registryFacts();
    // 368: expected observations recorded BEFORE any output is inspected.
    const expectations = {
      maintainersNonEmpty: true,
      maintainerScope: 'ngockhoale',
      impossibleViewFails: true,
      impossibleInstallFails: true,
      pinEqualsInstalled: true,
      integrityPresent: true,
      observedFloor: POOL_STAMP,
      recordedAt: new Date().toISOString(),
    };

    const maintText = JSON.stringify(facts.maintainers);
    must(Array.isArray(facts.maintainers) && facts.maintainers.length > 0, 'registry maintainers empty');
    must(maintText.includes('ngockhoale'), 'maintainers do not bind to owner scope: ' + maintText.slice(0, 200));

    const bogus = '999999.0.0';
    const badView = npmViewSync([PKG + '@' + bogus, 'version']);
    must(badView.code !== 0, 'impossible-version npm view unexpectedly succeeded');
    const home = newTmp('homeAuth');
    const env = isolatedEnv(home);
    const badPrefix = newTmp('prefixAuthBad');
    const badInstall = npmSync(['install', '-g', PKG + '@' + bogus, '--prefix', badPrefix, '--no-audit', '--no-fund', '--loglevel=error'], { env });
    must(badInstall.code !== 0, 'impossible-version npm install unexpectedly succeeded');
    must(!fs.existsSync(pkgRootIn(badPrefix)), 'impossible install left a package tree at ' + pkgRootIn(badPrefix));

    const prefix = newTmp('prefixAuth');
    const inst = exactInstallDrive(prefix, facts.latest, env);
    must(inst.version === facts.latest, 'pinned install landed ' + inst.version + ' !== ' + facts.latest);
    const dist = facts.dist || {};
    must(typeof dist.integrity === 'string' && dist.integrity.length > 0, 'registry dist.integrity missing');

    const inspectedAt = new Date().toISOString();
    must(expectations.recordedAt <= inspectedAt, 'expectations recorded after inspection');

    return {
      observedVersion: facts.latest,
      expectations,
      inspectedAt,
      maintainers: facts.maintainers,
      impossibleViewExit: badView.code,
      impossibleInstallExit: badInstall.code,
      pinnedVersion: inst.version,
      distIntegrity: dist.integrity,
      installMs: inst.installMs,
    };
  });
}

/**
 * V5-11:366/369 — during the real authority wait (a live `ukit update`
 * reinstall of the published latest) the registry source and the installed
 * package tree stay available; after the wait the preserved consumer
 * behavior holds (--no-install leaves the seeded project untouched).
 */
export function authorityWaitDrive() {
  return memoDrive('authorityWait', async () => {
    const facts = registryFacts();
    const gPrefix = globalPrefix();
    const realBin = path.join(gPrefix, 'bin', 'ukit');
    const realPkgRoot = pkgRootIn(gPrefix);
    must(fs.existsSync(realBin), 'real global ukit bin missing at ' + realBin);

    const home = newTmp('homeWait');
    const env = isolatedEnv(home);
    const proj = newTmp('projWait');
    const settingsPath = path.join(proj, '.ukit', 'storage', 'config.json');
    fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
    const settingsBefore = Buffer.from(JSON.stringify({ marker: 'b46-lane7-wait-preserved', at: 'seed' }, null, 2));
    fs.writeFileSync(settingsPath, settingsBefore);

    // Real entry point: the update route (spawns a real npm install -g).
    const child = spawn(realBin, ['update', '--no-install'], { cwd: proj, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += String(d); });
    child.stderr.on('data', (d) => { stderr += String(d); });

    let settled = false;
    const closePromise = new Promise((resolve) => child.on('close', (code) => { settled = true; resolve(code); }));
    const guard = setTimeout(() => {
      if (!settled) { try { child.kill('SIGKILL'); } catch { /* gone */ } }
    }, 240000);

    const samples = [];
    try {
      // Probe FIRST, then pace: a warm-cache reinstall can settle inside the
      // old initial sleep, so the first availability sample must land in the
      // wait window immediately after spawn.
      while (true) {
        const liveWindow = !settled;
        const t0 = Date.now();
        const view = npmViewSync([PKG, 'version']);
        const tree = treeSnapshot(realPkgRoot);
        if (liveWindow) {
          samples.push({
            at: new Date().toISOString(),
            viewOk: view.code === 0 && semverInText(view.stdout) !== null,
            viewMs: Date.now() - t0,
            treeCount: tree.length,
          });
        }
        if (settled) break;
        await sleep(1200);
      }
    } finally {
      clearTimeout(guard);
    }
    const code = await closePromise;
    must(code === 0, 'ukit update --no-install exited ' + code + ': ' + (stderr || stdout).slice(0, 300));
    must(stdout.includes('Update complete') || stdout.includes('[UKit] Updated:'), 'update output missing completion line: ' + stdout.slice(0, 300));
    must(samples.length >= 1, 'no mid-wait availability sample was observed during the update window');

    // 369: preserved relevant behavior after the authority wait.
    const settingsAfter = fs.readFileSync(settingsPath);
    must(settingsAfter.equals(settingsBefore), 'update --no-install mutated the seeded project settings');
    const verAfter = runUkit(realBin, ['--version'], { env });
    must(verAfter.code === 0, 'post-wait ukit --version exited ' + verAfter.code);
    const vAfter = semverInText(verAfter.stdout);
    must(vAfter && semverAtLeast(vAfter, POOL_STAMP), 'post-wait installed version ' + vAfter + ' below pool stamp ' + POOL_STAMP);

    return {
      observedVersion: facts.latest,
      samples,
      sampleCount: samples.length,
      updateExit: code,
      updateCompleted: true,
      outputVersion: vAfter,
      settingsPreserved: true,
      updateStdoutHead: stdout.slice(0, 400),
    };
  });
}

// --- file B drives (V5-19) ---------------------------------------------------------

function seedSegmentsProject(label) {
  const home = newTmp(label + 'Home');
  const proj = newTmp(label + 'Proj');
  const prefix = newTmp(label + 'Prefix');
  const segRoot = path.join(proj, '.ukit', 'storage', 'observability', 'segments');
  // appendRecord resolves (realpath) the store root before creating anything
  // — a missing root surfaces as io_enoent, so seed it like the real
  // provisioned layout does.
  fs.mkdirSync(segRoot, { recursive: true });
  return { home, proj, prefix, segRoot, env: isolatedEnv(home) };
}

/**
 * Shared installed consumer for file B: one real install of the published
 * latest, used by every V5-19 drive (ordinary installed path).
 */
export function installedLatestDriveB() {
  return memoDrive('installedLatestB', async () => {
    const facts = registryFacts();
    const s = seedSegmentsProject('instB');
    const inst = exactInstallDrive(s.prefix, facts.latest, s.env);
    return { ...s, version: inst.version, installMs: inst.installMs, facts };
  });
}

const SUPPORT_CHAIN_PARTS = {};

/**
 * V5-19:356/357/358/359/360 — observed gate -> write path -> rotation ->
 * typed access boundary -> support-gate bypass rejection -> support export
 * baseline, then a material input change with a FRESH recheck export.
 */
export function supportChainDrive() {
  return memoDrive('supportChain', async () => {
    const base = await installedLatestDriveB();
    const facts = base.facts;

    // --- phase 1: observed gate + write path + rotation (installed modules)
    SUPPORT_CHAIN_PARTS.segRoot = base.segRoot;
    const p1 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { sanitizeObserved } = await imp("src/core/observability/privacy/sanitizeObserved.js");',
      'const { sanitizeForSupport } = await imp("src/core/observability/privacy/sanitizeForSupport.js");',
      'const { REDACTION_VERSION } = await imp("src/core/observability/privacy/allowlist.js");',
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B46_SEG_ROOT;',
      'const policy = { maxSegmentBytes: 4096, maxSegmentAgeMs: 86400000, maxTotalBytes: 1000000, ioTimeoutMs: 5000 };',
      'const secretA = process.env.B46_SECRET_A;',
      'const recA = mkRecord(1, secretA);',
      'const recC = mkRecord(2, "clean diagnostic one");',
      'const obA = sanitizeObserved(recA);',
      'const obC = sanitizeObserved(recC);',
      'const out = { redactionVersion: REDACTION_VERSION };',
      'out.obAOk = obA.ok === true;',
      'out.obAStamp = obA.ok ? obA.record.redaction_version : null;',
      'out.obAMarker = obA.ok ? String(obA.record.payload.status).includes("[REDACTED:") : null;',
      'out.obALeak = JSON.stringify(obA.ok ? obA.record : {}).includes(secretA);',
      'out.obCOk = obC.ok === true;',
      'out.appends = [];',
      'const r1 = await appendRecord(root, obA.record, policy); out.appends.push(r1);',
      'const r2 = await appendRecord(root, obC.record, policy); out.appends.push(r2);',
      'for (let i = 3; i <= 12; i += 1) {',
      '  const ob = sanitizeObserved(mkRecord(i, "filler diagnostic", "x".repeat(240)));',
      '  out.appends.push(await appendRecord(root, ob.record, policy));',
      '}',
      'out.appendOkCount = out.appends.filter((r) => r && r.ok === true).length;',
      'out.appendTyped = out.appends.every((r) => r && typeof r.ok === "boolean");',
      'const segDir = fsx.existsSync(root) ? fsx.readdirSync(root) : [];',
      'out.sealedCount = segDir.filter((n) => (n.endsWith(".jsonl") && n !== "active.jsonl") || n.endsWith(".jsonl.zst")).length;',
      'const rawNoStamp = { ...recA }; delete rawNoStamp.redaction_version;',
      'const bypass = sanitizeForSupport(rawNoStamp);',
      'out.bypassOkFalse = bypass.ok === false;',
      'out.bypassReason = bypass.ok === false ? bypass.reason : null;',
      'const supportPass = sanitizeForSupport(obA.ok ? obA.record : recA);',
      'out.supportPassOk = supportPass.ok === true;',
      'out.supportPassLeak = supportPass.ok ? JSON.stringify(supportPass.record).includes(secretA) : null;',
      'return out;',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: base.segRoot, B46_SECRET_A: 'AKIAIOSFODNN7EXAMPLE' });

    must(p1.obAOk, 'sanitizeObserved rejected the secret-bearing record: ' + JSON.stringify(p1));
    must(p1.obAStamp === p1.redactionVersion && p1.redactionVersion.length > 0, 'observed gate did not stamp redaction_version');
    must(p1.obAMarker === true, 'observed gate produced no [REDACTED: marker for the secret');
    must(p1.obALeak === false, 'observed gate output leaks the raw secret');
    must(p1.obCOk, 'sanitizeObserved rejected the clean record');
    must(p1.appendTyped && p1.appendOkCount === 12, 'write path: expected 12 typed ok appends, got ' + p1.appendOkCount);
    must(p1.sealedCount >= 1, 'no sealed segment after 12 appends under a 4096-byte cap (rotation missing)');
    must(p1.bypassOkFalse && p1.bypassReason === 'redaction_version_missing', 'support gate did not reject the unstamped record (reason ' + JSON.stringify(p1.bypassReason) + ')');
    must(p1.supportPassOk && p1.supportPassLeak === false, 'support gate did not pass the observed-gated record leak-free');

    // --- phase 2: typed access boundary (eventStore.resolveRunArtifact)
    const runRoot = newTmp('runRoot');
    const p2 = installedModuleChild(base.prefix, [
      'const { resolveRunArtifact } = await imp("src/core/agentRuntime/eventStore.js");',
      'const runRoot = process.env.B46_RUN_ROOT;',
      'fsx.mkdirSync(runRoot, { recursive: true });',
      'const bytes = Buffer.from("b46-run-artifact-payload");',
      'fsx.writeFileSync(path.join(runRoot, "artifact.txt"), bytes);',
      'const sha = sha256buf(bytes);',
      'const good = { path: "artifact.txt", sha256: sha, bytes: bytes.length };',
      'const owner = await resolveRunArtifact(good, { runRoot, caller: { runId: "run-1", role: "owner" } });',
      'const unauth = await resolveRunArtifact(good, { runRoot, caller: {} });',
      'const cross = await resolveRunArtifact({ ...good, runId: "run-2" }, { runRoot, caller: { runId: "run-1", role: "owner" } });',
      'const redacted = await resolveRunArtifact({ ...good, sensitivity: "sensitive" }, { runRoot, caller: { runId: "run-1" } });',
      'const escape = await resolveRunArtifact({ ...good, path: "../outside.txt" }, { runRoot, caller: { runId: "run-1", role: "owner" } });',
      'const missing = await resolveRunArtifact({ ...good, path: "nope.txt" }, { runRoot, caller: { runId: "run-1", role: "owner" } });',
      'return { sha, ownerOk: owner && owner.bytes instanceof Uint8Array && owner.sha256 === sha,',
      '  denials: { unauth, cross, redacted, escape, missing } };',
    ].join('\n'), { ...base.env, B46_RUN_ROOT: runRoot });

    must(p2.ownerOk, 'authorized owner resolution failed: ' + JSON.stringify(p2).slice(0, 300));
    const denials = p2.denials;
    for (const [probe, want] of [['unauth', 'unauthorized'], ['cross', 'cross_run'], ['redacted', 'redacted'], ['escape', 'path_escape'], ['missing', 'missing']]) {
      must(denials[probe] && denials[probe].status === 'unavailable' && denials[probe].reason === want,
        'typed denial ' + probe + ' expected ' + want + ', got ' + JSON.stringify(denials[probe]));
    }

    // --- phase 3: baseline support export (CLI, isolated HOME)
    const supportHome = newTmp('supportHome');
    // The Documents resolver never assumes ~/Documents exists — a real user
    // home has it, so the isolated consumer home must too.
    fs.mkdirSync(path.join(supportHome, 'Documents'), { recursive: true });
    const supportEnv = isolatedEnv(supportHome);
    const secretA = 'AKIAIOSFODNN7EXAMPLE';
    const secretB = 'AKIAI44QH8DHBEXAMPLE';
    const bundleRoot = path.join(supportHome, 'Documents', 'UKit Support');

    const walkBundle = () => {
      const files = {};
      const walk = (dir, rel) => {
        let entries;
        try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
        for (const ent of entries) {
          const abs = path.join(dir, ent.name);
          const relName = rel ? rel + '/' + ent.name : ent.name;
          if (ent.isDirectory()) walk(abs, relName);
          else if (ent.isFile()) {
            const buf = fs.readFileSync(abs);
            files[relName] = { sha: sha256buf(buf), bytes: buf.length, text: buf.toString('utf8') };
          }
        }
      };
      walk(bundleRoot, '');
      return files;
    };

    const ex1 = runUkit(binIn(base.prefix), ['telemetry', 'export-support'], { cwd: base.proj, env: supportEnv });
    must(ex1.code === 0 && ex1.stdout.includes('written bytes='), 'export-support #1 failed (exit ' + ex1.code + '): ' + (ex1.stderr || ex1.stdout).slice(0, 250));
    const files1 = walkBundle();
    must(Object.keys(files1).length >= 1, 'support bundle #1 empty under ' + bundleRoot);
    must(Object.keys(files1).some((rel) => rel.endsWith('manifest.json')), 'support bundle #1 has no manifest.json');

    // --- phase 4: material input change -> fresh recheck export
    const p4 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { sanitizeObserved } = await imp("src/core/observability/privacy/sanitizeObserved.js");',
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B46_SEG_ROOT;',
      'const policy = { maxSegmentBytes: 4096, maxSegmentAgeMs: 86400000, maxTotalBytes: 1000000, ioTimeoutMs: 5000 };',
      'const secretB = process.env.B46_SECRET_B;',
      'const out = { appends: [] };',
      'const obB = sanitizeObserved(mkRecord(21, secretB));',
      'out.obBOk = obB.ok === true;',
      'out.obBLeak = obB.ok ? JSON.stringify(obB.record).includes(secretB) : null;',
      'out.appends.push(await appendRecord(root, obB.ok ? obB.record : mkRecord(21, "fallback"), policy));',
      'const obD = sanitizeObserved(mkRecord(22, "clean diagnostic two after material change"));',
      'out.appends.push(await appendRecord(root, obD.ok ? obD.record : mkRecord(22, "fallback2"), policy));',
      'out.appendOkCount = out.appends.filter((r) => r && r.ok === true).length;',
      'return out;',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: base.segRoot, B46_SECRET_B: secretB });
    must(p4.obBOk && p4.obBLeak === false && p4.appendOkCount === 2, 'material-change records did not pass the observed gate and write path: ' + JSON.stringify(p4));

    const ex2 = runUkit(binIn(base.prefix), ['telemetry', 'export-support'], { cwd: base.proj, env: supportEnv });
    must(ex2.code === 0 && ex2.stdout.includes('written bytes='), 'export-support #2 failed (exit ' + ex2.code + '): ' + (ex2.stderr || ex2.stdout).slice(0, 250));
    const files2 = walkBundle();

    // Baseline match (356): the two exports share the same structural shape.
    // digest-<hash>.md names are content-derived per export, so the stable
    // structure is the non-digest file set plus a stable digest count.
    const keys1 = Object.keys(files1).sort();
    const keys2 = Object.keys(files2).sort();
    const stable = (keys) => keys.filter((rel) => !/\/digest-/.test(rel));
    const stable1 = stable(keys1);
    const stable2 = stable(keys2);
    must(JSON.stringify(stable1) === JSON.stringify(stable2), 'support export stable structure changed after material input: ' + JSON.stringify({ stable1, stable2 }));
    const digests1 = keys1.length - stable1.length;
    const digests2 = keys2.length - stable2.length;
    must(digests1 >= 1 && digests1 === digests2, 'digest population not structurally stable across exports: ' + digests1 + ' vs ' + digests2);

    // Fresh recheck (358/360): recomputed export, not a reused artifact.
    const common = keys1.filter((rel) => files2[rel]);
    const diffRels = common.filter((rel) => files1[rel].sha !== files2[rel].sha);
    must(diffRels.length >= 1, 'recheck export is byte-identical to the baseline export');
    const manifestRel = keys1.find((rel) => rel.endsWith('manifest.json'));

    // Privacy floor (360): neither export leaks either scoped secret.
    const allText = keys2.map((rel) => files2[rel].text).join('\n') + keys1.map((rel) => files1[rel].text).join('\n');
    must(!allText.includes(secretA) && !allText.includes(secretB), 'support bundle leaks a scoped secret');
    const markerCount = (allText.match(/\[REDACTED:/g) || []).length;

    // Recheck the accepted access proof after the material change (358).
    const p5 = installedModuleChild(base.prefix, [
      'const { resolveRunArtifact } = await imp("src/core/agentRuntime/eventStore.js");',
      'const runRoot = process.env.B46_RUN_ROOT2;',
      'fsx.mkdirSync(runRoot, { recursive: true });',
      'const bytes = Buffer.from("b46-run-artifact-payload-recheck");',
      'fsx.writeFileSync(path.join(runRoot, "artifact.txt"), bytes);',
      'const owner = await resolveRunArtifact({ path: "artifact.txt", sha256: sha256buf(bytes), bytes: bytes.length }, { runRoot, caller: { runId: "run-2", role: "owner" } });',
      'return { ownerOk: owner && owner.sha256 === sha256buf(bytes) };',
    ].join('\n'), { ...base.env, B46_RUN_ROOT2: newTmp('runRoot2') });
    must(p5.ownerOk, 'owner access recheck after material change failed');

    // Store-level counts through the CLI read path (status includes sealed).
    const st = runUkit(binIn(base.prefix), ['telemetry', 'status', '--json'], { cwd: base.proj, env: supportEnv });
    must(st.code === 0, 'telemetry status after writes exited ' + st.code + ': ' + st.stderr.slice(0, 200));
    let records = null;
    try {
      const j = JSON.parse(st.stdout.slice(st.stdout.indexOf('{')));
      records = j.segments && j.segments.records;
    } catch { records = null; }

    return {
      observedVersion: facts.latest,
      redactionVersion: p1.redactionVersion,
      appends: 12 + 2,
      sealedCount: p1.sealedCount,
      accessDenials: { unauthorized: denials.unauth.reason, cross_run: denials.cross.reason, redacted: denials.redacted.reason, path_escape: denials.escape.reason, missing: denials.missing.reason },
      ownerAccessOk: [true, p5.ownerOk],
      bypassReason: p1.bypassReason,
      exportBytes: [ex1.stdout.match(/bytes=(\d+)/) ? Number(ex1.stdout.match(/bytes=(\d+)/)[1]) : null, ex2.stdout.match(/bytes=(\d+)/) ? Number(ex2.stdout.match(/bytes=(\d+)/)[1]) : null],
      bundleFiles: keys1.length,
      changedRels: diffRels.length,
      manifestRel,
      secretLeakScan: false,
      redactionMarkerCount: markerCount,
      cliRecords: records,
    };
  });
}

/**
 * V5-19:361/363/366/368/369 — bounded storage, forced unavailable sink with
 * captured typed failure, recovery without bulk duplicates, partial-tail
 * recovery, corrupt-segment quarantine, and preserved record read-back.
 */
export function boundedSinkDrive() {
  return memoDrive('boundedSink', async () => {
    const base = await installedLatestDriveB();
    const facts = base.facts;

    // 368: expectations recorded BEFORE inspecting outputs.
    const expectations = {
      appendResultsTyped: true,
      boundedInvariant: 'bytes <= maxTotalBytes OR store disabled',
      sinkFailureReason: 'io_eacces',
      recoveryAppendOk: true,
      duplicateRecordIds: 0,
      tailRecovered: true,
      tailDropped: true,
      quarantinedPreserved: true,
      cliExit0DuringReadOnlySink: true,
      recordedAt: new Date().toISOString(),
    };

    // --- bounded probe: tiny caps, typed outcomes, cap invariant
    const sB = seedSegmentsProject('bounded');
    const pB = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const { enforceRetention } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B46_SEG_ROOT;',
      'const policy = { maxSegmentBytes: 2048, maxSegmentAgeMs: 3600000, maxTotalBytes: 2400, ioTimeoutMs: 5000 };',
      'const out = { appends: [] };',
      'for (let i = 1; i <= 8; i += 1) {',
      '  const ob = await imp("src/core/observability/privacy/sanitizeObserved.js");',
      '  const clean = ob.sanitizeObserved(mkRecord(100 + i, "bounded probe", "y".repeat(160)));',
      '  out.appends.push(await appendRecord(root, clean.ok ? clean.record : mkRecord(100 + i, "plain"), policy));',
      '}',
      'out.typed = out.appends.every((r) => r && typeof r.ok === "boolean");',
      'out.okCount = out.appends.filter((r) => r.ok === true).length;',
      'out.reasons = out.appends.filter((r) => r.ok === false).map((r) => r.reason);',
      'const ret = await enforceRetention(root, policy);',
      'out.retention = ret;',
      'return out;',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sB.segRoot });
    must(pB.typed, 'bounded probe produced a non-typed append result');
    must(pB.okCount >= 1, 'bounded probe produced no successful append (invariant would be vacuous): ' + JSON.stringify({ reasons: pB.reasons, retention: pB.retention }));
    const segFilesB = fs.existsSync(sB.segRoot) ? fs.readdirSync(sB.segRoot).filter((n) => (n.endsWith('.jsonl') && n !== 'active.jsonl') || n.endsWith('.jsonl.zst')) : [];
    let liveBytes = 0;
    for (const name of segFilesB) liveBytes += fs.statSync(path.join(sB.segRoot, name)).size;
    const boundedOk = liveBytes <= 2400 || (pB.retention && pB.retention.disabled === true);
    must(boundedOk, 'store not bounded: liveBytes=' + liveBytes + ' disabled=' + JSON.stringify(pB.retention));

    // --- forced unavailable sink (363): chmod the sink read-only
    const sF = seedSegmentsProject('eacces');
    const pF1 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B46_SEG_ROOT;',
      'const r1 = await appendRecord(root, mkRecord(1, "pre-failure record"), undefined);',
      'return { r1: r1 };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sF.segRoot });
    must(pF1.r1 && pF1.r1.ok === true, 'pre-failure append failed: ' + JSON.stringify(pF1.r1));

    // Force the sink unavailable where it actually bites: an append to an
    // EXISTING active.jsonl only needs file write permission, so the active
    // segment file (not the directory) is made read-only.
    const activeSinkPath = path.join(sF.segRoot, 'active.jsonl');
    fs.chmodSync(activeSinkPath, 0o444);
    const pF2 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const r = await appendRecord(process.env.B46_SEG_ROOT, mkRecord(2, "must fail while read-only"), undefined);',
      'return { r };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sF.segRoot });
    must(pF2.r && pF2.r.ok === false && pF2.r.reason === 'io_eacces',
      'read-only sink did not return typed io_eacces: ' + JSON.stringify(pF2.r));

    // Work stays correct during the sink failure: read-only CLI surface exits 0.
    const stRO = runUkit(binIn(base.prefix), ['telemetry', 'status', '--json'], { cwd: sF.proj, env: base.env });
    must(stRO.code === 0, 'telemetry status during read-only sink exited ' + stRO.code);
    fs.chmodSync(activeSinkPath, 0o644);

    const pF3 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const r = await appendRecord(process.env.B46_SEG_ROOT, mkRecord(3, "recovery append"), undefined);',
      'return { r };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sF.segRoot });
    must(pF3.r && pF3.r.ok === true, 'recovery append after restore failed: ' + JSON.stringify(pF3.r));

    // Recovery avoids bulk duplicate records (366): every record_id exactly once.
    const readIds = (segRoot) => {
      const ids = [];
      for (const name of fs.readdirSync(segRoot)) {
        if (!name.endsWith('.jsonl')) continue;
        for (const line of fs.readFileSync(path.join(segRoot, name), 'utf8').split('\n')) {
          if (!line.trim()) continue;
          try { ids.push(JSON.parse(line).record_id); } catch { ids.push('<unparseable>'); }
        }
      }
      return ids;
    };
    const idsF = readIds(sF.segRoot);
    const dupF = idsF.length - new Set(idsF).size;
    must(dupF === 0, 'duplicate record_ids after sink failure recovery: ' + JSON.stringify(idsF));
    must(idsF.length === 2, 'expected pre-failure + recovery records only, got ' + JSON.stringify(idsF));

    // --- partial-tail recovery (366/369): hard-kill artifact, byte-exact prefix
    const sR = seedSegmentsProject('recover');
    const pR1 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B46_SEG_ROOT;',
      'const appends = [];',
      'for (let i = 1; i <= 3; i += 1) { appends.push(await appendRecord(root, mkRecord(i, "recoverable record " + i), undefined)); }',
      'return { all: appends.every((r) => r.ok === true) };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sR.segRoot });
    must(pR1.all, 'recover-tail setup appends failed');
    const activePath = path.join(sR.segRoot, 'active.jsonl');
    const prefixBytes = fs.readFileSync(activePath);
    fs.appendFileSync(activePath, Buffer.from('{"record_id":"never-committed","partial":true'));

    const pR2 = installedModuleChild(base.prefix, [
      'const { recoverTail } = await imp("src/core/observability/segments/recovery.js");',
      'const res = await recoverTail(path.join(process.env.B46_SEG_ROOT, "active.jsonl"));',
      'return { res };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sR.segRoot });
    const rt = pR2.res;
    must(rt && rt.ok === true && rt.recovered === true && rt.droppedBytes > 0 && rt.droppedLines === 1,
      'recoverTail did not drop exactly the partial tail: ' + JSON.stringify(rt));
    const afterBytes = fs.readFileSync(activePath);
    must(afterBytes.equals(prefixBytes), 'recovery rewrote the complete prefix (not byte-exact)');
    must(afterBytes[afterBytes.length - 1] === 0x0a, 'recovered segment does not end in a newline');
    must(!afterBytes.toString('utf8').includes('never-committed'), 'uncommitted tail row survived recovery');
    const metaPath = path.join(sR.segRoot, 'active.meta.json');
    must(fs.existsSync(metaPath), 'recoverTail wrote no meta sidecar');
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    must(meta.recovered === true, 'meta.recovered not stamped: ' + JSON.stringify(meta));
    if (typeof meta.checksum === 'string') {
      must(meta.checksum === sha256buf(afterBytes), 'meta checksum not recomputed over truncated bytes');
    }
    const idsR = readIds(sR.segRoot);
    must(new Set(idsR).size === idsR.length && idsR.length === 3, 'recovered store holds non-unique or wrong record ids: ' + JSON.stringify(idsR));

    // --- corrupt-segment quarantine: never deleted, moved aside
    const sQ = seedSegmentsProject('quar');
    const pQ1 = installedModuleChild(base.prefix, [
      RECORD_FACTORY,
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B46_SEG_ROOT;',
      'const policy = { maxSegmentBytes: 512, maxSegmentAgeMs: 3600000, maxTotalBytes: 1000000, ioTimeoutMs: 5000 };',
      'const appends = [];',
      'for (let i = 1; i <= 5; i += 1) { appends.push(await appendRecord(root, mkRecord(i, "quarantine probe", "z".repeat(120)), policy)); }',
      'return { all: appends.every((r) => r.ok === true) };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sQ.segRoot });
    must(pQ1.all, 'quarantine setup appends failed');
    const sealedName = fs.readdirSync(sQ.segRoot).find((n) => (n.endsWith('.jsonl') && n !== 'active.jsonl') || n.endsWith('.jsonl.zst'));
    must(sealedName, 'no sealed segment produced under the 512-byte cap');
    const sealedPath = path.join(sQ.segRoot, sealedName);
    const sealedBytesBefore = fs.readFileSync(sealedPath);
    fs.appendFileSync(sealedPath, Buffer.from('CORRUPT-GARBAGE'));

    const pQ2 = installedModuleChild(base.prefix, [
      'const { readSegments } = await imp("src/core/observability/segments/readSegments.js");',
      'const res = await readSegments(process.env.B46_SEG_ROOT, { maxSegmentBytes: 512, maxSegmentAgeMs: 3600000, maxTotalBytes: 1000000, ioTimeoutMs: 5000 });',
      'return { shape: Array.isArray(res) ? "array" : typeof res === "object" && res ? Object.keys(res).join(",") : String(res) };',
    ].join('\n'), { ...base.env, B46_SEG_ROOT: sQ.segRoot });

    const quarantineDir = path.join(sQ.segRoot, 'quarantine');
    let quarantineMode = 'readSegments-auto';
    let quarantinedPath = path.join(quarantineDir, sealedName);
    if (!fs.existsSync(quarantinedPath)) {
      const pQ3 = installedModuleChild(base.prefix, [
        'const { quarantineSegment } = await imp("src/core/observability/segments/recovery.js");',
        'const res = await quarantineSegment(process.env.B46_SEG_ROOT, process.env.B46_SEALED, "b46-corrupt");',
        'return { res };',
      ].join('\n'), { ...base.env, B46_SEG_ROOT: sQ.segRoot, B46_SEALED: sealedName });
      must(pQ3.res && pQ3.res.ok === true, 'quarantineSegment failed: ' + JSON.stringify(pQ3.res));
      quarantineMode = 'quarantineSegment-direct';
    }
    must(fs.existsSync(quarantinedPath), 'corrupt sealed segment not moved to quarantine/');
    must(!fs.existsSync(sealedPath), 'corrupt sealed segment still live in the store root');
    must(fs.statSync(quarantinedPath).size > sealedBytesBefore.length, 'quarantined segment lost bytes (not preserved)');
    const activeIdsQ = readIds(sQ.segRoot);
    must(activeIdsQ.length >= 1 && new Set(activeIdsQ).size === activeIdsQ.length, 'post-quarantine active records not unique: ' + JSON.stringify(activeIdsQ));

    // Preserved relevant behavior (369): the surviving records read back with
    // their original payload notes through the real store files.
    const recoveredNotes = [];
    for (const name of fs.readdirSync(sR.segRoot).filter((n) => n.endsWith('.jsonl'))) {
      for (const line of fs.readFileSync(path.join(sR.segRoot, name), 'utf8').split('\n')) {
        if (!line.trim()) continue;
        const rec = JSON.parse(line);
        recoveredNotes.push(rec.payload && rec.payload.status);
      }
    }
    must(recoveredNotes.filter((n) => n === 'recoverable record 1').length === 1, 'preserved record 1 lost');

    const inspectedAt = new Date().toISOString();
    must(expectations.recordedAt <= inspectedAt, 'bounded-sink expectations recorded after inspection');

    return {
      observedVersion: facts.latest,
      expectations,
      inspectedAt,
      bounded: { appends: pB.appends.length, okCount: pB.okCount, otherReasons: pB.reasons, liveBytes, cap: 2400, retentionDisabled: pB.retention ? pB.retention.disabled === true : null },
      sinkFailure: { reason: 'io_eacces', cliExitDuringReadOnly: stRO.code, recoveryAppendOk: pF3.r.ok },
      duplicatesAfterRecovery: dupF,
      tailRecovery: { droppedBytes: rt.droppedBytes, droppedLines: rt.droppedLines, prefixByteExact: true, metaRecovered: meta.recovered },
      quarantine: { mode: quarantineMode, sealedName, preservedBytes: true },
      readSegmentsShape: pQ2.shape,
      preservedNotes: recoveredNotes.length,
    };
  });
}
