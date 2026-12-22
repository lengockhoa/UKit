// helpers-lane4.js — b43 LANE 4 (class=measure, single workstream V5-13 deep pool 2/3).
// Measured-comparison lane: every number comes from a real drive of the lane's entry points —
// scripts/bench/speed-compare.mjs gates (comparisonRecord / chooseApproach / optimizationGate /
// speedClaim / resourceClaim), src/native/prebuilds.js + scripts/bench/native-parity.mjs,
// .claude/ukit/index/test-batches.mjs (real pytest-fixture scheduler runs) and
// scripts/bench/v5-a24-workers.mjs (A24) + npm pack installed copies. No invented metrics.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

import * as sc from '../../../scripts/bench/speed-compare.mjs';
import { installNativePrebuild, prebuildKeyFor, NATIVE_PROTOCOL } from '../../../src/native/prebuilds.js';
import * as tb from '../../../.claude/ukit/index/test-batches.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export { sc, tb };
export const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');
export const TRACE_DIR = path.join(ROOT, 'docs', 'release', 'v5-trace');
export const BATCH_DIR = '/Volumes/KHOA_EXTENAL/ukit-release-tmp/b43';
export const ARTIFACT_DIR = path.join(ROOT, 'docs', 'release', 'evidence');
export const HOST_ID = `${os.hostname()}|${process.platform}|node-${process.versions.node}`;

export const SPEED_COMPARE_ENTRY = 'scripts/bench/speed-compare.mjs';
export const PREBUILDS_ENTRY = 'src/native/prebuilds.js';
export const NATIVE_PARITY_ENTRY = 'scripts/bench/native-parity.mjs';
export const TEST_BATCHES_ENTRY = '.claude/ukit/index/test-batches.mjs';
export const A24_ENTRY = 'scripts/bench/v5-a24-workers.mjs';

// --- core utilities ---------------------------------------------------------------------------
export const must = (cond, msg) => { if (!cond) throw new Error(`[b43-lane4] ${msg}`); };
export const tail = (s, n = 700) => String(s || '').split('\n').filter(Boolean).slice(-6).join('\n').slice(-n);
export const sha256Hex = (s) => crypto.createHash('sha256').update(String(s), 'utf8').digest('hex');
export const wsOf = (s) => String(s).replace(/\s+/g, ' ').trim();
export const sha16 = (s) => sha256Hex(wsOf(s)).slice(0, 16);
export const medianOf = (arr) => {
  const a = [...arr].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};
export const memoizeAsync = (fn) => {
  let promise = null;
  return (...args) => {
    if (!promise) {
      promise = Promise.resolve().then(() => fn(...args));
      promise.catch(() => { promise = null; });
    }
    return promise;
  };
};
export const tmpTracker = () => {
  const dirs = [];
  return {
    root(label) {
      const dir = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `b43-lane4-${label}-`)));
      dirs.push(dir);
      return dir;
    },
    clear() { for (const d of dirs) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* gone */ } } dirs.length = 0; },
  };
};
export const writeArtifact = (name, data) => {
  fs.mkdirSync(ARTIFACT_DIR, { recursive: true });
  const p = evidenceOut(path.join(ARTIFACT_DIR, name));
  fs.writeFileSync(p, JSON.stringify({ writtenAt: new Date().toISOString(), lane: 'lane4', batch: 'b43', ...data }, null, 2));
  return p;
};
export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15000 });
  must(r.status === 0 && /^[0-9a-f]{40,}$/.test(r.stdout.trim()), `git rev-parse HEAD failed: ${tail(r.stderr)}`);
  return r.stdout.trim();
};
export const environment = () => ({ host: HOST_ID, commit: gitCommit(), node: process.version, platform: `${process.platform}-${process.arch}`, batch: 'b43', lane: 4 });

// darwin /usr/bin/time -l parse: real/user/sys seconds + maxRSS bytes.
export const parseTimeDarwin = (stderr) => {
  const s = String(stderr || '');
  const m = /([0-9]+\.[0-9]+)\s+real\s+([0-9]+\.[0-9]+)\s+user\s+([0-9]+\.[0-9]+)\s+sys/.exec(s);
  const r = /([0-9]+)\s+maximum resident set size/.exec(s);
  return {
    realSec: m ? Number(m[1]) : null, userSec: m ? Number(m[2]) : null, sysSec: m ? Number(m[3]) : null,
    peakRssBytes: r ? Number(r[1]) : null,
    source: m ? '/usr/bin/time -l' : (r ? '/usr/bin/time -l (rss only)' : null),
  };
};

// Child-process driver: prints exactly one B43_JSON record (used for measured sides whose resource
// counters must come from the measured side's own process).
export const runEsmDriver = (source, env = {}, timeoutMs = 120000) => {
  const childEnv = { ...process.env, ...env };
  delete childEnv.NODE_TEST_CONTEXT; // an inherited runner context silences spawned test processes
  const t0 = performance.now();
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', source], {
    env: childEnv, timeout: timeoutMs, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, cwd: ROOT,
  });
  const parentWallMs = performance.now() - t0;
  const stdout = String(out.stdout || '');
  const marker = 'B43_JSON:';
  const idx = stdout.indexOf(marker);
  must(out.status === 0, `b43 esm driver failed (status ${out.status}${out.killed ? ', killed' : ''}): ${tail(out.stderr)}`);
  must(idx >= 0, `b43 esm driver produced no B43_JSON record (stdout head: ${stdout.slice(0, 120)}; stderr: ${tail(out.stderr)})`);
  let rec;
  try { rec = JSON.parse(stdout.slice(idx + marker.length).trim()); } catch (e) {
    must(false, `B43_JSON record unparseable: ${String(stdout.slice(idx)).slice(-400)}`);
  }
  return { rec, parentWallMs, stdout, stderr: String(out.stderr || ''), status: out.status };
};

// --- row table (master sentences byte-exact from pool-plan-b43.md Lane 4, keyed 3-digit row id) --
export const SENTENCES = {
  '336': 'Use the ordinary installed path for test portfolio audit where source-level tests would miss packaging or adapter behavior.',
  '337': 'Reevaluate each removal has real equivalent or superseding proof if material inputs change before final integration.',
  '338': 'Treat an effect claimed for test portfolio audit as open until the actual authoritative result can be observed.',
  '339': 'Confirm the relevant user-facing result or supported diagnostic of existing regression, integration, migration, security, and release suites is usable in the normal workflow.',
  '340': 'Exercise existing regression, integration, migration, security, and release suites through a supported runtime boundary with the intended fixture and policy.',
  '341': '[Verify Test resource controls] Prove equivalent full suite with lower overhead or sound resource use at the actual support level claimed by this workstream.',
  '345': 'Measure elapsed time and peak resources under equivalent load.',
  '347': 'Record A24 with real executed scope and relevant metrics.',
  '348': 'Verify actual caller resolution and artifact version before treating equivalent full suite with lower overhead or sound resource use as installed-consumer evidence.',
  '349': 'Link equivalent full suite with lower overhead or sound resource use to the exact requirement it can establish and retain any genuine remaining dependency.',
  '350': 'Check the behavior of actual runner, fixture allocation, and subprocess scheduling for a material input or capability variation covered by its contract.',
  '351': 'Record any genuinely inapplicable case for test resource controls with its actual scope condition.',
  '352': 'Retain command, evidence owner, and exact resulting status for actual runner, fixture allocation, and subprocess scheduling in the existing task record.',
  '353': 'Reconcile receipt, actual result, and requested scope before finalizing test resource controls.',
  '354': 'Capture equivalent full suite with lower overhead or sound resource use with a direct reference to the actual observed operation.',
  '355': 'Inspect real case selection and result scope before calling test resource controls verified.',
  '356': 'Match the behavior of actual runner, fixture allocation, and subprocess scheduling to its baseline where compatibility or measured improvement is claimed.',
  '357': 'Capture actual error, wait, or recovery status if test resource controls cannot reach its passing outcome.',
  '358': 'Recheck accepted proof for actual runner, fixture allocation, and subprocess scheduling after a corrective change instead of reusing a result invalidated by that change.',
  '359': 'Use the ordinary installed path for test resource controls where source-level tests would miss packaging or adapter behavior.',
};

// textSha16 table copied from the batch rows file (lane4-rows.json)
export const SHAS = {
  '336': '1d8475ac65c808f2',
  '337': 'bcafff9dddad5bb5',
  '338': '52d2026ab36d0107',
  '339': '0f649f5311e89d10',
  '340': '8a526cac40c98a36',
  '341': '8729517cc10dbcdd',
  '345': 'e29bcd0a1c1a7575',
  '347': 'aa5ee060656ce51c',
  '348': '7ac958b12e4351b8',
  '349': 'c76d42752ebd5ee8',
  '350': '33233b149bd231d3',
  '351': 'b180f87a5eb9f074',
  '352': 'af505ea2ec6bdf15',
  '353': '6b4d60e182813912',
  '354': '0fef20ed2406805a',
  '355': '989458ecb81fe43d',
  '356': 'e652e25ed87a0c13',
  '357': '38ae84651c649534',
  '358': '6aec4f408939216d',
  '359': 'e2fad380f4e92ae0',
};

const loadRows = () => {
  const rows = JSON.parse(fs.readFileSync(path.join(BATCH_DIR, 'lane4-rows.json'), 'utf8'));
  must(Array.isArray(rows) && rows.length === 20, `lane4-rows.json must carry 20 rows (got ${Array.isArray(rows) ? rows.length : typeof rows})`);
  const map = new Map(rows.map((r) => [r.item, r.textSha]));
  must(map.size === 20, 'lane4-rows.json item ids must be unique');
  return map;
};
const ROWS_SHA = loadRows();

// Module-load triple check: embedded SHAS == rows-file shas == sha16 of the master sentences.
for (const [key, sentence] of Object.entries(SENTENCES)) {
  must(ROWS_SHA.has(`V5-13:${key}`), `lane4-rows.json has no row for V5-13:${key}`);
  must(SHAS[key] === ROWS_SHA.get(`V5-13:${key}`), `embedded sha mismatch for ${key}: ${SHAS[key]} vs rows ${ROWS_SHA.get(`V5-13:${key}`)}`);
  must(sha16(sentence) === SHAS[key], `sha16(SENTENCES['${key}']) = ${sha16(sentence)} !== ${SHAS[key]}`);
}
for (const key of ROWS_SHA.keys()) must(SENTENCES[String(key).split(':')[1]], `SENTENCES is missing batch row ${key}`);

export const assertSentence = (key, sentence) => {
  const registered = SENTENCES[key];
  must(registered, `no SENTENCES entry for '${key}' (table is keyed the 3-digit row id)`);
  must(String(sentence) === registered, `assertSentence: sentence for ${key} differs from the SENTENCES entry (byte-exactness guard)\n  got:  ${JSON.stringify(String(sentence))}\n  want: ${JSON.stringify(registered)}`);
  must(sha16(registered) === SHAS[key], `assertSentence: sha16 of the ${key} sentence does not match the batch textSha16`);
  return registered;
};

// Driving-title grammar (pool-plan-b43.md, single-workstream lane): the it() title byte-contains
// the `[V5-13:NNN]` item id and the exact master sentence; the third argument names the real drive.
export const title = (key, sentence, drive) => {
  assertSentence(key, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), `title('${key}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  return `[V5-13:${key}] "${SENTENCES[key]}" — ${drive}`;
};

export const ledgerRow = (key) => {
  const ledger = JSON.parse(fs.readFileSync(path.join(TRACE_DIR, 'V5-13.json'), 'utf8'));
  const row = ledger.requirements.find((r) => String(r.id) === String(key));
  must(row, `ledger V5-13.json has no requirement row ${key}`);
  return row;
};

// Gap fragments from docs/release/v5-trace/V5-13.json (READ-ONLY), per row.
export const GAP_TIE = {
  '336': 'Use the ordinary installed path for test portfolio audit where source-level tests would miss packaging or adap',
  '337': 'Reevaluate each removal has real equivalent or superseding proof if material inputs change before final integr',
  '338': 'Treat an effect claimed for test portfolio audit as open until the actual authoritative result can be observed',
  '339': 'Confirm the relevant user-facing result or supported diagnostic of existing regression, integration, migration',
  '340': 'Exercise existing regression, integration, migration, security, and release suites through a supported runtime',
  '341': 'Prove equivalent full suite with lower overhead or sound resource use at the actual support level claimed by t',
  '345': 'Measure elapsed time and peak resources under equivalent load.',
  '347': 'Record A24 with real executed scope and relevant metrics.',
  '348': 'Verify actual caller resolution and artifact version before treating equivalent full suite with lower overhead',
  '349': 'Link equivalent full suite with lower overhead or sound resource use to the exact requirement it can establish',
  '350': 'Check the behavior of actual runner, fixture allocation, and subprocess scheduling for a material input or cap',
  '351': 'Record any genuinely inapplicable case for test resource controls with its actual scope condition.',
  '352': 'Retain command, evidence owner, and exact resulting status for actual runner, fixture allocation, and subproce',
  '353': 'Reconcile receipt, actual result, and requested scope before finalizing test resource controls.',
  '354': 'Capture equivalent full suite with lower overhead or sound resource use with a direct reference to the actual',
  '355': 'Inspect real case selection and result scope before calling test resource controls verified.',
  '356': 'Match the behavior of actual runner, fixture allocation, and subprocess scheduling to its baseline where compa',
  '357': 'Capture actual error, wait, or recovery status if test resource controls cannot reach its passing outcome.',
  '358': 'Recheck accepted proof for actual runner, fixture allocation, and subprocess scheduling after a corrective cha',
  '359': 'Use the ordinary installed path for test resource controls where source-level tests would miss packaging or ad',
};

export const expectRowIdentity = (key, titleString, file) => {
  const row = ledgerRow(key);
  must(row.textSha === SHAS[key], `${key}: ledger textSha ${row.textSha} !== embedded ${SHAS[key]}`);
  must(typeof titleString === 'string' && titleString.includes(`[V5-13:${key}]`), `${key}: title must carry the item id [V5-13:${key}]`);
  must(titleString.includes(SENTENCES[key]), `${key}: title must byte-contain the master sentence`);
  return { ledgerStatus: row.status, file };
};
export const expectGapTie = (key) => {
  const row = ledgerRow(key);
  must(row.status === 'partial', `${key}: ledger status ${row.status} must be partial`);
  must(String(row.gap || '').includes(GAP_TIE[key]), `${key}: gap does not tie to the ledger gap fragment`);
  must(String(row.gap || '').includes('live measurement/consumer observation'), `${key}: gap must name the live-measurement gap`);
};

// --- gate drive: real measured sides (own processes) through the real speed-compare.mjs gates ----
const SIDE_READ_EACH_SRC = `
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const t0 = performance.now();
const wallT0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b43-lane4-side-'));
const file = path.join(tmp, 'input.bin');
const buf = Buffer.alloc(96 * 1024);
for (let i = 0; i < buf.length; i++) buf[i] = (i * 31 + 7) & 0xff;
fs.writeFileSync(file, buf);
const rounds = Number(process.env.B43_ROUNDS || 40);
let readMs = 0, hashMs = 0, reReads = 0, digest = '';
for (let i = 0; i < rounds; i++) {
  let t = performance.now();
  const data = fs.readFileSync(file);
  readMs += performance.now() - t;
  t = performance.now();
  digest = crypto.createHash('sha256').update(data).update(String(i)).digest('hex');
  hashMs += performance.now() - t;
  reReads += 1;
}
const wallMs = performance.now() - t0;
const wallClockMs = Date.now() - wallT0;
const ru = process.resourceUsage();
const rec = { wallMs: Math.round(wallMs * 100) / 100, wallClockMs, rounds, reReads, readMs: Math.round(readMs * 100) / 100, hashMs: Math.round(hashMs * 100) / 100, digest, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: Math.round(ru.userCPUTime / 10) / 100, cpuSystemMs: Math.round(ru.systemCPUTime / 10) / 100 } };
fs.rmSync(tmp, { recursive: true, force: true });
console.log('B43_JSON:' + JSON.stringify(rec));
`;

// Approach B for chooseApproach: the same task with the fixture read ONCE (a real alternative
// implementation of the identical digest chain — fewer redundant re-reads).
const SIDE_READ_ONCE_SRC = `
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const t0 = performance.now();
const wallT0 = Date.now();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'b43-lane4-side-'));
const file = path.join(tmp, 'input.bin');
const buf = Buffer.alloc(96 * 1024);
for (let i = 0; i < buf.length; i++) buf[i] = (i * 31 + 7) & 0xff;
fs.writeFileSync(file, buf);
const rounds = Number(process.env.B43_ROUNDS || 40);
const data = fs.readFileSync(file);
let reReads = 1, readMs = 0, hashMs = 0, digest = '';
for (let i = 0; i < rounds; i++) {
  let t = performance.now();
  digest = crypto.createHash('sha256').update(data).update(String(i)).digest('hex');
  hashMs += performance.now() - t;
}
const wallMs = performance.now() - t0;
const wallClockMs = Date.now() - wallT0;
const ru = process.resourceUsage();
const rec = { wallMs: Math.round(wallMs * 100) / 100, wallClockMs, rounds, reReads, readMs: Math.round(readMs * 100) / 100, hashMs: Math.round(hashMs * 100) / 100, digest, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: Math.round(ru.userCPUTime / 10) / 100, cpuSystemMs: Math.round(ru.systemCPUTime / 10) / 100 } };
fs.rmSync(tmp, { recursive: true, force: true });
console.log('B43_JSON:' + JSON.stringify(rec));
`;

// The identical chain recomputed in-process (deterministic content): the parent-side end-to-end proof.
export const expectedDigest = (rounds) => {
  const buf = Buffer.alloc(96 * 1024);
  for (let i = 0; i < buf.length; i++) buf[i] = (i * 31 + 7) & 0xff;
  let digest = '';
  for (let i = 0; i < rounds; i++) digest = crypto.createHash('sha256').update(buf).update(String(i)).digest('hex');
  return digest;
};

const envCapture = (cacheState) => ({
  cpu: { loadavg: os.loadavg().map((x) => Math.round(x * 100) / 100) },
  ram: { freeMb: Math.round(os.freemem() / 1048576) },
  provider: 'local-node',
  quota: 'none',
  cacheState,
});

const shaChainWorkload = (rounds) => ({
  command: `node -e sha256-chain(rounds=${rounds})`,
  testScope: 'b43 lane4 measured sides (sha256 chain over a re-read fixture file)',
  inputFixture: 'input.bin 96KiB deterministic bytes, regenerated per run',
  outputObligations: ['sha256 chain digest emitted by the measured side and reproduced in a second process'],
});

const runGates = async () => {
  const before = envCapture('warm');
  const runsOf = async (src, rounds, n) => {
    const out = [];
    for (let i = 0; i < n; i++) out.push(runEsmDriver(src, { B43_ROUNDS: String(rounds) }).rec);
    return out;
  };
  const baseRecs = await runsOf(SIDE_READ_EACH_SRC, 40, 3);
  const candRecs = await runsOf(SIDE_READ_EACH_SRC, 40, 3);
  const heavyRecs = await runsOf(SIDE_READ_EACH_SRC, 120, 3);
  const altRecs = await runsOf(SIDE_READ_ONCE_SRC, 40, 3);
  const reproRerun = runEsmDriver(SIDE_READ_EACH_SRC, { B43_ROUNDS: '40' }).rec;
  const after = envCapture('warm');

  const commit = gitCommit();
  const mkRecord = (recs, label, rounds) => sc.baselineRecord({
    workload: shaChainWorkload(rounds),
    selectedChecks: ['sha-chain-digest'],
    acceptedEvidence: recs.map((r, i) => ({
      check: 'sha-chain-digest',
      ref: `${label} run ${i + 1}: node -e sha256-chain(rounds=${rounds})`,
      ok: r.digest === expectedDigest(rounds),
    })),
    provenance: { commit, candidate: sha256Hex(SIDE_READ_EACH_SRC) },
    cacheState: 'warm',
    host: HOST_ID,
    config: `rounds=${rounds}`,
    authorizations: ['b43-lane4-measure'],
    releaseCriteria: ['sha256 chain digest reproduced in a second process', 'measured side exit 0'],
    samplesMs: recs.map((r) => r.wallMs),
    operationRef: `${label}: node -e sha256-chain(rounds=${rounds}) over input.bin, ${recs.length} runs`,
  });
  const baseRec = mkRecord(baseRecs, 'b43-lane4 baseline (read-per-round)', 40);
  const candRec = mkRecord(candRecs, 'b43-lane4 candidate (read-per-round, unchanged workload)', 40);
  const heavyRec = mkRecord(heavyRecs, 'b43-lane4 heavy variant', 120);
  const reproRecorded = mkRecord(baseRecs.slice(0, 2), 'b43-lane4 baseline recorded', 40);
  const reproRerunRecord = mkRecord([reproRerun], 'b43-lane4 baseline rerun', 40);

  const digestOk = (recs, rounds) => recs.every((r) => r.digest === expectedDigest(rounds));
  const resOf = (recs, ref) => sc.resourceRecord({
    peakRssBytes: Math.max(...recs.map((r) => r.resource.peakRssBytes)),
    cpuUserMs: medianOf(recs.map((r) => r.resource.cpuUserMs)),
    cpuSystemMs: medianOf(recs.map((r) => r.resource.cpuSystemMs)),
    operationRef: ref,
  });
  const repOf = (recs, ref) => sc.repeatedWorkRecord({
    counts: { 'fixture-file-reread': recs[0].reReads, 'fixture-file-write': 1 },
    operationRef: ref,
  });

  const timeClaim = sc.speedClaim({ claim: 'b43 lane4 elapsed time, equivalent workload', baseline: baseRec, candidate: candRec });
  const resourceClaimG = sc.resourceClaim({ claim: 'b43 lane4 resource usage (peak RSS + CPU time)', baseline: resOf(baseRecs, baseRec.operationRef), candidate: resOf(candRecs, candRec.operationRef) });
  const repClaim = sc.repeatedWorkClaim({ claim: 'b43 lane4 repeated work (redundant re-reads)', baseline: repOf(baseRecs, baseRec.operationRef), candidate: repOf(candRecs, candRec.operationRef) });
  const record = sc.comparisonRecord({ time: timeClaim, resource: resourceClaimG, repeatedWork: repClaim });

  const stageReadMs = medianOf(baseRecs.map((r) => r.readMs));
  const stageHashMs = medianOf(baseRecs.map((r) => r.hashMs));
  const bottleneck = stageReadMs >= stageHashMs ? 'fixture-file-read' : 'sha256-rounds';

  // In-process captureResource before/after a light workload: ru.maxRSS is process-lifetime monotonic —
  // the real scope condition that makes same-process A/B resource attribution genuinely inapplicable.
  const capBefore = sc.captureResource('b43-lane4 in-process captureResource BEFORE the light workload');
  crypto.createHash('sha256').update(Buffer.alloc(64 * 1024, 3)).digest('hex');
  const capAfter = sc.captureResource('b43-lane4 in-process captureResource AFTER the light workload');

  return {
    baseRecs, candRecs, heavyRecs, altRecs, reproRerun,
    baseRec, candRec, heavyRec,
    digestOk: { base: digestOk(baseRecs, 40), cand: digestOk(candRecs, 40), heavy: digestOk(heavyRecs, 120), alt: digestOk(altRecs, 40) },
    fair: sc.fairComparison(baseRec, candRec),
    compare: sc.compareRuns(baseRec, candRec),
    timeClaim,
    resourceClaim: resourceClaimG,
    repeatedWorkClaim: repClaim,
    record,
    capacity: sc.capacityChanges(before, after),
    clockAgree: (() => { const r = runEsmDriver(SIDE_READ_EACH_SRC, { B43_ROUNDS: '10' }); return sc.crossCheckClock({ eventMs: r.rec.wallMs, wallMs: r.rec.wallClockMs }); })(),
    reproduce: sc.reproduce(reproRecorded, reproRerunRecord),
    partition: sc.partitionByWorkload([candRec, heavyRec], shaChainWorkload(40)),
    row: sc.comparisonRow({
      metric: 'elapsed-ms',
      baseline: { value: medianOf(baseRecs.map((r) => r.wallMs)), operationRef: baseRec.operationRef },
      candidate: { value: medianOf(candRecs.map((r) => r.wallMs)), operationRef: candRec.operationRef },
    }),
    choice: sc.chooseApproach([
      { name: 'read-per-round', totalMs: medianOf(baseRecs.map((r) => r.wallMs)), isolatedMs: Math.min(...baseRecs.map((r) => r.wallMs)), endToEndProof: digestOk(baseRecs, 40) ? 'pass' : 'fail' },
      { name: 'read-once', totalMs: medianOf(altRecs.map((r) => r.wallMs)), isolatedMs: Math.min(...altRecs.map((r) => r.wallMs)), endToEndProof: digestOk(altRecs, 40) ? 'pass' : 'fail' },
    ]),
    optimization: sc.optimizationGate({
      baseline: baseRec,
      task: { id: 'b43-lane4-sha-chain', entry: 'node -e sha256-chain (measured side child)' },
      bottleneck,
      observedStages: ['fixture-file-read', 'sha256-rounds'],
    }),
    openClaim: sc.speedClaim({ claim: 'plan-only claim: no baseline captured', baseline: null, candidate: null }),
    openRow: sc.comparisonRow({ metric: 'plan-only-ms', baseline: null, candidate: null }),
    stageTrace: { readMs: stageReadMs, hashMs: stageHashMs, bottleneck },
    monotonicRss: { before: capBefore, after: capAfter, monotonic: capAfter.peakRssBytes >= capBefore.peakRssBytes },
    environment: environment(),
  };
};
export const gatesDrive = memoizeAsync(runGates);

// --- pack drive: real npm pack -> extracted installed copy (packaging + adapter behavior) -------
const CHILD_CAPTURE_INSTALLED_SRC = `
const installedUrl = process.env.B43_INSTALLED_SC_URL;
const mod = await import(installedUrl);
const cap = mod.captureResource(process.env.B43_CAP_REF || 'installed captureResource');
console.log('B43_JSON:' + JSON.stringify(cap));
`;

// Source-side captureResource in its own child process (the fair peer of the installed-side capture).
const CHILD_CAPTURE_SOURCE_SRC = `
const mod = await import(process.env.B43_SOURCE_SC_URL);
const cap = mod.captureResource(process.env.B43_CAP_REF || 'source captureResource');
console.log('B43_JSON:' + JSON.stringify(cap));
`;
export const sourceChildCapture = (label) => runEsmDriver(CHILD_CAPTURE_SOURCE_SRC, {
  B43_SOURCE_SC_URL: pathToFileURL(path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs')).href,
  B43_CAP_REF: label,
}).rec;

const runPackDrive = async () => {
  const tracker = tmpTracker();
  const dest = tracker.root('pack-dest');
  const packRes = spawnSync('npm', ['pack', '--json', '--pack-destination', dest], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 });
  must(packRes.status === 0, `npm pack --json failed: ${tail(packRes.stderr)}`);
  const packJson = JSON.parse(packRes.stdout)[0];
  const tgz = path.join(dest, packJson.filename);
  must(fs.existsSync(tgz), `packed tarball missing: ${tgz}`);
  const extract = tracker.root('pack-extract');
  const tar = spawnSync('tar', ['-xzf', tgz, '-C', extract], { encoding: 'utf8', timeout: 120000 });
  must(tar.status === 0, `tar -xzf failed: ${tail(tar.stderr)}`);
  const pkgDir = path.join(extract, 'package');
  const installedPkg = JSON.parse(fs.readFileSync(path.join(pkgDir, 'package.json'), 'utf8'));
  const sourcePkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

  const installedScPath = path.join(pkgDir, 'scripts', 'bench', 'speed-compare.mjs');
  const bytesEqual = fs.readFileSync(installedScPath).equals(fs.readFileSync(path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs')));

  // Packaging integrity the source tree cannot show: the packed prebuilds manifest + binary parity.
  const manifest = JSON.parse(fs.readFileSync(path.join(pkgDir, 'prebuilds', 'manifest.json'), 'utf8'));
  const binPath = path.join(pkgDir, 'prebuilds', 'darwin-arm64', 'ukit-native');
  const binSha = crypto.createHash('sha256').update(fs.readFileSync(binPath)).digest('hex');
  const manifestShaMatch = manifest.targets?.['darwin-arm64']?.sha256 === binSha;

  // The installed gate module actually executes (caller resolution by execution, not by name).
  const instUrl = pathToFileURL(installedScPath).href;
  const inst = await import(instUrl);
  const installedGateRun = inst.speedClaim({ claim: 'b43 lane4 installed-module execution probe', baseline: null, candidate: null });
  const installedVariability = inst.variability([12, 14, 13]);

  // captureResource through the INSTALLED module in the measured side's own child process.
  const capRef = `captureResource via installed scripts/bench/speed-compare.mjs (packed layout ${packJson.filename})`;
  const cap = runEsmDriver(CHILD_CAPTURE_INSTALLED_SRC, { B43_INSTALLED_SC_URL: instUrl, B43_CAP_REF: capRef }).rec;

  // Adapter behavior through the installed package: real prebuild install into a temp consumer project.
  const instPrebuildsUrl = pathToFileURL(path.join(pkgDir, 'src', 'native', 'prebuilds.js')).href;
  const instPre = await import(instPrebuildsUrl);
  const consumer = tracker.root('consumer');
  const install1 = await instPre.installNativePrebuild({ packageRoot: pkgDir, projectRoot: consumer });
  const loaderManifestPath = path.join(consumer, '.claude', 'ukit', 'native', 'manifest.json');
  const loaderManifest = JSON.parse(fs.readFileSync(loaderManifestPath, 'utf8'));
  const loaderBin = path.join(consumer, '.claude', 'ukit', 'native', 'ukit-native');
  const loaderShaMatch = loaderManifest.sha256 === crypto.createHash('sha256').update(fs.readFileSync(loaderBin)).digest('hex');
  const install2 = await instPre.installNativePrebuild({ packageRoot: pkgDir, projectRoot: consumer });

  const out = {
    tgzName: packJson.filename,
    version: installedPkg.version,
    sourceVersion: sourcePkg.version,
    bytesEqual,
    manifest: { protocol: manifest.protocol, darwinArm64ShaMatch: manifestShaMatch, manifestVersion: manifest.version ?? null },
    installedGateRun: { status: installedGateRun.status, prerequisite: installedGateRun.prerequisite ?? null },
    installedVariability: { n: installedVariability.n, median: installedVariability.median, status: installedVariability.status },
    childCapture: { peakRssBytes: cap.peakRssBytes, cpuUserMs: cap.cpuUserMs, cpuSystemMs: cap.cpuSystemMs, operationRef: cap.operationRef },
    install: { status: install1.status, key: install1.key, reason: install1.reason ?? null, loaderManifest, loaderShaMatch },
    install2: { status: install2.status },
    paths: { installedSpeedCompare: installedScPath, installedPrebuildsModule: path.join(pkgDir, 'src', 'native', 'prebuilds.js') },
    environment: environment(),
  };
  tracker.clear();
  return out;
};
export const packDrive = memoizeAsync(runPackDrive);

// --- native drive: real native-parity bench + real source-level prebuild install ---------------
const runNativeDrive = async () => {
  const tracker = tmpTracker();
  const outDir = tracker.root('native-parity');
  const outFile = path.join(outDir, 'report.json');
  const res = spawnSync(process.execPath, [path.join(ROOT, NATIVE_PARITY_ENTRY), '--runs', '3', '--out', outFile], { cwd: ROOT, encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 });
  must(res.status === 0, `native-parity.mjs failed: ${tail(res.stderr)}`);
  const report = JSON.parse(fs.readFileSync(outFile, 'utf8'));

  // Source-level adapter drive: install the host prebuild into a temp project via src/native/prebuilds.js.
  const proj = tracker.root('native-install-proj');
  const install1 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  const loaderManifest = JSON.parse(fs.readFileSync(path.join(proj, '.claude', 'ukit', 'native', 'manifest.json'), 'utf8'));
  const loaderBin = path.join(proj, '.claude', 'ukit', 'native', 'ukit-native');
  const loaderShaMatch = loaderManifest.sha256 === crypto.createHash('sha256').update(fs.readFileSync(loaderBin)).digest('hex');
  const install2 = await installNativePrebuild({ packageRoot: ROOT, projectRoot: proj });
  const out = {
    report,
    install: { status: install1.status, key: install1.key, reason: install1.reason ?? null, loaderManifest, loaderShaMatch, protocol: NATIVE_PROTOCOL },
    install2: { status: install2.status },
    hostKey: prebuildKeyFor(),
    environment: environment(),
  };
  tracker.clear();
  return out;
};
export const nativeDrive = memoizeAsync(runNativeDrive);

// --- batches drive: the REAL test-batches scheduler over real pytest fixtures ------------------
const RUNNER = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');

const shGit = (args, cwd) => {
  const r = spawnSync('git', ['-c', 'user.email=b43@lanes', '-c', 'user.name=b43-lane4', ...args], { cwd, encoding: 'utf8', timeout: 30000 });
  must(r.status === 0, `git ${args.join(' ')} failed: ${tail(r.stderr)}`);
};

const buildPytestFixture = (tracker, { fail = false } = {}) => {
  const root = tracker.root(fail ? 'pytest-fixture-fail' : 'pytest-fixture-pass');
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'b43-lane4-fixture', version: '0.0.0', private: true }, null, 2));
  fs.writeFileSync(path.join(root, 'pytest.ini'), '[pytest]\ntestpaths = tests\n');
  fs.mkdirSync(path.join(root, 'tests', 'api'), { recursive: true });
  const unitA = ['import time\n', '\n', 'def test_a1():\n', '    time.sleep(0.02)\n', '    assert 1 + 1 == 2\n', '\n', 'def test_a2():\n', '    assert "b43" in "b43-lane4"\n'].join('');
  const unitBPass = ['def test_b1():\n', '    assert list(range(3)) == [0, 1, 2]\n'].join('');
  const unitBFail = unitBPass + ['\n', 'def test_b2_fail():\n', '    assert 1 == 2\n'].join('');
  const api = ['import time\n', '\n', 'def test_api_status():\n', '    time.sleep(0.03)\n', '    assert True\n'].join('');
  fs.writeFileSync(path.join(root, 'tests', 'test_unit_a.py'), unitA);
  fs.writeFileSync(path.join(root, 'tests', 'test_unit_b.py'), fail ? unitBFail : unitBPass);
  fs.writeFileSync(path.join(root, 'tests', 'api', 'test_api.py'), api);
  shGit(['init', '-q'], root);
  shGit(['add', '-A'], root);
  shGit(['commit', '-qm', 'fixture'], root);
  return { root, unitA, api, files: ['tests/api/test_api.py', 'tests/test_unit_a.py', 'tests/test_unit_b.py'] };
};

const runRunner = (root, modeArgs, label, { wrapTime = false } = {}) => {
  const childEnv = { ...process.env, UKIT_UVE_SLOTS: '0' };
  const t0 = Date.now();
  let res;
  if (wrapTime && process.platform === 'darwin' && fs.existsSync('/usr/bin/time')) {
    res = spawnSync('/usr/bin/time', ['-l', process.execPath, RUNNER, ...modeArgs], { cwd: root, env: childEnv, encoding: 'utf8', timeout: 200000, maxBuffer: 64 * 1024 * 1024 });
  } else {
    res = spawnSync(process.execPath, [RUNNER, ...modeArgs], { cwd: root, env: childEnv, encoding: 'utf8', timeout: 200000, maxBuffer: 64 * 1024 * 1024 });
  }
  const wallMs = Date.now() - t0;
  let json = null;
  try { json = JSON.parse(String(res.stdout || '')); } catch { /* plan/text modes without --json */ }
  const cmd = wrapTime
    ? `/usr/bin/time -l ${process.execPath} ${path.relative(root, RUNNER) || RUNNER} ${modeArgs.join(' ')} (cwd fixture root)`
    : `${process.execPath} ${path.relative(root, RUNNER) || RUNNER} ${modeArgs.join(' ')} (cwd fixture root)`;
  return { label, cmd, exitCode: res.status, wallMs, json, timed: wrapTime ? parseTimeDarwin(res.stderr) : null, stderrTail: tail(res.stderr, 300), killed: Boolean(res.killed) };
};

const fixtureSha = (root, rels) => crypto.createHash('sha256').update(rels.map((r) => fs.readFileSync(path.join(root, r))).join('\n--\n')).digest('hex');

const runBatchesDrive = async () => {
  const tracker = tmpTracker();
  const fx = buildPytestFixture(tracker, { fail: false });
  const fxFail = buildPytestFixture(tracker, { fail: true });
  const runArgs = (workers) => ['run', '--framework', 'pytest', '--workers', String(workers), '--timeout-ms', '120000', '--json'];

  const r1 = runRunner(fx.root, runArgs(1), 'run-w1');
  const r2 = runRunner(fx.root, runArgs(2), 'run-w2');
  const plan1 = runRunner(fx.root, ['plan', '--framework', 'pytest', '--json'], 'plan');
  // Material INPUT variation for fixture allocation: an added app-heavy test file must change the plan.
  fs.writeFileSync(path.join(fx.root, 'tests', 'api', 'test_api_2.py'), ['def test_api_health():\n', '    assert True\n'].join(''));
  const plan2 = runRunner(fx.root, ['plan', '--framework', 'pytest', '--json'], 'plan-with-added-app-heavy-file');
  fs.rmSync(path.join(fx.root, 'tests', 'api', 'test_api_2.py'));

  const r3 = runRunner(fxFail.root, runArgs(1), 'run-fail-fixture');

  // Corrective change (a broken test added to unit_a) then restore: recheck vs invalidated proof.
  const unitAPath = path.join(fx.root, 'tests', 'test_unit_a.py');
  const original = fs.readFileSync(unitAPath, 'utf8');
  fs.writeFileSync(unitAPath, `${original}\ndef test_a3_broken():\n    assert 1 == 2\n`);
  const r4 = runRunner(fx.root, runArgs(1), 'run-after-corrective-change');
  fs.writeFileSync(unitAPath, original);
  const r5 = runRunner(fx.root, runArgs(1), 'run-restored');

  // Full-suite sides under /usr/bin/time -l (independent wall + peak RSS + CPU for the runner process).
  const t1a = runRunner(fx.root, runArgs(1), 'timed-w1-a', { wrapTime: true });
  const t1b = runRunner(fx.root, runArgs(1), 'timed-w1-b', { wrapTime: true });
  const t2a = runRunner(fx.root, runArgs(2), 'timed-w2-a', { wrapTime: true });
  const t2b = runRunner(fx.root, runArgs(2), 'timed-w2-b', { wrapTime: true });

  const out = {
    fixture: { root: fx.root, files: fx.files, unitA: fx.unitA, passSha: fixtureSha(fx.root, fx.files), failSha: fixtureSha(fxFail.root, fx.files) },
    r1, r2, plan1, plan2, r3, r4, r5,
    timed: { w1: [t1a, t1b], w2: [t2a, t2b] },
    commands: { runner: RUNNER, runs: [r1, r2, r3, r4, r5].map((r) => ({ label: r.label, cmd: r.cmd, exitCode: r.exitCode })) },
    environment: environment(),
  };
  tracker.clear();
  return out;
};
export const batchesDrive = memoizeAsync(runBatchesDrive);

// --- A24 drive: the real worker-comparison bench over the real scheduler -----------------------
const runA24Drive = async () => {
  must(fs.existsSync(path.join(ROOT, 'node_modules', 'vitest')), 'repo node_modules/vitest missing — scripts/bench/v5-a24-workers.mjs drives vitest through the real scheduler');
  const tracker = tmpTracker();
  const outDir = tracker.root('a24');
  const outFile = path.join(outDir, 'a24.json');
  const res = spawnSync(process.execPath, [path.join(ROOT, A24_ENTRY), '--repeats', '1', '--out', outFile], { cwd: ROOT, encoding: 'utf8', timeout: 280000, maxBuffer: 64 * 1024 * 1024 });
  must(res.status === 0, `v5-a24-workers.mjs failed: ${tail(res.stderr)}`);
  const report = JSON.parse(fs.readFileSync(outFile, 'utf8'));
  tracker.clear();
  return { report, environment: environment() };
};
export const a24Drive = memoizeAsync(runA24Drive);
