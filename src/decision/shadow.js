/**
 * shadow.js (TASK-004 / M07)
 *
 * Shadow evaluator for the UNIC Decision Agent (SPEC §5 FR-008/FR-009,
 * UNIC_DECISION_SPEC §15). Runs the atomic preflight batch through the
 * decision client, compares answers against the deterministic baseline
 * (decision-table-v2 via buildFallbackPreflight), and emits a REDACTED
 * receipt — decision keys, probability bands, outcome/latency classes,
 * fallback codes, agreement counts. The receipt never carries state text,
 * prompts, source, or secrets.
 *
 * Stage contract (decisionPlane.stage, absence = 'off'):
 *   off             → returns null before any client/transport work (zero cost)
 *   shadow          → receipt only; deterministic policy stays authoritative
 *   canary/default  → receipt + validated preflight bundle; blocked/invalid
 *                     answers degrade to the deterministic fallback bundle
 * `decisionPlane.enabled === false` is the global emergency disable → null.
 *
 * The evaluator never throws: transport outages, malformed responses, and
 * sensitive-state blocks all surface as typed receipt outcomes so the caller
 * can fall back to the deterministic route with one bounded diagnostic.
 */

import { resolveConfigStage } from '../core/runtimeConfig.js';
import { createDecisionClient, resolveCheckpoint } from './client.js';
import { classifyLanguage } from './protocol.js';
import { serializeStatePacket } from './statePacket.js';
import {
  PREFLIGHT_DECISION_KEYS,
  buildPreflightBatch,
  validatePreflightAnswers,
  applyPreflight,
  buildFallbackPreflight,
} from './preflight.js';

function decisionPlane(config) {
  const dp = config?.decisionPlane ?? config ?? {};
  return dp && typeof dp === 'object' ? dp : {};
}

// Confidence → band. Receipts carry bands, never raw volatile probabilities.
function probabilityBand(confidence) {
  if (!Number.isFinite(confidence)) return 'unknown';
  if (confidence < 0.25) return 'low';
  if (confidence < 0.5) return 'moderate';
  if (confidence < 0.75) return 'high';
  return 'very-high';
}

// Normalize an agent answer into the same units as the deterministic baseline
// bundle field it is compared against (score → legend label, capability set
// label → member list, lease label → integer).
function answerBaselineValue(answer, candidateMap) {
  switch (answer.decisionKey) {
    case 'preflight.rigor.v1': {
      const legend = candidateMap?.rigor ?? [];
      return legend[answer.value - 1] ?? null;
    }
    case 'preflight.capabilities.v1':
      return candidateMap?.capabilities?.[answer.value] ?? null;
    case 'preflight.lease.v1':
      return Number(answer.value);
    default:
      return answer.value;
  }
}

function baselineValue(decisionKey, baseline) {
  switch (decisionKey) {
    case 'preflight.execution-lane.v1': return baseline.executionLane;
    case 'preflight.model-role.v1': return baseline.executionModelRole;
    case 'preflight.reasoning-effort.v1': return baseline.reasoningEffort;
    case 'preflight.rigor.v1':
      return typeof baseline.rigor === 'string' ? baseline.rigor.toLowerCase() : baseline.rigor;
    case 'preflight.capabilities.v1': return baseline.activeCapabilities ?? [];
    case 'preflight.verification-depth.v1': return baseline.verificationDepth;
    case 'preflight.lease.v1': return baseline.lease?.granted ?? null;
    default: return undefined;
  }
}

function valuesEqual(a, b) {
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const sa = [...a].map(String).sort();
    const sb = [...b].map(String).sort();
    return sa.every((v, i) => v === sb[i]);
  }
  return a === b;
}

// Per-key agreement of the agent answers with the deterministic baseline.
// Invalid/missing answers count as 'no-answer', never as disagreement.
// Only keys actually asked in the batch are scored — buildPreflightBatch drops
// undecidable questions, and counting them as no-answer would skew the
// agreement signal with questions the agent never saw.
function computeAgreement(answers, baseline, candidateMap, askedKeys = PREFLIGHT_DECISION_KEYS) {
  const agreement = { agree: 0, differ: 0, noAnswer: 0, differingKeys: [] };
  const byKey = new Map(
    (Array.isArray(answers) ? answers : [])
      .filter((a) => a && typeof a.decisionKey === 'string')
      .map((a) => [a.decisionKey, a]),
  );
  for (const key of askedKeys) {
    const answer = byKey.get(key);
    if (!answer || answer.validationStatus !== 'valid') {
      agreement.noAnswer += 1;
      continue;
    }
    const expected = baselineValue(key, baseline);
    const actual = answerBaselineValue(answer, candidateMap);
    if (valuesEqual(actual, expected)) {
      agreement.agree += 1;
    } else {
      agreement.differ += 1;
      agreement.differingKeys.push(key);
    }
  }
  return agreement;
}

// The evaluator consumes the resolved-route (C01) shape. A legacy summary
// (routeSchema stage off) lacks the execution/intent groups — normalize the
// minimal fields so the batch still builds deterministic candidates.
function normalizeRoute(route) {
  if (route?.execution && typeof route.execution === 'object') return route;
  return {
    intent: { kind: route?.intent?.kind ?? null },
    execution: {
      mode: route?.executionMode ?? null,
      rigor: route?.execution?.rigor ?? null,
      riskFloor: route?.riskFloor?.floor ?? null,
      modelTier: route?.execution?.modelTier ?? null,
    },
    capabilityPolicy: route?.capabilityPolicy ?? {},
    evidence: route?.evidence ?? {},
  };
}

/**
 * Run the decision-plane shadow evaluation for one route.
 *
 * @param {{route?: object, config?: object, transport?: Function,
 *          hostCapabilities?: object, env?: object, projectRoot?: string,
 *          homeDir?: string, now?: Function, deadlineMs?: number}} args
 *   transport: fetch-compatible injection point (tests); defaults to fetch.
 *   hostCapabilities: host capability map; defaults to
 *     config.decisionPlane.hostCapabilities ({} when undeclared).
 * @returns {Promise<null|{receipt: object, preflight: object|null}>}
 *   null at stage 'off'/disabled; otherwise the redacted receipt plus the
 *   applied/fallback preflight bundle for canary+ stages (null at shadow).
 */
export async function runShadowDecisions({
  route = {},
  config = {},
  transport,
  hostCapabilities = null,
  env,
  projectRoot,
  homeDir,
  now,
  deadlineMs,
} = {}) {
  const dp = decisionPlane(config);
  const stage = resolveConfigStage({ decisionPlane: dp }, 'decisionPlane.stage');
  // Zero-cost exits first: no client construction, no transport, no batch.
  if (stage === 'off' || dp.enabled === false) return null;

  const hosts = hostCapabilities ?? dp.hostCapabilities ?? {};
  const normalizedRoute = normalizeRoute(route);

  const { batch, candidateMap } = buildPreflightBatch({
    route: normalizedRoute,
    hostCapabilities: hosts,
    config,
  });
  // Reclassify over the same input the client uses (state + question text) so
  // the batch record's checkpoint matches the one the client resolves —
  // classifying state-only can mislabel a multilingual batch as english.
  const questionText = (batch.questions ?? [])
    .map((q) => `${q.decisionKey} ${q.instruction} ${(q.candidates ?? []).join(' ')}`)
    .join(' ');
  const languageClass = classifyLanguage(`${serializeStatePacket(batch.statePacket)} ${questionText}`);
  batch.languageClass = languageClass;
  batch.checkpoint = resolveCheckpoint(languageClass, config);
  if (Number.isFinite(deadlineMs)) batch.deadlineMs = deadlineMs;

  const baseline = buildFallbackPreflight({
    route: normalizedRoute,
    hostCapabilities: hosts,
    config,
  });

  const client = createDecisionClient({
    config,
    transport,
    now,
    projectRoot,
    homeDir,
    env,
  });

  let result;
  try {
    result = await client.requestBatch(batch);
  } catch {
    // The client never throws for transport-level failures; anything that
    // still escapes is an internal fault — same bounded fallback shape.
    result = { status: 'unavailable', fallbackCode: 'shadow-error', answers: [] };
  }
  const answers = Array.isArray(result?.answers) ? result.answers : [];

  const probabilityBands = {};
  for (const answer of answers) {
    // Only canonical keys land in the receipt — model-authored unknown
    // tool-call names must never become receipt keys (they ride
    // routeSummary.decisionPlane into printed diagnostics).
    if (typeof answer?.decisionKey === 'string' && PREFLIGHT_DECISION_KEYS.includes(answer.decisionKey)) {
      probabilityBands[answer.decisionKey] = probabilityBand(answer.confidence);
    }
  }
  for (const key of PREFLIGHT_DECISION_KEYS) {
    if (!(key in probabilityBands)) probabilityBands[key] = 'unknown';
  }

  const okOutcomes = new Set(['accepted', 'partial', 'abstained']);
  const outcomeClass = result?.status ?? 'unavailable';
  const receipt = {
    receiptVersion: 1,
    stage,
    batchId: result?.batchId ?? batch.batchId,
    decisionKeys: [...PREFLIGHT_DECISION_KEYS],
    probabilityBands,
    outcomeClass,
    checkpoint: result?.checkpoint ?? batch.checkpoint ?? null,
    latencyClass: result?.latencyClass ?? 'unknown',
    fallbackCode: result?.fallbackCode ?? (okOutcomes.has(outcomeClass) ? null : outcomeClass),
    agreement: computeAgreement(
      answers,
      baseline,
      candidateMap,
      (batch.questions ?? [])
        .map((q) => q?.decisionKey)
        .filter((k) => typeof k === 'string'),
    ),
  };

  // canary/default: validate the answer set cross-field and apply the bundle
  // atomically. A blocked bundle is never half-applied — the deterministic
  // fallback bundle (decision-table-v2) takes its place.
  let preflight = null;
  if (stage === 'canary' || stage === 'default') {
    if (outcomeClass === 'accepted' || outcomeClass === 'partial') {
      const validated = validatePreflightAnswers(answers, {
        hostCapabilities: hosts,
        riskFloor: normalizedRoute?.execution?.riskFloor ?? null,
        candidateMap,
        config,
        batch,
      });
      if (validated.status === 'validated') {
        // No host binding exists at routing time — applyPreflight records the
        // attempt and keeps the bundle 'validated' without acknowledgement.
        const { preflight: applied } = applyPreflight(validated.bundle, {
          host: hosts?.host ?? null,
        });
        preflight = applied;
      } else {
        preflight = buildFallbackPreflight({
          route: normalizedRoute,
          hostCapabilities: hosts,
          config,
        });
      }
    } else {
      preflight = baseline;
    }
  }

  return { receipt, preflight };
}
