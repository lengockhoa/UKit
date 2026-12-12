// @test-size small
// V5-04 sequential batching under constrained RAM: equivalent required cases across worker counts and reliable failure.
import { describe, expect, it } from 'vitest';
import { aggregate, classifyFailure, EXIT } from '../../template_project/.claude/ukit/index/test-batches.mjs';

const ids = ['a > t1', 'a > t2', 'b > t1', 'c > t1'];
const inventory = { files: ['a.test.js', 'b.test.js', 'c.test.js'], ids };
const batches = [{ index: 1, files: ['a.test.js'] }, { index: 2, files: ['b.test.js'] }, { index: 3, files: ['c.test.js'] }];
const ok = (index, file, tests) => ({ index, files: [file], complete: true, peakRss: 100 * 1048576, results: tests.map((id) => ({ id, outcome: 'passed' })), fileErrors: [] });
const allDone = () => [ok(1, 'a.test.js', ['a > t1', 'a > t2']), ok(2, 'b.test.js', ['b > t1']), ok(3, 'c.test.js', ['c > t1'])];
const killed = (index, file, signal = 'SIGKILL') => ({ index, files: [file], complete: false, failureKind: classifyFailure({ signal }), error: `signal ${signal}`, results: [], fileErrors: [] });

describe('V5-04 equivalent required cases across worker counts', () => {
  // V5-04 #381
  it('one worker and eight workers over the same inventory account for the same required cases and the same PASS verdict', () => {
    const one = aggregate({ inventory, batches, batchResults: allDone(), workers: 1 });
    const eight = aggregate({ inventory, batches, batchResults: allDone().reverse(), workers: 8 });
    expect(one.verdict).toBe('PASS');
    expect(eight.verdict).toBe('PASS');
    expect(eight.workers).toBe(8);
    expect(eight.counts).toEqual(one.counts);
    expect(eight.reported).toBe(4);
    expect(eight.inventory).toEqual(one.inventory);
    expect(eight.unaccounted).toEqual([]);
  });

  // V5-04 #381
  it('a missing required case makes both worker counts INCOMPLETE with the exact unaccounted id', () => {
    const partial = () => [ok(1, 'a.test.js', ['a > t1']), ok(2, 'b.test.js', ['b > t1']), ok(3, 'c.test.js', ['c > t1'])];
    for (const workers of [1, 4, 8]) {
      const s = aggregate({ inventory, batches, batchResults: partial(), workers });
      expect(s.verdict).toBe('INCOMPLETE');
      expect(s.unaccounted).toEqual(['a > t2']);
    }
  });
});

describe('V5-04 reliable failure when RAM is exhausted', () => {
  // V5-04 #381
  it('a batch killed by SIGKILL is classified as suspected resource exhaustion', () => {
    expect(classifyFailure({ signal: 'SIGKILL' })).toBe('killed-resource-exhaustion-suspected');
    expect(classifyFailure({ code: 137 })).toBe('killed-resource-exhaustion-suspected');
    expect(classifyFailure({ signal: 'SIGSEGV' })).toBe('killed-SIGSEGV');
    expect(classifyFailure({ timedOut: true, signal: 'SIGKILL' })).toBe('timeout');
  });

  // V5-04 #381
  it('an OOM-killed batch is never PASS even though every other batch passed, and its files stay unaccounted for', () => {
    const results = [ok(1, 'a.test.js', ['a > t1', 'a > t2']), killed(2, 'b.test.js'), ok(3, 'c.test.js', ['c > t1'])];
    const s = aggregate({ inventory, batches, batchResults: results });
    expect(s.verdict).toBe('INCOMPLETE');
    expect(s.exitCode).toBe(EXIT.INCOMPLETE);
    expect(s.batches.incomplete).toEqual([2]);
    expect(s.unaccounted).toEqual(['b > t1']);
    expect(s.infraFailures).toHaveLength(1);
    expect(s.infraFailures[0]).toMatchObject({ batch: 2, files: ['b.test.js'], kind: 'killed-resource-exhaustion-suspected' });
  });

  // V5-04 #400
  it('a single-file batch that dies for memory says smaller batches cannot fix it and the file is not skipped', () => {
    const s = aggregate({ inventory, batches, batchResults: [ok(1, 'a.test.js', ['a > t1', 'a > t2']), killed(2, 'b.test.js'), ok(3, 'c.test.js', ['c > t1'])] });
    expect(s.infraFailures[0].note).toContain('smaller batches cannot fix this');
    expect(s.infraFailures[0].note).toContain('OS out-of-memory killer');
    expect(s.infraFailures[0].note).toContain('do not skip it');
  });

  // V5-04 #400
  it('the failure reports identically at one and eight workers, and a multi-file batch kill carries no single-file note', () => {
    const run = (workers) => aggregate({ inventory, batches, batchResults: [ok(1, 'a.test.js', ['a > t1', 'a > t2']), killed(2, 'b.test.js'), ok(3, 'c.test.js', ['c > t1'])], workers });
    expect(run(8).verdict).toBe(run(1).verdict);
    expect(run(8).infraFailures).toEqual(run(1).infraFailures);
    const multi = aggregate({ inventory, batches: [{ index: 1, files: ['a.test.js', 'b.test.js'] }], batchResults: [{ index: 1, files: ['a.test.js', 'b.test.js'], complete: false, failureKind: 'killed-resource-exhaustion-suspected', results: [], fileErrors: [] }] });
    expect(multi.infraFailures[0].note).toBeUndefined();
    expect(multi.verdict).toBe('INCOMPLETE');
  });
});
