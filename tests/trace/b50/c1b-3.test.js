// Verification engine on real fixture projects: a failed check is repaired and rerun, tests whose result does not depend on
// the code alone are never reused, an expensive or unstable test keeps running, and the engine at the Part 1 commit really
// behaves as the committed inspection record says it did.
import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { makeProject } from '../../helpers/uveFixture.mjs';

const INDEX = path.resolve('template_project/.claude/ukit/index');
const NM = path.resolve('node_modules');
const undo = [];
afterAll(() => { while (undo.length) undo.pop()(); });
const HEAD = "import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\n";

function repo(files, index = INDEX, config = 'export default { test: { retry: 2 } };\n') {
  const p = makeProject({ 'package.json': '{"name":"fx","type":"module"}\n', 'vitest.config.js': config, '.gitignore': 'node_modules\n.cache\n.ukit\n', 'src/v.js': 'export const v = 1;\n', ...files });
  undo.push(p.cleanup);
  fs.symlinkSync(NM, path.join(p.root, 'node_modules'), 'dir');
  const git = (...a) => expect(spawnSync('git', a, { cwd: p.root }).status).toBe(0);
  git('init', '-q'); git('config', 'user.email', 'a@b.c'); git('config', 'user.name', 'x'); git('add', '-A'); git('commit', '-qm', 'base');
  const node = (args, env = {}) => spawnSync(process.execPath, args, { cwd: p.root, encoding: 'utf8', timeout: 120000, maxBuffer: 64 << 20, env: { ...process.env, ...env } });
  node([path.join(index, 'refresh-index.mjs'), '--root', p.root]);
  const cli = (args, env) => {
    const r = node([path.join(index, 'test-batches.mjs'), ...args, '--framework', 'vitest', '--root', p.root, '--json'], env);
    return { status: r.status, ...JSON.parse(r.stdout) };
  };
  const edit = (rel, text) => { p.write(rel, text); node([path.join(index, 'refresh-index.mjs'), '--root', p.root, '--changed', rel]); };
  const evidence = () => { const d = path.join(p.root, '.ukit/storage/uve/evidence'); return fs.existsSync(d) ? fs.readdirSync(d).map((n) => path.join(d, n)) : []; };
  return { root: p.root, cli, edit, evidence };
}
const statuses = (r) => Object.fromEntries(Object.entries(r.plan.files).map(([f, x]) => [f.replace(/^tests\/|\.test\.js$/g, ''), x.status]));

describe('the engine today', () => {
  it('G22:H025 the engine reports FAIL for the candidate, the cause in scope is fixed, and the same check rerun on the new candidate is PASS', () => {
    const p = repo({ 'src/sum.js': 'export const sum = (a, b) => a - b;\n', 'tests/sum.test.js': "import { it, expect } from 'vitest';\nimport { sum } from '../src/sum.js';\nit('adds', () => expect(sum(2, 3)).toBe(5));\n" }, INDEX, 'export default {};\n');
    const bad = p.cli(['run', '--changed']);
    expect({ status: bad.status, verdict: bad.verdict, failed: bad.counts.failed }).toEqual({ status: 1, verdict: 'FAIL', failed: 1 });
    expect(p.evidence()).toEqual([]);
    p.edit('src/sum.js', 'export const sum = (a, b) => a + b;\n');
    const good = p.cli(['run', '--changed']);
    expect({ status: good.status, verdict: good.verdict, failed: good.counts.failed, passed: good.counts.passed }).toEqual({ status: 0, verdict: 'PASS', failed: 0, passed: 1 });
    expect(good.plan.candidate).not.toBe(bad.plan.candidate);
    expect(good.plan.files['tests/sum.test.js'].status).toBe('executed');
  });

  it('UVE:351 random, clock, network and retried tests are run again although nothing changed; a plain test is reused, and one that reads a variable only while its value stands', () => {
    const p = repo({
      'tests/plain.test.js': `${HEAD}it('p', () => expect(v).toBeTruthy());\n`,
      'tests/random.test.js': `${HEAD}it('r', () => expect(Math.random() * v).toBeLessThan(10));\n`,
      'tests/clock.test.js': `${HEAD}it('c', () => expect(Date.now() * v).toBeGreaterThan(1));\n`,
      'tests/net.test.js': `import http from 'node:http';\n${HEAD}it('n', () => expect(typeof http.get + v).toMatch(/^function/));\n`,
      'tests/env.test.js': `${HEAD}it('e', () => expect(Number(process.env.C1B_RATE) * v).toBeGreaterThan(0));\n`,
      'tests/flaky.test.js': `${HEAD}let tries = 0;\nit('f', () => { tries += 1; expect(tries * v).toBeGreaterThan(2); });\n`,
    });
    p.edit('src/v.js', 'export const v = 2;\n');
    const run = p.cli(['run', '--changed'], { C1B_RATE: '1' });
    expect({ verdict: run.verdict, executed: run.plan.counts.executed }).toEqual({ verdict: 'PASS', executed: 6 });
    const kept = JSON.parse(fs.readFileSync(path.join(p.root, run.runDir, 'summary.json'), 'utf8'));
    expect(kept.flaky).toEqual([expect.objectContaining({ file: 'tests/flaky.test.js', attempts: 2, initial: 'failed' })]);
    const again = p.cli(['plan', '--changed'], { C1B_RATE: '1' });
    expect(statuses(again)).toEqual({ plain: 'cached', env: 'cached', random: 'required', clock: 'required', net: 'required', flaky: 'required' });
    const moved = p.cli(['plan', '--changed'], { C1B_RATE: '2' });
    expect(statuses(moved)).toMatchObject({ plain: 'cached', env: 'required' });
  });

  it('UVE:354 an expensive test and an unstable test stay in every run, the instability is printed, and a final failure fails the run', () => {
    const slow = 'tests/slow.test.js'; const shaky = 'tests/shaky.test.js';
    const p = repo({
      [slow]: `${HEAD}it('s', () => expect(v).toBeTruthy());\n`,
      [shaky]: `${HEAD}let tries = 0;\nit('f', () => { tries += 1; expect(tries).toBeGreaterThan(v); });\n`,
      'tests/plain.test.js': `${HEAD}it('p', () => expect(v).toBeTruthy());\n`,
    });
    const history = path.join(p.root, '.ukit/storage/test-batches/history.json');
    fs.mkdirSync(path.dirname(history), { recursive: true });
    fs.writeFileSync(history, JSON.stringify({ schema: 1, files: { [slow]: { ms: 900000, isolatedPeakMb: 1500 }, [shaky]: { ms: 10, failures: 9 } } }));
    const planned = p.cli(['plan']);
    expect(planned.batches.flatMap((b) => b.files).sort()).toEqual(['tests/plain.test.js', shaky, slow]);
    for (let round = 0; round < 2; round += 1) {
      const r = p.cli(['run']);
      expect(Object.keys(r.fileResults).sort()).toEqual(['tests/plain.test.js', shaky, slow]);
      expect(r.fileResults[slow].passed).toBe(1);
      expect(r.flaky.map((f) => f.file)).toEqual([shaky]);
    }
    p.edit('src/v.js', 'export const v = 50;\n'); // now the unstable test cannot pass within its retries
    const r = p.cli(['run']);
    expect({ status: r.status, verdict: r.verdict, files: r.inventory.files, failed: r.counts.failed }).toEqual({ status: 1, verdict: 'FAIL', files: 3, failed: 1 });
  });
});

const record = JSON.parse(fs.readFileSync('docs/release/evidence/uve-part2-inspection.json', 'utf8'));
const COMMIT = record.state.commit;
const hasCommit = spawnSync('git', ['cat-file', '-e', `${COMMIT}^{commit}`]).status === 0;
const said = (re) => { const hit = record.items.find((i) => re.test(i.quote)); expect(hit, String(re)).toBeTruthy(); return hit.category; };

describe.skipIf(!hasCommit || process.platform === 'win32')('the engine at the inspected commit', () => {
  it('UVE-P2:L008 the repository and engine of the inspected commit are run: what the inspection calls completed works and what it calls partial is missing', () => {
    const old = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'c1b-old-')));
    undo.push(() => fs.rmSync(old, { recursive: true, force: true }));
    const tar = spawnSync('git', ['archive', COMMIT, 'template_project/.claude/ukit', 'native/crates'], { maxBuffer: 256 << 20 });
    expect(spawnSync('tar', ['-x', '-C', old], { input: tar.stdout }).status).toBe(0);
    const p = repo({ 'tests/a.test.js': `${HEAD}it('a', () => expect(v).toBeTruthy());\n`, 'tests/b.test.js': "import { it, expect } from 'vitest';\nit('b', () => expect(1).toBe(1));\n" }, path.join(old, 'template_project/.claude/ukit/index'));
    p.edit('src/v.js', 'export const v = 2;\n');

    // completed: one status per listed test file; partial: no gate, so everything runs and the would-skip is only reported.
    const run = p.cli(['run', '--changed']);
    expect(said(/exactly one status/)).toBe('completed');
    expect(Object.keys(run.plan.files).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(Object.values(run.plan.counts).reduce((a, b) => a + b, 0)).toBe(2);
    expect(said(/No gate file exists yet/)).toBe('partial');
    expect(run.selection).toMatchObject({ gateOpen: false, execute: 2, skipped: 0 });

    // completed: a record counts only with its receipt.
    expect(said(/reusable only with a UVE-written receipt/)).toBe('completed');
    expect(p.cli(['plan', '--changed']).plan.files['tests/a.test.js'].status).toBe('cached');
    for (const f of p.evidence()) { const e = JSON.parse(fs.readFileSync(f, 'utf8')); expect(e.receipt).toBeTruthy(); delete e.receipt; fs.writeFileSync(f, JSON.stringify(e)); }
    expect(p.cli(['plan', '--changed']).plan.files['tests/a.test.js'].status).toBe('required');

    // integration gap: a plain run keeps no selection plan.
    expect(said(/records receipts only, not a UVE plan/)).toBe('integration');
    const plain = p.cli(['run']);
    expect(plain.verdict).toBe('PASS'); expect(plain.plan).toBeUndefined();

    // partial: the Rust kernel has no schedule operation there, and has one now.
    expect(said(/no schedule op/)).toBe('partial');
    const rust = (dir) => fs.readdirSync(dir, { recursive: true }).filter((f) => /schedule\.rs$/.test(String(f)));
    expect(rust(path.join(old, 'native/crates'))).toEqual([]);
    expect(rust('native/crates')).not.toEqual([]);
  });
});
