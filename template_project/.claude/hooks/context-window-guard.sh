#!/bin/bash
# UserPromptSubmit hook: warn BEFORE the request is sent when the live context is close
# to the model's real window.
#
# Why this exists, and why context-hardcap-gate.sh could not do it:
#   "Your input exceeds the context window of this model" is an API-level rejection. It
#   happens when the request is SENT, before the model emits any tool call. A PreToolUse
#   hook only runs when a tool call is already about to execute, so it is structurally
#   incapable of preventing that error — it can only ever block the next Edit/Write AFTER
#   the context is already oversized. UserPromptSubmit is the one event that runs before
#   the turn, which makes it the only place this check can do any good.
#
# Why it measures the transcript instead of compact-pressure.json:
#   estimatedTotalTokens is UKit's own running approximation, advanced only by a couple of
#   runtime modules. Nothing feeds it file Reads, tool results, images, or subagent
#   reports — i.e. the largest contributors — so it can read ~30k while the real context
#   is nearly full. transcript_path is the actual conversation on disk.
#
# ADVISORY ONLY — always exit 0, never exit 2. Blocking the prompt would not prevent the
# overflow (the context is already accumulated) and would strand the user with no way
# forward, since /compact itself has to send the transcript and fails the same way. A
# loud early warning is the thing that actually helps: it arrives while compacting or
# starting a fresh session still works.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
if source "$SCRIPT_DIR/../ukit/runtime/hook-input.sh" 2>/dev/null; then
# TASK-019: arm advisory latency telemetry; the finish row is written by the
# shared cleanup path before the staged payload is removed. A missing
# runtime (pre-install tree) simply leaves telemetry off.
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
  trap ukit_cleanup_hook_input EXIT
  # Bounded stdin (H01): stage before anything reads it; Node gets a path, never the payload.
  ukit_stage_hook_input 2097152 truncate
  __ukit_main_stage_rc=$?
  if [ "$__ukit_main_stage_rc" -ne 0 ]; then
    # Infra failure during staging (mktemp/truncate): payload was never
    # inspected — announce the degrade (SPEC §8), never a silent pass.
    ukit_emit_input_degraded advisory "context-window guard"
  fi
  # BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
  ukit_input_degraded && ukit_emit_input_degraded advisory "context-window guard"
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
    printf '%s\n' '{"systemMessage":"UKit context-window guard: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" SCRIPT_DIR="$SCRIPT_DIR" node --input-type=module <<'NODE' || true
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 3000;
// H04: the transcript scan below is async and tail-bounded. It must be abandoned past
// the existing 3 s self-deadline: this controller fires a moment BEFORE the hard exit so
// the in-flight read unwinds cooperatively, and the timer underneath still guarantees the
// process is gone at the deadline no matter what. Every path exits 0 — advisory only.
const scanAbort = new AbortController();
setTimeout(() => { try { scanAbort.abort(); } catch { /* already aborted */ } }, Math.max(0, HOOK_DEADLINE_MS - 250)).unref();
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Reading only the TAIL is also the safe direction: if the last compact boundary is
// older than the tail, we count the whole tail as live context, which over-estimates and
// warns earlier. The byte ceiling itself lives in transcript-tail.mjs
// (DEFAULT_TAIL_MAX_BYTES) so the reader and its regression tests share one number —
// never again the old whole-transcript sync stat/read/split of up to 24 MiB per prompt.

// Chars-per-token. Calibrated against a real 2843-line transcript: whole-file bytes read
// ~1.44M "tokens" (constant false alarms), while message content after the last compact
// boundary read ~145k for a session that did in fact need compacting right after.
const CHARS_PER_TOKEN = 4;

let rawInput = '';
// All fs access in this block is async on purpose: a synchronous read on a stalled
// mount parks the event loop and the unref'd self-deadline above can never fire.
try { rawInput = await fs.promises.readFile(process.env.INPUT_FILE || '', 'utf8'); } catch {}
const payload = (() => {
  try {
    const parsed = JSON.parse(rawInput);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
})();

const projectRoot = process.env.PROJECT_ROOT;
const transcriptPath = typeof payload.transcript_path === 'string' ? payload.transcript_path.trim() : '';
if (!transcriptPath) process.exit(0);

// Operator config is read once; a missing/corrupt file just means the defaults.
let runtimeConfig = {};
try {
  runtimeConfig = JSON.parse((await fs.promises.readFile(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8')).replace(/^\uFEFF/, ''));
} catch { /* fall through to the defaults */ }
if (!runtimeConfig || typeof runtimeConfig !== 'object') runtimeConfig = {};

// UKit-owned context tiers (compact.bestTokens/okTokens/mandatoryTokens/stopTokens =
// 150k/180k/210k/240k; legacy hardCapTokens -> stopTokens, tokenThreshold -> bestTokens).
// Resolved by context-capacity.mjs; the inline fallback keeps the shipped numbers when the
// runtime helper is missing (pre-install tree).
function inlineTiers() {
  const c = { ...(runtimeConfig?.compact ?? {}) };
  const pos = (v) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null);
  // Same rule as context-capacity.mjs: a block that still holds exactly the old shipped 200k tiers is UKit's, not the
  // owner's (older updates left it in config.json), so the new shipped tiers below apply.
  // Like the helper, the window must be absent, 200000, or the old-version 250000 next to an old pin.
  const hasOldPin = [500_000, 235_000, 185_000].includes(c.hardCapTokens) || [150_000, 115_000].includes(c.tokenThreshold)
    || [0.7, 0.8].includes(c.autoCompactWindowRatio);
  const w = c.contextWindowTokens;
  const oldWindow = w === undefined || w === 200_000 || (w === 250_000 && hasOldPin);
  if (oldWindow && c.bestTokens === 100_000 && c.okTokens === 150_000 && c.mandatoryTokens === 200_000 && c.stopTokens === 250_000) {
    for (const k of ['bestTokens', 'okTokens', 'mandatoryTokens', 'stopTokens']) delete c[k];
  }
  // Old shipped pins (500k/235k/185k hard cap, 150k/115k threshold) are not the owner's either.
  if ([500_000, 235_000, 185_000].includes(c.hardCapTokens)) delete c.hardCapTokens;
  if ([150_000, 115_000].includes(c.tokenThreshold)) delete c.tokenThreshold;
  const stop = pos(c.hardCapTokens) ?? pos(c.stopTokens) ?? 240_000;
  const mandatory = Math.min(pos(c.mandatoryTokens) ?? 210_000, stop);
  const ok = Math.min(pos(c.okTokens) ?? 180_000, mandatory);
  const best = Math.min(pos(c.tokenThreshold) ?? pos(c.bestTokens) ?? 150_000, ok);
  return { bestTokens: best, okTokens: ok, mandatoryTokens: mandatory, stopTokens: stop };
}

// H04: bounded async tail scan instead of a whole-transcript sync stat/read/split. The
// runtime module owns the byte ceiling (DEFAULT_TAIL_MAX_BYTES, regression-tested well
// under the old 24 MiB) and the fail-open posture. A missing runtime helper (pre-install
// tree) simply means nothing to measure: the advisory guard exits 0.
async function loadTailScanner() {
  try {
    return await import(pathToFileURL(path.join(
      process.env.SCRIPT_DIR || process.cwd(),
      '..',
      'ukit',
      'runtime',
      'transcript-tail.mjs',
    )).href);
  } catch {
    return null;
  }
}

const scanner = await loadTailScanner();
if (!scanner || typeof scanner.scanTranscriptTail !== 'function') process.exit(0);
let tail;
try {
  tail = await scanner.scanTranscriptTail(transcriptPath, { signal: scanAbort.signal });
} catch {
  // Transcript unreadable (first prompt of a session, permissions, races). Nothing to
  // measure and nothing worth reporting.
  process.exit(0);
}
const entries = Array.isArray(tail?.entries) ? tail.entries : [];

// Everything before the last compact boundary is already summarised away and is NOT in
// the live context. Counting it is what makes naive file-size estimates useless.
let start = 0;
let boundaryTs = null;
for (let i = entries.length - 1; i >= 0; i -= 1) {
  const entry = entries[i];
  // Claude Code writes a system/compact_boundary entry; omp writes a `compaction` entry.
  if ((entry?.type === 'system' && entry?.subtype === 'compact_boundary') || entry?.type === 'compaction') {
    start = i + 1;
    boundaryTs = Date.parse(entry.timestamp) || null;
    break;
  }
}

// If the tail window cuts off history AND holds no boundary, the newest compact boundary
// may sit before the window: the estimate counts only what was read and is a lower
// bound. Say so instead of pretending whole-session precision.
const estimatePartial = Boolean(tail?.truncated) && boundaryTs === null;

let contentChars = 0;
let usageTokens = 0;
let charsAfterUsage = 0;
let sidechainEntries = 0;
const modelSequence = [];
for (let i = start; i < entries.length; i += 1) {
  const entry = entries[i];
  // Subagent traffic lives in its own context window, not the main one. Count it
  // separately: it is a leading indicator of the "many teammates at once" blow-up, but
  // adding it to the main estimate would overstate the main window.
  if (entry?.isSidechain) {
    sidechainEntries += 1;
    continue;
  }
  // omp session files carry `{type:'message', message:{role, usage:{input,cacheRead,cacheWrite,output}}}`
  // instead of Claude Code's top-level user/assistant entries; without this the guard measured 0 tokens
  // on omp and never warned.
  const ompRole = entry?.type === 'message' && entry.message && typeof entry.message === 'object' ? entry.message.role : null;
  const ompCounted = ompRole === 'user' || ompRole === 'assistant' || ompRole === 'toolResult';
  if (entry?.type === 'assistant' || ompRole === 'assistant') {
    const model = entry?.message?.model;
    // "<synthetic>" is Claude Code's placeholder on interrupt/API-error entries, not a served model.
    if (typeof model === 'string' && model.trim() && model.trim() !== '<synthetic>') modelSequence.push(model.trim());
  }
  if (entry?.type !== 'user' && entry?.type !== 'assistant' && entry?.type !== 'attachment' && !ompCounted) continue;
  // Hook bookkeeping attachments (hook_success carries the hook's full command line + stdout)
  // are transcript-only: Claude Code never sends them to the model. Counting them inflated the
  // estimate ~3x (400k reported vs ~134k real), so the alerts were noise and the real window
  // was never tracked.
  if (entry?.type === 'attachment' && /^hook_/.test(String(entry?.attachment?.type ?? ''))
    && entry.attachment.type !== 'hook_additional_context') continue;
  // Real usage reported by the API for the newest main-chain assistant turn is the ground
  // truth for everything sent before it; only entries after it are estimated from chars.
  const usage = (entry?.type === 'assistant' || ompRole === 'assistant') ? entry?.message?.usage : null;
  if (usage && typeof usage === 'object') {
    const real = (Number(usage.input_tokens) || 0) + (Number(usage.cache_read_input_tokens) || 0)
      + (Number(usage.cache_creation_input_tokens) || 0) + (Number(usage.output_tokens) || 0)
      + (Number(usage.input) || 0) + (Number(usage.cacheRead) || 0)
      + (Number(usage.cacheWrite) || 0) + (Number(usage.output) || 0);
    if (real > 0) { usageTokens = real; charsAfterUsage = 0; continue; }
  }
  try {
    const chars = JSON.stringify(entry.message ?? entry.attachment ?? '').length;
    contentChars += chars;
    charsAfterUsage += chars;
  } catch { /* unserialisable entry */ }
}

const estimatedTokens = usageTokens > 0
  ? usageTokens + Math.round(charsAfterUsage / CHARS_PER_TOKEN)
  : Math.round(contentChars / CHARS_PER_TOKEN);

// Latest assistant model in the live window — this is the model that must fit the NEXT
// request, so capacity negotiation follows it. A mid-session gateway swap to a smaller
// model tightens the cap immediately; the earlier model's window is never sticky.
// (Hoisted above the ratio so both capacity negotiation and the swap note share it.)
const RECENT_MODEL_WINDOW = 40;
const recentModels = modelSequence.slice(-RECENT_MODEL_WINDOW);
const currentModel = recentModels[recentModels.length - 1] || null;

// Negotiated capacity (H22): derive the advisory cap from the best available evidence —
// env override > config override > verified model table > conservative default — instead
// of assuming one hard-coded 500k window. The source is surfaced in the warning lines
// below (capacitySource=...) so a mis-negotiated cap is diagnosable at a glance. A
// missing runtime helper (pre-install tree) keeps the shipped fallback behavior —
// advisory and fail-open either way.
async function loadCapacityResolver() {
  try {
    return await import(pathToFileURL(path.join(
      process.env.SCRIPT_DIR || process.cwd(),
      '..',
      'ukit',
      'runtime',
      'context-capacity.mjs',
    )).href);
  } catch {
    return null;
  }
}

let tiers = inlineTiers();
let capacityModuleRef = null;
let capacitySource = 'default';
let negotiatedCapacity = null;
try {
  const capacityModule = await loadCapacityResolver();
  capacityModuleRef = capacityModule;
  if (capacityModule && typeof capacityModule.resolveContextTiers === 'function') {
    tiers = capacityModule.resolveContextTiers(runtimeConfig);
  }
  if (capacityModule && typeof capacityModule.resolveContextCapTokens === 'function') {
    const resolved = capacityModule.resolveContextCapTokens({
      env: process.env,
      config: runtimeConfig,
      modelMetadata: { model: currentModel },
    });
    capacitySource = resolved.capacity?.source ?? 'default';
    negotiatedCapacity = resolved.capacity ?? null;
  }
} catch { /* negotiation is advisory — the operator ceiling already applies */ }
// The tiers are UKit policy and are never lowered by the negotiated model window;
// negotiation only feeds the published capacity record and diagnostics.
const hardCap = tiers.stopTokens;
const ratio = estimatedTokens / hardCap;

// Publish what this hook negotiated so the compact-threshold/hard-cap-gate path stops
// assuming a 500k window: this is the only place with live evidence (env + config + the
// transcript's assistant models). Without the record, automatic compact waits until 240k
// and the fail-closed gate until 500k on a verified 200k route — after the provider already
// rejected the request. Best-effort: an unwritable cache dir must never break the guard.
const CAPACITY_RECORD_PATH = path.join(projectRoot, '.ukit', 'storage', 'cache', 'context-capacity.json');
if (negotiatedCapacity) {
  try {
    await fs.promises.mkdir(path.dirname(CAPACITY_RECORD_PATH), { recursive: true });
    const previous = await readCapacityRecord();
    // Only rewrite when the evidence changed, so prompt caching sees a stable file.
    if (!previous
      || previous.tokens !== negotiatedCapacity.tokens
      || previous.source !== negotiatedCapacity.source
      || previous.model !== (currentModel ?? null)) {
      const record = {
        tokens: negotiatedCapacity.tokens,
        source: negotiatedCapacity.source,
        confidence: negotiatedCapacity.confidence,
        model: currentModel ?? null,
        updatedAt: Date.now(),
      };
      await fs.promises.writeFile(CAPACITY_RECORD_PATH, `${JSON.stringify(record)}\n`, 'utf8');
    }
  } catch { /* fail open: negotiation is advisory */ }
}

async function readCapacityRecord() {
  try {
    const parsed = JSON.parse(await fs.promises.readFile(CAPACITY_RECORD_PATH, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// Debounce/state file shared by the context warning and the gateway model-swap note.
const GUARD_STATE_PATH = path.join(projectRoot, '.ukit', 'storage', 'cache', 'context-guard-state.json');

async function readGuardState() {
  try {
    return JSON.parse(await fs.promises.readFile(GUARD_STATE_PATH, 'utf8'));
  } catch {
    return { lastPhase: null, lastActionAt: 0, lastSwapModel: null, lastSwapNoteAt: 0 };
  }
}

async function writeGuardState(state) {
  try {
    await fs.promises.mkdir(path.dirname(GUARD_STATE_PATH), { recursive: true });
    await fs.promises.writeFile(GUARD_STATE_PATH, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  } catch { /* best-effort only; never block the prompt over this */ }
}

const guardState = await readGuardState();
let persistedState = { ...guardState };

// The tier-directive debounce belongs to ONE conversation. The state file is per project, so
// a single top-level lastPhase meant session B's first red-tier prompt only got the short
// "already issued" reminder because session A had been alerted minutes earlier. Key it by
// the hook's session_id (bounded map, newest kept); payloads without one keep the legacy
// top-level fields.
const SESSION_ID = typeof payload.session_id === 'string' ? payload.session_id.trim().slice(0, 200) : '';
const MAX_PHASE_SESSIONS = 20;
const phaseState = SESSION_ID
  ? ((guardState.sessions && typeof guardState.sessions === 'object' && guardState.sessions[SESSION_ID]) || {})
  : guardState;
function withPhase(state, phaseValue, at) {
  if (!SESSION_ID) return { ...state, lastPhase: phaseValue, lastActionAt: at };
  const sessions = { ...((state.sessions && typeof state.sessions === 'object') ? state.sessions : {}) };
  delete sessions[SESSION_ID];
  sessions[SESSION_ID] = { lastPhase: phaseValue, lastActionAt: at };
  const ids = Object.keys(sessions)
    .sort((a, b) => Number(sessions[a]?.lastActionAt || 0) - Number(sessions[b]?.lastActionAt || 0));
  while (ids.length > MAX_PHASE_SESSIONS) delete sessions[ids.shift()];
  return { ...state, sessions };
}

// ── Gateway model-swap note ──
// Assistant entries carry the REAL model that served them, so a swapping gateway
// (the backend alias resolves to a different vendor model, e.g. on limit) is directly
// visible here. Swapping is ROUTINE on such gateways, not an incident: a swap can
// look like a short stall (cold prompt cache re-reads the context once) and providers
// expose slightly different tools. So this is ONE line, cooldown-bounded — never a
// per-swap directive block — telling the session the only two things that matter:
// keep working through swaps, and on a tool error after a swap, re-check the tool and
// call it again instead of stopping. Runs before the ratio early-exit because a swap
// can happen at any context level.
const SWAP_NOTE_COOLDOWN_MS = 60 * 60 * 1000;
// recentModels/currentModel were hoisted above for capacity negotiation; modelSequence
// was collected in the single pass over entries.
let previousModel = null;
for (let i = recentModels.length - 2; i >= 0; i -= 1) {
  if (recentModels[i] !== currentModel) {
    previousModel = recentModels[i];
    break;
  }
}
const swapDetected = Boolean(currentModel && previousModel);
if (swapDetected && persistedState.lastSwapModel !== currentModel) {
  persistedState.lastSwapModel = currentModel;
  const withinSwapCooldown = (Date.now() - Number(persistedState.lastSwapNoteAt || 0)) < SWAP_NOTE_COOLDOWN_MS;
  if (!withinSwapCooldown) {
    persistedState.lastSwapNoteAt = Date.now();
    await writeGuardState(persistedState);
    process.stdout.write(
      `UKIT GATEWAY — routine backend model swap ("${currentModel}" after "${previousModel}"): keep working, do not restart or re-plan; if a tool call errors after a swap, re-check the tool (providers differ) and simply call it again — never stop over it.\n`,
    );
  } else {
    await writeGuardState(persistedState);
  }
}

// ── Post-compact shrink check ──
// Compaction only helps if the live context AFTER the boundary is actually small. When the
// prompts right after a fresh compact already measure >= 60% of the cap, the summary did
// not shrink the session enough — and re-compacting the same session recovers very little.
// The honest recovery moves are: stop re-inflating it with rereads, delegate broad work to
// subagents (separate windows), or keep going on disk state (UKit resume state carries
// the goal across the next auto-compaction). Fires once per compact boundary.
const POST_COMPACT_RATIO = 0.6;
const POST_COMPACT_WINDOW_MS = 10 * 60 * 1000;
const boundaryAgeMs = boundaryTs !== null ? Date.now() - boundaryTs : null;
const justCompacted = boundaryAgeMs !== null && boundaryAgeMs >= 0 && boundaryAgeMs < POST_COMPACT_WINDOW_MS;
if (justCompacted && ratio >= POST_COMPACT_RATIO && persistedState.lastPostCompactBoundary !== String(boundaryTs)) {
  persistedState.lastPostCompactBoundary = String(boundaryTs);
  await writeGuardState(persistedState);
  process.stdout.write(
    [
      `UKIT POST-COMPACT CHECK — compaction ~${Math.max(1, Math.round(boundaryAgeMs / 60000))} min ago, but live context is still ~${estimatedTokens.toLocaleString()} tokens (${Math.round(ratio * 100)}% of the ${hardCap.toLocaleString()} cap).`,
      'The compact did not shrink this session enough. Recover context now, in this order:',
      '1) STOP re-reading old files, logs and tool outputs — durable state is in the PROJECT CONTEXT block or on disk. Rereads are what re-inflate a just-compacted session.',
      '2) DELEGATE remaining broad work (searches, big reads, multi-file edits) to subagents: their tool output lives in their own windows; keep this context for decisions and short summaries only.',
      '3) If substantial work still remains: land the current step, persist docs/STATUS.md, then keep working in this session: the host auto-compacts and UKit resume state (PROJECT CONTEXT block + docs/STATUS.md) carries the goal forward. Never stop to ask the user for /compact or a new session.',
    ].join('\n') + '\n',
  );
}

const tierOf = (tokens) => {
  if (tokens >= tiers.stopTokens) return 'stop';
  if (tokens >= tiers.mandatoryTokens) return 'red';
  if (tokens >= tiers.okTokens) return 'orange';
  if (tokens >= tiers.bestTokens) return 'yellow';
  return 'green';
};
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const tierMessage = (tier) => {
  if (capacityModuleRef && typeof capacityModuleRef.contextTierMessage === 'function') {
    return capacityModuleRef.contextTierMessage(tier, estimatedTokens, tiers);
  }
  return `UKit context ~${fmt(estimatedTokens)} tokens (tier ${tier}): land the current item, persist to docs/STATUS.md, delegate broad work; compaction is automatic - do not ask the user to /compact.`;
};
const tier = tierOf(estimatedTokens);
if (tier === 'green') process.exit(0);

const pct = Math.round(ratio * 100);
const phase = tier;

// Debounce so the directive does not re-print in full every prompt while the tier is
// unchanged. Re-arms on tier change or after the cooldown, and resets naturally once real
// compaction drops the live transcript back under the best tier.
const COOLDOWN_MS = (tier === 'stop' || tier === 'red') ? 3 * 60 * 1000 : 8 * 60 * 1000;

const now = Date.now();
const withinCooldown = phaseState.lastPhase === phase
  && (now - Number(phaseState.lastActionAt || 0)) < COOLDOWN_MS;

if (tier === 'yellow') {
  if (!withinCooldown) {
    await writeGuardState(withPhase(persistedState, phase, now));
    process.stdout.write(`${tierMessage(tier)}\n`);
  }
  process.exit(0);
}

// A one-shot pipeline (handoff-fullstack) is mid-flight when RUN.md exists with a phase
// other than `done`. Telling the agent to stop and ask for /compact there is actively
// harmful: the human is deliberately away, the pipeline has a disk cursor that makes it
// resumable, and a mid-cycle halt is what used to strand a cycle for days. The right
// directive during a run is "shed context at the next wave boundary and keep going" —
// compaction is requested once, at the cycle boundary, by the command's Final Report.
async function readRunCursor() {
  try {
    const text = await fs.promises.readFile(path.join(projectRoot, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');
    const runPhase = (text.match(/^Phase:[^\S\r\n]*(.*)$/m)?.[1] || '').trim();
    if (!runPhase || /^(done|blocked)\b/i.test(runPhase)) return null;
    return {
      phase: runPhase,
      cursor: (text.match(/^Cursor:[^\S\r\n]*(.*)$/m)?.[1] || '').trim(),
    };
  } catch {
    return null;
  }
}

const run = await readRunCursor();

const lines_out = [];
if (tier === 'stop') {
  lines_out.push(`UKIT CONTEXT STOP - ${tierMessage(tier)} (capacitySource=${capacitySource}).`);
} else if (tier === 'red') {
  lines_out.push(`UKIT CONTEXT ALERT - ${tierMessage(tier)} (${pct}% of the ${fmt(hardCap)} stop line, capacitySource=${capacitySource}).`);
} else {
  lines_out.push(`UKIT CONTEXT WARNING - ${tierMessage(tier)} (capacitySource=${capacitySource}).`);
}

if (estimatePartial) {
  lines_out.push(`Note: this estimate is partial — only the last ~${Math.max(1, Math.round(Number(tail?.bytesRead || 0) / 1024))} KiB of transcript were read, so real live context may be higher.`);
}

if (withinCooldown) {
  lines_out.push('(Directive already issued this phase — act on it now if not already done; this is just a reminder.)');
} else if (run) {
  lines_out.push(`A handoff run is mid-flight (RUN.md — Phase: ${run.phase}${run.cursor ? `, Cursor: ${run.cursor}` : ''}). DO NOT stop, DO NOT ask the user to /compact, DO NOT re-scope the remaining work into a new cycle.`);
  lines_out.push('ACTION THIS TURN — shed context, then keep going:');
  lines_out.push('1) Finish the step in flight, then update docs/AI_HANDOFF/RUN.md so the cursor is current.');
  lines_out.push('2) At the next wave boundary, collapse the finished wave to one line per task and stop re-reading task files, executor reports, and earlier diffs — that detail is already on disk.');
  lines_out.push('3) Make sure spawned agents are returning their short summary form (<=10 lines), not pasted RED/verification logs. Pasted subagent logs are the usual cause of this warning.');
  lines_out.push('4) Continue to the next wave/phase. Never stop to ask for /compact; the host auto-compacts and RUN.md carries the run across it.');
  if (sidechainEntries > 0) {
    lines_out.push(`Note: ${sidechainEntries} subagent entries in this stretch. Keep concurrency at or below handoff.maxParallelAgents and keep returns short; do not widen the batch while this warning stands.`);
  }
  await writeGuardState(withPhase(persistedState, phase, now));
} else {
  lines_out.push('ACTION THIS TURN, before starting new investigation/subagents/pipeline phases:');
  lines_out.push('1) LAND ONE THING: pick the smallest in-flight item you can finish end-to-end in ≤3 tool calls (edit + verify), complete exactly that one, and report it done. Do not open anything new.');
  lines_out.push('2) DEFER THE REST: write each remaining step as one line into docs/STATUS.md (update-status skill), or split what remains into bounded docs/AI_HANDOFF tasks — a fresh context then continues from disk without re-reading this thread.');
  lines_out.push('3) DELEGATE anything broad that must still run (searches, big reads, multi-file edits) to subagents instead of doing it inline — their tool output stays in their own windows, not this one.');
  lines_out.push(`4) Do NOT keep stacking new work: host auto-compaction is automatic and fires inside the ${fmt(tiers.okTokens)}-${fmt(tiers.mandatoryTokens)} band; the tool gate blocks new work at ${fmt(tiers.stopTokens)}. Land the one item and defer the rest to disk; keep working. Never ask the user to /compact.`);
  if (sidechainEntries > 0) {
    lines_out.push(`Note: ${sidechainEntries} subagent entries in this stretch — each teammate carries its own context window, and every finished report is injected back here, so running many at once is the fastest way to overflow this session. Avoid spawning more until context drops back under the cap.`);
  }
  await writeGuardState(withPhase(persistedState, phase, now));
}

process.stdout.write(`${lines_out.join('\n')}\n`);
process.exit(0);
NODE

exit 0
