import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { collectLaneStats } from '../../src/diagnostics/laneStats.js';

let tmpDir;
let cacheDir;
const LANES_REL = path.join('.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');

async function writeLanes(lines) {
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.writeFile(path.join(tmpDir, LANES_REL), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
}

function laneEvent(lanes, overrides = {}) {
  return {
    ts: Date.UTC(2026, 8, 20),
    query: 'ab'.repeat(32),
    mode: 'route',
    lanes,
    mergedPaths: ['a.js'],
    merge: 'rrf',
    ...overrides,
  };
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-lane-stats-'));
  cacheDir = path.join(tmpDir, '.ukit', 'storage', 'cache');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('collectLaneStats', () => {
  it('computes per-lane retrievals/hits/exclusive/contribution', async () => {
    await writeLanes([
      laneEvent({ exact: { hits: 2, weightUsed: 1.5 } }),
      laneEvent({ exact: { hits: 1, weightUsed: 0.5 }, symbol: { hits: 3, weightUsed: 1 } }),
    ]);
    const result = await collectLaneStats(tmpDir);
    expect(result.events).toBe(2);
    expect(result.lanes.exact.retrievals).toBe(2);
    expect(result.lanes.exact.totalHits).toBe(3);
    expect(result.lanes.exact.exclusive).toBe(1);
    expect(result.lanes.exact.avgWeight).toBeCloseTo(1.0);
    expect(result.lanes.exact.contribution).toBe(1);
    expect(result.lanes.symbol.retrievals).toBe(1);
    expect(result.lanes.symbol.exclusive).toBe(0);
    expect(result.lanes.symbol.contribution).toBe(0.5);
  });

  it('returns empty:true with zeroed lanes when file is missing', async () => {
    const result = await collectLaneStats(tmpDir);
    expect(result.empty).toBe(true);
    expect(result.events).toBe(0);
    expect(result.lanes).toEqual({});
  });

  it('skips malformed lines without throwing', async () => {
    await fs.mkdir(cacheDir, { recursive: true });
    await fs.writeFile(path.join(tmpDir, LANES_REL),
      'not json\n' + JSON.stringify(laneEvent({ bm25: { hits: 1, weightUsed: 1 } })) + '\n');
    const result = await collectLaneStats(tmpDir);
    expect(result.events).toBe(1);
    expect(result.lanes.bm25.totalHits).toBe(1);
  });
});
