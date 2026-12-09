#!/usr/bin/env node
// UVE benchmark (protocol v1, docs/release/uve-evidence/benchmark-protocol-v1.json).
// Measures the shipped selector (template_project/.claude/ukit/index/uve.mjs, unmodified) against
// empirically verified test outcomes. It never selects tests itself: `select` calls the installed
// planWithUve of the replay tree; `timing` runs the normal entry point `test-batches.mjs run --changed`.
//
//   node scripts/bench/uve-benchmark.mjs anchors --root <replay>
//   node scripts/bench/uve-benchmark.mjs verify  --root <replay> --out <ledger.json> [--only id,id]
//   node scripts/bench/uve-benchmark.mjs select  --root <replay> --out <selections.json>
//   node scripts/bench/uve-benchmark.mjs score   --root <replay> --verify <ledger.json> --select <selections.json> --ref <full-run.json> --out <score.json>
//   node scripts/bench/uve-benchmark.mjs timing  --root <replay> --change <case-id|revert:<sha>> --state <cold|warm> --out <timing.json>
//
// Leakage boundary: `select` reads each case only through projectChange() (id, path, from, to, mirror).
// Labels are read by `score` only, after the selection file and its digest are frozen on disk.
// Output files are never named shadow-*.json (that prefix feeds the UVE gate ledger).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const MANIFEST = path.join(HERE, 'data', 'uve-real-cases.v3.json');
export const LOCK = '/tmp/v5drafts/release-verify.lock';
export const TEMPLATE_PREFIX = 'template_project/.claude/';
export const LIVE_PREFIX = '.claude/';

// ---------------------------------------------------------------- pure helpers (tested)

export const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');
export const canonicalJson = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((key) => [key, x[key]])) : x));

export function countAnchor(text, from) { return from ? text.split(from).length - 1 : 0; }

export function applyChange(text, change) {
  const n = countAnchor(text, change.from);
  if (n !== 1) throw Object.assign(new Error(`anchor matched ${n} times in ${change.path}`), { code: 'stale-mutation', matches: n });
  const out = text.replace(change.from, () => change.to);
  if (change.path.endsWith('.json')) JSON.parse(out); // decoded check: a JSON edit must stay valid JSON
  return out;
}

/** The ONLY view of a case that selection may see. */
export function projectChange(c) {
  return { id: c.id, path: c.change.path, from: c.change.from, to: c.change.to, mirror: c.change.mirror ?? 'template-only' };
}

export function liveMirrorOf(p) { return p.startsWith(TEMPLATE_PREFIX) ? LIVE_PREFIX + p.slice(TEMPLATE_PREFIX.length) : null; }

/** Deterministic, label-free order: by sha256 of the id. */
export function frozenOrder(changes) { return [...changes].sort((a, b) => (sha256(a.id) < sha256(b.id) ? -1 : 1)); }

const TOKEN = /[A-Za-z_][A-Za-z0-9_.-]{3,}/g;
/** Tokens present in `from` but not in `to` (the edited identifiers/words), plus the changed file's stem. */
export function changedTokens(change) {
  const toks = new Set(change.to.match(TOKEN) ?? []);
  const removed = [...new Set(change.from.match(TOKEN) ?? [])].filter((t) => !toks.has(t));
  const stem = path.basename(change.path).replace(/\.[^.]+$/, '');
  return [...new Set([stem, ...removed])];
}

/** grep baseline: test files whose text mentions the file stem or a removed token. */
export function grepBaseline({ universe, readTest, change }) {
  const toks = changedTokens(change);
  return universe.filter((f) => { const t = readTest(f); return t != null && toks.some((k) => t.includes(k)); }).sort();
}

/** path/import baseline: the index's own source->tests map (direct import/name heuristics), restricted to the universe. */
export function importBaseline({ testsMap, change, universe }) {
  const U = new Set(universe);
  const hit = new Set();
  for (const p of [change.path, liveMirrorOf(change.path)].filter(Boolean)) for (const t of testsMap.get(p) ?? []) if (U.has(t)) hit.add(t);
  return [...hit].sort();
}

/** Nearest-rank percentile: the smallest value with at least p% of the sample at or below it. */
export function nearestRank(values, p) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return null;
  return v[Math.max(1, Math.ceil((p / 100) * v.length)) - 1];
}

/** Wilson score interval (95%) for k successes out of n. */
export function wilson(k, n, z = 1.96) {
  if (!n) return null;
  const p = k / n; const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d; const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [+Math.max(0, c - h).toFixed(4), +Math.min(1, c + h).toFixed(4)];
}

export const rate = (k, n) => ({ k, n, rate: n ? +(k / n).toFixed(4) : null, ci95: wilson(k, n) });

/** File outcome from a vitest JSON report entry. */
export function fileOutcome(entry) {
  if (!entry) return { state: 'missing', tests: 0, failed: [] };
  const a = entry.assertionResults ?? [];
  const failed = a.filter((x) => x.status === 'failed').map((x) => ({ title: x.fullName, message: (x.failureMessages ?? []).join('\n').split('\n').slice(0, 4).join('\n').slice(0, 400) }));
  const ran = a.filter((x) => x.status === 'passed' || x.status === 'failed').length;
  if (!a.length && entry.status !== 'passed') return { state: 'collection-error', tests: 0, failed: [], message: (entry.message ?? '').slice(0, 400) };
  if (failed.length) return { state: 'fail', tests: ran, failed };
  if (entry.status === 'failed') return { state: 'collection-error', tests: ran, failed: [], message: (entry.message ?? '').slice(0, 400) };
  return { state: ran ? 'pass' : 'no-tests', tests: ran, failed: [] };
}

/**
 * Result state for one labelled file of one case.
 * role: 'positive' | 'negative' | 'candidate'; first = first mutated run; retry = optional second mutated run.
 */
export function classifyFile({ role, base, first, retry = null, restored, mechanismClass }) {
  if (!base || base.state !== 'pass') return base?.state === 'timeout' ? 'timeout' : 'baseline-failure';
  if (first.state === 'timeout') return 'timeout';
  if (first.state === 'collection-error' || first.state === 'missing') return 'wrong-failure';
  const restoredOk = restored?.state === 'pass';
  if (first.state === 'fail') {
    if (!restoredOk) return 'flaky';
    if (retry && retry.state !== 'fail') return 'flaky';
    if (role === 'negative') return 'negative-failed';
    return mechanismClass === 'runtime' ? 'verified-behavioral-failure' : 'verified-consistency-failure';
  }
  // first mutated run passed
  if (retry && retry.state === 'fail') return 'flaky';
  if (role === 'negative') return restoredOk ? 'observed-negative' : 'flaky';
  if (role === 'candidate') return 'candidate-green';
  return 'mutation-survived';
}

export const FAILING_STATES = new Set(['verified-behavioral-failure', 'verified-consistency-failure', 'negative-failed', 'discovered-failure']);

/**
 * Score frozen selections against the verification ledger (labels enter only here).
 * selections: { cases: [{ id, selected: [...], required, unaffected, cached }] }
 * ledger: { cases: [{ id, files: { file: { role, state } } }] }
 * durations: Map file -> ms (reference full run), universe: [...]
 */
export function score({ manifest, ledger, selections, baselines = {}, durations = new Map(), universe = [] }) {
  const byId = new Map(selections.cases.map((s) => [s.id, s]));
  const led = new Map(ledger.cases.map((c) => [c.id, c]));
  const totalMs = universe.reduce((a, f) => a + (durations.get(f) ?? 0), 0);
  const cost = (files) => ({ files: files.length, ratio: universe.length ? +(files.length / universe.length).toFixed(4) : null, ms: files.reduce((a, f) => a + (durations.get(f) ?? 0), 0), msRatio: totalMs ? +(files.reduce((a, f) => a + (durations.get(f) ?? 0), 0) / totalMs).toFixed(4) : null });
  const methods = { uve: (id) => byId.get(id)?.selected ?? null, ...Object.fromEntries(Object.entries(baselines).map(([k, m]) => [k, (id) => m.get(id) ?? null])), selectAll: () => universe };
  const perCase = []; const agg = {};
  for (const name of Object.keys(methods)) agg[name] = { failingChanges: 0, detected: 0, failingFiles: 0, failingSelected: 0, witnesses: 0, witnessesSelected: 0, negatives: 0, negativesSelected: 0, files: 0, ms: 0, cases: 0, misses: [] };
  for (const c of manifest.cases) {
    const l = led.get(c.id); if (!l) continue;
    const failing = Object.entries(l.files).filter(([, r]) => FAILING_STATES.has(r.state)).map(([f]) => f).sort();
    const witnesses = Object.entries(l.files).filter(([, r]) => r.role === 'positive' && FAILING_STATES.has(r.state)).map(([f]) => f).sort();
    const negatives = Object.entries(l.files).filter(([, r]) => r.role === 'negative' && r.state === 'observed-negative').map(([f]) => f).sort();
    const row = { id: c.id, split: c.split, mechanismGroup: c.mechanismGroup, mechanismClass: c.mechanismClass, cohort: c.cohort, failing, witnesses, negatives, methods: {} };
    for (const [name, get] of Object.entries(methods)) {
      const sel = get(c.id); if (!sel) continue;
      const S = new Set(sel); const a = agg[name];
      const fs_ = failing.filter((f) => S.has(f)); const ws = witnesses.filter((f) => S.has(f)); const ns = negatives.filter((f) => S.has(f));
      const k = cost(sel);
      a.cases += 1; a.files += k.files; a.ms += k.ms;
      a.failingFiles += failing.length; a.failingSelected += fs_.length; a.witnesses += witnesses.length; a.witnessesSelected += ws.length; a.negatives += negatives.length; a.negativesSelected += ns.length;
      if (failing.length) { a.failingChanges += 1; if (fs_.length) a.detected += 1; }
      const missed = failing.filter((f) => !S.has(f));
      if (missed.length) a.misses.push({ id: c.id, missed, falseGreen: failing.length > 0 && fs_.length === 0 });
      row.methods[name] = { selected: k.files, ms: k.ms, failingSelected: fs_.length, witnessesSelected: ws.length, negativesSelected: ns.length, missed, falseGreen: failing.length > 0 && fs_.length === 0 };
    }
    perCase.push(row);
  }
  const summary = {};
  for (const [name, a] of Object.entries(agg)) {
    if (!a.cases) continue;
    summary[name] = {
      cases: a.cases,
      changeLevelDetection: rate(a.detected, a.failingChanges),
      falseGreens: a.failingChanges - a.detected,
      failureLevelRecall: rate(a.failingSelected, a.failingFiles),
      witnessCoverage: rate(a.witnessesSelected, a.witnesses),
      knownNegativeSelections: rate(a.negativesSelected, a.negatives),
      meanSelectedFiles: +(a.files / a.cases).toFixed(1), meanSelectedMs: Math.round(a.ms / a.cases), meanCostRatio: totalMs ? +((a.ms / a.cases) / totalMs).toFixed(4) : null,
      misses: a.misses,
    };
  }
  const byGroup = {};
  for (const r of perCase) {
    const g = (byGroup[r.mechanismGroup] ??= { cases: 0, failingChanges: 0, uveDetected: 0, failingFiles: 0, uveFailingSelected: 0 });
    g.cases += 1; if (r.failing.length) { g.failingChanges += 1; if ((r.methods.uve?.failingSelected ?? 0) > 0) g.uveDetected += 1; }
    g.failingFiles += r.failing.length; g.uveFailingSelected += r.methods.uve?.failingSelected ?? 0;
  }
  return { summary, byGroup, perCase, universe: universe.length, universeMs: totalMs };
}

// ---------------------------------------------------------------- side-effecting harness

const argv = process.argv.slice(2);
const arg = (n, d = null) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : d; };
const toPosix = (p) => p.split(path.sep).join('/');

// Every child is bounded (scripts toolchain rule): 30 min default — above the slowest measured full run (18.2 min); callers may tighten.
function sh(root, cmd, args, o = {}) { return spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: 30 * 60 * 1000, ...o }); }

async function waitForLock() {
  const t0 = Date.now();
  while (fs.existsSync(LOCK)) {
    if (Date.now() - t0 > 15 * 60 * 1000) throw new Error(`release-verify lock still present after 15 min: ${LOCK}`);
    process.stderr.write(`[uve-bench] waiting: ${LOCK} exists (release:verify running)\n`);
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

function loadManifest() { const raw = fs.readFileSync(MANIFEST); return { raw, json: JSON.parse(raw) }; }

function hostInfo() {
  let load = null; try { load = (sh('/', 'sysctl', ['-n', 'vm.loadavg']).stdout || '').trim(); } catch { /* n/a */ }
  return { platform: process.platform, arch: process.arch, node: process.version, load };
}

function universeOf(root) {
  const list = path.join(root, `.ukit-bench-list-${process.pid}.json`);
  sh(root, process.execPath, [path.join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'list', '--filesOnly', `--json=${list}`]);
  const u = JSON.parse(fs.readFileSync(list, 'utf8')).map((r) => toPosix(path.relative(root, r.file))).sort();
  fs.unlinkSync(list);
  return u;
}

function vitestRun(root, files, label) {
  const report = path.join(root, `.ukit-bench-${label}-${process.pid}.json`);
  const t0 = Date.now();
  const r = sh(root, process.execPath, [path.join(root, 'node_modules', 'vitest', 'vitest.mjs'), 'run', ...files, '--reporter=json', `--outputFile=${report}`], { timeout: 15 * 60 * 1000 });
  const ms = Date.now() - t0;
  let json = null; try { json = JSON.parse(fs.readFileSync(report, 'utf8')); fs.unlinkSync(report); } catch { /* no report */ }
  const out = {};
  const byFile = new Map((json?.testResults ?? []).map((t) => [toPosix(path.relative(root, t.name)), t]));
  for (const f of files) out[f] = r.signal === 'SIGTERM' ? { state: 'timeout', tests: 0, failed: [] } : fileOutcome(byFile.get(f));
  return { exit: r.status, signal: r.signal, ms, files: out, stderrTail: json ? null : (r.stderr || '').slice(-600) };
}

function refreshIndex(root, changed) {
  const a = [path.join(root, '.claude/ukit/index/refresh-index.mjs'), '--root', root];
  for (const c of changed) a.push('--changed', c);
  const r = sh(root, process.execPath, a);
  if (r.status !== 0) throw new Error(`index refresh failed: ${r.stderr || r.stdout}`);
}

/** Apply a change (and its live mirror when mirror === 'both'); returns a restore function. */
function mutate(root, ch) {
  const targets = [ch.path, ...(ch.mirror === 'both' ? [liveMirrorOf(ch.path)] : [])].filter(Boolean);
  const saved = targets.map((p) => [p, fs.readFileSync(path.join(root, p), 'utf8')]);
  const diffs = [];
  for (const [p, text] of saved) {
    const next = applyChange(text, { ...ch, path: p });
    fs.writeFileSync(path.join(root, p), next);
    diffs.push({ path: p, before: sha256(text), after: sha256(next) });
  }
  return { targets, diffs, restore: () => { for (const [p, text] of saved) fs.writeFileSync(path.join(root, p), text); } };
}

// docs/memory/topics/ pages are regenerated by refresh-index (uve.mjs GENERATED_PATHS ignores them); restore, then check.
export const GENERATED_TRACKED = 'docs/memory/topics';
function restoreGenerated(root) { sh(root, 'git', ['checkout', '--', GENERATED_TRACKED]); }
function assertClean(root) {
  restoreGenerated(root);
  const st = sh(root, 'git', ['status', '--porcelain', '--untracked-files=all']).stdout.trim();
  if (st) throw new Error(`replay tree not clean: ${st}`);
}

function readTestsMap(root) {
  const j = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/tests-map.json'), 'utf8'));
  return new Map(j.items.map((i) => [i.sourceFile, i.tests]));
}

function baselinesFor(root, universe, change, testsMap) {
  const cache = new Map();
  const readTest = (f) => { if (!cache.has(f)) { try { cache.set(f, fs.readFileSync(path.join(root, f), 'utf8')); } catch { cache.set(f, null); } } return cache.get(f); };
  return { grep: grepBaseline({ universe, readTest, change }), import: importBaseline({ testsMap, change, universe }) };
}

// ---- anchors
async function cmdAnchors(root) {
  const { json } = loadManifest();
  const rows = json.cases.map((c) => {
    const ch = projectChange(c);
    const res = [ch.path, ...(ch.mirror === 'both' ? [liveMirrorOf(ch.path)] : [])].map((p) => {
      let text = null; try { text = fs.readFileSync(path.join(root, p), 'utf8'); } catch { /* missing */ }
      const matches = text == null ? null : countAnchor(text, ch.from);
      let jsonValid = null;
      if (text != null && matches === 1 && p.endsWith('.json')) { try { JSON.parse(text.replace(ch.from, () => ch.to)); jsonValid = true; } catch { jsonValid = false; } }
      // settings.json anchors sit inside an escaped command string: record the decoded command fragment too.
      const decode = (s) => { try { return JSON.parse(`"${s}"`); } catch { return null; } };
      const settings = p.endsWith('settings.json') ? { decodedFrom: decode(ch.from), decodedTo: decode(ch.to) } : {};
      return { path: p, exists: text != null, matches, jsonValid, ...settings };
    });
    return { id: c.id, ok: res.every((r) => r.matches === 1 && r.jsonValid !== false), targets: res };
  });
  return { kind: 'uve-bench-anchors', root, head: sh(root, 'git', ['rev-parse', 'HEAD']).stdout.trim(), rows };
}

// ---- verify
async function cmdVerify(root, only) {
  const { raw, json } = loadManifest();
  assertClean(root);
  const universe = universeOf(root);
  const testsMap = readTestsMap(root);
  const cases = json.cases.filter((c) => !only || only.has(c.id));
  const plan = cases.map((c) => {
    const b = baselinesFor(root, universe, projectChange(c), testsMap);
    const roles = new Map();
    for (const f of c.labels.positives) roles.set(f, 'positive');
    for (const f of c.labels.negatives) if (!roles.has(f)) roles.set(f, 'negative');
    for (const f of c.labels.candidates ?? []) if (!roles.has(f)) roles.set(f, 'candidate');
    // discovery set: index map + grep hits (bounded), to catch failures the labels do not list
    const extra = [...new Set([...b.import, ...b.grep])].filter((f) => !roles.has(f));
    const cap = 30; const extraKept = [...b.import.filter((f) => !roles.has(f)), ...b.grep.filter((f) => !roles.has(f) && !b.import.includes(f))].slice(0, cap);
    for (const f of extraKept) roles.set(f, 'discovery');
    return { c, roles, discoveryTruncated: extra.length > cap ? extra.length - cap : 0 };
  });
  const all = [...new Set(plan.flatMap((p) => [...p.roles.keys()]))].sort();
  await waitForLock();
  process.stderr.write(`[uve-bench] base run: ${all.length} files\n`);
  const base = vitestRun(root, all, 'base');
  const results = [];
  for (const { c, roles, discoveryTruncated } of plan) {
    const ch = projectChange(c); const files = [...roles.keys()];
    const rec = { id: c.id, mechanismClass: c.mechanismClass, mirror: ch.mirror, files: {}, discoveryTruncated };
    let m;
    try { m = mutate(root, ch); } catch (e) { rec.caseState = e.code === 'stale-mutation' ? 'stale-mutation' : 'harness-error'; rec.error = e.message; results.push(rec); continue; }
    rec.diff = m.diffs;
    let first; let restored; let retry = null;
    try {
      await waitForLock();
      first = vitestRun(root, files, `m-${sha256(c.id).slice(0, 8)}`);
      // bounded retry (1): only for labelled files whose first mutated run disagrees with the label
      const disagree = files.filter((f) => (roles.get(f) === 'positive' && first.files[f].state !== 'fail') || (roles.get(f) === 'negative' && first.files[f].state === 'fail'));
      if (disagree.length) retry = vitestRun(root, disagree, `r-${sha256(c.id).slice(0, 8)}`);
    } finally { m.restore(); }
    assertClean(root);
    await waitForLock();
    restored = vitestRun(root, files, `x-${sha256(c.id).slice(0, 8)}`);
    rec.timing = { mutatedMs: first.ms, restoredMs: restored.ms, retryMs: retry?.ms ?? null };
    for (const f of files) {
      const role = roles.get(f);
      const r = { base: base.files[f], first: first.files[f], retry: retry?.files[f] ?? null, restored: restored.files[f] };
      let state = classifyFile({ role: role === 'discovery' ? 'candidate' : role, ...r, mechanismClass: c.mechanismClass });
      if (role === 'discovery' && (state === 'verified-behavioral-failure' || state === 'verified-consistency-failure')) state = 'discovered-failure';
      if (role === 'discovery' && state === 'candidate-green') state = 'discovery-green';
      if (role === 'candidate' && (state === 'verified-behavioral-failure' || state === 'verified-consistency-failure')) state = 'discovered-failure';
      rec.files[f] = { role, state, base: r.base.state, mutated: r.first.state, retry: r.retry?.state ?? null, restored: r.restored.state, testsRun: r.first.tests, failed: r.first.failed.slice(0, 5) };
    }
    results.push(rec);
    const pos = Object.values(rec.files).filter((x) => x.role === 'positive').map((x) => x.state).join(',');
    process.stderr.write(`[uve-bench] ${c.id}: ${pos || '-'} | failing ${Object.values(rec.files).filter((x) => FAILING_STATES.has(x.state)).length}\n`);
  }
  return { kind: 'uve-bench-verify', protocol: 'benchmark-protocol-v1', manifestSha256: sha256(raw), root, head: sh(root, 'git', ['rev-parse', 'HEAD']).stdout.trim(), host: hostInfo(), startedFrom: 'clean replay tree', universe: universe.length, baseRun: { files: all.length, ms: base.ms, exit: base.exit, failing: all.filter((f) => base.files[f].state !== 'pass') }, cases: results };
}

// ---- select (blind)
async function cmdSelect(root) {
  const { raw, json } = loadManifest();
  const changes = frozenOrder(json.cases.map(projectChange)); // expected outcomes are dropped here
  assertClean(root);
  const uve = await import(pathToFileURL(path.join(root, '.claude/ukit/index/uve.mjs')).href);
  const universe = universeOf(root);
  const evid = path.join(root, '.ukit/storage/uve/evidence'); const hold = `${evid}.bench-hold-${process.pid}`;
  const hadEvidence = fs.existsSync(evid);
  if (hadEvidence) fs.renameSync(evid, hold); // selection = what must run; cached evidence is reported separately by timing
  const out = [];
  try {
    for (const ch of changes) {
      let m;
      try { m = mutate(root, ch); } catch (e) { out.push({ id: ch.id, error: e.message }); continue; }
      try {
        const t0 = Date.now();
        refreshIndex(root, m.targets);
        const tIdx = Date.now() - t0;
        const g = uve.gitChangedFiles(root);
        const plan = await uve.planWithUve({ root, universe, changed: g.files, base: g.base, head: g.head, runner: { name: 'vitest' }, semanticEnabled: false });
        const st = (s) => Object.keys(plan.files).filter((f) => plan.files[f].status === s).sort();
        const required = st('required');
        const reasons = {}; for (const f of required) { const k = (plan.files[f].reasons ?? []).join(' | ').replace(/tests\/\S+/g, '<test>').slice(0, 100); reasons[k] = (reasons[k] ?? 0) + 1; }
        out.push({ id: ch.id, changed: g.files, authority: plan.authority, forcedAll: plan.forcedAll ?? null, selected: required, counts: plan.counts, reasonHistogram: reasons, indexMs: tIdx, planMs: Date.now() - t0 - tIdx });
        process.stderr.write(`[uve-bench] select ${ch.id}: ${plan.authority} required ${required.length}/${universe.length}\n`);
      } finally { m.restore(); refreshIndex(root, m.targets); }
    }
  } finally { if (hadEvidence) fs.renameSync(hold, evid); }
  assertClean(root);
  const body = { kind: 'uve-bench-selections', protocol: 'benchmark-protocol-v1', manifestSha256: sha256(raw), labelFree: true, root, head: sh(root, 'git', ['rev-parse', 'HEAD']).stdout.trim(), rulesHash: uve.rulesHash(), platform: uve.prebuildKey(), universe, order: changes.map((c) => c.id), policy: 'status=required with cached evidence moved aside; semantic lane off; native impact from installed .claude/ukit/native; index refreshed incrementally after each edit', cases: out };
  return { ...body, digest: sha256(canonicalJson(body.cases)) };
}

// ---- score
async function cmdScore(root, verifyFile, selectFile, refFile) {
  const { json } = loadManifest();
  const selections = JSON.parse(fs.readFileSync(selectFile, 'utf8'));
  if (sha256(canonicalJson(selections.cases)) !== selections.digest) throw new Error('frozen selection digest mismatch');
  const ledger = JSON.parse(fs.readFileSync(verifyFile, 'utf8'));
  const ref = JSON.parse(fs.readFileSync(refFile, 'utf8'));
  const durations = new Map(Object.entries(ref.fileResults).map(([f, r]) => [f, r.durationMs ?? 0]));
  const universe = selections.universe;
  const testsMap = readTestsMap(root);
  const grep = new Map(); const imp = new Map();
  for (const c of json.cases) { const b = baselinesFor(root, universe, projectChange(c), testsMap); grep.set(c.id, b.grep); imp.set(c.id, b.import); }
  const s = score({ manifest: json, ledger, selections, baselines: { grep, importPath: imp }, durations, universe });
  return { kind: 'uve-bench-score', protocol: 'benchmark-protocol-v1', selectionDigest: selections.digest, verifyFile: path.basename(verifyFile), ...s };
}

// ---- timing (normal entry point)
function stateDirs(root) {
  const s = path.join(root, '.ukit/storage');
  return [path.join(s, 'uve/impact'), path.join(s, 'uve/evidence'), path.join(s, 'uve/env.json'), path.join(s, 'cache/node-compile'), path.join(s, 'test-batches/history.json')];
}

async function cmdTiming(root, spec, state, outDir) {
  const { json } = loadManifest();
  assertClean(root);
  let undo; let changeDesc;
  if (spec.startsWith('revert:')) {
    const sha = spec.slice(7);
    const names = sh(root, 'git', ['show', '--name-only', '--format=', sha]).stdout.split('\n').filter(Boolean).filter((f) => !/^(tests\/|docs\/|CHANGELOG|package\.json|prebuilds\/|\.github\/|\.omp\/)/.test(f));
    const diff = sh(root, 'git', ['show', sha, '--format=', '--', ...names]).stdout;
    const pf = path.join(outDir, `revert-${sha}.diff`); fs.writeFileSync(pf, diff);
    const r = sh(root, 'git', ['apply', '-R', pf]); if (r.status !== 0) throw new Error(`revert ${sha} does not apply: ${r.stderr}`);
    undo = () => { sh(root, 'git', ['checkout', '--', ...names]); }; changeDesc = { kind: 'revert-source-of-commit', sha, files: names, subject: sh(root, 'git', ['log', '-1', '--format=%s', sha]).stdout.trim() };
  } else {
    const c = json.cases.find((x) => x.id === spec); if (!c) throw new Error(`unknown case ${spec}`);
    const m = mutate(root, projectChange(c)); undo = m.restore; changeDesc = { kind: 'benchmark-case', id: c.id, files: m.targets };
  }
  const moved = [];
  try {
    if (state === 'cold') for (const d of stateDirs(root)) if (fs.existsSync(d)) { const h = `${d}.cold-hold-${process.pid}`; fs.renameSync(d, h); moved.push([d, h]); }
    await waitForLock();
    const loadBefore = hostInfo().load;
    const t0 = Date.now();
    refreshIndex(root, changeDesc.files); // what the post-edit hook does in normal use
    const tIdx = Date.now() - t0;
    const tp = Date.now();
    const pl = sh(root, process.execPath, [path.join(root, '.claude/ukit/index/test-batches.mjs'), 'plan', '--changed', '--json']);
    const tPlan = Date.now() - tp;
    const planJson = JSON.parse(pl.stdout);
    const runDir = path.join(outDir, 'run');
    const tr = Date.now();
    const r = sh(root, process.execPath, [path.join(root, '.claude/ukit/index/test-batches.mjs'), 'run', '--changed', '--json', '--out', runDir], { timeout: 60 * 60 * 1000 });
    const wall = Date.now() - tr;
    let res = null; try { res = JSON.parse(r.stdout); } catch { /* censored */ }
    const failingFiles = res?.uveProblems ? [...new Set(res.uveProblems.map((p) => p.file))].sort() : null;
    return {
      kind: 'uve-bench-timing', protocol: 'benchmark-protocol-v1', state, change: changeDesc, host: { ...hostInfo(), loadBefore }, lockAbsent: !fs.existsSync(LOCK),
      indexMs: tIdx, planMs: tPlan, runWallMs: wall, exit: r.status, signal: r.signal, timedOut: r.signal === 'SIGTERM',
      selection: planJson.selection, planCounts: planJson.plan?.counts, authority: planJson.plan?.authority ?? null,
      result: res ? { verdict: res.verdict, exitCode: res.exitCode, counts: res.counts, failedIds: res.failedIds, uveProblems: (res.uveProblems ?? []).slice(0, 50), runId: res.runId } : { censored: true, stderrTail: (r.stderr || '').slice(-800) },
      runDir: path.relative(outDir, runDir), failingFiles,
    };
  } finally {
    undo();
    try { refreshIndex(root, changeDesc.files); restoreGenerated(root); } catch { /* reported by the next assertClean */ }
    for (const [d, h] of moved) { if (fs.existsSync(d)) fs.renameSync(d, `${d}.cold-after-${process.pid}`); fs.renameSync(h, d); }
  }
}

// Pre-existing failures on the unmutated installed replay tree (reference full run, warm): not change-attributable.
export const BASELINE_FAILING = ['tests/hooks/blockDangerous.test.js', 'tests/hooks/blockDangerousModule.test.js', 'tests/hooks/guardRound1Bugs.test.js'];

function walkFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walkFiles(p, base)); else out.push(toPosix(path.relative(base, p)));
  }
  return out.sort();
}

/**
 * Make a timing summary self-sufficient: phase wall clock, batch counts, verdict, detection, and a sha256
 * inventory of every raw file (run/ + revert diff) so the raw directory itself is optional evidence.
 */
export function summarizeTiming(t, rawDir, ledger = null) {
  const runDir = path.join(rawDir, 'run');
  const files = fs.existsSync(rawDir) ? walkFiles(rawDir) : [];
  const inventory = files.map((f) => ({ path: f, bytes: fs.statSync(path.join(rawDir, f)).size, sha256: sha256(fs.readFileSync(path.join(rawDir, f))) }));
  let s = null; try { s = JSON.parse(fs.readFileSync(path.join(runDir, 'summary.json'), 'utf8')); } catch { /* censored */ }
  const bd = s?.batchDetail ?? [];
  const bms = bd.map((b) => b.durationMs ?? 0).sort((a, b) => a - b);
  const failing = s ? Object.entries(s.fileResults).filter(([, r]) => r.failed > 0 || r.collectionError).map(([f]) => f).sort() : (t.failingFiles ?? []);
  const newFailing = failing.filter((f) => !BASELINE_FAILING.includes(f));
  let detection;
  if (t.change?.kind === 'benchmark-case' && ledger) {
    const l = ledger.cases.find((c) => c.id === t.change.id);
    const expected = l ? Object.entries(l.files).filter(([, r]) => FAILING_STATES.has(r.state)).map(([f]) => f).sort() : null;
    detection = { basis: 'verify-ledger-v1 failing files for this case', expected, observedNewFailing: newFailing, expectedFound: expected ? expected.filter((f) => failing.includes(f)) : null, detected: expected ? (expected.length ? expected.some((f) => failing.includes(f)) : null) : null };
  } else {
    detection = { basis: 'source-only revert of a fix commit: any non-baseline failing file counts as detection', observedNewFailing: newFailing, detected: newFailing.length > 0 };
  }
  const suiteMs = s?.durationMs ?? null;
  return {
    phases: { indexMs: t.indexMs, planMs: t.planMs, runWallMs: t.runWallMs, suiteMs, runOverheadMs: suiteMs != null ? t.runWallMs - suiteMs : null, endToEndMs: t.indexMs + t.planMs + t.runWallMs, startedAt: s?.startedAt ?? null, finishedAt: s?.finishedAt ?? null },
    suite: s ? { verdict: s.verdict, exitCode: s.exitCode, workers: s.workers, filesExecuted: s.inventory?.files ?? Object.keys(s.fileResults).length, tests: s.inventory?.tests ?? null, counts: s.counts, unaccounted: (s.unaccounted ?? []).length, infraFailures: (s.infraFailures ?? []).length, maxBatchRssMb: s.maxBatchRssMb, failFirst: s.failFirst ?? null, isolation: s.isolationPolicy?.mode ?? null } : { censored: true },
    batches: s ? { planned: s.batches?.planned ?? null, completed: s.batches?.completed ?? null, incomplete: (s.batches?.incomplete ?? []).length, notRun: (s.batches?.notRun ?? []).length, durationMs: bms.length ? { min: bms[0], median: bms[Math.floor((bms.length - 1) / 2)], max: bms[bms.length - 1], sum: bms.reduce((a, b) => a + b, 0) } : null } : null,
    failingFiles: failing, baselineFailing: failing.filter((f) => BASELINE_FAILING.includes(f)), detection,
    raw: { dir: toPosix(path.basename(rawDir)), committed: false, files: inventory.length, bytes: inventory.reduce((a, x) => a + x.bytes, 0), sha256: sha256(inventory.map((x) => `${x.sha256}  ${x.path}`).join('\n')), inventory },
  };
}

async function main() {
  const mode = argv[0];
  const root = path.resolve(arg('--root', process.cwd()));
  const out = arg('--out');
  if (out && /(^|\/)shadow-[^/]*\.json$/.test(out)) throw new Error('refusing a shadow-*.json output name (gate ledger prefix)');
  let res;
  if (mode === 'anchors') res = await cmdAnchors(root);
  else if (mode === 'verify') res = await cmdVerify(root, arg('--only') ? new Set(arg('--only').split(',')) : null);
  else if (mode === 'select') res = await cmdSelect(root);
  else if (mode === 'score') res = await cmdScore(root, arg('--verify'), arg('--select'), arg('--ref'));
  else if (mode === 'timing') {
    const dir = path.resolve(arg('--dir', path.dirname(path.resolve(out)))); fs.mkdirSync(dir, { recursive: true });
    res = await cmdTiming(root, arg('--change'), arg('--state', 'warm'), dir);
    const lf = arg('--verify'); res = { ...res, ...summarizeTiming(res, dir, lf ? JSON.parse(fs.readFileSync(lf, 'utf8')) : null) };
  } else if (mode === 'summarize') {
    // re-derive the self-sufficient fields of an existing timing summary from its raw dir (idempotent)
    const t = JSON.parse(fs.readFileSync(arg('--timing'), 'utf8'));
    const lf = arg('--verify');
    res = { ...t, ...summarizeTiming(t, path.resolve(arg('--dir')), lf ? JSON.parse(fs.readFileSync(lf, 'utf8')) : null) };
  }
  else { process.stderr.write('usage: uve-benchmark.mjs anchors|verify|select|score|timing --root <replay> --out <file>\n'); process.exit(2); }
  const text = `${JSON.stringify(res, null, 2)}\n`;
  if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, text); if (mode === 'select') fs.writeFileSync(`${out}.sha256`, `${res.digest}  cases\n${sha256(text)}  ${path.basename(out)}\n`); }
  else process.stdout.write(text);
}

const isEntry = () => { try { return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (process.argv[1] && isEntry()) main().catch((e) => { process.stderr.write(`${e.stack || e}\n`); process.exit(1); });
