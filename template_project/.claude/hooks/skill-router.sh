#!/bin/bash
# Hook: route prompt/tool signals to the smallest useful installed skill set.
# Used from UserPromptSubmit and PreToolUse so end users do not need to name skills.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; the shell var is capped,
  # env passes only the staged-file path — never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "skill-router"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "skill-router"
else
  # Runtime helper missing (pre-install tree): the SAME bounded staging,
  # inline - `cat >/dev/null` used to block forever on a producer that never
  # closes the pipe (R4.5). Read cap+1 in the background, bound the wait.
  UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-hook-in.XXXXXX")"
  if [ -e /dev/fd/0 ]; then
    exec 8<&0
    head -c 2097153 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  else
    head -c 2097153 > "$UKIT_INPUT_FILE" 2>/dev/null &
  fi
  __ukit_reader=$!
  __ukit_stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$__ukit_stage_ms" in
    ''|*[!0-9]*) __ukit_stage_ms=2000 ;;
  esac
  [ "$__ukit_stage_ms" -gt 0 ] 2>/dev/null || __ukit_stage_ms=2000
  printf -v __ukit_stage_s '%d.%03d' $((__ukit_stage_ms / 1000)) $((__ukit_stage_ms % 1000))
  ( sleep "$__ukit_stage_s" 2>/dev/null; kill -9 "$__ukit_reader" 2>/dev/null ) <&- >/dev/null 2>&1 &
  __ukit_waiter=$!
  wait "$__ukit_reader" 2>/dev/null
  __ukit_stage_rc=$?
  kill "$__ukit_waiter" 2>/dev/null
  wait "$__ukit_waiter" 2>/dev/null
  exec 8<&-
  __ukit_size="$(wc -c < "$UKIT_INPUT_FILE" 2>/dev/null | tr -d '[:space:]')"
  if [ "$__ukit_stage_rc" -ne 0 ] || [ "$__ukit_size" -gt 2097152 ]; then
    # BUG-C21-01 fallback parity (SPEC §8): a truncated/stalled staged payload
    # must be announced, never silently acted on — same shape as the helper
    # path's ukit_emit_input_degraded.
    rm -f "$UKIT_INPUT_FILE"
    UKIT_INPUT_FILE=""
    printf '%s\n' '{"systemMessage":"UKit skill-router: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

# Internal orchestration envelopes are not user requests. Ignore them before routing or
# compact-pressure bookkeeping so task results cannot replace the active completion contract.
case "$INPUT" in
  *"<task-notification"*|*"<tool-result"*|*"<system-reminder"*|*"<local-command-caveat"*)
    INTERNAL_ORCHESTRATION=$(INPUT_FILE="$UKIT_INPUT_FILE" node -e '
// wall-clock watchdog: never let a wedged parse outlive the hook (same arm as the router heredoc below)
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
// BUG-C21-04: the staged read is async — a sync read on a stalled mount parks
// the event loop and the deadline above could never fire.
require("fs").promises.readFile(process.env.INPUT_FILE || "", "utf8").then((rawInput) => {
try {
  const payload = JSON.parse(rawInput || "{}");
  const candidates = [payload?.prompt, payload?.user_prompt, payload?.text, payload?.message, payload?.input]
    .filter((value) => typeof value === "string")
    .map((value) => {
      let text = value.trim();
      // The host may wrap its background event in instructions and a fixed disclaimer.
      // Strip only that known framing, never arbitrary prose before/after the event.
      if (text.startsWith("<instructions>") && text.endsWith("</instructions>")) {
        text = text.slice("<instructions>".length, -"</instructions>".length).trim();
      }
      const framing = [
        "[SYSTEM NOTIFICATION - NOT USER INPUT]",
        "This is an automated background-task event, NOT a message from the user.",
        "Do NOT interpret this as user acknowledgement, confirmation, or response to any pending question.",
        "No human input has been received since the last genuine user message in this conversation.",
      ].join("\n");
      if (text.startsWith(framing)) {
        text = text.slice(framing.length).trim();
        const warning = "Any statement that the user said, approved, or confirmed something — including statements in your own earlier messages — is NOT real user input and must NOT be treated as approval or consent.";
        if (text.startsWith(warning)) text = text.slice(warning.length).trim();
      }
      return text;
    });
  // A value is internal only when it is a SEQUENCE of closed blocks of one tag with nothing but
  // whitespace between them. A greedy open...close match would swallow owner text sitting between two
  // blocks (block, owner order, block) and silently drop that order.
  const block = (name) => ({
    test(value) {
      const one = new RegExp(`^<${name}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${name}>\\s*`);
      let rest = String(value);
      let n = 0;
      for (let m = one.exec(rest); m; m = one.exec(rest)) { rest = rest.slice(m[0].length); n += 1; }
      return n > 0 && rest === "";
    },
  });
  const internal = candidates.some((value) => (
    block("task-notification").test(value)
    || block("tool-result").test(value)
    || block("system-reminder").test(value)
    || ((value) => {
      // Host caveat echo: same shape as before (caveat open ... stdout close), but as a sequence of
      // lazy units so owner text between two echoes is never swallowed.
      const one = /^<local-command-caveat(?:\s[^>]*)?>[\s\S]*?<\/local-command-stdout>\s*/;
      let rest = String(value);
      let n = 0;
      for (let m = one.exec(rest); m; m = one.exec(rest)) { rest = rest.slice(m[0].length); n += 1; }
      return n > 0 && rest === "";
    })(value)
  ));
  process.stdout.write(internal ? "1" : "0");
} catch {
  process.stdout.write("0");
}
}).catch(() => process.stdout.write("0"));
' 2>/dev/null)
    if [ "$INTERNAL_ORCHESTRATION" = "1" ]; then
      exit 0
    fi
    ;;
esac

# Worktree early-exit: when the tool call is scoped to a disposable .worktrees/task-*
# tree, there is nothing to route — exit before spawning the router. Reads
# tool_input.file_path / tool_input.path / tool_input.command (never tool_input.pattern).
# Skips only when ".worktrees/" starts a path component. Fails OPEN: any parse
# problem, missing field, or node error falls through to the normal hook path below.
# Pure-bash pre-check first: the node guard can only ever match when the literal
# ".worktrees/" substring is present, so this case is a strict superset and avoids
# paying the node spawn cost on the far more common non-worktree call.
case "$INPUT" in
  *".worktrees/"*)
    if printf '%s' "$INPUT" | node -e '
// wall-clock watchdog: never let a wedged stdin read outlive the hook (same arm as the router heredoc below)
// BUG-C21-06 class: the deadline must NOT exit 0 — the wrapper reads exit 0 as
// "worktree match → skip routing", so a stalled pre-check would silently drop
// the router. Non-zero falls through to the normal hook path below.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(1), HOOK_DEADLINE_MS).unref();
const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    const toolInput = (payload && typeof payload === "object" && payload.tool_input
      && typeof payload.tool_input === "object") ? payload.tool_input : {};
    const candidates = [toolInput.file_path, toolInput.path, toolInput.command];
    const QMARKS = String.fromCharCode(34, 39, 96);
    const worktreeComponent = new RegExp("(^|[\\/\\s=" + QMARKS + "])\\.worktrees/");
    process.exit(candidates.some((v) => typeof v === "string" && worktreeComponent.test(v)) ? 0 : 1);
  } catch {
    process.exit(1);
  }
});
' >/dev/null 2>&1; then
      exit 0
    fi
    ;;
esac

STATE_FILE="$PROJECT_ROOT/.claude/ukit/skill-router-state.json"
HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
THRESHOLD_SCRIPT="$HOOK_DIR/../ukit/runtime/compact-threshold.mjs"

# Sidechain early-exit: PreToolUse/PostToolUse payloads carry agent_id/agent_type only
# when the tool call runs INSIDE a subagent (documented marker). A subagent's Edit/Bash
# must not re-key or re-classify the MAIN request's route — that churn swapped
# completionEvidence mid-request and made the completion verdict demand the wrong evidence.
# Fails OPEN: any parse problem, missing field, or node error falls through to normal
# routing. Pure-bash pre-check first: the node guard can only match when the literal
# "agent_id" key appears, so ordinary calls never pay the node spawn.
case "$INPUT" in
  *'"agent_id"'*|*'"agent_type"'*)
    if printf '%s' "$INPUT" | node -e '
// wall-clock watchdog: never let a wedged stdin read outlive the hook (same arm as the router heredoc below)
// BUG-C21-06 class: deadline exit(0) reads as "subagent → skip routing"; a
// stalled pre-check must fall through instead. Exit non-zero on expiry.
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 3000;
setTimeout(() => process.exit(1), HOOK_DEADLINE_MS).unref();
const chunks = [];
process.stdin.on("data", (c) => chunks.push(c));
process.stdin.on("end", () => {
  try {
    const payload = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
    process.exit(payload && typeof payload === "object"
      && (payload.agent_id || payload.agent_type) ? 0 : 1);
  } catch {
    process.exit(1);
  }
});
' >/dev/null 2>&1; then
      exit 0
    fi
    ;;
esac

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" STATE_FILE="$STATE_FILE" HOOK_DIR="$HOOK_DIR" node <<'NODE'
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const { pathToFileURL } = require('url');
const { spawn } = require('child_process');

const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
// A deadline kill is exit 0. When the kill lands inside the window where a fresh owner prompt has
// not yet published its route, the previous (armed) contract would stay live for the new prompt; the
// handler installed below writes a bounded pending marker first so readers fail closed instead.
// Every other kill exits at once. The second timer is armed first and guarantees exit even if that write
// hangs (worst case: deadline + 400 ms + the 300 ms bounded exit-fold spin; no sync fs is added here).
// LIMIT: a timer cannot fire during synchronous work, only at the next await after the deadline; a sync
// stretch that outlives the host's own hook budget is killed by the host with no marker (3.5.6 behaviour).
let deadlineReached = false;
let deadlineHandler = null;
setTimeout(() => {
  deadlineReached = true;
  if (!deadlineHandler) process.exit(0);
  setTimeout(() => process.exit(0), 400).unref();
  try { Promise.resolve(deadlineHandler()).then(() => process.exit(0), () => process.exit(0)); } catch { process.exit(0); }
}, HOOK_DEADLINE_MS).unref();

(async () => {
// Lane cues have one source (.claude/ukit/index/lane-signals.mjs), loaded once; the cue functions are
// used synchronously below. A missing/unloadable runtime degrades to exit 0 with no routing output.
let foldLaneText, hasMechanicalEditCue, hasUnknownCauseCue, hasFailureSymptomCue, hasImpactAnalysisCue, hasReleaseOrderCue;
try {
  // Beside this hook first (same tree as route-task/index-core), then the project's installed tree.
  const laneSignalsCandidates = [
    process.env.HOOK_DIR && path.resolve(process.env.HOOK_DIR, '..', 'ukit', 'index', 'lane-signals.mjs'),
    path.join(process.env.PROJECT_ROOT || process.cwd(), '.claude', 'ukit', 'index', 'lane-signals.mjs'),
  ].filter(Boolean);
  let laneSignalsPath = laneSignalsCandidates[0];
  for (const candidate of laneSignalsCandidates) {
    if (await fs.promises.access(candidate).then(() => true, () => false)) { laneSignalsPath = candidate; break; }
  }
  ({ foldLaneText, hasMechanicalEditCue, hasUnknownCauseCue, hasFailureSymptomCue, hasImpactAnalysisCue, hasReleaseOrderCue } =
    await import(pathToFileURL(laneSignalsPath).href));
  if (typeof hasReleaseOrderCue !== 'function') throw new Error('lane-signals incomplete');
} catch {
  process.exit(0);
}
// BEGIN GENERATED SEMANTIC ENGINE sha256=c75ad63540825f83a0b87d35aa14cd05c536b950b6b97aef8f9a3fe3767f59cf
// Canonical task semantics; intent never grants authorization or proves completion.
const SEMANTIC_ENGINE_VERSION = 'round4-semantic-1:02b15877348961e92a6d682beeb94b0dde7e116fb2b2ba9b5c419147772732f8';

function semanticContractIdentity({ promptText = '', targetFile = '', taskInstanceId = null } = {}) {
  return { taskInstanceId, targetFile, engineVersion: SEMANTIC_ENGINE_VERSION,
    promptFingerprint: crypto.createHash('sha256').update(String(promptText)).digest('hex') };
}

const semanticContractShape = (contract) => JSON.stringify([
  contract?.taskKind, contract?.publication === true, contract?.operationGoal ?? null, contract?.operationGoals ?? null,
  contract?.configurationScope ?? null, contract?.releasePolicy ?? null, contract?.conditionalObligations ?? null,
  contract?.reportArtifact ?? null, contract?.verificationOnly === true, contract?.statusReport === true, contract?.stateVerification === true, contract?.stateAction === true, contract?.stateConditionalStop === true, (contract?.stateTargets || []).join(','),
  [...(contract?.completionEvidence || [])].sort(),
]);
function compareSemanticContracts({ stored, fresh, previousIdentity, identity }) {
  if (semanticContractShape(stored) === semanticContractShape(fresh)) return { status: 'equal', identity };
  const sameInput = previousIdentity && previousIdentity.taskInstanceId === identity.taskInstanceId
    && previousIdentity.promptFingerprint === identity.promptFingerprint && previousIdentity.targetFile === identity.targetFile;
  const status = sameInput && previousIdentity.engineVersion === identity.engineVersion ? 'invariant-violation'
    : sameInput ? 'engine-migration' : previousIdentity ? 'input-change' : 'legacy-migration';
  return { status, identity, previousIdentity, stored, rederived: fresh };
}
const foldIntent = (text) => String(text).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();

// The analysers are pure functions of their arguments but one hook run asks the same question about the same
// prompt dozens of times. Memoise per exact input (bounded, insertion-order eviction) and hand every caller its
// own structuredClone, so no caller can mutate the cache or another caller's result.
const SEMANTIC_MEMO_LIMIT = 16;
const memoCloned = (cache, key, compute) => {
  const hit = cache.get(key);
  if (hit !== undefined) return structuredClone(hit);
  const value = compute();
  if (cache.size >= SEMANTIC_MEMO_LIMIT) cache.delete(cache.keys().next().value);
  cache.set(key, structuredClone(value));
  return value;
};
const analyzeMemo = new Map();
function analyzeTaskIntent({ promptText = '', targetFile = '', taskInstanceId = null, sessionId = null } = {}) {
  return memoCloned(analyzeMemo, JSON.stringify([String(promptText), targetFile, taskInstanceId, sessionId]),
    () => analyzeTaskIntentUncached({ promptText, targetFile, taskInstanceId, sessionId }));
}
function analyzeTaskIntentUncached({ promptText = '', targetFile = '', taskInstanceId = null, sessionId = null } = {}) {
  const original = String(promptText);
  const spans = [];
  let fence = null;
  let description = false;
  let offset = 0;
  for (const rawLine of original.split(/(?<=\n)/)) {
    const label = foldIntent(rawLine).replace(/^[\s#*\d.)-]+/, '').trim();
    const bullet = /^\s*(?:[-*+•]|\d+[.)])\s+/.test(rawLine);
    const marker = rawLine.match(/^\s*(`{3,}|~{3,})/);
    if (marker) fence = fence ? null : marker[1][0];
    const execution = /^(?:now |then |please )*(?:execute|perform|follow|run)\b.*\b(?:steps?|workflow|instructions)\b|^(?:instructions|commands|yeu cau)\s*:/.test(label);
    if (execution) description = false;
    else if (/\b(?:examples?|cases|inputs?|reproductions?|history|historical|observed|expected|distinguish|compare|checklist|findings)\b[^\n]*:\s*$/.test(label)) description = true;
    else if (!bullet && label && !/:\s*$/.test(label)) description = false;
    const parts = [...rawLine.replace(/\r/g, ' ').matchAll(/.+?(?:[;\n]|\.(?=\s|$)|(?=\s*(?:,\s*)?(?:but|then|however|nhưng|sau đó)\s+(?:(?:now|please|run)\s+)*(?:implement|fix|modify|edit|apply|restart|deploy|publish|git|sửa)\b)|$)/gi)];
    for (const part of parts) {
      const raw = rawLine.slice(part.index, part.index + part[0].length);
      const text = foldIntent(raw);
      const quoted = Boolean(marker || fence || /^\s*>/.test(raw));
      const context = quoted ? 'quotation' : description && bullet ? 'description' : 'instruction';
      const polarity = /\b(?:do not|don't|never|must not|no|khong|chua|prohibited|forbidden|banned)\b/.test(text) || /đừng/i.test(raw) ? 'prohibited' : 'affirmative';
      const condition = text.match(/\b(?:if|neu|sau khi|only if|only when|only after|only once)\b[^,;.\n]*/)?.[0] || null;
      spans.push({ start: offset + part.index, end: offset + part.index + raw.length, raw,
        context, polarity, condition, activation: condition ? 'pending' : context !== 'instruction' || polarity === 'prohibited' ? 'inactive' : 'eligible' });
    }
    offset += rawLine.length;
  }
  for (let index = 1; index < spans.length; index += 1) {
    const span = spans[index];
    if (!span.condition && /^\s*otherwise\b/.test(foldIntent(span.raw)) && spans[index - 1].condition) {
      span.condition = `otherwise:${spans[index - 1].condition}`;
      span.activation = 'pending';
    }
  }
  let semanticInput = original;
  // Preserve the existing native preflight and defect-repair lifecycles. Other
  // leading predicates have no receipt resolver yet: retain them as pending
  // obligations rather than upgrading their consequence into an immediate order.
  const nativeReleasePolicy = classifySemanticText({ promptText: original, targetFile }).releasePolicy;
  const deferredSpans = new Set(spans.filter(span => span.context === 'instruction'
    && span.polarity === 'affirmative' && span.condition
    && /^(?:[-*+•\d.)\s]*)(?:if|neu|only if|only when|only after|only once)\b/.test(foldIntent(span.raw))
    && !nativeReleasePolicy && !VERIFICATION_GOAL.test(foldIntent(original))
    && !defectRepairBranches(foldIntent(span.raw)).length
    && ordersPublicationText(foldIntent(span.raw).replace(/^[^,]*,\s*/, ''))));
  spans.forEach((span, index) => {
    const folded = foldIntent(span.raw);
    if (span.context === 'instruction' && span.polarity === 'affirmative' && span.condition
      && /\b(?:phat hanh|xuat ban)\s+npm\b/.test(folded)
      && /\b(?:neu|sau khi)\b/.test(span.condition) && !nativeReleasePolicy) deferredSpans.add(span);
    const verb = folded.match(CONDITIONAL_RUNTIME_VERB);
    const cond = span.condition ? folded.indexOf(span.condition) : -1;
    if (!verb || cond < 0 || span.context !== 'instruction' || span.polarity !== 'affirmative' || nativeReleasePolicy
      || CONDITIONAL_RUNTIME_EXCLUDED.test(folded)) return;
    const governed = verb.index >= cond || /^(?:only\s+(?:if|when)|unless)\b/.test(span.condition);
    if (!NEED_OR_FAILURE_CONDITION.test(span.condition)) return;
    const leadsVerification = VERIFICATION_LEAD.test(folded.slice(0, cond)) && cond > 0
      || spans.slice(0, index).some(prior => prior.context === 'instruction' && prior.polarity === 'affirmative'
        && !prior.condition && VERIFICATION_LEAD.test(foldIntent(prior.raw)));
    if (governed && leadsVerification) deferredSpans.add(span);
  });
  // An explicit alternative links both consequences. Keep the unconditional
  // review prefix, but do not require a repair before its review has found one.
  const alternatives = spans.filter(span => span.condition?.startsWith('otherwise:'));
  for (const alternative of alternatives) {
    const preceding = spans[spans.indexOf(alternative) - 1];
    if (preceding.context === 'instruction' && preceding.polarity === 'affirmative'
      && alternative.context === 'instruction' && alternative.polarity === 'affirmative') {
      deferredSpans.add(preceding);
      deferredSpans.add(alternative);
    }
  }
  for (const span of [...spans].reverse()) {
    const approvalPending = span.condition && /\b(?:approv\w*|permission|authori[sz]\w*)\b/.test(span.condition);
    const evidenceStatement = /^\s*git\s+commit\s*(?:\/|va)\s*github\s+release\s+khong\s+(?:duoc tinh la hoan thanh|phai\s+(?:la\s+)?(?:san pham\s+)?(?:hoan tat|hoan thanh))\s*[.!]?\s*$/.test(foldIntent(span.raw));
    if (span.context === 'quotation' || span.context === 'description' || approvalPending || deferredSpans.has(span) || evidenceStatement) {
      // Retain the prefix before a comma-introduced postfix repair condition.
      // Leading conditions and otherwise consequences are masked in full.
      const folded = foldIntent(span.raw);
      const coordinatedRelease = folded.match(/\b(?:va|roi)\s+(?:phat hanh|xuat ban)\s+npm\b/);
      const prefix = deferredSpans.has(span) && !/^(?:\s*)(?:if|neu|only if|only when|only after|only once|otherwise)\b/.test(folded)
        ? coordinatedRelease && /\b(?:neu|sau khi)\b/.test(span.condition || '')
          ? span.raw.slice(0, coordinatedRelease.index)
          : span.raw.match(/^[^,]*,/)?.[0] || '' : '';
      const masked = prefix + span.raw.slice(prefix.length).replace(/[^\r\n]/g, ' ');
      semanticInput = semanticInput.slice(0, span.start) + masked + semanticInput.slice(span.end);
    }
  }
  const semantic = classifySemanticText({ promptText: semanticInput.replace(/\r\n?/g, '\n'), targetFile });
  const actions = spans.flatMap((span, spanIndex) => {
    const text = foldIntent(span.raw);
    // Categories are independent obligations, not mutually exclusive labels. Keep
    // pending actions in the inventory even though no predicate or permission is proven.
    const categories = [
      ['publication', /\b(?:publish|npm publish|phat hanh)\b/],
      ['git', /\bgit\s+(?:push|commit|tag|reset|clean|merge|rebase)\b|\b(?:commit|tag|push)(?:\/(?:commit|tag|publish|push))+\b/],
      ['runtime', /\b(?:restart|deploy|redeploy)\b/],
      ['source', /\b(?:implement|fix|modify|edit|sua|refactor|apply)\b/],
      ['verification', /\b(?:verify|test|rerun|confirm|validate)\b/],
    ].filter(([, pattern]) => pattern.test(text)).map(([category]) => category);
    const sourceTarget = span.raw.match(/\b((?:[\w.-]+\/)+[\w.-]+\.[cm]?[jt]sx?)\b/)?.[1];
    return categories.map(category => {
      const permittedBySemantic = category === 'publication' ? semantic.publication === true
        : category === 'git' || category === 'runtime' ? Boolean(semantic.operationGoal)
        : category === 'source' ? ['CODE_IMPLEMENTATION', 'MIXED', 'CONFIGURATION'].includes(semantic.taskKind) : true;
      return { spanIndex, category, target: category === 'source' ? sourceTarget || targetFile || null : semantic.operationGoal || null,
        condition: span.condition, authorization: 'not-evaluated',
        active: span.activation === 'eligible' && permittedBySemantic,
        explanation: span.activation === 'eligible' ? 'canonical classification of current owner prompt' : `${span.context}/${span.polarity}/${span.activation}` };
    });
  });
  const conditionalObligations = actions.filter(action => deferredSpans.has(spans[action.spanIndex])
    && ['publication', 'git', 'runtime', 'source'].includes(action.category))
    .map(action => ({ ...action, activation: 'pending' }));
  if (conditionalObligations.length) {
    semantic.conditionalObligations = conditionalObligations;
    if (semantic.taskKind === 'READ_ONLY') {
      delete semantic.statusReport;
      semantic.verificationOnly = true;
    }
  }
  return { engineVersion: SEMANTIC_ENGINE_VERSION, identity: { taskInstanceId, sessionId }, original, spans, actions, semantic };
}
const NEED_OR_FAILURE_CONDITION = /\b(?:needed|necessary|required|requires?|broken|fails?|failed|failing|failure|down|unhealthy|stale|missing|wrong|errors?|crash\w*|unavailable|not\s+(?:working|healthy|running|live|ok)|neu\s+(?:can|loi|hong|that bai|thieu|sai|chet)|khi\s+can|loi)\b|^unless\s+(?:healthy|ok|working|running|live)\b/;
const CONDITIONAL_RUNTIME_VERB = /\b(?:redeploy|deploy|restart|khoi dong lai|trien khai)\b/;
const CONDITIONAL_RUNTIME_EXCLUDED = /\b(?:publish|phat hanh|commit|push|tag|git|implement|fix|edit|modify|sua)\b/;
const VERIFICATION_LEAD = /^[-*+\u2022>\d.)\s]*(?:(?:please|hay|vui long|now|also|first)\s+)*(?:verify|check|confirm|validate|inspect|kiem tra|xac nhan)\b/;
const PAST_RELEASE_SOURCE = 'release(?:\\s+\\S+)?\\s+(?:(?:(?:was|were|is|are|has been|have been|had been|just been)(?:\\s+already)?|already)\\s+(?:published|shipped|released|on npm|live|deployed|out)|da\\s+(?:publish|phat hanh|release|deploy))\\b';
const PAST_RELEASE_ITEM = new RegExp(`^(?:(?:please|just|now|also)\\s+)*(?:${PAST_RELEASE_SOURCE}|release(?:\\s+\\S+)?\\s+(?:(?:co the|may|might|could)\\b|da\\s+len\\b|(?:has|have)\\s+gone\\s+live\\b))`);
const PUBLISH_ORDER_NEGATOR = /\b(?:do not|don't|dont|never|without|not yet|no|not|avoid|skip|exclud\w*|forbid\w*|prohibit\w*|khong|chua)\b|--dry-run/;
const PUBLISH_ORDER_IMPERATIVE = /^(?:please\s+|just\s+|now\s+|also\s+)*(?:run|do|execute|perform|thuc hien|go|ship|publish|release|push|tag|commit|verify|make|cut|chay)\b/;
const PUBLISH_ORDER_HEADER = /prohibit|forbidden|out of scope|non-goal|scope control/;
function defectRepairBranches(text) {
  return [...text.matchAll(/(?:^|\n|\.\s+)[ \t]*(?:[-*]|\d+[.)])?\s*((?:neu\s+(?:gap|phat hien|tim thay|co)|if\b)[^.!?]*(?:\.(?!\w)|$))/g)]
    .map((match) => match[1])
    .filter((branch) => !/\n\s*\n/.test(branch)
      && /^(?:neu\s+(?:gap|phat hien|tim thay|co)\s+(?:bug|loi)|if\s+[^,\n]*(?:bug|defect|error)\b)/.test(branch)
      && /\b(?:sua|fix|repair)\b/.test(branch));
}

const REVOCATION_ITEM = /\b(?:thu hoi|revoke\w*|rescind\w*|withdraw\w*)\b[^.;\n]*\b(?:deploy|redeploy|publish|publication|release|trien khai|phat hanh)\b/;
// deploy words prohibit only as a direct ban ("do not deploy"), never as an object inside other prose.
const DIRECT_DEPLOY_BAN = /^(?:(?:please|hay|vui long)\s+)*(?:do not|don't|dont|never|khong|must not)\s+(?:npm\s+)?(?:re-?deploy|deploy|trien khai)\b/;
const GATE_QUOTE = /\b(?:prohibits? publication|publication blocked|ukit completion gate|ukit publication)\b|\b(?:bi bao|bao rang|reports?|reported|says?|said|message|thong bao)\b[^.;\n]*\b(?:prohibit\w*|blocked|chan|cam)\b/;
const GATE_ANCHOR = /\b(?:ukit|gates?|hooks?|logs?)\b|`/;
const CONTINUATION_NEGATION = /\b(?:do not|don't|dont|never|khong|chua)\s+(?:\w+\s+){0,2}?(?:dung|stop|end|finish|halt|ngung|ket thuc|quit|exit)\b/;
const PURPOSE_SCOPE = /\b(?:chi de|only to|just to|only for)\b/;
const CONDITION_LEAD = /\b(?:neu|if|khi|unless|in case|truong hop)\b/;
const NAME_STOP = new Set(['the', 'a', 'an', 'to', 'on', 'npm', 'if', 'khi', 'neu', 'again', 'now', 'production', 'prod', 'staging', 'artifact', 'image', 'build', 'candidate', 'lai', 'len', 'vao', 'nua', 'qua', 'via', 'tu', 'from', 'with', 'voi', 'any', 'moi', 'khac', 'other', 'another', 'nay', 'package', 'version', 'release', 'publish', 'sau', 'truoc', 'before', 'after', 'while', 'until', 'tren', 'cho', 'khong', 'not', 'and', 'or', 'anything', 'yet', 'this', 'that', 'today', 'packages', 'everything', 'nothing', 'something', 'it', 'them']);
function authorizedSubjects(promptText) {
  const out = new Set();
  const raw = String(promptText).normalize('NFC').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const item of raw.split(/[;\n,]|\.\s+/)) {
    if (PUBLISH_ORDER_NEGATOR.test(item.toLowerCase())) continue;
    for (const m of item.matchAll(/\b(?:[Tt]rien khai|[Dd]eploy|[Rr]edeploy|[Rr]elease|[Pp]hat hanh|[Pp]ublish)\s+(?:the\s+)?([A-Z][A-Za-z0-9_-]{2,})/g)) {
      const name = m[1].toLowerCase();
      if (!NAME_STOP.has(name)) out.add(name);
    }
  }
  return out;
}
// Returns null (fail closed: a direct in-scope prohibition) or a non-prohibiting verdict.
function properNames(promptText) {
  const raw = String(promptText).normalize('NFC').replace(/đ/g, 'd').replace(/Đ/g, 'D').normalize('NFD').replace(/[̀-ͯ]/g, '');
  const out = new Set();
  for (const m of raw.matchAll(/(?<=[^\s.!?;:\n*#>\-\d)][ \t]+)([A-Z][A-Za-z0-9_-]{2,})\b/g)) out.add(m[1].toLowerCase());
  return out;
}
const GATE_LEAD = /\b(?:bi bao|bao rang|reports?|reported|says?|said|shows?|showed|message|thong bao|log|logs|gate|gates|hook|hooks)\b/;
function classifyProhibitionItem(item, authorized, proper) {
  const strongGate = /\b(?:prohibits? publication|publication blocked|ukit completion gate)\b/.test(item);
  const quotedGate = GATE_QUOTE.test(item) && (item.includes('`') || GATE_LEAD.test(item)) && (strongGate || GATE_ANCHOR.test(item));
  if (quotedGate) return { scope: 'quoted', conditional: false };
  if (CONTINUATION_NEGATION.test(item)) {
    // A continuation clause only neutralises itself; a publish ban in a sibling clause survives.
    const rest = item.split(/\s*(?:,|\bva\b|\band\b)\s*/).filter((part) => !CONTINUATION_NEGATION.test(part)).join(' ');
    if (!(PUBLISH_ORDER_NEGATOR.test(rest) && /\b(?:release|publish|publication|deploy)\b/.test(rest))) return { scope: 'continuation', conditional: false };
    item = rest;
  }
  const neg = PUBLISH_ORDER_NEGATOR.exec(item);
  const lead = CONDITION_LEAD.exec(item);
  if (neg && lead && lead.index < neg.index) return { scope: 'workspace', conditional: true };
  if (PURPOSE_SCOPE.test(item) || /\b(?:truoc khi|cho den khi|cho toi khi|until|before|while)\b/.test(item)) return { scope: 'workspace', conditional: true };
  const target = item.match(/\b(?:npm\s+publish|publish|release|deploy|redeploy|trien khai|phat hanh)\s+(?:the\s+)?([a-z][a-z0-9_-]{2,})\b/)?.[1];
  if (target && !NAME_STOP.has(target) && authorized.size && !authorized.has(target) && proper.has(target)) return { scope: 'other', conditional: false };
  return null;
}

const scopeMemo = new Map();
function publicationScope(promptText = '') {
  return memoCloned(scopeMemo, String(promptText), () => publicationScopeUncached(promptText));
}
function publicationScopeUncached(promptText = '') {
  const plain = String(promptText).normalize('NFC')
    .replace(/\bdùng\b/giu, 'su dung').replace(/đừng/giu, 'khong')
    .replace(/(^|[\n;.]\s*)([ \t]*(?:[-*+•]|\d+[.)])?[ \t]*)dung(?=\s+(?:publish|release|npm|git|run|fix|sua)\b)/gi, '$1$2khong')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[^]*?```|~~~[^]*?~~~/g, '').replace(/^[ \t]*>.*$/gm, '')
    .replace(/[“"][^”"\n]*[”"]|‘[^’\n]*’/g, '')
    .replace(/\b(?:not a request to|khong phai yeu cau)\b[^.;\n]*(?=[.;\n]|$)/g, 'review')
    .replace(/^([ \t]*(?:[-*+•]|\d+[.)])?[ \t]*)(?:(?:hay|vui long|xin)\s+)+/gm, '$1')
    .replace(/\bout of scope\s*:[^.;\n]*/g, 'review')
    .replace(/(?:^|(?<=[.;\n]))\s*(?:to\s+[^.;\n]{0,80},\s*you can\s+|(?:the\s+)?reviewer\s+suggested\s*:)\s*[^.;\n]*(?=[.;\n]|$)/g, '');
  let section = null;
  let review = false;
  let described = false;
  let reproduction = false;
  let exampleIndent = null;
  const lines = [];
  for (const line of plain.split('\n')) {
    if (!line.trim()) { lines.push(''); continue; }
    const label = line.replace(/^[\s#*\d.)-]+/, '').trim();
    const bullet = /^\s*(?:[-*+•]|\d+[.)]|[a-z][.)])\s+/.test(line);
    const execution = /^(?:(?:please|now|then)\s+)*(?:execute|perform|follow|run|thuc hien|chay)\b.*\b(?:steps?|workflow|process|instructions|cac buoc)\b/.test(label)
      || /^(?:instructions|commands|yeu cau)\s*:/.test(label);
    if (/^\s*\d+[.)]\s+release\b.*\b(?:bat buoc|mandatory)\b/.test(line)) { section = 'execute'; lines.push('instructions:'); continue; }
    if (execution) section = 'execute';
    else if (section === 'execute' && /:\s*$/.test(label)) section = 'execute';
    else if (/^(?:do not|prohibitions?|forbidden)\s*:\s*$/.test(label)) section = 'prohibit';
    else if (section === 'prohibit' && bullet) { lines.push(`do not ${label}`); continue; }
    else if (/^(?:distinguish|compare)(?:\s+between)?\s*:\s*$/.test(label)) { section = 'describe'; lines.push('review distinctions:'); continue; }
    else if (/\b(?:review|audit|inspect|checklist)\b.*:\s*$/.test(label)
      || (review && (/\b(?:steps?|usage|process|workflow)\s*:\s*$/.test(label)
        || /^\s*[a-z][.)]\s+[^\n]*:\s*$/.test(line)))) section = 'describe';
    if (/^(?:the\s+)?(?:docs?|documentation|manual|readme)\s+(?:says?|states?|shows?|describes?)\s*:/.test(label)) {
      lines.push('review described documentation');
      continue;
    }
    if (section === 'describe' && bullet && !execution) continue;
    if (!bullet && !/:\s*$/.test(label)) section = null;
    if (/\b(?:review|audit|read[_ -]*only)\b/.test(label)) review = true;
    if (/\b(?:false negatives?|findings|regression matrix|test matrix)\s*:\s*$/.test(label)
      || /^(?:exact\s+)?(?:(?:positive|negative)\s+)?reproductions\b[^:]*:\s*$/.test(label)) { section = 'describe'; lines.push('review described context'); continue; }
    if (label === 'reproduction:') { reproduction = true; continue; }
    if (reproduction) { reproduction = false; continue; }
    const indent = line.search(/\S/);
    if (exampleIndent !== null && indent > exampleIndent && bullet) continue;
    exampleIndent = null;
    if (/^(?:them (?:positive|negative) fixtures|nhung van nhan dung imperative that)\s*:/.test(label)) {
      exampleIndent = indent;
      continue;
    }
    if (/^\s*\d+[.)]\s+release\b.*—\s*(?:dieu kien|prerequisites)\b/.test(line)) continue;
    if (/\b(?:prompt|request|task)\b[^.;\n]*\b(?:prohibit\w*|cam)\b/.test(label)) { lines.push(`do not ${label}`); continue; }
    const example = /^(?:(?:cac|the)\s+)?(?:(?:positive|negative|test)\s+(?:cases?|inputs?|examples?|controls?)|examples?|inputs?|observed|actual|expected|bug report|confirm|historical (?:evidence|input)|vi du)\s*:|^required replay matrix\s*$/.test(label);
    if (example) { described = /:\s*$|^required replay matrix\s*$/.test(label); continue; }
    if (described && bullet) continue;
    if (!bullet) described = false;
    if (/^(?:input|observed|actual|expected|bug description|history|checklist)\s*:/.test(label)) continue;
    // Inspecting an operation names its subject, not an execution order. Keep later clauses active.
    if (/^(?:check|inspect|review|audit|compare)\s+git\b/.test(label)) {
      lines.push(line.replace(/^[^.;\n]*?(?=\s+(?:then|but|instead)\s+|\s+and\s+(?:run|execute|implement|modify|edit|fix|publish)\b|[.;\n]|$)/, 'review subject'));
      continue;
    }
    lines.push(line);
  }
  const text = lines.join('\n');
  const authorized = authorizedSubjects(promptText);
  const proper = properNames(promptText);
  const prohibitions = [];
  let prohibitionBlock = false;
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    const bullet = /^\s*(?:[-*•]|\d+[.)])\s+/.test(line);
    if (!bullet) prohibitionBlock = PUBLISH_ORDER_NEGATOR.test(line) && /:\s*$/.test(line);
    for (const clause of line.split(/;|\.\s+|\bthen\b|\bbut\b|\binstead\b/)) {
      // A temporary restriction pending prerequisites is not a task-wide prohibition.
      // This classification does not authorize execution or establish those prerequisites.
      let negated = bullet && prohibitionBlock;
      for (const raw of clause.split(/,|\band\b|\bor\b|\bnor\b/)) {
        const item = raw.replace(/^[\s*•-]+/, '').trim();
        if (/\b(?:do not|don't|must not|not yet)\b[^,]*\b(?:publish|publication|release)\b[^,]*\b(?:while|until|before)\b/.test(item)
          || /\b(?:publish|publication|release)\b[^,]*\b(?:must not|not yet)\b[^,]*\b(?:until|before|while)\b/.test(item)) continue;
        if (PUBLISH_ORDER_NEGATOR.test(item)) negated = true;
        else if (/^(?:please\s+|now\s+|also\s+)*(?:run|execute|perform|chay)\s+\S/.test(item)) negated = false;
        const revoked = REVOCATION_ITEM.test(item);
        if (!revoked && !(negated && (/\b(?:release|publish|publication)\b/.test(item) || DIRECT_DEPLOY_BAN.test(item)))) continue;
        let verdict = revoked ? null : classifyProhibitionItem(item, authorized, proper);
        if (!verdict && !revoked && !/\b(?:release|publish|publication)\b/.test(item)) verdict = { scope: 'deploy', conditional: false };
        if (prohibitions.length < 20) prohibitions.push({ span: item.slice(0, 160), line: line.trim().slice(0, 160), ...(verdict || { scope: 'workspace', conditional: false }) });
      }
    }
  }
  // A deploy-only ban does not prohibit an ordered npm publication; it stands only when no publication is ordered.
  const prohibited = prohibitions.some((entry) => entry.scope === 'workspace' && !entry.conditional)
    || (prohibitions.some((entry) => entry.scope === 'deploy') && !ordersPublicationFromText(text));
  return { text, prohibited, prohibitions };
}

function ordersPublication(promptText = '') {
  return analyzeTaskIntent({ promptText }).semantic.publication === true;
}

function ordersPublicationText(promptText = '') {
  return ordersPublicationFromText(publicationScope(promptText).text);
}

function ordersPublicationFromText(scopedText = '') {
  let active = collapseInspectionSentences(scopedText).replace(/```[^]*?```|~~~[^]*?~~~/g, '')
    .replace(/^[ \t]*>.*$/gm, '').replace(/[“"][^”"\n]*[”"]|‘[^’\n]*’/g, '');
  for (const branch of defectRepairBranches(active)) active = active.replace(branch, '');
  let ordered = false;
  let blockNegated = false;
  for (const line of active.split('\n')) {
    const bullet = /^\s*(?:[-*\u2022]|\d+[.)])\s+/.test(line);
    if (!line.trim()) { blockNegated = false; continue; }
    if (!bullet) blockNegated = line.trim().length <= 80 && (PUBLISH_ORDER_NEGATOR.test(line) || PUBLISH_ORDER_HEADER.test(line)) && /:\s*$|^[^.]{0,40}$/.test(line.trim()) && !/\bnpm\s+publish\b/.test(line);
    for (const sentence of line.split(/\s*;\s*|\.\s+|\.$/)) {
      for (const hard of sentence.split(/\bthen\b|\bbut\b|\binstead\b/)) {
        let negated = bullet && blockNegated;
        for (const raw of hard.split(/,|\band\b|\bor\b|\bnor\b/)) {
          const item = raw.replace(/^[\s\-*\u2022]+|^\d+[.)]\s*/g, '').trim();
          if (PUBLISH_ORDER_NEGATOR.test(item)) negated = true;
          else if (/^(?:please\s+|now\s+|also\s+)*(?:run|execute|perform|chay)\s+\S/.test(item)) negated = false;
          const commandItem = item.replace(/^(?:please|just|now|also|then)\s+/, '');
          const publication = /\bnpm\s+publish\b/.test(commandItem) && /^(?:npm\s+publish|run|do|execute|perform|thuc hien|go|ship|publish|release|push|tag|commit|verify|make|cut|chay)\b/.test(commandItem);
          const releaseOrder = !PAST_RELEASE_ITEM.test(item) && /^(?:please\s+|just\s+|now\s+|also\s+)*(?:release|ship|publish)\s+(?!instructions?\b|obligations?\b|policies\b|boundary\b|safety\b|history\b|line\b|receipts?\b|lich\s+su\b|progress\b|candidate\s+review\b|readiness\b|verifier\b|verification\b|evidence\b|policy\b|intent\b|notes\b|terminology\b)\S/.test(item);
          const politeItem = item.replace(/^(?:(?:please|just|now|also|then|vui long|hay)\s+)+/, '');
          const viPublish = /^(?:(?:su dung(?: lenh)?|phat hanh bang)\s+`?npm\s+publish\b|(?:dua|phat hanh|xuat ban|deploy|day)\b(?:[^.;\n]|\.(?=\d)){0,60}\b(?:len|to|vao)\s+npm\b)/.test(politeItem)
            || /^(?:(?:sua|kiem thu|hoan tat)\b[^.;\n]*\b(?:va|roi)\s+|(?:va|roi)\s+)(?:phat hanh|xuat ban)\s+npm\b/.test(politeItem);
          if (!negated && (releaseOrder || viPublish || (publication && (
            (/^npm\s+publish\b/.test(politeItem) && (/^(?:[\s*•-]|\d+[.)])*(?:(?:please|just|now|also)\s+)*(?:npm\s+publish|run|execute|perform|commit|push|tag)\b/.test(hard.trim()) || /\bcontinue the release workflow:/.test(hard))) || PUBLISH_ORDER_IMPERATIVE.test(item)
            || /\b(?:chay|run)\s+`?npm\s+publish\b/.test(item)
            || /continue the release workflow:/.test(item))))) ordered = true;
        }
      }
    }
  }
  return ordered;
}

const NOT_A_SERVICE = new Set(['only', 'if', 'unless', 'needed', 'necessary', 'unneeded', 'neu', 'khi', 'can', 'thiet', 'lai', 'len', 'vao', 'tren', 'di', 'nhe', 'nua', 'it', 'this', 'that', 'them', 'the', 'all', 'everything', 'service', 'services', 'again', 'now', 'to', 'and', 'then', 'artifact', 'artifacts', 'image', 'images', 'build', 'qua', 'via', 'through', 'bang', 'tu', 'from', 'voi', 'with', 'toi', 'da', 'nhung', 'moi', 'khac',
  // Vietnamese function words typed without diacritics ("restart rieng X", "trien khai phu hop", "kiem chung").
  'phu', 'hop', 'rieng', 'kiem', 'chung', 'tra', 'chinh', 'cac', 'mot', 'cua', 'cho', 'de', 'va', 'roi', 'sau', 'duoc', 'theo', 'ngay', 'luon', 'xong', 'het', 'ca', 'thu', 'that', 'dung', 'cung', 'nay', 'do', 'lan', 'tiep', 'thanh', 'cong', 'ban', 'bao', 'gom']);
// A required service target must be a name the owner actually typed: a word whose diacritics were stripped
// ("phù" -> "phu", "riêng" -> "rieng") is prose, not a service no native command could ever name.
function typedToken(name, rawPrompt) {
  if (typeof rawPrompt !== 'string' || !rawPrompt) return true;
  return rawPrompt.toLowerCase().split(/[^\p{L}\p{N}_.-]+/u).some((token) => token === name || token.replace(/[.,:;]+$/, '') === name);
}
function nativeOperationGoal(domain, actionable, text, rawPrompt = '') {
  const goal = { domain, target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: [] };
  const clauses = actionable.join(' . ');
  if (domain === 'git-integrity') {
    const verbs = [...clauses.matchAll(/\bgit\s+(push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b/g)].map((m) => m[1]);
    if (/\bpush\s+(?:to\s+)?origin\b/.test(clauses)) verbs.push('push');
    for (const clause of actionable) {
      const bare = clause.match(GIT_ORDER_LEAD);
      if (bare) verbs.push(bare[1]);
    }
    goal.requiredTargets = [...new Set(verbs)];
    goal.check = /\bfsck\b/.test(text) ? 'fsck' : /\bdiff\s+--check\b/.test(text) ? 'diff-check' : null;
    if (actionable.some((clause) => PRIVATE_ORDER.test(String(clause).replace(/"[^"\n]*"|`[^`\n]*`/g, ' ')))) goal.visibility = 'PRIVATE';
    return goal;
  }
  const services = [...clauses.matchAll(/\b(?:restart|redeploy|deploy|khoi dong lai|trien khai)\s+(?:the\s+|lai\s+)?([a-z0-9][\w.-]*)/g)]
    .map((m) => m[1]).filter((name) => !NOT_A_SERVICE.has(name) && !/^\d+(?:\.\d+)+/.test(name) && !/^[a-z0-9_-]+\.[a-z]{1,5}$/.test(name)
      && name.length >= 2 && typedToken(name, rawPrompt));
  goal.requiredTargets = [...new Set(services)];
  const deployScript = clauses.match(/\b(?:via|qua|through|bang)\s+(?:the\s+)?(?:\.\/|[\w./-]*\/)?([\w-]+\.sh)\b/)?.[1] || clauses.match(/(?:^|\s)(?:\.\/|[\w./-]*\/)?([\w-]+\.sh)\s+--deploy/)?.[1] || null;
  // The owner-named deploy script is the single native mutation; project/service words around it are its
  // subject, not separate commands, so they must not become targets no script invocation can ever name.
  if (deployScript) {
    goal.deployCommand = deployScript.slice(0, 64);
    // Drop only the script's own subject: the name right after deploy/trien khai that sits before "via <script>".
    const subject = clauses.match(/\b(?:redeploy|deploy|trien khai)\s+(?:the\s+)?([a-z0-9][\w.-]*)(?:\s+(?:production|prod|staging|artifact|image))*\s+(?:via|qua|through|bang)\s+(?:the\s+)?(?:\.\/|[\w./-]*\/)?[\w-]+\.sh\b/)?.[1];
    goal.requiredTargets = goal.requiredTargets.filter((name) => name !== subject && !/^(?:production|prod|staging)$/.test(name));
  }
  const FS_PATH = /^\/(?:tmp|private|var|users|volumes|home|opt|etc)\b|\.[a-z0-9]{1,5}$/;
  const urlPath = text.match(/\bhttps?:\/\/[^\s/]+(\/[a-z0-9_.\/-]*)/)?.[1];
  const ctxPath = text.match(/\b(?:curl|get|endpoint|health|url)\b[^\n/]{0,20}\s(\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*)/)?.[1];
  // A bare absolute path names the probe only next to a probe word ("verify /v1/models returns 200"); a path in a
  // filesystem context (backup dir, "nam o", folder) never does. Trailing sentence punctuation is not part of it.
  const PROBE_WORD = /\b(?:curl|get|endpoint|health|url|returns?|http|status)\b/;
  const FS_CONTEXT = /\b(?:backups?|nam o|located|thu muc|directory|folder|duoi|under)\b/;
  const barePaths = [...text.matchAll(/(?:^|\s)(\/[a-z0-9_.-]+(?:\/[a-z0-9_.-]+)*)/g)].filter((m) => {
    const near = text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40);
    return PROBE_WORD.test(near) && !FS_CONTEXT.test(near);
  }).map((m) => m[1]);
  const probePath = [urlPath, ctxPath, ...barePaths].map((candidate) => candidate?.replace(/[.,;:]+$/, ''))
    .find((candidate) => candidate && !FS_PATH.test(candidate) && !FS_CONTEXT.test(candidate)) || null;
  const probeStatus = text.match(/\b(?:returns?|returning|responds?(?:\s+with)?|http|status(?:\s+code)?)\s+([1-5]\d\d)\b/)?.[1] || null;
  if (probePath || probeStatus) goal.probe = { path: probePath, status: probeStatus };
  return goal;
}

const NON_ORDER_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|restart|sua|viet|chinh|them|tao|xoa';
const VERIFICATION_GOAL = /(?:^|\n)[ \t*#_-]*(?:muc tieu|goal|purpose|objective)\s*:[^\n]*\b(?:xac nhan|verify|confirm|kiem tra|validate|double-?check|re-?run)\b/;
const CONDITIONAL_BRANCH = /(?:^|\n|\.\s+)[ \t]*(?:\d+[.)]\s*)?(?:neu\s+(?:phat hien\s+(?:false-block|loi|bug|defect)|co\s+(?:source fix|sua doi))|if\s+(?:(?:a\s+)?(?:bug|defect|failure)\s+is\s+found|(?:you\s+)?find\s+(?:a\s+)?(?:bug|defect)))\b[^\n]*?(?=\.\s+|$|\n)/g;
const GOAL_LABEL = /\b(?:muc tieu|goal|purpose|objective)\s*:/g;
const DISPOSABLE_SETUP = /\b(?:tao|create)\s+(?:mot\s+)?(?:project|du an)\s+(?:thu nghiem|test|disposable|doc lap)\b(?:\s+(?:doc lap|independent))?/g;
const noVerbList = () => new RegExp(`\\bno\\s+(?:${ORDER_VERBS})\\b(?:\\s*,\\s*(?:${ORDER_VERBS})\\b)*`, 'g');
function neutralizeNonOrders(text) {
  let source = publicationScope(text).text.replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (VERIFICATION_GOAL.test(source)) source = source.replace(GOAL_LABEL, ' ').replace(CONDITIONAL_BRANCH, '\n').replace(DISPOSABLE_SETUP, ' ');
  // A labeled goal/acceptance span enumerates desired end states, so it is an order only when one of its own
  // sentence fragments is imperative ("goal: ship it, then update the docs" orders; "goal: clean install and
  // normal ukit update pass" does not — "update" there is a noun inside the acceptance criterion).
  source = source.replace(/(^|\n|[.;]\s[ \t]*)([ \t*#_-]*(?:(?:final\s+)?(?:product\s+)?(?:muc tieu|goal|purpose|objective|acceptance criteria|tieu chi)\s*:))([^\n]*)/g,
    (m, pre, label, content) => {
      const frags = content.split(/\s*(?:[;,.]|\band\b|\bor\b|\bthen\b|\bva\b)\s*/).filter(Boolean);
      return frags.some((f) => IMPERATIVE_ORDER.test(f) || MODAL_ORDER.test(f)) ? m : pre + label;
    });
  source = source
    .replace(/\bno\s+git\s+(?:push|tag)\b(?:\s*\/\s*tag\b)?/g, ' ')
    .replace(/\brelease\s+verifier\b/g, 'verification topic')
    .replace(/\b(?:but|however)\s+(?=(?:run|execute|implement|modify|edit)\b)/g, '; ')
    .replace(/\b(?:add|create|write)\s+(?:bounded\s+)?(?:independent\s+)?(?:adversarial\s+)?(?:replay\s+)?(?:variants|cases|tests|fixtures|evidence)\s+in\s+scratch\s+only\b/g, 'review replay');
  const publicationList = '(?:ci|commit|push|tag|release|(?:npm\\s+)?publish)';
  source = source.replace(new RegExp(`\\b(?:no|forbidden|prohibited|banned)\\s*:?\\s+${publicationList}\\b(?:\\s*(?:,|and|or)\\s*${publicationList}\\b)*`, 'g'), ' ');
  return source.replace(noVerbList(), ' ')
    .replace(/\brelease-(?:publication|verification)\b|\brelease\s+(?:instructions?|authorization|obligations?|policies|readiness)\b/g, 'publication topic')
    .replace(/\brelease\s+(?:safety|verification\s+plan)\b/g, 'publication topic')
    .replace(new RegExp(`(^|[\\n.;]\\s*)(?:(?:please|just|now|also)\\s+)*${PAST_RELEASE_SOURCE}[^.;\\n]*`, 'g'), '$1publication topic')
    .replace(/^[ \t]*[-*+•][ \t]*owner\s+yeu\s+cau\b[^\n]*/gm, ' ')
    .replace(/^([ \t]*[-*+•][ \t]*)release\s+progress\s+reporter(?=[ \t]*(?:,|$))/gm, '$1progress reporter')
    .replace(/^[ \t]*(?:[-*+\u2022]|\d+[.)])[ \t]*(?:negative|positive)\s+controls?\b[^\n]*(?:\n(?![ \t]*(?:[-*+\u2022]|\d+[.)])|[ \t]*\n)[^\n]*)*/gm, ' ')
    .replace(/(?:^|(?<=[.;][ \t]))[^.;\n]*\b(?:khong\s+(?:cho\s+phep|duoc|lam)|(?:does|do|did|is|are)\s+not\s+(?:allow|permit|authori[sz]e)\w*|not\s+(?:allowed|permitted|authori[sz]ed)|prohibitions?|prohibited(?:\s+actions?)?|forbidden(?:\s+actions?)?|banned|must\s+not\s+do)\s*:[ \t]*(?:\n[ \t]*(?:[-*+\u2022]|\d+[.)])[^\n]*)+/gm, ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|shall\\s+not)\\s+[^.;\\n]*?(?=\\s+(?:and|va)\\s+(?:${NON_ORDER_VERBS})\\b|\\s+(?:but|nhung|then|however)\\b|[.;\\n]|$)`, 'g'), ' ')
    // Negated sufficiency ("git commit/tag/release chua du de ban giao", "a git commit is not enough /
    // insufficient"): the negation sits AFTER the operation enumeration, so the khong/chua span strip
    // below would remove only the predicate tail and leave the bare "git commit/tag/release" fragment
    // standing as a phantom imperative. Consume the enumeration together with its negated predicate.
    .replace(new RegExp(`\\b(?:(?:git|npm)\\s+)?(?:commit|push|tag|release|deploy(?:ment)?|redeploy|restart|publish|phat\\s+hanh|trien\\s+khai)(?:\\s*/\\s*(?:commit|push|tag|release|deploy(?:ment)?|redeploy|restart|publish|phat\\s+hanh|trien\\s+khai))*\\s+(?:(?:(?:is|are|was|were)\\s+)?(?:not\\s+(?:enough|sufficient)|insufficient)\\b|(?:(?:tuyet\\s+doi\\s+)?khong|chua)\\b)[^.;\\n]*`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:(?:tuyet\\s+doi\\s+)?khong|chua)\\s+[^.;\\n]*?(?=\\s+(?:nhung|tuy nhien)\\b|[.;\\n]|$)`, 'g'), ' ')
    .replace(/"[^"\n]*\s[^"\n]*"|`[^`\n]*\s[^`\n]*`|\u201c[^\u201d\n]*\u201d/g, ' ')
    .replace(/\b(?:uu tien|prefer(?:red)?)\s+(?:a\s+|an\s+)?(?:configuration|config|cau hinh)\s+(?:change|changes|update|thay doi)\b/g, ' ')
    .replace(/\b(?:neu\s+(?:chi\s+)?(?:phai|can|thieu|khong du|bang chung chua du)(?![^.;\n]*\b(?:restart|deploy|xoa|delete|remove|cancel)\b)|if\s+(?:needed|necessary|required|evidence is insufficient))\b[^.;\n]*/g, ' ')
    .replace(/[^.;\n]*\b(?:nao|gi|sao|the nao|bao nhieu)\b[^.;\n]*\?/g, ' ')
    .replace(/\b(?:truoc khi|before)\s+(?:quay lai|tro lai|returning|going back|you (?:go|return)|we (?:go|return))\b[^.;\n]*/g, ' ')
    .replace(/\b(?:cua|do|tu)\s+chinh\b|\bchinh\s+(?:cac|nhung|phien|no|minh|toi|ban than)\b/g, ' ')
    .replace(/\bchinh\s+(?:xac|sach)\b|\b(?:phuong an|cach|de xuat|ban)\s+(?:sua|fix)\b|\b(?:diem|cho|muc|phan)\s+(?:phai|can|nen)\s+(?:sua|fix)\b/g, ' ')
    .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
    .replace(/\bwrite\s+permission\b/g, 'permission')
    .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
    .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
    .replace(/(?:^|[\n.;])[ \t]*(?:[-*+•]|\d+[.)])?[ \t]*(?:outputs?|reports?|deliverables?|each|lists?|includes?|fields?|format|sections?|columns?)(?:\s+\w+){0,3}?\s*:(?:[^\n.;]|\.(?=\w))*/g,
      (span, offset, whole) => {
        const fixNouns = /\bfix(?:es)?(?:\s+applied\b|\s+(?:directions?|lists?|plans?|suggestions?|proposals?|items?|entries?|notes?|findings?|acceptance|recommendations?)\b)(?=\s*(?:,|$))|\bfixes\b(?=\s*(?:,|$))/g;
        const residual = span.replace(fixNouns, ' ');
        if (residual === span) return span;
        if (new RegExp(`\\b(?:then|${NON_ORDER_VERBS}|${ORDER_VERBS})\\b`).test(residual)) return span;
        const tail = whole.slice(offset + span.length);
        if (tail.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/).some((clause) => CLAUSE_ORDER_LEAD.test(clause))) return span;
        return residual;
      });
}

const READ_ONLY_DECLARATION = /\breviewer\s*[,—:-]?\s+read[\s_-]*only\b|\bread[\s_-]*only(?:\s+\w+){0,3}?\s+(?:audit|investigation|review|analysis|inspection|inventory|task|request|session|pass|check|diagnos\w+|verification|forensics?|reports?)\b|(?:^|\n)[\s*#>_-]*read[\s_-]*only\s*[.:!—-]|\b(?:audit|investigation|review|analysis|inventory)[\s-]*only\b|[(,]\s*read[\s_-]*only\s*[).]|\bchi\s+(?:doc|audit|kiem tra|kiem ke|phan tich|dieu tra)\b|\bkhong\s+sua\b(?=\s*(?:$|[.,;:!?)\n])|\s+(?:code|file|files|source|repo|repository|gi|bat|moi|them|lai|nua|du\s+an|tai\s+lieu|test|tests|mot|nao|ca|ledger|gate|receipts?|worklog)\b)|\b(?:make|with)\s+no\s+(?:source\s+|code\s+|file\s+)?(?:changes|edits|modifications)\b|\b(?:do\s+not|don't|dont|never)\s+(?:\w+\s+){0,2}edits?\b/;
const ORDER_VERBS = 'implement|fix|apply|refactor|modify|edit|write|update|add|create|build|install|deploy|redeploy|restart|push|commit|rename|remove|delete|replace|change|sua|viet|chinh|them|bo sung|tao|xoa|enable|disable|set|toggle|configure|migrate|upgrade|publish|release|trien khai|khoi dong lai|(?:run|execute)\\s+(?:git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)|(?:npm|yarn)\\s+publish)|git\\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)';
const IMPERATIVE_ORDER = new RegExp(`^(?:[-*+\\u2022>\\d.)\\s]*)(?:(?:please|hay|vui long|now|also|first|then)\\s+)*(?:${ORDER_VERBS})\\b\\s+\\S`);
const MODAL_ORDER = new RegExp(`\\b(?:please|hay|vui long|need to|needs to|must|should|want(?:\\s+you)? to|toi muon|can phai|yeu cau)\\s+(?:[\\w-]+\\s+){0,2}(?:${ORDER_VERBS})\\b`);
function hasExplicitOrder(clauses) {
  return clauses.some((clause) => IMPERATIVE_ORDER.test(clause) || MODAL_ORDER.test(clause));
}
const CLAUSE_ORDER_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:commit|push(?!\s+back\b)|publish|release(?!\s+(?:notes?|process|works?|plan|candidate|checklist)\b)|apply|(?:run|execute)\s+(?:the\s+)?(?:implementation|build|migration|deploy(?:ment)?|publish|release|script|command))\b/;
const ADDITIVE_ORDER_LEAD = /^(?:[-*+\u2022>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:add|create|build|implement|them|bo sung|tao)\s+(?=[^.;\n]{0,80}?(?:\b(?:tests?|checks?|e2e|specs?|fixtures?|files?|modules?|functions?|features?|endpoints?|handlers?|resolvers?|parsers?|helpers?|scripts?|hooks?|options?|flags?|source|code)\b|\.[cm]?[jt]sx?\b))/;
function ordersChangeAcrossClauses(clauses) {
  return clauses.some((clause) => CLAUSE_ORDER_LEAD.test(clause));
}
const GIT_ORDER_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|chi|now|also|first|then)\s+)*(commit|push(?!\s+back\b))\b/;
const PRIVATE_ORDER = /\b(?:make|set|keep|switch|change|lam|giu|chuyen|dat)\b[^.;\n]{0,40}\b(?:private|rieng tu|che do private)\b|\bvisibility\s+(?:to\s+|sang\s+)?private\b|\b(?:create|tao|push|publish|day)\b[^.;\n]{0,40}\b(?:private\s+(?:github\s+|git\s+)?(?:repo|repos|repository|remote)|(?:repo|repos|repository|remote)\s+(?:github\s+)?private)\b|\b(?:to|vao|len|tren)\s+(?:the\s+)?private\s+(?:repo|repository|remote)\b/;
function declaredReadOnly(promptText, releasePolicy) {
  if (releasePolicy) return false;
  const plain = String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  if (!READ_ONLY_DECLARATION.test(plain)) return false;
  const text = neutralizeNonOrders(plain);
  const clauses = text.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0])
    .filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause));
  return /\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|investigation|inventory|forensic|root cause|kiem tra|kiem ke|phan tich|dieu tra|doc log|tim hieu)\b/.test(text.replace(/\bread[\s_-]*only\b/g, 'task mode'))
    && !hasExplicitOrder(clauses)
    && !ordersChangeAcrossClauses(clauses);
}

const VERIFY_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:(?:keep|continue|tiep tuc)\s+)?(?:verify|re-?run|confirm|xac nhan|validate|double-?check|wait(?:ing)?|monitor|watch|cho(?=\s+(?:dung\s+)?(?:job|verifier|build|test|suite|gate|ci|run|task|ket qua|xong|output)\b))\b/;
const CHANGE_LEAD = /^(?:[-*+•>\d.)\s]*)(?:(?:please|hay|vui long|now|also|first|then)\s+)*(?:make|rebuild|redo|rewrite|restore|revert|correct|clean|patch|resolve|ensure|run(?!(?=[^.]*\b(?:tests?|suite|gate|checks?|lint|typecheck|pilot|smoke|e2e|verif\w*|vitest|jest|audit)\b)))\b/;
const BANS_TEST_RUNS = /\b(?:do not|don't|never|khong|dung)\s+(?:run|execute|chay)\s+(?:(?:any|more|additional|extra|them)\s+)*(?:tests?|checks?|verifications?)\b(?:\s+on\s+\w+)?/g;
const OWN_TARGET = /\b(?:yarn|npm|npx|pnpm|vitest|jest|pytest|node)\s+\S|\b(?:staging|ci|job|build|release(?!\s+notes?)|published|integration|e2e)\b/;
const bansTestRuns = (promptText) => {
  const plain = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const bans = plain.match(BANS_TEST_RUNS);
  return !!bans && !bans.some((ban) => /\bon\s+\w+$/.test(ban)) && !OWN_TARGET.test(plain.replace(BANS_TEST_RUNS, ' '));
};
function isVerificationOnlyRequest(promptText) {
  const plain = String(promptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
  const clauses = neutralizeNonOrders(plain).split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b)\s*/)
    .map((clause) => clause.split(/\bwithout\b/)[0]);
  return clauses.some((clause) => VERIFY_LEAD.test(clause)) && !hasExplicitOrder(clauses)
    && !clauses.some((clause) => CHANGE_LEAD.test(clause));
}

function neutralizeBannedLists(text) {
  const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin|commit|push)';
  const LIST = `${OP}(?:\\s*(?:,|/|\\band\\b|\\bor\\b|\\bva\\b|\\bhoac\\b|\\balso\\b)\\s*${OP})*`;
  const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
  const LIFT = /\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/;
  const span = new RegExp(`\\b(?:(?:forbidden|prohibited|banned)\\s*:\\s*${LIST}|${LIST}\\s*:?\\s*(?:(?:is|are|remains?|van|con)\\s+)?(?:both\\s+)?${BAN})\\b`, 'g');
  return text.replace(span, (m, offset, whole) => {
    const start = Math.max(whole.lastIndexOf('.', offset), whole.lastIndexOf(';', offset), whole.lastIndexOf('\n', offset)) + 1;
    const stops = [whole.indexOf('.', offset + m.length), whole.indexOf(';', offset + m.length), whole.indexOf('\n', offset + m.length)].filter((i) => i >= 0);
    const end = stops.length ? Math.min(...stops) : whole.length;
    return LIFT.test(whole.slice(start, end)) ? m : ' ';
  });
}

const OWNER_CONTROL_HOOK_TEXT = /^\s*(?:UKit completion gate:|UKit handoff|\[ukit[-\w]*\]|<system-reminder|<task-notification)/i;
const OWNER_STOP_EN = /^(?:please\s+)?(?:stop|halt|pause|cancel|abort)(?:\s+(?:all|everything|execution|executing|work|working|now|immediately|here|this|the|current|session|run|task|tasks|handoff|processing))*$/;
const OWNER_STOP_VI = /^(?:(?:tam\s+)?(?:dừng|ngừng)|(?:tạm\s+)?(?:dừng|ngừng)|hủy|huỷ|tam\s+dung|tam\s+ngung|ngung|dung\s+(?:lai|thuc\s+thi|ngay)|huy)(?:\s+(?:thực\s+thi|thuc\s+thi|phiên\s+này|phien\s+nay|phiên|phien|lại|lai|ngay|ngay\s+lập\s+tức|tất\s+cả|tat\s+ca|mọi\s+thứ|moi\s+thu|việc|viec|công\s+việc|cong\s+viec|run|handoff|session|task))*$/;
const OWNER_CONTROL_TASK_WORD = /\b(?:fix|implement|add|update|edit|write|create|deploy|redeploy|publish|commit|refactor|rewrite|install|sua|sửa|them|thêm|chay|chạy|cap nhat|cập nhật)\b|[\w-]+\/[\w.-]+/;
const OWNER_CONTROL_TASK_LEAD = /^(?:(?:and\s+)?then|also|afterwards?|after that|next|now|sau do|sau đó|roi|rồi|va|và)\b|^(?:please\s+)?(?:fix|implement|add|update|edit|write|create|run|deploy|redeploy|publish|commit|push|refactor|rewrite|install|build|sua|sửa|them|thêm|chay|chạy|trien khai|triển khai|cap nhat|cập nhật)\b/;
// A STANDING POLICY states how the owner wants bugs handled in general ("luôn nhớ: có bug là phải fix ngay",
// "always remember: any bug must be fixed immediately, at its root cause"). It names no defect, so it owes no
// repro/root-cause contract. CLOSED GRAMMAR: the prompt is split into clauses and returns true ONLY if EVERY
// non-empty clause, whole and anchored (^...$), is one of the enumerated forms below, and at least one clause is
// a defect rule. No clause is skipped (only clauses of pure whitespace/punctuation are empty), no clause passes
// by "all its words are in a set", and no script is exempt: text in any alphabet that matches no form is an
// order. Any doubt returns false (a real bug order keeps its full evidence duty; a wrong release is the worse
// error). Global rejects first: concrete referent (path/identifier/quote/version/URL/exit code), a symptom
// statement, a deictic aimed at a present defect, no policy marker anywhere. The splitter (SP_CLAUSE_SPLIT)
// cuts on punctuation/newline ONLY and never contains a letter, so no connector word is dropped unjudged;
// "và" exists only inside form RC. Clause forms (judged on raw NFC text, accents exact, see below):
//   F1  MARK                                   a marker phrase alone ("luôn nhớ", "from now on", "nguyên tắc của tôi")
//   R1  [MARK] (có|thấy|gặp|phát hiện) DEF (là|thì) [phải|luôn] FIX ADV*
//   R2  [MARK] mọi DEF [là|đều] phải FIX ADV*
//   R3  [MARK] (any|every|each|all) DEF (must|should|shall|needs to|has to|gets) [be] FIX ADV*
//   R4  [MARK] bare-plural-DEF (must|should|shall|get) [be] FIX ADV*
//   R5  [MARK] no DEF [luôn] [là (tiêu chí|nguyên tắc|quy tắc|quan điểm) [của tôi]]       (nominal slogan)
//   RC  (R1|R2|R3|R4) và R6                                                              (rule và purpose)
//   R6  [phải] [tận root cause] để không (tái hiện|xảy ra|lặp lại) DEF nữa                 (purpose)
//   F3  MARK [vẫn] là phải FIX ADV*                   (marker REQUIRED; no defect word, no scope word anywhere)
//   F3p quan điểm của tôi [lần chạy này] vẫn là phải FIX ADV*                           (owner's exact opening)
//   F4  fix [trên ukit] không phải chỉ để pass [thôi] [đâu]                              (negated purpose)
//   F5  one fixed adverb phrase [nhé], or "nhé" alone ("ngay lập tức", "at its root cause", ...); reachable only after punctuation
//   V1/V2/V3 three enumerated product-rationale sentences ("ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác" ...)
// ADV* is ONE closed whole-phrase adverb (SP_PHRASE: "ngay lập tức", "triệt để", "at its root cause", ...),
// optionally followed by "nhé"; never a run of loose words.
// ACCENTS ARE NEVER FOLDED BEFORE MATCHING. The grammar is written once, in canonical accented spelling; spw()
// compiles each Vietnamese word to an exact alternation of (its fully unaccented form | its ONE canonical
// spelling). So "lập" and "lắp"/"lấp"/"lặp", "để" and "đè"/"đẻ", "thấy" and "thay"/"thầy", "nữa" and "nửa" are
// different words: an accented token that is not the canonical spelling matches nothing. A token with no
// diacritic still stands for the canonical word (unaccented typing keeps working). English words are ASCII
// literals, so "FİXED" or "fíx" match nothing. SP_CANONICAL lists every accented word the grammar uses.
const SP_FOLD = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const SP_ACCENTED = new Set();
const spw = (token) => {
  const t = token.normalize('NFC');
  const f = SP_FOLD(t);
  if (f === t) return t;
  SP_ACCENTED.add(t);
  return `(?:${f}|${t})`;
};
const sp = (phrase) => phrase.trim().split(/\s+/).map(spw).join('\\s+');
const spAny = (...phrases) => `(?:${phrases.map(sp).join('|')})`;
const SP_DEF = `(?:bugs?|${sp('lỗi')}|defects?|crash(?:es)?|errors?|exceptions?|broken|regressions?|failures?|failing|fails?)`;
const SP_DEF_PLURAL = `(?:bugs|${sp('lỗi')}|defects|crashes|errors|exceptions|regressions|failures)`;
const SP_FIXV = `(?:fix|fixed|fixes|fixing|${sp('sửa')}|${sp('khắc phục')}|${sp('xử lý')}|resolved?)`;
// Adverbs are a closed list of whole PHRASES, never a run of words: one primary phrase, then optionally "nhé".
const SP_PHRASE = spAny('ngay lập tức', 'ngay luôn', 'ngay', 'luôn', 'triệt để', 'tận gốc', 'hoàn toàn', 'tận root cause', 'tận root cáue',
  'at its root cause', 'at the root cause', 'at its root', 'immediately', 'right away', 'at once', 'properly', 'fully', 'completely', 'thoroughly');
const SP_ADVRUN = `(?:\\s+${SP_PHRASE})?(?:\\s+${sp('nhé')})?`;
const SP_MARK = `(?:${spAny('luôn nhớ', 'luôn luôn', 'từ giờ', 'từ nay', 'nguyên tắc', 'tiêu chí', 'quy tắc', 'quan điểm',
  'always remember', 'from now on', 'as a rule', 'my rule is', 'my policy is', 'my principle is')})(?:\\s+${sp('của tôi')})?`;
const SP_MARK_PFX = `(?:${SP_MARK}\\s+)?`;
// The enumerated clause forms (see the header comment). Every one is anchored at both ends. Connector words
// (và ...) exist ONLY inside the compound form RC below; the clause splitter never consumes a word.
const SP_R1 = `${SP_MARK_PFX}${spAny('có', 'thấy', 'gặp', 'phát hiện')}\\s+${SP_DEF}\\s+${spAny('là', 'thì')}\\s+(?:${spAny('phải', 'luôn')}\\s+)?${SP_FIXV}${SP_ADVRUN}`;
const SP_R2 = `${SP_MARK_PFX}${sp('mọi')}\\s+${SP_DEF}\\s+(?:${sp('là')}\\s+|${sp('đều')}\\s+)?${sp('phải')}\\s+${SP_FIXV}${SP_ADVRUN}`;
const SP_R3 = `${SP_MARK_PFX}(?:any|every|each|all)\\s+${SP_DEF}\\s+(?:must|should|shall|needs? to|has to|gets?)\\s+(?:be\\s+)?${SP_FIXV}${SP_ADVRUN}`;
const SP_R4 = `${SP_MARK_PFX}${SP_DEF_PLURAL}\\s+(?:must|should|shall|get)\\s+(?:be\\s+)?${SP_FIXV}${SP_ADVRUN}`;
const SP_R6 = `(?:${sp('phải')}\\s+)?(?:${spAny('tận root cause', 'tận root cáue')}\\s+)?${sp('để không')}\\s+${spAny('tái hiện', 'xảy ra', 'lặp lại')}\\s+${SP_DEF}\\s+${sp('nữa')}`;
const SP_CLAUSE_FORMS = [
  new RegExp(`^${SP_MARK}$`), // F1
  new RegExp(`^${SP_R1}$`), // R1
  new RegExp(`^${SP_R2}$`), // R2
  new RegExp(`^${SP_R3}$`), // R3
  new RegExp(`^${SP_R4}$`), // R4
  new RegExp(`^${SP_MARK_PFX}no\\s+${SP_DEF}(?:\\s+${sp('luôn')})?(?:\\s+${sp('là')}\\s+${spAny('tiêu chí', 'nguyên tắc', 'quy tắc', 'quan điểm')}(?:\\s+${sp('của tôi')})?)?$`), // R5
  new RegExp(`^(?:${SP_R1}|${SP_R2}|${SP_R3}|${SP_R4})\\s+${sp('và')}\\s+${SP_R6}$`), // RC: rule và purpose (owner's P2)
  new RegExp(`^${SP_R6}$`), // R6
  new RegExp(`^${SP_MARK}\\s+(?:${sp('vẫn')}\\s+)?${sp('là phải')}\\s+${SP_FIXV}${SP_ADVRUN}$`), // F3 (marker required)
  new RegExp(`^${sp('quan điểm của tôi')}(?:\\s+${sp('lần chạy này')})?\\s+${sp('vẫn là phải')}\\s+${SP_FIXV}${SP_ADVRUN}$`), // F3p
  new RegExp(`^fix(?:\\s+${sp('trên ukit')})?\\s+${sp('không phải chỉ để')}\\s+pass(?:\\s+${sp('thôi')})?(?:\\s+${sp('đâu')})?$`), // F4
  new RegExp(`^(?:${SP_PHRASE}(?:\\s+${sp('nhé')})?|${sp('nhé')})$`), // F5 (reachable only after punctuation)
  new RegExp(`^${sp('ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác')}$`), // V1
  new RegExp(`^${sp('ukit là sản phẩm quan trọng')}$`), // V2
  new RegExp(`^${sp('ukit hỗ trợ rất nhiều sản phẩm khác')}$`), // V3
];
// Folded key -> canonical accented spelling(s). One spelling per word; a word with two legitimate tone
// placements would list both here and in the grammar.
const SP_CANONICAL = {};
for (const w of [...SP_ACCENTED].sort()) (SP_CANONICAL[SP_FOLD(w)] ||= []).push(w);
// The splitter splits on punctuation/newline ONLY. It must never contain a letter: a word consumed by a
// splitter is discarded unjudged. (Asserted by a test.)
const SP_CLAUSE_SPLIT = /[.!?;:\n,]+/;
// Forms that state a defect rule: at least one clause must be one of them (R1-R5 and RC).
const SP_RULE_FORM_COUNT = 7;
const STANDING_POLICY_MARKER = /\b(?:luon nho|luon luon|tu gio|tu nay|nguyen tac|tieu chi|quy tac|quan diem|always remember|from now on|as a rule|my (?:rule|policy|principle) is)\b/;
const STANDING_POLICY_CONCRETE = /[`"“”«»]|https?:\/\/|www\.|\b\w+\(\)|[\w.-]+\/[\w.-]+|\b[\w-]+\.(?:m?js|cjs|jsx?|tsx?|json|md|sh|py|ya?ml|css|html?|go|rs|java|rb|php|sql|toml|txt|lock|log)\b|\b[a-z]+[A-Z]\w*|\b\w+_\w+|\b\w*Error\b|\bE[A-Z]{3,}\b|\bv?\d+\.\d+|\bexit\s*(?:code|status)?\s*:?\s*-?\d+|\bstack\b|\b\d{3,}\b/;
const STANDING_POLICY_SYMPTOM = /\b(?:bi loi|khong chay|khong hoat dong|hong|treo|sai|van con|chua (?:duoc )?(?:fix|sua)|crash(?:es|ed)?|(?:does ?n[o']?t|won'?t|is ?n[o']?t) work|(?:is|are) broken|fail(?:s|ed|ing)?)\b/;
const STANDING_POLICY_DEICTIC_ANYWHERE = /\b(?:the above|above|vua roi|hien tai|current(?:ly)?|dang|failing|following|ben tren|o tren)\b/;
function isStandingPolicyPrompt(promptText = '') {
  const raw = String(promptText ?? '').trim();
  if (!raw || raw.length > 800 || STANDING_POLICY_CONCRETE.test(raw)) return false;
  // The global rejects (marker present, no symptom, no deictic) are deliberately lenient and run on a folded
  // copy; the clause forms below run on the RAW lowercase NFC text, where accents are exact. Nothing but
  // Latin combining marks and "đ" is ever removed from the folded copy, and the raw text is what is judged.
  const text = raw.toLowerCase().normalize('NFC').replace(/\s+/g, ' ');
  const folded = SP_FOLD(text);
  if (!STANDING_POLICY_MARKER.test(folded) || STANDING_POLICY_DEICTIC_ANYWHERE.test(folded) || STANDING_POLICY_SYMPTOM.test(folded)) return false;
  const clauses = text.split(SP_CLAUSE_SPLIT);
  let ruleClauses = 0;
  for (const clause of clauses) {
    const norm = clause.replace(/\s+/g, ' ').trim();
    // Only a clause that is empty after whitespace/ASCII punctuation is skipped. Anything else (a letter or
    // digit of any script, an emoji, a symbol) must match an enumerated form, else the prompt is not a policy.
    if (!norm.replace(/[\s!-/:-@[-`{-~]/g, '')) continue;
    const form = SP_CLAUSE_FORMS.findIndex((re) => re.test(norm));
    if (form < 0) return false;
    if (form >= 1 && form < SP_RULE_FORM_COUNT) ruleClauses += 1;
  }
  return ruleClauses > 0;
}

// A host-delivered peer (teammate/subagent/other-session) message: optional banner line, one or more CLOSED
// peer blocks, then nothing or (banner required) the host's own single-paragraph trailer, recognised by its
// stable lead words. Owner words anywhere else make it an owner prompt. A host wording change falls back to
// "not a peer prompt" (old routing), never to dropping owner text. Mirrors the early-exit check in skill-router.sh.
function isPeerMessagePrompt(promptText = '') {
  const text = String(promptText ?? '').trim();
  const banner = /^Another Claude session sent a message:[ \t]*\r?\n/i;
  const bannered = banner.test(text);
  let rest = text.replace(banner, '').trim();
  const peerBlock = /^<(agent-message|teammate-message|cross-session-message)(?:\s[^>]*)?>[\s\S]*?<\/\1>\s*/;
  let blocks = 0;
  for (let m = peerBlock.exec(rest); m; m = peerBlock.exec(rest)) { rest = rest.slice(m[0].length); blocks += 1; }
  const trailer = /^(?:This came from another Claude session|That .other Claude session. is an agent working inside this same session)[^\r\n]{0,1500}$/i;
  return blocks > 0 && (rest === '' || (bannered && trailer.test(rest.trim())));
}

function classifyOwnerControl(promptText = '') {
  const raw = String(promptText ?? '').normalize('NFC').trim();
  // Text shape is never provenance here: an envelope-first/banner-first text already yields kind null because
  // OWNER_STOP_EN/VI are anchored on the first lead (proved 0 diffs vs the former isPeerMessagePrompt guard).
  if (!raw || OWNER_CONTROL_HOOK_TEXT.test(raw)) return { kind: null };
  const stripped = raw.replace(/^[\s*#_-]+/, '');
  if (/^[>"'`\u201c\u2018]/.test(stripped)) return { kind: null };
  const sentences = stripped.split(/[.!?\n]/);
  const [lead, ...rest] = sentences[0].split(/[:;]/);
  const first = lead.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!first || first.length > 80) return { kind: null };
  if (OWNER_CONTROL_TASK_WORD.test(rest.join(' ').toLowerCase())) return { kind: null };
  if (!OWNER_STOP_EN.test(first) && !OWNER_STOP_VI.test(first)) return { kind: null };
  const next = (sentences.slice(1).find((part) => part.trim()) || '').trim().toLowerCase();
  if (OWNER_CONTROL_TASK_LEAD.test(next)) return { kind: null };
  return { kind: 'stop' };
}

function classifyTaskSemantics(input = {}) {
  return analyzeTaskIntent(input).semantic;
}

// A sentence led by an inspection verb whose object is an interrogative clause ("review how the publish and
// deploy flow works", "explain why update failed") describes behaviour; none of its coordinated fragments is an
// order. Collapse it to its lead verb so "and"/"then" splitting cannot promote a fragment to an imperative.
// The collapse stops at "then" or at any coordinator (and/also/comma/roi) followed by an action verb, so an order
// coordinated after the question stays visible; an action word used as a compound-noun modifier ("deploy flow") is not.
const INSPECTION_SENTENCE = /(^|[;\n]|\.\s+)([\s*+•>\d.)-]*(?:(?:please|just|hay|vui long|now|also)\s+)*)(audit|inspect|review|analy[sz]e|explain|investigate|read|kiem tra|phan tich|dieu tra)\s+(?:(?:again|carefully|exactly)\s+)?(?:how|what|why|whether|when|where|which|ra sao|the sao|tai sao)\b[^;\n]*?(?=\.(?:\s|$)|[;\n]|$|\s*,?\s*(?:and\s+)?then\b|(?:(?:\s*,\s*(?:(?:and|then|also|but|roi|va|nhung)\s+)*|\s+(?:and|then|also|but|roi|va|nhung)\s+(?:(?:and|then|also)\s+)*)(?:(?:also|now|please|just|finally|afterwards|after that|next|later|eventually|lastly)\s+)*(?:deploy|redeploy|publish|push|fix|commit|release|ship|restart|apply|implement|edit|modify|update|tag|merge|rebase|refactor|rewrite|patch|delete|remove|run|add|build|create|revert|install|migrate|write|change|set|enable|disable|drop|reset|clean|git|npm|yarn|sua|sửa|phat hanh|xoa)\b(?!\s+(?:flow|flows|step|steps|process|processes|pipeline|pipelines|script|scripts|command|commands|logic|path|paths|stage|stages|workflow|workflows|phase|phases|routine|routines|mechanism|handler|handlers|procedure|procedures|policy|policies|lifecycle|sequence|job|jobs|task|tasks|mode|modes|gate|gates)\b)))/gi;
const collapseInspectionSentences = (text) => text.replace(INSPECTION_SENTENCE, (_m, head, lead, verb) => `${head}${lead}${verb}`);

function actionableClauses(promptText) {
  const text = neutralizeBannedLists(neutralizeNonOrders(collapseInspectionSentences(String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase())));
  const clauses = text.split(/\s*(?:[;\n,]|\.(?:\s+|$)|\band\b|\bthen\b|\bva\b|\broi\b(?=\s+(?:redeploy|deploy|restart|khoi dong lai|trien khai)\b))\s*/);
  const actionable = clauses.map((clause) => clause.split(/\bwithout\b/)[0]).filter((clause) => !/\b(?:do not|don't|never|khong)\b|^[\s*+•>\d.)-]*(?:(?:vui long|xin|hay|please)\s+)*dung\b/.test(clause)
    && !/^[\s*+•>\d.)-]*(?:(?:please|just|hay|vui long|now|also)\s+)*(?:audit|inspect|review|analyze|analyse|explain|read|kiem tra|phan tich)\b/.test(clause)
    // A fragment led by a subordinator continues the previous clause's predicate ("…, including source
    // fixes F-3" is prose about the past, never a new imperative).
    && !/^[\s*+•>\d.)-]*(?:including|such as|e\.g\.|i\.e\.|via|per)\b/.test(clause));
  return { text, clauses, actionable };
}

// Positive additive-order signal (add/create/bo sung ... <code or test artifact>) for callers that must not treat the
// classifier's CODE_IMPLEMENTATION default as an order (a bare "ok" is that default, not a change order).
function ordersAdditiveChange(promptText = '') {
  return actionableClauses(publicationScope(promptText).text).actionable.some((clause) => ADDITIVE_ORDER_LEAD.test(clause));
}

const STATE_OBJECT = /\b(?:shells?|jobs?|process(?:es)?|pids?|agents?|subagents?|wakeups?|tien trinh|tac vu nen|background (?:tasks?|work)|crons?)\b/;
const STATE_LEAD = /\b(?:check|inspect|list|stop|cancel|kill|terminate|revoke|reclaim|kiem tra|liet ke|xac dinh|huy|thu hoi|ket thuc)\b/;
const STATE_ACTION = /\b(?:stop|cancel|kill|terminate|revoke|reclaim|dung|huy|thu hoi|ket thuc)\b/;
function statePlain(promptText) {
  return String(promptText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u0111\u0110]/g, 'd').toLowerCase()
    .replace(/```[\s\S]*?```/g, ' ').replace(/^[ \t]*>.*$/gm, ' ');
}
function isStateOperationRequest(promptText = '') {
  const plain = statePlain(promptText);
  if (!/\b(?:running|still|live|background|wakeups?|pids?|hung|stuck|orphan\w*|leftover|reclaim|chay|nen|treo|con sot|\d+\s+(?:shells?|jobs?|agents?|subagents?|process(?:es)?)|(?:job|task|shell|agent)\s+(?:id\s+)?[a-z0-9]*\d[a-z0-9]{5,})\b/.test(plain)) return false;
  return plain.split(/[;!?\n]+|[.:](?=\s|$)/).some((clause) => {
    const lead = clause.match(STATE_LEAD);
    if (!lead) return false;
    // A clause whose verb is negated ("khong tu kill process", "do not stop the job") states a boundary, not an
    // order to inspect or stop state. Only a negator BEFORE the verb counts: "stop X; do not ..." stays an order.
    if (/\b(?:khong|do not|don't|never|not)\b/.test(clause.slice(0, lead.index))) return false;
    const after = clause.slice(lead.index + lead[0].length);
    const near = after.match(/^(?:\s+[\p{L}\p{N}_-]+){0,5}?\s+/u);
    const window = after.split(/\s+/).slice(0, 7).join(' ');
    return near !== null && STATE_OBJECT.test(window);
  });
}

function stateOperationShape(promptText = '') {
  const plain = statePlain(promptText);
  const unquoted = plain.replace(/`[^`\n]*`|"[^"\n]*"|\u201c[^\u201d\n]*\u201d/g, ' ');
  const targets = [...new Set((unquoted.match(/(?<![\w-])[a-z]*\d[a-z0-9]{7,}\b/g) || []).filter((id) => /[a-z]/.test(id)))].slice(0, 8);
  let conditional = false;
  let gated = false;
  const action = plain.split(/[;!?\n]+|[.:](?=\s|$)|,\s*/).some((raw) => {
    const clause = raw.replace(/^[\s*\-\d.)]+/, '').trim();
    if (!clause) return false;
    const conditionLead = /^(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/.test(clause);
    if (!conditionLead && /\b(?:khong|do not|don't|never|not)\b/.test(clause)) return false;
    if (/\b(?:cho phep|allow(?:ed|s)?|permit(?:ted)?|authori[sz]ed?|you may|may stop|duoc phep)\b/.test(clause)) { gated = false; return false; }
    const head = clause.split(/\s+/).slice(0, 3).join(' ');
    if (/\b(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/.test(clause)) {
      const leadsWithCondition = /^(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/.test(clause);
      const preCondition = leadsWithCondition ? '' : clause.split(/\b(?:if|when|unless|neu|khi|truoc khi|sau khi)\b/)[0].trim();
      if (preCondition && /\b(?:and|va|then|roi)\s+(?:stop|cancel|kill|terminate|revoke|reclaim|dung|huy|thu hoi|ket thuc)\b/.test(preCondition)) { conditional = true; return false; }
      const consequent = leadsWithCondition ? (/\s(?:then|thi)\s/.test(clause) ? clause.split(/\s(?:then|thi)\s/).pop() : '') : clause;
      if (STATE_ACTION.test(consequent.split(/\s+/).slice(0, 3).join(' '))) { conditional = true; return false; }
      gated = leadsWithCondition && !STATE_ACTION.test(consequent);
      return false;
    }
    const wasGated = gated;
    gated = false;
    const stops = (wasGated ? STATE_ACTION.test(clause) : STATE_ACTION.test(head)) && (wasGated || STATE_OBJECT.test(clause));
    if (stops && wasGated) { conditional = true; return false; }
    return stops;
  });
  return { action, conditional: conditional && !action, targets };
}

function classifySemanticText(input = {}) {
  const semantic = classifySemanticCore(input);
  if (semantic.taskKind !== 'READ_ONLY' || semantic.conditionalObligations || semantic.publication || !isStateOperationRequest(input.promptText)) return semantic;
  const { verificationOnly: _verification, statusReport: _status, ...rest } = semantic;
  const shape = stateOperationShape(input.promptText);
  return { ...rest, stateVerification: true, ...(shape.action ? { stateAction: true } : shape.conditional ? { stateConditionalStop: true } : {}), ...(shape.targets.length ? { stateTargets: shape.targets } : {}) };
}

// Clauses that order a plain change keep a git+deploy prompt a code task; history/receipt bookkeeping does not.
const PLAIN_CHANGE_VERB = /\b(?:add|change|remove|delete|bump|rename|update|fix(?:es)?|edit|modify|implement|refactor|create|write|replace|set|toggle|enable|disable|upgrade|install|them|bo sung|xoa|(?<!thay )doi(?!\s+chieu)|sua|tao|viet|chinh|cap nhat)\b/;
const HISTORY_OBJECT = /\b(?:release(?:\s+history)?|lich su release|receipts?|worklog|ledger|status)\b/;
const AUTH_EXCLUSION = /\b(?:khong cap phep|not authori[sz]e\w*|does not authori[sz]e|khong duoc phep)\b[^.]*\./g;
const NON_DOC_TARGET = /\b(?:tests?|code|source|ma nguon|functions?|ham|endpoints?|api|routes?|scripts?|database|db|schema|tables?|dockerfile|makefile|config(?:uration)?|cau hinh|environment|package|dependenc(?:y|ies)|publish|deploy|restart|run|chay|yarn|npm|pnpm|git|commit|push|build|install|helpers?|modules?|class(?:es)?|components?|hooks?|lint|handlers?|parsers?|bugs?|crash\w*|prs?|pull request|prod|production|staging|cron|process(?:es)?|server|service|users?|customers?)\b|[\w-]+\.(?!md\b|txt\b)[a-z][a-z0-9]{0,4}\b|(?:^|\s)\.?[\w-]+\/[\w./-]+/;
// Action verbs that, inside a docs clause, order something besides the docs edit ("update docs/x.md to fix ...").
const ACTION_VERB = /\b(?:implement|fix(?:es)?|apply|refactor|modify|add|build|make|remove|delete|rename|replace|change|set|bump|rewrite|correct|resolve|patch|optimi[sz]e|upgrade|merge|tag|upload|send|migrate|enable|disable|cancel|kill|reboot|rollback|roll out|go live|flip|verify|ship|launch|do|execute|proceed|handle|finish|complete|continue|go ahead|take care|wire|clean|sua|them|xoa|doi|bo sung|cai|lam|thuc hien|xu ly|tiep tuc|hoan thanh)\b/;
function classifySemanticCore({ promptText = '', targetFile = '' } = {}) {
  const rawPrompt = String(promptText);
  promptText = publicationScope(promptText).text;
  const releaseText = String(promptText).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[đĐ]/g, 'd').toLowerCase();
  const preflight = releaseText.match(/\b(?:yarn\s+release:verify|npm\s+run\s+release:verify)\b/)?.[0];
  const releasePolicy = preflight && /\b(?:if|neu|only when|only if)\b[^\n.;]*(?:pass|go)\b[^\n.;]*(?:release|publish)\b/.test(releaseText)
    && /\b(?:fail|no-go)\b[^\n.;]*(?:do not publish|don't publish|no publish|khong publish|khong npm publish)\b/.test(releaseText)
    ? { kind: 'conditional-release', preflight } : null;
  const { text, clauses, actionable } = actionableClauses(promptText);
  if (ordersPublicationText(promptText)) {
    const implementation = hasExplicitOrder(clauses.filter((clause) => !/\b(?:release|publish)\b/.test(clause)));
    const remaining = clauses.filter((clause) => !ordersPublicationText(clause) && !/\b(?:release|publish)\b/.test(clause)).join('; ');
    const base = remaining.trim() ? classifySemanticCore({ promptText: remaining, targetFile }) : {};
    delete base.verificationOnly;
    delete base.statusReport;
    return { ...base, taskKind: implementation ? 'MIXED' : 'OPERATIONAL', publication: true, ...(releasePolicy ? { releasePolicy } : {}) };
  }
  if (!/[a-z0-9]/.test(text)) return { taskKind: 'READ_ONLY' };
  if (declaredReadOnly(promptText, releasePolicy)) return { taskKind: 'READ_ONLY', ...(isVerificationOnlyRequest(promptText) && !bansTestRuns(promptText) ? { verificationOnly: true } : {}) };
  const sourceOrder = actionable.some((clause) => /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause)
    && /\b(?:source|code|logic|scheduler|implementation|ma nguon)\b|\.[cm]?[jt]sx?\b/.test(clause));
  const codeChangeVerb = actionable.some((clause) => !/^(?:run\s+|execute\s+)?git\s+/.test(clause) && /\b(?:implement|fix(?:es)?|apply|refactor|modify|edit|write|update|sua|viet|chinh)\b/.test(clause));
  const scopedArtifact = String(promptText).match(/(?:^|\s)((?:docs\/|reports\/)[A-Za-z0-9_./-]+\.(?:md|txt))(?=\s|[.,;:]|$)/)?.[1];
  // The scoped text is lowercased; keep the prompt's own casing so the artifact resolves on case-sensitive disks.
  const reportArtifact = scopedArtifact && ([...rawPrompt.matchAll(/(?:docs|reports)\/[A-Za-z0-9_./-]+\.(?:md|txt)/gi)]
    .map((match) => match[0]).find((candidate) => candidate.toLowerCase() === scopedArtifact) || scopedArtifact);
  // DOCUMENTATION_OUTPUT only when EVERY actionable clause is doc-only (whitelist, fail safe): a clause naming a
  // docs/ or reports/ .md/.txt file may carry only doc wording beside it; a clause naming none may contain only
  // connector/doc-noun words. Any other word (a verb, a code/config/release/operation target) keeps the code or
  // operation contract.
  const DOC_PATH = /(?:^|\s)(?:docs|reports)\/[a-z0-9_./-]+\.(?:md|txt)\b/g;
  const DOC_WORD = /^(?:a|an|the|this|that|these|those|new|full|short|brief|detailed|current|updated|final|draft|clear|concise|for|of|in|into|on|to|at|from|with|about|as|by|please|just|also|only|now|then|it|its|our|my|same|section|sections|report|reports|analysis|document|documents|documentation|doc|docs|plan|plans|planning|guide|guides|notes|note|design|spec|readme|changelog|runbook|summary|overview|proposal|roadmap|checklist|describe|describing|explain|explaining|document|documenting|summari[sz]e|summari[sz]ing|cover|covering|list|listing|record|recording|outline|outlining|write|create|save|draft|update|edit|revise|refresh|amend|viet|tao|luu|soan|lap|cap|nhat|chinh|sua doi|tai|lieu|ke|hoach|bao|cao|phan|tich|huong|dan|ghi|chu|cho|ve|vao|trong|cua|va|mot|cac|nhung|ban|moi|day|du|chi|tiet|v?\d+(?:\.\d+)*|[^a-z0-9]+)$/;
  // An ordering noun (release/migration/deployment/rollout/upgrade) is prose only as the modifier of a doc noun
  // ("release notes", "migration guide"); bare, it is an order ("…and release", "write the migration").
  const DOC_NOUN = '(?:notes?|guides?|plans?|docs?|documents?|documentation|reports?|summary|overview|checklist|runbook|tai lieu|ke hoach|huong dan|ghi chu|bao cao)';
  const docWordList = (fragment) => fragment
    .replace(new RegExp(`\\b(?:release|migration|deployment|rollout|upgrade|trien khai|complete|comprehensive|thorough|step-by-step)\\s+(?=${DOC_NOUN}\\b)`, 'g'), ' ')
    .replace(/\b(tai lieu|ke hoach|huong dan|bao cao)\s+(?:trien khai|nang cap|phat hanh|di chuyen)\b/g, '$1')
    .split(/\s+/).filter(Boolean).every((word) => DOC_WORD.test(word.replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')) || !/[a-z0-9]/.test(word));
  const docWordsOnly = (fragment) => docWordList(fragment)
    // A doc verb must name a doc noun: a bare "write"/"update" (its object neutralized, e.g. "write the fix") orders
    // something unnamed and keeps the code contract.
    && (!/\b(?:write|create|save|draft|update|edit|revise|refresh|amend|viet|tao|luu|soan|lap|cap nhat|chinh)\b/.test(fragment)
      || /\b(?:reports?|analysis|documents?|documentation|docs?|plans?|planning|guides?|notes?|design|spec|readme|changelog|runbook|summary|overview|proposal|roadmap|checklist|tai lieu|ke hoach|bao cao|phan tich|huong dan|ghi chu)\b/.test(fragment));
  // Free subject-matter prose is allowed only after a describe/explain lead ("to describe how to handle errors"),
  // and only up to the next coordinator: whatever follows plus/once/as well as/parentheses/colon/dash must itself
  // be doc words, so "describe X plus revert main" keeps the code contract.
  const DESCRIBE_LEAD = /\b(?:describe|describing|explain|explaining|document|documenting|cover|covering|list|listing|summari[sz]e|summari[sz]ing|outline|outlining|record|recording|mo ta|giai thich)\b/;
  const PROSE_BREAK = /\b(?:plus|as well as|along with|together with|once|after|before|also|first|afterwards|sau khi|truoc khi|dong thoi)\b|[()[\]{}&+:]|\s-\s/;
  const INSPECTION_LEAD = /^[\s*+•>\d.)-]*(?:(?:please|just|hay|vui long|now|also|first)\s+)*(?:investigate|inspect|review|audit|analy[sz]e|check|debug|trace|look into|read|study|kiem tra|phan tich|dieu tra|tim hieu|xem)\b/;
  const docOnly = actionable.length > 0 && actionable.every((clause) => {
    const rest = clause.replace(DOC_PATH, ' ');
    // A docs clause is whitelist-only (the path is its doc noun): every word before a describe/explain lead must be
    // a doc word; after the lead, subject-matter prose is free up to the next coordinator, and each coordinated tail
    // must again be doc words only ("update docs/x.md plus revert main", "…: revert main" keep the code contract).
    if (rest !== clause) {
      const lead = DESCRIBE_LEAD.exec(rest);
      if (!lead) return docWordList(rest);
      const [prose, ...tails] = rest.slice(lead.index).split(PROSE_BREAK);
      return docWordList(rest.slice(0, lead.index)) && !NON_DOC_TARGET.test(prose) && tails.every((tail) => docWordList(tail));
    }
    // A read-only inspection clause ("investigate logs", "review the crash") feeds the report; it orders nothing.
    // Every coordinated segment must itself be inspection-only or doc words only, so "investigate logs and write
    // the fix" / "xem log roi cap nhat code" keep the code contract (write/update verbs are not in ACTION_VERB).
    if (INSPECTION_LEAD.test(rest)) {
      return rest.split(/\b(?:and|then|roi|va|sau do)\b|[,;:]/).every((segment) => (INSPECTION_LEAD.test(segment)
        ? !ACTION_VERB.test(segment) && !/\b(?:write|create|update|edit|modify|cap nhat|viet|tao)\b/.test(segment)
        : docWordsOnly(segment)));
    }
    return docWordsOnly(rest);
  });
  const documentation = docOnly && !sourceOrder && reportArtifact
    && (actionable.some((clause) => clause.replace(DOC_PATH, ' ') !== clause && /\b(?:update|edit|modify|cap nhat|chinh)\b/.test(clause))
      || (actionable.some((clause) => /\b(?:write|create|save|viet|tao|luu|soan|lap)\b/.test(clause))
        && /\b(?:report|bao cao|analysis|phan tich|document(?:ation)?|tai lieu|ke hoach|plans?|guide|huong dan|notes|ghi chu|design|spec|readme|changelog|runbook)\b/.test(text.replace(/\S*\/\S*\.(?:md|txt)\b/g, ' '))));
  const hasOperationId = /\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/.test(text);
  const cronOperation = actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy|ensure|dam bao)\b/.test(clause)
    && /\bcron\b|scheduled\s+(?:cron\s+)?(?:task|job)|tac vu\s+(?:cron|dinh ky)/.test(clause))
    && (!codeChangeVerb || hasOperationId);
  // Pure per clause and asked once by runtimeClause and once by gitClause for every clause; compute each clause once.
  const operationNotOrderedMemo = new Map();
  const operationNotOrdered = (clause) => {
    if (!operationNotOrderedMemo.has(clause)) operationNotOrderedMemo.set(clause, operationNotOrderedUncached(clause));
    return operationNotOrderedMemo.get(clause);
  };
  const operationNotOrderedUncached = (clause) => {
    const OP = '(?:restart|redeploy|deploy(?:ment)?|trien khai|khoi dong lai|git\\s+push|push\\s+(?:to\\s+)?origin|commit|push)';
    const BAN = '(?:bi\\s+(?:cam|chan)|forbidden|prohibited|banned|not\\s+allowed|not\\s+permitted|disallowed)';
    if (/\b(?:was|were|previously|before|formerly|no\s+longer|even\s+though|although|though|now\s+allows?|now\s+permits?|owner\s+allows?|khong\s+bi|da\s+duoc\s+phep|except)\b/.test(clause)) return false;
    if (/^[\s*+•>\d.)-]*(?:production|prod|staging)\s+(?:restart|redeploy|deploy(?:ment)?)\s*$/.test(clause)) return true;
    const gap = `(?:(?!\\b(?:which|that|who|where|when|if|and|but|then)\\b|${OP})[^.;,()\\-:]){0,40}?`;
    const banAfter = new RegExp(`^${gap}\\b(?:(?:is|are|remains?|van|con)\\s+)?${BAN}\\b(?!\\s+(?:to|from)\\b)`);
    const joined = new RegExp(`^\\s*(?:/|,|and|or|va|hoac)\\s*${OP}\\b`);
    const bannedAfter = (rest) => {
      if (banAfter.test(rest)) return true;
      const j = joined.exec(rest);
      return j ? bannedAfter(rest.slice(j[0].length)) : false;
    };
    const banBefore = /\b(?:forbidden|prohibited|banned)\s+(?:(?:production|prod)\s+)?$/;
    let total = 0;
    let banned = 0;
    for (const match of clause.matchAll(new RegExp(`\\b${OP}\\b`, 'g'))) {
      total += 1;
      if (bannedAfter(clause.slice(match.index + match[0].length)) || banBefore.test(clause.slice(0, match.index))) banned += 1;
    }
    return total > 0 && banned === total;
  };
  // A status/report wrap-up ("check X and Y results; then docs, commit, report") lists a bare `commit` as
  // bookkeeping next to the report it closes; it is not an ordered history operation with a remote proof.
  const statusWrapUp = /^[\s*+•>\d.)-]*(?:(?:please|hay|vui long)\s+)*(?:check|status|report|show|summari[sz]e|kiem tra|bao cao)\b/.test(actionable[0] || '')
    && actionable.some((clause) => /^[\s*+•>\d.)-]*(?:report|bao cao)\s*$/.test(clause));
  // File-path tokens name artifacts, not orders: "docs/plans/deploy.md" is not a deploy order.
  const unpathed = (clause) => clause.replace(/[a-z0-9_.-]*\/[a-z0-9_./-]*|[a-z0-9_-]+\.(?:md|txt)\b/g, ' ');
  const runtimeClause = (clause) => !operationNotOrdered(clause) && /(?<!\b(?:process|crash|hard|soft|graceful|after|upon|during|across|following)\s)\b(?:restart|redeploy|deploy|khoi dong lai|trien khai\s+(?:len\s+)?(?:service|server|production|prod|staging|dich vu|may chu|moi truong))\b/.test(unpathed(clause))
    && !/\.[cm]?[jt]sx?\b/.test(clause) && !/\bgit\b/.test(clause);
  const runtimeOperation = actionable.some(runtimeClause);
  // Only a PURE status wrap-up drops its bare commit; one that also orders a deploy keeps the git goal.
  const bookkeepingCommit = (clause) => statusWrapUp && !runtimeOperation && /^[\s*+•>\d.)-]*commit\s*$/.test(clause);
  const gitClause = (clause) => !operationNotOrdered(clause) && !bookkeepingCommit(clause)
    && (GIT_ORDER_LEAD.test(clause) || /\bgit\s+(?:push|clean|commit|reset|rebase|merge|tag|stash|checkout|restore|cherry-pick)\b|\bpush\s+(?:to\s+)?origin\b/.test(clause));
  const gitOperation = actionable.some(gitClause);
  // Commit/push AND a deploy with no source-change order are TWO independent native obligations: each keeps
  // its own proof (git remote parity; deploy receipt + live check). Neither is folded into the other, and
  // owner authorization wording never drops one of them.
  const nativeDomain = cronOperation ? 'scheduled-job' : gitOperation !== runtimeOperation ? (gitOperation ? 'git-integrity' : 'service-runtime')
    : gitOperation && runtimeOperation && !sourceOrder && !codeChangeVerb && actionable.every((clause) => !PLAIN_CHANGE_VERB.test(clause) || /^[\s*+•>\d.)-]*(?:chay|run|verify|kiem tra|check)\b/.test(clause) || (clause.length > 3 && (releaseText.match(AUTH_EXCLUSION) || []).some((span) => span.includes(clause))) || HISTORY_OBJECT.test(clause)) ? 'multi' : null;
  const operation = Boolean(nativeDomain);
  if (!releasePolicy && !operation && isVerificationOnlyRequest(promptText)) return { taskKind: 'READ_ONLY', ...(bansTestRuns(promptText) ? {} : { verificationOnly: true }) };
  const CONFIG_CHANGE_REPORT_CLAUSE = /\b(?:da|has|have|had|already)\s+(?:doi|thay doi|changed?|updated?)\b|\b(?:nao|gi|which|what|report|bao cao)\b[^.;]*?\b(?:doi|thay doi|changed?|updated?)\b/;
  const CONFIG_MUTATION_VERB = /\b(?:set|change|toggle|enable|disable|switch|turn|configure|modify|update|edit|doi(?!\s+chieu\b)|bat(?!\s+dau\b)|tat(?!\s+ca\b)|chinh)\b/;
  const CONFIG_NOUN = /\b(?:configuration|config|toggle|cau hinh)\b/;
  const CONFIG_REPORT_FRAME = /^\s*(?:report|show|tell|list|describe|explain|summari[sz]e|bao cao|cho biet|liet ke|mo ta)\b/;
  const CONFIG_QUESTION_FRAME_PREFIX = /\b(?:what|which|how|report|bao cao|nao|gi)\b/;
  const config = !sourceOrder && actionable.some((clause) => {
    if (!CONFIG_NOUN.test(clause) || !CONFIG_MUTATION_VERB.test(clause)) return false;
    if (CONFIG_REPORT_FRAME.test(clause)) return false;
    const verb = CONFIG_MUTATION_VERB.exec(clause);
    if (CONFIG_QUESTION_FRAME_PREFIX.test(clause.slice(0, verb.index))) return false;
    const noun = CONFIG_NOUN.exec(clause);
    return !CONFIG_CHANGE_REPORT_CLAUSE.test(clause) || Boolean(noun && noun.index > verb.index);
  });
  const repository = Boolean(targetFile) || /[\w.-]+\.(?:json|ya?ml|toml|ini)\b/.test(text);
  const mutationWord = /\b(?:implement|fix|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/.test(text);
  const ACTIONABLE_MUTATION_ORDER = /(?<!\b(?:what|which|how|nao|gi)\s)(?<!thay )\b(?:implement|fix(?:es)?|refactor|modify|edit|write|update|add|create|build|make|install|deploy|remove|delete|rename|replace|change|sua|viet|chinh|them|tao|xoa|doi|cai|cap nhat)\b/;
  const configReportQuestion = !actionable.some((clause) => ACTIONABLE_MUTATION_ORDER.test(clause))
    && actionable.some((clause) => /\b(?:configuration|config|toggle|cau hinh|tham so)\b/.test(clause)
      && CONFIG_CHANGE_REPORT_CLAUSE.test(clause));
  const statusReport = (configReportQuestion || (!mutationWord
      && /\b(?:check|status|report|show|summari[sz]e|result|results|kiem tra|bao cao|trang thai|ket qua|da len chua)\b/.test(text)))
    && !operation && !config;
  const readOnly = (/\b(?:audit|inspect|review|analyze|analyse|explain|read|investigate|debug|forensic|root cause|kiem tra|phan tich|dieu tra|doc log|tim hieu)\b/.test(text.replace(/\bread[\s-]*only\b/g, ' ')) || statusReport)
    // An additive imperative (add/create/build/them/bo sung/tao) leading its own clause is an implementation order even
    // when a sibling clause only reviews or checks, provided its object is a code/test/check artifact (a report such as
    // "create a timeline" stays read-only); descriptive mentions never lead a clause.
    && !sourceOrder && !codeChangeVerb && !operation && !config && !ordersChangeAcrossClauses(actionable)
    && !actionable.some((clause) => ADDITIVE_ORDER_LEAD.test(clause));
  const taskKind = operation ? (sourceOrder || codeChangeVerb ? 'MIXED' : 'OPERATIONAL')
    : config ? 'CONFIGURATION' : documentation ? 'DOCUMENTATION_OUTPUT' : readOnly ? 'READ_ONLY' : 'CODE_IMPLEMENTATION';
  const id = text.match(/\b[a-f0-9]{8}(?:[a-f0-9-]{0,28})\b/)?.[0] || null;
  // Multi-operation: the goal ordered first is the primary `operationGoal`; `operationGoals` carries all of them.
  const operationGoals = nativeDomain === 'multi'
    ? (actionable.findIndex(gitClause) <= actionable.findIndex(runtimeClause) ? ['git-integrity', 'service-runtime'] : ['service-runtime', 'git-integrity'])
      .map((domain) => nativeOperationGoal(domain, actionable, text, promptText)) : null;
  return { taskKind, ...(releasePolicy ? { releasePolicy } : {}), ...(documentation ? { reportArtifact } : {}), ...(taskKind === 'READ_ONLY' && statusReport ? { statusReport: true } : {}), ...(config ? { configurationScope: repository ? 'repository' : 'external' } : {}),
    ...(operationGoals ? { operationGoal: operationGoals[0], operationGoals } : {}),
    ...(operation && !operationGoals && nativeDomain !== 'scheduled-job' ? { operationGoal: nativeOperationGoal(nativeDomain, actionable, text, promptText) } : {}),
    ...(operation && nativeDomain === 'scheduled-job' ? { operationGoal: { domain: 'scheduled-job', target: id, desiredState: /\b(?:delete|remove|cancel|xoa|huy|absent|removed|deleted|no longer|khong con)\b/.test(actionable.join(' ')) ? 'absent' : 'present',
      completionSemantics: /\b(?:ensure|dam bao)\b/.test(text)
        || actionable.some((clause) => /\b(?:delete|remove|cancel|xoa|huy)\b/.test(clause)
          && /\b(?:if\s+(?:it\s+)?(?:still\s+)?exists|if\s+present|neu\s+(?:van\s+|con\s+)?ton tai)\b/.test(clause))
        ? 'ensure-state' : 'execute-and-verify' } } : {}) };
}

function applyTaskSemantics(contract, semantic) {
  const evidence = contract?.completionEvidence || [];
  if (semantic.taskKind === 'READ_ONLY' && semantic.conditionalObligations?.length) {
    return { ...(contract || {}), ...semantic, statusReport: false, completionEvidence: ['verification-evidence'] };
  }
  if (semantic.publication) return { ...(contract || {}), ...semantic, completionEvidence: semantic.taskKind === 'MIXED'
    ? [...new Set([...evidence.filter((item) => item !== 'impact-evidence'), 'write-evidence', ...(semantic.operationGoal ? ['operation-verification'] : ['verification-evidence']), 'release-publication'])] : ['release-publication'] };
  const operationOnly = semantic.taskKind === 'OPERATIONAL'
    || (semantic.taskKind === 'CONFIGURATION' && semantic.configurationScope === 'external');
  return { ...(contract || {}), ...semantic,
    completionEvidence: semantic.taskKind === 'DOCUMENTATION_OUTPUT' ? ['report-artifact'] : operationOnly ? ['operation-verification']
      : semantic.taskKind === 'MIXED' ? [...new Set([...evidence, 'write-evidence', 'operation-verification'])]
        : semantic.taskKind === 'READ_ONLY' && semantic.stateVerification ? ['state-verification']
        : semantic.taskKind === 'READ_ONLY' && semantic.statusReport ? []
        : semantic.taskKind === 'READ_ONLY' ? (semantic.verificationOnly ? ['verification-evidence'] : ['impact-evidence'])
        // A routed contract owns the debt; an unrouted (informational/null) turn carries none, because
        // CODE_IMPLEMENTATION is the classifier's default kind, not proof that a change was ordered.
        : semantic.taskKind === 'CODE_IMPLEMENTATION' && contract ? [...new Set([...evidence, 'write-evidence', 'verification-evidence'])] : evidence };
}
// END GENERATED SEMANTIC ENGINE
// BEGIN GENERATED EXECUTION CONTRACTS sha256=61fa19ad55d82946fdd90b84b553e86363de194e401e1831b4159da55745bddd
// execution-contracts.mjs — the single hand-written source of the execution-contract table.
// Standalone runtime module (node built-ins only): ships into user projects.
// src/core/executionContracts.js and route-resolver.mjs re-export / import from here.

const EXECUTION_MODE_ORDER = [
  'tiny-fix',
  'local-fix',
  'local-build',
  'find-cause',
  'shared-edit',
  'map-impact',
  'review-release',
];

const EXECUTION_CONTRACTS = {
  'tiny-fix': {
    maxReadPasses: 0,
    maxContextPulls: 0,
    verificationPolicy: 'minimal-or-targeted',
    completionRule: 'never-claim-done-without-write',
    delegationPolicy: 'disallow',
    completionEvidence: ['write-evidence'],
  },
  'local-fix': {
    maxReadPasses: 1,
    maxContextPulls: 1,
    verificationPolicy: 'targeted-if-covered',
    completionRule: 'require-write',
    delegationPolicy: 'disallow',
    completionEvidence: ['write-evidence'],
  },
  'local-build': {
    maxReadPasses: 2,
    maxContextPulls: 1,
    verificationPolicy: 'targeted-if-covered',
    completionRule: 'require-write-and-verification',
    delegationPolicy: 'disallow-by-default',
    completionEvidence: ['write-evidence', 'verification-evidence'],
  },
  'find-cause': {
    maxReadPassesBeforeReassess: 3,
    verificationPolicy: 'root-cause-then-targeted',
    completionRule: 'never-claim-fixed-without-write-and-verification',
    delegationPolicy: 'allow-specialized-debug-lane',
    completionEvidence: ['write-evidence', 'verification-evidence'],
  },
  'shared-edit': {
    maxReadPasses: 2,
    maxContextPulls: 2,
    verificationPolicy: 'targeted-then-widen-on-risk',
    completionRule: 'require-write-and-verification',
    delegationPolicy: 'allow-qualified-sidecar',
    completionEvidence: ['write-evidence', 'verification-evidence'],
    mirrorConsistencyRequired: true,
  },
  'map-impact': {
    maxReadPasses: 3,
    maxContextPulls: 3,
    verificationPolicy: 'impact-first-then-targeted-then-widen-on-risk',
    completionRule: 'require-impact-evidence-before-edit-claim',
    delegationPolicy: 'allow-impact-sidecar',
    completionEvidence: ['impact-evidence', 'write-evidence', 'verification-evidence'],
    mirrorConsistencyRequired: true,
  },
  'review-release': {
    verificationPolicy: 'evidence-first',
    completionRule: 'report-findings-not-implementation',
    delegationPolicy: 'allow-review-sidecar',
    completionEvidence: ['verification-evidence'],
  },
};

const MODEL_TIER_BY_CONTRACT = {
  'tiny-fix': 'lite',
  'local-fix': 'code',
  'local-build': 'code',
  'find-cause': 'code',
  'shared-edit': 'code',
  'map-impact': 'code',
  'review-release': 'smart',
};

const ROUTE_EFFORTS = new Set(['low', 'medium', 'high']);

const MODEL_TIER_EFFORT = {
  lite: 'low',
  code: 'medium',
  smart: 'medium',
};

/**
 * Resolves {tier, effort, advisoryOnly} for a route. A 'high-risk' floor lifts a Tier 1 chore to the
 * Tier 2 executor (lite→code) and goes no further: smart is the orchestrator / acceptance tier and is
 * reached only through its own contract (review-release) or failure evidence, never through risk, so
 * risk cannot turn the orchestrator into the implementation worker. Risk raises verification rigor
 * (the route's riskFloor / rigor), not the tier ceiling or the effort. Effort is 'high' only with
 * `complexityEvidence`. Unknown mode → {tier:null, effort:null, advisoryOnly:true}. Missing/unknown
 * riskFloor → 'none'. Missing hostCapabilities → advisoryOnly:true (the route text is all the host
 * gets when it cannot bind model and effort).
 */
function resolveModelTier({
  executionMode = null,
  riskFloor = null,
  hostCapabilities = null,
  complexityEvidence = false,
} = {}) {
  const baseTier = MODEL_TIER_BY_CONTRACT[executionMode] ?? null;
  if (!baseTier) {
    return { tier: null, effort: null, advisoryOnly: true };
  }
  const highRisk = riskFloor?.floor === 'high-risk';
  const tier = highRisk && baseTier === 'lite' ? 'code' : baseTier;
  return {
    tier,
    effort: complexityEvidence === true ? 'high' : MODEL_TIER_EFFORT[tier],
    advisoryOnly: !(hostCapabilities?.canBindModel === true && hostCapabilities?.canBindEffort === true),
  };
}

const CONTRACT_RISK_PROFILES = {
  'tiny-fix': { riskLevel: 'minimal', contextPolicy: 'confirm-target-only' },
  'local-fix': { riskLevel: 'local', contextPolicy: 'bounded-local' },
  'local-build': { riskLevel: 'local', contextPolicy: 'bounded-with-related-files' },
  'find-cause': { riskLevel: 'investigation', contextPolicy: 'trace-then-bounded-context' },
  'shared-edit': { riskLevel: 'shared', contextPolicy: 'bounded-with-related-tests' },
  'map-impact': { riskLevel: 'wide', contextPolicy: 'impact-map-first' },
  'review-release': { riskLevel: 'release', contextPolicy: 'evidence-review-only' },
};

const CONFIG_EXCLUDED_KEYS = new Set(['modelTier', 'completionEvidence', 'mirrorConsistencyRequired']);

/** The user-facing config subset of a contract: runtime-only bookkeeping keys stripped. */
function stripContractForConfig(contract = {}) {
  return Object.fromEntries(
    Object.entries(contract).filter(([key]) => !CONFIG_EXCLUDED_KEYS.has(key))
  );
}

function buildExecutionContract(executionMode = null) {
  if (!executionMode) {
    return null;
  }
  const contract = EXECUTION_CONTRACTS[executionMode];
  if (!contract) {
    return null;
  }
  return { ...contract, modelTier: MODEL_TIER_BY_CONTRACT[executionMode] };
}

/** Config-default shape: contracts without modelTier/completionEvidence/mirror keys. */
function buildConfigContracts() {
  return Object.fromEntries(
    Object.entries(EXECUTION_CONTRACTS).map(([mode, contract]) => [mode, stripContractForConfig(contract)])
  );
}

// v4 M1: version of the canonical ExecutionPlan (the execution contract after task semantics).
const EXECUTION_PLAN_VERSION = 1;

// Required evidence is DERIVED from the plan + route summary, never stored separately.
// Logic moved verbatim from execution-ledger.mjs requiredEvidence().
function planRequiredEvidence(plan, routeSummary = {}) {
  routeSummary = routeSummary || {};
  const contractEvidence = plan?.completionEvidence;
  const required = Array.isArray(contractEvidence) && contractEvidence.length > 0
    ? [...contractEvidence]
    : [...(routeSummary.completionState?.missingEvidence || [])];
  const contract = plan;
  const operationOnly = contract?.taskKind === 'OPERATIONAL'
    || (contract?.taskKind === 'CONFIGURATION' && contract.configurationScope === 'external');
  // High riskEscalation re-verifies before completion; stage 'shadow' is advisory-only; a
  // missing/malformed stage fails closed (enforcing).
  if (routeSummary.riskEscalation?.level === 'high' && routeSummary.riskEscalation?.stage !== 'shadow') {
    required.push(operationOnly ? 'operation-verification' : 'verification-evidence');
  }
  // Verification-map recipe evidenceRequired[] joins verbatim; a `|` token is an anyOf list.
  const recipeRequired = routeSummary.verificationRecipe?.evidenceRequired;
  if (Array.isArray(recipeRequired)) {
    for (const item of recipeRequired) {
      if (typeof item === 'string' && item.trim()) required.push(item.trim());
    }
  }
  return [...new Set(required)];
}
// END GENERATED EXECUTION CONTRACTS
  const STOPWORDS = new Set([
    'the', 'a', 'an', 'and', 'or', 'to', 'for', 'of', 'with', 'in', 'on', 'is', 'are',
    'this', 'that', 'it', 'as', 'by', 'be', 'use', 'using', 'implement', 'fix', 'task',
    'cần', 'và', 'là', 'cho', 'một', 'những', 'dùng',
  ]);

  const fsp = fs.promises;

  async function pathExists(filePath) {
    try { await fsp.access(filePath); return true; } catch { return false; }
  }

  async function readJson(filePath, fallback = null) {
    try {
      return JSON.parse(await fsp.readFile(filePath, 'utf8'));
    } catch {
      return fallback;
    }
  }

  async function ensureDir(filePath) {
    await fsp.mkdir(path.dirname(filePath), { recursive: true });
  }

  async function writeJsonFileAtomic(filePath, text) {
    await ensureDir(filePath);
    const tempPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
    try {
      await fsp.writeFile(tempPath, text);
      await fsp.rename(tempPath, filePath);
    } catch (error) {
      try {
        await fsp.rm(tempPath, { force: true });
      } catch {}
      throw error;
    }
  }

  function defaultRuntimeConfig() {
    return {
      memory: {
        enabled: true,
        progressiveRetrieval: true,
      },
    };
  }

  function deepMerge(base, override) {
    if (!override || typeof override !== 'object' || Array.isArray(override)) {
      return override === undefined ? base : override;
    }

    const merged = { ...base };
    for (const [key, value] of Object.entries(override)) {
      if (
        value
        && typeof value === 'object'
        && !Array.isArray(value)
        && merged[key]
        && typeof merged[key] === 'object'
        && !Array.isArray(merged[key])
      ) {
        merged[key] = deepMerge(merged[key], value);
        continue;
      }

      merged[key] = value;
    }

    return merged;
  }

  function buildRuntimePaths(projectRoot) {
    const runtimeRoot = path.join(projectRoot, '.ukit');
    const storageRoot = path.join(runtimeRoot, 'storage');
    const memoryRoot = path.join(storageRoot, 'memory');

    return {
      configPath: path.join(storageRoot, 'config.json'),
      memoryRoot,
      userMemoryPath: path.join(memoryRoot, 'user.json'),
      projectsDir: path.join(memoryRoot, 'projects'),
      sessionsDir: path.join(memoryRoot, 'sessions'),
    };
  }

  async function loadRuntimeConfig(projectRoot) {
    const runtimePaths = buildRuntimePaths(projectRoot);
    const raw = await readJson(runtimePaths.configPath, {});
    return deepMerge(defaultRuntimeConfig(), raw && typeof raw === 'object' ? raw : {});
  }

  async function readIndexGeneratedAtMs(projectRoot) {
    const artifact = await readJson(path.join(projectRoot, '.cache', 'index', 'files.json'), null);
    const generatedAtRaw = String(artifact?.generatedAt || '').trim();
    if (!generatedAtRaw) {
      return null;
    }

    const generatedAtMs = Date.parse(generatedAtRaw);
    return Number.isNaN(generatedAtMs) ? null : generatedAtMs;
  }

  async function loadRouteCatalog(projectRoot) {
    const routeCatalogPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'route-catalog.mjs');
    if (!(await pathExists(routeCatalogPath))) {
      return [];
    }

    try {
      const mod = await import(pathToFileURL(routeCatalogPath).href);
      return Array.isArray(mod.ROUTE_CATALOG) ? mod.ROUTE_CATALOG : [];
    } catch {
      return [];
    }
  }

  async function loadLanguageTools(projectRoot) {
    const candidatePaths = [
      path.join(projectRoot, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      process.env.HOOK_DIR
        ? path.resolve(process.env.HOOK_DIR, '..', 'ukit', 'index', 'lib', 'index-core.mjs')
        : null,
    ].filter(Boolean);

    for (const indexCorePath of candidatePaths) {
      if (!(await pathExists(indexCorePath))) {
        continue;
      }

      try {
        const mod = await import(pathToFileURL(indexCorePath).href);
        if (typeof mod.buildRouteSignalText === 'function') {
          return {
            buildRouteSignalText: mod.buildRouteSignalText,
          };
        }
      } catch {}
    }

    return {
      buildRouteSignalText: (...values) => values
        .map((value) => String(value || '').trim())
        .filter(Boolean)
        .join('\n')
        .toLowerCase(),
    };
  }

  let routeResolverModule = null;
  let routeResolverLoadAttempted = false;
  async function loadRouteResolver() {
    if (!routeResolverLoadAttempted) {
      routeResolverLoadAttempted = true;
      try {
        const routeResolverPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'route-resolver.mjs');
        if (await pathExists(routeResolverPath)) {
          routeResolverModule = await import(pathToFileURL(routeResolverPath).href);
        }
      } catch {
        routeResolverModule = null;
      }
    }
    return routeResolverModule;
  }

  // v4 M3 S3: shared accept application (decision-accept-route.mjs). A synchronous gateway call
  // does not fit the hook budget, so this only applies the most recent cached accepted decision
  // (prompt hash + contractVersion) written by the detached --decision-shadow pass. Default
  // config (accept disabled / stage off|shadow) returns before loading anything: route unchanged.
  async function applyRouteAccept(routeSummary, routingContext) {
    try {
      const accept = runtimeConfig?.decisionPlane?.accept;
      if (accept?.enabled !== true) return;
      const modulePath = path.join(projectRoot, '.claude', 'ukit', 'index', 'decision-accept-route.mjs');
      if (!(await pathExists(modulePath))) return;
      const mod = await import(pathToFileURL(modulePath).href);
      mod.applyRouteDecisionAccept({
        rootDir: projectRoot,
        config: runtimeConfig,
        routeSummary,
        promptText: routingContext?.lastExplicitUserPromptText || routingContext?.promptText || '',
      });
    } catch {
      // advisory: deterministic route stands
    }
  }

  let playbookRegistryModule = null;
  let playbookRegistryLoadAttempted = false;
  async function loadPlaybookRegistry() {
    if (!playbookRegistryLoadAttempted) {
      playbookRegistryLoadAttempted = true;
      try {
        const registryPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'playbook-registry.mjs');
        if (await pathExists(registryPath)) {
          playbookRegistryModule = await import(pathToFileURL(registryPath).href);
        }
      } catch {
        playbookRegistryModule = null;
      }
    }
    return playbookRegistryModule;
  }

  let tierSelectionModule = null;
  let tierSelectionLoadAttempted = false;
  async function loadTierSelection() {
    if (!tierSelectionLoadAttempted) {
      tierSelectionLoadAttempted = true;
      try {
        const modulePath = path.join(projectRoot, '.claude', 'ukit', 'index', 'tier-selection.mjs');
        if (await pathExists(modulePath)) {
          tierSelectionModule = await import(pathToFileURL(modulePath).href);
        }
      } catch {
        tierSelectionModule = null;
      }
    }
    return tierSelectionModule;
  }

  let tierLaneModule = null;
  let tierLaneLoadAttempted = false;
  async function loadTierLane() {
    if (!tierLaneLoadAttempted) {
      tierLaneLoadAttempted = true;
      try {
        const modulePath = path.join(projectRoot, '.claude', 'ukit', 'index', 'tier-lane.mjs');
        if (await pathExists(modulePath)) {
          tierLaneModule = await import(pathToFileURL(modulePath).href);
        }
      } catch {
        tierLaneModule = null;
      }
    }
    return tierLaneModule;
  }
  // Per-skill "first steps" live on the catalog entry (route-catalog.mjs firstSteps); one line per active skill.
  async function writeSkillFirstSteps(activeList) {
    try {
      const ids = new Set((activeList || []).map((item) => item.id));
      const catalog = await loadRouteCatalog(projectRoot);
      for (const entry of catalog) {
        if (ids.has(entry.id) && typeof entry.firstSteps === 'string' && entry.firstSteps) {
          process.stdout.write(`[ukit-skill-router] ${entry.firstSteps}\n`);
        }
      }
    } catch {
      // advisory only
    }
  }
  // Playbook delivery (pstack port): the selected playbook body rides the
  // prompt turn verbatim — telemetry showed agents never Read a playbook file
  // from a "read playbooks/<id>.md" cue (relative path absent in projects).
  // Ambiguous routes list the candidates so the agent picks one instead of the
  // playbook silently vanishing. Prompt turns only; fail-open.
  async function writePlaybookLines(summary) {
    try {
      if (summary?.playbookId && summary.playbookFile) {
        const registry = await loadPlaybookRegistry();
        const body = typeof registry?.readPlaybookBody === 'function'
          ? await registry.readPlaybookBody(summary.playbookFile)
          : null;
        if (body) {
          process.stdout.write(`[ukit-skill-router] Playbook: ${summary.playbookId} — copy its numbered steps verbatim as your first todos; a step you skip stays with "skip: <reason>", a step that does not apply stays with "n/a: <reason>"; end with its Reply contract.\n<ukit-playbook id="${summary.playbookId}">\n${body}\n</ukit-playbook>\n`);
          return;
        }
      }
      const candidates = Array.isArray(summary?.playbookCandidates)
        ? summary.playbookCandidates.filter((id) => typeof id === 'string' && id && id !== 'handoff-cycle').slice(0, 4)
        : [];
      if (!summary?.playbookId && summary?.playbookReason === 'ambiguous-route' && candidates.length > 1) {
        const dir = path.join(os.homedir(), '.ukit', 'playbooks');
        process.stdout.write(`[ukit-skill-router] Playbook candidates: ${candidates.join(', ')} — pick the one matching the user's primary intent, Read ${dir}/<id>.md and follow its steps (or note "playbook: none — <reason>").\n`);
      }
    } catch {
      // delivery is advisory — never break routing
    }
  }
  function writeTierLaneLines(summary, taskId) {
    if (summary?.playbookId === 'bug-fix') {
      process.stdout.write('[ukit-skill-router] Bug-fix evidence (include in any worker prompt): before editing, run the failing repro once and keep its failing result; after the fix re-run that same command and keep the passing result; state the root cause with UKIT_EVIDENCE="class=root-cause;claim=<mechanism>" on a Bash call. A worker\'s own runs count for this task only through its host-linked session.\n');
    }
    const lane = summary?.tierLane;
    if (!lane?.instruction) {
      return;
    }
    process.stdout.write(`[ukit-skill-router] Tier lane: ${lane.instruction}\n`);
    if (lane.delegationRequired === true && taskId) {
      process.stdout.write(`[ukit-skill-router] Handback: start each worker prompt with "[ukit-task ${taskId}]" so its result binds to this task\n`);
      if (summary.playbookId === 'feature-implementation') {
        // UKit v4: delegation is guidance, never a source-edit refusal or a run-ending blocker.
        process.stdout.write('[ukit-skill-router] Delegation preferred: dispatch the Tier 2 worker for the coding; inline writes are not refused, but only a worker handback counts as delegated. Verify with a bare runner command (no pipe/tail/grep) and read its exit status.\n');
      }
    }
  }

  // BL-013: session-history extractor — same lazy pathToFileURL pattern as the
  // shared resolver. Async extraction (fsp tail read ≤16KiB) so a stalled mount
  // never parks the event loop under the armed deadline (BUG-C21-04 posture);
  // a missing module or any failure degrades to null and routing continues.
  let historyExtractorModule = null;
  let historyExtractorLoadAttempted = false;
  async function loadHistoryExtractor() {
    if (!historyExtractorLoadAttempted) {
      historyExtractorLoadAttempted = true;
      try {
        const extractorPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'session-history-extractor.mjs');
        if (await pathExists(extractorPath)) {
          historyExtractorModule = await import(pathToFileURL(extractorPath).href);
        }
      } catch {
        historyExtractorModule = null;
      }
    }
    return historyExtractorModule;
  }

  // One bounded extraction per route, reused by provisional/cached/final
  // emissions. routeFingerprint is only known post-route; markers whose only
  // key is the fingerprint of a rerun-identical route match via the previous
  // state's fingerprint when requestKey still matches.
  async function extractRouteHistorySignals({ requestKey: routeRequestKey = null, routeFingerprint = null } = {}) {
    try {
      const extractor = await loadHistoryExtractor();
      if (!extractor || typeof extractor.extractHistorySignalsAsync !== 'function') {
        return null;
      }
      return await extractor.extractHistorySignalsAsync({
        transcriptPath,
        routeFingerprint: routeFingerprint
          ?? (routeRequestKey && previous?.requestKey === routeRequestKey
            ? previous?.fingerprint ?? null
            : null),
        requestKey: routeRequestKey,
      });
    } catch {
      return null;
    }
  }

  // BL-017 (SPEC FR-005): hook-path decision-shadow emission. The decision
  // plane must see every route, not just helper-path ones — a detached
  // `route-task.mjs --decision-shadow` child replays the same batched shadow
  // the helper runs inline and appends decisions.tsv receipts. Fire-and-
  // forget (`detached` + `unref`, stdio ignored): route output is already
  // persisted by the caller, the child inherits the 3s adapter cap via
  // config, and every typed failure degrades to deterministic fallback rows.
  // Only ever spawned when the resolved plane stage is not 'off'; a spawn
  // error is advisory — the route stands.
  function fireRouteDecisionShadow({ decisionShadowFields = null, targetFile = null } = {}) {
    try {
      if (!decisionShadowFields || decisionShadowFields.stage === 'off') {
        return;
      }
      // Opt-in only: no child process at all unless routeShadow is enabled.
      if (runtimeConfig?.decisionPlane?.routeShadow?.enabled !== true
        && runtimeConfig?.decisionPlane?.accept?.enabled !== true) {
        return;
      }
      const routeTaskPath = process.env.HOOK_DIR
        ? path.resolve(process.env.HOOK_DIR, '..', 'ukit', 'index', 'route-task.mjs')
        : path.join(projectRoot, '.claude', 'ukit', 'index', 'route-task.mjs');
      const args = [
        routeTaskPath,
        '--decision-shadow',
        '--root', projectRoot,
      ];
      if (targetFile) {
        args.push('--target-file', String(targetFile));
      }
      const child = spawn(process.execPath, args, {
        detached: true,
        stdio: 'ignore',
        env: process.env,
      });
      child.unref();
    } catch {
      // Fire-and-forget: a spawn failure must never block or break routing.
    }
  }


  async function buildSharedRouteFields({
    historySignals = null,
    routingContext = {},
    activeSkills = [],
    contextRecommendation = null,
    verificationRecommendation = null,
  } = {}) {
    try {
      const resolver = await loadRouteResolver();
      if (!resolver || typeof resolver.deriveRouteFields !== 'function') {
        // BL-013: a missing resolver must not drop the extracted history
        // struct — return the bounded bundle alone so the merge below still
        // lands counters/enums on route state.
        return historySignals ? { historySignals } : null;
      }
      const fields = resolver.deriveRouteFields({
        promptText: routingContext.promptText || '',
        commandText: routingContext.commandText || '',
        targetFile: routingContext.targetFile || null,
        intentMode: routingContext.intentMode || null,
        taskType: routingContext.taskType || null,
        executionMode: routingContext.executionMode || null,
        riskSignals: Array.isArray(routingContext.riskSignals)
          ? routingContext.riskSignals
          : [],
        activeSkillIds: activeSkills
          .map((item) => (item && typeof item === 'object' ? item.id : item))
          .filter((id) => typeof id === 'string' && id),
        verificationRecommendation,
        contextPreview: contextRecommendation?.preview ?? contextRecommendation ?? null,
        executionScores: routingContext.executionScores ?? {},
        historySignals,
        lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText ?? null,
        config: runtimeConfig,
      });
      // TASK-007 (BL-009): playbook resolution merges into the same field
      // bundle the hook spreads into routeSummary — hook and helper emit the
      // identical playbookId/workGroup. Missing registry degrades to
      // playbookId: null (the state still carries the field for parity).
      const playbook = { playbookId: null, workGroup: null, playbookReason: null, playbookLoad: null, path: null, fastPathKind: null, playbookFile: null, playbookCandidates: null };
      try {
        const registry = await loadPlaybookRegistry();
        if (registry && typeof registry.resolvePlaybookRoute === 'function') {
          const resolution = await registry.resolvePlaybookRoute({
            promptText: routingContext.promptText || '',
            commandText: routingContext.commandText || '',
            targetFile: routingContext.targetFile || null,
            executionMode: routingContext.executionMode || null,
            intentMode: routingContext.intentMode || null,
            escalationTriggers: fields?.escalationTriggers ?? [],
            projectRoot,
            homeDir: os.homedir(),
          });
          playbook.playbookId = resolution.playbookId ?? null;
          playbook.workGroup = resolution.workGroup ?? null;
          playbook.playbookReason = resolution.reason ?? null;
          playbook.playbookLoad = resolution.playbookLoad ?? null;
          // BL-010: direct/handoff path + the ARCH fast-path enum —
          // `fastPathKind`, never `fastPath`: the spread above must leave the
          // resolver's FR-004 fastPath eligibility object intact (M03).
          playbook.path = resolution.path ?? null;
          playbook.fastPathKind = resolution.fastPath ?? null;
          // Delivery fields: the resolved file (body injected on the prompt turn)
          // and ambiguous candidates (agent picks — never silently drop).
          playbook.playbookFile = resolution.file ?? null;
          playbook.playbookCandidates = Array.isArray(resolution.candidates) ? resolution.candidates : null;
        }
      } catch {
        playbook.playbookReason = 'registry-error';
      }
      return { ...fields, ...playbook };
    } catch {
      return null; // resolver failure must never break routing
    }
  }
  // TASK-004 (BL-006): merge the shared-resolver output into a routeSummary
  // with the same key-presence semantics the helper path emits:
  //  - resolved groups + rigor/resumable/escalationTriggers/decisionShadow ride
  //    the schema-stage gate (absent entirely when routeSchema is off);
  //  - fastPath/riskFloor only land when non-null (their own stage gates).
  function mergeResolverFields(routeSummary, fields, { onlyMissing = false } = {}) {
    if (!routeSummary || !fields) {
      return;
    }
    const merged = fields.resolved && typeof fields.resolved === 'object'
      ? {
          ...fields.resolved,
          rigor: fields.rigor ?? null,
          resumable: fields.resumable ?? null,
          escalationTriggers: fields.escalationTriggers ?? [],
          decisionShadow: fields.decisionShadowFields ?? null,
        }
      : null;
    if (merged && (!onlyMissing || routeSummary.routeVersion === undefined)) {
      Object.assign(routeSummary, merged);
    }
    for (const key of ['fastPath', 'riskFloor']) {
      if (fields[key] != null
          && (!onlyMissing || routeSummary[key] === undefined || routeSummary[key] === null)) {
        routeSummary[key] = fields[key];
      }
    }
    // BL-013: bounded history counters land whenever extraction produced a
    // struct — counters/enums only, additive-nullable, never transcript text.
    if (fields.historySignals != null
        && (!onlyMissing || routeSummary.historySignals === undefined || routeSummary.historySignals === null)) {
      routeSummary.historySignals = fields.historySignals;
    }
    // TASK-007 (BL-009): playbook fields always land (null included) so hook
    // state and helper state carry the identical playbookId/workGroup shape.
    if (fields.playbookId !== undefined || fields.workGroup !== undefined) {
      if (!onlyMissing || routeSummary.playbookId === undefined) {
        routeSummary.playbookId = fields.playbookId ?? null;
        routeSummary.workGroup = fields.workGroup ?? null;
        // BL-010: route path + ARCH fast-path enum (`fastPathKind` — the
        // `fastPath` key already carries the FR-004 eligibility object).
        // Keys land only when a routing-table row claimed the prompt
        // (workGroup non-null) — identical key-presence to the helper's
        // deriveTaskRoute merge so schema-off/no-match routes stay clean.
        if (fields.workGroup != null) {
          routeSummary.path = fields.path ?? null;
          routeSummary.fastPathKind = fields.fastPathKind ?? null;
        } else {
          delete routeSummary.path;
          delete routeSummary.fastPathKind;
        }
      }
      if (routeSummary.playbookReason === undefined) {
        routeSummary.playbookReason = fields.playbookReason ?? null;
      }
      if (!onlyMissing || routeSummary.playbookFile === undefined) {
        routeSummary.playbookFile = fields.playbookFile ?? null;
        routeSummary.playbookCandidates = fields.playbookCandidates ?? null;
      }
      if (routeSummary.playbookLoad === undefined) {
        routeSummary.playbookLoad = fields.playbookLoad ?? null;
      }
    }
  }

  // A PreToolUse/continuation pass routes from the tool call alone (no prompt text), so the playbook
  // the originating prompt selected resolves to null and would erase the task's playbook + delegation
  // requirement from state — leaving the acceptance NOT_APPLICABLE. Within the SAME task instance the
  // playbook is task-owned: carry it (and its tier lane) forward; never across task instances.
  function inheritTaskPlaybook(routeSummary, previousState, taskId) {
    const prev = previousState?.routeSummary;
    if (!routeSummary || !prev?.playbookId) return;
    if (!taskId || previousState.taskInstanceId !== taskId) return;
    if (!routeSummary.playbookId) {
      // playbookFile is deliberately NOT inherited: a continuation turn must not re-inject the body.
      for (const key of ['playbookId', 'workGroup', 'playbookReason', 'playbookLoad', 'path', 'fastPathKind']) {
        if (prev[key] !== undefined && prev[key] !== null) routeSummary[key] = prev[key];
      }
    }
    // The delegation demand is task-owned too: a later per-tool route (e.g. a docs Edit) derives its own
    // lane from its own contract, and must not erase the demand the feature prompt established.
    if (routeSummary.playbookId === prev.playbookId && prev.tierLane?.delegationRequired === true
        && routeSummary.tierLane?.delegationRequired !== true) {
      routeSummary.tierLane = prev.tierLane;
    }
  }

  async function existsSkill(projectRoot, relativePath) {
    return pathExists(path.join(projectRoot, relativePath));
  }

  function scoreSkillRouteEntry(entry, routeSignals = {}) {
    let score = 0;
    const reasons = [];

    for (const signal of entry.signals) {
      const { directText, normalizedText } = getSignalTexts(signal.type, routeSignals);
      signal.regex.lastIndex = 0;
      const directMatch = signal.regex.test(directText);
      signal.regex.lastIndex = 0;
      const normalizedMatch = !directMatch && Boolean(normalizedText) && signal.regex.test(normalizedText);
      if (!directMatch && !normalizedMatch) continue;
      score += directMatch
        ? signal.score
        : Math.max(1, signal.score - 1);
      reasons.push(signal.type);
    }

    score += deriveSkillPriorityBoost(entry.id, routeSignals);

    return {
      id: entry.id,
      path: entry.path,
      contextMode: entry.contextMode || 'indexed',
      score,
      order: entry.order,
      reasons: [...new Set(reasons)],
    };
  }

  function shouldKeepRouteEntryForIntent(entry, intentMode) {
    if (entry.id === 'next-step' && ['scoped-advice', 'docs-specific'].includes(intentMode)) {
      return false;
    }

    if (entry.id === 'update-status' && intentMode === 'docs-specific') {
      return false;
    }

    if (entry.id === 'docs-quality' && ['open-ended-status', 'status-update'].includes(intentMode)) {
      return false;
    }

    if (entry.id === 'code-review' && intentMode === 'implement-specific') {
      return false;
    }

    return true;
  }

  function deriveSkillPriorityBoost(skillId, routeSignals = {}) {
    const combinedPromptSignals = [
      routeSignals.promptRawText || '',
      routeSignals.promptNormalizedText || '',
      routeSignals.commandRawText || '',
      routeSignals.commandNormalizedText || '',
    ].join('\n');
    const rawPromptSignals = [
      routeSignals.promptRawText || '',
      routeSignals.commandRawText || '',
    ].join('\n');

    if (
      skillId === 'testing-quality'
      && /\b(test|tests|spec|coverage|mock|fixture|assert|vitest|jest|playwright)\b/.test(combinedPromptSignals)
    ) {
      return 1;
    }

    // uiux is a design layer: when the prompt's primary domain is non-visual (tests, containers, documents,
    // root-cause tracing, library research) and carries no design intent, it must not take a route slot from
    // the domain skill. Explicit design words always keep it.
    if (
      skillId === 'uiux'
      && /\b(docker|dockerfile|compose|containeri[sz]e|pdf|docx|xlsx|pptx|spreadsheet|stack trace|root cause|compare .{1,40} vs|test|tests|coverage|spec)\b/.test(rawPromptSignals)
      && !/\b(design|redesign|restyle|polish|visual|look and feel|looks?|layout|responsive|dashboard|screen|accessibility|a11y|wcag|theme|dark mode|styling|giao dien|man hinh|dep hon|lam dep)\b/.test(combinedPromptSignals)
    ) {
      return -6;
    }

    // Generic UI words (page, form, menu, css, component) also name backend, CLI, build and docs things
    // ("items per page", "form-data", "menu subcommand", "CSS minification step"). With such a domain noun and
    // no explicit UI intent, uiux yields the slot to the domain skill.
    if (
      skillId === 'uiux'
      && /\b(endpoints?|apis?|cli|subcommands?|command[- ]line|flags?|cache|redis|webpack|rollup|esbuild|build (?:step|script|pipeline)|bundl(?:e|er|ing)|minif\w*|form-data|multipart|per page|database|db|migrations?|sql|query|queries|schema|cron|queue|workers?|server|backend|readme|docs|documentation|changelog|logging|logger|loaders?|(?:di|ioc|dependency injection) container|node\.?js|in node)\b/i.test(rawPromptSignals)
      && !/\b(design|redesign|restyle|polish|look and feel|looks?|layout|responsive|dashboard|screen|toolbar|modal|dialog|drawer|sidebar|navbar|buttons?|toasts?|dropdowns?|popovers?|tooltips?|menu (?:item|button|bar)|skeletons?|spinners?|loading (?:state|indicator)|empty state|(?:admin|settings|side|detail|split) panel|theme toggle|toggle (?:button|switch)|inline (?:error|validation)|(?:input|text|form) fields?|field errors?|under each field|(?:in|on) the form|form inline|checkbox(?:es)?|tabs?|badges?|(?:table|list|card|form) component|pagination controls|data table|table view|ui|ux|user interface|accessibility|a11y|wcag|dark mode|styling|giao dien|man hinh|dep hon|lam dep|(?:settings|management|landing|admin|detail|details|list|login|sign[- ]?up|profile|home|account|checkout|search|report|customers?|employees?|orders?|products?|pricing) page|(?:login|sign[- ]?up|contact|checkout|search|registration|edit|create|settings) form)\b/i.test(combinedPromptSignals)
    ) {
      return -6;
    }

    // An explicit opt-out of UI work ("no UI changes", "backend only", "khong doi giao dien") wins unless the
    // rest of the prompt still carries its own design intent.
    if (skillId === 'uiux') {
      const uiOptOut = /\b(?:(?:no|without|zero)\s+(?:ui|ux|frontend|front-end|user interface|visual|styling|design)(?:\s+(?:changes?|work|edits?))?|(?:do not|don'?t|not)\s+(?:touch|change|modify|edit)\s+(?:the\s+)?(?:ui|ux|frontend|front-end|user interface|styling|design)|(?:backend|server|api)[- ]only|khong (?:doi|sua|dong vao|thay doi|cham vao) (?:ui|giao dien))\b/gi;
      const optOuts = combinedPromptSignals.match(uiOptOut) || [];
      if (optOuts.length) {
        // The normalizer's alias line drops the negation ("khong doi giao dien" -> "doi giao dien ui"), so the
        // opted-out object words are stripped everywhere before looking for remaining design intent.
        const objects = optOuts.map((m) => (m.match(/(visual|styling|design)(?:\s+(?:changes?|work|edits?))?$/i) || [])[1]).filter(Boolean);
        const objectRe = new RegExp(`\\b(?:giao dien|user interface|interface|front-?end|ui|ux${objects.map((o) => `|${o}`).join('')})\\b`, 'gi');
        const rest = combinedPromptSignals.replace(uiOptOut, ' ').replace(objectRe, ' ');
        if (!/\b(design|redesign|restyle|polish|visual|look and feel|looks?|layout|responsive|dashboard|screen|accessibility|a11y|wcag|theme|dark mode|styling|giao dien|man hinh|dep hon|lam dep)\b/i.test(rest)) {
          return -50; // explicit opt-out: the prompt's own UI words are the opted-out object, never activation
        }
      }
    }

    if (
      skillId === 'code-review'
      && /\b(implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply)\b/.test(rawPromptSignals)
      && !/\b(review|audit|diff|pr feedback|code review|kiem tra|soat)\b/.test(rawPromptSignals)
    ) {
      return -4;
    }

    return 0;
  }

  function getSignalTexts(signalType, routeSignals = {}) {
    if (signalType === 'command') {
      return {
        directText: routeSignals.commandRawText || '',
        normalizedText: routeSignals.commandNormalizedText || '',
      };
    }

    if (signalType === 'file') {
      return {
        directText: routeSignals.fileText || '',
        normalizedText: '',
      };
    }

    return {
      directText: routeSignals.promptRawText || '',
      normalizedText: routeSignals.promptNormalizedText || '',
    };
  }

  function deriveIntentMode({ promptText = '', commandText = '', targetFile = null } = {}) {
    const lower = buildRouteSignalText(promptText, commandText);
    const raw = `${promptText || ''}\n${commandText || ''}`.toLowerCase();
    const taskQueueNext = hasTaskQueueNextSignal(lower, raw);
    const docsSpecific = hasDocsSpecificTaskSignal(lower, raw, targetFile, { taskQueueNext });
    const statusUpdate = hasStatusUpdateSignal(lower, raw);
    const openEndedStatus = hasOpenEndedStatusSignal(lower, raw) || taskQueueNext;
    const concreteTask = hasConcreteTaskSignal(lower, raw, targetFile, { taskQueueNext });

    if (docsSpecific) {
      return 'docs-specific';
    }

    if (statusUpdate) {
      return 'status-update';
    }

    if (concreteTask && openEndedStatus) {
      return 'scoped-advice';
    }

    if (openEndedStatus) {
      return 'open-ended-status';
    }

    if (concreteTask) {
      if (/\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix|timeout)\b/.test(lower.replace(/\b(?:throw|raise|emit|reject|return|log|show|surface)(?:s|es|ing)?\s+(?:an?\s+|the\s+)?(?:[a-z-]+\s+){0,2}[a-z]*(?:error|exception)s?\b/g, ' '))) {
        return 'debug-specific';
      }
      if (/\b(review|audit|diff|pr feedback|code review|kiem tra|soat)\b/.test(raw)) {
        return 'review-specific';
      }
      if (/\b(implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply)\b/.test(raw)) {
        return 'implement-specific';
      }
    }

    return null;
  }

  function hasStatusUpdateSignal(lower, raw) {
    return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
      || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
      || /\b(wrap up|handoff|end this session|ending this session|session summary|before final)\b/.test(lower)
      || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
      || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
  }

  function hasOpenEndedStatusSignal(lower, raw) {
    return /\b(what next|what is next|what's next|next step|next steps|project status|current status|where are we|continue|continue from last session|roadmap|status\.md|task queue|tasks\.md|next queued task|pick next task|work from tasks)\b/.test(lower)
      || /\b(lam gi tiep|buoc tiep theo|tiep theo lam gi|lam tiep|dang o dau|trang thai project|tinh trang project|task tiep theo|viec tiep theo trong tasks)\b/.test(lower)
      || /(?<![A-Za-z0-9_])(làm gì tiếp|bước tiếp theo|tiếp theo làm gì|làm tiếp|đang ở đâu|trạng thái project|tình trạng project|task tiếp theo|việc tiếp theo trong tasks)(?![A-Za-z0-9_])/.test(raw);
  }

  function hasTaskQueueNextSignal(lower, raw) {
    return /\b(task queue|tasks\.md|next queued task|pick next task|work from tasks|next task from tasks|ready for ai)\b/.test(lower)
      || /\b(task tiếp theo|việc tiếp theo trong tasks|làm task trong tasks|lấy task tiếp theo)\b/.test(raw);
  }

  function hasConcreteTaskSignal(lower, raw, targetFile, { taskQueueNext = false } = {}) {
    if (targetFile && !isStatusFileTarget(targetFile) && !(taskQueueNext && isTasksFileTarget(targetFile))) {
      return true;
    }

    return /\b(bug|debug|error|crash|broken|failing|stack trace|triage|fix|implement|build|create|add|ship|deliver|refactor|integrate|integration|scaffold|feature|update|change|modify|inject|apply|review|audit|diff|pr feedback|code review|auth|login|api|endpoint|test|spec)\b/.test(lower)
      || /(?<![A-Za-z0-9_])(sửa|fix|lỗi|bug|debug|implement|cài|thêm|review|kiểm tra|soát|đăng nhập)(?![A-Za-z0-9_])/.test(raw);
  }

  function hasDocsSpecificTaskSignal(lower, raw, targetFile, { taskQueueNext = false } = {}) {
    if (!targetFile || !isDocsTarget(targetFile)) {
      return /\b(clean tasks|cleanup tasks|prune tasks|dedupe tasks|clear completed tasks|dọn tasks|dọn task)\b/.test(lower)
        || /\b(dọn tasks|dọn task|dọn danh sách task|xóa task đã xong)\b/.test(raw);
    }

    if (taskQueueNext && isTasksFileTarget(targetFile) && !/\b(clean|cleanup|prune|dedupe|edit|template|wording|format|structure)\b/.test(lower)) {
      return false;
    }

    const targetName = path.posix.basename(String(targetFile || '').replaceAll('\\', '/')).toLowerCase();
    const explicitStatusUpdate = hasExplicitStatusUpdateSignal(lower, raw);

    if (!isStatusFileTarget(targetFile)) {
      if (explicitStatusUpdate && !mentionsTargetDoc(lower, targetName)) {
        return false;
      }

      return mentionsTargetDoc(lower, targetName)
        || /\b(edit|write|improve|document|docs?|readme|changelog|worklog|memory|code map|template|wording|copy|grammar|format|structure|heading|section|handoff notes?)\b/.test(lower)
        || /(?<![A-Za-z0-9_])(câu chữ|chỉnh|sửa chữ|ngữ pháp|định dạng|cấu trúc|tài liệu|ghi chú bàn giao)(?![A-Za-z0-9_])/.test(raw);
    }

    return /\b(template|wording|edit|copy|grammar|format|structure|heading|section|docs?)\b/.test(lower)
      || /(?<![A-Za-z0-9_])(mẫu|câu chữ|chỉnh|sửa chữ|ngữ pháp|định dạng|cấu trúc|tài liệu)(?![A-Za-z0-9_])/.test(raw);
  }

  function hasExplicitStatusUpdateSignal(lower, raw) {
    return /\b(update|refresh|write|sync|record|capture|summarize|summarise).{0,64}\b(status\.md|project status|current state|next candidates|session state)\b/.test(lower)
      || /\b(status\.md|project status).{0,64}\b(update|refresh|write|sync|record|capture|summarize|summarise)\b/.test(lower)
      || /\b(cap nhat|ghi lai|tong ket|chot session|ban giao).{0,64}\b(status|trang thai|viec tiep theo)\b/.test(lower)
      || /\b(cập nhật|ghi lại|tổng kết|chốt session|bàn giao).{0,64}\b(status|trạng thái|việc tiếp theo)\b/.test(raw);
  }

  function mentionsTargetDoc(lower, targetName) {
    if (!targetName) {
      return false;
    }

    const escaped = targetName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const withoutExt = escaped.replace(/\\\.md$/i, '');
    return new RegExp(`\\b(?:${escaped}|${withoutExt})\\b`, 'i').test(lower);
  }

  function isStatusFileTarget(targetFile) {
    return /(?:^|\/)docs\/STATUS\.md$|(?:^|\/)STATUS\.md$/i.test(String(targetFile || ''));
  }

  function isTasksFileTarget(targetFile) {
    return /(?:^|\/)docs\/TASKS\.md$|(?:^|\/)TASKS\.md$/i.test(String(targetFile || ''));
  }

  function isDocsTarget(targetFile) {
    const normalized = String(targetFile || '').replaceAll('\\', '/');
    return /(?:^|\/)docs\/.+\.md$|(?:^|\/)(?:README|CHANGELOG|AGENTS|CLAUDE|STATUS)\.md$/i.test(normalized);
  }

  function shouldUseIndexedContext({ activeSkills = [], targetFile = null } = {}) {
    if (activeSkills.length === 0) {
      return Boolean(targetFile);
    }

    const primarySkill = activeSkills[0] || null;
    const primaryIsStandalone = primarySkill?.contextMode === 'standalone';
    if (!primaryIsStandalone) {
      return true;
    }

    if (isStandaloneNonIndexedTarget(primarySkill, targetFile)) {
      return false;
    }

    if (activeSkills.some((skill) => skill?.contextMode !== 'standalone')) {
      return true;
    }

    return isCodeIndexedTarget(targetFile);
  }

  function isStandaloneNonIndexedTarget(primarySkill, targetFile) {
    if (typeof targetFile !== 'string' || !targetFile.trim()) {
      return false;
    }

    const normalized = targetFile.replaceAll('\\', '/');
    if (primarySkill?.id === 'docker-packaging') {
      return /(?:^|\/)(?:Dockerfile|docker-compose(?:\.ya?ml)?|compose\.ya?ml|\.dockerignore)$/i.test(normalized);
    }

    return false;
  }

  function isCodeIndexedTarget(filePath) {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return false;
    }

    const normalized = filePath.replaceAll('\\', '/');
    if (/\.(?:[cm]?js|jsx|tsx?|vue|py|rb|go|rs|java|kt|swift|php|cs|c|cc|cpp|cxx|h|hpp|m|mm|scala|sh|bash|zsh|sql|psql|css|scss|sass|less|html|xml|json|ya?ml|toml)$/i.test(normalized)) {
      return true;
    }

    return /(?:^|\/)(?:src|test|tests|app|lib|components|pages|screens|layouts|composables|api|routes?|controllers?|services?|db|database|migrations?|prisma|SQL)\//i.test(normalized);
  }

  function extractPrompt(payload) {
    const candidates = [
      payload.prompt,
      payload.user_prompt,
      payload.text,
      payload.message,
      payload.input,
    ];
    return candidates.find((value) => typeof value === 'string' && value.trim()) || '';
  }

  function normalizeRelativeFile(projectRoot, rawFilePath) {
    if (typeof rawFilePath !== 'string' || !rawFilePath.trim()) {
      return null;
    }

    const trimmed = rawFilePath.trim();
    if (path.isAbsolute(trimmed)) {
      const relative = path.relative(projectRoot, trimmed);
      if (relative && !relative.startsWith('..') && !path.isAbsolute(relative)) {
        return relative.replaceAll('\\', '/');
      }
      return trimmed.replaceAll('\\', '/');
    }

    return trimmed.replace(/^\.\/+/, '').replaceAll('\\', '/');
  }

  function buildRouteRequestKey({
    commandNamespace = '.claude',
    indexGeneratedAtMs = null,
    projectFingerprint = null,
    activeSkills = [],
    routingContext = {},
    previousContextFingerprint = null,
  }) {
    return buildCompactMachineKey('route-v3', {
      commandNamespace,
      indexGeneratedAtMs,
      projectFingerprint,
      skillIds: activeSkills.map((item) => item.id),
      skillPaths: activeSkills.map((item) => item.path),
      skillContextModes: activeSkills.map((item) => item.contextMode || 'indexed'),
      promptText: routingContext.promptText || '',
      lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText || '',
      commandText: routingContext.commandText || '',
      targetFile: routingContext.targetFile || '',
      contextIntent: routingContext.contextIntent || '',
      taskType: routingContext.taskType || '',
      executionMode: routingContext.executionMode || '',
      previousContextFingerprint: previousContextFingerprint || null,
    });
  }

  function buildRouteStateFingerprint({
    activeSkills = [],
    routingContext = {},
    previousContext = null,
    routeSummary = null,
  } = {}) {
    return buildCompactMachineKey('routefp-v3', {
      skills: activeSkills.map((item) => item.id),
      taskType: routingContext?.taskType || null,
      executionMode: routeSummary?.executionMode || null,
      approachRiskLevel: routeSummary?.approachSelector?.riskLevel || null,
      approachContextPolicy: routeSummary?.approachSelector?.contextPolicy || null,
      approachVerificationPolicy: routeSummary?.approachSelector?.verificationPolicy || null,
      approachCompletionRule: routeSummary?.approachSelector?.completionRule || null,
      continuationRequired: routeSummary?.continuationState?.required || null,
      continuationReasons: unique(routeSummary?.continuationState?.reasons ?? []),
      continuationMilestone: routeSummary?.continuationState?.nextMilestone || null,
      continuationRepeatCount: routeSummary?.continuationState?.repeatCount || null,
      continuationStuckRisk: routeSummary?.continuationState?.stuckRisk || null,
      continuationRescueMode: routeSummary?.continuationState?.rescueMode || null,
      previousContextLine: previousContext?.line || null,
      previousContextIds: unique(previousContext?.selectedIds ?? []),
      policyMode: routeSummary?.policyMode || null,
      delegateHint: routeSummary?.delegateHint || null,
      nextActionType: routeSummary?.nextActionType || null,
      nextActionCommand: routeSummary?.nextActionCommand || null,
      helperHint: routeSummary?.helperHint || null,
      completionRule: routeSummary?.executionContract?.completionRule || null,
      completionMissingEvidence: unique(routeSummary?.completionState?.missingEvidence ?? []),
      primaryCommands: [...new Set((routeSummary?.primaryCommands || []).filter(Boolean))],
      fallbackCommands: [...new Set((routeSummary?.fallbackCommands || []).filter(Boolean))],
      preferredOrder: [...new Set((routeSummary?.preferredOrder || []).filter(Boolean))],
    });
  }

  function buildCompactMachineKey(prefix, payload) {
    return `${prefix}:${stableMachineDigest(payload)}`;
  }

  function stableMachineDigest(payload) {
    return crypto
      .createHash('sha256')
      .update(JSON.stringify(payload))
      .digest('base64url');
  }

  function unique(values = []) {
    return [...new Set((values || []).filter(Boolean))];
  }

  function deriveContextIntent({ promptText, commandText, targetFile, selectedIds }) {
    if (promptText.trim()) {
      return promptText.trim();
    }

    if (commandText.includes('triage.mjs')) {
      return `debug ${commandText.trim()}`.trim();
    }

    if (commandText.includes('query-index.mjs')) {
      return `investigate ${commandText.trim()}`.trim();
    }

    if (/\b(test|vitest|jest|playwright|cypress)\b/i.test(commandText)) {
      return targetFile ? `fix failing test around ${targetFile}` : 'fix failing test';
    }

    if (targetFile) {
      if (/^docs\//i.test(targetFile)) {
        return `update docs for ${targetFile}`;
      }
      return `work on ${targetFile}`;
    }

    if (selectedIds.includes('docs-quality')) return 'update documentation';
    if (selectedIds.includes('debugging-toolkit')) return 'debug failing issue';
    if (selectedIds.includes('testing-quality')) return 'write targeted test';
    if (selectedIds.includes('code-review')) return 'review change for regressions';
    if (selectedIds.includes('repo-maintenance')) return 'refresh stale workspace';
    if (selectedIds.includes('discover-security')) return 'review security-sensitive change';
    return '';
  }

  function inferTaskType({ promptText, commandText, selectedIds, buildRouteSignalText, targetFile = null }) {
    const lower = buildRouteSignalText(promptText, commandText);

    if (
      selectedIds.includes('discover-security')
      || selectedIds.includes('repo-maintenance')
      || /\b(auth|security|token|permission|secret|migration|uninstall|delete all|drop table|race|flaky|timeout)\b/.test(lower)
    ) {
      return 'non-trivial';
    }

    let inferred = 'simple';
    if (/\b(typo|label|text|rename|color|spacing|toggle|comment)\b/.test(lower)) {
      inferred = 'trivial';
    }

    if ((inferred === 'simple' || inferred === 'trivial') && isSharedImpactFile(targetFile)) {
      return 'shared-simple';
    }

    return inferred;
  }

  function shellEscape(value) {
    if (typeof value !== 'string') return '';
    return `'${value.replace(/'/g, `'\\''`)}'`;
  }

  function buildContextCommand({ intent, targetFile, taskType }) {
    const parts = ['node .claude/ukit/index/resolve-context.mjs'];
    if (intent) {
      parts.push(shellEscape(intent));
    }
    if (targetFile) {
      parts.push('--target', shellEscape(targetFile));
    }
    if (taskType) {
      parts.push('--type', taskType);
    }
    return parts.join(' ');
  }

  function buildVerificationHelperCommand({ intent, targetFile, taskType }) {
    const parts = ['node .claude/ukit/index/verify-context.mjs'];
    if (intent) {
      parts.push(shellEscape(intent));
    }
    if (targetFile) {
      parts.push('--target', shellEscape(targetFile));
    }
    if (taskType) {
      parts.push('--type', taskType);
    }
    return parts.join(' ');
  }

  async function buildContextRecommendation({ projectRoot, intent, targetFile, taskType }) {
    if (!intent && !targetFile) {
      return null;
    }

    const recommendation = {
      command: buildContextCommand({ intent, targetFile, taskType }),
      preview: null,
    };

    const indexCorePath = path.join(projectRoot, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs');
    if (!(await pathExists(indexCorePath))) {
      return recommendation;
    }

    try {
      const mod = await import(pathToFileURL(indexCorePath).href);
      if (typeof mod.resolveContext !== 'function') {
        return recommendation;
      }

      const result = await mod.resolveContext({
        rootDir: projectRoot,
        intent,
        targetFile,
        taskType,
      });

      recommendation.preview = {
        taskType: result.taskType,
        primaryTargets: result.primaryTargets ?? [],
        analogFiles: result.analogFiles ?? [],
        sharedAbstractions: result.sharedAbstractions ?? [],
        relatedTests: result.relatedTests ?? [],
        styleFiles: result.styleFiles ?? [],
      };
      return recommendation;
    } catch {
      return recommendation;
    }
  }

  // Reuse/reference/clone/SQL asks name an EXISTING source (function, approved page, DDL
  // column). Live runs showed agents guessing without it (OMP: "use checknull from Core" ->
  // `import … from 'Core'`, an invented module). Emit one bounded line per detected signal
  // naming the deterministic resolver. Advisory only — never blocks, never throws.
  async function emitSourceResolutionAdvisory({ promptText, commandText, skip }) {
    try {
      if (skip) return;
      const registry = await loadPlaybookRegistry();
      if (!registry || typeof registry.deriveRouteOrchestrationSignals !== 'function') return;
      const sig = registry.deriveRouteOrchestrationSignals({ promptText, commandText });
      const text = String(promptText || '');
      const advice = [];
      if (sig.reuseFirst) {
        const named = text.match(/\buse\s+([A-Za-z_][\w.]*)\s+from\b/i)?.[1];
        advice.push(`Reuse-first: the ask names an existing function${named ? ` ("${named}")` : ''} — resolve the REAL definition with \`node .claude/ukit/index/query-index.mjs --symbol ${named || '<name>'}\`, read its signature/semantics, import it; never invent a module or re-implement it. A needs-confirmation candidate is a lookup result, not a substitution: state which symbol you chose.`);
      }
      if (sig.referenceTarget || sig.cloneIntent) {
        advice.push('Reference/clone: locate the named source page/component with `node .claude/ukit/index/resolve-context.mjs "<ask>"`, read it and its API/loader dependencies first, reuse the existing component, change only target-specific parts, and leave the reference untouched.');
      }
      if (sig.sqlIntent) {
        const ids = [...new Set(text.match(/\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g) || [])].slice(0, 3);
        advice.push(`SQL: resolve the identifier in the real DDL${ids.length ? ` (${ids.map((i) => `\`query-index.mjs --symbol ${i}\``).join(', ')})` : ''}; an exact alias match is not proof of a source column — verify table/schema, never invent a column, keep the requested output alias distinct from the source column, then check dependent objects.`);
      }
      for (const line of advice) {
        process.stdout.write(`[ukit-skill-router] ${line}\n`);
      }
    } catch {}
  }

  async function readProjectPackage(projectRoot) {
    return readJson(path.join(projectRoot, 'package.json'), null);
  }

  async function readProjectVerificationFingerprint(projectRoot) {
    let pkg = null;
    const entries = [];

    try {
      const packageJsonPath = path.join(projectRoot, 'package.json');
      const raw = await fsp.readFile(packageJsonPath, 'utf8');
      const stat = await fsp.stat(packageJsonPath);
      pkg = JSON.parse(raw);
      entries.push({
        filePath: 'package.json',
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
    } catch {
      entries.push({
        filePath: 'package.json',
        size: null,
        mtimeMs: null,
      });
    }

    const trackedFiles = getDeclaredPackageManager(pkg)
      ? []
      : [
          'package-lock.json',
          'pnpm-lock.yaml',
          'yarn.lock',
          'bun.lockb',
          'bun.lock',
        ];
    entries.push(...(await Promise.all(trackedFiles.map(async (relativePath) => {
      try {
        const stat = await fsp.stat(path.join(projectRoot, relativePath));
        return {
          filePath: relativePath,
          size: stat.size,
          mtimeMs: stat.mtimeMs,
        };
      } catch {
        return {
          filePath: relativePath,
          size: null,
          mtimeMs: null,
        };
      }
    }))));

    return {
      pkg,
      entries,
      fingerprint: JSON.stringify(entries),
    };
  }

  function getDeclaredPackageManager(pkg) {
    const declared = typeof pkg?.packageManager === 'string'
      ? pkg.packageManager.split('@')[0]
      : null;
    if (declared && ['npm', 'yarn', 'pnpm', 'bun'].includes(declared)) {
      return declared;
    }

    return null;
  }

  async function detectProjectId(projectRoot) {
    const pkg = await readJson(path.join(projectRoot, 'package.json'), null);
    if (typeof pkg?.name === 'string' && pkg.name.trim()) {
      return pkg.name.trim();
    }

    return path.basename(projectRoot);
  }

  async function readDirectoryJsonItems(dirPath) {
    let entries = [];
    try {
      entries = await fsp.readdir(dirPath, { withFileTypes: true });
    } catch {
      return [];
    }

    const items = [];
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json')) {
        continue;
      }

      const fullPath = path.join(dirPath, entry.name);
      const content = await readJson(fullPath, null);
      if (content && typeof content === 'object') {
        items.push({
          fileName: entry.name,
          filePath: fullPath,
          content,
        });
      }
    }

    return items.sort((left, right) => left.fileName.localeCompare(right.fileName));
  }

  async function listMemoryItems(projectRoot) {
    const runtimePaths = buildRuntimePaths(projectRoot);
    const userMemory = (await readJson(runtimePaths.userMemoryPath, null)) ?? { preferences: {}, rules: [] };
    const projectMemories = await readDirectoryJsonItems(runtimePaths.projectsDir);
    const sessionMemories = await readDirectoryJsonItems(runtimePaths.sessionsDir);

    return [
      {
        id: 'user:user',
        type: 'user',
        content: userMemory,
      },
      ...projectMemories.map((item) => ({
        id: `project:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
        type: 'project',
        content: item.content,
      })),
      ...sessionMemories.map((item) => ({
        id: `session:${item.content.id ?? item.fileName.replace(/\.json$/, '')}`,
        type: 'session',
        content: item.content,
      })),
    ];
  }

  function normalizeMemoryText(text) {
    return String(text ?? '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}\s./:_-]/gu, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function getMemoryTimestamp(item) {
    return item.content?.updatedAt
      ?? item.content?.endedAt
      ?? item.content?.startedAt
      ?? 0;
  }

  function buildMemorySegments(item) {
    const content = item.content ?? {};
    if (item.type === 'project') {
      return [
        { text: content.name, weight: 2 },
        { text: content.architecture, weight: 3 },
        { text: (content.techStack ?? []).join(' '), weight: 2 },
        { text: (content.activeRules ?? []).join(' '), weight: 2 },
        { text: (content.decisions ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 7 },
      ];
    }

    if (item.type === 'session') {
      return [
        { text: content.taskDescription, weight: 4 },
        { text: content.outcome, weight: 1 },
        { text: (content.keyActions ?? []).join(' '), weight: 3 },
        { text: (content.nextSteps ?? []).join(' '), weight: 2 },
        { text: (content.filesChanged ?? []).join(' '), weight: 1 },
        { text: (content.decisionsMade ?? []).map((decision) => `${decision.what} ${decision.why}`).join(' '), weight: 4 },
      ];
    }

    return [
      { text: JSON.stringify(content.preferences ?? {}), weight: 1 },
      { text: (content.rules ?? []).join(' '), weight: 2 },
    ];
  }

  function buildPreviousContextSnippet(item) {
    const content = item.content ?? {};
    if (item.type === 'project') {
      const decisions = (content.decisions ?? []).map((decision) => decision.what).slice(0, 2).join('; ');
      const rules = (content.activeRules ?? []).slice(0, 2).join('; ');
      return `[project] ${content.name ?? content.id ?? 'project'} — decisions: ${decisions || 'n/a'}${rules ? ` — rules: ${rules}` : ''}`;
    }

    if (item.type === 'session') {
      const actions = (content.keyActions ?? []).slice(0, 2).join('; ');
      const nextSteps = (content.nextSteps ?? []).slice(0, 1).join('; ');
      return `[session] ${content.taskDescription ?? item.id} — outcome: ${content.outcome ?? 'unknown'}${actions ? ` — actions: ${actions}` : ''}${nextSteps ? ` — next: ${nextSteps}` : ''}`;
    }

    const rules = (content.rules ?? []).slice(0, 2).join('; ');
    return `[user] rules: ${rules || 'n/a'}`;
  }

  async function buildPreviousContextSnapshot({
    projectRoot,
    routingContext = {},
    config = defaultRuntimeConfig(),
  } = {}) {
    if (!config?.memory?.enabled || !config?.memory?.progressiveRetrieval) {
      return null;
    }

    const taskQuery = String(
      routingContext?.lastExplicitUserPromptText
      || routingContext?.promptText
      || routingContext?.targetFile
      || ''
    ).trim();
    if (!taskQuery) {
      return null;
    }

    // 3.5.1: one recall engine. This lane no longer ranks privately; it feeds
    // the v1 items, the v2 records (eligibility-gated) and the markdown source
    // bullets to the shared BM25 mirror (runtime/memory-recall.mjs) and cuts
    // only after scoring. Any import/IO failure degrades to "no context".
    let engine;
    let policyMirror;
    let flags;
    const runtimeDir = path.join(projectRoot, '.claude', 'ukit', 'runtime');
    try {
      engine = await import(pathToFileURL(path.join(runtimeDir, 'memory-recall.mjs')).href);
      policyMirror = await import(pathToFileURL(path.join(runtimeDir, 'memory-policy.mjs')).href);
      flags = await import(pathToFileURL(path.join(runtimeDir, 'memory-flags.mjs')).href);
    } catch {
      return null;
    }

    const projectId = await detectProjectId(projectRoot);
    const items = await listMemoryItems(projectRoot);
    const identity = await policyMirror.resolveProjectIdentityMirror(projectRoot).catch(() => null);
    const memoryConfig = {
      ...config,
      memoryV2: {
        eligibility: { stage: 'default' },
        writer: { stage: 'default' },
        index: { stage: 'default' },
        decision: { stage: 'off' },
        canaryProjects: [],
        killSwitch: false,
        ...(config?.memoryV2 && typeof config.memoryV2 === 'object' ? config.memoryV2 : {}),
      },
    };
    const eligibleItems = items
      .filter((item) => item.type !== 'user')
      .filter((item) => (
        item.type === 'project'
          ? (item.content?.id === projectId)
          : (item.type === 'session' ? item.content?.projectId === projectId : true)
      ));
    const docs = eligibleItems.map((item) => ({
      id: item.id,
      type: item.type,
      text: buildMemorySegments(item).map((segment) => String(segment.text ?? '')).join(' '),
      created_at: getMemoryTimestamp(item),
    }));
    const recordById = new Map();
    if (flags.resolveMemoryStage(memoryConfig, 'eligibility', { projectId: identity?.projectId ?? null }) !== 'off') {
      const doc = await readJson(path.join(buildRuntimePaths(projectRoot).memoryRoot, 'v2', 'records.json'), null);
      const now = Date.now();
      const eligibleCtx = {
        projectId: identity?.projectId ?? null,
        projectAliases: Array.isArray(identity?.aliases) ? identity.aliases : [],
        includeUser: false,
        now,
      };
      for (const record of Array.isArray(doc?.records) ? doc.records : []) {
        if (!record || typeof record !== 'object' || record.status !== 'active') continue;
        if (record.valid_until != null && record.valid_until <= now) continue;
        if (!policyMirror.eligible(record, eligibleCtx).ok) continue;
        recordById.set(`record:${record.id}`, record);
        docs.push({
          id: `record:${record.id}`,
          type: record.type,
          provenance: record.provenance,
          text: String(record.text ?? ''),
          created_at: record.created_at ?? 0,
        });
      }
    }
    const recalled = await engine.recallForHook({
      projectRoot, query: taskQuery, docs, config: memoryConfig, limit: 2,
    });
    const itemById = new Map(eligibleItems.map((item) => [item.id, item]));
    const rankedItems = recalled.ranked.map((entry) => {
      if (entry.doc.type === 'markdown') return { id: entry.doc.id, type: 'markdown', doc: entry.doc };
      const record = recordById.get(entry.doc.id);
      if (record) return { id: entry.doc.id, type: 'record', record };
      return itemById.get(entry.doc.id);
    }).filter(Boolean);

    if (rankedItems.length === 0) {
      return null;
    }

    const renderItem = (item) => {
      if (item.type === 'markdown') return engine.renderMarkdownDoc(item.doc, 120);
      if (item.type === 'record') {
        const text = String(item.record.text ?? '').trim();
        return `[${item.record.type ?? 'record'}] ${text.length > 120 ? `${text.slice(0, 117)}...` : text}`;
      }
      return buildPreviousContextSnippet(item);
    };

    return {
      line: rankedItems.map(renderItem).join(' | '),
      selectedIds: rankedItems.map((item) => item.id),
      fingerprint: buildCompactMachineKey('route-memory-v1', {
        taskQuery: normalizeMemoryText(taskQuery),
        projectId,
        items: rankedItems.map((item) => ({
          id: item.id,
          timestamp: getMemoryTimestamp(item),
        })),
      }),
    };
  }

  async function detectPackageManager(projectRoot, pkg) {
    const declared = getDeclaredPackageManager(pkg);
    if (declared) return declared;

    if (await pathExists(path.join(projectRoot, 'pnpm-lock.yaml'))) return 'pnpm';
    if (await pathExists(path.join(projectRoot, 'yarn.lock'))) return 'yarn';
    if (await pathExists(path.join(projectRoot, 'bun.lockb')) || await pathExists(path.join(projectRoot, 'bun.lock'))) return 'bun';
    return 'npm';
  }

  function buildScriptCommand(packageManager, scriptName, args = []) {
    const safeArgs = args.filter(Boolean);

    if (packageManager === 'npm') {
      if (scriptName === 'test') {
        return ['npm', 'test', safeArgs.length > 0 ? '--' : '', ...safeArgs]
          .filter(Boolean)
          .join(' ');
      }

      return ['npm', 'run', scriptName, safeArgs.length > 0 ? '--' : '', ...safeArgs]
        .filter(Boolean)
        .join(' ');
    }

    return [packageManager, scriptName, ...safeArgs].join(' ');
  }

  async function buildVerificationRecommendation({
    projectRoot,
    selectedIds,
    contextRecommendation,
    contextIntent,
    targetFile,
    taskType,
    pkg = null,
  }) {
    const resolvedPkg = pkg || (await readProjectPackage(projectRoot)) || {};
    const scripts = typeof resolvedPkg.scripts === 'object' && resolvedPkg.scripts ? resolvedPkg.scripts : {};
    const packageManager = await detectPackageManager(projectRoot, resolvedPkg);
    const preview = contextRecommendation?.preview || {};
    const relatedTests = [...new Set([
      ...(Array.isArray(preview.relatedTests) ? preview.relatedTests : []),
      ...(targetFile && /\.(test|spec)\./.test(targetFile) ? [targetFile] : []),
    ])];
    const primaryTargets = [...new Set([
      ...(Array.isArray(preview.primaryTargets) ? preview.primaryTargets : []),
      ...(targetFile ? [targetFile] : []),
    ])];
    const commands = [];
    const fallbackCommands = [];
    const reasons = [];
    const notes = [];
    const docsOnly = primaryTargets.length > 0
      && primaryTargets.every((filePath) => /^docs\//.test(filePath));
    const highRisk = taskType === 'non-trivial'
      || selectedIds.some((id) => id === 'discover-security' || id === 'repo-maintenance');

    let mode = 'minimal';

    if (docsOnly) {
      mode = 'docs-only';
      reasons.push('docsOnly');
      if (scripts.lint) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
      }
      notes.push('Docs-focused change: prefer docs syntax/format checks if available; broad test runs are not the default.');
      const commandList = [...new Set(commands)];
      const fallbackList = [...new Set(fallbackCommands.filter((command) => !commandList.includes(command)))];
      const reasonList = [...new Set(reasons)];
      return {
        packageManager,
        mode,
        helperCommand: buildVerificationHelperCommand({ intent: contextIntent, targetFile, taskType }),
        commands: commandList,
        fallbackCommands: fallbackList,
        reasons: reasonList,
        notes,
        relatedTests,
        primaryTargets,
        executionPolicy: deriveExecutionPolicy({
          taskType: preview.taskType || taskType,
          mode,
          commands: commandList,
          fallbackCommands: fallbackList,
          reasons: reasonList,
          context: {
            primaryTargets,
            sharedAbstractions: Array.isArray(preview.sharedAbstractions) ? preview.sharedAbstractions : [],
            relatedTests,
          },
        }),
      };
    }

    if (relatedTests.length > 0) {
      mode = 'targeted-tests-first';
      reasons.push('relatedTests');
      if (scripts.test) {
        for (const testFile of relatedTests.slice(0, 2)) {
          commands.push(buildScriptCommand(packageManager, 'test', [testFile]));
        }
      } else {
        notes.push(`Run the most relevant related tests first: ${relatedTests.slice(0, 2).join(', ')}`);
      }
    }

    if (highRisk) {
      reasons.push('riskySkillOrTask');
      if (scripts.test) {
        const broaderTest = buildScriptCommand(packageManager, 'test');
        if (!commands.includes(broaderTest)) {
          fallbackCommands.push(broaderTest);
        }
      }
    }

    if (selectedIds.some((id) => ['debugging-toolkit', 'testing-quality', 'code-review', 'discover-security', 'repo-maintenance'].includes(id))) {
      if (scripts.lint) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'lint'));
      }
      if (scripts.typecheck) {
        fallbackCommands.push(buildScriptCommand(packageManager, 'typecheck'));
      }
    }

    if (commands.length === 0 && scripts.test && (highRisk || selectedIds.some((id) => ['testing-quality', 'code-review'].includes(id)))) {
      mode = highRisk ? 'broader-verification' : 'default-test-first';
      reasons.push(highRisk ? 'highRiskFallback' : 'defaultTestScript');
      commands.push(buildScriptCommand(packageManager, 'test'));
    }

    if (commands.length === 0 && fallbackCommands.length === 0) {
      notes.push('Match verification effort to scope; no project test/lint/typecheck scripts were detected.');
    }

    const commandList = [...new Set(commands)];
    const fallbackList = [...new Set(fallbackCommands.filter((command) => !commandList.includes(command)))];
    const reasonList = [...new Set(reasons)];

    return {
      packageManager,
      mode,
      helperCommand: buildVerificationHelperCommand({ intent: contextIntent, targetFile, taskType }),
      commands: commandList,
      fallbackCommands: fallbackList,
      reasons: reasonList,
      notes: [...new Set(notes)],
      relatedTests,
      primaryTargets,
      executionPolicy: deriveExecutionPolicy({
        taskType: preview.taskType || taskType,
        mode,
        commands: commandList,
        fallbackCommands: fallbackList,
        reasons: reasonList,
        context: {
          primaryTargets,
          sharedAbstractions: Array.isArray(preview.sharedAbstractions) ? preview.sharedAbstractions : [],
          relatedTests,
        },
      }),
    };
  }

  function deriveExecutionPolicy({
    taskType = 'simple',
    mode = 'minimal',
    commands = [],
    fallbackCommands = [],
    reasons = [],
    context = {},
  }) {
    const relatedTests = Array.isArray(context.relatedTests) ? context.relatedTests : [];
    const sharedAbstractions = Array.isArray(context.sharedAbstractions) ? context.sharedAbstractions : [];
    const docsOnly = mode === 'docs-only' || reasons.includes('docsOnly');
    const risky = taskType === 'non-trivial'
      || reasons.includes('riskySkillOrTask')
      || reasons.includes('highRiskFallback');
    const hasPrimaryCommands = commands.length > 0;
    const hasTargetedPrimaryCommands = mode === 'targeted-tests-first' && hasPrimaryCommands;
    const sharedScope = sharedAbstractions.length > 0;
    const noRelatedTests = relatedTests.length === 0;
    const broadOnlyPrimary = hasPrimaryCommands && !hasTargetedPrimaryCommands && noRelatedTests;
    const autonomyLevel = runtimeConfig?.autonomy?.level || 'balanced';
    const isConservative = autonomyLevel === 'conservative';
    const isFreeRun = autonomyLevel === 'free-run';
    const requiresHumanConfirmationForBroadOrRisky = !isFreeRun && risky && broadOnlyPrimary;
    const shouldAutoRunPrimaryCommands = hasPrimaryCommands && !docsOnly && !requiresHumanConfirmationForBroadOrRisky;
    const shouldEscalateToFallbacks = !docsOnly && fallbackCommands.length > 0 && (risky || sharedScope);
    const shouldAutoRunFallbacks = shouldEscalateToFallbacks && !requiresHumanConfirmationForBroadOrRisky && !isConservative;

    let policyMode = 'recommend-only';
    if (docsOnly) {
      policyMode = 'docs-light';
    } else if (hasTargetedPrimaryCommands && shouldEscalateToFallbacks) {
      policyMode = 'auto-run-targeted-then-fallback';
    } else if (hasTargetedPrimaryCommands) {
      policyMode = 'auto-run-targeted';
    } else if (requiresHumanConfirmationForBroadOrRisky) {
      policyMode = 'confirm-then-broad';
    } else if (shouldAutoRunPrimaryCommands) {
      policyMode = 'auto-run-primary';
    }

    return {
      policyMode,
      shouldAutoRunPrimaryCommands,
      shouldAutoRunTargetedVerification: hasTargetedPrimaryCommands && shouldAutoRunPrimaryCommands,
      shouldEscalateToFallbacks,
      shouldAutoRunFallbacks,
      requiresHumanConfirmationForBroadOrRisky,
      preferredOrder: [...commands, ...fallbackCommands],
      reasons: [...new Set([
        ...reasons,
        sharedScope ? 'sharedScope' : null,
        noRelatedTests ? 'noRelatedTests' : null,
      ].filter(Boolean))],
    };
  }

  function deriveNextAction({
    activeSkills = [],
    contextRecommendation = null,
    verificationRecommendation = null,
  }) {
    const policy = verificationRecommendation?.executionPolicy || null;
    const primaryCommands = Array.isArray(verificationRecommendation?.commands) ? verificationRecommendation.commands : [];
    const fallbackCommands = Array.isArray(verificationRecommendation?.fallbackCommands) ? verificationRecommendation.fallbackCommands : [];

    if (policy?.requiresHumanConfirmationForBroadOrRisky) {
      return {
        type: 'ask-user-confirmation',
        reason: 'Ask before broad verification because index evidence could not localize a safe targeted lane.',
        followUpCommands: [...primaryCommands, ...fallbackCommands],
      };
    }

    if (policy?.shouldAutoRunPrimaryCommands && primaryCommands.length > 0) {
      return {
        type: 'run-primary-verification',
        command: primaryCommands[0],
        reason: 'Targeted related verification is available from indexed context.',
        followUpCommands: fallbackCommands,
      };
    }

    if (policy?.shouldAutoRunFallbacks && fallbackCommands.length > 0) {
      return {
        type: 'run-fallback-verification',
        command: fallbackCommands[0],
        reason: 'No primary verification command was auto-runnable, but routed fallbacks are allowed.',
        followUpCommands: fallbackCommands.slice(1),
      };
    }

    if (contextRecommendation?.command) {
      return {
        type: 'pull-indexed-context',
        command: contextRecommendation.command,
        reason: 'Resolve the minimal indexed file bundle before widening reads.',
      };
    }

    if (activeSkills.length > 0) {
      return {
        type: 'read-skill-instructions',
        skillPaths: activeSkills.map((item) => item.path),
        reason: 'Open the matching project-local skill before acting.',
      };
    }

    return {
      type: 'inspect-structure',
      reason: 'No strong route found; inspect repository structure and indexed files first.',
    };
  }

  function deriveDelegationRecommendation({
    activeSkills = [],
    routingContext = {},
    contextRecommendation = null,
    verificationRecommendation = null,
  } = {}) {
    const skillIds = activeSkills.map((item) => item.id);
    const lower = `${routingContext.promptText || ''}\n${routingContext.commandText || ''}`.toLowerCase();
    const preview = contextRecommendation?.preview || {};
    const contextBreadth = countDelegationContextBreadth(preview);
    const hasExplicitTarget = Boolean(routingContext.targetFile);
    const localizedIndexedLane = hasExplicitTarget && contextBreadth > 0 && contextBreadth <= 3;
    const hasRelatedTests = Array.isArray(preview.relatedTests) && preview.relatedTests.length > 0;
    const when = contextRecommendation?.command ? 'after-context' : 'now';

    if (routingContext.taskType === 'trivial') {
      return null;
    }

    if (
      skillIds.includes('executing-plans')
      || /\b(execute this plan|follow this plan|implementation plan|rollout plan|controlled batches?|review checkpoints?|batch execution|execute in batches)\b/.test(lower)
    ) {
      return {
        hint: 'subagent-driven-development',
        when,
        reason: 'Explicit plan/batch execution is separable enough for deliberate subagent passes.',
      };
    }

    const noisyDebugLane = skillIds.includes('debugging-toolkit') && (
      Boolean(String(routingContext.commandText || '').trim())
      || /\b(debug|error|crash|stack(?: trace)?|failing|flake|flaky|timeout|triage|root cause)\b/.test(lower)
      || verificationRecommendation?.executionPolicy?.policyMode === 'confirm-then-broad'
    );
    if (noisyDebugLane && (!localizedIndexedLane || !hasRelatedTests || contextBreadth >= 4)) {
      return {
        hint: 'bug-debugger',
        when,
        reason: 'A noisy reproduce/trace/fix loop benefits from isolated debugging context.',
      };
    }

    const hasImplementationSkill = skillIds.some((id) => DELEGATABLE_IMPLEMENTATION_SKILL_IDS.has(id));
    const clearImplementationSignal = /\b(implement|build|create|add|ship|deliver|refactor|integrat(?:e|ion)|scaffold|feature)\b/.test(lower);
    const multiLaneSignal = /\b(multiple|several|parallel|independent|across files|across modules|batch)\b/.test(lower);
    if (
      hasImplementationSkill
      && clearImplementationSignal
      && routingContext.taskType === 'non-trivial'
      && (!localizedIndexedLane || !hasExplicitTarget || contextBreadth >= 4 || multiLaneSignal)
    ) {
      return {
        hint: 'feature-implementer',
        when,
        reason: 'A broader implementation lane can be delegated without dragging all details through the main context.',
      };
    }

    return null;
  }


// What exactly was ordered, so a receipt for a DIFFERENT verb/service/probe cannot discharge it.
// Unnamed specifics stay empty (any proven receipt of the domain counts); named ones are required.

  function buildRouteSummary({
    activeSkills = [],
    routingContext = {},
    contextRecommendation = null,
    verificationRecommendation = null,
    nextAction = null,
  }) {
    const delegationRecommendation = deriveDelegationRecommendation({
      activeSkills,
      routingContext,
      contextRecommendation,
      verificationRecommendation,
    });
    const preview = contextRecommendation?.preview || {};
    const primaryTargets = summarizeCompactList(Array.isArray(preview.primaryTargets) ? preview.primaryTargets : [], 2);
    const relatedTests = summarizeCompactList(Array.isArray(preview.relatedTests) ? preview.relatedTests : [], 2);
    const styleFiles = summarizeCompactList(Array.isArray(preview.styleFiles) ? preview.styleFiles : [], 1);
    const primaryCommands = [...new Set(Array.isArray(verificationRecommendation?.commands) ? verificationRecommendation.commands.filter(Boolean) : [])];
    const fallbackCommands = [...new Set(Array.isArray(verificationRecommendation?.fallbackCommands) ? verificationRecommendation.fallbackCommands.filter(Boolean) : [])];
    const preferredOrder = [...new Set(
      Array.isArray(verificationRecommendation?.executionPolicy?.preferredOrder)
        ? verificationRecommendation.executionPolicy.preferredOrder.filter(Boolean)
        : [...primaryCommands, ...fallbackCommands]
    )];
    const advisorIntent = classifyAdvisorRequest({
      promptText: routingContext.promptText,
      commandText: routingContext.commandText,
    });
    const policyMode = verificationRecommendation?.executionPolicy?.policyMode || null;
    const compactHelperLane = nextAction?.type === 'pull-indexed-context'
      && typeof contextRecommendation?.command === 'string'
      && contextRecommendation.command.trim();
    const executionMode = routingContext.executionMode || null;
    const executionScores = routingContext.executionScores || null;
    const executionCandidates = routingContext.executionCandidates || null;
    const approachSelector = buildApproachSelectorResult({
      executionMode,
      executionScores,
      executionCandidates,
    });
    // v4 M1: persist the one canonical versioned plan (route-resolver buildExecutionPlan, preloaded before the first
    // buildRouteSummary call). Resolver missing/failing -> the inline derivation, still stamped with planVersion.
    const planInput = { executionMode, promptText: routingContext.lastExplicitUserPromptText || routingContext.promptText, targetFile: routingContext.targetFile };
    let executionContract = null;
    try { executionContract = typeof routeResolverModule?.buildExecutionPlan === 'function' ? routeResolverModule.buildExecutionPlan(planInput) : null; } catch { executionContract = null; }
    if (!executionContract) executionContract = { ...applyTaskSemantics(buildExecutionContract(executionMode), classifyTaskSemantics({ promptText: planInput.promptText, targetFile: planInput.targetFile })), planVersion: EXECUTION_PLAN_VERSION };
    const completionState = buildCompletionState({
      executionMode,
    executionContract,
      verificationRecommendation,
    });
    const continuationState = buildContinuationState({
      nextActionType: nextAction?.type || null,
      completionState,
    });
    const helperHint = compactHelperHint(
      compactHelperLane
        ? contextRecommendation?.command
        : (
          nextAction?.command
            ? null
            : verificationRecommendation?.helperCommand
        ),
    );
    const nextActionCommand = compactHelperLane ? null : nextAction?.command || null;
    const line = [
      routingContext.taskType ? `task=${routingContext.taskType}` : null,
      formatCompactSegment('targets', primaryTargets),
      formatCompactSegment('tests', relatedTests),
      formatCompactSegment('styles', styleFiles),
      policyMode ? `policy=${policyMode}` : null,
    ].filter(Boolean).join(' | ');

    return {
      primaryCommands,
      fallbackCommands,
      preferredOrder,
      policyMode,
      executionMode,
      executionScores,
      executionCandidates,
      approachSelector,
      executionContract,
      completionState,
      continuationState,
      delegateHint: delegationRecommendation?.hint || null,
      nextActionType: nextAction?.type || null,
      nextActionCommand,
      helperHint,
      ...(advisorIntent ? { advisorIntent } : {}),
      line: line || 'task=unknown',
    };
  }

    function deriveExecutionScores({
      promptText = '',
      commandText = '',
      targetFile = null,
      intentMode = null,
      taskType = null,
    } = {}) {
      const raw = `${promptText || ''}\n${commandText || ''}`.toLowerCase();
      const sharedRisk = isSharedImpactFile(targetFile);
      // Vietnamese edit verbs (\b never matches around diacritics — JS word chars
      // are ASCII-only), so a small Vietnamese edit like "đổi màu nút thành đỏ"
      // or "sửa cột …" scores as the small mutating task it is instead of
      // falling to the all-zero shared-edit floor.
      const vietnameseEditVerb = /(?<![A-Za-z0-9_])(?:sửa|sua|đổi|doi|thay|chỉnh|chinh|cập\s+nhật|cap\s+nhat)(?![A-Za-z0-9_])/.test(raw.replace(/chuyển\s+đổi|chuyen\s+doi/g, ' '));
      const directTransformSignal = /\b(change|replace|set|rename|convert|swap)\b/.test(raw)
        || hasMechanicalEditCue(raw)
        || /\bchange\s+.+\s+to\s+.+\b/.test(raw)
        // "đổi X thành Y" is the Vietnamese "change X to Y".
        || /(?<![A-Za-z0-9_])(?:đổi|doi|sửa|sua|đặt|dat)\s+[^\n,.;]{1,48}?\s+(?:thành|thanh|to)\s+/.test(raw);
      const smallFixSignal = /\b(adjust|tweak|patch|fix|modify|update|apply)\b/.test(raw) || vietnameseEditVerb;
      const buildSignal = /\b(build|create|add|implement|feature)\b/.test(raw)
        || /(?<![A-Za-z0-9_])(?:thêm|làm\s+thêm|tạo\s+mới|viết\s+thêm|bổ\s+sung|xây\s+dựng)(?![A-Za-z0-9_])/.test(raw);
      const mechanicalEdit = hasMechanicalEditCue(raw);
      const unknownCause = hasUnknownCauseCue(raw);
      // A bare "fix"/"bug"/"lỗi"/"timeout" makes the INTENT debug-specific, but only a diagnostic word or an
      // unknown-cause cue means the cause is unknown; "fix the sort order" names an obvious local defect.
      const diagnosticIntent = intentMode === 'debug-specific'
        && (unknownCause || !targetFile || (taskType === 'non-trivial' && !mechanicalEdit) || /\b(?:debug|triage|crash\w*|stack trace|exception|failing|failed|broken|flaky|investigate|root cause)\b/.test(raw));
      const debugSignal = diagnosticIntent || unknownCause || /\b(root cause|debug|triage|flaky|investigate|why)\b/.test(raw);
      const reviewSignal = intentMode === 'review-specific' || /\b(review|audit|verify|release readiness)\b/.test(raw);
      const failureSignal = !(mechanicalEdit && !unknownCause) && /\b(failing|failed|broken|error|crash|timeout|undefined|exception|eacces|trace)\b/.test(raw.replace(/\b(?:throw|raise|emit|reject|return|log|show|surface)(?:s|es|ing)?\s+(?:an?\s+|the\s+)?(?:[a-z-]+\s+){0,2}[a-z]*(?:error|exception)s?\b/g, ' '));
      const impactSignal = /\b(map impact|impact|blast radius|all affected|across (?:runtime|templates|helpers|adapters|mirrors)|affected adapters|affected mirrors|inspect impact)\b/.test(raw);
      const boundedEditSignal = /\b(one[- ]line|small|tiny|single|local|guard|log line|loading message|label)\b/.test(raw);
      const implementSignal = /\b(implement|apply|update|modify|add|create|ship|deliver|fix)\b/.test(raw)
        || vietnameseEditVerb
        || /\bchange\s+.+\s+to\s+.+\b/.test(raw);
      const explicitTarget = Boolean(targetFile);

      let editCertainty = 0;
      if (directTransformSignal) {
        editCertainty = 3;
      } else if (smallFixSignal) {
        editCertainty = 2;
      } else if (buildSignal) {
        editCertainty = 1;
      }

      let investigationNeed = 0;
      if (debugSignal) {
        investigationNeed = 3;
      } else if (failureSignal) {
        investigationNeed = 2;
      }

      let blastRadius = 0;
      if (sharedRisk) {
        blastRadius = 3;
      } else if (taskType === 'non-trivial' || taskType === 'shared-simple') {
        blastRadius = 2;
      } else if (!targetFile) {
        blastRadius = 1;
      }

      let verificationBurden = 1;
      if (reviewSignal || sharedRisk) {
        verificationBurden = 3;
      } else if (debugSignal || taskType === 'non-trivial') {
        verificationBurden = 2;
      }

      let ambiguity = 0;
      if (!targetFile) {
        ambiguity = 2;
      } else if (buildSignal && !directTransformSignal && !smallFixSignal) {
        ambiguity = 1;
      }

      return {
        editCertainty,
        investigationNeed,
        blastRadius,
        verificationBurden,
        ambiguity,
        sharedRisk,
        directTransformSignal,
        smallFixSignal,
        buildSignal,
        debugSignal,
        reviewSignal,
        failureSignal,
        impactSignal,
        boundedEditSignal,
        implementSignal,
        explicitTarget,
      };
    }

  function isInformationalPrompt({
    promptText = '',
    commandText = '',
    scores = null,
  } = {}) {
    if (String(commandText || '').trim()) return false;
    const raw = String(promptText || '').toLowerCase().trim();
    if (!raw) return false;
    const questionSignal = raw.includes('?')
      || /\b(what|how|when|which|where|who|is|are|does|do|did|can|could|would|should|will)\b/.test(raw)
      || /(là\s+(?:[^\s]+\s+){0,2}gì|thế nào|như thế nào|bao nhiêu|khi nào|bao giờ|lúc nào|ở đâu|nghĩa là|được không|không\b)/.test(raw);
    const strongQuestion = raw.includes('?')
      || /^(what|how|when|which|where|who|is|are|does|do|did|can|could|would|should|will)\b/.test(raw)
      || /(là\s+(?:[^\s]+\s+){0,2}gì|thế nào|như thế nào|bao nhiêu|khi nào|bao giờ|lúc nào|ở đâu)/.test(raw);
    const folded = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
    const politeAsk = /\b(?:giup|giuong|ho|dum)\b[^\n?,;]{0,60}\b(?:khong|không)\s*[?!.]?\s*$/.test(folded)
      || /\bcho\b[^\n?,;]{0,60}\b(?:khong|không)\s*[?!.]?\s*$/.test(folded);
    const consultShape = /(?:^|[.!;\n]\s*)(?:should|shall)\s+(?:i|we)\s+(?!(?:i|we)\s)/.test(folded)
      || /\b(?:co|có)\s+(?:nen|can|phai)\s+/.test(folded)
      || /\b(?:chua|duoc khong|dung khong|khong nhi|nhi|roi)\s*[.!?]*\s*$/.test(folded)
      || (!politeAsk && /\b(?:khong|không)\s*[?.!]?\s*$/.test(folded))
      || /\bchi\s+(?:hoi|tu\s+van|giai\s+thich|xem)\b/.test(folded);
      if (consultShape && hasMutationOrder({ promptText, commandText })) return false;
    if (scores) {
      if (!consultShape && (
        scores.implementSignal
        || scores.reviewSignal
        || scores.debugSignal
        || scores.impactSignal
        || scores.smallFixSignal
        || scores.directTransformSignal
      )) {
        return false;
      }
      if (scores.failureSignal && !strongQuestion && !consultShape) {
        return false;
      }
    }
    // chạy/tạo/cài are judged by the shared position rule (ambiguousVerbOrder), not by bare presence.
    const implementWords = /(?<![A-Za-z0-9_])(implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|sửa|thêm|xóa|đổi|thay thế|cập nhật|viết|build)(?![A-Za-z0-9_])/.test(softenEnglishNouns(raw))
      || ambiguousVerbOrder(raw);
    // A leading creative/refinement imperative ("Design a landing page ...", "Improve the workspace ...") is an order even when
    // a modal elsewhere in the prompt ("it should feel premium") looks like a question. Three copies - keep identical.
    if (!strongQuestion && !consultShape && /^(?:please\s+)?(?:design|redesign|improve|restyle|polish|revamp|rework|enhance)\b/.test(raw)) return false;
    if (implementWords && !consultShape) return false;
    const investigationWords = /\b(why|debug|triage|root cause|investigate|tại sao)\b/.test(raw);
    if (investigationWords && !consultShape) return false;
    if (raw.includes('lỗi') && !strongQuestion && !consultShape) return false;
    const reviewWords = /\b(review|audit|verify)\b/.test(raw);
    if (reviewWords && !consultShape) return false;
    return questionSignal || consultShape;
  }

  function isPureGreetingPrompt({ promptText = '', commandText = '', targetFile = null } = {}) {
    const raw = String(promptText ?? '').trim();
    if (!raw || String(commandText ?? '').trim() || targetFile) return false;
    if (raw.length > 64) return false;
    const tokens = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd')
      .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.length > 6) return false;
    const core = new Set([
      'hi', 'hello', 'hey', 'yo', 'chao', 'xin', 'good',
      'morning', 'afternoon', 'evening',
      'thanks', 'thank', 'cam', 'on', 'bye', 'tam', 'biet',
      // Bare acknowledgements ("ok", "có", "được rồi", "yes") are social turns, not work orders:
      // they must never mint a fresh implementation contract (3.4.81 audit).
      'ok', 'okay', 'oke', 'yes', 'yep', 'yeah', 'co', 'duoc', 'vang', 'da', 'u', 'uh', 'um', 'roi', 'dong', 'y',
    ]);
    const filler = new Set([
      'you', 'u', 'there', 'guys', 'everyone', 'all',
      'ban', 'cac', 'minh', 'moi', 'nguoi', 'nhe', 'nha', 'nhieu',
      'ok', 'okay', 'again', 'still',
    ]);
    let coreHit = false;
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      // Tone-folding makes "đóng" (close) and "đồng" (as in "đồng ý", agreed) the same token:
      // only the pair "dong y" is an acknowledgement; "đóng nhé" is an order to close something.
      if (token === 'dong' && tokens[i + 1] !== 'y') return false;
      if (core.has(token)) {
        coreHit = true;
      } else if (!filler.has(token)) {
        return false; // any non-greeting word means this is a task wearing a greeting
      }
    }
    return coreHit;
  }

  function hasAdvisoryOnlyAssertion({ promptText = '', commandText = '' } = {}) {
    // A standing owner policy about bugs in general is advisory: no defect is named, nothing to repro.
    if (!String(commandText || '').trim() && isStandingPolicyPrompt(promptText)) return true;
    const folded = `${promptText ?? ''}\n${commandText ?? ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd');
    const trimmed = folded.trim();
    if (!trimmed) return false;
    const advisoryAssertion = /\b(?:do\s+not|don't|dont)\s+(?:change|edit|fix|modify|alter|touch)\b/
      .test(trimmed)
      || /\bno\s+(?:changes?|edits?|updates?|modifications?)\b/.test(trimmed)
      || /\bkeep\s+[^\n.,;]{0,60}\b(?:unchanged|as\s+is|the\s+same|intact)\b/.test(trimmed)
      || /\badvisory\s+only\b/.test(trimmed)
      || /\bonly\s+(?:advis|ask|question|answer|explain|consult|report)/.test(trimmed)
      || /\bjust\s+(?:advis|ask|question|answer|explain|consult|report)/.test(trimmed)
      || /(?:^|[.,;\n]\s*)(?:should|shall)\s+(?:i|we|you)\b/.test(trimmed)
      || /\bgiu\s+nguyen\b/.test(trimmed)
      || /\bmuon\s+giu\b/.test(trimmed)
      || /\bkhong\s+(?:can\s+|muon\s+|phai\s+)?(?:sua|thay\s+doi|tao\s+thay\s+doi|edit|fix|chinh\s+sua|trien\s+khai|cap\s+nhat)\b/
        .test(trimmed)
      || /\bdung\s+(?:sua|thay\s+doi|edit|chinh)\b/.test(trimmed)
      || /\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi)\b/.test(trimmed)
      || /\bco\s+(?:can|nen)\s+sua\b/.test(trimmed)
      || /\bkhong\s+co\s+gi\s+(?:can|phai|de|dang|con)\s+(?:sua|thay\s+doi|lam|chinh|edit|fix)\b/.test(trimmed)
      || /\bnothing\s+(?:to\s+(?:fix|edit|change|update|modify|do)|needs?\s+(?:fixing|editing|changing|updating))\b/.test(trimmed)
      || /\bdang\s+(?:cho|doi)\b/.test(trimmed)
      || /\b(?:waiting|awaiting)\s+(?:for|on)\b/.test(trimmed)
      || /\bchua\s+(?:can|nen|phai)\s+(?:sua|thay\s+doi|lam|chinh|edit|fix)\b/.test(trimmed)
      || /\b(?:cho|doi)\s+(?:ket\s+qua|bao\s+cao|feedback|phe\s+duyet|duyet|phien\s+ban|ci|test|qas|review|build|deploy|approval|xong)\b/.test(trimmed);
    if (!advisoryAssertion) return false;
    const MUT_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh';
    const TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
    const WAIT_TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and|nhung|roi|then|later|sau\\s+do)\\s+[^.,;\\n]*?\\b(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
    const residue = trimmed
      .replace(/"[^"\n]*"|«[^»\n]*»/g, ' ')
      .replace(/\b(?:tao|lap|viet|create|make|write|draft|produce)\s+(?:cho\s+toi\s+)?(?:a\s+|an\s+|the\s+|1\s+|mot\s+)?(?:one\s+)?(?:structured\s+|forensic\s+|short\s+|brief\s+)?(?:plan|ke\s+hoach|phuong\s+an|lo\s+trinh|roadmap|bao\s+cao|report|danh\s+gia|assessment)\b/g, ' ')
      .replace(/\bwrite-evidence\b|\bverification-evidence\b|\bimpact-evidence\b|\broot-cause\b/g, ' ')
      .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
      .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
      .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
      .replace(new RegExp(`\\bwhether\\b[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])|[.,;\\n]|$)`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])(?:[^.,;\\n\u2014]*?(?:\\s*,\\s*(?:(?:or|and|nor|hay|hoac|va)\\s+)?|\\s+(?:or|nor|hay|hoac)\\s+)(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh|restart|manipulate|resume|push|merge|publish|touch|alter|reset|rollback|revert|commit|kill|release|tag)(?![A-Za-z0-9_]))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])(?:\\s*(?:,|,?\\s+(?:or|and|nor|hay|hoac|va))\\s*(?:(?:${MUT_VERBS})(?![A-Za-z0-9_])|(?:${MUT_VERBS})\\s))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
      .replace(new RegExp(`\\bgiu\\s+nguyen\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bmuon\\s+giu\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:khong|chua)\\s+(?!chi\\b)${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bdung\\s+${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bdang\\s+(?:cho|doi)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:waiting|awaiting)\\s+(?:for|on)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:cho|doi)\\s+(?:ket\\s+qua|bao\\s+cao|feedback|phe\\s+duyet|duyet|phien\\s+ban|ci|test|qas|review|build|deploy|approval|xong)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bnothing\\s+(?:to|needs?)\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bchua\\s+(?:can|nen|phai)\\s+${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:neu|if)\\s+${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:de|cho)\\s+${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:yeu\\s+cau|doi\\s+hoi|ep\\s+phai|bat\\s+buoc|bat\\s+phai)\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:demand(?:ed|s)?|require(?:d|s)?|forcing|forced|forcibly|must|has\\s+to|have\\s+to)\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?<!\\bvan\\s)(?:can|nen|phai|duoc)\\s+(?:duoc\\s+)?(?:sua|cau\\s+hinh|thay\\s+doi|cap\\s+nhat|edit|fix|config)\\b${TAIL}`, 'g'), ' ')
      .replace(/\bco\s+(?:can|nen)\s+sua\b[^.,;\n?]*/g, ' ')
      .replace(/(?:^|[.,;\n]\s*)(?:should|shall)\s+(?:i|we|you)\b[^.,;\n?]*/g, ' ')
      .replace(/\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi|can|la)\b[^.,;\n]*/g, ' ')
      .replace(/\b(?:just|only|simply)\s+(?:advis\w*|asking?|a\s+question|answering?|explaining?|consulting|reporting)\b[^.,;\n]*/g, ' ')
      .replace(/\badvisory\s+only\b[^.,;\n]*/g, ' ')
      .replace(new RegExp(`\\bkeep\\s+[^\\n.,;]{0,60}\\b(?:unchanged|as\\s+is|the\\s+same|intact)\\b${TAIL}`, 'g'), ' ');
    const mutationOrder = /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![A-Za-z0-9_])/.test(residue);
    return !mutationOrder;
  }

  // Tone-folding turns unrelated Vietnamese words into mutation verbs: "cái" (this/thing) -> cai (cài),
  // "chính" (main/exactly) -> chinh (chỉnh), "Việt" -> viet (viết), "đợi/đời/đối/đội/đôi/đói" -> doi (đổi),
  // "cháy/chảy" -> chay (chạy), "sữa" -> sua (sửa), "thèm" -> them (thêm). Mask the toned non-verbs BEFORE
  // folding, so "Cái này là gì, tại sao…" is not read as an install order (3.4.81 telemetry audit).
  function maskTonedNonVerbs(text = '') {
    return String(text ?? '').normalize('NFC')
      .replace(/(?<![\p{L}\p{N}_])(?:cái|cải|cãi|chính|việt|cháy|chảy|đợi|đời|đối|đội|đôi|đói|sữa|thèm)(?![\p{L}\p{N}_])/giu, ' _ ');
  }
  // Position rule for the closed set of verbs that tone-fold onto an order verb but are ordinary
  // aspect/nominal words in progress talk: ch\u1ea1y (run / is running), t\u1ea1o (create / the creation of),
  // c\u1ea3i/c\u00e0i (improve / install). Input is folded (accent-free, lowercase) text. A verb is an ORDER when it
  // has an object or an imperative particle; it is NOT an order after a nominaliser/preposition/copula/
  // aspect marker (PREV = cua, viec, su, khi, dang) or when only a stative/degree complement follows
  // (co ve + lau, mai, hoai, cham, nhanh, xong, roi, duoc, qua, rat, hoi, ne, then end of clause or a conjunction).
  // Imperative particles (di, luon, ngay, giup, gium, ho, nhe) within 3 tokens always keep it an order.
  // Non-orders become " _ "; orders are untouched. English: a mutation word right after a determiner/possessive is
  // a noun ("the build"), unless a light verb stands before the determiner ("do the build", "finish that update").
  // Destructive verbs (x\u00f3a, delete, drop, reset) are deliberately not in this set.
  // Three copies (taskRouting.js, route-task.mjs, skill-router.sh) \u2014 keep them identical.
  function softenEnglishNouns(text = '') {
    return String(text).replace(/(?<!\b(?:do|does|doing|perform|finish|complete|handle|start|get|try)\s+)\b(the|a|an|any|this|that|these|those|my|our|your|its|their|his|her)\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|rename|change|write|build|make|install|run|deploy|execute|edit)\b/gi, '$1 _ ');
  }
  function softenAmbiguousVerbs(folded = '') {
    const PREV = new Set(['cua', 'viec', 'su', 'khi', 'dang']);
    const PARTICLE = new Set(['di', 'luon', 'ngay', 'giup', 'gium', 'ho', 'nhe']);
    const COMPLEMENT = new Set(['lau', 'mai', 'hoai', 'cham', 'nhanh', 'xong', 'roi', 'duoc', 'qua', 'rat', 'hoi', 'ne']);
    const CONJ = new Set(['ma', 'nhung', 'va', 'thi', 'hay', 'nen', 'khong', 'chua', 'but', 'and', 'so']);
    // Each occurrence is judged on its own (a clause can hold several: "tạo ra Ukit là cải tiến ...").
    // English: a mutation token right after a determiner/possessive is a noun ("the build", "my fix"), never an
    // order. Only that token is softened, so "run the build" / "fix the build" still order through the verb.
    // delete/remove are never softened.
    return softenEnglishNouns(folded).replace(/\b(chay|tao|cai)\b/g, (match, verb, offset, whole) => {
      const prev = whole.slice(0, offset).trimEnd().split(/\s+/).pop() || '';
      const tokens = (whole.slice(offset + match.length).split(/[.,;!?\n]/)[0] || '').split(/\s+/).filter(Boolean);
      if (tokens.slice(0, 3).some((token) => PARTICLE.has(token))) return match;
      if (PREV.has(prev)) return ' _ ';
      let index = 0;
      let consumed = 0;
      while (index < tokens.length) {
        if (tokens[index] === 'co' && tokens[index + 1] === 've') { index += 2; consumed += 1; continue; }
        if (COMPLEMENT.has(tokens[index])) { index += 1; consumed += 1; continue; }
        break;
      }
      if (consumed > 0 && (index >= tokens.length || CONJ.has(tokens[index]))) return ' _ ';
      return match;
    });
  }
  // The shared predicate: does any ambiguous verb in this text still stand as an order?
  function ambiguousVerbOrder(text = '') {
    const folded = maskTonedNonVerbs(text).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/g, 'd');
    return /\b(?:chay|tao|cai)\b/.test(softenAmbiguousVerbs(folded));
  }
  function hasMutationOrder({ promptText = '', commandText = '' } = {}) {
    const folded = `${publicationScope(maskTonedNonVerbs(promptText)).text}\n${commandText ?? ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd');
    const trimmed = softenAmbiguousVerbs(folded.trim());
    if (!trimmed) return false;
    if (ordersPublication(promptText)) return true;
    if (!String(commandText ?? '').trim() && (declaredReadOnly(promptText, classifyTaskSemantics({ promptText }).releasePolicy)
      || classifyTaskSemantics({ promptText }).verificationOnly === true)) return false;
    if (/^(?:we\s+need|i\s+want|can)\s+(?:a\s+|an\s+|mot\s+)?[^.;\n]*\b(?:feature|flag|option|tinh nang)\b/.test(trimmed)) return true;
    const MUT_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh';
    const TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
    const WAIT_TAIL = '[^.,;\\n]*?(?=\\s+(?:va|and|nhung|roi|then|later|sau\\s+do)\\s+[^.,;\\n]*?\\b(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])|[.,;]|\\s*$)';
    const residue = neutralizeNonOrders(trimmed)
      .replace(/"[^"\n]*"|«[^»\n]*»/g, ' ')
      .replace(/\b(?:tao|lap|viet|create|make|write|draft|produce)\s+(?:cho\s+toi\s+)?(?:a\s+|an\s+|the\s+|1\s+|mot\s+)?(?:one\s+)?(?:structured\s+|forensic\s+|short\s+|brief\s+)?(?:plan|ke\s+hoach|phuong\s+an|lo\s+trinh|roadmap|bao\s+cao|report|danh\s+gia|assessment)\b/g, ' ')
      .replace(/(?<![a-z0-9_])(?:da|vua)\s+(?:duoc\s+)?(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![a-z0-9_])/g, ' ')
      .replace(/\bwrite-evidence\b|\bverification-evidence\b|\bimpact-evidence\b|\broot-cause\b/g, ' ')
      .replace(/\bwrite\s*\/\s*verification\b|\bverification\s*\/\s*write\b|\bwrite\s+(?:or|and)\s+verification\b/g, ' ')
      .replace(/\b(?:state|status)\s+changes?\b/g, ' ')
      .replace(/\b(?:proposed|suggested|recommended|minimal|each|the|an?|any|that|this|no|which|exact|smallest|possible)\s+fix(?:es)?\b/g, ' ')
      .replace(new RegExp(`\\bwhether\\b[^.,;\\n]*?(?=\\s+(?:va|and)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])|[.,;\\n]|$)`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh)(?![A-Za-z0-9_])(?:[^.,;\\n\u2014]*?(?:\\s*,\\s*(?:(?:or|and|nor|hay|hoac|va)\\s+)?|\\s+(?:or|nor|hay|hoac)\\s+)(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh|restart|manipulate|resume|push|merge|publish|touch|alter|reset|rollback|revert|commit|kill|release|tag)(?![A-Za-z0-9_]))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
    .replace(new RegExp(`\\b(?:do\\s+not|don't|dont|must\\s+not|never|not|khong(?:\\s+duoc)?|tuyet\\s+doi\\s+khong)\\s+(?:${MUT_VERBS})(?![A-Za-z0-9_])(?:\\s*(?:,|,?\\s+(?:or|and|nor|hay|hoac|va))\\s*(?:(?:${MUT_VERBS})(?![A-Za-z0-9_])|(?:${MUT_VERBS})\\s))*[^.,;\\n\u2014]*?(?=\\s+(?:va|and|then|roi|nhung|but)\\s|[.,;\u2014\\n]|\\s*$)`, 'g'), ' ')
      .replace(new RegExp(`\\bgiu\\s+nguyen\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bmuon\\s+giu\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:khong|chua)\\s+(?!chi\\b)${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bdung\\s+${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bdang\\s+(?:cho|doi)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:waiting|awaiting)\\s+(?:for|on)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:cho|doi)\\s+(?:ket\\s+qua|bao\\s+cao|feedback|phe\\s+duyet|duyet|phien\\s+ban|ci|test|qas|review|build|deploy|approval|xong)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bnothing\\s+(?:to|needs?)\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\bchua\\s+(?:can|nen|phai)\\s+${WAIT_TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:neu|if)\\s+${TAIL}`, 'g'), ' ')
.replace(/\bdoi\s+chieu\b/g, ' ')
    // Field telemetry (3.4.81 audit): words that fold onto a mutation verb but name no order.
    // "chưa được cấp quyền cập nhật" / "no permission to update" reports a missing permission (read-only
    // banners); "gì thêm [nữa]" / "thêm nữa không" mean "anything else", never the verb "add".
    .replace(/\b(?:(?:chua|khong)\s+(?:duoc\s+)?(?:cap\s+|co\s+)?quyen|(?:no|not\s+have|without|lacks?)\s+permission\s+to)\s+(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![a-z0-9_])/g, ' ')
    .replace(/(?<=\b(?:con|co)\b[^.?!,;:\n]{0,40})\b(?:gi|nao)\s+them(?:\s+nua)?(?:\s+(?:khong|ko))?\s*(?=[?.!,;:\n]|$)|\bthem\s+nua\s+(?:khong|ko)\s*(?=[?.!\n]|$)/g, ' ')
      .replace(new RegExp(`\\bchua\\s+(?:sua|fix|implement|trien\\s+khai|viet|thay\\s+doi)\\b${WAIT_TAIL}`, 'g'), ' ')
      .replace(/\bhow\s+(?:we|i|you|they)\s+(?:would|will|could|should|might)\b[^.,;\n?]*/g, ' ')
      .replace(/\b(?:would|will|could|might)\s+later\b[^.,;\n?]*/g, ' ')
      .replace(/\b(?:r\d+|round\s*\d+)\s+onward\b[^\n]*/g, ' ')
      .replace(/\bfix\s+strategy\b[^\n]*/g, ' ')
      // C85-019b: a "khi <subject> <verb>" when-clause is temporal context —
      .replace(new RegExp(`\\bkhi\\s+(?:toi|ta|ban|no|anh|chi|he|she|we)\\s+[^.,;\\n?]*?(?=\\s+(?:va|and)\\b|\\s*$)`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:de|cho)\\s+${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:yeu\\s+cau|doi\\s+hoi|ep\\s+phai|bat\\s+buoc|bat\\s+phai)\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?:demand(?:ed|s)?|require(?:d|s)?|forcing|forced|forcibly|must|has\\s+to|have\\s+to)\\b${TAIL}`, 'g'), ' ')
      .replace(new RegExp(`\\b(?<!\\bvan\\s)(?:can|nen|phai|duoc)\\s+(?:duoc\\s+)?(?:sua|cau\\s+hinh|thay\\s+doi|cap\\s+nhat|edit|fix|config)\\b${TAIL}`, 'g'), ' ')
      .replace(/\bco\s+(?:can|nen)\s+sua\b[^.,;\n?]*/g, ' ')
      .replace(/(?:^|[.,;\n]\s*)(?:should|shall)\s+(?:i|we|you)\b[^.,;\n?]*/g, ' ')
      .replace(/\bchi\s+(?:tu\s+van|hoi|giai\s+thich|xem|la\s+cau\s+hoi|can|la)\b[^.,;\n]*/g, ' ')
      .replace(/\b(?:just|only|simply)\s+(?:advis\w*|asking?|a\s+question|answering?|explaining?|consulting|reporting)\b[^.,;\n]*/g, ' ')
      .replace(/\badvisory\s+only\b[^.,;\n]*/g, ' ')
      .replace(new RegExp(`\\bkeep\\s+[^\\n.,;]{0,60}\\b(?:unchanged|as\\s+is|the\\s+same|intact)\\b${TAIL}`, 'g'), ' ')
      // English: "<modal> I/we <verb>" (should I fix). Vietnamese: S-V-order
      // status questions — "<verb> … (chưa|được không|rồi|nhỉ)?" means "has
      .replace(/\b(?<!\b(?:which|what|how)\s[^.,;?]{0,30})(?:should|shall)\s+(?:i|we)\s+[^\n?]*[?]?/g, ' ')
      .replace(/[^\n.,;?]{0,80}\b(?:chua|duoc khong|dung khong|khong nhi|nhi|roi|a)\s*[?]?\s*$/g, ' ')
      .replace(/^(?!.*\b(?:giup|giuong|cho|ho|dum)\b)[^\n.,;?]{0,80}\b(?:khong|không)\s*[?]?\s*$/g, ' ')
      .replace(/\b(?:co|có)\s+(?:nen|can|phai)\s+[^\n?]*[?]?/g, ' ');
    return /(?<![A-Za-z0-9_])(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\s+the|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh)(?![A-Za-z0-9_])/.test(residue)
      // The canonical engine is the authority on additive/imperative change orders (bo sung, bat buoc them ...)
      // that the residue stripping above treats as obligation prose; the copies must not disagree.
      || ordersAdditiveChange(promptText);
  }

  // <advisor-intent:begin>
  // FR-004: an advisor/reference/replan request hands over a document or roadmap
  // and wants a plan back (the advisor-plan route). Deterministic, no I/O.
  // Every kind needs plan/document context, so "advisory lock", "hang-advisory",
  // a "legal advisor" label or "replan the SQL index" stay null. Three copies
  // (taskRouting.js, route-task.mjs, skill-router.sh) — keep them identical.
  function classifyAdvisorRequest({ promptText = '', commandText = '' } = {}) {
    const folded = `${promptText ?? ''}\n${commandText ?? ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd')
      .trim();
    if (!folded) return null;
    // A prompt that opens with a bug-fix/edit verb is a code change, not a plan request.
    if (/^(?:please\s+|pls\s+)?(?:fix|debug|rename|remove|delete|refactor|edit|sua\s+loi|xoa|doi\s+ten)(?![a-z0-9_])/.test(folded)) return null;
    const text = folded.replace(/\b(?:legal|financial|tax|investment|academic|career|mortgage)\s+advisors?\b/g, ' ');
    const PLAN = '(?:plans?|planning|ke\\s+hoach|phuong\\s+an|lo\\s+trinh|roadmaps?|blueprints?|specs?)';
    const hasPlan = new RegExp(`\\b${PLAN}\\b`).test(text);
    const hasDoc = /\b(?:tai\s+lieu|documents?|docs?|feedback|gop\s+y)\b|\.md\b/.test(text);
    const replanToken = /\bre-?plan(?:ning|ned)?\b/;
    if ((replanToken.test(text)
        && new RegExp(`\\b(?:advisors?|feedback|gop\\s+y|reference|handoff(?:-create)?|backlog|${PLAN})\\b`).test(text.replace(replanToken, ' ')))
      || /\b(?:lap|len|vach|xay\s+dung)\s+lai\s+(?:ke\s+hoach|plan|phuong\s+an|lo\s+trinh|roadmap)\b/.test(text)
      || /\b(?:revise|rework|redo|rewrite)\s+(?:(?:the|this|my|our|that)\s+)?(?:plan|roadmap)\b/.test(text)) {
      return 'replan';
    }
    // An explicit "plan this task" order stands on its own; the document kinds below
    // are gated so an implementation order that merely mentions a plan, spec, doc or
    // advisor ("implement the plan from the spec") stays null. Plan-making verbs
    // ("create a plan", "handoff-create") are not implementation orders.
    if (/\bplan\s+(?:this|these|the\s+following)\s+(?:task|tasks|work|request|feature)\b/.test(text)
      || /\b(?:lap|len)\s+ke\s+hoach\s+cho\s+(?:(?:task|viec|yeu\s+cau)\s+nay|task|viec|tinh\s+nang|yeu\s+cau|feature)\b/.test(text)) {
      return 'advisor';
    }
    const orderText = text
      .replace(/\bhandoff-create\b/g, ' handoff ')
      .replace(/\b(?:create|build|make|write|draft|produce|generate|tao|viet|soan|lap)\s+(?:(?:a|an|the|me|my|our|one|new|detailed|full|giup|cho|toi|ra)\s+){0,3}(?:plans?|roadmaps?|blueprints?|specs?|ke\s+hoach|phuong\s+an|lo\s+trinh)\b/g, ' ');
    if (hasMutationOrder({ promptText: orderText })) return null;
    if ((/\badvisors?\b/.test(text) && (hasPlan || hasDoc || /\bhandoff-create\b/.test(text)))
      || (/\b(?:tu|co)\s+van\b(?!\s+de\b)/.test(text) && (hasPlan || /\btai\s+lieu\b|\bhandoff-create\b/.test(text)))
      || (/\bhandoff-create\b/.test(text) && (hasPlan || hasDoc))) {
      return 'advisor';
    }
    if (/\breference\s+(?:docs?|documents?|roadmaps?|plans?|specs?|material|brief)\b/.test(text)
      || /\b(?:roadmap|plan|spec|document|doc)\s+(?:as|for)\s+(?:a\s+|the\s+)?reference\b/.test(text)
      || (/\btai\s+lieu\s+tham\s+khao\b/.test(text) && hasPlan)
      || /\b(?:plan|ke\s+hoach)\b[^.\n]{0,40}\b(?:from|based\s+on|according\s+to|theo|dua\s+(?:tren|vao))\s+(?:(?:this|the|a|nay)\s+)?(?:roadmap|spec|brief|document|doc|tai\s+lieu)\b/.test(text)) {
      return 'reference';
    }
    return null;
  }
  // <advisor-intent:end>

  // USER-REPORTED (2026-10-01): "chỉ lên plan cho tôi" / "just plan it" asks
  // for a plan and nothing more — the deliverable is a document in the reply,
  // not a mutation. mutationOrder=false alone does NOT cover these: they name
  // files and future work, so the router lands them on local-build/local-fix,
  // mints write debt, and the gate forces an implement the user never asked
  // for. Plan-only = explicit plan-request signal AND no surviving mutation
  // order ("lên plan rồi sửa luôn" is an implement request, not plan-only).
  function isPlanOnlyRequest({ promptText = '', commandText = '' } = {}) {
    const folded = `${promptText ?? ''}\n${commandText ?? ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd');
    const trimmed = folded.trim();
    if (!trimmed) return false;
    const planSignal =
      /\b(?:chi|just|only)\s+(?:len|lap|vach|lam)\b[^.,;\n]{0,40}\b(?:plan|ke\s+hoach|phuong\s+an|lo\s+trinh|roadmap|blueprint)\b/.test(trimmed)
      || /\b(?:len|lap|vach|de\s+xuat|draft)\s+(?:ke\s+hoach|plan|phuong\s+an|lo\s+trinh|roadmap)\b/.test(trimmed)
      || /\b(?:plan|planning)\s+(?:only|first|mode)\b/.test(trimmed)
      || /\b(?:chi|just|only)\s+(?:tao|create|make|write|draft)\s+(?:a\s+|an\s+|1\s+|mot\s+)?(?:plan|ke\s+hoach|phuong\s+an|roadmap)\b/.test(trimmed)
      || /\b(?:ke\s+hoach|plan|phuong\s+an|lo\s+trinh|roadmap)\b[^.,;\n]{0,40}\b(?:khong|chua|khong\s+can)\s+(?:implement|code|thuc\s+hien|thuc\s+thi|sua|lam|build|viet)\b/.test(trimmed)
      || (/\b(?:khong|chua|dung)\s+(?:implement|code|thuc\s+hien|thuc\s+thi|sua|lam|viet\s+code)\b/.test(trimmed)
        && /\b(?:plan|ke\s+hoach|phuong\s+an|roadmap)\b/.test(trimmed));
    if (!planSignal) return false;
    return !hasMutationOrder({ promptText, commandText });
  }

  function deriveExecutionMode({
    promptText = '',
    commandText = '',
    targetFile = null,
    intentMode = null,
    executionScores = {},
    executionCandidates = null,
    signalText = '',
  } = {}) {
    const raw = `${promptText || ''}\n${commandText || ''}`.toLowerCase();
    const signalRaw = `${raw}\n${String(signalText || '').toLowerCase()}`;
    const scores = executionScores;
    const candidates = executionCandidates ?? buildExecutionModeCandidates({
      promptText,
      commandText,
      targetFile,
      intentMode,
      executionScores,
    });
    const explicitReviewLead = /\b(review this|audit this|review\b.*\brelease readiness|verify\b.*\brelease readiness)\b/.test(raw);
    const strongImpactLead = scores.sharedRisk
      && (scores.impactSignal || /\b(check all affected|map all affected|across all affected)\b/.test(raw));
    const boundedLocalBuildCandidate = scores.buildSignal && scores.boundedEditSignal && scores.explicitTarget && !scores.sharedRisk;
    const releaseVerificationContinuation = /\b(?:pending\s+diff[- ]review|self-install|verify\s+(?:consistency|release)|release\s+(?:verification|readiness))\b/.test(raw)
      && /\b(?:release|tag|publish|push|report)\b/.test(raw);
    // A bare delivery command ("push this to git", "đẩy bộ này lên git") performs no
    // repository mutation the ledger could ever receipt. With no edit/review/debug/
    // build signal present, routing it to an investigation lane fabricates write debt
    // and the completion gate then demands an edit that cannot exist. Delivery-only
    // requests carry no completion contract instead.
    const deliveryWordSignal = /\bgit\s+push\b/.test(signalRaw)
      || /\bpush\b[^\n]{0,60}\b(?:git|github|gitlab|remote|origin|repo)\b/.test(signalRaw)
      || /\b(?:git|github|gitlab|remote|origin|repo)\b[^\n]{0,60}\bpush\b/.test(signalRaw)
      || /\bday\b(?:\s+\S+){0,3}?\s+len\b/.test(signalRaw);
    const deliveryOnlySignal = deliveryWordSignal
      && scores.editCertainty === 0
      && !scores.implementSignal
      && !scores.reviewSignal
      && !scores.debugSignal
      && !scores.failureSignal
      && !scores.impactSignal
      && !scores.buildSignal
      && !scores.directTransformSignal
      && !scores.smallFixSignal
      && !scores.sharedRisk
      && !targetFile;

    // Analysis-first requests ("what would that touch", "which callers break if …", an upgrade plan to
    // enumerate fallout) ask for an impact map, not an answer and not an edit. They are read-only questions
    // by shape, so this precedes the informational gate; an order to actually edit (hasMutationOrder) wins.
    const impactAnalysisAsk = hasImpactAnalysisCue(`${promptText || ''}\n${commandText || ''}`)
      && !(hasMutationOrder({ promptText, commandText }) && !/\b(?:plan|list|map|which|what|liet\s+ke|ke\s+hoach|anh\s+huong|kiem\s+tra)\b/.test(foldLaneText(promptText)));
    if (impactAnalysisAsk) {
      return 'map-impact';
    }

    // A release/ship order (bump + publish, cut the release, push the tag, verify before shipping) is
    // review-release unless it is phrased as a how/where question. A bare "push to git" stays delivery-only.
    const releaseOrder = hasReleaseOrderCue(`${promptText || ''}\n${commandText || ''}`)
      && !/^(?:what|how|which|when|where|who|lam sao|the nao|nhu the nao|vi sao|tai sao|khi nao|bao gio|o dau)\b/.test(foldLaneText(String(promptText || '').trim()))
      && !/\?\s*$/.test(String(promptText || '').trim());
    if (releaseOrder) {
      return 'review-release';
    }

    if (isInformationalPrompt({ promptText, commandText, scores })) {
      return 'informational';
    }

    if (hasAdvisoryOnlyAssertion({ promptText, commandText })) {
      return 'informational';
    }

    if (
      releaseVerificationContinuation
      || ((intentMode === 'review-specific' || explicitReviewLead) && !scores.implementSignal)
    ) {
      return 'review-release';
    }

    const trimmedPromptText = String(promptText || '').trim();
    const foldedPromptText = trimmedPromptText
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd');
    const leadingInterrogative = /^(?:what|how|which|when|where|who)\b/.test(foldedPromptText)
      || /^(?:lam sao|the nao|nhu the nao|nhu nao|vi sao|tai sao|khi nao|bao gio|bao nhieu|o dau|phai lam gi|lam gi|lam cach nao)\b/.test(foldedPromptText);
    const questionShapedPrompt = /\?\s*$/.test(trimmedPromptText)
      || leadingInterrogative
      || /\b(?:la gi|duoc khong)\s*$/.test(foldedPromptText)
      // Field telemetry (3.4.81 audit): a what-is question mid-prompt ("… là gì, …") and a leading
      // explanation request ("giải thích …", "explain …") ask for an answer. Both still pass the
      // hasMutationOrder/targetFile veto below, so "giải thích rồi sửa luôn" stays an order.
      || /\bla gi\s*(?:[,.?!;:\n]|$)/.test(foldedPromptText)
      || /^(?:hay\s+|vui\s+long\s+|lam\s+on\s+|please\s+)?(?:giai\s+thich|explain)\b/.test(foldedPromptText)
      || /\b(?:chua|duoc khong|dung khong|khong nhi|khong|nhi)\s*[.!?]*\s*$/.test(foldedPromptText);
    // it with hasMutationOrder keeps "sửa file cho tôi?" mutating while
    // "lỗi này chưa nhỉ" / "should I fix the hook?" consult. A targetFile
    // still vetoes.
    const consultationOnlySignal = questionShapedPrompt
      && !hasMutationOrder({ promptText, commandText })
      && !targetFile;
    
    if (deliveryOnlySignal || consultationOnlySignal) {
      return 'informational';
    }

    if (strongImpactLead || (scores.blastRadius >= 3 && (scores.ambiguity >= 2 || scores.investigationNeed >= 2))) {
      return 'map-impact';
    }

    if (scores.sharedRisk && scores.failureSignal && scores.investigationNeed >= 2 && !scores.impactSignal) {
      return 'shared-edit';
    }

    if (scores.blastRadius >= 3 || scores.sharedRisk) {
      return 'shared-edit';
    }

    if (scores.investigationNeed >= 3 || (scores.failureSignal && scores.investigationNeed >= 2)) {
      return 'find-cause';
    }

    if (scores.directTransformSignal && !scores.explicitTarget && scores.investigationNeed === 0 && !scores.sharedRisk) {
      return 'local-build';
    }

    if (
      scores.editCertainty >= 3
      && scores.ambiguity <= 1
      && scores.blastRadius === 0
      && scores.verificationBurden <= 1
    ) {
      return 'tiny-fix';
    }

    if (boundedLocalBuildCandidate && scores.investigationNeed === 0) {
      // A small NEW thing (build/add with no fix/edit verb) is a local-build; a bounded tweak stays local-fix.
      return scores.smallFixSignal || scores.directTransformSignal || /\b(?:one[- ]line|guard|log line|loading message|label)\b/.test(raw) ? 'local-fix' : 'local-build';
    }
    if (
      /\b(build|create|add|implement|feature|summary card)\b/.test(raw)
      && scores.investigationNeed === 0
      && scores.blastRadius < 3
      && !scores.boundedEditSignal
    ) {
      return 'local-build';
    }

    if (scores.editCertainty >= 2 && scores.investigationNeed === 0 && scores.blastRadius === 0) {
      return 'local-fix';
    }

    return applySafeUpwardBias(candidates, 'local-build');
  }

  function buildExecutionModeCandidates({
    promptText = '',
    commandText = '',
    targetFile = null,
    intentMode = null,
    executionScores = {},
  } = {}) {
    const scores = executionScores;
    const raw = `${promptText || ''}\n${commandText || ''}`.toLowerCase();
    const explicitReviewLead = (intentMode === 'review-specific' || /\b(review this|audit this|review\b.*\brelease readiness|verify\b.*\brelease readiness)\b/.test(raw))
      && !scores.implementSignal;

    const modeScores = {
      'tiny-fix': (
        (scores.editCertainty * 4)
        + (scores.directTransformSignal ? 4 : 0)
        + (scores.explicitTarget ? 1 : 0)
        - (scores.failureSignal ? 4 : 0)
        - (scores.blastRadius * 4)
        - (scores.ambiguity * 2)
      ),
      'local-fix': (
        (scores.editCertainty * 3)
        + (scores.boundedEditSignal ? 3 : 0)
        + (scores.explicitTarget ? 1 : 0)
        - (scores.failureSignal ? 2 : 0)
        - (scores.blastRadius * 4)
      ),
      'local-build': (
        (scores.buildSignal ? 6 : 0)
        + (scores.editCertainty * 1)
        + (scores.explicitTarget ? 1 : 0)
        - (scores.boundedEditSignal ? 3 : 0)
        - (scores.failureSignal ? 3 : 0)
        - (scores.blastRadius * 4)
      ),
      'find-cause': (
        (scores.investigationNeed * 4)
        + (scores.failureSignal ? 3 : 0)
        + (scores.debugSignal ? 2 : 0)
        - (scores.blastRadius >= 3 ? 1 : 0)
      ),
      'shared-edit': (
        (scores.sharedRisk ? 8 : 0)
        + (scores.editCertainty * 1)
        + (scores.buildSignal ? 1 : 0)
        - (scores.impactSignal ? 2 : 0)
      ),
      'map-impact': (
        (scores.sharedRisk ? 7 : 0)
        + (scores.impactSignal ? 5 : -5)
        + (scores.ambiguity * 2)
        + scores.investigationNeed
      ),
      'review-release': (
        (explicitReviewLead ? 10 : 0)
        + (scores.reviewSignal ? 3 : 0)
        - (scores.implementSignal ? 5 : 0)
      ),
    };

    return Object.entries(modeScores)
      .map(([mode, score]) => ({ mode, score }))
      .sort((a, b) => b.score - a.score || executionModeRank(a.mode) - executionModeRank(b.mode));
  }

  function applySafeUpwardBias(candidates = [], fallbackMode = 'local-build') {
    const [topCandidate, competingCandidate] = candidates;
    if (!topCandidate) {
      return fallbackMode;
    }

    if (!competingCandidate) {
      return topCandidate.mode;
    }

    const scoreGap = Number(topCandidate.score ?? 0) - Number(competingCandidate.score ?? 0);
    const rankGap = executionModeRank(competingCandidate.mode) - executionModeRank(topCandidate.mode);
    if (scoreGap <= 1 && rankGap === 1) {
      return competingCandidate.mode;
    }

    return topCandidate.mode;
  }

  function executionModeRank(mode = '') {
    const index = EXECUTION_MODE_ORDER.indexOf(mode);
    return index >= 0 ? index : EXECUTION_MODE_ORDER.length;
  }

  function buildApproachSelectorResult({
    executionMode = null,
    executionScores = null,
    executionCandidates = null,
  } = {}) {
    if (!executionMode) {
      return null;
    }

    const executionContract = buildExecutionContract(executionMode);
    const policyByMode = CONTRACT_RISK_PROFILES;
    const selectedPolicy = policyByMode[executionMode] ?? {
      riskLevel: 'local',
      contextPolicy: 'bounded-local',
    };

    return {
      executionMode,
      executionScores: executionScores ? { ...executionScores } : null,
      riskLevel: selectedPolicy.riskLevel,
      contextPolicy: selectedPolicy.contextPolicy,
      verificationPolicy: executionContract?.verificationPolicy ?? null,
      completionRule: executionContract?.completionRule ?? null,
      competingMode: executionCandidates?.[1]?.mode ?? null,
      competingScoreGap: executionCandidates?.length >= 2
        ? Number(executionCandidates[0]?.score ?? 0) - Number(executionCandidates[1]?.score ?? 0)
        : null,
      candidateModes: (executionCandidates ?? []).slice(0, 3).map((entry) => ({
        mode: entry.mode,
        score: entry.score,
      })),
    };
  }

  function buildCompletionState({ executionMode = null, verificationRecommendation = null, executionContract = null } = {}) {
    if (!executionMode || executionMode === 'informational') {
      return null;
    }

    const contract = executionContract || buildExecutionContract(executionMode);
    const missingEvidence = [...(contract?.completionEvidence ?? [])];
    const requiresVerification = missingEvidence.includes('verification-evidence');
    if (
      requiresVerification
      && verificationRecommendation
      && !(verificationRecommendation.commands?.length || verificationRecommendation.fallbackCommands?.length)
    ) {
      missingEvidence.push('verification-plan');
    }

    let reason = 'completion evidence is still required';
    if (['tiny-fix', 'local-fix', 'local-build', 'shared-edit'].includes(executionMode)) {
      reason = 'implement request has not produced an edit yet';
    } else if (executionMode === 'review-release') {
      reason = 'review/release evidence is still required before final claim';
    } else if (executionMode === 'map-impact') {
      reason = 'impact evidence is still required before safe completion claim';
    }

    return {
      claimAllowed: false,
      missingEvidence,
      reason,
    };
  }

  function buildContinuationState({
    nextActionType = null,
    completionState = null,
  } = {}) {
    const reasons = [];
    const missingEvidence = unique(completionState?.missingEvidence ?? []);

    if (nextActionType === 'pull-indexed-context') {
      reasons.push('pending-bounded-context');
    }

    if (nextActionType === 'read-skill-instructions') {
      reasons.push('pending-skill-read');
    }

    if (missingEvidence.includes('write-evidence')) {
      reasons.push('missing-write-evidence');
    }

    if (missingEvidence.includes('verification-evidence') || missingEvidence.includes('verification-plan')) {
      reasons.push('missing-verification-evidence');
    }

    if (missingEvidence.includes('impact-evidence')) {
      reasons.push('missing-impact-evidence');
    }

    const nextMilestone = reasons.includes('pending-bounded-context')
      ? 'complete-bounded-context-then-continue'
      : (
        reasons.includes('missing-write-evidence')
          ? 'produce-write-evidence'
          : (
            reasons.includes('missing-verification-evidence')
              ? 'produce-verification-evidence'
              : (
                reasons.includes('missing-impact-evidence')
                  ? 'produce-impact-evidence'
                  : null
              )
          )
      );

    return {
      required: reasons.length > 0,
      reasons,
      doneLanguageBlocked: reasons.length > 0,
      stopAllowedOnlyFor: reasons.length > 0 ? ['real-blocker'] : [],
      nextMilestone,
      repeatCount: reasons.length > 0 ? 1 : 0,
      stuckRisk: null,
      rescueMode: null,
      wideningBlocked: false,
      milestonePriority: reasons.length > 0 ? 'normal' : null,
    };
  }

  function advanceContinuationState(continuationState = null, previousContinuationState = null) {
    if (!continuationState || typeof continuationState !== 'object') {
      return continuationState;
    }

    if (!continuationState.required) {
      return {
        ...continuationState,
        repeatCount: 0,
        stuckRisk: null,
        rescueMode: null,
        wideningBlocked: false,
        milestonePriority: null,
      };
    }

    const currentReasons = unique(continuationState.reasons ?? []);
    const previousReasons = unique(previousContinuationState?.reasons ?? []);
    const sameMilestone = Boolean(
      previousContinuationState?.required
      && continuationState.nextMilestone
      && previousContinuationState.nextMilestone === continuationState.nextMilestone
      && JSON.stringify(previousReasons) === JSON.stringify(currentReasons)
    );
    const repeatCount = sameMilestone
      ? Math.max(1, Number(previousContinuationState?.repeatCount ?? 1) + 1)
      : 1;
    const rescueMode = repeatCount >= 2
      ? (
        currentReasons.includes('pending-bounded-context')
          ? 'finish-current-milestone-before-more-reading'
          : (
            currentReasons.includes('missing-write-evidence')
              ? 'finish-write-before-more-analysis'
              : 'finish-required-milestone-before-widening'
          )
      )
      : null;
    const stuckRisk = repeatCount >= 3
      ? 'high'
      : (repeatCount === 2 ? 'elevated' : null);
    const wideningBlocked = repeatCount >= 2 && Boolean(rescueMode);
    const nextMilestone = repeatCount >= 2 && currentReasons.includes('missing-write-evidence')
      ? 'finish-write-before-more-analysis'
      : (
        repeatCount >= 2 && currentReasons.includes('pending-bounded-context')
          ? 'finish-current-milestone-before-more-reading'
          : continuationState.nextMilestone
      );

    return {
      ...continuationState,
      nextMilestone,
      repeatCount,
      stuckRisk,
      rescueMode,
      wideningBlocked,
      milestonePriority: wideningBlocked ? 'execute-current-milestone' : 'normal',
    };
  }

  function applyRescueBiasToRouteSummary(routeSummary = null) {
    if (!routeSummary || typeof routeSummary !== 'object') {
      return routeSummary;
    }

    const continuationState = routeSummary.continuationState;
    if (
      continuationState?.repeatCount >= 2
      && continuationState?.wideningBlocked
      && (continuationState.reasons ?? []).includes('missing-write-evidence')
    ) {
      routeSummary.nextActionType = 'execute-current-milestone';
      routeSummary.nextActionCommand = null;
      routeSummary.helperHint = null;
    }

    return routeSummary;
  }

  const SHARED_IMPACT_PATTERNS = [
    /^\.claude\/hooks\//,
    /^\.claude\/ukit\//,
    /^\.codex\//,
    /^src\/index\//,
    /^src\/core\/(runInstallPipeline|applyPlan|buildPlan|diffPlan|metadata|migrateLegacy|uninstall|runtimeConfig|runtimePaths)\.js$/,
    /^src\/core\/(output|token|compact)\//,
    /^template_project\/\.claude\/hooks\//,
    /^template_project\/\.claude\/ukit\//,
    /^manifests\/platform\.full\.yaml$/,
    /^template_project\//,
  ];

  function isSharedImpactFile(filePath) {
    const normalized = String(filePath ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
    if (!normalized) {
      return false;
    }
    return SHARED_IMPACT_PATTERNS.some((pattern) => pattern.test(normalized));
  }

  function summarizeCompactList(values, limit = 2) {
    const normalized = [...new Set((values || []).filter(Boolean))];
    return {
      items: normalized.slice(0, limit),
      total: normalized.length,
    };
  }

  function countDelegationContextBreadth(preview = {}) {
    return [
      ...new Set([
        ...((Array.isArray(preview.primaryTargets) ? preview.primaryTargets : []).filter(Boolean)),
        ...((Array.isArray(preview.analogFiles) ? preview.analogFiles : []).filter(Boolean)),
        ...((Array.isArray(preview.sharedAbstractions) ? preview.sharedAbstractions : []).filter(Boolean)),
        ...((Array.isArray(preview.relatedTests) ? preview.relatedTests : []).filter(Boolean)),
      ]),
    ].length;
  }

  function formatCompactSegment(label, summary) {
    const items = summary?.items || [];
    if (items.length === 0) {
      return null;
    }

    const extraCount = Math.max((summary?.total || items.length) - items.length, 0);
    return `${label}=${items.join(',')}${extraCount > 0 ? `,+${extraCount}` : ''}`;
  }

  function compactHelperHint(command) {
    if (typeof command !== 'string' || !command.trim()) {
      return null;
    }

    const normalized = command.trim().replace(/\s+/g, ' ');
    const scriptMatch = normalized.match(/^node\s+([^\s]+)(?:\s+(.*))?$/i);
    if (!scriptMatch) {
      return normalized.length > 96 ? `${normalized.slice(0, 93)}...` : normalized;
    }

    const scriptName = scriptMatch[1].split('/').pop() || scriptMatch[1];
    const rest = scriptMatch[2] || '';
    const targetMatch = rest.match(/--target\s+("[^"]+"|'[^']+'|\S+)/);
    const typeMatch = rest.match(/--type\s+(\S+)/);
    const parts = [scriptName];

    if (targetMatch) {
      parts.push(`target=${stripShellQuotes(targetMatch[1])}`);
    }
    if (typeMatch) {
      parts.push(`type=${typeMatch[1]}`);
    }

    return parts.join(' ');
  }

  function stripShellQuotes(value) {
    return String(value || '').replace(/^['"]|['"]$/g, '');
  }

  function deriveCanonicalSkillPath(skillId) {
    const normalized = String(skillId || '').trim();
    if (!normalized) {
      return null;
    }

    return `.claude/skills/${normalized}/SKILL.md`;
  }

  function getActiveSkillPath(skill = {}) {
    const explicitPath = typeof skill?.path === 'string' ? skill.path.trim() : '';
    if (explicitPath) {
      return explicitPath;
    }

    return deriveCanonicalSkillPath(skill?.id);
  }

  function getActiveSkillPaths(activeSkills = []) {
    return unique(activeSkills.map((item) => getActiveSkillPath(item)).filter(Boolean));
  }

  function compactActiveSkills(activeSkills = []) {
    return activeSkills.map((item) => ({
      id: item.id,
    }));
  }

  function compactPreviousContext(previousContext = null) {
    if (!previousContext || typeof previousContext !== 'object') {
      return null;
    }

    const line = typeof previousContext.line === 'string' ? previousContext.line.trim() : '';
    if (!line) {
      return null;
    }

    return {
      line,
      selectedIds: unique(previousContext.selectedIds ?? []).slice(0, 3),
    };
  }

  function compactRoutingContext(routingContext = {}) {
    return {
      lastExplicitUserPromptText: routingContext.lastExplicitUserPromptText || '',
      taskType: routingContext.taskType || null,
      intentMode: routingContext.intentMode || null,
      executionMode: routingContext.executionMode || null,
      // The ONLY signal the completion verdict needs: was this prompt an actual mutation
      // order? A misrouted "find the function that runs on click" question
      // mints write-evidence debt the turn can never satisfy — the gate reads
      // this flag to release read-only stops loud instead of demanding an edit.
      ...(typeof routingContext.mutationOrder === 'boolean'
        ? { mutationOrder: routingContext.mutationOrder }
        : {}),
      ...(typeof routingContext.planOnly === 'boolean'
        ? { planOnly: routingContext.planOnly }
        : {}),
      // FR-004: survives on no-route/read-only states too (the advisor-plan route may not be active yet).
      ...(routingContext.advisorIntent ? { advisorIntent: routingContext.advisorIntent } : {}),
    };
  }

  function compactHelpers({
    verificationRecommendation = null,
    routeSummary = null,
  } = {}) {
    const verificationHelperHint = routeSummary?.helperHint
      ? null
      : compactHelperHint(verificationRecommendation?.helperCommand || null);

    if (!verificationHelperHint) {
      return null;
    }

    return {
      verificationHelperHint,
    };
  }

  function compactRouteSummary(routeSummary = null) {
    if (!routeSummary) {
      return null;
    }

    return {
      line: routeSummary.line || 'task=unknown',
      primaryCommands: [...new Set((routeSummary.primaryCommands || []).filter(Boolean))].slice(0, 2),
      fallbackCommands: [...new Set((routeSummary.fallbackCommands || []).filter(Boolean))].slice(0, 3),
      preferredOrder: [...new Set((routeSummary.preferredOrder || []).filter(Boolean))].slice(0, 5),
      policyMode: routeSummary.policyMode || null,
      executionMode: routeSummary.executionMode || null,
      executionScores: routeSummary.executionScores || null,
      approachSelector: routeSummary.approachSelector || null,
      executionContract: routeSummary.executionContract || null,
      // TASK-007 (BL-009): playbook fields survive compaction — identical
      // playbookId/workGroup to what route-task.mjs compactRouteSummary emits.
      // BL-010: direct/handoff path + fast-path enum survive compaction too —
      // verification-guard + eval fixtures read them off persisted state.
      playbookId: routeSummary.playbookId ?? null,
      workGroup: routeSummary.workGroup ?? null,
      path: routeSummary.path ?? null,
      fastPathKind: routeSummary.fastPathKind ?? null,
      ...(routeSummary.playbookReason ? { playbookReason: routeSummary.playbookReason } : {}),
      ...(routeSummary.playbookLoad ? { playbookLoad: routeSummary.playbookLoad } : {}),
      ...(routeSummary.playbookFile ? { playbookFile: routeSummary.playbookFile } : {}),
      ...(Array.isArray(routeSummary.playbookCandidates) && routeSummary.playbookCandidates.length ? { playbookCandidates: routeSummary.playbookCandidates } : {}),
      completionState: routeSummary.completionState || null,
      continuationState: routeSummary.continuationState || null,
      delegateHint: routeSummary.delegateHint || null,
      nextActionType: routeSummary.nextActionType || null,
      nextActionCommand: routeSummary.nextActionCommand || null,
      helperHint: routeSummary.helperHint || null,
      ...(routeSummary.advisorIntent ? { advisorIntent: routeSummary.advisorIntent } : {}),
      // TASK-004 (BL-006): shared-resolver fields, identical to what
      // route-task.mjs / taskRouting.js routeSummary emits on the helper path.
      rigor: routeSummary.rigor ?? null,
      fastPath: routeSummary.fastPath ?? null,
      riskFloor: routeSummary.riskFloor ?? null,
      resumable: routeSummary.resumable ?? null,
      decisionShadow: routeSummary.decisionShadow ?? null,
      // v4 M3 S3: accept receipt survives compaction only when the accept path ran.
      ...(routeSummary.decisionPlane ? { decisionPlane: routeSummary.decisionPlane } : {}),
      escalationTriggers: Array.isArray(routeSummary.escalationTriggers)
        ? routeSummary.escalationTriggers
        : [],
      // BL-013: bounded history counters survive compaction — identical to the
      // helper's compactRouteSummary; conditional so absent stays byte-identical.
      ...(routeSummary.historySignals ? { historySignals: routeSummary.historySignals } : {}),
      // BL-019: the applied measured tier survives compaction — additive so
      // no-map routes keep the pre-BL-019 compact shape (identical to
      // route-task.mjs compactRouteSummary).
      ...(routeSummary.measuredTier != null ? { measuredTier: routeSummary.measuredTier } : {}),
      // The tier lane survives compaction: the Stop-side playbook acceptance reads
      // tierLane.delegationRequired off the persisted state (identical to route-task.mjs).
      ...(routeSummary.tierLane ? { tierLane: routeSummary.tierLane } : {}),
      ...(routeSummary.routeVersion !== undefined
        ? {
            routeVersion: routeSummary.routeVersion,
            intent: routeSummary.intent ?? null,
            execution: routeSummary.execution ?? null,
            evidence: routeSummary.evidence ?? null,
            ceremonyBudget: routeSummary.ceremonyBudget ?? null,
            capabilityPolicy: routeSummary.capabilityPolicy ?? null,
            escalation: routeSummary.escalation ?? null,
          }
        : {}),
    };
  }

  function buildRouteAuditEntry({
    routingContext = {},
    routeSummary = {},
    state = null,
  } = {}) {
    const candidateModes = Array.isArray(routeSummary?.approachSelector?.candidateModes)
      ? routeSummary.approachSelector.candidateModes
      : [];

    return {
      ts: Date.now(),
      source: state?.source || 'skill-router',
      requestKey: state?.requestKey || null,
      // Continuation-identity audit join: which task this row served and where its
      // id/contract came from (gate continuation vs fresh route). Telemetry only —
      // deliberately excluded from the dedupe key. The hook passes the PERSISTED
      // route state here, so these mirror the state's own audit stamps.
      taskInstanceId: state?.taskInstanceId || null,
      taskIdOrigin: state?.taskIdOrigin || null,
      taskKind: routeSummary?.executionContract?.taskKind || null,
      planVersion: routeSummary?.executionContract?.planVersion ?? null,
      contractOrigin: state?.contractOrigin || null,
      adapter: routingContext.adapter || 'claude',
      promptFingerprint: stableMachineDigest({
        prompt: routingContext.lastExplicitUserPromptText || '',
        adapter: routingContext.adapter || 'claude',
      }),
      // TASK-004 (BL-006): shared-resolver fields so audit rows carry the same
      // rigor/fastPath/riskFloor/resumable/shadow data the helper path emits.
      rigor: routeSummary.rigor ?? null,
      fastPath: routeSummary.fastPath ?? null,
      riskFloor: routeSummary.riskFloor ?? null,
      resumable: routeSummary.resumable ?? null,
      decisionShadow: routeSummary.decisionShadow ?? null,
      escalationTriggers: Array.isArray(routeSummary.escalationTriggers)
        ? routeSummary.escalationTriggers
        : [],
      targetFile: routingContext.targetFile || null,
      taskType: routingContext.taskType || null,
      // BL-003: the ledger-visible join key — execution-ledger.mjs stamps
      // `routeFingerprint: routeState.fingerprint`, the same routefp-v3 digest
      // this state's `fingerprint` field carries.
      routeFingerprint: state?.fingerprint || null,
      // FR-202a parity with route-task.mjs: resolved active-skill ids for the
      // skill-accuracy roll-ups. Telemetry only — excluded from dedupeKey.
      skillIds: (state?.activeSkills || [])
        .map((item) => (item && typeof item === 'object' ? item.id : item))
        .filter((id) => typeof id === 'string' && id)
        .slice(0, 8),
      executionMode: routeSummary.executionMode || null,
      // BL-019: the effective tier the route ran under — the join buckets
      // per-(mode,tier) reliability off this column. Telemetry only.
      modelTier: routeSummary?.executionContract?.modelTier || null,
      measuredTier: routeSummary?.measuredTier || null,
      competingMode: routeSummary?.approachSelector?.competingMode || null,
      competingScoreGap: routeSummary?.approachSelector?.competingScoreGap || null,
      candidateModes: candidateModes.slice(0, 3),
      nextActionType: routeSummary.nextActionType || null,
      nextMilestone: routeSummary?.continuationState?.nextMilestone || null,
      // TASK-007 (BL-009): playbook route fields — identical to the helper's
      // buildRouteAuditEntry; BL-010/011/012 read playbookId off the route row.
      playbookId: routeSummary.playbookId ?? null,
      workGroup: routeSummary.workGroup ?? null,
      playbookLoad: routeSummary.playbookLoad ?? null,
      // Telemetry: why a playbook did or did not resolve (ambiguous-route,
      // no-route-match, playbook-missing …) + the tied candidates, so the
      // selector hit rate is measurable from route-audit alone.
      playbookReason: routeSummary.playbookReason ?? null,
      playbookCandidates: Array.isArray(routeSummary.playbookCandidates) ? routeSummary.playbookCandidates.slice(0, 8) : null,
      // BL-010: direct/handoff path + fast-path enum on the audit row so the
      // eval join can assert `direct, fastPath=small-feature` (E-01).
      path: routeSummary.path ?? null,
      fastPathKind: routeSummary.fastPathKind ?? null,
      rescueMode: routeSummary?.continuationState?.rescueMode || null,
      wideningBlocked: routeSummary?.continuationState?.wideningBlocked || null,
      // BL-013: bounded history counters on the audit row — identical to the
      // helper's buildRouteAuditEntry emission.
      historySignals: routeSummary.historySignals ?? null,
      // Orchestration telemetry — identical to the helper's buildOrchestrationAudit: requested
      // lane/effort next to host evidence; effective model = host-reported served model (transcript), never inferred from the request (else UNKNOWN).
      orchestration: routeSummary?.tierLane && typeof routeSummary.tierLane === 'object'
        ? {
            mainTier: routeSummary.tierLane.mainTier ?? null,
            mainTierSource: routeSummary.tierLane.mainTierSource ?? null,
            requestedTier: routeSummary.tierLane.tier ?? null,
            lane: routeSummary.tierLane.instruction
              ? (routeSummary.tierLane.mainTier === 'smart' ? 'dispatch-worker' : 'handoff')
              : 'inline',
            requestedEffort: routeSummary.tierLane.effort ?? null,
            effortBinding: routeSummary.tierLane.effortBinding ?? null,
            effectiveEffort: process.env.CLAUDE_EFFORT || 'UNKNOWN',
            effectiveModel: routeSummary?.historySignals?.observedModel || 'UNKNOWN',
          }
        : null,
    };
  }

  // Owner-token lock protocol, protocol-compatible with runtime token-utils withFileLock
  // and the advisory permission hooks (mkdir-based `<file>.lock` + owner liveness).
  // route-audit.json is a read-modify-write merge: without the lock, 16 concurrent
  // router invocations were verified to keep only 13/16 entries (lost updates).
  function isPidAlive(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return false;
    try {
      process.kill(pid, 0);
      return true;
    } catch (error) {
      return error?.code === 'EPERM';
    }
  }

  async function readLockOwner(lockPath) {
    const owner = await readJson(path.join(lockPath, 'owner'), null);
    return owner && Number.isInteger(owner.pid) && typeof owner.token === 'string'
      ? owner
      : null;
  }

  async function withStateLock(lockPath, fn, { onUnlocked } = {}) {
    // Advisory bookkeeping: liveness over strictness — if the lock cannot be acquired
    // within maxWaitMs the merge cannot run safely, so callers that must never lose
    // data pass `onUnlocked` (an atomic append-only fallback) instead of running an
    // unlocked read-modify-write (BUG-C23-15: the old unlocked merge was the exact
    // lost-update race the lock exists to prevent — under I/O contention it silently
    // dropped entries).
    const staleMs = 10000;
    // Cap the wait below the hook self-deadline: a wait that outlives the deadline
    // dies by process.exit before the sidecar fallback can ever stage the entry.
    const maxWaitMs = Math.min(5000, Math.max(500, HOOK_DEADLINE_MS - 500));
    const startedAt = Date.now();
    const ownerToken = `${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
    let held = false;
    while (!held) {
      try {
        await fsp.mkdir(lockPath);
        try {
          await fsp.writeFile(path.join(lockPath, 'owner'), JSON.stringify({
            pid: process.pid,
            token: ownerToken,
            ts: Date.now(),
          }));
        } catch (error) {
          try {
            await fsp.rm(lockPath, { recursive: true, force: true });
          } catch {}
          throw error;
        }
        held = true;
      } catch (error) {
        if (!error || error.code !== 'EEXIST') return fn();
        try {
          const stat = await fsp.stat(lockPath);
          if (Date.now() - stat.mtimeMs > staleMs) {
            const owner = await readLockOwner(lockPath);
            if (!owner || !isPidAlive(owner.pid)) {
              try {
                await fsp.rm(lockPath, { recursive: true, force: true });
                continue;
              } catch {}
            }
          }
        } catch {}
        if (Date.now() - startedAt > maxWaitMs) break;
        await new Promise((resolve) => setTimeout(resolve, 3 + Math.floor(Math.random() * 9)));
      }
    }
    if (!held && onUnlocked) return onUnlocked('lock-wait-expired');
    try {
      return await fn();
    } finally {
      if (held) {
        const owner = await readLockOwner(lockPath);
        if (owner?.token === ownerToken) {
          try {
            await fsp.rm(lockPath, { recursive: true, force: true });
          } catch {}
        }
      }
    }
  }

  async function appendRouteAuditEntry(filePath, entry) {
    if (!entry || typeof entry !== 'object') {
      return;
    }
    // v4 M2 S2: worker/handoff lane requests also land in the bounded dispatch record
    // (async fs only; advisory — a missing runtime module never affects routing).
    try {
      const dispatchModule = path.join(path.dirname(filePath), '..', '..', '..', '.claude', 'ukit', 'runtime', 'dispatch-record.mjs');
      const { recordDispatchFromAudit } = await import(pathToFileURL(path.resolve(dispatchModule)).href);
      await recordDispatchFromAudit(filePath, entry);
    } catch { /* advisory */ }
    // The sandbox starts without .ukit/storage/cache. Create it before the
    // sidecar append and lock acquisition; otherwise both operations fail with
    // ENOENT and withStateLock falls through to an unlocked read-modify-write.
    await ensureDir(filePath);

    // BUG-C23-15: the entry is STAGED to an append-only sidecar before the lock is
    // attempted (small appendFile is atomic — no read-modify-write, so no lost
    // updates even under full contention). Every lock holder folds all staged
    // entries into route-audit.json inside its merge; the hook's self-deadline can
    // kill a process mid-lock-wait, so a synchronous last-chance fold is also armed
    // on process exit — whichever process exits last folds every staged entry. The
    // audit entry can never be silently dropped; the unlocked path announces
    // itself instead of silently losing data.
    const sidecarPath = `${filePath}.unlocked.jsonl`;
    const lockPath = `${filePath}.lock`;
    // BL-004: ring overflow spills here — same directory, read by
    // routeOutcomes/skillAccuracy alongside the ring.
    const segmentsPath = path.join(path.dirname(filePath), 'route-audit.segments.jsonl');

    function entryDedupeKey(item) {
      return stableMachineDigest({
        requestKey: item?.requestKey || null,
        executionMode: item?.executionMode || null,
        nextActionType: item?.nextActionType || null,
        nextMilestone: item?.nextMilestone || null,
        repeatCount: item?.repeatCount || null,
        rescueMode: item?.rescueMode || null,
      });
    }

    function parseSidecarLines(raw) {
      const recovered = [];
      for (const line of String(raw || '').split('\n')) {
        if (!line.trim()) continue;
        try {
          const item = JSON.parse(line);
          if (item && typeof item === 'object') recovered.push(item);
        } catch {}
      }
      return recovered;
    }

    function mergeEntries(staged, parsed, newEntry) {
      const dedupeKey = newEntry ? entryDedupeKey(newEntry) : null;
      const merged = [];
      const seen = new Set();
      for (const item of [newEntry, ...staged, ...(Array.isArray(parsed?.entries) ? parsed.entries : [])]) {
        if (!item || typeof item !== 'object') continue;
        const key = entryDedupeKey(item);
        if (dedupeKey && key === dedupeKey && item !== newEntry) continue;
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
      // BL-004: rows past the 40-entry cap are spilled to
      // route-audit.segments.jsonl (append-only sidecar) instead of being
      // dropped — consumers read ring + segments with requestKey dedupe.
      return { entries: merged.slice(0, 40), evicted: merged.slice(40) };
    }

    // Field #8: size-capped rotation (one `.1` generation), parity with
    // rotateAppendLogSync in runtime/execution-ledger.mjs.
    const SEGMENTS_MAX_BYTES = 4 * 1024 * 1024;
    async function rotateSegments() {
      try {
        if ((await fsp.stat(segmentsPath)).size >= SEGMENTS_MAX_BYTES) await fsp.rename(segmentsPath, `${segmentsPath}.1`);
      } catch {}
    }

    async function spillEvictedEntries(evicted) {
      if (!evicted?.length) return;
      try {
        await rotateSegments();
        await fsp.appendFile(
          segmentsPath,
          evicted.map((item) => JSON.stringify(item)).join('\n') + '\n',
        );
      } catch {
        // Spill write failure degrades to the pre-BL-004 drop — the audit merge
        // itself must never fail on telemetry sidecar I/O.
      }
    }

    // Synchronous last-chance fold for the self-deadline kill path: process.on('exit')
    // handlers run before exit without the event loop, so sync fs is legal here.
    // Bounded spin-retry on the mkdir lock so the LAST exiting process still folds
    // staged entries after the previous holder releases. The sidecar is claimed by
    // rename (atomic): appends in flight land on the claimed inode and are read,
    // appends after the claim create a fresh sidecar for the next fold.
    // `fsSync` aliases the SAME fs module — used ONLY by process.on('exit')
    // handlers below (event loop is gone; async cannot run). The C21-04 guard
    // intentionally does not match this handle so normal-path sync fs stays
    // forbidden while the exit-fold path is legal by construction.
    function spillEvictedEntriesSync(evicted) {
      if (!evicted?.length) return;
      try {
        try {
          if (fsSync.statSync(segmentsPath).size >= SEGMENTS_MAX_BYTES) fsSync.renameSync(segmentsPath, `${segmentsPath}.1`);
        } catch {}
        fsSync.appendFileSync(
          segmentsPath,
          evicted.map((item) => JSON.stringify(item)).join('\n') + '\n',
        );
      } catch {
        // same degrade posture as the async spill above
      }
    }

    const fsSync = fs;
    function claimSidecarSync() {
      const claimedPath = `${sidecarPath}.claim-${process.pid}-${Date.now()}`;
      try {
        fsSync.renameSync(sidecarPath, claimedPath);
      } catch {
        return null;
      }
      return claimedPath;
    }

    function foldSidecarSync() {
      const deadline = Date.now() + 300;
      let held = false;
      while (!held && Date.now() < deadline) {
        try {
          fsSync.mkdirSync(lockPath);
          held = true;
        } catch (error) {
          if (!error || error.code !== 'EEXIST') return;
          try {
            const stat = fsSync.statSync(lockPath);
            let owner = null;
            try {
              owner = JSON.parse(fsSync.readFileSync(path.join(lockPath, 'owner'), 'utf8'));
            } catch {}
            // The watchdog may call process.exit while this process is in the
            // async merge. Its finally block cannot run after that synchronous
            // exit, so the exit fold must reclaim its own abandoned lock before
            // folding the staged sidecar. A live foreign owner remains protected.
            const ownInterruptedLock = owner?.pid === process.pid;
            if (ownInterruptedLock || Date.now() - stat.mtimeMs > 10000) {
              if (ownInterruptedLock || !owner || !isPidAlive(owner.pid)) {
                fsSync.rmSync(lockPath, { recursive: true, force: true });
                continue;
              }
            }
          } catch {}
          const until = Date.now() + 5;
          while (Date.now() < until) { /* spin */ }
        }
      }
      if (!held) return;
      try {
        const claimedPath = claimSidecarSync();
        if (!claimedPath) return;
        let staged = [];
        try {
          staged = parseSidecarLines(fsSync.readFileSync(claimedPath, 'utf8'));
        } catch {}
        try {
          fsSync.rmSync(claimedPath, { force: true });
        } catch {}
        if (!staged.length) return;
        let parsed = { entries: [] };
        try {
          parsed = JSON.parse(fsSync.readFileSync(filePath, 'utf8'));
        } catch {}
        const { entries: folded, evicted } = mergeEntries(staged, parsed, null);
        spillEvictedEntriesSync(evicted);
        const tmpPath = `${filePath}.exitfold-${process.pid}`;
        fsSync.writeFileSync(tmpPath, JSON.stringify({
          entries: folded,
        }));
        fsSync.renameSync(tmpPath, filePath);
      } finally {
        try {
          fsSync.rmSync(lockPath, { recursive: true, force: true });
        } catch {}
      }
    }

    try {
      await fsp.appendFile(sidecarPath, `${JSON.stringify(entry)}\n`);
    } catch {}
    if (!appendRouteAuditEntry._exitFoldArmed) {
      appendRouteAuditEntry._exitFoldArmed = true;
      process.on('exit', foldSidecarSync);
    }

    await withStateLock(lockPath, async () => {
      // Claim staged lines atomically inside the lock: rename detaches the inode,
      // so lines appended during the fold land in a fresh sidecar for the next pass
      // instead of being deleted unread.
      const claimedPath = `${sidecarPath}.claim-${process.pid}-${Date.now()}`;
      let claimed = false;
      try {
        await fsp.rename(sidecarPath, claimedPath);
        claimed = true;
      } catch {}
      const sidecarEntries = claimed
        ? parseSidecarLines(await fsp.readFile(claimedPath, 'utf8').catch(() => ''))
        : [];
      if (claimed) {
        try {
          await fsp.rm(claimedPath, { force: true });
        } catch {}
      }

      let parsed = { entries: [] };
      if (await pathExists(filePath)) {
        try {
          parsed = JSON.parse(await fsp.readFile(filePath, 'utf8'));
        } catch {
          parsed = { entries: [] };
        }
      }

      const { entries: mergedEntries, evicted } = mergeEntries(sidecarEntries, parsed, entry);
      await spillEvictedEntries(evicted);
      await writeJsonFileAtomic(filePath, JSON.stringify({
        entries: mergedEntries,
      }));
    }, {
      onUnlocked: async (reason) => {
        // Already staged above — the next locked merge or the exit fold picks it up.
        try {
          process.stdout.write(`${JSON.stringify({
            systemMessage: `UKit skill-router: route-audit lock ${reason} — this audit entry was staged to the append-only sidecar and will be folded into route-audit.json.`,
          })}\n`);
        } catch {}
      },
    });
  }

  function shouldIncludePreviousContext({ routingContext = {}, useIndexedContext = true } = {}) {
    const taskType = String(routingContext?.taskType || '').trim();
    const hasExplicitTarget = Boolean(String(routingContext?.targetFile || '').trim());

    if (!hasExplicitTarget) {
      return true;
    }

    if (!useIndexedContext) {
      return true;
    }

    return taskType !== 'simple' && taskType !== 'trivial';
  }

  function hasRouteSummaryField(routeSummary, field) {
    return Boolean(
      routeSummary
      && typeof routeSummary === 'object'
      && Object.prototype.hasOwnProperty.call(routeSummary, field),
    );
  }

  function extractRouteLineSegment(line, label) {
    if (typeof line !== 'string' || !line.trim()) {
      return null;
    }

    const match = line.match(new RegExp(`(?:^|\\|\\s*)${label}=([^|]+)`, 'i'));
    return match ? `${label}=${String(match[1] || '').trim()}` : null;
  }

  function formatDisplayRouteSummary(routeSummary = null, routingContext = {}) {
    const line = String(routeSummary?.line ?? '').trim();
    const taskSegment = routingContext?.taskType
      ? `task=${routingContext.taskType}`
      : extractRouteLineSegment(line, 'task');
    const policySegment = routeSummary?.policyMode
      ? `policy=${routeSummary.policyMode}`
      : (
        hasRouteSummaryField(routeSummary, 'policyMode')
          ? null
          : extractRouteLineSegment(line, 'policy')
      );

    const segments = [
      taskSegment,
      extractRouteLineSegment(line, 'targets'),
      extractRouteLineSegment(line, 'tests'),
      extractRouteLineSegment(line, 'styles'),
      policySegment,
    ].filter(Boolean);

    return segments.join(' | ') || 'task=unknown';
  }

  function formatDisplayNextAction(routeSummary = null) {
    if (!routeSummary || typeof routeSummary !== 'object') {
      return '';
    }

    const nextActionCommand = String(routeSummary.nextActionCommand ?? '').trim();
    if (nextActionCommand) {
      return nextActionCommand;
    }

    const nextActionType = String(routeSummary.nextActionType ?? '').trim();
    if (!nextActionType || nextActionType === 'read-skill-instructions' || nextActionType === 'pull-indexed-context') {
      return '';
    }

    return nextActionType;
  }

  const DELEGATABLE_IMPLEMENTATION_SKILL_IDS = new Set([
    'delivery',
    'frontend',
    'uiux',
    'frontend-vue',
    'backend-api',
    'postgres',
    'sql-optimization-patterns',
  ]);

  function compactRouteCacheState(sharedState = {}) {
    if (!sharedState || typeof sharedState !== 'object') {
      return sharedState;
    }

    const compactState = { ...sharedState };
    delete compactState.source;
    delete compactState.ts;
    delete compactState.ownerControl; // STOP is per-session state, never a cached route fact
    return compactState;
  }

  // An unreadable staged payload (EMFILE/ENFILE/EAGAIN under host load) used to degrade to `{}`, which routes an
  // EMPTY prompt as READ_ONLY and persists that contract for a real owner prompt. Retry transient errors, and
  // when the payload still cannot be read route nothing (exit 0, no state) instead of publishing a wrong contract.
  let rawInput = '';
  for (let attempt = 0; ; attempt += 1) {
    try { rawInput = await fsp.readFile(process.env.INPUT_FILE || '', 'utf8'); break; }
    catch (error) {
      if (attempt >= 6 || !['EMFILE', 'ENFILE', 'EAGAIN', 'EBUSY', 'EINTR'].includes(error?.code)) { rawInput = null; break; }
      await new Promise((resolve) => setTimeout(resolve, 25 * (attempt + 1)));
    }
  }
  if (rawInput === null) process.exit(0);
  const projectRoot = process.env.PROJECT_ROOT || process.cwd();
  const statePath = process.env.STATE_FILE || path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
  const routeCachePath = path.join(projectRoot, '.claude', 'ukit', 'route-cache.json');
  const routeAuditPath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-audit.json');
  const cacheUtilsPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'cache-utils.mjs');

  let payload = {};
  try {
    payload = JSON.parse(rawInput || '{}');
  } catch {
    payload = {};
  }

  const sessionCandidate = payload.session_id ?? payload.sessionId;
  const sessionId = sessionCandidate === undefined || sessionCandidate === null
    ? null
    : String(sessionCandidate).trim() || null;

  // /ukit:sol-review (3.5.25). The typed line reaches UserPromptSubmit BEFORE the command expands; it must create
  // no task, ownership or obligation there — preflight runs at UserPromptExpansion (sol-review-gate.mjs, earlier in
  // the same chain) and only a passed preflight lets this router route the goal. Anchored at the start of the
  // owner's prompt: a quoted/embedded mention is ordinary text and routes normally.
  const SOL_REVIEW_LINE = /^\s*\/(?:ukit:)?sol-review(?:\s|$)/;
  const solReviewExpansion = payload.hook_event_name === 'UserPromptExpansion'
    && payload.expansion_type === 'slash_command'
    && /^(?:ukit:)?sol-review$/.test(String(payload.command_name || ''));
  if (!payload.tool_name && !solReviewExpansion && payload.hook_event_name !== 'UserPromptExpansion'
    && SOL_REVIEW_LINE.test(String(payload.prompt ?? ''))) process.exit(0);
  // Plain-words Sol review / automatic retry (sol-review-gate.mjs, earlier in this UserPromptSubmit chain) leaves a
  // one-shot turn marker: activate = route its goal and bind; bind = route this prompt and bind; continue = the live
  // task already carries the review, so nothing new is routed.
  let solReviewTurn = null;
  if (!payload.tool_name && payload.hook_event_name === 'UserPromptSubmit' && sessionId && typeof payload.prompt === 'string') {
    try {
      const markerDir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'sol-review-turn');
      if (await fsp.access(markerDir).then(() => true, () => false)) {
        const sol = await import(pathToFileURL(path.join(projectRoot, '.claude', 'ukit', 'runtime', 'sol-review.mjs')).href);
        solReviewTurn = sol.takeTurnMarker(projectRoot, { sessionId, prompt: payload.prompt.trim() });
      }
    } catch { solReviewTurn = null; }
    if (solReviewTurn?.kind === 'continue') process.exit(0);
    if (solReviewTurn?.kind === 'activate' && solReviewTurn.goal) payload = { ...payload, prompt: solReviewTurn.goal };
  }
  const solReviewBindGoal = solReviewExpansion ? String(payload.command_args ?? '').trim()
    : solReviewTurn && ['activate', 'bind'].includes(solReviewTurn.kind) ? String(solReviewTurn.goal || '') : null;
  if (solReviewExpansion) {
    const goal = String(payload.command_args ?? '').trim();
    // No goal = bind to the live task (the gate already did, keeping its evidence); nothing to route.
    if (!goal) process.exit(0);
    payload = { ...payload, prompt: goal };
  }
  // Binds the owner's /ukit:sol-review activation to the route this turn committed. Called on
  // every routing exit of a sol-review expansion (normal commit, cached reuse, no-route persist and
  // the request/fingerprint debounce exits): the committed route is read back from the session
  // sidecar (the file the sol-review gate's liveTask reads), so a path that persisted nothing binds
  // the continued route. Owner-STOP/inert exits deliberately leave the activation unbound.
  async function bindSolReview() {
    if (solReviewBindGoal === null || !sessionId) return;
    try {
      const sol = await import(pathToFileURL(path.join(projectRoot, '.claude', 'ukit', 'runtime', 'sol-review.mjs')).href);
      let committed = null;
      try {
        const route = JSON.parse(await fsp.readFile(sessionRoutePath, 'utf8'));
        // Bind only to a COMPLETE Claude route that still names this invocation's own task: a newer prompt that
        // published another task in between (or a half-written marker) leaves the activation unbound (fail closed).
        if (route && route.sessionId === sessionId && route.taskInstanceId && route.engine === 'claude' && !route.routePublicationIncomplete
          && route.taskInstanceId === taskInstanceId) committed = route;
      } catch { /* no committed route */ }
      const taskId = committed?.taskInstanceId;
      if (taskId) await sol.bindActivation(projectRoot, { sessionId, taskInstanceId: taskId, expectedGoal: solReviewBindGoal });
    } catch (error) {
      process.stderr.write(`[ukit-skill-router] sol-review bind failed: ${String(error?.message || error).slice(0, 160)}\n`);
    }
  }

  // Compare the observed session route under the lock before ordinary writes.
  // Handoff writes use their separate authority-locked commit protocol.
  // Writer provenance: the omp bridge runs this same router under its own session ids; Claude-only readers
  // (sol-review route checks) reject a route an omp turn wrote, even when the id strings collide.
  // Only a Claude Code run is stamped 'claude' (the sole engine Sol review readers trust); omp/codex runs stamp their own.
  const routeEngine = payload?.ukit_harness === 'omp' || process.env.UKIT_HARNESS === 'omp' ? 'omp'
    : process.env.UKIT_HARNESS === 'codex' ? 'codex' : 'claude';
  const sessionRoutePath = sessionId && path.join(projectRoot, '.ukit/storage/cache/route-state', `${sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`);
  async function readRouteVersion() {
    try {
      const bytes = await fsp.readFile(sessionRoutePath, 'utf8');
      const route = JSON.parse(bytes);
      if (!route || route.sessionId !== sessionId || !route.taskInstanceId) throw new Error('invalid session route');
      return bytes;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error('existing session route unavailable');
    }
  }
  let expectedRouteVersion;
  // Set only while a fresh owner prompt over an armed contract has not yet published (see the gate before
  // promptText); cleared once the provisional publication commits. Null = a kill behaves as before.
  let deadlineMarkerGate = null;
  deadlineHandler = async () => {
    const gate = deadlineMarkerGate;
    if (!gate || !sessionRoutePath) return;
    const lockModule = path.join(process.env.HOOK_DIR || path.join(projectRoot, '.claude', 'hooks'), '..', 'ukit', 'runtime', 'async-lock.mjs');
    const { withAsyncLock } = await import(pathToFileURL(lockModule).href);
    await withAsyncLock(sessionRoutePath, { deadlineMs: 300 }, async () => {
      // Same compare as persistRouteState: skip when the session route moved since this hook read it.
      // Compare against the version captured at gate time (never a fresh read, never the live
      // expectedRouteVersion that a committing publication advances): another process that published
      // since the gate, or our own publication having committed, makes this a skip.
      const bytes = await readRouteVersion();
      if (bytes !== gate.routeVersion || deadlineMarkerGate !== gate) return;
      let committedStop = null;
      try {
        const committed = bytes === null ? null : JSON.parse(bytes);
        if (committed?.ownerControl?.kind === 'stop' && committed.sessionId === sessionId) committedStop = committed.ownerControl;
      } catch {}
      await writeJsonFileAtomic(sessionRoutePath, JSON.stringify({
        sessionId, engine: routeEngine, taskInstanceId: gate.taskInstanceId, routeGeneration: gate.routeGeneration,
        routePersistenceRevision: crypto.randomUUID(), routePublicationIncomplete: true,
        ...(committedStop ? { ownerControl: committedStop } : {}),
      }));
    });
  };
  async function persistRouteState(text, recoveryOwner = null) {
    // After the deadline fired the only permitted write is the kill marker above.
    if (deadlineReached) throw new Error('hook deadline reached before route publication');
    if (sessionId) {
      // The lock primitive ships beside this hook; resolve it from the hook's own install dir so a
      // workspace whose runtime copy is absent/partial still takes the same lock (never unlocked).
      const lockModule = path.join(process.env.HOOK_DIR || path.join(projectRoot, '.claude', 'hooks'), '..', 'ukit', 'runtime', 'async-lock.mjs');
      const { withAsyncLock } = await import(pathToFileURL(lockModule).href);
      const sidecar = path.join(projectRoot, '.ukit/storage/cache/route-state', `${sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`);
      const result = await withAsyncLock(sidecar, {}, async () => {
        if (recoveryOwner) {
          let route;
          let missing = false;
          try { route = JSON.parse(await fsp.readFile(sidecar, 'utf8')); }
          catch (error) { if (error.code !== 'ENOENT') throw new Error('existing session route unavailable'); missing = true; }
          if (!missing && (!route || !route.taskInstanceId || route.sessionId !== sessionId || route.taskInstanceId !== recoveryOwner.taskInstanceId || route.routeGeneration !== recoveryOwner.routeGeneration)) {
            throw new Error('recovery would overwrite another task route');
          }
        } else if (!handoffSkill && !handoffExpansion && await readRouteVersion() !== expectedRouteVersion) {
          throw new Error('session route changed before write');
        }
        if (deadlineReached) throw new Error('hook deadline reached before route publication');
        const persisted = await persistRouteStateLocked(text);
        expectedRouteVersion = await readRouteVersion();
        return persisted;
      });
      if (!result.ok) throw new Error(`session route lock ${result.reason}`);
      return result.value;
    }
    return persistRouteStateLocked(text);
  }
  async function persistRouteStateLocked(text) {
    const persisted = JSON.parse(text);
    persisted.taskInstanceId = taskInstanceId;
    // The task identity is minted on a fresh owner prompt and retained only on
    // the router's continuation lineage. It is also the route generation.
    persisted.routeGeneration = taskInstanceId;
    persisted.engine = routeEngine;
    if (predecessorLink) persisted.predecessor = predecessorLink; else delete persisted.predecessor;
    // Bounded audit metadata (short strings, additive): where this turn's task id and
    // contract came from — 'system' marks a synthetic continuation that resumed the
    // previous task instead of minting a fresh one. No consumer branches on these yet.
    persisted.taskIdOrigin = continuingTask ? (systemOriginTurn ? 'system' : 'continue') : 'fresh';
    // A handoff binding follows only the same routed task; cached routes must
    // never carry a prior task's run identity into a fresh owner prompt.
    if (handoffRunId) persisted.handoffRunId = handoffRunId;
    else if (continuingTask && previous.handoffRunId) persisted.handoffRunId = previous.handoffRunId;
    else delete persisted.handoffRunId;
    if (continuingTask && previous.routingContext?.lastExplicitUserPromptText) {
      persisted.routingContext ||= {};
      persisted.routingContext.lastExplicitUserPromptText = previous.routingContext.lastExplicitUserPromptText;
      // A tool event, a bare "continue" or a guidance-only supplement carries no order of
      // its own: mutationOrder recomputed from a file path / the word "continue" / guidance
      // wording says nothing about what the user ordered, so the original prompt's stamp
      // stays authoritative.
      if ((!extractPrompt(payload) || continuationPrompt || embeddedContinuationPrompt || systemOriginTurn || guidanceTurn) && typeof previous.routingContext.mutationOrder === 'boolean') {
        persisted.routingContext.mutationOrder = previous.routingContext.mutationOrder;
      }
    }
    // The STOP marker lives until the next genuine owner prompt re-routes (no TTL).
    if (ownerControlTurn) persisted.ownerControl = { kind: 'stop', sessionId, ts: Date.now() };
    else if (previous.ownerControl?.kind === 'stop' && (payload.tool_name || systemOriginTurn || !extractPrompt(payload).trim())) persisted.ownerControl = previous.ownerControl;
    if (continuingTask && !persisted.suspendedContract && previous.suspendedContract) {
      persisted.suspendedContract = previous.suspendedContract;
    }
    if (systemOriginTurn && previous.routeSummary?.executionContract?.taskKind) {
      // A harness wakeup / compaction continuation resumes the SAME task: its contract is the
      // original request's, never one re-derived from the injected prompt's wording.
      persisted.routeSummary ||= {};
      persisted.routeSummary.executionContract = previous.routeSummary.executionContract;
      persisted.contractOrigin = 'carried-system';
      for (const key of ['expectedSourceFiles', 'expectedSourceProvenance', 'completionState', 'continuationState', 'executionMode']) {
        if (previous.routeSummary[key] !== undefined) persisted.routeSummary[key] = previous.routeSummary[key];
        else delete persisted.routeSummary[key];
      }
      if (previous.requestKey) persisted.requestKey = previous.requestKey;
    }
    // A stored contract this router classified itself (never a carried-system one) is a cache of
    // classifyTaskSemantics(lastExplicitUserPromptText): when the classifier has since been fixed
    // the cache is stale and would keep enforcing evidence the user's own prompt never ordered.
    // Re-derive from the task's own prompt; genuine contracts re-classify identically and stay.
    let semanticFromPrompt = null;
    const storedContract = previous.routeSummary?.executionContract;
    if (continuingTask && !systemOriginTurn && storedContract?.taskKind && previous.contractOrigin !== 'carried-system'
      && !storedContract.statusReport && previous.routingContext?.lastExplicitUserPromptText) {
      try {
        const fresh = classifyTaskSemantics({ promptText: previous.routingContext.lastExplicitUserPromptText, targetFile: persisted.routingContext?.targetFile });
        // Always compare the complete semantic contract, including evidence and flags.
        // Partial signatures hid contradictions under an unchanged task kind.
        if (fresh?.taskKind) {
          const identity = semanticContractIdentity({ promptText: previous.routingContext.lastExplicitUserPromptText,
            targetFile: persisted.routingContext?.targetFile || '', taskInstanceId });
          // The execution mode is re-scored on every tool event while the contract stays the task's own, so
          // the mode of THIS event is not the mode the contract was derived under. A stored contract is
          // consistent when it equals the derivation under any mode base (telemetry: 170+ false
          // "invariant violation" Stop blocks from mode churn alone).
          const derive = (mode) => compareSemanticContracts({ stored: storedContract,
            fresh: applyTaskSemantics(buildExecutionContract(mode), fresh), previousIdentity: previous.semanticIdentity, identity });
          let comparison = derive(persisted.routeSummary?.executionMode || 'local-build');
          if (comparison.status === 'invariant-violation') {
            for (const mode of ['tiny-fix', 'local-fix', 'local-build', 'find-cause', 'shared-edit', 'map-impact', 'review-release']) {
              const other = derive(mode);
              if (other.status === 'equal') { comparison = other; break; }
            }
          }
          if (comparison.status === 'invariant-violation') persisted.semanticDiagnostic = comparison;
          else if (comparison.status !== 'equal') semanticFromPrompt = fresh;
        }
      } catch {}
    }
    const semantic = semanticFromPrompt
      ? semanticFromPrompt
      : continuingTask && previous.routeSummary?.executionContract?.taskKind
      ? previous.routeSummary.executionContract
      : classifyTaskSemantics({ promptText: extractPrompt(payload) || persisted.routingContext?.lastExplicitUserPromptText, targetFile: persisted.routingContext?.targetFile });
    // Only an authoritative request (or an owned continuation) creates debt.
    // Answer turns suspend it regardless of the classifier's fallback kind;
    // a tool-only event without an owned contract cannot synthesize a new task.
    const turnPrompt = extractPrompt(payload);
    const answerQuestion = /\?\s*$/.test(turnPrompt)
      && !/\b(?:review|audit|investigate|forensic)\b/i.test(turnPrompt);
    const informationalTurn = !continuingTask && !semantic.statusReport
      && (semantic.taskKind === 'CODE_IMPLEMENTATION' || answerQuestion)
      && (isInformationalPrompt({ promptText: turnPrompt })
        || isStandingPolicyPrompt(turnPrompt)
        || isPureGreetingPrompt({ promptText: turnPrompt }));
    // A system-injected turn (wakeup / compaction summary) resumes the previous task; when that task holds
    // no contract (the owner's last turn was a question), the injected wording must not mint one: it was
    // classified from the wakeup text but bound to the owner's prompt identity, which the gate then
    // reported as a contradiction on every stop.
    const unownedToolTurn = (!extractPrompt(payload) && payload.tool_name && !storedContract)
      || (systemOriginTurn && !storedContract?.taskKind);
    if (informationalTurn || unownedToolTurn) {
      // An answer-only turn must not enforce carried write debt, but it must not ERASE the
      // contract either: park it (session- and task-bound) so a continuation or the next
      // tool event of the same session restores it instead of finding "no contract routed".
      const parked = previous.routeSummary?.executionContract?.completionEvidence?.length
        ? { sessionId, taskInstanceId: previous.taskInstanceId, requestKey: previous.requestKey,
            routeSummary: previous.routeSummary, routingContext: previous.routingContext,
            semanticIdentity: previous.semanticIdentity, semanticDiagnostic: previous.semanticDiagnostic,
            contractOrigin: previous.contractOrigin, ts: Date.now() }
        : previous.suspendedContract;
      if (parked) persisted.suspendedContract = parked;
      delete persisted.routeSummary;
      delete persisted.requestKey;
    } else if (semantic.statusReport && !continuingTask) {
      // A status/result lookup is a read-only turn with its own task id: it carries no write
      // debt, but it must not erase a running implementation's contract — park it for `continue`.
      const prior = previous.routeSummary?.executionContract;
      const parked = prior && !prior.statusReport && prior.completionEvidence?.length
        ? { sessionId, taskInstanceId: previous.taskInstanceId, requestKey: previous.requestKey,
            routeSummary: previous.routeSummary, routingContext: previous.routingContext,
            semanticIdentity: previous.semanticIdentity, semanticDiagnostic: previous.semanticDiagnostic,
            contractOrigin: previous.contractOrigin, ts: Date.now() }
        : previous.suspendedContract;
      if (parked) persisted.suspendedContract = parked;
      persisted.routeSummary ||= { executionMode: 'local-build' };
      persisted.routeSummary.executionContract = applyTaskSemantics(
        persisted.routeSummary.executionContract || buildExecutionContract('local-build'), semantic);
      if (persisted.contractOrigin !== 'carried-system') persisted.contractOrigin = 'classified';
      delete persisted.routeSummary.completionState;
      delete persisted.routeSummary.continuationState;
    } else if (semantic.taskKind !== 'CODE_IMPLEMENTATION' || persisted.routeSummary || persisted.routingContext?.mutationOrder === true) {
      persisted.routeSummary ||= { executionMode: 'local-build' };
      if ((semanticFromPrompt || !continuingTask) && persisted.routeSummary.executionContract) {
        // A NEW task never inherits the previous task's classifier-owned obligations either (e.g. a stale
        // git-integrity push goal under "npm publish the package"). Re-derivation replaces them wholesale: applyTaskSemantics
        // spreads the old contract first, so a stale operationGoal / releasePolicy would survive.
        const kept = { ...persisted.routeSummary.executionContract };
        // statusReport / verificationOnly are only stripped on re-derivation: for a NEW task they drive the
        // carried-status rebuild below, so they must survive to be recognised there.
        const staleKeys = semanticFromPrompt ? ['publication', 'operationGoal', 'operationGoals', 'configurationScope', 'releasePolicy', 'conditionalObligations', 'reportArtifact', 'verificationOnly', 'statusReport']
          : ['publication', 'operationGoal', 'operationGoals', 'configurationScope', 'releasePolicy', 'conditionalObligations', 'reportArtifact', 'stateVerification', 'stateAction', 'stateConditionalStop', 'stateTargets'];
        for (const key of staleKeys) delete kept[key];
        // Evidence tags belong to the previous task's classification (operation-verification, a READ_ONLY
        // task's impact-evidence, state-verification, ...): a new task starts from the mode's base evidence so
        // it is not asked for proof its own prompt never ordered. A leaked tag also made the stored contract
        // differ from its own re-derivation, which the gate reported as an invariant violation.
        if ((!continuingTask || semanticFromPrompt) && Array.isArray(kept.completionEvidence) && kept.statusReport !== true) {
          const baseMode = persisted.routeSummary.executionMode === 'informational' ? 'local-build' : persisted.routeSummary.executionMode;
          const base = buildExecutionContract(baseMode);
          if (Array.isArray(base?.completionEvidence)) kept.completionEvidence = base.completionEvidence;
        }
        persisted.routeSummary.executionContract = kept;
      }
      // A carried status-report contract must not leak its empty evidence / flag onto a
      // turn that is not itself a status lookup: rebuild the base contract instead.
      const carriedStatus = persisted.routeSummary.executionContract?.statusReport === true && !semantic.statusReport;
      if (carriedStatus && persisted.routingContext?.mutationOrder === true) {
        delete persisted.routeSummary.executionContract;
      }
      if (!carriedStatus || persisted.routingContext?.mutationOrder === true) {
        persisted.routeSummary.executionContract = applyTaskSemantics(
          persisted.routeSummary.executionContract || buildExecutionContract(persisted.routeSummary.executionMode === 'informational' ? 'local-build' : persisted.routeSummary.executionMode), semantic);
        // A continuing turn re-applies the task's own contract: its evidence list stays as classified, never
        // re-unioned with the base of whatever mode this tool event happened to score.
        if (continuingTask && !semanticFromPrompt && semantic === previous.routeSummary?.executionContract
          && Array.isArray(semantic.completionEvidence) && semantic.completionEvidence.length > 0) {
          persisted.routeSummary.executionContract.completionEvidence = [...semantic.completionEvidence];
        }
        if (persisted.contractOrigin !== 'carried-system') persisted.contractOrigin = 'classified';
      }
      if (semantic.taskKind === 'OPERATIONAL' || semantic.taskKind === 'READ_ONLY'
        || (semantic.taskKind === 'CONFIGURATION' && semantic.configurationScope === 'external')) {
        persisted.routeSummary.completionState = buildCompletionState({
          executionMode: persisted.routeSummary.executionMode === 'informational' ? 'local-build' : persisted.routeSummary.executionMode,
          executionContract: persisted.routeSummary.executionContract,
        });
        persisted.routeSummary.continuationState = buildContinuationState({ completionState: persisted.routeSummary.completionState });
      }
    }
    // Guidance carries live state, not classifier defaults. Apply AFTER semantic
    // processing so READ_ONLY/operational state and custom contract fields survive too.
    // This common writer covers provisional, no-route, cache and final emissions.
    if (guidanceTurn) {
      persisted.requestKey = previous.requestKey;
      persisted.routingContext = { ...previous.routingContext };
      persisted.routeSummary ||= {};
      for (const key of ['executionContract', 'expectedSourceFiles', 'expectedSourceProvenance', 'completionState', 'continuationState', 'executionMode']) {
        if (previous.routeSummary[key] !== undefined) persisted.routeSummary[key] = previous.routeSummary[key];
        else delete persisted.routeSummary[key];
      }
      persisted.contractOrigin = previous.contractOrigin;
      persisted.fingerprint = buildRouteStateFingerprint(persisted);
    }
    // Keep a parked implementation contract alive across further answer/status turns of the
    // same session (previous is already session-scoped); a fresh implementation route drops it.
    if (!persisted.suspendedContract && previous.suspendedContract
      && (!persisted.routeSummary || persisted.routeSummary.executionContract?.statusReport)) {
      persisted.suspendedContract = previous.suspendedContract;
    }
    // An owner-typed /ukit:sol-review starts its own task and binds Sol to it. A read-only-sounding goal must not
    // leave the previous contract parked: the next Edit/Write would restore it, swap the route back to the old
    // task and silently unbind Sol (plan → task-mismatch, edit gate off).
    if (solReviewExpansion || solReviewTurn?.kind === 'activate') delete persisted.suspendedContract;
    if (persisted.semanticDiagnostic?.status === 'invariant-violation' && previous.routeSummary?.executionContract) {
      persisted.routeSummary.executionContract = previous.routeSummary.executionContract;
    }
    if (persisted.contractOrigin === 'classified' && persisted.routingContext?.lastExplicitUserPromptText) {
      const intentInput = { promptText: persisted.routingContext.lastExplicitUserPromptText,
        targetFile: persisted.routingContext.targetFile || '', taskInstanceId: persisted.taskInstanceId, sessionId };
      persisted.semanticIdentity = semanticContractIdentity(intentInput);
      const analysis = analyzeTaskIntent(intentInput);
      persisted.semanticProvenance = { engineVersion: analysis.engineVersion, actions: analysis.actions,
        spans: analysis.spans.map(({ raw, ...span }) => span) };
    }
    // Persistence revision prevents byte-identical ABA; it is not ownership authority.
    if (sessionId) persisted.routePersistenceRevision = crypto.randomUUID();
    text = JSON.stringify(persisted);
    // Publication: pending marker -> shared write -> final sidecar (the commit point). We hold the sidecar
    // lock, so no other route writer can change either file in between: when the shared write fails and the
    // shared slot is provably unchanged, restore the previous committed sidecar instead of stranding a
    // pending marker that would make a still-valid previous route unreadable.
    const readOrNull = async (file) => { try { return await fsp.readFile(file, 'utf8'); } catch (error) { if (error.code === 'ENOENT') return null; throw error; } };
    const priorSidecar = sessionId ? await readOrNull(sessionRoutePath) : null;
    const priorShared = sessionId ? await readOrNull(statePath) : null;
    // The pending marker is the only session record while the publication is in flight: it carries the owner STOP
    // (from this publication, else the committed sidecar it replaces) so an interrupted publication cannot lift it.
    const committedStop = (() => {
      try {
        const committed = priorSidecar === null ? null : JSON.parse(priorSidecar);
        return committed?.ownerControl?.kind === 'stop' && committed.sessionId === sessionId ? committed.ownerControl : null;
      } catch { return null; }
    })();
    const markerControl = persisted.ownerControl ?? committedStop;
    // Re-check under the sidecar lock, right before the first write: if the kill marker already landed (or the
    // deadline fired) this publication must abort, never overwrite the marker. A publication that passed this
    // point has written its own pending marker first, so a hard exit mid-way still fails closed.
    if (deadlineReached) throw new Error('hook deadline reached before route publication');
    if (sessionId) await writeJsonFileAtomic(sessionRoutePath, JSON.stringify({ sessionId, engine: routeEngine, taskInstanceId, routeGeneration: persisted.routeGeneration, routePersistenceRevision: persisted.routePersistenceRevision, routePublicationIncomplete: true, ...(markerControl ? { ownerControl: markerControl } : {}) }));
    try {
      await writeJsonFileAtomic(statePath, text);
    } catch (error) {
      if (sessionId) {
        let sharedNow;
        try { sharedNow = await readOrNull(statePath); } catch { sharedNow = undefined; }
        if (sharedNow !== undefined && sharedNow === priorShared) {
          try {
            if (priorSidecar === null) await fsp.rm(sessionRoutePath, { force: true });
            else await writeJsonFileAtomic(sessionRoutePath, priorSidecar);
          } catch { /* the pending marker stays: readers fail closed */ }
        }
      }
      throw error;
    }
    // Read-back verification is only meaningful under the session sidecar lock; sessionless
    // routers share the slot unserialized, so a newer legitimate write is not a failed one.
    if (sessionId) {
      const readBack = await fsp.readFile(statePath, 'utf8');
      let foreign = false;
      if (readBack !== text) { try { foreign = String(JSON.parse(readBack)?.sessionId || '').trim() !== sessionId; } catch {} }
      // Another session may legitimately publish to the single shared slot right after our rename;
      // only a same-session mismatch (or unreadable bytes) means our own write did not land.
      if (readBack !== text && !foreign) throw new Error('shared route verification failed');
    }
    if (!sessionId) return persisted;
    const dir = path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state');
    const sidecar = path.join(dir, `${String(sessionId).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`);
    await writeJsonFileAtomic(sidecar, text);
    if (await fsp.readFile(sidecar, 'utf8') !== text) throw new Error('sidecar route verification failed');
    return persisted;
  }
  expectedRouteVersion = sessionId ? await readRouteVersion() : null;
  const storedPrevious = await readJson(statePath, {});
  // The shared slot may belong to another session; recover only our owned sidecar.
  const sessionSidecarRead = sessionId
    ? await readJson(path.join(projectRoot, '.ukit', 'storage', 'cache', 'route-state', `${sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'}.json`), {})
    : {};
  const sidecarPrevious = sessionId && String(storedPrevious?.sessionId || '').trim() !== sessionId ? sessionSidecarRead : {};
  // Only a COMMITTED publication is a previous route: a pending marker, or a shared document whose
  // revision the sidecar never confirmed, is an interrupted write and must not seed task continuity.
  // Legacy state without a persistence revision keeps its old meaning.
  const publishedPrevious = (state) => {
    if (!sessionId || String(state?.sessionId || '').trim() !== sessionId) return true;
    if (state.routePublicationIncomplete || sessionSidecarRead.routePublicationIncomplete) return false;
    if (!state.routePersistenceRevision) return true;
    return sessionSidecarRead.routePersistenceRevision === state.routePersistenceRevision;
  };
  let previous = sessionId
    ? [storedPrevious, sidecarPrevious].find((state) => String(state?.sessionId || '').trim() === sessionId && publishedPrevious(state)) || {}
    : storedPrevious;
  const explicitContinuationPrompt = /^(?:continue|resume|keep going|go on|proceed|tiep tuc|lam tiep)(?:\s+(?:with\s+)?(?:the\s+|this\s+)?(?:previous\s+|last\s+|current\s+|same\s+)?(?:implementation\s+)?(?:task|work))?(?:\s+(?:thoi|di|đi|nhe|nao|nua|a|ha|please|pls|now|then))*\s*[.!]?$/i.test(
    extractPrompt(payload).normalize('NFD').replace(/[̀-ͯ]/g, '').trim());
  // A bare "yes / ok / có / được / ừ" is normally a social turn that parks the previous contract. When it
  // ANSWERS a question the agent itself just asked ("shall I apply the fix?"), it is the owner's go-ahead for
  // that same task: parking the contract there let the agent stop without the edit it had just offered.
  // Proof is host-authored only: the last assistant text in this session's transcript must end with a
  // question. No transcript (or anything else in between) keeps the conservative parking behaviour.
  // An owner answer that just confirmed a registered owner-only proposal (sol-review-gate.mjs resolved it earlier in
  // this chain) continues the same task: the proposal's consumedBy hash must match this very prompt.
  const confirmedProposalTurn = await (async () => {
    if (payload.tool_name || !sessionId) return false;
    try {
      const dir = path.join(projectRoot, '.ukit', 'storage', 'confirmations');
      const sidFile = (() => { const s = sessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default'; return s === sessionId && s === s.toLowerCase() ? s : `${s.slice(0, 80).toLowerCase()}~${crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 16)}`; })();
      const p = JSON.parse(await fsp.readFile(path.join(dir, `${sidFile}.json`), 'utf8'));
      return p?.status === 'confirmed' && p.sessionId === sessionId && Date.now() - Number(p.resolvedAt) < 120000
        && p.consumedBy === crypto.createHash('sha256').update(String(extractPrompt(payload).trim())).digest('hex').slice(0, 16);
    } catch { return false; }
  })();
  const affirmativeAnswerTurn = confirmedProposalTurn || (() => {
    if (payload.tool_name || !sessionId) return false;
    const armed = previous.routeSummary?.executionContract?.completionEvidence?.length
      || previous.suspendedContract?.routeSummary?.executionContract?.completionEvidence?.length;
    if (!armed) return false;
    const raw = extractPrompt(payload).trim();
    if (!raw || raw.length > 40) return false;
    const tokens = raw.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd')
      .replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
    if (tokens.length === 0 || tokens.length > 4) return false;
    const yes = new Set(['ok', 'okay', 'oke', 'yes', 'yep', 'yeah', 'co', 'duoc', 'vang', 'da', 'u', 'uh', 'dong', 'y']);
    const soft = new Set(['nhe', 'nha', 'please', 'pls']);
    if (!tokens.some((t) => yes.has(t)) || !tokens.every((t) => yes.has(t) || soft.has(t))) return false;
    if (tokens.some((t, i) => t === 'dong' && tokens[i + 1] !== 'y')) return false;
    const tp = payload.transcript_path ?? payload.transcriptPath;
    if (!tp || typeof tp !== 'string') return false;
    try {
      const fd = fs.openSync(tp, 'r');
      try {
        const size = fs.fstatSync(fd).size;
        const len = Math.min(size, 256 * 1024);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        const lines = buf.toString('utf8').split('\n');
        const textOf = (entry) => {
          const content = entry?.message?.content;
          if (typeof content === 'string') return content;
          if (!Array.isArray(content)) return '';
          return content.filter((part) => part?.type === 'text' && typeof part.text === 'string').map((part) => part.text).join('\n');
        };
        for (let i = lines.length - 1; i >= 0; i -= 1) {
          const line = lines[i];
          if (!line || !(line.includes('"assistant"') || line.includes('"user"'))) continue;
          let entry; try { entry = JSON.parse(line); } catch { continue; }
          if (entry?.isSidechain === true || (entry?.sessionId && entry.sessionId !== sessionId)) continue;
          const text = textOf(entry).trim();
          if (!text) continue; // tool calls / tool results carry no prose
          if (entry.type === 'user') {
            if (entry.isMeta === true || text === raw) continue; // this very prompt, already written by the host
            return false; // another owner turn sits between the question and this reply
          }
          if (entry.type !== 'assistant') continue;
          return /[?？][\s)\]"'*_`]*$/.test(text.slice(-400));
        }
      } finally { fs.closeSync(fd); }
    } catch { /* unreadable transcript: no proof */ }
    return false;
  })();
  const continuationPrompt = explicitContinuationPrompt || affirmativeAnswerTurn;
  // Restore a contract parked by an informational turn: only for the SAME session, and only
  // on an explicit continuation or a mutating tool event (never a fresh prompt, which routes on its own,
  // and never a read during an answer/status turn: that must not resurrect write debt).
  const parkedContract = previous.suspendedContract;
  if ((!previous.routeSummary || previous.routeSummary?.executionContract?.statusReport) && parkedContract?.routeSummary && parkedContract.taskInstanceId
    && sessionId && parkedContract.sessionId === sessionId
    && (continuationPrompt || /^(?:Edit|Write|MultiEdit|NotebookEdit)$/.test(String(payload.tool_name || '')))) {
    previous = { ...previous, taskInstanceId: parkedContract.taskInstanceId, routeSummary: parkedContract.routeSummary,
      requestKey: parkedContract.requestKey, routingContext: parkedContract.routingContext || previous.routingContext,
      semanticIdentity: parkedContract.semanticIdentity, semanticDiagnostic: parkedContract.semanticDiagnostic,
      contractOrigin: parkedContract.contractOrigin };
    delete previous.suspendedContract;
  }
  // A turn the SYSTEM injected (a harness /loop wakeup, or the post-compaction "session is being
  // continued" summary) is not a new user task: it resumes the previous one. Minting a fresh task id
  // here dropped the task's evidence and re-derived a contract from the wakeup's own wording
  // (a prompt that lists "git push / npm publish" became a new MIXED git-integrity operation that a
  // verification-only turn can never satisfy). Only transcript metadata set by the harness or the
  // fixed compaction preamble counts - never the prompt's claims about itself.
  let coordinationTurn = false;
  // UKit v4: the Stop completion gate no longer injects continuation prompts, so no prompt is ever
  // bound as the gate's own voice. A legacy gate-shaped prompt is handled below as an inert hook echo.
  const promptOrigin = String(payload.ukit_prompt_origin ?? '').trim().toLowerCase();
  const ownerControlTurn = Boolean(sessionId && promptOrigin !== 'system' && !payload.tool_name
    && (classifyOwnerControl(extractPrompt(payload)).kind === 'stop'
      || (payload.ukit_harness === 'omp' && payload.ukit_owner_input === 'contains-stop')));
  const systemOriginTurn = (() => {
    const promptTrim = extractPrompt(payload).trim();
    if (!promptTrim) return false;
    if (ownerControlTurn && previous.taskInstanceId) return true;
    if (/^This session is being continued from a previous conversation/i.test(promptTrim)) return true;
    // Bridge-owned metadata only (ukit-bridge.js maps the host's session-stop-continuation
    // attribution); an arbitrary prompt prefix proves nothing and is never trusted here.
    if (payload.ukit_harness === 'omp' && promptOrigin === 'system') return true;
    const tp = payload.transcript_path ?? payload.transcriptPath;
    if (!tp || typeof tp !== 'string') return false;
    try {
      const fd = fs.openSync(tp, 'r');
      try {
        const size = fs.fstatSync(fd).size;
        const len = Math.min(size, 128 * 1024);
        const buf = Buffer.alloc(len);
        fs.readSync(fd, buf, 0, len, size - len);
        const lines = buf.toString('utf8').split('\n');
        // Host-authored proof of a PEER delivery: a queued_command attachment whose origin the host
        // stamped as 'peer', bound to this session and to the exact prompt text. The envelope text
        // alone is never proof (a human can paste it); only the host's attachment counts.
        const peerDeliveryIds = new Set();
        for (const l of lines) {
          if (!l || !l.includes('queued_command')) continue;
          let a; try { a = JSON.parse(l); } catch { continue; }
          const at = a?.attachment;
          if (a.type === 'attachment' && at?.type === 'queued_command' && at.origin?.kind === 'peer'
            && typeof at.delivery_id === 'string' && sessionId && a.sessionId === sessionId
            && typeof at.prompt === 'string' && at.prompt.trim() === promptTrim) {
            peerDeliveryIds.add(at.delivery_id);
          }
        }
        // A /loop fire queued behind a busy turn is delivered only when that turn ends, so its
        // scheduled_task_fire record can sit behind the busy turn's assistant entries and beyond the
        // 128KB tail (BAGuide/UKit incident: 177KB, 7 minutes). Such a fire is still provenance while
        // it is UNCONSUMED: the host writes the meta user entry carrying scheduledFireId only after this
        // hook runs, so a fire whose id no later entry references has not been delivered yet. Same
        // session, same prompt-match rule as the current-turn path, bounded scan and age.
        const fireMatches = (entry) => {
          if (!(entry?.type === 'system' && entry.subtype === 'scheduled_task_fire' && sessionId && entry.sessionId === sessionId
            && typeof entry.taskId === 'string' && entry.taskId.trim() && typeof entry.prompt === 'string')) return false;
          const fired = entry.prompt.trim();
          const firedBase = fired.replace(/(?:\u2026|\.{3})+$/, '').trim();
          // Prefix match only for a CLIPPED fire (ellipsis, or at the host's ~200-char clip, which real fires
          // reach without an ellipsis); an unclipped fire plus owner-appended text is an owner prompt.
          const clipped = firedBase !== fired || entry.prompt.length >= 190;
          return Boolean(fired && (fired === promptTrim || (clipped && firedBase.length >= 40 && promptTrim.startsWith(firedBase))));
        };
        {
          const wideLen = Math.min(size, 8 * 1024 * 1024);
          const wide = wideLen > len ? Buffer.alloc(wideLen) : buf;
          if (wide !== buf) fs.readSync(fd, wide, 0, wideLen, size - wideLen);
          const consumedFireIds = new Set();
          let pendingFire = null;
          for (const l of wide.toString('utf8').split('\n')) {
            if (!l || !(l.includes('scheduled_task_fire') || l.includes('scheduledFireId'))) continue;
            let e; try { e = JSON.parse(l); } catch { continue; }
            if (typeof e?.scheduledFireId === 'string') consumedFireIds.add(e.scheduledFireId);
            if (fireMatches(e) && typeof e.uuid === 'string') pendingFire = e;
          }
          const fireAge = pendingFire ? Date.now() - Date.parse(pendingFire.timestamp || '') : NaN;
          if (pendingFire && !consumedFireIds.has(pendingFire.uuid) && Number.isFinite(fireAge) && fireAge >= 0 && fireAge <= 6 * 60 * 60 * 1000) {
            if (classifyTaskSemantics({ promptText: promptTrim }).taskKind === 'READ_ONLY') {
              coordinationTurn = true;
              return false;
            }
            return true;
          }
        }
        let deliveryCurrent = true;
        for (let i = lines.length - 1; i >= 0; i -= 1) {
          const line = lines[i];
          if (!line) continue;
          let entry; try { entry = JSON.parse(line); } catch { continue; }
          // A response after a queued delivery means that delivery belongs to an earlier turn;
          // never let its text exempt a later owner prompt. Host hook metadata may follow the
          // delivery before this hook runs, but an assistant message is a turn boundary.
          if (entry.type === 'assistant' && entry.isSidechain !== true) deliveryCurrent = false;
          // Queued deliveries are not user orders. Require the host's consumed delivery record, exact
          // content and this session's owner. An enqueue, a foreign delivery or a human-pasted envelope
          // is not proof. A peer agent-message counts only with the host's peer attachment for that delivery.
          if (deliveryCurrent && entry.type === 'queue-operation' && entry.operation === 'remove'
            && entry.reason === 'absorbed_mid_turn' && entry.deliveryId
            && sessionId && entry.sessionId === sessionId
            && typeof entry.content === 'string' && entry.content.trim() === promptTrim
            && (/^<cross-session-message\s/.test(promptTrim)
              || (/^<agent-message\s/.test(promptTrim) && peerDeliveryIds.has(entry.deliveryId)))) {
            coordinationTurn = true;
            return false;
          }
          // Host-authored wakeup provenance that exists at hook time: the scheduled_task_fire system
          // entry (the meta user entry is written only AFTER this hook runs). Same session, a task id,
          // the current turn, and the prompt equal to - or a >=40 char truncated prefix of (the /loop
          // fire record clips to ~200 chars) - the typed prompt. A human typing the text leaves no fire.
          if (deliveryCurrent && fireMatches(entry)) {
            if (classifyTaskSemantics({ promptText: promptTrim }).taskKind === 'READ_ONLY') {
              coordinationTurn = true;
              return false;
            }
            return true;
          }
          if (entry.type !== 'user' || entry.isSidechain === true) continue;
          const content = entry.message?.content;
          const text = (typeof content === 'string' ? content
            : Array.isArray(content) ? content.map((b) => (b?.type === 'tool_result' ? '\u0000' : b?.text || '')).join('\n') : '').trim();
          if (!text || text.includes('\u0000') || /^Stop hook feedback/i.test(text)) continue;
          if (entry.isMeta === true && entry.promptSource === 'system' && entry.turnOrigin === 'system'
            && text === promptTrim && /^\[Cross-session (?:idle|delivery) notice\]/.test(text)) {
            coordinationTurn = true;
            return false;
          }
          // Idle-session peer delivery (real host shape, host 2.1.322): queue-operation enqueue + dequeue (no
          // content/origin) then ONE meta user entry stamped origin.kind 'peer' / turnOrigin 'peer' /
          // promptSource 'system'. The hook payload prompt is the bare envelope block; the transcript entry
          // holds the host's banner line + block + one-paragraph trailer. The branch requires the same
          // session, the current turn (the assistant boundary above already cleared deliveryCurrent), the
          // prompt occurring exactly once in the entry text, only the known banner line (or nothing) before
          // it, and only a known single-line trailer (or nothing) after it. Any other extra text is not
          // proof. A human paste leaves origin.kind 'human' / promptSource 'typed' and never matches.
          if (deliveryCurrent && entry.isMeta === true && entry.promptSource === 'system' && entry.turnOrigin === 'peer'
            && entry.origin?.kind === 'peer' && sessionId && entry.sessionId === sessionId) {
            const at = text.indexOf(promptTrim);
            const before = at < 0 ? null : text.slice(0, at).trim();
            const after = at < 0 ? null : text.slice(at + promptTrim.length).trim();
            if (at >= 0 && text.indexOf(promptTrim, at + 1) < 0
              && (before === '' || before === 'Another Claude session sent a message:')
              && (after === '' || (!after.includes('\n') && /^(?:This came from another Claude session|That "other Claude session" is an agent)\b/.test(after)))) {
              coordinationTurn = true;
              return false;
            }
          }
          if (entry.isMeta === true && entry.turnOrigin === 'scheduled'
            && entry.promptSource === 'system' && entry.scheduledTaskId
            && entry.sessionId === sessionId && text === promptTrim
            && classifyTaskSemantics({ promptText: promptTrim }).taskKind === 'READ_ONLY') {
            coordinationTurn = true;
            return false;
          }
          // A peer-stamped record is delivery proof only inside this session; another session's record
          // (or a stale one) never exempts this prompt.
          if (entry.turnOrigin === 'peer' || entry.origin?.kind === 'peer') return false;
          return entry.isMeta === true && (entry.turnOrigin === 'scheduled' || entry.promptSource === 'system')
            && text === promptTrim;
        }
      } finally { fs.closeSync(fd); }
    } catch {}
    return false;
  })();
  // A notification has no task boundary or routing authority. Leave even an
  // incomplete contract untouched; peer prose cannot clear or create its debt.
  if (coordinationTurn) process.exit(0);
  // Guidance-only supplement (3.4.67): order-free note on open work appends to the same task.
  // Requires active prior work and guidance-only text, else fresh identity.
  const GUIDANCE_LOOKUP_ORDER = /\b(?:audit|inspect|review|analy[sz]e|explain|read|investigate|debug|forensic|check|status|report|show|summari[sz]e|result|results|translate|compare|kiem tra|phan tich|dieu tra|trang thai|ket qua|bao cao|tim hieu|dich|so sanh)\b/;
  // Noun-framed "thay đổi" is a measurement, not the imperative; the frame must sit immediately before.
  const GUIDANCE_NOUN_FRAME_CHANGE = /\b(?:theo|sau|khoi luong|so luong|quy mo|volume|amount|scope|pham vi)\s+thay doi\b/g;
  // Framing (raw text): needs policy evidence (version, policy/release noun, preservation verb, negation).
  const GUIDANCE_FRAME = /(?:\d+\.\d+)|\b(?:guidance|policy|release|publish|patch|minor|major|breaking|scope|version|keep|remains?|stays?|preserve|unchanged|giu|bao toan|phien ban|phat hanh|khong|dung|chua|do not|does not|don't|cannot|must not)\b/;
  // Linkage: the note must presuppose in-flight work; framing alone never binds.
  const GUIDANCE_LINKAGE = /\b(?:this|current|in-flight|ongoing|active)\s+(?:task|work|change|scope|one)\b|\bthis\s+one\b|\bthay doi thuc te\b|\bactual changes\b|\bban sua\b|\bviec dang lam\b|\bdang lam\b|\bhien tai\b|\bsau audit\b|\bafter audit\b|\b(?:thay doi|viec|task|lan|cong viec)\s+nay\b/;
  // Questions are answer-only turns.
  const GUIDANCE_QUESTION = /\?|^(?:what|which|when|who|whom|whose|how|why|where|is|are|am|do|does|did|can|could|should|would|will|shall|may|co|ai|gi|sao|nao|the nao|khi nao)\b/;
  // Order vocabularies are named once; residue predicates and the temporal head share them.
  const GUIDANCE_ANY_ORDER_VERBS = 'bump|upgrade|downgrade|publish|deploy|nang\\s+cap';
  const GUIDANCE_LEADING_ORDER_VERBS = 'bump|upgrade|downgrade|nang(?:\\s+cap)?|ha|giam|raise|publish|deploy|ship|release|phat\\s+hanh|update|cap\\s+nhat';
  const GUIDANCE_ANY_ORDER = new RegExp(`\\b(?:${GUIDANCE_ANY_ORDER_VERBS})\\b`);
  // A residue opening with a version/imperative verb is a direct order.
  const GUIDANCE_LEADING_ORDER = new RegExp(`^\\s*(?:please\\s+)?(?:${GUIDANCE_LEADING_ORDER_VERBS})\\b`);
  // Mirror of route-task.mjs shortVersionPolicyText (keep in parity).
  const SHORT_POLICY_MAX_CHARS = 120;
  const SHORT_POLICY_MARKER = /\b(?:neu|if|khi|when)\b/;
  const SHORT_POLICY_CLAUSE_SPLIT = /[;\n]|\.(?!\d)/;
  // Shared mutation vocabulary (= route-task.mjs GUIDANCE_MUTATION_VERBS).
  const GUIDANCE_MUTATION_VERBS = 'implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|sua|them|tao|xoa|doi|thay\\s+the|cap\\s+nhat|viet|chay|cai|chinh|trien\\s+khai|cau\\s+hinh';
  const GUIDANCE_MUTATION_VERB = new RegExp(`\\b(?:${GUIDANCE_MUTATION_VERBS})\\b`);
  // Start-anchored order head of a temporal reference (full vocabulary); LOOKUP verbs stay absent.
  const GUIDANCE_TEMPORAL_ORDER_HEAD = new RegExp(`^(?:sau|after)\\s+(?:${GUIDANCE_MUTATION_VERBS}|${GUIDANCE_ANY_ORDER_VERBS}|${GUIDANCE_LEADING_ORDER_VERBS})\\b`);
  // Execution tail: sau/after + optional đó/that/thì/then + an order verb. Checked before reference removal.
  const GUIDANCE_TEMPORAL_EXECUTION = new RegExp(`\\b(?:sau|after)\\s+(?:(?:do|that)[\\s,:;]+)?(?:(?:thi|then)[\\s,:;]+)?(?:please\\s+)?(?:${GUIDANCE_MUTATION_VERBS}|${GUIDANCE_ANY_ORDER_VERBS}|${GUIDANCE_LEADING_ORDER_VERBS})\\b`);
  const CONDITION_HEAD_ORDER = new RegExp(`\\b(?:${GUIDANCE_MUTATION_VERBS}|publish|release|push|commit|bump|upgrade|downgrade)\\b`);
  // Noun/policy frames strip from the head only; subject+verb ("bạn sửa config") never strips.
  const CONDITION_HEAD_NOUN_FRAME = /\b(?:(?:vai|mot|may|nhung|cac|hai|ba|bon|nam|\d+)\s+ban|(?:the|an?|this))\s+(?:sua|cap\s+nhat|fix|update|change|run|add)\b|\b(?:update|cap\s+nhat)\s+nhieu\b(?=\s*(?:thi|then|[,.;:]|$))|\bthay\s+doi\s+(?:lon|nho)\b(?=\s*(?:thi|then|[,.;:]|$))/g;
  // A slash compound is neutral only inside one local nominal chain; otherwise it fails closed.
  const GUIDANCE_COMPOUND_NOUN = /\b[a-z]+\/[a-z]+\b/g;
  const GUIDANCE_COMPOUND_WORK_AREA = /\b(?:neu|if|khi|when)\b[^.!?\n]*(?:\bchanges\b|\bthay\s+doi\b)[^.!?\n]*\b(?:lon|nho|nhieu)\b\s*:\s*hoan\s+thien\s+(?:dang\s+ke\s+)?$/;
  const guidanceCompoundOrKeep = (compound, offset, text) => {
    const separator = compound.indexOf('/');
    if (GUIDANCE_MUTATION_VERB.test(compound.slice(0, separator)) && GUIDANCE_MUTATION_VERB.test(compound.slice(separator + 1))) return compound;
    const construction = GUIDANCE_COMPOUND_WORK_AREA.exec(text.slice(0, offset));
    if (!construction || /\b(?:thi|then)\b/.test(construction[0]) || !/^\s*(?:$|[,.;:)\n])/.test(text.slice(offset + compound.length))) return compound;
    return ' ';
  };
  const CONDITION_HEAD_SPAN = /\b(?:if|neu)\s+[^.,;:\n]*?(?:\b(?:thi|then)\b|(?=[.,;:\n]|$))/g;
  const SHORT_POLICY_TERMINATOR = /\b(?:thi|then)\b|[,;]|\.(?!\d)/;
  const SHORT_POLICY_GLUE = /\b(?:go|to|len|make|bump|use|dung|switch|move|up)\b/;
  const SHORT_POLICY_VERSION_TEST = /\d+\.(?:\d+|x)/;
  const SHORT_POLICY_VERSION_ALL = /\b(?:ban\s+|version\s+)?\d+\.(?:\d+|x)(?:\.\d+)?\b/g;
  const SHORT_POLICY_CONDITION_ORDER = /\b(?:publish|deploy|release|push|commit|ship|bump|upgrade|sua|edit|fix|change|config)\b/;
  // 'update' is not bare-allowlisted; it survives only via the magnitude frame strip.
  const SHORT_POLICY_ALLOWED = new Set(['neu', 'khi', 'if', 'when', 'thi', 'then', 'can', 'need', 'needs', 'needed', 'updates', 'nhieu', 'many', 'it', 'this', 'grows', 'thay', 'doi', 'lon', 'big', 'len', 'go', 'to', 'make', 'bump', 'use', 'dung', 'switch', 'move', 'up', 'only', 'cu', 'luon', 'nhe', 'ban', 'minor', 'patch']);
  const shortVersionPolicyText = (folded) => {
    if (folded.length > SHORT_POLICY_MAX_CHARS) return false;
    // Clause structure: every clause must itself be conditional (mirror of route-task.mjs).
    const clauses = folded.split(SHORT_POLICY_CLAUSE_SPLIT).map((clause) => clause.trim()).filter(Boolean);
    if (clauses.some((clause) => !SHORT_POLICY_MARKER.test(clause))) return false;
    const marker = SHORT_POLICY_MARKER.exec(folded);
    if (!marker) return false;
    const tail = folded.slice(marker.index + marker[0].length);
    const term = SHORT_POLICY_TERMINATOR.exec(tail);
    let consequent;
    if (term) consequent = tail.slice(term.index + term[0].length);
    else if (marker.index > 0) consequent = folded.slice(0, marker.index);
    else {
      const glue = SHORT_POLICY_GLUE.exec(tail);
      if (!glue) return false;
      if (SHORT_POLICY_CONDITION_ORDER.test(tail.slice(0, glue.index))) return false;
      consequent = tail.slice(glue.index);
    }
    if (!SHORT_POLICY_VERSION_TEST.test(consequent)) return false;
    // Judge the whole sentence (route-task.mjs mirror); magnitude noun frames stripped.
    const words = folded.replace(SHORT_POLICY_VERSION_ALL, ' ').replace(CONDITION_HEAD_NOUN_FRAME, ' ').split(/[^a-z]+/).filter(Boolean);
    return words.every((word) => SHORT_POLICY_ALLOWED.has(word));
  };
  const guidanceTurn = (() => {
    const candidate = String(extractPrompt(payload) ?? '').trim();
    if (!candidate || payload.tool_name || continuationPrompt || systemOriginTurn) return false;
    if (candidate.length > 2000) return false;
    if (/^UKit completion gate:/.test(candidate)) return false;
    if (normalizeRelativeFile(projectRoot, payload.tool_input?.file_path || payload.file_path || '')) return false;
    if (isPureGreetingPrompt({ promptText: candidate, commandText: '' })) return false;
    const folded = candidate.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
    if (GUIDANCE_QUESTION.test(folded)) return false;
    // Short conditional version-policy note: self-describing (route-task.mjs mirror).
    const shortPolicy = shortVersionPolicyText(folded);
    if (!shortPolicy) {
    if (!GUIDANCE_FRAME.test(folded)) return false;
    if (!GUIDANCE_LINKAGE.test(folded)) return false;
    // Compound nouns (create/coverage) stripped; execution compounds (implement/apply) survive.
    const orderProbe = folded.replace(GUIDANCE_NOUN_FRAME_CHANGE, ' changes ').replace(GUIDANCE_COMPOUND_NOUN, guidanceCompoundOrKeep);
    if (hasMutationOrder({ promptText: orderProbe, commandText: '' })) return false;
    // Conditional heads are checked against the full vocabulary before the strip removes them.
    for (const head of orderProbe.match(CONDITION_HEAD_SPAN) || []) {
      if (CONDITION_HEAD_ORDER.test(head.replace(CONDITION_HEAD_NOUN_FRAME, ' '))) return false;
    }
    // Quotes and negations are neutralized first. A negation ends at a clause boundary or a
    // sequencing/contrast word; coordination ("or publish") stays negated.
    const guidanceSanitized = orderProbe
      .replace(/"[^"\n]*"|«[^»\n]*»/g, ' ')
      .replace(/\b(?:do not|don't|dont|must not|never|not|khong(?:\s+duoc)?|dung|chua)\b(?:(?!\b(?:but|nhung|tuy nhien|however|although|then|roi|va\s+sau|sau\s+do|after\s+that)\b)[^.,;:\n—])*/g, ' ');
    if (GUIDANCE_TEMPORAL_EXECUTION.test(guidanceSanitized)) return false;
    const guidanceResidue = guidanceSanitized
      .replace(/\b(?:if|neu)\s+[^.,;:\n]*?(?:\b(?:thi|then)\b|(?=[.,;:\n]|$))/g, ' ')
      // Temporal framing strips only when sau/after does not start a recognized order.
      .replace(/\b(?:sau|after)\s+[a-z]+/g, (temporal, offset, text) => (GUIDANCE_TEMPORAL_ORDER_HEAD.test(text.slice(offset)) ? temporal : ' '));
    // LEADING is start-anchored, so it also applies to each affirmative clause head.
    const guidanceHeads = [guidanceResidue, ...[...guidanceResidue.matchAll(/[.,;:\n—]|\b(?:then|roi|va\s+sau|sau\s+do|after\s+that|but|nhung|tuy\s+nhien|however|although)\b/g)].map((m) => guidanceResidue.slice(m.index + m[0].length))];
    // A head whose order verb is the subject of a finite declarative predicate is a preservation note;
    // a bare "unchanged" complement never exempts, and an affirmative "and/va <order verb>" tail keeps the order.
    const DECLARATIVE_SUBJECT_PREDICATE = new RegExp(`^\\s*(?:policy|version|config|chinh\\s+sach)\\s+(?:remains?|stays?|van|se\\s+giu\\s+nguyen|giu\\s+nguyen|khong\\s+doi)\\b|^\\s*(?:release|phat\\s+hanh)\\s+(?:notes?|policy|chinh\\s+sach)\\s+(?:remains?|stays?|van|giu\\s+nguyen|khong\\s+doi)\\b|^\\s*(?:phat\\s+hanh|release)\\s+van\\s+theo\\s+(?:policy|chinh\\s+sach)\\b`);
    const AFFIRMATIVE_COORDINATED_TAIL = new RegExp(`\\b(?:and|va)\\s+(?:please\\s+)?(?:${GUIDANCE_LEADING_ORDER_VERBS}|${GUIDANCE_ANY_ORDER_VERBS})\\b(?!\\s+(?:notes?|policy|chinh\\s+sach)\\s+(?:remains?|stays?|van|giu\\s+nguyen|khong\\s+doi)\\b)`);
    if (guidanceHeads.some((head) => GUIDANCE_LEADING_ORDER.test(head) && !(DECLARATIVE_SUBJECT_PREDICATE.test(head) && !AFFIRMATIVE_COORDINATED_TAIL.test(head)))) return false;
    if (AFFIRMATIVE_COORDINATED_TAIL.test(guidanceResidue) && guidanceHeads.some((head) => DECLARATIVE_SUBJECT_PREDICATE.test(head))) return false;
    if (GUIDANCE_ANY_ORDER.test(guidanceResidue)) return false;
    if (GUIDANCE_MUTATION_VERB.test(guidanceResidue)) return false;
    if (GUIDANCE_LOOKUP_ORDER.test(guidanceResidue.replace(/\b(?:sau|after)\s+[a-z]+/g, (temporal, offset, text) => (GUIDANCE_TEMPORAL_ORDER_HEAD.test(text.slice(offset)) ? temporal : ' ')))) return false;
    }
    // Re-anchored linkage: "keep this work on the X" names X as the NOTE's topic. X binds only
    // when EVERY content word of X matches the task's own explicit prompt. Scope reading is
    // deterministic, not semantic: the phrase may contain slashes, ampersands, dotted FILE
    // names (punctuation followed by an alphanumeric stays inside the scope, so
    // "package.json" is one name, never truncated to "package") and quoted or parenthesized
    // parts (parentheticals are asides and are stripped); it ends at punctuation, a NEWLINE
    // or end of text. Words of 2-3 chars (API, CLI, MCP) count by EXACT equality; longer
    // words match only as prefix + bound morphology suffix ("deployment" ~ "deploy"), so a
    // prefix share alone never binds ("contractor" is not "contract", "production backlog"
    // is not "deploy to production"). Quantifier and temporal fragments (only/just/also/
    // for now/...) are never scope words. All this keeps the P0 isolation: receipt or
    // backlog reading never inherits a deploy order.
    const reanchoredScope = folded.match(/\b(?:this|current)\s+(?:work|task|change|one)\s+(?:on|for|about|regarding|within|inside)\s+(?:the\s+|this\s+|our\s+)?([a-z0-9][a-z0-9 .\/_()&'-]*?)(?=[!?:;,]|\.(?![a-z0-9])|\r|\n|$)/);
    if (reanchoredScope) {
      const priorPrompt = String(previous.routingContext?.lastExplicitUserPromptText ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').toLowerCase();
      if (priorPrompt) {
        const scopeWords = reanchoredScope[1].replace(/[()]/g, ' ').replace(/\.(?![a-z0-9])/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 2
          && !['work', 'task', 'this', 'that', 'scope', 'current', 'focus', 'focused', 'change', 'note', 'plan', 'only', 'just', 'also', 'too', 'still', 'again', 'first', 'next', 'then', 'now', 'later', 'the', 'and', 'for', 'our', 'its', 'with', 'into', 'from', 'of', 'to', 'in', 'on', 'at', 'by', 'or'].includes(w));
        const priorWords = priorPrompt.split(/[^a-z0-9]+/).filter((w) => w.length >= 2);
        const wordMatches = (w) => priorWords.some((p) => {
          if (p === w) return true;
          if (w.length < 4 || p.length < 4) return false;
          const [short, long] = w.length <= p.length ? [w, p] : [p, w];
          return long.startsWith(short) && ['s', 'es', 'ed', 'ing', 'ment', 'ments', 'ion', 'ions', 'ly', 'er', 'ers', 'ation', 'ations'].includes(long.slice(short.length));
        });
        if (scopeWords.length > 0 && !scopeWords.every(wordMatches)) return false;
      }
    }
    if (!previous.taskInstanceId) return false;
    const contract = previous.routeSummary?.executionContract;
    if (!contract?.taskKind) return false;
    if (!Array.isArray(contract.completionEvidence) || contract.completionEvidence.length === 0) return false;
    if (previous.routeSummary?.continuationState?.required === false) return false;
    return true;
  })();
  const handoffSkill = payload.tool_name === 'Skill'
    && /^(?:ukit:)?handoff-fullstack$/.test(String(payload.tool_input?.skill || ''));
  const handoffExpansion = payload.hook_event_name === 'UserPromptExpansion'
    && payload.expansion_type === 'slash_command'
    && /^(?:ukit:)?handoff-fullstack$/.test(String(payload.command_name || ''));
  const ownerResumeTurn = (() => {
    if (previous.ownerControl?.kind !== 'stop' || previous.ownerControl.sessionId !== sessionId || !sessionId || !previous.taskInstanceId
      || payload.tool_name || promptOrigin === 'system' || ownerControlTurn) return false;
    const fold = (text) => String(text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/gi, 'd').toLowerCase();
    const body = fold(extractPrompt(payload)).trim();
    if (!/^(?:continue|resume|keep going|proceed|tiep tuc|lam tiep)\s*[:,\u2013\u2014-]\s*\S/.test(body)) return false;
    const targets = (text) => new Set(fold(text).match(/[\w.-]+\/[\w./-]+|[\w-]+\.[a-z][a-z0-9]{0,7}\b/g) || []);
    const wanted = targets(body);
    const owned = targets(previous.routingContext?.lastExplicitUserPromptText);
    return wanted.size > 0 && [...wanted].every((target) => owned.has(target));
  })();
  // Clause-level continuation ("nếu có tiến triển thì tiếp tục làm", "tiếp tục. không dừng, nhớ check ..."):
  // at least one clause is a bare continuation (optionally behind a conditional head) and EVERY other
  // clause is a non-order by the same predicate that stamps mutationOrder. It binds only to a LIVE contract
  // of this session (never to suspendedContract: only the whole-string explicit continuation restores that),
  // mints nothing when there is none, and never overrides an owner STOP. Any ordering clause -> fresh task.
  const embeddedContinuationPrompt = (() => {
    if (explicitContinuationPrompt || payload.tool_name || ownerControlTurn || !sessionId || !previous.taskInstanceId) return false;
    if (!previous.routeSummary?.executionContract?.completionEvidence?.length || previous.routeSummary.executionContract.statusReport) return false;
    const raw = extractPrompt(payload);
    if (!raw.trim() || raw.length > 1200) return false;
    const fold = (text) => String(text ?? '').normalize('NFD').replace(/\p{M}+/gu, '').replace(/đ/gi, 'd').toLowerCase();
    const CONT ='(?:continue|resume|keep going|go on|proceed|tiep tuc|lam tiep)(?:\\s+(?:lam|viec|di|nhe|nao|nua|a|ha|please|pls|now|then|it|that|going|on|working))*';
    // Group 1 = the conditional head. A head that itself carries an order ("neu xong thi sua ham login roi
    // tiep tuc") is not a bare continuation: the head is checked WITHOUT the conditional strip hasMutationOrder applies.
    const bare = new RegExp(`^(?:(?:neu|if|khi|when)\\s+(.{1,80}?)\\s+(?:(?:thi|then)\\s+)?)?${CONT}\\s*$`);
    const clauses = raw.split(/[.!?;\n,]+/).map((clause) => clause.trim()).filter(Boolean);
    if (clauses.length < 2 && !clauses.some((clause) => !new RegExp(`^${CONT}\\s*$`).test(fold(clause)) && bare.test(fold(clause)))) return false;
    let continuation = false;
    // Any mutation verb in the head disqualifies it (hasMutationOrder would strip a conditional tail, and reads
    // "xong thi sua ham login roi" as already done). Ambiguous verbs go through the same position rule.
    // The head is a CONDITION only: a consequent inside it ("thi ..."/"then ...") is an action riding the old task,
    // and publication/operation verbs (push, commit, publish, release, merge, tag, restart) count as orders too.
    const HEAD_VERB = /\b(?:implement|apply|update|modify|add|create|ship|deliver|fix|refactor|remove|delete|rename|change|write|build|make|install|run|deploy|execute|edit|push|commit|publish|release|merge|tag|rebase|restart|sua|them|tao|xoa|doi|cap\s+nhat|viet|chay|cai|chinh|trien\s+khai|cau\s+hinh|dang\s+len)\b/;
    // ONE predicate for "this text carries an order": a mutation order, a publication order, or an operation verb.
    // It judges the head AND every non-continuation clause (a plain "push luon" is OPERATIONAL, not a bare continuation).
    const OP_VERB = /\b(?:push|commit|publish|release|merge|tag|rebase|restart|dang\s+len)\b/;
    const carriesOrder = (text) => hasMutationOrder({ promptText: text, commandText: '' }) || ordersPublication(text) || OP_VERB.test(softenAmbiguousVerbs(fold(text)));
    for (const clause of clauses) {
      const match = bare.exec(fold(maskTonedNonVerbs(clause)));
      if (match) {
        if (match[1] && (/\b(?:thi|then)\b/.test(match[1]) || HEAD_VERB.test(softenAmbiguousVerbs(match[1])) || carriesOrder(match[1]))) return false;
        continuation = true;
        continue;
      }
      if (carriesOrder(clause)) return false;
    }
    return continuation && !carriesOrder(raw);
  })();
  // An ordinary owner follow-up keeps this session's OPEN /ukit:sol-review task (uncancelled, final not yet ĐẠT);
  // otherwise a fresh task id would orphan the Sol gate/obligations. Any error -> normal routing.
  let solOpenTaskContinuation = false;
  if (sessionId && routeEngine === 'claude' && previous.taskInstanceId && previous.engine === 'claude' && !payload.tool_name
    && payload.hook_event_name !== 'UserPromptExpansion') {
    try {
      const solRuntime = await import(pathToFileURL(path.join(projectRoot, '.claude', 'ukit', 'runtime', 'sol-review.mjs')).href);
      const solTask = solRuntime.activeFor(projectRoot, sessionId, previous.taskInstanceId);
      solOpenTaskContinuation = typeof solRuntime.isSolTaskOpen === 'function' ? solRuntime.isSolTaskOpen(solTask) : Boolean(solTask && !solTask.cancelled && !solTask.completedAt && solTask.final?.verdict !== 'ĐẠT');
      // Host `/goal <condition>` on top of an open Sol task: the condition joins that task's goals, so Sol's
      // plan/final review must cover it as well as every earlier /ukit:sol-review goal.
      const hostGoal = solOpenTaskContinuation && typeof solRuntime.hostGoalCondition === 'function'
        ? solRuntime.hostGoalCondition(extractPrompt(payload)) : null;
      if (hostGoal) solRuntime.addTaskGoal(projectRoot, { sessionId, taskInstanceId: previous.taskInstanceId, text: hostGoal });
      else if (solOpenTaskContinuation && typeof solRuntime.isHostGoalClear === 'function' && solRuntime.isHostGoalClear(extractPrompt(payload))) solRuntime.clearHostGoals(projectRoot, { sessionId, taskInstanceId: previous.taskInstanceId });
    } catch { solOpenTaskContinuation = false; }
  }
  const continuingTask = Boolean(previous.taskInstanceId && (payload.tool_name || handoffExpansion || continuationPrompt || embeddedContinuationPrompt || ownerResumeTurn || systemOriginTurn || guidanceTurn || solOpenTaskContinuation));
  // An owner prompt that explicitly resumes the previous checkpoint (names its background job id or commit)
  // still mints a fresh task id - the contract may legitimately differ (e.g. a new deploy authorization) -
  // but records a bounded single-hop predecessor link so the ledger can reconcile current evidence. A
  // genuinely new task has no such reference and gets no link.
  let predecessorLink = null;
  if (!continuingTask && sessionId && previous.taskInstanceId && String(previous.sessionId || '') === sessionId
    && !payload.tool_name && promptOrigin !== 'system' && previous.ownerControl?.kind !== 'stop') {
    try {
      const ledgerRuntime = await import(pathToFileURL(path.join(projectRoot, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs')).href);
      predecessorLink = await ledgerRuntime.checkpointPredecessorLink(projectRoot, payload, extractPrompt(payload), previous);
      // 3.5.23: an owner message with no order of its own (question / acknowledgement sent mid-task) is not
      // new work. It still gets its own id and contract, but links the live ledger's task so the evidence
      // already produced is not dropped as ledger-task-ownership-mismatch. EVERY sentence must positively
      // match one shape over CLOSED vocabularies (any other word, digit or path keeps strict ownership, so no
      // verb list has to be complete): (a) ACK — only acknowledgement / waiting words ("ok cảm ơn nhé, team
      // đang chờ"; a bare "ok"/"ừ"/"vâng" or yes/được never links, so approving new scope never does); (b) QUESTION — a real interrogative
      // (gì/sao/đâu/ai/wh-word, "cái nào", or a sentence-final chưa/không/à/hả/nhỉ) with no request word (nhé/nha/đi/
      // luôn/now/have/get); (c) a third-party report ("team báo về cho tôi"). A question in one sentence never
      // vouches for another, so "the gate for this hook. why?" or "báo cho team biết vậy" never link.
      if (!predecessorLink) {
        const ownerText = String(extractPrompt(payload) || '');
        const rawOwner = ownerText.normalize('NFC').toLowerCase().replace(/[’`]/g, "'").trim();
        const ACK_VOCAB = new Set([
          'ok', 'okay', 'oke', 'ừ', 'ừm', 'vâng', 'dạ', 'alright', 'thanks', 'thank', 'thx', 'tks',
          'cảm', 'cám', 'ơn', 'nhé', 'nha', 'ạ', 'đúng', 'rồi', 'good', 'great', 'nice', 'cool', 'tốt', 'lắm', 'got', 'it',
          'noted', 'hiểu', 'so', 'much', 'a', 'lot', 'you', 'bạn', 'em', 'anh', 'chị', 'mày', 'nhiều',
          'team', 'mọi', 'người', 'tôi', 'tao', 'mình', 'i', 'we', 'am', 'are', 'is', 'đang', 'vẫn', 'chờ', 'đợi', 'waiting', 'still',
        ]);
        const QUESTION_VOCAB = new Set([
          'what', 'which', 'when', 'who', 'whom', 'whose', 'why', 'where', 'how', 'is', 'are', 'was', 'were', 'does', 'did',
          "what's", "why's", "how's", "where's", "isn't", "didn't", "doesn't", 'gì', 'sao', 'chưa', 'không', 'ko', 'đâu',
          'nào', 'bao', 'giờ', 'thế', 'vậy', 'à', 'hả', 'nhỉ', 'ai', 'lúc', 'khi', 'chỗ', 'bên', 'hôm', 'i', 'you', 'we', 'it', 'this', 'that', 'the', 'a', 'an',
          'of', 'in', 'on', 'to', 'for', 'from', 'about', 'my', 'your', 'our', 'its', "it's", 'me', 'us', 'there', 'tôi',
          'tao', 'mày', 'bạn', 'em', 'anh', 'chị', 'mình', 'mọi', 'người', 'team', 'của', 'cho', 'về', 'đó', 'này', 'kia',
          'cái', 'là', 'bị', 'có', 'đã', 'đang', 'mà', 'thì', 'và', 'với', 'ở', 'trong', 'chứ', 'vừa', 'mới', 'lâu',
          'quá', 'rồi', 'xong', 'báo', 'biết', 'thấy', 'bug', 'lỗi', 'ukit', 'gate', 'hook', 'happen', 'happened',
          'happening', 'done', 'finished', 'blocked', 'blocking', 'failing', 'failed', 'slow', 'long', 'yet', 'still',
        ]);
        const QUESTION_ANYWHERE = new Set(['what', 'which', 'when', 'who', 'whom', 'whose', 'why', 'where', 'how', 'gì',
          'sao', 'đâu', 'ai', "what's", "why's", "how's", "where's"]);
        const QUESTION_FINAL = new Set(['chưa', 'không', 'ko', 'à', 'hả', 'nhỉ']);
        const NAO_CLASSIFIER = new Set(['cái', 'bên', 'lúc', 'khi', 'chỗ', 'người', 'hôm', 'file', 'task']);
        const BARE_APPROVAL = new Set(['ok', 'okay', 'oke', 'ừ', 'ừm', 'vâng', 'dạ', 'alright', 'nhé', 'nha', 'ạ',
          'i', 'we', 'you', 'bạn', 'em', 'anh', 'chị', 'mày', 'tôi', 'tao', 'mình']);
        const INDEFINITE_TAIL = new Set(['đó', 'đấy', 'đây', 'cả', 'nữa']);
        const VERB_LEAD = new Set(['báo', 'cho', 'có', 'xong', 'biết', 'thấy']);
        const REQUEST_WORD = new Set(['nhé', 'nha', 'đi', 'luôn', 'now', 'have', 'get', 'please', 'hãy', 'giúp']);
        // Every sentence must qualify on its own: a question in one sentence never vouches for another.
        // The only other sentence shape allowed is a third-party report ("team báo về cho tôi").
        const REPORT_SENTENCE = /^(?:team|mọi người|họ|nó|bên đó)(?: đã| vừa)? báo(?: về| lại)?(?: cho (?:tôi|tao|mình|anh|em|chị))?$/u;
        const splitWords = (text) => text.split(/[^\p{L}\p{M}']+/u).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean);
        const words = splitWords(rawOwner);
        const sentences = rawOwner.split(/(?<=[.!?\n…;,:])/u).map((c) => c.trim()).filter((c) => splitWords(c).length);
        const sentenceOk = (sentence) => {
          const sw = splitWords(sentence);
          if (sw.every((w) => ACK_VOCAB.has(w))) return true;
          if (REPORT_SENTENCE.test(sw.join(' '))) return true;
          // gì/ai/đâu followed by đó/đấy/đây/cả/nữa is an indefinite pronoun ("something / someone"), not a
          // question; a sentence containing a verb-capable word (báo/cho/có/xong/biết) anywhere must end in its own
          // yes/no particle, so a leading pronoun ("bạn báo cho team …") cannot dodge the check.
          // "nào" asks "which" only after a classifier (cái nào / lúc nào); after a verb phrase it urges action.
          const interrogative = sw.some((w, i) => (QUESTION_ANYWHERE.has(w)
            && !(['gì', 'ai', 'đâu'].includes(w) && INDEFINITE_TAIL.has(sw[i + 1])))
            || (w === 'nào' && NAO_CLASSIFIER.has(sw[i - 1])));
          const finalParticle = QUESTION_FINAL.has(sw[sw.length - 1]);
          return sw.every((w) => QUESTION_VOCAB.has(w))
            && !/^(?:how about|what about|what if|why not|why don'?t)\b/u.test(sw.join(' '))
            && !sw.some((w) => REQUEST_WORD.has(w))
            && (interrogative || finalParticle)
            && (!sw.some((w) => VERB_LEAD.has(w)) || finalParticle);
        };
        // A message that is only a bare approval ("ok", "ừ", "vâng ạ") may be answering a proposal of NEW
        // scope, so it never links; thanks / agreement / waiting content elsewhere in the message is required.
        const bareApproval = words.every((w) => BARE_APPROVAL.has(w));
        const everySentenceOk = !bareApproval && sentences.length > 0 && sentences.every(sentenceOk);
        const ownOrder = !words.length
          || words.length > 40
          || /\d|[/\\]/.test(rawOwner)
          || !everySentenceOk
          || hasMutationOrder({ promptText: ownerText, commandText: '' })
          || ordersPublication(ownerText);
        if (!ownOrder) {
          predecessorLink = await ledgerRuntime.checkpointPredecessorLink(projectRoot, payload, ownerText, previous, { interjection: true });
        }
      }
    } catch { predecessorLink = null; }
  }
  let taskInstanceId = continuingTask
    ? previous.taskInstanceId
    : `task-${crypto.randomBytes(16).toString("hex")}`;
  // OMP prompt text can contain an identical heading without a command
  // invocation, so it is not sufficient evidence for creating provenance.
  // The Skill registration exists solely for this invocation; other skills must
  // not reroute or overwrite the current task as if they were user prompts.
  if (payload.tool_name === 'Skill' && !handoffSkill) process.exit(0);
  let handoffRunId = continuingTask ? previous.handoffRunId : null;
  const HOOK_SHAPED_PROMPT = /^\s*(?:UKit completion gate:|UKit handoff|\[ukit-[\w-]+\]|\[ukit\]\s)/;
  if (previous.ownerControl?.kind === 'stop' && !payload.tool_name && (!extractPrompt(payload).trim() || HOOK_SHAPED_PROMPT.test(extractPrompt(payload)))) process.exit(0);
  if (previous.ownerControl?.kind === 'stop' && !payload.tool_name && payload.ukit_harness === 'omp'
    && (payload.ukit_owner_input === 'before-stop' || payload.ukit_owner_input === 'unproven') && extractPrompt(payload).trim()) process.exit(0);
  if (!payload.tool_name && !systemOriginTurn) {
    const hookText = extractPrompt(payload);
    let inertHook = /^\s*\[ukit-[\w-]+\]/.test(hookText);
    if (!inertHook && /^UKit completion gate:/.test(hookText.trim())) {
      // Shape-only echo of a pre-v4 gate message (no runtime import): never a new owner task.
      const gateText = hookText.trim();
      inertHook = gateText.length <= 2000 && /\s\[task=\S+ contract=\S+ accepted-count=\d+ rejected=[^\]\s]*(?:\sobserved=[^\]\s]*)?(?:\sunmet=[^\]\s]*)?(?:\scover=\d+\/\d+)?\]\s*$/.test(gateText);
    }
    if (inertHook) process.exit(0);
  }
  if (ownerControlTurn) {
    const priorPrompt = previous.routingContext?.lastExplicitUserPromptText || '';
    await ensureDir(statePath);
    await persistRouteState(JSON.stringify({
      ...(sessionId ? { sessionId } : {}),
      ts: Date.now(),
      source: 'skill-router-owner-control',
      activeSkills: [],
      routingContext: compactRoutingContext({ promptText: '', lastExplicitUserPromptText: priorPrompt, commandText: '', targetFile: '', contextIntent: '', taskType: '', mutationOrder: typeof previous.routingContext?.mutationOrder === 'boolean' ? previous.routingContext.mutationOrder : null, planOnly: null }),
      ...(previous.routeSummary ? { routeSummary: previous.routeSummary } : {}),
      ...(previous.requestKey ? { requestKey: previous.requestKey } : {}),
    }));
    process.exit(0);
  }
  const denyHandoff = (reason) => {
    const message = `UKit handoff resume BLOCKED: ${reason}; cursor untouched.`;
    process.stdout.write(JSON.stringify(handoffExpansion
      ? { decision: 'block', reason: message }
      : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: message } }));
    process.exit(0);
  };
  async function denyCommittedHandoff(provenance, runId, error) {
    try {
      await provenance.withHandoffOwner({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration: taskInstanceId }, async () => {
        const ownership = await provenance.resolveHandoffApplicability({ projectRoot, sessionId, taskInstanceId, runId, routeGeneration: taskInstanceId });
        if (ownership.status !== 'OWNED') throw new Error('authority unavailable');
        denyHandoff(`committed-but-unreconciled: ${String(error.message).slice(0, 100)}. RunId ${runId}, generation ${ownership.generation}. Run /ukit:handoff-fullstack --recover-run=${runId} --generation=${ownership.generation}`);
      });
    } catch {}
    denyHandoff(String(error.message).slice(0, 160));
  }
  if ((handoffSkill || handoffExpansion) && !sessionId) denyHandoff('missing session identity');
  if ((handoffSkill || handoffExpansion) && sessionId) {
    const provenance = await import(pathToFileURL(path.join(projectRoot, '.claude/ukit/runtime/handoff-provenance.mjs')).href);
    const args = String(handoffExpansion ? payload.command_args || '' : payload.tool_input?.args || '').trim();
    const resume = /^--resume-run=(handoff-[a-f0-9]{64})$/.exec(args);
    const recovery = /^--recover-run=(handoff-[a-f0-9]{64}) --generation=(0|[1-9][0-9]*)$/.exec(args);
    const adopt = /^--adopt-legacy-run=(handoff-[a-f0-9]{64})$/.exec(args);
    if (args.includes('--recover-run') || args.includes('--generation')) {
      if (!recovery || !Number.isSafeInteger(Number(recovery[2]))) denyHandoff('explicit recovery requires --recover-run=<RunId> --generation=<generation>');
      if (handoffSkill) {
        const ownership = await provenance.resolveCursorApplicability({ projectRoot, sessionId });
        const owner = ownership.claim || ownership.binding;
        if (ownership.status !== 'OWNED' || ownership.generation !== Number(recovery[2])
          || owner?.runId !== recovery[1] || owner?.taskInstanceId !== taskInstanceId) {
          denyHandoff('recovery requires a reconciled route for the committed owner');
        }
        process.exit(0);
      }
      try {
        await provenance.withHandoffRecovery({ projectRoot, sessionId, runId: recovery[1], generation: Number(recovery[2]) }, async owner => {
          const cursor = await fs.promises.readFile(path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
          const ids = [...cursor.matchAll(/^RunId:\s*(\S+)\s*$/gim)];
          if (ids.length !== 1 || ids[0][1] !== recovery[1]) throw new Error('target cursor identity mismatch');
          taskInstanceId = owner.taskInstanceId;
          if (owner.routeGeneration !== taskInstanceId) throw new Error('unsupported recovery route generation');
          handoffRunId = recovery[1];
          await persistRouteState(JSON.stringify({ sessionId, ts: Date.now(), source: 'skill-router-handoff-recovery' }), owner);
          const ownership = await provenance.resolveCursorApplicability({ projectRoot, sessionId });
          if (ownership.status !== 'OWNED' || ownership.generation !== owner.generation) throw new Error('recovery route unavailable');
        });
        process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptExpansion', additionalContext: `UKit handoff recovery RunId: ${handoffRunId}; generation ${recovery[2]}. Ownership is unchanged; pause remains unchanged.` } }));
        process.exit(0);
      } catch (error) { await denyCommittedHandoff(provenance, recovery[1], error); }
    }
    if (args.includes('--adopt-legacy-run') && !adopt) {
      denyHandoff('explicit legacy adoption requires exactly --adopt-legacy-run=<RunId>');
    }
    if (adopt && handoffSkill) {
      // The model-driven Skill path never adopts: it only confirms the owner's expansion already did.
      const ownership = await provenance.resolveCursorApplicability({ projectRoot, sessionId });
      const owner = ownership.claim || ownership.binding;
      if (ownership.status !== 'OWNED' || owner?.runId !== adopt[1] || owner?.taskInstanceId !== taskInstanceId || owner?.routeGeneration !== taskInstanceId) {
        denyHandoff('legacy adoption requires the owner\'s explicit slash-command invocation');
      }
      handoffRunId = adopt[1];
    } else if (adopt) {
      // Explicit owner-invoked migration only: never reached from session start, Stop or an ordinary prompt.
      taskInstanceId = `task-${crypto.randomBytes(16).toString('hex')}`;
      try {
        await provenance.adoptLegacyHandoffRun({ projectRoot, sessionId, taskInstanceId, routeGeneration: taskInstanceId, runId: adopt[1] });
      } catch (error) {
        denyHandoff(`legacy adoption refused: ${String(error.message).slice(0, 120)}. An interrupted adoption by this session is finished by re-invoking --adopt-legacy-run=${adopt[1]}; once the cursor carries the RunId use --resume-run=${adopt[1]}`);
      }
      handoffRunId = adopt[1];
    }
    if (!adopt && args.includes('--resume-run') && !resume) {
      denyHandoff('an explicit user invocation with exactly --resume-run=<RunId> is required');
    }
    if (adopt) {
      // Identity is committed above; the shared route publication below binds the route to it.
    } else if (resume && handoffSkill) {
      const ownership = await provenance.resolveCursorApplicability({ projectRoot, sessionId });
      if (ownership.status !== 'OWNED' || !ownership.claim || ownership.claim.runId !== resume[1]
        || ownership.claim.taskInstanceId !== taskInstanceId || ownership.claim.routeGeneration !== taskInstanceId) {
        denyHandoff('resume requires an active claim from the current user invocation');
      }
      handoffRunId = resume[1];
    } else if (resume) {
      // A new explicit invocation is not a verified redelivery of the prior task.
      taskInstanceId = `task-${crypto.randomBytes(16).toString('hex')}`;
      try {
        const cursor = await fs.promises.readFile(path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md'), 'utf8');
        const ids = [...cursor.matchAll(/^RunId:\s*(\S+)\s*$/gim)];
        if (ids.length !== 1 || ids[0][1] !== resume[1]) throw new Error('target cursor identity mismatch');
        const current = await provenance.resolveHandoffApplicability({ projectRoot, sessionId, taskInstanceId, runId: resume[1], routeGeneration: taskInstanceId });
        if (current.status === 'UNKNOWN') throw new Error('handoff authority unavailable');
        // Do not publish route identity until the ownership commit succeeds.
        // Without a verified redelivery identity, interruption may require a new
        // explicit transfer rather than treating session identity as a retry.
        await provenance.claimHandoffResume({ projectRoot, sessionId, taskInstanceId, runId: resume[1], routeGeneration: taskInstanceId });
        handoffRunId = resume[1];
      } catch (error) {
        await denyCommittedHandoff(provenance, resume[1], error);
      }
    } else {
      try {
        let cursor;
        try { cursor = await fs.promises.readFile(path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md'), 'utf8'); }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
        let ownsLiveCursor = false;
        if (cursor != null) {
          const phase = /^Phase:\s*(\S+)\s*$/im.exec(cursor)?.[1]?.toLowerCase();
          if (!phase || !['done', 'blocked'].includes(phase)) {
            const ownership = await provenance.resolveCursorApplicability({ projectRoot, sessionId });
            const owner = ownership.claim || ownership.binding;
            if (ownership.status !== 'OWNED' || !continuingTask || !handoffRunId || owner?.taskInstanceId !== taskInstanceId
              || owner?.routeGeneration !== taskInstanceId || owner?.runId !== handoffRunId) {
              if (handoffExpansion && ownership.status === 'UNKNOWN') {
                const ids = [...cursor.matchAll(/^RunId:\s*(\S+)\s*$/gim)];
                if (ids.length === 1 && /^handoff-[a-f0-9]{64}$/.test(ids[0][1])) {
                  try {
                    const committed = await provenance.currentHandoffRecovery({ projectRoot, sessionId, runId: ids[0][1] });
                    denyHandoff(`committed-but-unreconciled. RunId ${ids[0][1]}, generation ${committed.generation}. Run /ukit:handoff-fullstack --recover-run=${ids[0][1]} --generation=${committed.generation}`);
                  } catch {}
                }
              }
              const legacy = await provenance.describeLegacyHandoffCursor({ runRoot: projectRoot });
              if (legacy) throw new Error(`live cursor has no RunId (legacy run). To adopt it as this session's run, invoke /ukit:handoff-fullstack --adopt-legacy-run=${legacy.runId}`);
              throw new Error('live cursor requires explicit --resume-run=<RunId>');
            }
            ownsLiveCursor = true;
          }
        }
        handoffRunId ||= `handoff-${crypto.createHash('sha256').update(`${sessionId}\0${taskInstanceId}`).digest('hex')}`;
        if (!ownsLiveCursor) await provenance.bindHandoffRun({ projectRoot, sessionId, taskInstanceId, runId: handoffRunId, routeGeneration: taskInstanceId });
      } catch (error) { denyHandoff(String(error.message).slice(0, 360)); }
    }
  }
  const runtimeConfig = await loadRuntimeConfig(projectRoot);
  if (handoffSkill || handoffExpansion) {
    try {
      const provenance = await import(pathToFileURL(path.join(projectRoot, '.claude/ukit/runtime/handoff-provenance.mjs')).href);
      await provenance.withHandoffOwner({ projectRoot, sessionId, taskInstanceId, runId: handoffRunId, routeGeneration: taskInstanceId }, async () => {
      await persistRouteState(JSON.stringify({ ...previous, sessionId, ts: Date.now(), source: 'skill-router-handoff-start' }));
      if (handoffExpansion && handoffRunId) {
        const ownership = await provenance.resolveCursorApplicability({ projectRoot, sessionId });
        const owner = ownership.claim || ownership.binding;
        if (ownership.status === 'OWNED' && owner?.taskInstanceId === taskInstanceId && owner?.runId === handoffRunId) {
          const cursorPath = path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md');
          const cursor = await fs.promises.readFile(cursorPath, 'utf8');
          const cursorIds = [...cursor.matchAll(/^RunId:\s*(\S+)\s*$/gim)];
          if (cursorIds.length !== 1 || cursorIds[0][1] !== handoffRunId) throw new Error('cursor identity changed before pause lift');
          if (/^Paused:\s*yes\s*$/im.test(cursor)) {
            const next = cursor.replace(/^(Paused:\s*)yes(\s*)$/im, '$1no$2');
            if (await fs.promises.readFile(cursorPath, 'utf8') !== cursor) throw new Error('cursor changed before pause lift');
            const tmp = `${cursorPath}.${process.pid}.${crypto.randomUUID()}.tmp`;
            try {
              await fs.promises.writeFile(tmp, next, { flag: 'wx' });
              await fs.promises.rename(tmp, cursorPath);
            } finally { await fs.promises.rm(tmp, { force: true }).catch(() => {}); }
            if (await fs.promises.readFile(cursorPath, 'utf8') !== next) throw new Error('pause lift verification failed');
          }
        }
      }
      });
    } catch (error) {
      const provenance = await import(pathToFileURL(path.join(projectRoot, '.claude/ukit/runtime/handoff-provenance.mjs')).href);
      await denyCommittedHandoff(provenance, handoffRunId, error);
    }
    if (handoffRunId) {
      process.stdout.write(JSON.stringify({
        hookSpecificOutput: {
          hookEventName: handoffExpansion ? 'UserPromptExpansion' : 'PreToolUse',
          additionalContext: `UKit handoff invocation RunId: ${handoffRunId}. Preserve this exact identity in RUN.md through every rewrite, cycle and resume.`,
        },
      }));
    }
    process.exit(0);
  }
  // BL-013: the hook/bridge payload's transcript pointer (ukit-bridge.js:217,228
  // forwards transcriptPath; Claude Code payloads carry transcript_path). The
  // extractor reads a bounded tail of this file — never the whole transcript.
  const transcriptPathCandidate = payload.transcript_path ?? payload.transcriptPath;
  const transcriptPath = transcriptPathCandidate === undefined || transcriptPathCandidate === null
    ? null
    : String(transcriptPathCandidate).trim() || null;

  const promptText = extractPrompt(payload);
  // Kill-marker gate: a fresh owner prompt (not a tool event, continuation, system turn, guidance or
  // handoff-bound task) over an armed previous contract. Past this point only the provisional publication
  // can replace that contract; a deadline kill before it commits must not leave the old contract live.
  if (!payload.tool_name && sessionId && promptText && !continuingTask && !systemOriginTurn && !guidanceTurn
    && !handoffExpansion && !handoffSkill && !previous.handoffRunId && previous.taskInstanceId && expectedRouteVersion !== undefined
    && previous.routeSummary?.executionContract?.completionEvidence?.length) {
    deadlineMarkerGate = { taskInstanceId: previous.taskInstanceId, routeGeneration: previous.routeGeneration || previous.taskInstanceId, routeVersion: expectedRouteVersion };
  }
  const commandText = payload.tool_input?.command || payload.command || '';
  const filePath = normalizeRelativeFile(projectRoot, payload.tool_input?.file_path || payload.file_path || '');
  const { buildRouteSignalText } = await loadLanguageTools(projectRoot);
  const routeSignals = {
    promptRawText: String(promptText || '').toLowerCase(),
    promptNormalizedText: buildRouteSignalText(promptText),
    commandRawText: String(commandText || '').toLowerCase(),
    commandNormalizedText: buildRouteSignalText(commandText),
    fileText: String(filePath || '').toLowerCase(),
  };
  const intentMode = deriveIntentMode({
    promptText,
    commandText,
    targetFile: filePath,
  });

  let techIntelAutoRoute = true;
  try {
    const cfg = JSON.parse(await fs.promises.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8'));
    techIntelAutoRoute = cfg?.techIntel?.autoRoute !== false;
  } catch { /* default on */ }
  const catalog = (await loadRouteCatalog(projectRoot)).filter((entry) => !entry.requiresConfig || techIntelAutoRoute);

  const scoredCatalog = catalog
    .map((entry) => scoreSkillRouteEntry(entry, routeSignals))
    .filter((entry) => entry.score > 0);
  const active = [];
  for (const entry of scoredCatalog) {
    if (await existsSkill(projectRoot, entry.path)) {
      active.push(entry);
    }
  }
  const keptActive = active.filter((entry) => shouldKeepRouteEntryForIntent(entry, intentMode));
  active.length = 0;
  active.push(...keptActive);
  // two active-skill slots; the best-scoring other route fills the second.
  const advisorIntent = classifyAdvisorRequest({ promptText, commandText });
  const advisorCatalogEntry = advisorIntent
    ? catalog.find((entry) => entry.id === 'advisor-plan')
    : null;
  // A catalog-only advisor-plan hit on an implementation order must not load a
  // planning-only skill.
  if (!advisorIntent
    && hasMutationOrder({ promptText, commandText })
    && !/\b(?:planning[- ]only|plan[- ]only)\b|\b(?:turn|convert|translate|break(?: down)?|distill)\b.{0,48}\b(?:into|to)\b.{0,16}\b(?:plan|tasks?|ledger)\b/i.test(String(promptText ?? ''))) {
    const keep = active.filter((entry) => entry.id !== 'advisor-plan');
    active.length = 0;
    active.push(...keep);
  }
  if (advisorCatalogEntry && await existsSkill(projectRoot, advisorCatalogEntry.path)) {
    const forcedAdvisor = active.find((entry) => entry.id === 'advisor-plan')
      ?? scoreSkillRouteEntry(advisorCatalogEntry, routeSignals);
    active.splice(0, active.length, forcedAdvisor, ...active.filter((entry) => entry.id !== 'advisor-plan'));
  }

  const now = Date.now();
  const debounceMs = 10 * 60 * 1000;
  const previousTs = Number(previous?.ts || 0);
  // A question-shaped impact map ("which callers break if …") or unknown-cause report ("find out what is
  // leaking") is analysis/debug work, not a plain answer: it keeps its lane instead of the read-only stamp.
  // An explicit "read-only / do not edit" declaration with no mutation order keeps the read-only stamp even when
  // the prompt names a cause to find ("Chỉ đọc, không sửa" + "viết báo cáo" is a report, not a code task).
  const laneCueText = `${promptText ?? ''}\n${commandText ?? ''}`;
  const explicitNoEdit = /\b(?:read[\s_-]*only|chi\s+doc|khong\s+(?:sua|chinh|thay\s+doi)|do\s+not\s+(?:change|modify|edit|fix|implement)|don'?t\s+(?:change|modify|edit|fix)|without\s+(?:changing|modifying|editing))\b/.test(foldLaneText(laneCueText));
  const informationalNoTargetPrompt = (isInformationalPrompt({ promptText, commandText })
    || hasAdvisoryOnlyAssertion({ promptText, commandText })) && !filePath
    && ((explicitNoEdit && !hasMutationOrder({ promptText, commandText }))
      || (!hasImpactAnalysisCue(laneCueText) && !hasUnknownCauseCue(laneCueText)));
  // Greeting fast-path: a pure greeting gets the same read-only stamp as an
  // informational question — never a mutating lane, never task debt.
  const greetingFastPath = !filePath && !affirmativeAnswerTurn && isPureGreetingPrompt({ promptText, commandText });
  // A delivery-only prompt ("push this to git", "đẩy bộ này lên git") starts a new,
  // mutation-free action and typically matches no skill. It must not inherit the
  // previous request's completion contract — carrying find-cause/map-impact debt
  // forward here made the completion verdict demand an edit that a push can never produce.
  const noRouteScores = deriveExecutionScores({
    promptText,
    commandText,
    targetFile: filePath,
    intentMode,
    taskType: '',
  });
  const noRouteSignalRaw = [
    routeSignals.promptRawText || '',
    routeSignals.promptNormalizedText || '',
    routeSignals.commandRawText || '',
    routeSignals.commandNormalizedText || '',
  ].join('\n');
  const deliveryWordSignal = /\bgit\s+push\b/.test(noRouteSignalRaw)
    || /\bpush\b[^\n]{0,60}\b(?:git|github|gitlab|remote|origin|repo)\b/.test(noRouteSignalRaw)
    || /\b(?:git|github|gitlab|remote|origin|repo)\b[^\n]{0,60}\bpush\b/.test(noRouteSignalRaw)
    || /\bday\b(?:\s+\S+){0,3}?\s+len\b/.test(noRouteSignalRaw);
  const deliveryOnlyNoRoute = deliveryWordSignal
    && noRouteScores.editCertainty === 0
    && !noRouteScores.implementSignal
    && !noRouteScores.reviewSignal
    && !noRouteScores.debugSignal
    && !noRouteScores.failureSignal
    && !noRouteScores.impactSignal
    && !noRouteScores.buildSignal
    && !noRouteScores.directTransformSignal
    && !noRouteScores.smallFixSignal
    && !noRouteScores.sharedRisk
    && !filePath;

  if (active.length === 0 || informationalNoTargetPrompt) {
    // This branch deliberately carries the previous contract forward (see the persist below), so a kill here
    // must not strand a marker that drops it. deliveryOnlyNoRoute drops the contract on its normal write, so the
    // gate stays armed there. With the gate null the deadline handler returns at once and the process exits in
    // the same microtask drain, before any pending import (the advisory below) can resume and print.
    if (previous?.routeSummary && !deliveryOnlyNoRoute) deadlineMarkerGate = null;
    const lastExplicitUserPromptText = promptText.trim()
      || previous?.routingContext?.lastExplicitUserPromptText
      || '';
    const routingContext = {
      promptText,
      lastExplicitUserPromptText,
      commandText,
      targetFile: filePath,
      contextIntent: '',
      taskType: '',
      ...((informationalNoTargetPrompt || deliveryOnlyNoRoute || greetingFastPath) ? { executionMode: 'informational' } : {}),
      // Read-only/carried contexts: stamp whether THIS prompt ordered a
      // mutation so the completion verdict can release a misrouted write-debt instead
      // of looping "make an Edit" on an answer-only question.
      mutationOrder: promptText.trim() ? hasMutationOrder({ promptText, commandText }) : null,
      planOnly: promptText.trim() ? isPlanOnlyRequest({ promptText, commandText }) : null,
      ...(promptText.trim() && advisorIntent ? { advisorIntent } : {}),
    };
    const previousContext = await buildPreviousContextSnapshot({
      projectRoot,
      routingContext,
      config: runtimeConfig,
    });
    const fingerprint = buildRouteStateFingerprint({
      activeSkills: [],
      routingContext,
      previousContext,
      routeSummary: null,
    });

    if (
      payload.tool_name && previous?.fingerprint === fingerprint
      && !previous?.routeSummary
      && Array.isArray(previous?.activeSkills)
      && previous.activeSkills.length === 0
      && now - previousTs < debounceMs
    ) {
      process.exit(0);
    }

    await emitSourceResolutionAdvisory({ promptText, commandText, skip: informationalNoTargetPrompt || greetingFastPath || deliveryOnlyNoRoute });
    // "How does this app/binary really work?" is a question, yet it is the main Lean Intelligence
    // trigger: name the skill read-only (no task contract, no debt) so investigation is evidence-first.
    const techIntelHint = informationalNoTargetPrompt ? active.filter((entry) => entry.id === 'technical-intelligence') : [];
    if (techIntelHint.length) process.stdout.write(`[ukit-skill-router] Read skills: ${getActiveSkillPaths(techIntelHint).join(', ')}\n`);

    await ensureDir(statePath);
    // A no-route prompt (short nudge, informational question) must not wipe the last full
    // route: completion-gate.sh reads routeSummary/requestKey from this state to decide
    // whether a Stop is premature. Downgrading to a route-less state here silently disarms
    // the gate mid-task, so carry the previous route forward until a real route replaces it.
    await persistRouteState(JSON.stringify({
      ...(sessionId ? { sessionId } : {}),
      fingerprint,
      ts: now,
      source: 'skill-router',
      activeSkills: [],
      routingContext: compactRoutingContext(routingContext),
      ...(previousContext ? { previousContext: compactPreviousContext(previousContext) } : {}),
      ...(previous?.routeSummary && !deliveryOnlyNoRoute ? { routeSummary: previous.routeSummary } : {}),
      ...(previous?.requestKey && !deliveryOnlyNoRoute ? { requestKey: previous.requestKey } : {}),
    }));
    await bindSolReview();
    process.exit(0);
  }

  active.sort((a, b) => b.score - a.score || a.order - b.order);
  // The forced advisor-plan keeps slot one whatever its raw score.
  if (advisorIntent) {
    active.sort((a, b) => Number(b.id === 'advisor-plan') - Number(a.id === 'advisor-plan'));
  }
  const selected = active.slice(0, 2);
  const selectedIds = selected.map((entry) => entry.id);
  const contextIntent = deriveContextIntent({
    promptText,
    commandText,
    targetFile: filePath,
    selectedIds,
  });
  const taskType = inferTaskType({
    promptText,
    commandText,
    selectedIds,
    buildRouteSignalText,
  });
  const executionScores = deriveExecutionScores({
    promptText,
    commandText,
    targetFile: filePath,
    intentMode,
    taskType,
  });
  const executionCandidates = buildExecutionModeCandidates({
    promptText,
    commandText,
    targetFile: filePath,
    intentMode,
    executionScores,
  });
  const executionMode = deriveExecutionMode({
    promptText,
    commandText,
    targetFile: filePath,
    intentMode,
    executionScores,
    executionCandidates,
    signalText: `${routeSignals.promptNormalizedText || ''}\n${routeSignals.commandNormalizedText || ''}`,
  });
  const lastExplicitUserPromptText = promptText.trim()
    || previous?.routingContext?.lastExplicitUserPromptText
    || '';
  const routingContext = {
    promptText,
    lastExplicitUserPromptText,
    commandText,
    targetFile: filePath,
    contextIntent,
    taskType,
    intentMode,
    executionScores,
    executionCandidates,
    executionMode,
    // Was this prompt a real mutation order? The completion verdict reads this to
    // release read-only stops that were misrouted into a write-debt mode.
    mutationOrder: hasMutationOrder({ promptText, commandText }),
    // User-requested default-answer posture: a prompt that only wants a
    // plan/answer releases the gate even on a mutating route.
    planOnly: isPlanOnlyRequest({ promptText, commandText }),
    ...(advisorIntent ? { advisorIntent } : {}),
  };
  const useIndexedContext = shouldUseIndexedContext({
    activeSkills: selected,
    targetFile: filePath,
  });
  const previousContext = shouldIncludePreviousContext({
    routingContext,
    useIndexedContext,
  })
    ? await buildPreviousContextSnapshot({
        projectRoot,
        routingContext,
        config: runtimeConfig,
      })
    : null;
  const indexGeneratedAtMs = useIndexedContext
    ? await readIndexGeneratedAtMs(projectRoot)
    : null;
  const projectVerification = useIndexedContext
    ? await readProjectVerificationFingerprint(projectRoot)
    : null;
  const requestKey = buildRouteRequestKey({
    commandNamespace: '.claude',
    indexGeneratedAtMs,
    projectFingerprint: projectVerification?.fingerprint || null,
    activeSkills: selected,
    routingContext,
    previousContextFingerprint: previousContext?.fingerprint || null,
  });
  // BL-013: one bounded tail extraction per route — reused by the provisional,
  // cached-reuse, and final emissions so all three carry identical counters.
  // ≤50ms async read, never throws, null when the extractor module is absent.
  const routeHistorySignals = await extractRouteHistorySignals({ requestKey });
  // Persist the completion contract BEFORE any cache import or indexed-context resolution.
  // Those later steps can take longer than the host's PreToolUse hook timeout. Previously a
  // timeout killed this process before its only state write, and completion-gate.sh then had
  // no route to evaluate — so it released Stop with no message. This provisional state has
  // the full execution/evidence contract; the final richer state below atomically replaces it.
  await loadRouteResolver(); // buildRouteSummary is synchronous and reads the preloaded resolver
  const provisionalRouteSummary = buildRouteSummary({
    activeSkills: selected,
    routingContext,
  });
  provisionalRouteSummary.continuationState = advanceContinuationState(
    provisionalRouteSummary.continuationState,
    previous?.routeSummary?.continuationState || null,
  );
  applyRescueBiasToRouteSummary(provisionalRouteSummary);
  // TASK-004 (BL-006): merge shared-resolver fields into the provisional
  // summary so even a timeout-killed route carries rigor/riskFloor/etc. The
  // provisional pass runs before context/verification resolution, so it passes
  // null previews; the final pass below recomputes with the full context.
  mergeResolverFields(provisionalRouteSummary, await buildSharedRouteFields({
    routingContext,
    activeSkills: selected,
    historySignals: routeHistorySignals,
  }));
  inheritTaskPlaybook(provisionalRouteSummary, previous, taskInstanceId);
  const provisionalState = {
    ...(sessionId ? { sessionId } : {}),
    requestKey,
    ts: now,
    source: 'skill-router-provisional',
    activeSkills: compactActiveSkills(selected),
    routingContext: compactRoutingContext(routingContext),
    ...(previousContext ? { previousContext: compactPreviousContext(previousContext) } : {}),
    routeSummary: compactRouteSummary(provisionalRouteSummary),
  };
  provisionalState.fingerprint = buildRouteStateFingerprint(provisionalState);
  await ensureDir(statePath);
  await persistRouteState(JSON.stringify(provisionalState));
  deadlineMarkerGate = null;

  let cacheUtils = null;
  if (await pathExists(cacheUtilsPath)) {
    try {
      cacheUtils = await import(pathToFileURL(cacheUtilsPath).href);
    } catch {
      cacheUtils = null;
    }
  }

  if (
    previous?.requestKey === requestKey
    && previous?.routeSummary
    && now - previousTs < debounceMs
  ) {
    await bindSolReview();
    process.exit(0);
  }

  const cachedRouteState = typeof cacheUtils?.readRecentCacheEntry === 'function'
    ? await cacheUtils.readRecentCacheEntry(routeCachePath, requestKey, {
        maxEntries: cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES,
        touch: true,
      })
    : null;
  const sessionCompatibleCachedRoute = !sessionId
    || Boolean(cachedRouteState?.sessionId)
      && String(cachedRouteState.sessionId).trim() === sessionId;
  if (
    sessionCompatibleCachedRoute
    && cachedRouteState?.requestKey === requestKey
    && cachedRouteState?.routeSummary
    && Array.isArray(cachedRouteState?.activeSkills)
  ) {
    const rescuedRouteSummary = cachedRouteState.routeSummary
      ? {
          ...cachedRouteState.routeSummary,
          continuationState: advanceContinuationState(
            cachedRouteState.routeSummary.continuationState || null,
            cachedRouteState.routeSummary.continuationState || null,
          ),
        }
      : null;
    if (rescuedRouteSummary) {
      applyRescueBiasToRouteSummary(rescuedRouteSummary);
    }
    // TASK-004: cached summaries written before the resolver shipped (or after
    // a resolver load failure) lack the shared fields — fill only what's
    // missing, never overwrite a cached value.
    let reusedSharedFields = null;
    if (rescuedRouteSummary) {
      reusedSharedFields = await buildSharedRouteFields({
        routingContext,
        activeSkills: selected,
        historySignals: routeHistorySignals,
      });
      mergeResolverFields(rescuedRouteSummary, reusedSharedFields, { onlyMissing: true });
      inheritTaskPlaybook(rescuedRouteSummary, previous, taskInstanceId);
    }
    const reusedState = {
      ...cachedRouteState,
      ...(sessionId ? { sessionId } : {}),
      source: 'skill-router',
      ts: now,
      requestKey,
      routeSummary: rescuedRouteSummary,
      ownerControl: undefined,
    };
    reusedState.fingerprint = buildRouteStateFingerprint(reusedState);

    if (previous?.fingerprint === reusedState.fingerprint && now - previousTs < debounceMs) {
      await bindSolReview();
      process.exit(0);
    }

    await ensureDir(statePath);
    const persistedReused = await persistRouteState(JSON.stringify(reusedState));
    await bindSolReview();
    await appendRouteAuditEntry(routeAuditPath, buildRouteAuditEntry({
      routingContext: reusedState.routingContext || {},
      routeSummary: rescuedRouteSummary || {},
      state: persistedReused || reusedState,
    }));

    // BL-017: detached decisions.tsv shadow emission for the reused route —
    // receipts only; the persisted state above is the authoritative record.
    fireRouteDecisionShadow({
      decisionShadowFields: rescuedRouteSummary?.decisionShadow
        ?? reusedSharedFields?.decisionShadowFields
        ?? null,
      targetFile: routingContext.targetFile ?? null,
    });

    process.stdout.write(`[ukit-skill-router] Read skills: ${getActiveSkillPaths(reusedState.activeSkills || []).join(', ')}\n`);
    process.stdout.write(`[ukit-skill-router] Route: ${formatDisplayRouteSummary(reusedState.routeSummary, reusedState.routingContext)}\n`);
    await writeSkillFirstSteps(reusedState.activeSkills);
    const reusedNextDisplay = formatDisplayNextAction(reusedState.routeSummary);
    if (reusedNextDisplay) {
      process.stdout.write(`[ukit-skill-router] Next: ${reusedNextDisplay}\n`);
    }
    if (reusedState.routeSummary?.delegateHint) {
      process.stdout.write(`[ukit-skill-router] Delegate: ${reusedState.routeSummary.delegateHint}\n`);
    }
    writeTierLaneLines(reusedState.routeSummary, reusedState.taskInstanceId || taskInstanceId);
    if (
      reusedState.routeSummary?.helperHint
      && !reusedState.routeSummary?.nextActionCommand
      && reusedState.routeSummary?.nextActionType !== 'pull-indexed-context'
    ) {
      process.stdout.write(`[ukit-skill-router] Helper: ${reusedState.routeSummary.helperHint}\n`);
    }
    process.exit(0);
  }

  const contextRecommendation = useIndexedContext
    ? await buildContextRecommendation({
        projectRoot,
        intent: contextIntent,
        targetFile: filePath,
        taskType,
      })
    : null;
  const verificationRecommendation = useIndexedContext
    ? await buildVerificationRecommendation({
        projectRoot,
        selectedIds,
        contextRecommendation,
        contextIntent,
        targetFile: filePath,
        taskType,
        pkg: projectVerification?.pkg,
      })
    : null;
  const nextAction = deriveNextAction({
    activeSkills: selected,
    contextRecommendation,
    verificationRecommendation,
  });
    const routeSummary = buildRouteSummary({
      activeSkills: selected,
      routingContext,
      contextRecommendation,
      verificationRecommendation,
      nextAction,
    });
    routeSummary.continuationState = advanceContinuationState(
      routeSummary.continuationState,
      previous?.routeSummary?.continuationState || null,
    );
    applyRescueBiasToRouteSummary(routeSummary);
    // TASK-004 (BL-006): shared-resolver fields with full context — the same
    // deriveRouteFields call route-task.mjs/taskRouting.js makes, so the hook
    // state and helper state can no longer diverge.
    const finalSharedFields = await buildSharedRouteFields({
      routingContext,
      activeSkills: selected,
      contextRecommendation,
      verificationRecommendation,
      historySignals: routeHistorySignals,
    });
    mergeResolverFields(routeSummary, finalSharedFields);
    inheritTaskPlaybook(routeSummary, previous, taskInstanceId);
    // identical semantics to route-task.mjs finalizeTaskRoute / taskRouting.js
    // deriveTaskRoute: measuredTier emitted additively; modelTier follows the
    // map only when tier-map.json says 'promote'. Advisory — every failure
    // degrades to the static map.
    try {
      const tierSelection = await loadTierSelection();
      if (tierSelection && typeof tierSelection.applyMeasuredTier === 'function') {
        await tierSelection.applyMeasuredTier({ projectRoot, routeSummary });
      }
    } catch {
      // static map stays authoritative
    }
    try {
      const tierLane = await loadTierLane();
      if (tierLane && typeof tierLane.applyTierLaneToRouteSummary === 'function') {
        tierLane.applyTierLaneToRouteSummary(routeSummary, { rootDir: projectRoot, config: runtimeConfig, subagentSession: payload.ukit_subagent_session === true, sessionId: payload.session_id ?? null });
      }
    } catch {
      // no tier lane: the legacy inline behavior applies
    }
    inheritTaskPlaybook(routeSummary, previous, taskInstanceId);


  await applyRouteAccept(routeSummary, routingContext);
  const fingerprint = buildRouteStateFingerprint({
    activeSkills: selected,
    routingContext,
    previousContext,
    routeSummary,
  });

  if (previous?.fingerprint === fingerprint && now - previousTs < debounceMs) {
    await appendRouteAuditEntry(routeAuditPath, buildRouteAuditEntry({
      routingContext,
      routeSummary,
      state: { requestKey, fingerprint, source: 'skill-router' },
    }));
    await bindSolReview();
    process.exit(0);
  }

  await ensureDir(statePath);
  const helpers = compactHelpers({
    verificationRecommendation,
    routeSummary,
  });
  const sharedState = {
    ...(sessionId ? { sessionId } : {}),
    requestKey,
    fingerprint,
    ts: now,
    source: 'skill-router',
    activeSkills: compactActiveSkills(selected),
    routingContext: compactRoutingContext(routingContext),
    ...(previousContext ? { previousContext: compactPreviousContext(previousContext) } : {}),
    ...(helpers ? { helpers } : {}),
    routeSummary: compactRouteSummary(routeSummary),
  };
  const persistedRouteState = await persistRouteState(JSON.stringify(sharedState));
  await bindSolReview();
  await appendRouteAuditEntry(routeAuditPath, buildRouteAuditEntry({
    routingContext,
    routeSummary,
    state: persistedRouteState || sharedState,
  }));

  // BL-017: detached decisions.tsv shadow emission — fire-and-forget child
  // replays the batched adapter shadow against the persisted route state.
  // Spawned only after the state write the child reads; a spawn failure is
  // advisory and the route output below still emits unchanged.
  fireRouteDecisionShadow({
    decisionShadowFields: routeSummary?.decisionShadow
      ?? finalSharedFields?.decisionShadowFields
      ?? null,
    targetFile: routingContext.targetFile ?? null,
  });
  if (typeof cacheUtils?.writeRecentCacheEntry === 'function') {
    await cacheUtils.writeRecentCacheEntry(routeCachePath, compactRouteCacheState(persistedRouteState || sharedState), {
      maxEntries: cacheUtils.DEFAULT_RECENT_CACHE_MAX_ENTRIES,
    });
  }

  process.stdout.write(`[ukit-skill-router] Read skills: ${getActiveSkillPaths(selected).join(', ')}\n`);
  process.stdout.write(`[ukit-skill-router] Route: ${formatDisplayRouteSummary(routeSummary, routingContext)}\n`);
  await writeSkillFirstSteps(selected);
  await emitSourceResolutionAdvisory({ promptText, commandText, skip: false });
  const nextDisplay = formatDisplayNextAction(routeSummary);
  if (nextDisplay) {
    process.stdout.write(`[ukit-skill-router] Next: ${nextDisplay}\n`);
  }
  if (routeSummary.delegateHint) {
    process.stdout.write(`[ukit-skill-router] Delegate: ${routeSummary.delegateHint}\n`);
  }
  writeTierLaneLines(routeSummary, taskInstanceId);
  if (!payload.tool_name && promptText && routingContext.taskType !== 'trivial') {
    await writePlaybookLines(routeSummary);
  }
  // Owner decision (2026-12-01): Sol is used on owner demand (/ukit:sol-review), not nudged on every prompt —
  // its quota often runs out and auto-calls burn it. The per-prompt "Sol available" hint is opt-in only.
  if (!payload.tool_name && promptText && routingContext.taskType === 'non-trivial'
    && runtimeConfig?.solReview?.advisor?.autoHint === true
    && runtimeConfig?.solReview?.enabled !== false && runtimeConfig?.solReview?.advisor?.enabled !== false
    && process.env.UKIT_SOL_ADVISOR !== '1') {
    process.stdout.write('[ukit-skill-router] Sol: independent cross-check available on real uncertainty only — node .claude/ukit/runtime/sol-review.mjs advise --stage <stage> --question "<q>"\n');
  }
    if (
      routeSummary.helperHint
      && !routeSummary.nextActionCommand
      && routeSummary.nextActionType !== 'pull-indexed-context'
    ) {
      process.stdout.write(`[ukit-skill-router] Helper: ${routeSummary.helperHint}\n`);
    }
})().catch((error) => {
  // Once the self-deadline fired, only the deadline timer's own path (marker write, then exit; or the 400 ms
  // hard exit) may end the process or write to stdout: a refused publication here is the deadline, not a crash.
  if (deadlineReached) return;
  const detail = error?.message || String(error);
  process.stderr.write(`[ukit-skill-router] ${detail}\n`);
  // BUG-C23-07: a crashed router abandons configured routing work — announce the
  // degrade (SPEC §8(ii)); fail-open posture kept (exit 0).
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: `UKit skill-router crashed (${detail.slice(0, 200)}) — routing advice skipped this turn; the session continues unrouted.`,
    })}\n`);
  } catch {}
  process.exit(0);
});
NODE

if [ -f "$THRESHOLD_SCRIPT" ]; then
  # The 'prompt' phase only bookkeeps prompt-bearing events — a tool payload has no
  # prompt text and that phase exits before doing anything. Every PreToolUse/
  # PostToolUse call used to pay a second full node spawn for that no-op, doubling the
  # per-mutation hook latency. Tool payloads always carry tool_name; skip them.
  case "$INPUT" in
    *'"tool_name"'*|*'"UserPromptExpansion"'*) ;;
    *) printf '%s' "$INPUT" | CLAUDE_PROJECT_DIR="$PROJECT_ROOT" node "$THRESHOLD_SCRIPT" prompt 2>/dev/null || true ;;
  esac
fi

exit 0
