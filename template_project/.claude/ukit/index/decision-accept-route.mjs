// decision-accept-route.mjs — route-level accept application shared by the helper path
// (route-task.mjs finalizeTaskRoute) and the shipped hook (skill-router.sh). Reuses the pure
// policy in decision-accept.mjs; adds only the cached-decision store.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { resolveAcceptPolicy, decideAcceptance } from './decision-accept.mjs';
import { ROUTE_CONTRACT_VERSION, ROUTE_SHADOW_QUESTIONS, resolveDecisionPlaneStage } from './route-resolver.mjs';

// v4 M3 S3 (hook/helper path): opt-in accept of the typed intent.kind decision.
// A synchronous gateway call does not fit the hook latency budget, so the emitted route
// never waits on the network here. Instead the detached `--decision-shadow` pass (which
// already owns the decision deadline) asks the gateway and stores the raw accepted result
// in .ukit/storage/cache/accept-decisions.json keyed by prompt hash + ROUTE_CONTRACT_VERSION;
// the next route for the same prompt applies the most recent cached accepted decision through
// the shared decideAcceptance policy (threshold, candidates, high-risk guard re-checked now).
// Default config (accept disabled / stage off|shadow) never reads or writes the cache and
// leaves the route byte-identical. Missing cache entry => typed 'unavailable' receipt.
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

function readAcceptCachedResult(rootDir, promptText) {
  try {
    const cache = JSON.parse(fs.readFileSync(acceptCachePath(rootDir), 'utf8'));
    const entry = cache?.entries?.[acceptCacheKey(promptText)];
    return entry && typeof entry === 'object' && entry.status === 'accepted' ? entry : null;
  } catch {
    return null;
  }
}

export function hasAcceptCachedResult(rootDir, promptText) {
  return readAcceptCachedResult(rootDir, promptText) !== null;
}

export function writeAcceptCachedResult(rootDir, promptText, result) {
  try {
    if (result?.status !== 'accepted') return;
    const file = acceptCachePath(rootDir);
    let entries = {};
    try { entries = JSON.parse(fs.readFileSync(file, 'utf8'))?.entries ?? {}; } catch { entries = {}; }
    const key = acceptCacheKey(promptText);
    delete entries[key];
    entries[key] = {
      status: 'accepted',
      contractVersion: result.contractVersion ?? null,
      observedModel: result.observedModel ?? null,
      answers: (Array.isArray(result.answers) ? result.answers : []).filter((a) => a?.decisionKey === ACCEPT_KEY),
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
        checkpoint: `reason=confident-in-candidate prev=${r.previousValue} new=${r.appliedValue} conf=${r.confidence} model=${r.observedModel}`,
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

/**
 * Apply the accept policy to a finalized route summary (mutates intent.kind + decisionPlane.accept
 * only when applied/recorded). Returns the outcome or null when the policy is not enabled.
 */
export function applyRouteDecisionAccept({ rootDir, config, routeSummary, promptText = '', cachedResult = undefined } = {}) {
  const stage = resolveDecisionPlaneStage(config);
  const policy = resolveAcceptPolicy(config, stage);
  if (!policy.enabled || !routeSummary || typeof routeSummary !== 'object') return null;
  const question = ROUTE_SHADOW_QUESTIONS.find((q) => q.decisionKey === ACCEPT_KEY);
  const highRisk = routeSummary?.riskFloor?.floor === 'high-risk';
  const result = cachedResult === undefined ? readAcceptCachedResult(rootDir, promptText) : cachedResult;
  const outcome = decideAcceptance({
    decisionKey: ACCEPT_KEY,
    deterministicValue: routeSummary?.intent?.kind ?? null,
    candidates: question?.candidates ?? [],
    result,
    policy,
    // a model answer may never relax a high-risk route to read-only informational
    guard: (value) => !(highRisk && value === 'informational'),
  });
  if (outcome.applied) routeSummary.intent = { ...routeSummary.intent, kind: outcome.value };
  routeSummary.decisionPlane = { ...(routeSummary.decisionPlane ?? { stage }), accept: outcome.receipt };
  // callers that can await (route-task) use outcome.logged; the hook fires and forgets.
  Object.defineProperty(outcome, 'logged', { value: logAcceptOutcome(rootDir, outcome, stage), enumerable: false });
  return outcome;
}

