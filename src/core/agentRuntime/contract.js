/**
 * agentRuntime/contract.js — decision-first-runtime G1 (DR-02), contract v1.
 *
 * Pure validators for the versioned operation state machine, the SemanticEvent
 * envelope, and side-effect/retry permission rules. No I/O, no host calls.
 * Every rejection is a typed result `{ ok:false, code }` — never a throw.
 *
 * Spec: docs/AI_HANDOFF/SPEC.md §2 (G1-FR01/02/04), §4, §5.
 */

export const CONTRACT_VERSION = 1;

export const OPERATION_STATES = Object.freeze([
  'queued',
  'starting',
  'running',
  'cancel_pending',
  'retry_pending',
  'recovery_required',
  'completed',
  'failed',
  'cancelled',
]);

export const TERMINAL_STATES = Object.freeze(['completed', 'failed', 'cancelled']);

const TERMINAL_SET = new Set(TERMINAL_STATES);
const STATE_SET = new Set(OPERATION_STATES);

/**
 * Legal edges. `recovery_required` is reachable from every non-terminal state
 * and resolves to exactly one terminal state — it never re-enters `running`.
 */
const TRANSITIONS = Object.freeze({
  queued: new Set(['starting', 'recovery_required']),
  starting: new Set(['running', 'cancel_pending', 'recovery_required']),
  running: new Set(['completed', 'failed', 'cancel_pending', 'retry_pending', 'recovery_required']),
  cancel_pending: new Set(['cancelled', 'recovery_required']),
  retry_pending: new Set(['running', 'cancel_pending', 'recovery_required']),
  recovery_required: new Set(TERMINAL_STATES),
  completed: new Set(),
  failed: new Set(),
  cancelled: new Set(),
});

export const SIDE_EFFECT_CLASSES = Object.freeze([
  'pure',
  'read_only',
  'idempotent_write',
  'write',
  'network',
  'destructive',
]);

// ---------------------------------------------------------------------------
// V-01 — IR versioning (plan-language level, independent of CONTRACT_VERSION).

/**
 * Frozen IR versions understood by planCompiler. 'v1' is the original opcode
 * set (RUN, WAIT_EVENT, BRANCH, COMPLETE, ESCALATE); 'v2' adds the wrapper
 * ops PARALLEL and TIMEOUT. A plan opts into v2 via `ir.planVersion: 'v2'`
 * or an enabled caller channel — v1 IR never parses v2 ops by default.
 */
export const IR_VERSIONS = Object.freeze(['v1', 'v2']);

/** Classes that MAY auto-retry under bounded attempts + backoff (SPEC §5). */
const AUTO_RETRYABLE = new Set(['pure', 'read_only', 'idempotent_write']);

const DEFAULT_MAX_ATTEMPTS = 1;
export const MAX_SAFE_PAYLOAD_BYTES = 32 * 1024;

const ok = () => ({ ok: true });
const reject = (code) => ({ ok: false, code });

export function isTerminal(state) {
  return TERMINAL_SET.has(state);
}

/**
 * Validate an operation state transition.
 *
 * @param {string} prev current state
 * @param {string} next requested next state
 * @param {object} ctx transition context; MUST carry `fencingEpoch` (monotonic
 *   owner epoch). When `ctx.ownerEpoch` is provided, `fencingEpoch` must be
 *   >= ownerEpoch; a lower or absent epoch is a stale-owner reject.
 * @returns {{ok:true}|{ok:false, code:string}}
 */
export function validateTransition(prev, next, ctx = {}) {
  if (!STATE_SET.has(prev) || !STATE_SET.has(next)) {
    return reject('unknown_state');
  }

  const { fencingEpoch, ownerEpoch } = ctx ?? {};
  if (
    !Number.isInteger(fencingEpoch)
    || fencingEpoch < 0
    || (ownerEpoch !== undefined && fencingEpoch < ownerEpoch)
  ) {
    return reject('stale_owner');
  }

  if (isTerminal(prev)) {
    return reject('terminal_reentry');
  }

  if (!TRANSITIONS[prev].has(next)) {
    return reject('invalid_transition');
  }

  return ok();
}

const REQUIRED_EVENT_FIELDS = Object.freeze([
  'eventId',
  'operationId',
  'seq',
  'eventType',
  'observedAt',
  'producerVersion',
  'contractVersion',
  'privacyClass',
  'artifactRefs',
  'safePayload',
]);

/**
 * Validate a versioned SemanticEvent envelope (SPEC §2 G1-FR02).
 * Ordering (`seq` cursor, duplicate/gap handling) is enforced by the journal
 * reader — this validator checks envelope shape only.
 *
 * @param {object} event
 * @returns {{ok:true}|{ok:false, code:string}}
 */
export function validateSemanticEvent(event) {
  if (event === null || typeof event !== 'object' || Array.isArray(event)) {
    return reject('malformed_event');
  }

  for (const field of REQUIRED_EVENT_FIELDS) {
    if (!(field in event)) {
      return reject('malformed_event');
    }
  }

  if (typeof event.eventId !== 'string' || event.eventId.length === 0) {
    return reject('malformed_event');
  }
  if (typeof event.operationId !== 'string' || event.operationId.length === 0) {
    return reject('malformed_event');
  }
  if (!Number.isInteger(event.seq) || event.seq < 0) {
    return reject('malformed_event');
  }
  if (typeof event.eventType !== 'string' || event.eventType.length === 0) {
    return reject('malformed_event');
  }
  if (typeof event.observedAt !== 'string' || Number.isNaN(Date.parse(event.observedAt))) {
    return reject('malformed_event');
  }
  if (typeof event.producerVersion !== 'string' || event.producerVersion.length === 0) {
    return reject('malformed_event');
  }
  if (event.contractVersion !== CONTRACT_VERSION) {
    return reject('unsupported_contract_version');
  }
  if (typeof event.privacyClass !== 'string' || event.privacyClass.length === 0) {
    return reject('malformed_event');
  }
  if (!Array.isArray(event.artifactRefs)) {
    return reject('malformed_event');
  }

  // safePayload is bounded and must never carry raw output (SPEC §2).
  let payloadBytes;
  try {
    payloadBytes = Buffer.byteLength(JSON.stringify(event.safePayload ?? null), 'utf8');
  } catch {
    return reject('malformed_event');
  }
  if (payloadBytes > MAX_SAFE_PAYLOAD_BYTES) {
    return reject('payload_too_large');
  }

  return ok();
}

/**
 * Validate a SemanticEvent against the per-operation ordering cursor
 * (SPEC §2): `seq` is the causal cursor — strictly monotonic, gap-free.
 * A duplicate `eventId` or already-seen `seq` is an idempotent no-op
 * (`{ok:true, duplicate:true}`); a future `seq` is a typed reject
 * `out_of_order` — never a silent reorder.
 *
 * `cursor` is the caller-owned per-operation state:
 * `{ lastSeq: number, seenEventIds?: Set<string> }`. It is mutated only on a
 * non-duplicate accept (`lastSeq` advances, `eventId` recorded).
 *
 * @param {object} event event already accepted by validateSemanticEvent
 * @param {object} cursor
 * @returns {{ok:true, duplicate?:boolean}|{ok:false, code:string}}
 */
export function validateEventOrder(event, cursor) {
  if (cursor === null || typeof cursor !== 'object' || !Number.isInteger(cursor.lastSeq) || cursor.lastSeq < 0) {
    return reject('malformed_cursor');
  }

  const seen = cursor.seenEventIds instanceof Set ? cursor.seenEventIds : null;
  if (seen?.has(event.eventId) || event.seq <= cursor.lastSeq) {
    return { ok: true, duplicate: true };
  }

  if (event.seq !== cursor.lastSeq + 1) {
    return reject('out_of_order');
  }

  cursor.lastSeq = event.seq;
  seen?.add(event.eventId);
  return ok();
}

/**
 * Validate whether an attempt is permitted for a side-effect class.
 *
 * `attempt` is 1-based: attempt 1 is the initial execution and is always
 * allowed; attempt >= 2 is a replay and is only permitted for auto-retryable
 * classes within `policy.maxAttempts`. `write`/`network`/`destructive` and any
 * unrecognized class fall into the most conservative bucket: no auto-replay —
 * post-crash they resolve to `recovery_required` (SPEC §5).
 *
 * @param {string} sideEffectClass
 * @param {number} attempt 1-based attempt number
 * @param {object} [policy] `{ maxAttempts }` — total attempts allowed
 * @returns {{ok:true}|{ok:false, code:string}}
 */
export function validateRetry(sideEffectClass, attempt, policy = {}) {
  if (!Number.isInteger(attempt) || attempt < 1) {
    return reject('invalid_attempt');
  }

  const maxAttempts = Number.isInteger(policy?.maxAttempts) && policy.maxAttempts >= 1
    ? policy.maxAttempts
    : DEFAULT_MAX_ATTEMPTS;

  if (attempt === 1) {
    return ok();
  }

  if (!AUTO_RETRYABLE.has(sideEffectClass)) {
    return reject('retry_unsafe');
  }

  if (attempt > maxAttempts) {
    return reject('retry_exhausted');
  }

  return ok();
}

// ---------------------------------------------------------------------------
// V-05 — VM decision-node question block + classify verdict shapes.

/** Verdict actions a classifyFn may return (agent-vm-runtime V5). */
export const CLASSIFY_ACTIONS = Object.freeze(['route', 'escalate']);

/**
 * Validate a classifyFn verdict — the bounded decision-node answer shape:
 * `{action:'route', outcome:string}` routes the event into the node's
 * deterministic transition table (which still gates the outcome); any other
 * valid verdict escalates onto the deterministic lane.
 *
 * @param {object} verdict
 * @returns {{ok:true}|{ok:false, code:string}}
 */
export function validateClassifyVerdict(verdict) {
  if (verdict === null || typeof verdict !== 'object' || Array.isArray(verdict)) {
    return reject('malformed_verdict');
  }
  if (verdict.action === 'escalate') {
    return ok();
  }
  if (verdict.action === 'route' && typeof verdict.outcome === 'string' && verdict.outcome.length > 0) {
    return ok();
  }
  return reject('malformed_verdict');
}

/**
 * Validate a VM node's optional `question` block — the bounded
 * classify/select question the decision plane may answer when the plan IR
 * cannot route an event. Absent is valid (nodes need not ask); a malformed
 * block is rejected wholesale, never partially honored.
 *
 * @param {object} question `{decisionKey?, instruction?, candidates?}` —
 *   each declared field must be a non-empty bounded string / string list.
 * @param {object} [bounds] `{maxText?, maxCandidates?}`
 * @returns {{ok:true}|{ok:false, code:string}}
 */
export function validateNodeQuestion(question, bounds = {}) {
  if (question === undefined) {
    return ok();
  }
  if (question === null || typeof question !== 'object' || Array.isArray(question)) {
    return reject('malformed_question');
  }
  const maxText = Number.isInteger(bounds.maxText) && bounds.maxText > 0 ? bounds.maxText : 240;
  const maxCandidates = Number.isInteger(bounds.maxCandidates) && bounds.maxCandidates > 0 ? bounds.maxCandidates : 8;
  const bounded = (v) => typeof v === 'string' && v.length > 0 && v.length <= maxText;
  if (question.decisionKey !== undefined && !bounded(question.decisionKey)) {
    return reject('malformed_question');
  }
  if (question.instruction !== undefined && !bounded(question.instruction)) {
    return reject('malformed_question');
  }
  if (question.candidates !== undefined) {
    if (!Array.isArray(question.candidates)
      || question.candidates.length === 0
      || question.candidates.length > maxCandidates
      || !question.candidates.every(bounded)) {
      return reject('malformed_question');
    }
  }
  return ok();
}
