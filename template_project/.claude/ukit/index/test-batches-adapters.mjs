// Framework adapters for test-batches.mjs. node: builtins only.
//
// Adapter contract (implement this for any other framework — see
// .claude/skills/testing-quality/memory-safe-tests.md):
//   discover(ctx)                   → { ok, version, files: [relPosix], tests: [{ id, file }] | null, error }
//                                     tests === null means the framework cannot list case ids (file-level batching).
//   batchCommand(ctx, files, report) → { cmd, args, env }   one fresh process running exactly `files`
//   parseReport(ctx, files, report)  → { ok, results: [{ id, file, outcome }], fileErrors: [{ file, message }], error }
//   outcome ∈ passed | failed | error | skipped | xfailed | xpassed
//   leakCommand(ctx, file, samples)  → { cmd, args, env }   optional: in-process sampling for detect-leaks
// Ids returned by discover and parseReport for the same test MUST be equal strings.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const toPosix = (p) => String(p).split(path.sep).join('/').replace(/\\/g, '/');
const rel = (root, p) => toPosix(path.isAbsolute(p) ? path.relative(root, p) : p);
const readText = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return null; } };
const workersOf = (ctx) => (Number.isInteger(ctx.workers) && ctx.workers > 1 ? ctx.workers : 1);
// `-- <files> [flags]`: the leading paths choose what discovery lists. A batch already names its own files, and test runners add
// up every path they get, so repeating them would run the whole selection again in each batch. A path that selects INSIDE a file
// (`a.py::case`, `a.test.ts:12`) stays, and so does everything from the first flag on: it may be that flag's value.
export function batchExtra(extra = []) {
  const first = extra.findIndex((a) => a.startsWith('-'));
  const paths = first < 0 ? extra : extra.slice(0, first);
  return [...paths.filter((p) => p.includes('::') || /:\d+$/.test(p)), ...(first < 0 ? [] : extra.slice(first))];
}
const tail = (s, n = 1500) => String(s ?? '').slice(-n);

function run(cmd, args, { cwd, env, timeoutMs = 10 * 60 * 1000 } = {}) {
  const res = spawnSync(cmd, args, { cwd, env: { ...process.env, ...(env ?? {}) }, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 256 * 1024 * 1024, windowsHide: true });
  return { code: res.status, signal: res.signal, stdout: res.stdout ?? '', stderr: res.stderr ?? '', error: res.error };
}

// ------------------------------------------------------------------ pytest

// Written into the run directory and loaded with `-p ukit_batch_report`. Records one JSON line per test
// (final outcome after teardown) plus an RSS sample, and a session-end line listing live threads/children.
// ru_maxrss units: bytes on macOS, KiB on Linux; the resource module does not exist on Windows (→ null).
export const PYTEST_PLUGIN = String.raw`import json, os, sys, threading
try:
    import resource
except ImportError:
    resource = None

_OUT = os.environ.get("UKIT_BATCH_REPORT")
_state = {}
_RANK = {"passed": 0, "skipped": 1, "xfailed": 1, "xpassed": 2, "failed": 3, "error": 4}

def _rss():
    peak = cur = None
    if resource is not None:
        r = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        peak = r if sys.platform == "darwin" else r * 1024
    try:
        with open("/proc/self/statm") as f:
            cur = int(f.read().split()[1]) * os.sysconf("SC_PAGE_SIZE")
    except Exception:
        pass
    return peak, cur

def _write(obj):
    if not _OUT:
        return
    with open(_OUT, "a", encoding="utf-8") as f:
        f.write(json.dumps(obj) + "\n")

def _outcome(rep):
    xf = hasattr(rep, "wasxfail")
    if rep.when == "call":
        if rep.passed:
            return "xpassed" if xf else "passed"
        if rep.skipped:
            return "xfailed" if xf else "skipped"
        return "failed"
    if rep.failed:
        return "error"
    if rep.skipped:
        return "xfailed" if xf else "skipped"
    return None

def pytest_runtest_logreport(report):
    o = _outcome(report)
    if o is not None:
        prev = _state.get(report.nodeid)
        if prev is None or _RANK[o] > _RANK[prev]:
            _state[report.nodeid] = o
    if report.when == "teardown":
        peak, cur = _rss()
        _write({"id": report.nodeid, "outcome": _state.pop(report.nodeid, "passed"), "peakRss": peak, "rss": cur})

def pytest_sessionfinish(session, exitstatus):
    names = [t.name for t in threading.enumerate() if t is not threading.main_thread() and t.is_alive()]
    kids = []
    try:
        import multiprocessing
        kids = [p.pid for p in multiprocessing.active_children()]
    except Exception:
        pass
    peak, cur = _rss()
    _write({"session": True, "exitstatus": int(exitstatus), "liveThreads": names, "liveChildren": kids, "peakRss": peak, "rss": cur})
`;

export function pythonCmd(ctx) {
  if (ctx.python) return ctx.python;
  for (const c of [path.join(ctx.root, '.venv', 'bin', 'python'), path.join(ctx.root, 'venv', 'bin', 'python'), path.join(ctx.root, '.venv', 'Scripts', 'python.exe')]) {
    if (fs.existsSync(c)) return c;
  }
  return process.platform === 'win32' ? 'python' : 'python3';
}

// `--collect-only -q` prints one node id per line, then a blank line and a summary.
export function parsePytestCollect(stdout) {
  const ids = [];
  for (const raw of String(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) break;
    if (line.includes('::')) ids.push(line);
  }
  return ids;
}

const pytest = {
  name: 'pytest',
  // Node ids select single cases, so an oversized file may be split into id chunks (opt-in --split-oversized).
  selectsIds: true,
  discover(ctx) {
    const py = pythonCmd(ctx);
    const ver = run(py, ['-m', 'pytest', '--version'], { cwd: ctx.root });
    const version = (`${ver.stdout}${ver.stderr}`.match(/pytest\s+([\d.]+)/) ?? [])[1] ?? null;
    const res = run(py, ['-m', 'pytest', '--collect-only', '-q', '-p', 'no:cacheprovider', ...ctx.extra], { cwd: ctx.root });
    if (res.error) return { ok: false, error: `pytest discovery could not start: ${res.error.message}` };
    if (res.code === 5) return { ok: true, version, files: [], tests: [] };
    if (res.code !== 0) return { ok: false, version, error: `pytest collection failed (exit ${res.code}) — collection errors must be fixed before a full run:\n${tail(res.stdout + res.stderr)}` };
    const tests = parsePytestCollect(res.stdout).map((id) => ({ id, file: id.split('::')[0] }));
    return { ok: true, version, files: [...new Set(tests.map((t) => t.file))], tests };
  },
  batchCommand(ctx, files, report) {
    const args = ['-m', 'pytest', '-p', 'no:cacheprovider', '-p', 'ukit_batch_report', '-q', '-rN'];
    if (ctx.resourceWarnings) args.push('-W', 'error::ResourceWarning');
    args.push(...batchExtra(ctx.extra), ...files);
    const pp = [ctx.pluginDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
    return { cmd: pythonCmd(ctx), args, env: { UKIT_BATCH_REPORT: report, PYTHONPATH: pp, PYTHONDONTWRITEBYTECODE: '1' } };
  },
  parseReport(ctx, files, report) {
    const text = readText(report);
    if (text == null) return { ok: false, results: [], fileErrors: [], error: 'no result file written (process died before the first test finished?)' };
    const results = [];
    let session = null;
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      if (row.session) { session = row; continue; }
      results.push({ id: row.id, file: row.id.split('::')[0], outcome: row.outcome, rss: row.rss, peakRss: row.peakRss });
    }
    return { ok: true, results, fileErrors: [], session };
  },
  leakCommand(ctx, file, samples) {
    // Same file twice in ONE process: pass 2 growth after pass-1 warm-up is the in-process retention signal.
    const cmd = this.batchCommand(ctx, [file, file], samples);
    cmd.args.splice(cmd.args.indexOf('-q'), 0, '--keep-duplicates');
    return cmd;
  },
};

// ------------------------------------------------------------------ cargo (Rust)

const CARGO_SKIP_DIRS = new Set(['target', '.git', 'node_modules', '.cache', '.ukit', '.claude']);
const RUST_TEST_ATTR = /#\[\s*(?:[\w:]+::)?test\b/;

// `name = "x"` under [package]; null for a virtual workspace manifest.
export function parseCargoPackageName(toml) {
  const m = /^\[package\][^[]*?^\s*name\s*=\s*"([^"]+)"/ms.exec(String(toml));
  return m ? m[1] : null;
}

// Result lines of libtest. A `Running <kind> <path> (...)` header (also `Doc-tests <crate>`) names the target the
// following `test <name> ... <status>` rows belong to; `test result: ok. N passed; M failed; ...` closes it.
export function parseCargoTestOutput(stdout) {
  const results = [];
  const summaries = [];
  const fileErrors = [];
  let file = null;
  const map = { ok: 'passed', FAILED: 'failed', ignored: 'skipped' };
  for (const raw of String(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    const run = /^Running\s+(?:unittests\s+)?(\S+\.rs)\b/.exec(line);
    if (run) { file = toPosix(run[1]); continue; }
    const doc = /^Doc-tests\s+(\S+)/.exec(line);
    if (doc) { file = `doctest:${doc[1]}`; continue; }
    // Doc-test names carry spaces (`src/lib.rs - add (line 3)`): match up to the ` ... <status>` separator.
    const t = /^test\s+(.+?)\s+\.\.\.\s+(ok|FAILED|ignored)\b/.exec(line);
    if (t && file) { results.push({ id: `${file}::${t[1]}`, file, outcome: map[t[2]] }); continue; }
    const r = /^test result:\s+(ok|FAILED)\.\s+(\d+)\s+passed;\s+(\d+)\s+failed;\s+(\d+)\s+ignored/.exec(line);
    if (r) { summaries.push({ file, ok: r[1] === 'ok', passed: Number(r[2]), failed: Number(r[3]), ignored: Number(r[4]) }); continue; }
    const ce = /^error(?:\[E\d+\])?:\s+(.*)/.exec(line);
    if (ce && /could not compile|test failed/.test(ce[1])) fileErrors.push({ file: file ?? '', message: ce[1] });
  }
  // A summary reporting failures with no matching `FAILED` row (output truncated, panic in harness) must not read as green.
  for (const sm of summaries) {
    const seen = results.filter((x) => x.file === sm.file && x.outcome === 'failed').length;
    for (let i = seen; i < sm.failed; i += 1) results.push({ id: `${sm.file}::<unnamed failure ${i + 1}>`, file: sm.file, outcome: 'failed' });
  }
  return { results, summaries, fileErrors };
}

function walkCrates(root) {
  const crates = [];
  const walk = (dir, depth) => {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.isFile() && e.name === 'Cargo.toml')) {
      const name = parseCargoPackageName(readText(path.join(dir, 'Cargo.toml')) ?? '');
      if (name) crates.push({ dir, name });
    }
    if (depth >= 6) return;
    for (const e of entries) if (e.isDirectory() && !CARGO_SKIP_DIRS.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), depth + 1);
  };
  walk(root, 0);
  return crates;
}

function rustFilesUnder(dir) {
  const out = [];
  const walk = (d) => {
    let entries; try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (!CARGO_SKIP_DIRS.has(e.name)) walk(full); } else if (e.name.endsWith('.rs')) out.push(full);
    }
  };
  walk(dir);
  return out;
}

// Test targets of one crate: tests/<name>.rs or tests/<name>/main.rs holding a #[test]; plus the unit-test entry
// (src/lib.rs, else src/main.rs) when any src file holds a #[test].
export function discoverCargoTargets(root, crate) {
  const targets = [];
  const testsDir = path.join(crate.dir, 'tests');
  let entries = []; try { entries = fs.readdirSync(testsDir, { withFileTypes: true }); } catch { /* no tests/ */ }
  for (const e of entries) {
    const file = e.isFile() && e.name.endsWith('.rs') ? path.join(testsDir, e.name) : e.isDirectory() ? path.join(testsDir, e.name, 'main.rs') : null;
    if (!file || !RUST_TEST_ATTR.test(readText(file) ?? '')) continue;
    targets.push({ file: rel(root, file), crate: crate.name, kind: 'test', name: e.isFile() ? e.name.slice(0, -3) : e.name });
  }
  if (rustFilesUnder(path.join(crate.dir, 'src')).some((f) => RUST_TEST_ATTR.test(readText(f) ?? ''))) {
    const lib = path.join(crate.dir, 'src', 'lib.rs');
    const kind = fs.existsSync(lib) ? 'lib' : 'bin';
    targets.push({ file: rel(root, kind === 'lib' ? lib : path.join(crate.dir, 'src', 'main.rs')), crate: crate.name, kind, name: crate.name });
  }
  return targets;
}

const cargoTargets = (ctx, files) => {
  const wanted = new Set(files);
  return walkCrates(ctx.root).flatMap((c) => discoverCargoTargets(ctx.root, c)).filter((t) => wanted.has(t.file));
};

// Cargo has no report file: this wrapper runs it, tees stdout into the report path and maps the libtest
// failure exit (101) onto 1 so test failures stay "complete" while build errors / signals do not.
const CARGO_WRAPPER = `const { spawnSync } = require('child_process');
const fs = require('fs');
const [report, ...argv] = process.argv.slice(1);
const r = spawnSync('cargo', argv, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
const err = r.stderr || '';
process.stderr.write(err);
// Cargo prints each target header ("Running <path>", "Doc-tests <crate>") on stderr and libtest prints that
// target's "running N tests" block on stdout, in the same order: re-attach the k-th header to the k-th block so
// every result row keeps its target. Stderr error lines (compile/toolchain) are kept for the diagnosis.
const headers = err.split(/\\r?\\n/).map((l) => l.trim()).filter((l) => /^(Running|Doc-tests)\\s/.test(l));
const errors = err.split(/\\r?\\n/).map((l) => l.trim()).filter((l) => /^error(\\[E\\d+\\])?:/.test(l));
let k = 0;
const merged = (r.stdout || '').split('\\n').map((l) => (/^running \\d+ tests?$/.test(l.trim()) && k < headers.length ? headers[k++] + '\\n' + l : l)).join('\\n');
fs.writeFileSync(report, merged + (errors.length ? '\\n' + errors.join('\\n') + '\\n' : '') + (r.error ? '\\nerror: ' + r.error.message + '\\n' : ''));
process.stdout.write(r.stdout || '');
process.exit(r.error ? 127 : r.status === 101 ? 1 : (r.status ?? 2));
`;

const cargo = {
  name: 'cargo',
  discover(ctx) {
    // A version probe is cheap: bound it so a stuck rustup shim (toolchain lock/download) cannot stall discovery.
    const ver = run('cargo', ['--version'], { cwd: ctx.root, timeoutMs: 30 * 1000 });
    const version = (`${ver.stdout}`.match(/cargo\s+([\d.]+)/) ?? [])[1] ?? null;
    const crates = walkCrates(ctx.root);
    if (!crates.length) return { ok: false, version, error: 'no Cargo package found (Cargo.toml with a [package] name)' };
    const files = [...new Set(crates.flatMap((c) => discoverCargoTargets(ctx.root, c).map((t) => t.file)))].sort();
    // Case ids are not listable without compiling: file-level batching (tests: null).
    return { ok: true, version, files, tests: null };
  },
  batchCommand(ctx, files, report) {
    const targets = cargoTargets(ctx, files);
    const args = ['test', '--no-fail-fast'];
    for (const c of [...new Set(targets.map((t) => t.crate))]) args.push('-p', c);
    for (const t of targets) {
      if (t.kind === 'test') args.push('--test', t.name);
      else if (t.kind === 'lib' && !args.includes('--lib')) args.push('--lib');
      else if (t.kind === 'bin' && !args.includes('--bins')) args.push('--bins');
    }
    args.push(...ctx.extra);
    return { cmd: process.execPath, args: ['-e', CARGO_WRAPPER, report, ...args], env: {} };
  },
  parseReport(ctx, files, report) {
    const text = readText(report);
    if (text == null) return { ok: false, results: [], fileErrors: [], error: 'no result file written (cargo died before finishing?)' };
    // V5-16 L287: an unavailable cargo/rustup toolchain is reported as such, never as a run with zero failures.
    const missing = /error: spawn(?:Sync)? cargo (ENOENT|EACCES)/.exec(text);
    const rustup = /error: (?:no override and no default toolchain|rustup could not choose a version of cargo|toolchain '[^']+' is not installed)[^\n]*/.exec(text);
    if (missing || rustup) {
      return { ok: false, results: [], fileErrors: [], error: missing ? `cargo toolchain unavailable (${missing[1]}): install Rust via rustup and make cargo reachable on PATH` : `cargo toolchain unavailable: ${rustup[0].replace(/^error:\s*/, '')}; run rustup default stable or install the pinned toolchain` };
    }
    const parsed = parseCargoTestOutput(text);
    if (!parsed.results.length && !parsed.summaries.length && parsed.fileErrors.length) {
      return { ok: false, results: [], fileErrors: parsed.fileErrors, error: `cargo test did not run any test: ${parsed.fileErrors[0].message}` };
    }
    return { ok: true, results: parsed.results, fileErrors: parsed.fileErrors };
  },
};

// ------------------------------------------------------------------ vitest / jest (shared JSON report shape)

// Explains the common "framework not installed locally" failure instead of a bare npx error.
function missingHint(ctx, name) {
  return fs.existsSync(path.join(ctx.root, 'node_modules', name)) ? '' : ` — ${name} is not installed locally (no node_modules/${name}); install project dependencies first`;
}

// win32: Node >= 18.20.2/20.12.2 refuses to spawn a .cmd/.bat without a shell (EINVAL, CVE-2024-27980), so `npx.cmd`
// can never start there. Run npm's own npx-cli.js (shipped next to node.exe on Windows) with this node instead.
export function nodeBin(ctx, name, entry, { platform = process.platform, execPath = process.execPath, exists = fs.existsSync } = {}) {
  const local = path.join(ctx.root, 'node_modules', name, entry);
  if (exists(local)) return { cmd: execPath, pre: [local] };
  if (platform === 'win32') {
    const npxCli = path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npx-cli.js');
    if (exists(npxCli)) return { cmd: execPath, pre: [npxCli, '--no-install', name] };
  }
  return { cmd: platform === 'win32' ? 'npx.cmd' : 'npx', pre: ['--no-install', name] };
}

// Jest-compatible JSON (vitest --reporter=json mirrors it): testResults[].name = file, assertionResults[].
export function parseJestLikeReport(root, files, json) {
  const results = [];
  const fileErrors = [];
  const map = { passed: 'passed', failed: 'failed', pending: 'skipped', skipped: 'skipped', todo: 'skipped', disabled: 'skipped' };
  const seenFiles = new Set();
  // Per-file wall time from the report (planning hint only: it balances batches, never decides a verdict).
  const fileMs = {};
  for (const suite of json?.testResults ?? []) {
    const file = rel(root, suite.name);
    seenFiles.add(file);
    const ms = Number(suite.endTime) - Number(suite.startTime);
    if (Number.isFinite(ms) && ms >= 0) fileMs[file] = Math.round(ms);
    const asserts = suite.assertionResults ?? [];
    for (const a of asserts) {
      const id = `${file} > ${[...(a.ancestorTitles ?? []), a.title].join(' > ')}`;
      // A passed test that needed a retry: vitest keeps the earlier failures in failureMessages; jest-circus clears them
      // and reports invocations > 1 (plus retryReasons with logErrorsBeforeRetry). The failed attempt(s) are kept apart
      // from the final outcome, never merged into a clean pass (requirements 351-353).
      const failedAttempts = a.status === 'passed'
        ? Math.max(Array.isArray(a.failureMessages) ? a.failureMessages.length : 0, Number.isInteger(a.invocations) ? a.invocations - 1 : 0, Array.isArray(a.retryReasons) ? a.retryReasons.length : 0)
        : 0;
      results.push({ id, file, outcome: map[a.status] ?? 'error', ...(failedAttempts > 0 ? { flaky: { attempts: failedAttempts + 1, initial: 'failed' } } : {}) });
    }
    if (suite.status === 'failed' && suite.message && !asserts.some((a) => a.status === 'failed')) {
      fileErrors.push({ file, message: tail(suite.message, 600) });
    }
  }
  for (const f of files) if (!seenFiles.has(f)) fileErrors.push({ file: f, message: 'file missing from the framework report' });
  return { results, fileErrors, fileMs };
}

const vitest = {
  name: 'vitest',
  // Case ids of exactly `files` (all of them when null). Listing imports every listed file, so a selection of 5 files in
  // a suite of 5000 must not pay for 5000: the framework's own path filter keeps collection proportional to the request.
  listCases(ctx, files = null) {
    const bin = nodeBin(ctx, 'vitest', 'vitest.mjs');
    const listOut = path.join(ctx.tmpDir, 'vitest-list.json');
    const chunks = files ? [] : [[]];
    let size = Infinity;
    for (const f of files ?? []) { if (size > 20_000) { chunks.push([]); size = 0; } chunks.at(-1).push(f); size += f.length + 3; } // stays under the Windows argv limit
    const keep = files && new Set(files);
    const out = [];
    for (const chunk of chunks) {
      fs.rmSync(listOut, { force: true });
      run(bin.cmd, [...bin.pre, 'list', `--json=${listOut}`, ...chunk, ...ctx.extra], { cwd: ctx.root });
      let list = null;
      try { list = JSON.parse(fs.readFileSync(listOut, 'utf8')); } catch { return null; }
      if (!Array.isArray(list)) return null;
      const mine = keep && new Set(chunk);
      for (const r of list) { const file = rel(ctx.root, r.file); if (!mine || mine.has(file)) out.push({ id: `${file} > ${r.name}`, file }); }
    }
    return out;
  },
  discover(ctx) {
    if (ctx.known) { // the caller already asked the framework for its file universe in this run
      const files = ctx.onlyFiles ? ctx.known.files.filter((f) => ctx.onlyFiles.includes(f)) : ctx.known.files;
      return { ok: true, version: ctx.known.version, files, tests: ctx.caseIndex ? ctx.caseIndex.collect(files, (need) => this.listCases(ctx, need.length === ctx.known.files.length ? null : need)) : this.listCases(ctx, ctx.onlyFiles ? files : null) };
    }
    const bin = nodeBin(ctx, 'vitest', 'vitest.mjs');
    const ver = run(bin.cmd, [...bin.pre, '--version'], { cwd: ctx.root });
    const version = (`${ver.stdout}`.match(/(\d+\.\d+\.\d+)/) ?? [])[1] ?? null;
    const filesOut = path.join(ctx.tmpDir, 'vitest-files.json');
    const fr = run(bin.cmd, [...bin.pre, 'list', '--filesOnly', `--json=${filesOut}`, ...ctx.extra], { cwd: ctx.root });
    let fileList = null;
    try { fileList = JSON.parse(fs.readFileSync(filesOut, 'utf8')); } catch { /* handled below */ }
    if (!Array.isArray(fileList)) return { ok: false, version, error: `vitest list --filesOnly failed (exit ${fr.code})${missingHint(ctx, 'vitest')}:\n${tail(fr.stdout + fr.stderr)}` };
    const files = [...new Set(fileList.map((r) => rel(ctx.root, r.file)))].sort();
    if (ctx.filesOnly) return { ok: true, version, files, tests: null }; // UVE plan: the file universe is enough
    // Case ids: `vitest list` collects (imports) files; skipped/todo cases are not listed — they are reported, not lost.
    return { ok: true, version, files, tests: this.listCases(ctx) };
  },
  batchCommand(ctx, files, report) {
    const bin = nodeBin(ctx, 'vitest', 'vitest.mjs');
    return { cmd: bin.cmd, args: [...bin.pre, 'run', ...files, '--reporter=json', `--outputFile=${report}`, ...(workersOf(ctx) > 1 ? [`--maxWorkers=${workersOf(ctx)}`, '--minWorkers=1'] : ['--no-file-parallelism']), '--passWithNoTests', ...(ctx.reuse ? this.reuseArgs : []), ...batchExtra(ctx.extra)], env: {} };
  },
  // Persistent worker: ONE forked worker runs every file of the batch with module/global state shared (no isolate).
  // Only used for batches the planner marked `reuse`; the runner verifies hygiene and falls back to a fresh process.
  reuseArgs: ['--pool=forks', '--poolOptions.forks.singleFork', '--poolOptions.forks.isolate=false'],
  parseReport(ctx, files, report) {
    const text = readText(report);
    if (text == null) return { ok: false, results: [], fileErrors: [], error: 'no JSON report written' };
    let json; try { json = JSON.parse(text); } catch (e) { return { ok: false, results: [], fileErrors: [], error: `unreadable JSON report: ${e.message}` }; }
    return { ok: true, ...parseJestLikeReport(ctx.root, files, json) };
  },
  leakCommand(ctx, file, samples) {
    const cmd = this.batchCommand(ctx, [file], path.join(ctx.tmpDir, 'leak-report.json'));
    return { ...cmd, env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(ctx.samplerFile)}`.trim(), UKIT_LEAK_SAMPLES: samples } };
  },
};

const jest = {
  name: 'jest',
  discover(ctx) {
    const bin = nodeBin(ctx, 'jest', path.join('bin', 'jest.js'));
    const ver = run(bin.cmd, [...bin.pre, '--version'], { cwd: ctx.root });
    const version = (`${ver.stdout}`.match(/(\d+\.\d+\.\d+)/) ?? [])[1] ?? null;
    const res = run(bin.cmd, [...bin.pre, '--listTests', '--json', ...ctx.extra], { cwd: ctx.root });
    let list = null;
    try { list = JSON.parse(res.stdout.trim().split('\n').filter((l) => l.startsWith('[')).pop() ?? ''); } catch { list = null; }
    if (!Array.isArray(list)) return { ok: false, version, error: `jest --listTests failed (exit ${res.code})${missingHint(ctx, 'jest')}:\n${tail(res.stdout + res.stderr)}` };
    // Jest cannot list case ids without running files → file-level inventory (tests: null).
    return { ok: true, version, files: [...new Set(list.map((f) => rel(ctx.root, f)))].sort(), tests: null };
  },
  batchCommand(ctx, files, report) {
    const bin = nodeBin(ctx, 'jest', path.join('bin', 'jest.js'));
    return { cmd: bin.cmd, args: [...bin.pre, ...(workersOf(ctx) > 1 ? [`--maxWorkers=${workersOf(ctx)}`] : ['--runInBand']), '--json', `--outputFile=${report}`, '--passWithNoTests', ...batchExtra(ctx.extra), '--runTestsByPath', ...files], env: {} };
  },
  parseReport: vitest.parseReport,
  leakCommand(ctx, file, samples) {
    const cmd = this.batchCommand(ctx, [file], path.join(ctx.tmpDir, 'leak-report.json'));
    return { ...cmd, env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(ctx.samplerFile)}`.trim(), UKIT_LEAK_SAMPLES: samples } };
  },
};

// In-process sampler for JS detect-leaks: every node process in the tree appends {pid,t,rss,heap} every 250 ms.
export const NODE_SAMPLER = String.raw`const fs = require('fs');
const out = process.env.UKIT_LEAK_SAMPLES;
if (out) {
  const t0 = Date.now();
  const tick = () => { try { const m = process.memoryUsage(); fs.appendFileSync(out, JSON.stringify({ pid: process.pid, t: Date.now() - t0, rss: m.rss, heap: m.heapUsed }) + '\n'); } catch {} };
  tick();
  setInterval(tick, 250).unref();
  process.on('exit', tick);
}
`;

export const ADAPTERS = Object.freeze({ pytest, vitest, jest, cargo });

// ------------------------------------------------------------------ capability manifests (UVE worker protocol v1)
//
// Declarative per-adapter facts the planner/worker protocol may rely on. Unknown or false = the conservative
// answer: `reuseSafe` false means "run in a fresh process" (a process may only be reused for several actions
// when the adapter explicitly proves test state cannot leak between them). Frozen; read via adapterManifest().
const manifest = (m) => Object.freeze({ protocol: 1, implemented: true, ...m, discovery: Object.freeze(m.discovery), execution: Object.freeze(m.execution), isolation: Object.freeze(m.isolation), instrumentation: Object.freeze(m.instrumentation), control: Object.freeze(m.control) });
const NO_CONTROL = { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: false };

export const ADAPTER_MANIFESTS = Object.freeze({
  vitest: manifest({
    discovery: { granularity: 'case', cost: 'imports-files' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'worker-per-file', reuseSafe: false, reason: 'module/global state may leak when pools or isolate are relaxed' },
    instrumentation: { coverage: 'v8/istanbul (opt-in via ctx.extra)', dependencyGraph: false },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'json-report' },
  }),
  jest: manifest({
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'module-registry-per-file', reuseSafe: false, reason: 'globals and native handles survive module registry resets' },
    instrumentation: { coverage: 'babel/v8 (opt-in via ctx.extra)', dependencyGraph: 'jest --findRelatedTests (not wired)' },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'json-report' },
  }),
  pytest: manifest({
    discovery: { granularity: 'case', cost: 'imports-files' },
    execution: { granularity: 'case', selectsIds: true },
    isolation: { default: 'process-per-batch', fileIsolation: 'none', reuseSafe: false, reason: 'one interpreter shares sys.modules, fixtures and threads across files' },
    instrumentation: { coverage: 'coverage.py (opt-in via ctx.extra)', dependencyGraph: false },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'jsonl-plugin' },
  }),
  cargo: manifest({
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'process-per-test-binary', reuseSafe: false, reason: 'libtest runs cases as threads of one binary; nextest-style process-per-test is not used' },
    instrumentation: { coverage: 'llvm-cov (not wired)', dependencyGraph: 'cargo metadata (not wired)' },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'stdout-scrape' },
  }),
  // Detectable but without a runner adapter: manifest only, so a future adapter starts from conservative facts.
  'node:test': manifest({
    implemented: false,
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-file', fileIsolation: 'process-per-file', reuseSafe: false, reason: 'node --test already spawns one process per file' },
    instrumentation: { coverage: 'NODE_V8_COVERAGE', dependencyGraph: false },
    control: { ...NO_CONTROL, structuredResult: 'tap/spec reporter' },
  }),
  go: manifest({
    implemented: false,
    discovery: { granularity: 'case', cost: 'compiles' },
    execution: { granularity: 'case', selectsIds: true },
    isolation: { default: 'process-per-package', fileIsolation: 'process-per-package', reuseSafe: false, reason: 'go test builds one binary per package; cases share its process' },
    instrumentation: { coverage: 'go test -cover', dependencyGraph: 'go list -deps' },
    control: { ...NO_CONTROL, structuredResult: 'test2json' },
  }),
});

// Unknown adapter names return null (callers treat that as "no capabilities": fresh process, file granularity).
export function adapterManifest(name) {
  return Object.hasOwn(ADAPTER_MANIFESTS, name) ? ADAPTER_MANIFESTS[name] : null;
}
