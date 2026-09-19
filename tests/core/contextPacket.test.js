import { describe, expect, it } from 'vitest';
import { addEvidence, createPacket, packetToText, validatePacket } from '../../src/core/codeintel/packet.js';

describe('Context Packet v1', () => {
  it('createPacket produces schema-complete packet (all §5 keys, version:1)', () => {
    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 2000 } });
    expect(packet.version).toBe(1);
    for (const key of ['version', 'repo', 'snapshot', 'task_type', 'freshness', 'budget', 'anchors', 'evidence', 'relations', 'tests', 'memory', 'omitted', 'next_actions']) {
      expect(packet).toHaveProperty(key);
    }
    expect(Array.isArray(packet.evidence)).toBe(true);
    expect(packet.budget.requested).toBe(2000);
    expect(packet.budget.used).toBe(0);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('validatePacket flags missing snapshot/version and non-array evidence', () => {
    const empty = validatePacket({});
    expect(empty.ok).toBe(false);
    expect(empty.errors.length).toBeGreaterThanOrEqual(2);
    expect(empty.errors.join(' ')).toMatch(/version/);
    expect(empty.errors.join(' ')).toMatch(/snapshot/);

    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 2000 } });
    delete packet.snapshot;
    const missingSnap = validatePacket(packet);
    expect(missingSnap.ok).toBe(false);
    expect(missingSnap.errors.join(' ')).toMatch(/snapshot/);

    const badEvidence = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 2000 } });
    badEvidence.evidence = 'not-an-array';
    const res = validatePacket(badEvidence);
    expect(res.ok).toBe(false);
    expect(res.errors.join(' ')).toMatch(/evidence/);
  });

  it('addEvidence rejects evidence without level|source|why', () => {
    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 2000 } });
    expect(() => addEvidence(packet, { level: 'L1' })).toThrow();
    expect(packet.evidence).toHaveLength(0);

    addEvidence(packet, { level: 'L1', source: 'index', why: 'matched symbol', path: 'src/x.js', excerpt: 'foo' });
    expect(packet.evidence).toHaveLength(1);
    expect(validatePacket(packet).ok).toBe(true);
  });

  it('packetToText renders ## Anchors / ## Evidence / ## Omitted incl. freshness stale flag', () => {
    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 2000 } });
    packet.freshness.stale = true;
    packet.anchors.push({ path: 'src/a.js', line: 12, symbol: 'foo' });
    addEvidence(packet, { level: 'L1', source: 'index', path: 'src/a.js', why: 'anchor match', excerpt: 'const foo = 1' });
    addEvidence(packet, { level: 'L2', source: 'file', path: 'src/b.js', why: 'imported by a', excerpt: 'import a' });
    packet.omitted.push({ what: 'graph evidence', why: 'provider unavailable' });

    const text = packetToText(packet);
    expect(text).toContain('## Anchors');
    expect(text).toContain('## Evidence');
    expect(text).toContain('## Omitted');
    expect(text).toContain('stale: true');
    expect(text).toContain('src/a.js');
    expect(text).toContain('graph evidence');
    // deterministic: same input → same output
    expect(packetToText(packet)).toBe(text);
  });

  it('packetToText renders e.summary line under evidence items (L3 summaries)', () => {
    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'deep_flow', budget: { requested: 4000 } });
    addEvidence(packet, {
      level: 'L3',
      source: 'index',
      path: 'src/a.js',
      why: 'bm25 match',
      summary: 'Alpha module handles routing.',
    });
    addEvidence(packet, { level: 'L3', source: 'index', path: 'src/b.js', why: 'bm25 match' });

    const text = packetToText(packet);
    expect(text).toContain('Alpha module handles routing.');
    const summaryLine = text.split('\n').find((l) => l.includes('Alpha module handles routing.'));
    expect(summaryLine).toMatch(/^\s{2,}/); // indented under the evidence item

    // regression: summary-less packets render byte-identical to pre-summary shape
    const bare = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 2000 } });
    addEvidence(bare, { level: 'L1', source: 'index', path: 'src/x.js', why: 'anchor match' });
    const bareText = packetToText(bare);
    expect(bareText).not.toContain('summary');
    expect(packetToText(bare)).toBe(bareText);
  });
});

describe('packetToText object next_actions (TASK-206)', () => {
  it('renders object next_actions as - [<kind>] <file(s)> — <message>, strings unchanged', () => {
    const packet = createPacket({ repo: '/r', snapshot: 'abc', taskType: 'targeted', budget: { requested: 100 } });
    packet.next_actions.push('ukit index refresh — snapshot stale');
    packet.next_actions.push({ kind: 'diagnostic', file: 'src/broken.js', message: 'SyntaxError: bad', severity: 'error' });
    packet.next_actions.push({ kind: 'stale', files: ['src/a.js', 'src/b.js'], why: 'dirty-since-index' });

    const text = packetToText(packet);
    expect(text).toContain('## Next Actions');
    expect(text).toContain('- ukit index refresh — snapshot stale');
    expect(text).toContain('- [diagnostic] src/broken.js — SyntaxError: bad');
    expect(text).toContain('- [stale] src/a.js, src/b.js — dirty-since-index');
    // mixed next_actions still validate
    expect(validatePacket(packet).ok).toBe(true);
  });
});
