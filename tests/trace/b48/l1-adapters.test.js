// Capability manifests checked against what the shipped adapters really do with vitest, pytest and cargo.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project } from './l1-kit.js';
import { ADAPTERS, adapterManifest, makeContext, parseArgs } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

const json = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const NAMES = ['vitest', 'pytest', 'cargo'];
const P = {}; const plan = {}; const run = {}; const left = {};
const files = {
  vitest: { 'tests/big.test.js': "import { appendFileSync } from 'node:fs';\nimport { it } from 'vitest';\nit.each(Array.from({ length: 90 }, (_, n) => [n]))('n %s', (n) => { if (!n) { appendFileSync(process.env.L1_LOG, `${process.ppid}\\n`); appendFileSync(`${process.env.L1_LOG}.argv`, String(process.env.VITEST) + __vitest_worker__.config.root); } });\n", 'tests/two.test.js': "import { appendFileSync } from 'node:fs';\nimport { it } from 'vitest';\nit('two', () => { appendFileSync(process.env.L1_LOG, `${process.ppid}\\n`); });\n" },
  pytest: { 'pytest.ini': '[pytest]\n', 'tests/test_big.py': "import os\nimport pytest\n@pytest.mark.parametrize('n', range(90))\ndef test_n(n):\n    if n in (0, 89):\n        open(os.environ['L1_LOG'], 'a').write(f'{os.getpid()}\\n')\n    if n == 0:\n        import sys\n        print(sys.argv[0], file=open(os.environ['L1_LOG'] + '.argv', 'w'))\n" },
  cargo: { 'Cargo.toml': '[package]\nname = "fx"\nversion = "0.1.0"\nedition = "2021"\n', 'src/lib.rs': 'pub fn one() -> i32 { 1 }\n', 'tests/a.rs': 'macro_rules! t { ($($n:ident),*) => { $(#[test] fn $n() { assert_eq!(fx::one(), 1); })* } }\nt!(one, two);\n' },
};
// The fixture HOME is empty: rustup must still find the installed toolchain there instead of downloading one.
const TOOLCHAIN = { RUSTUP_HOME: process.env.RUSTUP_HOME ?? path.join(os.homedir(), '.rustup'), RUSTUP_AUTO_INSTALL: '0' };
const pids = (n) => fs.readFileSync(path.join(P[n].home, 'log'), 'utf8').trim().split('\n');
const req = (n, i = 1) => json(path.join(P[n].runDir(run[n]), `batch-00${i}`, 'request.json'));

beforeAll(async () => {
  for (const n of NAMES) {
    P[n] = await project(files[n], { index: false }); Object.assign(P[n].env, TOOLCHAIN); P[n].config({ framework: n });
    plan[n] = (await P[n].json(['plan'])).body;
    // Whole-build tools a project does not need: any call to one is recorded.
    const bin = path.join(P[n].home, 'bin'); fs.mkdirSync(bin);
    for (const t of ['bazel', 'buck2', 'nx', 'pants', 'turbo']) fs.writeFileSync(path.join(bin, t), `#!/bin/sh\necho ${t} >> "${path.join(P[n].home, 'foreign')}"\n`, { mode: 0o755 });
    run[n] = (await P[n].json(['run', '--split-oversized', '--batch-size', '45', '--persistent-workers'], { L1_LOG: path.join(P[n].home, 'log'), PATH: `${bin}${path.delimiter}${process.env.PATH}` })).body;
    left[n] = process.platform === 'win32' ? '' : spawnSync('ps', ['-axwwo', 'command'], { encoding: 'utf8' }).stdout.split('\n').filter((l) => l.includes(P[n].root)).join('\n');
  }
}, 180_000);
afterAll(() => { for (const p of Object.values(P)) p.cleanup(); });

describe('UVE adapter capability manifests against real behaviour', () => {
  it('UVE:593 adapters declare different capabilities and a runner without an adapter is refused, not assumed', async () => {
    const m = NAMES.map(adapterManifest);
    expect(new Set(m.map((x) => x.control.structuredResult)).size).toBe(3);
    expect(m.map((x) => x.execution.selectsIds)).toEqual([false, true, false]);
    expect(NAMES.map((n) => ADAPTERS[n].selectsIds === true)).toEqual([false, true, false]);
    expect(adapterManifest('mocha')).toBeNull();
    const r = await P.vitest.cli(['run', '--framework', 'mocha']);
    expect(r.status).not.toBe(0);
    expect(`${r.stdout}${r.stderr}`).toMatch(/--framework must be one of: pytest, vitest, jest, cargo, go, junit, playwright\b/);
  });
  it('UVE:594 the declared discovery granularity is the one discovery really delivers', () => {
    for (const n of NAMES) expect([n, plan[n].tests === null ? 'file' : 'case']).toEqual([n, adapterManifest(n).discovery.granularity]);
    expect([plan.vitest.tests, plan.pytest.tests]).toEqual([91, 90]); // parametrized cases are real cases, not a text count
    expect(run.cargo).toMatchObject({ verdict: 'PASS', reported: 2 });
  });
  it('UVE:595 the declared execution granularity decides whether one file is split into case batches', () => {
    expect(adapterManifest('pytest').execution).toEqual({ granularity: 'case', selectsIds: true });
    expect(run.pytest.batchDetail.map((b) => b.reported)).toEqual([45, 45]);
    expect(req('pytest', 1).inputs.selectors).toHaveLength(45);
    expect(new Set([...req('pytest', 1).inputs.selectors, ...req('pytest', 2).inputs.selectors]).size).toBe(90);
    expect(adapterManifest('vitest').execution).toEqual({ granularity: 'file', selectsIds: false });
    expect(run.vitest.batchDetail.find((b) => b.reported >= 90)).toBeTruthy();
    expect(req('vitest').inputs.selectors).toBeUndefined();
  });
  it('UVE:596 isolation and process-reuse semantics are declared and followed', () => {
    for (const n of NAMES) {
      const iso = adapterManifest(n).isolation;
      expect(iso).toMatchObject({ default: 'process-per-batch', reuseSafe: false, reason: expect.any(String), fileIsolation: expect.any(String) });
      expect(plan[n].isolationPolicy).toMatchObject({ mode: 'fresh-process-batch' });
      expect(plan[n].isolationPolicy.reasons[0]).toContain(iso.reason);
    }
    expect(new Set(pids('pytest')).size).toBe(2); // process-per-batch: two batches, two interpreters
    expect(NAMES.map((n) => run[n].isolationPolicy.mode)).toEqual(['persistent-reuse', 'fresh-process-batch', 'fresh-process-batch']);
    expect(NAMES.map((n) => req(n).inputs.runtime.reuse)).toEqual([true, false, false]);
  });
  it('UVE:598 cancellation, timeout, progress and structured-result capabilities are declared and match the run', async () => {
    for (const n of NAMES) {
      const c = adapterManifest(n).control;
      expect(c).toMatchObject({ cancel: 'process-tree-kill', timeout: 'process-tree-kill', progress: n === 'cargo' ? false : 'jsonl-events' });
      const dir = path.join(P[n].runDir(run[n]), 'batch-001');
      const structured = /^json/.test(c.structuredResult);
      expect(req(n).inputs.expectedOutputs).toEqual([structured ? 'report.json' : 'output.log']);
      expect(fs.existsSync(path.join(dir, 'events.jsonl'))).toBe(Boolean(c.progress));
      if (c.progress) expect(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8')).toMatch(/"event":\s?"file-start"/);
    }
    expect(json(path.join(P.vitest.runDir(run.vitest), 'batch-001', 'report.json')).numTotalTests).toBeGreaterThan(0);
    expect(fs.readFileSync(path.join(P.cargo.runDir(run.cargo), 'batch-001', 'output.log'), 'utf8')).toMatch(/test result: ok\. 2 passed/);
    P.pytest.write('tests/test_big.py', 'import time\ndef test_hang():\n    time.sleep(60)\n');
    const t = (await P.pytest.json(['run', '--timeout-ms', '3000'])).body;
    expect(t.batchDetail[0].receipt.status).toBe('timeout');
  }, 30_000);
  it('UVE:617 every flag an adapter passes is a documented option of the installed runner', () => {
    const help = (cmd, args) => { const r = spawnSync(cmd, args, { encoding: 'utf8', cwd: P.vitest.root, env: { ...process.env, ...TOOLCHAIN } }); return `${r.stdout}${r.stderr}`; };
    const docs = { vitest: help(process.execPath, ['node_modules/vitest/vitest.mjs', '--help', '--expand-help']), pytest: help('python3', ['-m', 'pytest', '--help']), cargo: help('cargo', ['test', '--help']) };
    for (const n of NAMES) {
      const ctx = { ...makeContext(parseArgs(['run', '--framework', n]), P[n].root), workers: 2, tmpDir: P[n].home, pluginDir: P[n].home, resourceWarnings: true, reuse: true };
      const cmd = ADAPTERS[n].batchCommand(ctx, n === 'cargo' ? ['tests/a.rs'] : ['tests/x'], path.join(P[n].home, 'r.json'));
      const own = cmd.args.slice(0, cmd.args.includes('--') ? cmd.args.indexOf('--') : undefined).slice(n === 'pytest' ? 2 : 0);
      const flags = own.filter((a) => /^--?[a-zA-Z]/.test(a)).map((a) => a.split('=')[0].replace(/^(-r)N$/, '$1')); const known = (f) => docs[n].includes(f) || docs[n].includes(f.replace(/^--no-/, '--'));
      expect(flags.length).toBeGreaterThan(0);
      for (const f of flags) expect([n, f, known(f)]).toEqual([n, f, true]);
      expect(cmd.args.join(' ')).not.toMatch(/node_modules\/vitest\/dist|_pytest/);
    }
  });
  it('UVE:043 each test executes inside its own language runner, not inside UKit', () => {
    expect(fs.readFileSync(path.join(P.vitest.home, 'log.argv'), 'utf8')).toBe(`true${P.vitest.root}`);
    expect(fs.readFileSync(path.join(P.pytest.home, 'log.argv'), 'utf8')).toMatch(/pytest/);
    expect(fs.readFileSync(path.join(P.cargo.runDir(run.cargo), 'batch-001', 'output.log'), 'utf8')).toMatch(/Running tests\/a\.rs \(target\/debug\//);
  });
  it('UVE:055 a full run needs no foreign build system: none is called and none is asked for', () => {
    for (const n of NAMES) {
      expect(run[n].verdict).toBe('PASS');
      expect(fs.existsSync(path.join(P[n].home, 'foreign'))).toBe(false);
    }
  });
  it.skipIf(process.platform === 'win32')('UVE:053 nothing keeps running for the project after a run ends', () => {
    expect(left).toEqual({ vitest: '', pytest: '', cargo: '' });
  });
});
