import { describe, it, expect } from 'vitest';
import { mapLegacySources } from '../../src/core/memory/migrateMapping.js';

const NOW = 1714000000000;

function makeSources(overrides = {}) {
  return {
    user: {
      rules: ['quality first'],
      preferences: { response_style: 'concise' },
      updatedAt: 1713650000000,
    },
    projects: [{
      id: 'p1',
      file: 'p1.json',
      content: {
        id: 'p1',
        conventions: ['conventional commits'],
        activeRules: ['no console.log'],
        decisions: [{ what: 'Use PostgreSQL', why: 'ACID', when: 1713650000000 }],
        architecture: 'CLI installer',
        techStack: ['node'],
        updatedAt: 1713651000000,
      },
    }],
    sessions: [{
      file: 's1.json',
      session: {
        id: 's1',
        projectId: 'p1',
        startedAt: 1713650000000,
        taskDescription: 'Implement auth',
        outcome: 'done',
        keyActions: ['added register endpoint'],
      },
    }],
    corruptFiles: 0,
    ...overrides,
  };
}

describe('mapLegacySources (SPEC §5 FR-001/FR-003)', () => {
  it('case 1: maps user+project+session sources to records + plan with stable v1-<sha1> ids', () => {
    const { records, plan, skipped } = mapLegacySources(makeSources(), {
      projectId: 'p1', now: NOW, episodeTtlMs: 90 * 24 * 60 * 60 * 1000,
    });
    expect(records.length).toBeGreaterThan(0);
    expect(skipped).toBe(0);
    for (const rec of records) {
      expect(rec.id).toMatch(/^v1-[0-9a-f]{40}$/);
      expect(rec.provenance).toMatch(/^legacy:/);
      expect(rec.source_fingerprint).toMatch(/^[0-9a-f]{40}$/);
    }
    expect(plan.length).toBe(records.length);
    for (const entry of plan) {
      expect(entry.id).toMatch(/^v1-[0-9a-f]{40}$/);
      expect(typeof entry.source).toBe('string');
      expect(entry.action).toBe('add');
      expect(typeof entry.reason).toBe('string');
    }
    const episode = records.find((r) => r.type === 'episode');
    expect(episode.valid_until).toBeGreaterThan(episode.created_at);
  });

  it('case 2: same sources mapped twice with fixed now → deep-equal output', () => {
    const sources = makeSources();
    const opts = { projectId: 'p1', now: NOW, episodeTtlMs: 1000 };
    const a = mapLegacySources(sources, opts);
    const b = mapLegacySources(sources, opts);
    expect(a).toEqual(b);
  });

  it('case 3: tombstoned fingerprint → plan action tombstoned, record excluded', () => {
    const sources = makeSources({ projects: [], sessions: [] });
    const first = mapLegacySources(sources, { projectId: 'p1', now: NOW });
    const victim = first.records[0];
    const second = mapLegacySources(sources, {
      projectId: 'p1',
      now: NOW,
      tombstones: [{ id: victim.id, fingerprint: victim.source_fingerprint }],
    });
    const entry = second.plan.find((p) => p.id === victim.id);
    expect(entry.action).toBe('tombstoned');
    expect(second.records.find((r) => r.id === victim.id)).toBeUndefined();
    expect(second.records.length).toBe(first.records.length - 1);
  });

  it('case 4: legacy project id resolving to a different verified identity → conflict', () => {
    const sources = makeSources({ user: null, sessions: [] });
    const { records, plan, skipped } = mapLegacySources(sources, {
      projectId: 'p1',
      now: NOW,
      resolveProjectId: (legacyId) => (legacyId === 'p1' ? 'prj_other' : null),
    });
    const conflicts = plan.filter((p) => p.action === 'conflict');
    expect(conflicts.length).toBeGreaterThan(0);
    expect(conflicts[0].source).toBe('p1.json');
    expect(records).toHaveLength(0);
    expect(skipped).toBeGreaterThan(0);
  });

  it('case 5: pending candidate → trust_tier candidate, meta.legacyStatus pending, never active', () => {
    const sources = makeSources({
      user: null,
      sessions: [],
      projects: [{
        id: 'p1',
        file: 'p1.json',
        content: {
          patternCandidates: [
            { id: 'pc_1', text: 'retry on flaky', status: 'pending', detectedAt: 1713650000000 },
          ],
          updatedAt: 1713651000000,
        },
      }],
    });
    const { records } = mapLegacySources(sources, { projectId: 'p1', now: NOW });
    expect(records).toHaveLength(1);
    const rec = records[0];
    expect(rec.trust_tier).toBe('candidate');
    expect(rec.meta.legacyStatus).toBe('pending');
    expect(rec.status).not.toBe('active');
  });

  it('case 6: record lacking provenance → legacy-unverified backfill', () => {
    const sources = makeSources({
      user: { preferences: { theme: 'dark' } },
      projects: [],
      sessions: [],
    });
    const { records } = mapLegacySources(sources, { projectId: 'p1', now: NOW });
    expect(records.length).toBeGreaterThan(0);
    for (const rec of records) {
      expect(rec.trust_tier).toBe('legacy-unverified');
    }
  });

  it('case 7: corruptFiles > 0 → counted in skipped, plan notes skip', () => {
    const sources = makeSources({
      corruptFiles: 2,
      corrupt: ['broken1.json', 'broken2.json'],
    });
    const { plan, skipped } = mapLegacySources(sources, { projectId: 'p1', now: NOW });
    expect(skipped).toBe(2);
    const skips = plan.filter((p) => p.action === 'skip');
    expect(skips).toHaveLength(2);
    expect(skips.map((s) => s.source).sort()).toEqual(['broken1.json', 'broken2.json']);
  });
});
