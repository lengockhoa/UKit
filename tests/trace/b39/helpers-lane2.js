// @test-size small
// b39 Lane 2 helpers — V5-17 trustworthy-memory recorded evidence artifacts (class=report),
// the b38 lane-2 continuation (rows 221–301).
//
// Self-contained per lane: no cross-lane imports, no importing b37/b38 helpers. The b37/b38
// helper LOGIC is reused (never edited): a single-workstream SENTENCES table keyed by the
// 3-digit ledger row id, the title grammar `it(title('NNN', drive))`, the per-row identity
// assertion (sha16(master sentence) === pooled plan textSha === ledger textSha — the closure
// bar) and a flip-safe gap tie asserted only while the row is still partial.
//
// The lane drives the REAL memory surfaces (every value asserted comes from a real run):
//   - src/core/memory/storeV2.js            canonical storage (records.json v2 document)
//   - src/core/memory/retrieval.js          search + getContextInjection (read/compact lanes)
//   - src/core/memory/projectIdentity.js    identity registry + repo-local stamp (relocation)
//   - src/core/memory/writeGate.js          checkRecordWrite — the real provenance gate
//   - src/core/memory/storeBackup.js        createBackup / diagnoseStore / restoreBackup
//   - src/core/memory/memoryCheckRun.js     the real `ukit memory check` runner
//   - src/core/memory/memoryFreshness.js    fileFingerprint
//   - .claude/ukit/runtime/memory-freshness.mjs + memory-validity.mjs (shipped runtimes)
//   - src/cli/commands/memory.js            runMemory (the real CLI lanes: v2 list/show, forget)
//   - scripts/bench/memory-corpus.mjs + memory-bench.mjs (the measured corpus fixtures)
//   - template_project/.claude/ukit/runtime/mission/{store,plan,journal,checkpoint}.mjs
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// helpers-lane2.js lives at tests/trace/b39/ → three levels up is the repo root.
export const ROOT = path.resolve(import.meta.dirname, '../../..');
export const WS = 'V5-17';
export const TRACE_DIR = 'docs/release/v5-trace';

// Plain assertion (not vitest expect) so helper checks throw the same way outside a vitest worker.
export const must = (cond, label) => { if (!cond) throw new Error(`b39 lane2 assertion failed: ${label}`); };

export const sha16 = (s) => createHash('sha256').update(String(s), 'utf8').digest('hex').slice(0, 16);
export const sha256Bytes = (buf) => createHash('sha256').update(buf).digest('hex');

// ---------------------------------------------------------------------------
// The twenty lane-2 master sentences, byte-exact as pooled in b39 (pool-plan-b39.md Lane 2).
// The 16-hex sha256 prefix is what the ledger records per row (PLAN_SHA); both were verified
// against docs/release/v5-trace/V5-17.json before any test was written (20/20 sha-matched).
// ---------------------------------------------------------------------------
export const SENTENCES = {
  '221': '[Implement Integrated validation and report] Establish the current implementation and expected effect of real user retrieval and measured workload.',
  '226': 'Recheck exact final candidate after integration.',
  '228': 'Confirm what could invalidate trustworthy current memory proves preserved scope and lower overhead where claimed after a candidate, requirement, or environment change.',
  '237': 'Keep enough exact evidence for another authorized session to continue integrated validation and report from current state.',
  '241': '[Verify Memory ownership and source] Prove every consequential item carries traceable scope and provenance at the actual support level claimed by this workstream.',
  '249': 'Use authorized scoped test fixtures for mutation, failure injection, or recovery along canonical storage, write, read, and retrieval paths.',
  '250': 'Keep a missing authentic observation for memory ownership and source visible with an exact prerequisite rather than recording a pass.',
  '253': 'Capture actual candidate, host or environment, inputs, and terminal result when they affect every consequential item carries traceable scope and provenance.',
  '254': 'Verify canonical storage, write, read, and retrieval paths uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '255': 'Confirm affected dependents are verified before accepting every consequential item carries traceable scope and provenance on the integrated result.',
  '256': 'Use a discriminating condition that would fail if memory ownership and source were only partially implemented.',
  '258': 'Verify that logs, plans, or unsupported predictions are not used in place of every consequential item carries traceable scope and provenance.',
  '259': 'Distinguish supported live observation from controlled replay when reporting every consequential item carries traceable scope and provenance.',
  '260': 'Compare any reported time or resource effect for memory ownership and source against an equivalent representative workload.',
  '268': 'Reevaluate same project recovers allowed data while distinct copy stays separate if material inputs change before final integration.',
  '269': 'Treat an effect claimed for project move and clone separation as open until the actual authoritative result can be observed.',
  '277': 'Verify project identity and supported relocation uses the actual accepted master revision and compatible source or artifact scope where relevant.',
  '278': 'Confirm affected dependents are verified before accepting same project recovers allowed data while distinct copy stays separate on the integrated result.',
  '289': 'Recheck accepted proof for supersession, source version, and owner direction after a corrective change instead of reusing a result invalidated by that change.',
  '301': '[Verify Retrieval relevance] Prove correct relevant information with bounded reuse and fewer unnecessary reads at the actual support level claimed by this workstream.',
};

// Pooled plan textSha per row (lane2-rows.json), byte-exact.
export const PLAN_SHA = {
  '221': '0a7e1575f6667920',
  '226': '1f32392c9c4e347d',
  '228': '0f7a6dac1b55ac13',
  '237': '7d2bf8e4a770e23c',
  '241': 'c2605f91527eb674',
  '249': '4701969fc836f1ee',
  '250': '4f9c42ad058c26e8',
  '253': '13514c7634cb78e7',
  '254': 'bc9c81001e109a72',
  '255': '227dde92944bd9a7',
  '256': '82b6995d3f6db7e4',
  '258': '4e26c7cf3f1a745c',
  '259': '002580cd84a6517e',
  '260': '4fe21c6e515d2d8d',
  '268': 'd56efdee6d9495cf',
  '269': 'ea89cc4174dc3b03',
  '277': '64ff2ff492112a85',
  '278': '4e632590f70d7f9a',
  '289': 'd4abc5580ec8462d',
  '301': '954a19583cf4ddae',
};

// Flip-safe gap ties: the exact fragment of the row's OWN recorded ledger gap text that names
// the proof shape the lane records. Asserted ONLY while the row is still partial — once the
// auditor-gated apply script flips the row, the tie is carried by the committed closure record.
export const GAP = {
  '221': 'A recorded baseline describing the current implementation and the expected effect for Integrated validation and report (real user retrieval and measured workload)',
  '226': 'verification run log bound to the final candidate commit',
  '228': 'recorded invalidation conditions attached to the proof',
  '237': 'persisted task/handoff state sufficient for another session to continue',
  '241': 'Verification evidence (test/run output) proving every consequential item carries traceable scope and provenance',
  '249': 'scoped fixture tests for mutation, failure injection and recovery',
  '250': 'task record entry listing the missing observation and its prerequisite',
  '253': 'captured evidence record with candidate, environment, inputs and result',
  '254': 'verification record citing the accepted master revision and candidate scope',
  '255': 'dependent test results on the integrated candidate',
  '256': 'test that fails when the feature is only partially implemented',
  '258': 'observed-run evidence (not logs or plans) backing the claim',
  '259': 'evidence report with live vs replay/fixture labels',
  '260': 'comparison record (baseline vs candidate / intended vs observed) at equivalent workload',
  '268': 'updated verification record after material input change',
  '269': 'task record showing the claim open until an authoritative observed result is attached',
  '277': 'verification record citing the accepted master revision and candidate scope',
  '278': 'dependent test results on the integrated candidate',
  '289': 're-run verification logs after the corrective change',
  '301': 'Verification evidence (test/run output) proving correct relevant information with bounded reuse and fewer unnecessary reads',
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-b39-lane2-${label}-`));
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
// console-mocking contract as b38/b37 lane helpers, without a vitest import so the helper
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

// A "fresh authorized session" is a REAL separate node process reading the same store from
// disk (no shared in-memory state with this test process).
export const runNodeChild = (driver, env = {}, { timeoutMs = 60_000 } = {}) => {
  const r = spawnSync(process.execPath, ['-e', driver], {
    cwd: ROOT, env: { ...process.env, ...env }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) throw new Error(`the lane-2 child failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  return JSON.parse(r.stdout);
};

// The real worktree commit (source provenance for the verification run logs).
export const gitHead = () => execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();

// A real git fixture project for the identity/relocation drives (b38 lane-2 machinery).
// The commit happens BEFORE any identity stamp or memory store is written, so a later
// `git clone` carries neither (the distinct-copy separation is real, not staged).
export const mkGitProject = (label, { home }) => {
  const base = path.join(mkTmp(label), 'probe');
  fs.mkdirSync(path.join(base, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(base, 'package.json'), JSON.stringify({ name: `${label}-probe` }));
  fs.writeFileSync(path.join(base, '.ukit', 'storage', 'config.json'), JSON.stringify(MEMORY_CONFIG));
  const git = (...args) => execFileSync('git', ['-C', base, ...args], { encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 'b39-lane2@example.invalid');
  git('config', 'user.name', 'b39 lane2');
  fs.writeFileSync(path.join(base, 'A.md'), `${label} identity source file\n`);
  git('add', '.');
  git('commit', '-q', '-m', `${label} identity probe seed`);
  return base;
};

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
export const runMemoryBench = ({ fixtureRoot, outPath, runs = 2, surfaces = 'inproc', label = 'bench' } = {}) => {
  const r = spawnSync(process.execPath, ['scripts/bench/memory-bench.mjs', '--fixture-root', fixtureRoot, '--out', outPath, '--runs', String(runs), '--surfaces', surfaces], {
    cwd: ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 16 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`memory-bench.mjs failed (${r.status}): ${String(r.stderr).slice(-600)}`);
  must(fs.existsSync(outPath), `${label}: report.json written`);
  return JSON.parse(fs.readFileSync(outPath, 'utf8'));
};

// Load a corpus fixture's records.json into a REAL temp project store. The fixture records
// are bound to the corpus project `proj-alpha` (the bench's own bound project id), so the
// real retrieval lanes answer with the same scope binding the measured workload uses.
export const loadCorpusProject = ({ corpusRecordsPath, label }) => {
  const root = mkProject(label);
  fs.mkdirSync(path.dirname(recordsPathOf(root)), { recursive: true });
  fs.copyFileSync(corpusRecordsPath, recordsPathOf(root));
  return root;
};

// The corpus project id the fixture binds every record and query to (SPEC §7 boundProjectId).
export const CORPUS_PROJECT_ID = 'proj-alpha';

// A real store-backed search through the retrieval lane with the project binding applied.
export const searchIn = (root, home, identity, query, { limit = 10 } = {}) => search(query, 'all', limit, {
  projectRoot: root, projectId: identity.projectId, projectAliases: identity.aliases, homeDir: home,
});

import { search } from '../../../src/core/memory/retrieval.js';
