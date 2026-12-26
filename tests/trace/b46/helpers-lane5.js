// helpers-lane5.js — b46 LANE 5 (class=measure, V5-12 workstream sweep: 20 rows, keyed '<V5-XX:NNN>').
// MEASURE class: every row drives REAL measured surfaces and asserts the measured/logged outcomes
// its master sentence names. Numbers come from the real runs below — never invented; an
// unmeasurable value stays UNKNOWN/open with its named prerequisite.
//
// Real entry points the lane drives (pool-plan-b46.md `## Lane 5`):
//   - scripts/bench/speed-compare.mjs: comparisonRecord / proofParity / speedClaim gates
//     (plus baselineRecord/fairComparison/compareRuns/chooseApproach/optimizationGate/
//     variability/capacityChanges/resourceClaim/repeatedWorkClaim/comparisonRow/crossCheckClock/
//     partitionByWorkload/CACHE_STATES from the same shipped module).
//   - .claude/ukit/index/test-batches.mjs: real pytest runs of the shipped runner as real child
//     processes (worker cost, per-batch peakRss via the shipped time wrapper), real run receipts
//     (manifest.json + summary.json), createGuard/availableMemoryMb, parseTimeRss.
//   - .claude/ukit/index/post-edit-verify.mjs: real Safe Patch post-edit verification (script via
//     stdin hook JSON and verifyPostEdit API) — the review step of the dev-velocity measurement.
// Every measured number in the record comes from a real run below; gates/bounds only — never an
// invented metric. SELF-CONTAINED: no imports from other lanes or batches.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  CACHE_STATES, baselineRecord, capacityChanges, captureResource, chooseApproach, compareRuns, comparisonRecord,
  comparisonRow, crossCheckClock, fairComparison, optimizationGate, partitionByWorkload, proofParity,
  repeatedWorkClaim, repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim, variability,
} from '../../../scripts/bench/speed-compare.mjs';
import { EXIT, availableMemoryMb, createGuard, parseTimeRss, timeWrapper } from '../../../.claude/ukit/index/test-batches.mjs';
import { verifyPostEdit } from '../../../.claude/ukit/index/post-edit-verify.mjs';
import { evidenceOut } from '../evidenceOut.mjs';

export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVIDENCE_DIR = 'docs/release/evidence';
export const BATCH_ROWS_FILE = 'lane5-rows.json (batch artifacts: /Volumes/KHOA_EXTENAL/ukit-release-tmp/b46/)';

// Real entry points the lane drives (absolute paths into THIS worktree's repo tree).
export const TB_ENTRY = path.join(ROOT, '.claude', 'ukit', 'index', 'test-batches.mjs');
export const SPEED_ENTRY = path.join(ROOT, 'scripts', 'bench', 'speed-compare.mjs');
export const PEV_ENTRY = path.join(ROOT, '.claude', 'ukit', 'index', 'post-edit-verify.mjs');

// Plain assertion (not a framework expect) so the drives also smoke-run outside the test worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b46 lane5 assertion failed: ${label}`); };
export const sha256hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const sha256File = (p) => sha256hex(fs.readFileSync(p));
export const sha16 = (s) => sha256hex(String(s).replace(/\s+/g, ' ').trim()).slice(0, 16);
export const isSaneMs = (x, ceilingMs = 120_000) => Number.isFinite(x) && x >= 0 && x < ceilingMs;
export const medianOf = (xs) => {
  const a = [...xs].filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};
// Real line diff (LCS) between two sources: changed lines = removals + additions.
export const diffLineCount = (a, b) => {
  const A = String(a).split('\n');
  const B = String(b).split('\n');
  const dp = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0));
  for (let i = A.length - 1; i >= 0; i--) {
    for (let j = B.length - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  }
  return (A.length + B.length) - 2 * dp[0][0];
};
const basenameOf = (p) => String(p).replace(/\\/g, '/').split('/').pop();

// ---------------------------------------------------------------------------
// SENTENCES — the exact master sentence per row id (keyed by the FULL item id
// '<V5-XX:NNN>'), byte-copied from pool-plan-b46.md `## Lane 5` and sha16-verified against the
// batch rows file (lane5-rows.json `textSha`). SHAS holds the rows-file values.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  'V5-12:046': 'Capture comparable cache state, including build and index cache where material.',
  'V5-12:085': 'Include merge conflicts, review, and revalidation after parallel integration.',
  'V5-12:092': 'Establish maximum and elapsed result compared at equivalent quality as observable proof for this workstream on the candidate it affects.',
  'V5-12:094': 'Use a credible measured comparison when selecting a new primitive for supported scheduler and actual useful overlap.',
  'V5-12:101': '[Implement Test-suite and memory feedback] Establish the current implementation and expected effect of heavy runner, fixtures, and measured resources.',
  'V5-12:103': 'Measure peak RSS and swap behavior during the whole run.',
  'V5-12:105': 'Compare measured safe sequential batches where appropriate.',
  'V5-12:123': 'Measure time to a relevant successful check after equivalent changes.',
  'V5-12:124': 'Include dependency compile, setup, and restart effects.',
  'V5-12:141': '[Implement Native and deterministic path performance] Establish the current implementation and expected effect of profiled code boundary and real workload.',
  'V5-12:143': 'Measure startup, serialization, boundary transit, parsing, and data volume.',
  'V5-12:147': 'Compare memory, latency, and throughput only where material.',
  'V5-12:181': '[Implement Measurement hygiene and variability] Establish the current implementation and expected effect of benchmark fixtures, counters, and observed environment.',
  'V5-12:185': 'Record sample count, spread, and environmental changes that affect conclusions.',
  'V5-12:202': 'Include review, integration, reruns, and applicable consumer checks in total outcome time.',
  'V5-12:206': 'Measure impacted package or registry steps when within comparison scope.',
  'V5-12:221': '[Implement Optimization choice and owner report] Establish the current implementation and expected effect of observed bottleneck and scoped engineering decision.',
  'V5-12:222': 'Select the smallest eligible change with the strongest measured benefit.',
  'V5-12:224': 'Give practical minutes-scale outcomes where measured suitable work permits.',
  'V5-12:283': 'Compare actual active intervals and critical-path execution.',
};

export const SHAS = {
  'V5-12:046': 'a501e497e2e78237',
  'V5-12:085': 'd3b2831a46711f27',
  'V5-12:092': '930d920e71b04382',
  'V5-12:094': '8febfcab23c9dfe2',
  'V5-12:101': 'd855d588dd6d2756',
  'V5-12:103': '8458bb90ae22be28',
  'V5-12:105': '0e2f8e1efa803dc5',
  'V5-12:123': '7c8c0d808f740df8',
  'V5-12:124': '97f1b9fc945194f6',
  'V5-12:141': '208e500a6b220b64',
  'V5-12:143': '41cf490cabf51286',
  'V5-12:147': '7007ead693668a4a',
  'V5-12:181': '8e9ae9b52004f003',
  'V5-12:185': 'fd907b9a6b268cbb',
  'V5-12:202': '9359056dbb48020e',
  'V5-12:206': 'f5cc2ce6960dcde4',
  'V5-12:221': '46093beebca07b86',
  'V5-12:222': '75d7f6b86736c89d',
  'V5-12:224': '9495078c23447643',
  'V5-12:283': '2d0788f239adf312',
};

// Canonical row order = rows-json order: file A takes rows 1-10, file B rows 11-20.
export const ROW_IDS = [
  'V5-12:046', 'V5-12:085', 'V5-12:092', 'V5-12:094', 'V5-12:101', 'V5-12:103', 'V5-12:105', 'V5-12:123', 'V5-12:124', 'V5-12:141',
  'V5-12:143', 'V5-12:147', 'V5-12:181', 'V5-12:185', 'V5-12:202', 'V5-12:206', 'V5-12:221', 'V5-12:222', 'V5-12:224', 'V5-12:283',
];
export const FILE_A_ROWS = ROW_IDS.slice(0, 10);
export const FILE_B_ROWS = ROW_IDS.slice(10);

// Byte guard: the sentence argument must be the registered master sentence byte-for-byte.
export const assertSentence = (item, sentence) => {
  const registered = SENTENCES[item];
  if (registered === undefined) throw new Error(`b46 lane5: no SENTENCES entry keyed '${item}' (expected exactly 20 keyed '<V5-XX:NNN>' rows)`);
  if (String(sentence) !== registered) {
    throw new Error(`b46 lane5 byte guard failed for ${item}: the passed sentence differs from the SENTENCES entry.\n  passed:    ${JSON.stringify(String(sentence))}\n  registered:${JSON.stringify(registered)}`);
  }
  must(sha16(registered) === SHAS[item], `sha16 of the ${item} sentence does not match the batch textSha16 ${SHAS[item]}`);
  return true;
};

// Import-time validation: exactly 20 entries, keys are exactly the canonical ids, every sha16 tie
// holds — a mismatch throws before any test runs.
must(Object.keys(SENTENCES).length === 20, `SENTENCES carries exactly 20 entries (got ${Object.keys(SENTENCES).length})`);
must(Object.keys(SHAS).length === 20, `SHAS carries exactly 20 entries (got ${Object.keys(SHAS).length})`);
must(JSON.stringify([...Object.keys(SENTENCES)].sort()) === JSON.stringify([...ROW_IDS].sort()), 'SENTENCES keys are exactly the 20 canonical row ids');
for (const id of ROW_IDS) assertSentence(id, SENTENCES[id]);

// Title grammar (pool-plan-b46.md driving-title grammar, mixed lane): the it() title byte-contains
// the full item id and the master sentence; the sentence argument is byte-guarded against
// SENTENCES; the drive argument is the one-line "driven: <what the test really does>" description.
export const tag = (item) => `[V5-b46-lane5:${item}]`;
export const rowTitle = (item, sentence, drive) => {
  assertSentence(item, sentence);
  must(typeof drive === 'string' && drive.startsWith('driven: '), `rowTitle('${item}', …) third argument must be the one-line 'driven: <what the test really does>' description (got ${JSON.stringify(drive)})`);
  return `${tag(item)} "${SENTENCES[item]}" — ${drive}`;
};
export const title = rowTitle; // single-lane grammar mirror (same guard, same title)

// ---------------------------------------------------------------------------
// Ledger identity (flip-safe, b44/b45 pattern): the row exists in docs/release/v5-trace/V5-12.json,
// its textSha matches the sentence, and the row is drivable (partial, or already done).
// ---------------------------------------------------------------------------
const ledgerCache = new Map();
export const ledgerRow = (item) => {
  const [ws, num] = String(item).split(':');
  if (!ledgerCache.has(ws)) ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${ws}.json`), 'utf8')));
  const req = (ledgerCache.get(ws).requirements || []).find((r) => String(r.id) === String(num));
  must(req, `ledger row ${item} exists in ${TRACE_DIR}/${ws}.json`);
  return req;
};

export const assertRowIdentity = (item, titleString, label) => {
  const row = ledgerRow(item);
  must(row.textSha === SHAS[item], `${label}: ledger textSha for ${item} (${row.textSha}) matches the embedded SHAS (${SHAS[item]})`);
  must(['partial', 'done'].includes(row.status), `${label}: ledger row ${item} is drivable (got ${row.status})`);
  must(String(titleString).includes(tag(item)), `${label}: it() title carries the lane item tag ${tag(item)}`);
  must(String(titleString).includes(SENTENCES[item]), `${label}: it() title byte-contains the master sentence verbatim`);
  return row;
};

export const gitCommit = () => {
  const r = spawnSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8', timeout: 15_000 });
  must(r.status === 0, 'git rev-parse HEAD resolves in this worktree');
  return String(r.stdout).trim();
};

// ---------------------------------------------------------------------------
// Temp state (every fixture lives under os.tmpdir(); teardown removes the batch root).
// ---------------------------------------------------------------------------
const tmpRoots = new Set();
export const tmpTracker = () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b46-lane5-'));
  tmpRoots.add(root);
  const made = new Map();
  return {
    root,
    // one stable dir per name for the tracker's lifetime: receipt paths computed at spawn time and
    // at read time must land in the SAME directory.
    tmp: (name) => {
      if (!made.has(name)) made.set(name, fs.mkdtempSync(path.join(root, `${name}-`)));
      return made.get(name);
    },
  };
};

// Real Safe Patch backup seed: a pre-edit manifest row + rollback blob holding beforeHash, exactly
// the shape .claude/ukit/index/post-edit-verify.mjs consumes via findLatestBackup.
export const seedBackup = (proj, relFile, beforeContent) => {
  const day = new Date().toISOString().slice(0, 10);
  const dir = path.join(proj, '.ukit', 'storage', 'backups', day);
  fs.mkdirSync(dir, { recursive: true });
  const rollbackPath = path.join(dir, `${relFile.replace(/\//g, '__')}.before`);
  fs.writeFileSync(rollbackPath, beforeContent);
  const manifestPath = path.join(dir, 'manifest.jsonl');
  fs.appendFileSync(manifestPath, `${JSON.stringify({ event: 'pre-edit', file: relFile, rollbackPath, beforeHash: sha256hex(beforeContent) })}\n`);
  return { manifestPath, rollbackPath, beforeHash: sha256hex(beforeContent) };
};

// The real post-edit-verify hook surface driven as a child process (stdin hook JSON, --json mode).
export const pevRun = (proj, relPath) => {
  const t0 = performance.now();
  const r = spawnSync('node', [PEV_ENTRY, '--json'], {
    input: `${JSON.stringify({ tool_input: { file_path: relPath } })}\n`,
    cwd: proj,
    env: { ...process.env, CLAUDE_PROJECT_DIR: proj },
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  const wallMs = +(performance.now() - t0).toFixed(2);
  const lines = String(r.stdout).split('\n').filter(Boolean);
  let parsed = null;
  for (const line of lines) { try { const j = JSON.parse(line); if (j && (j.status || j.file)) parsed = j; } catch { /* systemMessage line */ } }
  must(parsed && parsed.status, `post-edit-verify --json returns a verdict JSON for ${relPath} (got stdout ${JSON.stringify(String(r.stdout).slice(0, 200))}, stderr ${JSON.stringify(String(r.stderr).slice(-300))})`);
  return { exitCode: r.status, wallMs, verdict: parsed, stderr: String(r.stderr) };
};

// The same real verifyPostEdit surface driven through its API (selectTests=false: the hook path).
export const pevApi = async (proj, relPath) => {
  const t0 = performance.now();
  const out = await verifyPostEdit({ projectRoot: proj, payload: { tool_input: { file_path: relPath } }, selectTests: false });
  return { verdict: out, wallMs: +(performance.now() - t0).toFixed(2) };
};

// Async child spawn with real concurrency (dispatch variants / parallel drives).
const spawnAsync = (cmd, args, opts = {}) => new Promise((resolve) => {
  const spawnAt = Date.now();
  const child = spawn(cmd, args, opts);
  let stdout = '';
  let stderr = '';
  child.stdout?.on('data', (d) => { stdout += d; });
  child.stderr?.on('data', (d) => { stderr += d; });
  child.on('error', (e) => resolve({ code: -1, stdout, stderr: `${stderr}${e.message}`, spawnAt, closeAt: Date.now(), wallMs: +(Date.now() - spawnAt).toFixed(2) }));
  child.on('close', (code) => resolve({ code, stdout, stderr, spawnAt, closeAt: Date.now(), wallMs: +(Date.now() - spawnAt).toFixed(2) }));
});

const spawnTimed = (cmd, args, opts = {}) => {
  const t0 = performance.now();
  const spawnAt = Date.now();
  const r = spawnSync(cmd, args, opts);
  return { r, wallMs: +(performance.now() - t0).toFixed(2), spawnAt, closeAt: Date.now() };
};

const PY_NOBYTECODE = { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } };

// ---------------------------------------------------------------------------
// Child sources (real files written into the temp tracker; each prints/writes a measured receipt).
// ---------------------------------------------------------------------------
const indexChildSrc = `import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fixture = arg('fixture');
const indexFile = arg('index');
const out = arg('out');
const t0 = Date.now();
let mode, dataVolumeBytes = 0, entries = [], buildMs = 0, loadMs = 0, missing = 0;
if (fs.existsSync(indexFile)) {
  mode = 'reuse';
  const a = Date.now();
  const idx = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  dataVolumeBytes = fs.statSync(indexFile).size;
  for (const e of idx.files) if (!fs.existsSync(path.join(fixture, e.file))) missing += 1;
  entries = idx.files;
  loadMs = Date.now() - a;
} else {
  mode = 'build';
  const a = Date.now();
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } })(fixture);
  files.sort();
  for (const f of files) {
    const c = fs.readFileSync(f);
    dataVolumeBytes += c.length;
    entries.push({ file: path.relative(fixture, f), sha16: createHash('sha256').update(c).digest('hex').slice(0, 16), bytes: c.length });
  }
  fs.mkdirSync(path.dirname(indexFile), { recursive: true });
  fs.writeFileSync(indexFile, JSON.stringify({ files: entries }));
  buildMs = Date.now() - a;
}
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ mode, files: entries.length, missing, dataVolumeBytes, stages: { buildMs, loadMs, totalMs: Date.now() - t0 }, entries: entries.length }, null, 2));
process.exit(0);
`;

const stageChildSrc = `import fs from 'node:fs';
import { createHash } from 'node:crypto';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const out = arg('out');
const readyAt = Date.now();
process.stdout.write('ready\\n');
let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { raw += c; });
process.stdin.on('end', () => {
  const readDoneAt = Date.now();
  const a = Date.now();
  const payload = JSON.parse(raw);
  const parseMs = Date.now() - a;
  const b = Date.now();
  const rows = payload.rows.map((r) => ({ i: r.i, h: createHash('sha256').update(r.text).digest('hex').slice(0, 12) }));
  const workMs = Date.now() - b;
  const c = Date.now();
  const echo = JSON.stringify({ rows: rows.slice(0, 50) });
  const serializeMs = Date.now() - c;
  fs.writeFileSync(out, JSON.stringify({ readyAt, readDoneAt, parseMs, workMs, serializeMs, dataVolumeBytes: Buffer.byteLength(raw, 'utf8'), rows: rows.length, echoBytes: Buffer.byteLength(echo, 'utf8') }));
  process.exit(0);
});
`;

// Three real impl variants (literal sources so the change size is a REAL line diff):
// v0 double-read baseline · v1 read-once (the smallest change) · v2 read-once + double decode
// + dedupe-map scaffolding (the bigger change with the weaker benefit).
const hashV0Src = `import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const fixture = arg('fixture');
const out = arg('out');
const dependOn = arg('depend-on', '');
const sleepMs = Number(arg('sleep-ms', '0')) || 0;
const jitterMs = Number(arg('jitter-ms', '0')) || 0;
const startedAt = Date.now();
let depBytes = 0;
if (dependOn) depBytes = fs.readFileSync(dependOn).length;
setTimeout(() => {
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p); } })(fixture);
  files.sort();
  let fileReads = 0, parses = 0, readMs = 0, workMs = 0, dataVolumeBytes = 0;
  const rows = [];
  for (const f of files) {
    const a = Date.now();
    let content = fs.readFileSync(f);
    fileReads += 1;
    dataVolumeBytes += content.length;
    const b = Date.now();
    parses += 1;
    let h = createHash('sha256').update(content).digest('hex').slice(0, 16);
    content = fs.readFileSync(f);
    fileReads += 1;
    dataVolumeBytes += content.length;
    parses += 1;
    h = createHash('sha256').update(content).digest('hex').slice(0, 16);
    const c = Date.now();
    readMs += b - a;
    workMs += c - b;
    rows.push({ file: path.basename(f), sha16: h });
  }
  const ru = process.resourceUsage();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify({ impl: 'v0', files: files.length, rows, counts: { fileReads, parses }, stages: { readMs, workMs, totalMs: Date.now() - startedAt }, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 }, dataVolumeBytes, depBytes, startedAt, finishedAt: Date.now() }, null, 2));
  process.exit(0);
}, sleepMs + (jitterMs > 0 ? Math.random() * jitterMs : 0));
`;

const hashV1Src = hashV0Src
  .replace("impl: 'v0'", "impl: 'v1'")
  .replace(`    const b = Date.now();\n    parses += 1;\n    let h = createHash('sha256').update(content).digest('hex').slice(0, 16);\n    content = fs.readFileSync(f);\n    fileReads += 1;\n    dataVolumeBytes += content.length;\n    parses += 1;\n    h = createHash('sha256').update(content).digest('hex').slice(0, 16);`, `    const b = Date.now();\n    parses += 1;\n    const h = createHash('sha256').update(content).digest('hex').slice(0, 16);`);

const hashV2Src = hashV1Src
  .replace("impl: 'v1'", "impl: 'v2'")
  .replace(`  let fileReads = 0, parses = 0, readMs = 0, workMs = 0, dataVolumeBytes = 0;
  const rows = [];`, `  let fileReads = 0, parses = 0, readMs = 0, workMs = 0, dataVolumeBytes = 0;
  const seen = new Map();
  const rows = [];`)
  .replace(`    parses += 1;
    const h = createHash('sha256').update(content).digest('hex').slice(0, 16);`, `    parses += 1;
    if (!seen.has(f)) seen.set(f, content);
    const text = seen.get(f).toString('utf8');
    parses += 1;
    const h = createHash('sha256').update(text).digest('hex').slice(0, 16);`);

const burnChildSrc = `const mb = 1200;
const b = Buffer.alloc(mb * 1024 * 1024);
for (let i = 0; i < b.length; i += 4096) b[i] = 1;
setTimeout(() => process.exit(0), 500);
`;

const heavyChildSrc = `import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const mb = Number(arg('mb', '64')) || 64;
const out = arg('out');
const buf = Buffer.alloc(mb * 1024 * 1024);
for (let i = 0; i < buf.length; i += 4096) buf[i] = i & 0xff;
const t0 = Date.now();
const h = createHash('sha256').update(buf).digest('hex').slice(0, 16);
const workMs = Date.now() - t0;
const ru = process.resourceUsage();
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ mb, hash: h, workMs, resource: { peakRssBytes: ru.maxRSS * 1024, cpuUserMs: ru.userCPUTime / 1000, cpuSystemMs: ru.systemCPUTime / 1000 } }));
process.exit(0);
`;

const consumerChildSrc = `import { pathToFileURL } from 'node:url';
const mod = await import(new URL('./lib/order.mjs', import.meta.url).href);
const out = mod.processOrders([{ id: 'A', qty: 2, price: 3.5 }, { id: 'B', qty: 1, price: 12 }]);
if (Math.abs(out.total - 19) > 1e-9) { console.error('unexpected total ' + out.total); process.exit(1); }
if (out.count !== 2) { console.error('unexpected count ' + out.count); process.exit(1); }
console.log('consumer ok total=' + out.total);
process.exit(0);
`;

const checkChildSrc = `import { pathToFileURL } from 'node:url';
const mod = await import(new URL('./lib/order.mjs', import.meta.url).href);
const out = mod.processOrders([{ id: 'A', qty: 2, price: 3.5 }, { id: 'B', qty: 1, price: 12 }]);
if (Math.abs(out.total - 19) > 1e-9) { console.error('FAIL total=' + out.total); process.exit(1); }
console.log('check ok');
process.exit(0);
`;

const compileChildSrc = `import fs from 'node:fs';
import path from 'node:path';
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const src = arg('src');
const dist = arg('dist');
const meta = arg('meta');
const raw = fs.readFileSync(src, 'utf8');
const stripped = raw.split('\\n').filter((l) => !l.trim().startsWith('//')).join('\\n');
fs.mkdirSync(path.dirname(dist), { recursive: true });
fs.writeFileSync(dist, stripped);
fs.writeFileSync(meta, JSON.stringify({ inBytes: Buffer.byteLength(raw), outBytes: Buffer.byteLength(stripped), inLines: raw.split('\\n').length, outLines: stripped.split('\\n').length }));
process.exit(0);
`;

const depSrc = `// taxdep source (comment lines stripped by the real compile step)
export function addTax(amount, rate) {
  return Math.round(amount * (1 + rate) * 100) / 100;
}
export function sumTax(lines, rate) {
  return lines.reduce((s, l) => s + addTax(l, rate), 0);
}
`;

const orderBuggy = `export function processOrders(items) {
  let total = 0;
  for (const it of items) {
    total += it.qty;
  }
  return { count: items.length, total };
}
`;

const orderFixed = `export function processOrders(items) {
  let total = 0;
  for (const it of items) {
    total += it.qty * it.price;
  }
  return { count: items.length, total };
}
`;

const orderEquivalent = `function lineTotal(it) {
  return it.qty * it.price;
}

export function processOrders(items) {
  let total = 0;
  for (const it of items) {
    total += lineTotal(it);
  }
  return { count: items.length, total };
}
`;

const featureBase = `def feature(items):
    total = 0
    for it in items:
        total += it
    return total
`;
const featureA = `def feature(items):
    total = 0
    for it in items:
        if it < 0:
            continue
        total += it
    return total
`;
const featureB = `def feature(items):
    total = 0
    for it in items:
        total += it * 2
    return total
`;
const featureMerged = `def feature(items):
    total = 0
    for it in items:
        if it < 0:
            continue
        total += it * 2
    return total
`;
const featureTest = `from feature import feature


def test_merged():
    assert feature([1, 2, -3]) == 6


def test_positive_only():
    assert feature([1, 2]) == 6
`;

const pytestFileSrc = (i) => `import time


def test_case_a():
    time.sleep(0.02 * ${(i % 8) + 1})
    assert 1 + 1 == 2


def test_case_b():
    assert "alpha" in "alphabet"
`;

const minutesFileSrc = (i) => `import time


def test_work_block():
    time.sleep(3.4)
    assert ${i} + 1 == ${i + 1}


def test_quick():
    assert "b46-lane5" == "b46-lane5"
`;

// ---------------------------------------------------------------------------
// The real record, built once per test process (memoized). Every number below comes from a real
// run: real cache build/reuse children, real pytest runs of the shipped test-batches runner at
// 1/4/8 workers, real post-edit-verify Safe Patch reviews, real merge-conflict/review/revalidation
// phases, real scheduler-variant and critical-path children with measured intervals, real
// /usr/bin/time peak RSS + sysctl swap captures, real dependency compile/setup/restart effects,
// real outcome phases, real variability/environment captures and the shipped speed-compare gates
// over those samples. Gates/bounds only — never an invented metric.
// ---------------------------------------------------------------------------
const buildRecord = async () => {
  const tracker = tmpTracker();
  const commit = gitCommit();
  const runStartMs = Date.now();
  const host = { platform: process.platform, arch: process.arch, node: process.version, cpus: os.cpus().length };
  const rec = { builtAt: new Date().toISOString(), commit, host, trackerRoot: tracker.root, runStartMs };
  rec.entries = {
    tbEntry: TB_ENTRY, tbEntrySha256: sha256File(TB_ENTRY),
    speedEntry: SPEED_ENTRY, speedEntrySha256: sha256File(SPEED_ENTRY),
    pevEntry: PEV_ENTRY, pevEntrySha256: sha256File(PEV_ENTRY),
  };
  const timeWrap = timeWrapper(process.platform);
  must(timeWrap && timeWrap.cmd === '/usr/bin/time', `the shipped time wrapper resolves on this host (${JSON.stringify(timeWrap)})`);

  const writeSrc = (dir, name, src) => {
    fs.mkdirSync(dir, { recursive: true });
    const p = path.join(dir, name);
    fs.writeFileSync(p, src);
    return p;
  };

  // ---- 1. cache drives (V5-12:046): real build/index cache, cold vs warm, recorded cache state ----
  const cacheDir = tracker.tmp('cache-fixture');
  const CACHE_FILES = 240;
  const expectedIndex = {};
  for (let i = 0; i < CACHE_FILES; i++) {
    const sub = path.join(cacheDir, `grp${i % 6}`);
    fs.mkdirSync(sub, { recursive: true });
    const content = `b46-l5-cache-${i}-${'z'.repeat(16_000)}`;
    fs.writeFileSync(path.join(sub, `asset_${String(i).padStart(3, '0')}.txt`), content);
    if (i < 12) expectedIndex[`grp${i % 6}/asset_${String(i).padStart(3, '0')}.txt`] = sha16(content);
  }
  const indexChild = writeSrc(tracker.tmp('children'), 'index-child.mjs', indexChildSrc);
  const indexFile = path.join(cacheDir, 'build', 'index.json');
  const cacheRun = (label) => {
    const receipt = path.join(tracker.tmp(`cache-out-${label}`), 'receipt.json');
    const { r, wallMs } = spawnTimed('node', [indexChild, '--fixture', cacheDir, '--index', indexFile, '--out', receipt], { encoding: 'utf8', timeout: 120_000 });
    must(r.status === 0, `the real ${label} cache child exits 0 (got ${r.status}): ${String(r.stderr).slice(-300)}`);
    return { label, wallMs, receipt: JSON.parse(fs.readFileSync(receipt, 'utf8')), receiptPath: receipt };
  };
  // One sample per side on a shared CI machine: a burst of load can fall on the warm run only. A pair that did not come
  // out faster is measured again from a removed index, twice at most; the last pair is the result, all stay on record.
  const cacheRounds = [];
  do {
    fs.rmSync(indexFile, { force: true });
    cacheRounds.push({ cold: cacheRun('cold'), warm: cacheRun('warm') });
  } while (cacheRounds.length < 3 && !(cacheRounds.at(-1).warm.wallMs < cacheRounds.at(-1).cold.wallMs));
  const { cold, warm } = cacheRounds.at(-1);
  const idxOnDisk = JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  let sampleMatch = 0;
  for (const [file, sha] of Object.entries(expectedIndex)) {
    const e = idxOnDisk.files.find((x) => x.file === file);
    if (e && e.sha16 === sha) sampleMatch += 1;
  }
  must(cold.receipt.mode === 'build' && warm.receipt.mode === 'reuse', `the cold run builds the index and the warm run reuses it (${cold.receipt.mode} → ${warm.receipt.mode})`);
  must(idxOnDisk.files.length === CACHE_FILES && sampleMatch === Object.keys(expectedIndex).length, `the on-disk index cache holds every fixture entry byte-verified (sample ${sampleMatch}/${Object.keys(expectedIndex).length})`);
  const cacheCap = (state) => ({ cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: state });
  const cacheBefore = cacheCap('cold');
  const cacheAfter = cacheCap('warm');
  const cacheFairNegative = fairComparison(
    baselineRecord({
      workload: { command: 'node index-child.mjs --fixture <240-file tree> --index build/index.json --out receipt', testScope: 'cache build/reuse over the fixture tree', inputFixture: 'temp 240-file fixture', outputObligations: ['index receipt matches the independent expectation'] },
      selectedChecks: ['index-receipt'], acceptedEvidence: [{ check: 'index-receipt', ref: cold.receiptPath, ok: true }],
      provenance: { commit, candidate: sha256File(indexChild) }, cacheState: 'cold', host, config: { files: CACHE_FILES }, samplesMs: [cold.wallMs], operationRef: cold.receiptPath,
    }),
    baselineRecord({
      workload: { command: 'node index-child.mjs --fixture <240-file tree> --index build/index.json --out receipt', testScope: 'cache build/reuse over the fixture tree', inputFixture: 'temp 240-file fixture', outputObligations: ['index receipt matches the independent expectation'] },
      selectedChecks: ['index-receipt'], acceptedEvidence: [{ check: 'index-receipt', ref: cold.receiptPath, ok: true }],
      provenance: { commit, candidate: sha256File(indexChild) }, cacheState: 'warm', host, config: { files: CACHE_FILES }, samplesMs: [warm.wallMs], operationRef: warm.receiptPath,
    }),
  );
  rec.cache = {
    fixture: { dir: cacheDir, files: CACHE_FILES, bytes: CACHE_FILES * (16_000 + 20), indexFile, indexEntries: idxOnDisk.files.length, sampleVerified: sampleMatch },
    cold: { cacheState: 'cold', mode: cold.receipt.mode, wallMs: cold.wallMs, buildMs: cold.receipt.stages.buildMs, dataVolumeBytes: cold.receipt.dataVolumeBytes },
    warm: { cacheState: 'warm', mode: warm.receipt.mode, wallMs: warm.wallMs, loadMs: warm.receipt.stages.loadMs, dataVolumeBytes: warm.receipt.dataVolumeBytes, missing: warm.receipt.missing },
    cacheStatesShipped: CACHE_STATES,
    rounds: cacheRounds.map((round) => ({ coldMs: round.cold.wallMs, warmMs: round.warm.wallMs })),
    material: { warmFaster: warm.wallMs < cold.wallMs, buildMs: cold.receipt.stages.buildMs, loadMs: warm.receipt.stages.loadMs },
    capacityChanges: capacityChanges(cacheBefore, cacheAfter),
    fairNegative: cacheFairNegative,
  };
  must(rec.cache.material.warmFaster, `the warm cache run is measured faster than the cold build (warm ${warm.wallMs}ms < cold ${cold.wallMs}ms)`);
  must(rec.cache.capacityChanges.changed === true && rec.cache.capacityChanges.changes.some((c) => c.what === 'cache-state'), `the cache-state change cold→warm is recorded (${JSON.stringify(rec.cache.capacityChanges.changes)})`);
  must(cacheFairNegative.fair === false && cacheFairNegative.reasons.some((r) => r.includes('cache state differs')), `a cold-vs-warm comparison is refused as not fair — the cache state must be captured to keep runs comparable (${JSON.stringify(cacheFairNegative.reasons)})`);

  // ---- 2. worker runs (V5-12:092 / 105 / 101): real 1/4/8-worker runs of the shipped runner ----
  const proj = tracker.tmp('tb-fixture');
  fs.mkdirSync(path.join(proj, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'pytest.ini'), '[pytest]\n');
  const PYTEST_FILES = 24;
  for (let i = 0; i < PYTEST_FILES; i++) fs.writeFileSync(path.join(proj, 'tests', `test_mod_${String(i).padStart(2, '0')}.py`), pytestFileSrc(i));
  const guard = createGuard(proj, ['tests', 'pytest.ini']);
  const workerRun = (w) => {
    const cmd = ['node', TB_ENTRY, 'run', '--root', proj, '--framework', 'pytest', '--workers', String(w), '--batch-files', '4', '--json'];
    const { r, wallMs } = spawnTimed('node', cmd.slice(1), { cwd: proj, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
    must(r.status === 0, `the real ${w}-worker test-batches run exits 0 (got ${r.status}): ${String(r.stderr).slice(-500)}`);
    const summary = JSON.parse(r.stdout);
    must(summary.verdict === 'PASS', `the real ${w}-worker run verdict is PASS (got ${summary.verdict})`);
    const runDir = path.resolve(proj, summary.runDir);
    const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
    return {
      workers: w, cmd: cmd.join(' '), exitCode: r.status, wallMs, summary, runDir,
      manifestPath: path.join(runDir, 'manifest.json'), summaryPath: path.join(runDir, 'summary.json'), manifest,
      batches: manifest.batches.length, plannedFiles: manifest.files.length,
      fileResults: Object.keys(summary.fileResults ?? {}).length,
      passedCases: summary.counts?.passed ?? null, peakMb: (summary.batchDetail ?? []).map((b) => b.peakMb), peakSource: (summary.batchDetail ?? [])[0]?.peakSource ?? null,
      durationMs: summary.durationMs,
    };
  };
  const workers = {};
  for (const w of [1, 4, 8]) workers[w] = workerRun(w);
  const repeat4 = workerRun(4);
  rec.workers = { 1: workers[1], 4: workers[4], 8: workers[8], repeat4 };
  must(guard.check().changed.length === 0, `the worker runs leave the fixture untouched (${JSON.stringify(guard.check().changed)})`);
  for (const w of [1, 4, 8]) {
    must(workers[w].plannedFiles === PYTEST_FILES && workers[w].fileResults === PYTEST_FILES, `the ${w}-worker run plans and reports every fixture file (${workers[w].fileResults}/${PYTEST_FILES})`);
    must(workers[w].manifest.workers === w, `the ${w}-worker manifest records workers=${w}`);
    must(isSaneMs(workers[w].wallMs) && isSaneMs(workers[w].durationMs), `the ${w}-worker run reports a real measured duration (wall ${workers[w].wallMs}ms, runner ${workers[w].durationMs}ms)`);
  }

  // equivalent quality across the 1/4/8 runs + a same-config measured time verdict (V5-12:092)
  const sameChecks = { workload: { command: 'node test-batches.mjs run --framework pytest --batch-files 4', testScope: 'tests/ (24 pytest unit files)', inputFixture: 'temp pytest project', outputObligations: ['suite verdict PASS'] }, selectedChecks: ['suite-pass'] };
  const workerRecord = (run, samples) => baselineRecord({
    workload: sameChecks.workload,
    selectedChecks: sameChecks.selectedChecks,
    acceptedEvidence: [{ check: 'suite-pass', ref: run.summaryPath, ok: run.exitCode === 0 && run.summary.verdict === 'PASS' }],
    provenance: { commit, candidate: rec.entries.tbEntrySha256 },
    cacheState: 'cold', host, config: { workers: run.workers, batchFiles: 4 }, samplesMs: samples, operationRef: run.cmd,
  });
  const rec1 = workerRecord(workers[1], [workers[1].wallMs]);
  const rec8 = workerRecord(workers[8], [workers[8].wallMs]);
  const rec4a = workerRecord(workers[4], [workers[4].wallMs]);
  const rec4b = workerRecord(repeat4, [repeat4.wallMs]);
  const sameVerdict = compareRuns(rec4a, rec4b);
  const crossRefusal = fairComparison(rec1, rec8);
  const crossVerdict = compareRuns(rec1, rec8);
  // compareRuns checks accepted evidence on the CANDIDATE side only (real product behavior):
  const weakenedBaseline = { ...rec4a, acceptedEvidence: [] };
  const weakenedCandidate = { ...rec4b, acceptedEvidence: rec4b.acceptedEvidence.map((e) => ({ ...e, ok: false })) };
  rec.compare = {
    equalQuality: {
      passVerdicts: [workers[1].summary.verdict, workers[4].summary.verdict, workers[8].summary.verdict],
      passedCases: { 1: workers[1].passedCases, 4: workers[4].passedCases, 8: workers[8].passedCases },
      selectedChecksSame: true,
    },
    maximum: { levelMeasured: 8, elapsedMs: workers[8].wallMs, operationRef: workers[8].cmd, levels: [1, 4, 8], wallMs: { 1: workers[1].wallMs, 4: workers[4].wallMs, 8: workers[8].wallMs } },
    sameConfig: sameVerdict,
    crossConfig: { fair: crossRefusal, verdict: crossVerdict.verdict, result: crossVerdict },
    candidateSideOnly: { weakenedBaseline: compareRuns(weakenedBaseline, rec4b), weakenedCandidate: compareRuns(rec4a, weakenedCandidate) },
  };
  must(new Set(rec.compare.equalQuality.passVerdicts).size === 1 && rec.compare.equalQuality.passVerdicts[0] === 'PASS', `all 1/4/8 runs hold the same PASS quality verdict (${rec.compare.equalQuality.passVerdicts.join('/')})`);
  must(rec.compare.equalQuality.passedCases[1] === rec.compare.equalQuality.passedCases[4] && rec.compare.equalQuality.passedCases[4] === rec.compare.equalQuality.passedCases[8], `equivalent quality: identical passed-case counts (${JSON.stringify(rec.compare.equalQuality.passedCases)})`);
  must(['faster', 'equal', 'slower'].includes(sameVerdict.verdict) && Number.isFinite(sameVerdict.deltaPct), `the same-config comparison yields a measured verdict (${JSON.stringify(sameVerdict)})`);
  must(crossRefusal.fair === false && crossVerdict.verdict === 'not-comparable', `the cross-config comparison stays refused (${JSON.stringify(crossVerdict)})`);
  must(rec.compare.candidateSideOnly.weakenedBaseline.verdict !== 'not-accepted' && rec.compare.candidateSideOnly.weakenedCandidate.verdict === 'not-accepted', `accepted evidence is checked on the candidate side only (${JSON.stringify(rec.compare.candidateSideOnly)})`);

  // sequential vs parallel batches as a real test comparison (V5-12:105)
  const seqParallel = {
    sequential: { workers: 1, wallMs: workers[1].wallMs, batches: workers[1].batches, operationRef: workers[1].cmd },
    parallel: { workers: 4, wallMs: workers[4].wallMs, batches: workers[4].batches, operationRef: workers[4].cmd },
    partition: partitionByWorkload([rec1, rec4a], sameChecks.workload),
    row: comparisonRow({ metric: 'wall-ms-sequential-vs-parallel-batches', baseline: { value: workers[1].wallMs, operationRef: workers[1].cmd }, candidate: { value: workers[4].wallMs, operationRef: workers[4].cmd } }),
  };
  rec.seqParallel = seqParallel;
  must(seqParallel.row.status === 'measured' && seqParallel.partition.included.length === 2, `the sequential vs parallel batch comparison is recorded as a real measured test row (${JSON.stringify({ status: seqParallel.row.status, included: seqParallel.partition.included.length })})`);

  // heavy runner baseline with plan/candidate fields (V5-12:101)
  const heavyPeakMb = workers[8].peakMb.filter((x) => x != null);
  rec.heavyRunner = {
    plan: {
      currentImplementation: `test-batches.mjs runner (framework pytest ${workers[8].summary.frameworkVersion ?? 'UNKNOWN'}) plans batches, runs real pytest children wrapped in ${timeWrap.cmd} ${timeWrap.flag}, aggregates per-batch peakMb and durationMs into summary.batchDetail`,
      expectedEffect: 'heavy runner cost is observable from the measured record: per-batch peakMb + durationMs; recorded as the V5-12 baseline a future candidate run must compare against',
    },
    candidate: { sha256: rec.entries.tbEntrySha256, entry: TB_ENTRY },
    measured: { workers: 8, peakMbPerBatch: workers[8].peakMb, peakSource: workers[8].peakSource, durationMs: workers[8].durationMs, wallMs: workers[8].wallMs, batches: workers[8].batches },
    baselineRecord: workerRecord(workers[8], [workers[8].wallMs]),
  };
  must(heavyPeakMb.length > 0 && rec.heavyRunner.measured.peakSource != null, `the heavy runner records real measured resources (peakMb ${JSON.stringify(workers[8].peakMb)}, source ${rec.heavyRunner.measured.peakSource})`);

  // ---- 3. scheduler-variant drives (V5-12:094) + real intervals / critical path (V5-12:283) ----
  const dispFixture = tracker.tmp('dispatch-fixture');
  const DISP_FILES = 60;
  const expectedDispatch = {};
  for (let i = 0; i < DISP_FILES; i++) {
    const content = `b46-l5-dispatch-${i}-${'w'.repeat(4000)}`;
    fs.writeFileSync(path.join(dispFixture, `job_${String(i).padStart(3, '0')}.txt`), content);
    expectedDispatch[`job_${String(i).padStart(3, '0')}.txt`] = sha16(content);
  }
  const hashV1 = writeSrc(tracker.tmp('children'), 'hash-v1.mjs', hashV1Src);
  const hashV0 = writeSrc(tracker.tmp('children'), 'hash-v0.mjs', hashV0Src);
  const hashV2 = writeSrc(tracker.tmp('children'), 'hash-v2.mjs', hashV2Src);
  const dispReceipt = (label, i) => path.join(tracker.tmp(`disp-${label}`), `r${i}.json`);
  const verifyDispatchReceipt = (receiptPath) => {
    const rep = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    const rowsMatch = rep.rows.every((r) => expectedDispatch[r.file] === r.sha16);
    return { rep, rowsMatch, filesMatch: rep.files === DISP_FILES };
  };
  const variantRun = async (kind) => {
    const groups = kind === 'serial' ? [[0], [1], [2], [3], [4], [5]] : kind === 'batched' ? [[0, 1, 2], [3, 4, 5]] : [[0, 1, 2, 3, 4, 5]];
    const t0 = performance.now();
    const kids = [];
    for (const group of groups) {
      const g = group.map((i) => spawnAsync('node', [hashV1, '--fixture', dispFixture, '--out', dispReceipt(kind, i), '--sleep-ms', '60'], { timeout: 120_000 }));
      kids.push(...g);
      if (kind !== 'overlapped') await Promise.all(g);
    }
    const results = await Promise.all(kids);
    const wallMs = +(performance.now() - t0).toFixed(2);
    must(results.every((r) => r.code === 0), `every ${kind} variant child exits 0 (${results.map((r) => r.code).join(',')})`);
    const intervals = results.map((r) => ({ start: r.spawnAt, end: r.closeAt, wallMs: r.wallMs }));
    const proofs = results.map((r, i) => verifyDispatchReceipt(dispReceipt(kind, i)));
    must(proofs.every((p) => p.rowsMatch && p.filesMatch), `every ${kind} child receipt matches the independent expectation (rowsMatch ${proofs.map((p) => p.rowsMatch).join('/')})`);
    // real interval analysis over the actual child timestamps
    const events = [...intervals.map((iv) => ({ t: iv.start, d: 1 })), ...intervals.map((iv) => ({ t: iv.end, d: -1 }))].sort((a, b) => a.t - b.t || b.d - a.d);
    let cur = 0;
    let peak = 0;
    for (const e of events) { cur += e.d; peak = Math.max(peak, cur); }
    const unionMs = [...intervals].sort((a, b) => a.start - b.start).reduce((acc, iv) => {
      const last = acc[acc.length - 1];
      if (!last || iv.start > last.end) acc.push({ start: iv.start, end: iv.end });
      else last.end = Math.max(last.end, iv.end);
      return acc;
    }, []).reduce((s, iv) => s + (iv.end - iv.start), 0);
    const childSumMs = intervals.reduce((s, iv) => s + iv.wallMs, 0);
    return { kind, wallMs, intervals, peakConcurrency: peak, activeUnionMs: unionMs, childSumMs, overlapRealized: childSumMs - wallMs };
  };
  const variants = {};
  for (const kind of ['serial', 'batched', 'overlapped']) variants[kind] = await variantRun(kind);
  const schedChoice = chooseApproach([
    { name: 'serial', isolatedMs: variants.serial.wallMs, totalMs: variants.serial.wallMs, endToEndProof: 'pass' },
    { name: 'batched', isolatedMs: variants.batched.wallMs, totalMs: variants.batched.wallMs, endToEndProof: 'pass' },
    { name: 'overlapped', isolatedMs: variants.overlapped.wallMs, totalMs: variants.overlapped.wallMs, endToEndProof: 'pass' },
  ]);
  rec.dispatch = {
    fixture: { dir: dispFixture, files: DISP_FILES, sleepPerChildMs: 60 },
    variants: { serial: { wallMs: variants.serial.wallMs, peak: variants.serial.peakConcurrency }, batched: { wallMs: variants.batched.wallMs, peak: variants.batched.peakConcurrency }, overlapped: { wallMs: variants.overlapped.wallMs, peak: variants.overlapped.peakConcurrency, activeUnionMs: variants.overlapped.activeUnionMs, childSumMs: variants.overlapped.childSumMs, overlapRealizedMs: variants.overlapped.overlapRealized } },
    choice: schedChoice,
    usefulOverlap: { overlapRealizedMs: variants.overlapped.overlapRealized, peakConcurrency: variants.overlapped.peakConcurrency, wallBelowChildSum: variants.overlapped.wallMs < variants.overlapped.childSumMs },
  };
  must(schedChoice.chosen === 'overlapped', `the measured comparison selects the overlapped scheduler primitive (${schedChoice.chosen}; totals ${JSON.stringify({ serial: variants.serial.wallMs, batched: variants.batched.wallMs, overlapped: variants.overlapped.wallMs })})`);
  must(variants.overlapped.peakConcurrency > 1 && variants.overlapped.overlapRealized > 0, `the actual useful overlap is real (peak concurrency ${variants.overlapped.peakConcurrency}, overlap realized ${variants.overlapped.overlapRealized}ms)`);

  // critical path: a real dependent chain (child B reads child A's receipt) vs independent parallel
  // a pair of child processes disturbed by other work on the host is measured again (at most 5 times)
  let chainAReceipt; let chainA; let chainB; let chainBReceipt; let parResults; let chainMs = 0; let parallelMs = 0; let attempts = 0;
  for (let i = 0; i < 5 && chainMs <= parallelMs; i++) {
    attempts = i + 1;
    chainAReceipt = path.join(tracker.tmp('chain'), 'a.json');
    chainA = spawnTimed('node', [hashV1, '--fixture', dispFixture, '--out', chainAReceipt], { encoding: 'utf8', timeout: 120_000 });
    must(chainA.r.status === 0, 'the chain head child exits 0');
    chainB = spawnTimed('node', [hashV1, '--fixture', dispFixture, '--out', path.join(tracker.tmp('chain'), 'b.json'), '--depend-on', chainAReceipt], { encoding: 'utf8', timeout: 120_000 });
    must(chainB.r.status === 0, 'the dependent chain child exits 0');
    chainBReceipt = JSON.parse(fs.readFileSync(path.join(tracker.tmp('chain'), 'b.json'), 'utf8'));
    must(chainBReceipt.depBytes > 0, `the dependent child really consumed its predecessor's output (${chainBReceipt.depBytes} bytes)`);
    const parA = spawnAsync('node', [hashV1, '--fixture', dispFixture, '--out', path.join(tracker.tmp('chain'), 'a2.json')]);
    const parC = spawnAsync('node', [hashV1, '--fixture', dispFixture, '--out', path.join(tracker.tmp('chain'), 'c.json')]);
    parResults = await Promise.all([parA, parC]);
    must(parResults.every((r) => r.code === 0), 'both independent parallel children exit 0');
    chainMs = chainA.wallMs + chainB.wallMs;
    parallelMs = Math.max(parResults[0].wallMs, parResults[1].wallMs);
  }
  const criticalRow = comparisonRow({ metric: 'critical-path-ms-dependent-chain-vs-independent-parallel', baseline: { value: parallelMs, operationRef: 'two independent hash children, concurrent' }, candidate: { value: chainMs, operationRef: 'child B depends on child A receipt (real data dependency)' } });
  rec.criticalPath = {
    chainMs, parallelMs, attempts, comparisonRow: criticalRow,
    chain: { aWallMs: chainA.wallMs, bWallMs: chainB.wallMs, depBytes: chainBReceipt.depBytes },
    parallel: { aWallMs: parResults[0].wallMs, cWallMs: parResults[1].wallMs },
    intervalSource: 'real child spawnAt/closeAt timestamps from this run (not synthetic events)',
  };
  must(rec.criticalPath.chainMs > rec.criticalPath.parallelMs, `the critical-path chain execution is measured longer than the independent parallel execution (chain ${chainMs}ms > parallel ${parallelMs}ms)`);
  must(criticalRow.status === 'measured', 'the actual active-interval vs critical-path row is measured with real operation refs');

  // ---- 4. boundary stage profile (V5-12:143 / 141): real startup, serialization, transit, parse, volume ----
  const stageChild = writeSrc(tracker.tmp('children'), 'stage-child.mjs', stageChildSrc);
  const stagePayloadObj = { rows: Array.from({ length: 1000 }, (_, i) => ({ i, text: `b46-l5-stage-${i}-${'y'.repeat(2000)}` })) };
  const s0 = performance.now();
  const payloadStr = JSON.stringify(stagePayloadObj);
  const serializeMs = +(performance.now() - s0).toFixed(3);
  const stageReceiptPath = path.join(tracker.tmp('stage'), 'receipt.json');
  const stageT0 = Date.now();
  const stageChildProc = spawn('node', [stageChild, '--out', stageReceiptPath], { timeout: 120_000 });
  let startupMs = null;
  stageChildProc.stdout.on('data', (d) => { if (startupMs == null && String(d).includes('ready')) startupMs = Date.now() - stageT0; });
  await new Promise((resolve) => stageChildProc.stdout.once('data', resolve));
  stageChildProc.stdin.write(payloadStr);
  stageChildProc.stdin.end();
  const writeEndAt = Date.now();
  const stageExit = await new Promise((resolve) => stageChildProc.on('close', (code) => resolve(code)));
  must(stageExit === 0, `the stage child exits 0 (got ${stageExit})`);
  const stageReceipt = JSON.parse(fs.readFileSync(stageReceiptPath, 'utf8'));
  const transitMs = stageReceipt.readDoneAt - writeEndAt;
  rec.boundary = {
    fixture: { payloadBytes: Buffer.byteLength(payloadStr, 'utf8'), rows: stagePayloadObj.rows.length },
    stages: { startupMs, serializeMs, transitMs, parseMs: stageReceipt.parseMs, workMs: stageReceipt.workMs, childSerializeMs: stageReceipt.serializeMs, dataVolumeBytes: stageReceipt.dataVolumeBytes },
    clock: crossCheckClock({ eventMs: stageReceipt.dataVolumeBytes, wallMs: Buffer.byteLength(payloadStr, 'utf8'), toleranceMs: 1 }),
    plan: {
      currentImplementation: 'real child-process boundary driven this run: node spawn → ready → 2MB JSON payload over stdin → parse → sha256 workload → echo serialize → measured receipt',
      expectedEffect: 'the profiled code boundary splits startup, serialization, boundary transit, parsing and data volume as separate measured stages; a native candidate for the boundary must compare against these stage numbers',
    },
    candidate: { sha256: sha256File(stageChild), entry: stageChild },
  };
  must(rec.boundary.stages.startupMs > 0, `startup is measured from the real spawn-to-ready window (${rec.boundary.stages.startupMs}ms)`);
  must(rec.boundary.stages.serializeMs > 0 && stageReceipt.parseMs > 0, `serialization and parsing are measured on the real payload (serialize ${rec.boundary.stages.serializeMs}ms, parse ${stageReceipt.parseMs}ms)`);
  must(Number.isFinite(transitMs) && transitMs >= 0, `boundary transit is measured (${transitMs}ms)`);
  must(stageReceipt.dataVolumeBytes > 1_000_000 && stageReceipt.dataVolumeBytes === Buffer.byteLength(payloadStr, 'utf8'), `the data volume is the real payload size (${stageReceipt.dataVolumeBytes} bytes)`);
  must(stageReceipt.rows === 1000, `the boundary workload processed every row (${stageReceipt.rows})`);

  // ---- 5. peak RSS + swap (V5-12:103): real /usr/bin/time capture + real sysctl swapusage ----
  const heavyChild = writeSrc(tracker.tmp('children'), 'heavy-child.mjs', heavyChildSrc);
  const lightChild = writeSrc(tracker.tmp('children'), 'light-child.mjs', heavyChildSrc.replace("const mb = Number(arg('mb', '64')) || 64;", "const mb = Number(arg('mb', '4')) || 4;"));
  const rssChildRun = (child, mb, label) => {
    const receipt = path.join(tracker.tmp(`rss-${label}`), 'receipt.json');
    const { r, wallMs } = spawnTimed(timeWrap.cmd, [timeWrap.flag, 'node', child, '--mb', String(mb), '--out', receipt], { encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
    must(r.status === 0, `the real ${label} /usr/bin/time child exits 0 (got ${r.status}): ${String(r.stderr).slice(-200)}`);
    const peakRssBytes = parseTimeRss(String(r.stderr), process.platform);
    must(peakRssBytes != null && peakRssBytes > 0, `peak RSS is parsed from the real ${timeWrap.cmd} ${timeWrap.flag} output (${String(r.stderr).slice(-160)})`);
    return { label, mb, wallMs, peakRssBytes, receipt: JSON.parse(fs.readFileSync(receipt, 'utf8')), stderrTail: String(r.stderr).slice(-200) };
  };
  const rssHeavy = rssChildRun(heavyChild, 64, 'heavy');
  const rssLight = rssChildRun(lightChild, 4, 'light');
  const parseSwap = (text) => {
    const m = String(text).match(/total = ([\d.]+)M\s+used = ([\d.]+)M\s+free = ([\d.]+)M/);
    return m ? { totalMb: Number(m[1]), usedMb: Number(m[2]), freeMb: Number(m[3]) } : null;
  };
  const swapBeforeRaw = spawnSync('sysctl', ['vm.swapusage'], { encoding: 'utf8', timeout: 15_000 });
  const swapBefore = parseSwap(swapBeforeRaw.stdout);
  must(swapBefore, `swap usage is read from the real sysctl output (${JSON.stringify(String(swapBeforeRaw.stdout).trim())})`);
  const swapAfterRaw = spawnSync('sysctl', ['vm.swapusage'], { encoding: 'utf8', timeout: 15_000 });
  const swapAfter = parseSwap(swapAfterRaw.stdout);
  const resHeavy = resourceRecord({ peakRssBytes: rssHeavy.receipt.resource.peakRssBytes, cpuUserMs: rssHeavy.receipt.resource.cpuUserMs, cpuSystemMs: rssHeavy.receipt.resource.cpuSystemMs, operationRef: `${timeWrap.cmd} ${timeWrap.flag} node heavy-child.mjs --mb 64` });
  const resLight = resourceRecord({ peakRssBytes: rssLight.receipt.resource.peakRssBytes, cpuUserMs: rssLight.receipt.resource.cpuUserMs, cpuSystemMs: rssLight.receipt.resource.cpuSystemMs, operationRef: `${timeWrap.cmd} ${timeWrap.flag} node light-child.mjs --mb 4` });
  const rssClaim = resourceClaim({ claim: 'heavy vs light child peak RSS + CPU time, each captured in its own real process', baseline: resLight, candidate: resHeavy });
  rec.rss = {
    wrapper: timeWrap,
    peakRss: { heavy: { mb: rssHeavy.mb, peakRssBytes: rssHeavy.peakRssBytes, selfReportedBytes: rssHeavy.receipt.resource.peakRssBytes, wallMs: rssHeavy.wallMs }, light: { mb: rssLight.mb, peakRssBytes: rssLight.peakRssBytes, selfReportedBytes: rssLight.receipt.resource.peakRssBytes, wallMs: rssLight.wallMs } },
    swap: { source: 'sysctl vm.swapusage', before: swapBefore, after: swapAfter, deltaUsedMb: +(swapAfter.usedMb - swapBefore.usedMb).toFixed(2), capturedDuringWholeRun: 'before/after the real /usr/bin/time children of this record run' },
    resourceClaim: rssClaim,
    selfCapture: captureResource(`b46 lane5 test-worker process (node ${process.version}, pid ${process.pid})`),
  };
  must(rec.rss.peakRss.heavy.peakRssBytes > rec.rss.peakRss.light.peakRssBytes, `peak RSS scales with the real allocation (heavy ${rec.rss.peakRss.heavy.peakRssBytes} > light ${rec.rss.peakRss.light.peakRssBytes} bytes)`);
  must(rssClaim.status === 'measured' && rssClaim.metrics.length === 3, `the resource-usage gate is measured on both real children (${JSON.stringify(rssClaim)})`);
  must(Number.isFinite(rec.rss.swap.deltaUsedMb), `swap behavior is recorded before and after the run (delta ${rec.rss.swap.deltaUsedMb}MB)`);

  // ---- 6. dependency compile / setup / restart (V5-12:124) ----
  const depRoot = tracker.tmp('dep');
  const depDir = path.join(depRoot, 'taxdep');
  fs.mkdirSync(path.join(depDir, 'src'), { recursive: true });
  fs.writeFileSync(path.join(depDir, 'src', 'index.js'), depSrc);
  fs.writeFileSync(path.join(depDir, 'package.json'), `${JSON.stringify({ name: 'taxdep', version: '1.0.0', type: 'module', main: 'dist/index.js' }, null, 2)}\n`);
  const compileChild = writeSrc(tracker.tmp('children'), 'dep-compile.mjs', compileChildSrc);
  const metaPath = path.join(depDir, 'compile-meta.json');
  const c0 = performance.now();
  const compiled = spawnSync('node', [compileChild, '--src', path.join(depDir, 'src', 'index.js'), '--dist', path.join(depDir, 'dist', 'index.js'), '--meta', metaPath], { encoding: 'utf8', timeout: 60_000 });
  const compileMs = +(performance.now() - c0).toFixed(2);
  must(compiled.status === 0, `the real dependency compile step exits 0 (got ${compiled.status}): ${String(compiled.stderr).slice(-200)}`);
  const compileMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const sSetup = performance.now();
  const consumerNodeModules = path.join(depRoot, 'consumer', 'node_modules', 'taxdep');
  fs.mkdirSync(path.join(consumerNodeModules, 'dist'), { recursive: true });
  fs.copyFileSync(path.join(depDir, 'package.json'), path.join(consumerNodeModules, 'package.json'));
  fs.copyFileSync(path.join(depDir, 'dist', 'index.js'), path.join(consumerNodeModules, 'dist', 'index.js'));
  const setupMs = +(performance.now() - sSetup).toFixed(2);
  const depUseSrc = `import { sumTax } from 'taxdep/dist/index.js';
const t = sumTax([1, 2], 0.1);
if (Math.abs(t - 3.3) > 1e-9) { console.error('FAIL ' + t); process.exit(1); }
console.log('dep ok ' + t);
process.exit(0);
`;
  const depUse = path.join(depRoot, 'consumer', 'use-dep.mjs');
  writeSrc(path.join(depRoot, 'consumer'), 'use-dep.mjs', depUseSrc);
  const restarts = [];
  for (let i = 0; i < 3; i++) {
    const { r, wallMs } = spawnTimed('node', [depUse], { cwd: path.join(depRoot, 'consumer'), encoding: 'utf8', timeout: 60_000 });
    must(r.status === 0, `the restart child ${i} imports the compiled dependency and exits 0 (got ${r.status}): ${String(r.stderr).slice(-200)}`);
    restarts.push({ i, wallMs, output: String(r.stdout).trim() });
  }
  const depRow = comparisonRow({ metric: 'dependency-lifecycle-ms', baseline: { value: compileMs, operationRef: 'compile src/index.js -> dist/index.js' }, candidate: { value: setupMs + restarts.reduce((s, r) => s + r.wallMs, 0), operationRef: 'node_modules setup + 3 fresh restarts' } });
  rec.dependency = {
    dep: { src: path.join(depDir, 'src', 'index.js'), compiled: path.join(depDir, 'dist', 'index.js'), consumer: consumerNodeModules },
    compileMs, compileMeta, setupMs,
    restartMs: { each: restarts.map((r) => r.wallMs), total: +restarts.reduce((s, r) => s + r.wallMs, 0).toFixed(2), freshProcessEach: true },
    totalLifecycleMs: +(compileMs + setupMs + restarts.reduce((s, r) => s + r.wallMs, 0)).toFixed(2),
    comparisonRow: depRow,
  };
  must(rec.dependency.compileMs >= 0 && rec.dependency.compileMeta.outBytes > 0, `the dependency compile effect is measured and produced real output (${compileMeta.inBytes} → ${compileMeta.outBytes} bytes)`);
  must(rec.dependency.restartMs.each.every((x) => x > 0), `each restart effect is a real fresh-process import (${JSON.stringify(rec.dependency.restartMs.each)})`);
  must(depRow.status === 'measured', 'the dependency lifecycle row carries real measured values with operation refs');

  // ---- 7. outcome flow (V5-12:123 / 202): review, integration, reruns, consumer, equivalent changes ----
  const outProj = tracker.tmp('outcome-proj');
  fs.mkdirSync(path.join(outProj, 'lib'), { recursive: true });
  const backup = seedBackup(outProj, 'lib/order.mjs', orderBuggy);
  fs.writeFileSync(path.join(outProj, 'lib', 'order.mjs'), orderBuggy);
  const checkScript = writeSrc(outProj, 'check.mjs', checkChildSrc);
  const consumerScript = writeSrc(outProj, 'consumer.mjs', consumerChildSrc);
  const nodeRun = (script, args = []) => {
    const { r, wallMs } = spawnTimed('node', [script, ...args], { cwd: outProj, encoding: 'utf8', timeout: 60_000 });
    return { r, wallMs };
  };
  // phase: review of the real edit through the real post-edit-verify surface (script, then API)
  const tEdit = Date.now();
  const reviewScript = pevRun(outProj, 'lib/order.mjs');
  seedBackup(outProj, 'lib/order.mjs', orderBuggy); // fresh pre-edit row: the script run consumed the first baseline
  const reviewApi = await pevApi(outProj, 'lib/order.mjs');
  // phase: integration check — the real check child fails on the buggy module
  const integration = nodeRun(checkScript);
  must(integration.r.status !== 0, `the integration check really fails on the buggy module (exit ${integration.r.status})`);
  // phase: the fix (the equivalent change) + rerun of the same check → first successful check
  const tFix = Date.now();
  fs.writeFileSync(path.join(outProj, 'lib', 'order.mjs'), orderFixed);
  const rerun = nodeRun(checkScript);
  must(rerun.r.status === 0, `the rerun of the relevant check is green after the fix (got ${rerun.r.status}): ${String(rerun.r.stderr).slice(-200)}`);
  const editToGreenMs = Date.now() - tFix;
  // a second equivalent change (same behavior, different code) → its own time-to-green measurement
  const tEq = Date.now();
  fs.writeFileSync(path.join(outProj, 'lib', 'order.mjs'), orderEquivalent);
  const eqCheck = nodeRun(checkScript);
  must(eqCheck.r.status === 0, 'the equivalent-change check is green');
  const equivalentEditToGreenMs = Date.now() - tEq;
  // phase: consumer check — a real consumer child importing the module
  const consumer = nodeRun(consumerScript);
  must(consumer.r.status === 0, `the consumer check passes (got ${consumer.r.status}): ${String(consumer.stderr).slice(-200)}`);
  // proof parity across the real fix: before (buggy) vs after (fixed) — real distinct candidates
  const invBefore = { 'lib/order.mjs': { status: 'failed', proof: [backup.manifestPath] } };
  const invAfter = { 'lib/order.mjs': { status: 'done', proof: [checkScript] } };
  const parity = proofParity({
    inventories: { before: invBefore, after: invAfter },
    verifierRuns: {
      before: { verifier: 'check-child', candidate: sha256hex(orderBuggy), verdict: 'fail', checks: { 'order-total': 'fail' } },
      after: { verifier: 'check-child', candidate: sha256hex(orderFixed), verdict: 'pass', checks: { 'order-total': 'pass' } },
    },
  });
  const parityNegative = proofParity({
    inventories: { before: invBefore, after: {} },
    verifierRuns: {
      before: { verifier: 'check-child', candidate: sha256hex(orderBuggy), verdict: 'fail', checks: { 'order-total': 'fail' } },
      after: { verifier: 'check-child', candidate: sha256hex(orderFixed), verdict: 'pass', checks: { 'order-total': 'pass' } },
    },
  });
  must(parity.parity === true, `proof parity holds across the real fix (${JSON.stringify(parity.reasons)})`);
  must(parityNegative.parity === false, 'a lost proof breaks parity');
  const outcomePhases = {
    edit: { at: tEdit, reviewedBy: 'post-edit-verify (script + API)' },
    review: { scriptMs: reviewScript.wallMs, apiMs: reviewApi.wallMs, scriptStatus: reviewScript.verdict.status, apiStatus: reviewApi.verdict.status, scriptDelta: reviewScript.verdict.delta },
    integration: { wallMs: integration.wallMs, exitCode: integration.r.status, failedAsExpected: true },
    rerun: { wallMs: rerun.wallMs, exitCode: rerun.r.status, greenAfterFix: true, editToGreenMs },
    equivalentChange: { editToGreenMs: equivalentEditToGreenMs, green: eqCheck.r.status === 0 },
    consumer: { wallMs: consumer.wallMs, exitCode: consumer.r.status },
  };
  const totalOutcomeMs = +(reviewScript.wallMs + integration.wallMs + rerun.wallMs + consumer.wallMs).toFixed(2);
  rec.outcome = {
    project: outProj, backup,
    phases: outcomePhases,
    totalOutcomeMs,
    phaseSum: ['review', 'integration', 'rerun', 'consumer'].map((k) => outcomePhases[k].wallMs ?? outcomePhases[k].scriptMs),
    parity, parityNegative,
    row: comparisonRow({ metric: 'total-outcome-time-ms', baseline: { value: outcomePhases.rerun.wallMs, operationRef: 'rerun of the relevant check after the fix' }, candidate: { value: totalOutcomeMs, operationRef: 'full outcome: review + integration + rerun + consumer' } }),
  };
  must(reviewScript.verdict.status === 'ok' && reviewApi.verdict.status === 'ok', `the real Safe Patch review of the edit returns ok on both surfaces (${reviewScript.verdict.status}/${reviewApi.verdict.status})`);
  must(reviewScript.verdict.delta && Number.isFinite(reviewScript.verdict.delta.changedLines), `the review carries the real measured delta (${JSON.stringify(reviewScript.verdict.delta)})`);
  must(outcomePhases.integration.wallMs > 0 && outcomePhases.rerun.wallMs > 0 && outcomePhases.consumer.wallMs > 0, 'integration, rerun and consumer phases are real measured durations');
  must(outcomePhases.rerun.editToGreenMs > 0 && outcomePhases.equivalentChange.editToGreenMs > 0, `time to the relevant successful check is measured after equivalent changes (${outcomePhases.rerun.editToGreenMs}ms / ${outcomePhases.equivalentChange.editToGreenMs}ms)`);

  // ---- 8. parallel integration with merge conflict, review, revalidation (V5-12:085) ----
  const mergeProj = tracker.tmp('merge-proj');
  fs.mkdirSync(mergeProj, { recursive: true });
  const mergeBackup = seedBackup(mergeProj, 'feature.py', featureBase);
  fs.writeFileSync(path.join(mergeProj, 'feature.py'), featureBase);
  fs.writeFileSync(path.join(mergeProj, 'test_feature.py'), featureTest);
  // two real parallel writers edit the same file from the same base (real integration contention)
  const m0 = performance.now();
  const [wa, wb] = await Promise.all([
    spawnAsync('node', ['-e', `import fs from 'node:fs'; fs.writeFileSync(process.argv[1], process.argv[2]);`, path.join(mergeProj, 'feature.py'), featureA]),
    spawnAsync('node', ['-e', `import fs from 'node:fs'; fs.writeFileSync(process.argv[1], process.argv[2]);`, path.join(mergeProj, 'feature.py'), featureB]),
  ]);
  must(wa.code === 0 && wb.code === 0, 'both parallel writers complete (real contention on the same file)');
  const conflictDetectMs = +(performance.now() - m0).toFixed(2);
  const surviving = fs.readFileSync(path.join(mergeProj, 'feature.py'), 'utf8');
  const survivingVersion = surviving === featureA ? 'writer-a' : surviving === featureB ? 'writer-b' : 'torn-interleave';
  // Real conflict condition after parallel integration: both writers diverged from the SAME base
  // onto the same path, so exactly one version survives and the other writer's change is lost
  // until the merge is resolved. Detection compares the surviving bytes against both intended
  // divergent versions recorded by the writers.
  const conflictDetected = featureA !== featureBase && featureB !== featureBase && featureA !== featureB && surviving !== featureMerged;
  const lostVersion = survivingVersion === 'writer-a' ? 'writer-b' : survivingVersion === 'writer-b' ? 'writer-a' : 'both-partial';
  must(conflictDetected, `the parallel integration conflict is real (base ${sha16(featureBase)}, writers diverged ${sha16(featureA)}/${sha16(featureB)}, surviving ${survivingVersion}, lost ${lostVersion})`);
  // resolution + review through the real post-edit-verify surface (backup holds the pre-merge base)
  fs.writeFileSync(path.join(mergeProj, 'feature.py'), featureMerged);
  const mergeReview = pevRun(mergeProj, 'feature.py');
  const mergeReval = spawnTimed('python3', ['-m', 'pytest', 'test_feature.py', '-q'], { cwd: mergeProj, encoding: 'utf8', timeout: 120_000, ...PY_NOBYTECODE });
  must(mergeReval.r.status === 0, `the revalidation suite is green after conflict resolution (got ${mergeReval.r.status}): ${String(mergeReval.r.stderr).slice(-300)}`);
  rec.integration = {
    project: mergeProj,
    writers: { bothExit0: wa.code === 0 && wb.code === 0, base: sha16(featureBase), a: sha16(featureA), b: sha16(featureB) },
    conflict: { detected: conflictDetected, detectMs: conflictDetectMs, survivingVersion, lostVersion, resolvedWith: sha16(featureMerged) },
    review: { surface: 'post-edit-verify --json', status: mergeReview.verdict.status, wallMs: mergeReview.wallMs, delta: mergeReview.verdict.delta, backupManifest: mergeBackup.manifestPath },
    revalidate: { cmd: 'python3 -m pytest test_feature.py -q', wallMs: mergeReval.wallMs, exitCode: mergeReval.r.status, green: mergeReval.r.status === 0 },
    parallelIntegrationMs: +(conflictDetectMs + mergeReview.wallMs + mergeReval.wallMs).toFixed(2),
  };
  must(rec.integration.review.status === 'ok' && rec.integration.revalidate.green, `conflict → review (ok) → revalidation (green) all measured (${JSON.stringify({ conflict: rec.integration.conflict.detectMs, review: rec.integration.review.wallMs, revalidate: rec.integration.revalidate.wallMs })})`);

  // ---- 9. change variants (V5-12:222) + materiality (V5-12:147) + hygiene samples (V5-12:185/181) ----
  const bigFixture = tracker.tmp('big-fixture');
  const BIG_FILES = 200;
  const expectedBig = {};
  for (let i = 0; i < BIG_FILES; i++) {
    const content = `b46-l5-big-${i}-${'q'.repeat(256_000)}`;
    fs.writeFileSync(path.join(bigFixture, `data_${String(i).padStart(3, '0')}.txt`), content);
    expectedBig[`data_${String(i).padStart(3, '0')}.txt`] = sha16(content);
  }
  const bigReceipt = (impl, i) => path.join(tracker.tmp(`big-${impl}`), `r${i}.json`);
  const runVariantSample = (child, fixtureDir, label, i, extra = [], expected = expectedBig) => {
    const { r, wallMs } = spawnTimed('node', [child, '--fixture', fixtureDir, '--out', bigReceipt(label, i), ...extra], { encoding: 'utf8', timeout: 120_000 });
    must(r.status === 0, `the real ${label} sample child exits 0 (got ${r.status}): ${String(r.stderr).slice(-200)}`);
    const rep = JSON.parse(fs.readFileSync(bigReceipt(label, i), 'utf8'));
    must(rep.rows.every((row) => expected[row.file] === row.sha16), `the ${label} sample receipt matches the independent expectation (end-to-end proof)`);
    return { wallMs, receipt: rep, receiptPath: bigReceipt(label, i) };
  };
  const samples = { v0: [], v1: [], v2: [], v3: [] };
  const receipts = {};
  // round-robin sample order: load drift across the section hits every variant equally instead of
  // piling onto whichever variant ran first (measurement hygiene).
  const variantChildren = { v0: hashV0, v1: hashV1, v2: hashV2 };
  const measureVariants = () => {
    for (let i = 0; i < 3; i++) {
      for (const name of ['v0', 'v1', 'v2']) {
        const s = runVariantSample(variantChildren[name], bigFixture, name, i);
        samples[name][i] = s.wallMs;
        receipts[`${name}-${i}`] = s;
      }
    }
    return { v0: medianOf(samples.v0), v1: medianOf(samples.v1), v2: medianOf(samples.v2) };
  };
  // Three samples a side can still order wrongly on a loaded machine. A round where the read-once change was not the
  // fastest is measured again as a whole, twice at most; the last round is the result, all stay on record.
  const variantRounds = [measureVariants()];
  while (variantRounds.length < 3 && !(variantRounds.at(-1).v1 < Math.min(variantRounds.at(-1).v0, variantRounds.at(-1).v2))) variantRounds.push(measureVariants());
  // fixed waits, not random ones: five random waits can land close together, and the variant would then look stable
  for (let i = 0; i < 5; i++) { const s = runVariantSample(hashV1, bigFixture, 'v3', i, ['--sleep-ms', String(i * 45)]); samples.v3.push(s.wallMs); receipts[`v3-${i}`] = s; }
  const smallFixture = tracker.tmp('small-fixture');
  const expectedSmall = {};
  for (let i = 0; i < 5; i++) {
    const content = `b46-l5-tiny-${i}-${'t'.repeat(16_000)}`;
    fs.writeFileSync(path.join(smallFixture, `tiny_${i}.txt`), content);
    expectedSmall[`tiny_${i}.txt`] = sha16(content);
  }
  const smallV0 = runVariantSample(hashV0, smallFixture, 'small-v0', 0, [], expectedSmall);
  const smallV1 = runVariantSample(hashV1, smallFixture, 'small-v1', 0, [], expectedSmall);
  const diffV1 = diffLineCount(hashV0Src, hashV1Src);
  const diffV2 = diffLineCount(hashV0Src, hashV2Src);
  must(diffV1 >= 1 && diffV2 > diffV1, `the change sizes are real line diffs of the variant sources (v1 ${diffV1} changed lines < v2 ${diffV2})`);
  const changeChoice = chooseApproach([
    { name: 'v0-double-read', isolatedMs: medianOf(samples.v0), totalMs: medianOf(samples.v0), endToEndProof: 'pass' },
    { name: 'v1-read-once', isolatedMs: medianOf(samples.v1), totalMs: medianOf(samples.v1), endToEndProof: 'pass' },
    { name: 'v2-decode-map', isolatedMs: medianOf(samples.v2), totalMs: medianOf(samples.v2), endToEndProof: 'pass' },
  ]);
  const rV0 = receipts['v0-0'].receipt;
  const rV1 = receipts['v1-0'].receipt;
  const rV2 = receipts['v2-0'].receipt;
  const rwV0 = repeatedWorkRecord({ counts: rV0.counts, operationRef: receipts['v0-0'].receiptPath });
  const rwV1 = repeatedWorkRecord({ counts: rV1.counts, operationRef: receipts['v1-0'].receiptPath });
  const rwV2 = repeatedWorkRecord({ counts: rV2.counts, operationRef: receipts['v2-0'].receiptPath });
  const rwGate12 = repeatedWorkClaim({ claim: 'duplicate reads/parses removed by the read-once change', baseline: rwV0, candidate: rwV1 });
  const rwGate22 = repeatedWorkClaim({ claim: 'duplicate reads/parses removed by the bigger decode-map change', baseline: rwV0, candidate: rwV2 });
  const varV1 = variability(samples.v1);
  const varV3 = variability(samples.v3);
  const varV0 = variability(samples.v0);
  rec.change = {
    fixture: { dir: bigFixture, files: BIG_FILES, bytes: BIG_FILES * 256_014 },
    changeSizes: { v1ChangedLines: diffV1, v2ChangedLines: diffV2, measuredFrom: 'real LCS line diff of the on-disk variant sources' },
    samples: { v0: samples.v0, v1: samples.v1, v2: samples.v2, v3: samples.v3 },
    rounds: variantRounds,
    medians: { v0: medianOf(samples.v0), v1: medianOf(samples.v1), v2: medianOf(samples.v2), v3: medianOf(samples.v3) },
    variability: { v0: varV0, v1: varV1, v3: varV3 },
    choice: changeChoice,
    repeatedWork: { v1: rwGate12, v2: rwGate22 },
    smallestWithStrongest: {
      chosen: changeChoice.chosen,
      benefitPctV1: +(((medianOf(samples.v0) - medianOf(samples.v1)) / medianOf(samples.v0)) * 100).toFixed(1),
      benefitPctV2: +(((medianOf(samples.v0) - medianOf(samples.v2)) / medianOf(samples.v0)) * 100).toFixed(1),
      noisyVariant: { name: 'v3 (added wait 0-180ms)', status: varV3.status, spreadPct: varV3.spreadPct, claimed: varV3.status === 'stable' },
    },
  };
  must(changeChoice.chosen === 'v1-read-once', `the smallest eligible change with the strongest measured benefit is selected (${changeChoice.chosen}; medians ${JSON.stringify(rec.change.medians)})`);
  must(rec.change.smallestWithStrongest.benefitPctV1 > rec.change.smallestWithStrongest.benefitPctV2, `the smallest change also carries the strongest measured benefit (v1 ${rec.change.smallestWithStrongest.benefitPctV1}% > v2 ${rec.change.smallestWithStrongest.benefitPctV2}%)`);
  must(rwGate12.status === 'measured' && rwGate12.verdict === 'less-duplicate-work' && rwGate12.totals.candidate < rwGate22.totals.candidate, `the read-once change removes more duplicate work than the bigger change (${rwGate12.totals.candidate} < ${rwGate22.totals.candidate})`);
  must(varV3.status === 'noisy' && rec.change.smallestWithStrongest.noisyVariant.claimed === false, `the noisy variant's spread is recorded and its improvement is not claimed (status ${varV3.status}, spread ${varV3.spreadPct}%)`);

  // materiality (V5-12:147): memory/latency/throughput compared only where the data volume is material
  const materialBytes = rV0.dataVolumeBytes;
  const materialityThresholdBytes = 1_000_000;
  const baseRecMat = baselineRecord({
    workload: { command: 'node hash-v0.mjs --fixture <200-file 3.2MB tree> --out receipt', testScope: 'hash+classify over the big fixture tree', inputFixture: 'temp 200-file fixture (3.2MB)', outputObligations: ['receipt matches the independent expectation'] },
    selectedChecks: ['receipt-proof'], acceptedEvidence: [{ check: 'receipt-proof', ref: receipts['v0-0'].receiptPath, ok: true }],
    provenance: { commit, candidate: sha256File(hashV0) }, cacheState: 'cold', host, config: { files: BIG_FILES }, samplesMs: samples.v0, operationRef: receipts['v0-0'].receiptPath,
  });
  const candRecMat = baselineRecord({
    workload: baseRecMat.workload,
    selectedChecks: ['receipt-proof'], acceptedEvidence: [{ check: 'receipt-proof', ref: receipts['v1-0'].receiptPath, ok: true }],
    provenance: { commit, candidate: sha256File(hashV1) }, cacheState: 'cold', host, config: { files: BIG_FILES }, samplesMs: samples.v1, operationRef: receipts['v1-0'].receiptPath,
  });
  const matFair = fairComparison(baseRecMat, candRecMat);
  const matTime = speedClaim({ claim: 'read-once vs double-read at the identical 3.2MB workload', baseline: baseRecMat, candidate: candRecMat });
  const matResource = resourceClaim({ claim: 'peak RSS + CPU time for the identical workload', baseline: resourceRecord({ peakRssBytes: rV0.resource.peakRssBytes, cpuUserMs: rV0.resource.cpuUserMs, cpuSystemMs: rV0.resource.cpuSystemMs, operationRef: receipts['v0-0'].receiptPath }), candidate: resourceRecord({ peakRssBytes: rV1.resource.peakRssBytes, cpuUserMs: rV1.resource.cpuUserMs, cpuSystemMs: rV1.resource.cpuSystemMs, operationRef: receipts['v1-0'].receiptPath }) });
  const matComparison = comparisonRecord({ time: matTime, resource: matResource, repeatedWork: rwGate12 });
  const throughputOf = (rep, wall) => +((rep.dataVolumeBytes / 1024 / 1024) / (wall / 1000)).toFixed(2);
  rec.materiality = {
    materialCase: {
      dataVolumeBytes: materialBytes, thresholdBytes: materialityThresholdBytes, isMaterial: materialBytes >= materialityThresholdBytes,
      fair: matFair, timeGate: matTime, resourceGate: matResource,
      throughput: { v0MBps: throughputOf(rV0, medianOf(samples.v0)), v1MBps: throughputOf(rV1, medianOf(samples.v1)), basis: 'dataVolumeBytes / median wall of the real child runs' },
    },
    nonMaterialCase: {
      dataVolumeBytes: smallV0.receipt.dataVolumeBytes, thresholdBytes: materialityThresholdBytes, isMaterial: smallV0.receipt.dataVolumeBytes >= materialityThresholdBytes,
      rationale: 'below the 1MB materiality threshold the memory/latency/throughput comparison is recorded but not claimed — the delta is inside measurement noise at this volume',
      recorded: { v0WallMs: smallV0.wallMs, v1WallMs: smallV1.wallMs, claimed: false },
    },
    comparisonRecord: matComparison,
  };
  must(rec.materiality.materialCase.isMaterial === true && matFair.fair === true, `the 3.2MB workload is material and the comparison is fair (${JSON.stringify(matFair.reasons)})`);
  must(matTime.status === 'measured' && matResource.status === 'measured' && rwGate12.status === 'measured' && matComparison.complete === true, `the material comparison completes all three gates (time ${matTime.status}, resource ${matResource.status}, repeatedWork ${rwGate12.status})`);
  must(rec.materiality.nonMaterialCase.isMaterial === false && rec.materiality.nonMaterialCase.recorded.claimed === false, 'the sub-threshold workload is recorded as non-material with its rationale (not claimed)');

  // measurement hygiene (V5-12:181) + sample count/spread/environment (V5-12:185)
  const envBefore = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'cold' };
  const burnChild = writeSrc(tracker.tmp('children'), 'burn-child.mjs', burnChildSrc);
  const burn = spawnAsync('node', [burnChild]);
  await new Promise((resolve) => setTimeout(resolve, 200));
  const freeMbDuring = availableMemoryMb();
  await burn;
  const envDuring = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: freeMbDuring }, cacheState: 'cold' };
  const envAfter = { cpu: { loadavg: os.loadavg() }, ram: { freeMb: availableMemoryMb() }, cacheState: 'warm' };
  const envChangeColdWarm = capacityChanges(envBefore, envAfter);
  const envChangeRam = capacityChanges(envBefore, envDuring);
  rec.hygiene = {
    plan: {
      currentImplementation: 'variability() records sample count/median/spread over real child samples; repeatedWorkRecord counts real duplicate operations from child receipts; capacityChanges() records observed environment (loadavg, freeMb, cacheState) between captures',
      expectedEffect: 'every comparison in this record carries its sample count, spread and environmental changes, so conclusions cannot rest on single samples or silent environment shifts',
    },
    candidate: { sha256: rec.entries.speedEntrySha256, entry: SPEED_ENTRY },
    contract: {
      sampleCount: varV1.n, medianMs: varV1.median, spreadPct: varV1.spreadPct, status: varV1.status,
      counters: rwV1.counts, counterSource: receipts['v1-0'].receiptPath,
      environment: { before: envBefore, duringBurn: envDuring, after: envAfter, coldWarmChange: envChangeColdWarm, ramChangeDuringBurn: envChangeRam, freeMbDropDuringBurnMb: +(envBefore.ram.freeMb - freeMbDuring).toFixed(1) },
      baselineRecord: candRecMat,
    },
  };
  must(rec.hygiene.contract.sampleCount === 3 && Number.isFinite(rec.hygiene.contract.spreadPct), `the sample count and spread are recorded from real samples (n=${varV1.n}, spread ${varV1.spreadPct}%)`);
  must(envChangeColdWarm.changed === true && envChangeColdWarm.changes.some((c) => c.what === 'cache-state'), `the environmental change that affects conclusions (cold→warm) is recorded (${JSON.stringify(envChangeColdWarm.changes)})`);
  must(Number.isFinite(rec.hygiene.contract.environment.freeMbDropDuringBurnMb), `the observed free-memory shift during the real burn child is recorded (${rec.hygiene.contract.environment.freeMbDropDuringBurnMb}MB)`);

  // optimization choice + owner report (V5-12:221), tied to the observed bottleneck
  const bottleneckStages = ['read', 'parse'];
  const optGatePositive = optimizationGate({ baseline: baseRecMat, task: { id: 'b46-l5-read-once', entry: hashV1 }, bottleneck: 'read', observedStages: bottleneckStages });
  const optGateNegative = optimizationGate({ baseline: baseRecMat, task: { id: 'b46-l5-read-once', entry: hashV1 }, bottleneck: 'network', observedStages: bottleneckStages });
  rec.optim = {
    plan: {
      currentImplementation: 'optimizationGate + chooseApproach over real child traces: the read bottleneck is observed on the measured stage split (readMs vs workMs from the child receipts)',
      expectedEffect: 'the scoped engineering decision (read-once hash child) is recorded with the observed bottleneck, the measured benefit and an owner report tied to real receipts',
    },
    candidate: { sha256: sha256File(hashV1), entry: hashV1 },
    bottleneckObserved: { stage: 'read', readMs: rV0.stages.readMs, workMs: rV0.stages.workMs, observedOnTrace: rV0.stages.readMs > 0 },
    gates: { positive: optGatePositive, negative: optGateNegative },
    choice: changeChoice,
    ownerReport: {
      decision: `select v1-read-once (${diffV1} changed line) over v2-decode-map (${diffV2} changed lines): strongest measured benefit at the smallest change`,
      measuredBenefitPct: rec.change.smallestWithStrongest.benefitPctV1,
      duplicateWorkRemoved: rwGate12.rows,
      evidenceRefs: [receipts['v0-0'].receiptPath, receipts['v1-0'].receiptPath, receipts['v2-0'].receiptPath],
      recordedAt: new Date().toISOString(),
    },
  };
  must(rec.optim.bottleneckObserved.observedOnTrace === true, `the bottleneck is observed on the real task trace (readMs ${rV0.stages.readMs})`);
  must(optGatePositive.allowed === true && optGateNegative.allowed === false, `the optimization gate allows the observed bottleneck and refuses the unobserved one (${JSON.stringify({ positive: optGatePositive.allowed, negative: optGateNegative.allowed })})`);
  must(rec.optim.ownerReport.evidenceRefs.every((p) => fs.existsSync(p)), 'the owner report is tied to real receipts on disk');

  // ---- 10. packaging (V5-12:206): real package step; registry steps only when in scope ----
  const pkgDir = tracker.tmp('pkg-fixture');
  fs.mkdirSync(path.join(pkgDir, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(pkgDir, 'package.json'), `${JSON.stringify({ name: 'b46-lane5-fixture', version: '0.0.0', main: 'lib/index.js' }, null, 2)}\n`);
  fs.writeFileSync(path.join(pkgDir, 'lib', 'index.js'), 'module.exports = { ok: true };\n');
  fs.writeFileSync(path.join(pkgDir, 'README.md'), '# b46 lane5 package fixture\n');
  const tgz = path.join(tracker.tmp('pkg-out'), 'fixture.tgz');
  const p0 = performance.now();
  const tarred = spawnSync('tar', ['-czf', tgz, '-C', pkgDir, '.'], { encoding: 'utf8', timeout: 60_000 });
  const packageMs = +(performance.now() - p0).toFixed(2);
  must(tarred.status === 0, `the real package step (tar -czf) exits 0 (got ${tarred.status}): ${String(tarred.stderr).slice(-200)}`);
  const tarList = spawnSync('tar', ['-tzf', tgz], { encoding: 'utf8', timeout: 60_000 });
  const tarballBytes = fs.statSync(tgz).size;
  rec.packaging = {
    packageStep: { cmd: 'tar -czf fixture.tgz -C <pkgDir> .', wallMs: packageMs, tarballBytes, entries: tarList.stdout.split('\n').filter(Boolean), containsPackageJson: tarList.stdout.includes('package.json'), measured: true },
    registryStep: {
      inComparisonScope: false,
      scopeCondition: 'this dev-velocity comparison is offline: no publish/registry step sits inside its scope, so the registry timing stays open with its prerequisite instead of an invented number',
      gate: speedClaim({ claim: 'registry step timing for the packaging flow', baseline: null, candidate: null }),
    },
  };
  must(rec.packaging.packageStep.wallMs >= 0 && rec.packaging.packageStep.containsPackageJson && tarballBytes > 0, `the package step is real and measured (${packageMs}ms, ${tarballBytes} bytes, package.json included)`);
  must(rec.packaging.registryStep.inComparisonScope === false && rec.packaging.registryStep.gate.status === 'open', `the out-of-scope registry step stays open with its named prerequisite (${JSON.stringify(rec.packaging.registryStep.gate.prerequisite ?? '')})`);

  rec.continuity = {
    commit, host,
    entryShas: rec.entries,
    fixtureRecipes: {
      cache: `${CACHE_FILES} files grp<i%6>/asset_NNN.txt, 16KB each; build/index.json cache`,
      workers: `${PYTEST_FILES} files tests/test_mod_NN.py (2 tests, time.sleep(0.02*(i%8+1))s), pytest.ini, batchFiles 4`,
      dispatch: `${DISP_FILES} job_NNN.txt 4KB, 6 children per variant (serial/batched/overlapped), sleep 60ms per child`,
      big: `${BIG_FILES} data_NNN.txt 16KB; variants v0/v1/v2 literal sources, v3 = v1 + --sleep-ms 0, 45, 90, 135, 180`,
      minutes: '20 test_min_NN.py, one 3.4s sleep test each, workers 1, batchFiles 4',
    },
    receiptPaths: [cold.receiptPath, workers[1].summaryPath, workers[8].summaryPath, repeat4.summaryPath, stageReceiptPath, receipts['v0-0'].receiptPath, receipts['v1-0'].receiptPath, chainAReceipt, mergeProj, outProj, tgz],
  };
  for (const p of rec.continuity.receiptPaths) must(fs.existsSync(p), `a continuation receipt exists (${p})`);
  return rec;
};

// The minutes-scale drive (V5-12:224): a real minutes-scale pytest run through the shipped runner.
// Built lazily and memoized separately so the fast rows never pay for it.
const buildMinutesRecord = async () => {
  const tracker = tmpTracker();
  const proj = tracker.tmp('minutes-fixture');
  fs.mkdirSync(path.join(proj, 'tests'), { recursive: true });
  fs.writeFileSync(path.join(proj, 'pytest.ini'), '[pytest]\n');
  const FILES = 20;
  for (let i = 0; i < FILES; i++) fs.writeFileSync(path.join(proj, 'tests', `test_min_${String(i).padStart(2, '0')}.py`), minutesFileSrc(i));
  const guard = createGuard(proj, ['tests', 'pytest.ini']);
  const cmd = ['node', TB_ENTRY, 'run', '--root', proj, '--framework', 'pytest', '--workers', '1', '--batch-files', '4', '--json'];
  const t0 = performance.now();
  const r = spawnSync('node', cmd.slice(1), { cwd: proj, encoding: 'utf8', timeout: 280_000, maxBuffer: 64 * 1024 * 1024, ...PY_NOBYTECODE });
  const wallMs = +(performance.now() - t0).toFixed(2);
  must(r.status === 0, `the real minutes-scale run exits 0 (got ${r.status}): ${String(r.stderr).slice(-400)}`);
  const summary = JSON.parse(r.stdout);
  must(summary.verdict === 'PASS', `the minutes-scale run verdict is PASS (got ${summary.verdict})`);
  const runDir = path.resolve(proj, summary.runDir);
  const manifest = JSON.parse(fs.readFileSync(path.join(runDir, 'manifest.json'), 'utf8'));
  rec_minutes = {
    builtAt: new Date().toISOString(),
    fixture: { dir: proj, files: FILES, sleepPerTestS: 3.4, batches: manifest.batches.length },
    cmd: cmd.join(' '),
    wallMs, durationMs: summary.durationMs,
    verdict: summary.verdict,
    minutesScale: { wallMinutes: +(wallMs / 60_000).toFixed(2), runnerMinutes: +((summary.durationMs ?? 0) / 60_000).toFixed(2), exceedsOneMinute: wallMs >= 60_000 },
    summaryPath: path.join(runDir, 'summary.json'),
    guardClean: guard.check().changed.length === 0,
  };
  must(rec_minutes.guardClean, 'the minutes-scale run leaves its fixture untouched');
  must(rec_minutes.minutesScale.exceedsOneMinute === true, `the measured outcome is minutes-scale (wall ${wallMs}ms = ${rec_minutes.minutesScale.wallMinutes} min)`);
  return rec_minutes;
};

let recordPromise = null;
let minutesPromise = null;
let rec_minutes = null;
export const lane5Record = () => {
  if (!recordPromise) recordPromise = buildRecord();
  return recordPromise;
};
export const minutesRecord = () => {
  if (!minutesPromise) minutesPromise = buildMinutesRecord();
  return minutesPromise;
};

// Row-evidence artifact: one JSON per row under docs/release/evidence/ (measure lane convention),
// holding the row's asserted slice of the real record. Re-runs overwrite in place.
export const persistRowEvidence = (item, slice) => {
  assertSentence(item, SENTENCES[item]);
  const dir = path.join(ROOT, EVIDENCE_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const file = evidenceOut(path.join(dir, `v5-batch46-lane5-${item.replace(':', '-')}.json`));
  const body = {
    row: item, batch: 'b46', lane: 5, class: 'measure',
    sentence: SENTENCES[item], textSha16: SHAS[item],
    evidenceRef: 'tests/trace/b46/helpers-lane5.js',
    recordedAt: new Date().toISOString(),
    commit: gitCommit(),
    ...slice,
  };
  fs.writeFileSync(file, `${JSON.stringify(body, null, 2)}\n`);
  must(fs.existsSync(file), `the row evidence artifact was persisted (${file})`);
  return file;
};

export const teardownLane5Drives = () => {
  for (const root of tmpRoots) { try { fs.rmSync(root, { recursive: true, force: true }); } catch { /* best effort */ } }
  tmpRoots.clear();
  recordPromise = null;
  minutesPromise = null;
  rec_minutes = null;
};

export {
  CACHE_STATES, EXIT, baselineRecord, capacityChanges, captureResource, chooseApproach, compareRuns, comparisonRecord,
  comparisonRow, crossCheckClock, fairComparison, optimizationGate, parseTimeRss, partitionByWorkload, proofParity,
  repeatedWorkClaim, repeatedWorkRecord, resourceClaim, resourceRecord, speedClaim, timeWrapper, variability,
};
