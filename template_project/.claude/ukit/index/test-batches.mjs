#!/usr/bin/env node
// Memory-safe test execution + test-design audit (UKit testing standard).
//
//   node .claude/ukit/index/test-batches.mjs plan   [opts]   discover + print the batch plan (runs nothing)
//   node .claude/ukit/index/test-batches.mjs run    [opts]   run the FULL suite: sequential fresh-process batches
//     run --learn-coverage   (vitest/jest/pytest) one file per batch; what each ran and read -> .ukit/storage/uve/coverage.json; the
//                            `--changed` plan then promotes tests whose recorded run executed or read a changed file (add-only)
//   node .claude/ukit/index/test-batches.mjs uve shadow      calibrate `--changed` once: planted faults in a private clone, selection vs. full suite
//   node .claude/ukit/index/test-batches.mjs uve status      size, hit ratio and health of the evidence store (reads only)
//   node .claude/ukit/index/test-batches.mjs audit  [opts]   design-time audit: case budgets, fixture teardown, real paths
//   node .claude/ukit/index/test-batches.mjs detect-leaks --file <test file> [opts]   in-process memory growth evidence
//
// Contract (never relaxed):
//   * Every discovered test file runs. Memory/time thresholds only FLAG; they never skip, filter or kill tests.
//   * One fresh OS process per batch, in-batch workers only via the `workers` setting (default 1 = serial). One batch at a time,
//     unless the project sets `parallelBatches`: then the native program runs that many side by side, fewer when memory or an
//     enclosing job says so, and never two that name the same exclusive resource.
//   * The native `execute` op starts, limits, cancels and repeats the processes; the JavaScript loop is the fallback without it.
//   * Node adapters (vitest/jest) get NODE_COMPILE_CACHE under .ukit/storage/cache/node-compile unless the user set it (cache only).
//   * Batches are whole files (native file paths, never name regexes) so module/file fixtures keep their lifecycle.
//   * Verdict: PASS only when every inventory test is accounted for, no failure/error, every batch completed and no
//     guarded path changed. Resource warnings never turn a pass into a failure; an incomplete run is never a pass.
//   Exit codes: 0 PASS · 1 FAIL (test failures/errors) · 2 INCOMPLETE (runner/infra, unaccounted, deferred) · 3 UNSAFE.
// No dependencies beyond node: builtins. No network. No background jobs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ADAPTERS, NODE_SAMPLER, PYTEST_PLUGIN, VITEST_EVENTS, adapterManifest, pythonCmd } from './test-batches-adapters.mjs';
import { tailOf } from './lib/batch-kit.mjs';
import { declaredSize } from './test-speed-audit.mjs';
import * as uve from './uve.mjs';
import * as cov from './uve-coverage.mjs';
import { DEFAULT_RECYCLE, killProcessTree, shouldRecycle } from './uve-worker-hygiene.mjs';
import { redactFile, redactSaved, safeJson } from './lib/saved-text.mjs';
import { describeAccess, fileAccess } from './uve-file-access.mjs';
import { execute, executorReady } from './uve-execute.mjs';
import { batchReceipt, batchRequest, confirmGone, negotiateProtocol, processTreeGone } from './uve-worker-protocol.mjs';
import { ENVIRONMENT_FAILURES, environmentRecord, missingNeeds, runPreflight } from './uve-preflight.mjs';
import { declaredNeeds } from './uve-evidence-inputs.mjs';
import { discoverIndexed, filesStamp, forgetCases, recordObservations } from './uve-test-index.mjs';
import { candidateDrift, candidateIntact, candidateManifest, createSnapshot, writeCandidate } from './uve-candidate.mjs';
import { factsOf, langOf } from './lib/file-facts.mjs';
import { extractImports, extractScriptContent } from './lib/index-core.mjs';
import { workerMbFromHistory } from './uve-resources.mjs';
import { isDirectRun, readJson, toPosix } from './lib/kit.mjs';

export { ADAPTERS, adapterManifest };
export const DEFAULTS = Object.freeze({
  batchFiles: 10,
  heavyMb: 1024,
  criticalFreeMb: 200,
  lowMemWaitMs: 120_000,
  lowMemPollMs: 5_000,
  timeoutMs: 30 * 60 * 1000,
  targetBatchMb: 1536,
  keepRuns: 5,
  guardMaxEntries: 20_000,
  // Defaults chosen by measurement (docs/release/uve-isolation.md, evidence/uve-persistent-affinity-bench.json).
  persistentWorkers: false,
  fixtureAffinity: false,
});

// Starting design budgets (cases per file / cases per batch). Defaults, not physical limits:
// override per project in .ukit/storage/test-batches.json → { "budgets": { "unit": { "file": 50 } } }.
export const BUDGETS = Object.freeze({
  unit: Object.freeze({ file: 40, batch: 100 }),
  integration: Object.freeze({ file: 20, batch: 40 }),
  'app-heavy': Object.freeze({ file: 10, batch: 20 }),
  e2e: Object.freeze({ file: 10, batch: 10 }),
});

// Per-file wall-time budgets (ms) by category. Ratchet: NEW/changed files over budget FAIL; existing files
// may not get slower than their recorded history median (+ TIME_TOLERANCE). Override per project in
// .ukit/storage/test-batches.json -> { "timeBudgetsMs": { "unit": 3000 } }.
export const TIME_BUDGETS_MS = Object.freeze({ unit: 2000, integration: 10_000, 'app-heavy': 30_000, e2e: 30_000 });
export const TIME_TOLERANCE = Object.freeze({ ratio: 0.5, absMs: 500, minRuns: 2 }); // load noise allowance
const HIST_RUNS = 7;
const HIST_FAILURES = 10; // failure times kept per file: the plan's ranking weighs how often and how recently
// Persisted history schema. A file without `schema` is the legacy v1 layout (still read); a different schema is from an
// incompatible UKit, so it is discarded as cold (empty history: planning falls back to estimates) and rewritten on the next run.
export const HISTORY_SCHEMA = 1;

export const EXIT = Object.freeze({ PASS: 0, FAIL: 1, INCOMPLETE: 2, UNSAFE: 3 });
const MODES = new Set(['plan', 'run', 'audit', 'detect-leaks', 'uve']);

// ---------------------------------------------------------------- args / config

export function parseArgs(argv) {
  const out = { mode: 'run', framework: null, root: null, out: null, json: false, guard: [], changed: false, since: null,
    batchCases: null, batchFiles: null, workers: null, heavyMb: null, timeoutMs: null, file: null, python: null,
    events: false, fileTimeoutMs: null, resourceWarnings: false, splitOversized: false, persistentWorkers: null, fixtureAffinity: null, isolated: null, explain: null, criticalFreeMb: null, focus: [], failFast: false, learnCoverage: false, review: null, artifact: null, extra: [], errors: [] };
  const num = (flag, v) => { const n = Number(v); if (!Number.isFinite(n) || n <= 0) out.errors.push(`${flag} needs a positive number`); return n; };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    const next = () => { i += 1; if (i >= argv.length) { out.errors.push(`${a} needs a value`); return ''; } return argv[i]; };
    if (a === '--') { out.extra = argv.slice(i + 1); break; }
    if (i === 0 && MODES.has(a)) { out.mode = a; continue; }
    switch (a) {
      case '--framework': out.framework = next(); break;
      case '--root': out.root = next(); break;
      case '--out': out.out = next(); break;
      case '--json': out.json = true; break;
      case '--guard': out.guard.push(next()); break;
      case '--changed': out.changed = true; break;
      case '--focus': out.focus.push(next()); break;
      case '--fail-fast': out.failFast = true; break;
      case '--review': out.review = next(); break;
      case '--artifact': out.artifact = next(); break;
      case '--learn-coverage': out.learnCoverage = true; break;
      case '--explain': out.explain = argv[i + 1] && !argv[i + 1].startsWith('--') ? next() : true; break;
      case '--since': out.since = next(); break;
      case 'gate': if (out.mode === 'uve') { out.uveSub = 'gate'; break; } out.errors.push(`unknown argument: ${a}`); break;
      case 'shadow': if (out.mode === 'uve') { out.uveSub = 'shadow'; break; } out.errors.push(`unknown argument: ${a}`); break;
      case '--limit': out.limit = Number(next()); break;
      case 'status': if (out.mode === 'uve') { out.uveSub = 'status'; break; } out.errors.push(`unknown argument: ${a}`); break;
      case '--evaluate': out.evaluate = true; break;
      case '--batch-size': out.batchCases = num(a, next()); break;
      case '--batch-files': out.batchFiles = num(a, next()); break;
      case '--workers': out.workers = Math.floor(num(a, next())); break;
      case '--heavy-mb': out.heavyMb = num(a, next()); break;
      case '--timeout-ms': out.timeoutMs = num(a, next()); break;
      case '--critical-free-mb': { const n = Number(next()); if (!Number.isFinite(n) || n < 0) out.errors.push(`${a} needs a number >= 0`); out.criticalFreeMb = n; break; }
      case '--file-timeout-ms': out.fileTimeoutMs = num(a, next()); break;
      case '--events': out.events = true; break;
      case '--file': out.file = next(); break;
      case '--python': out.python = next(); break;
      case '--resource-warnings': out.resourceWarnings = true; break;
      case '--split-oversized': out.splitOversized = true; break;
      case '--persistent-workers': out.persistentWorkers = true; break;
      case '--no-persistent-workers': out.persistentWorkers = false; break;
      case '--isolated': out.isolated = true; break;
      case '--no-isolated': out.isolated = false; break;
      case '--fixture-affinity': out.fixtureAffinity = true; break;
      case '--no-fixture-affinity': out.fixtureAffinity = false; break;
      default: out.errors.push(`unknown argument: ${a}`);
    }
  }
  if (out.framework && !ADAPTERS[out.framework]) out.errors.push(`--framework must be one of: ${Object.keys(ADAPTERS).join(', ')}`);
  if (out.mode === 'uve' && !out.uveSub) out.errors.push('uve needs a subcommand: gate [--evaluate] | shadow [--limit <n>] | status');
  if (out.mode === 'detect-leaks' && !out.file) out.errors.push('detect-leaks needs --file <test file>');
  if (out.events && out.mode !== 'run') out.errors.push('--events belongs to run');
  return out;
}

export function loadProjectConfig(root) {
  try {
    // Windows editors write a byte order mark; with it the whole file (guard, exclusions) would be silently ignored.
    const raw = JSON.parse(fs.readFileSync(path.join(root, '.ukit/storage/test-batches.json'), 'utf8').replace(/^\uFEFF/, ''));
    return raw && typeof raw === 'object' ? raw : {};
  } catch { return {}; }
}

export function resolveBudgets(config = {}) {
  const merged = {};
  for (const [cat, b] of Object.entries(BUDGETS)) merged[cat] = { ...b, ...(config.budgets?.[cat] ?? {}) };
  return merged;
}

// ---------------------------------------------------------------- framework detection

const exists = (root, rel) => fs.existsSync(path.join(root, rel));
const readText = (root, rel) => { try { return fs.readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };

// pytest needs no config section: a project that lists it as a dependency (PEP 735 groups, optional extras, Poetry/PDM
// dev groups, requirements files, Pipfile) uses it as its runner.
const PYTEST_DEP_RE = /(?:^|["'\s,[])pytest(?:\s*[=<>!~;[\]"',]|\s*$)/m;
function requirementFiles(root) {
  const names = [];
  try { for (const f of fs.readdirSync(root)) if (/^(?:dev-|test-)?requirements[\w.-]*\.(?:txt|in)$/i.test(f)) names.push(f); } catch { /* unreadable root */ }
  try { for (const f of fs.readdirSync(path.join(root, 'requirements'))) if (/\.(?:txt|in)$/i.test(f)) names.push(`requirements/${f}`); } catch { /* none */ }
  return names;
}
// A Python project (manifest at the root) whose tests/ or test/ folder (or root) holds pytest-style files: pytest
// collects them, unittest classes included, with no configuration.
function hasPythonTestFiles(root) {
  const isTest = (f) => /^test_\w*\.py$|^\w+_test\.py$/.test(f);
  const scan = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return false; }
    for (const e of entries) {
      if (e.isFile() && isTest(e.name)) return true;
      if (depth > 0 && e.isDirectory() && !e.name.startsWith('.') && e.name !== '__pycache__' && scan(path.join(dir, e.name), depth - 1)) return true;
    }
    return false;
  };
  return scan('tests', 3) || scan('test', 3) || scan('.', 0);
}

export function detectFrameworks(root) {
  const found = [];
  const pyproject = readText(root, 'pyproject.toml');
  const setupCfg = readText(root, 'setup.cfg');
  const reqs = requirementFiles(root);
  const pythonProject = Boolean(pyproject || setupCfg || reqs.length || exists(root, 'setup.py') || exists(root, 'Pipfile'));
  if (exists(root, 'pytest.ini') || exists(root, 'conftest.py') || /\[tool\.pytest/.test(pyproject)
    || /\[tool:pytest\]/.test(setupCfg) || (exists(root, 'tox.ini') && /\[pytest\]/.test(readText(root, 'tox.ini')))
    || [pyproject, setupCfg, readText(root, 'setup.py'), readText(root, 'Pipfile'), ...reqs.map((f) => readText(root, f))].some((t) => PYTEST_DEP_RE.test(t))) {
    found.push('pytest');
  }
  const pkg = readJson(path.join(root, 'package.json')) ?? {};
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const hasConfig = (base) => ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'].some((ext) => exists(root, `${base}.${ext}`));
  if (deps.vitest || hasConfig('vitest.config')) found.push('vitest');
  if (deps.jest || hasConfig('jest.config') || pkg.jest) found.push('jest');
  if (exists(root, 'Cargo.toml')) found.push('cargo');
  // These often stand next to a second runner that was the only one found so far: each is chosen alone, or by name.
  if (!found.length && exists(root, 'go.mod')) found.push('go');
  if (!found.length && ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', 'settings.gradle.kts'].some((f) => exists(root, f))) found.push('junit');
  if (!found.length && (deps['@playwright/test'] || hasConfig('playwright.config'))) found.push('playwright');
  if (!found.length && pythonProject && hasPythonTestFiles(root)) found.push('pytest');
  return found;
}

export function chooseFramework(root, explicit) {
  if (explicit) return { framework: explicit };
  const found = detectFrameworks(root);
  if (found.length === 1) return { framework: found[0] };
  if (!found.length) return { error: `no supported test framework detected (${Object.keys(ADAPTERS).join(', ')}); for node:test and other runners use the project's own test command, or pass --framework (adapter contract: .claude/skills/testing-quality/memory-safe-tests.md)` };
  return { error: `several test frameworks detected (${found.join(', ')}); pass --framework <name> and run once per framework` };
}

// ---------------------------------------------------------------- inventory / classification / planning

// Declared size (`// @test-size small|medium|large`, same header test-speed-audit.mjs reads) -> category. One size
// system: small=unit, medium=integration, large=app-heavy (a path that says e2e stays e2e). Numbers live in
// BUDGETS / TIME_BUDGETS_MS (mirrored by the SKILL.md "Sizes and budgets" table).
export const SIZE_CATEGORY = Object.freeze({ small: 'unit', medium: 'integration', large: 'app-heavy' });

// Precedence: config.categories prefix > declared @test-size header (pass the file text) > path heuristic.
// Projects override with config.categories: { "app-heavy": ["tests/api/"], "e2e": ["tests/browser/"] }.
export function classifyFile(file, config = {}, text = null) {
  return categoryFor(file, config, text == null ? null : declaredSize(text));
}

// Same precedence as classifyFile, from an already-read declared size (planner path: headers read once per file).
export function categoryFor(file, config = {}, size = null) {
  const f = toPosix(file).toLowerCase();
  for (const [cat, prefixes] of Object.entries(config.categories ?? {})) {
    if ((prefixes ?? []).some((p) => f.startsWith(toPosix(p).toLowerCase()))) return cat;
  }
  const pathCat = config.framework === 'playwright' ? 'e2e' : pathCategory(f); // each of its files drives a browser
  if (size === 'large') return pathCat === 'e2e' ? 'e2e' : 'app-heavy';
  if (size) return SIZE_CATEGORY[size];
  return pathCat;
}

// Planner weights (file slots in a batch; duration multiplier when no history). Ordering/grouping only: every file
// still runs exactly once and the PASS/FAIL verdict is unchanged. e2e is always solo.
export const UNKNOWN_FILE_MB = 512; // a test file whose memory use was never measured
export const CATEGORY_WEIGHT = Object.freeze({ unit: 1, integration: 1, 'app-heavy': 2, e2e: 4 });
const weightOf = (cat) => CATEGORY_WEIGHT[cat] ?? 1;

// Declared `@test-size` per file (header lives in the first 20 lines; reading the first 4 KB is enough). Missing or
// unreadable files map to null (path heuristic). Adapters stay unchanged: this works for every framework's file list.
export function readDeclaredSizes(root, files) {
  const out = new Map();
  const buf = Buffer.alloc(4096);
  for (const file of files) {
    let size = null;
    try {
      const fd = fs.openSync(path.join(root, file), 'r');
      try { const n = fs.readSync(fd, buf, 0, buf.length, 0); size = declaredSize(buf.toString('utf8', 0, n)); } finally { fs.closeSync(fd); }
    } catch { /* unreadable: path heuristic */ }
    if (size) out.set(file, size);
  }
  return out;
}

function pathCategory(f) {
  if (/(^|\/)(e2e|playwright|cypress|browser)(\/|[._-])/.test(f)) return 'e2e';
  if (/(^|\/)(api|routes?|endpoints?|apps?|server|views)(\/|[._-])/.test(f)) return 'app-heavy';
  if (/(^|\/)(integration|it)(\/|[._-])/.test(f)) return 'integration';
  return 'unit';
}

// Deterministic manifest: files sorted, ids in native collection order within each file.
export function buildInventory(discovered) {
  const files = [...new Set(discovered.files ?? [])].map(toPosix).sort();
  const caseCounts = new Map(files.map((f) => [f, null]));
  const ids = [];
  const duplicates = [];
  if (Array.isArray(discovered.tests)) {
    const seen = new Set();
    for (const f of files) caseCounts.set(f, 0);
    for (const t of discovered.tests) {
      const file = toPosix(t.file);
      if (!caseCounts.has(file)) { caseCounts.set(file, 0); files.push(file); }
      if (seen.has(t.id)) { duplicates.push(t.id); continue; }
      seen.add(t.id);
      ids.push(t.id);
      caseCounts.set(file, caseCounts.get(file) + 1);
    }
    files.sort();
  }
  return { files, caseCounts, ids: Array.isArray(discovered.tests) ? ids : null, duplicates };
}

// History: .ukit/storage/test-batches/history.json → { files: { "<file>": { isolatedPeakMb, ms } } }.
// isolatedPeakMb is recorded ONLY from single-file batches or detect-leaks — a multi-file batch peak is
// never attributed to its members.
// Files whose COLLECTED case count exceeds their category's per-file budget (advisory; never changes a verdict).
export function oversizedFiles(inventory, budgets = BUDGETS, config = {}, sizes = null) {
  const out = [];
  for (const file of inventory.files) {
    const cases = inventory.caseCounts.get(file);
    if (cases == null) continue;
    const category = categoryFor(file, config, sizes?.get(file) ?? null);
    const budget = budgets[category]?.file ?? BUDGETS.unit.file;
    if (cases > budget) out.push({ file, category, cases, budget, exception: config.exceptions?.[file] ?? null });
  }
  return out.sort((a, b) => b.cases - a.cases || (a.file < b.file ? -1 : 1));
}

// Opt-in (config.splitOversized / --split-oversized) and only for adapters that select single cases by id
// (pytest node ids). A file over its batch case cap is cut into consecutive id chunks, each its own fresh process.
// Every id lands in exactly one chunk. Module/session fixtures then run once per chunk — that is the cost.
function splitOversizedFiles(inventory, info, budgets = BUDGETS) {
  const byFile = new Map();
  for (const id of inventory.ids ?? []) {
    const file = id.split('::')[0];
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(id);
  }
  const split = [];
  for (const f of info) {
    const ids = byFile.get(f.file);
    // Only files over their per-file budget (the OVERSIZED report) AND over the batch cap are split.
    const fileBudget = budgets[f.category]?.file ?? BUDGETS.unit.file;
    if (!ids || f.cases == null || f.cases <= f.caseCap || f.cases <= fileBudget) continue;
    const parts = Math.ceil(ids.length / f.caseCap);
    const size = Math.ceil(ids.length / parts);
    for (let p = 0; p < parts; p += 1) {
      const chunk = ids.slice(p * size, (p + 1) * size);
      split.push({ files: [f.file], selectors: chunk, cases: chunk.length, categories: [f.category], memMb: null, solo: true, split: { part: p + 1, of: parts } });
    }
  }
  return split;
}


// ---------------------------------------------------------------- fixture affinity + global-state risk

// Static, deterministic scan: which shared helper/fixture/setup modules does a test file import, and does it touch
// process-global state (cwd, env, globals, listeners, ports, module mocks)? Files sharing the same config scope and
// helper set are scheduled together; files with global-state risk are never grouped with others in a reused worker.
const HELPER_RE = /(?:^|\/)(?:helpers?|fixtures?|setup)(?:\/|\.|$)|(?:^|\/)helpers\.[cm]?js$/;
const CONFIG_NAMES = ['vitest.config.js', 'vitest.config.mjs', 'vitest.config.ts', 'vitest.config.mts', 'vite.config.js', 'vite.config.ts', 'jest.config.js', 'jest.config.cjs', 'jest.config.mjs', 'pytest.ini', 'pyproject.toml', 'conftest.py'];

// `known`: what the index holds about this content. Without it the extractor of the index reads the text, so both name the same imports.
export function fileAffinity(root, file, text = null, configCache = new Map(), known = null) {
  const src = known ? '' : text ?? (() => { try { return fs.readFileSync(path.join(root, file), 'utf8'); } catch { return ''; } })();
  const facts = known?.facts ?? factsOf(file, src); const js = langOf(file) === 'js';
  const imports = js ? known?.imports ?? extractImports(file, extractScriptContent(file, src)).map((e) => e.to) : []; // relative names mean this only in JS
  const helpers = new Set();
  for (const to of imports) {
    if (!/^\.{1,2}\//.test(to)) continue;
    const resolved = toPosix(path.posix.normalize(path.posix.join(path.posix.dirname(toPosix(file)), to)));
    if (HELPER_RE.test(resolved)) helpers.add(resolved);
  }
  // Nearest config scope (a vitest project/config or conftest directory), cached per directory.
  const scopeOf = (dir) => {
    if (configCache.has(dir)) return configCache.get(dir);
    let found = null;
    if (CONFIG_NAMES.some((n) => exists(root, path.posix.join(dir === '.' ? '' : dir, n)))) found = dir;
    else if (dir !== '.' && dir !== '') found = scopeOf(path.posix.dirname(dir));
    configCache.set(dir, found);
    return found;
  };
  const scope = scopeOf(path.posix.dirname(toPosix(file))) ?? '.';
  const dirs = [...helpers].map((h) => path.posix.dirname(h)).sort();
  return { key: `${scope}|${[...helpers].sort().join(',')}`, scope, helpers: [...helpers].sort(), dirs, risky: Boolean(facts.risk) };
}

export function buildAffinity(root, files) {
  const cache = new Map(); const index = uve.loadIndex(root); const facts = index.ok ? uve.indexedFacts(index) : null; const hasher = uve.createHasher(root);
  const imports = new Map(files.map((f) => [f, []])); for (const e of index.imports ?? []) imports.get(e.from)?.push(e.to);
  return new Map(files.map((f) => { const kept = facts?.get(f); return [f, fileAffinity(root, f, null, cache, kept && kept.sha === hasher.file(f) ? { imports: imports.get(f), facts: kept.facts } : null)]; }));
}

// What is known about every file of a run before it is planned.
function planFacts(inventory, { batchCases = null, budgets = BUDGETS, config = {}, history = {}, sizes = null, W }) {
  return inventory.files.map((file) => {
    const category = categoryFor(file, config, sizes?.get(file) ?? null);
    const hist = history.files?.[file];
    return {
      file, category, cases: inventory.caseCounts.get(file),
      // Case budget is per worker: W workers each run a budget-sized share of the batch.
      caseCap: (batchCases ?? budgets[category]?.batch ?? BUDGETS.unit.batch) * W,
      knownMb: hist?.isolatedPeakMb ?? null,
      estMb: hist?.isolatedPeakMb ?? history.batchPeakMb?.[file] ?? UNKNOWN_FILE_MB,
      ms: Number.isFinite(hist?.ms) ? hist.ms : null, leavesState: hist?.leavesState === true,
    };
  });
}
// Floor so short files are not split into many tiny batches (each fresh process costs ~1 s to start).
const MIN_BATCH_WORK_MS = 60_000;

// About what one more test process costs. Below that much gain the files of an exclusive resource stay in the batch of the others.
const EXTRA_PROCESS_MS = 2000;
// The files (longest first) as links, the longest chain first. A link is one file, or short files of one chain in a row, joined up to
// `floor` because less work is not worth a batch. `holds`: the exclusive resource at least two files need; resources with a file in common count as one.
function chainLinks(pool, { W, floor, uses, newBatch, add, fits }) {
  let held = pool.map(() => null);
  uses.forEach(([at, most], r) => {
    const users = most === 1 ? pool.map((f, k) => (at.some((x) => f.file.startsWith(x)) ? k : -1)).filter((k) => k >= 0) : [];
    if (users.length < 2) return;
    const joined = new Set(users.map((k) => held[k]).filter((h) => h != null));
    held = held.map((h) => (joined.has(h) ? r : h));
    for (const k of users) held[k] = r;
  });
  const free = pool.reduce((sum, f, k) => (held[k] == null ? sum + f.ms : sum), 0);
  if (free - free / W <= EXTRA_PROCESS_MS) held = pool.map(() => null);
  const out = []; const last = new Map();
  pool.forEach((f, k) => {
    const h = held[k]; const open = h == null ? null : last.get(h);
    if (open && open.b.ms < floor && fits(open.b, f)) { open.link.files.push(f); add(open.b, f); return; }
    const link = { files: [f], holds: h, chain: 0 }; out.push(link);
    if (h != null) { const b = newBatch(f); add(b, f); last.set(h, { link, b }); }
  });
  const rest = new Map();
  for (const l of [...out].reverse()) {
    const own = l.files.reduce((sum, f) => sum + f.ms, 0);
    l.chain = l.holds == null ? own : (rest.get(l.holds) ?? 0) + own;
    if (l.holds != null) rest.set(l.holds, l.chain);
  }
  return out.sort((x, y) => y.chain - x.chain);
}

function planBatchesBase(inventory, { batchFiles = DEFAULTS.batchFiles, batchCases = null, budgets = BUDGETS, config = {}, history = {}, targetBatchMb = DEFAULTS.targetBatchMb, workers = 1, splitOversized = false, affinity = null, persistent = false, sizes = null } = {}) {
  const W = Number.isInteger(workers) && workers > 1 ? workers : 1;
  const batches = [];
  const allInfo = planFacts(inventory, { batchCases, budgets, config, history, sizes, W });
  const splitBatches = splitOversized && inventory.ids ? splitOversizedFiles(inventory, allInfo, budgets) : [];
  const splitFiles = new Set(splitBatches.map((b) => b.files[0]));
  const info = allInfo.filter((f) => !splitFiles.has(f.file));
  batches.push(...splitBatches.map((b) => (W > 1 ? { ...b, workers: 1 } : b)));
  const riskySolo = (f) => persistent && affinity?.get(f.file)?.risky === true;
  const isSolo = (f) => riskySolo(f) || f.leavesState || f.category === 'e2e' || (f.knownMb != null && f.knownMb >= targetBatchMb / 2);
  const soloBatch = (f) => ({ files: [f.file], cases: f.cases, categories: [f.category], memMb: f.knownMb, solo: true, ...(W > 1 ? { workers: 1 } : {}) });
  const newBatch = (f) => ({ files: [], cases: f.cases == null ? null : 0, categories: [], memMb: null, solo: false, ms: 0, mems: [], ests: [], slots: 0 });
  // workers=1 keeps the historical rule (sum of every known peak); workers>1 predicts the peak as the sum of the
  // `workers` largest known peaks, because only that many files execute concurrently.
  const predictedMb = (mems) => (W === 1 ? mems.reduce((x, y) => x + y, 0) : [...mems].sort((x, y) => y - x).slice(0, W).reduce((x, y) => x + y, 0));
  // File slots: an app-heavy file takes CATEGORY_WEIGHT slots of the batch file cap (a lone file always fits).
  const fits = (cur, f, cap) => (cur.files.length === 0 || cur.slots + weightOf(f.category) <= cap)
    && (f.cases == null || cur.cases == null || cur.cases + f.cases <= f.caseCap || cur.files.length === 0)
    && (f.knownMb == null || predictedMb([...cur.mems, f.knownMb]) <= targetBatchMb);
  const add = (cur, f) => {
    cur.files.push(f.file);
    cur.slots += weightOf(f.category);
    if (cur.cases != null && f.cases != null) cur.cases += f.cases; else cur.cases = null;
    if (!cur.categories.includes(f.category)) cur.categories.push(f.category);
    if (f.knownMb != null) { cur.mems.push(f.knownMb); cur.memMb = (cur.memMb ?? 0) + f.knownMb; }
    cur.ests.push(f.estMb);
    cur.ms += f.ms ?? 0;
  };
  // Side by side only as many files as the memory budget holds, a file never measured counted with a conservative estimate.
  const sideBySide = (ests) => { let n = 0; let sum = 0; for (const mb of [...ests].sort((x, y) => y - x).slice(0, W)) { sum += mb; if (n && sum > targetBatchMb) break; n += 1; } return n; };
  const finish = (b) => { const { ms, mems, ests, slots, ...rest } = b; return W > 1 ? { ...rest, workers: sideBySide(ests), ...(ms > 0 ? { estMs: ms } : {}) } : rest; };
  const cap = batchFiles * W;
  const known = info.filter((f) => !isSolo(f) && f.ms != null);
  if (W > 1 && known.length && !affinity) {
    // Batches run one after another, so a batch costs its fullest lane. The longest chain leads each batch: a chain is one file, or all
    // files of one exclusive resource, because those can only run one after another. Files of similar length fill the other lanes, so
    // all lanes end at about the same time. Two links of one chain never share a batch: that would leave it with one worker.
    const pool = info.filter((f) => !isSolo(f));
    const sorted = known.map((f) => f.ms).sort((x, y) => x - y);
    const median = sorted[Math.floor(sorted.length / 2)];
    const byMs = pool.map((f) => ({ ...f, ms: f.ms ?? median * weightOf(f.category) }))
      .sort((x, y) => y.ms - x.ms || (x.file < y.file ? -1 : 1));
    for (const f of info) if (isSolo(f)) batches.push(soloBatch(f));
    // A file of unknown length may be the longest of all.
    const msOf = new Map(allInfo.map((f) => [f.file, f.ms ?? Infinity]));
    const planned = batches.map((b) => ({ b, chain: msOf.get(b.files[0]) }));
    const floor = MIN_BATCH_WORK_MS / W;
    const todo = chainLinks(byMs, { W, floor, uses: sharedUses(config), newBatch, add, fits: (cur, f) => fits(cur, f, cap) }).reverse(); // the next one is at the end
    while (todo.length) {
      const first = todo.pop();
      const cur = newBatch(first.files[0]);
      for (const f of first.files) add(cur, f);
      const lanes = Array(W).fill(0); lanes[0] = first.files[0].ms;
      let longest = lanes[0]; const held = new Set(first.holds == null ? [] : [first.holds]); const later = [];
      // A row of short files needs the batch for itself.
      while (first.files.length === 1 && todo.length) {
        const l = todo.pop(); const f = l.files[0];
        if (l.files.length > 1 || held.has(l.holds)) { later.push(l); continue; }
        const least = Math.min(...lanes);
        if ((least > 0 && least + f.ms > Math.max(longest, floor)) || !fits(cur, f, cap)) { later.push(l); break; }
        lanes[lanes.indexOf(least)] += f.ms; longest = Math.max(longest, f.ms);
        if (l.holds != null) held.add(l.holds);
        add(cur, f);
      }
      for (const l of later.reverse()) todo.push(l);
      planned.push({ b: finish(cur), chain: first.chain });
    }
    return planned.sort((x, y) => (x.chain === y.chain ? 0 : y.chain - x.chain)).map(({ b }, i) => ({ index: i + 1, ...b }));
  }
  let cur = null;
  const close = () => { if (cur && cur.files.length) batches.push(finish(cur)); cur = null; };
  // Affinity: stable sort by (risky, key, file) so files sharing a setup/fixture are adjacent, and close the batch when the key changes.
  const ordered = affinity ? [...info].sort((x, y) => {
    const ax = affinity.get(x.file); const ay = affinity.get(y.file);
    return (ax?.risky === true) - (ay?.risky === true) || ((ax?.key ?? '') < (ay?.key ?? '') ? -1 : (ax?.key ?? '') > (ay?.key ?? '') ? 1 : 0) || (x.file < y.file ? -1 : 1);
  }) : info;
  let curKey = null;
  for (const f of ordered) {
    if (isSolo(f)) { close(); batches.push(soloBatch(f)); continue; }
    const k = affinity ? `${affinity.get(f.file)?.risky === true}|${affinity.get(f.file)?.key ?? ''}` : null;
    if (!cur || !fits(cur, f, cap) || (affinity && k !== curKey)) { close(); cur = newBatch(f); curKey = k; if (affinity) cur.affinityKey = affinity.get(f.file)?.key ?? ''; }
    add(cur, f);
  }
  close();
  return batches.map((b, i) => ({ index: i + 1, ...b, ...(persistent && !b.solo && !b.selectors ? { reuse: true } : {}) }));
}

// ---------------------------------------------------------------- fail-first / focus ordering
// Priority tiers (ordering only - every file still runs exactly once):
//  0 failed on the last run · 1 new test files (git added/untracked) · 2 focus (--focus / UKIT_TEST_FOCUS prefixes) · 3 dev area
//  (changed test, or name contains the stem of a changed source) · 4 module-mates (same directory) of 0-3 · 5 rest.
//  A module (directory) stays contiguous in the hot front.
export const parseFocus = (raw) => String(raw ?? '').split(',').map((x) => x.trim().replace(/\\/g, '/').replace(/^\.\//, '')).filter(Boolean);
const dirOf = (f) => path.posix.dirname(toPosix(f));
const isTestPath = (f) => /\.(test|spec)\.[cm]?[jt]sx?$/.test(f) || /(^|\/)test_[^/]*\.py$|_test\.(py|go|rs)$/.test(f) || /(^|\/)tests?\//.test(f);
const stemOfPath = (f) => path.posix.basename(f).replace(/\.[^.]+$/, '');
export function changedStems(changed) {
  return [...new Set([...changed].filter((f) => !isTestPath(f)).map(stemOfPath).filter((x) => x.length >= 4 && !['index', 'main', 'utils', 'types', 'init'].includes(x)))];
}
// New (added vs HEAD or untracked) files; empty when not a git repo.
export function gitNewFiles(root) {
  try {
    const a = gitLines(root, ['diff', '--diff-filter=A', '--name-only', '--relative', 'HEAD']) ?? [];
    const b = gitLines(root, ['ls-files', '--others', '--exclude-standard']) ?? [];
    return new Set([...a, ...b].map(toPosix));
  } catch { return new Set(); }
}
// Changed files in the working tree (tracked diff vs HEAD + untracked); empty when not a git repo / git missing.
export function gitChangedFiles(root) {
  try {
    const a = gitLines(root, ['diff', '--name-only', '--relative', 'HEAD']) ?? [];
    const b = gitLines(root, ['ls-files', '--others', '--exclude-standard']) ?? [];
    return new Set([...a, ...b].map(toPosix));
  } catch { return new Set(); }
}
export function priorityTiers(files, { history = {}, focus = [], devChanged = new Set(), newFiles = new Set() } = {}) {
  const failed = new Set(files.filter((f) => history.files?.[f]?.failed === true));
  const inFocus = (f) => focus.some((p) => f === p || f.startsWith(p.endsWith('/') ? p : `${p}/`));
  const stems = changedStems(devChanged);
  const isDev = (f) => devChanged.has(f) || (isTestPath(f) && stems.some((x) => path.posix.basename(f).toLowerCase().includes(x.toLowerCase())));
  const base = new Map(files.map((f) => [f, failed.has(f) ? 0 : newFiles.has(f) ? 1 : inFocus(f) ? 2 : isDev(f) ? 3 : 5]));
  const areas = new Set([...base].filter(([, t]) => t < 5).map(([f]) => dirOf(f)));
  return new Map([...base].map(([f, t]) => [f, t === 5 && areas.has(dirOf(f)) ? 4 : t]));
}

export function planBatches(inventory, opts = {}) {
  const batches = planBatchesBase(inventory, opts);
  const tiers = priorityTiers(inventory.files, { history: opts.history, focus: opts.focus, devChanged: opts.devChanged, newFiles: opts.newFiles });
  const near = new Map((opts.order ?? []).map((f, i) => [f, i])); // the plan's ranking: breaks ties between batches of one tier
  if (!near.size && ![...tiers.values()].some((t) => t < 5)) return batches;
  const tierOf = (f) => tiers.get(f) ?? 5;
  const moduleBest = new Map();
  for (const f of inventory.files) moduleBest.set(dirOf(f), Math.min(moduleBest.get(dirOf(f)) ?? 9, tierOf(f)));
  // hot modules contiguous: by the module's best tier, then directory, then the file's own tier; the rest keep planned order
  const fileKey = (f) => (tierOf(f) <= 4 ? [moduleBest.get(dirOf(f)), dirOf(f), tierOf(f)] : [9, '', 5]);
  const cmp = (x, y) => { const a = fileKey(x); const b = fileKey(y); return a[0] - b[0] || (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) || a[2] - b[2]; };
  const idFile = (b) => (b.selectors ? [b.split ?? b.files[0]] : b.files);
  const ordered = batches.map((b) => (b.selectors || b.split ? b : { ...b, files: [...b.files].sort(cmp) }));
  const best = (b) => Math.min(...idFile(b).map(tierOf));
  const rankOf = (b) => Math.min(...idFile(b).map((f) => near.get(f) ?? near.size));
  return ordered.map((b, i) => ({ b, i })).sort((x, y) => best(x.b) - best(y.b) || rankOf(x.b) - rankOf(y.b) || x.i - y.i).map(({ b }, i) => ({ ...b, index: i + 1 }));
}
// The same question as one request to the native program: every file with its priority, and the limits of this run.
export function scheduleRequest(inventory, { batchFiles = DEFAULTS.batchFiles, budgets = BUDGETS, targetBatchMb = DEFAULTS.targetBatchMb, workers = 1, splitOversized = false, affinity = null, persistent = false, ...opts } = {}) {
  const W = Number.isInteger(workers) && workers > 1 ? workers : 1;
  const tiers = priorityTiers(inventory.files, { history: opts.history, focus: opts.focus, devChanged: opts.devChanged, newFiles: opts.newFiles });
  const near = new Map((opts.order ?? []).map((f, i) => [f, i]));
  const ids = new Map(); if (splitOversized) for (const id of inventory.ids ?? []) { const f = id.split('::')[0]; ids.set(f, (ids.get(f) ?? 0) + 1); }
  const files = planFacts(inventory, { ...opts, budgets, W }).map(({ leavesState, ...f }) => { const a = affinity?.get(f.file); return { ...f, area: dirOf(f.file), alone: leavesState || f.category === 'e2e', weight: weightOf(f.category), fileBudget: budgets[f.category]?.file ?? BUDGETS.unit.file, ids: ids.get(f.file) ?? null, key: a?.key ?? '', risky: a?.risky === true, tier: tiers.get(f.file) ?? 5, rank: near.get(f.file) ?? near.size }; });
  return { files, limits: { workers: W, fileSlots: batchFiles, memoryMb: targetBatchMb, minBatchMs: MIN_BATCH_WORK_MS }, shared: sharedUses(opts.config).map(([prefixes, most]) => ({ prefixes, most })), byKey: Boolean(affinity), persistent, splitOversized, ranked: near.size > 0, rankEnd: near.size };
}
/** The batches a run executes. The native program plans them; planBatches answers where it cannot run, or gives no valid plan. */
export async function scheduleBatches(inventory, opts = {}, { run = null, env = process.env } = {}) {
  const t0 = performance.now(); let reason = null;
  try {
    const r = await (run ?? (await import('./lib/native.mjs')).runNativeOp)('schedule', scheduleRequest(inventory, opts), { timeoutMs: 10_000, env });
    if (r.ok) {
      const idsOf = (f) => (inventory.ids ?? []).filter((id) => id.split('::')[0] === f);
      const batches = r.value.batches.map(({ ids, ...b }) => (ids ? { ...b, selectors: idsOf(b.files[0]).slice(...ids) } : b));
      const check = verifyPlan(inventory, batches);
      if (!check.missing.length && !check.duplicated.length && !check.extra.length) return { batches, planner: { backend: 'native', reason: null, ms: Math.round(performance.now() - t0) } };
      reason = 'invalid-plan';
    } else reason = r.reason;
  } catch (e) { reason = String(e?.message ?? e).slice(0, 200); }
  return { batches: serializeShared(planBatches(inventory, opts), opts.config), planner: { backend: 'js', reason, ms: Math.round(performance.now() - t0) } };
}
export function failFirstSummary(batches, tiers) {
  const hot = [...tiers].filter(([, t]) => t < 5);
  return hot.length ? `fail-first: ${hot.length} file(s) in ${new Set(hot.map(([f]) => dirOf(f))).size} area(s) moved to the front` : null;
}

// Plan invariant: every inventory file appears in exactly one whole-file batch, OR (split files) every one of
// its ids appears in exactly one id-selector batch — never both, never missing, never twice.
export function verifyPlan(inventory, batches) {
  const seen = new Map();
  const splitIds = new Map();
  for (const b of batches) {
    if (b.selectors) { for (const id of b.selectors) splitIds.set(id, (splitIds.get(id) ?? 0) + 1); continue; }
    for (const f of b.files) seen.set(f, (seen.get(f) ?? 0) + 1);
  }
  const splitFiles = new Set([...splitIds.keys()].map((id) => id.split('::')[0]));
  const idsOf = (f) => (inventory.ids ?? []).filter((id) => id.split('::')[0] === f);
  const missing = inventory.files.filter((f) => !seen.has(f) && !splitFiles.has(f));
  const duplicated = [...seen].filter(([f, n]) => n > 1 || splitFiles.has(f)).map(([f]) => f);
  for (const f of splitFiles) {
    for (const id of idsOf(f)) { if (!splitIds.has(id)) missing.push(id); else if (splitIds.get(id) > 1) duplicated.push(id); }
  }
  const known = new Set(inventory.ids ?? []);
  return {
    missing,
    duplicated,
    extra: [...[...seen.keys()].filter((f) => !inventory.files.includes(f)), ...[...splitIds.keys()].filter((id) => !known.has(id))],
  };
}

// ---------------------------------------------------------------- RSS units

// `/usr/bin/time -l` (macOS/BSD) prints bytes; GNU `/usr/bin/time -v` prints KiB. Unknown → null, never 0.
export function parseTimeRss(text, platform = process.platform) {
  const s = String(text ?? '');
  const bsd = s.match(/(\d+)\s+maximum resident set size/);
  if (bsd) return platform === 'darwin' ? Number(bsd[1]) : Number(bsd[1]) * 1024;
  const gnu = s.match(/Maximum resident set size \(kbytes\):\s*(\d+)/);
  if (gnu) return Number(gnu[1]) * 1024;
  return null;
}

const LOAD_CPU = 0.7; const LOAD_IO_OPS = 1000;
/** What a batch process mostly spent its time on, from the figures the time program prints. null = this host does not say. */
export function parseTimeLoad(text, { peakMb = null, heavyMb = Infinity } = {}) {
  const s = String(text ?? ''); const n = (re) => { const m = s.match(re); return m ? Number(m[1]) : null; };
  const bsd = s.match(/([\d.]+) real\s+([\d.]+) user\s+([\d.]+) sys/);
  const wall = s.match(/Elapsed \(wall clock\) time[^\n]*?: (?:(\d+):)?(\d+):([\d.]+)\s*$/m);
  const real = bsd ? Number(bsd[1]) : wall ? Number(wall[1] ?? 0) * 3600 + Number(wall[2]) * 60 + Number(wall[3]) : null;
  const cpu = bsd ? Number(bsd[2]) + Number(bsd[3]) : wall ? (n(/User time \(seconds\): ([\d.]+)/) ?? 0) + (n(/System time \(seconds\): ([\d.]+)/) ?? 0) : null;
  if (!real) return null;
  const io = (n(/(\d+)\s+block input operations/) ?? n(/File system inputs: (\d+)/) ?? 0) + (n(/(\d+)\s+block output operations/) ?? n(/File system outputs: (\d+)/) ?? 0);
  const cpuRatio = Math.round((cpu / real) * 100) / 100;
  return { bound: peakMb != null && peakMb >= heavyMb ? 'memory' : cpuRatio >= LOAD_CPU ? 'cpu' : io >= LOAD_IO_OPS ? 'io' : 'wait', cpuRatio, ioOps: io };
}

export const toMb = (bytes) => (bytes == null || !Number.isFinite(bytes) ? null : Math.round(bytes / 1048576));

export function timeWrapper(platform = process.platform, fileExists = fs.existsSync) {
  if (platform === 'darwin' && fileExists('/usr/bin/time')) return { cmd: '/usr/bin/time', flag: '-l' };
  if (platform === 'linux' && fileExists('/usr/bin/time')) return { cmd: '/usr/bin/time', flag: '-v' };
  return null; // Windows / no GNU time: peak RSS comes from the in-process plugin when available, else unknown.
}

// Some hosts' sandboxes (Codex workspace-write on macOS) let `time` start but deny the sysctl it reports with, so it exits 1
// whatever the tests did. Ask it to wrap a command that must succeed; if it cannot, run the tests without it (peak RSS then
// comes from the plugin or stays unknown) rather than report passing tests as a failed run.
let usableWrap;
export function usableTimeWrapper(candidate = timeWrapper(), run = spawnSync) {
  if (!candidate) return null;
  const r = run(candidate.cmd, [candidate.flag, process.execPath, '-e', '0'], { stdio: 'ignore', timeout: 10_000 });
  return r.status === 0 ? candidate : null;
}

// ---------------------------------------------------------------- aggregation / verdict

const OUTCOMES = ['passed', 'failed', 'error', 'skipped', 'xfailed', 'xpassed'];
const OUTCOME_SEVERITY = { passed: 0, skipped: 1, xfailed: 1, xpassed: 2, failed: 3, error: 4 };

export function aggregate({ inventory, batches, batchResults, guard = null, heavyMb = DEFAULTS.heavyMb, framework, version, runId, startedAt, finishedAt, deferred = null, workers = 1, failFast = false }) {
  const counts = Object.fromEntries(OUTCOMES.map((o) => [o, 0]));
  const failedIds = [];
  const outcomeById = new Map();
  const fileErrors = [];
  const flaky = []; // passed only after a retry: reported beside, never inside, the clean results
  const heavy = [];
  const warnings = [];
  const completed = [];
  const incomplete = [];
  let maxRss = null;
  for (const br of batchResults) {
    (br.complete ? completed : incomplete).push(br.index);
    if (br.peakRss != null) maxRss = Math.max(maxRss ?? 0, br.peakRss);
    for (const r of br.results ?? []) {
      if (outcomeById.has(r.id)) {
        // A re-reported id never double counts — but it must not mask a failure either: two cases sharing a
        // title in one file collapse to one id, and a passing twin reported first used to hide the failed one.
        const prev = outcomeById.get(r.id);
        if ((OUTCOME_SEVERITY[r.outcome] ?? 0) <= (OUTCOME_SEVERITY[prev] ?? 0)) continue;
        counts[prev] -= 1;
        if (prev === 'failed' || prev === 'error') failedIds.splice(failedIds.indexOf(r.id), 1);
      }
      if (r.flaky) flaky.push({ file: r.file, test: r.id, attempts: r.flaky.attempts, initial: r.flaky.initial, batch: br.index });
      outcomeById.set(r.id, r.outcome);
      counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
      if (r.outcome === 'failed' || r.outcome === 'error') failedIds.push(r.id);
    }
    for (const fe of br.fileErrors ?? []) fileErrors.push({ batch: br.index, ...fe });
    for (const n of br.notes ?? []) warnings.push({ batch: br.index, kind: 'target-not-run', detail: n });
    const mb = toMb(br.peakRss);
    if (mb != null && mb >= heavyMb) {
      // Attribution is honest: a single-file batch measures that file; a multi-file batch only the batch.
      heavy.push(br.files.length === 1
        ? { file: br.files[0], peakMb: mb, attribution: 'isolated' }
        : { batch: br.index, files: br.files, peakMb: mb, attribution: 'batch — profile files alone (detect-leaks) before blaming one' });
    }
    if (br.liveThreads?.length) warnings.push({ batch: br.index, kind: 'live-threads-at-exit', detail: br.liveThreads });
    for (const x of br.dirty ?? []) warnings.push({ batch: br.index, kind: 'state-left-changed', detail: `${x.file} changed what the test files after it share (${x.changed.slice(0, 5).join(', ')}${x.changed.length > 5 ? `, ${x.changed.length - 5} more` : ''})${(br.rerun ?? []).some((y) => y.after === x.file) ? '; they ran again in a new process' : ''}` });
    if (br.liveChildren?.length) warnings.push({ batch: br.index, kind: 'live-child-processes-at-exit', detail: br.liveChildren });
  }
  const infraFailures = batchResults.filter((b) => !b.complete).map((b) => ({
    batch: b.index, files: b.files, kind: b.failureKind ?? 'runner-crash', error: b.error,
    // One file alone in its batch that still dies for memory: more batching cannot fix it — the test itself needs
    // that memory (or leaks it). Report it; never drop it.
    ...(/^killed-/.test(b.failureKind ?? '') && b.files.length === 1
      ? { note: `single-file batch was killed${b.failureKind === 'killed-resource-exhaustion-suspected' ? ' (SIGKILL — typical of the OS out-of-memory killer)' : ''} — if this is memory, smaller batches cannot fix this; the file itself needs (or leaks) that memory. Check peak RSS, profile it with detect-leaks, or run it on a machine with more RAM; do not skip it.` } : {}),
  }));
  const growth = rssGrowthWarnings(batchResults);
  warnings.push(...growth);
  const unaccounted = inventory.ids ? inventory.ids.filter((id) => !outcomeById.has(id)) : [];
  const unaccountedFiles = inventory.ids ? [] : inventory.files.filter((f) => !batchResults.some((b) => b.complete && b.files.includes(f)));
  const total = inventory.ids ? inventory.ids.length : null;
  const notRun = batches.filter((b) => !batchResults.some((r) => r.index === b.index)).map((b) => b.index);
  const unsafe = guard?.changed?.length ? guard.changed : [];
  let verdict;
  const noInventory = inventory.files.length === 0;
  if (noInventory) warnings.push('inventory is empty: no test files were discovered (check the filter after `--` or the framework config) — nothing ran, so this is not a pass');
  if (unsafe.length) verdict = 'UNSAFE';
  else if (failFast && notRun.length && (counts.failed || counts.error || fileErrors.length)) verdict = 'FAIL'; // fail-fast: stopped on a failure, never green
  else if (noInventory || incomplete.length || notRun.length || unaccounted.length || unaccountedFiles.length || deferred) verdict = 'INCOMPLETE';
  else if (counts.failed || counts.error || fileErrors.length) verdict = 'FAIL';
  else verdict = 'PASS';
  return {
    runId, framework, frameworkVersion: version ?? null, workers, startedAt, finishedAt,
    durationMs: finishedAt && startedAt ? Date.parse(finishedAt) - Date.parse(startedAt) : null,
    inventory: { files: inventory.files.length, tests: total, idLevel: Boolean(inventory.ids), duplicateIds: inventory.duplicates },
    batches: { planned: batches.length, completed: completed.length, incomplete, notRun },
    counts, reported: outcomeById.size, failedIds, flaky, fileErrors, infraFailures, unaccounted, unaccountedFiles,
    maxBatchRssMb: toMb(maxRss), heavy, warnings, isolation: guard ? { guarded: guard.roots, changed: unsafe } : null,
    deferred, verdict, exitCode: EXIT[verdict],
    ...(failFast && notRun.length ? { failFast: { stoppedAfterBatch: Math.max(0, ...batchResults.map((r) => r.index)), notRunBatches: notRun, notRunFiles: batches.filter((b) => notRun.includes(b.index)).flatMap((b) => b.files) } } : {}),
  };
}

/** The native program counts the results and gives the verdict of the run; `aggregate` answers where it cannot run. */
export async function judgeRun(summary, { inventory, batches, batchResults, changed = false, deferred = null, failFast = false, expected = [] }, { run = null, env = process.env } = {}) {
  const request = { files: inventory.files, ids: inventory.ids ?? null, planned: batches.map((b) => ({ index: b.index, files: b.files })), changed, deferred: Boolean(deferred), failFast, expected, flaky: [...new Set((summary.flaky ?? []).map((x) => x.file))],
    batches: batchResults.map((b) => ({ index: b.index, complete: b.complete === true, exit: Number.isInteger(b.exitCode) ? b.exitCode : null, files: b.files, fileErrors: (b.fileErrors ?? []).map((e) => e.file ?? null), results: (b.results ?? []).map((r) => [r.id, r.file ?? null, String(r.outcome)]) })) };
  let r;
  try { r = run || uve.nativeIsOurs({ env }) ? await (run ?? (await import('./lib/native.mjs')).runNativeOp)('judge', request, { timeoutMs: 20_000, env }) : { ok: false, reason: uve.NOT_OURS }; } catch (e) { r = { ok: false, reason: String(e?.message ?? e).slice(0, 200) }; }
  const v = r.ok ? r.value : null;
  if (!v || !(v.verdict in EXIT) || !(v.receipt?.verdict in EXIT)) { summary.judge = { backend: 'js', reason: r.reason ?? 'invalid-answer' }; return summary; }
  Object.assign(summary, { counts: Object.fromEntries([...new Set([...Object.keys(summary.counts), ...Object.keys(v.counts)])].map((o) => [o, v.counts[o] ?? 0])), reported: v.reported, failedIds: v.failedIds, unaccounted: v.unaccounted, unaccountedFiles: v.unaccountedFiles, verdict: v.verdict, exitCode: EXIT[v.verdict], judge: { backend: 'native', reason: null } });
  summary.batches.incomplete = v.incomplete; summary.batches.notRun = v.notRun;
  Object.defineProperty(summary.judge, 'receipt', { value: { ...v.receipt, expected }, enumerable: false }); // for reconcileReceipt; the files are in the plan already
  if (Array.isArray(v.evidence)) Object.defineProperty(summary.judge, 'evidence', { value: new Set(v.evidence), enumerable: false });
  return summary;
}

// ---------------------------------------------------------------- real-data guard

// Snapshot of a guarded tree (real data dirs, auth/system DBs, shared logs): relPath → "size:mtimeMs".
// A run whose tests change any guarded entry is UNSAFE regardless of test results.
export function snapshotTree(target, maxEntries = DEFAULTS.guardMaxEntries) {
  const map = new Map();
  let truncated = false;
  const walk = (p, relp) => {
    if (map.size >= maxEntries) { truncated = true; return; }
    let st; try { st = fs.lstatSync(p); } catch { return; }
    if (st.isDirectory()) {
      let names = []; try { names = fs.readdirSync(p).sort(); } catch { return; }
      for (const n of names) walk(path.join(p, n), relp ? `${relp}/${n}` : n);
    } else {
      map.set(relp || '.', `${st.size}:${Math.trunc(st.mtimeMs)}`);
    }
  };
  if (fs.existsSync(target)) walk(target, '');
  return { map, truncated, existed: fs.existsSync(target) };
}

export function diffSnapshots(root, before, after) {
  const changed = [];
  if (before.existed !== after.existed) changed.push(`${root} ${after.existed ? 'created' : 'deleted'}`);
  for (const [k, v] of before.map) if (after.map.get(k) !== v) changed.push(`${root}/${k} ${after.map.has(k) ? 'modified' : 'deleted'}`);
  for (const k of after.map.keys()) if (!before.map.has(k)) changed.push(`${root}/${k} created`);
  return changed;
}

export function createGuard(projectRoot, roots) {
  const abs = [...new Set(roots)].map((r) => path.resolve(projectRoot, r));
  const before = abs.map((r) => snapshotTree(r));
  return {
    roots: abs.map((r) => toPosix(path.relative(projectRoot, r) || '.')),
    truncated: before.some((s) => s.truncated),
    check() {
      const changed = [];
      abs.forEach((r, i) => changed.push(...diffSnapshots(toPosix(path.relative(projectRoot, r) || '.'), before[i], snapshotTree(r))));
      return { roots: this.roots, changed };
    },
  };
}

// ---------------------------------------------------------------- free memory

// macOS os.freemem() counts only "free" pages and reads near zero on a healthy machine; reclaimable
// inactive/speculative/purgeable pages are available too. Unknown → null (treated as "do not defer").
export function availableMemoryMb({ platform = process.platform, run = spawnSync, freemem = os.freemem } = {}) {
  if (platform === 'darwin') {
    try {
      const res = run('vm_stat', [], { encoding: 'utf8', timeout: 5000 });
      const text = res.stdout ?? '';
      const page = Number((text.match(/page size of (\d+) bytes/) ?? [])[1] ?? 4096);
      const pick = (label) => Number((text.match(new RegExp(`Pages ${label}:\\s+(\\d+)`)) ?? [])[1] ?? 0);
      const pages = pick('free') + pick('inactive') + pick('speculative') + pick('purgeable');
      if (pages > 0) return Math.round((pages * page) / 1048576);
    } catch { /* fall through */ }
  }
  if (platform === 'linux') {
    try {
      const m = fs.readFileSync('/proc/meminfo', 'utf8').match(/MemAvailable:\s+(\d+)\s+kB/);
      if (m) return Math.round(Number(m[1]) / 1024);
    } catch { /* fall through */ }
  }
  const free = freemem();
  return Number.isFinite(free) ? Math.round(free / 1048576) : null;
}

// Bounded wait for memory before starting a batch. Never kills/skips; after the bound the run stops as
// INCOMPLETE ("deferred") so the gate can never read green while batches remain.
export async function waitForMemory({ criticalFreeMb, maxWaitMs, pollMs, signal = null, probe = availableMemoryMb, sleep = (ms) => new Promise((r) => { const t = setTimeout(r, ms); signal?.addEventListener('abort', () => { clearTimeout(t); r(); }, { once: true }); }), now = Date.now }) {
  if (!criticalFreeMb) return { ok: true, waitedMs: 0 };
  const start = now();
  for (;;) {
    const free = probe();
    if (free == null || free >= criticalFreeMb) return { ok: true, waitedMs: now() - start, freeMb: free };
    if (signal?.aborted || now() - start >= maxWaitMs) return { ok: false, waitedMs: now() - start, freeMb: free };
    await sleep(pollMs);
  }
}


// ---------------------------------------------------------------- isolation policy (UVE)
// ONE automatic policy, decided per adapter from its capability manifest (docs/release/uve-isolation.md):
// every batch runs in a fresh process unless the adapter explicitly declares reuseSafe AND measured evidence
// (docs/release/evidence/uve-isolation-bench.json, passed in by the caller) shows reuse is faster with no
// order dependence. Unknown adapters and missing evidence mean fresh process. `reasons` explains the choice.
// V5-15: the bench decision that `isolationPolicy` trusts. Reuse qualifies only as the FASTEST ELIGIBLE option: it must be
// >= 20% faster than the best per-batch observation of the same files (min of each, so noise cannot favour reuse) AND show
// no outcome difference vs fresh, between orders, or in exit code. Speed never waives the order-dependence gate.
export const REUSE_MIN_SPEEDUP_RATIO = 0.8;
export function benchReuseDecision({ batchMs = [], reuseMs = [], orderDiffs = {}, batchCode = 0, reuseCodes = [] } = {}) {
  const finite = (a) => a.filter((x) => Number.isFinite(x));
  const b = finite(batchMs); const r = finite(reuseMs);
  if (!b.length || !r.length) return { persistentReuse: false, bestBatchMs: null, bestReuseMs: null, speedupVsBatch: null, reason: 'no comparable measurement for both modes (unverified)' };
  const bestBatch = Math.min(...b); const bestReuse = Math.min(...r);
  const faster = bestReuse < bestBatch * REUSE_MIN_SPEEDUP_RATIO;
  const diffCount = (k) => (Array.isArray(orderDiffs[k]) ? orderDiffs[k].length : 0);
  const codeDiff = reuseCodes.some((c) => c !== batchCode);
  const orderDep = diffCount('reuseVsFresh') > 0 || diffCount('reuseForwardVsReversed') > 0 || codeDiff;
  const reasons = [];
  if (!faster) reasons.push(`best reuse ${bestReuse} ms is not >=20% faster than best per-batch ${bestBatch} ms`);
  if (orderDep) reasons.push(`order/isolation dependence observed (${diffCount('reuseVsFresh')} outcome differences vs fresh, ${diffCount('reuseForwardVsReversed')} between orders, exit codes ${reuseCodes.join('/')} vs ${batchCode})`);
  return { persistentReuse: faster && !orderDep, bestBatchMs: bestBatch, bestReuseMs: bestReuse, speedupVsBatch: Number((bestBatch / bestReuse).toFixed(2)), batchMsObservations: b, reason: reasons.join('; ') || 'faster and order-independent in this sample', policy: 'persistent reuse only if measurably faster AND no order dependence; manifest reuseSafe must also be true' };
}

// Worker reuse is only ever considered for an adapter whose manifest EXPLICITLY declares its reuse contract: a boolean
// `isolation.reuseSafe` plus a non-empty `isolation.reason`. No manifest / missing or malformed declaration = fresh process,
// even under the `persistentWorkers` opt-in. (A declared `reuseSafe:false` blocks automatic reuse; only the explicit owner
// opt-in may override it, and every reused batch still passes the hygiene gate.)
export function reuseDeclaration(manifest) {
  const iso = manifest?.isolation;
  if (!manifest) return { declared: false, reason: 'no capability manifest: reuse contract undeclared' };
  if (typeof iso?.reuseSafe !== 'boolean') return { declared: false, reason: 'manifest does not declare isolation.reuseSafe (boolean)' };
  if (typeof iso.reason !== 'string' || !iso.reason.trim()) return { declared: false, reason: 'manifest declares reuseSafe without an isolation.reason' };
  return { declared: true, reuseSafe: iso.reuseSafe, reason: iso.reason };
}

export function isolationPolicy(framework, { evidence = null, persistent = false } = {}) {
  const m = adapterManifest(framework);
  const reasons = [];
  const decl = reuseDeclaration(m);
  if (m && !decl.declared) return { mode: 'fresh-process-batch', reasons: [`${decl.reason} (${framework}): fresh process`] };
  // Explicit config opt-in (`persistentWorkers`): reuse is allowed only for adapters that implement it, and every
  // reused batch is still gated at run time by the hygiene/contamination check with a fresh-process fallback.
  if (persistent && m && ADAPTERS[framework]?.reuseArgs) return { mode: 'persistent-reuse', reasons: ['config persistentWorkers=true; per-batch hygiene gate + fresh-process fallback on contamination'] };
  if (!m) return { mode: 'fresh-process-batch', reasons: [`no capability manifest for ${framework}: unknown isolation, fresh process`] };
  if (m.isolation.reuseSafe !== true) reasons.push(`manifest reuseSafe=false (${m.isolation.reason})`);
  const ev = evidence?.decision;
  if (!ev || ev.persistentReuse !== true) reasons.push(ev ? `bench evidence rejects reuse: ${ev.reason ?? 'not faster or order-dependent'}` : 'no bench evidence for reuse');
  const reuse = reasons.length === 0;
  return { mode: reuse ? 'persistent-reuse' : 'fresh-process-batch', reasons: reuse ? ['manifest reuseSafe and bench evidence agree'] : reasons };
}

// ---------------------------------------------------------------- batch execution

// Processes a batch started that outlived it in a process group of their own (browsers and daemons launched detached).
// Ownership evidence is the batch's private UKIT_TEST_TMPDIR in their environment, nothing else is ever listed. They are
// reported, never killed: a shared daemon (watchman, gradle, adb) that a test happened to start looks exactly the same.
export function detachedLeftovers(tmp, { platform = process.platform, run = spawnSync } = {}) {
  if (platform === 'win32') return [];
  const mark = `UKIT_TEST_TMPDIR=${tmp}`;
  const out = [];
  if (platform === 'linux') {
    let pids = [];
    try { pids = fs.readdirSync('/proc').filter((n) => /^\d+$/.test(n)); } catch { return out; }
    for (const pid of pids) {
      try { if (fs.readFileSync(`/proc/${pid}/environ`, 'utf8').split('\0').includes(mark)) out.push({ pid: Number(pid), command: fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim() }); } catch { /* gone or not ours */ }
    }
    return out;
  }
  const r = run('ps', ['-axEww', '-o', 'pid=,command='], { encoding: 'utf8', maxBuffer: 64 << 20, timeout: 5000 });
  for (const l of String(r?.stdout ?? '').split('\n')) {
    const at = l.indexOf(mark);
    if (at < 0 || !/^(\s|$)/.test(l.slice(at + mark.length))) continue;
    const [, pid, cmd] = l.match(/^\s*(\d+)\s+(\S+)/) ?? [];
    if (pid) out.push({ pid: Number(pid), command: path.basename(cmd) }); // the name only: the rest of the line is environment
  }
  return out;
}

// Owner cancellation for a CLI run (Ctrl-C, SIGTERM, hang-up): the signal aborts one controller, the active batch's process
// tree is stopped, and the run ends INCOMPLETE through its normal cleanup (slot, lease, snapshot) instead of leaving the detached
// tree running. A second signal exits at once; the exit hook in spawnBatch still takes the tree down.
const CANCEL_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
export function cancelOnSignal(proc = process) {
  const ctl = new AbortController();
  const handlers = CANCEL_SIGNALS.map((s) => [s, () => { if (ctl.signal.aborted) proc.exit(EXIT.INCOMPLETE); else ctl.abort(s); }]);
  for (const [s, h] of handlers) proc.on(s, h);
  return { signal: ctl.signal, dispose: () => { for (const [s, h] of handlers) proc.removeListener(s, h); } };
}

// Lines a running batch adds to its events file. A line that is still being written waits for the next look.
function eventReader(file) {
  let at = 0;
  return () => {
    let fd; try { fd = fs.openSync(file, 'r'); } catch { return []; }
    try {
      const size = fs.fstatSync(fd).size; if (size <= at) return [];
      const buf = Buffer.alloc(size - at); fs.readSync(fd, buf, 0, buf.length, at);
      const end = buf.lastIndexOf(10); if (end < 0) return [];
      at += end + 1;
      return buf.subarray(0, end).toString('utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
    } finally { fs.closeSync(fd); }
  };
}

// The test file that has been running longer than one file may. Loading counts: with nothing started, the time since the last event does.
export function overdueFile(events, now, limitMs) {
  const open = new Map(); let last = null;
  for (const e of events) { last = e; if (e.event === 'file-start') open.set(e.file, e.at); else if (e.event === 'file-end') open.delete(e.file); }
  for (const [file, at] of open) if (now - at > limitMs) return { file, ms: now - at };
  return last && !open.size && now - last.at > limitMs ? { file: null, ms: now - last.at } : null;
}

function spawnBatch({ cmd, args, env, cwd, logFile, timeoutMs, wrap, signal: abort = null, eventsFile = null, onEvents = null, fileTimeoutMs = null, scratch = null, guard = [] }) {
  return new Promise((resolve) => {
    const [finalCmd, ...finalArgs] = [...(wrap ? [wrap.cmd, wrap.flag] : []), ...guard, cmd, ...args];
    const log = fs.openSync(logFile, 'w');
    let child;
    try {
      child = spawn(finalCmd, finalArgs, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', log, log], detached: process.platform !== 'win32', windowsHide: true });
    } catch (error) { fs.closeSync(log); resolve({ code: null, signal: null, error: error.message, timedOut: false }); return; }
    let timedOut = false; let cancelled = false;
    const acks = []; let force = null; // cancel and timeout answer twice: the stop was sent, and the whole tree is confirmed gone
    const killTree = (signal) => killProcessTree(child.pid, { signal });
    const stop = (graceMs) => { if (!acks.length) acks.push('cancel-received'); killTree('SIGTERM'); clearTimeout(force); force = setTimeout(() => killTree('SIGKILL'), graceMs); };
    const timer = setTimeout(() => { timedOut = true; stop(5000); }, timeoutMs);
    const seen = []; const more = eventsFile ? eventReader(eventsFile) : null; let overdue = null;
    const look = () => { const got = more(); if (got.length) { seen.push(...got); onEvents?.(got); } };
    const watch = more && (onEvents || fileTimeoutMs) ? setInterval(() => {
      look(); overdue = fileTimeoutMs && !timedOut && overdueFile(seen, Date.now(), fileTimeoutMs);
      if (overdue) { timedOut = true; clearInterval(watch); stop(5000); }
    }, 200) : null;
    const onAbort = () => { cancelled = true; stop(2000); };
    // This process ends while the batch is alive: leave neither its tree nor its scratch directory behind.
    const onExit = () => { killTree('SIGKILL'); if (scratch) try { fs.rmSync(scratch, { recursive: true, force: true }); } catch { /* removed by the next cleanup */ } };
    process.once('exit', onExit);
    if (abort?.aborted) onAbort(); else abort?.addEventListener('abort', onAbort, { once: true });
    const settle = () => { clearTimeout(timer); clearInterval(watch); if (more) look(); clearTimeout(force); process.removeListener('exit', onExit); abort?.removeEventListener('abort', onAbort); };
    child.on('error', (error) => { settle(); fs.closeSync(log); resolve({ code: null, signal: null, error: error.message, timedOut }); });
    child.on('close', async (code, signal) => {
      settle();
      fs.closeSync(log);
      // Reap anything the batch left behind (servers, workers) so the next batch starts clean.
      if (process.platform !== 'win32') killTree('SIGKILL');
      if (acks.length && await confirmGone(child.pid, processTreeGone)) acks.push('tree-cleaned');
      resolve({ code, signal, error: null, timedOut, events: seen, ...(overdue ? { overdue } : {}), ...(cancelled ? { cancelled } : {}), ...(acks.length ? { acks } : {}) });
    });
  });
}

// V8 compile cache for node-based adapters (vitest/jest): batch processes re-load the same framework code every
// time; Node >= 22.1 reuses compiled bytecode from NODE_COMPILE_CACHE (older Node ignores the variable). Measured on a
// 1-file vitest project: median 367 vs 387 ms (warm, 9 alternating reps, busy machine; 692 vs 899 ms at its release). Never overrides a user-set value; cache-only, no test effect.
const COMPILE_CACHE_ADAPTERS = new Set(['vitest', 'jest']);
export function compileCacheEnv(ctx, adapter, env = process.env) {
  if (!COMPILE_CACHE_ADAPTERS.has(adapter?.name) || env.NODE_COMPILE_CACHE || env.UKIT_NODE_COMPILE_CACHE === '0' || !ctx?.root) return {};
  return { NODE_COMPILE_CACHE: path.join(ctx.root, '.ukit', 'storage', 'cache', 'node-compile') };
}

// Learning batches only (ctx.learnCoverage): Node processes get the coverage hook through NODE_OPTIONS, so the runner, its workers and
// any Node child of a test report what they executed and read into <batch>/cov; for pytest its report plugin does the same.
function runnerVersion(root, name) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version ?? null; } catch { return null; }
}

export function coverageEnv(ctx, adapter, batch, dir) {
  if (!ctx?.learnCoverage || !cov.LEARN_ADAPTERS.includes(adapter?.name) || (batch.files ?? []).length !== 1) return { env: {}, dir: null };
  const preload = path.join(ctx.pluginDir, 'ukit-uve-coverage.mjs');
  if (!fs.existsSync(preload)) fs.writeFileSync(preload, cov.COVERAGE_PRELOAD);
  const covDir = path.join(dir, 'cov');
  fs.mkdirSync(covDir, { recursive: true });
  const base = process.env.NODE_OPTIONS ?? '';
  return { env: { NODE_OPTIONS: `${base} --import ${JSON.stringify(pathToFileURL(preload).href)}`.trim(), UKIT_UVE_COV_DIR: covDir }, dir: covDir };
}

// Evidence gate used by this runner: UVE's fileOk plus "no test needed a retry". Retries never become a cached pass.
// Critical tests are never auto-quarantined: there is no quarantine feature, a flaky test stays in the universe and is reported.
export const evidenceOk = (r) => uve.fileOk(r) && !r?.flaky && !r?.snapshotMutated;
// Which passes may be stored is the native judge's answer; the rule above stands in where no native program judged the run.
const storable = (summary) => (f) => { const r = summary.fileResults?.[f]; return summary.judge?.evidence ? summary.judge.evidence.has(f) && !r?.snapshotMutated : evidenceOk(r); };

export async function runBatch(ctx, adapter, batch, options = {}) {
  const p = prepareBatch(ctx, adapter, batch, options);
  return p.result ?? p.finish(await spawnBatch(p.spec));
}
// Everything about one process of a batch except running it: its command, and what its report says once it has ended. Both the
// native program and spawnBatch run it.
function prepareBatch(ctx, adapter, batch, { wrap = (usableWrap ??= { value: usableTimeWrapper() }).value } = {}) {
  const dir = path.join(ctx.runDir, `batch-${String(batch.index).padStart(3, '0')}`);
  fs.mkdirSync(dir, { recursive: true });
  const report = path.join(dir, 'report.json'); fs.rmSync(report, { force: true }); // a second process of the same batch must not add to the first one's report
  const logFile = path.join(dir, 'output.log');
  const tmp = path.join(dir, 'tmp');
  fs.mkdirSync(tmp, { recursive: true });
  // The adapter's declared protocol is agreed before anything is spawned: no shared version = an infrastructure error, not a run.
  const agreed = negotiateProtocol(adapter.protocols ?? [adapterManifest(adapter.name)?.protocol ?? 1]);
  if (!agreed.ok) {
    fs.rmSync(tmp, { recursive: true, force: true });
    return { result: { index: batch.index, files: batch.files, cases: batch.cases, durationMs: 0, exitCode: null, signal: null, timedOut: false, complete: false, failureKind: 'protocol-mismatch', error: agreed.error, peakRss: null, peakRssSource: 'unknown', results: [], fileErrors: [], fileMs: null, liveThreads: [], liveChildren: [], msPerTest: null, silentFiles: [...batch.files] } };
  }
  const command = adapter.batchCommand(batch.workers != null ? { ...ctx, workers: batch.workers } : ctx, batch.selectors ?? batch.files, report);
  const covEnv = coverageEnv(ctx, adapter, batch, dir);
  const eventsFile = adapterManifest(adapter.name)?.control.progress ? path.join(dir, 'events.jsonl') : null;
  if (eventsFile) fs.rmSync(eventsFile, { force: true });
  const known = new Map(batch.files.map((f) => [f, f]));
  const named = (e) => { const { file, ...rest } = e; if (typeof file !== 'string') return e; let at = toPosix(path.isAbsolute(file) ? path.relative(ctx.root, file) : file); if (!known.has(at)) try { at = toPosix(path.relative(ctx.root, fs.realpathSync(file))); } catch { /* keep */ } return { ...rest, file: at }; };
  const t0 = Date.now();
  const req = batchRequest({ framework: adapter.name, files: batch.files, file: path.join(dir, 'request.json'), projectId: uve.projectId(ctx.projectRoot ?? ctx.root), snapshotId: ctx.snapshotId ?? ctx.runId, candidateId: ctx.candidateId ?? ctx.runId, actionId: `batch-${batch.index}`, timeoutMs: ctx.timeoutMs,
    inputs: { files: ctx.candidateFiles ?? [], fixtures: ctx.candidateFixtures ?? [], ...(batch.selectors ? { selectors: batch.selectors } : {}), runtime: { node: process.versions.node, workers: batch.workers ?? ctx.workers ?? 1, reuse: ctx.reuse === true }, expectedOutputs: [/^json/.test(String(adapterManifest(adapter.name)?.control.structuredResult)) ? 'report.json' : 'output.log'] } });
  const spec = { ...command, signal: ctx.signal, env: { UKIT_UVE_COV_DIR: '', ...compileCacheEnv(ctx, adapter), ...command.env, ...covEnv.env, UKIT_TEST_TMPDIR: tmp, ...(eventsFile ? { UKIT_BATCH_EVENTS: eventsFile } : {}) }, cwd: ctx.root, logFile, timeoutMs: ctx.timeoutMs, wrap, guard: ctx.fileAccess?.prefix, scratch: tmp, eventsFile, fileTimeoutMs: ctx.fileTimeoutMs, onEvents: ctx.onEvent ? (list) => { for (const e of list) if (e.event === 'file-start' || e.event === 'file-end') { const { stateChanged, ...rest } = named(e); ctx.onEvent({ ...rest, batch: batch.index }); } } : null };
  return { spec, finish: (proc) => finishBatch(ctx, adapter, batch, { dir, report, logFile, tmp, wrap, covEnv, req, named, t0 }, proc) };
}
function finishBatch(ctx, adapter, batch, { dir, report, logFile, tmp, wrap, covEnv, req, named, t0 }, proc) {
  const durationMs = Date.now() - t0;
  const log = tailOf(logFile) ?? ''; // what the time wrapper adds stands at the end; the rest stays on disk, whatever its size
  const parsed = adapter.parseReport(ctx, batch.files, report);
  const timeRss = wrap ? parseTimeRss(log) : null;
  for (const f of [report, logFile]) { try { redactFile(f); } catch { /* no such file */ } }
  for (const e of parsed.fileErrors ?? []) e.message = redactSaved(e.message);
  // The /usr/bin/time wrapper exits normally even when its child was killed — recover the child's fate from its output.
  const wrapped = wrap ? parseTimeTermination(log) : null;
  if (wrapped && !proc.signal) proc = { ...proc, signal: wrapped.signal };
  const perTestPeak = Math.max(0, ...(parsed.results ?? []).map((r) => r.peakRss ?? 0));
  const pluginRss = parsed.session?.peakRss ?? (perTestPeak > 0 ? perTestPeak : null);
  const peakRss = timeRss ?? pluginRss ?? null;
  // Complete = the framework process ended on its own AND wrote a parsable report. Ordinary test failures keep
  // complete=true (non-zero exit); crashes, signals, timeouts and missing reports do not.
  // pytest: 1 = test failures, 5 = nothing collected; 2/3/4 = interrupted/internal/usage error → incomplete.
  const crashed = Boolean(proc.cancelled || proc.error || proc.timedOut || proc.signal || !parsed.ok
    || proc.code == null || (proc.code > 1 && proc.code !== 5));
  // A runner that exits non-zero with every reported test passing (e.g. vitest unhandled error, jest teardown or coverage
  // threshold) is a failed run, never a pass: attach the exit to every batch file so the verdict and receipt both fail.
  if (!crashed && proc.code !== 0 && proc.code !== 5 && !(parsed.fileErrors ?? []).length
    && !(parsed.results ?? []).some((r) => r.outcome === 'failed' || r.outcome === 'error')) {
    parsed.fileErrors = batch.files.map((file) => ({ file, message: `runner exited ${proc.code} with no failing test (unhandled error, teardown or threshold failure)` }));
  }
  const detached = detachedLeftovers(tmp);
  const result = {
    index: batch.index, files: batch.files, cases: batch.cases, ...(batch.split ? { split: batch.split } : {}), durationMs, exitCode: proc.code, signal: proc.signal,
    timedOut: proc.timedOut, complete: !crashed, failureKind: crashed ? classifyFailure(proc, parsed) : null, ...(proc.cancelled ? { cancelled: true } : {}), ...(proc.acks ? { acks: proc.acks } : {}), error: crashed ? (proc.cancelled ? `cancelled by ${ctx.signal?.reason ?? 'the caller'}` : proc.error ?? (proc.overdue ? `${proc.overdue.file ? named(proc.overdue).file : 'a test file that was still loading'} ran for more than ${ctx.fileTimeoutMs} ms, the limit for one file` : proc.timedOut ? `timed out after ${ctx.timeoutMs} ms` : (parsed.error ? redactSaved(`${parsed.error}${firstError(log)}`) : null) ?? `exit ${proc.code}${proc.signal ? ` signal ${proc.signal}` : ''}`)) : null,
    peakRss, peakRssSource: timeRss != null ? `${wrap.cmd} ${wrap.flag}` : pluginRss != null ? 'in-process ru_maxrss' : 'unknown',
    results: parsed.results ?? [], fileErrors: parsed.fileErrors ?? [], fileMs: parsed.fileMs ?? null,
    liveThreads: parsed.session?.liveThreads ?? [], liveChildren: [...(parsed.session?.liveChildren ?? []), ...detached.map((d) => `${d.command} (pid ${d.pid}, detached)`)],
    logTail: crashed ? redactSaved(log).slice(-2000) : undefined,
    ...(parsed.notes ? { notes: parsed.notes } : {}), ...(parsed.refused ? { refused: true } : {}),
    ...(covEnv.dir ? { covDir: covEnv.dir } : {}),
    ...splitOf((proc.events ?? []).map(named), t0),
  };
  const load = wrap ? parseTimeLoad(log, { peakMb: toMb(peakRss), heavyMb: ctx.heavyMb ?? Infinity }) : null; if (load) result.load = load;
  const reportedFiles = new Set(result.results.map((r) => r.file));
  result.msPerTest = result.results.length ? Math.round(durationMs / result.results.length) : null;
  result.silentFiles = batch.files.filter((f) => !reportedFiles.has(f) && !result.fileErrors.some((e) => e.file === f));
  // Every batch leaves a protocol receipt: which project, run and candidate it answers, and a status validated from its own
  // frames. A protocol-invalid but otherwise complete batch is not trusted.
  const titles = result.results.map((r) => String(r.id)).join('\n'); const shown = redactSaved(titles) === titles ? result : { ...result, results: result.results.map((r) => ({ ...r, id: redactSaved(String(r.id)) })) };
  result.receipt = batchReceipt({ req, result: shown, file: path.join(dir, 'control.jsonl'), outputDir: dir });
  if (result.complete && result.receipt.status === 'infra-failure' && !result.receipt.incomplete && !result.receipt.unrepresentable) { result.complete = false; result.failureKind = 'protocol-violation'; result.error = result.receipt.error; }
  fs.writeFileSync(path.join(dir, 'batch.json'), `${safeJson({ ...result, results: undefined, resultCount: result.results.length }, 2)}\n`);
  fs.rmSync(tmp, { recursive: true, force: true });
  return result;
}

// Start-up (until the runner is ready), and per file: loading, fixtures, and the cases themselves; plus what a file left changed.
function splitOf(events, t0) {
  const ready = events.find((e) => e.event === 'runner-ready'); const files = {}; const dirty = [];
  for (const e of events) {
    if (Number.isFinite(e.testMs)) files[e.file] = { startMs: e.startMs, fixtureMs: e.fixtureMs, testMs: e.testMs };
    if (e.stateChanged?.length) dirty.push({ file: e.file, changed: e.stateChanged });
  }
  return { ...(ready ? { startupMs: Math.max(0, ready.at - t0) } : {}), ...(Object.keys(files).length ? { fileSplit: files } : {}), ...(dirty.length ? { dirty } : {}), ran: events.filter((e) => e.event === 'file-start').map((e) => e.file) };
}

// Infrastructure failure class — kept apart from assertion failures so a reader knows what to fix.
// SIGKILL without a timeout is the usual footprint of the OS OOM killer (Linux) or memory-pressure kill (macOS).
// GNU time: "Command terminated by signal 9"; BSD/macOS time: "command terminated abnormally" (no signal number).
const SIGNAL_NAMES = { 6: 'SIGABRT', 9: 'SIGKILL', 11: 'SIGSEGV', 15: 'SIGTERM' };
export function parseTimeTermination(text) {
  const gnu = String(text).match(/Command terminated by signal (\d+)/);
  if (gnu) return { signal: SIGNAL_NAMES[gnu[1]] ?? `SIG${gnu[1]}` };
  if (/command terminated abnormally/i.test(String(text))) return { signal: 'unknown' };
  return null;
}

export function classifyFailure(proc, parsed = {}) {
  if (proc.cancelled) return 'cancelled';
  if (proc.overdue) return 'file-timeout';
  if (proc.timedOut) return 'timeout';
  if (proc.error) return 'spawn-error';
  if (proc.signal === 'SIGKILL' || proc.code === 137) return 'killed-resource-exhaustion-suspected';
  // macOS time cannot name the signal; an OS memory-pressure kill is one candidate, a crash another.
  if (proc.signal === 'unknown') return 'killed-by-signal-unknown';
  if (proc.signal) return `killed-${proc.signal}`;
  if (parsed && parsed.ok === false) return 'no-report';
  return 'runner-crash';
}

// Cross-batch drift: if each later batch starts from a higher floor something outlives its process (e.g. a
// shared server, cache file, or tmpfs) — per-batch processes should return to a flat baseline.
export function rssGrowthWarnings(batchResults) {
  const mbs = batchResults.map((b) => toMb(b.peakRss)).filter((v) => v != null);
  if (mbs.length < 4) return [];
  const half = Math.floor(mbs.length / 2);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const first = avg(mbs.slice(0, half));
  const second = avg(mbs.slice(half));
  return second > first * 1.5 && second - first > 200
    ? [{ kind: 'batch-peak-drift', detail: `later batches average ${Math.round(second)} MB vs ${Math.round(first)} MB earlier — check per-test leaks or growing shared fixtures` }]
    : [];
}

// ---------------------------------------------------------------- context / history / retention

const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');

// Two runs started in the same millisecond share a stamp: each claims a folder of its own, because the first one to finish
// removes the reporter files from its folder and the other would then get no report.
export function claimRunDir(parent, name, out = null) {
  if (out) { fs.mkdirSync(out, { recursive: true }); return { runId: name, runDir: out }; }
  fs.mkdirSync(parent, { recursive: true });
  for (let n = 1; ; n += 1) {
    const runId = n === 1 ? name : `${name}-${n}`;
    const runDir = path.resolve(parent, runId);
    try { fs.mkdirSync(runDir); return { runId, runDir }; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  }
}

export function makeContext(args, root) {
  const config = loadProjectConfig(root);
  const learn = args.mode === 'run' && !args.changed && (args.learnCoverage === true || config.learnCoverage === true);
  const storage = path.join(root, '.ukit', 'storage', 'test-batches');
  const { runId, runDir } = claimRunDir(path.join(storage, 'runs'), `${args.mode}-${stamp()}`, args.out ? path.resolve(root, args.out) : null);
  const pluginDir = path.join(runDir, '.plugin');
  fs.mkdirSync(pluginDir, { recursive: true });
  fs.writeFileSync(path.join(pluginDir, 'ukit_batch_report.py'), PYTEST_PLUGIN);
  const samplerFile = path.join(pluginDir, 'ukit-leak-sampler.cjs');
  fs.writeFileSync(samplerFile, NODE_SAMPLER);
  const reporterFile = path.join(pluginDir, 'ukit-events.mjs');
  fs.writeFileSync(reporterFile, VITEST_EVENTS);
  return {
    reporterFile, root, config, storage, runId, runDir, pluginDir, samplerFile, tmpDir: pluginDir,
    clock: { preflightMs: 0, collectionMs: 0, analysisMs: 0, cachingMs: 0, modelMs: 0, rankingMs: 0, schedulingMs: 0, executionMs: 0 }, cliFilter: args.extra.length > 0,
    extra: args.extra.length ? args.extra : (config.extraArgs ?? []),
    python: args.python ?? config.python ?? null,
    resourceWarnings: args.resourceWarnings || config.resourceWarnings === true,
    splitOversized: !learn && (args.splitOversized || config.splitOversized === true),
    fileTimeoutMs: args.fileTimeoutMs ?? (Number(config.fileTimeoutMs) > 0 ? Number(config.fileTimeoutMs) : null),
    timeoutMs: args.timeoutMs ?? config.timeoutMs ?? DEFAULTS.timeoutMs,
    heavyMb: args.heavyMb ?? config.heavyMb ?? DEFAULTS.heavyMb,
    batchFiles: learn ? 1 : args.batchFiles ?? config.batchFiles ?? DEFAULTS.batchFiles,
    batchCases: args.batchCases ?? config.batchCases ?? null,
    workers: learn ? 1 : (() => { const w = args.workers ?? config.workers ?? 1; return Number.isInteger(w) && w >= 1 ? w : 1; })(),
    criticalFreeMb: args.criticalFreeMb ?? config.criticalFreeMb ?? DEFAULTS.criticalFreeMb,
    // Batches side by side (native program only; the JavaScript path runs them one after another with the same verdict).
    parallelBatches: !learn && Number.isInteger(config.parallelBatches) && config.parallelBatches > 1 ? config.parallelBatches : 1,
    // How long a batch waits for memory before the run is deferred (INCOMPLETE); a project may shorten or extend it.
    lowMemWaitMs: Number.isFinite(config.lowMemWaitMs) && config.lowMemWaitMs >= 0 ? config.lowMemWaitMs : DEFAULTS.lowMemWaitMs,
    persistentWorkers: learn ? false : args.persistentWorkers ?? (typeof config.persistentWorkers === 'boolean' ? config.persistentWorkers : DEFAULTS.persistentWorkers),
    fixtureAffinity: learn ? false : args.fixtureAffinity ?? (typeof config.fixtureAffinity === 'boolean' ? config.fixtureAffinity : DEFAULTS.fixtureAffinity),
    // Verify an isolated snapshot of the current tree (own git worktree + the exact local changes) instead of the live tree.
    isolated: args.isolated ?? config.isolated === true,
    guard: [...(config.guard ?? []), ...args.guard],
    focus: parseFocus([...args.focus, ...(process.env.UKIT_TEST_FOCUS ? [process.env.UKIT_TEST_FOCUS] : [])].join(',')),
    failFast: args.failFast === true,
    // Runtime-coverage learning (UVE add-only lane): one test file per fresh process, inspector preload in every Node child.
    learnCoverage: learn,
  };
}

/**
 * What an update finds in the verification stores of a project, each against the version this product reads and writes:
 * `current`, `absent`, `other-version` (left where it is; its reader ignores it, so the next run starts cold there) or `unreadable`.
 */
export async function checkVerificationStores(root) {
  const { CHECKPOINT_SCHEMA } = await import('./lib/impact.mjs'); const { TEST_INDEX_SCHEMA } = await import('./uve-test-index.mjs');
  const uveDir = path.join(root, '.ukit', 'storage', 'uve'); const batches = path.join(root, '.ukit', 'storage', 'test-batches');
  const under = (dir, re) => { try { return fs.readdirSync(dir).filter((n) => re.test(n)).map((n) => path.join(dir, n)); } catch { return []; } };
  const stores = [
    ['environment', [uve.uveStatePath(root)], uve.UVE_STATE_SCHEMA], ['history', [path.join(batches, 'history.json')], HISTORY_SCHEMA],
    ['test index', under(batches, /^test-index-.+\.json$/), TEST_INDEX_SCHEMA], ['coverage map', [path.join(root, cov.COVERAGE_MAP_REL)], 1],
    ['impact checkpoint', under(path.join(uveDir, 'impact', 'cache'), /^checkpoint-.+\.json$/), CHECKPOINT_SCHEMA], ['evidence', under(uve.evidenceDir(root), /\.json$/), uve.UVE_SCHEMA],
  ];
  return stores.map(([store, files, expected]) => {
    const found = files.filter((f) => fs.existsSync(f)).map((f) => { try { const v = JSON.parse(fs.readFileSync(f, 'utf8')); return v.schema ?? v.version ?? (store === 'history' ? HISTORY_SCHEMA : null); } catch { return 'unreadable'; } });
    const odd = found.filter((v) => v !== expected);
    return { store, expected, files: found.length, incompatible: odd.length, status: !found.length ? 'absent' : !odd.length ? 'current' : odd.every((v) => v === 'unreadable') ? 'unreadable' : 'other-version' };
  });
}

export function readHistory(storage) {
  try {
    const h = JSON.parse(fs.readFileSync(path.join(storage, 'history.json'), 'utf8'));
    if (!h || typeof h !== 'object' || (h.schema !== undefined && h.schema !== HISTORY_SCHEMA)) return { files: {} };
    return h;
  } catch { return { files: {} }; }
}

// Only single-file batches give per-file memory truth; multi-file peaks stay batch-level evidence.
// Per-file durations come from the framework report of any completed batch (planning hint for balancing).
export function updateHistory(history, batchResults, plan = null) {
  const next = { schema: HISTORY_SCHEMA, files: { ...(history.files ?? {}) }, batchPeakMb: { ...(history.batchPeakMb ?? {}) }, updatedAt: new Date().toISOString() };
  for (const b of batchResults) {
    if (!b.complete || !b.fileMs) continue;
    // A failed/errored file's duration is the time to fail (e.g. a 10 ms import error), not a
    // steady-state sample — recording it would poison the ratchet baseline with a bogus fast
    // run that later real runs then "regress" against. Sol advisor F-a81d7fd8 (batch 35).
    const bad = new Set((b.results ?? []).filter((r) => r.outcome === 'failed' || r.outcome === 'error').map((r) => r.file ?? String(r.id).split('::')[0])); // jest/vitest ids are `file > suite > test`
    for (const fe of b.fileErrors ?? []) if (fe.file) bad.add(fe.file);
    for (const [file, ms] of Object.entries(b.fileMs)) {
      if (b.files.includes(file) && Number.isFinite(ms) && !bad.has(file)) next.files[file] = { ...(next.files[file] ?? {}), ms, msRuns: [...(next.files[file]?.msRuns ?? []), ms].slice(-HIST_RUNS), at: next.updatedAt };
    }
  }
  for (const b of batchResults) if (b.complete) for (const [file, x] of Object.entries(b.fileSplit ?? {})) if (next.files[file]) next.files[file] = { ...next.files[file], startMs: x.startMs, fixtureMs: x.fixtureMs };
  for (const b of batchResults) if (b.complete && b.ran) { // a file that left its interpreter changed gets one of its own from now on
    const left = new Set((b.dirty ?? []).map((x) => x.file));
    for (const file of b.ran) if (left.has(file)) next.files[file] = { ...next.files[file], leavesState: true }; else if (next.files[file]?.leavesState) next.files[file] = { ...next.files[file], leavesState: false };
  }
  const failedNow = [];
  for (const b of batchResults) { // failure flag: only complete batches are authoritative, others keep the previous flag
    if (!b.complete) continue;
    const bad = new Set((b.results ?? []).filter((r) => r.outcome === 'failed' || r.outcome === 'error').map((r) => r.file ?? String(r.id).split('::')[0])); // jest/vitest ids are `file > suite > test`
    for (const fe of b.fileErrors ?? []) if (fe.file) bad.add(fe.file);
    for (const file of b.files) {
      if (bad.has(file)) failedNow.push(file);
      if (bad.has(file)) next.files[file] = { ...(next.files[file] ?? {}), failed: true, failedAt: [...new Set([...(next.files[file]?.failedAt ?? []), next.updatedAt])].slice(-HIST_FAILURES) };
      else if (b.split || b.selectors) continue;
      else if (next.files[file]?.failed) next.files[file] = { ...next.files[file], failed: false }; // clear only; never create entries
    }
  }
  for (const [file, changed] of Object.entries(cov.hiddenFailures(plan, failedNow, history))) next.files[file].failedWith = cov.rememberFailedWith(next.files[file].failedWith, changed, next.updatedAt);
  for (const b of batchResults) {
    // Planning estimate only (never blamed on a file): the largest process seen while this file's batch ran.
    if (b.complete && b.files.length > 1 && b.peakRss != null) for (const f of b.files) next.batchPeakMb[f] = toMb(b.peakRss);
    if (b.complete && b.files.length === 1 && !b.split && b.peakRss != null) {
      next.files[b.files[0]] = { ...(next.files[b.files[0]] ?? {}), isolatedPeakMb: toMb(b.peakRss), ms: b.fileMs?.[b.files[0]] ?? b.durationMs, ...(b.load ? { bound: b.load.bound } : {}), at: next.updatedAt };
    }
  }
  return next;
}

// Keep the newest N run directories; superseded runs (and their logs) are removed so nothing piles up.
export function pruneRuns(storage, keep = DEFAULTS.keepRuns) {
  const runs = path.join(storage, 'runs');
  let names = [];
  const RUN_RE = /^(?:run|plan|audit|detect-leaks)-(.+)$/;
  const when = (n) => n.match(RUN_RE)[1];
  try { names = fs.readdirSync(runs).filter((n) => RUN_RE.test(n)).sort((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0)); } catch { return []; }
  const drop = names.slice(0, Math.max(0, names.length - keep));
  for (const n of drop) fs.rmSync(path.join(runs, n), { recursive: true, force: true });
  return drop;
}

// config.exclusiveResources: `["port:5432"]` (used by the whole suite) or `{ "port:5432": ["tests/db/"] }` (used by the files below
// these prefixes). Resource → prefixes.
export function resourceMap(config) {
  const raw = config?.exclusiveResources ?? [];
  const shared = declaredNeeds('', config ?? {}).needs.filter((n) => n.exclusive || n.workers).map((n) => [`${n.kind}:${n.name}`, n.tests]);
  const entries = Array.isArray(raw) ? raw.map((name) => [name, ['']]) : typeof raw === 'object' ? Object.entries(raw).map(([name, at]) => [name, [at].flat().filter((x) => typeof x === 'string')]) : [];
  return Object.fromEntries([...shared, ...entries].filter(([name]) => typeof name === 'string' && name.trim()).map(([name, at]) => [name.trim(), at]));
}

// Two files that need the same exclusive resource must not run side by side: a batch holding both runs with one worker.
// A service with a connection limit is held by one run at a time too, and that run keeps its workers below the limit.
function sharedUses(config) {
  const limited = declaredNeeds('', config ?? {}).needs.filter((n) => n.workers && !n.exclusive); const most = new Map(limited.map((n) => [`${n.kind}:${n.name}`, n.workers]));
  return Object.entries(resourceMap(config)).map(([name, at]) => [at, most.get(name) ?? 1]);
}
function serializeShared(batches, config) {
  const uses = sharedUses(config);
  const room = (b) => Math.min(b.workers, ...uses.filter(([at, n]) => b.files.filter((f) => at.some((x) => f.startsWith(x))).length > n).map(([, n]) => n));
  return batches.map((b) => (b.workers > 1 && room(b) < b.workers ? { ...b, workers: room(b) } : b));
}

// Time spent finding tests counts as verification time: every discovery of a run adds to ctx.clock.
const clocked = (ctx, fn) => { const t0 = performance.now(); try { return fn(); } finally { if (ctx.clock) ctx.clock.collectionMs += performance.now() - t0; } };
// A test path given on the command line must lie inside the project. Checked before the framework is asked, because some
// frameworks (pytest) already import, so execute, a file while listing it. An option's value (`-c ../pytest.ini`) is not a test path.
function outsideProject(ctx) {
  const extra = ctx.extra ?? [];
  const out = extra.filter((a, i) => {
    if (a.startsWith('-') || /^--?[^=]+$/.test(extra[i - 1] ?? '')) return false;
    const rel = path.relative(ctx.root, path.resolve(ctx.root, a.split('::')[0]));
    return rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel);
  });
  return out.length ? { ok: false, error: `outside the project, not executed: ${out.join(', ')}` } : null;
}
// Discovery through the persistent test index. Filters given on the command line describe one run, not the project: not stored.
export const discoverTests = (ctx, adapter, only = null) => outsideProject(ctx) ?? clocked(ctx, () => discoverIndexed(ctx, adapter, { only, config: ctx.config ?? {}, resources: Object.entries(resourceMap(ctx.config)), suiteOf: (f) => categoryFor(f, ctx.config), isolation: isolationPolicy(adapter.name, { persistent: Boolean(ctx.persistentWorkers) }).mode, persist: !ctx.cliFilter && Boolean(ctx.storage) }));
// The files alone. Where a framework defines a test file by its cases, the index supplies them without a full collection.
function discoverFiles(ctx, adapter) {
  const stamp = filesStamp(ctx.root); // taken first: a file that appears during the listing makes planning list again
  const d = outsideProject(ctx) ?? clocked(ctx, () => adapter.discover({ ...ctx, filesOnly: true }));
  if (d.ok) ctx.known = { ...d, stamp }; // planning does not list the same files again
  return d.ok && d.filesHaveCases ? discoverTests(ctx, adapter) : d;
}

// The index only sets which cases are EXPECTED. When a file whose cases were taken from it reports others (cases generated from data
// no key covers, a forged record), the framework is asked again for exactly that file, so a stale record never decides a verdict.
function correctInventory(ctx, adapter, { inventory, reusedFiles }, batchResults) {
  if (!inventory.ids || !reusedFiles?.length) return [];
  const want = new Map(reusedFiles.map((f) => [f, new Set()])); for (const id of inventory.ids) want.get(id.slice(0, id.search(/ > |::/)))?.add(id);
  const got = new Map(); const lost = new Set();
  for (const b of batchResults) { if (!b.complete) for (const f of b.files) lost.add(f); for (const r of b.results ?? []) got.set(r.file, (got.get(r.file) ?? new Map()).set(r.id, r.outcome)); }
  const wrong = reusedFiles.filter((f) => { if (lost.has(f)) return false; const seen = got.get(f) ?? new Map(); return [...want.get(f)].some((id) => !seen.has(id)) || [...seen].some(([id, o]) => o !== 'skipped' && !want.get(f).has(id)); });
  if (!wrong.length) return [];
  forgetCases(ctx.storage, adapter.name, wrong);
  const fresh = discoverTests(ctx, adapter, wrong);
  if (!fresh.ok || !Array.isArray(fresh.tests)) return [];
  const drop = new Set(wrong.flatMap((f) => [...want.get(f)]));
  inventory.ids = [...inventory.ids.filter((id) => !drop.has(id)), ...new Set(fresh.tests.map((t) => t.id))];
  return wrong;
}

async function discoverAndPlan(ctx, adapter, deps = {}) {
  const discovered = discoverTests(ctx, adapter, ctx.onlyFiles ?? null);
  if (!discovered.ok) return { error: discovered.error, version: discovered.version };
  if (ctx.onlyFiles) { // UVE selection: a subset of the discovered universe (the plan accounts for the rest)
    const keep = new Set(ctx.onlyFiles);
    discovered.files = (discovered.files ?? []).filter((f) => keep.has(toPosix(f)));
    if (Array.isArray(discovered.tests)) discovered.tests = discovered.tests.filter((t) => keep.has(toPosix(t.file)));
  }
  const inventory = buildInventory(discovered);
  const sizes = readDeclaredSizes(ctx.root, inventory.files);
  const history = readHistory(ctx.storage);
  const devChanged = gitChangedFiles(ctx.root);
  const newFiles = gitNewFiles(ctx.root);
  const t0 = performance.now();
  const { batches, planner } = await (deps.scheduleBatches ?? scheduleBatches)(inventory, { focus: ctx.focus, order: ctx.onlyFiles, devChanged, newFiles, batchFiles: ctx.batchFiles, batchCases: ctx.batchCases, budgets: resolveBudgets(ctx.config), config: ctx.config, history, sizes, workers: ctx.workers, splitOversized: ctx.splitOversized && adapter.selectsIds === true,
    ...(ctx.fixtureAffinity || ctx.persistentWorkers ? { affinity: buildAffinity(ctx.root, inventory.files) } : {}), persistent: Boolean(ctx.persistentWorkers && adapter.reuseArgs) });
  if (ctx.clock) ctx.clock.schedulingMs += performance.now() - t0;
  const check = verifyPlan(inventory, batches);
  if (check.missing.length || check.duplicated.length || check.extra.length) return { error: `internal plan invariant broken: ${JSON.stringify(check)}`, version: discovered.version };
  const failFirst = failFirstSummary(batches, priorityTiers(inventory.files, { history, focus: ctx.focus, devChanged, newFiles }));
  return { inventory, batches, planner, failFirst, collection: discovered.collection ?? null, reusedFiles: discovered.reusedFiles ?? [], version: discovered.version, oversized: oversizedFiles(inventory, resolveBudgets(ctx.config), ctx.config, sizes) };
}

// ---------------------------------------------------------------- modes

export async function runSuite(ctx, framework, deps = {}) {
  if (process.env.UKIT_UVE_SLOTS === '0' || deps.slots === false) return runSuiteLeased(ctx, framework, deps);
  const { acquireSlot, predictMemMb, recordRss } = await import('./uve-slots.mjs');
  const rssKey = `${ctx.root}|${framework}`;
  // Runs naming the same exclusive resource never overlap on this machine.
  const exclusiveResources = Object.keys(resourceMap(ctx.config)).sort();
  // A release verification goes ahead of ordinary runs; UKIT_UVE_PRIORITY=urgent marks one urgent run. Both only a bounded number of times in a row.
  const priority = uve.purposeFromEnv() === 'release' ? 'release' : process.env.UKIT_UVE_PRIORITY ?? 'normal'; // an unknown name counts as normal
  const slot = await (deps.acquireSlot ?? acquireSlot)({ project: ctx.root, priority, exclusiveResources, memEstimateMb: predictMemMb(rssKey) * (ctx.parallelBatches ?? 1), timeoutMs: Number(process.env.UKIT_UVE_SLOT_TIMEOUT_MS) || 600_000, ...(ctx.signal ? { signal: ctx.signal, installHandlers: false } : {}) });
  if (!slot.ok) {
    return { runId: ctx.runId, framework, verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: slot.detail, ...(slot.cancelled ? { cancelled: { signal: ctx.signal?.reason ?? null, beforeBatch: 1 } } : { busy: true }) };
  }
  try {
    const out = await runSuiteLeased(ctx, framework, deps);
    const peak = Math.max(0, ...(out.batchDetail ?? []).map((b) => b.peakMb ?? 0));
    if (peak > 0) recordRss(rssKey, peak);
    return out;
  } finally { slot.release(); }
}

// Persistent-worker gate. A batch the planner marked `reuse` runs with state shared between its files. Reuse is only
// trusted when the outcome is clean (complete, every file reported, nothing failed). Anything else is treated as
// possible contamination: the batch is re-run in a fresh process (authoritative result), and when the fresh run is
// cleaner than the reused one the worker is retired (`dirty`) so every later batch runs fresh too (shouldRecycle).
const batchClean = (r) => r.complete && r.fileErrors.length === 0 && r.silentFiles.length === 0 && r.results.every((x) => x.outcome !== 'failed' && x.outcome !== 'error');
const failCount = (r) => r.results.filter((x) => x.outcome === 'failed' || x.outcome === 'error').length + r.fileErrors.length + (r.complete ? 0 : 1);
/** Progress of one finished batch. What failed is named now, not after the last batch: the rest of the run can take minutes. */
export function batchProgress(b, n, language = null) {
  const bad = [...new Set([...b.results.filter((x) => x.outcome === 'failed' || x.outcome === 'error').map((x) => x.id), ...b.fileErrors.map((e) => `${e.file}: ${String(e.message).split('\n')[0].slice(0, 200)}`)])];
  const sec = Math.round(b.durationMs / 1000); const vi = language === 'vi'; const tag = vi ? '[kiểm thử]' : '[test-batches]'; const more = bad.length - 10;
  return [vi ? `${tag} nhóm ${b.index}/${n}: ${b.results.length} kết quả, ${sec} giây${b.complete ? '' : ` CHƯA XONG (${b.error})`}`
    : `${tag} batch ${b.index}/${n}: ${b.results.length} results, ${toMb(b.peakRss) ?? '?'} MB, ${sec} s${b.complete ? '' : ` INCOMPLETE (${b.error})`}`,
  ...bad.slice(0, 10).map((x) => `${tag}   ${vi ? 'HỎNG' : 'FAILED'} ${x}`), ...(more > 0 ? [`${tag}   ${vi ? `… còn ${more} kiểm thử hỏng nữa trong nhóm này` : `… ${more} more failed in this batch`}`] : [])].map((l) => `${l}\n`).join('');
}
/** A runner that ended without a report has said why (an option it does not know, a broken config): its first error line. */
const firstError = (log) => { const l = log.replace(/\x1b\[[0-9;]*m/g, '').split('\n').find((x) => /error/i.test(x)); return l ? `; the runner said: ${l.trim().slice(0, 200)}` : ''; };
export async function runWithReuseGate(ctx, adapter, batch, worker, deps = {}) {
  const run = deps.runBatch ?? runBatch;
  const decl = reuseDeclaration((deps.manifestFor ?? adapterManifest)(adapter.name));
  if (ctx.persistentWorkers && batch.reuse && adapter.reuseArgs && worker && !decl.declared) {
    worker.fallbacks.push({ index: batch.index, reason: `reuse refused: ${decl.reason}` });
    return run(ctx, adapter, batch);
  }
  const decision = worker ? shouldRecycle({ busy: false, dirty: worker.dirty, actions: worker.actions, rssMb: worker.rssMb ?? null }, ctx.recyclePolicy ?? DEFAULT_RECYCLE) : { recycle: true };
  if (worker && decision.recycle && !worker.recycleReason) worker.recycleReason = decision.reason;
  if (!ctx.persistentWorkers || !batch.reuse || !adapter.reuseArgs || !worker || decision.recycle) return run(ctx, adapter, batch);
  const reused = await run({ ...ctx, reuse: true }, adapter, batch);
  worker.reusedBatches += 1; worker.actions += batch.files.length;
  worker.rssMb = toMb(reused.peakRss);
  if (batchClean(reused) || reused.cancelled) return reused;
  const fresh = await run({ ...ctx, reuse: false }, adapter, { ...batch, index: batch.index });
  const contaminated = failCount(fresh) < failCount(reused);
  if (contaminated) worker.dirty = true;
  worker.fallbacks.push({ index: batch.index, reason: contaminated ? 'contamination: fresh process is cleaner than reused worker' : 'reused batch not clean; fresh process confirms the same outcome', reusedFailures: failCount(reused), freshFailures: failCount(fresh) });
  return fresh;
}

// Files that ran in one interpreter share it. When a file left it changed, the results of the files after it say nothing about them:
// they run again in a new process, and only that result counts.
export async function runInCleanState(ctx, adapter, batch, worker, deps = {}, again = false) {
  const first = await runWithReuseGate(ctx, adapter, batch, worker, deps);
  const from = first.complete && first.dirty ? first.ran.indexOf(first.dirty[0].file) : -1; const later = from < 0 ? [] : first.ran.slice(from + 1).filter((f) => f !== first.dirty[0].file);
  if (!later.length) return first;
  if (ctx.signal?.aborted) return unfinished(first, ctx);
    const part = (files) => runInCleanState(ctx, adapter, { ...batch, files, ...(batch.selectors ? { selectors: batch.selectors.filter((id) => files.includes(id.split('::')[0])) } : {}) }, worker, deps, true);
  // Once together; when that leaves changes as well, one process per file, so the work stays linear in the number of files.
  let second = null; for (const files of again ? later.map((f) => [f]) : [later]) { const next = await part(files); second = second ? joinResults(second, next) : next; if (!next.complete) break; }
  return joinResults(withoutFiles(first, later), second);
}
const withoutFiles = (r, files) => {
  const redo = new Set(files); const own = (x) => !redo.has(x.file);
  return { ...r, results: r.results.filter(own), fileErrors: r.fileErrors.filter(own), silentFiles: r.silentFiles.filter((f) => !redo.has(f)), dirty: [r.dirty[0]], rerun: [{ files, after: r.dirty[0].file, changed: r.dirty[0].changed }] };
};
// Cancelled before the process whose result was to count: what is known so far proves nothing.
const unfinished = (r, ctx) => ({ ...r, complete: false, cancelled: true, failureKind: 'cancelled', error: `cancelled by ${ctx.signal?.reason ?? 'the caller'}` });
// Two processes that answer for one batch: the later one decides how it ended, everything measured is kept.
function joinResults(a, b) {
  const most = (k) => (a[k] == null && b[k] == null ? null : Math.max(a[k] ?? 0, b[k] ?? 0)); const both = (k) => [...(a[k] ?? []), ...(b[k] ?? [])];
  return { ...b, index: a.index, files: a.files, cases: a.cases, durationMs: a.durationMs + b.durationMs, startupMs: (a.startupMs ?? 0) + (b.startupMs ?? 0), peakRss: most('peakRss'), fileMs: { ...a.fileMs, ...b.fileMs }, fileSplit: { ...a.fileSplit, ...b.fileSplit },
    ran: [...new Set(both('ran'))], ...Object.fromEntries(['results', 'fileErrors', 'silentFiles', 'liveThreads', 'liveChildren', 'dirty', 'rerun'].map((k) => [k, both(k)])) };
}

// Opt-in (uve.resourceCoordinator): size in-run workers from the machine-wide lease so concurrent runs share one budget.
async function runSuiteLeased(ctx, framework, deps = {}) {
  const lease = (deps.leaseWorkers ?? (await import('./uve-resources.mjs')).leaseWorkers)(ctx);
  if (!lease) return runSuiteInner(ctx, framework, deps);
  try {
    const out = await runSuiteInner({ ...ctx, workers: lease.slots, parallelBatches: 1 }, framework, deps); // the lease covers one batch's workers
    return { ...out, workerLease: { slots: lease.slots, budget: lease.budget, holders: lease.holders, reason: lease.reason } };
  } finally { lease.release(); }
}

// Every run names the exact candidate it verified (<runDir>/candidate.json). The live-tree run re-reads it at the end: a source
// or environment input that moved meanwhile is reported, and evidence for affected tests is dropped by recordEvidence. With
// `isolated` the batches run in a private snapshot, so edits in the project cannot reach them at all.
const candidateOptions = (ctx, framework, version) => ({ runner: { name: framework, version: version ?? null }, envNames: ctx.config?.envContract ?? [], extraInputs: ctx.config?.candidateInputs ?? [] });
const declared = (m) => (m ? { candidateFiles: [...new Set([...Object.keys(m.inputs), ...Object.keys(m.discovery.config), ...Object.keys(m.generated)])].sort(), candidateFixtures: m.discovery.fixtureRoots } : {});
async function runSuiteInner(ctx, framework, deps = {}) {
  const opts = candidateOptions(ctx, framework, runnerVersion(ctx.root, framework));
  let manifest = null; let snap = null;
  // A tree edited while it is being copied gives no exact snapshot: describe and copy again a few times before refusing.
  for (let i = 0; ctx.isolated && i < 5 && !snap?.ok; i += 1) {
    const capture = new Map();
    try { manifest = candidateManifest(ctx.root, { ...opts, capture }); snap = createSnapshot(ctx.root, manifest, { capture }); } catch (e) { snap = { ok: false, reason: `candidate could not be described (${e.message})` }; }
    if (!snap.ok && !snap.moving) break;
  }
  if (snap?.ok) try { writeCandidate(path.join(ctx.runDir, 'candidate.json'), manifest); } catch { /* reported by finishCandidate */ }
  if (!ctx.isolated) try { manifest = candidateManifest(ctx.root, opts); writeCandidate(path.join(ctx.runDir, 'candidate.json'), manifest); } catch { manifest = null; } // identity is evidence, never a reason a run cannot start
  if (!ctx.isolated) {
    const out = await runCandidate({ ...ctx, ...declared(manifest), candidateId: ctx.candidateId ?? manifest?.candidateId, snapshotId: manifest?.candidateId }, framework, deps);
    if (!manifest) return out;
    const drift = (() => { try { return candidateDrift(manifest, candidateManifest(ctx.root, opts)); } catch { return { moved: null, paths: [], sections: [] }; } })();
    if (drift.moved) (out.warnings ??= []).push({ kind: 'candidate-moved', detail: `the tree changed while it was being verified (${[...drift.paths.slice(0, 5), ...(drift.commitMoved ? ['HEAD'] : [])].join(', ') || drift.sections.join(', ')}); this result does not cover the new content` });
    return finishCandidate(ctx, { ...out, candidate: { id: manifest.candidateId, commit: manifest.source.commit, origin: manifest.source.origin, isolated: false, ...drift } });
  }
  if (!snap.ok) return { runId: ctx.runId, framework, verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: `isolated snapshot refused: ${snap.reason}` };
  try {
    const out = await runCandidate({ ...ctx, ...declared(manifest), root: snap.tree, projectRoot: ctx.root, candidateId: ctx.candidateId ?? manifest.candidateId, snapshotId: manifest.candidateId }, framework, deps);
    const after = snap.verify();
    if (!after.ok) {
      (out.warnings ??= []).push({ kind: 'snapshot-mutated', detail: `the run changed its own snapshot (${after.paths.slice(0, 5).join(', ')}): no evidence is recorded` });
      for (const r of Object.values(out.fileResults ?? {})) r.snapshotMutated = true;
    }
    return finishCandidate(ctx, { ...out, candidate: { id: manifest.candidateId, commit: manifest.source.commit, origin: manifest.source.origin, isolated: true, moved: !after.ok, paths: after.paths, sections: [] } });
  } finally { snap.release(); }
}
function finishCandidate(ctx, out) {
  // The record on disk must still hash to its own id; one that was rewritten during the run identifies nothing.
  const stored = (() => { try { return JSON.parse(fs.readFileSync(path.join(ctx.runDir, 'candidate.json'), 'utf8')); } catch { return null; } })();
  if (!candidateIntact(stored) || stored.candidateId !== out.candidate.id) {
    out.candidate.recordIntact = false;
    (out.warnings ??= []).push({ kind: 'candidate-record-altered', detail: 'candidate.json no longer matches the candidate this run verified: no evidence is recorded' });
    for (const r of Object.values(out.fileResults ?? {})) r.snapshotMutated = true;
  }
  if (fs.existsSync(path.join(ctx.runDir, 'summary.json'))) fs.writeFileSync(path.join(ctx.runDir, 'summary.json'), `${safeJson(out, 2)}\n`);
  return out;
}

// What the native program needs to know about a finished process to decide what happens next.
const reportOf = (r) => ({
  complete: r.complete, cancelled: r.cancelled === true, failures: [...r.results.filter((x) => x.outcome === 'failed' || x.outcome === 'error'), ...r.fileErrors].map((x) => x.file ?? null),
  silent: r.silentFiles, dirtyFile: r.dirty?.[0]?.file ?? null, ran: r.ran ?? [], peakMb: toMb(r.peakRss),
});
// The batches of one run, executed by the native program. `native: false` = it cannot (or an executor was passed in): the loop in
// runCandidate runs them with the same rules. Once a process was started the run is never repeated the other way.
async function runNatively(ctx, adapter, batches, worker, deps) {
  const js = (reason) => ({ native: false, execution: { backend: 'js', reason } });
  if (deps.runBatch || deps.waitForMemory) return js('executor passed in');
  if (ctx.signal?.aborted) return js('cancelled');
  const ready = await executorReady({ ours: uve.nativeIsOurs({ env: process.env }) });
  if (!ready.native) return js(ready.reason);
  const uses = Object.entries(resourceMap(ctx.config)); const byIndex = new Map(batches.map((b) => [b.index, b]));
  const workers = Math.max(ctx.workers ?? 1, ...batches.map((b) => b.workers ?? 1)); const decl = reuseDeclaration((deps.manifestFor ?? adapterManifest)(adapter.name));
  const policy = ctx.recyclePolicy ?? DEFAULT_RECYCLE; const answers = new Map(); const results = new Map(); const open = new Set();
  const request = {
    batches: batches.map((b) => ({ index: b.index, files: b.files, reuse: b.reuse === true, exclusive: uses.filter(([, at]) => b.files.some((f) => at.some((x) => f.startsWith(x)))).map(([name]) => name) })),
    failFast: ctx.failFast === true, parallel: ctx.parallelBatches ?? 1, workers, workerMb: workerMbFromHistory(ctx.storage),
    memory: { criticalFreeMb: ctx.criticalFreeMb ?? 0, maxWaitMs: ctx.lowMemWaitMs ?? DEFAULTS.lowMemWaitMs, pollMs: DEFAULTS.lowMemPollMs },
    reuse: ctx.persistentWorkers && adapter.reuseArgs ? { refused: decl.declared ? null : decl.reason, maxActions: policy.maxActions, maxRssMb: policy.maxRssMb } : null,
  };
  const close = (index, runs, complete) => {
    let result = null;
    for (const { id, without } of runs) { const r = without.length ? withoutFiles(answers.get(id), without) : answers.get(id); result = result ? joinResults(result, r) : r; answers.delete(id); }
    if (!complete && result.complete) result = unfinished(result, ctx);
    open.delete(index); results.set(index, result);
    ctx.onEvent?.({ event: 'batch-end', batch: index, complete: result.complete, reported: result.results.length, failed: failCount(result), durationMs: result.durationMs });
    deps.onBatch?.(result, batches.length);
  };
  const lastOf = new Map(); // batch → the process that answered last
  const out = await execute(request, {
    signal: ctx.signal, candidateId: ctx.candidateId ?? ctx.runId,
    prepare: (need) => {
      const whole = byIndex.get(need.batch); const part = need.files.length === whole.files.length ? whole : { ...whole, files: need.files, ...(whole.selectors ? { selectors: whole.selectors.filter((id) => need.files.includes(id.split('::')[0])) } : {}) };
      const batch = need.workers < (part.workers ?? ctx.workers ?? 1) ? { ...part, workers: need.workers } : part;
      const keep = (r) => { answers.set(need.id, r); lastOf.set(need.batch, need.id); return reportOf(r); };
      const p = prepareBatch(need.reuse ? { ...ctx, reuse: true } : ctx, adapter, batch);
      return p.result ? { report: keep(p.result) } : { spec: p.spec, finish: (proc) => keep(p.finish(proc)) };
    },
    onFrame: (f) => {
      if (f.event === 'batch-start') { open.add(f.batch); ctx.onEvent?.({ event: 'batch-start', batch: f.batch, of: batches.length, files: f.files }); }
      if (f.event === 'batch-end') close(f.batch, f.runs, f.complete);
    },
  });
  if (!out.ok && !out.started) return js(`native: ${out.reason}`);
  if (!out.ok) for (const index of [...open]) if (lastOf.has(index)) close(index, [{ id: lastOf.get(index), without: [] }], false);
  const { stopped = null, reuse = null } = out; const first = batches.find((b) => !results.has(b.index))?.index; let deferred = null;
  if (!out.ok) deferred = first == null ? null : `the native program ended (${out.reason}) before batch ${first}; remaining batches not started`;
  else if (stopped?.reason === 'cancelled') deferred = `cancelled by ${ctx.signal?.reason ?? 'the caller'} before batch ${stopped.batch}; remaining batches not started`;
  else if (stopped?.reason === 'memory') deferred = lowMemory({ freeMb: stopped.freeMb, waitedMs: stopped.waitedMs }, ctx, stopped.batch);
  if (reuse) Object.assign(worker, { reusedBatches: reuse.reusedBatches, fallbacks: reuse.fallbacks, dirty: reuse.retired, ...(reuse.recycled ? { recycleReason: reuse.recycled } : {}) });
  return { native: true, results: batches.map((b) => results.get(b.index)).filter(Boolean), deferred, failFastStopped: stopped?.reason === 'fail-fast' ? stopped.batch : null, execution: { backend: 'native', reason: out.ok ? null : out.reason, ...out.limits } };
}
const lowMemory = (mem, ctx, index) => `available memory ${mem.freeMb} MB stayed below ${ctx.criticalFreeMb} MB for ${Math.round(mem.waitedMs / 1000)} s before batch ${index}; remaining batches not started — free memory and rerun`;

async function runCandidate(ctx, framework, deps = {}) {
  const adapter = ADAPTERS[framework];
  const startedAt = new Date().toISOString();
  const planned = await discoverAndPlan(ctx, adapter, deps);
  if (planned.error) {
    return { runId: ctx.runId, framework, frameworkVersion: planned.version ?? null, verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: planned.error };
  }
  const { inventory, batches } = planned;
  const lacking = missingNeeds(ctx.root, inventory.files.map(toPosix)).filter((f) => !ctx.config?.preflight?.ignore?.includes?.(f.id));
  if (lacking.length) return { frameworkVersion: planned.version ?? null, ...environmentRefusal(ctx, framework, { ok: false, failures: lacking, warnings: [], regenerated: [], checked: ['need-missing'] }) };
  const policy = isolationPolicy(framework, { persistent: Boolean(ctx.persistentWorkers) });
  ctx.fileAccess ??= fileAccess(ctx.root, { extra: [ctx.runDir] });
  fs.writeFileSync(path.join(ctx.runDir, 'manifest.json'), `${safeJson({ framework, isolationPolicy: policy, planner: planned.planner, workers: ctx.workers, files: inventory.files, ids: inventory.ids, batches: batches.map((b) => ({ index: b.index, files: b.files, cases: b.cases, ...(b.selectors ? { selectors: b.selectors, split: b.split } : {}), ...(b.workers != null ? { workers: b.workers } : {}) })) }, 2)}\n`);
  const guard = ctx.guard.length ? createGuard(ctx.root, ctx.guard) : null;
  const batchResults = [];
  const worker = { actions: 0, dirty: false, fallbacks: [], reusedBatches: 0 };
  let deferred = null;
  let failFastStopped = null;
  const ran = await runNatively(ctx, adapter, batches, worker, deps);
  if (ran.native) ({ deferred, failFastStopped } = ran);
  if (ran.native) batchResults.push(...ran.results);
  else for (const batch of batches) {
    if (ctx.signal?.aborted) { deferred = `cancelled by ${ctx.signal.reason} before batch ${batch.index}; remaining batches not started`; break; }
    const mem = await (deps.waitForMemory ?? waitForMemory)({ criticalFreeMb: ctx.criticalFreeMb, maxWaitMs: ctx.lowMemWaitMs ?? DEFAULTS.lowMemWaitMs, pollMs: DEFAULTS.lowMemPollMs, signal: ctx.signal });
    if (!mem.ok) { deferred = lowMemory(mem, ctx, batch.index); break; }
    ctx.onEvent?.({ event: 'batch-start', batch: batch.index, of: batches.length, files: batch.files.length });
    const result = await runInCleanState(ctx, adapter, batch, worker, deps);
    ctx.onEvent?.({ event: 'batch-end', batch: batch.index, complete: result.complete, reported: result.results.length, failed: failCount(result), durationMs: result.durationMs });
    batchResults.push(result);
    deps.onBatch?.(result, batches.length);
    if (ctx.failFast && !batchClean(result)) { failFastStopped = batch.index; break; }
  }
  const recollected = failFastStopped || deferred || ctx.signal?.aborted ? [] : correctInventory(ctx, adapter, planned, batchResults);
  const touched = guard ? guard.check() : null;
  const summary = aggregate({ inventory, batches, batchResults, guard: touched, heavyMb: ctx.heavyMb, framework, version: planned.version, runId: ctx.runId, startedAt, finishedAt: new Date().toISOString(), deferred, workers: ctx.workers, failFast: ctx.failFast === true });
  await judgeRun(summary, { inventory, batches, batchResults, changed: Boolean(touched?.changed?.length), deferred, failFast: ctx.failFast === true, expected: ctx.onlyFiles ?? [] }, { run: deps.runNative });
  // A target cargo refuses was left out of a batch: when that leaves no test run at all, this is no pass (the empty-inventory rule).
  if (summary.verdict === 'PASS' && batchResults.some((b) => b.refused) && !Object.entries(summary.counts).some(([outcome, n]) => outcome !== 'skipped' && n)) {
    Object.assign(summary, { verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE }); summary.warnings.push('no test ran: cargo left out what the batches held, so this is not a pass');
  }
  if (ctx.signal?.aborted) summary.cancelled = { signal: ctx.signal.reason, completedBatches: batchResults.filter((b) => b.complete).map((b) => b.index), notRun: summary.batches.notRun };
  summary.oversized = planned.oversized;
  if (planned.collection) summary.collection = { ...planned.collection, recollected };
  if (planned.failFirst) summary.failFirst = planned.failFirst;
  summary.isolationPolicy = policy; summary.planner = planned.planner; summary.execution = ran.execution;
  if (ctx.fileAccess.mode === 'restricted') { const { prefix, ...access } = ctx.fileAccess; summary.fileAccess = access; } // eslint-disable-line no-unused-vars
  if (ctx.persistentWorkers) summary.persistentWorkers = { reusedBatches: worker.reusedBatches, fallbacks: worker.fallbacks, retired: worker.dirty, ...(worker.recycleReason ? { recycled: worker.recycleReason } : {}) };
  summary.fileResults = uve.fileResultsOf(batchResults, batches.filter((b) => summary.batches.notRun.includes(b.index)).flatMap((b) => b.files));
  // Flaky (passed only on retry) files are never clean evidence: fileOk() alone would accept them, evidenceOk() does not.
  for (const x of summary.flaky) if (summary.fileResults[x.file]) summary.fileResults[x.file].flaky = (summary.fileResults[x.file].flaky ?? 0) + 1;
  if (ctx.learnCoverage) {
    try {
      summary.coverageLearning = cov.learnFromBatches({ root: ctx.root, batches: batchResults, fileOk: storable(summary), isSafeDir: (d) => uve.stateDirSafe(ctx.root, d), exclude: [ctx.runDir, ctx.pluginDir], provenance: { runner: framework, runnerVersion: runnerVersion(ctx.root, framework), node: process.versions.node, runId: ctx.runId } });
    } catch (e) { summary.coverageLearning = { recorded: 0, error: String(e?.message ?? e).slice(0, 200) }; }
    for (const b of batchResults) if (b.covDir) fs.rmSync(b.covDir, { recursive: true, force: true });
  }
  if (guard?.truncated) summary.warnings.push({ kind: 'guard-truncated', detail: `guard snapshot capped at ${DEFAULTS.guardMaxEntries} entries — narrow --guard paths` });
  summary.batchDetail = batchResults.map((b) => ({ index: b.index, files: b.files.length, cases: b.cases, reported: b.results.length, durationMs: b.durationMs, msPerTest: b.msPerTest, ...(b.startupMs != null ? { startupMs: b.startupMs } : {}), ...(b.fileSplit ? { fileSplit: b.fileSplit } : {}), ...(b.load ? { load: b.load } : {}), ...(b.rerun ? { rerun: b.rerun } : {}), peakMb: toMb(b.peakRss), peakSource: b.peakRssSource, complete: b.complete, error: b.error, ...(b.receipt ? { receipt: b.receipt } : {}), silentFiles: b.silentFiles }));
  fs.mkdirSync(ctx.storage, { recursive: true });
  const history = path.join(ctx.storage, 'history.json'); const next = `${history}.${process.pid}.tmp`; // replaced whole: a crash here keeps the old measurements
  fs.writeFileSync(next, `${safeJson(updateHistory(readHistory(ctx.storage), batchResults, ctx.plan), 2)}\n`); fs.renameSync(next, history);
  try { recordObservations(ctx.storage, framework, batchResults, { candidate: ctx.snapshotId ?? null }); } catch { /* history is a convenience, never a verdict */ }
  if (ctx.clock) ctx.clock.executionMs += batchResults.reduce((n, b) => n + (b.durationMs ?? 0), 0);
  fs.writeFileSync(path.join(ctx.runDir, 'summary.json'), `${safeJson(summary, 2)}\n`);
  return summary;
}

export async function planOnly(ctx, framework) {
  const planned = await discoverAndPlan(ctx, ADAPTERS[framework]);
  if (planned.error) return { framework, verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: planned.error };
  const { inventory, batches } = planned;
  return {
    framework, isolationPolicy: isolationPolicy(framework), frameworkVersion: planned.version, ...(planned.collection ? { collection: planned.collection } : {}), files: inventory.files.length, tests: inventory.ids?.length ?? null,
    duplicateIds: inventory.duplicates, oversized: planned.oversized, batches: batches.map((b) => ({ index: b.index, files: b.files, cases: b.cases, categories: b.categories, solo: b.solo, ...(b.split ? { split: b.split } : {}) })),
    verdict: 'PLANNED', exitCode: EXIT.PASS,
  };
}

// ---------------------------------------------------------------- audit (design-time guard)

const PY_APP_RE = /\b(Sanic|FastAPI|Flask|Starlette|Quart|Litestar|web\.Application|create_app|make_app|build_app|get_application)\s*\(/;
const JS_APP_RE = /\b(express\(\)|new\s+Koa\(|Fastify\(|fastify\(|createServer\(|\.listen\(|NestFactory\.create|createApp\(|buildApp\(|chromium\.launch|puppeteer\.launch|new\s+(?:Pool|Client|PrismaClient)\()/;
const PY_TEARDOWN_RE = /\b(\.close\(|\.cancel\(|\.stop\(|\.shutdown\(|\.dispose\(|\.aclose\(|_app_registry|gc\.collect|\.clear\(\)|unregister|reset_)/;
const JS_TEARDOWN_RE = /\b(after(Each|All)|onTestFinished)\s*\(/;
const REAL_PATH_RE = /(['"`])(\/Users\/[^'"`]+|\/home\/[^'"`]+|[A-Za-z]:\\\\(?!Windows\b)[^'"`]+|~\/[^'"`]+)\1/;
const UNIQUE_APP_NAME_RE = /\b(Sanic|FastAPI|Flask)\s*\(\s*(f['"][^'"]*\{|.*uuid|.*random|.*time\(\)|.*next\()/;

// Static estimate when the framework cannot list cases: decorators/params are expanded only when the
// parametrize list is a literal on one line; otherwise the base count is reported with `estimated: true`.
export function estimateCases(text, lang) {
  if (lang === 'py') {
    let n = 0;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      if (!/^\s*(async\s+)?def\s+test_/.test(lines[i])) continue;
      let mult = 1;
      const block = [];
      for (let j = i - 1; j >= 0 && lines[j].trim() && !/^\s*(async\s+)?(def|class)\s/.test(lines[j]); j -= 1) block.unshift(lines[j]);
      mult *= parametrizeMultiplier(block.join('\n'));
      n += mult;
    }
    return n;
  }
  return (text.match(/^\s*(it|test)(\.each\([^)]*\))?\s*\(/gm) ?? []).length
    + (text.match(/^\s*(it|test)\.(skip|only|todo|concurrent)\s*\(/gm) ?? []).length;
}

// Product of literal argvalues counts over every `parametrize(` call in a decorator block (multi-line, list or tuple
// argvalues, extra kwargs such as ids= ignored). Non-literal argvalues count as 1.
function parametrizeMultiplier(block) {
  let mult = 1;
  let from = 0;
  for (;;) {
    const at = block.indexOf('parametrize(', from);
    if (at < 0) return mult;
    let i = at + 'parametrize('.length;
    const start = i;
    let depth = 1; let quote = null;
    for (; i < block.length && depth > 0; i += 1) {
      const ch = block[i];
      if (quote) { if (ch === quote) quote = null; continue; }
      if (ch === '"' || ch === "'") quote = ch;
      else if ('([{'.includes(ch)) depth += 1;
      else if (')]}'.includes(ch)) depth -= 1;
    }
    from = i;
    if (depth > 0) return mult;
    const argv = splitTopLevel(block.slice(start, i - 1))[1]?.trim() ?? '';
    const lit = argv.match(/^[[(]([\s\S]*)[\])]$/);
    if (lit) mult *= Math.max(1, splitTopLevel(lit[1]).length);
  }
}

function splitTopLevel(s) {
  const out = []; let depth = 0; let cur = ''; let quote = null;
  for (const ch of s) {
    if (quote) { cur += ch; if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if ('([{'.includes(ch)) depth += 1;
    if (')]}'.includes(ch)) depth -= 1;
    if (ch === ',' && depth === 0) { if (cur.trim()) out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out;
}

// Python fixture bodies: decorator @pytest.fixture / @pytest_asyncio.fixture followed by def ... up to next top-level def.
export function pythonFixtures(text) {
  const lines = text.split('\n');
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!/^\s*@(pytest|pytest_asyncio)\.fixture/.test(lines[i])) continue;
    let j = i + 1;
    while (j < lines.length && /^\s*@/.test(lines[j])) j += 1;
    const header = lines[j] ?? '';
    const indent = header.match(/^(\s*)/)[1].length;
    const m = header.match(/def\s+(\w+)/);
    let k = j + 1;
    while (k < lines.length && (lines[k].trim() === '' || lines[k].match(/^(\s*)/)[1].length > indent)) k += 1;
    out.push({ name: m?.[1] ?? '?', line: j + 1, scope: (lines.slice(i, j).join(' ').match(/scope\s*=\s*['"](\w+)['"]/) ?? [])[1] ?? 'function', body: lines.slice(j + 1, k).join('\n') });
    i = k - 1;
  }
  return out;
}

// Blank the body of plain template literals (no `${}` interpolation), keeping newlines so line numbers stay valid.
export function maskTemplateLiterals(text) {
  return text.replace(/`(?:[^`\\$]|\\[\s\S]|\$(?!\{))*`/g, (m) => `\`${m.slice(1, -1).replace(/[^\n]/g, ' ')}\``);
}

export function auditFileText(file, text, { cases = null, budgets = BUDGETS, config = {} } = {}) {
  const lang = /\.py$/.test(file) ? 'py' : 'js';
  const category = classifyFile(file, config, text);
  const findings = [];
  const add = (code, line, message) => findings.push({ file, line, code, message });
  const count = cases ?? estimateCases(text, lang);
  const budget = budgets[category]?.file ?? BUDGETS.unit.file;
  if (count > budget) add('file-over-budget', 1, `${count} cases${cases == null ? ' (static estimate)' : ''} > ${category} budget ${budget}/file — split by feature/behaviour into focused files that keep fixture lifecycles intact`);
  if (lang === 'py') {
    for (const fx of pythonFixtures(text)) {
      if (!PY_APP_RE.test(fx.body)) continue;
      const yieldIdx = fx.body.search(/^\s*yield\b/m);
      if (yieldIdx === -1) add('fixture-no-teardown', fx.line, `fixture "${fx.name}" builds an app/client and returns it — use yield + teardown (cancel background tasks, close clients/DB, unregister from global app registries, clear doc/OpenAPI singletons)`);
      else if (!PY_TEARDOWN_RE.test(fx.body.slice(yieldIdx))) add('fixture-weak-teardown', fx.line, `fixture "${fx.name}" yields an app but nothing after yield closes, cancels, unregisters or clears it`);
      if (fx.scope === 'function' && /(Sanic|FastAPI|Flask|create_app|make_app|build_app)\s*\(/.test(fx.body)) add('app-per-test', fx.line, `fixture "${fx.name}" builds a full app for every test — prefer scope="module" when tests do not mutate app state, otherwise make teardown complete`);
      if (UNIQUE_APP_NAME_RE.test(fx.body)) add('registry-growth', fx.line, `fixture "${fx.name}" gives each app a unique name — framework app registries keep every instance alive; unregister it in teardown`);
    }
  } else if (JS_APP_RE.test(text) && /\bbefore(Each|All)\s*\(/.test(text) && !JS_TEARDOWN_RE.test(text)) {
    const line = text.split('\n').findIndex((l) => /\bbefore(Each|All)\s*\(/.test(l)) + 1;
    add('fixture-no-teardown', line, 'setup creates a server/app/browser/DB client but the file has no afterEach/afterAll — close it, stop timers, and await shutdown');
  }
  if (lang === 'js') {
    const bigWait = /(?:setTimeout\s*\(\s*(?:\w+|\([^)]*\)\s*=>\s*\w+(?:\([^)]*\))?|[^,()]+)\s*,\s*(\d[\d_]*)|Atomics\.wait\s*\([^)]*,\s*(\d[\d_]*)\s*\))/;
    text.split('\n').forEach((l, i) => {
      const m = bigWait.exec(l); const ms = m ? Number((m[1] ?? m[2]).replace(/_/g, '')) : 0;
      if (ms > 200) add('real-sleep', i + 1, `real wait of ${ms} ms — use fake timers or a condition/event-based wait (poll a predicate, await the event)`);
    });
    // Source held in a template literal (fixture text fed to a scanner, preload scripts) never runs as part of the file:
    // mask it for the structural checks below so only executed code is judged. Line numbers are preserved.
    const code = maskTemplateLiterals(text);
    const hook = /\bbeforeEach\s*\((.*\);[ \t]*$|[\s\S]*?\n[ \t]*\}(?:, *\w+)?\);[ \t]*$)/m.exec(code); // a one-line hook ends on its own line
    if (hook && /runInstallPipeline|['"`]install['"`]\s*[,\]]|cpSync\([^)]*template_project|fs\.cp\([^)]*template_project/.test(hook[1])) add('per-test-install', code.slice(0, hook.index).split('\n').length, 'beforeEach runs an install / template copy for every test — hoist to beforeAll and clone a prepared snapshot per test');
    const loopSpawn = /\b(?:for|while)\s*\([^\n]*\)\s*\{[^{}]*\b(?:execFileSync|spawnSync|execSync)\s*\(/.exec(code);
    if (loopSpawn) add('spawn-in-loop', code.slice(0, loopSpawn.index).split('\n').length, 'process spawn inside a loop — run the bulk in-process and keep a small sampled spawn subset, or use test.each');
  }
  text.split('\n').forEach((l, i) => {
    if (REAL_PATH_RE.test(l)) add('real-path', i + 1, 'hardcoded absolute user path in a test — use a temp dir (tmp_path / mkdtemp) wired through app config');
    if (lang === 'js' && /\bsetInterval\s*\(/.test(l) && !/clearInterval|\.unref\(\)/.test(text)) add('timer-leak', i + 1, 'setInterval without clearInterval/unref keeps the worker alive and retains closures');
  });
  return { file, category, cases: count, casesSource: cases == null ? 'static-estimate' : 'collected', findings };
}

const median = (a) => { const v = [...a].sort((x, y) => x - y); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };

// Pure: wall-time findings for one file from history { ms, msRuns }. `enforced` = new/changed file.
export function timeFindings(file, category, entry, { config = {} } = {}) {
  if (!entry || !Number.isFinite(entry.ms)) return [];
  const out = [];
  const budget = config.timeBudgetsMs?.[category] ?? TIME_BUDGETS_MS[category] ?? TIME_BUDGETS_MS.unit;
  const runs = Array.isArray(entry.msRuns) ? entry.msRuns : [];
  const base = runs.slice(0, -1); // the latest run is the one being judged
  const cur = runs.length ? median(runs.slice(-3)) : entry.ms; // median of newest <=3 runs damps load spikes
  if (cur > budget) out.push({ file, line: 1, code: 'file-over-time-budget', message: `${Math.round(cur)} ms > ${category} time budget ${budget} ms/file — hoist setup, drop real waits, go in-process (.claude/skills/testing-quality/references/fast-tests.md)` });
  if (base.length >= TIME_TOLERANCE.minRuns) {
    const ref = median(base);
    if (cur > ref * (1 + TIME_TOLERANCE.ratio) + TIME_TOLERANCE.absMs) out.push({ file, line: 1, code: 'file-time-regression', message: `${Math.round(cur)} ms vs history median ${Math.round(ref)} ms (+${Math.round(TIME_TOLERANCE.ratio * 100)}% +${TIME_TOLERANCE.absMs} ms tolerance) — the file got slower` });
  }
  return out;
}

const SCAN_SKIP = new Set(['node_modules', '.git', '.venv', 'venv', '.tox', '.ukit', '.claude', '.codex', '.omp', 'dist', 'build', '__pycache__', '.cache', 'coverage']);
const TEST_FILE_RE = /(^|\/)(test_[^/]*\.py|[^/]*_test\.py|conftest\.py|[^/]*\.(test|spec)\.[cm]?[jt]sx?)$/;

export function scanTestFiles(root, limit = 20_000) {
  const out = [];
  const walk = (dir, relp) => {
    if (out.length >= limit) return;
    let entries = []; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const r = relp ? `${relp}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SCAN_SKIP.has(e.name)) walk(path.join(dir, e.name), r); } else if (TEST_FILE_RE.test(r)) out.push(r);
    }
  };
  walk(root, '');
  return out;
}

function gitLines(root, args) {
  const res = spawnSync('git', ['-c', 'core.quotepath=false', ...args], { cwd: root, encoding: 'utf8', timeout: 15000 });
  return res.status === 0 ? res.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : null;
}

// New = untracked or added since HEAD. Only new files are enforced; existing files are legacy (reported).
// `since` widens "new" to everything added after a ref (release gate: `--since last-tag` = the newest
// reachable tag), so a clean release tree still enforces the tests written during the cycle.
export function resolveSinceRef(root, since) {
  if (!since) return 'HEAD';
  if (since !== 'last-tag') return since;
  return gitLines(root, ['describe', '--tags', '--abbrev=0'])?.[0] ?? null;
}

export function gitTestFileStatus(root, { since = null } = {}) {
  const base = resolveSinceRef(root, since);
  if (!base) return { isGit: false, newFiles: new Set(), modified: new Set(), baseError: `cannot resolve --since ${since}` };
  // --relative: in a package below the repository root, git would otherwise name files from the repository root.
  const added = gitLines(root, ['diff', '--name-only', '--relative', '--diff-filter=A', base]) ?? [];
  const untracked = gitLines(root, ['ls-files', '--others', '--exclude-standard']) ?? [];
  const modified = gitLines(root, ['diff', '--name-only', '--relative', '--diff-filter=M', base]) ?? [];
  return { isGit: gitLines(root, ['rev-parse', '--is-inside-work-tree']) != null, newFiles: new Set([...added, ...untracked].map(toPosix)), modified: new Set(modified.map(toPosix)) };
}

export function auditProject(ctx, framework, { changedOnly = false, discover = true, since = null } = {}) {
  let files = [];
  let caseCounts = new Map();
  const git = gitTestFileStatus(ctx.root, { since });
  if (git.baseError) return { verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: git.baseError };
  if (framework && discover) {
    // --changed: only changed files are audited, so collect (import) only those instead of every
    // test file in the repo (the dominant cost of the release audit phase). Same verdict: the result is
    // filtered to the changed set below either way.
    const changedSet = [...new Set([...git.newFiles, ...git.modified])];
    if (!(changedOnly && changedSet.length === 0)) {
      const d = discoverTests(ctx, ADAPTERS[framework], changedOnly ? changedSet : null);
      if (d.ok) { const inv = buildInventory(d); files = inv.files; caseCounts = inv.caseCounts; }
      else return { verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: d.error };
    }
  }
  // Fixtures live in conftest.py / setup files that collect zero tests — scan the tree for them too.
  files = [...new Set([...files, ...scanTestFiles(ctx.root)])].sort();
  if (changedOnly) files = files.filter((f) => git.newFiles.has(f) || git.modified.has(f));
  const budgets = resolveBudgets(ctx.config);
  const exceptions = ctx.config.exceptions ?? {};
  const history = readHistory(ctx.storage);
  const reports = [];
  for (const f of files) {
    let text = ''; try { text = fs.readFileSync(path.join(ctx.root, f), 'utf8'); } catch { continue; }
    const r = auditFileText(f, text, { cases: caseCounts.get(f) ?? null, budgets, config: ctx.config });
    r.findings.push(...timeFindings(f, r.category, history.files?.[f], { config: ctx.config }));
    r.status = git.newFiles.has(f) ? 'new' : (git.modified.has(f) ? 'changed' : 'legacy');
    r.exception = exceptions[f] ?? null;
    reports.push(r);
  }
  // New files: every finding enforced. Changed files: the over-time-budget rule too. Any file (even legacy):
  // a slowdown against its own history median is enforced (the ratchet); legacy over-budget stays advisory.
  const enforced = (r, f) => !r.exception && (r.status === 'new' || f.code === 'file-time-regression'
    || (r.status === 'changed' && f.code === 'file-over-time-budget'));
  const errors = reports.flatMap((r) => r.findings.filter((f) => enforced(r, f)));
  const warnings = reports.flatMap((r) => r.findings.filter((f) => !enforced(r, f)));
  return {
    framework, files: reports.length, errors, warnings,
    budgets, timeBudgetsMs: { ...TIME_BUDGETS_MS, ...(ctx.config.timeBudgetsMs ?? {}) }, verdict: errors.length ? 'FAIL' : 'PASS', exitCode: errors.length ? EXIT.FAIL : EXIT.PASS,
    note: 'Only NEW test files are enforced; legacy findings are reported for refactoring and never deleted, rewritten or excluded. Exceptions: .ukit/storage/test-batches.json → exceptions { "<file>": "<reason>" }.',
  };
}

// ---------------------------------------------------------------- detect-leaks

// Evidence, not root cause. pytest: the file runs twice in ONE process; per-test RSS after teardown is sampled.
// Pass 1 includes import/cache warm-up; growth that continues through pass 2 is the retention signal.
// JS: every process samples RSS/heap every 250 ms; a monotonic rise of the worker across the file is the signal.
export function analyzeSeries(values) {
  const v = values.filter((x) => Number.isFinite(x));
  if (v.length < 4) return { samples: v.length, verdict: 'insufficient-samples' };
  const half = Math.floor(v.length / 2);
  const pass1 = v.slice(0, half);
  const pass2 = v.slice(half);
  const growth1 = pass1[pass1.length - 1] - pass1[0];
  const growth2 = pass2[pass2.length - 1] - pass2[0];
  const perStep2 = growth2 / Math.max(1, pass2.length - 1);
  const mb = (b) => Math.round((b / 1048576) * 10) / 10;
  const verdict = growth2 > 32 * 1048576 && growth2 >= growth1 * 0.5 ? 'likely-unbounded-growth'
    : growth2 > 8 * 1048576 ? 'some-growth-recheck'
      : 'warmup-then-flat';
  return { samples: v.length, pass1GrowthMb: mb(growth1), pass2GrowthMb: mb(growth2), perTestPass2Mb: mb(perStep2), verdict };
}

// One process outside a test run, held to the same limits by the same executor.
async function runAlone(ctx, spec) {
  if (ctx.signal?.aborted || !(await executorReady({ ours: uve.nativeIsOurs({ env: process.env }) })).native) return spawnBatch(spec);
  let proc = null;
  const out = await execute({ batches: [{ index: 1, files: [] }] }, { signal: ctx.signal, prepare: () => ({ spec, finish: (p) => { proc = p; return { complete: true }; } }) });
  if (!proc && !out.ok && !out.started) return spawnBatch(spec);
  return proc ?? { code: null, signal: null, error: out.reason ?? 'cancelled before it started', timedOut: false, events: [], ...(ctx.signal?.aborted ? { cancelled: true } : {}) };
}

export async function detectLeaks(ctx, framework, file) {
  const adapter = ADAPTERS[framework];
  if (!adapter.leakCommand) return { verdict: 'UNSUPPORTED', exitCode: EXIT.INCOMPLETE, error: `${framework} adapter has no leak sampler` };
  const samples = path.join(ctx.runDir, 'leak-samples.jsonl');
  const cmd = adapter.leakCommand(ctx, toPosix(file), samples);
  const logFile = path.join(ctx.runDir, 'leak.log');
  const eventsFile = path.join(ctx.runDir, 'leak-events.jsonl');
  const proc = await runAlone(ctx, { ...cmd, signal: ctx.signal, env: { ...cmd.env, UKIT_LEAK_SAMPLES: samples, UKIT_BATCH_EVENTS: eventsFile }, cwd: ctx.root, logFile, timeoutMs: ctx.timeoutMs, wrap: null, eventsFile });
  let rows = [];
  try { rows = fs.readFileSync(samples, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { rows = []; }
  let series; let resourceFindings = [];
  if (framework === 'pytest') {
    const tests = rows.filter((r) => !r.session);
    series = analyzeSeries(tests.map((r) => r.rss ?? r.peakRss));
    series.rssSource = tests.some((r) => r.rss != null) ? 'current RSS (/proc)' : 'peak RSS (ru_maxrss; monotonic by definition — growth shows only new highs)';
    const session = rows.find((r) => r.session);
    for (const e of proc.events) for (const c of e.stateChanged ?? []) if (/^open |still running$/.test(c)) resourceFindings.push(`left behind: ${c}`);
    if (session?.liveThreads?.length) resourceFindings.push(`threads alive at session end: ${session.liveThreads.join(', ')}`);
    if (session?.liveChildren?.length) resourceFindings.push(`child processes alive at session end: ${session.liveChildren.join(', ')}`);
  } else {
    const byPid = new Map();
    for (const r of rows) for (const [kind, n] of Object.entries(r.open ?? {})) resourceFindings.push(`left behind: ${n} open ${kind}${n > 1 ? 's' : ''}`);
    for (const r of rows) { if (!byPid.has(r.pid)) byPid.set(r.pid, []); byPid.get(r.pid).push(r.heap); }
    const worker = [...byPid.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    series = { ...analyzeSeries(worker?.[1] ?? []), rssSource: 'heapUsed of the busiest process (sampled every 250 ms)' };
  }
  const log = (() => { try { return fs.readFileSync(logFile, 'utf8'); } catch { return ''; } })();
  const rw = (log.match(/ResourceWarning: [^\n]+/g) ?? []).slice(0, 10);
  if (rw.length) resourceFindings.push(...rw);
  if (/MaxListenersExceededWarning|open handle|did not exit one second/i.test(log)) resourceFindings.push('open handles reported by the runner (see leak.log)');
  return {
    file: toPosix(file), framework, exitCode: proc.error || proc.timedOut || proc.cancelled ? EXIT.INCOMPLETE : EXIT.PASS,
    verdict: proc.error || proc.timedOut || proc.cancelled ? 'INCOMPLETE' : series.verdict, series, resourceFindings,
    note: 'Peak RSS of two fresh processes does not prove a leak; this mode samples inside one process. Confirm a suspect with tracemalloc / --expose-gc heap snapshots before changing code.',
    log: toPosix(path.relative(ctx.root, logFile)),
  };
}

// ---------------------------------------------------------------- rendering / main

// What can go wrong around the tests, by the part that reports it. `code` is stable; the text next to it is for people.
export const ERROR_TAXONOMY = Object.freeze({
  'native-startup': ['native-unavailable', 'native-invalid', 'state-dir-unsafe'],
  'graph-analysis': ['native-uncertain', 'index-missing', 'index-unavailable', 'environment-changed', 'shared-input-changed', 'changed-not-in-import-graph', 'changed-file-deleted-index-stale', 'index-older-than-change', 'index-content-mismatch', 'database-migration-changed', 'high-impact-change', 'relation-declaration-invalid', 'non-literal-dynamic-load-in-changed-file', 'runner-configuration-unknown', 'runner-configuration-affected'],
  scheduling: ['cancelled', 'memory-low', 'batches-not-run'],
  'worker-execution': ['file-timeout', 'timeout', 'spawn-error', 'killed-resource-exhaustion-suspected', 'killed-by-signal-unknown', 'killed-by-signal', 'no-report', 'runner-crash', 'protocol-mismatch', 'protocol-violation'],
  'evidence-validation': ['unsafe-store', 'unparseable', 'schema-mismatch', 'legacy-integrity', 'integrity-mismatch', 'key-mismatch', 'not-pass', 'receipt-missing-or-partial', 'other-project', 'expired', 'inputs-changed-during-run'],
  environment: ENVIRONMENT_FAILURES.map((c) => c.id).filter((id) => !['native-invalid', 'index-missing'].includes(id)),
});
const AREA_OF = new Map(Object.entries(ERROR_TAXONOMY).flatMap(([area, codes]) => codes.map((c) => [c, area])));
/** Every problem of one result as { area, code, effect, detail }. effect: `incomplete` = no verdict, `runs-more` = tests run that a healthy project could skip. */
export function problemsOf(r) {
  const out = []; const add = (code, effect, detail, area = AREA_OF.get(code)) => out.push({ area, code: AREA_OF.has(code) ? code : 'other', effect, detail: String(detail ?? code).slice(0, 300) });
  for (const f of r.environment?.failures ?? []) add(f.id, 'incomplete', f.detail);
  for (const f of r.environment?.warnings ?? []) add(f.id, 'none', f.detail);
  const { native, forcedAll, files } = r.plan ?? {};
  if (native?.why === 'native-unavailable') { const why = (r.plan.native.detail ?? '').trim(); add(AREA_OF.has(why) ? why : 'native-unavailable', 'runs-more', why); } else if (native?.uncertain) add('native-uncertain', 'runs-more', native.reasons.join(', '));
  for (const why of forcedAll ?? []) add(why.split(':')[0], 'runs-more', why, 'graph-analysis');
  const missed = new Map(); for (const [f, v] of Object.entries(files ?? {})) { const m = /^evidence rejected: (.+)$/.exec(v.evidence ?? ''); if (m) missed.set(m[1], [...(missed.get(m[1]) ?? []), f]); }
  for (const [code, of] of missed) add(code, 'runs-more', `${of.length} file(s): ${of.slice(0, 3).join(', ')}`, 'evidence-validation');
  if (r.uveEvidence?.invalidated?.length) add('inputs-changed-during-run', 'runs-more', r.uveEvidence.invalidated.slice(0, 3).join(', '));
  for (const x of r.infraFailures ?? []) add(/^killed-SIG/.test(x.kind) ? 'killed-by-signal' : x.kind, 'incomplete', `batch ${x.batch}: ${x.error ?? x.kind}`, 'worker-execution');
  if (r.deferred) add(/^cancelled/.test(r.deferred) ? 'cancelled' : 'memory-low', 'incomplete', r.deferred); else if (r.batches?.notRun?.length) add('batches-not-run', 'incomplete', `batches ${r.batches.notRun.join(', ')}`);
  return out;
}

const VI_VERDICT = { PASS: 'ĐẠT', FAIL: 'KHÔNG ĐẠT', INCOMPLETE: 'CHƯA ĐỦ KẾT QUẢ', UNSAFE: 'KHÔNG AN TOÀN' };
/** The few lines a Vietnamese reader needs (`language: "vi"` in the project configuration); names and messages stay as they are. */
export function renderVietnamese(s) {
  const c = s.counts; const n = s.plan?.counts; const L = [`[kiểm thử] ${VI_VERDICT[s.verdict]}${c ? `: ${c.passed} đạt, ${c.failed + c.error} lỗi, ${c.skipped + c.xfailed} bỏ qua` : ''}${s.timing ? `, ${(s.timing.wallMs / 1000).toFixed(1)} giây` : ''}`];
  if (n) L.push(`  đã chạy ${n.executed} tệp, dùng lại kết quả cũ ${n.cached} tệp, không bị ảnh hưởng ${n.unaffected} tệp`);
  if (n?.unaffected) L.push('  giới hạn: gói đã cài chỉ được so theo phiên bản; nếu sửa tay trong node_modules hoặc virtualenv thì hãy chạy lại toàn bộ');
  for (const id of (s.failedIds ?? []).slice(0, 10)) L.push(`  lỗi: ${id}`);
  if (s.failedIds?.length > 10) L.push(`  và ${s.failedIds.length - 10} lỗi khác`);
  for (const p of (s.problems ?? []).filter((x) => x.effect === 'incomplete').slice(0, 5)) L.push(`  chưa có kết luận vì ${p.code}: ${p.detail}`);
  if (s.verdict === 'INCOMPLETE' && L.length === 1) L.push(`  lý do: ${s.error ?? s.warnings?.[0] ?? 'xem summary.json'}`);
  return L.join('\n');
}

/** Environment problems are listed apart from FAILED tests in every output form. */
export function renderSummary(s) {
  const e = s.environment ?? {};
  const t = s.timing; const c = s.collection; const sec = (ms) => `${(ms / 1000).toFixed(1)} s`;
  const spent = t && s.verdict !== 'PLANNED' ? [`  time ${sec(t.wallMs)}: finding tests ${sec(t.collectionMs)}${c ? ` (cases listed again for ${c.listed} of ${c.wanted} files)` : ''}, finding dependencies ${sec(t.analysisMs)}, looking up and storing results ${sec(t.cachingMs)}, asking the model ${sec(t.modelMs)}, ordering ${sec(t.rankingMs)}, making batches ${sec(t.schedulingMs)}, running ${sec(t.executionMs)}, checks ${sec(t.preflightMs)}, other ${sec(t.otherMs)}`] : [];
  return [renderResult(s), ...spent, ...(e.failures ?? []).map((f) => `  ENVIRONMENT ${f.id}: ${f.detail} - ${f.remedy}`), ...(e.regenerated?.length ? [`  environment: rebuilt ${e.regenerated.join(', ')}`] : []), ...(e.warnings ?? []).map((f) => `  warn environment ${f.id}: ${f.detail} - ${f.remedy}`)].join('\n');
}
const flakyLines = (s) => (s.flaky?.length ? [`  FLAKY (passed only on retry, not cached as evidence): ${s.flaky.length}`, ...s.flaky.slice(0, 20).map((x) => `    flaky ${x.test} (${x.attempts} attempts, first ${x.initial})`)] : []);
function renderResult(s) {
  if (s.uvePlanText) return [s.uvePlanText, ...flakyLines(s)].join('\n') + (s.verdict && s.verdict !== 'PLANNED' ? `\n[test-batches] ${s.verdict}${s.uveProblems?.length ? `: ${s.uveProblems.length} problem(s): ${s.uveProblems.slice(0, 5).map((p) => `${p.file} (${p.kind})`).join(', ')}` : ''}` : '');
  if (s.error) return `[test-batches] ${s.verdict}: ${s.error}`;
  const L = [];
  if (s.verdict === 'PLANNED') {
    L.push(`[test-batches] plan ${s.framework}${s.frameworkVersion ? ` ${s.frameworkVersion}` : ''}: ${s.files} files, ${s.tests ?? 'unknown (file-level)'} tests, ${s.batches.length} batches`);
    for (const b of s.batches) L.push(`  #${b.index} ${b.files.length} files${b.cases != null ? `, ${b.cases} cases` : ''}${b.split ? ` (split ${b.split.part}/${b.split.of})` : b.solo ? ' (solo)' : ''} [${b.categories.join(',')}]`);
    for (const o of s.oversized ?? []) L.push(`  OVERSIZED ${o.file}: ${o.cases} cases > ${o.category} budget ${o.budget}/file${o.exception ? ` (exception: ${o.exception})` : ' — split by behaviour when next touched'}`);
    return L.join('\n');
  }
  if ('series' in s) {
    L.push(`[test-batches] detect-leaks ${s.file}: ${s.verdict}`);
    L.push(`  ${JSON.stringify(s.series)}`);
    for (const f of s.resourceFindings) L.push(`  resource: ${f}`);
    L.push(`  ${s.note}`);
    return L.join('\n');
  }
  if ('errors' in s) {
    L.push(`[test-batches] audit: ${s.verdict} — ${s.files} files, ${s.errors.length} enforced (new files), ${s.warnings.length} advisory (legacy/excepted)`);
    for (const f of s.errors) L.push(`  ERROR ${f.file}:${f.line} ${f.code} — ${f.message}`);
    for (const f of s.warnings.slice(0, 40)) L.push(`  warn  ${f.file}:${f.line} ${f.code} — ${f.message}`);
    if (s.warnings.length > 40) L.push(`  … ${s.warnings.length - 40} more advisory findings (--json for all)`);
    return L.join('\n');
  }
  const c = s.counts;
  L.push(`[test-batches] ${s.verdict} ${s.framework}${s.frameworkVersion ? ` ${s.frameworkVersion}` : ''} run ${s.runId}`);
  L.push(`  inventory: ${s.inventory.files} files, ${s.inventory.tests ?? 'n/a (file-level)'} tests · reported ${s.reported}`);
  L.push(`  batches: ${s.batches.completed}/${s.batches.planned} complete${s.batches.incomplete.length ? ` · incomplete #${s.batches.incomplete.join(',#')}` : ''}${s.batches.notRun.length ? ` · not run${s.failFast ? ' (fail-fast)' : ''} #${s.batches.notRun.join(',#')}` : ''}`);
  if (s.failFast) L.push(`  fail-fast: stopped after batch ${s.failFast.stoppedAfterBatch}; ${s.failFast.notRunFiles.length} file(s) not run (fail-fast) - rerun without --fail-fast to confirm the rest`);
  L.push(`  passed ${c.passed} · failed ${c.failed} · error ${c.error} · skipped ${c.skipped} · xfailed ${c.xfailed} · xpassed ${c.xpassed}`);
  L.push(`  workers ${s.workers ?? 1}`);
  if (s.fileAccess) L.push(`  ${describeAccess(s.fileAccess)}`);
  if (s.failFirst) L.push(`  ${s.failFirst}`);
  L.push(`  duration ${Math.round((s.durationMs ?? 0) / 1000)} s · max batch RSS ${s.maxBatchRssMb ?? 'unknown'} MB`);
  L.push(...flakyLines(s));
  for (const id of s.failedIds.slice(0, 50)) L.push(`  FAILED ${id}`);
  if (s.failedIds.length > 50) L.push(`  … ${s.failedIds.length - 50} more failed ids in summary.json`);
  for (const e of s.fileErrors) L.push(`  FILE ERROR ${e.file}: ${e.message.split('\n')[0]}`);
  for (const id of s.unaccounted.slice(0, 20)) L.push(`  UNACCOUNTED ${id}`);
  for (const f of s.unaccountedFiles) L.push(`  UNACCOUNTED FILE ${f}`);
  for (const x of s.infraFailures ?? []) L.push(`  INFRA batch #${x.batch} ${x.kind}: ${x.error ?? ''}${x.note ? ` — ${x.note}` : ''}`);
  for (const o of (s.oversized ?? []).slice(0, 20)) L.push(`  OVERSIZED ${o.file}: ${o.cases} cases > ${o.category} budget ${o.budget}/file${o.exception ? ` (exception: ${o.exception})` : ''}`);
  for (const h of s.heavy) L.push(`  HEAVY ${h.file ?? `batch #${h.batch} (${h.files.length} files)`}: ${h.peakMb} MB (${h.attribution})`);
  // A warning is either a typed { kind, detail } record or a plain sentence (e.g. the empty-inventory "not a pass" notice).
  for (const w of s.warnings) L.push(typeof w === 'string' ? `  warn: ${w}` : `  warn ${w.kind}: ${Array.isArray(w.detail) ? w.detail.join(', ') : w.detail}`);
  for (const ch of s.isolation?.changed ?? []) L.push(`  UNSAFE guarded path changed: ${ch}`);
  if (s.deferred) L.push(`  DEFERRED: ${s.deferred}`);
  return L.join('\n');
}

// Full `run`: freeze every discovered file's evidence key before execution, so recordEvidence can reject files whose
// inputs moved during the run. Best effort: any failure returns null (no frozen plan; recordEvidence re-hashes as before).
export function freezeFullRunKeys(ctx, framework, root) {
  try {
    const disc = discoverFiles(ctx, ADAPTERS[framework]);
    if (!disc.ok) return null;
    const idx = uve.loadIndex(root);
    if (!idx.ok) return null;
    const runner = { name: framework, version: disc.version };
    const graph = uve.buildGraph(root, idx);
    const hasher = uve.createHasher(root);
    const shared = uve.sharedInputs(root, hasher, runner);
    const files = {}; uve.followImports(graph, (disc.files ?? []).map(toPosix));
    for (const f of (disc.files ?? []).map(toPosix)) files[f] = { key: uve.evidenceKey(f, graph, hasher, shared) ?? undefined };
    return { runner, universe: (disc.files ?? []).map(toPosix), plan: { keysFrozen: true, files } };
  } catch { return null; }
}

// True when the git changed-file set after the run equals the planned one (generated paths ignored, as in planning).
export function changedSetStable(root, args, plan) {
  const now = uve.gitChangedFiles(root, { since: args.since });
  if (!now.ok || now.head !== plan.head) return false;
  const norm = (xs) => [...new Set((xs ?? []).map(toPosix))].filter((f) => !uve.isGeneratedPath(f)).sort().join('\n');
  return norm(now.files) === norm(plan.changed.filter((f) => !plan.unverified?.includes(f) || now.files.includes(f)));
}

// ---------------------------------------------------------------- candidate report (`plan|run --changed`)

const BASELINE_REL = path.join('.ukit', 'storage', 'uve', 'full-run-baseline.json');
function writeFullBaseline(root, rec) { // last measured full PASS on this machine: the only source of "Previous baseline"
  if (!(rec.durationMs > 0)) return;
  const file = path.join(root, BASELINE_REL);
  try {
    if (!uve.stateDirSafe(root, path.dirname(file))) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(`${file}.${process.pid}.tmp`, `${JSON.stringify({ ...rec, at: new Date().toISOString() })}\n`);
    fs.renameSync(`${file}.${process.pid}.tmp`, file);
  } catch { /* reporting only */ }
}

// Installed packages against the manifest and lockfile inputs; the digest detects a change during the run.
export function dependencyIntegrity(root) {
  let pkg;
  try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return { status: 'not applicable', detail: 'no package.json', digest: null }; }
  const bad = []; const seen = [];
  for (const [name, want] of Object.entries({ ...pkg.devDependencies, ...pkg.dependencies })) {
    let have = null;
    try { have = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version ?? null; } catch { /* missing */ }
    seen.push([name, want, have]);
    if (!have) bad.push(`${name} is not installed`);
    else if (/^\d+\.\d+\.\d+[\w.+-]*$/.test(want) && want !== have) bad.push(`${name} is ${have}, manifest pins ${want}`);
  }
  for (const l of ['yarn.lock', 'package-lock.json', 'pnpm-lock.yaml']) { try { seen.push([l, uve.sha256(fs.readFileSync(path.join(root, l)))]); } catch { /* absent */ } }
  return { status: bad.length ? 'MISMATCH' : 'VERIFIED', detail: bad.length ? bad.slice(0, 5).join('; ') : `${Object.keys({ ...pkg.devDependencies, ...pkg.dependencies }).length} declared package(s) installed`, digest: uve.sha256(uve.canonical(seen)) };
}

// `--artifact <tgz>`: every packed file must equal the file in this tree.
export function artifactIntegrity(root, file) {
  if (!file) return { status: 'not checked', detail: 'no --artifact given' };
  try {
    const buf = zlib.gunzipSync(fs.readFileSync(path.resolve(root, file)));
    const str = (o, n) => { const s = buf.toString('utf8', o, o + n); const z = s.indexOf('\0'); return z < 0 ? s : s.slice(0, z); };
    let count = 0; let longName = null; const diff = [];
    for (let o = 0; o + 512 <= buf.length && buf[o] !== 0;) {
      const size = parseInt(str(o + 124, 12).trim() || '0', 8); const type = String.fromCharCode(buf[o + 156]); const body = buf.subarray(o + 512, o + 512 + size);
      const name = longName ?? [str(o + 345, 155), str(o, 100)].filter(Boolean).join('/'); longName = null;
      if (type === 'x') longName = /\d+ path=([^\n]+)\n/.exec(body.toString('utf8'))?.[1] ?? null;
      else if (type === 'L') longName = body.toString('utf8').replace(/\0.*$/s, '');
      else if (type === '0' || type === '\0') {
        count += 1; const rel = name.replace(/^[^/]+\//, '');
        let own = null; try { own = fs.readFileSync(path.join(root, rel)); } catch { /* not in the tree */ }
        if (!own || !own.equals(body)) diff.push(rel);
      }
      o += 512 + Math.ceil(size / 512) * 512;
    }
    if (!count) return { status: 'MISMATCH', detail: 'the archive holds no files' };
    return diff.length ? { status: 'MISMATCH', detail: `${diff.length} of ${count} packed file(s) differ from this tree: ${diff.slice(0, 5).join(', ')}` } : { status: 'VERIFIED', detail: `${count} packed file(s) equal this tree` };
  } catch (e) { return { status: 'UNREADABLE', detail: String(e?.message ?? e).slice(0, 120) }; }
}

// `--review <json>`: { candidate, verdict, reviewer }. A verdict given for another candidate is never carried over.
export function reviewStatus(root, file, candidate) {
  if (!file) return { status: 'not recorded', detail: 'no --review given' };
  try {
    const r = JSON.parse(fs.readFileSync(path.resolve(root, file), 'utf8'));
    if (r.candidate !== candidate) return { status: 'STALE', detail: `the review covers candidate ${r.candidate ?? 'unknown'}` };
    if (!r.reviewer) return { status: 'INVALID', detail: 'the review names no reviewer' };
    return { status: /^(APPROVED|APPROVED-WITH-MINOR|PASS)$/.test(r.verdict ?? '') ? 'PASS' : 'FAIL', detail: `${r.verdict} by ${r.reviewer}` };
  } catch (e) { return { status: 'UNREADABLE', detail: String(e?.message ?? e).slice(0, 120) }; }
}

export function candidateReport({ root, plan, args = {}, startedMs, depsBefore, run, runner }) {
  const deps = run ? dependencyIntegrity(root) : depsBefore;
  const elapsedMs = Date.now() - startedMs;
  let baseline = null;
  try { const b = JSON.parse(fs.readFileSync(path.join(root, BASELINE_REL), 'utf8')); if (b.durationMs > 0 && b.framework === runner) baseline = b; } catch { /* never measured here */ }
  const invalidated = run?.invalidated?.length ?? 0;
  const failed = run ? new Set([...(run.failedIds ?? []), ...(run.fileErrors ?? []).map((e) => e.file)]).size : null;
  const partial = Boolean(run) && run.executed.length < plan.universe;
  return {
    failed,
    snapshot: !run ? { status: 'not checked', detail: 'nothing ran' } : run.stable ? { status: 'VERIFIED', detail: 'changed files are the same as when planned' } : { status: 'CHANGED DURING RUN', detail: 'the tree moved; run again' },
    dependencies: run && deps.digest !== depsBefore.digest ? { status: 'CHANGED DURING RUN', detail: 'manifest, lockfile or installed versions moved' } : deps,
    selection: invalidated ? { status: 'INVALIDATED', detail: `${invalidated} file(s) moved while they ran` }
      : plan.authority === 'native-impact' && !plan.forcedAll ? { status: 'VERIFIED', detail: 'every skipped file has native proof or valid evidence' } : { status: 'CONSERVATIVE', detail: 'impact not provable; affected-unknown files are required' },
    mandatory: !run ? { status: 'not run', detail: `${plan.counts.required} file(s) required` } : { status: run.verdict, detail: `${run.executed.length} file(s) executed` },
    review: reviewStatus(root, args.review, plan.candidate),
    artifact: artifactIntegrity(root, args.artifact),
    elapsedMs, baseline,
    savingsMs: partial && run.verdict === 'PASS' && baseline ? baseline.durationMs - elapsedMs : null,
  };
}

export function renderReport(r) {
  const s = (ms) => `${(ms / 1000).toFixed(1)} s`;
  const line = (label, x) => `${label}: ${x.status} (${x.detail})`;
  return [
    `Failed: ${r.failed ?? 'not run'}`,
    line('Source snapshot', r.snapshot), line('Dependency integrity', r.dependencies), line('Selection evidence', r.selection),
    line('Mandatory execution', r.mandatory), line('Independent review', r.review), line('Release artifact', r.artifact),
    `Elapsed: ${s(r.elapsedMs)}${r.mandatory.status === 'not run' ? ' (planning only)' : ''}`,
    `Previous baseline: ${r.baseline ? `${s(r.baseline.durationMs)} (full run of ${r.baseline.files} file(s), ${r.baseline.at.slice(0, 10)})` : 'not measured'}`,
    `Savings: ${r.savingsMs == null ? 'not measured' : `${s(r.savingsMs)} (${Math.round((r.savingsMs / r.baseline.durationMs) * 100)}% of the measured full run)`}`,
  ].join('\n');
}

// Shell edits, git operations and hosts without an edit hook leave the index behind the tree, and a stale index can only
// answer "run everything". Bring it up to date first: a whole staleness pass, not a hint for the changed files, because a
// hint would stamp the index fresh while other files are still old. Any failure keeps the old index, which the plan rules reject.
function refreshStaleIndex(root, changed) {
  const idx = uve.loadIndex(root);
  if (!idx.ok) return false; // no index: the plan says so and requires everything
  const known = new Set(idx.files.map((f) => f.filePath));
  const stale = changed.some((f) => {
    if (!/\.(?:[cm]?[jt]sx?|vue|svelte|py|json)$/.test(f) || uve.isGeneratedPath(f)) return false;
    try { return fs.statSync(path.join(root, f)).mtimeMs > idx.generatedAtMs || !known.has(f); } catch { return known.has(f); }
  });
  if (!stale) return false;
  const r = spawnSync(process.execPath, [fileURLToPath(new URL('./refresh-index.mjs', import.meta.url)), '--root', root], { cwd: root, encoding: 'utf8', timeout: 120_000, windowsHide: true, env: { ...process.env, UKIT_INDEX_EMBED_AUTO: '0', UKIT_MEMORY_TOPICS: '0' } });
  return r.status === 0;
}

// `plan|run --changed`: UVE selection on top of the same discovery/batching/runner as the full modes.
export async function uveChanged(ctx, args, framework, root) {
  const startedMs = Date.now();
  const adapter = ADAPTERS[framework];
  const disc = discoverFiles(ctx, adapter);
  if (!disc.ok) return { framework, verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: disc.error };
  const universe = (disc.files ?? []).map(toPosix);
  const ch = uve.gitChangedFiles(root, { since: args.since });
  const runner = { name: framework, version: disc.version };
  if (ch.ok) refreshStaleIndex(root, ch.files.map(toPosix));
  let plan;
  if (!ch.ok) plan = await uve.planWithUve({ root, universe, changed: [], runner, index: { ok: false, reason: ch.reason } });
  else plan = await uve.planWithUve({ root, universe, changed: ch.files, base: ch.base, head: ch.head, runner });
  for (const [k, v] of Object.entries(plan.cost ?? {})) if (ctx.clock) ctx.clock[k] += v;
  if (ch.ok) cov.applyCoverage(plan, { root, coverageMap: cov.readCoverageMap(root) }); // add-only runtime-coverage lane
  let importers = null;
  if (ch.ok) { const index = uve.loadIndex(root); if (index.ok) { const graph = uve.buildGraph(root, index); importers = (f) => graph.rev.get(f) ?? []; cov.applyHiddenLinks(plan, { root, index, graph }); } } // add-only alias/glob/spawn lane
  if (ch.ok) cov.applyFailureHistory(plan, readHistory(ctx.storage)); // add-only: links that only a failure showed
  cov.applyMandatory(plan, ctx.config.mandatory); // add-only project policy
  if (ch.ok && (args.json || args.explain)) plan.structure = (await import('./uve-change.mjs')).structuralChange({ root, base: ch.base, files: plan.changed, importers }); // facts for the reader; selection stays file-level
  const gate = uve.gateForPurpose(uve.readGate(root), uve.purposeFromEnv());
  const selection = uve.selectExecution(plan, gate);
  const out = { framework, frameworkVersion: disc.version, plan, selection: { execute: selection.execute.length, wouldSkip: selection.wouldSkip.length, skipped: selection.skipped.length, cached: selection.cached.length, gateOpen: gate.open, gateReason: gate.reason } };
  const depsBefore = dependencyIntegrity(root);
  // The state is verified in the present environment, also for the tests whose older pass was used again.
  const verified = (passed = []) => uve.commitVerified(root, plan, [...selection.execute, ...selection.cached], [...selection.cached.filter((f) => !selection.execute.includes(f)), ...passed], { runner });
  // Report lines are facts of this run: a check that did not happen says so, and a number is printed only when measured.
  const report = (run) => { out.report = candidateReport({ root, plan, args, startedMs, depsBefore, run, runner: framework }); return `${uve.renderPlan(plan, selection, { explain: args.explain })}\n${renderReport(out.report)}`; };
  const text = report(null);
  out.uvePlanText = text;
  if (args.mode === 'plan') { out.verdict = 'PLANNED'; out.exitCode = EXIT.PASS; if (args.json) out.executeFiles = selection.execute; return out; }
  // run: execute only what the (gated) selection demands; cached/unaffected stay accounted in the plan.
  // An empty inventory means nothing ran: never a pass (same rule as the full run).
  if (!universe.length) { out.verdict = 'INCOMPLETE'; out.exitCode = EXIT.INCOMPLETE; out.warnings = ['inventory is empty: no test files were discovered (check the filter after `--` or the framework config) — nothing ran, so this is not a pass']; return out; }
  // An empty run list is a pass only when the gate is open and every discovered test is cached or proven unaffected.
  if (!selection.execute.length && !gate.open) { out.verdict = 'INCOMPLETE'; out.exitCode = EXIT.INCOMPLETE; out.note = 'gate closed but nothing selected to run'; return out; }
  if (!selection.execute.length) {
    const stable = uve.planStillCurrent(root, plan) && changedSetStable(root, args, plan);
    // The run that recorded this evidence may have died before it could mark the state verified: catch up, but only when something moved since.
    if (plan.checkpointBehind && stable) out.uveImpactCheckpoint = await verified();
    out.verdict = 'PASS'; out.exitCode = EXIT.PASS; out.note = 'nothing required: every test is cached or proven unaffected';
    out.uvePlanText = report({ verdict: 'PASS', executed: [], failedIds: [], fileErrors: [], stable }); return out;
  }
  const runCtx = { ...ctx, onlyFiles: selection.execute, candidateId: plan.candidate, plan };
  const summary = await runSuite(runCtx, framework, { onBatch: progressLine(ctx) });
  if (summary.error) return { ...out, ...summary, uvePlanText: text };
  const rec = uve.reconcileReceipt(selection.execute, summary);
  for (const f of selection.execute) plan.files[f] = { ...plan.files[f], status: 'executed' };
  plan.counts = uve.assertInvariant(universe, plan.files);
  // Never record pass evidence from an UNSAFE run (guarded path changed), same rule as the full run.
  const stored = performance.now();
  if (rec.verdict !== 'UNSAFE') out.uveEvidence = uve.recordEvidence(root, plan, summary, rec.passed.filter(storable(summary)), { runner });
  const stable = uve.planStillCurrent(root, plan) && changedSetStable(root, args, plan);
  // Warm the native checkpoint ("last verified state") only after a clean PASS on a tree that did not move during the run.
  // planStillCurrent re-hashes only the planned changed set; a file edited mid-run outside that set (whose dependents were
  // skipped/cached) would be persisted as verified by the commit's whole-tree hash, so the changed-file set must also match.
  if (rec.verdict === 'PASS' && !out.uveEvidence?.invalidated?.length && stable) out.uveImpactCheckpoint = await verified(rec.passed.filter(storable(summary)));
  if (rec.verdict === 'PASS' && !gate.open && ctx.config.autoCalibrate) out.calibration = (await import('./uve-shadow.mjs')).autoCalibrate(root, { setting: ctx.config.autoCalibrate, suiteMs: Date.now() - startedMs, framework });
  const uvePlanText = report({ verdict: rec.verdict, executed: selection.execute, failedIds: summary.failedIds, fileErrors: summary.fileErrors, problems: rec.problems, stable, invalidated: out.uveEvidence?.invalidated ?? [] });
  if (out.calibration) process.stderr.write(`[test-batches] calibration: ${out.calibration.reason}\n`);
  if (rec.verdict === 'PASS' && selection.execute.length === universe.length) writeFullBaseline(root, { framework, files: universe.length, durationMs: out.report.elapsedMs });
  if (ctx.clock) ctx.clock.cachingMs += performance.now() - stored;
  return { ...out, runId: summary.runId, runDir: '', candidate: summary.candidate, batchDetail: summary.batchDetail, ...(summary.collection ? { collection: summary.collection } : {}), ...(summary.warnings?.length ? { warnings: summary.warnings } : {}), counts: summary.counts, failedIds: summary.failedIds, flaky: summary.flaky ?? [], ...(summary.cancelled ? { cancelled: summary.cancelled } : {}), verdict: rec.verdict, exitCode: rec.exitCode, uveProblems: rec.problems, uvePlanText };
}

// Cheap environment checks before a slot, a snapshot or a collection is paid for. The record stays in the run directory with the
// command that reproduces it, so an environment failure can be examined later and is never mistaken for a failing test.
function preflightRun(ctx, args, framework, argv) {
  const t0 = performance.now();
  const purpose = uve.purposeFromEnv();
  const environment = runPreflight(ctx.root, { framework, purpose, index: args.changed, python: pythonCmd(ctx), ignore: Array.isArray(ctx.config.preflight?.ignore) ? ctx.config.preflight.ignore : [] });
  const command = ['node', toPosix(path.relative(ctx.root, fileURLToPath(import.meta.url))), ...argv.filter((a, i) => a !== '--root' && argv[i - 1] !== '--root')];
  try { fs.writeFileSync(path.join(ctx.runDir, 'environment.json'), `${JSON.stringify(environmentRecord(ctx.root, environment, { framework, frameworkVersion: runnerVersion(ctx.root, framework), command, runId: ctx.runId, purpose }), null, 2)}\n`); } catch { /* the result still carries it */ }
  ctx.clock.preflightMs += performance.now() - t0;
  return environment;
}
const environmentRefusal = (ctx, framework, environment) => ({ runId: ctx.runId, framework, verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, failureClass: 'environment', environment, runDir: toPosix(path.relative(ctx.root, ctx.runDir)),
  error: `the verification environment is not usable (${environment.failures.map((f) => `${f.id}: ${f.detail}`).join('; ')}); no test was started, so this says nothing about the code; this is not a test failure` });

// ---------------------------------------------------------------- reuse diagnostics (`uve status`)

const REUSE_RUNS = 50;
const reuseFile = (storage) => path.join(storage, 'reuse.json');
const readReuse = (storage) => { try { const r = JSON.parse(fs.readFileSync(reuseFile(storage), 'utf8')); return r.schema === 1 && Array.isArray(r.runs) ? r.runs : []; } catch { return []; } };
const missCause = (why) => (/^inputs changed/.test(why) ? 'inputs changed' : String(why ?? 'no evidence').split(':')[0]);

/** Remember what one `run --changed` found in the store: how many lookups hit, and why the others missed. */
export function noteReuse(storage, result) {
  // With a closed gate a test whose pass was found still runs; that is a hit of the store all the same.
  const files = Object.values(result.plan?.files ?? {}).filter((f) => f.evidence); const hit = (f) => f.evidence.startsWith('fingerprint ');
  if (!files.length) return;
  const causes = {}; for (const f of files) if (!hit(f)) { const c = missCause(f.evidence); causes[c] = (causes[c] ?? 0) + 1; }
  const entry = { runId: result.runId, at: new Date().toISOString(), lookups: files.length, hits: files.filter(hit).length, causes };
  const tmp = `${reuseFile(storage)}.${process.pid}.tmp`;
  try { fs.mkdirSync(storage, { recursive: true }); fs.writeFileSync(tmp, JSON.stringify({ schema: 1, runs: [...readReuse(storage), entry].slice(-REUSE_RUNS) })); fs.renameSync(tmp, reuseFile(storage)); } catch { /* diagnostics never fail a run */ }
}

/** Size, hit ratio, miss causes and health of the evidence store. Reads only: no record is touched, repaired or removed. */
export function uveStatus(root, storage) {
  const dir = uve.evidenceDir(root); const store = { records: 0, bytes: 0, limit: uve.DEFAULT_EVIDENCE_MAX, usable: 0, problems: {} };
  const bad = (why) => { store.problems[why] = (store.problems[why] ?? 0) + 1; };
  const safe = uve.stateDirSafe(root, dir); if (!safe) bad('the store is a link or lies outside the project');
  let names = []; if (safe) try { names = fs.readdirSync(dir); } catch { /* nothing stored yet */ }
  for (const n of names) {
    const file = path.join(dir, n);
    if (/\.tmp$/.test(n)) { bad('unfinished write'); continue; }
    if (!/^[0-9a-f]{64}\.json$/.test(n)) continue; // not a record of this store
    let rec = null; try { store.bytes += fs.statSync(file).size; rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* unreadable */ }
    store.records += 1;
    const why = !rec ? 'unreadable' : rec.schema !== uve.UVE_SCHEMA ? 'other schema' : !uve.integrityValid(rec) || `${rec.key}.json` !== n ? 'altered or signed elsewhere' : Date.now() - Date.parse(rec.createdAt) > uve.EVIDENCE_MAX_AGE_MS ? 'expired' : null;
    if (why) bad(why); else store.usable += 1;
  }
  const runs = readReuse(storage); const sum = (k) => runs.reduce((n, r) => n + r[k], 0); const causes = {};
  for (const r of runs) for (const [c, n] of Object.entries(r.causes ?? {})) causes[c] = (causes[c] ?? 0) + n;
  return { store: { ...store, healthy: Object.keys(store.problems).length === 0 }, reuse: { runs: runs.length, lookups: sum('lookups'), hits: sum('hits'), hitRatio: sum('lookups') ? sum('hits') / sum('lookups') : null, causes, last: runs.at(-1) ?? null } };
}
function renderUveStatus({ store: s, reuse: r }) {
  const list = (o) => Object.entries(o).map(([k, n]) => `${n} x ${k}`).join(', ');
  return [`[uve status] ${s.records} record(s), ${(s.bytes / 1024).toFixed(1)} KB, limit ${s.limit}; ${s.healthy ? 'store healthy' : `problems: ${list(s.problems)} (such records are never reused; their tests run again)`}`,
    r.runs ? `  reuse over ${r.runs} run(s): ${r.hits}/${r.lookups} lookups hit (${Math.round(r.hitRatio * 100)}%)${Object.keys(r.causes).length ? `; misses: ${list(r.causes)}` : ''}` : '  reuse: no `run --changed` recorded yet'].join('\n');
}

const progressLine = (ctx) => (b, n) => process.stderr.write(redactSaved(batchProgress(b, n, ctx.config.language)));

export async function main(argv = process.argv.slice(2), cwd = process.cwd()) {
  const started = performance.now();
  const args = parseArgs(argv);
  if (args.errors.length) { process.stderr.write(`${args.errors.join('\n')}\n`); return EXIT.INCOMPLETE; }
  let root = path.resolve(args.root ?? cwd);
  try { root = fs.realpathSync(root); } catch { /* keep */ } // runners report real paths; keep relative ids stable across symlinked roots
  if (args.uveSub === 'status') {
    const s = uveStatus(root, path.join(root, '.ukit', 'storage', 'test-batches'));
    process.stdout.write(`${args.json ? JSON.stringify(s, null, 2) : renderUveStatus(s)}\n`);
    return EXIT.PASS;
  }
  if (args.mode === 'uve') {
    if (args.uveSub === 'shadow') {
      const { runShadow, boundAuto } = await import('./uve-shadow.mjs'); boundAuto();
      const s = await runShadow(root, { framework: args.framework, out: args.out ? path.resolve(args.out) : null, ...(args.limit > 0 ? { limit: args.limit } : {}), log: (m) => process.stderr.write(`[uve shadow] ${m}\n`) });
      if (!s.ok) { process.stderr.write(`[uve shadow] ${s.error}\n`); return EXIT.INCOMPLETE; }
      process.stderr.write(`[uve shadow] ${JSON.stringify(s.summary)} -> ${s.file}\n`);
      args.evaluate = true;
    }
    const r = args.evaluate ? await uve.evaluateGate(root) : { ...uve.readGate(root), stats: null };
    const text = args.json ? JSON.stringify(r.record ? { open: r.open, reasons: r.reasons, stats: r.stats, file: r.file } : r, null, 2) : `[uve gate] ${r.open ? 'OPEN' : 'CLOSED'}${args.evaluate ? (r.record ? ` (written ${path.relative(root, r.file)})` : ' (nothing written)') : ` - ${r.reason}`}${(r.reasons ?? []).map((x) => `\n  - ${x}`).join('')}${r.stats ? `\n  ${JSON.stringify(r.stats)}` : ''}`;
    process.stdout.write(`${text}\n`);
    return EXIT.PASS;
  }
  const ctx = makeContext(args, root);
  const chosen = chooseFramework(root, args.framework ?? ctx.config.framework); if (chosen.framework) ctx.config.framework = chosen.framework;
  const cancel = ['run', 'detect-leaks'].includes(args.mode) ? cancelOnSignal() : null;
  if (cancel) ctx.signal = cancel.signal;
  if (args.events) { ctx.onEvent = (e) => process.stdout.write(`${safeJson({ at: Date.now(), ...e })}\n`); ctx.onEvent({ event: 'run-start', runId: ctx.runId, framework: chosen.framework ?? null }); }
  let result; let environment = null;
  try {
    if (chosen.error && !(args.mode === 'audit')) result = { verdict: 'INCOMPLETE', exitCode: EXIT.INCOMPLETE, error: chosen.error };
    else if (args.mode === 'run' && !(environment = preflightRun(ctx, args, chosen.framework, argv)).ok) result = environmentRefusal(ctx, chosen.framework, environment);
    else if (args.changed && (args.mode === 'plan' || args.mode === 'run')) {
      result = await uveChanged(ctx, args, chosen.framework, root);
      if (result.runDir !== undefined) result.runDir = toPosix(path.relative(root, ctx.runDir));
    }
    else if (args.mode === 'plan') result = await planOnly(ctx, chosen.framework);
    else if (args.mode === 'audit') result = auditProject(ctx, chosen.framework ?? null, { changedOnly: args.changed, since: args.since });
    else if (args.mode === 'detect-leaks') result = await detectLeaks(ctx, chosen.framework, args.file);
    else {
      // Freeze evidence keys BEFORE the run (review F1): a file edited mid-run must not inherit a post-edit key.
      const frozen = args.mode === 'run' ? freezeFullRunKeys(ctx, chosen.framework, root) : null;
      result = await runSuite(ctx, chosen.framework, {
        onBatch: progressLine(ctx),
      });
      result.runDir = toPosix(path.relative(root, ctx.runDir));
      // Never record pass evidence from an UNSAFE run (review F3).
      if (result.fileResults && result.verdict !== 'UNSAFE') {
        const passed = Object.keys(result.fileResults).filter(storable(result));
        const runner = { name: chosen.framework, version: frozen?.runner.version ?? result.frameworkVersion };
        if (result.verdict === 'PASS' && !args.extra.length && !args.focus.length && !args.learnCoverage) writeFullBaseline(root, { framework: chosen.framework, files: Object.keys(result.fileResults).length, durationMs: Math.round(performance.now() - started) }); // the whole command, as for `run --changed`
        result.uveEvidence = uve.recordEvidence(root, frozen?.plan ?? null, result, passed, { runner });
      }
    }
    if (environment && !result.environment) result.environment = environment;
    if (args.mode === 'run') result.problems = problemsOf(result);
    if (args.mode === 'run' && args.changed) noteReuse(ctx.storage, result);
    // Wall time is the whole command; `other` is hashing, waiting for a slot and writing evidence.
    if (args.mode === 'run' || args.mode === 'plan') {
      const t = { ...ctx.clock, wallMs: performance.now() - started }; t.otherMs = Math.max(0, t.wallMs - Object.values(ctx.clock).reduce((a, b) => a + b, 0));
      result.timing = Object.fromEntries(Object.entries(t).map(([k, v]) => [k, Math.round(v * 100) / 100]));
      const file = path.join(ctx.runDir, 'summary.json');
      try { if (fs.existsSync(file)) fs.writeFileSync(file, `${JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), timing: result.timing }, null, 2)}\n`); } catch { /* the result still carries it */ }
    }
  } finally {
    cancel?.dispose();
    fs.rmSync(ctx.pluginDir, { recursive: true, force: true });
    if (args.mode !== 'run' && !args.out) fs.rmSync(ctx.runDir, { recursive: true, force: true });
    if (!args.out) pruneRuns(ctx.storage);
  }
  if (args.events) { ctx.onEvent({ event: 'result', verdict: result.verdict, exitCode: result.exitCode ?? EXIT.INCOMPLETE, runDir: result.runDir ?? null, problems: result.problems, ...(result.counts ? { counts: result.counts, failedIds: result.failedIds } : {}), ...(result.error ? { error: result.error } : {}) }); return result.exitCode ?? EXIT.INCOMPLETE; }
  process.stdout.write(`${args.json ? safeJson(result, 2) : redactSaved(args.mode === 'run' && ctx.config.language === 'vi' ? renderVietnamese(result) : renderSummary(result))}\n`);
  return result.exitCode ?? EXIT.INCOMPLETE;
}

if (isDirectRun(import.meta.url)) {
  // Git tells its hooks which repository they serve. A run answers for the repository of --root, and so do the tests it starts:
  // with these set, every git question would be answered from another place, where nothing may have changed.
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_NAMESPACE', 'GIT_PREFIX']) delete process.env[k];
  main().then((c) => { process.exitCode = c; }, (e) => { process.stderr.write(`${e.stack || e}\n`); process.exitCode = EXIT.INCOMPLETE; });
}
