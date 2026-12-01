// laneStats.js — retriever lane contribution stats (SPEC C32 §5b).
//
// Reads `.ukit/storage/cache/retriever-lanes.jsonl` emitted by the retriever
// (FR-202b) and rolls up per-lane counters:
//   retrievals   = events where the lane had hits > 0
//   totalHits    = sum of lane hits
//   exclusive    = events where this lane was the SOLE lane with hits > 0
//                  (emitters record per-lane hit counts only, so exclusivity
//                  is approximated rather than per-path recomputed)
//   avgWeight    = mean weightUsed over events that recorded one
//   contribution = retrievals / max(1, events)
//
// Contracts: NEVER THROWS — missing/empty file → `empty: true` + zeroed lanes.

import fs from 'node:fs/promises';
import path from 'node:path';

const LANES_REL = path.join('.ukit', 'storage', 'cache', 'retriever-lanes.jsonl');

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function zeroedResult(extra = {}) {
  return {
    generatedAt: new Date().toISOString(),
    events: 0,
    lanes: {},
    empty: false,
    ...extra,
  };
}

function emptyLaneBucket() {
  return {
    retrievals: 0,
    totalHits: 0,
    exclusive: 0,
    avgWeight: 0,
    contribution: 0,
    _weightSum: 0,
    _weightCount: 0,
  };
}

/**
 * Collect retriever lane contribution stats.
 *
 * @param {string} projectRoot repository root containing `.ukit/storage/`.
 * @param {{ maxEvents?: number }} [options]
 * @returns {Promise<object>} never throws.
 */
export async function collectLaneStats(projectRoot, { maxEvents = 2000 } = {}) {
  const result = zeroedResult();
  try {
    let raw;
    try {
      raw = await fs.readFile(path.join(projectRoot, LANES_REL), 'utf8');
    } catch {
      return { ...result, empty: true };
    }
    const lines = raw.split('\n');
    const events = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const record = JSON.parse(trimmed);
        if (isObject(record) && isObject(record.lanes)) events.push(record);
      } catch {
        // skip malformed line
      }
    }
    if (events.length === 0) {
      return { ...result, empty: true };
    }
    // The log is append-only (oldest first): when over the cap keep the NEWEST rows.
    if (events.length > maxEvents) events.splice(0, events.length - Math.max(0, maxEvents));
    if (events.length === 0) {
      return { ...result, empty: true };
    }
    result.events = events.length;

    for (const event of events) {
      const positive = [];
      for (const [lane, stats] of Object.entries(event.lanes)) {
        if (!isObject(stats)) continue;
        const bucket = result.lanes[lane] ??= emptyLaneBucket();
        const hits = typeof stats.hits === 'number' ? stats.hits : 0;
        if (hits > 0) {
          bucket.retrievals += 1;
          bucket.totalHits += hits;
          positive.push(lane);
        }
        if (typeof stats.weightUsed === 'number') {
          bucket._weightSum += stats.weightUsed;
          bucket._weightCount += 1;
        }
      }
      if (positive.length === 1) {
        result.lanes[positive[0]].exclusive += 1;
      }
    }

    for (const bucket of Object.values(result.lanes)) {
      bucket.avgWeight = bucket._weightCount === 0 ? 0 : bucket._weightSum / bucket._weightCount;
      bucket.contribution = bucket.retrievals / Math.max(1, result.events);
      delete bucket._weightSum;
      delete bucket._weightCount;
    }
  } catch (error) {
    result.error = error?.message ?? String(error);
  }
  return result;
}
