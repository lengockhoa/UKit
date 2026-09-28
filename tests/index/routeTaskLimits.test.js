// TASK-001 (SPEC §5 FR-001..FR-003): M01.2' fragment — the execution contract's
// numeric budget fields compiled into an advisory `limits=` route-line segment.
// Emitted only when routing.rigor.stage != 'off'; stage 'off' (absent or
// malformed) keeps the route byte-identical to the pre-change baseline.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  buildRouteSummary,
  deriveCeremonyLimits,
  formatLimitsSegment,
} from '../../src/index/taskRouting.js';
import { buildExecutionContract } from '../../src/core/executionContracts.js';

const RIGOR_SHADOW = { routing: { rigor: { stage: 'shadow' } } };

function routeInput(overrides = {}) {
  return {
    routingContext: {
      taskType: 'simple',
      intentMode: null,
      executionMode: 'local-fix',
      promptText: 'fix the typo in the label',
      lastExplicitUserPromptText: 'fix the typo in the label',
      ...overrides.routingContext,
    },
    ...overrides,
  };
}

describe('deriveCeremonyLimits (FR-001)', () => {
  it('keeps zero-valued budgets from the tiny-fix contract', () => {
    expect(deriveCeremonyLimits(buildExecutionContract('tiny-fix')))
      .toEqual({ maxReadPasses: 0, maxContextPulls: 0 });
  });

  it('returns {} for null, non-object, and budget-less contracts', () => {
    for (const contract of [
      null,
      undefined,
      'contract',
      42,
      {},
      buildExecutionContract('review-release'),
    ]) {
      expect(deriveCeremonyLimits(contract)).toEqual({});
    }
  });

  it('filters non-number values but keeps real zeros', () => {
    expect(deriveCeremonyLimits({ maxReadPasses: '2' })).toEqual({});
    expect(deriveCeremonyLimits({ maxReadPasses: 0 })).toEqual({ maxReadPasses: 0 });
    expect(deriveCeremonyLimits({ maxReadPasses: Number.NaN, maxContextPulls: 1 }))
      .toEqual({ maxContextPulls: 1 });
  });
});

describe('formatLimitsSegment (FR-002)', () => {
  it('prints the full map in fixed reads,ctx,reassess order', () => {
    expect(formatLimitsSegment({
      maxReadPasses: 2,
      maxContextPulls: 1,
      maxReadPassesBeforeReassess: 3,
    })).toBe('limits=reads:2,ctx:1,reassess:3');
  });

  it('returns null for null, non-object, and empty maps', () => {
    for (const limits of [null, undefined, 'limits', 7, {}]) {
      expect(formatLimitsSegment(limits)).toBeNull();
    }
  });

  it('prints zero values and partial maps', () => {
    expect(formatLimitsSegment({ maxReadPasses: 0, maxContextPulls: 0 }))
      .toBe('limits=reads:0,ctx:0');
    expect(formatLimitsSegment({ maxReadPassesBeforeReassess: 3 }))
      .toBe('limits=reassess:3');
  });
});

describe('limits= route-line segment (FR-003)', () => {
  it('emits limits=reads:1,ctx:1 for a local-fix route under rigor shadow', () => {
    const summary = buildRouteSummary(routeInput({ runtimeConfig: RIGOR_SHADOW }));
    expect(summary.line).toContain('limits=reads:1,ctx:1');
  });

  it('emits limits=reassess:3 for a find-cause route under rigor shadow', () => {
    const summary = buildRouteSummary(routeInput({
      routingContext: { executionMode: 'find-cause' },
      runtimeConfig: RIGOR_SHADOW,
    }));
    expect(summary.line).toContain('limits=reassess:3');
    expect(summary.line).not.toContain('reads:');
    expect(summary.line).not.toContain('ctx:');
  });

  it('emits no segment when the contract carries no numeric budget keys', () => {
    const summary = buildRouteSummary(routeInput({
      routingContext: { executionMode: 'review-release' },
      runtimeConfig: RIGOR_SHADOW,
    }));
    expect(summary.line).not.toContain('limits=');
  });

  it('emits no segment when rigor.stage is off or malformed — byte-identical route', () => {
    const baseline = buildRouteSummary(routeInput());
    for (const runtimeConfig of [
      { routing: { rigor: { stage: 'off' } } },
      { routing: { rigor: { stage: 'bogus' } } },
      { routing: { rigor: { stage: 42 } } },
    ]) {
      const summary = buildRouteSummary(routeInput({ runtimeConfig }));
      expect(summary.line).not.toContain('limits=');
      expect(summary).toEqual(baseline);
    }
  });
});
// ─── C92 TASK-C92-008 (case 6): compactRouteSummary gained six persisted
// fields (rigor/fastPath/riskFloor/resumable/decisionShadow/escalationTriggers)
// — the state-size guards must still hold: route-cache.json keeps its
// entry-cap ring + compact single-line JSON, and the added fields stay intact
// inside surviving entries.
describe('C92-A-01 persisted-state caps with the six shared-resolver fields', () => {
  it('a full cache ring still caps at maxEntries and keeps the fields — eviction unchanged', async () => {
    const { compactRouteSummary } = await import(
      '../../template_project/.claude/ukit/index/route-task.mjs'
    );
    const cacheUtils = await import(
      '../../template_project/.claude/ukit/index/cache-utils.mjs'
    );
    const cachePath = path.join(
      await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-route-cache-')),
      'route-cache.json',
    );

    // 40 writes into a ring whose cap is DEFAULT_RECENT_CACHE_MAX_ENTRIES —
    // every entry carries all six fields at fully-populated size. The entry
    // shape is compactRouteCacheState's output — the shared state minus the
    // per-write source/ts keys.
    for (let i = 0; i < 40; i += 1) {
      const { source: _source, ts: _ts, ...cacheState } = {
        requestKey: `route-v3:req-${i}`,
        fingerprint: `routefp-v3:req-${i}`,
        ts: 1700000000000 + i,
        source: 'task-route',
        activeSkills: [],
        routingContext: { adapter: 'codex' },
        routeSummary: compactRouteSummary({
          executionMode: 'local-fix',
          rigor: 'R3',
          fastPath: { eligible: false, suppressed: [], reasons: [], stage: 'default' },
          riskFloor: { floor: 'high-risk', codes: ['security-sensitive', 'shared-impact'] },
          resumable: { stage: 'default', taskBoundary: `boundary-${i}` },
          decisionShadow: { stage: 'default', familyStages: { route: 'default' } },
          escalationTriggers: ['security-sensitive', 'shared-impact'],
        }),
      };
      await cacheUtils.writeRecentCacheEntry(
        cachePath,
        cacheState,
        { maxEntries: cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES },
      );
    }

    const document = await cacheUtils.readRecentCache(cachePath);
    expect(document.entries).toHaveLength(cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES);
    // Ring order unchanged: most-recent requestKey first, oldest evicted.
    expect(document.entries[0].requestKey).toBe('route-v3:req-39');
    expect(document.entries.map((entry) => entry.requestKey)).not.toContain('route-v3:req-0');
    for (const entry of document.entries) {
      expect(entry.routeSummary.riskFloor)
        .toEqual({ floor: 'high-risk', codes: ['security-sensitive', 'shared-impact'] });
    }
    // Cache files stay single-line compact JSON (locked contract).
    const raw = await fs.readFile(cachePath, 'utf8');
    expect(raw).not.toContain('\n');
    await fs.rm(path.dirname(cachePath), { recursive: true, force: true });
  });
});
