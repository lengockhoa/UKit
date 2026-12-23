// decision-accept-route.mjs — route-level accept application shared by the helper path
// (route-task.mjs finalizeTaskRoute) and the shipped hook (skill-router.sh). Reuses the pure
// policy in decision-accept.mjs; adds only the cached-decision store.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolveAcceptPolicy, decideAcceptance } from './decision-accept.mjs';
import { proposeConfirmation, readPendingConfirmation, renderProposal } from '../runtime/pending-confirmation.mjs';
import { readActive } from '../runtime/mission/store.mjs';
import { controllerStatus } from '../runtime/mission/controller.mjs';
import { ROUTE_CONTRACT_VERSION, ROUTE_SHADOW_QUESTIONS, resolveDecisionPlaneStage } from './route-resolver.mjs';

// The emitted route never waits on the gateway: the detached `--decision-shadow` pass stores the raw accepted
// result in .ukit/storage/cache/accept-decisions.json (prompt hash + ROUTE_CONTRACT_VERSION) and the next route of
// the same prompt applies it through decideAcceptance (threshold, candidates and high-risk guard re-checked now).
// Accept disabled or stage off|shadow never touches the cache. No entry => typed 'unavailable' receipt.
const ACCEPT_CACHE_MAX_ENTRIES = 20;
export const ACCEPT_KEY = 'route.intent-kind.v1';

function acceptCachePath(rootDir) {
  return path.join(rootDir, '.ukit', 'storage', 'cache', 'accept-decisions.json');
}

function acceptCacheKey(promptText) {
  return crypto.createHash('sha256')
    .update(`${ROUTE_CONTRACT_VERSION}\n${String(promptText ?? '')}`)
    .digest('hex').slice(0, 32);
}

// A gateway answer is definitive when the batch came back 'accepted' or the model explicitly 'abstained';
// only 'accepted' entries are applied. Timeouts / 'unavailable' / 'invalid' are never cached (a later pass may retry).
const DEFINITIVE_STATUSES = new Set(['accepted', 'abstained']);

// V5-14: an answer counts only for the question it was given. When the handled options (or who they apply to) change, the
// stored answer - and an owner choice kept on it - is reassessed by asking again. Entries from before this field still count.
const questionDigest = () => crypto.createHash('sha256')
  .update(JSON.stringify(ROUTE_SHADOW_QUESTIONS.find((q) => q.decisionKey === ACCEPT_KEY) ?? null)).digest('hex').slice(0, 16);
const sameQuestion = (entry) => !entry?.question || entry.question === questionDigest();

function readAcceptCacheEntry(rootDir, promptText) {
  try {
    const cache = JSON.parse(fs.readFileSync(acceptCachePath(rootDir), 'utf8'));
    const entry = cache?.entries?.[acceptCacheKey(promptText)];
    return entry && typeof entry === 'object' && DEFINITIVE_STATUSES.has(entry.status) && sameQuestion(entry) ? entry : null;
  } catch {
    return null;
  }
}

function readAcceptCachedResult(rootDir, promptText) {
  const entry = readAcceptCacheEntry(rootDir, promptText);
  return entry?.status === 'accepted' ? entry : null;
}

// true once the gateway gave a definitive answer for this prompt -> no second gateway call. An answer that belongs to
// another controller generation can never be applied again, so it does not count: the next pass asks once more.
// `includeStale` keeps the late-apply path able to record the refusal (`controller-changed`) of such an answer.
export function hasAcceptCachedResult(rootDir, promptText, { includeStale = false } = {}) {
  const entry = readAcceptCacheEntry(rootDir, promptText);
  return entry !== null && (includeStale || !controllerChanged(entry.controller, rootDir));
}

// V5-03 fence: active mission controller lease, or null (no lease -> unchanged).
export function observeAcceptController(rootDir) {
  try {
    const mid = readActive(rootDir)?.activeMissionId;
    if (!mid) return null;
    const st = controllerStatus(rootDir, mid);
    return st.held ? { missionId: mid, owner: st.owner, generation: st.generation } : null;
  } catch {
    return null;
  }
}

function controllerChanged(bound, rootDir) {
  if (!bound) return false; // no lease at launch -> not fenced
  const now = observeAcceptController(rootDir);
  return !now || now.missionId !== bound.missionId || now.owner !== bound.owner || now.generation !== bound.generation;
}

// controller = lease at launch.
export function writeAcceptCachedResult(rootDir, promptText, result, controller = undefined) {
  try {
    if (!DEFINITIVE_STATUSES.has(result?.status)) return;
    const file = acceptCachePath(rootDir);
    let entries = {};
    try { entries = JSON.parse(fs.readFileSync(file, 'utf8'))?.entries ?? {}; } catch { entries = {}; }
    const key = acceptCacheKey(promptText);
    delete entries[key];
    entries[key] = {
      status: result.status,
      contractVersion: result.contractVersion ?? null,
      question: questionDigest(),
      observedModel: result.observedModel ?? null,
      answers: (Array.isArray(result.answers) ? result.answers : []).filter((a) => a?.decisionKey === ACCEPT_KEY),
      controller: controller === undefined ? observeAcceptController(rootDir) : controller,
    };
    const keys = Object.keys(entries).slice(-ACCEPT_CACHE_MAX_ENTRIES);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ entries: Object.fromEntries(keys.map((k) => [k, entries[k]])) }));
    fs.renameSync(tmp, file);
  } catch {
    // advisory cache
  }
}

// V5-14: a genuine tie is the owner's to settle. The prompt hook registers ONE short choice (recommended option first)
// through the ordinary pending-confirmation record; the reply is stored on the same cached answer, bound to the
// session that was asked: the same text elsewhere is still an open tie, and a newer gateway answer (which replaces
// the entry) needs a fresh decision.
const INTENT_LABELS = { informational: 'Chỉ trả lời', mutation: 'Sửa trực tiếp', investigation: 'Điều tra trước', review: 'Đánh giá', delivery: 'Bàn giao' };
export function offerRouteChoice({ rootDir, sessionId, engine = 'claude', taskInstanceId = null, promptText = '', outcome } = {}) {
  try {
    const choice = outcome?.choice;
    if (!rootDir || !sessionId || !choice) return null;
    const open = readPendingConfirmation(rootDir, sessionId);
    // never replaces another decision the owner is still asked for; an expired one no longer counts
    if (open && open.kind !== 'route-choice' && Date.now() <= Number(open.expiresAt)) return null;
    const scores = choice.difference?.scores ?? {};
    return renderProposal(proposeConfirmation({
      projectRoot: rootDir, sessionId, engine, taskInstanceId, kind: 'route-choice',
      action: { decisionKey: ACCEPT_KEY, promptKey: acceptCacheKey(promptText), question: questionDigest() },
      summary: 'Chọn cách xử lý yêu cầu này', impact: 'chỉ áp dụng cho yêu cầu hiện tại',
      options: choice.options.map(({ value }) => ({ id: value, label: INTENT_LABELS[value] ?? value, difference: Number.isFinite(scores[value]) ? `điểm ${scores[value]}` : '' })),
    }));
  } catch {
    return null; // advisory: deterministic route stands
  }
}
const ownerChoiceFor = (result, sessionId) => (sessionId && result?.ownerChoice?.sessionId === sessionId ? result.ownerChoice.value : null);
export function hasRouteOwnerChoice(rootDir, promptText, sessionId) {
  return Boolean(ownerChoiceFor(readAcceptCachedResult(rootDir, promptText), sessionId));
}
export function recordRouteOwnerChoice(rootDir, action, value, sessionId) {
  try {
    if (action?.decisionKey !== ACCEPT_KEY || !sameQuestion(action)) return false; // asked with other options
    const file = acceptCachePath(rootDir);
    const cache = JSON.parse(fs.readFileSync(file, 'utf8'));
    const entry = cache?.entries?.[action.promptKey];
    if (entry?.status !== 'accepted' || !sameQuestion(entry) || !sessionId) return false;
    entry.ownerChoice = { value, sessionId };
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(cache));
    fs.renameSync(tmp, file);
    return true;
  } catch {
    return false;
  }
}

// Opt-in same-turn accept: async spawn (so the hook's own deadline still fires), SIGKILL at deadlineMs. Any failure
// leaves the cache untouched and the deterministic route stands. Returns {status,...} or {status:'unavailable', fallbackCode}.
const DEFAULT_CLI_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'unic-decision.mjs');
export function buildAcceptBatch({ routeSummary, routingContext, deadlineMs, origin = 'inline' }) {
  const question = ROUTE_SHADOW_QUESTIONS.find((q) => q.decisionKey === ACCEPT_KEY);
  if (!question || !routeSummary?.intent?.kind) return null;
  const { family, ...wire } = question;
  return {
    // origin tags the batch so receipts/tests tell the hook's inline ask from the detached refresh.
    batchId: `route-accept-${origin === 'detached' ? 'detached-' : ''}${Date.now().toString(36)}`,
    boundary: 'route',
    deadlineMs,
    statePacket: {
      stateVersion: 1,
      taskClass: routingContext?.taskClass ?? routingContext?.taskType ?? 'unknown',
      intentSignals: routingContext?.intentMode ? [routingContext.intentMode] : [],
      targetClass: routingContext?.targetFile ? 'file-target' : 'no-target',
      execution: routeSummary?.executionMode ? { mode: routeSummary.executionMode } : {},
      riskSignals: routeSummary?.riskFloor?.codes ?? [],
    },
    // #460: ask for the per-label distribution the accept threshold needs (unic-decision encodeBatch)
    questions: [{ ...wire, askProbabilities: true }],
  };
}

export async function fetchAcceptDecisionInline({ rootDir, config, routeSummary, routingContext, deadlineMs, cliPath = null } = {}) {
  const stage = resolveDecisionPlaneStage(config);
  if (!resolveAcceptPolicy(config, stage).enabled) return { status: 'unavailable', fallbackCode: 'accept-disabled' };
  if (!Number.isFinite(deadlineMs) || deadlineMs < 300) return { status: 'unavailable', fallbackCode: 'no-budget' };
  // the adapter's own cumulative deadline sits below the kill timer (spawn + parse headroom)
  const launchController = observeAcceptController(rootDir);
  const batch = buildAcceptBatch({ routeSummary, routingContext, deadlineMs: Math.max(200, deadlineMs - 250) });
  if (!batch) return { status: 'unavailable', fallbackCode: 'no-question' };
  const promptText = routingContext?.lastExplicitUserPromptText || routingContext?.promptText || '';
  const result = await new Promise((resolve) => {
    let out = ''; let done = false; let child;
    const finish = (r) => { if (done) return; done = true; clearTimeout(timer); resolve(r); };
    const timer = setTimeout(() => { try { child?.kill('SIGKILL'); } catch { /* gone */ } finish({ status: 'unavailable', fallbackCode: 'deadline-exceeded' }); }, deadlineMs);
    try {
      child = spawn(process.execPath, [cliPath || process.env.UKIT_DECISION_CLI_PATH || DEFAULT_CLI_PATH, '--root', rootDir], { cwd: rootDir, stdio: ['pipe', 'pipe', 'ignore'] });
      child.on('error', () => finish({ status: 'unavailable', fallbackCode: 'adapter-spawn-failed' }));
      child.stdout.on('data', (c) => { if (out.length < 1_000_000) out += c; });
      child.on('close', (code) => {
        if (code !== 0 || !out) { finish({ status: 'unavailable', fallbackCode: 'adapter-spawn-failed' }); return; }
        try { finish(JSON.parse(out)); } catch { finish({ status: 'unavailable', fallbackCode: 'adapter-parse-failed' }); }
      });
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(batch));
    } catch { finish({ status: 'unavailable', fallbackCode: 'adapter-spawn-failed' }); }
  });
  writeAcceptCachedResult(rootDir, promptText, result, launchController);
  return result;
}

// V5-03/14: every applied decision (and every equivalent-options choice list) lands one short
// reason row in decisions.tsv. Lazy import keeps the hook path light when nothing was applied.
export async function logAcceptOutcome(rootDir, outcome, stage) {
  try {
    const r = outcome?.receipt;
    if (!rootDir || !r || (!outcome.applied && !outcome.choice)) return;
    const { appendDecisionReceipt } = await import('../runtime/execution-ledger.mjs');
    await appendDecisionReceipt(rootDir, outcome.applied
      ? {
        kind: 'applied', boundary: 'route', stage, outcomeClass: 'accept-applied',
        checkpoint: `reason=${r.reason || 'confident-in-candidate'} prev=${r.previousValue} new=${r.appliedValue} conf=${r.confidence} model=${r.observedModel}`,
        latencyClass: 'fast', decisionKeys: [r.decisionKey], agreement: 'disagree',
      }
      : {
        kind: 'fallback', boundary: 'route', stage, outcomeClass: 'choice-offered',
        checkpoint: `reason=equivalent-options recommended=${outcome.choice.recommended} options=${outcome.choice.options.map((o) => o.value).join('|')}`,
        latencyClass: 'fast', decisionKeys: [r.decisionKey], agreement: 'unknown', fallbackCode: 'equivalent-options',
      });
  } catch {
    // receipt loss is advisory
  }
}

async function logControllerRefusal(rootDir, outcome, stage) {
  try {
    const { appendDecisionReceipt } = await import('../runtime/execution-ledger.mjs');
    await appendDecisionReceipt(rootDir, {
      kind: 'fallback', boundary: 'route', stage, outcomeClass: 'accept-refused',
      checkpoint: 'reason=controller-changed', latencyClass: 'fast', decisionKeys: [outcome.receipt.decisionKey],
      agreement: 'unknown', fallbackCode: 'controller-changed',
    });
  } catch {
    // receipt loss is advisory
  }
}

// V5-03: the accepted kind settles which Playbook drives when deterministic routing left several.
const KIND_PLAYBOOKS = {
  mutation: ['small-feature', 'feature-implementation', 'bug-fix', 'refactor', 'performance', 'migration', 'prototype'],
  investigation: ['investigation', 'runtime-forensics'],
  informational: ['investigation'],
  review: ['verification', 'skill-evaluation'],
  delivery: ['release'],
};
function settlePlaybook(routeSummary, kind, rootDir) {
  if (routeSummary.playbookId || routeSummary.playbookReason !== 'ambiguous-route') return;
  const fit = (routeSummary.playbookCandidates ?? []).filter((id) => KIND_PLAYBOOKS[kind]?.includes(id));
  if (fit.length !== 1) return; // still ambiguous: the agent picks from the listed candidates
  const file = [path.join(rootDir, '.ukit'), path.join(os.homedir(), '.ukit')]
    .map((dir) => path.join(dir, 'playbooks', `${fit[0]}.md`)).find((p) => fs.existsSync(p));
  if (!file) return;
  Object.assign(routeSummary, { playbookId: fit[0], workGroup: fit[0], playbookFile: file, playbookReason: 'accepted-intent' });
}

/**
 * Apply the accept policy to a finalized route summary (mutates intent.kind + decisionPlane.accept
 * only when applied/recorded). Returns the outcome or null when the policy is not enabled.
 */
export function applyRouteDecisionAccept({ rootDir, config, routeSummary, promptText = '', cachedResult = undefined, sessionId = null } = {}) {
  const stage = resolveDecisionPlaneStage(config);
  const policy = resolveAcceptPolicy(config, stage);
  if (!policy.enabled || !routeSummary || typeof routeSummary !== 'object') return null;
  const question = ROUTE_SHADOW_QUESTIONS.find((q) => q.decisionKey === ACCEPT_KEY);
  const highRisk = routeSummary?.riskFloor?.floor === 'high-risk';
  const result = cachedResult === undefined ? readAcceptCachedResult(rootDir, promptText) : cachedResult;
  const fenced = cachedResult === undefined && result && controllerChanged(result.controller, rootDir);
  // the owner's answer to this request's tie outranks a saved preference; the tie itself is re-checked now
  const ownerChoice = fenced ? null : ownerChoiceFor(result, sessionId);
  const outcome = decideAcceptance({
    decisionKey: ACCEPT_KEY,
    deterministicValue: routeSummary?.intent?.kind ?? null,
    candidates: question?.candidates ?? [],
    result: fenced ? null : result,
    policy: ownerChoice ? { ...policy, preferences: { ...policy.preferences, [ACCEPT_KEY]: ownerChoice } } : policy,
    // a model answer may never relax a high-risk route to read-only informational
    guard: (value) => !(highRisk && value === 'informational'),
  });
  if (fenced) {
    outcome.reason = 'controller-changed';
    outcome.receipt.reason = 'controller-changed';
  }
  if (ownerChoice && outcome.reason === 'saved-preference') {
    outcome.reason = 'owner-choice';
    outcome.receipt.reason = 'owner-choice';
    outcome.receipt.eligibility.source = 'owner-choice';
  }
  if (outcome.applied) {
    routeSummary.intent = { ...routeSummary.intent, kind: outcome.value };
    settlePlaybook(routeSummary, outcome.value, rootDir);
  }
  routeSummary.decisionPlane = { ...(routeSummary.decisionPlane ?? { stage }), accept: outcome.receipt };
  // callers that can await (route-task) use outcome.logged; the hook fires and forgets.
  Object.defineProperty(outcome, 'logged', { value: fenced ? logControllerRefusal(rootDir, outcome, stage) : logAcceptOutcome(rootDir, outcome, stage), enumerable: false });
  return outcome;
}

