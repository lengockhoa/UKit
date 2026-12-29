// Adapter-normalized proof only; neither native output nor agent prose is evidence here.
const MAX_OPERATIONS = 16;
const validRemoteSync = (r) => Boolean(r) && typeof r === 'object' && ['remote', 'ref', 'sha'].every((k) => typeof r[k] === 'string' && r[k].length > 0 && r[k].length <= 256);
export function githubRepository(value) {
  const match = String(value || '').match(/^(?:https:\/\/github\.com\/|git@github\.com:)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return match ? match[1].toLowerCase() : null;
}
const validGithubView = (g) => Boolean(g) && typeof g === 'object'
  && (g.repo === undefined || (typeof g.repo === 'string' && g.repo.length > 0 && g.repo.length <= 256))
  && typeof g.url === 'string' && g.url.length > 0 && g.url.length <= 256
  && ['PUBLIC', 'PRIVATE', 'INTERNAL'].includes(g.visibility);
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
    ...(bounded(operation.candidate) ? { candidate: operation.candidate } : {}),
    ...(bounded(operation.integrity) ? { integrity: operation.integrity, ...(bounded(operation.integrityFor) ? { integrityFor: operation.integrityFor } : {}) } : {}),
    ...(operation.presentTargets !== undefined ? { presentTargets: operation.presentTargets === null ? null : [...operation.presentTargets] } : {}),
    complete: operation.complete === true, ...(validRemoteSync(operation.remoteSync) ? { remoteSync: { ...operation.remoteSync } } : {}),
    ...(validGithubView(operation.github) ? { github: { ...operation.github } } : {}) };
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
  // Dedup per (toolUseId, domain): one chained command may prove several goals, never the same goal twice.
  const seenKey = `${receipt.toolUseId}|${op.domain}`;
  if (receipt.toolUseId && (seen.includes(seenKey) || seen.includes(receipt.toolUseId) || Object.values(bank).some((entry) =>
    [entry?.mutation, entry?.state].some((proof) => proof?.toolUseId === receipt.toolUseId && proof.operation?.domain === op.domain)))) return bank;
  if (receipt.toolUseId && (!bounded(receipt.toolUseId) || seen.length >= 256)) return { ...bank, overflow: true };
  // Carry remote parity across successful state checks only until the next mutation; gate checks live HEAD.
  const lastMutation = Object.values(bank).reduce((max, entry) => {
    const m = entry?.mutation;
    return m?.operation?.domain === op.domain && m.operation.scope === op.scope && Number.isSafeInteger(m.sequence) ? Math.max(max, m.sequence) : max;
  }, 0);
  const priorSync = prior.state?.operation?.remoteSync;
  const remoteSync = validRemoteSync(op.remoteSync) ? { ...op.remoteSync, observedSequence: receipt.sequence }
    : (op.role === 'state' && op.domain === 'git-integrity' && receipt.success === true && op.complete === true
      && validRemoteSync(priorSync) && Number.isSafeInteger(priorSync.observedSequence) && priorSync.observedSequence > lastMutation)
      ? { ...priorSync } : null;
  // Carry visibility through subsequent state checks only until the next mutation.
  const priorGithub = prior.state?.operation?.github;
  const github = validGithubView(op.github) ? { ...op.github, observedSequence: receipt.sequence }
    : (op.role === 'state' && op.domain === 'git-integrity' && receipt.success === true && op.complete === true
      && validGithubView(priorGithub) && Number.isSafeInteger(priorGithub.observedSequence)
      && priorGithub.observedSequence > lastMutation) ? { ...priorGithub } : null;
  const own = bounded(op.integrity) && (op.role === 'mutation' || bounded(op.integrityFor));
  const kept = !own && op.role === 'state' && op.complete === true && prior.state?.sequence > lastMutation
    && op.state === `published:${prior.state.operation.integrityFor}`;
  const src = own ? op : kept ? prior.state.operation : {};
  const { integrity, integrityFor } = src;
  const proof = { success: receipt.success === true, exitStatusUnproven: receipt.exitStatusUnproven === true, sequence: receipt.sequence,
    toolUseId: receipt.toolUseId, taskInstanceId: receipt.taskInstanceId,
    sessionKey: receipt.sessionKey, operation: {
      domain: op.domain, scope: op.scope, role: op.role, target: op.target,
      ...(op.state !== undefined ? { state: op.state } : {}),
      ...(bounded(op.candidate) ? { candidate: op.candidate } : {}),
      ...(integrity ? { integrity, ...(integrityFor ? { integrityFor } : {}) } : {}),
      ...(op.presentTargets !== undefined ? { presentTargets: [...op.presentTargets] } : {}),
      complete: op.complete === true,
      ...(remoteSync ? { remoteSync } : {}),
      ...(github ? { github } : {}),
    } };
  return { ...bank, seenToolUseIds: receipt.toolUseId ? [...seen, seenKey] : seen,
    [key]: { ...prior, [op.role]: proof } };
}

export function conditionalAbsenceGoal(promptText, target) {
  if (typeof target !== 'string' || !/^[a-f0-9]{8}(?:[a-f0-9-]{0,28})$/.test(target)) return false;
  // Lowercase BEFORE folding diacritics so a capital "Đ" folds to "d" like "đ" does.
  const lowered = String(promptText || '').toLowerCase();
  const text = lowered.normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  const rawClauses = lowered.normalize('NFC').split(/[\n;.,]/);
  // "đừng" (do not) and "dùng" (use) fold to the same ASCII: negate only on the real "đừng"
  // or an ASCII-typed "dung", never on the accented verb "dùng".
  const negatedRaw = (i) => /(?<![\p{L}])(?:đừng|dung)(?![\p{L}])/u.test(rawClauses[i] ?? '');
  return text.split(/[\n;.,]/).some((clause, i) => clause.split(/\s+/).some((word) => word === target)
    && /\b(?:cron|scheduled\s+job)\b/.test(clause)
    && /\b(?:delete|remove|cancel|xoa|huy)\b/.test(clause)
    && !/\b(?:do not|don't|never|khong)\b/.test(clause)
    && !negatedRaw(i)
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
  // "Cancel every job" names no id: each job it did try to delete stands for itself (the empty list proves the rest).
  const everyJob = goal.domain === 'scheduled-job' && goal.target === null && attempts.length > 0;
  let proofs = (everyJob ? [...new Set(attempts.map((r) => r.operation.target))] : requiredTargets).map(latestFor);
  // A delete that failed (a mistyped id) beside one that worked is not a job left over: the final list decides that.
  if (everyJob && proofs.some((r) => r.success === true)) proofs = proofs.filter((r) => r.success === true || r.exitStatusUnproven);
  const attempt = proofs[0];
  const observation = entries.map((e) => e.state).filter(matches).sort((a, b) => b.sequence - a.sequence)[0];
  const op = observation?.operation;
  const absent = goal.desiredState === 'absent' && Array.isArray(op?.presentTargets)
    && op.presentTargets.every((id) => typeof id === 'string')
    && (goal.target === null ? op.presentTargets.length === 0 : !op.presentTargets.includes(goal.target));
  const stateMatches = op?.state === goal.desiredState
    && (absent || (!Object.hasOwn(op || {}, 'presentTargets') && op?.target === goal.target));
  if (!observation?.success || observation.exitStatusUnproven || !observation.toolUseId || !Number.isSafeInteger(observation.sequence)
    || op.complete !== true || !stateMatches) return incomplete;
  // Ordered to remove every job and none was ever tried: the empty native list just matched above is the proof.
  if (goal.every === true && goal.domain === 'scheduled-job' && goal.target === null && goal.desiredState === 'absent'
    && attempts.length === 0) return { complete: true, operationProof: 'desired-state-only' };
  // Execute-and-verify requires a successful, exit-proven native mutation for EVERY target.
  // Remote parity proves the resulting state, never that a masked/failed/missing operation executed.
  const executed = proofs.every((proof) => proof?.success === true && !proof.exitStatusUnproven
    && proof.toolUseId && Number.isSafeInteger(proof.sequence) && proof.sequence > 0
    && observation.sequence > proof.sequence);
  const auth = ledger.gitAuthority;
  // Remote parity does not prove repository visibility. Bind native GitHub state to the live remote.
  if (goal.visibility === 'PRIVATE' && !(validGithubView(op?.github)
    && op.github.visibility === 'PRIVATE' && githubRepository(auth?.remoteUrl) !== null
    && githubRepository(op.github.url) === githubRepository(auth.remoteUrl))) return incomplete;
  // Commit/push prove committed history; an explicit clean goal still owns the whole tree.
  const cleanEnough = auth?.clean === true || (auth?.trackedClean === true && !requiredTargets.includes('clean'));
  if (goal.domain === 'git-integrity' && executed && validRemoteSync(op.remoteSync) && cleanEnough
    && requiredTargets.every((t) => t === 'commit' || t === 'push' || t === 'clean' || (t === 'tag' && Array.isArray(auth.tagsAtHead) && auth.tagsAtHead.length > 0))
    && attempts.every((r) => (Number.isSafeInteger(op.remoteSync.observedSequence) ? op.remoteSync.observedSequence : observation.sequence) > r.sequence)
    && op.remoteSync.sha === auth.head && op.remoteSync.ref === `refs/heads/${auth.branch}`
    && op.remoteSync.remote === auth.remote) return { complete: true, operationProof: 'remote-parity' };
  // Push needs remote proof; divergent observations cannot fall back to local checks.
  if (goal.domain === 'git-integrity' && requiredTargets.includes('push')) return incomplete;
  if (goal.domain === 'git-integrity' && validRemoteSync(op.remoteSync) && auth
    && (op.remoteSync.sha !== auth.head || op.remoteSync.ref !== `refs/heads/${auth.branch}`
      || (auth.remote && op.remoteSync.remote !== auth.remote))) return incomplete;
  // Ensuring a state does not promise execution. A fresh native observation after
  // every attempt proves the postcondition even when an already-absent delete failed.
  if (goal.completionSemantics === 'ensure-state'
    && attempts.every((proof) => Number.isSafeInteger(proof.sequence) && observation.sequence > proof.sequence)) {
    return { complete: true, operationProof: 'desired-state-only' };
  }
  if (!executed) return incomplete;
  return { complete: true, operationProof: 'executed-and-verified' };
}

// Every independent native obligation of the contract. `operationGoals` lists them all (a prompt that orders
// commit/push AND a script deploy owns both); `operationGoal` stays the primary for older readers. A stale list
// whose head is not exactly the primary goal (stale after a re-route that only replaced operationGoal) is
// ignored rather than trusted.
export function contractOperationGoals(contract) {
  const primary = contract?.operationGoal;
  if (!primary) return [];
  const list = Array.isArray(contract.operationGoals) ? contract.operationGoals.filter((goal) => goal && typeof goal === 'object') : [];
  return list.length > 1 && JSON.stringify(list[0]) === JSON.stringify(primary) ? list.slice(0, 4) : [primary];
}

// A task-owned native mutation attempt (successful or not) for this goal. Completion evidence only: it never
// gates whether an operation may run, it only separates "attempted, now prove it" from "not yet attempted".
export function operationAttempted(goal, ledger = {}) {
  if (!goal || !ledger.taskInstanceId || !ledger.sessionKey || !goal.scope) return false;
  return Object.entries(ledger.operationBank || {}).some(([key, entry]) => key !== 'overflow' && key !== 'seenToolUseIds'
    && entry?.mutation?.taskInstanceId === ledger.taskInstanceId && entry.mutation.sessionKey === ledger.sessionKey
    && entry.mutation.operation?.domain === goal.domain && entry.mutation.operation.scope === goal.scope);
}

export function operationCompletionPolicy(contract, _adapterGoal, ledger) {
  if (contract?.publication && !contract.operationGoal) return null; // Publication uses the registry-bound release-publication proof.
  const kind = String(contract?.taskKind || '').toUpperCase();
  if (!['OPERATIONAL', 'MIXED', 'CONFIGURATION'].includes(kind)
    || (kind === 'CONFIGURATION' && contract.configurationScope !== 'external')) return null;
  const goals = contractOperationGoals(contract);
  if (goals.length <= 1) return operationEvidenceStatus(contract.operationGoal, ledger) || { complete: false, operationProof: null };
  // Multi-operation task: each independent goal needs its own proof; one never stands in for another.
  const statuses = goals.map((goal) => ({ goal, status: operationEvidenceStatus(goal, ledger) || { complete: false, operationProof: null } }));
  const unmet = statuses.filter((entry) => entry.status.complete !== true).map((entry) => entry.goal);
  return { complete: unmet.length === 0, operationProof: unmet.length === 0 ? statuses.map((entry) => entry.status.operationProof).join('+') : null,
    unmetGoals: unmet };
}
