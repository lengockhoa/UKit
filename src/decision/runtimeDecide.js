// src/decision/runtimeDecide.js — pure (no I/O, no config of its own).
// C65 G3-FR03/FR04 — registered semantic decisions + bounded fallback.
//
// createRuntimeDecider({ client, registry?, confidenceFloor?, now? }) produces
// a `decideFn`: one ambiguous classified item →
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

import { createHash } from 'node:crypto';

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
    owner: 'runtimeDecide',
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
    owner: 'runtimeDecide',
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
    owner: 'runtimeDecide',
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
  // V-05: VM decision nodes — the bounded route/classify questions a
  // vmEngine classifyFn may ask when the plan IR cannot route an event.
  // Owner is the deterministic escalation lane: every failure mode resolves
  // to escalateUnclassified, never a hard failure.
  {
    decisionKey: 'runtime.node_route.v1',
    schemaVersion: 1,
    family: 'runtime',
    owner: 'vmEngine',
    kind: 'choice',
    description: 'Outcome for a VM node event the plan IR could not route — bounded route/escalate answer only.',
    candidatePolicy: 'node-outcomes-plus-escalate',
    hardConstraints: ['data-only-no-tool-dispatch'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'frozen-conservative-fallback',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    cacheSensitivity: 'none',
    instruction:
      'A VM node event did not match any plan selector. Choose the node outcome, or escalate to the deterministic lane.',
    candidates: ['completed', 'failed', 'cancelled', 'escalate'],
  },
  {
    decisionKey: 'runtime.node_classify.v1',
    schemaVersion: 1,
    family: 'runtime',
    owner: 'vmEngine',
    kind: 'choice',
    description: 'Bounded node-declared classification for an unclassifiable VM event; candidates come from the node question block.',
    candidatePolicy: 'node-declared-candidates',
    hardConstraints: ['data-only-no-tool-dispatch'],
    probabilityPolicy: 'raw-label',
    fallbackPolicy: 'frozen-conservative-fallback',
    telemetryClass: 'decision',
    rolloutStage: 'off',
    cacheSensitivity: 'none',
    instruction:
      'Classify this unclassifiable VM node event into exactly one of the node-declared candidates.',
    candidates: ['completed', 'failed', 'escalate'],
  },
]);

// Decision→fallback action map (frozen, SPEC §4). Fallbacks are conservative:
// a stall keeps observing (never auto-kills), an unknown retry does not retry,
// an ambiguous wake escalates to a human boundary.
const FALLBACK_ACTIONS = Object.freeze({
  'runtime.stall_action.v1': 'continue_observe',
  'runtime.wake_needed.v1': 'escalate',
  'runtime.safe_retry.v1': 'no_retry',
  // VM decision nodes fail closed onto the deterministic escalation lane.
  'runtime.node_route.v1': 'escalate',
  'runtime.node_classify.v1': 'escalate',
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
    nodeId: typeof item.nodeId === 'string' ? item.nodeId : null,
    planInstanceId:
      typeof item.planInstanceId === 'string' ? item.planInstanceId : null,
  };
}

function buildQuestion(item, entry) {
  // A node-declared question block may override the registered instruction/
  // candidates — it is still a bounded choice against one registered key.
  const instruction =
    typeof item.instruction === 'string' && item.instruction.length > 0
      ? item.instruction
      : typeof entry.instruction === 'string' && entry.instruction.length > 0
        ? entry.instruction
        : `Decide ${entry.decisionKey} for the described runtime event.`;
  const candidates =
    Array.isArray(item.candidates) && item.candidates.length > 0
      ? item.candidates
      : Array.isArray(entry.candidates)
        ? entry.candidates
        : [];
  return {
    decisionKey: entry.decisionKey,
    schemaVersion: entry.schemaVersion ?? 1,
    kind: entry.kind,
    instruction,
    candidates,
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
    // decided by the caller and pass through untouched.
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
    // The combined `decide` protocol (P-358 minimal output) carries no confidence;
    // spec §5 keeps confidence diagnostic, so the floor gates only a reported value.
    // An absent confidence is not "low": the in-enum validation above already applied.
    if (answer.confidence != null
      && !(Number.isFinite(answer.confidence) && answer.confidence >= resolveFloor(confidenceFloor, decisionKey))) {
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

// ---------------------------------------------------------------------------
// V-05 — VM decision nodes (agent-vm-runtime V5): a classifyFn for vmEngine
// that asks one bounded runtime.node_route.v1 / runtime.node_classify.v1
// question per unclassifiable event. The model answer is data only — the
// client's tool_calls envelope is consumed as an answer list, NEVER
// dispatched. Every failure mode maps to the deterministic escalation lane
// with a fallbackCode; this adapter never throws.

// Registry keys a VM decision node may ask — anything else resolves to the
// deterministic escalation lane without touching the gateway.
export const VM_NODE_DECISION_KEYS = Object.freeze([
  'runtime.node_route.v1',
  'runtime.node_classify.v1',
]);
const DEFAULT_NODE_DECISION_KEY = VM_NODE_DECISION_KEYS[0];

// Node question-block bounds — keeps a bounded choice small enough to stay
// inside the state/question budget.
const MAX_NODE_CANDIDATES = 8;
const MAX_NODE_QUESTION_TEXT = 240;

function isShortString(value) {
  return typeof value === 'string'
    && value.length > 0
    && value.length <= MAX_NODE_QUESTION_TEXT;
}

// A node question block is valid only when every declared field is
// well-formed; a malformed block is rejected wholesale (never partially
// honored) so a bad plan cannot smuggle an unbounded question.
function validNodeQuestion(question) {
  return isPlainObject(question)
    && (question.decisionKey === undefined || isShortString(question.decisionKey))
    && (question.instruction === undefined || isShortString(question.instruction))
    && (question.candidates === undefined
      || (Array.isArray(question.candidates)
        && question.candidates.length > 0
        && question.candidates.length <= MAX_NODE_CANDIDATES
        && question.candidates.every(isShortString)));
}

// Reuse of a recorded model decision (V5-14): a redelivered, unchanged event is
// not asked twice. Bounded per classifier, short-lived; fallbacks are never kept.
const REUSE_MAX_ENTRIES = 64;
const REUSE_TTL_MS = 10 * 60 * 1000;

function canonicalJson(value) {
  return JSON.stringify(value, (_key, v) =>
    isPlainObject(v)
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, v[k]]))
      : v);
}

// Evidence identity: the whole question plus the event. The state packet carries
// only the event type, so a changed payload must still count as changed evidence;
// per-delivery fields (event id, sequence, time) are not evidence.
function evidenceKey(item) {
  try {
    const { eventId: _id, seq: _seq, observedAt: _at, ...event } = item.event ?? {};
    return createHash('sha256').update(canonicalJson({ ...item, event })).digest('hex');
  } catch {
    return null; // unserializable evidence is never reused
  }
}

/**
 * Build a vmEngine-compatible `classifyFn(event, ctx)` backed by the decision
 * plane. Returns only `{action:'route', outcome}` / `{action:'escalate',
 * fallbackCode?}` verdicts — model unavailability, timeouts, malformed
 * answers, and adapter faults all resolve to the deterministic escalation
 * lane with a `fallbackCode`, and the function NEVER throws.
 *
 * @param {{client?: {requestBatch: Function}, decider?: {decide: Function},
 *          registry?: object, confidenceFloor?: number|object, now?: Function}} options
 *   `decider` wins over `client` (a custom decider composes its own client).
 *   Neither present → every call escalates 'unavailable' with zero I/O.
 */
export function createVmClassifyFn({
  client,
  decider,
  registry,
  confidenceFloor,
  now = () => Date.now(),
} = {}) {
  const recorded = new Map(); // evidenceKey -> { at, verdict }
  const resolvedDecider =
    decider
    ?? (client != null
      ? createRuntimeDecider({ client, registry, confidenceFloor })
      : null);

  return async function vmClassify(event, ctx = {}) {
    try {
      const node = isPlainObject(ctx?.node) ? ctx.node : null;
      const question = node?.question;
      if (question !== undefined && !validNodeQuestion(question)) {
        return { action: 'escalate', fallbackCode: 'malformed-question' };
      }
      const decisionKey = question?.decisionKey ?? DEFAULT_NODE_DECISION_KEY;
      if (!VM_NODE_DECISION_KEYS.includes(decisionKey)) {
        return { action: 'escalate', fallbackCode: 'unregistered-key' };
      }
      if (!resolvedDecider || typeof resolvedDecider.decide !== 'function') {
        return { action: 'escalate', fallbackCode: 'unavailable' };
      }

      const item = {
        action: 'model_decision',
        decisionKey,
        reason: `vm_unrouted:${String(event?.eventType ?? 'unknown')}`,
        event: isPlainObject(event) ? event : null,
        nodeId: typeof ctx?.nodeId === 'string' ? ctx.nodeId : null,
        planInstanceId:
          typeof ctx?.planInstanceId === 'string' ? ctx.planInstanceId : null,
        ...(isShortString(question?.instruction)
          ? { instruction: question.instruction }
          : {}),
        ...(Array.isArray(question?.candidates)
          ? { candidates: question.candidates }
          : {}),
      };
      const key = evidenceKey(item);
      const hit = key === null ? undefined : recorded.get(key);
      const age = hit ? now() - hit.at : NaN;
      if (age >= 0 && age < REUSE_TTL_MS) {
        return { ...hit.verdict, reused: true };
      }

      const decision = await resolvedDecider.decide(item);
      if (!isPlainObject(decision)) {
        return { action: 'escalate', fallbackCode: 'invalid' };
      }
      if (decision.decidedBy === 'fallback') {
        return { action: 'escalate', fallbackCode: decision.code ?? 'invalid' };
      }
      const outcome = decision.action ?? decision.value;
      if (typeof outcome !== 'string' || outcome.length === 0) {
        return { action: 'escalate', fallbackCode: 'invalid' };
      }
      // The engine's transition table still gates the outcome — an undeclared
      // value fails closed to recovery_required downstream, never silently.
      const verdict = outcome === 'escalate'
        ? { action: 'escalate', decisionKey }
        : { action: 'route', outcome, decisionKey };
      if (key !== null) {
        recorded.delete(key);
        recorded.set(key, { at: now(), verdict });
        if (recorded.size > REUSE_MAX_ENTRIES) recorded.delete(recorded.keys().next().value);
      }
      return { ...verdict };
    } catch {
      // Any adapter fault (bad ctx shape, throwing decider impl) resolves to
      // the same deterministic lane — decision nodes never hard-fail the VM.
      return { action: 'escalate', fallbackCode: 'adapter-error' };
    }
  };
}
