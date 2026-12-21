// @test-size medium
// b41 Lane 2 helpers — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b40 lane-2 continuation (rows 353–393). Report-gap lane: every row's ledger gap family is
// "no recorded evidence artifact yet" — each case closes by asserting the PRODUCED artifact under
// docs/release/evidence/ (recorded by a real lane-2 drive over the real memory surfaces) AND by
// driving the real surface again live in throwaway temp stores/temp mission runtimes.
//
// Self-contained per lane: no cross-lane imports, no importing b37–b40 helpers. The b40 helper
// LOGIC is reused (never edited): the single-workstream SENTENCES table keyed by the 3-digit
// ledger row id, the title grammar `it(title('NNN', …))`, the per-row identity assertion
// (sha16(master sentence) === pooled plan textSha === ledger textSha — the closure bar) and a
// flip-safe gap tie asserted only while the row is still partial. NO row() composer — the tests
// call it(title('NNN', SENTENCES['NNN'], 'driven: …'), fn) directly, like b40 lanes 1/3-8.
//
// RUNNER CONTRACT: the b41 verification gate runs `node --test tests/trace/b41/lane2-*.test.js`,
// so the runner is chosen by environment — under vitest (repo default / audit discover) the
// vitest `it` is used, otherwise `node:test`. Assertions are plain (node:assert-grade throws in
// `must`), so they behave identically under both runners. Per-test temp cleanup is a try/finally
// teardown in every driving test — no runner-hook dependency.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// helpers-lane2.js lives at tests/trace/b41/ → three levels up is the repo root.
export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const WS = 'V5-17';
export const TRACE_DIR = 'docs/release/v5-trace';
export const EVID_DIR = 'docs/release/evidence';

// Plain assertion so helper checks throw identically under vitest and node --test.
export const must = (cond, label) => { if (!cond) throw new Error(`b41 lane2 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);

// ---------------------------------------------------------------------------
// The twenty lane-2 master sentences, byte-exact as pooled in b41 (pool-plan-b41.md Lane 2).
// The 16-hex sha256 prefix is what the ledger records per row (textSha); all 20 were verified
// against docs/release/v5-trace/V5-17.json AND b41/lane2-rows.json before any test was written
// — 20/20 sha-matched against both.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '353': 'Reconcile receipt, actual result, and requested scope before finalizing index performance and correctness.',
  '354': 'Capture lower measured overhead with unchanged relevant retrieval fidelity with a direct reference to the actual observed operation.',
  '355': 'Inspect real case selection and result scope before calling index performance and correctness verified.',
  '360': 'Reevaluate lower measured overhead with unchanged relevant retrieval fidelity if material inputs change before final integration.',
  '361': '[Verify Task recovery across compaction] Prove durable relevant scope restores under the same authorized task at the actual support level claimed by this workstream.',
  '362': 'Compact or reconnect an active task on a supported path.',
  '368': 'Record the expected observation for task recovery across compaction before inspecting its output.',
  '370': 'Verify that the chosen implementation of task recovery across compaction respects concrete project, owner, and operation limits.',
  '371': 'Verify actual caller resolution and artifact version before treating durable relevant scope restores under the same authorized task as installed-consumer evidence.',
  '372': 'Link durable relevant scope restores under the same authorized task to the exact requirement it can establish and retain any genuine remaining dependency.',
  '374': 'Record any genuinely inapplicable case for task recovery across compaction with its actual scope condition.',
  '375': 'Retain command, evidence owner, and exact resulting status for handoff state and original master links in the existing task record.',
  '376': 'Reconcile receipt, actual result, and requested scope before finalizing task recovery across compaction.',
  '377': 'Capture durable relevant scope restores under the same authorized task with a direct reference to the actual observed operation.',
  '378': 'Inspect real case selection and result scope before calling task recovery across compaction verified.',
  '381': '[Verify Upgrade and backward compatibility] Prove preserved authorized knowledge and current retrieval after migration at the actual support level claimed by this workstream.',
  '389': 'Compare any reported time or resource effect for upgrade and backward compatibility against an equivalent representative workload.',
  '390': 'Make the boundaries of platform, mode, configuration, and policy coverage explicit for preserved authorized knowledge and current retrieval after migration.',
  '391': 'Record the expected observation for upgrade and backward compatibility before inspecting its output.',
  '393': 'Verify that the chosen implementation of upgrade and backward compatibility respects concrete project, owner, and operation limits.',
};

// Pooled plan textSha per row (b41/lane2-rows.json), byte-exact.
export const PLAN_SHA = {
  '353': '9b2b037b018620b5',
  '354': 'f4d73bfbb8754507',
  '355': 'dc496e1d895acef2',
  '360': '36cbd371eb039110',
  '361': '1485a6ae8b7c83db',
  '362': 'e5dba833e572286c',
  '368': '33be132a87536069',
  '370': '0e43290b6beab9bf',
  '371': '1469154d721143fc',
  '372': 'fb2901ce68e5e4b2',
  '374': '4773dba2d0bcb838',
  '375': 'd44c55382dc537cf',
  '376': 'ce0c75911770dbff',
  '377': '117e8c90447b7cdd',
  '378': 'f46021345c0a9897',
  '381': 'f29bde38a70c9db3',
  '389': '67e61e34ef2b479c',
  '390': '93bb10178ba05000',
  '391': 'c0588d38b612e8df',
  '393': 'f75345df3e20fd61',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names
// the proof shape the lane records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed artifact.
export const GAP = {
  '353': 'task record reconciling receipt, result and scope',
  '354': 'captured evidence record with candidate, environment, inputs and result',
  '355': 'verification record listing selected cases and result scope',
  '360': 'updated verification record after material input change',
  '361': 'Verification evidence (test/run output) proving durable relevant scope restores under the same authorized task',
  '362': 'recorded compaction/reconnect run with restored scope',
  '368': 'task-record entry with the stated content',
  '370': 'verification record checking the limits',
  '371': 'installed-consumer evidence citing resolved caller and artifact version',
  '372': 'evidence record linking the proof to the requirement and remaining dependencies',
  '374': 'task-record entry with the stated content',
  '375': 'task-record entries with command, evidence owner and status',
  '376': 'task record reconciling receipt, result and scope',
  '377': 'captured evidence record with candidate, environment, inputs and result',
  '378': 'verification record listing selected cases and result scope',
  '381': 'Verification evidence (test/run output) proving preserved authorized knowledge and',
  '389': 'comparison record (baseline vs candidate / intended vs observed) at equivalent workload',
  '390': 'report section stating platform/mode/config/policy coverage',
  '391': 'task-record entry with the stated content',
  '393': 'verification record checking the limits',
};

// The long-lived evidence artifacts the rows close against (recorded by the real b41 lane-2
// drive over temp HOME stores / temp mission runtimes / real CLI + migration + corpus + bench).
export const ARTIFACTS = {
  indexReconcile: 'v5-17-b41-index-reconcile-2026-12-21.json',       // rows 353, 354, 355, 360
  taskRecovery: 'v5-17-b41-task-recovery-compaction-2026-12-21.json', // rows 361..378 (compaction cluster)
  handoffStatus: 'v5-17-b41-handoff-status-2026-12-21.json',          // row 375
  upgradeCompat: 'v5-17-b41-upgrade-compat-2026-12-21.json',          // rows 381, 389, 390, 391, 393
};

const artifactCache = new Map();
// Load (and cache) one evidence artifact; throws when it does not exist or does not parse.
export const artifactOf = (name) => {
  if (!artifactCache.has(name)) {
    const file = path.join(ROOT, EVID_DIR, name);
    must(fs.existsSync(file), `evidence artifact exists: ${EVID_DIR}/${name}`);
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    must(parsed && parsed.schemaVersion === 1, `${name}: parses as a schemaVersion 1 artifact`);
    must(parsed.workstream === WS && parsed.batch === 'b41' && parsed.lane === 2, `${name}: V5-17 b41 lane-2 provenance`);
    must(parsed.generatedAt && parsed.worktree?.head, `${name}: records generatedAt + worktree head`);
    artifactCache.set(name, parsed);
  }
  return artifactCache.get(name);
};
// The row's recorded section inside an artifact — throws when the row is not recorded there.
export const recordedRow = (artifactName, id) => {
  const a = artifactOf(artifactName);
  const row = a.rows?.[id];
  must(row, `${artifactName} records row ${WS}:${id}`);
  must(row.requirement === `${WS}:${id}`, `${artifactName}:${id} requirement field bound to ${WS}:${id}`);
  must(row.sentence === SENTENCES[id], `${artifactName}:${id} records the exact master sentence`);
  return row;
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has(WS)) ledgerCache.set(WS, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${WS}.json`), 'utf8')));
  const req = ledgerCache.get(WS).requirements.find((r) => r.id === id);
  must(req, `ledger row ${WS}:${id} exists in ${TRACE_DIR}/${WS}.json`);
  return req;
};

// BYTE-GUARD: throws unless the passed sentence is byte-identical to the SENTENCES entry, and
// re-checks the pooled textSha binding (sha16(SENTENCES[id]) === lane2-rows.json textSha).
export const assertSentence = (id, sentence) => {
  const expected = SENTENCES[id];
  if (typeof expected !== 'string') throw new Error(`b41 lane2: no SENTENCES entry keyed '${id}' (table must hold exactly the 20 lane rows)`);
  if (sentence !== expected) {
    throw new Error(`b41 lane2 byte-guard: sentence passed for ${WS}:${id} differs from the SENTENCES entry (re-key the table, never weaken the title)`);
  }
  const pooled = PLAN_SHA[id];
  must(typeof pooled === 'string' && pooled.length === 16, `b41 lane2: PLAN_SHA entry keyed '${id}'`);
  const actual = sha16(expected);
  if (actual !== pooled) {
    throw new Error(`b41 lane2 sha16-guard: sha16(SENTENCES['${id}']) = ${actual} but lane2-rows.json textSha16 = ${pooled}`);
  }
  return expected;
};

// b37/b40 title grammar, single workstream: `[V5-17:NNN] <master sentence> — <drive>`.
export const title = (id, sentence, drive) => `[${WS}:${id}] ${assertSentence(id, sentence)} — ${drive}`;

// Per-row identity + flip-safe gap tie, called first inside every driving it():
//  1. sha16(master sentence) === pooled plan textSha === ledger textSha (the closure bar);
//  2. while partial, the ledger gap contains the row's own flip-safe fragment; a flipped row
//     must be `done` (the tie then lives in the committed evidence artifact) — anything else throws.
export const expectRowIdentity = (id) => {
  const rowData = ledgerRow(id);
  const sentence = assertSentence(id, SENTENCES[id]);
  must(sha16(sentence) === rowData.textSha, `${WS}:${id}: sha16(master sentence) === ledger textSha`);
  must(PLAN_SHA[id] === rowData.textSha, `${WS}:${id}: pooled plan textSha === ledger textSha`);
  const fragment = GAP[id];
  must(fragment, `gap tie registered for ${WS}:${id}`);
  if (rowData.status === 'partial') {
    must(String(rowData.gap).includes(fragment), `${WS}:${id}: ledger gap carries the row's flip-safe fragment while partial`);
  } else {
    must(rowData.status === 'done', `${WS}:${id}: flipped rows must be done, got ${rowData.status}`);
  }
  return rowData;
};

// ---------------------------------------------------------------------------
// Temp plumbing: every drive runs in throwaway temp roots/homes under os.tmpdir(); cleanup is
// the per-test try/finally teardownAll() call — no runner-hook dependency.
// ---------------------------------------------------------------------------
const tracked = [];
export const mkTmp = (label) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b41-lane2-${label}-`));
  tracked.push(dir);
  return dir;
};
export const mkHome = (label) => mkTmp(`${label}-home`);
export const teardownAll = () => {
  for (const dir of tracked.splice(0)) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* best effort */ } }
};

export const MEMORY_CONFIG = {
  memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
  memoryV2: { enabled: true },
};

// A real memory project: package.json (identity alias source), the `.ukit` runtime root the CLI
// gate requires, and a runtime config enabling the memory lanes (the intended policy).
export const mkProject = (label) => {
  const root = mkTmp(label);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: path.basename(root) }));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(MEMORY_CONFIG));
  return root;
};

export const recordsPathOf = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2', 'records.json');

// The real CLI lane (src/cli/commands/memory.js runMemory) with console captured.
export const runMemoryCli = async (projectRoot, homeDir, argv) => {
  const lines = [];
  const orig = { log: console.log, warn: console.warn, error: console.error };
  console.log = (...a) => lines.push(a.map(String).join(' '));
  console.warn = (...a) => lines.push(a.map(String).join(' '));
  console.error = (...a) => lines.push(a.map(String).join(' '));
  try {
    const { runMemory } = await import(new URL('../../../src/cli/commands/memory.js', import.meta.url).href);
    await runMemory({ projectRoot, homeDir, argv });
  } finally {
    console.log = orig.log; console.warn = orig.warn; console.error = orig.error;
  }
  return lines.join('\n');
};

// The real worktree commit (source provenance recorded in the artifacts).
export const gitHead = () => execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// The REAL corpus fixture generator (scripts/bench/memory-corpus.mjs) as a child process.
export const runCorpusFixture = ({ seed = 20261221, tier = 'small', label = 'corpus' } = {}) => {
  const dir = mkTmp(label);
  const out = path.join(dir, 'corpus');
  const r = spawnSync(process.execPath, ['scripts/bench/memory-corpus.mjs', '--out', out, '--tier', tier, '--seed', String(seed)], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`memory-corpus.mjs failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  const manifest = JSON.parse(fs.readFileSync(path.join(out, 'manifest.json'), 'utf8'));
  return { dir, out, seed, tier, recordsPath: path.join(out, 'records.json'), manifest };
};

// The REAL measured-workload runner (scripts/bench/memory-bench.mjs) over a corpus fixture.
export const runMemoryBench = ({ fixtureRoot, outPath, runs = 2, variants = 'lexical', surfaces = 'inproc', label = 'bench' } = {}) => {
  const r = spawnSync(process.execPath, [
    'scripts/bench/memory-bench.mjs', '--fixture-root', fixtureRoot, '--out', outPath,
    '--runs', String(runs), '--variants', variants, '--surfaces', surfaces,
  ], {
    cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`memory-bench.mjs failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  must(fs.existsSync(outPath), `${label}: report.json written`);
  return JSON.parse(fs.readFileSync(outPath, 'utf8'));
};

// Median of a non-empty numeric sample.
export const median = (xs) => {
  must(Array.isArray(xs) && xs.length > 0, 'median: non-empty sample');
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

// The mission plan fold truncates evidence/blocker text at 240 chars (plan.mjs clean()). Every
// recorded artifact in this lane asserts its recorded content — so a silently truncated summary
// would fake a pass. Guard: the summary must FIT before it is recorded.
export const assertSummaryFits = (s) => {
  must(String(s).length <= 240, `recorded summary exceeds the task-record 240-char fold limit (${String(s).length} chars) — split the artifact instead of truncating evidence`);
  return String(s).replace(/\s+/g, ' ').trim(); // the fold stores single-line text
};

// ---------------------------------------------------------------------------
// Runner choice: under vitest (repo default `vitest run`, audit discover) use the vitest it;
// under `node --test` (the b41 lane gate) use node:test. The b40 call grammar it(name, fn,
// timeout) is normalized: node:test takes an options object, vitest takes a bare number.
// ---------------------------------------------------------------------------
const isVitestWorker = process.env.VITEST_POOL_ID !== undefined || process.env.VITEST_WORKER_ID !== undefined;

let itImpl;
if (isVitestWorker) {
  const vitest = await import('vitest');
  itImpl = (name, fn, timeoutMs) => vitest.it(name, fn, timeoutMs);
} else {
  const nodeTest = await import('node:test');
  itImpl = (name, fn, timeoutMs) => nodeTest.it(name, { timeout: timeoutMs }, fn);
}
export const it = itImpl;
export const describe = isVitestWorker ? (await import('vitest')).describe : (await import('node:test')).describe;
