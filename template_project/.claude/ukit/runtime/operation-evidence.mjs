// Adapter-normalized proof only; neither native output nor agent prose is evidence here.
const MAX_OPERATIONS = 16;
const validRemoteSync = (r) => Boolean(r) && typeof r === 'object' && ['remote', 'ref', 'sha'].every((k) => typeof r[k] === 'string' && r[k].length > 0 && r[k].length <= 256);
export function compactOperation(operation) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) return { invalid: true };
  const bounded = (value) => typeof value === 'string' && value.length > 0 && value.length <= 256;
  if (!bounded(operation.domain) || !bounded(operation.scope)
    || !['mutation', 'state'].includes(operation.role)
    || (operation.target !== null && !bounded(operation.target))
    || (operation.state !== undefined && !bounded(operation.state))
    || (operation.presentTargets != null && (!Array.isArray(operation.presentTargets)
      || operation.presentTargets.length > 256 || !operation.presentTargets.every(bounded)))) return { invalid: true };
  return { domain: operation.domain, scope: operation.scope, role: operation.role, target: operation.target,
    ...(operation.state !== undefined ? { state: operation.state } : {}),
    ...(operation.presentTargets !== undefined ? { presentTargets: operation.presentTargets === null ? null : [...operation.presentTargets] } : {}),
    complete: operation.complete === true, ...(validRemoteSync(operation.remoteSync) ? { remoteSync: { ...operation.remoteSync } } : {}) };
}
export function foldOperationEvidence(bank = {}, receipt, ledger) {
  const raw = receipt?.operation;
  if (raw?.invalid === true) return { ...bank, overflow: true };
  const op = raw?.presentTargets === null && receipt.success !== true
    ? { ...raw, presentTargets: undefined } : raw;
  if (!op || !ledger.taskInstanceId || receipt.taskInstanceId !== ledger.taskInstanceId
    || receipt.sessionKey !== ledger.sessionKey || typeof op.domain !== 'string'
    || typeof op.scope !== 'string' || !['mutation', 'state'].includes(op.role)) return bank;
  const bounded = (value) => typeof value === 'string' && value.length > 0 && value.length <= 256;
  if (!bounded(op.domain) || !bounded(op.scope)
    || (op.target !== null && !bounded(op.target))
    || (op.state !== undefined && !bounded(op.state))
    || (op.presentTargets !== undefined && (!Array.isArray(op.presentTargets)
      || op.presentTargets.length > 256 || !op.presentTargets.every(bounded)))) {
    return { ...bank, overflow: true };
  }
  const key = JSON.stringify([op.domain, op.scope, op.role === 'state' ? null : op.target]);
  if (!Object.hasOwn(bank, key) && Object.keys(bank).filter((entry) => !['overflow', 'seenToolUseIds'].includes(entry)).length >= MAX_OPERATIONS) {
    return { ...bank, overflow: true }; // Never evict a known failure to make room for success.
  }
  const prior = bank[key] || {};
  const seen = Array.isArray(bank.seenToolUseIds) ? bank.seenToolUseIds : [];
  if (receipt.toolUseId && (seen.includes(receipt.toolUseId) || Object.values(bank).some((entry) =>
    [entry?.mutation, entry?.state].some((proof) => proof?.toolUseId === receipt.toolUseId)))) return bank;
  if (receipt.toolUseId && (!bounded(receipt.toolUseId) || seen.length >= 256)) return { ...bank, overflow: true };
  // A remote-parity observation (git ls-remote) must survive the clean-tree status check that normally follows
  // it: both are `state` receipts under one key, so the later status used to overwrite the remote proof. The
  // proof is stamped with the sequence it was observed at and carried over only while no mutation (failed or
  // not) of this domain/scope was recorded after it; the gate still compares its sha to live HEAD.
  const lastMutation = Object.values(bank).reduce((max, entry) => {
    const m = entry?.mutation;
    return m?.operation?.domain === op.domain && m.operation.scope === op.scope && Number.isSafeInteger(m.sequence) ? Math.max(max, m.sequence) : max;
  }, 0);
  const priorSync = prior.state?.operation?.remoteSync;
  const remoteSync = validRemoteSync(op.remoteSync) ? { ...op.remoteSync, observedSequence: receipt.sequence }
    : (op.role === 'state' && op.domain === 'git-integrity' && receipt.success === true && op.complete === true
      && validRemoteSync(priorSync) && Number.isSafeInteger(priorSync.observedSequence) && priorSync.observedSequence > lastMutation)
      ? { ...priorSync } : null;
  const proof = { success: receipt.success === true, sequence: receipt.sequence,
    toolUseId: receipt.toolUseId, taskInstanceId: receipt.taskInstanceId,
    sessionKey: receipt.sessionKey, operation: {
      domain: op.domain, scope: op.scope, role: op.role, target: op.target,
      ...(op.state !== undefined ? { state: op.state } : {}),
      ...(op.presentTargets !== undefined ? { presentTargets: [...op.presentTargets] } : {}),
      complete: op.complete === true,
      ...(remoteSync ? { remoteSync } : {}),
    } };
  return { ...bank, seenToolUseIds: receipt.toolUseId ? [...seen, receipt.toolUseId] : seen,
    [key]: { ...prior, [op.role]: proof } };
}

export function conditionalAbsenceGoal(promptText, target) {
  if (typeof target !== 'string' || !/^[a-f0-9]{8}(?:[a-f0-9-]{0,28})$/.test(target)) return false;
  const text = String(promptText || '').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').toLowerCase();
  return text.split(/[\n;.,]/).some((clause) => clause.split(/\s+/).some((word) => word === target)
    && /\b(?:cron|scheduled\s+job)\b/.test(clause)
    && /\b(?:delete|remove|cancel|xoa|huy)\b/.test(clause)
    && !/\b(?:do not|don't|never|khong|dung)\b/.test(clause)
    && /\b(?:if\s+(?:it\s+)?(?:still\s+)?exists|if\s+present|neu\s+(?:van\s+|con\s+)?ton tai)\b/.test(clause));
}

export function operationEvidenceStatus(goal, ledger = {}) {
  if (!goal || typeof goal.domain !== 'string' || !goal.domain || typeof goal.desiredState !== 'string'
    || !goal.desiredState || (goal.target !== null && (typeof goal.target !== 'string' || !goal.target))
    || !['ensure-state', 'execute-and-verify'].includes(goal.completionSemantics)) return null;
  const incomplete = { complete: false, operationProof: null };
  if (!ledger.taskInstanceId || !ledger.sessionKey || !goal.scope || ledger.operationBank?.overflow) return incomplete;
  const entries = Object.values(ledger.operationBank || {});
  const matches = (r) => r?.taskInstanceId === ledger.taskInstanceId && r.sessionKey === ledger.sessionKey
    && r.operation?.domain === goal.domain && r.operation.scope === goal.scope;
  const attempts = entries.map((e) => e.mutation).filter(matches);
  // Named verbs/services are ALL required: a receipt for another target never stands in for one.
  const requiredTargets = Array.isArray(goal.requiredTargets) && goal.requiredTargets.length > 0 ? goal.requiredTargets : [goal.target];
  const latestFor = (target) => attempts.filter((r) => r.operation.target === target).sort((a, b) => b.sequence - a.sequence)[0];
  const proofs = requiredTargets.map(latestFor);
  const attempt = proofs[0];
  const observation = entries.map((e) => e.state).filter(matches).sort((a, b) => b.sequence - a.sequence)[0];
  const op = observation?.operation;
  const absent = goal.desiredState === 'absent' && Array.isArray(op?.presentTargets)
    && op.presentTargets.every((id) => typeof id === 'string')
    && (goal.target === null ? op.presentTargets.length === 0 : !op.presentTargets.includes(goal.target));
  const stateMatches = op?.state === goal.desiredState
    && (absent || (!Object.hasOwn(op || {}, 'presentTargets') && op?.target === goal.target));
  if (!observation?.success || !observation.toolUseId || !Number.isSafeInteger(observation.sequence)
    || op.complete !== true || !stateMatches) return incomplete;
  // Independent postcondition (masked/failed commit+push recovery): the REMOTE itself (git ls-remote, observed
  // after every mutation attempt) must report live HEAD on this branch's own tracking remote, with a clean tree.
  // `ledger.gitAuthority` is the gate-time local truth; without it (or on any mismatch) nothing is proven.
  const auth = ledger.gitAuthority;
  if (goal.domain === 'git-integrity' && validRemoteSync(op.remoteSync) && auth && auth.clean === true
    && requiredTargets.every((t) => t === 'commit' || t === 'push' || (t === 'tag' && Array.isArray(auth.tagsAtHead) && auth.tagsAtHead.length > 0))
    && attempts.every((r) => (Number.isSafeInteger(op.remoteSync.observedSequence) ? op.remoteSync.observedSequence : observation.sequence) > r.sequence)
    && op.remoteSync.sha === auth.head && op.remoteSync.ref === `refs/heads/${auth.branch}`
    && op.remoteSync.remote === auth.remote) return { complete: true, operationProof: 'remote-parity' };
  // A remote observation that disagrees with live local truth is divergence, not a verified state: it can never
  // be discharged by the fallback below just because a push command exited 0.
  if (goal.domain === 'git-integrity' && validRemoteSync(op.remoteSync) && auth
    && (op.remoteSync.sha !== auth.head || op.remoteSync.ref !== `refs/heads/${auth.branch}`
      || (auth.remote && op.remoteSync.remote !== auth.remote))) return incomplete;
  // Ensuring a state does not promise execution. A fresh native observation after
  // every attempt proves the postcondition even when an already-absent delete failed.
  if (goal.completionSemantics === 'ensure-state'
    && attempts.every((proof) => Number.isSafeInteger(proof.sequence) && observation.sequence > proof.sequence)) {
    return { complete: true, operationProof: 'desired-state-only' };
  }
  if (!proofs.every((proof) => proof?.success && proof.toolUseId && observation.toolUseId
    && observation.sequence > proof.sequence)) return incomplete;
  return { complete: true, operationProof: 'executed-and-verified' };
}

export function operationCompletionPolicy(contract, _adapterGoal, ledger) {
  const kind = String(contract?.taskKind || '').toUpperCase();
  if (!['OPERATIONAL', 'MIXED', 'CONFIGURATION'].includes(kind)
    || (kind === 'CONFIGURATION' && contract.configurationScope !== 'external')) return null;
  return operationEvidenceStatus(contract.operationGoal, ledger) || { complete: false, operationProof: null };
}
