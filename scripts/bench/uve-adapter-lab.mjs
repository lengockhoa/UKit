#!/usr/bin/env node
// Maintainer tool, not shipped and never run by the test suite: takes the shipped test runner to frameworks and projects that are
// no dependency of this repository. Nothing is downloaded here; the caller prepares the folders.
//   contract --framework jest --modules <node_modules>       the contract every adapter must pass, with the real framework
//   contract --framework junit --maven <local repository>   the same with JUnit; mvn on PATH, nothing is downloaded
//   project  --framework <name> --root <clone> --native "<command>" [--workers n]  the project's own command next to the shipped runner
//   testmon  --python <interpreter with pytest-testmon>       which kinds of change testmon notices, next to the shipped plan
//   nextest  --root <cargo workspace> --bin <cargo-nextest> [--rounds 3]   cargo test and nextest in turns, built beforehand
// Every command adds or replaces its own entry in --out <record.json>.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { adapterHash, mavenEnv, runContract } from '../../tests/trace/b48/l1-adapter-contract.js';
import { resolveHostBinary } from '../../tests/native/helpers/hostBinary.js';
import { project } from '../../tests/trace/b48/l1-kit.js';

const CLI = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/index/test-batches.mjs');
const { positionals: [what], values: o } = parseArgs({ allowPositionals: true, options: Object.fromEntries(['framework', 'modules', 'root', 'native', 'python', 'bin', 'rounds', 'out', 'name', 'workers', 'maven'].map((k) => [k, { type: 'string' }])) });
const BIG = 256 * 1024 * 1024;
const sh = (cmd, args, opts = {}) => { const t0 = performance.now(); const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 1_800_000, maxBuffer: BIG, ...opts }); return { status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`, stdout: r.stdout ?? '', ms: Math.round(performance.now() - t0) }; };
const plain = (s) => s.replace(/\u001b\[[0-9;]*m/g, '');
const total = (s, re) => [...s.matchAll(re)].reduce((n, m) => n + Number(m[1]), 0);
/** Cases that passed, failed and were skipped, read from what the framework itself prints. */
const COUNT = {
  jest: (s) => { const l = /^Tests:.*$/m.exec(s)?.[0] ?? ''; return [total(l, /(\d+) passed/g), total(l, /(\d+) failed/g), total(l, /(\d+) (?:skipped|todo)/g)]; },
  vitest: (s) => { const l = /^\s*Tests\s.*$/m.exec(s)?.[0] ?? ''; return [total(l, /(\d+) passed/g), total(l, /(\d+) failed/g), total(l, /(\d+) (?:skipped|todo)/g)]; },
  pytest: (s) => { const l = s.trim().split('\n').pop(); return [total(l, /(\d+) passed/g), total(l, /(\d+) (?:failed|errors?)/g), total(l, /(\d+) skipped/g)]; },
  cargo: (s) => ['passed', 'failed', 'ignored'].map((k) => total(s, new RegExp(`(\\d+) ${k};`, 'g'))),
  go: (s) => ['PASS', 'FAIL', 'SKIP'].map((k) => (s.match(new RegExp(`^\\s*--- ${k}: `, 'gm')) ?? []).length), // subtests are cases
  junit: (s) => { const l = s.match(/^\[(?:INFO|WARNING|ERROR)\] Tests run: \d+, Failures: \d+, Errors: \d+, Skipped: \d+$/gm) ?? []; const n = (k) => total(l.join('\n'), new RegExp(`${k}: (\\d+)`, 'g')); const bad = n('Failures') + n('Errors'); return [n('Tests run') - bad - n('Skipped'), bad, n('Skipped')]; }, // one total per module
  playwright: (s) => ['passed', 'failed', 'skipped'].map((k) => total(s, new RegExp(`^\\s*(\\d+) ${k}\\b`, 'gm'))),
};

/** Playwright lists the failed tests as `[project] › file:line:col › title`. */
const failedTitles = (s) => [...new Set([...s.matchAll(/^\s+\[\w+\] › \S+:\d+:\d+ › (.+?)\s*─*$/gm)].map((m) => m[1]))].sort();

async function realProject() {
  const root = path.resolve(o.root); const git = (...a) => sh('git', a, { cwd: root }).stdout.trim(); const before = git('status', '--porcelain', '--', '.', ':!.ukit');
  const own = sh('/bin/sh', ['-c', o.native], { cwd: root }); const ours = sh(process.execPath, [CLI, 'run', '--framework', o.framework, ...(o.workers ? ['--workers', o.workers] : []), '--json', '--root', root], { cwd: root });
  const body = JSON.parse(ours.stdout); const c = body.counts;
  // Two cases of one file with the same name are one id for the runner (the worse outcome counts); Jest and vitest report both.
  const reported = !['jest', 'vitest'].includes(o.framework) ? null : body.batchDetail.reduce((n, b) => n + JSON.parse(fs.readFileSync(path.join(root, body.runDir, `batch-${String(b.index).padStart(3, '0')}`, 'report.json'), 'utf8')).testResults.reduce((m, t) => m + t.assertionResults.length, 0), 0);
  return { repository: git('remote', 'get-url', 'origin'), commit: git('rev-parse', 'HEAD'), frameworkVersion: body.frameworkVersion, adapterHash: adapterHash(o.framework), adapter: o.framework, command: o.native,
    own: { exit: own.status, counts: COUNT[o.framework](plain(own.out)), ...(own.status ? { failing: failedTitles(plain(own.out)) } : {}) }, ukit: { ...(ours.status ? { failing: body.failedIds.map((x) => x.split(' > ').pop().replace(/^\[[^\]]+\] /, '')).sort() } : {}), exit: ours.status, verdict: body.verdict, counts: [c.passed, c.failed + c.error, c.skipped + (c.xfailed ?? 0)], ...(reported === null ? {} : { reported }), batches: body.batchDetail.length, workers: Number(o.workers ?? 1), problems: body.problems.map((p) => `${p.code}: ${p.detail}`) }, sourcesUntouched: git('status', '--porcelain', '--', '.', ':!.ukit') === before };
}

// One test per way a test can depend on something; each edit changes the result of exactly that test.
const PY = {
  'pytest.ini': '[pytest]\n', 'conftest.py': 'import pytest\n@pytest.fixture\ndef base():\n    return 1\n', 'src/plain.py': 'def one():\n    return 1\n', 'src/late.py': 'def one():\n    return 1\n', 'src/child.py': 'print(1)\n', 'src/const.py': 'ONE = 1\n', 'data/value.json': '{"one": 1}\n', 'plugins/first.py': 'ONE = 1\n',
  'tests/test_import.py': 'from src.plain import one\ndef test_it():\n    assert one() == 1\n', 'tests/test_fixture.py': 'def test_it(base):\n    assert base == 1\n', 'tests/test_dynamic.py': 'import importlib\ndef test_it():\n    assert importlib.import_module("src." + "late").one() == 1\n',
  'tests/test_constant.py': 'from src.const import ONE\ndef test_it():\n    assert ONE == 1\n', 'tests/test_data.py': 'import json\ndef test_it():\n    assert json.load(open("data/value.json"))["one"] == 1\n',
  'tests/test_child.py': 'import subprocess, sys\ndef test_it():\n    assert subprocess.check_output([sys.executable, "src/child.py"]).strip() == b"1"\n', 'tests/test_listing.py': 'import os\ndef test_it():\n    assert [f for f in os.listdir("plugins") if f.endswith(".py")] == ["first.py"]\n',
};
const EDITS = {
  'imported function': ['tests/test_import.py', { 'src/plain.py': 'def one():\n    return 2\n' }], 'module constant': ['tests/test_constant.py', { 'src/const.py': 'ONE = 2\n' }], 'fixture in conftest': ['tests/test_fixture.py', { 'conftest.py': PY['conftest.py'].replace('return 1', 'return 2') }],
  'module imported by a computed name': ['tests/test_dynamic.py', { 'src/late.py': 'def one():\n    return 2\n' }], 'data file': ['tests/test_data.py', { 'data/value.json': '{"one": 2}\n' }], 'script started as a process': ['tests/test_child.py', { 'src/child.py': 'print(2)\n' }],
  'new file in a listed folder': ['tests/test_listing.py', { 'plugins/second.py': 'ONE = 1\n' }],
};
async function testmon() {
  const cases = []; const py = path.resolve(o.python); const env = { PYTHONDONTWRITEBYTECODE: '1', PATH: `${path.dirname(py)}${path.delimiter}${process.env.PATH}` }; let versions = null;
  for (const [kind, [test, files]] of Object.entries(EDITS)) {
    const p = await project(PY, { index: false }); p.config({ framework: 'pytest' }); p.env.UKIT_NATIVE_BIN = resolveHostBinary();
    try {
      const run = (...a) => sh(py, ['-m', 'pytest', '-q', '-rA', ...a], { cwd: p.root, env: { ...process.env, ...p.env, ...env } });
      const seed = run('--testmon'); await p.refresh(); await p.json(['run', '--changed'], env); for (const [f, s] of Object.entries(files)) p.write(f, s); await p.refresh();
      const plan = (await p.json(['plan', '--changed'], env)).body.plan.files; const chosen = run('--testmon'); const all = run('-p', 'no:testmon');
      const failed = (r) => [...plain(r.out).matchAll(/^FAILED (\S+?)::/gm)].map((m) => m[1]);
      versions ??= sh(py, ['-c', 'import importlib.metadata as m; print(m.version("pytest"), m.version("pytest-testmon"))']).stdout.trim().split(' ');
      cases.push({ kind, test, seedPassed: seed.status === 0, brokenByTheEdit: failed(all), testmonRan: [...plain(chosen.out).matchAll(/^(?:PASSED|FAILED) (\S+?)::/gm)].map((m) => m[1]).sort(), testmonFound: failed(chosen).includes(test), planRequires: Object.keys(plan).filter((f) => plan[f].status === 'required').sort(), planFound: plan[test].status === 'required' });
    } finally { p.cleanup(); }
  }
  return { pytest: versions[0], testmon: versions[1], files: Object.keys(PY).filter((f) => f.startsWith('tests/')).length, cases };
}

function nextest() {
  const cwd = path.resolve(o.root); const env = { ...process.env, CARGO_TARGET_DIR: path.join(cwd, 'target-lab') }; const bin = path.resolve(o.bin);
  const arms = { 'cargo test': () => sh('cargo', ['test', '--workspace', '--tests', '--no-fail-fast'], { cwd, env }), nextest: () => sh(bin, ['nextest', 'run', '--workspace', '--no-fail-fast'], { cwd, env }) };
  const passed = { 'cargo test': (s) => COUNT.cargo(s)[0], nextest: (s) => Number(/Summary.*?(\d+) passed/.exec(s)?.[1] ?? 0) };
  for (const f of Object.values(arms)) f(); // builds and first starts are not counted
  const rounds = []; for (let i = 0; i < Number(o.rounds ?? 3); i += 1) for (const k of i % 2 ? Object.keys(arms).reverse() : Object.keys(arms)) { const r = arms[k](); rounds.push({ arm: k, ms: r.ms, exit: r.status, passed: passed[k](plain(r.out)), load: Math.round(os.loadavg()[0]) }); }
  return { cargo: sh('cargo', ['--version']).stdout.trim(), nextest: sh(bin, ['nextest', '--version']).stdout.split('\n')[0], cpus: os.cpus().length, rounds };
}

const JOB = { contract: () => runContract(o.framework, { modules: o.modules ? path.resolve(o.modules) : null, env: o.maven ? mavenEnv(o.maven) : {} }), project: realProject, testmon, nextest };
if (!JOB[what] || !o.out) { console.error('usage: uve-adapter-lab.mjs contract|project|testmon|nextest … --out <record.json>'); process.exit(2); }
const result = { date: new Date().toISOString().slice(0, 10), platform: `${process.platform}-${process.arch}`, ...(await JOB[what]()) };
let record = {}; try { record = JSON.parse(fs.readFileSync(o.out, 'utf8')); } catch { /* a new record */ }
const at = o.name ?? o.framework ?? path.basename(o.root ?? ''); record[what] = what === 'testmon' ? result : { ...record[what], [at]: result };
fs.writeFileSync(o.out, `${JSON.stringify(record, null, 1)}\n`); console.log(JSON.stringify(result, null, 1));
