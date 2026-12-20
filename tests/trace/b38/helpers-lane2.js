// @test-size small
// b38 Lane 2 helpers — V5-17 trustworthy-memory recorded evidence artifacts (class=report).
//
// Self-contained per lane: no cross-lane imports, no importing b37 helpers. The b37 helper
// LOGIC is reused (never edited): a single-workstream SENTENCES table keyed by the 3-digit
// ledger row id, the title grammar `it(title('NNN', drive))`, the per-row identity assertion
// (sha16(master sentence) === pooled plan textSha === ledger textSha — the closure bar) and a
// flip-safe gap tie asserted only while the row is still partial.
//
// The lane drives the REAL memory surfaces (every value asserted comes from a real run):
//   - src/core/memory/storeV2.js        canonical storage (records.json v2 document)
//   - src/core/memory/retrieval.js      search + getContextInjection (read/compact lanes)
//   - src/core/memory/memoryFreshness.js and .claude/ukit/runtime/memory-freshness.mjs
//   - src/core/memory/bm25Cache.js      the derived BM25 forward index (V5-17 primitive)
//   - src/core/memory/migrate.js        v1→v2 store migration through the normal update path
//   - src/core/memory/store.js          forgetMemoryItem (authorized memory control)
//   - src/cli/commands/memory.js        runMemory (the real CLI lanes: v2 list/show, forget)
//   - template_project/.claude/ukit/runtime/mission/{journal,checkpoint,restore,plan}.mjs
//   - scripts/bench/memory-gold-validity.mjs + scripts/bench/speed-compare.mjs gates
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// helpers-lane2.js lives at tests/trace/b38/ → three levels up is the repo root.
export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const WS = 'V5-17';
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so helper checks throw the same way outside a vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b38 lane2 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);

// ---------------------------------------------------------------------------
// The twenty lane-2 master sentences, byte-exact as pooled in b38 (pool-plan-b38.md Lane 2).
// The 16-hex sha256 prefix is what the ledger records per row (PLAN_SHA); both were verified
// against docs/release/v5-trace/V5-17.json before any test was written.
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '041': '[Implement Memory ownership and source] Establish the current implementation and expected effect of canonical storage, write, read, and retrieval paths.',
  '054': 'Keep enough exact evidence for another authorized session to continue memory ownership and source from current state.',
  '061': '[Implement Project move and clone separation] Establish the current implementation and expected effect of project identity and supported relocation.',
  '081': '[Implement Freshness and precedence] Establish the current implementation and expected effect of supersession, source version, and owner direction.',
  '098': 'Retain explicit requirement and scope references while changing supersession, source version, and owner direction.',
  '101': '[Implement Retrieval relevance] Establish the current implementation and expected effect of existing query and compact context construction.',
  '115': 'Keep enough exact evidence for another authorized session to continue retrieval relevance from current state.',
  '121': '[Implement Forget and index invalidation] Establish the current implementation and expected effect of authorized memory control and derived caches.',
  '128': 'Retain explicit requirement and scope references while changing authorized memory control and derived caches.',
  '141': '[Implement Index performance and correctness] Establish the current implementation and expected effect of incremental index build, update, and queries.',
  '152': 'Record the actual trigger, input representation, return value, and side effects that affect index performance and correctness.',
  '153': 'Establish lower measured overhead with unchanged relevant retrieval fidelity as observable proof for this workstream on the candidate it affects.',
  '155': 'Use a credible measured comparison when selecting a new primitive for incremental index build, update, and queries.',
  '159': 'Retain explicit requirement and scope references while changing incremental index build, update, and queries.',
  '161': '[Implement Task recovery across compaction] Establish the current implementation and expected effect of handoff state and original master links.',
  '176': 'Keep enough exact evidence for another authorized session to continue task recovery across compaction from current state.',
  '181': '[Implement Upgrade and backward compatibility] Establish the current implementation and expected effect of persistent memory formats and normal ukit update.',
  '195': 'Verify which component owns the persistent or externally visible effect along persistent memory formats and normal ukit update.',
  '216': 'Use a credible measured comparison when selecting a new primitive for scoped support digest and authoritative source links.',
  '220': 'Retain explicit requirement and scope references while changing scoped support digest and authoritative source links.',
};

// Pooled plan textSha per row (lane2-rows.json), byte-exact.
export const PLAN_SHA = {
  '041': 'c82f01a11298c5e8',
  '054': 'ee08231880d242b4',
  '061': 'd3e85098c5fc3e5b',
  '081': '0f24eb1bd6dd307b',
  '098': 'e387c36298adb462',
  '101': '795dd8ab7910ebb5',
  '115': '8fd3ae386c71beb2',
  '121': 'db83fbfb7e4a6645',
  '128': 'c49ad9b2b4ab0d8d',
  '141': '0c7ccf5925d7d0c3',
  '152': 'd3f2fd81bf098fd0',
  '153': '3e13af4f09894d80',
  '155': '4201fc9c68093f74',
  '159': 'ce894de4c1acc797',
  '161': '26b6a4f273bec31d',
  '176': '21cb903f17a327fd',
  '181': '445acccbdecff8ef',
  '195': 'fbc7c2bb642330b7',
  '216': 'dad4c86eee9bcf8d',
  '220': '2a6211ced0cdfbea',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names
// the proof shape the lane records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP = {
  '041': 'A recorded baseline describing the current implementation and the expected effect for Memory ownership and source (canonical storage, write, read, and retrieval paths)',
  '054': 'persisted task/handoff state sufficient for another session to continue',
  '061': 'A recorded baseline describing the current implementation and the expected effect for Project move and clone separation (project identity and supported relocation)',
  '081': 'A recorded baseline describing the current implementation and the expected effect for Freshness and precedence (supersession, source version, and owner direction)',
  '098': 'commits/task record linking each change to its requirement ID and scope',
  '101': 'A recorded baseline describing the current implementation and the expected effect for Retrieval relevance (existing query and compact context construction)',
  '115': 'persisted task/handoff state sufficient for another session to continue',
  '121': 'A recorded baseline describing the current implementation and the expected effect for Forget and index invalidation (authorized memory control and derived caches)',
  '128': 'commits/task record linking each change to its requirement ID and scope',
  '141': 'A recorded baseline describing the current implementation and the expected effect for Index performance and correctness (incremental index build, update, and queries)',
  '152': 'recorded trace of trigger/input/return/side effects in the task evidence',
  '153': 'measured benchmark/fidelity evidence on the affected candidate',
  '155': 'benchmark comparison record justifying any new primitive',
  '159': 'commits/task record linking each change to its requirement ID and scope',
  '161': 'A recorded baseline describing the current implementation and the expected effect for Task recovery across compaction (handoff state and original master links)',
  '176': 'persisted task/handoff state sufficient for another session to continue',
  '181': 'A recorded baseline describing the current implementation and the expected effect for Upgrade and backward compatibility (persistent memory formats and normal ukit update)',
  '195': 'A recorded owner-component mapping for the persistent/externally visible effects of persistent memory formats and normal ukit update',
  '216': 'benchmark comparison record justifying any new primitive',
  '220': 'commits/task record linking each change to its requirement ID and scope',
};

const ledgerCache = new Map();
export const ledgerRow = (id) => {
  if (!ledgerCache.has(WS)) ledgerCache.set(WS, JSON.parse(fs.readFileSync(path.join(ROOT, TRACE_DIR, `${WS}.json`), 'utf8')));
  const req = ledgerCache.get(WS).requirements.find((r) => r.id === id);
  must(req, `ledger row ${WS}:${id} exists in ${TRACE_DIR}/${WS}.json`);
  return req;
};

// b37 title grammar, single workstream: `[V5-17:NNN] <master sentence> — <drive>`.
export const title = (id, drive) => `[${WS}:${id}] ${SENTENCES[id]} — ${drive}`;

// Per-row identity + flip-safe gap tie, called first inside every driving it():
//  1. sha16(master sentence) === pooled plan textSha === ledger textSha (the closure bar);
//  2. the RUNNING vitest test name carries the `[V5-17:NNN]` prefix + the exact sentence
//     (the ref `it(title('NNN', …))` is byte-bound to the row, not merely present in a file);
//  3. while partial, the ledger gap contains the row's own flip-safe fragment; a flipped row
//     must be `done` (the tie then lives in the committed closure record) — anything else throws.
export const expectRowIdentity = (expect, id) => {
  const row = ledgerRow(id);
  const sentence = SENTENCES[id];
  expect(PLAN_SHA[id]).toBe(row.textSha);
  expect(sha16(sentence)).toBe(row.textSha);
  const name = String(expect.getState().currentTestName || '');
  expect(name).toContain(`[${WS}:${id}]`);
  expect(name).toContain(sentence);
  const fragment = GAP[id];
  must(fragment, `gap tie registered for ${WS}:${id}`);
  if (row.status === 'partial') {
    expect(String(row.gap)).toContain(fragment);
  } else {
    expect(row.status).toBe('done');
  }
  return row;
};

// ---------------------------------------------------------------------------
// Temp plumbing: every drive runs in throwaway temp roots/homes (per-test isolation; the
// vitest worker HOME is also a throwaway via tests/setup, and every memory call below passes
// its explicit homeDir). teardownAll runs in afterEach of both lane files.
// ---------------------------------------------------------------------------
const tracked = [];
export const mkTmp = (label) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b38-${label}-`));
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
// CLI gate requires, and a runtime config enabling the memory lanes.
export const mkProject = (label) => {
  const root = mkTmp(label);
  fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: path.basename(root) }));
  fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), JSON.stringify(MEMORY_CONFIG));
  return root;
};

export const recordsPathOf = (projectRoot) => path.join(projectRoot, '.ukit', 'storage', 'memory', 'v2', 'records.json');

// The real CLI lane (src/cli/commands/memory.js runMemory) with console captured — the same
// console-mocking contract as tests/memory/w92Harness.js, without a vitest import so the
// helper stays plain.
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

// A "fresh authorized session" is a REAL separate node process reading the same store from
// disk (no shared in-memory state with this test process).
export const runNodeChild = (driver, env = {}, { timeoutMs = 60_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the lane-2 child failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  return JSON.parse(r.stdout);
};
