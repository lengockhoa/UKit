// Tier-lane dispatch: who performs the edit (worker hand-off vs inline) for a routed task, and the
// tier of the MAIN session. A leaf module (node builtins only) so route-task.mjs and the
// UserPromptSubmit hook share ONE implementation — the hook cannot import the large route-task CLI.
import * as fsSync from 'node:fs';
import path from 'node:path';

// WS-E tier-role wiring: a contract tier only takes effect when the executing session hands
// the work to an agent whose definition binds that tier — otherwise every session behaves as
// if it only had one model. Labels are stable tier roles (lite/code/smart), never provider
// or model identity. Vision never appears here — it is a capability lane, not a cost tier.
//
// `mainTier` is the tier the MAIN session actually runs on (resolveMainTier; null = unknown).
//  - main is not smart (owner pinned Sonnet/Haiku) or unknown: `code` is the silent default lane;
//    tiny-fix (lite, `disallow`) stays inline; a smart lane asks a read-only Tier 3 agent for the
//    verdict/direction and the main session implements it (Tier 3 → Tier 2 de-escalation).
//  - main is smart (UKit's default: Opus Tier 3 orchestrator): the smart lane is silent. A code lane is
//    dispatched to its Tier 2 worker only where delegationPolicy admits it; `disallow` lanes
//    (tiny-fix/local-fix) and `disallow-by-default` (local-build) code lanes carry a hand-off INSTRUCTION
//    (no delegationRequired) to the code-tier worker, lite chores to a lite worker; the main reviews and owns the result.
export const TIER_WORKER_AGENT = { lite: 'ukit-small-task-maintainer', code: 'feature-implementer' };
// Name shown in hand-off text. ukit-small-task-maintainer has no Bash, so git/shell chores go to a built-in
// general-purpose worker dispatched without `model` (UKit binds that dispatch to its lane tier).
const workerLabel = (tier, worker = TIER_WORKER_AGENT[tier]) => (tier === 'lite'
  ? `${worker} for file chores, a built-in general-purpose worker without \`model\` for git/shell chores - on Claude Code UKit binds it to lite`
  : worker);
// Read-only Tier 3 advisor: returns root cause / architecture / tradeoff direction; never edits.
export const SMART_DIRECTION_AGENT = 'ukit-deep-reasoner';

// Delegation must make work faster, never slower (quality first, then speed, then tokens).
const HANDOFF_SPEED = 'Dispatch independent subtasks in parallel (several worker dispatches in one message), give each worker one complete self-contained brief, keep work inline when a hand-off would cost more time than the work (a trivial mechanical edit, a single-call answer, your own sign-off fix after review), and do not split one coherent change into sequential worker steps. Deep-thinking work (root cause of a non-obvious failure, architecture, security, concurrency, review, sign-off) stays on Opus; when unsure a task is routine, keep it on Opus.';
const ACCOUNTABLE = 'The orchestrator reviews each worker\'s result against the original request itself, with evidence that fits the work (code: diff + test result; read/report: sources, command output/exit status and what is unverified; git sync: target state), fixes or re-dispatches gaps before sign-off (also when a worker reports success without evidence), and owns the final result reported to the user.';

// @decision-point orchestration.tier-lane-dispatch — deterministic choice of who performs the edit
// (worker hand-off vs inline) from tier, main tier, delegation policy and risk; regression:
// tests/orchestration/tierRiskIndependence.test.js, mainTierLane.test.js.
export function buildTierLane({ modelTier = null, escalatedTier = null, mainTier = null, mainTierSource = null, delegationPolicy = null, executionMode = null, complexityHigh = false, riskHigh = false, playbookId = null, subagentSession = false, escalationReason = null } = {}) {
  const tier = escalatedTier ?? modelTier;
  // Word the escalation per its real cause: only repeat-count is failure evidence; risk-floor and
  // stuck-risk come from the risk signals of the prompt/target.
  const reasonKind = typeof escalationReason === 'string' ? escalationReason.split(':')[0].replace(/\s.*$/, '') : '';
  const escalationCause = reasonKind === 'risk-floor' ? 'Risk signals in this task escalated it'
    : reasonKind === 'stuck-risk' ? 'Stuck-state risk signals escalated this task'
      : 'Repeated failure evidence escalated this task';
  if (!tier || tier === 'vision') {
    return null;
  }
  // A host-marked subagent session IS the worker: it executes the brief it was handed. Handing the
  // same brief onward (or requiring a delegation it cannot make) would nest orchestration — omp runs
  // the router in child sessions too (live: child session routed with mainTier smart).
  if (subagentSession) {
    return { tier, mainTier: null, mainTierSource: 'subagent-session', defaultLane: true, executorTier: tier, instruction: null, subagentSession: true };
  }
  // Effort is independent of tier and of risk: Medium unless complexity evidence (verified failure /
  // stuck) says High. The per-task effort can only be bound on a dispatch (Agent tool `effort` / omp
  // task effort); the running session's own effort is never changed mid-task, so an inline lane
  // records the High need as unbound.
  const effort = complexityHigh ? 'high' : null;
  const withEffort = (instruction) => (instruction && effort
    ? `${instruction} Complexity evidence is high: pass effort="high" on that Agent/task call.`
    : instruction);
  const effortFields = effort ? { effort, effortBinding: 'dispatch-param-only' } : {};
  if (mainTier !== 'smart') {
    const policy = delegationPolicy ?? null;
    // A lite lane under a `disallow` policy (tiny-fix) stays inline: spawning a worker costs more
    // than the edit, and a Tier 2 (or unknown) main session already does it at no extra tier.
    if (tier === 'code' || (tier === 'lite' && (policy === 'disallow' || mainTier === 'lite'))) {
      return { tier, mainTier, mainTierSource, defaultLane: tier === 'code', executorTier: mainTier, instruction: null, ...effortFields };
    }
    if (tier === 'smart') {
      // Tier 3 gives direction, the Tier 2 main implements (de-escalation): the smart work is the
      // judgment (review verdict, root cause, architecture tradeoff), never the routine edit.
      const escalated = modelTier === 'code';
      const advisor = escalated || executionMode !== 'review-release' ? SMART_DIRECTION_AGENT : 'code-reviewer';
      const why = escalated
        ? `${escalationCause}: give`
        : 'This task needs Tier 3 judgment: give';
      return {
        tier, mainTier, mainTierSource, defaultLane: false, directionTier: 'smart', executorTier: mainTier, ...effortFields,
        instruction: withEffort(`${why} the read-only smart-tier agent (${advisor}) your evidence and get its verdict/direction, then implement and verify it yourself on this session's tier; unless this session already runs on the smart tier.`),
      };
    }
    return {
      tier, mainTier, mainTierSource, defaultLane: false, executorTier: tier, ...effortFields,
      instruction: withEffort(`Hand this task to an agent bound to the ${tier} tier (${workerLabel(tier)}) instead of doing it inline, unless this session already runs on the ${tier} tier.`),
    };
  }
  const policy = delegationPolicy ?? 'allow-qualified-sidecar';
  const brief = 'Give the worker scope, dependencies, acceptance criteria and the verification to run; verify its diff yourself after it returns, then run the project\'s bare test runner yourself (e.g. `npm test`, no pipe/tail/grep/compound command) and read its exit status — that status is the verification evidence. A full-suite run uses `node .claude/ukit/index/test-batches.mjs run` (its exit status is the evidence).';
  // A high-risk target on a Tier 2 coding lane is still Tier 2 work: the inline-by-policy exemption
  // (hand-off costs more than the work) does not apply, otherwise the Tier 3 orchestrator would be the
  // one editing the dangerous file. Risk raises verification rigor, not the executor.
  if (tier === 'code' && riskHigh && (policy === 'disallow' || policy === 'disallow-by-default')) {
    const worker = executionMode === 'find-cause' ? 'bug-debugger' : TIER_WORKER_AGENT.code;
    return {
      tier, mainTier, mainTierSource, defaultLane: false, executorTier: 'code', delegationRequired: true, ...effortFields,
      instruction: withEffort(`High-risk target: hand the implementation to a code-tier worker (${worker}) instead of editing inline; this session runs on the smart tier. ${brief}`),
    };
  }
  // A routed feature-implementation playbook is the contract-bearing / multi-surface build path, not a
  // small local edit: the inline-by-policy exemption (hand-off costs more than the work) belongs to
  // small-feature, so the Tier 3 orchestrator hands this implementation to the Tier 2 worker.
  if (tier === 'code' && playbookId === 'feature-implementation' && policy === 'disallow-by-default') {
    return {
      tier, mainTier, mainTierSource, defaultLane: false, executorTier: 'code', delegationRequired: true, ...effortFields,
      instruction: withEffort(`Feature-implementation playbook: hand the implementation to a code-tier worker (${TIER_WORKER_AGENT.code}) instead of editing inline; this session runs on the smart tier. ${brief}`),
    };
  }
  // executorTier = the tier that actually performs the edit: the worker's when a hand-off is
  // instructed, the main session's when the lane stays inline (an inline lane under a smart main is
  // Tier 3 work), null when the hand-off is conditional on edit size.
  const base = { tier, mainTier, mainTierSource, defaultLane: tier === 'smart', ...effortFields };
  // Failure evidence escalated a coding lane to smart: the orchestrator takes the analysis, not the edit.
  // Where delegation is admitted it still hands the implementation to the Tier 2 worker with its diagnosis.
  if (tier === 'smart' && modelTier === 'code' && policy !== 'disallow' && policy !== 'disallow-by-default') {
    const worker = executionMode === 'find-cause' ? 'bug-debugger' : TIER_WORKER_AGENT.code;
    return {
      ...base,
      defaultLane: false,
      executorTier: 'code',
      delegationRequired: true,
      instruction: withEffort(`${escalationCause}: do the root-cause analysis yourself, then hand the implementation to a code-tier worker (${worker}) with your diagnosis instead of editing inline. ${brief}`),
    };
  }
  // Owner goal: the smart main directs and reviews, routine work goes to workers. An instruction only (no
  // delegationRequired, so acceptance never fails on it); a one-line edit or single-call answer stays inline.
  if (tier === 'code' && (policy === 'disallow' || policy === 'disallow-by-default')) {
    const codeWorker = executionMode === 'find-cause' ? 'bug-debugger' : TIER_WORKER_AGENT.code;
    return {
      ...base, defaultLane: false, executorTier: 'code',
      instruction: withEffort(`Hand this implementation to a code-tier worker (${codeWorker}) rather than implementing it yourself; this session runs on the smart tier. ${HANDOFF_SPEED} ${brief} ${ACCOUNTABLE}`),
    };
  }
  if (tier === 'lite' && policy === 'disallow') {
    return {
      ...base, defaultLane: false, executorTier: 'lite',
      instruction: withEffort(`Hand light chores to a lite-tier worker (${workerLabel('lite')}). ${HANDOFF_SPEED} ${ACCOUNTABLE}`),
    };
  }
  if (tier === 'smart' || policy === 'disallow') {
    return { ...base, executorTier: mainTier, instruction: null };
  }
  const worker = executionMode === 'find-cause' && tier === 'code' ? 'bug-debugger' : TIER_WORKER_AGENT[tier];
  return {
    ...base,
    executorTier: policy === 'disallow-by-default' ? null : tier,
    ...(policy === 'disallow-by-default' ? {} : { delegationRequired: true }),
    instruction: withEffort(policy === 'disallow-by-default'
      ? `Work inline unless the change spans several files or needs a long edit loop; then hand it to a ${tier}-tier worker (${workerLabel(tier, worker)}). ${brief}`
      : `Hand the implementation to a ${tier}-tier worker (${workerLabel(tier, worker)}) instead of doing it inline; this session runs on the smart tier. ${brief}`),
  };
}

const MODEL_TIER_ALIASES = [
  [/opus|unic-smart|^slow$|^smart$/, 'smart'],
  [/sonnet|unic-code|^default$|^code$/, 'code'],
  [/haiku|unic-lite|^smol$|^lite$/, 'lite'],
];

/** Maps a model alias/id/role to lite|code|smart (config modelTiers first, then name families). */
export function classifyModelTier(model, config = null) {
  const value = typeof model === 'string' ? model.trim().toLowerCase().replace(/\[[^\]]*\]$/, '').replace(/:(off|minimal|low|medium|high|xhigh|max|auto)$/, '').replace(/^@(?=[a-z])/, '') : '';
  // omp agent frontmatter names its role as `@slow`/`@default`/`@smol`; the configured ompRole omits the `@`.
  if (!value) {
    return null;
  }
  const tiers = config?.orchestration?.modelTiers;
  for (const name of ['lite', 'code', 'smart']) {
    const entry = tiers?.[name];
    if (entry && [entry.claudeModel, entry.genericModel, entry.ompRole].some((v) => typeof v === 'string' && v.toLowerCase() === value)) {
      return name;
    }
  }
  const bare = value.includes('/') ? value.slice(value.lastIndexOf('/') + 1) : value;
  return MODEL_TIER_ALIASES.find(([re]) => re.test(bare))?.[1] ?? null;
}

function readJsonFileSync(file) {
  try {
    return JSON.parse(fsSync.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
}

/**
 * Tier of the MAIN session, with provenance: {tier, source}. Host-selected model first
 * (Claude Code: ANTHROPIC_MODEL > settings.local.json > settings.json `model`; OMP: the model the
 * bridge recorded at session_start), then orchestration.orchestratorModel. Unknown → {tier:null}
 * so buildTierLane keeps the legacy behavior. Never infers a model from anything else.
 */
export function resolveMainTier({ rootDir = null, config = null, env = process.env, sessionId = null } = {}) {
  const candidates = [];
  if (env?.UKIT_HARNESS === 'codex') {
    return { tier: null, source: 'unknown' }; // codex cannot bind a model; never guess its main tier
  }
  if (env?.UKIT_HARNESS === 'omp') {
    const recorded = rootDir ? readJsonFileSync(path.join(rootDir, '.ukit', 'storage', 'cache', 'session-main-model.json')) : null;
    // STRICT ownership: the record is a single per-project slot describing ONE main session
    // (the omp bridge stamps the writer's host session id). Without the caller's host session
    // id — or with a record that is unstamped (a pre-provenance/legacy write) or owned by a
    // DIFFERENT session — the OMP main tier is UNKNOWN: never read a foreign slot, and never
    // fall through to the Claude orchestrator default on another session's data. The omp bridge
    // refreshes the owner's record on session_start/session_switch/before_agent_start
    // (observed-active-model-changed), so a matched owner sees current state, not a stale role.
    const owned = recorded?.harness === 'omp'
      && typeof sessionId === 'string' && sessionId !== ''
      && typeof recorded.session === 'string' && recorded.session !== ''
      && recorded.session === sessionId;
        // OMP result owns the answer end-to-end: never fall through to the Claude
    // orchestrator default on top of (or instead of) this harness's own record.
    return { tier: classifyModelTier(owned ? (recorded.role ?? recorded.model) : null, config), source: owned ? 'omp-session' : 'unknown' };
  } else {
    candidates.push(['env:ANTHROPIC_MODEL', env?.ANTHROPIC_MODEL]);
    for (const file of ['settings.local.json', 'settings.json']) {
      candidates.push([`.claude/${file}`, rootDir ? readJsonFileSync(path.join(rootDir, '.claude', file))?.model : null]);
    }
  }
  candidates.push(['orchestration.orchestratorModel', config?.orchestration?.orchestratorModel]);
  for (const [source, model] of candidates) {
    const tier = classifyModelTier(model, config);
    if (tier) {
      return { tier, source };
    }
  }
  return { tier: null, source: 'unknown' };
}

/**
 * Attaches `tierLane` to a route summary from the final route fields. Shared by the route CLI and the
 * UserPromptSubmit hook so both persist the same delegation requirement; the Stop-side playbook
 * acceptance reads `tierLane.delegationRequired` from that persisted state.
 */
export function applyTierLaneToRouteSummary(routeSummary, { rootDir = null, config = null, env = process.env, complexityHigh = false, subagentSession = false, sessionId = null } = {}) {
  if (!routeSummary || typeof routeSummary !== 'object') {
    return routeSummary;
  }
  const mainTier = resolveMainTier({ rootDir, config, env, sessionId });
  routeSummary.tierLane = buildTierLane({
    modelTier: routeSummary.executionContract?.modelTier ?? routeSummary.execution?.modelTier ?? null,
    escalatedTier: routeSummary.escalatedTier ?? null,
    escalationReason: routeSummary.escalationReason ?? null,
    mainTier: mainTier.tier,
    mainTierSource: mainTier.source,
    delegationPolicy: routeSummary.executionContract?.delegationPolicy ?? null,
    executionMode: routeSummary.executionMode ?? null,
    complexityHigh,
    riskHigh: routeSummary.riskFloor?.floor === 'high-risk',
    playbookId: routeSummary.playbookId ?? null,
    subagentSession: subagentSession === true,
  });
  return routeSummary;
}
