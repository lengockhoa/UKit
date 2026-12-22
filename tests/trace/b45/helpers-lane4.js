// helpers-lane4.js — b45 LANE 4 (class=measure, mixed lane: V5-02 ×16 + V5-12 ×4).
// MEASURE class: every row drives REAL measured surfaces — npm pack -> installed copy ->
// temp-HOME installed-consumer drives with measured delivery time per clause surface,
// the real owner-turn / duplicate-operation counters (src/cli/commands/feedback.js +
// src/diagnostics/feedbackEvents.js + src/diagnostics/routeOutcomes.js + the sol-review
// one-shot turn markers), and scripts/bench/speed-compare.mjs (before/after owner-turn +
// duplicate-op counts through the real gates). Every number comes from a real run on this
// host; an unmeasured value stays open with its named prerequisite, never 0.
//
// Grammar mirrors tests/trace/b44/helpers-lane4.js (proven b44 mixed-lane grammar):
// SENTENCES keyed by the FULL item id; every driving test is a single it(rowTitle('<id>',…));
// rowTitle byte-checks the sentence; the module load hard-asserts the sha triple
// (embedded SHAS == lane4-rows.json textSha == sha16 of the master sentence) for all 20 keys.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export { pathToFileURL };
export const TRACE_DIR = path.join(ROOT, 'docs', 'release', 'v5-trace');
export const BATCH_DIR = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b45';
export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const HOST_ID = `${os.hostname()}|${process.platform}|node-${process.versions.node}`;

// Real entry points the lane drives (pool-plan-b45.md lane 4 surfaces).
export const GATES_ENTRY = 'scripts/bench/speed-compare.mjs';
export const FEEDBACK_ENTRY = 'src/cli/commands/feedback.js';
export const FEEDBACK_EVENTS_ENTRY = 'src/diagnostics/feedbackEvents.js';
export const ROUTE_OUTCOMES_ENTRY = 'src/diagnostics/routeOutcomes.js';
export const CLI_BIN = 'bin/ukit';
export const SOL_ENTRY = '.claude/ukit/runtime/sol-review.mjs';

// --- core utilities ---------------------------------------------------------------------------
export const must = (cond, msg) => { if (!cond) throw new Error(`[b45-lane4] ${msg}`); };
export const tail = (s, n = 400) => String(s || '').split('\n').filter(Boolean).slice(-4).join('\n').slice(-n);
export const sha256Hex = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
export const sha256FileSync = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
export const wsOf = (s) => String(s).replace(/\s+/g, ' ').trim();
export const sha16 = (s) => sha256Hex(wsOf(s)).slice(0, 16);
export const medianOf = (xs) => {
  const a = [...xs].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};
export const memoizeAsync = (fn) => {
  // Cache only a resolved value: a rejected drive is re-run by the next row so one transient
  // failure does not poison the whole lane.
  let value = null;
  let pending = null;
  return () => {
    if (value !== null) return Promise.resolve(value);
    if (!pending) {
      pending = Promise.resolve().then(fn).then((v) => { value = v; return v; }, (e) => { pending = null; throw e; });
    }
    return pending;
  };
};
// Temp dirs stay alive until the file's tests finish (the installed copy must survive into the
// gates drive for the live-vs-replay rerun); teardownLane4Drives clears them at file end.
const LANE_TMP = [];
const trackedTmp = () => {
  const dirs = [];
  const t = {
    root(label) {
      const dir = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `b45-lane4-${label}-`)));
      dirs.push(dir);
      return dir;
    },
    clear() { for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } } dirs.length = 0; },
  };
  LANE_TMP.push(t);
  return t;
};
export const teardownLane4Drives = () => { for (const t of LANE_TMP) t.clear(); LANE_TMP.length = 0; };
export const writeArtifact = (name, data) => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.writeFileSync(p, JSON.stringify({ writtenAt: new Date().toISOString(), lane: 'lane4', batch: 'b45', ...data }, null, 2));
  return p;
};
export const artifactName = (item) => `v5-batch45-lane4-${String(item).replace(':', '-')}.json`;
export const gitCommit = () => {
  const r = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' });
  must(r.status === 0, `git rev-parse HEAD must resolve in the repo (status ${r.status}) ${tail(r.stderr)}`);
  return String(r.stdout).trim();
};

// Real module surfaces of the repo (imported in-process, memoized per test-file process).
const gatesMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, GATES_ENTRY)).href));
const feedbackMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, FEEDBACK_ENTRY)).href));
const fbeMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, FEEDBACK_EVENTS_ENTRY)).href));
const roMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, ROUTE_OUTCOMES_ENTRY)).href));
const solMod = memoizeAsync(() => import(pathToFileURL(path.join(ROOT, SOL_ENTRY)).href));
export const gates = () => gatesMod();
export const feedback = () => feedbackMod();
export const feedbackEvents = () => fbeMod();
export const routeOutcomes = () => roMod();
export const solRuntime = () => solMod();

// --- SENTENCES: byte-exact master sentences, keyed FULL ITEM ID (mixed lane) -------------------
export const SENTENCES = {
  'V5-02:423': 'Correlate requirement IDs, task, Goal, operation, and accepted terminal evidence.',
  'V5-02:426': 'Run the applicable final verifier against the integrated artifact.',
  'V5-02:427': 'Confirm the Vietnamese outcome identifies verified closure or the precise remaining dependency.',
  'V5-02:428': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect comparable delivery time with authentic lifecycle evidence.',
  'V5-02:429': 'Verify end-to-end production dispatch and recovery trace uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  'V5-02:430': 'Confirm affected dependents are verified before accepting comparable delivery time with authentic lifecycle evidence on the integrated result.',
  'V5-02:431': 'Use a discriminating condition that would fail if installed verification and efficiency were only partially implemented.',
  'V5-02:432': 'Compare the intended and observed operation counts or side effects for installed verification and efficiency where duplication is a meaningful risk.',
  'V5-02:433': 'Verify that logs, plans, or unsupported predictions are not used in place of comparable delivery time with authentic lifecycle evidence.',
  'V5-02:434': 'Distinguish supported live observation from controlled replay when reporting comparable delivery time with authentic lifecycle evidence.',
  'V5-02:435': 'Compare any reported time or resource effect for installed verification and efficiency against an equivalent representative workload.',
  'V5-02:436': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for comparable delivery time with authentic lifecycle evidence.',
  'V5-02:437': 'Record the expected observation for installed verification and efficiency before inspecting its output.',
  'V5-02:438': 'Include preserved relevant behavior in the verification of installed verification and efficiency.',
  'V5-02:439': 'Verify that the chosen implementation of installed verification and efficiency respects concrete project, owner, and operation limits.',
  'V5-02:440': 'Verify actual caller resolution and artifact version before treating comparable delivery time with authentic lifecycle evidence as installed-consumer evidence.',
  'V5-12:370': 'Verify that the chosen implementation of owner turns and no-progress work respects concrete project, owner, and operation limits.',
  'V5-12:371': 'Verify actual caller resolution and artifact version before treating fewer avoidable interactions and duplicate operations as installed-consumer evidence.',
  'V5-12:372': 'Link fewer avoidable interactions and duplicate operations to the exact requirement it can establish and retain any genuine remaining dependency.',
  'V5-12:373': 'Check the behavior of recommendation, waiting, and evidence reconciliation for a material input or capability variation covered by its contract.',
};

// textSha16 from the batch 45 lane4-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  'V5-02:423': '294941eab5569f82',
  'V5-02:426': '085a4843ea6be14e',
  'V5-02:427': '0c653e804fa0995f',
  'V5-02:428': '50b764f9d348b67e',
  'V5-02:429': '337bb9465d45f680',
  'V5-02:430': '23e636cf7d06c256',
  'V5-02:431': '0bf86b4b04163ce8',
  'V5-02:432': '8f8b49efe9adcfeb',
  'V5-02:433': 'f37290e18863cf90',
  'V5-02:434': 'ad5684b14af2e371',
  'V5-02:435': 'db957cb62e463eda',
  'V5-02:436': '08adf40a025ba6be',
  'V5-02:437': '52a3633a7491c620',
  'V5-02:438': '42c99f1d602b91f9',
  'V5-02:439': '60e3e23e05681f94',
  'V5-02:440': '7f12b4281508e611',
  'V5-12:370': 'd80d331d2f12df84',
  'V5-12:371': '1a69afd981a7a343',
  'V5-12:372': '7d4fecd3ed800647',
  'V5-12:373': 'c0b65722af16ce4e',
};

// Module-load triple check: embedded SHAS == rows-file textSha == sha16 of the master sentence.
const ROWS = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, 'lane4-rows.json'), 'utf8'));
must(Array.isArray(ROWS) && ROWS.length === 20, `lane4-rows.json must carry 20 rows (got ${Array.isArray(ROWS) ? ROWS.length : typeof ROWS})`);
const ROWS_SHA = new Map(ROWS.map((r) => [r.item, r.textSha]));
must(ROWS_SHA.size === 20, 'lane4-rows.json item ids must be unique');
for (const [item, sentence] of Object.entries(SENTENCES)) {
  must(ROWS_SHA.has(item), `lane4-rows.json has no row for ${item}`);
  must(SHAS[item] === ROWS_SHA.get(item), `embedded sha mismatch for ${item}: ${SHAS[item]} vs rows ${ROWS_SHA.get(item)}`);
  must(sha16(sentence) === SHAS[item], `sha16(SENTENCES['${item}']) = ${sha16(sentence)} !== ${SHAS[item]} (sentence drift)\n  got:  ${JSON.stringify(sentence)}`);
}
for (const item of ROWS_SHA.keys()) must(SENTENCES[item], `SENTENCES is missing batch row ${item}`);

export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  must(registered, `no SENTENCES entry for '${item}' (mixed-lane table is keyed the full item id)`);
  must(String(sentence) === registered, `assertSentence: sentence for ${item} differs from the SENTENCES entry (byte-exactness guard)\n  got:  ${JSON.stringify(String(sentence))}\n  want: ${JSON.stringify(registered)}`);
  must(sha16(registered) === SHAS[item], `assertSentence: sha16 of the ${item} sentence does not match the batch textSha16`);
  return registered;
};

// Driving-title grammar (pool-plan-b45.md lane 4, mixed lane): the it() title byte-contains the
// lane item tag and the exact master sentence; the third argument names the real drive.
export const rowTitle = (item, sentence, drive) => {
  assertSentence(item, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), `rowTitle('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  return `[V5-b45-lane4:${item}] ${SENTENCES[item]} — ${drive}`;
};
export const title = rowTitle; // single-lane grammar mirror (same guard, same title)

export const ledgerRow = (item) => {
  const [ws, num] = String(item).split(':');
  const ledger = JSON.parse(fs.readFileSync(path.join(TRACE_DIR, `${ws}.json`), 'utf8'));
  const row = (ledger.requirements || []).find((r) => String(r.id) === String(num));
  must(row, `ledger ${ws}.json has no requirement row ${num}`);
  return row;
};

export const expectRowIdentity = (item, titleString, file) => {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], `${item}: ledger textSha ${row.textSha} !== embedded ${SHAS[item]}`);
  must(typeof titleString === 'string' && titleString.includes(`V5-b45-lane4:${item}`), `${item}: title must carry the lane item tag`);
  must(titleString.includes(SENTENCES[item]), `${item}: title must byte-contain the master sentence`);
  return { ledgerStatus: row.status, file };
};
export const expectGapTie = (item) => {
  const row = ledgerRow(item);
  must(row.status === 'partial', `${item}: ledger status ${row.status} must be partial`);
  const gap = String(row.gap || '').toLowerCase();
  must(gap.includes('measured') || gap.includes('count'), `${item}: gap must name the measured-delivery-time / before-after-count gap (got ${String(row.gap || '').slice(0, 140)})`);
};

// --- real child-process drivers ---------------------------------------------------------------
const JSON_PREFIX = 'B45_JSON:';
export const runDriver = (src, env = {}, timeoutMs = 60_000) => {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', src], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 });
  const line = String(r.stdout || '').split('\n').find((l) => l.startsWith(JSON_PREFIX));
  return { status: r.status, stderr: String(r.stderr || ''), stdout: String(r.stdout || ''), json: line ? JSON.parse(line.slice(JSON_PREFIX.length)) : null };
};

// One measured gate-delivery side: the driver loads the named copy of the real gate module,
// does identical real work (gate outputs + a 32KiB fixture digest) and prints its own wall time,
// module-input sha (caller resolution) and process resource usage.
const gateDriverSrc = (modPath) => `
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import crypto from 'node:crypto';
import * as sc from ${JSON.stringify(modPath)};
const t0 = performance.now();
const v = sc.variability([10, 12, 11]);
const row = sc.comparisonRow({ metric: 'b45-lane4-gate-drive', baseline: { value: 12, operationRef: 'op:b45-gate-base' }, candidate: { value: 11, operationRef: 'op:b45-gate-cand' } });
const cap = sc.captureResource('op:b45-gate-drive-self');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b45-lane4-gate-'));
const file = path.join(tmp, 'fixture.bin');
const buf = Buffer.alloc(32 * 1024);
for (let i = 0; i < buf.length; i++) buf[i] = (i * 7 + 1) & 0xff;
fs.writeFileSync(file, buf);
const digest = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
fs.rmSync(tmp, { recursive: true, force: true });
const wallMs = Math.round((performance.now() - t0) * 100) / 100;
const loadedSha = crypto.createHash('sha256').update(fs.readFileSync(${JSON.stringify(modPath)})).digest('hex');
let resolvedUrl = null; try { resolvedUrl = import.meta.resolve(${JSON.stringify(modPath)}); } catch { resolvedUrl = null; }
const ru = process.resourceUsage();
console.log(${JSON.stringify(JSON_PREFIX)} + JSON.stringify({ wallMs, median: v.median, varStatus: v.status, rowStatus: row.status, digest, loadedSha, resolvedUrl, capKind: cap.kind, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: Math.round(ru.userCPUTime / 10) / 100, cpuSystemMs: Math.round(ru.systemCPUTime / 10) / 100 } }));
`;

// Installed-side counter collection: the INSTALLED copy's real feedbackEvents module counts the
// temp project's owner turns / duplicate dispatches.
const countersDriverSrc = (fbePath) => `
import fs from 'node:fs'; import crypto from 'node:crypto';
import * as fbe from ${JSON.stringify(fbePath)};
const loadedSha = crypto.createHash('sha256').update(fs.readFileSync(${JSON.stringify(fbePath)})).digest('hex');
const result = await fbe.collectFeedbackEvents(process.env.B45_PROJ);
console.log(${JSON.stringify(JSON_PREFIX)} + JSON.stringify({ loadedSha, byKind: result.byKind, auditRowsScanned: result.auditRowsScanned, ledgersScanned: result.ledgersScanned, events: result.events.length }));
`;

// Applicable final verifier (node:test — the repo's verifier) run against the integrated artifact.
const verifierSrc = (installedGatePath) => `import { it } from 'node:test';
import assert from 'node:assert/strict';
import * as sc from ${JSON.stringify(installedGatePath)};
it('installed gate verifies on the integrated artifact', () => {
  assert.equal(sc.variability([10, 12, 11]).status, 'stable');
  assert.equal(sc.comparisonRow({ metric: 'm', baseline: { value: 1, operationRef: 'a' }, candidate: { value: 1, operationRef: 'b' } }).status, 'measured');
  assert.equal(typeof sc.captureResource('op:b45-verify').peakRssBytes, 'number');
});
`;

export const runCliChild = (binPath, args, cwd, home, timeoutMs = 60_000) => {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [binPath, ...args], { cwd, encoding: 'utf8', env: { ...process.env, HOME: home }, timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024 });
  return { wallMs: Math.round((performance.now() - t0) * 100) / 100, status: r.status, stdout: String(r.stdout || ''), stderr: String(r.stderr || '') };
};

// --- installed drive: npm pack -> installed copy -> temp-HOME measured-consumer drives --------
export const installedDrive = memoizeAsync(async () => {
  const t = trackedTmp();
  const dir = t.root('pack');
  const ext = path.join(dir, 'ext');
  const home = path.join(dir, 'home');
  const proj = path.join(dir, 'proj');
  fs.mkdirSync(ext, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(proj, { recursive: true });

  // V5-02:437 — the expected observation is recorded BEFORE any output is inspected.
  const sourcePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const expectation = {
    recordedAt: new Date().toISOString(),
    entries: [
      { what: 'installed package version equals the packed source version', expect: 'equal', value: sourcePkg.version },
      { what: 'installed copy ships the named lane entry points', expect: 'present', value: ['scripts/bench/speed-compare.mjs', 'src/cli/commands/feedback.js', 'src/diagnostics/feedbackEvents.js', 'src/diagnostics/routeOutcomes.js', 'bin/ukit'] },
      { what: 'installed gate module is byte-identical to the source gate module', expect: 'byte-equal' },
      { what: 'gate delivery children produce identical module outputs on both copies', expect: 'parity' },
      { what: 'every delivery child finishes inside its 60s operation limit', expect: 'under-limit' },
    ],
  };

  const pkT0 = performance.now();
  const pk = spawnSync('npm', ['pack', '--pack-destination', dir, ROOT], { encoding: 'utf8', cwd: dir, timeout: 240_000, maxBuffer: 16 * 1024 * 1024 });
  const packMs = Math.round((performance.now() - pkT0) * 100) / 100;
  must(pk.status === 0, `npm pack must succeed: ${tail(pk.stderr)}`);
  const tgzName = String(pk.stdout).trim().split('\n').filter(Boolean).pop();
  const tgzPath = path.join(dir, tgzName);
  must(fs.existsSync(tgzPath) && /\.tgz$/.test(tgzName), `the packed tarball must exist (${tgzName})`);
  const tgzSha = sha256FileSync(tgzPath);
  const tar = spawnSync('tar', ['-xzf', tgzName, '-C', 'ext'], { encoding: 'utf8', cwd: dir, timeout: 120_000 });
  must(tar.status === 0, `the packed tarball must extract: ${tail(tar.stderr)}`);
  const pkg = path.join(ext, 'package');
  // The installed copy's single declared runtime dependency (yaml ^2.9.0, zero transitive deps)
  // is provisioned from this repo's node_modules — exactly what `npm install` of the tarball
  // would supply — so the installed CLI bin and modules resolve like a real consumer without a
  // registry fetch (measure lane, not a live lane; the live lanes do the real npm install).
  must(fs.existsSync(path.join(ROOT, 'node_modules', 'yaml')), 'the repo node_modules must carry the declared runtime dependency yaml');
  fs.mkdirSync(path.join(pkg, 'node_modules'), { recursive: true });
  fs.cpSync(path.join(ROOT, 'node_modules', 'yaml'), path.join(pkg, 'node_modules', 'yaml'), { recursive: true });

  const shippedNames = ['scripts/bench/speed-compare.mjs', 'src/cli/commands/feedback.js', 'src/diagnostics/feedbackEvents.js', 'src/diagnostics/routeOutcomes.js', 'bin/ukit'];
  const shipped = Object.fromEntries(shippedNames.map((n) => [n, fs.existsSync(path.join(pkg, n))]));
  must(Object.values(shipped).every(Boolean), `the installed copy must ship the lane entry points (got ${JSON.stringify(shipped)})`);
  const sourceGate = path.join(ROOT, 'scripts/bench/speed-compare.mjs');
  const installedGate = path.join(pkg, 'scripts/bench/speed-compare.mjs');
  const sourceFeedback = path.join(ROOT, 'src/cli/commands/feedback.js');
  const installedFeedback = path.join(pkg, 'src/cli/commands/feedback.js');
  const bytesEqual = {
    gate: fs.readFileSync(sourceGate).equals(fs.readFileSync(installedGate)),
    feedback: fs.readFileSync(sourceFeedback).equals(fs.readFileSync(installedFeedback)),
  };
  const installedVersion = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
  const versionMatch = installedVersion === sourcePkg.version;

  // Measured gate-delivery children: 3 comparison samples + 1 reserved replay rerun (installed),
  // 3 comparison samples (source). Identical driver bytes, identical work.
  const runGate = (modPath, limitMs = 60_000) => {
    const at = Date.now();
    const r = runDriver(gateDriverSrc(modPath), { B45_GATE_PATH: modPath }, limitMs);
    must(r.status === 0 && r.json, `the gate delivery child must run for real (status ${r.status}) ${tail(r.stderr)}`);
    return { at, ...r.json };
  };
  const installedSamplesAt = [];
  const installed = [];
  for (let i = 0; i < 4; i++) {
    installedSamplesAt.push(Date.now());
    installed.push(runGate(installedGate));
  }
  const source = [];
  for (let i = 0; i < 3; i++) source.push(runGate(sourceGate));
  must(installed.every((c) => c.digest === source[0].digest) && /^[0-9a-f]{64}$/.test(installed[0].digest), 'both copies must digest the identical real fixture (same 64-hex digest)');
  must(installed.every((c) => c.median === 11 && c.rowStatus === 'measured' && source.every((c2) => c2.median === 11 && c2.rowStatus === 'measured')), 'the gate module outputs must be identical and measured on both copies (parity)');
  must(installed.every((c) => c.loadedSha === sha256FileSync(installedGate)) && source.every((c) => c.loadedSha === sha256FileSync(sourceGate)), 'each child must really load the module file it names (caller resolution via loaded bytes)');
  must(installed.every((c) => typeof c.resolvedUrl === 'string' && c.resolvedUrl.startsWith(pathToFileURL(pkg).href)) , 'the installed children must resolve their module inside the installed copy');
  must(installed.every((c) => c.wallMs > 0 && c.wallMs < 60_000) && source.every((c) => c.wallMs > 0 && c.wallMs < 60_000), 'every measured delivery time must be a real finite under-limit number');

  // CLI delivery (temp project root + temp HOME): the installed bin vs the source bin.
  const installedBin = path.join(pkg, 'bin/ukit');
  const sourceBin = path.join(ROOT, 'bin/ukit');
  const runCliList = (binPath) => {
    const r = runCliChild(binPath, ['feedback', '--list'], proj, home);
    must(r.status === 0 && r.stdout.includes('feedback-events'), `the real CLI must deliver feedback --list (status ${r.status}) ${tail(r.stderr)}`);
    return r.wallMs;
  };
  const cliList = { installed: [runCliList(installedBin), runCliList(installedBin)], source: [runCliList(sourceBin), runCliList(sourceBin)] };

  // Real owner-turn writes through the INSTALLED caller (temp project, temp HOME).
  for (const text of ['wrong route picked', 'same stall again']) {
    const r = runCliChild(installedBin, ['feedback', text, '--target', 'src/a.js'], proj, home);
    must(r.status === 0 && r.stdout.includes('feedback recorded'), `the installed CLI must record the owner turn (status ${r.status}) ${tail(r.stderr)}`);
  }
  const manualPath = path.join(proj, '.ukit', 'storage', 'cache', 'feedback-manual.jsonl');
  const manualRows = fs.readFileSync(manualPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  must(manualRows.length === 2 && manualRows.every((r) => typeof r.text === 'string'), 'the two intended owner turns must be exactly the two observed rows');

  // Installed-side counter collection (the installed copy's real feedbackEvents module).
  const instRun = runDriver(countersDriverSrc(path.join(pkg, 'src/diagnostics/feedbackEvents.js')), { B45_PROJ: proj }, 60_000);
  must(instRun.status === 0 && instRun.json, `the installed collector must run for real (status ${instRun.status}) ${tail(instRun.stderr)}`);
  must(instRun.json.loadedSha === sha256FileSync(path.join(pkg, 'src/diagnostics/feedbackEvents.js')), 'the installed collector must load the installed copy bytes');
  must(instRun.json.byKind['user-correction'] === 2, `the installed-side counts must see both owner turns (got ${JSON.stringify(instRun.json.byKind)})`);
  const fbe = await feedbackEvents();
  const srcCounts = await fbe.collectFeedbackEvents(proj);
  must(srcCounts.byKind['user-correction'] === instRun.json.byKind['user-correction'], 'source and installed collectors must agree on the real counts (parity)');

  // Applicable final verifier (node:test) against the integrated artifact.
  const verifierFile = path.join(dir, 'installed-gate.verify.test.js');
  fs.writeFileSync(verifierFile, verifierSrc(installedGate));
  const childEnv = { ...process.env, HOME: home };
  for (const k of Object.keys(childEnv)) if (/^NODE_TEST_CONTEXT|^TEST_/.test(k)) delete childEnv[k];
  const vfT0 = performance.now();
  const vf = spawnSync(process.execPath, ['--test', verifierFile], { encoding: 'utf8', timeout: 60_000, env: childEnv, cwd: dir });
  const finalVerifier = { wallMs: Math.round((performance.now() - vfT0) * 100) / 100, status: vf.status, stdout: String(vf.stdout || ''), stderr: String(vf.stderr || '') };
  must(finalVerifier.status === 0 && finalVerifier.stdout.includes('# pass 1'), `the applicable final verifier must pass against the installed artifact (status ${finalVerifier.status}) ${tail(finalVerifier.stdout + finalVerifier.stderr)}`);

  // Discriminating condition: the same drive over a partially-implemented copy must fail.
  const mangledDir = t.root('mangled');
  fs.cpSync(pkg, path.join(mangledDir, 'package'), { recursive: true });
  fs.rmSync(path.join(mangledDir, 'package', 'scripts', 'bench', 'speed-compare.mjs'));
  const mangledGate = path.join(mangledDir, 'package', 'scripts', 'bench', 'speed-compare.mjs');
  const mangledRun = runDriver(gateDriverSrc(mangledGate), { B45_GATE_PATH: mangledGate }, 60_000);
  must(mangledRun.status !== 0, `the partially-implemented copy must FAIL the identical drive (got status ${mangledRun.status})`);

  const underLimit = [...installed, ...source].every((c) => c.wallMs > 0 && c.wallMs < 60_000)
    && Object.values(cliList).flat().every((ms) => ms > 0 && ms < 60_000)
    && finalVerifier.wallMs > 0 && finalVerifier.wallMs < 60_000;
  const observed = {
    versionMatch,
    shippedPresent: Object.values(shipped).every(Boolean),
    bytesEqualGate: bytesEqual.gate,
    parityOk: installed[0].digest === source[0].digest && installed[0].median === source[0].median,
    underLimit,
    expectationMatched: versionMatch && Object.values(shipped).every(Boolean) && bytesEqual.gate
      && installed[0].digest === source[0].digest && underLimit,
  };

  return {
    kind: 'b45-lane4-installed-drive', host: HOST_ID, pkg, proj, home, tracker: t,
    packMs, tgzName, tgzSha, commit: gitCommit(), sourceVersion: sourcePkg.version, installedVersion, versionMatch,
    shipped, bytesEqual, expectation, observed,
    gate: { installedSamplesAt, installed, source },
    cliList,
    cliWrite: { runs: manualRows.length, manualRows: manualRows.length, targetFile: manualRows[0].targetFile },
    instCounts: instRun.json, srcCounts: { byKind: srcCounts.byKind, auditRowsScanned: srcCounts.auditRowsScanned, events: srcCounts.events.length },
    finalVerifier: { status: finalVerifier.status, wallMs: finalVerifier.wallMs, passLine: '# pass 1' },
    mangled: { status: mangledRun.status, failed: mangledRun.status !== 0, stderr: tail(mangledRun.stderr, 200) },
  };
});

// --- counters drive: real owner-turn / duplicate-operation counters over a temp project -------
export const countersDrive = memoizeAsync(async () => {
  const t = trackedTmp();
  const fbe = await feedbackEvents();
  const ro = await routeOutcomes();
  const sol = await solRuntime();
  const root = t.root('counters');
  const empty = t.root('counters-empty');
  const now = Date.now();
  // route-audit.json is stored newest-first (the real ring's order).
  const audit = { entries: [
    { ts: now + 3, requestKey: 'rk-stall', routeFingerprint: 'fp-1', taskType: 'defect', executionMode: 'delegate', repeatCount: 3, targetFile: 'src/a.js' },
    { ts: now + 2, requestKey: 'rk-prev', routeFingerprint: 'fp-1', taskType: 'defect', executionMode: 'direct', repeatCount: 0, targetFile: 'src/a.js' },
    { ts: now + 1, requestKey: 'rk-rescue', routeFingerprint: 'fp-2', executionMode: 'direct', rescueMode: 'hook-crash', repeatCount: 1 },
    { ts: now, requestKey: 'rk-low', routeFingerprint: 'fp-3', executionMode: 'delegate', repeatCount: 1 },
  ] };
  const writeAudit = (base) => {
    fs.mkdirSync(path.join(base, '.ukit', 'storage', 'cache'), { recursive: true });
    fs.writeFileSync(path.join(base, '.ukit', 'storage', 'cache', 'route-audit.json'), JSON.stringify(audit));
  };

  // Capability-zeroed baseline (empty project): never throws, all counters 0.
  const zero = await fbe.collectFeedbackEvents(empty);
  must(zero.byKind.rescue === 0 && zero.byKind['re-route'] === 0 && zero.byKind['repeat-stall'] === 0 && zero.byKind['user-correction'] === 0 && zero.auditRowsScanned === 0, `an empty project must count zero (got ${JSON.stringify(zero.byKind)})`);

  // BEFORE: the audit alone — one avoidable stall, one rescue, one re-route, no manual turns yet.
  writeAudit(root);
  const before = await fbe.collectFeedbackEvents(root);
  must(before.auditRowsScanned === 4, `the real collector must scan all audit rows (got ${before.auditRowsScanned})`);
  must(before.byKind['repeat-stall'] === 1 && before.byKind.rescue === 1 && before.byKind['re-route'] === 1 && before.byKind['user-correction'] === 0, `the before counts must be measured (got ${JSON.stringify(before.byKind)})`);
  const joinBefore = await ro.collectRouteOutcomes(root);
  must(joinBefore.joined === 0 && joinBefore.unmatchedAudit === 4, `before any ledger lands nothing joins (got joined ${joinBefore.joined})`);

  // Real owner turns through the real CLI module (in-process), incl. the duplicate turn.
  const fb = await feedback();
  const logs = [];
  const origLog = console.log;
  console.log = (...a) => { logs.push(a.join(' ')); };
  try {
    await fb.runFeedback({ projectRoot: root, argv: ['wrong route picked', '--target', 'src/a.js'] });
    await fb.runFeedback({ projectRoot: root, argv: ['same stall again'] });
  } finally {
    console.log = origLog;
  }
  must(logs.filter((l) => l.includes('feedback recorded')).length === 2, 'both real feedback writes must be recorded');
  const afterManual = await fbe.collectFeedbackEvents(root);
  must(afterManual.byKind['user-correction'] === 2, `the duplicate owner turn must be counted (got ${afterManual.byKind['user-correction']})`);

  // AFTER: the exec-ledger write lands for exactly the stalled requestKey.
  const ledgerDir = path.join(root, '.ukit', 'storage', 'cache', 'exec-ledger');
  fs.mkdirSync(ledgerDir, { recursive: true });
  fs.writeFileSync(path.join(ledgerDir, 'ledger-rk-stall.json'), JSON.stringify({ requestKey: 'rk-stall', writeAttempted: true, writeSucceeded: true, verificationAttempted: true, verificationSucceeded: true, at: new Date().toISOString() }));
  const afterLedger = await fbe.collectFeedbackEvents(root);
  must(afterLedger.byKind['repeat-stall'] === 0, `the duplicate dispatch must reconcile away once the write succeeds (got ${afterLedger.byKind['repeat-stall']})`);
  must(afterLedger.byKind['user-correction'] === 2 && afterLedger.byKind.rescue === 1 && afterLedger.byKind['re-route'] === 1, 'genuine remaining dependencies must be retained (correction/rescue/re-route stay counted)');
  const joinAfter = await ro.collectRouteOutcomes(root);
  must(joinAfter.joined === 1 && joinAfter.unmatchedAudit === 3, `exactly the stalled key must join after its write (got joined ${joinAfter.joined})`);
  const stallBucket = joinAfter.byMode.delegate || {};
  must(stallBucket.writeOk === 1 && (stallBucket.stalled ?? 0) === 0, `the joined stall must resolve to writeOk with no residual stalled count (got ${JSON.stringify({ writeOk: stallBucket.writeOk, stalled: stallBucket.stalled })})`);

  // One-shot turn markers: the duplicate owner turn is suppressed -> 1 proceeds of 2.
  must(sol.RETRY_MAX_ATTEMPTS === 3 && sol.TURN_MARKER_TTL_MS === 120000, 'the real owner-operation limit constants');
  sol.writeTurnMarker(root, { sessionId: 'owner-turn-dedupe', kind: 'activate', prompt: 're-run the stall fix', now });
  must(sol.turnMarkerSeen(root, { sessionId: 'owner-turn-dedupe', prompt: 're-run the stall fix', now: now + 1000 }) === true, 'the second identical owner turn must be recognised as already-served');
  const taken = sol.takeTurnMarker(root, { sessionId: 'owner-turn-dedupe', prompt: 're-run the stall fix', now: now + 1000 });
  must(taken !== null, 'the first taker proceeds');
  must(sol.takeTurnMarker(root, { sessionId: 'owner-turn-dedupe', prompt: 're-run the stall fix', now: now + 1000 }) === null, 'the duplicate turn is suppressed (one-shot marker: 2 recorded turns -> 1 proceeds)');

  // No-progress retry intents are capped; the wait bound expires.
  const T0 = 1_700_000_000_000;
  for (let i = 1; i <= 4; i++) sol.writeRetryIntent(root, { sessionId: 'cap-check', code: 'timeout', now: T0 + i * 1000 });
  must(sol.readRetryIntent(root, 'cap-check', T0 + 4100) === null, `no-progress retries must stop at the cap (${sol.RETRY_MAX_ATTEMPTS})`);
  sol.writeTurnMarker(root, { sessionId: 'ttl-check', kind: 'activate', prompt: 'p', now: T0 });
  must(sol.turnMarkerSeen(root, { sessionId: 'ttl-check', prompt: 'p', now: T0 + sol.TURN_MARKER_TTL_MS }) === false, 'waiting past the TTL must release the turn');

  // Material input / capability variations covered by the contract.
  const minRepeat4 = await fbe.collectFeedbackEvents(root, { minRepeat: 4 });
  must(minRepeat4.byKind['repeat-stall'] === 0, `repeatCount 3 must stop being a stall at minRepeat 4 (got ${minRepeat4.byKind['repeat-stall']})`);
  const off = t.root('feedback-off');
  fs.mkdirSync(path.join(off, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(off, '.ukit', 'storage', 'config.json'), JSON.stringify({ learning: { feedback: { enabled: false } } }));
  writeAudit(off);
  const disabled = await fbe.collectFeedbackEvents(off);
  must(disabled.auditRowsScanned === 0 && disabled.byKind['repeat-stall'] === 0, 'the capability variation must flip the contract behavior (gated off -> zeroed counts)');

  return {
    kind: 'b45-lane4-counters-drive', root,
    zero: { auditRowsScanned: zero.auditRowsScanned, byKind: zero.byKind },
    before: { auditRowsScanned: before.auditRowsScanned, byKind: before.byKind, events: before.events.length },
    afterManual: { byKind: afterManual.byKind },
    afterLedger: { byKind: afterLedger.byKind, events: afterLedger.events.length },
    joinBefore: { joined: joinBefore.joined, unmatchedAudit: joinBefore.unmatchedAudit },
    joinAfter: { joined: joinAfter.joined, unmatchedAudit: joinAfter.unmatchedAudit, writeOk: stallBucket.writeOk, stalled: stallBucket.stalled ?? 0 },
    marker: { recordedTurns: 2, proceedsWithMarker: 1, oneShot: true },
    limits: { retryCap: sol.RETRY_MAX_ATTEMPTS, turnMarkerTtlMs: sol.TURN_MARKER_TTL_MS, retryCapped: true, ttlExpired: true },
    variations: { minRepeat4Stall: minRepeat4.byKind['repeat-stall'], disabledAuditRows: disabled.auditRowsScanned, disabledStall: disabled.byKind['repeat-stall'] },
    counts: { ownerTurnsRecorded: 2, ownerTurnsProceedWithMarker: 1, duplicateDispatchesBefore: before.byKind['repeat-stall'], duplicateDispatchesAfter: afterLedger.byKind['repeat-stall'] },
  };
});

// --- gates drive: the real speed-compare gates over the real measured sides --------------------
export const gatesDrive = memoizeAsync(async () => {
  const g = await gates();
  const inst = await installedDrive();
  const counters = await countersDrive();
  const commit = inst.commit;

  const installedCmp = inst.gate.installed.slice(0, 3);
  const replayRun = inst.gate.installed[3];
  const sourceMs = inst.gate.source.map((c) => c.wallMs);
  const installedMs = installedCmp.map((c) => c.wallMs);
  const medians = { installedMs: medianOf(installedMs), sourceMs: medianOf(sourceMs) };

  const workload = {
    command: 'node --input-type=module -e <b45 lane4 gate delivery driver>',
    testScope: 'tests/trace/b45 lane4 installed-vs-source gate delivery',
    inputFixture: '32KiB generated fixture digested on both copies (byte-identical gate module)',
    outputObligations: [
      'sha256 digest of the identical fixture on both copies',
      'gate outputs (variability median + comparison row status) measured on both copies',
      'elapsed delivery time measured around the real gate work in the child',
    ],
  };
  const acceptedEvidence = [
    { check: 'gate-delivery', ref: 'tests/trace/b45/helpers-lane4.js gate delivery child (installed + source)', ok: true },
    { check: 'cli-delivery', ref: 'tests/trace/b45/helpers-lane4.js CLI feedback --list child (installed + source)', ok: true },
  ];
  const recFor = (samplesMs, candidate, opRef) => g.baselineRecord({
    workload, selectedChecks: ['gate-delivery', 'cli-delivery'], acceptedEvidence,
    provenance: { commit, candidate }, cacheState: 'warm', host: HOST_ID,
    config: 'samples=3;fixture=32KiB;home=temp', authorizations: ['b45-lane4-drive'],
    releaseCriteria: ['measured-on-this-host'], samplesMs, operationRef: opRef,
  });
  const baseline = recFor(sourceMs, sha256FileSync(path.join(ROOT, GATES_ENTRY)), 'op:b45-lane4-gate-source');
  const candidate = recFor(installedMs, inst.tgzSha, 'op:b45-lane4-gate-installed');
  const fair = g.fairComparison(baseline, candidate);
  must(fair.fair === true, `the installed-vs-source comparison must be fair (got ${JSON.stringify(fair.reasons)})`);
  const claim = g.speedClaim({ claim: 'the installed copy delivers the same gate workload within the measured delivery time of the source copy', baseline, candidate });
  must(claim.status === 'measured' && ['faster', 'slower', 'equal'].includes(claim.result.verdict), `the delivery-time claim must be measured from the real children (got ${JSON.stringify(claim)})`);
  must(claim.result.baselineRef === baseline.operationRef && claim.result.candidateRef === candidate.operationRef, 'the measured claim must keep the direct operation references on both sides');

  const resourceOf = (child, opRef) => g.resourceRecord({ peakRssBytes: child.resource.peakRssBytes, cpuUserMs: child.resource.cpuUserMs, cpuSystemMs: child.resource.cpuSystemMs, operationRef: opRef });
  const resource = g.resourceClaim({ claim: 'peak RSS and CPU time of the same gate workload on both copies', baseline: resourceOf(inst.gate.source[0], baseline.operationRef), candidate: resourceOf(installedCmp[0], candidate.operationRef) });
  must(resource.status === 'measured', 'the resource gate must be measured from the real child resource usage');

  const repeated = g.repeatedWorkClaim({
    claim: 'after the correction lands, owner turns proceed once and duplicate dispatches reconcile away (before/after counts)',
    baseline: g.repeatedWorkRecord({ counts: { ownerTurns: counters.counts.ownerTurnsRecorded, duplicateDispatches: counters.counts.duplicateDispatchesBefore }, operationRef: 'op:b45-lane4-owner-turns:before' }),
    candidate: g.repeatedWorkRecord({ counts: { ownerTurns: counters.counts.ownerTurnsProceedWithMarker, duplicateDispatches: counters.counts.duplicateDispatchesAfter }, operationRef: 'op:b45-lane4-owner-turns:after' }),
  });
  must(repeated.status === 'measured' && repeated.verdict === 'less-duplicate-work', `the before/after owner-turn + duplicate-op counts must show less duplicate work (got ${JSON.stringify(repeated)})`);
  const record = g.comparisonRecord({ time: claim, resource, repeatedWork: repeated });
  must(record.complete === true && record.kind === 'measured-comparison-record', 'the composed comparison record must be complete (all three gates measured)');

  // Open gates: a missing measurement stays open with its named prerequisite, never 0.
  const openClaim = g.speedClaim({ claim: 'claim without any baseline', baseline: null, candidate: null });
  const openRow = g.comparisonRow({ metric: 'installed delivery ms', baseline: { value: medians.sourceMs, operationRef: baseline.operationRef }, candidate: null });
  const unmeasuredRuns = g.compareRuns(baseline, { ...candidate, samplesMs: [] });
  const unproven = g.chooseApproach([
    { name: 'installed-copy', isolatedMs: installedMs[0], totalMs: medians.installedMs, endToEndProof: 'pass' },
    { name: 'source-copy', isolatedMs: sourceMs[0], totalMs: medians.sourceMs, endToEndProof: 'pass' },
    { name: 'modeled-faster', isolatedMs: Math.min(medians.installedMs, medians.sourceMs) / 2, totalMs: undefined, endToEndProof: 'missing' },
  ]);
  const eligibleNames = unproven.rows.filter((r) => r.eligible).map((r) => r.name);
  const argmin = eligibleNames.reduce((best, n) => {
    const v = n === 'installed-copy' ? medians.installedMs : medians.sourceMs;
    const bv = best === null ? Infinity : (best === 'installed-copy' ? medians.installedMs : medians.sourceMs);
    return v < bv ? n : best;
  }, null);
  must(unproven.chosen === argmin, `chooseApproach must pick the verified end-to-end minimum on the real totals (chosen ${unproven.chosen}, argmin ${argmin})`);
  const unprovenRow = unproven.rows.find((r) => r.name === 'modeled-faster');
  must(unprovenRow.eligible === false && unprovenRow.why.includes('end-to-end proof missing') && unprovenRow.why.includes('total elapsed time not measured'), 'the modeled/predicted option must lose with both named reasons');
  const varUnobserved = g.variability([]);
  const gate = g.optimizationGate({ baseline, task: { id: 'b45-lane4-delivery', entry: 'node <installed bin> feedback --list' }, bottleneck: 'gate-delivery', observedStages: ['gate-delivery', 'cli-delivery'] });
  must(gate.allowed === true && gate.missing.length === 0, `the real optimization gate must allow the measured bottleneck (got ${JSON.stringify(gate)})`);
  const gateMissing = g.optimizationGate({ baseline: { samplesMs: [installedMs[0]] }, task: {}, bottleneck: 'not-observed', observedStages: ['cli-delivery'] });
  must(gateMissing.allowed === false && gateMissing.missing.length === 3 && gateMissing.missing.some((m) => m.includes('reproducible baseline (at least two recorded runs)')), 'every unmet gate precondition must be named');
  const unfairCache = g.compareRuns(baseline, { ...candidate, cacheState: 'cold' });
  const notAccepted = g.compareRuns(baseline, { ...candidate, acceptedEvidence: [{ check: 'gate-delivery', ref: 'unverified', ok: false }] });

  // Live observation vs controlled replay: a fresh real rerun reproduces (or honestly deviates).
  const rerunRecord = { host: HOST_ID, config: 'samples=3;fixture=32KiB;home=temp', samplesMs: [replayRun.wallMs] };
  const repro = g.reproduce(candidate, rerunRecord, { tolerancePct: 25 });
  const wrongHost = g.reproduce(candidate, { ...rerunRecord, host: 'other-host|other-platform' }, { tolerancePct: 25 });
  must(wrongHost.reproduced === false && String(wrongHost.reason).includes('not on the same host and configuration'), 'a replay on a different host must be refused, never counted as reproduced');

  // Vietnamese outcome: verified closure only when the record is complete; otherwise the precise dependency.
  const closureVi = `Đã xác minh: bản cài đặt đóng gói chạy thật trong HOME tạm — thời gian giao hàng đo được ${medians.installedMs} ms (bản cài) và ${medians.sourceMs} ms (bản nguồn), duplicate-op sau cập nhật giảm về ${repeated.totals.candidate}. Không còn phụ thuộc mở.`;
  const openVi = `Chưa đủ bằng chứng — còn phụ thuộc chính xác: ${openClaim.prerequisite}`;
  must(String(openClaim.prerequisite).length > 0, 'the open claim must name its precise remaining dependency');

  const taskRecord = {
    requirementIds: ['V5-02:423', 'V5-02:426', 'V5-02:427', 'V5-02:428', 'V5-02:429', 'V5-02:430', 'V5-02:431', 'V5-02:432', 'V5-02:433', 'V5-02:434', 'V5-02:435', 'V5-02:436', 'V5-02:437', 'V5-02:438', 'V5-02:439', 'V5-02:440', 'V5-12:370', 'V5-12:371', 'V5-12:372', 'V5-12:373'],
    task: { id: 'b45-lane4', entry: 'tests/trace/b45/lane4-installed-delivery-a.test.js + lane4-owner-turns-b.test.js' },
    goal: 'Measure installed delivery time and before/after owner-turn + duplicate-operation counts on the packed installed copy',
    operationRef: candidate.operationRef,
    terminalEvidence: [
      { check: 'gate-delivery', ref: baseline.operationRef, ok: true, observed: { medianMs: medians.sourceMs, samples: sourceMs } },
      { check: 'gate-delivery', ref: candidate.operationRef, ok: true, observed: { medianMs: medians.installedMs, samples: installedMs } },
      { check: 'owner-turns', ref: repeated.baselineRef, ok: true, observed: counters.counts },
    ],
  };

  return {
    kind: 'b45-lane4-gates-drive', recordAt: new Date().toISOString(), commit, host: HOST_ID, config: 'samples=3;fixture=32KiB;home=temp', cacheState: 'warm',
    boundaries: { host: HOST_ID, platform: process.platform, cacheState: 'warm', config: 'samples=3;fixture=32KiB;home=temp', authorizations: ['b45-lane4-drive'], releaseCriteria: ['measured-on-this-host'] },
    workload, medians, samples: { sourceMs, installedMs, replayMs: replayRun.wallMs },
    recordedAt: inst.gate.installedSamplesAt[0], rerunAt: inst.gate.installedSamplesAt[3],
    claim: { status: claim.status, verdict: claim.result.verdict, deltaPct: claim.result.deltaPct, baselineRef: claim.result.baselineRef, candidateRef: claim.result.candidateRef },
    resource: { status: resource.status, baselineRef: resource.baselineRef, candidateRef: resource.candidateRef, metrics: resource.metrics },
    repeated: { status: repeated.status, verdict: repeated.verdict, rows: repeated.rows, totals: repeated.totals, baselineRef: repeated.baselineRef, candidateRef: repeated.candidateRef },
    record: { kind: record.kind, complete: record.complete },
    open: { claim: { status: openClaim.status, prerequisite: openClaim.prerequisite }, row: { status: openRow.status, baseline: openRow.baseline, candidate: openRow.candidate } },
    refusals: { unmeasuredVerdict: unmeasuredRuns.verdict, unmeasuredReasons: unmeasuredRuns.reasons, unprovenWhy: unprovenRow.why, looksFasterButLost: unproven.looksFasterButLost, varUnobserved },
    approach: { chosen: unproven.chosen, expectedArgmin: argmin, rows: unproven.rows.map((r) => ({ name: r.name, totalMs: r.totalMs, isolatedMs: r.isolatedMs, eligible: r.eligible, why: r.why })) },
    gate: { allowed: gate.allowed, missing: gate.missing }, gateMissing: { allowed: gateMissing.allowed, missing: gateMissing.missing },
    unfairCache: { verdict: unfairCache.verdict, reasons: unfairCache.reasons }, notAccepted: { verdict: notAccepted.verdict, reasons: notAccepted.reasons },
    reproduce: { devPct: repro.devPct, reproduced: repro.reproduced, reason: repro.reason, recordedAt: inst.gate.installedSamplesAt[0], rerunAt: inst.gate.installedSamplesAt[3], wrongHostReason: wrongHost.reason },
    outcome: { complete: record.complete, closureVi, openVi },
    taskRecord,
    counters: counters.counts,
    inst: { tgzSha: inst.tgzSha, versionMatch: inst.versionMatch, bytesEqual: inst.bytesEqual, observed: inst.observed, expectation: inst.expectation, finalVerifier: inst.finalVerifier, mangled: inst.mangled },
  };
});
