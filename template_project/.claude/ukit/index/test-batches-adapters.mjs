// Framework adapters for test-batches.mjs. node: builtins only.
//
// Adapter contract (implement this for any other framework — see
// .claude/skills/testing-quality/memory-safe-tests.md):
//   discover(ctx)                   → { ok, version, files: [relPosix], tests: [{ id, file }] | null, error }
//                                     tests === null means the framework cannot list case ids (file-level batching).
//                                     ctx.filesOnly: the test files alone, cheaply; the answer then carries listsCases (false: this
//                                     framework never lists cases) and filesHaveCases (a listed file always holds a case).
//                                     ctx.collectFiles: list the cases of these files only.
//   batchCommand(ctx, files, report) → { cmd, args, env }   one fresh process running exactly `files`
//   parseReport(ctx, files, report)  → { ok, results: [{ id, file, outcome }], fileErrors: [{ file, message }], error }
//   outcome ∈ passed | failed | error | skipped | xfailed | xpassed
//   leakCommand(ctx, file, samples)  → { cmd, args, env }   optional: in-process sampling for detect-leaks
// Ids returned by discover and parseReport for the same test MUST be equal strings.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { batchExtra, itemsOf, linesOf, missingHint, nodeBin, readText, rel, run, tail, toPosix, workersOf } from './lib/batch-kit.mjs';
import { junit } from './test-batches-junit.mjs';
import { playwright } from './test-batches-playwright.mjs';

// ------------------------------------------------------------------ pytest

// Written into the run directory and loaded with `-p ukit_batch_report`. Records one JSON line per test
// (final outcome after teardown) plus an RSS sample, and a session-end line listing live threads/children.
// ru_maxrss units: bytes on macOS, KiB on Linux; the resource module does not exist on Windows (→ null).
export const PYTEST_PLUGIN = String.raw`import gc, io, json, os, pathlib, sys, threading, time
import pytest
try:
    import resource
except ImportError:
    resource = None

_OUT = os.environ.get("UKIT_BATCH_REPORT")
_EVENTS = os.environ.get("UKIT_BATCH_EVENTS")
_FILES = bool(os.environ.get("UKIT_LEAK_SAMPLES"))  # open files are looked at by detect-leaks only
_COV = os.environ.get("UKIT_UVE_COV_DIR")  # learning run: which project files are opened for reading, names only
_reads = set()
if _COV:
    def _on_open(event, args):
        if event == "open" and isinstance(args[0], (str, bytes)):
            mode, flags = args[1], args[2] or 0
            if ("r" in mode or "+" in mode) if isinstance(mode, str) else (flags & 3) != 1:
                _reads.add(os.path.abspath(os.fsdecode(args[0])))
    sys.addaudithook(_on_open)
_state = {}
_ms = {}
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

def _say(**o):
    if not _EVENTS:
        return
    with open(_EVENTS, "a", encoding="utf-8") as f:
        f.write(json.dumps(dict(o, at=int(time.time() * 1000))) + "\n")

# What one interpreter shares between test files. Names only: a changed variable is reported without its value.
def _open_connections():
    out = {}
    try:
        import socket
        sqlite3 = sys.modules.get("sqlite3")
        for o in gc.get_objects():
            if _FILES and isinstance(o, io.FileIO):
                if not o.closed:
                    out[id(o)] = "open file"
            elif isinstance(o, socket.socket):
                if o.fileno() != -1:
                    out[id(o)] = "open socket"
            elif sqlite3 is not None and isinstance(o, sqlite3.Connection):
                try:
                    o.total_changes
                except sqlite3.ProgrammingError as e:
                    if "closed" in str(e):
                        continue
                out[id(o)] = "open sqlite3 connection"
    except Exception:
        pass
    return out

def _shared():
    return {
        "env": {k: v for k, v in os.environ.items() if k != "PYTEST_CURRENT_TEST"},
        "cwd": os.getcwd(), "path": list(sys.path), "modules": {k: id(v) for k, v in list(sys.modules.items())},
        "threads": {t.ident: ("timer " if isinstance(t, threading.Timer) else "thread ") + t.name for t in threading.enumerate() if t.is_alive()}, "open": _open_connections(),
    }

def _changes(a, b):
    out = ["environment variable " + k for k in sorted(set(a["env"]) | set(b["env"])) if a["env"].get(k) != b["env"].get(k)]
    if a["cwd"] != b["cwd"]:
        out.append("working directory")
    if a["path"] != b["path"]:
        out.append("sys.path")
    out += ["module " + k + " replaced or removed" for k in sorted(a["modules"]) if b["modules"].get(k) != a["modules"][k]]
    out += [n + " still running" for i, n in sorted(b["threads"].items()) if i not in a["threads"]]
    out += sorted(n for i, n in b["open"].items() if i not in a["open"])
    return out

def _merge(base, before, after):
    # A session fixture is meant to outlive its file: what it changes becomes the starting point.
    for part in ("env", "modules", "threads", "open"):
        for k in set(before[part]) | set(after[part]):
            if before[part].get(k) != after[part].get(k):
                if k in after[part]:
                    base[part][k] = after[part][k]
                else:
                    base[part].pop(k, None)
    for part in ("cwd", "path"):
        if before[part] != after[part]:
            base[part] = after[part]

_run = {"file": None, "base": None, "setup": 0.0, "test": 0.0, "imports": {}}

def _file_of(nodeid):
    return nodeid.split("::")[0]

def _file_end():
    f = _run["file"]
    if f is None:
        return
    _run["file"] = None
    changed = _changes(_run["base"], _shared()) if _run["base"] is not None else []
    _say(event="file-end", file=f, startMs=_run["imports"].get(f, 0), fixtureMs=round(_run["setup"], 2), testMs=round(_run["test"], 2), stateChanged=changed)

def pytest_sessionstart(session):
    _say(event="runner-ready")

@pytest.hookimpl(hookwrapper=True)
def pytest_make_collect_report(collector):
    t0 = time.perf_counter()
    yield
    f = _file_of(collector.nodeid)
    if f.endswith(".py"):
        _run["imports"][f] = round(_run["imports"].get(f, 0) + (time.perf_counter() - t0) * 1000, 2)

def pytest_collection_finish(session):
    if _EVENTS:
        _run["base"] = _shared()

@pytest.hookimpl(hookwrapper=True)
def pytest_fixture_setup(fixturedef, request):
    lasting = _run["base"] is not None and fixturedef.scope in ("session", "package")
    before = _shared() if lasting else None
    yield
    if lasting:
        _merge(_run["base"], before, _shared())

def pytest_runtest_logstart(nodeid, location):
    f = _file_of(nodeid)
    if f != _run["file"]:
        _file_end()
        _run.update(file=f, setup=0.0, test=0.0)
        _say(event="file-start", file=f)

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
    _ms[report.nodeid] = _ms.get(report.nodeid, 0) + getattr(report, "duration", 0) * 1000
    _run["test" if report.when == "call" else "setup"] += getattr(report, "duration", 0) * 1000
    if report.when == "teardown":
        peak, cur = _rss()
        _write({"id": report.nodeid, "outcome": _state.pop(report.nodeid, "passed"), "ms": round(_ms.pop(report.nodeid, 0), 2), "peakRss": peak, "rss": cur})

def _learned():
    reads = sorted(_reads)
    files = sorted({os.path.abspath(m.__file__) for m in list(sys.modules.values()) if isinstance(getattr(m, "__file__", None), str)})
    ran = [{"url": pathlib.Path(f).as_uri(), "functions": [{"ranges": [{"count": 1}]}]} for f in files]
    for name, body in (("cov", {"result": ran}), ("reads", reads)):
        with open(os.path.join(_COV, "%s-%d.json" % (name, os.getpid())), "w", encoding="utf-8") as f:
            json.dump(body, f)

def pytest_sessionfinish(session, exitstatus):
    _file_end()
    if _COV:
        _learned()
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

// Loaded with `-p ukit_collect` while collecting: writes what pytest itself collected instead of leaving it to be read off the
// console. With UKIT_COLLECT_FILES_ONLY each test module is replaced by an empty one, so its file is known without importing it.
export const PYTEST_COLLECT_PLUGIN = String.raw`import json, os
import pytest

_ONLY = os.environ.get("UKIT_COLLECT_FILES_ONLY") == "1"
_files = []

class _Unopened(pytest.File):
    def collect(self):
        return []

if _ONLY and int(pytest.__version__.split(".")[0]) >= 7:
    @pytest.hookimpl(tryfirst=True)
    def pytest_pycollect_makemodule(module_path, parent):
        if module_path.name == "__init__.py":
            return None
        node = _Unopened.from_parent(parent, path=module_path)
        _files.append(node.nodeid)
        return node

def _case(item):
    d = {"id": item.nodeid}
    at = getattr(item, "location", None)
    if at and at[1] is not None and str(at[0]).replace(os.sep, "/") == item.nodeid.split("::")[0]:
        d["line"] = at[1] + 1
    fx = [n for n in getattr(item, "fixturenames", []) if n != "request"]
    if fx:
        d["fixtures"] = fx
    base = getattr(item, "originalname", None)
    if base and base != item.name:
        d["instanceOf"] = item.nodeid[: -len(item.name)] + base
    return d

def pytest_collection_finish(session):
    dists = sorted({"%s==%s" % (d.project_name, d.version) for _, d in session.config.pluginmanager.list_plugin_distinfo()})
    out = {"version": pytest.__version__, "plugins": dists, "files": _files, "tests": [_case(i) for i in session.items]}
    with open(os.environ["UKIT_COLLECT_REPORT"], "w", encoding="utf-8") as f:
        json.dump(out, f)
`;

// PYTEST_ADDOPTS reaches listing and run alike, so a test it leaves out would be missing without a trace. Options that choose
// tests are taken from the command line (after `--`) and from the configuration only; a variable that carries one is not used.
const CHOOSES = /^(?:-[a-zA-Z]*[kmxco](?:$|[^a-z])|-[kmco].|--(?:deselect|ignore|ignore-glob|lf|last-failed|ff|sw|stepwise|collect-only|co|maxfail|exitfirst|noconftest|confcutdir|rootdir|override-ini|config-file|pyargs|setup-only|setup-plan|fixtures|markers|version|help)(?:$|=|-))/;
let said = false;
export function pytestOptions(root, env = process.env) {
  const words = (env.PYTEST_ADDOPTS ?? '').match(/(?:"[^"]*"|'[^']*'|[^\s"'])+/g) ?? []; const bad = words.map((w) => w.replace(/^["']|["']$/g, '')).find((w) => CHOOSES.test(w) || (!w.startsWith('-') && fs.existsSync(path.resolve(root, w.split('::')[0]))));
  if (!bad) return {};
  if (!said) { said = true; process.stderr.write('[test-batches] PYTEST_ADDOPTS is not used: it holds an option that chooses which tests run; pass that after -- instead\n'); }
  return { PYTEST_ADDOPTS: '' };
}

const pytest = {
  name: 'pytest',
  // Node ids select single cases, so an oversized file may be split into id chunks (opt-in --split-oversized).
  selectsIds: true,
  discover(ctx) {
    const py = pythonCmd(ctx);
    const dir = fs.mkdtempSync(path.join(ctx.tmpDir ?? os.tmpdir(), 'collect-')); const report = path.join(dir, 'collected.json');
    try {
      fs.writeFileSync(path.join(dir, 'ukit_collect.py'), PYTEST_COLLECT_PLUGIN);
      const res = run(py, ['-m', 'pytest', '--collect-only', '-q', '-p', 'no:cacheprovider', '-p', 'ukit_collect', ...ctx.extra, ...(ctx.collectFiles ?? [])], { cwd: ctx.root, env: { ...pytestOptions(ctx.root), UKIT_COLLECT_REPORT: report, UKIT_COLLECT_FILES_ONLY: ctx.filesOnly ? '1' : '', PYTHONPATH: [dir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter), PYTHONDONTWRITEBYTECODE: '1' } });
      if (res.error) return { ok: false, error: `pytest discovery could not start: ${res.error.message}` };
      let got = null; try { got = JSON.parse(fs.readFileSync(report, 'utf8')); } catch { /* collection stopped before the end */ }
      if ((res.code !== 0 && res.code !== 5) || !Array.isArray(got?.tests)) return { ok: false, version: got?.version ?? null, error: `pytest collection failed (exit ${res.code}) — collection errors must be fixed before a full run:\n${tail(res.stdout + res.stderr)}` };
      const tests = got.tests.map((t) => ({ ...t, file: t.id.split('::')[0] }));
      const files = [...new Set([...got.files, ...tests.map((t) => t.file)])];
      return ctx.filesOnly ? { ok: true, version: got.version, plugins: got.plugins, files, tests: null, listsCases: true, filesHaveCases: true } : { ok: true, version: got.version, files, tests };
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  batchCommand(ctx, files, report) {
    const args = ['-m', 'pytest', '-p', 'no:cacheprovider', '-p', 'ukit_batch_report', '-q', '-rN'];
    if (ctx.resourceWarnings) args.push('-W', 'error::ResourceWarning');
    args.push(...batchExtra(ctx.extra), ...files);
    const pp = [ctx.pluginDir, process.env.PYTHONPATH].filter(Boolean).join(path.delimiter);
    return { cmd: pythonCmd(ctx), args, env: { ...pytestOptions(ctx.root), UKIT_BATCH_REPORT: report, PYTHONPATH: pp, PYTHONDONTWRITEBYTECODE: '1' } };
  },
  parseReport(ctx, files, report) {
    if (!fs.existsSync(report)) return { ok: false, results: [], fileErrors: [], error: 'no result file written (process died before the first test finished?)' };
    const results = [];
    let session = null;
    for (const line of linesOf(report)) {
      if (!line.trim()) continue;
      let row; try { row = JSON.parse(line); } catch { continue; }
      if (row.session) { session = row; continue; }
      results.push({ id: row.id, file: row.id.split('::')[0], outcome: row.outcome, ...(Number.isFinite(row.ms) ? { ms: row.ms } : {}), rss: row.rss, peakRss: row.peakRss });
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
// Also the test macros of rstest, test-case, quickcheck, proptest and wasm-bindgen: a target not listed here is never run.
const RUST_TEST_ATTR = /#\[\s*(?:[\w:]+::)?(?:test|rstest|test_case|test_matrix|quickcheck|\w+_test)\b|\bproptest!\s*\{/;

// `name = "x"` under [package]; null for a virtual workspace manifest.
export function parseCargoPackageName(toml) {
  const m = /^\[package\][^[]*?^\s*name\s*=\s*"([^"]+)"/ms.exec(String(toml));
  return m ? m[1] : null;
}

// Result lines of libtest. A `Running <kind> <path> (...)` header (also `Doc-tests <crate>`) names the target the
// following `test <name> ... <status>` rows belong to; `test result: ok. N passed; M failed; ...` closes it.
export function parseCargoTestOutput(stdout, fileOf = (file) => file) { // the text, or its lines one by one
  const results = [];
  const summaries = [];
  const fileErrors = [];
  let file = null;
  const map = { ok: 'passed', FAILED: 'failed', ignored: 'skipped' };
  for (const raw of typeof stdout === 'string' ? stdout.split('\n') : stdout) {
    const line = raw.trim();
    const run = /^Running\s+(?:unittests\s+)?(\S+\.rs)\b(?:\s+\(([^)]*)\))?/.exec(line);
    if (run) { file = fileOf(toPosix(run[1]), toPosix(run[2] ?? '').split('/').pop().replace(/(?:-[0-9a-f]+)?(?:\.exe)?$/, '')); continue; }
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
    // Beside a library, `--lib` runs none of the tests of the binaries: each binary that holds some is a target of its own.
    if (kind === 'lib') for (const bin of binsWithTests(crate.dir)) targets.push({ file: rel(root, bin), crate: crate.name, kind: 'bin', name: crate.name });
  }
  return targets;
}

function binsWithTests(crateDir) {
  const src = path.join(crateDir, 'src'); const binDir = path.join(src, 'bin');
  const tested = (files) => files.some((f) => RUST_TEST_ATTR.test(readText(f) ?? ''));
  const mods = (file) => [...(readText(file) ?? '').matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+(\w+)\s*;/gm)].map((m) => m[1]);
  let entries = []; try { entries = fs.readdirSync(binDir, { withFileTypes: true }); } catch { /* no src/bin */ }
  const bins = entries.map((e) => (e.isDirectory() ? [path.join(binDir, e.name, 'main.rs'), rustFilesUnder(path.join(binDir, e.name))]
    : e.name.endsWith('.rs') ? [path.join(binDir, e.name), [path.join(binDir, e.name)]] : null)).filter((b) => b && fs.existsSync(b[0]));
  // src/main.rs: its own file and the modules it declares that the library does not.
  const main = path.join(src, 'main.rs');
  if (fs.existsSync(main)) {
    const shared = new Set(mods(path.join(src, 'lib.rs')));
    bins.push([main, [main, ...mods(main).filter((m) => !shared.has(m)).flatMap((m) => [path.join(src, `${m}.rs`), ...rustFilesUnder(path.join(src, m))])]]);
  }
  return bins.filter(([, files]) => tested(files)).map(([file]) => file);
}

const cargoTargets = (ctx, files) => {
  const wanted = new Set(files);
  return walkCrates(ctx.root).flatMap((c) => discoverCargoTargets(ctx.root, c)).filter((t) => wanted.has(t.file));
};

// What the manifest says of [lib], each [[bin]] and [[test]]: its name, its file and whether it is only built with certain features.
function cargoProduct(crate, sub, kind) {
  const parts = (readText(path.join(crate.dir, 'Cargo.toml')) ?? '').split(/^\s*(?=\[)/m).filter((p) => p.startsWith(kind === 'lib' ? '[lib]' : `[[${kind}]]`));
  const value = (part, key) => new RegExp(`^\\s*${key}\\s*=\\s*["']([^"']*)["']`, 'm').exec(part)?.[1];
  const own = parts.find((part) => {
    if (kind === 'lib') return true;
    const at = value(part, 'path'); const name = value(part, 'name');
    if (at) return path.posix.normalize(toPosix(at)) === sub;
    if (kind === 'test') return sub === `tests/${name}.rs` || sub === `tests/${name}/main.rs`;
    return sub === `src/bin/${name}.rs` || sub === `src/bin/${name}/main.rs` || (sub === 'src/main.rs' && name === crate.name);
  });
  const inBin = /^src\/bin\/([^/]+?)(?:\.rs|\/main\.rs)$/.exec(sub)?.[1];
  const needs = own ? /^\s*required-features\s*=\s*\[([^\]]*)\]/m.exec(own.replace(/#.*$/gm, ''))?.[1].match(/[^"'\s,]+/g)?.join(', ') : null;
  return { binary: (own && value(own, 'name')) || inBin || crate.name, gated: Boolean(own) && /^\s*required-features\s*=/m.test(own), needs: needs ?? null };
}

// The integration tests of this batch (name and package) that cargo may refuse: behind required-features, and the only one of that name here
// (with two, cargo's refusal does not say that the other one is off too). One the user's own cargo arguments ask for stays asked for.
function gatedTestNames(ctx, targets) {
  const crates = walkCrates(ctx.root);
  const gated = (t) => { const crate = crates.find((c) => c.name === t.crate); return cargoProduct(crate, toPosix(path.relative(crate.dir, path.resolve(ctx.root, t.file))), 'test').gated; };
  const tests = targets.filter((t) => t.kind === 'test');
  const asked = (name) => ctx.extra.some((a, i) => a === `--test=${name}` || (a === '--test' && ctx.extra[i + 1] === name));
  return tests.filter((t) => tests.every((o) => o === t || o.name !== t.name) && !asked(t.name) && gated(t)).map((t) => [t.name, t.crate]);
}

// Cargo names a target by its path inside the package. Map it back to the path from the project root, so two crates'
// `src/lib.rs` stay apart. A binary is named after its package; same-named integration tests run in package order.
function cargoFileOf(ctx, files) {
  const picked = new Set(cargoTargets(ctx, files).map((t) => t.crate));
  const all = walkCrates(ctx.root).filter((c) => picked.has(c.name)).sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((c) => discoverCargoTargets(ctx.root, c).map((t) => { const sub = toPosix(path.relative(c.dir, path.resolve(ctx.root, t.file))); return { ...t, sub, binary: t.kind === 'test' ? null : cargoProduct(c, sub, t.kind).binary }; }));
  const seen = new Map();
  return (header, binary) => {
    let same = all.filter((t) => t.sub === header);
    const named = same.filter((t) => t.binary?.replace(/-/g, '_') === binary.replace(/-/g, '_'));
    if (named.length) same = named;
    if (!same.length) return header;
    const at = seen.get(header) ?? 0;
    if (same.length > 1) seen.set(header, at + 1);
    return same[Math.min(at, same.length - 1)].file;
  };
}

// Cargo has no report file: this wrapper runs it, tees stdout into the report path and maps the libtest
// failure exit (101) onto 1 so test failures stay "complete" while build errors / signals do not.
const CARGO_WRAPPER = `const { spawnSync } = require('child_process');
const fs = require('fs'); const os = require('os'); const path = require('path'); const readline = require('readline');
const [report, ...argv] = process.argv.slice(1);
const dir = fs.mkdtempSync(path.join(process.env.UKIT_TEST_TMPDIR || os.tmpdir(), 'cargo-')); const files = ['out', 'err'].map((n) => path.join(dir, n));
// cargo refuses the whole command when a target named with --test needs features that are not enabled, although an ordinary
// \`cargo test\` only leaves it out. It alone knows which features are on, so it says which target goes and the rest runs.
const gated = JSON.parse(process.env.UKIT_CARGO_GATED || '[]'); delete process.env.UKIT_CARGO_GATED;
let r; const left = [];
for (;;) {
  const fds = files.map((f) => fs.openSync(f, 'w'));
  r = spawnSync('cargo', argv, { stdio: ['ignore', ...fds] });
  fds.forEach((fd) => fs.closeSync(fd));
  if (r.status !== 101 || fs.statSync(files[1]).size > 65536) break;
  const said = fs.readFileSync(files[1], 'utf8').replace(/\\x1b\\[[0-9;]*m/g, '');
  // A target header means cargo ran something: the line is then a test's own output, and the failure stands.
  if (/^\\s*(Running|Doc-tests)\\s/m.test(said)) break;
  // The refusal is about one package: a test of the same name in another one may well be enabled.
  const [, name, pkg] = /^error: target \\x60([^\\x60]+)\\x60 in package \\x60([^\\x60]+)\\x60 requires the features:/m.exec(said) ?? [];
  const at = gated.some(([n, p]) => n === name && p === pkg) ? argv.findIndex((a, i) => a === '--test' && argv[i + 1] === name) : -1;
  if (at < 0) break;
  argv.splice(at, 2); left.push([name, pkg]);
  // No target selected any more, by the batch or by the user's own arguments: cargo would run every one.
  const end = argv.indexOf('--');
  if (!argv.slice(0, end < 0 ? argv.length : end).some((a) => /^--(?:(?:test|bin|example|bench)(?:=|$)|(?:lib|bins|tests|benches|examples|all-targets|doc)$)/.test(a))) { files.forEach((f) => fs.writeFileSync(f, '')); r = { status: 0 }; break; }
}
const each = async (file, on) => { for await (const line of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) on(line); };
(async () => {
// Cargo prints each target header ("Running <path>", "Doc-tests <crate>") on stderr and libtest prints that
// target's "running N tests" block on stdout, in the same order: re-attach the k-th header to the k-th block so
// every result row keeps its target. Stderr error lines (compile/toolchain) are kept for the diagnosis. Both are read line by line.
const headers = []; const errors = []; let k = 0;
await each(files[1], (line) => { process.stderr.write(line + '\\n'); const l = line.trim(); if (/^(Running|Doc-tests)\\s/.test(l)) headers.push(l); else { const plain = l.replace(/\\x1b\\[[0-9;]*m/g, ''); if (/^error(\\[E\\d+\\])?:/.test(plain)) errors.push(plain); } });
const out = fs.openSync(report, 'w');
await each(files[0], (line) => { process.stdout.write(line + '\\n'); fs.writeSync(out, (/^running \\d+ tests?$/.test(line.trim()) && k < headers.length ? headers[k++] + '\\n' : '') + line + '\\n'); });
for (const [name, pkg] of left) fs.writeSync(out, 'ukit-left-out: ' + name + ' ' + pkg + '\\n');
if (errors.length) fs.writeSync(out, errors.join('\\n') + '\\n');
if (r.error) fs.writeSync(out, 'error: ' + r.error.message + '\\n');
fs.closeSync(out); fs.rmSync(dir, { recursive: true, force: true });
process.exitCode = r.error ? 127 : r.status === 101 ? 1 : (r.status ?? 2);
})();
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
    return { ok: true, version, files, tests: null, listsCases: false };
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
    return { cmd: process.execPath, args: ['-e', CARGO_WRAPPER, report, ...args], env: { UKIT_CARGO_GATED: JSON.stringify(gatedTestNames(ctx, targets)) } };
  },
  parseReport(ctx, files, report) {
    if (!fs.existsSync(report)) return { ok: false, results: [], fileErrors: [], error: 'no result file written (cargo died before finishing?)' };
    // V5-16 L287: an unavailable cargo/rustup toolchain is reported as such, never as a run with zero failures.
    let missing = null; let rustup = null;
    const dropped = new Set(); const refusals = new Set(); // "name package": targets the wrapper dropped, and cargo's own refusal
    const lines = function* lines() {
      for (const line of linesOf(report)) {
        missing ??= /error: spawn(?:Sync)? cargo (ENOENT|EACCES)/.exec(line);
        rustup ??= /error: (?:no override and no default toolchain|rustup could not choose a version of cargo|toolchain '[^']+' is not installed).*/.exec(line);
        const gone = /^ukit-left-out: (\S+) (\S+)$/.exec(line); if (gone) dropped.add(`${gone[1]} ${gone[2]}`);
        const no = /^error: target `([^`]+)` in package `([^`]+)` requires the features:/.exec(line); if (no) refusals.add(`${no[1]} ${no[2]}`);
        yield line;
      }
    };
    const parsed = parseCargoTestOutput(lines(), cargoFileOf(ctx, files));
    if (missing || rustup) {
      return { ok: false, results: [], fileErrors: [], error: missing ? `cargo toolchain unavailable (${missing[1]}): install Rust via rustup and make cargo reachable on PATH` : `cargo toolchain unavailable: ${rustup[0].replace(/^error:\s*/, '')}; run rustup default stable or install the pinned toolchain` };
    }
    if (!parsed.results.length && !parsed.summaries.length && parsed.fileErrors.length) {
      return { ok: false, results: [], fileErrors: parsed.fileErrors, error: `cargo test did not run any test: ${parsed.fileErrors[0].message}` };
    }
    // cargo can leave such a binary or integration test out without a word when its features are off.
    const ran = new Set(parsed.summaries.map((s) => s.file));
    const crates = walkCrates(ctx.root);
    const listed = new Map(); // file -> its package and target kind
    for (const t of cargoTargets(ctx, files).filter((x) => x.kind !== 'lib')) {
      const crate = crates.find((c) => c.name === t.crate);
      // Without a library the one listed target stands for every binary, so a gated one under src/bin is looked up here.
      const all = t.kind === 'test' || fs.existsSync(path.join(crate.dir, 'src', 'lib.rs')) ? [t.file] : [t.file, ...binsWithTests(crate.dir).map((f) => rel(ctx.root, f))];
      for (const file of all) listed.set(file, { crate, kind: t.kind, name: t.name });
    }
    // A missing summary says nothing when cargo was asked not to run or not to print the target headers.
    const end = ctx.extra?.indexOf('--') ?? -1;
    const blind = parsed.summaries.some((s) => !s.file) || (ctx.extra ?? []).slice(0, end < 0 ? undefined : end).some((a) => a === '-q' || a === '--quiet' || a === '--no-run');
    const notes = [...listed].filter(([file, { crate, kind, name }]) => {
      const sub = toPosix(path.relative(crate.dir, path.resolve(ctx.root, file)));
      const product = cargoProduct(crate, sub, kind);
      const id = `${kind === 'test' ? name : product.binary} ${crate.name}`;
      if (dropped.has(id)) return true;
      if (!product.gated) return false;
      // After a refusal nothing ran, and only the target cargo named is known to lack its features.
      if (refusals.size) return refusals.has(id);
      return !blind && !ran.has(file) && !ran.has(sub);
    });
    const told = notes.map(([file, { crate, kind }]) => { const { needs } = cargoProduct(crate, toPosix(path.relative(crate.dir, path.resolve(ctx.root, file))), kind); return `${file}: its tests did not run, the ${kind === 'bin' ? 'binary' : 'integration test'} needs features (required-features${needs ? `: ${needs}` : ''}) that were not enabled`; });
    return { ok: true, results: parsed.results, fileErrors: parsed.fileErrors, ...(told.length ? { notes: told } : {}), ...(dropped.size ? { refused: true } : {}) };
  },
};

// ------------------------------------------------------------------ go (go test)

const GO_SKIP_DIRS = new Set(['vendor', 'testdata', 'node_modules']);
// What `go test` runs: TestX, FuzzX (its stored inputs) and examples; the rune after the prefix must not be a lower-case letter.
const GO_CASE = /^func\s+((?:Test(?=[\p{L}\p{N}_]*\s*\(\s*\w*\s*\*\s*(?:\w+\.)?T\s*\))|Fuzz(?=[\p{L}\p{N}_]*\s*\(\s*\w*\s*\*\s*(?:\w+\.)?F\s*\))|Example(?=[\p{L}\p{N}_]*\s*\(\s*\)))(?!\p{Ll})[\p{L}\p{N}_]*)\s*\(/gmu;
const GO_OUTPUT = /^\s*\/\/\s*(?:unordered\s+)?output:/im; // an example without it is compiled, not run

export function goCases(source) {
  const names = [...String(source).matchAll(GO_CASE)].map((m) => m[1]);
  return GO_OUTPUT.test(source) ? names : names.filter((n) => !n.startsWith('Example'));
}

function goModules(root) {
  const out = [];
  const walk = (dir, depth) => {
    let entries; try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    if (entries.some((e) => e.isFile() && e.name === 'go.mod')) out.push(dir);
    if (depth < 6) for (const e of entries) if (e.isDirectory() && !GO_SKIP_DIRS.has(e.name) && !/^[._]/.test(e.name)) walk(path.join(dir, e.name), depth + 1);
  };
  walk(root, 0);
  return out;
}

/** Packages with tests, asked from the go command so that build tags and file names count: { packages: [{ dir, path, files: { file: names } }], error }. */
function goPackages(ctx) {
  const packages = []; const root = fs.realpathSync(ctx.root);
  for (const dir of goModules(root)) {
    const r = run('go', ['list', '-e', '-json=Dir,ImportPath,TestGoFiles,XTestGoFiles', './...'], { cwd: dir, timeoutMs: 120 * 1000 });
    let listed;
    try {
      if (r.code !== 0) throw new Error(tail(r.stderr || r.stdout));
      listed = r.stdout.split(/^(?=\{)/m).filter((s) => s.startsWith('{')).map((s) => JSON.parse(s)); // one object after another
      const lost = listed.find((q) => !q.Dir); if (lost) throw new Error(`${lost.ImportPath} is a name the go command keeps for itself; give the module another name`);
    } catch (e) { return { packages, error: `go list failed in ${rel(root, dir) || '.'}: ${e.message}` }; }
    for (const p of listed) {
      const files = {};
      for (const f of [...(p.TestGoFiles ?? []), ...(p.XTestGoFiles ?? [])]) { const abs = path.join(p.Dir, f); const names = goCases(readText(abs) ?? ''); if (names.length) files[rel(root, abs)] = names; }
      if (Object.keys(files).length) packages.push({ dir, path: p.ImportPath, files });
    }
  }
  return { packages, error: null };
}

// Runs the planned `go test` commands one after the other; every one appends its events to the report.
const GO_WRAPPER = `const { spawnSync } = require('child_process');
const fs = require('fs');
const [report, plan] = process.argv.slice(1);
const { runs, packages, listError } = JSON.parse(plan);
const out = fs.openSync(report, 'a');
if (listError) { fs.writeSync(out, JSON.stringify({ listError }) + '\\n'); process.exit(1); }
fs.writeSync(out, JSON.stringify({ packages }) + '\\n');
let code = 0;
for (const { cwd, args } of runs) {
  const r = spawnSync('go', args, { cwd, stdio: ['ignore', out, 'inherit'], windowsHide: true });
  if (r.error) { fs.writeSync(out, '\\n' + JSON.stringify({ spawnError: r.error.code || r.error.message }) + '\\n'); process.exit(127); }
  if (r.status !== 0) code = Math.max(code, r.status ?? 2);
}
process.exit(code);
`;

/** Events of `go test -json`; the first line of the report names the packages and their files. A package that fails without a failed test is an error of its files. */
export function parseGoEvents(text, wanted) { // the text, or its lines one by one
  const packages = {}; const cases = new Map(); const output = new Map(); const ended = new Map(); let spawnError = null; let listError = null;
  const END = { pass: 'passed', fail: 'failed', skip: 'skipped' };
  for (const line of typeof text === 'string' ? text.split('\n') : text) {
    if (!line.startsWith('{')) continue;
    let e; try { e = JSON.parse(line); } catch { continue; }
    if (e.packages) Object.assign(packages, e.packages);
    else if (e.spawnError) spawnError = e.spawnError;
    else if (e.listError) listError = e.listError;
    else if (e.Action === 'output' || e.Action === 'build-output') { if (!e.Test) { const k = e.Package ?? String(e.ImportPath).split(' ')[0].replace(/\.test$/, ''); output.set(k, `${output.get(k) ?? ''}${e.Output}`.slice(-4000)); } }
    else if (e.Package && !e.Test) { if (END[e.Action]) ended.set(e.Package, e.Action); }
    else if (e.Package && (e.Action === 'run' || END[e.Action])) cases.set(`${e.Package}\0${e.Test}`, { pkg: e.Package, name: e.Test, outcome: END[e.Action] ?? null });
  }
  const keep = new Set(wanted); const results = []; const fileErrors = []; const failed = new Set();
  for (const c of cases.values()) {
    const outcome = c.outcome ?? 'failed'; // begun and never ended: the program died in it
    if (outcome === 'failed') failed.add(c.pkg);
    const files = packages[c.pkg] ?? {}; const top = c.name.split('/')[0];
    // A package and its _test package may use one name for two tests: the event does not say which, so both files get it.
    const owners = Object.keys(files).filter((f) => files[f].includes(top));
    for (const f of owners.length ? owners : Object.keys(files).filter((x) => keep.has(x)).slice(0, 1)) if (keep.has(f)) results.push({ id: `${f}::${c.name}`, file: f, outcome });
  }
  for (const [pkg, files] of Object.entries(packages)) {
    const end = ended.get(pkg);
    if (end === 'pass' || end === 'skip' || (end === 'fail' && failed.has(pkg))) continue;
    const why = (output.get(pkg) ?? '').trim() || 'no result for this package';
    for (const f of Object.keys(files)) if (keep.has(f)) fileErrors.push({ file: f, message: `${pkg}: ${why}` });
  }
  // A file no listed package has (deleted, or build tags changed since the plan) was not run: never a pass.
  const listed = new Set(Object.values(packages).flatMap((files) => Object.keys(files)));
  for (const f of keep) if (!listed.has(f)) fileErrors.push({ file: f, message: 'in no package `go list` names now: not run' });
  return { results, fileErrors, spawnError, listError };
}

const go = {
  name: 'go',
  discover(ctx) {
    const ver = run('go', ['env', 'GOVERSION'], { cwd: ctx.root, timeoutMs: 60 * 1000 });
    const version = (`${ver.stdout}`.match(/go(\d+(?:\.\d+)*)/) ?? [])[1] ?? null;
    if (!version) return { ok: false, version, error: `go toolchain unavailable: install Go and make go reachable on PATH\n${tail(ver.stdout + ver.stderr)}` };
    const { packages, error } = goPackages(ctx);
    if (error) return { ok: false, version, error };
    // Subtests exist only while a test runs: file-level inventory (tests: null).
    return { ok: true, version, files: packages.flatMap((p) => Object.keys(p.files)).sort(), tests: null, listsCases: false };
  },
  batchCommand(ctx, files, report) {
    const wanted = new Set(files); const whole = new Map(); const runs = []; const packages = {};
    const flags = ['test', '-json', '-count=1', '-timeout=0', `-p=${workersOf(ctx)}`]; // never a result stored by go, no second time limit
    const { packages: found, error: listError } = goPackages(ctx);
    for (const p of listError ? [] : found) {
      const mine = Object.keys(p.files).filter((f) => wanted.has(f)); if (!mine.length) continue;
      packages[p.path] = p.files;
      if (mine.length === Object.keys(p.files).length) whole.set(p.dir, [...(whole.get(p.dir) ?? []), p.path]);
      else runs.push({ cwd: p.dir, args: [...flags, `-run=^(${[...new Set(mine.flatMap((f) => p.files[f]))].join('|')})$`, ...ctx.extra, p.path] });
    }
    for (const [cwd, paths] of whole) runs.unshift({ cwd, args: [...flags, ...ctx.extra, ...paths] });
    return { cmd: process.execPath, args: ['-e', GO_WRAPPER, report, JSON.stringify({ runs, packages, listError })], env: {} };
  },
  parseReport(ctx, files, report) {
    if (!fs.existsSync(report)) return { ok: false, results: [], fileErrors: [], error: 'no result file written (go died before finishing?)' };
    const { results, fileErrors, spawnError, listError } = parseGoEvents(linesOf(report), files);
    if (listError) return { ok: false, results: [], fileErrors: [], error: listError };
    if (spawnError) return { ok: false, results: [], fileErrors: [], error: `go toolchain unavailable (${spawnError}): install Go and make go reachable on PATH` };
    return { ok: true, results, fileErrors };
  },
};

// ------------------------------------------------------------------ vitest / jest (shared JSON report shape)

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
      results.push({ id, file, outcome: map[a.status] ?? 'error', ...(Number.isFinite(a.duration) ? { ms: a.duration } : {}), ...(failedAttempts > 0 ? { flaky: { attempts: failedAttempts + 1, initial: 'failed' } } : {}) });
    }
    // vitest leaves the message empty when a hook of a `describe` block threw: its cases only show as skipped.
    if (suite.status === 'failed' && !asserts.some((a) => a.status === 'failed')) {
      fileErrors.push({ file, message: tail(suite.message || 'the file failed outside its test cases (a hook or a collection error)', 600) });
    }
  }
  for (const f of files) if (!seenFiles.has(f)) fileErrors.push({ file: f, message: 'file missing from the framework report' });
  return { results, fileErrors, fileMs };
}

// Progress and time split of a vitest run, one JSON line per event. The JSON report arrives only at the end and has one duration
// per file; this says which file is running now and how long loading and fixtures took. Handles the reporter calls of vitest 1 to 4.
export const VITEST_EVENTS = String.raw`import fs from 'node:fs';
const out = process.env.UKIT_BATCH_EVENTS;
const say = (o) => { if (out) try { fs.appendFileSync(out, JSON.stringify({ ...o, at: Date.now() }) + '\n'); } catch { /* progress is never a verdict */ } };
const cases = (t) => (t.tasks ? t.tasks.reduce((n, x) => n + cases(x), 0) : t.result?.duration ?? 0);
const round = (n) => Math.round(Math.max(0, n) * 100) / 100;
export default class {
  open = new Map(); state = new Map();
  onInit() { say({ event: 'runner-ready' }); }
  start(file) { if (this.state.has(file)) return; this.state.set(file, 'run'); say({ event: 'file-start', file }); }
  end(file, more) { this.start(file); if (this.state.get(file) === 'end') return; this.state.set(file, 'end'); say({ event: 'file-end', file, ...more }); }
  onCollected(files) { for (const f of files ?? []) { this.open.set(f.id, f); this.start(f.filepath); } }
  onTaskUpdate(packs) { for (const p of packs ?? []) { const f = this.open.get(p[0]); if (f && ['pass', 'fail', 'skip'].includes(p[1]?.state)) this.end(f.filepath); } }
  onFinished(files) { for (const f of files ?? []) { this.end(f.filepath); const all = cases(f); say({ event: 'file-timing', file: f.filepath, startMs: round((f.prepareDuration ?? 0) + (f.environmentLoad ?? 0) + (f.collectDuration ?? 0)), fixtureMs: round((f.setupDuration ?? 0) + (f.result?.duration ?? 0) - all), testMs: round(all) }); } }
  onTestModuleStart(m) { this.start(m.moduleId); }
  onTestModuleEnd(m) {
    this.end(m.moduleId); const d = m.diagnostic?.(); if (!d) return; let all = 0; for (const c of m.children?.allTests?.() ?? []) all += c.diagnostic?.()?.duration ?? 0;
    say({ event: 'file-timing', file: m.moduleId, startMs: round((d.prepareDuration ?? 0) + (d.environmentSetupDuration ?? 0) + (d.collectDuration ?? 0)), fixtureMs: round((d.setupDuration ?? 0) + (d.duration ?? 0) - all), testMs: round(all) });
  }
}
`;

/** Major version of the runner that will start: vitest 4 dropped `--minWorkers` and `--poolOptions` and refuses to start with them. */
const vitestMajor = (root) => {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) { // a workspace may keep it in a folder above
    try { return Number.parseInt(JSON.parse(fs.readFileSync(path.join(dir, 'node_modules', 'vitest', 'package.json'), 'utf8')).version, 10) || 0; } catch { /* look above */ }
    if (path.dirname(dir) === dir) return 0;
  }
};

const vitest = {
  name: 'vitest',
  discover(ctx) {
    const bin = nodeBin(ctx, 'vitest', 'vitest.mjs');
    let { version, files } = ctx.universe ?? {}; // the caller already asked for the version and the file list in this run
    if (!files) {
      const ver = run(bin.cmd, [...bin.pre, '--version'], { cwd: ctx.root });
      version = (`${ver.stdout}`.match(/(\d+\.\d+\.\d+)/) ?? [])[1] ?? null;
      const filesOut = path.join(ctx.tmpDir, 'vitest-files.json');
      const fr = run(bin.cmd, [...bin.pre, 'list', '--filesOnly', `--json=${filesOut}`, ...ctx.extra], { cwd: ctx.root });
      let fileList = null;
      try { fileList = JSON.parse(fs.readFileSync(filesOut, 'utf8')); } catch { /* handled below */ }
      if (!Array.isArray(fileList)) return { ok: false, version, error: `vitest list --filesOnly failed (exit ${fr.code})${missingHint(ctx, 'vitest')}:\n${tail(fr.stdout + fr.stderr)}` };
      files = [...new Set(fileList.map((r) => rel(ctx.root, r.file)))].sort();
    }
    if (ctx.filesOnly) return { ok: true, version, files, tests: null, listsCases: true }; // UVE plan: the file universe is enough
    // Case ids: `vitest list` collects (imports) files; skipped/todo cases are not listed — they are reported, not lost.
    const listOut = path.join(ctx.tmpDir, 'vitest-list.json'); fs.rmSync(listOut, { force: true });
    run(bin.cmd, [...bin.pre, 'list', ...(ctx.collectFiles ?? []), `--json=${listOut}`, '--disableConsoleIntercept', ...ctx.extra], { cwd: ctx.root });
    let list = null;
    try { list = JSON.parse(fs.readFileSync(listOut, 'utf8')); } catch { list = null; }
    const tests = Array.isArray(list) ? list.map((r) => { const file = rel(ctx.root, r.file); return { id: `${file} > ${r.name}`, file }; }) : null;
    return { ok: true, version, files, tests };
  },
  batchCommand(ctx, files, report) {
    const bin = nodeBin(ctx, 'vitest', 'vitest.mjs'); const v4 = vitestMajor(ctx.root) >= 4;
    const workers = workersOf(ctx) > 1 && !(ctx.reuse && v4) ? [`--maxWorkers=${workersOf(ctx)}`, ...(v4 ? [] : ['--minWorkers=1'])] : ['--no-file-parallelism'];
    return { cmd: bin.cmd, args: [...bin.pre, 'run', ...files, '--disableConsoleIntercept', '--reporter=json', ...(ctx.reporterFile ? [`--reporter=${ctx.reporterFile}`] : []), `--outputFile=${report}`, ...workers, '--passWithNoTests', ...(ctx.reuse ? (v4 ? ['--pool=forks', '--no-isolate'] : this.reuseArgs) : []), ...batchExtra(ctx.extra)], env: {} };
  },
  // Persistent worker: ONE forked worker runs every file of the batch with module/global state shared (no isolate).
  // Only used for batches the planner marked `reuse`; the runner verifies hygiene and falls back to a fresh process.
  reuseArgs: ['--pool=forks', '--poolOptions.forks.singleFork', '--poolOptions.forks.isolate=false'],
  parseReport(ctx, files, report) {
    if (!fs.existsSync(report)) return { ok: false, results: [], fileErrors: [], error: 'no JSON report written' };
    try { return { ok: true, ...parseJestLikeReport(ctx.root, files, { testResults: itemsOf(report, 'testResults') }) }; } catch (e) { return { ok: false, results: [], fileErrors: [], error: `unreadable JSON report: ${e.message}` }; }
  },
  leakCommand(ctx, file, samples) {
    const cmd = this.batchCommand(ctx, [file], path.join(ctx.tmpDir, 'leak-report.json'));
    return { ...cmd, env: { NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ''} --require ${JSON.stringify(ctx.samplerFile)}`.trim(), UKIT_LEAK_SAMPLES: samples } };
  },
};

// Jest runs tests in its own process when it runs them in order, so a test that reads process.argv (an argument parser's
// own tests, for example) would see the flags of this adapter. Jest gets them as a parameter; the tests see what a bare
// `jest` shows them. The two entries of `-e` leave execArgv too: Jest starts its workers with that list.
const JEST_START = [
  'const [bin, ...args] = process.argv.slice(1);',
  "let jest; try { jest = require(require('path').dirname(require('path').dirname(bin))); } catch { /* its own program decides */ }",
  "if (typeof jest?.run !== 'function') { process.argv.splice(1, Infinity, bin, ...args); require(bin); } else {",
  "process.execArgv.splice(process.execArgv.indexOf('-e'), 2); process.argv.splice(1, Infinity, bin);",
  "process.env.NODE_ENV ??= 'test'; jest.run(args); }",
].join(' ');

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
    return { ok: true, version, files: [...new Set(list.map((f) => rel(ctx.root, f)))].sort(), tests: null, listsCases: false };
  },
  batchCommand(ctx, files, report) {
    const bin = nodeBin(ctx, 'jest', path.join('bin', 'jest.js'));
    const pre = path.basename(bin.pre[0]) === 'jest.js' ? ['-e', JEST_START, ...bin.pre] : bin.pre;
    return { cmd: bin.cmd, args: [...pre, ...(workersOf(ctx) > 1 ? [`--maxWorkers=${workersOf(ctx)}`] : ['--runInBand']), '--json', `--outputFile=${report}`, '--passWithNoTests', ...batchExtra(ctx.extra), '--runTestsByPath', ...files], env: {} };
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
  // What still keeps the process busy when it is told to end. Its own channels to the parent (pipes, message ports) are no finding.
  const KIND = { TCPSocketWrap: 'socket', TCPServerWrap: 'server', PipeServerWrap: 'server', UDPWrap: 'socket', ProcessWrap: 'child process', Timeout: 'timer', FSEventWrap: 'file watcher', StatWatcher: 'file watcher', Worker: 'worker thread' };
  let last = false;
  const end = () => { if (last) return; last = true; const open = {}; for (const r of process.getActiveResourcesInfo?.() ?? []) if (KIND[r]) open[KIND[r]] = (open[KIND[r]] ?? 0) + 1; try { fs.appendFileSync(out, JSON.stringify({ pid: process.pid, open, argv: process.argv.slice(1, 3) }) + '\n'); } catch {} };
  process.on('exit', () => { tick(); end(); });
  process.once('SIGTERM', () => { end(); process.kill(process.pid, 'SIGTERM'); });
}
`;

export { batchExtra, nodeBin };
export const ADAPTERS = Object.freeze({ pytest, vitest, jest, cargo, go, junit, playwright });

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
    instrumentation: { coverage: 'v8/istanbul (opt-in via ctx.extra)', learning: 'files run and files opened (opt-in learning run)', dependencyGraph: false },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: 'jsonl-events', structuredResult: 'json-report' },
  }),
  jest: manifest({
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'module-registry-per-file', reuseSafe: false, reason: 'globals and native handles survive module registry resets' },
    instrumentation: { coverage: 'babel/v8 (opt-in via ctx.extra)', learning: 'files run and files opened (opt-in learning run)', dependencyGraph: 'jest --findRelatedTests (not wired)' },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'json-report' },
  }),
  pytest: manifest({
    discovery: { granularity: 'case', cost: 'imports-files' },
    execution: { granularity: 'case', selectsIds: true },
    isolation: { default: 'process-per-batch', fileIsolation: 'none', reuseSafe: false, reason: 'one interpreter shares sys.modules, fixtures and threads across files' },
    instrumentation: { coverage: 'coverage.py (opt-in via ctx.extra)', learning: 'modules loaded and files opened, main process (opt-in learning run)', dependencyGraph: false },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: 'jsonl-events', structuredResult: 'jsonl-plugin' },
  }),
  cargo: manifest({
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'process-per-test-binary', reuseSafe: false, reason: 'libtest runs cases as threads of one binary; nextest-style process-per-test is not used' },
    instrumentation: { coverage: 'llvm-cov (not wired)', learning: false, dependencyGraph: 'cargo metadata (not wired)' },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'stdout-scrape' },
  }),
  go: manifest({
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'none', reuseSafe: false, reason: 'go test builds one program per package; its cases share that process' },
    instrumentation: { coverage: 'go test -cover (opt-in via ctx.extra)', learning: false, dependencyGraph: 'go list -deps (not wired)' },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'test2json' },
  }),
  junit: manifest({
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'none', reuseSafe: false, reason: 'the build tool decides how many test classes share one Java process' },
    instrumentation: { coverage: 'jacoco (the setup of the project)', learning: false, dependencyGraph: false },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'junit-xml' },
  }),
  playwright: manifest({
    discovery: { granularity: 'case', cost: 'imports-files' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-batch', fileIsolation: 'none', reuseSafe: false, reason: 'one worker runs several files; servers and stored logins of the configuration are shared' },
    instrumentation: { coverage: false, learning: false, dependencyGraph: false },
    control: { cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: false, structuredResult: 'json-report' },
  }),
  // Detectable but without a runner adapter: manifest only, so a future adapter starts from conservative facts.
  'node:test': manifest({
    implemented: false,
    discovery: { granularity: 'file', cost: 'static' },
    execution: { granularity: 'file', selectsIds: false },
    isolation: { default: 'process-per-file', fileIsolation: 'process-per-file', reuseSafe: false, reason: 'node --test already spawns one process per file' },
    instrumentation: { coverage: 'NODE_V8_COVERAGE', learning: false, dependencyGraph: false },
    control: { ...NO_CONTROL, structuredResult: 'tap/spec reporter' },
  }),
});

// Unknown adapter names return null (callers treat that as "no capabilities": fresh process, file granularity).
export function adapterManifest(name) {
  return Object.hasOwn(ADAPTER_MANIFESTS, name) ? ADAPTER_MANIFESTS[name] : null;
}
