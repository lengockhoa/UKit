// What a running batch reports about itself: which file is running, where its time goes, and what it leaves behind.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project, t } from './l1-kit.js';
import { ERROR_TAXONOMY, classifyFailure, overdueFile, parseTimeLoad, planBatches, problemsOf, updateHistory } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { rank } from '../../../template_project/.claude/ukit/index/uve-rank.mjs';

const open = [];
const make = async (files, opts) => { const p = await project(files, opts); open.push(p); return p; };
const lines = (file) => fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const py = (body) => `import os, socket, sqlite3, sys, threading, time\nimport pytest\n${body}`;
const block = 'const until = Date.now() + 700; while (Date.now() < until);\n';
afterAll(() => { for (const p of open) p.cleanup?.(); });

describe('start-up, loading, fixtures and cases are timed apart', () => {
  let js; let run;
  beforeAll(async () => {
    js = await make({
      'tests/load.test.js': `import { it } from 'vitest';\n${block}it('quick', () => {});\n`,
      'tests/fixture.test.js': `import { beforeAll, it } from 'vitest';\nbeforeAll(() => { ${block} });\nit('quick', () => {});\n`,
      'tests/body.test.js': `import { it } from 'vitest';\nit('slow', () => { ${block} });\n`,
    }, { index: false });
    run = (await js.json(['run'])).body;
  }, 120_000);
  const of = (name) => Object.assign({}, ...run.batchDetail.map((b) => b.fileSplit))[`tests/${name}.test.js`];
  it('UVE:265 process start-up is a figure of its own and is in no file of the batch', () => {
    expect(run.verdict).toBe('PASS');
    for (const b of run.batchDetail) {
      expect(b.startupMs).toBeGreaterThan(0);
      expect(b.startupMs).toBeLessThan(b.durationMs);
    }
    expect(of('load').startMs).toBeGreaterThanOrEqual(690);
    expect(of('load').testMs).toBeLessThan(400);
    expect(of('body').testMs).toBeGreaterThanOrEqual(690);
  });
  it('UVE:266 fixture time is apart from the time of the cases', () => {
    expect(of('fixture').fixtureMs).toBeGreaterThanOrEqual(690);
    expect(of('fixture').testMs).toBeLessThan(400);
    expect(of('body').fixtureMs).toBeLessThan(400);
  });
  it('UVE:265 UVE:266 pytest: import, fixture and case are three figures', async () => {
    const p = await make({ 'tests/test_split.py': py('time.sleep(0.15)\n@pytest.fixture(scope="module")\ndef slow():\n    time.sleep(0.2)\ndef test_a(slow):\n    time.sleep(0.1)\n') }, { index: false });
    const { body } = await p.json(['run', '--framework', 'pytest']);
    expect(body.verdict).toBe('PASS');
    const s = body.batchDetail[0].fileSplit['tests/test_split.py'];
    expect(s.startMs).toBeGreaterThanOrEqual(150); expect(s.fixtureMs).toBeGreaterThanOrEqual(200); expect(s.testMs).toBeGreaterThanOrEqual(100);
    expect(s.testMs).toBeLessThan(s.fixtureMs + s.startMs + 100);
    expect(body.batchDetail[0].startupMs).toBeGreaterThan(0);
  }, 60_000);
  it('UVE:207 the history keeps loading time and duration apart, and the ranking takes both', () => {
    const h = JSON.parse(fs.readFileSync(path.join(js.storage, 'history.json'), 'utf8')).files;
    expect(h['tests/load.test.js'].startMs).toBeGreaterThanOrEqual(690);
    expect(h['tests/body.test.js'].startMs).toBeLessThan(690);
    // Equal in everything else: the shorter case is not first when loading its file costs more.
    const files = { a: { ms: 10, startMs: 900 }, b: { ms: 50, startMs: 20 } };
    const r = rank(['a', 'b'], { history: { files } });
    expect(r.order).toEqual(['b', 'a']);
    expect([r.explain.a.ms, r.explain.a.startMs]).toEqual([10, 900]);
    expect(rank(['a', 'b'], { history: { files: { a: { ms: 10 }, b: { ms: 50 } } } }).order).toEqual(['a', 'b']);
  });
});

describe('one file may not run for ever', () => {
  it('UVE:643 the limit of one file ends the batch and names the file; the others keep their own limit', async () => {
    const p = await make({ 'tests/test_a.py': py('def test_ok():\n    pass\n'), 'tests/test_b.py': py('def test_hang():\n    time.sleep(60)\n') }, { index: false });
    const { body } = await p.json(['run', '--framework', 'pytest', '--file-timeout-ms', '1500', '--timeout-ms', '50000']);
    expect(body.verdict).toBe('INCOMPLETE');
    expect(body.infraFailures[0]).toMatchObject({ kind: 'file-timeout' });
    expect(body.infraFailures[0].error).toBe('tests/test_b.py ran for more than 1500 ms, the limit for one file');
    expect(body.durationMs).toBeLessThan(45_000);
    expect(body.problems).toContainEqual(expect.objectContaining({ area: 'worker-execution', code: 'file-timeout', effect: 'incomplete' }));
  }, 90_000);
  it('UVE:643 a vitest file is stopped too, through the setting of the project', async () => {
    const p = await make({ 'tests/hang.test.js': "import { it } from 'vitest';\nit('hangs', () => new Promise(() => {}), 60_000);\n" }, { index: false });
    p.config({ fileTimeoutMs: 2000 });
    const { body } = await p.json(['run']);
    expect(body.infraFailures[0].error).toBe('tests/hang.test.js ran for more than 2000 ms, the limit for one file');
  }, 90_000);
  it('UVE:643 only the file that is running counts, and loading counts from the last sign of life', () => {
    const ev = [{ event: 'runner-ready', at: 0 }, { event: 'file-start', file: 'a', at: 10 }, { event: 'file-end', file: 'a', at: 5000 }, { event: 'file-start', file: 'b', at: 5000 }];
    expect(overdueFile(ev, 5900, 1000)).toBeNull();
    expect(overdueFile(ev, 6100, 1000)).toMatchObject({ file: 'b' });
    expect(overdueFile(ev.slice(0, 1), 1100, 1000)).toMatchObject({ file: null });
    expect(overdueFile([], 9e9, 1000)).toBeNull();
  });
});

describe('files that share one interpreter', () => {
  const dirty = py('def test_first():\n    os.environ["LEFT_BEHIND"] = "1"\n    os.chdir("tests")\n');
  const clean = py('def test_second():\n    assert "LEFT_BEHIND" not in os.environ\n');
  let p; let body;
  beforeAll(async () => {
    p = await make({ 'tests/test_a.py': dirty, 'tests/test_b.py': clean, 'tests/test_c.py': clean }, { index: false });
    body = (await p.json(['run', '--framework', 'pytest'])).body;
  }, 120_000);
  it('UVE:625 the files after one that left the interpreter changed run again in a new one, and that result counts', () => {
    expect(body.verdict).toBe('PASS');
    expect(body.counts.passed).toBe(3);
    expect(body.batchDetail[0].rerun).toEqual([{ files: ['tests/test_b.py', 'tests/test_c.py'], after: 'tests/test_a.py', changed: ['environment variable LEFT_BEHIND', 'working directory'] }]);
  });
  it('UVE:631 the report names the file and what it left, and the next run gives that file a process of its own', async () => {
    const w = body.warnings.find((x) => x.kind === 'state-left-changed');
    expect(w.detail).toContain('tests/test_a.py changed what the test files after it share (environment variable LEFT_BEHIND, working directory)');
    const second = (await p.json(['run', '--framework', 'pytest'])).body;
    expect(second.verdict).toBe('PASS');
    expect(second.batchDetail.every((b) => !b.rerun)).toBe(true);
    expect(second.batchDetail.map((b) => b.files).sort()).toEqual([1, 2]);
  }, 60_000);
  it('UVE:631 cleaned up is clean: a fixture that restores, and a session fixture that lasts, cause no second run', async () => {
    const q = await make({
      'tests/conftest.py': py('@pytest.fixture(scope="session")\ndef lasting():\n    os.environ["LASTING"] = "1"\n    s = socket.socket()\n    yield s\n    s.close()\n'),
      'tests/test_a.py': py('def test_a(lasting, monkeypatch, tmp_path):\n    monkeypatch.setenv("SHORT", "1")\n    monkeypatch.chdir(tmp_path)\n    c = sqlite3.connect(":memory:")\n    c.close()\n'),
      'tests/test_b.py': py('def test_b():\n    assert os.environ["LASTING"] == "1"\n'),
    }, { index: false });
    const r = (await q.json(['run', '--framework', 'pytest'])).body;
    expect(r.verdict).toBe('PASS');
    expect(r.batchDetail[0].rerun).toBeUndefined();
  }, 60_000);
  it('UVE:625 several such files end after one more process each, not after ever more repeats', async () => {
    const files = Object.fromEntries(['a', 'b', 'c', 'd'].map((n) => [`tests/test_${n}.py`, py(`def test_${n}():\n    open(os.path.join(${JSON.stringify('tests')}, "runs.txt"), "a").write("${n}")\n    os.environ["LEFT_${n}"] = "1"\n`)]));
    const q = await make(files, { index: false });
    const r = (await q.json(['run', '--framework', 'pytest'])).body;
    expect([r.verdict, r.counts.passed]).toEqual(['PASS', 4]);
    const runs = [...fs.readFileSync(path.join(q.root, 'tests', 'runs.txt'), 'utf8')];
    expect(['a', 'b', 'c', 'd'].map((n) => runs.filter((x) => x === n).length)).toEqual([1, 2, 3, 3]);
  }, 90_000);
});

describe('what a file leaves open', () => {
  it('UVE:630 pytest: an open connection, socket, file, timer and thread are each named', async () => {
    const p = await make({
      'tests/test_leak.py': py('KEEP = []\ndef test_leak():\n    if KEEP:\n        return\n    KEEP.append(sqlite3.connect(":memory:"))\n    KEEP.append(socket.socket())\n    KEEP.append(open(__file__))\n    a = threading.Timer(30, print); a.daemon = True; a.start()\n    b = threading.Thread(target=threading.Event().wait, name="worker", daemon=True); b.start()\n'),
      'tests/test_tidy.py': py('KEEP = []\ndef test_tidy():\n    c = sqlite3.connect(":memory:"); c.close()\n    s = socket.socket(); s.close(); KEEP.extend([c, s])\n    with open(__file__):\n        pass\n'),
    }, { index: false });
    const leak = (await p.json(['detect-leaks', '--framework', 'pytest', '--file', 'tests/test_leak.py'])).body.resourceFindings.join('\n');
    for (const x of ['open sqlite3 connection', 'open socket', 'open file', 'timer Thread-', 'thread worker']) expect(leak).toContain(`left behind: ${x}`);
    expect((await p.json(['detect-leaks', '--framework', 'pytest', '--file', 'tests/test_tidy.py'])).body.resourceFindings).toEqual([]);
  }, 90_000);
  it('UVE:630 vitest: an open server, a timer and a child process are found; a tidy file has none', async () => {
    const p = await make({
      'tests/leak.test.js': "import net from 'node:net';\nimport { spawn } from 'node:child_process';\nimport { it } from 'vitest';\nit('leaks', async () => { const s = net.createServer(); await new Promise((r) => s.listen(0, r)); setTimeout(() => {}, 100_000 / 1); spawn(process.execPath, ['-e', 'process.stdin.resume()'], { stdio: ['pipe', 'ignore', 'ignore'] }); });\n",
      'tests/tidy.test.js': "import net from 'node:net';\nimport { it } from 'vitest';\nit('tidy', async () => { const s = net.createServer(); await new Promise((r) => s.listen(0, r)); await new Promise((r) => s.close(r)); });\n",
    }, { index: false });
    const leak = (await p.json(['detect-leaks', '--file', 'tests/leak.test.js'])).body.resourceFindings;
    const tidy = (await p.json(['detect-leaks', '--file', 'tests/tidy.test.js'])).body.resourceFindings;
    expect(tidy).toEqual([]);
    for (const kind of ['server', 'timer', 'child process']) expect(leak).toContainEqual(expect.stringMatching(new RegExp(`left behind: \\d+ open ${kind}`)));
  }, 90_000);
});

describe('what the process spent its time on', () => {
  const mac = (real, user, sys, blocks) => `        ${real} real         ${user} user         ${sys} sys\n  1000  maximum resident set size\n  0  block input operations\n  ${blocks}  block output operations\n`;
  it('UVE:701 the four classes come from processor time, memory and block operations', () => {
    expect(parseTimeLoad(mac('10.00', '8.00', '1.00', 0)).bound).toBe('cpu');
    expect(parseTimeLoad(mac('10.00', '0.50', '0.10', 0)).bound).toBe('wait');
    expect(parseTimeLoad(mac('10.00', '0.50', '0.10', 5000)).bound).toBe('io');
    expect(parseTimeLoad(mac('10.00', '8.00', '1.00', 0), { peakMb: 900, heavyMb: 800 }).bound).toBe('memory');
    const gnu = '\tUser time (seconds): 0.50\n\tSystem time (seconds): 0.10\n\tElapsed (wall clock) time (h:mm:ss or m:ss): 0:10.00\n\tFile system inputs: 9000\n\tFile system outputs: 0\n';
    expect(parseTimeLoad(gnu)).toEqual({ bound: 'io', cpuRatio: 0.06, ioOps: 9000 });
    expect(parseTimeLoad('no figures')).toBeNull();
  });
  it.skipIf(process.platform === 'win32')('UVE:701 a run says it per batch, and keeps it for a file that ran alone', async () => {
    const p = await make({ 'tests/test_wait.py': py('def test_wait():\n    threading.Event().wait(6)\n') }, { index: false });
    const { body } = await p.json(['run', '--framework', 'pytest']);
    expect(body.batchDetail[0].load.bound).toBe('wait');
    expect(JSON.parse(fs.readFileSync(path.join(p.storage, 'history.json'), 'utf8')).files['tests/test_wait.py'].bound).toBe('wait');
  }, 60_000);
});

describe('progress as it happens', () => {
  it('UVE:517 run --events prints one typed line per step while the run goes on; no log has to be read', async () => {
    const p = await make({ 'tests/one.test.js': t('', '1'), 'tests/two.test.js': `import { it } from 'vitest';\nit('two', () => { ${block} ${block.replaceAll('until', 'end')} });\n` }, { index: false });
    p.config({ batchFiles: 1 });
    const { child, done } = p.start(['run', '--events']);
    let text = ''; let early = null;
    child.stdout.on('data', (d) => { text += d; if (!early && text.includes('"batch-start"')) early = { result: text.includes('"result"'), alive: child.exitCode === null }; });
    const { status } = await done;
    const ev = text.trim().split('\n').map((l) => JSON.parse(l));
    expect(status).toBe(0);
    expect(early).toEqual({ result: false, alive: true });
    expect([ev[0].event, ev.at(-1).event]).toEqual(['run-start', 'result']);
    expect(ev.filter((e) => e.event === 'file-start').map((e) => e.file).sort()).toEqual(['tests/one.test.js', 'tests/two.test.js']);
    expect(ev.filter((e) => e.event === 'batch-end').map((e) => [e.complete, e.reported, e.failed])).toEqual([[true, 1, 0], [true, 1, 0]]);
    expect(ev.at(-1)).toMatchObject({ verdict: 'PASS', exitCode: 0, counts: { passed: 2 } });
    expect(ev.every((e) => Number.isFinite(e.at))).toBe(true);
  }, 90_000);
});

describe('history rules', () => {
  it('UVE:631 a file that no longer leaves anything goes back to shared batches', () => {
    const b = (dirty) => ({ index: 1, files: ['a', 'b'], complete: true, results: [], fileMs: { a: 1, b: 1 }, ran: ['a', 'b'], dirty });
    const h = updateHistory({}, [b([{ file: 'a', changed: ['working directory'] }])]);
    const plan = (history) => planBatches({ files: ['a', 'b'], caseCounts: new Map([['a', 1], ['b', 1]]) }, { history }).map((x) => x.files);
    expect(plan(h)).toEqual([['a'], ['b']]);
    expect(plan(updateHistory(h, [b([])]))).toEqual([['a', 'b']]);
  });
});

describe('what went wrong, by area', () => {
  it('UVE:516 every problem of a real run carries an area and a code of the published list', async () => {
    const p = await make({ 'tests/one.test.js': t('', '1') });
    p.config({ needs: [{ kind: 'nonsense' }] }); const invalid = (await p.json(['run'])).body;
    p.config({}); p.env.UKIT_NATIVE_BIN = p.home; const native = (await p.json(['run', '--changed'])).body; // a folder cannot be started
    expect(invalid.problems).toContainEqual(expect.objectContaining({ area: 'environment', code: 'needs-invalid', effect: 'incomplete' }));
    expect(native.verdict).toBe('PASS');
    expect(native.problems).toContainEqual(expect.objectContaining({ area: 'native-startup', code: 'native-unavailable', effect: 'runs-more' }));
    for (const x of [...invalid.problems, ...native.problems]) expect(ERROR_TAXONOMY[x.area]).toContain(x.code);
  }, 90_000);
  it('UVE:516 graph, scheduling, worker and evidence problems are told apart, and an unknown one is not dropped', () => {
    const areas = (r) => problemsOf(r).map((x) => [x.area, x.code, x.effect]);
    expect(areas({ plan: { forcedAll: ['index-older-than-change: a.js (refresh the index)'] } })).toEqual([['graph-analysis', 'index-older-than-change', 'runs-more']]);
    expect(areas({ deferred: 'cancelled by SIGINT before batch 2' })).toEqual([['scheduling', 'cancelled', 'incomplete']]);
    expect(areas({ deferred: 'available memory 10 MB stayed below' })).toEqual([['scheduling', 'memory-low', 'incomplete']]);
    expect(areas({ plan: { files: { a: { evidence: 'evidence rejected: integrity-mismatch' } } } })).toEqual([['evidence-validation', 'integrity-mismatch', 'runs-more']]);
    expect(areas({ infraFailures: [{ batch: 1, kind: 'never-seen' }] })).toEqual([['worker-execution', 'other', 'incomplete']]);
    for (const proc of [{ overdue: {} }, { timedOut: true }, { error: 'x' }, { signal: 'SIGKILL' }, { signal: 'unknown' }, { signal: 'SIGSEGV' }, { code: 3 }]) {
      const [x] = problemsOf({ infraFailures: [{ batch: 1, kind: classifyFailure(proc) }] });
      expect(ERROR_TAXONOMY['worker-execution']).toContain(x.code);
    }
  });
});

describe('Vietnamese summaries', () => {
  it('UVE:319 language "vi" gives short Vietnamese progress and result lines with the same numbers', async () => {
    const p = await make({ 'tests/one.test.js': t('', '1'), 'tests/bad.test.js': t('', '0') }, { index: false });
    p.config({ language: 'vi' });
    const vi = await p.cli(['run']);
    expect(vi.status).toBe(1);
    expect(vi.stdout).toMatch(/^\[kiểm thử\] KHÔNG ĐẠT: 1 đạt, 1 lỗi, 0 bỏ qua, [\d.]+ giây\n  lỗi: tests\/bad\.test\.js/);
    expect(vi.stdout.trim().split('\n').length).toBeLessThanOrEqual(4);
    expect(vi.stderr).toMatch(/\[kiểm thử\] nhóm 1\/1: 2 kết quả, \d+ giây/);
    p.write('tests/hang.test.js', "import { it } from 'vitest';\nit('hangs', () => new Promise(() => {}), 60_000);\n"); // still running when the limit is looked at
    p.config({ language: 'vi', fileTimeoutMs: 1 }); // no conclusion: the reason is said
    const none = await p.cli(['run']);
    expect(none.stdout).toMatch(/CHƯA ĐỦ KẾT QUẢ[^]*chưa có kết luận vì file-timeout: /);
    fs.rmSync(path.join(p.root, 'tests/hang.test.js')); p.config({});
    expect((await p.cli(['run'])).stdout).toContain('[test-batches] FAIL');
  }, 120_000);
});
