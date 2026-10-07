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
if printf '%s' "$INPUT" | grep -qE '"tool_name"[[:space:]]*:[[:space:]]*"(Edit|Write|MultiEdit|NotebookEdit|Bash)"'; then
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
            fi
            ;;
        esac
      fi
      ;;
  esac
fi
if [ "$CREATE_SCOPE_RUN" != 1 ] && ! printf '%s' "$INPUT" | grep -qE 'AI_HANDOFF|git[[:space:]]+push'; then
  exit 0
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" CREATE_SCOPE_RUN="$CREATE_SCOPE_RUN" HOOK_DIR="$SCRIPT_DIR" node <<'NODE'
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
// Command position (start, or after `;` `&` `|` `(` `{` or a newline, past wrappers):
// keeps `touch`/`patch` as an argument (`grep touch docs`, `cat docs/touch.md`) from matching.
// Wrappers (sudo/nice/timeout/doas/xargs/busybox/…) may carry their own short flags and
// option-arguments (`sudo -u root`, `timeout 5`, `nice -n 10`, `xargs -I{}`); `find … -exec`
// launches a fresh command; a shell (`bash -c`, `bash -lc`, `zsh -c`) or `eval` runs its
// quoted body as a command, so their option flags are skipped and the body stays at position.
const CMD_SHELLS = String.raw`bash|sh|zsh|dash|ksh|eval`;
const CMD_ANCHOR = String.raw`(?:^|[;&|\n({\x60!]|\$\()|\s-exec(?:dir)?\s+`;
// A wrapper's own option region is consumed ONLY up to its real executable: a non-argument flag
// (`sudo -n`), a known option-that-takes-an-argument plus its single value (`sudo -u root`,
// `nice -n 10`, `env -u X`), a glued flag (`xargs -I{}`), or a bare duration (`timeout 5`).
// A plain word (`grep`, `echo`) is NEVER skipped, so `sudo -n grep cp docs/a.md` / `xargs echo cp`
// keep `cp` as a read argument instead of mistaking it for the wrapped writer.
const WRAPPER_SPECS = [
  ['sudo', 'ugpChrtU'], ['doas', 'uC'], ['env', 'uCSP'], ['nice', 'n'], ['timeout', 'ks'],
  ['nohup', ''], ['xargs', 'ILsPdEnar'], ['exec', ''], ['command', ''], ['busybox', ''], ['time', ''],
  ['then', ''], ['do', ''], ['else', ''], ['elif', ''], ['if', ''], ['while', ''], ['until', ''],
  ['!', ''], ['\\[', ''],
];
const WRAPPER_ALT = WRAPPER_SPECS.map(([name, flags]) => {
  const parts = [];
  if (flags) parts.push(String.raw`-[${flags}]\s+\S+\s+`);
  parts.push(
    String.raw`--[\w-]+=\S+\s+`, String.raw`--[\w-]+\s+\S+\s+`, String.raw`--[\w-]+\s+`,
    String.raw`\d+\s+`, String.raw`-[^\s;&|=]+\s+`,
  );
  return String.raw`(?:${name})\s+(?:${parts.join('|')})*`;
}).join('|');
const SHELL_ALT = String.raw`(?:${CMD_SHELLS})\s+(?:-\w+\s+)*`;
const ASSIGN_ALT = String.raw`[A-Za-z_]\w*=\S*\s+`;
const CMD_POS = String.raw`(?:${CMD_ANCHOR})\s*(?:(?:${WRAPPER_ALT})|(?:${SHELL_ALT})|(?:${ASSIGN_ALT}))*(?:\S*/)?`;
const SHELL_WRITE_PATTERNS = [
  /\btee\b/, /\bperl\s+-[a-z]*i/, /\bapply_patch\b/,
  new RegExp(String.raw`\bgit\s+${GIT_GLOBALS}(apply|commit|push|merge|rebase|reset|checkout|restore|clean|stash|am|cherry-pick|mv|rm)\b`),
  /\b(npm|yarn|pnpm)\s+(install|add|publish|version)\b/,
  new RegExp(String.raw`${CMD_POS}(?:touch|patch)(?:\s|$|[<>;&|)])`),
  new RegExp(String.raw`${CMD_POS}curl\s(?:[^;&|\n]*\s)?(?:-[sSfLvkiI#]*[oO]\b|--(?:output|remote-name|output-dir)\b)`),
  new RegExp(String.raw`${CMD_POS}[gm]?awk\s(?:[^;&|\n]*\s)?-i\s*inplace\b`),
];
// Real filesystem writers (cp/mv/rm/…, `sed --in-place[=…]`, the `unlink` verb, `find -delete`)
// must sit at an actual command position — start, or after `; & | ( {` / newline / `$(` /
// `find -exec` — past wrappers and bare assignments. That keeps an argument that merely says
// `cp` (`grep cp docs`) out, while `/usr/bin/cp`, `sudo cp`, `cat a|cp`, `xargs cp`,
// `find . -exec mv {} x \;` stay writers. The name may carry a leading backslash escape
// (`\cp`, the shell idiom for "bypass a cp alias") and must be followed by whitespace or a
// separator, so a differently-named token never matches by prefix. `--in-place` is matched
// before the short `-i` form because `--` + `in` + `p` would otherwise read as `-i`.
const WRITER_NAMES = String.raw`cp|mv|rm|rmdir|install|rsync|ln|chmod|chown|dd|truncate|unlink`;
const SHELL_WRITE_WRITER_RE = new RegExp([
  String.raw`${CMD_POS}g?sed\b[^;&|\n]*(?:\s--in-place(?:=\S+)?|\s-[a-zA-Z]*i[a-zA-Z]*)`,
  String.raw`${CMD_POS}\\?(?:${WRITER_NAMES})(?:\s|$|[;&|<>)])`,
].join('|'));
// `find … -delete` deletes; an ordinary `find` is read-only. Bounded to one segment (no
// `;`/`|`/newline) so `find . -name x; echo -delete` cannot spoof the word into a match.
const FIND_DELETE_RE = /(?:^|[;&|(])\s*find\b[^;&|\n]*-delete\b/;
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
// Pattern-scanning projection of a command: quotes are removed but their content is kept, so
// the command-position scan can see through them. Single-quoted spans are literal — nothing
// in them executes — so a `;|&`/newline inside them is neutralized (never a split) and an
// unexpanded `$(…)`/backtick inside them is masked, while outside-style literal words remain
// classifiable (which is what lets a `'…'`-quoted body of `bash -c`/`eval` be scanned).
// Double-quoted spans DO execute `$(…)`/backticks and expand `$var`, so their content is
// kept verbatim, but their `;|&`/newline characters are literal too and are neutralized.
// The command is never executed.
function sanitizeCommand(command) {
  let out = '';
  let q = null; // null | "'" | '"'
  let qAssign = false; // the open quote is the value of a `NAME=` assignment
  // Whitespace emitted while a value quote is open collapses to `_` so the whole `NAME=a_b`
  // stays one `\S+` assignment token (quote removal would otherwise split `FOO="a b" mv f g`
  // into `FOO=a` + `b`, hiding the `mv` command that follows the quoted value).
  const gap = () => (qAssign ? '_' : ' ');
  const put = (ch) => (qAssign && /\s/.test(ch) ? '_' : ch);
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (q === "'") {
      if (ch === "'") { q = null; continue; }
      if (ch === ';' || ch === '|' || ch === '&' || ch === '\n') { out += gap(); continue; }
      if (ch === '$' && command[i + 1] === '(') {
        let depth = 0; let j = i + 1;
        for (; j < command.length; j += 1) {
          if (command[j] === '(') depth += 1;
          else if (command[j] === ')') { depth -= 1; if (depth === 0) break; }
        }
        out += gap(); i = Math.min(j, command.length - 1); continue;
      }
      if (ch === '`') { const j = command.indexOf('`', i + 1); out += gap(); i = (j === -1 ? command.length - 1 : j); continue; }
      out += put(ch); continue;
    }
    if (q === '"') {
      if (ch === '\\' && i + 1 < command.length) { out += ch + command[i + 1]; i += 1; continue; }
      if (ch === '"') { q = null; continue; }
      // Double-quoted `; | &` and newlines are literal — never shell separators.
      out += (ch === ';' || ch === '|' || ch === '&' || ch === '\n') ? gap() : put(ch); continue;
    }
    if (ch === "'" || ch === '"') {
      q = ch;
      qAssign = /(?:^|[\s;&|(){}])[A-Za-z_]\w*=$/.test(out);
      continue;
    }
    if (ch === '\\' && i + 1 < command.length) { out += ch + command[i + 1]; i += 1; continue; }
    out += ch;
  }
  return out;
}
// Executable sub-command bodies: `$(…)` and backticks substitute/run wherever they appear
// outside single quotes; a shell (`bash -c`, `sh -lc`, `zsh -c`) or `eval` runs its next quoted
// word as a command. Each body carries its own command boundaries (`;`, `&&`, a nested `$()`),
// so a writer inside a body must be scanned as a fresh command, not as literal text.
const SHELL_BODY_RE = /\b(?:bash|sh|zsh|dash|ksh|eval)\b(?:\s+-[A-Za-z]+)*\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)"|(\S+))/g;
function commandBodies(command) {
  const bodies = [];
  let i = 0;
  while (i < command.length) {
    const ch = command[i];
    if (ch === '\\' && i + 1 < command.length) { i += 2; continue; }
    if (ch === "'") { const j = command.indexOf("'", i + 1); i = (j === -1 ? command.length : j + 1); continue; }
    if (ch === '$' && command[i + 1] === '(') {
      let depth = 0; let j = i + 1;
      for (; j < command.length; j += 1) {
        if (command[j] === '(') depth += 1;
        else if (command[j] === ')') { depth -= 1; if (depth === 0) break; }
      }
      bodies.push(command.slice(i + 2, j)); i = j + 1; continue;
    }
    if (ch === '`') {
      const j = command.indexOf('`', i + 1);
      bodies.push(command.slice(i + 1, j === -1 ? command.length : j));
      i = (j === -1 ? command.length : j + 1); continue;
    }
    i += 1;
  }
  for (const m of command.matchAll(SHELL_BODY_RE)) {
    bodies.push(m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3]);
  }
  return bodies;
}
function splitShellSegments(command) {
  const segs = [];
  let cur = { text: '', sep: '', heredoc: '' };
  const pending = [];
  let q = null;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (q) {
      cur.text += ch;
      if (q === '"' && ch === '\\' && i + 1 < command.length) { cur.text += command[i + 1]; i += 1; } else if (ch === q) q = null;
      continue;
    }
    if (ch === "'" || ch === '"') { q = ch; cur.text += ch; continue; }
    if (ch === '\\' && i + 1 < command.length) { cur.text += ch + command[i + 1]; i += 1; continue; }
    if (ch === '<' && command[i + 1] === '<' && command[i + 2] !== '<') {
      const m = /^<<-?[ \t]*(['"]?)([A-Za-z_]\w*)\1/.exec(command.slice(i));
      if (m) { pending.push({ tag: m[2], seg: cur }); cur.text += m[0]; i += m[0].length - 1; continue; }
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
          if (line.trim() === tag) break;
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
// -> { command: string with read-only interpreter script bodies removed, writes: boolean }
function maskReadOnlyScripts(command) {
  let writes = false;
  let out = '';
  for (const seg of splitShellSegments(command)) {
    let text = seg.text;
    let heredoc = seg.heredoc;
    if (INTERPRETERS.test(firstWord(text))) {
      text = text.replace(/'[^']*'|"(?:[^"\\]|\\.)*"/g, (body) => {
        if (SCRIPT_WRITE_API.test(body)) writes = true;
        return "''";
      });
      if (SCRIPT_WRITE_API.test(heredoc)) writes = true;
      heredoc = '';
    }
    out += text + seg.sep + heredoc;
  }
  return { command: out, writes };
}
function shellWriteHit(rawCommand) {
  let command = rawCommand;
  try {
    const masked = maskReadOnlyScripts(rawCommand);
    if (masked.writes) return true;
    command = masked.command;
  } catch { /* fall back to the unmasked scan (fail closed) */ }
  // Redirect (optionally fd-numbered: `1>f`, `3>f`, `&>f`, `>&f`) to anything but /dev/null.
  // fd duplication (`2>&1`, `>&2`, `>&-`) is excluded by the `(?!&)` target shape.
  for (const m of command.matchAll(/(^|[^>])&?>{1,2}\s*(?:&(?![0-9-]))?((?!&)\S+)/g)) {
    // The destination token ends at the first unquoted shell control delimiter: `2>/dev/null;`
    // / `2>/dev/null|` / `2>/dev/null||true` glue the operator (and any following command) onto
    // the target text, which used to read as a non-/dev/null file and refuse a read-only command.
    const dest = m[2].split(/[;|&)]/)[0];
    if (!['/dev/null', '/dev/stdout', '/dev/stderr'].includes(dest)) return true;
  }
  if (FIND_DELETE_RE.test(command)) return true;
  const sanitized = sanitizeCommand(command);
  if (SHELL_WRITE_WRITER_RE.test(sanitized)) return true;
  // A writer may sit inside an executable sub-command body (`$(…)`, backticks, a shell/`eval`
  // `-c` body) whose outer `;`/`&&`/substitution the projection neutralized; re-scan each body
  // as its own command so those separators split normally and the writer is seen.
  for (const body of commandBodies(command)) {
    if (!body.trim()) continue;
    if (SHELL_WRITE_WRITER_RE.test(sanitizeCommand(body))) return true;
    if (SHELL_WRITE_PATTERNS.some((re) => re.test(sanitizeCommand(body)))) return true;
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
    for (const line of lines) {
      let m = line.match(/^\*\*\*\s+(?:(?:Add|Update|Delete)\s+File|Move\s+to):\s*(.+?)\s*$/);
      if (!m) m = line.match(/^diff --git\s+(?:"?a\/)?(\S+)\s+"?b\/(\S+?)"?\s*$/);
      if (m) { found.push(...m.slice(1).filter(Boolean)); continue; }
      m = line.match(/^(?:---|\+\+\+)\s+(?:[ab]\/)?([^\t]+?)\s*(?:\t.*)?$/);
      if (m && m[1] !== '/dev/null') found.push(m[1]);
    }
    const looksLikePatch = /^\s*\*\*\* Begin Patch/.test(body)
      || lines.some((l) => /^diff --git /.test(l))
      || (lines.some((l) => /^--- \S/.test(l)) && lines.some((l) => /^\+\+\+ \S/.test(l)));
    if (looksLikePatch && found.length === 0) unparseable = true;
    paths.push(...found);
  }
  return { paths, unparseable };
}

// createScopeVerdict({toolName, filePath, filePaths, command, projectDir, intent})
//   -> {block:boolean, cls:string, reason?:string}
async function createScopeVerdict({ toolName: tool, filePath, filePaths, command, projectDir, intent, patchUnparseable }) {
  if (intent !== 'create') return { block: false, cls: 'not-create' };
  const alt = 'Write docs/tests only, or run /ukit:handoff-fullstack (or start a new session) to change source.';
  if (tool === 'Bash') {
    if (!shellWriteHit(String(command || ''))) return { block: false, cls: 'shell-read' };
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

// Returns a degrade message to emit on a clean (exit 0) finish, or ''.
async function createScopeGate() {
  const SCOPE_TOOLS = ['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash'];
  if (process.env.CREATE_SCOPE_RUN !== '1' || !SCOPE_TOOLS.includes(toolName)) return '';
  try {
    const cfg = JSON.parse(await fsp.readFile(path.join(projectRoot, '.ukit/storage/config.json'), 'utf8'));
    if (cfg?.handoff?.createScopeGuard === false) return '';
  } catch {}

  const isBash = toolName === 'Bash';
  const command = isBash ? String(input.command || '') : '';
  const filePath = String(input.file_path || input.notebook_path || input.path || '');
  const patch = isBash ? { paths: [], unparseable: false } : patchTargets(input);
  const filePaths = [...(Array.isArray(input.paths) ? input.paths.filter((p) => typeof p === 'string') : []), ...patch.paths];
  if (isBash ? !shellWriteHit(command) : !(filePath || filePaths.length || patch.unparseable)) return '';

  // Only deny/unknown classes (or a write-ish command) pay for the transcript scan.
  if (!isBash) {
    let denied = patch.unparseable;
    for (const target of [filePath, ...filePaths]) {
      if (target && (await classifyTarget(target, projectRoot)).block) { denied = true; break; }
    }
    if (!denied) return '';
  }

  const transcriptPath = typeof payload?.transcript_path === 'string' ? payload.transcript_path : '';
  if (!transcriptPath) return '';
  try { await fsp.access(transcriptPath, fs.constants.R_OK); } catch { return ''; } // missing/unreadable: silent
  let scan;
  try {
    const mod = await import(require('url').pathToFileURL(path.resolve(process.env.HOOK_DIR || '.', '../ukit/runtime/handoff-intent.mjs')).href);
    scan = await mod.transcriptHandoffIntent(transcriptPath);
  } catch {
    scan = { intent: null, known: false };
  }
  if (!scan.known) {
    return 'UKit handoff create-scope guard: the session-intent scan was inconclusive (transcript larger than the 32 MiB scan window, scan timed out, or intent module unavailable); this write proceeded without the create write-scope check.';
  }
  const verdict = await createScopeVerdict({ toolName, filePath, filePaths, command, projectDir: projectRoot, intent: scan.intent, patchUnparseable: patch.unparseable });
  if (verdict.block) block(verdict.reason);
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
        if (!isFreshTaskFile && !phaseSectionUntouched(currentVisible, newVisible, 'Executor Report')) {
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
        if (!isFreshTaskFile && !phaseSectionUntouched(currentVisible, newVisible, 'Reviewer Verdict')) {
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
