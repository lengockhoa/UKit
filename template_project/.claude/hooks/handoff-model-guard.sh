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
# UKit v4: dispatch/claim/ownership violations hard-block (exit 2); model-tier mismatches
# (PLANNER/EXECUTOR/REVIEWER_MODEL, git push) are advisory only — retired tier veto.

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
# The branches below only ever act on (a) Edit/Write under docs/AI_HANDOFF/, (b) a Bash
# `git push`, or (c) the C94 create-session write-scope check. If none of the markers
# appears anywhere in the raw payload, the node program is guaranteed to exit 0, so
# running it is pure latency — paid on EVERY Bash, Edit and Write in every session and
# every parallel subagent, which is where a many-agent pipeline quietly loses minutes.
# Conservative by construction: a payload that merely mentions these strings still falls
# through to the real check below. This can only skip work, never skip a block.

# (c) C94 create-scope pre-filter — bounded bash work BEFORE any node spawn. Only a
# session whose transcript mentions `handoff-create` (or one too big to prove it does
# not) pays for path classification + the transcript intent scan.
#   - no / unreadable transcript_path -> scope path skipped (silent, as before)
#   - size <= 32 MiB (same window as INTENT_SCAN_MAX_BYTES) -> one `grep -F -m1` over the
#     whole file; no hit is conclusive ("not a create session")
#   - size  > 32 MiB -> a tail no-hit is INCONCLUSIVE (the command tag may predate the
#     window), so hit and no-hit both reach the node scope path; the tail grep would not
#     change that outcome, so it is not run (the oversized file is never scanned here and
#     transcriptHandoffIntent reads only its own bounded tail window).
# transcript_path is read from the FIRST unescaped key occurrence: a tool_input string
# can only carry the text with escaped quotes, so it cannot spoof this lookup.
CREATE_SCOPE_RUN=0
if printf '%s' "$INPUT" | grep -qE '"tool_name"[[:space:]]*:[[:space:]]*"(Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task)"'; then
  __ukit_tp="$(printf '%s' "$INPUT" | grep -oE '"transcript_path"[[:space:]]*:[[:space:]]*"[^"]*"' | head -n 1 | sed -E 's/^"transcript_path"[[:space:]]*:[[:space:]]*"//; s/"$//')"
  case "$__ukit_tp" in
    '') ;;
    *\\*) CREATE_SCOPE_RUN=1 ;; # JSON-escaped path: let the node block decode it properly
    *)
      if [ -f "$__ukit_tp" ] && [ -r "$__ukit_tp" ]; then
        __ukit_tp_size="$(wc -c < "$__ukit_tp" 2>/dev/null | tr -d '[:space:]')"
        case "$__ukit_tp_size" in
          ''|*[!0-9]*) ;;
          *)
            if [ "$__ukit_tp_size" -gt 33554432 ]; then
              CREATE_SCOPE_RUN=1
            elif grep -q -a -F -m 1 handoff-create "$__ukit_tp" 2>/dev/null; then
              CREATE_SCOPE_RUN=1
            elif head -c 8192 "$__ukit_tp" 2>/dev/null | grep -q -a -F '"parentSession"'; then
              CREATE_SCOPE_RUN=1 # omp delegated session: authority is inherited from the parent transcript
            fi
            ;;
        esac
      fi
      ;;
  esac
fi
# Phase-marker fallback (session-keyed, written by the node scope path on a conclusive intent
# scan with phase=create). Consulted ONLY when the transcript cannot answer: no/unreadable
# transcript, or a subagent payload (agent_id/agent_type) whose sidechain lacks the command
# tag. A readable parent transcript with no `handoff-create` stays a conclusive "not create".
if [ "$CREATE_SCOPE_RUN" != 1 ] && printf '%s' "$INPUT" | grep -qE '"tool_name"[[:space:]]*:[[:space:]]*"(Edit|Write|MultiEdit|NotebookEdit|Bash|Agent|Task)"'; then
  __ukit_sid="$(printf '%s' "$INPUT" | grep -oE '"session_id"[[:space:]]*:[[:space:]]*"[A-Za-z0-9_-]+"' | head -n 1 | sed -E 's/^"session_id"[[:space:]]*:[[:space:]]*"//; s/"$//')"
  __ukit_marker="$PROJECT_ROOT/.ukit/storage/cache/handoff-phase/$__ukit_sid.json"
  if [ -n "$__ukit_sid" ] && [ -f "$__ukit_marker" ] && grep -q '"phase":"create"' "$__ukit_marker" 2>/dev/null; then
    if [ -z "${__ukit_tp:-}" ] || [ ! -r "${__ukit_tp:-/nonexistent}" ] \
      || printf '%s' "$INPUT" | grep -qE '"(agent_id|agent_type)"[[:space:]]*:'; then
      CREATE_SCOPE_RUN=1
    fi
  fi
fi
# Task-claim pre-filter: an executor delegation naming a TASK id needs the claim check.
TASK_CLAIM_RUN=0
if printf '%s' "$INPUT" | grep -qE '"tool_name"[[:space:]]*:[[:space:]]*"(Agent|Task)"' \
  && printf '%s' "$INPUT" | grep -qE 'TASK-([Cc][0-9]+-)?[0-9]+'; then
  TASK_CLAIM_RUN=1
fi
# Adaptive task-graph pre-filter: a delegation tagged [ukit-subtask <id>] needs the dependency gate.
SUBTASK_RUN=0
if printf '%s' "$INPUT" | grep -qE '"tool_name"[[:space:]]*:[[:space:]]*"(Agent|Task)"' \
  && printf '%s' "$INPUT" | grep -qF '[ukit-subtask '; then
  SUBTASK_RUN=1
fi
# Main-agent ownership pre-filter: a source Edit/Write only needs the node gate while a
# handoff-fullstack run sits in an implement phase (cheap RUN.md grep, no node spawn otherwise).
MAIN_OWNER_RUN=0
if printf '%s' "$INPUT" | grep -qE '"tool_name"[[:space:]]*:[[:space:]]*"(Edit|Write|MultiEdit)"' \
  && grep -qE '^Phase:[[:space:]]*I[1-4]\b' "$PROJECT_ROOT/docs/AI_HANDOFF/RUN.md" 2>/dev/null; then
  MAIN_OWNER_RUN=1
fi
if [ "$CREATE_SCOPE_RUN" != 1 ] && [ "$TASK_CLAIM_RUN" != 1 ] && [ "$SUBTASK_RUN" != 1 ] && [ "$MAIN_OWNER_RUN" != 1 ] && ! printf '%s' "$INPUT" | grep -qE 'AI_HANDOFF|git[[:space:]]+push'; then
  exit 0
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" CREATE_SCOPE_RUN="$CREATE_SCOPE_RUN" TASK_CLAIM_RUN="$TASK_CLAIM_RUN" SUBTASK_RUN="$SUBTASK_RUN" HOOK_DIR="$SCRIPT_DIR" node <<'NODE'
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
  const matches = [...text.matchAll(new RegExp('(?:^|[^A-Za-z0-9_])' + name + ':[ \\t]*(.*)', 'g'))];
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

// Planning amendments (handoff-create revising an unimplemented task) re-submit a task whose
// `## Executor Report` / `## Reviewer Verdict` is still the Phase-2 skeleton. The model gate
// exists to stop a skeleton being promoted into a "real" report without a validated model, so it
// must only fire when the phase section itself is touched with real content — not when the edit
// leaves the skeleton unchanged or keeps it inert (headings/"Not started."/placeholder fields).
function phaseSection(text, heading) {
  const m = new RegExp('^##[ \\t]+' + heading + '[ \\t]*$', 'm').exec(text);
  if (!m) return null;
  const rest = text.slice(m.index + m[0].length);
  const next = rest.search(/^##[ \t]+\S/m);
  return (next === -1 ? rest : rest.slice(0, next)).trim();
}
function phaseSectionInert(section) {
  if (section === null) return true;
  return section.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).every((line) => {
    if (/^(?:[-*]\s*)?(?:not started|n\/a|tbd|todo|pending|none)\.?$/i.test(line)) return true;
    const kv = line.match(/^(?:[-*]\s*)?\**[A-Za-z_ ]+\**\s*:\s*(.*)$/);
    return Boolean(kv) && isPlaceholderValue(kv[1].replace(/\*+/g, '').trim());
  });
}
function phaseSectionUntouched(currentVisible, newVisible, heading) {
  const next = phaseSection(newVisible, heading);
  return phaseSection(currentVisible, heading) === next || phaseSectionInert(next);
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

// ---- C94 create-session write-scope guard ---------------------------------------
// While the session's latest recognized handoff intent is `create` (planning-only),
// writes to deny-class paths and conservative shell write patterns are blocked
// (SPEC §7.1 / §7.2). The tier-override marker governs tiers, never scope. Kill
// switch: handoff.createScopeGuard === false in .ukit/storage/config.json.
// Honest limits: the shell check is a conservative regex, not a parser — writes via
// `node -e`, `python -c`, `wget -O`, `tar -x`, `git pull`, etc. are an accepted gap; false
// positives (a `>` or the word `install` inside an argument) block instead of pass.
// Codex has no pre-tool hooks, so this guard is advisory there (see
// docs/HOST_CAPABILITY_MATRIX.md).
const EXEC_SEGMENTS = new Set(['.claude', '.omp', '.codex', '.agents', '.husky', '.github']);
const EXEC_FIRST = new Set(['src', 'scripts', 'bin', 'manifests', 'template_project']);
const EXEC_BASENAMES = new Set(['agents.md', 'claude.md', 'gemini.md', 'skill.md', 'package.json', 'yarn.lock', 'package-lock.json']);
const TEST_EXTS = new Set(['.js', '.mjs', '.cjs', '.ts', '.json', '.md', '.txt', '.yaml', '.yml', '.snap']);
const TEST_RUNTIME_EXTS = new Set(['.sh', '.bash', '.zsh', '.ps1', '.cmd', '.bat']);
const DOC_EXTS = new Set(['.md', '.mdx', '.txt', '.json', '.yaml', '.yml', '.png', '.svg']);
const DOC_SCRIPT_EXTS = new Set(['.sh', '.js', '.mjs', '.cjs', '.ts', '.py']);

// Classify a repo-relative POSIX path (no leading `..`). Lowercased so a
// case-insensitive filesystem cannot reach `Src/` through an `src` rule.
function classifyScopePath(rel) {
  const segs = String(rel).toLowerCase().split('/').filter((s) => s && s !== '.');
  if (segs.length === 0) return 'unknown';
  const first = segs[0];
  const base = segs[segs.length - 1];
  const ext = path.posix.extname(base);
  const execName = EXEC_BASENAMES.has(base) || /^tsconfig.*\.json$/.test(base)
    || /^vitest\.config\./.test(base) || /\.config\./.test(base) || base.endsWith('.agent.md');
  if (segs.some((s) => EXEC_SEGMENTS.has(s)) || execName) return 'deny-exec-surface';
  if (first === 'template_project') return 'deny-template-payload';
  if (EXEC_FIRST.has(first)) return 'deny-exec-surface';
  const hidden = segs.some((s) => s.startsWith('.'));
  if (first === 'tests' || first === 'test') {
    if (TEST_RUNTIME_EXTS.has(ext) || hidden) return 'deny-test-runtime';
    return TEST_EXTS.has(ext) ? 'allow-test' : 'unknown';
  }
  if (first === 'docs') {
    if (DOC_SCRIPT_EXTS.has(ext)) return 'deny-doc-script';
    return DOC_EXTS.has(ext) && !hidden ? 'allow-doc' : 'unknown';
  }
  if (segs.length === 1 && (/^readme.*\.md$/.test(base) || base === 'changelog.md' || /^license/.test(base))) {
    return DOC_EXTS.has(ext) || /^license[^.]*$/.test(base) ? 'allow-doc' : 'unknown';
  }
  return 'unknown';
}

// realpath of the deepest existing ancestor + the not-yet-existing remainder. A
// dangling symlink is followed (a Write through it creates the link target), so it
// cannot smuggle a write out of docs/. Any other fs error rejects (caller fails closed).
async function resolveReal(p, depth = 0) {
  if (depth > 40) throw new Error('symlink depth');
  try {
    return await fsp.realpath(p);
  } catch (err) {
    if (!err || err.code !== 'ENOENT') throw err;
  }
  let st = null;
  try { st = await fsp.lstat(p); } catch (err) { if (!err || err.code !== 'ENOENT') throw err; }
  if (st && st.isSymbolicLink()) {
    return resolveReal(path.resolve(path.dirname(p), await fsp.readlink(p)), depth + 1);
  }
  const parent = path.dirname(p);
  if (parent === p) return p;
  return path.join(await resolveReal(parent, depth + 1), path.basename(p));
}

const SCOPE_DENY_CLASSES_OUTSIDE = 'outside-root';
// -> { block:boolean, cls:string, rel?:string }
// A subagent isolated in a git worktree writes under THAT worktree's tree: inside the project
// (`.claude/worktrees/<n>/`, `.worktrees/<n>/`) or a sibling checkout of the same repo. Scope
// must be judged against that worktree's root — against the main root the same `docs/…` file
// reads as deny-.claude / outside-root, a block the agent cannot fix and retries blind.
async function worktreeBaseFor(abs, projectDir) {
  try {
    const root = path.resolve(projectDir);
    const rel = path.relative(root, abs).replace(/\\/g, '/');
    const m = rel.match(/^(?:\.claude\/worktrees|\.worktrees)\/[^/]+(?=\/|$)/);
    if (m) return path.join(root, m[0]);
    if (!(rel === '..' || rel.startsWith('../') || path.isAbsolute(rel))) return null;
    const { execFileSync } = require('child_process');
    let dir = path.dirname(abs);
    for (let i = 0; i < 64; i += 1) {
      try { await fsp.access(dir); break; } catch { const up = path.dirname(dir); if (up === dir) return null; dir = up; }
    }
    const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const common = (cwd) => fsp.realpath(path.resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir')));
    if ((await common(dir)) !== (await common(root))) return null;
    return git(dir, 'rev-parse', '--show-toplevel') || null;
  } catch { return null; }
}

async function classifyTarget(filePath, projectDirArg) {
  try {
    const abs = path.resolve(projectDirArg, filePath); // collapses `..`
    const projectDir = (await worktreeBaseFor(abs, projectDirArg)) || projectDirArg;
    const rootReal = await fsp.realpath(projectDir);
    const relTo = (root, p) => path.relative(root, p).replace(/\\/g, '/');
    const outside = (r) => r === '..' || r.startsWith('../') || path.isAbsolute(r);
    // The resolved path decides "outside". The project dir may itself be a symlink alias
    // (/var vs /private/var) of the path the host reports, so the lexical spelling only adds
    // a deny-class check when it sits under either spelling of the root.
    const realRel = relTo(rootReal, await resolveReal(abs));
    if (outside(realRel)) return { block: true, cls: SCOPE_DENY_CLASSES_OUTSIDE, rel: realRel };
    const lexRels = [relTo(path.resolve(projectDir), abs), relTo(rootReal, abs)].filter((r) => !outside(r));
    // Deny wins if either the lexical or the symlink-resolved path is a deny class.
    for (const rel of [...lexRels, realRel]) {
      const cls = classifyScopePath(rel);
      if (cls.startsWith('deny-') || cls === 'unknown') return { block: true, cls, rel };
    }
    return { block: false, cls: classifyScopePath(realRel), rel: realRel };
  } catch {
    return { block: true, cls: SCOPE_DENY_CLASSES_OUTSIDE, rel: String(filePath) };
  }
}

// git global options that may precede the subcommand (`git -c k=v commit`, `git -C dir commit`).
const GIT_GLOBALS = String.raw`(?:(?:-c|-C)\s+\S+\s+|--(?:no-pager|paginate|bare|no-optional-locks|literal-pathspecs|no-replace-objects)\s+|--(?:git-dir|work-tree|namespace)(?:=|\s+)\S+\s+|-p\s+|-P\s+)*`;
// Command position (start, or after `;` `&` `|` `(` `{`, a newline or a `case` pattern, past sudo/xargs/env/...):
// keeps `touch`/`patch` as an argument (`grep touch docs`, `cat docs/touch.md`) from matching.
const CMD_POS = String.raw`(?:^|[;&|\n({\x60!]|\$\(|(?:\bcase\s[^;\n]{1,80}?\sin|;;)\s{0,40}\(?[^;()\n]{0,80}\))\s*(?:(?:sudo|xargs|env|time|nohup|exec|command|then|do|else|!)\s+|[A-Za-z_]\w*=\S*\s+)*(?:\S*/)?`;
const SHELL_WRITE_PATTERNS = [
  /\btee\b/, /\bsed\s+-i/, /\bperl\s+-[a-z]*i/, /\bapply_patch\b/,
  new RegExp(String.raw`\bgit\s+${GIT_GLOBALS}(apply|commit|push|merge|rebase|reset|checkout|restore|clean|stash|am|cherry-pick)\b`),
  /\b(cp|mv|rm|rmdir|install|rsync|ln|chmod|chown|dd|truncate)\b/,
  /\b(npm|yarn|pnpm)\s+(install|add|publish|version)\b/,
  new RegExp(String.raw`${CMD_POS}(?:touch|patch)(?:\s|$|[<>;&|)])`),
  new RegExp(String.raw`${CMD_POS}curl\s(?:[^;&|\n]*\s)?(?:-[sSfLvkiI#]*[oO]\b|--(?:output|remote-name|output-dir)\b)`),
  new RegExp(String.raw`${CMD_POS}[gm]?awk\s(?:[^;&|\n]*\s)?-i\s*inplace\b`),
];
// Read-only inline interpreters (inline node scripts (-e flag), `python3 -c '…'`, `python3 - <<'PY'`, `jq '…'`):
// their quoted script/program body is code, not shell. Scanning it with the shell write
// patterns misfires on arrow functions (`l=>{…}`), comparisons (`n>1750`), and words such as
// `ln`/`cp`/`install` used as identifiers — which blocked read-only transcript analysis in a
// planner subagent and drove respawn loops. The body is masked out UNLESS it carries a write
// API (then the command is a write). Redirects/pipes outside the quotes are still scanned.
const INTERPRETERS = /^(?:node|nodejs|python[0-9.]*|jq)$/;
const SCRIPT_WRITE_API = new RegExp([
  String.raw`\b(?:writeFile|appendFile|createWriteStream|writeSync|copyFile|truncate|symlink|mkdtemp)\w*\b`,
  String.raw`\bfs\.(?:rm|rmdir|unlink|rename|mkdir|cp|chmod|chown)\w*\b`,
  String.raw`(?<!stdout)(?<!stderr)\.write\s*\(`,
  String.raw`\b(?:child_process|subprocess|shutil)\b|\b(?:spawn|execSync|execFile)\w*\s*\(|\bos\.(?:system|popen|exec\w*)\b`,
  String.raw`\bos\.(?:remove|rename|unlink|rmdir|mkdir|makedirs|replace)\b`,
  String.raw`\b(?:write_text|write_bytes|unlink|rmtree|touch)\s*\(`,
  String.raw`\bopen\s*\([^)]*,\s*['"][^'"]*[wax+]`,
].join('|'));
function firstWord(text) {
  const words = text.trim().split(/\s+/);
  let i = 0;
  while (i < words.length && (/^[A-Za-z_]\w*=/.test(words[i]) || /^(?:sudo|time|nohup|command|exec|do|then|else|elif|if|while|until|!|\{|\()$/.test(words[i]))) i += 1;
  return (words[i] || '').replace(/^.*\//, '');
}
// Text up to a # may leave a bracket or backtick open, where # can be plain text (${x%% #*}, a[b[0] # ]). Simple closed
// pairs are taken out first, then { [ [[ as words of their own, which hold no plain #. Any other opener left (also one in
// a quote, around a nested quote, a line end or a case) counts as open.
function leavesOpen(text) {
  const inner = '[^()[\\]{}\'"\x60\\\\#\\n]*';
  const pair = new RegExp(String.raw`(?<!\\)(?:\$?\((?![^()]*\bcase\b)${inner}\)|\$?\{#?${inner}\}|\$?\[${inner}\]|\x60${inner}\x60)`, 'g');
  let prev;
  let s = text.replace(/\\\n/g, ''); // the shell joins a line that ends in a backslash with the next one
  for (let n = 0; n < 8 && s !== prev; n += 1) {
    prev = s;
    s = s.replace(pair, 'x');
  }
  return /[\x60({[]/.test(s.replace(/(^|[\s;&|])(?:\{|\[\[?)(?=\s)/g, '$1'));
}
// comments: 'likely' = a # is a comment until one could be plain text, 'all' = every one that can be, 'none' = never.
// segs.unsure: some # could be either, so the caller has to check the other readings too.
function splitShellSegments(command, comments) {
  const segs = [];
  let checked = 0; // leavesOpen has seen the text before this index
  let cur = { text: '', sep: '', heredoc: '' };
  const pending = [];
  let q = null;
  let escaped = -1; // index of the last character a backslash took
  let comment = false; // in a # comment quotes, backslashes and << are plain text; it still splits, which only shows more
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (ch === '\n') comment = false;
    else if (comments !== 'none' && !q && !comment && ch === '#' && (i === 0 || (/[ \t\n;&|()]/.test(command[i - 1]) && escaped !== i - 1))) {
      // zsh reads (# and )# as pattern flags
      if (!segs.unsure && (/[()]/.test(command[i - 1] ?? '') || leavesOpen(command.slice(checked, i)))) segs.unsure = true;
      checked = i;
      comment = comments === 'all' || !segs.unsure;
    }
    if (q) {
      cur.text += ch;
      if (q === '"' && ch === '\\' && i + 1 < command.length) { cur.text += command[i + 1]; i += 1; } else if (ch === q) q = null;
      continue;
    }
    if (!comment && (ch === "'" || ch === '"')) { if (command[i - 1] === '$') segs.unsure = true; q = ch; cur.text += ch; continue; }
    if (!comment && ch === '\\' && i + 1 < command.length) { cur.text += ch + command[i + 1]; i += 1; escaped = i; continue; }
    if (!comment && ch === '<' && command[i + 1] === '<' && command[i + 2] !== '<') {
      const m = /^<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1/.exec(command.slice(i));
      if (m) { if (!m[1]) cur.expands = true; pending.push({ tag: m[2], seg: cur }); cur.text += m[0]; i += m[0].length - 1; continue; }
      segs.unsure = true; // a tag this reader does not know: the body would be read as commands
    }
    if (ch === '\n' && pending.length) {
      let pos = i + 1;
      for (const { tag, seg } of pending) {
        const start = pos;
        while (pos < command.length) {
          let end = command.indexOf('\n', pos);
          if (end === -1) end = command.length;
          const line = command.slice(pos, end);
          pos = Math.min(end + 1, command.length);
          if (line.trim() === tag) { if (line !== tag) segs.unsure = true; break; }
        }
        seg.heredoc += command.slice(start, pos);
      }
      pending.length = 0;
      cur.sep = '\n';
      segs.push(cur);
      cur = { text: '', sep: '', heredoc: '' };
      i = pos - 1;
      continue;
    }
    if (ch === '|' || ch === ';' || ch === '&' || ch === '\n') {
      cur.sep = ch;
      segs.push(cur);
      cur = { text: '', sep: '', heredoc: '' };
      continue;
    }
    cur.text += ch;
  }
  segs.push(cur);
  return segs;
}
// The shell runs $(...) and `...` inside double quotes (and unquoted heredocs) before the interpreter
// starts, so those parts stay visible to the shell write scan; $((...)) only calculates.
// Reads from i up to an unescaped close (a quote; none = end of text) -> { end, kept: the substitutions seen }.
function readExpanded(s, i, close) {
  const kept = [];
  for (; i < s.length && s[i] !== close; i += 1) {
    let end = 0;
    if (s[i] === '\\') { i += 1; continue; }
    if (s[i] === '`') { end = i + 1; while (end < s.length && s[end] !== '`') end += s[end] === '\\' ? 2 : 1; end += 1; }
    else if (s.startsWith('$(', i) && s[i + 2] !== '(') end = substitutionEnd(s, i + 2);
    if (end) { kept.push(s.slice(i, end)); i = end - 1; }
  }
  return { end: i, kept: kept.join(' ') };
}
// Index after the ) that closes a $( opened just before i; an unclosed one runs to the end of the text.
// So does one with a case pattern or a comment: a ) there closes nothing, and reading too much only blocks more.
function substitutionEnd(s, i) {
  const from = i;
  for (let depth = 1; i < s.length; i += 1) {
    if ((i === from || /[\s;&|()]/.test(s[i - 1])) && /^(?:#|case\s)/.test(s.slice(i, i + 5))) break;
    if (s[i] === '\\') i += 1;
    else if (s[i] === "'") { i = s.indexOf("'", i + 1); if (i < 0) break; }
    else if (s[i] === '"') i = readExpanded(s, i + 1, '"').end;
    else if (s[i] === '(') depth += 1;
    else if (s[i] === ')' && (depth -= 1) === 0) return i + 1;
  }
  return s.length;
}
// Quoted script text -> '' plus what the shell itself runs in it; an unclosed quote stays as it is.
function maskQuoted(text, onBody) {
  let out = '';
  for (let i = 0; i < text.length; i += 1) {
    const q = text[i];
    if (q !== "'" && q !== '"') { out += q; continue; }
    const body = q === '"' ? readExpanded(text, i + 1, q) : { end: text.indexOf(q, i + 1), kept: '' };
    if (body.end < 0 || body.end >= text.length) { onBody(text.slice(i)); return out + text.slice(i); }
    onBody(text.slice(i, body.end + 1));
    out += body.kept || "''";
    i = body.end;
  }
  return out;
}
// -> { command: string with read-only interpreter script bodies removed, writes: boolean }
function maskReadOnlyScripts(command, comments) {
  let writes = false;
  let out = '';
  const segs = splitShellSegments(command, comments);
  for (const seg of segs) {
    let text = seg.text;
    let heredoc = seg.heredoc;
    if (INTERPRETERS.test(firstWord(text))) {
      text = maskQuoted(text, (body) => { if (SCRIPT_WRITE_API.test(body)) writes = true; });
      if (SCRIPT_WRITE_API.test(heredoc)) writes = true;
      heredoc = seg.expands ? `${readExpanded(heredoc, 0).kept}\n` : '';
    }
    out += text + seg.sep + heredoc;
  }
  return { command: out, writes, unsure: segs.unsure };
}
function shellWriteHit(rawCommand, comments = 'likely') {
  let command = rawCommand;
  try {
    const masked = maskReadOnlyScripts(rawCommand, comments);
    if (masked.writes) return true;
    if (comments === 'likely' && masked.unsure && ['all', 'none'].some((other) => shellWriteHit(rawCommand, other))) return true;
    command = masked.command;
  } catch { /* fall back to the unmasked scan (fail closed) */ }
  // Redirect (optionally fd-numbered: `1>f`, `3>f`, `&>f`, `>&f`) to anything but /dev/null.
  // fd duplication (`2>&1`, `>&2`, `>&-`) is excluded by the `(?!&)` target shape.
  for (const m of command.matchAll(/(^|[^>])&?>{1,2}\s*(?:&(?![0-9-]))?((?!&)\S+)/g)) {
    // `2>/dev/null;` / `2>/dev/null|` / `2>/dev/null)` glue the shell operator onto the target token.
    // The target token ends at the first shell operator (`2>/dev/null||true`, `>/dev/null&&x`).
    if (!['/dev/null', '/dev/stdout', '/dev/stderr'].includes(m[2].split(/[;&|)]/)[0])) return true;
  }
  return SHELL_WRITE_PATTERNS.some((re) => re.test(command));
}

// Paths a patch body carries: apply_patch (`*** Add|Update|Delete File:`, `*** Move to:`) and
// unified diffs (`diff --git`, `---`/`+++` headers). `unparseable` = the body looks like a
// patch but yields no path, so the guard cannot say what it writes.
function patchTargets(input) {
  const paths = [];
  let unparseable = false;
  for (const key of ['input', 'patch', 'diff']) {
    const body = input?.[key];
    if (typeof body !== 'string') continue;
    const lines = body.split(/\r?\n/);
    const found = [];
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      let m = line.match(/^\*\*\*\s+(?:(?:Add|Update|Delete)\s+File|Move\s+to):\s*(.+?)\s*$/);
      if (!m) m = line.match(/^diff --git\s+(?:"?a\/)?(\S+)\s+"?b\/(\S+?)"?\s*$/);
      if (m) { found.push(...m.slice(1).filter(Boolean)); continue; }
      // A `---`/`+++` line is a header only as an adjacent `--- a` / `+++ b` pair; a lone one is
      // hunk content (`--- x` = deleted line `-- x`). Pairing keeps declared hunk counts from hiding a header.
      const isOld = /^--- \S/.test(line) && /^\+\+\+ \S/.test(lines[li + 1] ?? '');
      const isNew = /^\+\+\+ \S/.test(line) && /^--- \S/.test(lines[li - 1] ?? '');
      if (!isOld && !isNew) continue;
      m = line.match(/^(?:---|\+\+\+)\s+(?:[ab]\/)?([^\t]+?)\s*(?:\t.*)?$/);
      if (m && m[1] !== '/dev/null') found.push(m[1]);
    }
    // omp hashline: `[PATH#TAG]` section headers and `MV DEST` ops; body rows start with `+`.
    if (!found.length) {
      const sections = lines.map((l) => /^\[(.+?)(?:#[0-9A-Fa-f]{4})?\]\s*$/.exec(l)?.[1]).filter(Boolean);
      if (sections.length) found.push(...sections, ...lines.map((l) => /^MV[ \t]+(.+?)\s*$/.exec(l)?.[1]).filter(Boolean));
    }
    const looksLikePatch = /^\s*\*\*\* Begin Patch/.test(body)
      || lines.some((l) => /^diff --git /.test(l))
      || (lines.some((l) => /^--- \S/.test(l)) && lines.some((l) => /^\+\+\+ \S/.test(l)));
    if (looksLikePatch && found.length === 0) unparseable = true;
    paths.push(...found);
  }
  return { paths, unparseable };
}

// ---- Owner-authorized docs-only git publication (create scope) ------------------
// The shell-write rule blocks every git commit/push in a planning session. The ONE
// exception: an explicit OWNER message in the same session authorizes a single,
// strictly parsed `git commit`/`git push` whose staged files (commit) or every
// outgoing commit's files (push) are docs-scope. Trust rules:
//   - Only real user turns of the three known host shapes count (mirrors
//     handoff-intent.mjs structure rules). Assistant prose, tool_result round-trips
//     and the command template itself ("NO git commit. NO git push.") never authorize.
//   - The LATEST qualifying owner text decides (a later revocation wins; a later
//     re-grant is honored). Text evidence only RELAXES an already-proven create
//     scope — it never mints ownership, and no TTL marker file participates.
// Per-op, affirmative, docs-explicit grants. "publish" is deliberately NOT a
// grant word (ambiguous with npm publish). A grant must name BOTH the exact
// operation (commit vs push — a commit grant never authorizes a push) AND the
// docs scope. The newest DECISIVE owner text per op wins: an explicit negative
// ("do not commit") revokes; questions ("why did push fail?"), history
// ("the push failed yesterday") and wholly quoted text are NOT orders — they
// neither grant nor revoke, and the scan continues to older turns.
// NOTE: JS \b is ASCII-only, so Vietnamese words like "đẩy"/"tạo"/"đừng" can
// NEVER match \b...\b (đ is not an ASCII word char). Explicit lookarounds keep
// the same "standalone word" semantics for every script.
const ownerWord = (core) => new RegExp(`(?<![A-Za-z0-9_])(?:${core})(?![A-Za-z0-9_])`, 'iu');
const OWNER_PUB_OP = {
  commit: ownerWord('commit'),
  push: ownerWord('push|đẩy'),
};
const OWNER_NEG = "(?:no|not|don'?t|do\\s+not|never|without|không|đừng|chưa)";
const OWNER_PUB_VETO_OP = {
  commit: new RegExp(`(?<![A-Za-z0-9_])${OWNER_NEG}(?![A-Za-z0-9_])[^.\\n]{0,30}?(?<![A-Za-z0-9_])commit(?![A-Za-z0-9_])`, 'iu'),
  push: new RegExp(`(?<![A-Za-z0-9_])${OWNER_NEG}(?![A-Za-z0-9_])[^.\\n]{0,30}?(?<![A-Za-z0-9_])(?:push|đẩy)(?![A-Za-z0-9_])`, 'iu'),
};
const OWNER_DOCS_SCOPE = /(?<![A-Za-z0-9_])(?:docs|documentation|tài\s+liệu)(?![A-Za-z0-9_])/iu;
const OWNER_PUB_CREATE = /(?<![A-Za-z0-9_])(?:create|new|tạo)(?![A-Za-z0-9_])/iu;
// A grant must be an AFFIRMATIVE ORDER in command position: after optional
// politeness/filler lead words, a line must OPEN with a publication/create
// imperative. Merely mentioning the op ("the docs push is pending",
// "docs commit status", "I mentioned push in docs") is not an order — absence
// of a negative is never proof of an order.
const OWNER_LEAD = '(?:(?:please|hãy|vui\\s+lòng|làm\\s+ơn|ok|okay|now|go\\s+ahead(?:\\s+and)?|giúp(?:\\s+tôi)?|then|next|sau\\s+đó|luôn)[,.!]?\\s*)*';
const OWNER_ORDER_LINE = new RegExp(`^${OWNER_LEAD}(?:commit|push|đẩy|create|tạo)(?=[\\s.,;:!]|$)`, 'iu');
function opOrderedOnLine(text, op) {
  for (const line of String(text).split('\n')) {
    if (OWNER_ORDER_LINE.test(line) && OWNER_PUB_OP[op].test(line)) return true;
  }
  return false;
}
const OWNER_PUB_NON_ORDER = /\?|\b(?:why|how|when|what|where|who|which|did|didn|doesn|was|were|had|has|should|could|would|can|failed|failing|failure|yesterday|earlier|previously|remember)\b/iu;
// Same bound as the shared session-intent scan window (32 MiB): a bounded tail
// read, never a whole-file read, and only when a git publication is attempted.
const OWNER_TAIL_BYTES = 32 * 1024 * 1024;

function whollyQuoted(text) {
  const t = String(text).trim();
  if (t.length < 2) return false;
  const pairs = { '"': '"', "'": "'", '`': '`', '“': '”', '‘': '’', '«': '»' };
  return Boolean(pairs[t[0]]) && pairs[t[0]] === t[t.length - 1];
}

// Bounded scan: read only the last OWNER_TAIL_BYTES of the transcript — the
// same 32 MiB bound as the shared session-intent window — via a positioned
// read; the whole file is never loaded, and the scan runs only when a git
// publication is attempted.
async function readOwnerTail(p) {
  try {
    const fd = await fsp.open(p, 'r');
    try {
      const st = await fd.stat();
      if (!st.isFile() || st.size === 0) return '';
      const len = Math.min(st.size, OWNER_TAIL_BYTES);
      const buf = Buffer.alloc(len);
      const { bytesRead } = await fd.read(buf, 0, len, st.size - len);
      let s = buf.subarray(0, bytesRead).toString('utf8');
      if (len < st.size) { const nl = s.indexOf('\n'); if (nl < 0) return ''; s = s.slice(nl + 1); }
      return s;
    } finally { await fd.close(); }
  } catch { return ''; }
}

function commandTemplateBlock(text) {
  if (/<command-name>|<command-args>/.test(text)) return true;
  const firstLine = String(text).split('\n').find((l) => l.trim()) || '';
  return /^\s{0,3}#{1,3}\s+\/?(?:ukit:)?handoff-(?:create|fullstack|implement|review|status|clear)(?![\w-])/.test(firstLine);
}

// Text blocks of a user turn (owner words), or null when the entry is not a user
// turn of a known host shape. Tool-output blocks and command-template turns are
// dropped: they are never the owner's own words.
function ownerUserBlocks(entry) {
  if (!entry || typeof entry !== 'object') return null;
  // Session bind + sidechain exclusion: a grant is only valid from THIS session's
  // own top-level user turns. Subagent sidechains and foreign-session entries are
  // never owner words, even when they carry a matching payload shape.
  if (entry.isSidechain === true || String(entry.isSidechain) === 'true') return null;
  const sid = entry.sessionId ?? entry.session_id;
  if (sid !== undefined && sid !== null && String(sid) !== '') {
    const cur = payload?.session_id ?? payload?.sessionId;
    if (cur !== undefined && cur !== null && String(cur) !== '' && String(sid) !== String(cur)) return null;
  }
  let content = null;
  if (entry.type === 'user' && entry.message?.role === 'user') content = entry.message.content;
  else if (entry.type === 'message' && entry.message?.role === 'user') content = entry.message.content;
  else if (entry.type === 'response_item' && entry.payload?.type === 'message' && entry.payload?.role === 'user') content = entry.payload.content;
  else return null;
  if (typeof content === 'string') return commandTemplateBlock(content) ? [] : [content];
  if (!Array.isArray(content)) return [];
  const blocks = [];
  for (const b of content) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'tool_result' || b.type === 'toolResult' || b.type === 'tool-result') continue;
    if ((b.type === 'text' || b.type === 'input_text') && typeof b.text === 'string' && !commandTemplateBlock(b.text)) blocks.push(b.text);
  }
  return blocks;
}

// -> { commit: {ok, creation}, push: {ok, creation} } — per-op, newest decisive
// owner text decides independently for each operation.
let ownerPubMemo = null;
async function ownerGitPublishAuthorized() {
  if (ownerPubMemo !== null) return ownerPubMemo;
  const res = {
    commit: { ok: false, creation: false },
    push: { ok: false, creation: false },
  };
  const transcriptPath = typeof payload?.transcript_path === 'string' ? payload.transcript_path : '';
  if (transcriptPath) {
    const lines = (await readOwnerTail(transcriptPath)).split('\n');
    const decided = { commit: false, push: false };
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      let entry;
      try { entry = JSON.parse(lines[i]); } catch { continue; }
      const blocks = ownerUserBlocks(entry);
      if (blocks === null) continue;
      for (let bi = blocks.length - 1; bi >= 0; bi -= 1) {
        const b = blocks[bi];
        if (whollyQuoted(b)) continue; // quoted text is never an order (nor a revocation)
        for (const op of ['commit', 'push']) {
          if (decided[op] || !OWNER_PUB_OP[op].test(b)) continue;
          if (OWNER_PUB_VETO_OP[op].test(b)) { decided[op] = true; continue; } // explicit revocation stays denied
          if (!opOrderedOnLine(b, op)) continue; // mention/status/report: not an affirmative order
          if (OWNER_PUB_NON_ORDER.test(b)) continue; // question/history wording: not an order, keep scanning
          if (!OWNER_DOCS_SCOPE.test(b)) continue; // the order must name the docs scope
          decided[op] = true;
          res[op] = { ok: true, creation: OWNER_PUB_CREATE.test(b) };
        }
      }
      if (decided.commit && decided.push) break;
    }
  }
  ownerPubMemo = res;
  return ownerPubMemo;
}

// Strict tokenizer for the exception command: plain argv words only, single- and
// double-quoted literals allowed; any redirect/meta/expansion/glob character
// (`; | & < > ( ) $ \` * ? [ ] { } # ~ !`) is outside the grammar and returns null.
function tokenizeStrict(text) {
  const tokens = [];
  let cur = '';
  let has = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "'") {
      const end = text.indexOf("'", i + 1);
      if (end === -1) return null;
      cur += text.slice(i + 1, end);
      has = true;
      i = end;
    } else if (ch === '"') {
      let j = i + 1;
      for (;;) {
        if (j >= text.length) return null;
        if (text[j] === '\\' && (text[j + 1] === '"' || text[j + 1] === '\\')) { cur += text[j + 1]; j += 2; continue; }
        if (text[j] === '"') break;
        if (text[j] === '$' || text[j] === '`') return null;
        cur += text[j];
        j += 1;
      }
      has = true;
      i = j;
    } else if (ch === '\\') {
      if (i + 1 >= text.length) return null;
      cur += text[i + 1];
      has = true;
      i += 1;
    } else if (/\s/.test(ch)) {
      if (has) { tokens.push(cur); cur = ''; has = false; }
    } else if (';|&<>()$`*?[]{}#~!'.includes(ch)) {
      return null;
    } else {
      cur += ch;
      has = true;
    }
  }
  if (has) tokens.push(cur);
  return tokens;
}

// -> { op: 'commit' } | { op: 'push', positionals } | null for anything else.
// Strict: NO git global options at all (`-C`, `-c`, `--git-dir`, `--work-tree`,
// `--exec`-class redirects cannot be verified, so they are denied, not sanitized),
// a fixed option allowlist per subcommand, and plain-ref positionals only.
function parseGitPublication(seg) {
  if (!seg || seg.sep || seg.heredoc) return null;
  const tokens = tokenizeStrict(seg.text);
  if (!tokens || tokens.length < 2 || tokens[0].replace(/^.*\//, '') !== 'git') return null;
  const sub = tokens[1];
  const rest = tokens.slice(2);
  if (sub === 'commit') {
    for (let i = 0; i < rest.length; i += 1) {
      const t = rest[i];
      if (t === '-m' || t === '--message') { i += 1; if (i >= rest.length) return null; continue; }
      if (t.startsWith('--message=')) continue;
      if (/^-m[^-]/.test(t) && t.length > 2) continue;
      if (t === '--allow-empty' || t === '-q' || t === '--quiet') continue;
      return null;
    }
    return { op: 'commit' };
  }
  if (sub !== 'push') return null;
  const benign = new Set(['-q', '--quiet', '-v', '--verbose', '--dry-run', '-u', '--set-upstream', '--progress']);
  const positionals = [];
  for (let i = 0; i < rest.length; i += 1) {
    const t = rest[i];
    if (benign.has(t)) continue;
    if (t.startsWith('-')) return null; // force/mirror/all/tags/delete/… stay denied
    // Plain ref names only: a `src:dst` refspec redirects the destination and is
    // never verified here; `:ref` deletes.
    if (!/^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(t)) return null;
    positionals.push(t);
    if (positionals.length > 2) return null;
  }
  return { op: 'push', positionals };
}

// A commit or push acts on the checkout the command runs in (a worktree, for example), not always the project root.
// omp names that folder in the tool input, relative to the session folder or absolute.
const sessionDir = typeof payload?.cwd === 'string' && path.isAbsolute(payload.cwd) ? payload.cwd : projectRoot;
const runIn = typeof payload?.tool_input?.cwd === 'string' ? payload.tool_input.cwd.trim() : '';
const gitDir = path.resolve(sessionDir, runIn.replace(/^~(?=$|[\\/])/, () => require('os').homedir()));
function gitRead(...args) {
  try {
    const { execFileSync } = require('child_process');
    return execFileSync('git', ['-C', gitDir, ...args], {
      encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 4 * 1024 * 1024,
    });
  } catch { return null; }
}

// docs-only means the 'allow-doc' class exactly: a staged/outgoing test file is
// still outside the publication scope (create sessions write docs; tests ship
// with the implementation cycle).
function firstOutOfScopePath(names) {
  for (const n of names) {
    if (String(n).length && classifyScopePath(String(n).replace(/\\/g, '/')) !== 'allow-doc') return n;
  }
  return null;
}

// Regular-file docs only: a symlink (120000) or submodule/gitlink (160000) under
// docs/ is a non-blueprint payload even though its path looks like docs.
const REGULAR_FILE_MODES = new Set(['100644', '100755']);
function nonRegularDocsPayload(entries) {
  for (const e of entries) {
    if (!REGULAR_FILE_MODES.has(e.mode)) return e.path;
  }
  return null;
}

// `git diff --cached --raw -z --no-renames` => ":<srcmode> <dstmode> <sha> <sha> <status>\0<path>\0"
// --no-renames is mandatory: rename detection would show only the NEW path and
// hide a source→docs move whose old path is source.
function parseRawZ(out) {
  const parts = String(out).split('\0');
  const entries = [];
  for (let i = 0; i < parts.length; i += 1) {
    const meta = parts[i];
    if (!meta) continue;
    const m = /^:\d+ (\d{6}) [0-9a-f]+ [0-9a-f]+ ([A-Z])/.exec(meta);
    if (!m) return null;
    const p = parts[i + 1];
    i += 1;
    if (p === undefined || p === '') return null;
    entries.push({ mode: m[1], status: m[2], path: p });
  }
  return entries;
}

function stagedDocsDenial() {
  const out = gitRead('diff', '--cached', '--raw', '-z', '--no-renames');
  if (out === null) return 'the staged file set could not be read (git diff --cached failed)';
  const entries = parseRawZ(out);
  if (entries === null) return 'the staged file set could not be parsed';
  if (entries.length === 0) return 'nothing is staged — stage the docs files first';
  const bad = firstOutOfScopePath(entries.map((e) => e.path));
  if (bad) return `staged path '${bad}' is not a docs path (owner publication is docs-only)`;
  const nonReg = nonRegularDocsPayload(entries.filter((e) => e.status !== 'D'));
  if (nonReg) return `staged path '${nonReg}' is a symlink or submodule, not a regular docs file`;
  return '';
}

// Push config that can widen or REDIRECT the pushed set/destination. The local
// upstream alone is NOT proof of the destination: remote.<r>.push refspecs,
// remote.<r>.mirror, push.followTags, branch.<b>.pushRemote and
// remote.pushDefault can all change what a plain `git push` actually sends.
function pushConfigDenial(remote, branch) {
  const truthy = (v) => v !== null && !['false', '0', 'no', 'off'].includes(String(v).trim().toLowerCase());
  const wide = [];
  if (truthy(gitRead('config', '--get-all', 'push.followTags'))) wide.push('push.followTags widens the pushed set with tags');
  if (truthy(gitRead('config', '--get-all', `remote.${remote}.mirror`))) wide.push(`remote.${remote}.mirror redirects/widens the push`);
  if ((gitRead('config', '--get-all', 'remote.pushDefault') || '').trim()) wide.push('remote.pushDefault redirects the push destination');
  if (branch && (gitRead('config', '--get-all', `branch.${branch}.pushRemote`) || '').trim()) wide.push(`branch.${branch}.pushRemote redirects the push destination`);
  if ((gitRead('config', '--get-all', `remote.${remote}.push`) || '').trim()) wide.push(`remote.${remote}.push refspec config redirects the pushed set`);
  const pdRaw = (gitRead('config', '--get-all', 'push.default') || '').trim();
  if (pdRaw) {
    const vals = pdRaw.split('\n').map((s) => s.trim()).filter(Boolean);
    if (vals.some((v) => !['simple', 'current', 'upstream', 'tracking', 'nothing'].includes(v))) {
      wide.push(`push.default=${vals.join(',')} widens the pushed set beyond the verified ref`);
    }
  }
  return wide.length ? `push config cannot be verified here: ${wide.join('; ')}` : '';
}

// Push verifies the OUTGOING COMMITS, not the net tree diff: a commit that added
// source and a later commit that reverted it hide each other in `diff A..B` but
// both go to the remote. Every outgoing commit's changed files must be docs-scope,
// every git read is failclosed, and the destination is pinned to the verified
// upstream (or, for a brand-new remote branch, to an explicit owner "create"
// order with a docs-only root off the remote default head).
function pushOutgoingDocsDenial(positionals, grant) {
  const pos = Array.isArray(positionals) ? positionals : [];
  const head = (gitRead('rev-parse', '--abbrev-ref', 'HEAD') || '').trim();
  if (!head) return 'the current branch could not be read';
  const noUpstreamMsg = 'the outgoing set cannot be verified — a first push of a new branch needs an explicit "git push -u <remote> <branch>" plus an owner order that says create/new; otherwise push once from an implementation session or configure upstream first';
  let remote; let tracking; let creating = false;
  if (pos.length === 0) {
    tracking = (gitRead('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}') || '').trim();
    if (!tracking) return noUpstreamMsg;
    remote = tracking.split('/')[0];
  } else if (pos.length === 1) {
    remote = pos[0];
    tracking = `${remote}/${head}`;
  } else {
    remote = pos[0];
    const br = pos[1].replace(/^refs\/heads\//, '');
    if (br !== head) return `the pushed branch '${br}' is not the current branch ('${head}') — destination refspecs are not verified here`;
    tracking = `${remote}/${br}`;
  }
  const trackingExists = gitRead('rev-parse', '--verify', '--quiet', `${tracking}^{commit}`) !== null;
  if (!trackingExists && !creating) {
    if (pos.length === 0) return noUpstreamMsg;
    const cfgDeny = pushConfigDenial(remote, head);
    if (cfgDeny) return cfgDeny;
    if (!grant || !grant.creation) return `creating remote branch '${tracking.split('/')[1]}' needs an owner order that explicitly says create/new (e.g. "create branch and push the docs") — a plain push order cannot bound the outgoing set here`;
    creating = true;
  }
  if (creating) {
    // Bounded creation against the LIVE remote baseline, never a cached ref.
    // ls-remote failure (null) denies; an empty listing is a real empty remote
    // only when the command itself succeeded (exit 0 with no output).
    // NOT --heads: that filter drops the HEAD/symref line the default-head pin needs.
    const live = gitRead('ls-remote', '--symref', remote);
    if (live === null) return `the live remote listing for '${remote}' could not be read — the creation baseline cannot be proven, so the push is denied`;
    const heads = live.split('\n').filter((l) => /^[0-9a-f]{40}\trefs\/heads\//.test(l));
    const headSymref = live.split('\n').find((l) => /^ref: refs\/heads\/\S+\tHEAD$/.test(l));
    if (heads.some((l) => l.endsWith(`\trefs/heads/${head}`))) {
      return `remote branch '${head}' already exists — a create order cannot re-create or bypass pinning for an existing branch`;
    }
    let base = null;
    if (heads.length > 0) {
      if (!headSymref) return `the live remote default head of '${remote}' is unknown — the creation outgoing set cannot be bounded [live=${JSON.stringify(live.slice(0, 200))}]`;
      const defBranch = headSymref.replace(/^ref: refs\/heads\//, '').replace(/\tHEAD$/, '');
      const defLine = heads.find((l) => l.endsWith(`\trefs/heads/${defBranch}`));
      if (!defLine) return `the live remote default head '${defBranch}' has no commit — the creation outgoing set cannot be bounded`;
      base = defLine.split('\t')[0];
      if (gitRead('cat-file', '-e', `${base}^{commit}`) === null) {
        return `the live remote default head ${base.slice(0, 10)} is not present locally — the creation outgoing set cannot be bounded`;
      }
    }
    return verifyOutgoing(base, head, `creating ${tracking}`);
  }
  const cfgDeny = pushConfigDenial(remote, head);
  if (cfgDeny) return cfgDeny;
  const upstream = (gitRead('rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}') || '').trim();
  if (upstream !== tracking) return `the push target '${tracking}' does not match this branch's upstream${upstream ? ` '${upstream}'` : ' (none set)'} — the actual destination cannot be pinned, so it is denied`;
  if ((gitRead('rev-list', '--count', `HEAD..${tracking}`) || '1').trim() !== '0') {
    return `the local branch has diverged from ${tracking} — the push would be non-fast-forward`;
  }
  // Pin the ACTUAL destination: a stale remote-tracking ref (e.g. the remote was
  // rewound after the local ref was recorded) can make a source-carrying push
  // look like a no-op or docs-only. The local ref must equal the remote's real
  // head right now; an unreadable answer denies.
  const localTip = (gitRead('rev-parse', '--verify', '--quiet', `${tracking}^{commit}`) || '').trim();
  const remoteTip = (gitRead('ls-remote', remote, `refs/heads/${head}`) || '').split('\t')[0].trim();
  if (!localTip || !remoteTip || localTip !== remoteTip) {
    return `the remote-tracking ref '${tracking}' does not match the remote's actual head (refs/heads/${head}) — a stale ref cannot bound the destination, so the push is denied`;
  }
  return verifyOutgoing(tracking, head, '');
}

// Lists rev..head and checks every commit is docs-scope. Every git read is
// failclosed: a failed rev-list or diff-tree DENIES (never silently allows).
function verifyOutgoing(base, localRef, what) {
  const revsOut = base === null ? gitRead('rev-list', localRef) : gitRead('rev-list', `${base}..${localRef}`);
  if (revsOut === null) return `the outgoing commits could not be listed (git rev-list failed${what ? ` for ${what}` : ''}) — denied`;
  const revs = revsOut.split('\n').map((s) => s.trim()).filter(Boolean);
  if (revs.length === 0) return ''; // nothing outgoing: the push is a no-op
  if (revs.length > 400) return `${revs.length} outgoing commits exceed the verification bound`;
  for (const sha of revs) {
    const raw = gitRead('diff-tree', '--root', '-r', '-m', '--no-renames', '--no-commit-id', '-z', sha);
    if (raw === null) return `outgoing commit ${sha.slice(0, 10)} could not be inspected (git diff-tree failed) — denied`;
    const entries = parseRawZ(raw);
    if (entries === null || entries.length === 0) return `outgoing commit ${sha.slice(0, 10)} could not be parsed — denied`;
    const bad = firstOutOfScopePath(entries.map((e) => e.path));
    if (bad) return `outgoing commit ${sha.slice(0, 10)} touches '${bad}', which is not a docs path (publication is docs-only)`;
    const nonReg = nonRegularDocsPayload(entries.filter((e) => e.status !== 'D'));
    if (nonReg) return `outgoing commit ${sha.slice(0, 10)} adds '${nonReg}' as a symlink or submodule, not a regular docs file`;
  }
  return '';
}

async function ownerGitPublishDenial(pub) {
  const grants = await ownerGitPublishAuthorized();
  const grant = grants[pub.op];
  if (!grant || !grant.ok) {
    return `the owner has not explicitly ordered a docs-only ${pub.op} in this session — an affirmative owner message naming "${pub.op}" and the docs scope is required; questions, history, quoted text, assistant text, tool output and this command's own "NO git commit" text never authorize`;
  }
  return pub.op === 'commit' ? stagedDocsDenial() : pushOutgoingDocsDenial(pub.positionals, grant);
}

// createScopeVerdict({toolName, filePath, filePaths, command, projectDir, intent})
//   -> {block:boolean, cls:string, reason?:string}
async function createScopeVerdict({ toolName: tool, filePath, filePaths, command, projectDir, intent, patchUnparseable }) {
  if (intent !== 'create') return { block: false, cls: 'not-create' };
  const alt = 'Write docs/tests only, or run /ukit:handoff-fullstack (or start a new session) to change source.';
  if (tool === 'Bash') {
    const cmdText = String(command || '');
    if (!shellWriteHit(cmdText)) return { block: false, cls: 'shell-read' };
    // The owner-authorized publication exception is reachable only for a command
    // that parses as ONE strictly-validated git commit/push; every other shell
    // write keeps the conservative block.
    let pub = null;
    if (/(?:^|[;&|\n\s])git\s+(?:commit|push)\b/.test(cmdText)) {
      const segs = splitShellSegments(cmdText);
      if (segs.length === 1) pub = parseGitPublication(segs[0]);
    }
    if (pub) {
      const why = await ownerGitPublishDenial(pub);
      if (!why) {
        await auditCreateDecision({ phase: intent, source: 'owner-turn', decision: 'allow', cls: 'owner-git-publish', op: pub.op });
        return { block: false, cls: 'owner-git-publish' };
      }
      return {
        block: true,
        cls: 'shell-write',
        reason: `handoff-create is planning-only: this git ${pub.op} was not allowed — ${why}. The exception needs an explicit owner message in this session plus a pure "git commit"/"git push" of docs-only files. Use Write/Edit for allowed docs/tests paths, or run /ukit:handoff-fullstack (or start a new session) to change source.`,
      };
    }
    return {
      block: true,
      cls: 'shell-write',
      reason: `handoff-create is planning-only: shell-write command is not allowed here (conservative write-pattern check). Use Write/Edit for allowed docs/tests paths, or run /ukit:handoff-fullstack (or start a new session) to change source.`,
    };
  }
  if (patchUnparseable) {
    return {
      block: true,
      cls: 'unparseable-patch',
      reason: `handoff-create is planning-only: the patch body names no parseable target path, so its write scope cannot be checked. ${alt}`,
    };
  }
  for (const target of [filePath, ...(filePaths || [])]) {
    if (!target) continue;
    const v = await classifyTarget(target, projectDir);
    if (v.block) {
      return {
        block: true,
        cls: v.cls,
        reason: `handoff-create is planning-only: ${v.cls} path '${v.rel}' is not editable here. ${alt}`,
      };
    }
  }
  return { block: false, cls: 'allow' };
}

// Subagent types a planning-only session may delegate to: read-only / planning lanes. Anything
// that carries Edit/Write/Bash for product work (feature-implementer, bug-debugger,
// general-purpose, claude, or an unknown/missing type) is an implementation hand-off.
const CREATE_AGENT_ALLOW = new Set([
  'handoff-planner', 'code-reviewer', 'ukit-small-task-maintainer', 'ukit-vision-analyst',
  'explore', 'plan', 'claude-code-guide', 'statusline-setup',
  // omp read-only lanes (real omp `task` tool: input.tasks[].agent)
  'scout', 'reviewer', 'security-reviewer',
]);
// Every delegated agent type in the payload: Claude Agent/Task (`subagent_type`) and the omp
// `task` tool (`tasks[].agent`). A missing type is the host's DEFAULT agent, which can write —
// it is reported as '' and therefore denied.
function delegatedAgentTypes(inp) {
  const types = [];
  if (Array.isArray(inp?.tasks) && inp.tasks.length) {
    for (const t of inp.tasks) types.push(String(t?.agent || t?.subagent_type || '').toLowerCase());
  } else {
    types.push(String(inp?.subagent_type || inp?.agent || inp?.agent_type || '').toLowerCase());
  }
  return types;
}
const PHASE_MARKER_TTL_MS = 12 * 60 * 60 * 1000;
const phaseMarkerPath = (sidOverride) => {
  const sid = String(sidOverride ?? payload?.session_id ?? '');
  return /^[A-Za-z0-9_-]+$/.test(sid) ? path.join(projectRoot, '.ukit/storage/cache/handoff-phase', `${sid}.json`) : '';
};
async function writePhaseMarker(phase) {
  const file = phaseMarkerPath();
  if (!file) return;
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(file, JSON.stringify({ phase, ts: Date.now() }) + '\n', 'utf8');
  } catch {}
}
async function readPhaseMarker(sidOverride) {
  const file = phaseMarkerPath(sidOverride);
  if (!file) return null;
  try {
    const m = JSON.parse(await fsp.readFile(file, 'utf8'));
    return m && typeof m.phase === 'string' && Date.now() - Number(m.ts) < PHASE_MARKER_TTL_MS ? m.phase : null;
  } catch { return null; }
}
// Bounded deny-audit row (provider, tool, phase, reason class) — deterministic, no LLM.
async function auditCreateDecision(row) {
  try {
    const dir = path.join(projectRoot, '.ukit/storage/cache');
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, 'handoff-phase-audit.jsonl');
    let prior = '';
    try { prior = await fsp.readFile(file, 'utf8'); } catch {}
    const lines = prior.split('\n').filter(Boolean).slice(-199);
    lines.push(JSON.stringify({ ts: new Date().toISOString(), provider: process.env.UKIT_HARNESS || 'claude-code', tool: toolName, ...row }));
    await fsp.writeFile(file, lines.join('\n') + '\n', 'utf8');
  } catch {}
}

// Returns a degrade message to emit on a clean (exit 0) finish, or ''.
// Phase source 1: the transcript (newest structured command wins). Memoized; a conclusive
// scan refreshes the session marker so later subagent/oversized-transcript calls inherit it.
let scanMemo = null;
async function scanTranscript() {
  if (scanMemo) return scanMemo;
  let scan = { intent: null, known: false };
  const transcriptPath = typeof payload?.transcript_path === 'string' ? payload.transcript_path : '';
  let readable = false;
  if (transcriptPath) {
    try { await fsp.access(transcriptPath, fs.constants.R_OK); readable = true; } catch {}
  }
  if (readable) {
    try {
      const mod = await import(require('url').pathToFileURL(path.resolve(process.env.HOOK_DIR || '.', '../ukit/runtime/handoff-intent.mjs')).href);
      scan = await (mod.transcriptHandoffIntentInherited || mod.transcriptHandoffIntent)(transcriptPath, { cacheDir: path.join(projectRoot, '.ukit/storage/cache/handoff-intent') });
    } catch {
      scan = { intent: null, known: false };
    }
  }
  if (scan.known && scan.intent) await writePhaseMarker(scan.intent);
  scanMemo = { scan, readable };
  return scanMemo;
}
async function createScopeGate() {
  const SCOPE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash', 'Agent', 'Task'];
  if (process.env.CREATE_SCOPE_RUN !== '1' || !SCOPE_TOOLS.includes(toolName)) return '';
  try {
    const cfg = JSON.parse((await fsp.readFile(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8')).replace(/^\uFEFF/, ''));
    if (cfg?.handoff?.createScopeGuard === false) return '';
  } catch {}

  await scanTranscript(); // refresh the phase marker even for in-scope calls
  const isBash = toolName === 'Bash';
  const isAgent = toolName === 'Agent' || toolName === 'Task';
  const command = isBash ? String(input.command || '') : '';
  const filePath = String(input.file_path || input.notebook_path || input.path || '');
  const patch = (isBash || isAgent) ? { paths: [], unparseable: false } : patchTargets(input);
  const filePaths = [...(Array.isArray(input.paths) ? input.paths.filter((p) => typeof p === 'string') : []), ...patch.paths];
  if (isAgent) {
    // fall through: every delegation is checked against the allow-list below
  } else if (isBash ? !shellWriteHit(command) : !(filePath || filePaths.length || patch.unparseable)) return '';

  // Only deny/unknown classes (or a write-ish command, or a delegation) pay for the transcript scan.
  if (!isBash && !isAgent) {
    let denied = patch.unparseable;
    for (const target of [filePath, ...filePaths]) {
      if (target && (await classifyTarget(target, projectRoot)).block) { denied = true; break; }
    }
    if (!denied) return '';
  }

  const { scan, readable } = await scanTranscript();
  let intent = null;
  let source = 'transcript';
  if (scan.known && scan.intent) {
    intent = scan.intent;
  } else {
    // Phase source 2: the session marker — for payloads whose transcript cannot answer
    // (subagent sidechain without the command tag, oversized/timed-out/missing transcript).
    const subagentPayload = Boolean(payload?.agent_id || payload?.agent_type);
    if (!scan.known || subagentPayload || !readable) {
      const marked = await readPhaseMarker();
      if (marked) { intent = marked; source = 'marker'; }
    }
    // Declared-but-unreadable lineage (omp child whose parent transcript is gone): verified
    // identity only — the PARENT's own session marker (keyed by the id in its transcript file
    // name). No marker => unknown lineage, which stays advisory exactly as before; a marker
    // for the parent is never borrowed from an unrelated session.
    if (!intent && scan.unresolvedParent) {
      const stem = path.basename(String(scan.unresolvedParent)).replace(/\.jsonl?$/i, '');
      for (const cand of new Set([stem, ...stem.split('_')])) {
        const marked = cand ? await readPhaseMarker(cand) : null;
        if (marked) { intent = marked; source = 'parent-marker'; break; }
      }
    }
  }
  if (intent !== 'create') {
    if (!scan.known && !intent) {
      return 'UKit handoff create-scope guard: the session-intent scan was inconclusive (transcript larger than the 32 MiB scan window, scan timed out, or intent module unavailable) and no session phase marker exists; this call proceeded without the create write-scope check.';
    }
    return '';
  }

  if (isAgent) {
    // Planning dispatches run in THIS checkout: any isolation request (worktree/remote,
    // native `isolation` string or `isolated: true`) is refused. Explicit none/false is fine.
    const isoTasks = Array.isArray(input?.tasks) && input.tasks.length ? input.tasks : [input];
    const isolated = isoTasks.some((t) => {
      if (!t || typeof t !== 'object') return false;
      const iso = t.isolation;
      const isoOn = Boolean(iso) && !['none', 'false', 'off'].includes(String(iso).trim().toLowerCase());
      return isoOn || t.isolated === true || String(t.isolated ?? '').toLowerCase() === 'true';
    });
    if (isolated) {
      await auditCreateDecision({ phase: intent, source, decision: 'deny', cls: 'agent-isolation' });
      block('handoff-create is planning-only: planning dispatches run in this checkout and must omit the isolation field (no worktree/remote). Re-dispatch the same agent without `isolation`; do not change the agent.');
    }
    const type = delegatedAgentTypes(input).find((t) => !CREATE_AGENT_ALLOW.has(t));
    if (type !== undefined) {
      await auditCreateDecision({ phase: intent, source, decision: 'deny', cls: 'agent-delegation', agent: type || 'unspecified' });
      block(`handoff-create is planning-only: delegating to '${type || 'general-purpose'}' (an implementation-capable agent) is not allowed here. Allowed: ${[...CREATE_AGENT_ALLOW].join(', ')}. To implement, run /ukit:handoff-implement or /ukit:handoff-fullstack.`);
    }
    return '';
  }
  const verdict = await createScopeVerdict({ toolName, filePath, filePaths, command, projectDir: projectRoot, intent, patchUnparseable: patch.unparseable });
  if (verdict.block) {
    await auditCreateDecision({ phase: intent, source, decision: 'deny', cls: verdict.cls });
    block(verdict.reason);
  }
  return '';
}

{
  const degradeMessage = await createScopeGate();
  if (degradeMessage) {
    // Emitted only on a clean exit 0 so it never doubles up with a later block() line.
    process.on('exit', (code) => {
      if (code !== 0) return;
      try { fs.writeSync(1, `${JSON.stringify({ systemMessage: degradeMessage })}\n`); } catch {}
    });
  }
}

// Per-task execution claim (goal loop): no two executor agents run the same INDEX task, and a
// finished task is never re-dispatched. record-execution.mjs releases on synchronous handback
// or host-authenticated async completion; lease expiry alone cannot authorize a successor.
// A failed acquire denies dispatch without modifying the unavailable claim evidence.
async function taskClaimGate() {
  if (process.env.TASK_CLAIM_RUN !== '1' || (toolName !== 'Agent' && toolName !== 'Task')) return;
  try {
    const cfg = JSON.parse((await fsp.readFile(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8')).replace(/^\uFEFF/, ''));
    if (cfg?.handoff?.taskClaims === false) return;
  } catch {}
  let mod;
  try {
    mod = await import(require('url').pathToFileURL(path.resolve(process.env.HOOK_DIR || '.', '../ukit/runtime/resumable-run.mjs')).href);
  } catch { return; }
  const indexText = await readTextSafe(path.join(projectRoot, 'docs/AI_HANDOFF/INDEX.md'));
  if (!indexText) return; // no handoff cycle here
  // Cycle identity for the claim (stale-claim across cycles): task ids restart per cycle, so
  // the claim is stamped with the run's `Cycle:` from RUN.md — a PREVIOUS cycle's ghost claim
  // on a reused id is then reconciled (takeover) instead of denying this cycle's dispatch,
  // while a live same-cycle worker stays protected. No/blank Cycle → legacy cycle-blind deny.
  const runCycle = mod.normalizeClaimCycle
    ? mod.normalizeClaimCycle(((await readTextSafe(path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md')) || '').match(/^Cycle:[^\S\r\n]*(.*)$/m) || [])[1] || '')
    : null;
  const rowFor = (id) => indexText.split('\n').find((line) => new RegExp(`^\\|\\s*${id}\\s*\\|`, 'i').test(line));
  const targets = mod.delegatedClaimTargets(input, { isKnownTask: (id) => Boolean(rowFor(id)) });
  const owner = mod.delegatedClaimOwner(payload);
  if (!targets.length || !owner) return;
  for (const { taskId } of targets) {
    const row = rowFor(taskId);
    if (!row) continue; // not a task of this cycle
    // Same reading as resumable-run's rowCells (8 columns plus the two outer edges).
    const escaped = row.split(/(?<!\\)\|/);
    const status = ((escaped.length !== 10 && row.trim().split('|').length === 10 ? row.split('|') : escaped)[5] || '').trim().toLowerCase();
    if (status === 'done' || status === 'cancelled' || status === 'cancelled_superseded' || status === 'archived') {
      block(`${taskId} is already ${status} in docs/AI_HANDOFF/INDEX.md — it will not be dispatched again. Pick the next open task or reopen it explicitly in INDEX.md first.`);
    }
    const claim = await mod.acquireTaskClaim(projectRoot, taskId, { owner, sessionId: payload?.session_id || null, ttlMs: mod.DELEGATED_CLAIM_TTL_MS, cycle: runCycle, requireTermination: true });
    if (!claim.ok && claim.reason === 'active-claim') {
      block(`${taskId} is already being executed by another agent (active claim). Wait for its verified terminal handback, or pick another task; lease expiry alone does not prove worker termination.`);
    }
    if (!claim.ok) {
      block(`${taskId} claim unavailable (${claim.reason || 'acquire-failed'}) — executor not dispatched. Preserve the claim store and reconcile its availability before retrying.`);
    }
    if (claim.completionRecovery === 'lease-only') {
      process.on('exit', (code) => {
        if (code !== 0) return;
        try { fs.writeSync(1, `${JSON.stringify({ systemMessage: `UKit: ${taskId} delegation registry full — terminal release authority unavailable; TTL alone cannot authorize a successor. Preserve evidence and reconcile worker termination.` })}\n`); } catch {}
      });
    }
  }
}
await taskClaimGate();

// Adaptive-decomposition task graph: a delegation tagged `[ukit-subtask <id>]` is dispatched only
// when its dependencies are done and it is neither running nor already done (resume never
// re-dispatches finished work). Untagged delegations and IO trouble pass through untouched.
async function subtaskGate() {
  if (process.env.SUBTASK_RUN !== '1' || toolName !== 'Agent' && toolName !== 'Task') return;
  try {
    const dispatch = await import(require('url').pathToFileURL(path.resolve(process.env.HOOK_DIR || '.', '../ukit/runtime/plan-dispatch.mjs')).href);
    const subtaskId = dispatch.subtaskIdFromInput(input);
    if (!subtaskId) return;
    const verdict = await dispatch.dispatchSubtask(projectRoot, subtaskId, input, { toolUseId: payload.tool_use_id, sessionId: payload.session_id });
    if (verdict.ok) {
      const b = verdict.budget;
      if (b && (b.status === 'over-soft-budget' || b.status === 'over-cost-boundary')) {
        process.on('exit', (code) => {
          if (code !== 0) return;
          try { fs.writeSync(1, `${JSON.stringify({ systemMessage: `UKit: subtask ${subtaskId} scoped context (over the ${b.role} soft budget of ${b.softBudget} tokens) — consider splitting it further. Advisory only; dispatch proceeds.` })}\n`); } catch {}
        });
      }
      return;
    }
    const why = verdict.reason === 'deps-pending' ? `dependencies not done yet: ${(verdict.missing || []).join(', ')}`
      : verdict.reason === 'already-done' ? 'it is already done (resume never re-dispatches completed subtasks)'
        : verdict.reason === 'already-running' ? 'it is already running'
          : verdict.reason;
    block(`Subtask ${subtaskId} not dispatched: ${why}. Dispatch the ready subtasks first (see the route "plan:" lines); integrate last.`);
  } catch { /* fail-open on IO trouble */ }
}
await subtaskGate();

// Main-agent task ownership. handoff-fullstack contracts implementation to claim-bearing
// executor subagents ("Do NOT implement the tasks yourself in the current session"). The
// delegation path is claim-gated above; this closes the direct path: while a run is in an
// implement phase (I1-I4), the MAIN Claude Code session (no agent_id/agent_type in the payload)
// may not Edit/Write product files unless it holds an active `main:<session>` claim from the
// SAME claim registry (`resumable-run.mjs claim <root> TASK-xxx --owner main:<session>`).
// Docs/runtime/tooling paths and files outside this checkout (per-task worktrees) are exempt.
// Provider limit: only Claude Code payloads prove main-vs-subagent identity, so omp/Codex
// keep the delegation-only claim gate (no false denies against their subagent edits).
async function mainAgentOwnershipGate() {
  if (!['Write', 'Edit', 'MultiEdit'].includes(toolName)) return;
  if (payload?.agent_id || payload?.agent_type) return;
  if (String(process.env.UKIT_HARNESS || 'claude-code') !== 'claude-code') return;
  try {
    const cfg = JSON.parse((await fsp.readFile(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8')).replace(/^\uFEFF/, ''));
    if (cfg?.handoff?.taskClaims === false || cfg?.handoff?.mainAgentExecution === 'allow') return;
  } catch {}
  const filePath = String(input.file_path || input.path || '');
  if (!filePath) return;
  const rel = path.relative(projectRoot, filePath).replace(/\\/g, '/');
  if (!rel || rel === '..' || rel.startsWith('../') || path.isAbsolute(rel)) return;
  if (/^(docs|\.ukit|\.claude|\.omp|\.codex|\.cache|node_modules)(\/|$)/.test(rel)) return;
  const run = await readTextSafe(path.join(projectRoot, 'docs/AI_HANDOFF/RUN.md'));
  const phase = (run.match(/^Phase:\s*(\S+)/im) || [])[1] || '';
  if (!/^I[1-4]\b/i.test(phase) || !/^Command:\s*handoff-fullstack/im.test(run)) return;
  const sid = String(payload?.session_id || '');
  try {
    const claims = JSON.parse(await fsp.readFile(path.join(projectRoot, '.ukit/storage/runs/claims.json'), 'utf8'))?.claims || {};
    const now = Date.now();
    for (const claim of Object.values(claims)) {
      if (sid && String(claim?.owner || '') === `main:${sid}` && now - Number(claim.heartbeat) <= Number(claim.ttlMs)) return;
    }
  } catch {}
  block(`${rel}: the main session may not implement handoff tasks itself while the run is in ${phase}. Dispatch a feature-implementer agent (claim-bearing), or — only when no subagent is available — take a claim first: node .claude/ukit/runtime/resumable-run.mjs claim . TASK-xxx --owner main:${sid || '<session>'}`);
}
function advise(message) {
  // UKit v4: model-tier mismatches are advisory. A tier/self-report difference never vetoes an edit
  // or a push (retired completion-derived veto); the note reaches the owner and the tool proceeds.
  process.stderr.write(`NOTE (handoff model-tier guard, advisory): ${message}\n`);
  const firstLine = String(message).split('\n').find((l) => l.trim()) || 'model-tier note';
  process.stdout.write(`${JSON.stringify({ systemMessage: `UKit handoff model-tier note (advisory): ${firstLine.trim()}` })}\n`);
  process.exit(0);
}
await mainAgentOwnershipGate();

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
        advise('PLANNER_MODEL missing/unknown in PLAN.md. Planning must run via Agent tool subagent_type: "handoff-planner" (opus/unic-smart) and self-report its model.');
      }
      if (tierOf(plannerModel) === 'vision') {
        advise(`PLANNER_MODEL "${plannerModel}" ${VISION_LANE_MESSAGE}`);
      }
      if (tierOf(plannerModel) !== 'smart') {
        advise(`PLANNER_MODEL "${plannerModel}" is not strong/opus tier. Planning must run via Agent tool subagent_type: "handoff-planner" (opus/unic-smart).`);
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
        advise(`Cannot create ${taskId}.md — PLAN.md has no valid smart-tier PLANNER_MODEL yet. Run planning via Agent tool subagent_type: "handoff-planner" (opus/unic-smart) first.`);
      }

      // Spec gate (handoff-fullstack v2): tasks are decomposed FROM a detailed spec, so a
      // fresh task file requires docs/AI_HANDOFF/SPEC.md to exist and to differ from the
      // shipped template. Disable per project: handoff.fullstack.specRequired=false.
      let specRequired = true;
      try {
        const cfg = JSON.parse((await fsp.readFile(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8')).replace(/^\uFEFF/, ''));
        if (cfg?.handoff?.fullstack?.specRequired === false) specRequired = false;
      } catch {}
      if (specRequired) {
        let specOk = false;
        try {
          const specPath = path.join(projectRoot, 'docs/AI_HANDOFF/SPEC.md');
          const specText = await fsp.readFile(specPath, 'utf8');
          // The installed docs/AI_HANDOFF/SPEC.md IS the shipped template (no template_project/
          // copy exists in a user project), so "untouched" is detected from the template's own
          // unfilled placeholders: the title and the §1 problem line. A real spec fills both.
          const untouchedTemplate = /^# SPEC — <feature \/ cycle goal>\s*$/m.test(specText)
            && /^<Vấn đề, hiện trạng code\/docs liên quan, tại sao cần làm ngay\.>\s*$/m.test(specText);
          specOk = specText.length > 500 && !untouchedTemplate;
        } catch {}
        if (!specOk) {
          advise(`Cannot create ${taskId}.md — docs/AI_HANDOFF/SPEC.md is missing or still the untouched template. handoff-create must write a detailed spec (15 sections) before tasks are created.`);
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
        if (!isFreshTaskFile && !phaseSectionUntouched(currentVisible, newVisible, 'Executor Report')) {
          advise(`${taskId}: EXECUTOR_MODEL missing/placeholder. Implementation must run via Agent tool subagent_type: "feature-implementer" (sonnet/unic-code) and self-report its model.`);
        }
        // Else: skeleton sections copied from a task template at creation time — the
        // real Executor Report is appended in Phase 3 and validated there.
      } else {
        if (tierOf(executorModel) === 'vision') {
          advise(`${taskId}: EXECUTOR_MODEL "${executorModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(executorModel) === 'lite') {
          advise(`${taskId}: EXECUTOR_MODEL "${executorModel}" is lite tier. Implementation must run on at least sonnet/unic-code, never haiku/unic-lite.`);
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
          advise(`${taskId}: EXECUTOR_MODEL "${executorModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(executorModel) === 'lite') {
          advise(`${taskId}: EXECUTOR_MODEL "${executorModel}" is lite tier. Implementation must run on at least sonnet/unic-code, never haiku/unic-lite.`);
        }
        const verdictModel = extractField(newVisible, 'REVIEWER_MODEL');
        if (!isPlaceholderValue(verdictModel) && verdictModel.toLowerCase() === executorModel.toLowerCase()) {
          advise(`${taskId}: EXECUTOR_MODEL ("${executorModel}") matches REVIEWER_MODEL ("${verdictModel}") — reviewer must differ from executor.`);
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
        if (!isFreshTaskFile && !phaseSectionUntouched(currentVisible, newVisible, 'Reviewer Verdict')) {
          advise(`${taskId}: REVIEWER_MODEL missing/placeholder. Review must run via Agent tool subagent_type: "code-reviewer" (opus/unic-smart) and self-report its model.`);
        }
        // Else: skeleton Reviewer Verdict on a freshly created task file — Phase 4
        // appends the real verdict and it is validated there.
      } else if (!reviewOverride) {
        if (tierOf(reviewerModel) === 'vision') {
          advise(`${taskId}: REVIEWER_MODEL "${reviewerModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(reviewerModel) !== 'smart') {
          advise(`${taskId}: REVIEWER_MODEL "${reviewerModel}" is not strong/opus tier. Review must run via Agent tool subagent_type: "code-reviewer" (opus/unic-smart).`);
        }
        if (executorModel && reviewerModel && executorModel.toLowerCase() === reviewerModel.toLowerCase()) {
          advise(`${taskId}: REVIEWER_MODEL ("${reviewerModel}") matches EXECUTOR_MODEL — reviewer must differ from executor. Re-run review through a different subagent/model.`);
        }
      }
    } else if (hasReviewerVerdict && currentReviewerReal) {
      // Mirror of the executor in-place rule: a real reviewer verdict must not be
      // rewritten onto a weaker tier or onto the executor's own model.
      const previousReviewerModel = extractField(currentVisible, 'REVIEWER_MODEL');
      const reviewerModel = extractField(newVisible, 'REVIEWER_MODEL');
      if (reviewerModel && previousReviewerModel && reviewerModel !== previousReviewerModel) {
        if (tierOf(reviewerModel) === 'vision') {
          advise(`${taskId}: REVIEWER_MODEL "${reviewerModel}" ${VISION_LANE_MESSAGE}`);
        }
        if (tierOf(reviewerModel) !== 'smart') {
          advise(`${taskId}: REVIEWER_MODEL "${reviewerModel}" is not strong/opus tier. Review must run via Agent tool subagent_type: "code-reviewer" (opus/unic-smart).`);
        }
        const executorModel = extractField(newVisible, 'EXECUTOR_MODEL');
        if (!isPlaceholderValue(executorModel) && executorModel.toLowerCase() === reviewerModel.toLowerCase()) {
          advise(`${taskId}: REVIEWER_MODEL ("${reviewerModel}") matches EXECUTOR_MODEL — reviewer must differ from executor. Re-run review through a different subagent/model.`);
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
    advise(`git push refused — handoff model-tier contract violated:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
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
