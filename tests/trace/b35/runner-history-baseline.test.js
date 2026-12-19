// @test-size small
// Sol advisor F-a81d7fd8 (batch 35) regression: a failed/errored file's recorded duration is the
// time to FAIL (e.g. a 10 ms import error), never a steady-state sample — recording it poisons the
// ratchet baseline and later real runs "regress" against a bogus fast run. The runner now refuses
// to record durations for failed/errored files; passing files keep recording normally.
import { describe, expect, it } from 'vitest';
import { updateHistory } from '../../../template_project/.claude/ukit/index/test-batches.mjs';

describe('test-batches timing-history hygiene', () => {
  it('a failed or errored file never enters the timing history', () => {
    // updateHistory is pure: it returns the next history and never mutates its input
    const h1 = updateHistory({ files: {} }, [{
      complete: true, files: ['a.test.js'], fileMs: { 'a.test.js': 10 },
      results: [{ id: 'a > suite > t', file: 'a.test.js', outcome: 'error' }],
    }]);
    // no timing entry is the requirement (the failure flag is pre-existing planning metadata)
    expect(h1.files['a.test.js']?.msRuns).toBeUndefined();
    expect(h1.files['a.test.js']?.ms).toBeUndefined();
    expect(h1.files['a.test.js'].failed).toBe(true);
    // a plain failure outcome is refused just the same
    const h2 = updateHistory(h1, [{
      complete: true, files: ['b.test.js'], fileMs: { 'b.test.js': 7 },
      results: [{ id: 'b > suite > t', file: 'b.test.js', outcome: 'failed' }],
    }]);
    expect(h2.files['b.test.js']?.msRuns).toBeUndefined();
    expect(h2.files['a.test.js']?.msRuns).toBeUndefined();
  });

  it('a file-level error entry (no per-test results) is refused too', () => {
    const h = updateHistory({ files: {} }, [{
      complete: true, files: ['c.test.js'], fileMs: { 'c.test.js': 12 }, results: [],
      fileErrors: [{ file: 'c.test.js', message: 'Failed to collect' }],
    }]);
    expect(h.files['c.test.js']?.msRuns).toBeUndefined();
    expect(h.files['c.test.js']?.ms).toBeUndefined();
  });

  it('passing files keep recording durations, so the ratchet baseline stays real', () => {
    const h1 = updateHistory({ files: {} }, [{
      complete: true, files: ['ok.test.js'], fileMs: { 'ok.test.js': 3195 },
      results: [{ id: 'ok > suite > t', file: 'ok.test.js', outcome: 'passed' }],
    }]);
    expect(h1.files['ok.test.js'].msRuns).toEqual([3195]);
    const h2 = updateHistory(h1, [{
      complete: true, files: ['ok.test.js'], fileMs: { 'ok.test.js': 3240 },
      results: [{ id: 'ok > suite > t', file: 'ok.test.js', outcome: 'passed' }],
    }]);
    expect(h2.files['ok.test.js'].msRuns).toEqual([3195, 3240]);
  });
});
