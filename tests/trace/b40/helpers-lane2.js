// @test-size medium
// b40 Lane 2 helpers — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b39 lane-2 continuation (rows 227–352). Report-gap lane: every row's ledger gap family is
// "no recorded evidence artifact yet" — each case closes by PRODUCING the missing artifact
// through the real flow named in its design cell, then asserting the recorded content.
//
// Self-contained per lane: no cross-lane imports, no importing b37/b38/b39 helpers. The b39
// helper LOGIC is reused (never edited): a single-workstream SENTENCES table keyed by the
// 3-digit ledger row id, the title grammar `it(title('NNN', …))`, the per-row identity
// assertion (sha16(master sentence) === pooled plan textSha === ledger textSha — the closure
// bar) and a flip-safe gap tie asserted only while the row is still partial.
//
// b40 addition (per lane brief): the composer `row(id, sentence, drive, fn)` builds the driving
// `it(title('NNN', '<sentence>'))` and THROWS if the sentence argument differs byte-for-byte
// from the SENTENCES entry — the b38/b39 byte-exactness guard, now enforced at composition time.
//
// The lane drives the REAL memory surfaces (every value asserted comes from a real run):
//   - src/core/memory/storeV2.js            canonical storage (records.json v2 document)
//   - src/core/memory/retrieval.js          search + getContextInjection (query/compact lanes)
//   - src/core/memory/bm25Cache.js          the persisted forward index (build/update/invalidate)
//   - src/core/memory/projectIdentity.js    identity registry (owner direction)
//   - src/core/memory/writeGate.js          checkRecordWrite — the real provenance gate
//   - src/core/memory/storeBackup.js        createBackup / diagnoseStore / restoreBackup
//   - src/core/memory/memoryCheckRun.js     the real `ukit memory check` runner
//   - src/core/memory/memoryFreshness.js    fileFingerprint
//   - src/core/memory/store.js              forgetMemoryItem — the real forget lane
//   - .claude/ukit/runtime/memory-freshness.mjs + memory-validity.mjs (shipped runtimes)
//   - src/cli/commands/memory.js            runMemory (the real CLI lanes: v2 list/show, forget)
//   - scripts/bench/memory-corpus.mjs + memory-bench.mjs + memory-ablation.mjs (measured workloads)
//   - template_project/.claude/ukit/runtime/mission/{store,plan,journal}.mjs (task records)
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { it } from 'vitest';

// helpers-lane2.js lives at tests/trace/b40/ → three levels up is the repo root.
export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const WS = 'V5-17';
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so helper checks throw the same way outside a vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b40 lane2 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);

// ---------------------------------------------------------------------------
// The twenty lane-2 master sentences, byte-exact as pooled in b40 (pool-plan-b40.md Lane 2).
// The 16-hex sha256 prefix is what the ledger records per row (PLAN_SHA); all 20 were verified
// against docs/release/v5-trace/V5-17.json AND the b37 master sentences
// (/Volumes/KHOA_EXTENAL/ukit-release-tmp/b37/resolved-sentences.json) before any test was
// written — 20/20 sha-matched against both.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '227': 'Report verified memory behavior and measurements in Vietnamese.',
  '292': 'Treat an effect claimed for freshness and precedence as open until the actual authoritative result can be observed.',
  '294': 'Exercise supersession, source version, and owner direction through a supported runtime boundary with the intended fixture and policy.',
  '295': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along supersession, source version, and owner direction.',
  '299': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect latest valid active decision controls targeted lookup.',
  '300': 'Verify supersession, source version, and owner direction uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '308': 'Capture correct relevant information with bounded reuse and fewer unnecessary reads with a direct reference to the actual observed operation.',
  '312': 'Recheck accepted proof for existing query and compact context construction after a corrective change instead of reusing a result invalidated by that change.',
  '314': 'Reevaluate correct relevant information with bounded reuse and fewer unnecessary reads if material inputs change before final integration.',
  '315': 'Treat an effect claimed for retrieval relevance as open until the actual authoritative result can be observed.',
  '318': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along existing query and compact context construction.',
  '319': 'Keep a missing authentic observation for retrieval relevance visible with an exact prerequisite rather than recording a pass.',
  '328': 'Record any genuinely inapplicable case for forget and index invalidation with its actual scope condition.',
  '329': 'Retain command, evidence owner, and exact resulting status for authorized memory control and derived caches in the existing task record.',
  '332': 'Inspect real case selection and result scope before calling forget and index invalidation verified.',
  '338': 'Treat an effect claimed for forget and index invalidation as open until the actual authoritative result can be observed.',
  '341': '[Verify Index performance and correctness] Prove lower measured overhead with unchanged relevant retrieval fidelity at the actual support level claimed by this workstream.',
  '349': 'Link lower measured overhead with unchanged relevant retrieval fidelity to the exact requirement it can establish and retain any genuine remaining dependency.',
  '351': 'Record any genuinely inapplicable case for index performance and correctness with its actual scope condition.',
  '352': 'Retain command, evidence owner, and exact resulting status for incremental index build, update, and queries in the existing task record.',
};

// Pooled plan textSha per row (b40/lane2-rows.json), byte-exact.
export const PLAN_SHA = {
  '227': '56b47e67ad87042d',
  '292': 'c98b51a3baa5adff',
  '294': '56dc0282047735ef',
  '295': '74f204b5683b5cb6',
  '299': '3904576cf0844418',
  '300': '089f0ecd5d2abc7a',
  '308': '3cba41521d9b35c4',
  '312': '537b77dd4802dc06',
  '314': 'd16e9847329fc97e',
  '315': 'e09b2affadcaf645',
  '318': 'effb027367a4a494',
  '319': 'f21f13329aefb93a',
  '328': 'bbbe87ccb15ab72f',
  '329': 'e39e61f93d959766',
  '332': 'c49f4c24e8a46483',
  '338': '375532c507ecf078',
  '341': '992644969a8ae990',
  '349': 'e51da45905646e74',
  '351': '5e1b036ad361f6a3',
  '352': 'e76168ebdd11d8ba',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names
// the proof shape the lane records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP = {
  '227': 'the Vietnamese final report with measurements',
  '292': 'task record showing the claim open until an authoritative observed result is attached',
  '294': 'test log exercising the runtime boundary with fixture and policy',
  '295': 'scoped fixture tests for mutation, failure injection and recovery',
  '299': 'captured evidence record with candidate, environment, inputs and result',
  '300': 'verification record citing the accepted master revision and candidate scope',
  '308': 'captured evidence record with candidate, environment, inputs and result',
  '312': 're-run verification logs after the corrective change',
  '314': 'updated verification record after material input change',
  '315': 'task record showing the claim open until an authoritative observed result is attached',
  '318': 'scoped fixture tests for mutation, failure injection and recovery',
  '319': 'task record entry listing the missing observation and its prerequisite',
  '328': 'task-record entry with the stated content',
  '329': 'task-record entries with command, evidence owner and status',
  '332': 'verification record listing selected cases and result scope',
  '338': 'task record showing the claim open until an authoritative observed result is attached',
  '341': 'proving lower measured overhead with unchanged',
  '349': 'evidence record linking the proof to the requirement and remaining dependencies',
  '351': 'task-record entry with the stated content',
  '352': 'task-record entries with command, evidence owner and status',
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has(WS)) ledgerCache.set(WS, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${WS}.json`), 'utf8')));
  const req = ledgerCache.get(WS).requirements.find((r) => r.id === id);
  must(req, `ledger row ${WS}:${id} exists in ${TRACE_DIR}/${WS}.json`);
  return req;
};

// b37 title grammar, single workstream: `[V5-17:NNN] <master sentence> — <drive>`.
// BYTE-EXACTNESS GUARD: throws if the sentence argument differs from the SENTENCES entry.
export const title = (id, sentence, drive) => {
  const expected = SENTENCES[id];
  if (typeof expected !== 'string') throw new Error(`b40 lane2: no SENTENCES entry keyed '${id}'`);
  if (sentence !== expected) {
    throw new Error(`b40 lane2 byte-guard: sentence passed for ${WS}:${id} differs from the SENTENCES entry (re-key the table, never weaken the title)`);
  }
  return `[${WS}:${id}] ${expected} — ${drive}`;
};

// The composer: row(id, sentence, drive, fn) === it(title('NNN', '<sentence>'), fn).
export const row = (id, sentence, drive, fn, timeoutMs) => it(title(id, sentence, drive), fn, timeoutMs);

// Per-row identity + flip-safe gap tie, called first inside every driving it():
//  1. sha16(master sentence) === pooled plan textSha === ledger textSha (the closure bar);
//  2. the RUNNING vitest test name carries the `[V5-17:NNN]` prefix + the exact sentence
//     (the ref `it(title('NNN', …))` is byte-bound to the row, not merely present in a file);
//  3. while partial, the ledger gap contains the row's own flip-safe fragment; a flipped row
//     must be `done` (the tie then lives in the committed closure record) — anything else throws.
export const expectRowIdentity = (expect, id) => {
  const rowData = ledgerRow(id);
  const sentence = SENTENCES[id];
  expect(PLAN_SHA[id]).toBe(rowData.textSha);
  expect(sha16(sentence)).toBe(rowData.textSha);
  const name = String(expect.getState().currentTestName || '');
  expect(name).toContain(`[${WS}:${id}]`);
  expect(name).toContain(sentence);
  const fragment = GAP[id];
  must(fragment, `gap tie registered for ${WS}:${id}`);
  if (rowData.status === 'partial') {
    expect(String(rowData.gap)).toContain(fragment);
  } else {
    expect(rowData.status).toBe('done');
  }
  return rowData;
};

// ---------------------------------------------------------------------------
// Temp plumbing: every drive runs in throwaway temp roots/homes (per-test isolation; the
// vitest worker HOME is also a throwaway via tests/setup, and every memory call below passes
// its explicit homeDir). teardownAll runs in afterEach of every lane file.
// ---------------------------------------------------------------------------
const tracked = [];
export const mkTmp = (label) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b40-lane2-${label}-`));
  tracked.push(dir);
  return dir;
};
export const mkHome = (label) => mkTmp(`${label}-home`);
export const teardownAll = () => {
  for (const dir of tracked.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
};

export const MEMORY_CONFIG = {
  memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 400, archiveAfterDays: 30, maxSessions: 20, redactSecrets: true },
  memoryV2: { enabled: true },
};

// A real memory project: package.json (identity alias source), the `.ukit` runtime root the
// CLI gate requires, and a runtime config enabling the memory lanes (the intended policy).
export const mkProject = (label) => {
  const root = mkTmp(label);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: path.basename(root) }));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(MEMORY_CONFIG));
  return root;
};

export const recordsPathOf = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2', 'records.json');
export const bm25IndexPathOf = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'memory', 'bm25-index.json');

// The real CLI lane (src/cli/commands/memory.js runMemory) with console captured — the same
// console-mocking contract as b38/b39 lane helpers, without a vitest import so the helper
// stays plain.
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

// The real worktree commit (source provenance for the verification run logs).
export const gitHead = () => execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// The REAL corpus fixture generator (scripts/bench/memory-corpus.mjs): a deterministic,
// seeded v2 memory corpus (records.json + manifest.json) — the same fixture the measured
// benchmark consumes. Runs as a real child process from the repo root.
export const runCorpusFixture = ({ seed = 20261220, tier = 'small', label = 'corpus' } = {}) => {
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
    cwd: ROOT, encoding: 'utf8', timeout: 180_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`memory-bench.mjs failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  must(fs.existsSync(outPath), `${label}: report.json written`);
  return JSON.parse(fs.readFileSync(outPath, 'utf8'));
};

// Median of a non-empty numeric sample (used by the measured overhead drives).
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
