// Batch 47 lane 1 shared helper — TEST single-workstream lane (V5-17 x20), class=test: each row's
// ledger gap names "Batch 23 re-triage (product, not n/a): no direct test yet — needs <…>" —
// closure = THIS lane's tests are the missing asserting tests. Each driving it() drives a REAL
// entry point (src/cli/commands/memory.js memory v2 lanes incl. real installed-runtime child
// drives, src/core/memory/{store,storeV2,projectIdentity,memoryFreshness,memoryCheck}.js,
// src/core/memory/{migrate,storeBackup}.js recovery lanes, .claude/ukit/runtime/memory-validity.mjs
// anchor store, scripts/bench/{memory-corpus,memory-bench}.mjs measured workload, temp-HOME store,
// mutation journal) and asserts every operative clause of the master sentence.
// NO registry/publish dependence and NO network: every drive is local (temp dirs/HOMEs, local git
// queries only). Nothing here touches npm, docs/release/v5-trace/** (read-only), scripts/**,
// src/** or .claude/** — tests only add files under tests/trace/b47/.
//
// Machinery mirrors tests/trace/b45/helpers-lane1.js + b46/helpers-lane1.js (proven grammar).
// SELF-CONTAINED: imports nothing from b37..b46 or any other lane's helper. Runner: plain node
// test runner (node --test), so tests import node:test / node:assert — NOT vitest. Conventions:
//   - SINGLE-workstream grammar: SENTENCES is keyed by the 3-digit row id ('NNN'); the driving test
//     is it(title('NNN', sentence, drive)) — title byte-checks the sentence against SENTENCES[key]
//     and throws on drift;
//   - SHAS is the textSha16 table copied from /Volumes/KHOA_EXTENAL/ukit-release-tmp/b47/lane1-rows.json;
//     module load hard-asserts sha16(SENTENCES[key]) === SHAS[key] and the LIVE ledger row's textSha
//     for all 20 keys (a drifted table must throw before any test runs);
//   - class=test rows produce NO per-row evidence artifacts (a normal test closure, not a bench) —
//     the assertion IS the closure;
//   - temp project roots / homes are tracked and torn down after each test.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// The lane's real entry points, imported so the tests drive the REAL implementations.
import {
  loadRecordsDetailed, loadRecords, saveRecords, addRecord, updateRecord, getRecord, queryRecords,
  stats,
} from '../../../src/core/memory/storeV2.js';
import { forgetMemoryItem } from '../../../src/core/memory/store.js';
import { createRecord, validateRecord, SCHEMA_VERSION_RECORD, RECORD_TYPES, MAX_EVIDENCE } from '../../../src/core/memory/records.js';
import { resolveProjectIdentity, lookupRegisteredProjectId } from '../../../src/core/memory/projectIdentity.js';
import { resolveRecordFreshness, fileFingerprint, sameWatermark } from '../../../src/core/memory/memoryFreshness.js';
import { mutateMemory } from '../../../src/core/memory/mutateMemory.js';
import { hasSourceEvidence } from '../../../src/core/memory/writeGate.js';
import { resolveEffectiveScope, eligible, POLICY_VERSION } from '../../../src/core/memory/policy.js';
import { search, getContextInjection } from '../../../src/core/memory/retrieval.js';
import { loadBm25Cache, bm25IndexPath, docHash } from '../../../src/core/memory/bm25Cache.js';
import { runMigration, needsMigration } from '../../../src/core/memory/migrate.js';
import { createBackup, restoreBackup, diagnoseStore } from '../../../src/core/memory/storeBackup.js';
import {
  checkMemorySources, formatCheckLine, findNearDuplicate, jaccard,
  RECORD_TEXT_MAX, CORE_MAX_LINES, CORE_MAX_BYTES, CORE_LINE_MAX, DETAIL_BULLET_MAX, CORE_FILE,
} from '../../../src/core/memory/memoryCheck.js';
import { tokenize, parseMarkdownBullets } from '../../../src/core/memory/recallEngine.js';
import {
  withValidity, captureAnchors, loadAnchors, extractAnchors, anchorKey,
  STALE_MARKER, staleSuffix,
} from '../../../.claude/ukit/runtime/memory-validity.mjs';
import { buildRuntimePaths } from '../../../src/core/runtimePaths.js';
import { runMemory } from '../../../src/cli/commands/memory.js';

export {
  loadRecordsDetailed, loadRecords, saveRecords, addRecord, updateRecord, getRecord, queryRecords,
  stats, forgetMemoryItem, createRecord, validateRecord, SCHEMA_VERSION_RECORD, RECORD_TYPES,
  MAX_EVIDENCE, resolveProjectIdentity, lookupRegisteredProjectId, resolveRecordFreshness,
  fileFingerprint, sameWatermark, mutateMemory, hasSourceEvidence, resolveEffectiveScope, eligible,
  POLICY_VERSION, search, getContextInjection, loadBm25Cache, bm25IndexPath, docHash,
  runMigration, needsMigration, createBackup, restoreBackup, diagnoseStore,
  checkMemorySources, formatCheckLine, findNearDuplicate, jaccard,
  RECORD_TEXT_MAX, CORE_MAX_LINES, CORE_MAX_BYTES, CORE_LINE_MAX, DETAIL_BULLET_MAX, CORE_FILE,
  tokenize, parseMarkdownBullets,
  withValidity, captureAnchors, loadAnchors, extractAnchors, anchorKey, STALE_MARKER, staleSuffix,
  buildRuntimePaths, runMemory,
};

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const BATCH = 'b47';
export const LANE = 1;
export const BIN = path.join(ROOT, 'bin', 'ukit');
export const MEMORY_CMD_JS = path.join(ROOT, 'src', 'cli', 'commands', 'memory.js');
export const MEMORY_CORPUS = path.join(ROOT, 'scripts', 'bench', 'memory-corpus.mjs');
export const MEMORY_BENCH = path.join(ROOT, 'scripts', 'bench', 'memory-bench.mjs');
export const PKG_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256Hex = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex');
export const hrNs = () => Number(process.hrtime.bigint());
export const hrMs = (startNs) => Math.round((hrNs() - startNs) / 1e6);

// [GENERATED byte-exact from pool-plan-b47.md lane 1 table + lane1-rows.json + live ledger V5-17]
export const SENTENCES = {
  '158': 'Reuse findings from unchanged evidence when they already establish the real behavior of incremental index build, update, and queries.',
  '160': 'Keep the owner of index performance and correctness responsible for canonical state and permit other roles to contribute scoped evidence.',
  '169': 'Specify how handoff state and original master links hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '170': 'Follow handoff state and original master links from the package or installed entry point to the caller that actually owns the operation.',
  '171': 'Use the repository’s real schema and entry points for task recovery across compaction where their semantics are sufficient.',
  '173': 'Reassess the chosen change for task recovery across compaction if it expands affected callers, supported behavior, or owner authority.',
  '174': 'Scope task recovery across compaction to the smallest actual code or configuration change that fulfills its acceptance contract.',
  '177': 'Define the real ready condition for task recovery across compaction using observable policy, source, and execution state.',
  '188': 'Reuse findings from unchanged evidence when they already establish the real behavior of persistent memory formats and normal ukit update.',
  '190': 'Keep the owner of upgrade and backward compatibility responsible for canonical state and permit other roles to contribute scoped evidence.',
  '193': 'Use actual workflow impact to decide whether extra caching, configuration, or abstraction helps upgrade and backward compatibility.',
  '200': 'Specify how persistent memory formats and normal ukit update hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '219': 'Reuse findings from unchanged evidence when they already establish the real behavior of scoped support digest and authoritative source links.',
  '229': 'Treat mismatched source identity or candidate scope at real user retrieval and measured workload as a condition to reconcile before using the result.',
  '230': 'Specify how real user retrieval and measured workload hands off a verified result or precise outstanding prerequisite to the next real caller.',
  '231': 'Follow real user retrieval and measured workload from the package or installed entry point to the caller that actually owns the operation.',
  '232': 'Use the repository’s real schema and entry points for integrated validation and report where their semantics are sufficient.',
  '233': 'Inspect how real user retrieval and measured workload behaves if input or capability changes between decision and execution.',
  '234': 'Reassess the chosen change for integrated validation and report if it expands affected callers, supported behavior, or owner authority.',
  '235': 'Scope integrated validation and report to the smallest actual code or configuration change that fulfills its acceptance contract.',
};

// textSha16 from the batch 47 lane1-rows.json — asserted at module load and against the live ledger row.
export const SHAS = {
  '158': 'a8faeb56cb9452d2',
  '160': 'b0196af9c9ed6f48',
  '169': '5612cd06cda6f85a',
  '170': 'e3c86dbd510ca8ed',
  '171': '47cb8faef115d051',
  '173': '6aec6b3aee6215ac',
  '174': 'dceb8a518593956a',
  '177': '282b5fac0faa48c1',
  '188': 'f9eb122c96e1e9ea',
  '190': '0fd34d1a7d6e35eb',
  '193': '536678c1ba686e88',
  '200': '9d359aa42eaa65aa',
  '219': '850aae41667fa6d2',
  '229': '331aae134c541155',
  '230': '4141967e17ce1b84',
  '231': '937480499c7497c9',
  '232': '368bfe4cd5bcd77a',
  '233': 'd956e0c1d6f11c73',
  '234': '0673fef0b4f48b0c',
  '235': '90bc0a207d72acb8',
};

// Flip-safe gap ties: every lane row's own recorded ledger gap begins with the re-triage
// no-direct-test directive this lane closes. Asserted only while the row is still partial; a
// flipped row reads done.
export const GAP = Object.fromEntries(Object.keys(SHAS).map((key) => [key, 'no direct test yet']));

// MODULE-LOAD SHA TRIPLE GUARD — throws before any test runs on any drift (helper table vs
// lane-rows sha16 vs the LIVE ledger row's own textSha).
const ledgerCache = new Map();
function ledgerFor(ws) {
  if (!ledgerCache.has(ws)) {
    ledgerCache.set(ws, JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', `${ws}.json`), 'utf8')));
  }
  return ledgerCache.get(ws);
}
if (Object.keys(SENTENCES).length !== 20 || Object.keys(SHAS).length !== 20 || Object.keys(GAP).length !== 20) {
  throw new Error('[b47 lane1] SENTENCES/SHAS/GAP must each hold exactly the 20 lane rows');
}
for (const [key, sha] of Object.entries(SHAS)) {
  const sentence = SENTENCES[key];
  if (typeof sentence !== 'string') throw new Error(`[b47 lane1] no SENTENCES entry keyed '${key}'`);
  const actual = sha16(sentence);
  if (actual !== sha) throw new Error(`[b47 lane1] sha16(SENTENCES['${key}']) = ${actual} but lane1-rows.json textSha16 = ${sha}`);
  const row = ledgerRow(key);
  if (row.textSha !== sha) throw new Error(`[b47 lane1] ledger V5-17:${key} textSha ${row.textSha} != pooled textSha16 ${sha}`);
  if (!GAP[key]) throw new Error(`[b47 lane1] no GAP tie registered for '${key}'`);
}

/** Live ledger row for one row id ('NNN' within the lane's single workstream V5-17) — read-only. */
export function ledgerRow(key) {
  const id = String(key).split(':').pop();
  const row = ledgerFor('V5-17').requirements.find((r) => String(r.id) === String(id));
  if (!row) throw new Error(`[b47 lane1] ledger V5-17 has no row ${id}`);
  return row;
}

/**
 * Byte-guard required by every row: the passed sentence must equal SENTENCES[key] exactly, and the
 * helper's sentence must match the lane-rows textSha16. Throws (never soft-warns).
 */
export function assertSentence(key, sentence) {
  if (SENTENCES[key] === undefined) throw new Error(`[b47 lane1] no SENTENCES entry for '${key}' (table has ${Object.keys(SENTENCES).length} entries)`);
  if (sentence !== SENTENCES[key]) {
    throw new Error(`[b47 lane1] sentence drift for '${key}': passed ${JSON.stringify(sentence)} != SENTENCES ${JSON.stringify(SENTENCES[key])}`);
  }
  if (sha16(SENTENCES[key]) !== SHAS[key]) {
    throw new Error(`[b47 lane1] sha16(SENTENCES['${key}']) ${sha16(SENTENCES[key])} != lane-rows textSha16 ${SHAS[key]}`);
  }
  return SENTENCES[key];
}

/**
 * Row identity against the LIVE ledger (read-only): the ledger row's textSha equals
 * sha16(master sentence) first 16 hex and the lane-rows sha. Flip-safe gap pin: a `partial` row must
 * still carry its hard-coded ledger directive; a `done` row is accepted as closed; any other status
 * hard-errors.
 */
export function expectRowIdentity(key) {
  assertSentence(key, SENTENCES[key]);
  const row = ledgerRow(key);
  if (row.textSha !== sha16(SENTENCES[key])) {
    throw new Error(`[b47 lane1] ledger V5-17:${key} textSha ${row.textSha} != sha16(sentence) ${sha16(SENTENCES[key])}`);
  }
  if (row.textSha !== SHAS[key]) {
    throw new Error(`[b47 lane1] ledger V5-17:${key} textSha ${row.textSha} != lane-rows textSha16 ${SHAS[key]}`);
  }
  if (row.status === 'partial') {
    if (!String(row.gap ?? '').includes(GAP[key])) {
      throw new Error(`[b47 lane1] ledger gap for V5-17:${key} must still carry the directive fragment (status ${row.status})`);
    }
  } else if (row.status !== 'done') {
    throw new Error(`[b47 lane1] V5-17:${key} has unexpected ledger status ${row.status}`);
  }
  return row;
}

// it() title for one row: `[V5-b47-lane1:V5-17:<key>] <exact master sentence> — <drive description>`.
// The sentence argument is byte-checked first (title drift = loud failure, not a silent rename).
export const title = (key, sentence, drive) => `[V5-b47-lane1:V5-17:${key}] ${assertSentence(key, sentence)} — ${drive}`;

// ---------------------------------------------------------------- temp roots / homes

const tracked = [];
export function trackDir(d) { tracked.push(d); return d; }
export function mkTmp(tag) {
  // the system volume can be at capacity (ENOSPC on atomic renames) — UKIT_TEST_TMP keeps drives on a roomier volume
  const base = process.env.UKIT_TEST_TMP || os.tmpdir();
  fs.mkdirSync(base, { recursive: true });
  return trackDir(fs.mkdtempSync(path.join(base, tag)));
}
export function teardownSharedDrives() {
  while (tracked.length) {
    try { fs.rmSync(tracked.pop(), { recursive: true, force: true }); } catch { /* already gone */ }
  }
}

const put = (root, rel, body) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
export { put };
export const writeJsonAt = (root, rel, data) => put(root, rel, JSON.stringify(data, null, 2));

export function snapshotTree(root, skip = []) {
  const out = {};
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (skip.some((s) => r === s || r.startsWith(`${s}/`))) continue;
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) {
        out[r] = sha16(`link:${fs.realpathSync(p)}`);
      } else if (e.isDirectory()) walk(p, r);
      else out[r] = sha16(fs.readFileSync(p));
    }
  };
  walk(root, '');
  return out;
}
export function treeDiff(before, after) {
  const added = Object.keys(after).filter((k) => !(k in before));
  const removed = Object.keys(before).filter((k) => !(k in after));
  const changed = Object.keys(after).filter((k) => k in before && after[k] !== before[k]);
  return { added, removed, changed };
}

// ---------------------------------------------------------------- memory drive conveniences

/** A temp project root + temp HOME pair — every memory drive runs fully inside these. */
export function memoryProject(tag) {
  const root = mkTmp(`${tag}-`);
  const home = mkTmp(`${tag}-home-`);
  return { root, home };
}

export const recordsPathOf = (root) => buildRuntimePaths(root).memoryV2RecordsPath;
export const memoryRootOf = (root) => buildRuntimePaths(root).memoryRoot;
export const memoryRootRel = (root) => path.relative(root, buildRuntimePaths(root).memoryRoot);
export const mutationJournalPathOf = (root) => path.join(buildRuntimePaths(root).memoryV2Dir, 'mutation-journal.json');
export const migrationMarkerPathOf = (root) => path.join(buildRuntimePaths(root).memoryV2Dir, 'migrated-from-v1.json');
export const anchorsPathOf = (root) => path.join(root, '.ukit', 'storage', 'memory', 'v2', 'anchors.json');
export const identityStampPathOf = (root) => path.join(root, '.ukit', 'storage', 'project-identity.json');
export const registryPathOf = (home) => path.join(home, '.ukit', 'storage', 'projects', 'registry.json');

/** Write a file inside the project and return a 'file' evidence entry anchored to its current state. */
export async function fileEvidenceEntry(root, rel, body = 'evidence body for b47 lane1\n') {
  put(root, rel, body);
  const fingerprint = await fileFingerprint(path.join(root, rel));
  // full real evidence schema: kind/locator + observed_at (epoch ms) + trust_tier
  return { kind: 'file', locator: rel, fingerprint, observed_at: Date.now(), trust_tier: 'verified' };
}

/**
 * addRecord through the real storeV2 entry point with the lane's default creator. Input is
 * createRecord-style (camelCase); `projectId`/`evidence` pass through unchanged.
 */
export async function addProjectRecord(root, home, input = {}) {
  const { homeDir, ...rest } = input;
  void homeDir;
  return addRecord(
    root,
    { type: 'project_rule', scope: 'repo', createdBy: 'b47-lane1', ...rest },
    { homeDir: home },
  );
}

/** resolveProjectIdentity with mint (the owner path every canonical identity write goes through). */
export const resolveIdentity = (root, home, opts = {}) => resolveProjectIdentity(root, { homeDir: home, ...opts });

/**
 * search() bound to a project/home pair (the real recall entry point). Records are repo-scoped, so
 * the eligibility policy needs the project binding: when the caller does not pin one explicitly
 * (a caller-passed extra.projectId — including an explicit null for a no-binding probe — always
 * wins and never mints), resolve the project identity once per (root, home) pair and search under
 * it. Re-resolution writes nothing: writeStamp is content-guarded and the registry hit path is
 * read-only, so read-only-surface assertions stay exact.
 */
const searchProjectCache = new Map();
export async function searchMemory(query, root, home, opts = {}) {
  const extra = { ...(opts.extra ?? {}) };
  if (extra.projectId === undefined) {
    const cacheKey = `${root} ${home}`;
    if (!searchProjectCache.has(cacheKey)) {
      searchProjectCache.set(cacheKey, (await resolveIdentity(root, home)).projectId);
    }
    extra.projectId = searchProjectCache.get(cacheKey);
  }
  return search(query, opts.scope ?? 'all', opts.limit ?? 10, {
    projectRoot: root, homeDir: home, ...extra,
  });
}

// ---------------------------------------------------------------- legacy-store seeding (migrate lane)

/**
 * Seed a legacy v1 memory layout at its real runtime paths (.ukit/storage/memory/user.json +
 * projects/*.json) exactly in the shape src/core/memory/migrateMapping.js consumes.
 */
export function seedLegacyStore(root, { updatedAt = 1700000000000 } = {}) {
  const memRoot = memoryRootOf(root);
  put(root, path.join('.ukit', 'storage', 'memory', 'user.json'), JSON.stringify({
    rules: ['Legacy user rule: always run the lane check before shipping (b47 legacy).', 'Legacy user rule: keep release parity across git and npm (b47 legacy).'],
    preferences: { laneDepth: 'targeted' },
    updatedAt,
  }));
  put(root, path.join('.ukit', 'storage', 'memory', 'projects', 'legacy-proj.json'), JSON.stringify({
    id: 'legacy-proj',
    updatedAt,
    conventions: ['Legacy convention: the memory store is the single source for project facts (b47 legacy).'],
    activeRules: ['Legacy active rule: evidence first, then edits (b47 legacy).'],
    decisions: [{ what: 'Legacy decision: incremental index over full rebuilds', why: 'measured reuse wins', when: updatedAt }],
    architecture: 'Legacy architecture note: v2 store under .ukit/storage/memory/v2 (b47 legacy).',
    techStack: ['Legacy tech note: node test runner for the trace lanes (b47 legacy).'],
    patternCandidates: [{ text: 'Legacy pending candidate: digest reuse while sources are unchanged (b47 legacy).', status: 'pending', detectedAt: updatedAt }],
  }));
  return { userFile: path.join(memRoot, 'user.json'), projectFile: path.join(memRoot, 'projects', 'legacy-proj.json') };
}

// ---------------------------------------------------------------- child-process drives

export function runNode(args, { cwd = ROOT, env = {}, timeout = 180000, input = '' } = {}) {
  const childEnv = { ...process.env, ...env };
  // Strip the enclosing runner's child context: a nested `node --test` that inherits
  // NODE_TEST_CONTEXT routes its TAP over the runner IPC instead of stdout — fixture drives
  // (and every other spawned node child) must run standalone.
  delete childEnv.NODE_TEST_CONTEXT;
  const r = spawnSync(process.execPath, args, {
    cwd, env: childEnv, encoding: 'utf8', timeout, maxBuffer: 256 * 1024 * 1024, input,
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}

// The REAL installed CLI: node <repo>/bin/ukit <args> with cwd = the consumer project, HOME = temp.
export function runUkit(args, { cwd, home, env = {}, timeout = 120000 } = {}) {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd, env: { ...process.env, HOME: home, ...env }, encoding: 'utf8', timeout, maxBuffer: 64 * 1024 * 1024, input: '',
  });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '' };
}
