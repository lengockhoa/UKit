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
 * `starting → failed` is the spawn-throw recovery edge (C92-E-02): a
 * synchronous spawnImpl throw must be able to land the op terminal, or it
 * strands non-terminally. Cancel before spawn does NOT get a direct edge —
 * it routes `starting → cancel_pending → cancelled`.
 */
const TRANSITIONS = Object.freeze({
  queued: new Set(['starting', 'recovery_required']),
  starting: new Set(['running', 'cancel_pending', 'failed', 'recovery_required']),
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

// ---------------------------------------------------------------------------
// C89-003 — TaskContract v1 / ResultEnvelope v1 (SPEC §4–5).
//
// Additive envelope schema: the validators below return `{valid, errors[]}`
// (callers need the full error list at a trust boundary) instead of the
// `{ok, code}` shape used by the state-machine validators above. The envelope
// carries its own `version: 1` — CONTRACT_VERSION stays pinned to the
// operation-state contract and is not repurposed.

export const TASK_CONTRACT_VERSION = 1;
export const RESULT_ENVELOPE_VERSION = 1;

/** ResultEnvelope v1 status vocabulary (SPEC §5). */
export const RESULT_ENVELOPE_STATUSES = Object.freeze([
  'complete',
  'partial',
  'blocked',
  'needs_context',
  'needs_capability',
  'needs_delegation',
  'needs_review',
  'failed',
]);

/** Roles a TaskContract may delegate to (SPEC §6 initial set). */
export const SUBAGENT_ROLES = Object.freeze(['retriever', 'reasoner', 'reviewer']);

/**
 * Context modes known to the v1 contract (SPEC §7). Real `fork` is absent:
 * no host proves state inheritance at this contract version, so the honest
 * v1 vocabulary stops at `fork_unavailable`.
 */
export const SUBAGENT_CONTEXT_MODES = Object.freeze(['isolated', 'curated', 'fork_unavailable']);

/** Bounded budget vocabulary — no numeric caps in v1 (SPEC §10). */
export const BUDGET_CLASSES = Object.freeze(['small', 'medium', 'large']);

/** Sensitivity annotation on a run-artifact ref (SPEC §5). */
export const REF_SENSITIVITIES = Object.freeze(['default', 'sensitive']);

/** How a caller's write scope is realized on this host (SPEC §4). */
export const WRITE_SCOPE_ENFORCEMENT = Object.freeze(['enforced', 'advisory']);

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

const isNonEmptyString = (v) => typeof v === 'string' && v.length > 0;
const isStringArray = (v) => Array.isArray(v) && v.every(isNonEmptyString);
const isPlainRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

const TASK_CONTRACT_KEYS = Object.freeze([
  'version', 'id', 'objective', 'scope', 'constraints', 'knownFacts',
  'expectedOutput', 'evidenceRequirement', 'role', 'contextMode',
  'capabilities', 'writeScope', 'budgetClass', 'stopConditions',
]);

const RESULT_ENVELOPE_KEYS = Object.freeze([
  'version', 'status', 'summary', 'claims', 'evidenceRefs', 'artifactRefs',
  'unresolved', 'provenance',
]);

const REF_KEYS = Object.freeze([
  'path', 'sha256', 'bytes', 'runId', 'truncated', 'sensitivity',
  'version', 'capturedAt', 'stream',
]);

const CLAIM_KEYS = Object.freeze(['statement', 'evidenceRefs', 'confidence']);
const SCOPE_KEYS = Object.freeze(['include', 'exclude']);
const WRITE_SCOPE_KEYS = Object.freeze(['include', 'exclude', 'enforcement']);
const KNOWN_FACT_KEYS = Object.freeze(['statement', 'source']);
const UNRESOLVED_KEYS = Object.freeze(['reason', 'ref']);

function pushUnknownKeys(errors, obj, allowed, label) {
  for (const key of Object.keys(obj)) {
    if (!allowed.includes(key)) errors.push(`${label}: unknown field '${key}'`);
  }
}

function validateScopeObject(value, label, allowedKeys, errors) {
  if (!isPlainRecord(value)) {
    errors.push(`${label} must be an object`);
    return;
  }
  pushUnknownKeys(errors, value, allowedKeys, label);
  if (value.include !== undefined && !isStringArray(value.include)) {
    errors.push(`${label}.include must be an array of non-empty strings`);
  }
  if (value.exclude !== undefined && !isStringArray(value.exclude)) {
    errors.push(`${label}.exclude must be an array of non-empty strings`);
  }
}

/**
 * Validate one run-artifact reference (SPEC §5). A ref is meaningful only
 * when it can be checksum-verified: `path` AND `sha256` are both required.
 */
function validateResultRef(ref, label, errors) {
  if (!isPlainRecord(ref)) {
    errors.push(`${label} must be an object`);
    return;
  }
  pushUnknownKeys(errors, ref, REF_KEYS, label);
  if (!isNonEmptyString(ref.path)) {
    errors.push(`${label}.path must be a non-empty string`);
  }
  if (!SHA256_HEX_RE.test(ref.sha256)) {
    errors.push(`${label}.sha256 must be a 64-hex digest`);
  }
  if (ref.bytes !== undefined && (!Number.isInteger(ref.bytes) || ref.bytes < 0)) {
    errors.push(`${label}.bytes must be a non-negative integer`);
  }
  if (ref.runId !== undefined && !isNonEmptyString(ref.runId)) {
    errors.push(`${label}.runId must be a non-empty string`);
  }
  if (ref.truncated !== undefined && typeof ref.truncated !== 'boolean') {
    errors.push(`${label}.truncated must be a boolean`);
  }
  if (ref.sensitivity !== undefined && !REF_SENSITIVITIES.includes(ref.sensitivity)) {
    errors.push(`${label}.sensitivity must be one of: ${REF_SENSITIVITIES.join(', ')}`);
  }
  if (ref.version !== undefined && ref.version !== RESULT_ENVELOPE_VERSION) {
    errors.push(`${label}.version must be ${RESULT_ENVELOPE_VERSION}`);
  }
  if (ref.capturedAt !== undefined
    && (typeof ref.capturedAt !== 'string' || Number.isNaN(Date.parse(ref.capturedAt)))) {
    errors.push(`${label}.capturedAt must be an ISO timestamp`);
  }
  if (ref.stream !== undefined && ref.stream !== 'stdout' && ref.stream !== 'stderr') {
    errors.push(`${label}.stream must be 'stdout' or 'stderr'`);
  }
}

/**
 * Validate a TaskContract v1 (SPEC §4). Required fields: id, objective,
 * scope, constraints, expectedOutput, role. The schema is closed — unknown
 * top-level keys reject so a later contract version cannot smuggle
 * unvalidated fields through a v1 boundary.
 *
 * @param {*} value
 * @returns {{valid:boolean, errors:string[]}}
 */
export function validateTaskContract(value) {
  const errors = [];
  if (!isPlainRecord(value)) {
    return { valid: false, errors: ['contract must be an object'] };
  }
  pushUnknownKeys(errors, value, TASK_CONTRACT_KEYS, 'contract');
  if (value.version !== TASK_CONTRACT_VERSION) {
    errors.push(`version must be ${TASK_CONTRACT_VERSION}`);
  }
  if (!isNonEmptyString(value.id)) errors.push('id must be a non-empty string');
  if (!isNonEmptyString(value.objective)) errors.push('objective must be a non-empty string');
  if (value.scope === undefined) {
    errors.push('scope is required');
  } else {
    validateScopeObject(value.scope, 'scope', SCOPE_KEYS, errors);
  }
  if (!isStringArray(value.constraints)) {
    errors.push('constraints must be an array of non-empty strings');
  }
  if (!isNonEmptyString(value.expectedOutput)) {
    errors.push('expectedOutput must be a non-empty string');
  }
  if (!SUBAGENT_ROLES.includes(value.role)) {
    errors.push(`role must be one of: ${SUBAGENT_ROLES.join(', ')}`);
  }

  if (value.knownFacts !== undefined) {
    if (!Array.isArray(value.knownFacts)) {
      errors.push('knownFacts must be an array of {statement, source}');
    } else {
      value.knownFacts.forEach((fact, i) => {
        if (!isPlainRecord(fact)) {
          errors.push(`knownFacts[${i}] must be an object`);
          return;
        }
        pushUnknownKeys(errors, fact, KNOWN_FACT_KEYS, `knownFacts[${i}]`);
        if (!isNonEmptyString(fact.statement)) {
          errors.push(`knownFacts[${i}].statement must be a non-empty string`);
        }
        // SPEC §4: externally supplied evidence requires provenance.
        if (!isNonEmptyString(fact.source)) {
          errors.push(`knownFacts[${i}].source must be a non-empty provenance string`);
        }
      });
    }
  }
  if (value.evidenceRequirement !== undefined && !isNonEmptyString(value.evidenceRequirement)) {
    errors.push('evidenceRequirement must be a non-empty string');
  }
  if (value.contextMode !== undefined && !SUBAGENT_CONTEXT_MODES.includes(value.contextMode)) {
    errors.push(`contextMode must be one of: ${SUBAGENT_CONTEXT_MODES.join(', ')}`);
  }
  if (value.capabilities !== undefined && !isStringArray(value.capabilities)) {
    errors.push('capabilities must be an array of non-empty strings');
  }
  if (value.writeScope !== undefined) {
    if (!isPlainRecord(value.writeScope)) {
      errors.push('writeScope must be an object');
    } else {
      validateScopeObject(value.writeScope, 'writeScope', WRITE_SCOPE_KEYS, errors);
      if (value.writeScope.enforcement !== undefined
        && !WRITE_SCOPE_ENFORCEMENT.includes(value.writeScope.enforcement)) {
        errors.push(`writeScope.enforcement must be one of: ${WRITE_SCOPE_ENFORCEMENT.join(', ')}`);
      }
    }
  }
  if (value.budgetClass !== undefined && !BUDGET_CLASSES.includes(value.budgetClass)) {
    errors.push(`budgetClass must be one of: ${BUDGET_CLASSES.join(', ')}`);
  }
  if (value.stopConditions !== undefined && !isStringArray(value.stopConditions)) {
    errors.push('stopConditions must be an array of non-empty strings');
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Validate a ResultEnvelope v1 (SPEC §5). The compact control result a child
 * hands the parent: every status in RESULT_ENVELOPE_STATUSES is terminal for
 * the child, evidence is by-ref only (never raw bytes).
 *
 * @param {*} value
 * @returns {{valid:boolean, errors:string[]}}
 */
export function validateResultEnvelope(value) {
  const errors = [];
  if (!isPlainRecord(value)) {
    return { valid: false, errors: ['envelope must be an object'] };
  }
  pushUnknownKeys(errors, value, RESULT_ENVELOPE_KEYS, 'envelope');
  if (value.version !== RESULT_ENVELOPE_VERSION) {
    errors.push(`version must be ${RESULT_ENVELOPE_VERSION}`);
  }
  if (!RESULT_ENVELOPE_STATUSES.includes(value.status)) {
    errors.push(`status must be one of: ${RESULT_ENVELOPE_STATUSES.join(', ')}`);
  }
  if (typeof value.summary !== 'string') {
    errors.push('summary must be a string');
  }
  if (!Array.isArray(value.claims)) {
    errors.push('claims must be an array');
  } else {
    value.claims.forEach((claim, i) => {
      const label = `claims[${i}]`;
      if (!isPlainRecord(claim)) {
        errors.push(`${label} must be an object`);
        return;
      }
      pushUnknownKeys(errors, claim, CLAIM_KEYS, label);
      if (!isNonEmptyString(claim.statement)) {
        errors.push(`${label}.statement must be a non-empty string`);
      }
      if (!Array.isArray(claim.evidenceRefs)) {
        errors.push(`${label}.evidenceRefs must be an array`);
      } else {
        claim.evidenceRefs.forEach((ref, j) => validateResultRef(ref, `${label}.evidenceRefs[${j}]`, errors));
      }
      if (claim.confidence !== undefined
        && (typeof claim.confidence !== 'number' || claim.confidence < 0 || claim.confidence > 1)) {
        errors.push(`${label}.confidence must be a number in [0,1]`);
      }
    });
  }
  if (!Array.isArray(value.evidenceRefs)) {
    errors.push('evidenceRefs must be an array');
  } else {
    value.evidenceRefs.forEach((ref, i) => validateResultRef(ref, `evidenceRefs[${i}]`, errors));
  }
  if (!Array.isArray(value.artifactRefs)) {
    errors.push('artifactRefs must be an array');
  } else {
    value.artifactRefs.forEach((ref, i) => validateResultRef(ref, `artifactRefs[${i}]`, errors));
  }
  if (!Array.isArray(value.unresolved)) {
    errors.push('unresolved must be an array');
  } else {
    value.unresolved.forEach((entry, i) => {
      const label = `unresolved[${i}]`;
      if (!isPlainRecord(entry)) {
        errors.push(`${label} must be an object`);
        return;
      }
      pushUnknownKeys(errors, entry, UNRESOLVED_KEYS, label);
      if (!isNonEmptyString(entry.reason)) {
        errors.push(`${label}.reason must be a non-empty string`);
      }
      if (entry.ref !== undefined) validateResultRef(entry.ref, `${label}.ref`, errors);
    });
  }
  if (!isPlainRecord(value.provenance)) {
    errors.push('provenance must be an object');
  } else if (!isNonEmptyString(value.provenance.producer)) {
    errors.push('provenance.producer must be a non-empty string');
  }
  return { valid: errors.length === 0, errors };
}
