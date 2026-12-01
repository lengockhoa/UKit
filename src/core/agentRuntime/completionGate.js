// Deterministic completion-evidence evaluator (G5 / TASK-003).
// Pure module: no I/O, no runtimeConfig reads, no adapter/context imports.
// Maps requirements × checks × operationRefs (+ optional G4 vmStatus,
// optional modelJudgment) to a frozen CompletionVerdict with precedence
// FAILED > FIX_REQUIRED > MORE_EVIDENCE > PASS.
//
// The installed execution-ledger.mjs remains the completion authority —
// its evaluateCompletion result shape may be fed here as a fixture, but it
// is never imported and never edited. A model-review layer may only ask for
// more evidence: `modelJudgment` is recorded on the verdict and can
// *downgrade* a PASS to MORE_EVIDENCE, but never converts FAIL→PASS.

import { isTerminal } from './contract.js';

export const COMPLETION_VERDICTS = Object.freeze([
  'PASS',
  'MORE_EVIDENCE',
  'FIX_REQUIRED',
  'FAILED',
]);

// vm terminal states that mean the run itself failed — not merely unproven.
const VM_FAILED_STATES = new Set(['failed', 'cancelled']);
// vm states that mean evidence is unusable until recovery completes.
const VM_FIX_STATES = new Set(['recovery_required']);

const PASS_STATUSES = new Set(['passed', 'pass', 'ok', 'success']);
const FAIL_STATUSES = new Set(['failed', 'fail', 'error']);
const WARN_STATUSES = new Set(['warning', 'warn', 'skipped', 'indeterminate']);

function normStatus(status) {
  const s = typeof status === 'string' ? status.toLowerCase() : '';
  if (PASS_STATUSES.has(s)) return 'passed';
  if (FAIL_STATUSES.has(s)) return 'failed';
  if (WARN_STATUSES.has(s)) return 'warning';
  return 'unproven';
}

// A check proves a requirement when ids match: check.requirementId → req.id,
// or req.checkId → check.checkId. Either direction is accepted so callers may
// key evidence from whichever side they own.
function checkFor(req, checks) {
  if (req == null || typeof req !== 'object') return undefined;
  return checks.find(
    (c) =>
      c != null
      && typeof c === 'object'
      && ((typeof c.requirementId === 'string' && c.requirementId === req.id)
        || (typeof req.checkId === 'string' && c.checkId === req.checkId)),
  );
}

// Evidence is stale when it was produced against a different patch/head than
// the operation now carries. Stale ≠ missing: the work must be re-verified,
// which is rework (FIX_REQUIRED), not just more evidence.
function isStale(check, operationRefs) {
  if (!check || !operationRefs || typeof operationRefs !== 'object') return false;
  if (operationRefs.patchId != null && check.patchId != null
    && check.patchId !== operationRefs.patchId) return true;
  if (operationRefs.head != null && check.head != null
    && check.head !== operationRefs.head) return true;
  return false;
}

export function evaluateCompletionEvidence({
  requirements,
  checks,
  operationRefs,
  vmStatus,
  modelJudgment,
  now,
} = {}) {
  const nowMs = typeof now === 'number' ? now : Date.now();
  const reqs = Array.isArray(requirements) ? requirements : [];
  const checkList = Array.isArray(checks) ? checks : [];
  const refs = operationRefs != null && typeof operationRefs === 'object'
    ? operationRefs
    : null;

  const satisfied = [];
  const missing = [];
  const unprovenRequirements = [];
  const failedChecks = [];
  const staleEvidence = [];
  const warnings = [];

  for (const req of reqs) {
    const reqId = req != null && req.id != null ? String(req.id) : 'unknown';
    const check = checkFor(req, checkList);

    if (!check) {
      missing.push(reqId);
      unprovenRequirements.push(reqId);
      continue;
    }

    const status = normStatus(check.status);
    const stale = isStale(check, refs);

    if (stale) {
      staleEvidence.push(Object.freeze({
        checkId: check.checkId != null ? String(check.checkId) : reqId,
        evidenceRef: check.evidenceRef != null ? String(check.evidenceRef) : null,
        patchId: check.patchId != null ? check.patchId : null,
      }));
      unprovenRequirements.push(reqId);
      continue;
    }

    if (status === 'failed') {
      failedChecks.push(Object.freeze({
        checkId: check.checkId != null ? String(check.checkId) : reqId,
        evidenceRef: check.evidenceRef != null ? String(check.evidenceRef) : null,
      }));
      continue;
    }

    if (status === 'warning') {
      warnings.push(reqId);
      unprovenRequirements.push(reqId);
      continue;
    }

    if (status === 'passed') {
      satisfied.push(reqId);
      continue;
    }

    unprovenRequirements.push(reqId);
  }

  // vm state never permits PASS: terminal failure → FAILED, recovery →
  // rework, any other non-terminal state → the operation is still in flight
  // so evidence cannot yet prove completion.
  const vmFailed = typeof vmStatus === 'string' && VM_FAILED_STATES.has(vmStatus);
  const vmRecovery = typeof vmStatus === 'string' && VM_FIX_STATES.has(vmStatus);
  const vmInFlight = typeof vmStatus === 'string'
    && !vmFailed && !vmRecovery && !isTerminal(vmStatus) && vmStatus !== 'completed';

  // Non-zero exit status = failed verification run → rework required.
  const exitFailed = refs != null
    && typeof refs.exitStatus === 'number'
    && refs.exitStatus !== 0;

  let verdict = 'PASS';
  if (missing.length > 0 || unprovenRequirements.length > 0 || vmInFlight) {
    verdict = 'MORE_EVIDENCE';
  }
  if (staleEvidence.length > 0 || exitFailed || vmRecovery) {
    verdict = 'FIX_REQUIRED';
  }
  if (failedChecks.length > 0 || vmFailed) {
    verdict = 'FAILED';
  }

  // modelJudgment may only request more evidence, never promote (enforced
  // below: a judgment can downgrade PASS → MORE_EVIDENCE, nothing else). When
  // model-backed, the judgment MUST originate from the decision plane
  // (unic-decision, a bounded verdict question) — never a general LLM call.
  const judgment = modelJudgment != null
    ? (typeof modelJudgment === 'string' ? modelJudgment : String(modelJudgment))
    : null;
  if (verdict === 'PASS' && judgment != null && judgment !== 'pass') {
    verdict = 'MORE_EVIDENCE';
  }

  return Object.freeze({
    verdict,
    satisfied: Object.freeze(satisfied),
    missing: Object.freeze(missing),
    failedChecks: Object.freeze(failedChecks),
    unprovenRequirements: Object.freeze(unprovenRequirements),
    staleEvidence: Object.freeze(staleEvidence),
    warnings: Object.freeze(warnings),
    patchId: refs != null && refs.patchId != null ? refs.patchId : undefined,
    vmStatus: typeof vmStatus === 'string' ? vmStatus : undefined,
    modelJudgment: judgment != null ? judgment : undefined,
    evaluatedAt: nowMs,
  });
}
