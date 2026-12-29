// tuning.js — advisory tuning suggestions for the Phase-4 learning loop
// (SPEC C32 §8b).
//
// Reads the learning artifacts already on disk:
//   * lane stats        — via lazy collectLaneStats() over
//                         `.ukit/storage/cache/retriever-lanes.jsonl`
//   * feedback events   — `.ukit/storage/learning/feedback-events.json`
//   * skill accuracy    — `.ukit/storage/learning/skill-accuracy.json`
//
// Contracts:
//   * NEVER THROWS. Missing/malformed inputs → `skipped` entries with a
//     reason, never an exception. Artifact write failure is non-fatal.
//   * ADVISORY ONLY. `learning.tuning.applyMode` is restricted to
//     'manual'|'off'; suggestions are computed and persisted but NOTHING is
//     ever written back to config weights/thresholds (`applied` stays []).
//   * Gated by config `learning?.tuning?.enabled !== false` and
//     `learning?.tuning?.applyMode !== 'off'`.
//
// Output shape (persisted to `.ukit/storage/learning/suggestions.json`,
// tmp+rename):
//   { generatedAt, applied: [], suggestions: [{target, current, suggested,
//     evidence}], skipped: [{target, reason}] }

import fs from 'node:fs/promises';
import path from 'node:path';

import { mergeTunedOverlay } from './tunedOverlay.js';
import { parseHostJson } from '../core/fileOps.js';

const LEARNING_DIR_REL = path.join('.ukit', 'storage', 'learning');
const SUGGESTIONS_REL = path.join(LEARNING_DIR_REL, 'suggestions.json');
const FEEDBACK_EVENTS_REL = path.join(LEARNING_DIR_REL, 'feedback-events.json');
const SKILL_ACCURACY_REL = path.join(LEARNING_DIR_REL, 'skill-accuracy.json');
const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');

const MIN_LANE_EVENTS = 50;
const DOMINANT_CONTRIBUTION = 0.5;
const STARVED_CONTRIBUTION = 0.02;
const WEIGHT_STEP = 0.1;
const WEIGHT_MIN = 0.1;
const WEIGHT_MAX = 2.0;
const MIN_REPEAT_STALLS = 10;

const DEFAULT_WEIGHTS = { exact: 1.0, symbol: 1.2, bm25: 0.8, semantic: 1.0, vector: 0.6 };
const DEFAULT_DEBUG_LOOP_THRESHOLD = 2;

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

async function readJson(filePath) {
  try {
    return parseHostJson(await fs.readFile(filePath, 'utf8'));
  } catch {
    return null;
  }
}

async function writeArtifact(filePath, result) {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.suggestions-${process.pid}-${Math.random().toString(16).slice(2)}.tmp`);
  try {
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(result, null, 2));
    await fs.rename(tmp, filePath);
  } catch {
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

async function tuningEnabled(config) {
  const tuning = config?.learning?.tuning;
  if (tuning?.enabled === false) return 'learning.tuning.enabled=false';
  if (tuning?.applyMode === 'off') return "learning.tuning.applyMode='off'";
  return null;
}

function laneWeightSuggestions(laneStats, weights, suggestions, skipped) {
  if (!laneStats || laneStats.empty || !isObject(laneStats.lanes)) {
    skipped.push({ target: 'codeIntel.retriever.weights.*', reason: 'no retriever-lanes.jsonl data' });
    return;
  }
  if ((laneStats.events ?? 0) < MIN_LANE_EVENTS) {
    skipped.push({
      target: 'codeIntel.retriever.weights.*',
      reason: `insufficient lane events (${laneStats.events ?? 0} < ${MIN_LANE_EVENTS})`,
    });
    return;
  }
  const lanes = Object.entries(laneStats.lanes);
  const dominant = lanes.filter(([, b]) => (b?.contribution ?? 0) > DOMINANT_CONTRIBUTION);
  const starved = lanes.filter(([, b]) => (b?.contribution ?? 0) < STARVED_CONTRIBUTION);
  if (dominant.length === 0 || starved.length === 0) {
    skipped.push({
      target: 'codeIntel.retriever.weights.*',
      reason: 'no dominant+starved lane pair',
    });
    return;
  }
  for (const [lane, bucket] of starved) {
    const current = typeof weights[lane] === 'number' ? weights[lane] : (DEFAULT_WEIGHTS[lane] ?? 1.0);
    suggestions.push({
      target: `codeIntel.retriever.weights.${lane}`,
      current,
      suggested: round1(clamp(current - WEIGHT_STEP, WEIGHT_MIN, WEIGHT_MAX)),
      evidence: {
        events: laneStats.events,
        contribution: bucket.contribution,
        reason: `lane contribution ${bucket.contribution.toFixed(3)} < ${STARVED_CONTRIBUTION} while another lane dominates — step weight down`,
      },
    });
  }
  for (const [lane, bucket] of dominant) {
    const current = typeof weights[lane] === 'number' ? weights[lane] : (DEFAULT_WEIGHTS[lane] ?? 1.0);
    suggestions.push({
      target: `codeIntel.retriever.weights.${lane}`,
      current,
      suggested: round1(clamp(current + WEIGHT_STEP, WEIGHT_MIN, WEIGHT_MAX)),
      evidence: {
        events: laneStats.events,
        contribution: bucket.contribution,
        reason: `lane contribution ${bucket.contribution.toFixed(3)} > ${DOMINANT_CONTRIBUTION} — step weight up`,
      },
    });
  }
}

function escalationSuggestion(feedbackEvents, debugLoopThreshold, suggestions, skipped) {
  const target = 'orchestration.escalation.debugLoopThreshold';
  if (!isObject(feedbackEvents)) {
    skipped.push({ target, reason: 'no feedback-events.json artifact' });
    return;
  }
  const stalls = feedbackEvents.byKind?.['repeat-stall']
    ?? (Array.isArray(feedbackEvents.events)
      ? feedbackEvents.events.filter((e) => e?.kind === 'repeat-stall').length
      : 0);
  if (stalls < MIN_REPEAT_STALLS) {
    skipped.push({ target, reason: `repeat-stall events ${stalls} < ${MIN_REPEAT_STALLS}` });
    return;
  }
  const current = typeof debugLoopThreshold === 'number' ? debugLoopThreshold : DEFAULT_DEBUG_LOOP_THRESHOLD;
  suggestions.push({
    target,
    current,
    suggested: Math.max(1, current - 1),
    evidence: {
      repeatStalls: stalls,
      reason: `${stalls} repeat-stall events >= ${MIN_REPEAT_STALLS} — lower escalation threshold one step (min 1)`,
    },
  });
}

/**
 * Compute advisory tuning suggestions and persist them to
 * `.ukit/storage/learning/suggestions.json` (tmp+rename). Never applies
 * anything; never throws.
 *
 * @param {string} projectRoot repository root containing `.ukit/storage/`.
 * @returns {Promise<{generatedAt: string, applied: Array,
 *   suggestions: Array<object>, skipped: Array<{target: string, reason: string}>}>}
 */
export async function computeTuningSuggestions(projectRoot) {
  const result = {
    generatedAt: new Date().toISOString(),
    applied: [],
    suggestions: [],
    skipped: [],
  };
  try {
    const config = await readJson(path.join(projectRoot, CONFIG_REL));
    const disabledReason = await tuningEnabled(config);
    if (disabledReason) {
      result.skipped.push({ target: 'learning.tuning', reason: `tuning disabled (${disabledReason})` });
      await writeArtifact(path.join(projectRoot, SUGGESTIONS_REL), result);
      return result;
    }

    let laneStats = null;
    try {
      const mod = await import('../diagnostics/laneStats.js');
      if (typeof mod?.collectLaneStats === 'function') {
        laneStats = await mod.collectLaneStats(projectRoot);
      }
    } catch {
      laneStats = null;
    }

    const feedbackEvents = await readJson(path.join(projectRoot, FEEDBACK_EVENTS_REL));
    const skillAccuracy = await readJson(path.join(projectRoot, SKILL_ACCURACY_REL));
    if (!isObject(skillAccuracy)) {
      result.skipped.push({ target: 'skills.*', reason: 'no skill-accuracy.json artifact' });
    }

    // W3-F2: suggestions must ratchet off the effective (overlay-applied)
    // value — merging tuned.json mirrors what inspectRuntimeConfig feeds the
    // runtime. In non-'auto' modes mergeTunedOverlay returns the raw config.
    const effectiveConfig = await mergeTunedOverlay(projectRoot, config ?? {});
    const weights = isObject(effectiveConfig?.codeIntel?.retriever?.weights)
      ? effectiveConfig.codeIntel.retriever.weights
      : DEFAULT_WEIGHTS;
    const debugLoopThreshold = effectiveConfig?.orchestration?.escalation?.debugLoopThreshold;

    laneWeightSuggestions(laneStats, weights, result.suggestions, result.skipped);
    escalationSuggestion(feedbackEvents, debugLoopThreshold, result.suggestions, result.skipped);
  } catch (error) {
    result.skipped.push({ target: 'learning.tuning', reason: error?.message ?? String(error) });
  }

  await writeArtifact(path.join(projectRoot, SUGGESTIONS_REL), result);
  return result;
}
