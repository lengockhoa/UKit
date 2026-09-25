// src/decision/runtimeDecide.js — pure (no I/O, no config of its own).
// C65 G3-FR03/FR04 — registered semantic decisions + bounded fallback.
//
// createRuntimeDecider({ client, registry?, confidenceFloor?, now? }) produces
// the `decideFn` runtimeScheduler expects: one ambiguous classified item →
// exactly one client.requestBatch → TypedDecision, or a typed conservative
// Fallback on every failure mode. The gateway is contacted ONLY for items
// classified 'model_decision' with a registered decisionKey — known signals
// never reach the model.
//
// Fallback contract (SPEC §4, frozen):
//   { decidedBy:'fallback', code:
//     'timeout'|'invalid'|'unavailable'|'low_confidence'|'abstained',
//     action: <conservative per decisionKey> }
// Fallback NEVER auto-approves a retry or an escalation-to-action and never
// throws.

import {
  createDecisionRegistry,
  DECISION_REGISTRY,
} from './registry.js';

const DEFAULT_CONFIDENCE_FLOOR = 0.6;

/**
 * Registered runtime.*.v1 semantic decisions (G3-FR03). Each entry conforms
 * to validateEntry/DECISION_KEY_PATTERN; `instruction`/`candidates` ride
 * along as entry metadata so the decider can build the wire question without
 * a second source of truth. All ship at rolloutStage 'off'.
 */
export const RUNTIME_DECISIONS = Object.freeze([
  {
    decisionKey: 'runtime.stall_action.v1',
    schemaVersion: 1,
    family: 'runtime',
    owner: 'runtimeScheduler',
    kind: 'choice',
    description: 'Action for an ambiguous stalled/timeout observation without explicit spec policy.',
    candidatePolicy: 'conservative-stall-actions',
    hardConstraints: ['no-auto-kill'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'frozen-conservative-fallback',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    cacheSensitivity: 'none',
    instruction:
      'A runtime operation reported a stalled or timeout observation with no explicit spec policy. Choose the next action.',
    candidates: ['continue_observe', 'request_nudge', 'escalate'],
  },
  {
    decisionKey: 'runtime.wake_needed.v1',
    schemaVersion: 1,
    family: 'runtime',
    owner: 'runtimeScheduler',
    kind: 'choice',
    description: 'Whether an ambiguous runtime event needs to wake a host/human, from an unparseable or unknown payload.',
    candidatePolicy: 'conservative-wake-actions',
    hardConstraints: ['no-silent-drop'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'frozen-conservative-fallback',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    cacheSensitivity: 'none',
    instruction:
      'A runtime event arrived with an unparseable or unrecognized payload. Decide whether to keep observing or escalate.',
    candidates: ['continue_observe', 'escalate'],
  },
  {
    decisionKey: 'runtime.safe_retry.v1',
    schemaVersion: 1,
    family: 'runtime',
    owner: 'runtimeScheduler',
    kind: 'choice',
    description: 'Whether an ambiguous failure-adjacent event is safe to retry within registered bounds.',
    candidatePolicy: 'conservative-retry-actions',
    hardConstraints: ['no-auto-retry-approval'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'frozen-conservative-fallback',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    cacheSensitivity: 'none',
    instruction:
      'A runtime event may warrant a retry but no deterministic policy covers it. Decide conservatively.',
    candidates: ['retry', 'no_retry', 'escalate'],
  },
]);

// Decision→fallback action map (frozen, SPEC §4). Fallbacks are conservative:
// a stall keeps observing (never auto-kills), an unknown retry does not retry,
// an ambiguous wake escalates to a human boundary.
const FALLBACK_ACTIONS = Object.freeze({
  'runtime.stall_action.v1': 'continue_observe',
  'runtime.wake_needed.v1': 'escalate',
  'runtime.safe_retry.v1': 'no_retry',
});

// Batch-level statuses → fallback codes. 'abstained' stays distinct so
// shadow-agreement telemetry can separate model-refusal from transport
// failure; everything else folds into the nearest conservative class.
const STATUS_CODES = Object.freeze({
  timeout: 'timeout',
  invalid: 'invalid',
  abstained: 'abstained',
  unavailable: 'unavailable',
  unsupported: 'unavailable',
  'blocked-sensitive': 'invalid',
});

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function fallback(code, action) {
  return { decidedBy: 'fallback', code, action };
}

function fallbackActionFor(decisionKey) {
  return FALLBACK_ACTIONS[decisionKey] ?? 'escalate';
}

function resolveFloor(confidenceFloor, decisionKey) {
  if (isPlainObject(confidenceFloor)) {
    const perKey = confidenceFloor[decisionKey];
    return Number.isFinite(perKey) ? perKey : DEFAULT_CONFIDENCE_FLOOR;
  }
  return Number.isFinite(confidenceFloor) ? confidenceFloor : DEFAULT_CONFIDENCE_FLOOR;
}

// Minimal state packet — only the fields the model needs; the full event
// payload stays out of the request (budget + sensitive-value gates live in
// the client).
function buildStatePacket(item) {
  return {
    stateVersion: 1,
    decisionKey: item.decisionKey ?? null,
    reason: item.reason ?? null,
    eventType: item.event?.eventType ?? item.eventType ?? null,
  };
}

function buildQuestion(item, entry) {
  return {
    decisionKey: entry.decisionKey,
    schemaVersion: entry.schemaVersion ?? 1,
    kind: entry.kind,
    instruction:
      typeof entry.instruction === 'string' && entry.instruction.length > 0
        ? entry.instruction
        : `Decide ${entry.decisionKey} for the described runtime event.`,
    candidates: Array.isArray(entry.candidates) ? entry.candidates : [],
  };
}

/**
 * @param {{client: {requestBatch: Function}, registry?: object,
 *          confidenceFloor?: number|object, now?: Function}} options
 *   registry: defaults to DECISION_REGISTRY composed with RUNTIME_DECISIONS —
 *   the shipped catalog is frozen, so composition copies, never mutates.
 * @returns {{decide: (item: object) => Promise<object>}}
 */
export function createRuntimeDecider({
  client,
  registry,
  confidenceFloor,
  now = () => Date.now(),
} = {}) {
  const resolvedRegistry =
    registry ?? createDecisionRegistry([...DECISION_REGISTRY, ...RUNTIME_DECISIONS]);
  void now; // injectable for parity with client/scheduler; no clock use yet.

  async function decide(item) {
    if (!isPlainObject(item)) {
      return fallback('invalid', 'escalate');
    }
    // Only 'model_decision' items reach the gateway — known local signals are
    // decided upstream by runtimeFilter and pass through untouched.
    if (item.action !== 'model_decision') {
      return item;
    }
    const decisionKey = item.decisionKey;
    const conservative = fallbackActionFor(decisionKey);
    const entry =
      typeof decisionKey === 'string' ? resolvedRegistry.getDecision(decisionKey) : null;
    if (!entry) {
      // Unregistered/unknown key — never send an unregistered question to the
      // gateway; conservative fallback instead.
      return fallback('invalid', conservative);
    }

    let result;
    try {
      result = await client.requestBatch({
        batchId: item.batchId ?? null,
        boundary: 'runtime',
        statePacket: buildStatePacket(item),
        questions: [buildQuestion(item, entry)],
      });
    } catch {
      // A throwing client never propagates — SPEC §5: decideFn throws →
      // 'invalid', scheduler stays alive.
      return fallback('invalid', conservative);
    }

    const statusCode = STATUS_CODES[result?.status];
    if (statusCode !== undefined) {
      return fallback(statusCode, conservative);
    }

    const answer = Array.isArray(result?.answers)
      ? result.answers.find(
          (a) => a?.decisionKey === decisionKey && a?.validationStatus === 'valid',
        )
      : null;
    if (!answer) {
      return fallback('invalid', conservative);
    }
    // Missing confidence is treated as low confidence — never auto-approve.
    const confidence = Number.isFinite(answer.confidence) ? answer.confidence : 0;
    if (confidence < resolveFloor(confidenceFloor, decisionKey)) {
      return fallback('low_confidence', conservative);
    }

    return {
      decidedBy: 'model',
      decisionKey,
      action: answer.value,
      value: answer.value,
      kind: answer.kind ?? entry.kind,
      confidence: answer.confidence,
      probabilities: answer.probabilities ?? null,
      calibration: answer.calibration ?? 'unknown',
      checkpoint: result?.checkpoint ?? null,
      batchId: result?.batchId ?? null,
      requestFingerprint: result?.requestFingerprint ?? null,
      latencyClass: result?.latencyClass ?? null,
      circuitState: result?.circuitState ?? null,
      finishReason: result?.finishReason ?? null,
    };
  }

  return { decide };
}
