// UVE runtime coverage evidence (add-only). Dependency-free, pure except collectCoverage (reads files only).
// A learning run says which source files a test really executed (V8 coverage; the loaded modules in Python) and which project
// files it opened for reading (fs calls of every Node process; Python's audit hook, the pytest process only).
// That can only ADD required seeds (executed or read, but not imported); it can never mark a test unaffected.
// Map shape: { version: 1, instrument, tests: { [testRel]: { testHash, sources: { [srcRel]: contentHash }, reads?: { [rel]: contentHash }, provenance?: { runner, runnerVersion, node, runId, learnedAt } } } }
// Coverage is OBSERVED evidence, never an exhaustive proof: an unobserved dependency is not impossible, so the map can
// only promote tests to required. Collection is opt-in (`test-batches run --learn-coverage` or test-batches.json
// `learnCoverage: true`): one test file per fresh process so every observation belongs to exactly one test identity.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { isBuiltin } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadsByGlob } from './lib/file-facts.mjs';
import { packageNameOf as pkgName, realOf } from './lib/kit.mjs';
import { follow, followImports, forwardClosure } from './uve.mjs';

// Instrumentation identity: a map recorded by a different tool or Node major is ignored (revalidated by a new learning run).
export const INSTRUMENT = Object.freeze({ tool: 'inspector-precise-v2', node: process.versions.node.split('.')[0] });
const sameInstrument = (a) => Boolean(a && a.tool === INSTRUMENT.tool && String(a.node) === INSTRUMENT.node);
export const COVERAGE_MAP_REL = '.ukit/storage/uve/coverage.json';
export const LEARN_ADAPTERS = Object.freeze(['vitest', 'jest', 'pytest']);

// Preloaded into every Node process of a learning batch (runner, workers, and the children tests spawn — NODE_OPTIONS is
// inherited). NODE_V8_COVERAGE alone loses runner workers that are terminated by signal, so precise coverage is taken via
// the inspector and flushed on exit and on SIGTERM (then the signal is re-raised so termination is unchanged).
export const COVERAGE_PRELOAD = String.raw`import inspector from 'node:inspector';
import fs from 'node:fs';
import path from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { fileURLToPath } from 'node:url';
const dir = process.env.UKIT_UVE_COV_DIR;
if (dir) {
  // Names only, never contents. A wrapper keeps every property of the function it stands for and passes the call on unchanged.
  const reads = new Set(); let saveReads = () => {}; const write = fs.writeFileSync; const mkdir = fs.mkdirSync;
  const note = (p) => { try { if (typeof p === 'string' || Buffer.isBuffer(p)) reads.add(path.resolve(String(p))); else if (p instanceof URL) reads.add(fileURLToPath(p)); } catch {} };
  const watch = (o, name, read = () => true) => { const f = o[name]; const w = function (...a) { if (read(a[1])) note(a[0]); return Reflect.apply(f, this, a); }; Object.defineProperties(w, Object.getOwnPropertyDescriptors(f)); o[name] = w; };
  const forReading = (flags) => typeof flags === 'function' || flags == null || (typeof flags === 'string' ? /r|\+/.test(flags) : typeof flags !== 'number' || (flags & 3) !== 1);
  try {
    for (const n of ['readFile', 'readFileSync', 'copyFile', 'copyFileSync']) watch(fs, n);
    for (const n of ['open', 'openSync']) watch(fs, n, forReading);
    watch(fs.promises, 'readFile'); watch(fs.promises, 'copyFile'); watch(fs.promises, 'open', forReading); syncBuiltinESMExports();
    saveReads = () => { try { mkdir(dir, { recursive: true }); write(dir + '/reads-' + process.pid + '-' + Math.random().toString(36).slice(2) + '.json', JSON.stringify([...reads].filter((p) => !p.split(path.sep).includes('node_modules')))); } catch {} };
  } catch {}
  let s = null;
  try { s = new inspector.Session(); s.connect(); s.post('Profiler.enable'); s.post('Profiler.startPreciseCoverage', { callCount: true, detailed: false }); } catch { s = null; }
  let done = false;
  const flush = () => {
    if (done) return; done = true; saveReads();
    if (!s) return;
    try { s.post('Profiler.takePreciseCoverage', (err, r) => { if (err || !r) return; try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(dir + '/cov-' + process.pid + '-' + Date.now() + '.json', JSON.stringify({ result: r.result.filter((x) => typeof x.url === 'string' && x.url.startsWith('file:') && !x.url.includes('/node_modules/')) })); } catch {} }); } catch {}
  };
  process.on('exit', flush);
  const onTerm = () => { flush(); process.removeListener('SIGTERM', onTerm); process.kill(process.pid, 'SIGTERM'); };
  process.on('SIGTERM', onTerm);
}
`;

const posix = (p) => String(p).split(path.sep).join('/');
export function hashFile(root, rel) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex'); } catch { return null; }
}

const relOf = (rootAbs, abs, skip) => {
  const rel = posix(path.relative(rootAbs, abs));
  if (!rel || /^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel) || rel.split('/').some((d) => d === 'node_modules' || d === '__pycache__') || rel.startsWith('.ukit/') || rel.startsWith('.git/')) return null; // runtime state/instrumentation, never an input
  return skip.some((d) => abs === d || abs.startsWith(d + path.sep)) ? null : rel; // run/plugin dir (e.g. --out inside the repo): instrumentation too
};

/** Project files (repo-relative, posix) that the processes of one learning batch opened for reading and that still exist. */
export function openedFiles({ root, coverageDir, exclude = [] }) {
  const out = new Set(); const rootAbs = path.resolve(root); const real = realOf(rootAbs); const skip = exclude.filter(Boolean).map((d) => path.resolve(rootAbs, d));
  let names = []; try { names = fs.readdirSync(coverageDir).filter((n) => n.startsWith('reads-') && n.endsWith('.json')); } catch { return []; }
  for (const n of names) {
    let list; try { list = JSON.parse(fs.readFileSync(path.join(coverageDir, n), 'utf8')); } catch { continue; }
    for (const abs of Array.isArray(list) ? list : []) {
      const rel = typeof abs === 'string' ? relOf(rootAbs, abs, skip) ?? relOf(real, abs, skip) : null;
      if (rel && fs.statSync(path.join(rootAbs, rel), { throwIfNoEntry: false })?.isFile()) out.add(rel);
    }
  }
  return [...out].sort();
}

// Source files (repo-relative, posix) that executed code in one NODE_V8_COVERAGE dir. node_modules / node: / outside root ignored.
export function executedFiles({ root, coverageDir, exclude = [] }) {
  const out = new Set();
  let names = [];
  try { names = fs.readdirSync(coverageDir).filter((n) => !n.startsWith('reads-') && n.endsWith('.json')); } catch { return []; }
  const rootAbs = path.resolve(root);
  const skip = exclude.filter(Boolean).map((d) => path.resolve(rootAbs, d));
  for (const n of names) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(coverageDir, n), 'utf8')); } catch { continue; }
    for (const sc of j?.result ?? []) {
      if (typeof sc.url !== 'string' || !sc.url.startsWith('file://')) continue;
      let abs; try { abs = fileURLToPath(sc.url); } catch { continue; }
      const rel = relOf(rootAbs, abs, skip); if (!rel) continue;
      const ran = (sc.functions ?? []).some((f) => (f.ranges ?? []).some((r) => r.count > 0));
      if (ran) out.add(rel);
    }
  }
  return [...out].sort();
}

/** runs: [{ testFile, coverageDir }] -> coverage map keyed by content hash. */
export function collectCoverage({ root, runs, previous = null, exclude = [], provenance = null }) {
  const tests = { ...(previous?.tests ?? {}) };
  for (const { testFile, coverageDir } of runs ?? []) {
    const testHash = hashFile(root, testFile);
    if (!testHash) continue;
    const sources = {};
    for (const s of executedFiles({ root, coverageDir, exclude })) { if (s === testFile) continue; const h = hashFile(root, s); if (h) sources[s] = h; }
    const reads = {};
    for (const s of openedFiles({ root, coverageDir, exclude })) { if (s === posix(testFile) || sources[s]) continue; const h = hashFile(root, s); if (h) reads[s] = h; }
    tests[posix(testFile)] = { testHash, sources, ...(Object.keys(reads).length ? { reads } : {}), ...(provenance ? { provenance: { ...provenance } } : {}) };
  }
  return { version: 1, instrument: { ...INSTRUMENT }, tests };
}

export function readCoverageMap(root) {
  try { const m = JSON.parse(fs.readFileSync(path.join(root, COVERAGE_MAP_REL), 'utf8')); return m?.version === 1 && m.tests ? m : null; } catch { return null; }
}

/**
 * Merge one learning run into the stored map. Only single-file, complete, passing batches whose coverage actually
 * observed the test file itself are recorded (a crash, a failure or missing instrumentation stores nothing).
 * batches: [{ files, covDir }], fileOk(file) -> bool. `isSafeDir(dir)` guards the store location (symlink/outside root).
 */
export function learnFromBatches({ root, batches, fileOk, isSafeDir = () => true, exclude = [], provenance = null }) {
  const runs = [];
  const skipped = [];
  for (const b of batches ?? []) {
    if (!b?.covDir || (b.files ?? []).length !== 1) { if (b?.files?.length) skipped.push(...b.files.map((f) => ({ file: f, reason: 'multi-file batch: attribution not exact' }))); continue; }
    const f = posix(b.files[0]);
    if (!fileOk(f)) { skipped.push({ file: f, reason: 'batch incomplete or failed' }); continue; }
    if (!executedFiles({ root, coverageDir: b.covDir, exclude }).includes(f)) { skipped.push({ file: f, reason: 'instrumentation did not observe the test file' }); continue; }
    runs.push({ testFile: f, coverageDir: b.covDir });
  }
  const prev = readCoverageMap(root);
  const map = collectCoverage({ root, runs, previous: sameInstrument(prev?.instrument) ? prev : null, exclude, provenance: provenance ? { ...provenance, learnedAt: provenance.learnedAt ?? new Date().toISOString() } : null });
  const file = path.join(root, COVERAGE_MAP_REL);
  if (!runs.length) return { recorded: 0, skipped, file: null };
  if (!isSafeDir(path.dirname(file))) return { recorded: 0, skipped, file: null, reason: 'unsafe store' };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(map)}\n`);
  fs.renameSync(tmp, file);
  return { recorded: runs.length, skipped, file: COVERAGE_MAP_REL };
}

/**
 * Extra seeds: tests whose recorded run executed or read a changed file. Stale entries are ignored: the test content changed,
 * or an executed source that is NOT in changedFiles now hashes differently (drift the map never saw).
 * Returns [{ test, source, reason }] sorted. Add-only: callers must union these into required, never subtract.
 */
export function coverageSeeds({ root, changedFiles, coverageMap, requireInstrument = false }) {
  if (coverageMap?.version !== 1 || !coverageMap.tests) return [];
  if (requireInstrument && !sameInstrument(coverageMap.instrument)) return []; // other tool / Node major: revalidate first
  const changed = new Set((changedFiles ?? []).map(posix));
  const seeds = [];
  for (const [test, ent] of Object.entries(coverageMap.tests)) {
    const hit = [...Object.keys(ent?.sources ?? {}), ...Object.keys(ent?.reads ?? {})].filter((s) => changed.has(s)).sort();
    if (!hit.length) continue;
    if (hashFile(root, test) !== ent.testHash) continue; // stale: test edited since the run
    const drift = Object.entries(ent.sources ?? {}).some(([s, h]) => !changed.has(s) && hashFile(root, s) !== h);
    if (drift) continue; // stale: an unchanged-per-git source differs from what was measured
    for (const s of hit) seeds.push({ test, source: s, reason: `runtime coverage: ${test} ${ent.sources?.[s] ? 'executed' : 'read'} ${s}` });
  }
  return seeds.sort((a, b) => (a.test + a.source < b.test + b.source ? -1 : 1));
}

/** After promotions: counts and order follow the files. Returns the promoted files once each. */
function recount(plan, promoted) {
  const uniq = [...new Set(promoted)];
  if (!uniq.length) return uniq;
  const c = { executed: 0, cached: 0, unaffected: 0, required: 0 };
  for (const v of Object.values(plan.files)) c[v.status] += 1;
  plan.counts = c;
  plan.order = [...(plan.order ?? []), ...uniq.filter((f) => !(plan.order ?? []).includes(f)).sort()];
  return uniq;
}

const FAILED_WITH = 20; // changed files remembered per test, and the widest change a failure is still pinned on
/**
 * What a failure says about relations: a test that passed before, fails while some files are changed, and has no link to any of
 * them depends on one of them in a way nothing else saw. Returns { test: [changed files] } for the history.
 */
export function hiddenFailures(plan, failed, history) {
  const changed = (plan?.changed ?? []).map(posix); const out = {};
  if (!changed.length || changed.length > FAILED_WITH || plan.forcedAll) return out;
  for (const f of failed) {
    const h = history?.files?.[f]; if (!plan.files?.[f] || changed.includes(f) || !h?.msRuns?.length || h.failed) continue; // new, edited or already failing: says nothing
    if (!(plan.files[f].links ?? []).some((l) => changed.includes(l.to))) out[f] = changed;
  }
  return out;
}
export const rememberFailedWith = (known, files, at) => Object.fromEntries(Object.entries({ ...known, ...Object.fromEntries(files.map((f) => [f, at])) }).sort((a, b) => (a[1] < b[1] ? 1 : a[1] > b[1] ? -1 : 0)).slice(0, FAILED_WITH));

export const readFailureHistory = (root) => { try { return JSON.parse(fs.readFileSync(path.join(root, '.ukit', 'storage', 'test-batches', 'history.json'), 'utf8')); } catch { return null; } };

/** Add-only like `applyCoverage`: a test that once failed with a file it has no link to runs again when that file changes. */
export function applyFailureHistory(plan, history) {
  const changed = new Set((plan.changed ?? []).map(posix)); const promoted = [];
  for (const [test, h] of Object.entries(history?.files ?? {})) {
    const e = plan.files?.[test]; const hit = Object.keys(h?.failedWith ?? {}).filter((f) => changed.has(f)).sort();
    if (!e || !hit.length) continue;
    const links = [...(e.links ?? []), ...hit.map((to) => ({ from: test, to, source: 'failure history', confidence: 'heuristic' }))];
    const reason = `failure history: ${test} failed before when ${hit.join(', ')} changed, though nothing links them`;
    if (e.status !== 'unaffected' && e.status !== 'cached') { plan.files[test] = { ...e, links, reasons: [...e.reasons, reason] }; continue; }
    plan.files[test] = { ...e, links, status: 'required', reasons: [`${reason} (was ${e.status})`, ...e.reasons] }; promoted.push(test);
  }
  plan.failureHistory = { promoted: recount(plan, promoted) };
  return plan;
}

/**
 * Add-only plan merge: a test whose recorded run executed or read a changed file is promoted to required (cached evidence is
 * keyed by the static closure, so it cannot vouch for a runtime-only edge). Records plan.coverage with the dynamic edges
 * the static graph did not have (missingEdges). Never demotes anything; a missing/stale map leaves the plan unchanged.
 */
export function applyCoverage(plan, { root, coverageMap }) {
  if (!coverageMap) { plan.coverage = { status: 'none' }; return plan; }
  if (!sameInstrument(coverageMap.instrument)) { plan.coverage = { status: 'stale-instrument', recorded: coverageMap.instrument ?? null, current: { ...INSTRUMENT } }; return plan; }
  const seeds = coverageSeeds({ root, changedFiles: plan.changed, coverageMap });
  const promoted = [];
  const missingEdges = [];
  for (const { test, source, reason } of seeds) {
    const e = plan.files?.[test];
    if (!e) continue;
    const staticLink = e.reasons.some((r) => r.includes(source) && !/^no import path/.test(r));
    if (!staticLink) missingEdges.push({ test, source });
    const links = [...(e.links ?? []), { from: test, to: source, source: 'runtime coverage', confidence: 'observed' }];
    if (e.status === 'unaffected' || e.status === 'cached') {
      plan.files[test] = { ...e, links, status: 'required', reasons: [`${reason} (was ${e.status})`, ...e.reasons] };
      promoted.push(test);
    } else if (!e.reasons.includes(reason)) plan.files[test] = { ...e, links, reasons: [...e.reasons, reason] }; // explain only
  }
  const uniq = recount(plan, promoted);
  plan.coverage = { status: 'applied', seeds: seeds.length, promoted: uniq, missingEdges };
  return plan;
}

// ---------------------------------------------------------------- hidden links (add-only)

const JS_FILE = /\.[cm]?[jt]sx?$|\.vue$|\.svelte$/;
const RUNS_SCRIPT = /process\.execPath|\bfork\s*\(|new\s+Worker\s*\(|['"`]node['"`]/;
const SPAWNS = new Set(['child_process', 'node:child_process', 'worker_threads', 'node:worker_threads']);

/**
 * Files whose real dependencies the import graph cannot show: a bundler alias or workspace package (a bare specifier
 * that is not an installed external package), a bundler glob import, and source code that starts another script.
 * Returns Map(file -> reason). `reverseReach` (everything that reaches a changed file) narrows spawns with a spelled target.
 */
export function hiddenLinkNodes({ root, index, reverseReach }) {
  const out = new Map();
  let declared = new Set();
  try { const j = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8').replace(/^\uFEFF/, '')); declared = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'].flatMap((k) => Object.keys(j[k] ?? {}))); } catch { /* no manifest: nothing is declared */ }
  const memo = new Map();
  const external = (spec) => { // installed (or at least declared) third-party package, resolved outside the repo sources
    const name = pkgName(spec);
    if (!memo.has(name)) {
      let real = null;
      try { real = fs.realpathSync(path.join(root, 'node_modules', name)); } catch { /* not installed */ }
      const rel = real ? posix(path.relative(fs.realpathSync(root), real)) : null;
      memo.set(name, real ? /^\.\.(?=$|[\\/])/.test(rel) || path.isAbsolute(rel) || rel.split('/').includes('node_modules') : declared.has(name));
    }
    return memo.get(name);
  };
  const spawners = new Set();
  for (const e of index.imports) {
    if (typeof e.to !== 'string' || !JS_FILE.test(e.from)) continue;
    if (SPAWNS.has(e.to)) spawners.add(e.from);
    if (e.to.startsWith('.') || out.has(e.from) || isBuiltin(e.to) || /[\s$<>{}]|^[a-z]+:\/\//.test(e.to) || !e.to) continue;
    if (!external(e.to)) out.set(e.from, `import "${e.to}" is an alias or workspace package, not an installed dependency`);
  }
  const byBase = new Map();
  for (const f of index.files) { const b = path.posix.basename(f.filePath); if (!byBase.has(b)) byBase.set(b, []); byBase.get(b).push(f.filePath); }
  for (const { filePath: f } of index.files) {
    if (out.has(f) || !JS_FILE.test(f)) continue;
    let text; try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
    if (loadsByGlob(text)) { out.set(f, 'loads modules through a bundler glob'); continue; }
    if (!spawners.has(f) || !RUNS_SCRIPT.test(text)) continue;
    const targets = [...text.matchAll(/([\w.-]+\.[cm]?[jt]s)\b/g)].flatMap((m) => byBase.get(m[1]) ?? []).filter((t) => t !== f && !/\.(test|spec)\.[cm]?[jt]sx?$/.test(t)); // a test named in a comment is not a target
    if (!targets.length) out.set(f, 'starts a script whose path is computed');
    else { const hit = targets.find((t) => reverseReach.has(t)); if (hit) out.set(f, `starts ${hit}, which reaches a changed file`); }
  }
  return out;
}

/**
 * Tests the tests map does not list under a source whose code can read files or run programs: Map(test -> reason).
 * Their import closure alone does not prove them unaffected; a file whose every read is a literal path is left
 * to the plan, which selects whatever names a changed file in its text. Other languages are treated as able to, since only
 * JavaScript imports are judged here.
 */
function fileReaders(tests, { graph }) {
  const out = new Map(); followImports(graph, tests.filter((t) => !graph.mapped.has(t)));
  for (const t of tests) {
    if (graph.mapped.has(t)) continue;
    const seen = forwardClosure(graph, t); if (!seen) out.set(t, 'nothing followed its imports');
    for (const f of seen ?? []) {
      if (/\.json$/.test(f)) continue;
      const r = graph.reader(f);
      if (r?.opaque || !JS_FILE.test(f)) { out.set(t, `${f} ${r ? `uses "${r.opaque}"` : 'is not JavaScript'}, so it can depend on files no import names`); break; }
    }
  }
  return out;
}

/**
 * Add-only plan merge: a test that reaches a hidden-link file cannot be proven unaffected, and cached evidence (keyed by
 * the static closure) cannot vouch for it. Never demotes. `graph` is uve.buildGraph() of the same index.
 */
export function applyHiddenLinks(plan, { root, index, graph }) {
  if (plan.forcedAll || !plan.changed?.length || !index?.ok) { plan.hiddenLinks = { status: 'skipped', promoted: [] }; return plan; }
  // file -> the start it depends on. Without an answer nobody knows what a hidden link reaches: every skipped test runs.
  const reverse = (starts) => { if (!starts.length) return new Map(); const r = follow(graph, [starts], { back: true }); return r && new Map(r.files[0].map((f, i) => [f, r.from[0][i]])); };
  const changed = reverse(plan.changed); const nodes = changed ? hiddenLinkNodes({ root, index, reverseReach: changed }) : new Map();
  const reached = changed && reverse([...nodes.keys()].sort());
  const promoted = [];
  for (const [f, e] of Object.entries(plan.files)) {
    if ((e.status !== 'unaffected' && e.status !== 'cached') || (reached && !reached.has(f))) continue;
    if (!reached) { plan.files[f] = { ...e, status: 'required', reasons: [`native-unavailable: nothing followed the hidden links (was ${e.status})`, ...e.reasons] }; promoted.push(f); continue; }
    const via = reached.get(f);
    plan.files[f] = { ...e, status: 'required', reasons: [`hidden link in ${via}: ${nodes.get(via)} (was ${e.status})`, ...e.reasons] };
    promoted.push(f);
  }
  for (const [f, why] of fileReaders(Object.keys(plan.files).filter((x) => plan.files[x].status === 'unaffected'), { graph })) {
    plan.files[f] = { ...plan.files[f], status: 'required', reasons: [`not provable: ${why} (was unaffected)`, ...plan.files[f].reasons] };
    promoted.push(f);
  }
  if (promoted.length) {
    plan.counts = { executed: 0, cached: 0, unaffected: 0, required: 0 };
    for (const v of Object.values(plan.files)) plan.counts[v.status] += 1;
    plan.order = [...(plan.order ?? []), ...promoted.sort().filter((f) => !(plan.order ?? []).includes(f))];
  }
  plan.hiddenLinks = { status: 'applied', nodes: nodes.size, promoted };
  return plan;
}

// ---------------------------------------------------------------- mandatory tests (add-only)

const globRe = (g) => new RegExp(`^${posix(String(g)).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\/|\*\*|\*|\?/g, (m) => ({ '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' })[m])}$`);

/** `"mandatory": ["tests/smoke/*.test.js"]` in .ukit/storage/test-batches.json: these run on every change, whatever the impact says. */
export function applyMandatory(plan, globs) {
  const res = (Array.isArray(globs) ? globs : []).filter((g) => typeof g === 'string' && g).map((g) => [g, globRe(g)]);
  const promoted = [];
  const matched = new Set();
  for (const [f, e] of Object.entries(plan.files)) {
    const hit = res.filter(([, re]) => re.test(f));
    for (const [g] of hit) matched.add(g);
    if (!hit.length || !['unaffected', 'cached'].includes(e.status)) continue;
    plan.files[f] = { ...e, status: 'required', reasons: [`mandatory by project policy ${hit[0][0]} (was ${e.status})`, ...e.reasons] };
    promoted.push(f);
  }
  if (promoted.length) {
    plan.counts = { executed: 0, cached: 0, unaffected: 0, required: 0 };
    for (const v of Object.values(plan.files)) plan.counts[v.status] += 1;
    plan.order = [...(plan.order ?? []), ...promoted.sort().filter((f) => !(plan.order ?? []).includes(f))];
  }
  plan.mandatory = { promoted, unmatched: res.map(([g]) => g).filter((g) => !matched.has(g)) };
  return plan;
}
