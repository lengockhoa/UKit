// Portable test-speed audit helper: JS + Python scanning, timing ingestion, read-only guarantee.
// Category unit, ~20 cases. The Python fixture project is written to a tmp dir (never collected by pytest).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanSource, declaredSize, sizeViolations, countCases, categorize, parseTimingText, loadTiming, buildInventory, renderMarkdown, renderSummary, detectFramework, discoverTests } from '../../template_project/.claude/ukit/index/test-speed-audit.mjs';

const TOOL = path.resolve(__dirname, '../../template_project/.claude/ukit/index/test-speed-audit.mjs');

describe('JS scan', () => {
  it('flags spawn loop, sleep without fake timers, unmocked network', () => {
    const r = scanSource('a.test.js', `it('a',()=>{ for (const x of y) { spawnSync('a'); spawnSync('b'); spawnSync('c'); spawnSync('d'); } await sleep(50); await fetch('https://x.io/a'); });`, 'js');
    expect(r.flags).toEqual(expect.arrayContaining(['spawn', 'spawn-loop', 'sleep', 'no-fake-timers', 'network', 'network-unmocked']));
  });
  it('does not flag network when msw is used and sleep when fake timers are used', () => {
    const r = scanSource('a.test.js', `import {setupServer} from 'msw/node'; vi.useFakeTimers(); await fetch('https://x.io'); await sleep(5);`, 'js');
    expect(r.flags).not.toContain('network-unmocked');
    expect(r.flags).not.toContain('no-fake-timers');
  });
  it('flags env mutation without restore only', () => {
    expect(scanSource('a.test.js', `process.env.X = '1';`, 'js').flags).toContain('env-no-restore');
    expect(scanSource('a.test.js', `process.env.X = '1'; afterEach(()=>{ vi.unstubAllEnvs(); });`, 'js').flags).not.toContain('env-no-restore');
  });
  it('flags per-test heavy setup in beforeEach', () => {
    expect(scanSource('a.test.js', `beforeEach(() => {\n  cpSync(a, b);\n});\nit('x',()=>{});`, 'js').flags).toContain('per-test-setup');
  });
  it('flags unseeded random and flags nothing in comments', () => {
    expect(scanSource('a.test.js', `const v = Math.random();`, 'js').flags).toContain('nondeterministic');
    expect(scanSource('a.test.js', `// spawnSync('x'); Math.random()\nit('a',()=>{});`, 'js').flags).toEqual([]);
  });
  it('flags many full mounts in a Vue test without stubs', () => {
    const src = `import {mount} from '@vue/test-utils';\n` + 'mount(A);\n'.repeat(13);
    expect(scanSource('a.spec.ts', src, 'js').flags).toContain('vue-full-mount');
  });
  it('counts cases including each blocks and flags oversized', () => {
    const src = 'it("a",()=>{});\n'.repeat(41);
    expect(countCases(src, 'js').declared).toBe(41);
    expect(scanSource('a.test.js', src, 'js').flags).toContain('oversized');
    expect(countCases('it.each([1,2])("x",()=>{});', 'js')).toEqual({ declared: 1, eachBlocks: 1 });
  });
  it('flags script-style files with no test cases', () => {
    expect(scanSource('test_s.py', `import requests\nrequests.get('x')\n`, 'py').flags).toContain('no-cases');
  });
  it('categorizes by path and content', () => {
    expect(categorize('tests/e2e/a.test.js', '', 'js')).toBe('e2e');
    expect(categorize('tests/integration/a.test.js', '', 'js')).toBe('integration');
    expect(categorize('a.test.js', 'supertest(app)', 'js')).toBe('app-heavy');
    expect(categorize('a.test.js', '', 'js')).toBe('unit');
  });
});

describe('Python scan', () => {
  it('flags time.sleep, subprocess, requests, sqlite without isolation', () => {
    const src = `import time, subprocess, requests, sqlite3\ndef test_a():\n    time.sleep(1)\n    subprocess.run(['x'])\n    requests.get('http://x')\n    sqlite3.connect('real.db')\n`;
    const r = scanSource('test_a.py', src, 'py');
    expect(r.flags).toEqual(expect.arrayContaining(['sleep', 'no-fake-timers', 'spawn', 'network', 'network-unmocked', 'real-db', 'db-no-rollback']));
  });
  it('accepts monkeypatch/responses/rollback/freezegun as mitigations', () => {
    const src = `import responses, time\n@responses.activate\ndef test_a(monkeypatch, tmp_path):\n    monkeypatch.setenv('A','1')\n    os.environ['B']='2'\n    requests.get('http://x')\n    time.sleep(1)\n`;
    const f = scanSource('test_a.py', src + 'from freezegun import freeze_time\n', 'py').flags;
    expect(f).not.toContain('network-unmocked');
    expect(f).not.toContain('env-no-restore');
    expect(f).not.toContain('no-fake-timers');
  });
  it('flags function-scoped heavy fixture as per-test-setup but not session-scoped', () => {
    const bad = `import pytest\n@pytest.fixture\ndef db():\n    Base.metadata.create_all(engine)\n    yield\n`;
    const good = `import pytest\n@pytest.fixture(scope="session")\ndef db():\n    Base.metadata.create_all(engine)\n    yield\n`;
    expect(scanSource('conftest_test.py', bad, 'py').flags).toContain('per-test-setup');
    expect(scanSource('test_g.py', good, 'py').flags).not.toContain('per-test-setup');
  });
  it('flags unittest setUp with heavy work', () => {
    const src = `import unittest\nclass T(unittest.TestCase):\n    def setUp(self):\n        shutil.copytree(a, b)\n    def test_x(self):\n        pass\n`;
    expect(scanSource('test_u.py', src, 'py').flags).toContain('per-test-setup');
  });
  it('counts def test_ and ignores comment/docstring content', () => {
    const src = `"""def test_fake(): pass"""\n# def test_c(): pass\ndef test_a():\n    pass\nasync def test_b():\n    pass\n@pytest.mark.parametrize("x",[1])\ndef test_c(x):\n    pass\n`;
    expect(countCases(src, 'py')).toEqual({ declared: 3, eachBlocks: 1 });
  });
  it('flags unseeded random and real clock only without seed/freeze', () => {
    expect(scanSource('test_r.py', `def test_a():\n    random.random()\n`, 'py').flags).toContain('nondeterministic');
    expect(scanSource('test_r.py', `random.seed(1)\ndef test_a():\n    random.random()\n`, 'py').flags).not.toContain('nondeterministic');
    expect(scanSource('test_r.py', `def test_a():\n    datetime.now()\n`, 'py').flags).toContain('real-clock-unfrozen');
  });
});

describe('@test-size declaration', () => {
  it('reads the header comment in JS and Python, ignores it past the header', () => {
    expect(declaredSize('// @test-size small\nit("a",()=>{});')).toBe('small');
    expect(declaredSize('# @test-size medium\ndef test_a(): pass')).toBe('medium');
    expect(declaredSize('/* @test-size large */\n')).toBe('large');
    expect(declaredSize('\n'.repeat(25) + '// @test-size small')).toBeNull();
    expect(declaredSize('it("a",()=>{}); // @test-size small')).toBeNull();
  });
  it('flags a small file that spawns, sleeps, uses the network or installs', () => {
    const base = '// @test-size small\n';
    expect(scanSource('a.test.js', base + `it('a',()=>{ spawnSync('x'); });`, 'js')).toMatchObject({ size: 'small', sizeViolations: ['spawn'] });
    expect(scanSource('a.test.js', base + `vi.useFakeTimers(); await sleep(5);`, 'js').flags).toContain('size-violation');
    expect(scanSource('a.test.js', base + `await fetch('https://x.io');`, 'js').sizeViolations).toContain('network');
    expect(scanSource('test_a.py', '# @test-size small\nimport subprocess\ndef test_a():\n    subprocess.run(["x"])\n', 'py').sizeViolations).toEqual(['spawn']);
    expect(scanSource('a.test.js', base + `execSync('yarn install');`, 'js').sizeViolations).toEqual(expect.arrayContaining(['install']));
  });
  it('allows two boundary spawns in a medium file but flags spawn in a loop or an install', () => {
    const base = '// @test-size medium\n';
    expect(scanSource('a.test.js', base + `it('a',()=>{ spawnSync('x'); spawnSync('y'); });`, 'js').flags).not.toContain('size-violation');
    const loop = base + `it.each([1,2])('a',()=>{ spawnSync('a'); spawnSync('b'); spawnSync('c'); spawnSync('d'); });`;
    expect(scanSource('a.test.js', loop, 'js').sizeViolations).toContain('spawn-loop');
    expect(scanSource('a.test.js', base + `execSync('npm install');`, 'js').sizeViolations).toEqual(['install']);
  });
  it('never flags large or undeclared files', () => {
    expect(scanSource('a.test.js', `// @test-size large\nspawnSync('x'); await sleep(5);`, 'js').flags).not.toContain('size-violation');
    expect(scanSource('a.test.js', `spawnSync('x');`, 'js')).toMatchObject({ size: null, sizeViolations: [] });
    expect(sizeViolations('small', { spawn: 0, sleep: 0, network: 0, install: 0 }, [])).toEqual([]);
  });
  it('lists violations in the markdown report', () => {
    const row = { file: 'a.test.js', flags: ['size-violation'], size: 'small', sizeViolations: ['sleep'], cases: 1, category: 'unit', budget: 40, score: 4, ms: null, saveableMs: 0 };
    const inv = { frameworks: [], totals: { files: 1, jsFiles: 1, pyFiles: 0, cases: 1, measuredFiles: 0, unmatchedTiming: 0, totalMs: 0, saveableMs: 0, flagCounts: { 'size-violation': 1 }, flagMs: { 'size-violation': 0 } }, rows: [row] };
    expect(renderMarkdown(inv)).toContain('declared small, uses sleep');
  });
});

describe('timing ingestion', () => {
  it('parses vitest/jest json', () => {
    const rows = parseTimingText(JSON.stringify({ testResults: [{ name: '/p/tests/a.test.js', startTime: 0, endTime: 3000, assertionResults: [{ duration: 10 }, { duration: 900 }] }] }));
    expect(rows).toEqual([{ name: '/p/tests/a.test.js', ms: 3000, tests: 2, slowest: 900 }]);
  });
  it('parses pytest junit xml with file attr and with dotted classname', () => {
    const xml = `<testsuite><testcase classname="tests.test_a.TestX" file="tests/test_a.py" name="t1" time="1.5"/><testcase classname="tests.test_a" file="tests/test_a.py" name="t2" time="0.5"/></testsuite>`;
    expect(parseTimingText(xml)[0]).toMatchObject({ name: 'tests/test_a.py', ms: 2000, tests: 2, slowest: 1500 });
    const dotted = `<testsuite><testcase classname="tests.test_b" name="t" time="0.25"/></testsuite>`;
    expect(parseTimingText(dotted)[0].name).toBe('tests/test_b');
  });
  it('parses pytest --durations text', () => {
    const txt = `==== slowest durations ====\n1.20s call     tests/test_a.py::test_x\n0.30s setup    tests/test_a.py::test_x\n`;
    expect(parseTimingText(txt)[0]).toMatchObject({ name: 'tests/test_a.py', ms: 1500, tests: 2 });
  });
  it('returns [] for garbage', () => {
    expect(parseTimingText('{bad')).toEqual([]);
    expect(parseTimingText('nothing')).toEqual([]);
  });
});

describe('project run (tmp Python + JS fixture project, read-only)', () => {
  let dir; let before;
  const snap = (d) => fs.readdirSync(d, { recursive: true }).sort().map((f) => { const p = path.join(d, String(f)); const s = fs.statSync(p); return `${f}:${s.isFile() ? s.size + ':' + s.mtimeMs : 'd'}`; }).join('|');
  beforeAll(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tsa-'));
    fs.mkdirSync(path.join(dir, 'tests'));
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'x.test.js'), `it('ignored',()=>{})`);
    fs.writeFileSync(path.join(dir, 'requirements.txt'), 'pytest\npytest-xdist\n');
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ devDependencies: { vitest: '1', '@vue/test-utils': '2' } }));
    fs.writeFileSync(path.join(dir, 'tests', 'test_slow.py'), `import time\ndef test_a():\n    time.sleep(2)\n`);
    fs.writeFileSync(path.join(dir, 'tests', 'test_fast.py'), `def test_a():\n    assert 1\n`);
    fs.writeFileSync(path.join(dir, 'tests', 'a.test.js'), `it('x',()=>{ await sleep(5); });\n`);
    fs.writeFileSync(path.join(dir, 'junit.xml'), `<testsuite><testcase classname="tests.test_slow" file="tests/test_slow.py" name="test_a" time="2.0"/></testsuite>`);
    before = snap(dir);
  });
  afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('discovers js and py, skips node_modules, detects frameworks incl xdist', () => {
    const f = discoverTests(dir);
    expect(f.map((x) => x.rel)).toEqual(['tests/a.test.js', 'tests/test_fast.py', 'tests/test_slow.py']);
    const fw = detectFramework(dir, f.map((x) => ({ ...x, src: '' })));
    expect(fw).toEqual(expect.arrayContaining(['vitest', '@vue/test-utils', 'pytest', 'xdist']));
  });
  it('ranks the timed slow file first and joins timing', () => {
    const inv = buildInventory({ root: dir, timingSources: [path.join(dir, 'junit.xml')] });
    expect(inv.rows[0].file).toBe('tests/test_slow.py');
    expect(inv.rows[0].ms).toBe(2000);
    expect(inv.rows[0].saveableMs).toBeGreaterThan(0);
    expect(inv.totals.measuredFiles).toBe(1);
  });
  it('ranks statically when there is no timing and renders markdown + summary', () => {
    const inv = buildInventory({ root: dir });
    expect(inv.rows[0].score).toBeGreaterThan(0);
    expect(renderMarkdown(inv)).toContain('Ranked plan');
    expect(renderSummary(inv)).toContain('py 2');
  });
  it('loadTiming counts unmatched rows', () => {
    fs.writeFileSync(path.join(dir, 'other.json'), JSON.stringify({ testResults: [{ name: '/z/nope.test.js', startTime: 0, endTime: 5, assertionResults: [] }] }));
    expect(loadTiming([path.join(dir, 'other.json')], ['tests/a.test.js']).unmatched).toBe(1);
  });
  it('CLI --summary works and never modifies the scanned project', () => {
    const snapBefore = snap(dir);
    const r = spawnSync(process.execPath, [TOOL, '--root', dir, '--summary'], { encoding: 'utf8' });
    expect(r.status).toBe(0);
    expect(r.stdout).toMatch(/frameworks=.*files=3/);
    expect(snap(dir)).toBe(snapBefore);
    expect(before.length).toBeGreaterThan(0);
  });
  it('CLI rejects unknown flags with exit 2', () => {
    expect(spawnSync(process.execPath, [TOOL, '--nope'], { encoding: 'utf8' }).status).toBe(2);
  });
});
