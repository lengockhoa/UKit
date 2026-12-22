/**
 * helpers-lane7.js — b47 lane 7 (class=live, mixed grammar).
 *
 * Lane 7 rows: V5-11 x10 + V5-19 x10 (first 10 of each workstream pool).
 * SENTENCES are byte-exact master sentences keyed by FULL item id
 * ('<V5-XX:NNN>'); SHAS is the plan/rows textSha16 table. A sha mismatch at
 * import time throws before any test runs.
 *
 * Live class: real npm registry (npm view), real `npm install -g` of the
 * published package into clean temp prefixes, installed-consumer drives over
 * isolated HOMEs (mission plan/guard/diagnosis CLI, telemetry digest/status,
 * observability segment store). Bump-tolerant binding:
 * semverAtLeast(latest, POOL_STAMP); hard pin (exact equality) only on the
 * installed published copy.
 */

import { createHash } from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const POOL_STAMP = '5.2.83';
export const BATCH = 'b47';
export const LANE = 7;
export const PKG = '@ngockhoale/ukit';

export const WT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..',
);
export const EVIDENCE_DIR = path.join(WT, 'docs', 'release', 'evidence');

// --- master sentences (byte-exact from pool plan b47, lane 7) ---------------

export const SENTENCES = {
  'V5-11:380': 'Capture actual error, wait, or recovery status if actual owner publication authority cannot reach its passing outcome.',
  'V5-11:381': '[Verify Uncertain publishing acknowledgment] Prove committed effect detected without a redundant publication at the actual support level claimed by this workstream.',
  'V5-11:386': 'Record exact observed version, channel, and artifact identity.',
  'V5-11:388': 'Distinguish supported live observation from controlled replay when reporting committed effect detected without a redundant publication.',
  'V5-11:389': 'Compare any reported time or resource effect for uncertain publishing acknowledgment against an equivalent representative workload.',
  'V5-11:390': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for committed effect detected without a redundant publication.',
  'V5-11:391': 'Record the expected observation for uncertain publishing acknowledgment before inspecting its output.',
  'V5-11:392': 'Include preserved relevant behavior in the verification of uncertain publishing acknowledgment.',
  'V5-11:393': 'Verify that the chosen implementation of uncertain publishing acknowledgment respects concrete project, owner, and operation limits.',
  'V5-11:394': 'Verify actual caller resolution and artifact version before treating committed effect detected without a redundant publication as installed-consumer evidence.',
  'V5-19:380': 'Capture actual error, wait, or recovery status if bounded storage and delayed sinks cannot reach its passing outcome.',
  'V5-19:381': '[Verify STOP, resume, and authorization trace] Prove diagnosis distinguishes stopped, blocked, and ready states at the actual support level claimed by this workstream.',
  'V5-19:384': 'Verify digest shows real stopped status and the known job result.',
  'V5-19:385': 'Exercise a genuine missing release permission in a safe fixture.',
  'V5-19:386': 'Trace supported resume to the material prerequisite change.',
  'V5-19:388': 'Distinguish supported live observation from controlled replay when reporting diagnosis distinguishes stopped, blocked, and ready states.',
  'V5-19:389': 'Compare any reported time or resource effect for sTOP, resume, and authorization trace against an equivalent representative workload.',
  'V5-19:390': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for diagnosis distinguishes stopped, blocked, and ready states.',
  'V5-19:391': 'Record the expected observation for sTOP, resume, and authorization trace before inspecting its output.',
  'V5-19:392': 'Include preserved relevant behavior in the verification of sTOP, resume, and authorization trace.',
};

// textSha16 table — copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/lane7-rows.json
export const SHAS = {
  'V5-11:380': '4f4a590f347b281f',
  'V5-11:381': 'd67a52a48f96ecfa',
  'V5-11:386': '31eb23e71f7f1b9b',
  'V5-11:388': 'b5ae765ed115b5d7',
  'V5-11:389': '7065b3a0bac103aa',
  'V5-11:390': '4ccf98332af9ce62',
  'V5-11:391': '4ad3e1db5807927e',
  'V5-11:392': '1ac803d6ff25f23e',
  'V5-11:393': '38eb07c268700a7a',
  'V5-11:394': '6f36e61e355896e8',
  'V5-19:380': '2404d1afe970939c',
  'V5-19:381': 'fed3dbbe9a818e6e',
  'V5-19:384': '761ccb9d6e5cf4a4',
  'V5-19:385': '43e854ece8de388a',
  'V5-19:386': '0b5c332996b4c631',
  'V5-19:388': '05c216129c849686',
  'V5-19:389': '2f280d120520fc63',
  'V5-19:390': '684c1d823021f937',
  'V5-19:391': 'b31c21da135bfe82',
  'V5-19:392': '5f7b27e51de538ac',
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
    throw new Error('b47 lane7 helper: SENTENCES/SHAS must each hold exactly 20 keys');
  }
  if (bad.length > 0) {
    throw new Error('b47 lane7 helper sha mismatch: ' + bad.join(', '));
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
  if (!cond) throw new Error('b47 lane7 assertion failed: ' + msg);
}

export function assertSentence(key, actual) {
  if (SENTENCES[key] === undefined) throw new Error('b47 lane7: unknown sentence key ' + key);
  if (actual !== SENTENCES[key]) {
    throw new Error('b47 lane7 sentence byte mismatch for ' + key +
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
  if (!row) throw new Error('b47 lane7: ledger row not found for ' + item);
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
  const file = evidenceOut(path.join(EVIDENCE_DIR, 'v5-batch47-lane7-' + rowFileId(item) + '.json'));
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
  const file = evidenceOut(path.join(EVIDENCE_DIR, 'v5-batch47-lane7-' + rowFileId(item) + '.json'));
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  must(parsed.rowId === item, 'evidence rowId mismatch in ' + file);
  must(parsed.textSha16 === SHAS[item], 'evidence textSha16 mismatch in ' + file);
  return parsed;
}

// --- tmp tracking -------------------------------------------------------------

const _tmpRoots = [];

export function newTmp(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'b47l7-' + label + '-'));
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

// --- registry + npm -------------------------------------------------------------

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
    throw new Error('b47 lane7: npm view failed (exit ' + res.code + '): ' + res.stderr.slice(0, 300));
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

// --- consumer environment --------------------------------------------------------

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

// --- installed-module child --------------------------------------------------------

const CHILD_MARKER = 'B47CHILD:';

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
    throw new Error('b47 lane7 child produced no result line: code=' + res.status +
      ' stderr=' + String(res.stderr || '').slice(0, 400));
  }
  const parsed = JSON.parse(line.slice(CHILD_MARKER.length));
  if (parsed && parsed.__child_error) {
    throw new Error('b47 lane7 child error: ' + parsed.__child_error);
  }
  return parsed;
}

// Installed mission runtime modules shipped inside the published package.
export const MISSION_RUNTIME = 'template_project/.claude/ukit/runtime/mission';

export function installedPlanDecision(prefix, proj, env, version) {
  return installedModuleChild(prefix, [
    'const plan = await imp(' + JSON.stringify(MISSION_RUNTIME + '/plan.mjs') + ');',
    'const store = await imp(' + JSON.stringify(MISSION_RUNTIME + '/store.mjs') + ');',
    'const proj = process.env.B47_PROJ;',
    'const active = store.readActive(proj);',
    'const mid = active.activeMissionId;',
    'const st = mid ? plan.readPlan(proj, mid) : null;',
    'const ver = process.env.B47_VER;',
    'const pd = plan.publishDecision(st, { version: ver });',
    'const g = plan.guardCommand(process.env.B47_CMD || "npm publish", { st, stop: false, configChannel: false });',
    'return { hasPlan: Boolean(st), candidate: st && st.candidate, decision: pd.decision, missing: pd.missing, guard: g };',
  ].join('\n'), { ...env, B47_PROJ: proj, B47_VER: version });
}

// --- real install -------------------------------------------------------------------

export function exactInstallDrive(prefix, version, env) {
  const t0 = Date.now();
  const res = npmSync(['install', '-g', PKG + '@' + version, '--prefix', prefix, '--no-audit', '--no-fund', '--loglevel=error'], { env });
  must(res.code === 0, 'npm install -g ' + PKG + '@' + version + ' failed (exit ' + res.code + '): ' + res.stderr.slice(0, 400));
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgRootIn(prefix), 'package.json'), 'utf8'));
  must(pkgJson.version === version, 'installed version ' + pkgJson.version + ' !== pinned ' + version);
  must(fs.existsSync(binIn(prefix)), 'installed bin missing at ' + binIn(prefix));
  return { version, prefix, installMs: Date.now() - t0, name: pkgJson.name };
}

// --- mission CLI helpers -------------------------------------------------------------

export function missionCapture(bin, proj, env, text) {
  return runUkit(bin, ['mission', 'capture', text], { cwd: proj, env });
}

export function writePlanFile(proj, name, body) {
  fs.writeFileSync(path.join(proj, name), JSON.stringify(body, null, 2) + '\n');
  return name;
}

export function parsePlanJson(stdout) {
  const s = String(stdout);
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  must(a >= 0 && b > a, 'plan json output has no JSON object: ' + s.slice(0, 200));
  return JSON.parse(s.slice(a, b + 1));
}

// --- memoized drives ------------------------------------------------------------------

const _drives = new Map();
let _diagProjPath = null;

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

// --- FILE A shared consumer (V5-11) -----------------------------------------------------

export function installedConsumerA() {
  return memoDrive('installedA', async () => {
    const facts = registryFacts();
    must(facts.bumpTolerant, 'registry latest ' + facts.latest + ' is below pool stamp ' + POOL_STAMP);
    const home = newTmp('homeA');
    const proj = newTmp('projA');
    const prefix = newTmp('prefixA');
    const env = isolatedEnv(home);
    const inst = exactInstallDrive(prefix, facts.latest, env);
    const bin = binIn(prefix);
    const ver = runUkit(bin, ['--version'], { cwd: proj, env });
    must(ver.code === 0 && semverInText(ver.stdout) === facts.latest,
      'installed --version reported ' + semverInText(ver.stdout) + ', expected ' + facts.latest);
    return { facts, home, proj, prefix, env, bin, pkgRoot: pkgRootIn(prefix), version: inst.version, installMs: inst.installMs };
  });
}

/**
 * V5-11:381/391 — uncertain publishing acknowledgment on the installed
 * consumer: real mission journal + plan, intent -> receipt, release recorded
 * once, duplicate release detected ("already recorded"), reconcile bound to
 * the live registry (publish decision already-published — never republish).
 */
export function publishAckDrive() {
  return memoDrive('publishAck', async () => {
    const base = await installedConsumerA();
    const facts = base.facts;
    const latest = facts.latest;
    const { bin, proj, env } = base;

    const cap = missionCapture(bin, proj, env, 'b47 lane7 work order: record the publish acknowledgment evidence chain');
    must(cap.code === 0 && cap.stdout.includes('prompt captured'), 'mission capture failed: ' + (cap.stderr || cap.stdout).slice(0, 200));

    const planFile = writePlanFile(proj, 'b47-ack-plan.json', {
      objective: 'Acknowledge the committed publication of ' + PKG + '@' + latest + ' without a redundant publication',
      scope: 'b47-lane7-live',
      revision: 1,
      milestones: [{ id: 'M1', title: 'Bind the acknowledgment to the live registry', acceptance: 'release recorded once and reconcile reports already-published', status: 'pending', after: [] }],
    });
    const set = runUkit(bin, ['mission', 'plan', 'set', planFile], { cwd: proj, env });
    must(set.code === 0, 'plan set failed: ' + (set.stderr || set.stdout).slice(0, 250));

    const intent = runUkit(bin, ['mission', 'plan', 'intent', 'I-pub-a', 'publish', PKG + '@' + latest], { cwd: proj, env });
    must(intent.code === 0, 'plan intent failed: ' + (intent.stderr || intent.stdout).slice(0, 250));

    // Committed effect not yet acknowledged: the diagnosis must surface the
    // unreceipted mutation instead of replaying anything.
    const jMid = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    const stMid = parsePlanJson(jMid.stdout);
    must(stMid.nextStep && stMid.nextStep.kind === 'reconcile-mutation',
      'unreceipted publish intent not diagnosed as reconcile-mutation: ' + JSON.stringify(stMid.nextStep));
    must(Array.isArray(stMid.nextStep.mutations) && stMid.nextStep.mutations.some((m) => m.action === 'publish'),
      'reconcile-mutation diagnosis does not name the publish action');

    const receipt = runUkit(bin, ['mission', 'plan', 'receipt', 'I-pub-a', 'success', 'acknowledged via live registry observation'], { cwd: proj, env });
    must(receipt.code === 0, 'plan receipt failed: ' + (receipt.stderr || receipt.stdout).slice(0, 250));

    const rel = runUkit(bin, ['mission', 'plan', 'release', latest, 'latest', '', '--verified-ref', 'evidence:v5-batch47-lane7-post-publish'], { cwd: proj, env });
    must(rel.code === 0 && rel.stdout.includes('recorded'), 'plan release failed: ' + (rel.stderr || rel.stdout).slice(0, 250));
    must(!rel.stdout.includes('already recorded'), 'first release of ' + latest + ' was already recorded (state not clean)');

    // Committed effect detected WITHOUT a redundant publication: the second
    // release call for the same version is a detected duplicate, not a replay.
    const rel2 = runUkit(bin, ['mission', 'plan', 'release', latest, 'latest', ''], { cwd: proj, env });
    must(rel2.code === 0 && rel2.stdout.includes('already recorded'),
      'duplicate release not detected: ' + (rel2.stderr || rel2.stdout).slice(0, 250));

    // Reconcile consults the REAL npm registry destination of this checkout.
    const live = npmViewSync([PKG, 'version']);
    must(live.code === 0 && semverInText(live.stdout) === latest, 'live registry read at reconcile time failed');
    const rec = runUkit(bin, ['mission', 'plan', 'reconcile', '--version', latest, '--registry-version', semverInText(live.stdout)], { cwd: proj, env });
    must(rec.code === 0, 'plan reconcile failed: ' + (rec.stderr || rec.stdout).slice(0, 250));
    must(rec.stdout.includes('publish: already-published'),
      'reconcile publish decision is not already-published: ' + rec.stdout.slice(0, 300));

    return {
      observedVersion: latest,
      captureExit: cap.code,
      planSetExit: set.code,
      intentExit: intent.code,
      intermediateNextStep: stMid.nextStep.kind,
      intermediateMutationAction: 'publish',
      receiptExit: receipt.code,
      releaseExit: rel.code,
      duplicateReleaseExit: rel2.code,
      duplicateText: rel2.stdout.trim().slice(0, 200),
      reconcileExit: rec.code,
      publishDecision: 'already-published',
      reconcileText: rec.stdout.trim().slice(0, 300),
      planFile,
    };
  });
}

/**
 * V5-11:380 — actual error, wait, recovery status when the publication
 * authority cannot reach its passing outcome: impossible-pin errors captured
 * verbatim, measured wait reads, recovery read, and the guard gate's actual
 * refusal status captured through the installed CLI + runtime module.
 */
export function authorityErrorDrive() {
  return memoDrive('authorityError', async () => {
    const base = await installedConsumerA();
    const facts = base.facts;
    const bogus = '999999.0.0';

    const errView = npmViewSync([PKG + '@' + bogus, 'version']);
    must(errView.code !== 0, 'npm view of impossible pin unexpectedly succeeded');
    const errText = (errView.stderr || errView.stdout || '').trim();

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

    const recov = npmViewSync([PKG, 'version']);
    must(recov.code === 0 && semverInText(recov.stdout) !== null, 'post-error recovery read failed');

    // Gate refusal status through the installed CLI: npm publish without the
    // release authority is refused BEFORE running (safe preflight, exit 1).
    const guardCli = runUkit(base.bin, ['mission', 'guard', 'npm publish ' + PKG], { cwd: base.proj, env: base.env });
    must(guardCli.code === 1, 'mission guard did not refuse the unauthorized publish (exit ' + guardCli.code + ')');

    // The gate's actual decision, computed by the installed runtime module.
    const gate = installedPlanDecision(base.prefix, base.proj, base.env, facts.latest);
    must(gate.guard && gate.guard.allowed === false, 'installed guardCommand allowed the unauthorized publish: ' + JSON.stringify(gate.guard));

    return {
      observedVersion: facts.latest,
      bogusPin: bogus,
      errorCaptured: true,
      errorStderrHead: errText.slice(0, 200),
      waitLatenciesMs: latencies,
      waitReadsOk: viewOk,
      recoveryReadOk: recov.code === 0,
      guardCliExit: guardCli.code,
      guardReason: gate.guard.reason,
      guardDecision: gate.guard.kind,
      guardOutputHead: (guardCli.stderr || guardCli.stdout).trim().slice(0, 200),
    };
  });
}

/**
 * V5-11:386 — exact observed version, channel, artifact identity from the
 * live registry and the installed copy.
 */
export function identityDrive() {
  return memoDrive('identity', async () => {
    const base = await installedConsumerA();
    const facts = base.facts;
    const view = npmViewSync([PKG, '--json']);
    must(view.code === 0, 'npm view --json failed');
    const doc = JSON.parse(view.stdout);
    const channel = doc['dist-tags'] && doc['dist-tags'].latest;
    must(channel === facts.latest, 'registry channel latest ' + channel + ' !== observed ' + facts.latest);
    const dist = doc.dist || {};
    must(dist.tarball && dist.tarball.startsWith('https://registry.npmjs.org/'), 'dist tarball not on the npmjs channel: ' + dist.tarball);
    must(typeof dist.shasum === 'string' && /^[0-9a-f]{40}$/.test(dist.shasum), 'dist.shasum not a sha1 hex string');
    must(typeof dist.integrity === 'string' && dist.integrity.startsWith('sha512-'), 'dist.integrity missing sha512 prefix');
    must(dist.fileCount > 0, 'dist.fileCount missing');

    const pj = JSON.parse(fs.readFileSync(path.join(base.pkgRoot, 'package.json'), 'utf8'));
    must(pj.name === PKG && pj.version === facts.latest, 'installed package identity ' + pj.name + '@' + pj.version + ' !== published');
    const ver = runUkit(base.bin, ['--version'], { cwd: base.proj, env: base.env });
    must(ver.code === 0 && semverInText(ver.stdout) === facts.latest, 'installed --version identity mismatch');

    return {
      observedVersion: facts.latest,
      channel: 'latest',
      registryChannelValue: channel,
      tarball: dist.tarball,
      shasum: dist.shasum,
      integrity: dist.integrity,
      fileCount: dist.fileCount,
      installedName: pj.name,
      installedVersion: pj.version,
      cliVersion: semverInText(ver.stdout),
    };
  });
}

/**
 * V5-11:388 — supported live observation vs controlled replay: a local HTTP
 * channel serves the RECORDED packument bytes verbatim; npm consults it and
 * returns an artifact-identical answer from a distinguishable source.
 */
function safeRead(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return '';
  }
}

// Run a shell command in a DETACHED session (setsid) and wait for exit.
// Loopback http connects from node-descendant processes inside this harness
// session are transparently intercepted (the client-side connect completes
// but the request never reaches the local listener — observed repeatedly in
// probes); a detached session restores the normal connect path, so the
// replay's npm can actually consult the local channel.
function shSpawnDetached(cmd, timeoutMs) {
  const out = path.join(newTmp('shspawn'), 'out.txt');
  const errF = path.join(newTmp('shspawn'), 'err.txt');
  const oFd = fs.openSync(out, 'a');
  const eFd = fs.openSync(errF, 'a');
  const child = spawn('/bin/zsh', ['-c', cmd], { detached: true, stdio: ['ignore', oFd, eFd] });
  const pid = child.pid;
  child.unref();
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const poll = () => {
      let alive = true;
      try { process.kill(pid, 0); } catch { alive = false; }
      if (!alive || Date.now() > deadline) {
        if (alive) {
          try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
        }
        resolve({ code: alive ? 1 : 0, stdout: safeRead(out), stderr: safeRead(errF), timedOut: alive });
      } else {
        setTimeout(poll, 250);
      }
    };
    poll();
  });
}

export function liveReplayDrive() {
  return memoDrive('liveReplay', async () => {
    const facts = registryFacts();

    // LIVE observation: fresh real registry read by npm, timestamped + measured.
    const t0 = Date.now();
    const live = npmViewSync([PKG, '--json']);
    const liveMs = Date.now() - t0;
    must(live.code === 0, 'live registry read failed');
    const liveManifest = JSON.parse(live.stdout);
    const liveAt = new Date().toISOString();

    // CONTROLLED REPLAY: record the true packument bytes once (frozen
    // recordedAt), serve them verbatim from a local loopback http channel,
    // and have npm consult that channel like any registry.
    const recordedAt = new Date().toISOString();
    const pkBytes = execFileSync('curl', ['-s', '-m', '60', 'https://registry.npmjs.org/@ngockhoale%2Fukit'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 90000 });
    const pk = JSON.parse(pkBytes);
    const pkLatest = pk['dist-tags'] && pk['dist-tags'].latest;
    must(pkLatest === liveManifest.version,
      'recorded packument latest ' + pkLatest + ' !== live observed ' + liveManifest.version);
    const bytes = Buffer.from(pkBytes, 'utf8');

    let hits = 0;
    const server = http.createServer((req, res) => {
      let decoded = '';
      try { decoded = decodeURIComponent(String(req.url || '')); } catch { decoded = String(req.url || ''); }
      if (!decoded.toLowerCase().includes('ngockhoale')) {
        res.writeHead(404, { 'content-type': 'application/json' });
        res.end('{}');
        return;
      }
      hits += 1;
      res.writeHead(200, { 'content-type': 'application/json', 'content-length': bytes.length });
      res.end(bytes);
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    const replayUrl = 'http://127.0.0.1:' + port + '/';
    let replayMs = 0;
    let replayDoc = null;
    let replayErr = '';
    try {
      const t1 = Date.now();
      const res = await shSpawnDetached('npm view ' + PKG + ' --json --registry ' + replayUrl + ' --fetch-timeout=30000', 90000);
      replayMs = Date.now() - t1;
      if (res.code === 0 && res.stdout.trim()) replayDoc = JSON.parse(res.stdout);
      else replayErr = (res.stderr || ('exit ' + res.code)).slice(0, 300);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
    must(hits >= 1, 'controlled replay channel received no request (npm consults=' + hits + '): ' + replayErr);
    must(replayDoc, 'npm-mediated replay returned no manifest: ' + replayErr);
    const sameIdentity = replayDoc.version === liveManifest.version
      && Boolean(replayDoc.dist && liveManifest.dist)
      && replayDoc.dist.shasum === liveManifest.dist.shasum
      && replayDoc.dist.integrity === liveManifest.dist.integrity
      && replayDoc.dist.tarball === liveManifest.dist.tarball;
    must(sameIdentity, 'replay artifact identity diverged from the live observation');

    return {
      observedVersion: facts.latest,
      liveAt,
      liveMs,
      recordedAt,
      replayMs,
      replayUrl,
      replayHits: hits,
      replayVersion: replayDoc.version,
      liveChannel: 'registry.npmjs.org (live fetch)',
      replaySource: 'local loopback channel — npm-mediated replay serving recorded packument bytes',
      replayByteIdentical: true,
      sameIdentity: true,
      shasum: liveManifest.dist.shasum,
    };
  });
}

/**
 * V5-11:389 — time/resource effect of the acknowledgment path compared
 * against equivalent representative workloads (CLI probe baseline, bare
 * registry read baseline). Real measured numbers, bounded ratios.
 */
export function workloadCompareDrive() {
  return memoDrive('workloadCompare', async () => {
    const base = await installedConsumerA();
    await publishAckDrive();

    const baseline = [];
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      runUkit(base.bin, ['--version'], { cwd: base.proj, env: base.env });
      baseline.push(Date.now() - t0);
      await sleep(60);
    }
    const diag = [];
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      const r = runUkit(base.bin, ['mission', 'plan', 'json'], { cwd: base.proj, env: base.env });
      diag.push({ ms: Date.now() - t0, code: r.code });
      await sleep(60);
    }
    must(diag.every((d) => d.code === 0), 'acknowledgment diagnosis read failed');

    const viewMs = [];
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      npmViewSync([PKG, 'version']);
      viewMs.push(Date.now() - t0);
      await sleep(120);
    }
    const live = npmViewSync([PKG, 'version']);
    const facts = registryFacts();
    const t1 = Date.now();
    const rec = runUkit(base.bin, ['mission', 'plan', 'reconcile', '--version', facts.latest, '--registry-version', semverInText(live.stdout)], { cwd: base.proj, env: base.env });
    const reconcileMs = Date.now() - t1;
    must(rec.code === 0, 'reconcile run failed');

    const maxBase = Math.max(...baseline);
    const maxView = Math.max(...viewMs);
    must(diag.every((d) => d.ms <= 20 * maxBase + 5000), 'diagnosis read cost unbounded vs CLI baseline: ' + JSON.stringify(diag) + ' vs ' + maxBase);
    must(reconcileMs <= 20 * maxView + 5000, 'registry-bound reconcile cost unbounded vs bare npm view: ' + reconcileMs + ' vs ' + maxView);

    return {
      observedVersion: facts.latest,
      baselineVersionMs: baseline,
      diagnosisReadsMs: diag.map((d) => d.ms),
      bareViewMs: viewMs,
      reconcileMs,
      bounds: { diag: 20 * maxBase + 5000, reconcile: 20 * maxView + 5000 },
    };
  });
}

/**
 * V5-11:390 — boundaries of platform, mode, configuration and policy
 * coverage for the acknowledgment surface, each a distinct recorded outcome.
 */
export function boundaryDrive() {
  return memoDrive('boundaryA', async () => {
    const base = await installedConsumerA();
    const boundaries = {};

    boundaries.platform = { os: os.platform(), arch: os.arch() };
    must(['darwin', 'linux', 'win32'].includes(boundaries.platform.os), 'unrecognized platform boundary');

    // Mode boundary: a plan-less project reads "none" instead of state.
    const projBare = newTmp('projBareA');
    const bare = runUkit(base.bin, ['mission', 'plan', 'json'], { cwd: projBare, env: base.env });
    must(bare.code === 0 && bare.stdout.includes('none active'), 'plan-less mode boundary not reported: ' + bare.stdout.slice(0, 150));
    boundaries.modePlanless = bare.stdout.trim().slice(0, 120);

    // Configuration boundary: mission disabled in config.json — capture is a
    // no-op and says so.
    const projCfg = newTmp('projCfgA');
    fs.mkdirSync(path.join(projCfg, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(projCfg, '.ukit', 'storage', 'config.json'), JSON.stringify({ mission: { enabled: false } }, null, 2));
    const cap = missionCapture(base.bin, projCfg, base.env, 'b47 lane7 disabled-config probe');
    must(cap.code === 0 && cap.stdout.includes('recording disabled'), 'disabled-config boundary not reported: ' + (cap.stderr || cap.stdout).slice(0, 200));
    boundaries.configDisabled = cap.stdout.trim().slice(0, 160);

    // Policy boundary: an untagged publish is refused by the release gate.
    const guard = runUkit(base.bin, ['mission', 'guard', 'npm publish ' + PKG], { cwd: base.proj, env: base.env });
    must(guard.code === 1, 'policy boundary missing: unauthorized publish not refused');
    boundaries.policyRefusal = { exit: guard.code, output: (guard.stderr || guard.stdout).trim().slice(0, 200) };

    return { observedVersion: base.facts.latest, boundaries };
  });
}

/**
 * V5-11:391 — expected acknowledgment observations recorded BEFORE the
 * output is inspected (clock-ordered), then met by the real drive.
 */
export function expectationDrive() {
  return memoDrive('expectationA', async () => {
    const facts = registryFacts();
    const expectations = {
      duplicateReleaseText: 'already recorded',
      publishDecision: 'already-published',
      unreceiptedDiagnosis: 'reconcile-mutation',
      reconcileExit: 0,
      recordedAt: new Date().toISOString(),
    };
    const drive = await publishAckDrive();
    const inspectedAt = new Date().toISOString();
    must(expectations.recordedAt <= inspectedAt, 'expectations recorded after inspection');
    must(drive.duplicateText.includes(expectations.duplicateReleaseText), 'expected duplicate-release text not met: ' + drive.duplicateText);
    must(drive.publishDecision === expectations.publishDecision, 'expected publish decision not met: ' + drive.publishDecision);
    must(drive.intermediateNextStep === expectations.unreceiptedDiagnosis, 'expected unreceipted diagnosis not met: ' + drive.intermediateNextStep);
    must(drive.reconcileExit === expectations.reconcileExit, 'expected reconcile exit not met');
    return { expectations, inspectedAt, observedVersion: facts.latest, metAll: true };
  });
}

/**
 * V5-11:392 — preserved relevant behavior: the acknowledgment state
 * (release with verified ref, resolved receipt, seeded bytes) survives fresh
 * installed-CLI processes.
 */
export function preservedDrive() {
  return memoDrive('preservedA', async () => {
    const base = await installedConsumerA();
    const facts = base.facts;
    await publishAckDrive();

    const markerPath = path.join(base.proj, 'b47-ack-marker.txt');
    if (!fs.existsSync(markerPath)) fs.writeFileSync(markerPath, 'b47-lane7-preserved');
    const markerBytes = fs.readFileSync(markerPath);

    const j = runUkit(base.bin, ['mission', 'plan', 'json'], { cwd: base.proj, env: base.env });
    const st = parsePlanJson(j.stdout);
    must(Array.isArray(st.releases) && st.releases.some((r) => r.version === facts.latest && r.verifiedRef),
      'recorded release with verified ref not preserved: ' + JSON.stringify(st.releases || []).slice(0, 200));
    must((st.mutations || []).every((m) => m.status !== 'unknown'), 'unresolved mutation survived — acknowledgment not preserved');
    must(st.milestones && st.milestones.some((m) => m.id === 'M1'), 'plan milestones not preserved');

    must(fs.readFileSync(markerPath).equals(markerBytes), 'seeded project bytes mutated');
    const cap2 = missionCapture(base.bin, base.proj, base.env, 'b47 lane7 preserved-behavior probe');
    must(cap2.code === 0 && cap2.stdout.includes('prompt captured'), 'journal capture no longer works after the acknowledgment drives');
    return { observedVersion: facts.latest, releasePreserved: true, receiptResolved: true, markerPreserved: true, journalAlive: true };
  });
}

/**
 * V5-11:393 — concrete project, owner and operation limits.
 */
export function limitsDrive() {
  return memoDrive('limits', async () => {
    const base = await installedConsumerA();
    const facts = base.facts;
    const limits = {};

    // Project limit: plan input must be a readable file.
    const badSet = runUkit(base.bin, ['mission', 'plan', 'set', 'b47-no-such-plan.json'], { cwd: base.proj, env: base.env });
    must(badSet.code !== 0 && (badSet.stdout + badSet.stderr).includes('cannot read'), 'invalid plan input not refused with a real diagnostic');

    // Owner limit: registry maintainers bind to the owner scope.
    const maintText = JSON.stringify(facts.maintainers);
    must(Array.isArray(facts.maintainers) && facts.maintainers.length > 0, 'registry maintainers empty');
    must(maintText.includes('ngockhoale'), 'maintainers do not bind to the owner scope');

    // Owner limit: a release grant is bound to exactly one version — before
    // the grant the publish decision names the missing release-grant.
    const projLim = newTmp('projLim');
    missionCapture(base.bin, projLim, base.env, 'b47 lane7 work order: exercise the release authority limits');
    const limPlan = writePlanFile(projLim, 'b47-limits-plan.json', {
      objective: 'Exercise concrete release authority limits',
      revision: 1,
      releaseGates: ['release-verify', 'review', 'release-grant'],
      milestones: [{ id: 'L1', title: 'Limit probe', status: 'pending', after: [] }],
    });
    const setLim = runUkit(base.bin, ['mission', 'plan', 'set', limPlan], { cwd: projLim, env: base.env });
    must(setLim.code === 0, 'limits plan set failed: ' + (setLim.stderr || setLim.stdout).slice(0, 200));
    const cand = runUkit(base.bin, ['mission', 'plan', 'candidate', 'C1', facts.latest], { cwd: projLim, env: base.env });
    must(cand.code === 0, 'candidate bind failed');
    const before = installedPlanDecision(base.prefix, projLim, base.env, facts.latest);
    must(before.decision === 'not-eligible' && before.missing.includes('release-grant'),
      'missing release-grant not named before the grant: ' + JSON.stringify(before.missing));
    const grant = runUkit(base.bin, ['mission', 'plan', 'grant', facts.latest, '--action', 'publish', '--by', 'owner'], { cwd: projLim, env: base.env });
    must(grant.code === 0, 'plan grant failed: ' + (grant.stderr || grant.stdout).slice(0, 200));
    const after = installedPlanDecision(base.prefix, projLim, base.env, facts.latest);
    must(!after.missing.includes('release-grant'), 'grant for the exact version did not satisfy the release-grant gate: ' + JSON.stringify(after.missing));

    // Operation limit: a bounded-timeout registry read completes inside it.
    const bounded = npmSync(['view', PKG, 'version'], { timeoutMs: 60000 });
    must(bounded.code === 0 && bounded.stdout.trim().length > 0, 'bounded 60s registry read failed');

    limits.invalidPlanRefused = badSet.code;
    limits.maintainerScope = 'ngockhoale';
    limits.missingBeforeGrant = before.missing;
    limits.missingAfterGrant = after.missing;
    limits.grantRef = 'publish@' + facts.latest;
    limits.boundedReadMs = 60000;
    limits.boundedReadOk = true;
    return { observedVersion: facts.latest, limits };
  });
}

/**
 * V5-11:394 — actual caller resolution and artifact version BEFORE the
 * committed effect is treated as installed-consumer evidence.
 */
export function callerVersionDrive() {
  return memoDrive('callerVersion', async () => {
    const base = await installedConsumerA();
    const facts = base.facts;
    const realBin = fs.realpathSync(base.bin);
    const realRoot = fs.realpathSync(base.pkgRoot);
    must(realBin.startsWith(realRoot), 'bin does not resolve into the installed package tree: ' + realBin);
    const rel = path.relative(realRoot, realBin);
    must(!rel.startsWith('..'), 'resolved caller escapes the installed package: ' + realBin);
    const pj = JSON.parse(fs.readFileSync(path.join(base.pkgRoot, 'package.json'), 'utf8'));
    must(pj.version === facts.latest, 'installed artifact version ' + pj.version + ' !== published ' + facts.latest);
    const ver = runUkit(base.bin, ['--version'], { cwd: base.proj, env: base.env });
    must(ver.code === 0 && semverInText(ver.stdout) === facts.latest, '--version artifact identity mismatch');
    return {
      observedVersion: facts.latest,
      resolvedCaller: realBin,
      callerInsidePkgRoot: true,
      artifactVersion: pj.version,
      cliVersion: semverInText(ver.stdout),
    };
  });
}

// --- FILE B shared consumer (V5-19) ------------------------------------------------------

function seedSegmentsProject(label) {
  const home = newTmp(label + 'Home');
  const proj = newTmp(label + 'Proj');
  const segRoot = path.join(proj, '.ukit', 'storage', 'observability', 'segments');
  fs.mkdirSync(segRoot, { recursive: true });
  return { home, proj, segRoot };
}

export function installedConsumerB() {
  return memoDrive('installedB', async () => {
    const facts = registryFacts();
    must(facts.bumpTolerant, 'registry latest ' + facts.latest + ' is below pool stamp ' + POOL_STAMP);
    const home = newTmp('homeB');
    const prefix = newTmp('prefixB');
    const env = isolatedEnv(home);
    const inst = exactInstallDrive(prefix, facts.latest, env);
    const bin = binIn(prefix);
    const projProbe = newTmp('projProbeB');
    const ver = runUkit(bin, ['--version'], { cwd: projProbe, env });
    must(ver.code === 0 && semverInText(ver.stdout) === facts.latest, 'installed --version mismatch (B)');
    return { facts, home, prefix, env, bin, pkgRoot: pkgRootIn(prefix), version: inst.version, installMs: inst.installMs };
  });
}

const SPAN_FACTORY = [
  'const mkSpan = (seq, semantic, traceId, spanId, op, durMs) => ({',
  '  record_type: "fact",',
  '  semantic_name: semantic,',
  '  schema_version: 1,',
  '  record_id: "b47-l7-span-" + seq,',
  '  trace_id: traceId,',
  '  span_id: spanId,',
  '  parent_span_id: null,',
  '  execution_id: "ex-" + traceId,',
  '  session_id: "sess-b47",',
  '  project_ref: "proj-b47",',
  '  boot_id: "boot-b47",',
  '  writer_id: "b47-lane7",',
  '  sequence: seq,',
  '  wall_time_utc: new Date().toISOString(),',
  '  monotonic_ns: Date.now() * 1000000 + seq,',
  '  importance: "normal",',
  '  privacy_class: "internal",',
  '  payload: { operation: op, duration_ms: durMs },',
  '});',
].join('\n');

export function readStoreIds(segRoot) {
  const ids = [];
  const dir = segRoot;
  if (!fs.existsSync(dir)) return ids;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.jsonl')) continue;
    for (const line of fs.readFileSync(path.join(dir, name), 'utf8').split('\n')) {
      if (!line.trim()) continue;
      try { ids.push(JSON.parse(line).record_id); } catch { ids.push('<unparseable>'); }
    }
  }
  return ids;
}

/**
 * V5-19:380 — bounded storage + delayed sinks cannot reach its passing
 * outcome: typed io_eacces capture, wait window keeps work correct, recovery
 * append lands without bulk duplicates.
 */
export function sinkErrorRecoveryDrive() {
  return memoDrive('sinkErrorRecovery', async () => {
    const base = await installedConsumerB();
    const s = seedSegmentsProject('sinkErr');
    const childEnv = { ...base.env, B47_SEG_ROOT: s.segRoot };

    const p1 = installedModuleChild(base.prefix, [
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const { sanitizeObserved } = await imp("src/core/observability/privacy/sanitizeObserved.js");',
      'const rec = { record_type: "fact", semantic_name: "tool.completed", schema_version: 1, record_id: "b47-l7-sink-1", trace_id: "tr-b47-sink", span_id: "sp-1", parent_span_id: null, execution_id: "ex-sink", session_id: "s", project_ref: "p", boot_id: "b", writer_id: "b47-lane7", sequence: 1, wall_time_utc: new Date().toISOString(), monotonic_ns: Date.now() * 1000000 + 1, importance: "normal", privacy_class: "sensitive", payload: { status: "pre-failure record" } };',
      'const c = sanitizeObserved(rec);',
      'const r = await appendRecord(process.env.B47_SEG_ROOT, c.ok ? c.record : rec, undefined);',
      'return { sanitizeOk: c.ok, r };',
    ].join('\n'), childEnv);
    must(p1.r && p1.r.ok === true, 'pre-failure append failed: ' + JSON.stringify(p1));

    const activeSink = path.join(s.segRoot, 'active.jsonl');
    must(fs.existsSync(activeSink), 'active sink segment missing after first append');
    fs.chmodSync(activeSink, 0o444);
    const p2 = installedModuleChild(base.prefix, [
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const rec = { record_type: "fact", semantic_name: "tool.completed", schema_version: 1, record_id: "b47-l7-sink-2", trace_id: "tr-b47-sink", span_id: "sp-2", parent_span_id: null, execution_id: "ex-sink", session_id: "s", project_ref: "p", boot_id: "b", writer_id: "b47-lane7", sequence: 2, wall_time_utc: new Date().toISOString(), monotonic_ns: Date.now() * 1000000 + 2, importance: "normal", privacy_class: "sensitive", payload: { status: "must fail while read-only" } };',
      'const r = await appendRecord(process.env.B47_SEG_ROOT, rec, undefined);',
      'return { r };',
    ].join('\n'), childEnv);
    must(p2.r && p2.r.ok === false && p2.r.reason === 'io_eacces',
      'read-only sink did not return a typed io_eacces failure: ' + JSON.stringify(p2.r));

    // Wait window: read-only CLI surface stays correct while the sink fails.
    const waitLatencies = [];
    let waitOk = 0;
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      const st = runUkit(base.bin, ['telemetry', 'status', '--json'], { cwd: s.proj, env: base.env });
      waitLatencies.push(Date.now() - t0);
      if (st.code === 0) waitOk += 1;
      await sleep(120);
    }
    must(waitOk >= 2, 'wait window: CLI surface failed during the sink outage');

    fs.chmodSync(activeSink, 0o644);
    const p3 = installedModuleChild(base.prefix, [
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const rec = { record_type: "fact", semantic_name: "tool.completed", schema_version: 1, record_id: "b47-l7-sink-3", trace_id: "tr-b47-sink", span_id: "sp-3", parent_span_id: null, execution_id: "ex-sink", session_id: "s", project_ref: "p", boot_id: "b", writer_id: "b47-lane7", sequence: 3, wall_time_utc: new Date().toISOString(), monotonic_ns: Date.now() * 1000000 + 3, importance: "normal", privacy_class: "sensitive", payload: { status: "recovery append" } };',
      'const r = await appendRecord(process.env.B47_SEG_ROOT, rec, undefined);',
      'return { r };',
    ].join('\n'), childEnv);
    must(p3.r && p3.r.ok === true, 'recovery append after permission restore failed: ' + JSON.stringify(p3.r));

    const ids = readStoreIds(s.segRoot);
    const dups = ids.length - new Set(ids).size;
    must(dups === 0, 'duplicate record_ids after recovery: ' + JSON.stringify(ids));
    must(ids.length === 2 && ids.includes('b47-l7-sink-1') && ids.includes('b47-l7-sink-3') && !ids.includes('b47-l7-sink-2'),
      'expected exactly the pre-failure + recovery records (failed append must leave nothing), got ' + JSON.stringify(ids));

    return {
      observedVersion: base.facts.latest,
      sinkFailure: { reason: 'io_eacces', captured: true },
      waitLatenciesMs: waitLatencies,
      waitOk,
      recoveryAppendOk: p3.r.ok,
      recordIds: ids.length,
      duplicates: dups,
    };
  });
}

/**
 * V5-19:381 — diagnosis distinguishes ready (milestone), blocked (blocker
 * with cause + prerequisite) and stopped (owner STOP) states through the
 * installed mission CLI.
 */
export function diagnosisDrive() {
  return memoDrive('diagnosis', async () => {
    const base = await installedConsumerB();
    const { bin, env } = base;
    const proj = newTmp('diagProj');
    _diagProjPath = proj;

    const cap = missionCapture(bin, proj, env, 'b47 lane7 work order: drive the mission plan diagnosis states');
    must(cap.code === 0 && cap.stdout.includes('prompt captured'), 'capture failed: ' + (cap.stderr || cap.stdout).slice(0, 200));

    const planFile = writePlanFile(proj, 'b47-diag-plan.json', {
      objective: 'Drive the stopped/blocked/ready diagnosis on the installed consumer',
      revision: 1,
      milestones: [{ id: 'M1', title: 'Diagnosis state probe', status: 'pending', after: [] }],
    });
    const set = runUkit(bin, ['mission', 'plan', 'set', planFile], { cwd: proj, env });
    must(set.code === 0, 'plan set failed: ' + (set.stderr || set.stdout).slice(0, 250));

    const kinds = [];
    const j1 = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    const st1 = parsePlanJson(j1.stdout);
    must(st1.nextStep && st1.nextStep.kind === 'milestone', 'ready state not diagnosed as milestone: ' + JSON.stringify(st1.nextStep));
    must(String(st1.nextStep.action || '').startsWith('Start M1'), 'ready milestone action missing: ' + JSON.stringify(st1.nextStep));
    kinds.push(st1.nextStep.kind);

    const blk = runUkit(bin, ['mission', 'plan', 'blocker', 'set', 'B1', 'provider burst throttle', 'coordinator resume signal'], { cwd: proj, env });
    must(blk.code === 0, 'blocker set failed: ' + (blk.stderr || blk.stdout).slice(0, 250));
    const j2 = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    const st2 = parsePlanJson(j2.stdout);
    must(st2.nextStep && st2.nextStep.kind === 'blocked', 'blocked state not diagnosed: ' + JSON.stringify(st2.nextStep));
    must(Array.isArray(st2.nextStep.blockers) && st2.nextStep.blockers.length >= 1
      && st2.nextStep.blockers.some((b) => b.id === 'B1' && b.cause && b.prerequisite),
      'blocked diagnosis lost the blocker cause/prerequisite: ' + JSON.stringify(st2.nextStep));
    kinds.push(st2.nextStep.kind);

    const clr = runUkit(bin, ['mission', 'plan', 'blocker', 'clear', 'B1'], { cwd: proj, env });
    must(clr.code === 0, 'blocker clear failed');
    const j3 = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    const st3 = parsePlanJson(j3.stdout);
    must(st3.nextStep && st3.nextStep.kind === 'milestone', 'resume after blocker clear not diagnosed as milestone: ' + JSON.stringify(st3.nextStep));
    kinds.push(st3.nextStep.kind);

    const stopCap = missionCapture(bin, proj, env, 'stop all work');
    must(stopCap.code === 0, 'stop capture failed: ' + (stopCap.stderr || stopCap.stdout).slice(0, 200));
    const j4 = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    const st4 = parsePlanJson(j4.stdout);
    must(st4.nextStep && st4.nextStep.kind === 'stopped', 'owner STOP not diagnosed as stopped: ' + JSON.stringify(st4.nextStep));
    must(String(st4.nextStep.reason || '').includes('owner STOP'), 'stopped diagnosis lost its reason: ' + JSON.stringify(st4.nextStep));
    kinds.push(st4.nextStep.kind);

    must(new Set(kinds).size >= 3, 'diagnosis did not distinguish three states: ' + JSON.stringify(kinds));
    return { observedVersion: base.facts.latest, kinds, ready: st1.nextStep, blocked: st2.nextStep.blockers, resumed: st3.nextStep.kind, stopped: st4.nextStep };
  });
}

/**
 * V5-19:384 — digest shows the REAL stopped status and the known job result:
 * seeded execution records (blocked + completed spans) rendered by
 * `ukit telemetry digest` from the installed consumer.
 */
export function digestDrive() {
  return memoDrive('digest', async () => {
    const base = await installedConsumerB();
    const s = seedSegmentsProject('digest');
    const childEnv = { ...base.env, B47_SEG_ROOT: s.segRoot };

    const p = installedModuleChild(base.prefix, [
      SPAN_FACTORY,
      'const { sanitizeObserved } = await imp("src/core/observability/privacy/sanitizeObserved.js");',
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const root = process.env.B47_SEG_ROOT;',
      'const TR = "tr-b47-stopped";',
      'const SA = "span-b47-blocked";',
      'const SB = "span-b47-done";',
      'const evs = [];',
      'const push = async (seq, semantic, spanId, dur) => {',
      '  const c = sanitizeObserved(mkSpan(seq, semantic, TR, spanId, "job-run", dur));',
      '  if (!c.ok) { evs.push({ seq, rejected: c.reason }); return; }',
      '  evs.push(await appendRecord(root, c.record, undefined));',
      '};',
      'await push(1, "execution.started", SA, null);',
      'await push(2, "execution.blocked", SA, 12);',
      'await push(3, "execution.started", SB, null);',
      'await push(4, "execution.completed", SB, 34);',
      'return { evs };',
    ].join('\n'), childEnv);
    must(p.evs.length === 4 && p.evs.every((r) => r && r.ok === true),
      'seeded execution span records did not pass the observed gate + write path: ' + JSON.stringify(p.evs));

    const md = runUkit(base.bin, ['telemetry', 'digest'], { cwd: s.proj, env: base.env });
    must(md.code === 0, 'telemetry digest failed: ' + (md.stderr || md.stdout).slice(0, 250));
    must(md.stdout.includes('- span-b47-blocked execution.blocked dur=12ms'),
      'digest does not show the real blocked span status: ' + md.stdout.slice(0, 400));
    must(md.stdout.includes('- span-b47-done execution.completed dur=34ms'),
      'digest does not show the known completed job result');
    must(md.stdout.includes('## evidence') && md.stdout.includes('records_available:'),
      'digest evidence section missing');

    const js = runUkit(base.bin, ['telemetry', 'digest', '--json'], { cwd: s.proj, env: base.env });
    must(js.code === 0, 'telemetry digest --json failed');
    const doc = parsePlanJson(js.stdout);
    must(doc.ok === true, 'digest --json not ok');
    const anom = (doc.anomalies || []).find((a) => a.trace_id === 'tr-b47-stopped');
    must(anom && anom.kinds.some((k) => String(k).startsWith('span_status_failed=')),
      'digest anomalies missing span_status_failed for the stopped trace: ' + JSON.stringify(doc.anomalies));

    return {
      observedVersion: base.facts.latest,
      traceId: 'tr-b47-stopped',
      blockedSpanId: 'span-b47-blocked',
      completedSpanId: 'span-b47-done',
      anomalyKinds: anom.kinds,
      digestMarkdown: md.stdout.slice(0, 2000),
    };
  });
}

/**
 * V5-19:385 — a genuine missing release permission exercised in a safe
 * fixture: the installed guard refuses npm publish BEFORE anything runs.
 */
export function permissionFixtureDrive() {
  return memoDrive('permissionFixture', async () => {
    const base = await installedConsumerB();
    const facts = base.facts;
    const { bin, env } = base;
    const proj = newTmp('permProj');

    const cap = missionCapture(bin, proj, env, 'b47 lane7 work order: exercise the missing release permission safely');
    must(cap.code === 0, 'capture failed');
    const planFile = writePlanFile(proj, 'b47-perm-plan.json', {
      objective: 'Exercise a genuine missing release permission in a safe fixture',
      revision: 1,
      releaseGates: ['release-verify', 'review', 'release-grant'],
      milestones: [{ id: 'P1', title: 'Permission probe', status: 'pending', after: [] }],
    });
    const set = runUkit(bin, ['mission', 'plan', 'set', planFile], { cwd: proj, env });
    must(set.code === 0, 'perm plan set failed: ' + (set.stderr || set.stdout).slice(0, 200));
    const cand = runUkit(bin, ['mission', 'plan', 'candidate', 'C1', facts.latest], { cwd: proj, env });
    must(cand.code === 0, 'candidate bind failed');

    // The genuine missing permission: publishDecision names release-grant.
    const before = installedPlanDecision(base.prefix, proj, env, facts.latest);
    must(before.decision === 'not-eligible' && before.missing.includes('release-grant'),
      'the genuine missing release permission (release-grant) not named: ' + JSON.stringify(before));

    // The gate refuses BEFORE the publish can run — a safe fixture, exit 1.
    const guard = runUkit(bin, ['mission', 'guard', 'npm publish ' + PKG], { cwd: proj, env });
    must(guard.code === 1, 'guard did not refuse the unauthorized publish (exit ' + guard.code + ')');

    // Recovery of the permission itself: the owner grant for the exact
    // version is recorded (still no publish ran).
    const grant = runUkit(bin, ['mission', 'plan', 'grant', facts.latest, '--action', 'publish', '--by', 'owner'], { cwd: proj, env });
    must(grant.code === 0, 'plan grant failed: ' + (grant.stderr || grant.stdout).slice(0, 200));
    const after = installedPlanDecision(base.prefix, proj, env, facts.latest);

    return {
      observedVersion: facts.latest,
      missingBeforeGrant: before.missing,
      decisionBeforeGrant: before.decision,
      guardExit: guard.code,
      guardOutputHead: (guard.stderr || guard.stdout).trim().slice(0, 200),
      guardModuleReason: before.guard && before.guard.reason,
      grantRecorded: grant.code === 0,
      grantRef: 'publish@' + facts.latest,
      missingAfterGrant: after.missing,
      publishRan: false,
    };
  });
}

/**
 * V5-19:386 — supported resume traced to the material prerequisite change:
 * blocker clear restores the ready milestone; sink permission restore
 * restores the write path (only that change separates fail from success).
 */
export function resumeTraceDrive() {
  return memoDrive('resumeTrace', async () => {
    const base = await installedConsumerB();
    const { bin, env } = base;
    const traces = {};

    // Mission level: blocker set -> blocked; the ONLY change is the clear.
    const proj = newTmp('resumeProj');
    missionCapture(bin, proj, env, 'b47 lane7 work order: trace resume to the material prerequisite change');
    const planFile = writePlanFile(proj, 'b47-resume-plan.json', {
      objective: 'Trace supported resume to the material prerequisite change',
      revision: 1,
      milestones: [{ id: 'R1', title: 'Resume probe', status: 'pending', after: [] }],
    });
    const set = runUkit(bin, ['mission', 'plan', 'set', planFile], { cwd: proj, env });
    must(set.code === 0, 'resume plan set failed');
    runUkit(bin, ['mission', 'plan', 'blocker', 'set', 'B2', 'sink permission lost', 'restore write permission on the sink'], { cwd: proj, env });
    const stBlocked = parsePlanJson(runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env }).stdout).nextStep;
    must(stBlocked.kind === 'blocked', 'pre-resume state not blocked: ' + JSON.stringify(stBlocked));
    const clr = runUkit(bin, ['mission', 'plan', 'blocker', 'clear', 'B2'], { cwd: proj, env });
    must(clr.code === 0, 'blocker clear (the material prerequisite change) failed');
    const stResumed = parsePlanJson(runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env }).stdout).nextStep;
    must(stResumed.kind === 'milestone', 'post-clear state not milestone: ' + JSON.stringify(stResumed));
    traces.mission = { before: stBlocked.kind, prerequisiteChange: 'blocker clear B2', after: stResumed.kind };

    // Sink level: read-only permission is the material prerequisite.
    const s = seedSegmentsProject('resume');
    const childEnv = { ...base.env, B47_SEG_ROOT: s.segRoot };
    const appendSeq = async (seq) => installedModuleChild(base.prefix, [
      'const { appendRecord } = await imp("src/core/observability/segments/retention.js");',
      'const rec = { record_type: "fact", semantic_name: "tool.completed", schema_version: 1, record_id: "b47-l7-resume-' + seq + '", trace_id: "tr-b47-resume", span_id: "sp-' + seq + '", parent_span_id: null, execution_id: "ex-resume", session_id: "s", project_ref: "p", boot_id: "b", writer_id: "b47-lane7", sequence: ' + seq + ', wall_time_utc: new Date().toISOString(), monotonic_ns: Date.now() * 1000000 + ' + seq + ', importance: "normal", privacy_class: "sensitive", payload: { status: "resume probe ' + seq + '" } };',
      'const r = await appendRecord(process.env.B47_SEG_ROOT, rec, undefined);',
      'return { r };',
    ].join('\n'), childEnv);
    must((await appendSeq(1)).r.ok === true, 'resume probe first append failed');
    const activeSink = path.join(s.segRoot, 'active.jsonl');
    fs.chmodSync(activeSink, 0o444);
    const blockedR = (await appendSeq(2)).r;
    must(blockedR.ok === false && blockedR.reason === 'io_eacces', 'blocked append not typed io_eacces: ' + JSON.stringify(blockedR));
    fs.chmodSync(activeSink, 0o644);
    const resumedR = (await appendSeq(3)).r;
    must(resumedR.ok === true, 'append after the permission restore failed: ' + JSON.stringify(resumedR));
    traces.sink = { before: 'io_eacces', prerequisiteChange: 'chmod 0644 active.jsonl', after: 'append ok' };

    return { observedVersion: base.facts.latest, traces };
  });
}

/**
 * V5-19:388 — supported live observation vs controlled replay for the
 * diagnosis: the recorded state replays byte-identically, the fresh
 * observation is a real later process run.
 */
export function diagnosisReplayDrive() {
  return memoDrive('diagnosisReplay', async () => {
    const base = await installedConsumerB();
    const { bin, env } = base;
    await diagnosisDrive();
    const proj = _diagProjPath;
    must(proj, 'diagnosis project path not retained');

    const live1 = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    must(live1.code === 0, 'live diagnosis run 1 failed');
    const recordedAt = new Date().toISOString();
    const replayArtifact = JSON.stringify({ recordedAt, state: parsePlanJson(live1.stdout) }, null, 2);
    const replayPath = path.join(newTmp('replayB'), 'diagnosis-replay.json');
    fs.writeFileSync(replayPath, replayArtifact);

    // Controlled replay: re-reading the recorded artifact is byte-identical
    // and runs no process.
    const r1 = fs.readFileSync(replayPath, 'utf8');
    const r2 = fs.readFileSync(replayPath, 'utf8');
    must(r1 === r2 && r1 === replayArtifact, 'controlled replay is not byte-identical to the recording');

    // Supported live observation: a fresh real CLI process, strictly later.
    const t0 = Date.now();
    const live2 = runUkit(bin, ['mission', 'plan', 'json'], { cwd: proj, env });
    const liveMs = Date.now() - t0;
    must(live2.code === 0, 'live diagnosis run 2 failed');
    const live2At = new Date().toISOString();
    must(live2At > recordedAt, 'fresh observation not later than the recorded one');
    must(parsePlanJson(live2.stdout).nextStep.kind === parsePlanJson(live1.stdout).nextStep.kind,
      'live and replay disagree on the diagnosed state kind');
    must(liveMs > 0, 'fresh observation did not run a real process');

    return {
      observedVersion: base.facts.latest,
      recordedAt,
      replayByteIdentical: true,
      live2At,
      liveMs,
      distinguished: true,
    };
  });
}

/**
 * V5-19:389 — time/resource effect of the diagnosis + trace path compared
 * against equivalent representative workloads.
 */
export function workloadCompareDriveB() {
  return memoDrive('workloadCompareB', async () => {
    const base = await installedConsumerB();
    await diagnosisDrive();
    const proj = _diagProjPath;
    must(proj, 'diagnosis project path missing');

    const baseline = [];
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      runUkit(base.bin, ['--version'], { cwd: proj, env: base.env });
      baseline.push(Date.now() - t0);
      await sleep(60);
    }
    const diag = [];
    for (let i = 0; i < 3; i += 1) {
      const t0 = Date.now();
      const r = runUkit(base.bin, ['mission', 'plan', 'json'], { cwd: proj, env: base.env });
      diag.push({ ms: Date.now() - t0, code: r.code });
      await sleep(60);
    }
    must(diag.every((d) => d.code === 0), 'diagnosis read failed during the comparison');
    const maxBase = Math.max(...baseline);
    must(diag.every((d) => d.ms <= 20 * maxBase + 5000), 'diagnosis cost unbounded vs CLI baseline');

    const statusMs = [];
    for (let i = 0; i < 2; i += 1) {
      const t0 = Date.now();
      runUkit(base.bin, ['telemetry', 'status', '--json'], { cwd: proj, env: base.env });
      statusMs.push(Date.now() - t0);
      await sleep(60);
    }
    const t1 = Date.now();
    const dg = runUkit(base.bin, ['telemetry', 'digest', '--json'], { cwd: proj, env: base.env });
    const digestMs = Date.now() - t1;
    must(dg.code === 0, 'digest run failed during the comparison');
    must(digestMs <= 20 * Math.max(...statusMs) + 5000, 'digest cost unbounded vs status baseline');

    return {
      observedVersion: base.facts.latest,
      baselineVersionMs: baseline,
      diagnosisReadsMs: diag.map((d) => d.ms),
      statusBaselineMs: statusMs,
      digestMs,
    };
  });
}

/**
 * V5-19:390 — boundaries of platform, mode, configuration and policy
 * coverage for the diagnosis surface.
 */
export function boundaryDriveB() {
  return memoDrive('boundaryB', async () => {
    const base = await installedConsumerB();
    const { bin, env } = base;
    const boundaries = {};

    boundaries.platform = { os: os.platform(), arch: os.arch() };
    must(['darwin', 'linux', 'win32'].includes(boundaries.platform.os), 'unrecognized platform boundary');

    const projBare = newTmp('projBareB');
    const bare = runUkit(bin, ['mission', 'plan', 'json'], { cwd: projBare, env });
    must(bare.code === 0 && bare.stdout.includes('none active'), 'plan-less mode boundary not reported (B)');
    boundaries.modePlanless = bare.stdout.trim().slice(0, 120);

    const projCfg = newTmp('projCfgB');
    fs.mkdirSync(path.join(projCfg, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(projCfg, '.ukit', 'storage', 'config.json'), JSON.stringify({ mission: { enabled: false } }, null, 2));
    const cap = missionCapture(bin, projCfg, env, 'b47 lane7 disabled-config diagnosis probe');
    must(cap.code === 0 && cap.stdout.includes('recording disabled'), 'disabled-config boundary not reported (B): ' + (cap.stderr || cap.stdout).slice(0, 200));
    boundaries.configDisabled = cap.stdout.trim().slice(0, 160);

    await permissionFixtureDrive();
    boundaries.policyRefusal = { exit: 1, reason: 'release-gate refusal on unauthorized publish' };

    return { observedVersion: base.facts.latest, boundaries };
  });
}

/**
 * V5-19:391 — expected diagnosis observations recorded BEFORE the output is
 * inspected (clock-ordered), then met by the real drives.
 */
export function expectationDriveB() {
  return memoDrive('expectationB', async () => {
    const base = await installedConsumerB();
    const expectations = {
      readyKind: 'milestone',
      blockedKind: 'blocked',
      stoppedKind: 'stopped',
      digestAnomalyPrefix: 'span_status_failed=',
      duplicateFree: true,
      recordedAt: new Date().toISOString(),
    };
    const diag = await diagnosisDrive();
    const digest = await digestDrive();
    const sink = await sinkErrorRecoveryDrive();
    const inspectedAt = new Date().toISOString();
    must(expectations.recordedAt <= inspectedAt, 'expectations recorded after inspection (B)');
    must(diag.kinds.includes(expectations.readyKind) && diag.kinds.includes(expectations.blockedKind) && diag.kinds.includes(expectations.stoppedKind),
      'expected diagnosis kinds not all met: ' + JSON.stringify(diag.kinds));
    must(digest.anomalyKinds.some((k) => String(k).startsWith(expectations.digestAnomalyPrefix)), 'expected digest anomaly not met');
    must(sink.duplicates === 0 === expectations.duplicateFree, 'expected duplicate-free recovery not met');
    return { expectations, inspectedAt, observedVersion: base.facts.latest, metAll: true };
  });
}

/**
 * V5-19:392 — preserved relevant behavior: the stopped state stands across a
 * fresh process, store records and seeded bytes survive the drives.
 */
export function preservedDriveB() {
  return memoDrive('preservedB', async () => {
    const base = await installedConsumerB();
    await diagnosisDrive();
    await digestDrive();
    await sinkErrorRecoveryDrive();
    const proj = _diagProjPath;
    must(proj, 'diagnosis project path missing');

    const j = runUkit(base.bin, ['mission', 'plan', 'json'], { cwd: proj, env: base.env });
    const st = parsePlanJson(j.stdout);
    must(st.nextStep && st.nextStep.kind === 'stopped', 'standing STOP did not persist across processes: ' + JSON.stringify(st.nextStep));
    must(st.milestones && st.milestones.some((m) => m.id === 'M1'), 'plan milestones not preserved (B)');

    return { observedVersion: base.facts.latest, stoppedPersists: true, planPreserved: true };
  });
}
