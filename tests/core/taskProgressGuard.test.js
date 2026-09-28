import { describe, it, expect } from 'vitest';
import { checkMilestoneProgress } from '../../src/core/taskProgressGuard.js';

const NOW = Date.parse('2026-09-12T10:30:00+07:00');
const TARGET_FILES = '## Target Files\n\n- src/a.js\n- src/b.js\n';
const REPORT = '## Executor Report\n';

function mkTask(progressLines) {
  return [
    '# TASK-X',
    TARGET_FILES,
    '## Executor Report',
    'Status: PASS',
    '',
    '## Progress',
    ...progressLines,
  ].join('\n');
}

function mkMultiSectionTask(sections) {
  return [
    '# TASK-X',
    TARGET_FILES,
    ...sections.flatMap((section) => ['## Progress', ...section, '## Executor Report', 'Status: PASS']),
  ].join('\n');
}

describe('checkMilestoneProgress', () => {
  it('well-formed Progress history passes', () => {
    const md = mkTask([
      '- 2026-09-12T10:10+07:00 · milestone: red · last-green: none · files: src/a.js · drift: none',
      '- 2026-09-12T10:29+07:00 · milestone: green · last-green: tests/core/x.test.js 6/6 · files: src/a.js,src/b.js · drift: none',
    ]);
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.ok).toBe(true);
    expect(result.violations).toEqual([]);
  });

  it('Executor Report without Progress section reports no-progress', () => {
    const md = REPORT + 'Status: PASS\n';
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ type: 'no-progress' }),
    );
  });

  it('checks a fresh entry in an appended later Progress section', () => {
    const md = [
      '# TASK-014-style',
      TARGET_FILES,
      '## Progress',
      '- 2026-09-12T01:00+07:00 · milestone: old · last-green: none · files: src/a.js · drift: none',
      '## Executor Report',
      'Status: PASS',
      '',
      '## Progress',
      '- 2026-09-12T10:25+07:00 · milestone: fresh · last-green: test 1/1 · files: src/a.js · drift: none',
    ].join('\n');
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result).toEqual({ ok: true, violations: [] });
  });

  it('uses the maximum timestamp across all Progress sections', () => {
    const freshFirst = mkMultiSectionTask([
      ['- 2026-09-12T10:29+07:00 · milestone: fresh · last-green: test 1/1 · files: src/a.js · drift: none'],
      ['- 2026-09-12T10:00+07:00 · milestone: stale · last-green: none · files: src/a.js · drift: none'],
    ]);
    const staleFirst = mkMultiSectionTask([
      ['- 2026-09-12T10:00+07:00 · milestone: stale · last-green: none · files: src/a.js · drift: none'],
      ['- 2026-09-12T10:29+07:00 · milestone: fresh · last-green: test 1/1 · files: src/a.js · drift: none'],
    ]);

    expect(checkMilestoneProgress({ markdown: freshFirst, now: NOW }).ok).toBe(true);
    expect(checkMilestoneProgress({ markdown: staleFirst, now: NOW }).ok).toBe(true);
  });

  it('reports malformed timestamps in a later Progress section', () => {
    const md = mkMultiSectionTask([
      ['- 2026-09-12T10:29+07:00 · milestone: fresh · last-green: test 1/1 · files: src/a.js · drift: none'],
      ['- not-a-date · milestone: broken · last-green: none · files: src/a.js · drift: none'],
    ]);
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({
        type: 'malformed-entry',
        detail: expect.stringContaining('not-a-date'),
      }),
    );
  });

  it('uses the newest timestamp across all sections when every entry is stale', () => {
    const md = mkMultiSectionTask([
      ['- 2026-09-12T09:00+07:00 · milestone: old · last-green: none · files: src/a.js · drift: none'],
      ['- 2026-09-12T10:05+07:00 · milestone: newest-stale · last-green: none · files: src/b.js · drift: none'],
    ]);
    const result = checkMilestoneProgress({ markdown: md, now: NOW });

    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual({
      type: 'stale-milestone',
      detail: 'newest entry is 25 min old; threshold is 10 min',
    });
  });

  it('reports drift from a later Progress section', () => {
    const md = mkMultiSectionTask([
      ['- 2026-09-12T10:29+07:00 · milestone: fresh · last-green: test 1/1 · files: src/c.js · drift: none'],
    ]);
    const result = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ type: 'undeclared-drift' }),
    );
  });

  it('staleness threshold is exactly 2x interval (boundary)', () => {
    const justInside = mkTask([
      '- 2026-09-12T10:20+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
    ]);
    const exactBoundary = checkMilestoneProgress({
      markdown: justInside,
      now: NOW,
      milestoneIntervalMin: 5,
    });
    expect(exactBoundary.ok).toBe(true);

    const oneMinutePast = checkMilestoneProgress({
      markdown: mkTask([
        '- 2026-09-12T10:19+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
      ]),
      now: NOW,
      milestoneIntervalMin: 5,
    });
    expect(oneMinutePast.ok).toBe(false);
    expect(oneMinutePast.violations).toContainEqual(
      expect.objectContaining({ type: 'stale-milestone' }),
    );
  });

  it('out-of-target file with drift: none is undeclared-drift', () => {
    const md = mkTask([
      '- 2026-09-12T10:29+07:00 · milestone: green · last-green: x 1/1 · files: src/c.js · drift: none',
    ]);
    const r = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(r.ok).toBe(false);
    expect(r.violations).toContainEqual(
      expect.objectContaining({ type: 'undeclared-drift' }),
    );

    const mdWithReason = mkTask([
      '- 2026-09-12T10:29+07:00 · milestone: green · last-green: x 1/1 · files: src/c.js · drift: reviewer asked for helper extraction',
    ]);
    const r2 = checkMilestoneProgress({ markdown: mdWithReason, now: NOW });
    expect(r2.ok).toBe(true);
  });

  it('unparseable Progress timestamp yields malformed-entry without throwing', () => {
    const md = mkTask([
      '- not-a-date · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
      '- 2026-09-12T10:29+07:00 · milestone: verify · last-green: x 2/2 · files: src/a.js · drift: none',
    ]);
    let result;
    expect(() => {
      result = checkMilestoneProgress({ markdown: md, now: NOW });
    }).not.toThrow();
    expect(result.ok).toBe(false);
    expect(result.violations).toContainEqual(
      expect.objectContaining({ type: 'malformed-entry' }),
    );
  });

  it('newest entry is max timestamp, not last line', () => {
    const md = mkTask([
      '- 2026-09-12T10:29+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
      '- 2026-09-12T10:00+07:00 · milestone: red · last-green: none · files: src/a.js · drift: none',
    ]);
    const r = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(r.ok).toBe(true);

    const reversedStale = mkTask([
      '- 2026-09-12T10:00+07:00 · milestone: red · last-green: none · files: src/a.js · drift: none',
      '- 2026-09-12T10:18+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
    ]);
    const r2 = checkMilestoneProgress({
      markdown: reversedStale,
      now: NOW,
      milestoneIntervalMin: 5,
    });
    expect(r2.ok).toBe(false);
    expect(r2.violations).toContainEqual(
      expect.objectContaining({ type: 'stale-milestone' }),
    );
  });

  it('future timestamp >1 interval ahead is flagged, not silently fresh (C91-025)', () => {
    // W2-C7: newestTs in the future yields negative age, which without a clamp
    // never fires staleness. Rule: >1 milestone interval in the future counts
    // as stale-milestone.
    const md = mkTask([
      '- 2026-09-12T10:40+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
    ]);
    const r = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(r.ok).toBe(false);
    expect(r.violations).toContainEqual(
      expect.objectContaining({ type: 'stale-milestone' }),
    );
  });

  it('past vs future symmetry: now-30min stale, now+30min not treated as fresh (C91-025)', () => {
    const past = mkTask([
      '- 2026-09-12T10:00+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
    ]);
    const pastResult = checkMilestoneProgress({ markdown: past, now: NOW });
    expect(pastResult.ok).toBe(false);
    expect(pastResult.violations).toContainEqual(
      expect.objectContaining({ type: 'stale-milestone' }),
    );

    const future = mkTask([
      '- 2026-09-12T11:00+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
    ]);
    const futureResult = checkMilestoneProgress({ markdown: future, now: NOW });
    expect(futureResult.ok).toBe(false);
    expect(futureResult.violations).toContainEqual(
      expect.objectContaining({ type: 'stale-milestone' }),
    );
  });

  it('future timestamp inside one interval is tolerated clock skew (C91-025)', () => {
    const md = mkTask([
      '- 2026-09-12T10:32+07:00 · milestone: green · last-green: x 1/1 · files: src/a.js · drift: none',
    ]);
    const r = checkMilestoneProgress({ markdown: md, now: NOW });
    expect(r.ok).toBe(true);
  });

});
