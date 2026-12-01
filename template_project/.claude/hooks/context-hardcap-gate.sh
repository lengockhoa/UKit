#!/bin/bash
# PreToolUse hook: UKit-owned context tiers (compact.bestTokens/okTokens/mandatoryTokens/
# stopTokens = 100k/150k/200k/250k, independent of any model window; legacy hardCapTokens
# maps to stopTokens).
#   < 150k          silent here (the UserPromptSubmit guard owns the green/yellow lines)
#   150k - 200k     orange advisory: land the item, persist, delegate, start nothing new
#   200k - 250k     red advisory: over the mandatory line, persist now
#   >= 250k         STOP: BLOCKS new Edit/Write/Bash (exit 2) EXCEPT persist-to-disk writes
#                   (docs/STATUS.md, docs/AI_HANDOFF/**, .ukit/**). Compaction is always
#                   automatic: the host auto-compacts (window 180k, see contextBudget.js) and
#                   UKit restores the work, so the message never asks the user to /compact.
# Real compaction resets the tracked counter (PreCompact hook, or compact_boundary entries
# in the transcript), which releases the block. Config toggle: compact.hardCapBlock=false
# silences the gate entirely. Infrastructure failures stay fail-open.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
HOOK_DIR="$(cd "$(dirname "$0")" && pwd)"
# shellcheck source=/dev/null
if source "$HOOK_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$HOOK_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; Node gets a path, never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging: advisory gate fails open (never blocks).
    printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: could not read the tool-call payload; this call proceeded without the context check."}'
    exit 0
  fi
  # BUG-C21-01 / TASK-003: degraded input first salvages tool_name — a COMPLETE
  # recovered name takes the normal path below; an unrecoverable one fails open.
  if ukit_input_degraded; then
    if UKIT_SALVAGED_TOOL_NAME="$(ukit_salvage_tool_field "$UKIT_INPUT_FILE" "tool_name")"; then
      UKIT_SALVAGE_ACTIVE=1
    else
      printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: payload truncated and tool name unrecoverable; this call proceeded without the context check."}'
      exit 0
    fi
  fi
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
    printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: payload truncated/stalled; this call proceeded without the context check."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" HOOK_DIR="$HOOK_DIR" UKIT_SALVAGE_ACTIVE="${UKIT_SALVAGE_ACTIVE:-0}" UKIT_SALVAGED_TOOL_NAME="${UKIT_SALVAGED_TOOL_NAME:-}" node <<'NODE'
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
// SPEC §8: a timed-out gate silently passes work it never evaluated — announce the
// degrade (fail-open posture kept: still exit 0).
setTimeout(() => {
  try {
    process.stdout.write(JSON.stringify({
      systemMessage: `UKit context hard-cap gate: evaluation exceeded its ${HOOK_DEADLINE_MS}ms deadline; this tool call proceeded without the hard-cap check.`,
    }) + '\n');
  } catch {}
  process.exit(0);
}, HOOK_DEADLINE_MS).unref();
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { pathToFileURL } = require('url');

const projectRoot = process.env.PROJECT_ROOT;
const hookDir = process.env.HOOK_DIR;

// Gate only mutating/costly tools. Everything else (Read, Grep, Glob, TodoWrite, ...)
// stays free so the agent can still respond and tell the user to compact.
// Listed explicitly because the settings.json matcher is a regex ("Edit|Write") that also
// matches NotebookEdit/MultiEdit -- an exact !== comparison would let those slip through
// the gate while still firing the hook.
const GATED_TOOLS = new Set(['Edit', 'Write', 'Bash', 'NotebookEdit', 'MultiEdit']);

// Every fs access below is async on purpose: a synchronous read on a stalled mount
// parks the event loop and the unref'd self-deadline above can never fire (C21-04).
async function readJsonSafe(filePath, fallback = null) {
  try {
    return JSON.parse(await fsp.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function pathExists(filePath) {
  try {
    await fsp.access(filePath);
    return true;
  } catch {
    return false;
  }
}

(async () => {
  let rawInput = '';
  try { rawInput = await fsp.readFile(process.env.INPUT_FILE || '', 'utf8'); } catch {}
  const payload = (() => {
    try {
      const parsed = JSON.parse(rawInput);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();
  // TASK-003: on the degraded path the staged prefix cannot parse, so the shell
  // handed us the salvaged tool_name — reconstruct just enough payload for the
  // gate's normal verdict.
  if (process.env.UKIT_SALVAGE_ACTIVE === '1'
      && typeof process.env.UKIT_SALVAGED_TOOL_NAME === 'string'
      && process.env.UKIT_SALVAGED_TOOL_NAME) {
    payload.tool_name = process.env.UKIT_SALVAGED_TOOL_NAME;
  }
  const toolName = payload?.tool_name || '';
  if (!GATED_TOOLS.has(toolName)) {
    process.exit(0);
  }

  const config = await readJsonSafe(path.join(projectRoot, '.ukit', 'storage', 'config.json'), {}) || {};
  // Session-scoped pressure bookkeeping: the gate decides for THIS session's record, so a
  // sibling session starting (SessionStart reset) or compacting never trips or clears
  // this gate for the wrong session.
  const sessionConfig = {
    ...config,
    sessionId: typeof payload.session_id === 'string' && payload.session_id.trim()
      ? payload.session_id.trim()
      : undefined,
  };
  // This is a liveness backstop, not a security control. A present value with the wrong
  // JSON shape must never leave the gate unexpectedly enabled and brick every mutation once
  // the cap is reached. Only an explicitly configured boolean `true` enables the gate;
  // missing preserves the documented default-on behavior for existing installations.
  const rawHardCapBlock = config?.compact?.hardCapBlock;
  if (rawHardCapBlock === false || (rawHardCapBlock !== undefined && typeof rawHardCapBlock !== 'boolean')) {
    process.exit(0);
    return;
  }

  const thresholdModulePath = path.join(hookDir, '..', 'ukit', 'runtime', 'compact-threshold.mjs');
  if (!(await pathExists(thresholdModulePath))) {
    // SPEC §8: a missing runtime silently disables a fail-closed gate — announce.
    try {
      process.stdout.write(JSON.stringify({
        systemMessage: 'UKit context hard-cap gate: compact-threshold runtime missing — gate skipped this pass; run: ukit install',
      }) + '\n');
    } catch {}
    process.exit(0);
    return;
  }

  const mod = await import(pathToFileURL(thresholdModulePath).href);
  const pressurePath = path.join(projectRoot, '.ukit', 'storage', 'cache', 'compact-pressure.json');
  const rawState = await readJsonSafe(pressurePath, null);

  // A compaction the PreCompact hook missed (SDK/VSCode auto-compact) leaves the tracked
  // counter counting history that was already summarised away — the exact failure that
  // bricks a healthy session at this cap. The transcript's own compact_boundary entries
  // are the reliable record of real compactions, so sync before deciding, and persist the
  // reset so it re-arms exactly once per boundary instead of disabling the gate.
  let state = await mod.buildCompactPressureState(rawState, sessionConfig);
  try {
    const synced = await mod.syncCompactPressureStateWithTranscript(state, sessionConfig, payload.transcript_path);
    if (synced.reset || synced.probed) {
      // Persist a clean probe too: hook processes are ephemeral, so otherwise every
      // mutation would reopen and parse the same 4MB transcript tail.
      // TASK-004: withFileLock is fail-closed — a contended pressure lock skips the
      // write and resolves undefined (journaled). Keep the synced in-memory state;
      // the gate still decides on correct data, the persist just lands next run.
      state = (await mod.writeCompactPressureState(projectRoot, synced.state, sessionConfig)) ?? synced.state;
    }
  } catch {
    state = await mod.buildCompactPressureState(rawState, sessionConfig);
  }
  // projectRoot is passed explicitly so the cap is negotiated from THIS project's
  // published capacity record rather than from whatever cwd the host happened to use —
  // the gate is fail-closed, so it must read the same evidence the guard wrote.
  const thresholds = await mod.buildCompactThresholds({ ...config, projectRoot });

  // Per-session cooldown file so parallel sessions do not silence each other.
  const rawSessionId = typeof payload.session_id === 'string' && payload.session_id.trim()
    ? payload.session_id.trim()
    : 'default';
  const sessionKey = rawSessionId.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 96) || 'default';
  const advisoryPath = path.join(projectRoot, '.ukit', 'storage', 'cache', `hardcap-grace.${sessionKey}.json`);
  const COOLDOWN_MS = 10 * 60 * 1000;

  const capacityModule = await import(pathToFileURL(path.join(hookDir, '..', 'ukit', 'runtime', 'context-capacity.mjs')).href);
  const tiers = thresholds.tiers || capacityModule.resolveContextTiers(config);
  const tier = capacityModule.classifyContextTier(state.estimatedTotalTokens, tiers);

  if (tier === 'green' || tier === 'yellow') {
    // Back under the orange zone - the next episode advises again.
    try { await fsp.rm(advisoryPath, { force: true }); } catch { /* advisory only */ }
    process.exit(0);
    return;
  }

  const message = capacityModule.contextTierMessage(tier, state.estimatedTotalTokens, tiers);

  if (tier === 'stop') {
    // Persist-to-disk writes stay allowed so the session can land its state before the host
    // auto-compaction fires.
    const input = payload?.tool_input || {};
    const target = String(input.file_path || input.notebook_path || '');
    const rel = target ? path.relative(projectRoot, path.resolve(projectRoot, target)).split(path.sep).join('/') : '';
    const persistWrite = toolName !== 'Bash' && rel && rel !== '..' && !rel.startsWith('../')
      && /^(docs\/(STATUS|WORKLOG|TASKS)\.md|docs\/AI_HANDOFF\/|\.ukit\/)/.test(rel);
    if (persistWrite) {
      process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
      process.exit(0);
      return;
    }
    process.stderr.write(`${message}\nAllowed now: Write/Edit to docs/STATUS.md, docs/AI_HANDOFF/** or .ukit/**.\n`);
    process.exit(2);
    return;
  }

  const last = await readJsonSafe(advisoryPath, null);
  if (last && last.tier === tier && Number.isFinite(last.ts) && Date.now() - last.ts >= 0 && Date.now() - last.ts < COOLDOWN_MS) {
    process.exit(0);
    return;
  }
  try {
    await fsp.mkdir(path.dirname(advisoryPath), { recursive: true });
    await fsp.writeFile(advisoryPath, JSON.stringify({ ts: Date.now(), tier, tokens: state.estimatedTotalTokens }));
  } catch { /* losing the cooldown only repeats the advisory */ }
  process.stdout.write(`${JSON.stringify({ systemMessage: message })}\n`);
  process.exit(0);
})().catch((err) => {
  // A logic error here fails OPEN: this is a backstop on top of advisory nudges,
  // not a correctness gate — a broken gate must not brick every session.
  // BUG-C23-05: fail-open still needs a user-visible signal — stderr alone leaves a
  // persistent internal error looking exactly like a clean pass (SPEC §8(ii)).
  process.stderr.write(`context-hardcap-gate: internal error, failing open: ${err?.message ?? err}\n`);
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: `UKit context hard-cap gate: internal error (${String(err?.message ?? err).slice(0, 200)}) — the gate failed open and did NOT run the context advisory this call; run: ukit install to repair.`,
    })}\n`);
  } catch {}
  process.exit(0);
});
NODE

NODE_RC=$?
# Exit 2 is the deliberate STOP-tier block (message already on stderr); pass it through.
if [ "$NODE_RC" -eq 2 ]; then
  exit 2
fi
# Fail-open parity with the in-block catch and the deadline path: a node crash
# means the advisory was never evaluated — announce the degrade (SPEC §8) and release.
if [ "$NODE_RC" -ne 0 ]; then
  printf '%s\n' '{"systemMessage":"UKit context hard-cap gate: evaluation crashed before finishing; this tool call proceeded without the context check. Run `ukit install` if this repeats."}'
  exit 0
fi
exit 0
