#!/bin/bash
# PreToolUse hook: hard-enforce UKit handoff model-tier contract.
#
# create (planning) and review must be authored by the strong tier (opus/unic-smart);
# implement must be authored by at least the code tier (sonnet/unic-code), never lite.
#
# Applies identically whether triggered via standalone /ukit:handoff-create,
# /ukit:handoff-implement, /ukit:handoff-review, or the combined /ukit:handoff-fullstack —
# the gate is keyed on file content, not on which command was run.
#
# Always hard-blocks (exit 2). No advisory/soft mode — the user explicitly asked for
# strict enforcement of this contract.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; the shell var is capped.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "handoff model-tier guard"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "handoff model-tier guard"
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
    printf '%s\n' '{"systemMessage":"UKit handoff model-tier guard: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
INPUT="$(cat "$UKIT_INPUT_FILE")"
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

# Fast path — skip the node spawn (~70ms) when this hook provably has nothing to say.
# The two branches below only ever act on (a) Edit/Write under docs/AI_HANDOFF/, or
# (b) a Bash `git push`. If neither marker appears anywhere in the raw payload, the node
# program is guaranteed to exit 0, so running it is pure latency — paid on EVERY Bash,
# Edit and Write in every session and every parallel subagent, which is where a
# many-agent pipeline quietly loses minutes.
# Conservative by construction: a payload that merely mentions these strings still falls
# through to the real check below. This can only skip work, never skip a block.
if ! printf '%s' "$INPUT" | grep -qE 'AI_HANDOFF|git[[:space:]]+push'; then
  exit 0
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
// SPEC §8: a timed-out gate silently passes work it never evaluated — announce the
// degrade (fail-open posture kept: still exit 0).
setTimeout(() => {
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit handoff-model-guard: evaluation exceeded its ${HOOK_DEADLINE_MS}ms deadline; this tool call proceeded without the model check.`,
    }) + '\n');
  } catch {}
  process.exit(0);
}, HOOK_DEADLINE_MS).unref();
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

// BUG-C21-04: every fs call in this deadline-guarded block is async — a sync
// read on a stalled mount parks the event loop and the deadline can never fire.
void (async () => {
async function pathExists(filePath) {
  try { await fsp.access(filePath); return true; } catch { return false; }
}
async function readTextSafe(filePath) {
  try { return await fsp.readFile(filePath, 'utf8'); } catch { return ''; }
}

let raw = '';
try { raw = await fsp.readFile(process.env.INPUT_FILE || '', 'utf8'); } catch {}
const payload = (() => {
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
})();
const projectRoot = process.env.PROJECT_ROOT;
const toolName = payload?.tool_name || '';
const input = payload?.tool_input || {};

function block(message) {
  process.stderr.write(`BLOCKED (handoff model-tier guard): ${message}\n`);
  // stderr reaches the model, not reliably the user. Pair the refusal with a structured
  // systemMessage (first line only — the full problem list stays in stderr) so a
  // handoff-contract block never looks like a silent stall in the UI.
  const firstLine = String(message).split('\n').find((l) => l.trim()) || 'model-tier contract violated';
  process.stdout.write(`${JSON.stringify({
    systemMessage: `UKit handoff model-tier guard refused this action: ${firstLine.trim()}`,
  })}\n`);
  process.exit(2);
}

function tierOf(model) {
  if (!model) return null;
  if (/unic-vision/i.test(model)) return 'vision';
  // omp tier aliases resolve through .omp/config.yml modelRoles:
  // @slow → smart/opus lane, @default → code/sonnet lane, @smol → lite/haiku lane.
  if (/opus|unic-smart|@?slow\b/i.test(model)) return 'smart';
  if (/sonnet|unic-code|@?default\b/i.test(model)) return 'code';
  if (/haiku|unic-lite|@?smol\b/i.test(model)) return 'lite';
  return 'unknown';
}

const VISION_LANE_MESSAGE =
  'is a vision capability lane, not a handoff role; use unic-smart for planning/review and unic-code for implementation.';

function extractField(text, name) {
  const matches = [...text.matchAll(new RegExp(name + ':\\s*(.+)', 'g'))];
  if (matches.length === 0) return '';
  return matches[matches.length - 1][1].trim();
}

// Phase-section detection and model extraction must run on visible content only:
// task/plan templates carry `## Executor Report` / `## Reviewer Verdict` inside HTML
// comments, and matching those made plain task creation fail with reviewer/executor
// model errors (the Phase 2 misfire).
function stripHtmlComments(text) {
  return String(text || '').replace(/<!--[\s\S]*?-->/g, '');
}

function isPlaceholderValue(value) {
  const raw = String(value || '').trim();
  if (!raw || /^[<(]/.test(raw)) return true;
  return ['-','--','tbd','todo','n/a','na','none','unknown','pending'].includes(raw.toLowerCase());
}
  // W2-D07 fix: `OVERRIDE_APPROVED_BY: human` was plain text inside gated files —
  // self-authorizable by the gated model. The in-file `## Model-Tier Guard Override`
  // declaration stays (it is the audit trail), but it only counts when a marker file
  // `.ukit/storage/tier-override` — created by the human/operator OUTSIDE the gated
  // paths — exists and scopes this target:
  //   `all`           → every target in this cycle
  //   `plan`          → plan-level checks (PLANNER_MODEL gate)
  //   `TASK-<id>`     → that task only (e.g. TASK-C91-001, TASK-042)
  // One scope token per line; `#` comments allowed. Empty/scopeless marker = no
  // override (fail closed). UKIT_TIER_OVERRIDE and other env vars are NOT anchors —
  // tool-run env is agent-settable; the marker is a distinct filesystem action.
  const overrideScopeSet = async () => {
    const text = await readTextSafe(path.join(projectRoot, '.ukit/storage/tier-override'));
    const scopes = new Set();
    for (const line of text.split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      for (const tok of t.split(/\s+/)) {
        const m = tok.toUpperCase().match(/^(ALL|PLAN|TASK-(?:C\d+-)?\d+)$/);
        if (m) scopes.add(m[1]);
      }
    }
    return scopes;
  };
  const declaresOverride = (text) =>
    /## Model-Tier Guard Override/.test(text) && /OVERRIDE_APPROVED_BY:\s*human/i.test(text);
  const planHasHumanOverride = async (text) => {
    if (!declaresOverride(text)) return false;
    const s = await overrideScopeSet();
    return s.has('ALL') || s.has('PLAN');
  };
  const taskHasHumanOverride = async (text, taskId) => {
    if (!declaresOverride(text)) return false;
    const s = await overrideScopeSet();
    return s.has('ALL') || s.has(String(taskId).toUpperCase());
  };

if (toolName === 'Write' || toolName === 'Edit') {
  const filePath = String(input.file_path || '');
  if (!filePath) process.exit(0);

  const relPath = path.relative(projectRoot, filePath).replace(/\\/g, '/');
  const isPlan = relPath === 'docs/AI_HANDOFF/PLAN.md';
  const taskMatch = relPath.match(/^docs\/AI_HANDOFF\/tasks\/(TASK-(?:C\d+-)?\d+)\.md$/);
  if (!isPlan && !taskMatch) process.exit(0);

  const fileExists = await pathExists(filePath);
  const currentContent = fileExists ? await readTextSafe(filePath) : '';

  function resultingContent() {
    if (toolName === 'Write') {
      return typeof input.content === 'string' ? input.content : currentContent;
    }
    const oldStr = input.old_string;
    const newStr = input.new_string;
    if (typeof oldStr !== 'string' || typeof newStr !== 'string') return currentContent;
    return input.replace_all
      ? currentContent.split(oldStr).join(newStr)
      : currentContent.replace(oldStr, newStr);
  }
  const newContent = resultingContent();
  const newVisible = stripHtmlComments(newContent);
  const currentVisible = stripHtmlComments(currentContent);

  if (isPlan && /## Planner Report/.test(newVisible)) {
    const plannerModel = extractField(newVisible, 'PLANNER_MODEL');
    if (!(await planHasHumanOverride(newVisible))) {
      if (!plannerModel || /^unknown$/i.test(plannerModel)) {
        block('PLANNER_MODEL missing/unknown in PLAN.md. Planning must run via Agent tool subagent_type: "handoff-planner" (opus/unic-smart) and self-report its model.');
      }
      if (tierOf(plannerModel) === 'vision') {
        block(`PLANNER_MODEL "${plannerModel}" ${VISION_LANE_MESSAGE}`);
      }
      if (tierOf(plannerModel) !== 'smart') {
        block(`PLANNER_MODEL "${plannerModel}" is not strong/opus tier. Planning must run via Agent tool subagent_type: "handoff-planner" (opus/unic-smart).`);
      }
    }
  }

  if (taskMatch) {
    const taskId = taskMatch[1];
    const planPath = path.join(projectRoot, 'docs/AI_HANDOFF/PLAN.md');

    const hasExecutorReport = /## Executor Report/.test(newVisible);
    const hasReviewerVerdict = /## Reviewer Verdict/.test(newVisible);
    const isFreshTaskFile = !fileExists;
    if (isFreshTaskFile) {
      const planContent = (await pathExists(planPath)) ? await readTextSafe(planPath) : '';
      const planVisible = stripHtmlComments(planContent);
      const plannerModel = extractField(planVisible, 'PLANNER_MODEL');
      if (!(await planHasHumanOverride(planVisible)) && (!plannerModel || tierOf(plannerModel) !== 'smart')) {
        block(`Cannot create ${taskId}.md — PLAN.md has no valid smart-tier PLANNER_MODEL yet. Run planning via Agent tool subagent_type: "handoff-planner" (opus/unic-smart) first.`);
      }

      // Spec gate (handoff-fullstack v2): tasks are decomposed FROM a detailed spec, so a
      // fresh task file requires docs/AI_HANDOFF/SPEC.md to exist and to differ from the
      // shipped template. Disable per project: handoff.fullstack.specRequired=false.
      let specRequired = true;
      try {
        const cfg = JSON.parse(await fsp.readFile(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8'));
        if (cfg?.handoff?.fullstack?.specRequired === false) specRequired = false;
      } catch {}
      if (specRequired) {
        let specOk = false;
        try {
          const specPath = path.join(projectRoot, 'docs/AI_HANDOFF/SPEC.md');
          const specText = await fsp.readFile(specPath, 'utf8');
          let templateText = null;
          try {
            templateText = await fsp.readFile(path.join(projectRoot, 'template_project/docs/AI_HANDOFF/SPEC.md'), 'utf8');
          } catch {}
          specOk = specText.length > 500 && specText !== templateText;
        } catch {}
        if (!specOk) {
          block(`Cannot create ${taskId}.md — docs/AI_HANDOFF/SPEC.md is missing or still the untouched template. handoff-create must write a detailed spec (15 sections) before tasks are created.`);
        }
      }
    }

    // A section already on disk only counts as validated when its model is real —
    // otherwise a placeholder skeleton created at Phase 2 could be silently promoted
    // to a "real" report without ever passing tier validation.
    const currentExecutorReal = /## Executor Report/.test(currentVisible)
      && !isPlaceholderValue(extractField(currentVisible, 'EXECUTOR_MODEL'));
    if (hasExecutorReport && !currentExecutorReal) {
      const executorModel = extractField(newVisible, 'EXECUTOR_MODEL');
      if (isPlaceholderValue(executorModel) || /^unknown$/i.test(executorModel)) {
        if (!isFreshTaskFile) {
          block(`${taskId}: EXECUTOR_MODEL missing/placeholder. Implementation must run via Agent tool subagent_type: "feature-implementer" (sonnet/unic-code) and self-report its model.`);
        }
        // Else: skeleton sections copied from a task template at creation time — the
        // real Executor Report is appended in Phase 3 and validated there.
      } else {
        if (tierOf(executorModel) === 'vision') {
          block(`${taskId}: EXECUTOR_MODEL "${executorModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(executorModel) === 'lite') {
          block(`${taskId}: EXECUTOR_MODEL "${executorModel}" is lite tier. Implementation must run on at least sonnet/unic-code, never haiku/unic-lite.`);
        }
      }
    } else if (hasExecutorReport && currentExecutorReal) {
      // An in-place rewrite of an already-real model line must not silently demote the
      // tier or collide with the reviewer; the push-time check would catch it, but the
      // violating report should never be accepted onto disk in the first place.
      const previousExecutorModel = extractField(currentVisible, 'EXECUTOR_MODEL');
      const executorModel = extractField(newVisible, 'EXECUTOR_MODEL');
      if (executorModel && previousExecutorModel && executorModel !== previousExecutorModel) {
        if (tierOf(executorModel) === 'vision') {
          block(`${taskId}: EXECUTOR_MODEL "${executorModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(executorModel) === 'lite') {
          block(`${taskId}: EXECUTOR_MODEL "${executorModel}" is lite tier. Implementation must run on at least sonnet/unic-code, never haiku/unic-lite.`);
        }
        const verdictModel = extractField(newVisible, 'REVIEWER_MODEL');
        if (!isPlaceholderValue(verdictModel) && verdictModel.toLowerCase() === executorModel.toLowerCase()) {
          block(`${taskId}: EXECUTOR_MODEL ("${executorModel}") matches REVIEWER_MODEL ("${verdictModel}") — reviewer must differ from executor.`);
        }
      }
    }

    const currentReviewerReal = /## Reviewer Verdict/.test(currentVisible)
      && !isPlaceholderValue(extractField(currentVisible, 'REVIEWER_MODEL'));
    if (hasReviewerVerdict && !currentReviewerReal) {
      const executorModel = extractField(currentVisible, 'EXECUTOR_MODEL') || extractField(newVisible, 'EXECUTOR_MODEL');
      const reviewerModel = extractField(newVisible, 'REVIEWER_MODEL');
      const planContentForReview = (await pathExists(planPath)) ? await readTextSafe(planPath) : '';
      const reviewOverride = await taskHasHumanOverride(newVisible, taskId)
        || await planHasHumanOverride(stripHtmlComments(planContentForReview));
      if (isPlaceholderValue(reviewerModel) || /^unknown$/i.test(reviewerModel)) {
        if (!isFreshTaskFile) {
          block(`${taskId}: REVIEWER_MODEL missing/placeholder. Review must run via Agent tool subagent_type: "code-reviewer" (opus/unic-smart) and self-report its model.`);
        }
        // Else: skeleton Reviewer Verdict on a freshly created task file — Phase 4
        // appends the real verdict and it is validated there.
      } else if (!reviewOverride) {
        if (tierOf(reviewerModel) === 'vision') {
          block(`${taskId}: REVIEWER_MODEL "${reviewerModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(reviewerModel) !== 'smart') {
          block(`${taskId}: REVIEWER_MODEL "${reviewerModel}" is not strong/opus tier. Review must run via Agent tool subagent_type: "code-reviewer" (opus/unic-smart).`);
        }
        if (executorModel && reviewerModel && executorModel.toLowerCase() === reviewerModel.toLowerCase()) {
          block(`${taskId}: REVIEWER_MODEL ("${reviewerModel}") matches EXECUTOR_MODEL — reviewer must differ from executor. Re-run review through a different subagent/model.`);
        }
      }
    } else if (hasReviewerVerdict && currentReviewerReal) {
      // Mirror of the executor in-place rule: a real reviewer verdict must not be
      // rewritten onto a weaker tier or onto the executor's own model.
      const previousReviewerModel = extractField(currentVisible, 'REVIEWER_MODEL');
      const reviewerModel = extractField(newVisible, 'REVIEWER_MODEL');
      if (reviewerModel && previousReviewerModel && reviewerModel !== previousReviewerModel) {
        if (tierOf(reviewerModel) === 'vision') {
          block(`${taskId}: REVIEWER_MODEL "${reviewerModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(reviewerModel) !== 'smart') {
          block(`${taskId}: REVIEWER_MODEL "${reviewerModel}" is not strong/opus tier. Review must run via Agent tool subagent_type: "code-reviewer" (opus/unic-smart).`);
        }
        const executorModel = extractField(newVisible, 'EXECUTOR_MODEL');
        if (!isPlaceholderValue(executorModel) && executorModel.toLowerCase() === reviewerModel.toLowerCase()) {
          block(`${taskId}: REVIEWER_MODEL ("${reviewerModel}") matches EXECUTOR_MODEL — reviewer must differ from executor. Re-run review through a different subagent/model.`);
        }
      }
    }
  }
  process.exit(0);
}

if (toolName === 'Bash') {
  const command = String(input.command || '');
  if (!/\bgit\s+push\b/.test(command)) process.exit(0);

  const activePath = path.join(projectRoot, 'docs/AI_HANDOFF/ACTIVE.md');
  const indexPath = path.join(projectRoot, 'docs/AI_HANDOFF/INDEX.md');
  if (!(await pathExists(activePath)) || !(await pathExists(indexPath))) process.exit(0); // no handoff cycle here

  const taskIds = [...(await fsp.readFile(indexPath, 'utf8')).matchAll(/TASK-(?:C\d+-)?\d+/g)]
    .map((m) => m[0])
    .filter((v, i, a) => a.indexOf(v) === i);

  const problems = [];
  for (const taskId of taskIds) {
    const taskPath = path.join(projectRoot, `docs/AI_HANDOFF/tasks/${taskId}.md`);
    if (!(await pathExists(taskPath))) continue;
    const text = stripHtmlComments(await fsp.readFile(taskPath, 'utf8'));
    if (!text.includes('## Reviewer Verdict')) continue; // not yet reviewed, not this push's concern

    // A declared + externally-evidenced human override (see planHasHumanOverride above)
    // is a closed decision — it must not re-block every future unrelated push forever
    // just because the task file still contains the exempted model string.
    if (await taskHasHumanOverride(text, taskId)) continue;

    const executorModel = extractField(text, 'EXECUTOR_MODEL');
    const reviewerModel = extractField(text, 'REVIEWER_MODEL');

    if (isPlaceholderValue(executorModel) || /^unknown$/i.test(executorModel)) problems.push(`${taskId}: EXECUTOR_MODEL missing/placeholder`);
    else if (tierOf(executorModel) === 'lite') problems.push(`${taskId}: EXECUTOR_MODEL "${executorModel}" is lite tier`);

    if (isPlaceholderValue(reviewerModel) || /^unknown$/i.test(reviewerModel)) problems.push(`${taskId}: REVIEWER_MODEL missing/placeholder`);
    else if (tierOf(reviewerModel) !== 'smart') problems.push(`${taskId}: REVIEWER_MODEL "${reviewerModel}" is not opus/unic-smart tier`);

    if (executorModel && reviewerModel && executorModel.toLowerCase() === reviewerModel.toLowerCase()) {
      problems.push(`${taskId}: REVIEWER_MODEL == EXECUTOR_MODEL`);
    }
  }

  if (problems.length > 0) {
    block(`git push refused — handoff model-tier contract violated:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  }
  process.exit(0);
}

process.exit(0);
})();
NODE

NODE_RC=$?
# Fail-open parity with the deadline path above: a node crash (missing runtime,
# OOM, preload failure) means the tier check never ran — announce the degrade
# (SPEC §8) and release, never a silent non-blocking hook error.
if [ "$NODE_RC" -ne 0 ] && [ "$NODE_RC" -ne 2 ]; then
  printf '%s\n' '{"systemMessage":"UKit handoff-model-guard: evaluation crashed before finishing; this tool call proceeded without the model check. Run `ukit install` if this repeats."}'
  exit 0
fi
exit "$NODE_RC"
