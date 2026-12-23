// What the shipped commands cost at several repository sizes, as recorded by scripts/bench/uve-scale-run.mjs, and what the
// projects of that measurement look like. The record says what was measured, slower than plain vitest or not.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { prepare } from '../../../scripts/bench/uve-scale-run.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const doc = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/release/evidence/v5-b48-l1-scale-run.json'), 'utf8'));
const UVE_STEPS = ['cold-cache', 'warm-unchanged', 'small-change', 'medium-change', 'shared-core-change', 'configuration-change', 'lockfile-change', 'runner-update'];
const at = (size) => doc.results.find((r) => r.cases === size);
const every = (name) => doc.results.map((r) => ({ cases: r.cases, total: r.testFiles, ...r.steps[name] }));

/** A size counts as measured only when both plain runs and every step finished, each step with a PASS that covers all files. */
function complete(r) {
  for (const n of ['plain-vitest', 'plain-vitest-again']) expect(r.steps[n].run.status, `${r.cases} ${n}`).toBe(0);
  for (const n of UVE_STEPS) {
    const s = r.steps[n]; expect([s.verdict, s.error, s.run.status, s.index.status], `${r.cases} ${n}`).toEqual(['PASS', null, 0, 0]);
    expect(s.files.executed + s.files.cached + s.files.unaffected, `${r.cases} ${n}`).toBe(r.testFiles);
    expect(s.casesRun).toBe(s.files.executed * doc.casesPerFile); expect(s.feedbackMs).toBe(s.index.wallMs + s.run.wallMs);
  }
}

describe('recorded sizes', () => {
  const measured = (size) => { expect(at(size).testFiles * doc.casesPerFile).toBe(size); complete(at(size)); };
  it('UVE:381 every step was measured on a project of 1,000 test cases', () => measured(1000));
  it('UVE:382 every step was measured on a project of 5,000 test cases', () => measured(5000));
  it('UVE:383 every step was measured on a project of 10,000 test cases', () => measured(10000));
  it('UVE:384 every step was measured on a project of 25,000 test cases', () => measured(25000));

  it('UVE:390 the cold run starts without evidence and executes every file', () => {
    for (const s of every('cold-cache')) expect(s.files).toEqual({ executed: s.total, cached: 0, unaffected: 0, required: 0 });
  });

  it('UVE:391 the warm run on unchanged inputs executes only the files that read the filesystem themselves', () => {
    for (const s of every('warm-unchanged')) { expect(s.changed).toEqual([]); expect([s.files.executed, s.files.cached]).toEqual([s.total / 10, s.total * 0.9]); }
  });

  it('UVE:392 UVE:393 UVE:394 a change in one module, in three modules with a new export, and in the shared core are three separate measurements that execute more and more', () => {
    for (const r of doc.results) {
      const [small, medium, core] = ['small-change', 'medium-change', 'shared-core-change'].map((n) => r.steps[n]);
      expect([small.changed.length, medium.changed.length, core.changed]).toEqual([1, 3, ['src/core/util0.js']]);
      expect(small.files.executed).toBeGreaterThan(r.testFiles / 10); expect(medium.files.executed).toBeGreaterThan(small.files.executed); expect(core.files.executed).toBeGreaterThan(medium.files.executed);
      expect(core.files.executed).toBeGreaterThan(r.testFiles * 0.9);
    }
  });

  it('UVE:395 configuration, lockfile and runner are changed one at a time, each with its own figures, and each brings back every file', () => {
    for (const r of doc.results) {
      const [config, lock, runner] = ['configuration-change', 'lockfile-change', 'runner-update'].map((n) => r.steps[n]);
      expect([config.changed, lock.changed, runner.changed]).toEqual([['vitest.config.js'], ['package-lock.json'], []]);
      expect([config, lock, runner].map((s) => s.files.executed)).toEqual([r.testFiles, r.testFiles, r.testFiles]);
      expect([config.forcedAll[0], lock.forcedAll[0]]).toEqual([expect.stringContaining('vitest.config.js'), expect.stringContaining('package-lock.json')]);
    }
  });

  it('UVE:396 each run has its wall time, processor seconds, peak memory, disk traffic and number of processes', () => {
    for (const r of doc.results) for (const [n, { run }] of Object.entries(r.steps)) {
      for (const k of ['wallMs', 'cpuS', 'treeRssPeakMB', 'processesSeen', 'processesPeak', 'samples']) expect(run[k], `${r.cases} ${n} ${k}`).toBeGreaterThan(0);
      for (const k of ['diskReadMB', 'diskWrittenMB']) expect(run[k], `${r.cases} ${n} ${k}`).toBeGreaterThanOrEqual(0);
      expect(run.processesSeen).toBeGreaterThanOrEqual(run.processesPeak);
    }
  });

  it('UVE:398 plain vitest over the whole project ran before and after the UVE steps on the same project, and the record keeps the comparison UVE loses', () => {
    for (const r of doc.results) {
      expect([Object.keys(r.steps)[0], Object.keys(r.steps).at(-1)]).toEqual(['plain-vitest', 'plain-vitest-again']);
      const plain = Math.min(r.steps['plain-vitest'].run.wallMs, r.steps['plain-vitest-again'].run.wallMs);
      expect(r.steps['cold-cache'].feedbackMs).toBeGreaterThan(plain); // no speedup is claimed for these very small test files
      for (const s of Object.values(r.steps)) expect(s.run.loadBefore).toBeGreaterThan(0); // the conditions are part of the record
    }
  });
});

describe('the measured projects', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'l1-scale-')); afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));
  it('UVE:389 test files are found by pattern, share a setup module, wait for an asynchronous fixture, load fixture files and run real module code', () => {
    const root = path.join(dir, 'p'); const { gen, read } = prepare(root, 400); const files = fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.js'));
    expect([files.length, gen.files]).toEqual([20, 20]); expect(read('vitest.config.js')).toMatch(/include: \['tests\/\*\*\/\*\.test\.js'\].*setupFiles: \['\.\/tests\/setup\.js'\]/); expect(read('tests/setup.js')).toContain('beforeEach(');
    const text = files.map((f) => read(`tests/${f}`));
    for (const s of text) { expect(s).toMatch(/beforeAll\(async \(\) => \{ await new Promise/); expect(s).toMatch(/fixtures\/f\d+\.json/); expect(s).toMatch(/from '\.\.\/src\/l[345]\//); expect(s.match(/ it\('case/g)).toHaveLength(doc.casesPerFile); }
    expect(text.filter((s) => s.includes('readFileSync')).length).toBe(2); // one in ten reads its fixture itself
  });
});
