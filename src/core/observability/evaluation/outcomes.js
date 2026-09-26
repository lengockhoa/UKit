// outcomes.js (TASK-013, SPEC §5 DF2-FR13, §7, §8) — canonical outcome
// signals. One write-time seam:
//
//   recordOutcome({recorder, ref?, verdict, kind, source?, sessionId?,
//     evidenceRefs?}) → EmitResult
//
// EmitResult is the recorder's own { status: 'accepted'|'dropped', reason? }
// so callers see the true fate; only caller-side validation failures are
// invented here: bad verdict → dropped/invalid-verdict, bad kind →
// dropped/invalid-kind, missing recorder → dropped/recorder-missing.
// Off-stage → the recorder's own dropped/stage-off (this module never
// bypasses the gate, and never throws — a caller can always log the result
// and move on).
//
// Payload (SPEC §7): {verdict, kind, source, trace_ref|execution_ref,
// evidence_refs[], ref:{kind:'trace'|'execution'|'unresolved', value?}}.
// `ref` is honest joining: a resolved ref lands BOTH as a typed
// {kind,value} and as the SPEC-shaped trace_ref/execution_ref field; a
// missing or ambiguous ref emits ref:{kind:'unresolved'} — never guessed,
// never fabricated (SPEC §8 honesty + task test 3). trace_ref/execution_ref
// are omitted when unresolved rather than filled with a placeholder.
//
// Payload discipline: metadata only. Free-form feedback text is denied at
// the sanitize boundary anyway; this module never puts it in a payload —
// pass ids via sessionId/evidenceRefs instead.

const VERDICTS = new Set(['accepted', 'rejected', 'revised', 'unknown']);
const KINDS = new Set(['user-correction', 'acceptance', 'verification', 'manual']);
const REF_KINDS = new Set(['trace', 'execution']);
const EVIDENCE_REFS_MAX = 32;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

// One honest resolution: 'trace'|'execution' → {kind,value}; anything else
// → {kind:'unresolved'}. Accepts {kind,value}, {trace_ref}, {execution_ref},
// {traceRef}, {executionRef} so callers pass whichever shape their record
// already carries; a bare string is ambiguous between the two ref kinds and
// resolves honestly to unresolved rather than guessing the join key.
function resolveRef(ref) {
  if (!isPlainObject(ref)) return { kind: 'unresolved' };
  if (REF_KINDS.has(ref.kind) && isNonEmptyString(ref.value)) {
    return { kind: ref.kind, value: ref.value };
  }
  const trace = ref.trace_ref ?? ref.traceRef;
  if (isNonEmptyString(trace)) return { kind: 'trace', value: trace };
  const execution = ref.execution_ref ?? ref.executionRef;
  if (isNonEmptyString(execution)) return { kind: 'execution', value: execution };
  return { kind: 'unresolved' };
}

function cleanEvidenceRefs(refs) {
  if (!Array.isArray(refs)) return [];
  return refs.filter(isNonEmptyString).slice(0, EVIDENCE_REFS_MAX);
}

export function recordOutcome({ recorder, ref, verdict, kind, source, sessionId, evidenceRefs } = {}) {
  if (!VERDICTS.has(verdict)) {
    return { status: 'dropped', reason: 'invalid-verdict' };
  }
  if (!KINDS.has(kind)) {
    return { status: 'dropped', reason: 'invalid-kind' };
  }
  if (!recorder || typeof recorder.emit !== 'function') {
    return { status: 'dropped', reason: 'recorder-missing' };
  }

  const resolved = resolveRef(ref);
  const payload = {
    verdict,
    kind,
    source: isNonEmptyString(source) ? source : 'unknown',
    ref: resolved,
    evidence_refs: cleanEvidenceRefs(evidenceRefs),
  };
  if (resolved.kind === 'trace') payload.trace_ref = resolved.value;
  if (resolved.kind === 'execution') payload.execution_ref = resolved.value;

  const record = { semantic_name: 'outcome.observed', payload };
  if (isNonEmptyString(sessionId)) record.session_id = sessionId;

  // emit() is already never-throw and returns a typed EmitResult; the guard
  // keeps this seam honest even if a caller hands it a hand-rolled recorder
  // that violates that contract.
  try {
    return recorder.emit(record);
  } catch {
    return { status: 'dropped', reason: 'recorder-error' };
  }
}
