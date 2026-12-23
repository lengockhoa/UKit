// @test-size medium
// Part 2 section 6: "Performance targets must not override correctness." One planted defect in a real project is verified with every
// setting that exists to make a run faster or lighter. A setting may change order, grouping and time, never what has to run or the verdict.
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseArgs } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { failingFiles, makeRepo, required, NATIVE } from './l2-project.mjs';

const BROKEN = ['capacity', 'invoice', 'manday', 'payroll'].map((n) => `tests/${n}.test.js`);
const CONF = '.ukit/storage/test-batches.json';
// name: [flags, project file]; low free memory is allowed in all of them, so a busy machine cannot postpone a run
const FAST = {
  'one worker, one file per batch': [['--workers', '1', '--batch-files', '1']],
  'two workers': [['--workers', '2']],
  'everything in one batch': [['--batch-files', '500', '--batch-size', '5000']],
  'tiny batches by cases': [['--batch-size', '1']],
  'persistent workers with fixture affinity': [['--persistent-workers', '--fixture-affinity']],
  'fresh workers without affinity': [['--no-persistent-workers', '--no-fixture-affinity']],
  'oversized files split': [['--split-oversized', '--batch-size', '1']],
  'focus on an unrelated folder': [['--focus', 'tests/colour.test.js']],
  'low heavy limit': [['--heavy-mb', '1']],
  'the same choices in the project file': [[], { workers: 2, batchFiles: 3, batchCases: 2, persistentWorkers: false, fixtureAffinity: false, splitOversized: true, heavyMb: 1 }],
};

describe.skipIf(!NATIVE)('UVE part 2: no performance setting overrides correctness', () => {
  let p; let must; const r = {};
  const set = (o) => p.write(CONF, JSON.stringify({ criticalFreeMb: 0, ...o }));
  const at = async (flags, conf = {}) => {
    set(conf); const plan = (await p.cli(['plan', '--changed', ...flags])).json.plan; const run = await p.cli(['run', '--changed', ...flags]);
    const missing = (run.json.uveProblems ?? []).filter((x) => !['failed', 'invalid-batch-exit'].includes(x.kind)).map((x) => x.file); const n = run.json.counts ?? {}; // a passing file next to a failing one ran, it only leaves no evidence; every test file here holds one case
    return { need: required(plan), missing, cases: (n.passed ?? 0) + (n.failed ?? 0), failing: failingFiles(run.json), verdict: run.json.verdict, status: run.status, json: run.json };
  };
  beforeAll(async () => {
    p = await makeRepo(); await p.edit('src/domain/manday.js', p.read('src/domain/manday.js').replace('hours / HOURS', 'hours * HOURS'));
    must = required((await p.cli(['plan', '--changed'])).json.plan);
    for (const [name, [flags, conf]] of Object.entries(FAST)) r[name] = await at(flags, conf);
    r.failFast = await at(['--fail-fast', '--batch-files', '1']);
    r.noTime = await at(['--timeout-ms', '1']);
    r.noMemory = await at(['--critical-free-mb', '999999999'], { lowMemWaitMs: 0 });
  }, 600_000);
  afterAll(() => p?.cleanup());

  it('UVE-P2:L216 with every speed setting the same tests stay required, all of them are executed, and the defect is found in all four places', () => {
    expect(must).toEqual(expect.arrayContaining(BROKEN));
    for (const name of Object.keys(FAST)) {
      const x = r[name]; expect(x.need, name).toEqual(must); expect([x.missing, x.cases], name).toEqual([[], must.length]);
      expect(x.failing, name).toEqual(BROKEN); expect([x.verdict, x.status], name).toEqual(['FAIL', 1]);
    }
  });
  it('UVE-P2:L216 stopping early, a time limit or a memory limit may leave tests out, but the result then is never a pass and names what did not run', () => {
    const f = r.failFast; expect(f.verdict).toBe('FAIL'); expect(f.failing.length).toBeGreaterThan(0); expect(f.failing.length).toBeLessThan(BROKEN.length);
    expect(f.cases).toBeLessThan(must.length); expect(f.missing).toHaveLength(must.length - f.cases); expect(BROKEN.filter((x) => !f.failing.includes(x) && !f.missing.includes(x))).toEqual([]);
    for (const k of ['noTime', 'noMemory']) { expect(r[k].need, k).toEqual(must); expect(r[k].verdict, k).toBe('INCOMPLETE'); expect(r[k].status, k).toBe(2); expect([...r[k].missing].sort(), k).toEqual(must); }
  });
  it('UVE-P2:L216 every option of the command that can change speed or load is part of this comparison', () => {
    const known = [...Object.values(FAST).flatMap(([flags]) => flags.filter((a) => a.startsWith('--'))), '--fail-fast', '--timeout-ms', '--critical-free-mb'];
    // the rest names where, how or what to run, prints more, or adds a check of its own; none of them trades tests for time
    const other = ['--framework', '--root', '--out', '--json', '--guard', '--changed', '--review', '--artifact', '--learn-coverage', '--explain', '--since', '--limit', '--evaluate', '--file-timeout-ms', '--events', '--file', '--python', '--resource-warnings', '--isolated', '--no-isolated'];
    const src = fs.readFileSync(new URL('../../../template_project/.claude/ukit/index/test-batches.mjs', import.meta.url), 'utf8'); const body = src.slice(src.indexOf('export function parseArgs('), src.indexOf('export function', src.indexOf('export function parseArgs(') + 10));
    const all = [...body.matchAll(/case '(--[\w-]+)'/g)].map((m) => m[1]); expect(all.length).toBeGreaterThan(20);
    expect(all.filter((a) => !known.includes(a) && !other.includes(a))).toEqual([]); expect(parseArgs(['run', '--fewer-tests']).errors).toHaveLength(1);
  });
});
