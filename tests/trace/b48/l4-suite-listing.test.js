// `test-batches.mjs run` lists the test files once. It used to start vitest twice for the same file list (evidence freeze or
// UVE plan, then planning) and, with --changed, to import every test file of the project to run one of them.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { ADAPTERS } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';
import { repo } from '../b27/_uve-fixture.js';

let p; let log; let env; const o = {};
const starts = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const lists = () => ({ files: starts().filter((a) => a.includes('list') && a.includes('--filesOnly')).length, cases: starts().filter((a) => a.includes('list') && !a.includes('--filesOnly')).length, versions: starts().filter((a) => a.includes('--version')).length });
const go = async (args, extra = {}) => { fs.rmSync(log, { force: true }); const r = await p.json(args, { ...env, ...extra }); return { status: r.status, body: r.body, lists: lists() }; };
beforeAll(async () => {
  p = await repo({
    'src/v.js': 'export const v = 1;\n', 'src/w.js': 'export const w = 1;\n',
    'tests/a.test.js': "import { it, expect } from 'vitest';\nimport { v } from '../src/v.js';\nit('ta', () => expect(v).toBeGreaterThan(0));\n",
    'tests/b.test.js': "import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nimport { w } from '../src/w.js';\nif (process.env.IMPORTED) fs.appendFileSync(process.env.IMPORTED, 'b\\n');\nit('tb', () => expect(w).toBe(1));\n",
  });
  log = path.join(p.home, 'starts.log'); const spy = path.join(p.home, 'spy.cjs');
  // every vitest main process of the runner records its arguments; LATE adds one more test file after the first listing
  fs.writeFileSync(spy, `const fs=require('fs'),path=require('path');if((process.argv[1]||'').endsWith('vitest.mjs')&&!process.send){fs.appendFileSync(${JSON.stringify(log)},JSON.stringify(process.argv.slice(2))+'\\n');if(process.env.LATE&&process.argv.includes('--filesOnly'))process.on('exit',()=>fs.writeFileSync(path.join(process.cwd(),'tests/late.test.js'),"import { it } from 'vitest';\\nit('late', () => {});\\n"));}\n`);
  env = { NODE_OPTIONS: `--require ${spy}` };
  o.full = await go(['run']); o.evidence = p.evidence().map((e) => JSON.stringify(e.rec).match(/tests\/[ab]\.test\.js/)[0]).sort();
  o.late = await go(['run'], { LATE: '1' }); fs.rmSync(path.join(p.root, 'tests/late.test.js'));
  fs.rmSync(log, { force: true }); o.picked = await p.cli(['run', '--json', '--batch-files', '1', '--', 'tests/a.test.js', 'tests/b.test.js'], env).then((r) => ({ body: JSON.parse(r.stdout) })); o.pickedRuns = starts().filter((a) => a[0] === 'run').map((a) => a.filter((x) => /\.test\.js$/.test(x)));
  p.write('src/v.js', 'export const v = 2;\n'); await p.refresh('src/v.js');
  o.changed = await go(['run', '--changed']); o.changedPlan = o.changed.body.plan?.files ?? {};
  o.later = async () => { p.write('tests/broken.test.js', "import '../src/gone.js';\n"); await p.refresh('tests/broken.test.js'); o.broken = await go(['run']); };
}, 170_000);
afterAll(() => p?.cleanup());

describe('one listing per run', () => {
  it('a full run asks vitest for the file list once and for the case ids once, and accounts every case', () => {
    expect(o.full.lists).toEqual({ files: 1, cases: 1, versions: 1 });
    expect(o.full.body.verdict).toBe('PASS'); expect(o.full.body.counts).toMatchObject({ passed: 2 }); expect(Object.keys(o.full.body.fileResults).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js']);
    expect(o.evidence).toEqual(['tests/a.test.js']); // b writes a file named by an environment variable: its pass is not reusable evidence
  });
  it('a test file that appears after the first listing is still planned and run', () => { expect(Object.keys(o.late.body.fileResults).sort()).toEqual(['tests/a.test.js', 'tests/b.test.js', 'tests/late.test.js']); expect(o.late.body.counts).toMatchObject({ passed: 3 }); });
  it('--changed lists once too', () => { expect(o.changed.body.verdict).toBe('PASS'); expect(o.changed.lists).toEqual({ files: 1, cases: 1, versions: 1 }); expect(o.changedPlan['tests/a.test.js'].status).toBe('executed'); });
  it('files named after -- are split over the batches, and no batch runs the files of another one', () => {
    expect(o.picked.body.verdict).toBe('PASS'); expect(o.picked.body.counts).toMatchObject({ passed: 2 }); expect(o.pickedRuns.sort()).toEqual([['tests/a.test.js'], ['tests/b.test.js']]);
  });
  it('each runner gets its own files and the options of the owner, with the value of a bare option', () => {
    const ctx = (extra) => ({ root: p.root, tmpDir: p.home, pluginDir: p.home, python: 'python3', extra }); const args = (name, extra) => ADAPTERS[name].batchCommand(ctx(extra), ['tests/a.py'], 'r.json').args;
    for (const name of ['vitest', 'jest', 'pytest']) {
      const named = args(name, ['tests/b.py', '--x=1', 'tests/c.py', '-k', 'word', 'tests/d.py']); for (const gone of ['tests/b.py', 'tests/c.py']) expect(named, name).not.toContain(gone);
      for (const kept of ['tests/a.py', '--x=1', '-k', 'word', 'tests/d.py']) expect(named, name).toContain(kept); expect(named.indexOf('word')).toBe(named.indexOf('-k') + 1);
    }
  });
  it('a run that selected some files imports only those while collecting case ids', async () => {
    const tmpDir = fs.mkdtempSync(path.join(p.home, 'd-')); const base = { root: p.root, tmpDir, extra: [] }; const seen = path.join(p.home, 'seen.log'); vi.stubEnv('IMPORTED', seen);
    const known = { version: '2.1.9', files: ['tests/a.test.js', 'tests/b.test.js'] };
    const one = ADAPTERS.vitest.discover({ ...base, universe: known, collectFiles: ['tests/a.test.js'] }); expect(one.tests.map((t) => t.id)).toEqual(['tests/a.test.js > ta']); expect(one.files).toEqual(known.files); expect(fs.existsSync(seen)).toBe(false);
    const all = ADAPTERS.vitest.discover({ ...base, universe: known }); expect(all.tests.map((t) => t.file).sort()).toEqual(known.files); expect(fs.existsSync(seen)).toBe(true); vi.unstubAllEnvs();
  }, 60_000);
  it('a test file that cannot be imported fails the run; it is not lost with the shorter listing', async () => { await o.later(); expect(o.broken.status).not.toBe(0); expect(o.broken.body.verdict).not.toBe('PASS'); expect(JSON.stringify(o.broken.body)).toContain('tests/broken.test.js'); expect(o.broken.lists.cases).toBe(1); /* the listing that failed is not started again */ }, 60_000);
});
