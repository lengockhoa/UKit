// src/decision/runtimeFilter.js — pure (no I/O, no config, no gateway).
// C65 G3-FR01 — deterministic pre-filter for G1/G2 SemanticEvents.
// Known signals are decided locally and must NEVER produce a model call
// downstream; only genuinely ambiguous items return action 'model_decision'
// with a registered `runtime.*.v1` decisionKey.
//
// Interface (SPEC §4, frozen):
//   classifyRuntimeEvent(event, policy?) -> {
//     action: 'local_transition'|'local_observation'|'local_action'
//             |'model_decision'|'escalate'|'ignore',
//     priority: 'critical'|'decision'|'progress',
//     coalesceKey?: string,   // only for coalescible progress
//     decisionKey?: string,   // only when action='model_decision'
//     reason: string }
//
// Consumes: SemanticEvent { eventType, safePayload, operationId, seq, ... }
// from src/core/agentRuntime/contract.js; liveness class vocabulary from
// src/core/agentRuntime/liveness.js.
// Consumed by: runtimeScheduler.submit (TASK-002), runtimeDecide (TASK-003).

import { TERMINAL_STATES } from '../core/agentRuntime/contract.js';
import { LIVENESS_CLASSES } from '../core/agentRuntime/liveness.js';

const TERMINAL_SET = new Set(TERMINAL_STATES);
const LIVENESS_SET = new Set(LIVENESS_CLASSES);

// Observation classes that represent redundant progress — safe to coalesce
// by key, latest wins (SPEC §5).
const COALESCIBLE_CLASSES = new Set(['live_progressing', 'silent_live']);

// Observation classes where a stall decision may be needed: with an explicit
// spec/policy stallAction the action is deterministic; without one the item
// is ambiguous and goes to the model via runtime.stall_action.v1.
const STALL_CLASSES = new Set(['stalled', 'timeout']);

// Ambiguous items that need a semantic decision: which decision key each
// maps to. Keys must be registered in the decision registry (TASK-003).
const DECISION_KEYS = Object.freeze({
  stall: 'runtime.stall_action.v1',
  ambiguous: 'runtime.wake_needed.v1',
});

// Signals that a human/authorization boundary must resolve — never dropped,
// never coalesced, never auto-acted-on.
const ESCALATION_EVENT_TYPE = /permission|input[_-]?required|authoriz/i;
const ESCALATION_CLASS = /permission|input[_-]?required|authoriz|approval/i;

function result(action, priority, reason, extra) {
  return { action, priority, reason, ...extra };
}

const ignore = (reason) => result('ignore', 'progress', reason);

/**
 * Classify one runtime SemanticEvent into a local action, a model-decision
 * candidate, an escalation, or ignore. Pure: no I/O, no config import.
 *
 * @param {object} event  G1 SemanticEvent envelope
 * @param {object} [policy] { stallAction?: string } — explicit spec policy
 * @returns {{action:string,priority:string,coalesceKey?:string,
 *            decisionKey?:string,reason:string}}
 */
export function classifyRuntimeEvent(event, policy) {
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    return ignore('malformed_event');
  }
  const eventType = event.eventType;
  if (typeof eventType !== 'string' || eventType.length === 0) {
    return ignore('malformed_event');
  }

  // Permission / user-input / authorization signals escalate deterministically,
  // regardless of the channel they arrive on.
  if (ESCALATION_EVENT_TYPE.test(eventType)) {
    return result('escalate', 'critical', `escalation_signal:${eventType}`);
  }

  const safePayload = event.safePayload;
  const operationId =
    typeof event.operationId === 'string' && event.operationId.length > 0
      ? event.operationId
      : 'unknown';

  switch (eventType) {
    case 'operation.transition': {
      if (typeof safePayload !== 'object' || safePayload === null) {
        return result('model_decision', 'decision', 'unparseable_payload', {
          decisionKey: DECISION_KEYS.ambiguous,
        });
      }
      const to = safePayload.to;
      if (TERMINAL_SET.has(to)) {
        return result('local_transition', 'critical', `terminal_transition:${to}`);
      }
      // Non-terminal transition (queued→running, recovery_required, …):
      // known signal, decided locally; never reaches the model.
      return result('local_transition', 'progress', `transition:${to ?? 'unknown'}`);
    }

    case 'operation.observation': {
      if (typeof safePayload !== 'object' || safePayload === null) {
        return result('model_decision', 'decision', 'unparseable_payload', {
          decisionKey: DECISION_KEYS.ambiguous,
        });
      }
      const cls = safePayload.class;

      if (typeof cls === 'string' && ESCALATION_CLASS.test(cls)) {
        return result('escalate', 'critical', `escalation_signal:${cls}`);
      }

      if (COALESCIBLE_CLASSES.has(cls)) {
        return result('local_observation', 'progress', `observation:${cls}`, {
          coalesceKey: `obs:${operationId}:${cls}`,
        });
      }

      if (STALL_CLASSES.has(cls)) {
        const stallAction =
          policy && typeof policy === 'object' && typeof policy.stallAction === 'string'
            ? policy.stallAction
            : null;
        if (stallAction) {
          return result('local_action', 'critical', `policy_stall_action:${stallAction}:${cls}`);
        }
        return result('model_decision', 'decision', `ambiguous_stall:${cls}`, {
          decisionKey: DECISION_KEYS.stall,
        });
      }

      if (LIVENESS_SET.has(cls)) {
        // 'exited' — the only remaining liveness class. Terminal-adjacent
        // sample signal: critical so it is never dropped/starved by progress.
        return result('local_observation', 'critical', `observation:${cls}`);
      }

      // Unrecognized observation class — ambiguous.
      return result('model_decision', 'decision', `unknown_observation_class:${cls ?? 'none'}`, {
        decisionKey: DECISION_KEYS.ambiguous,
      });
    }

    default:
      // Valid envelope shape but a vocabulary the filter does not own —
      // ambiguous, candidate for a semantic decision.
      return result('model_decision', 'decision', `unknown_event_type:${eventType}`, {
        decisionKey: DECISION_KEYS.ambiguous,
      });
  }
}
