#!/bin/bash
# session-episode.sh — SessionEnd hook: append a session episode to memory v2.
#
# Contract (SPEC §7b, TASK-231):
#   * ALWAYS exits 0 — a session must never be blocked from ending.
#   * No decision JSON — UKIT_HOOK_CHAIN_RUNNER-safe.
#   * Runs `ukit memory episode` ONLY when
#     .ukit/storage/config.json → learning.episodes.autoWrite === true
#     (read defensively — the namespace may not exist yet) AND `ukit` resolves
#     on PATH. Episode writes dedupe on meta.ledgerKey, so double-invocation is
#     harmless.
#   * Exports UKIT_SESSION_ID from the stdin payload's session_id so the CLI
#     resolves the same exec-ledger file the session wrote.

PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"
CONFIG_FILE="$PROJECT_ROOT/.ukit/storage/config.json"

# Gate-first fast path (TASK-001): evaluate learning.episodes.autoWrite BEFORE
# staging stdin. A producer that holds the pipe open would otherwise burn the
# full stdin-staging watchdog (measured ~2020ms) even though a gate-off run
# never inspects the payload — the same held-stdin stall TASK-235 fixed in
# project-important.sh. Missing/corrupt config or missing node resolves to 0,
# i.e. gate off → exit 0 without touching stdin.
__ukit_ep_gate="$(node -e '
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 2000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
// W2-D06: async read so a wedged filesystem cannot park the deadline above.
require("fs").promises.readFile(process.argv[1], "utf8")
  .then((raw) => {
    try {
      const config = JSON.parse(raw.replace(/^\uFEFF/, ""));
      process.stdout.write(config?.learning?.episodes?.autoWrite === true ? "1" : "0");
    } catch {
      process.stdout.write("0");
    }
  })
  .catch(() => process.stdout.write("0"));
' "$CONFIG_FILE" 2>/dev/null)" || __ukit_ep_gate="0"
if [ "$__ukit_ep_gate" != "1" ]; then
  exit 0
fi
unset __ukit_ep_gate

# O1 (TASK-009): armed only past the gate above, so a gate-off SessionEnd stays a pure
# fast exit. This hook stages no stdin (SPEC §14) and owns its EXIT trap; the trap
# returns the captured status, so the always-exit-0 contract is unchanged. The row is
# not session-attributed: the staged payload is reaped below before this trap runs, and
# re-deriving the id in shell would mean another spawn on the teardown path.
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=/dev/null
source "$SCRIPT_DIR/../ukit/runtime/hook-telemetry.sh" 2>/dev/null || true
if [ "${UKIT_TEL_ARMED:-}" = "1" ]; then
  ukit_hook_telemetry_arm
  __ukit_tel_finish() {
    local __ukit_tel_rc=$?
    [ "${UKIT_HOOK_FORKING:-0}" = "1" ] && return 0
    if [ "${UKIT_TEL_ARMED:-}" = "1" ] && command -v ukit_hook_telemetry_finish >/dev/null 2>&1; then
      UKIT_TEL_RC="$__ukit_tel_rc" UKIT_TEL_EVENT="SessionEnd" ukit_hook_telemetry_finish
    fi
    return "$__ukit_tel_rc"
  }
  trap __ukit_tel_finish EXIT
fi

# Bounded stdin read (existing hook style): cap +1 byte in background so a
# producer that never closes the pipe cannot park the session teardown.
UKIT_INPUT_FILE="$(mktemp "${TMPDIR:-/tmp}/ukit-episode-in.XXXXXX")" || exit 0
if [ -e /dev/fd/0 ]; then
  exec 8<&0
  head -c 65537 <&8 > "$UKIT_INPUT_FILE" 2>/dev/null &
  UKIT_HEAD_PID=$!
  # UKIT_HOOK_STAGE_MS:-2000 — bounded wait for the staged payload (same derived
  # budget every other hook uses; a hardcoded sleep ignored the operator knob).
  __ukit_ep_stage_ms="${UKIT_HOOK_STAGE_MS:-2000}"
  case "$__ukit_ep_stage_ms" in
    ''|*[!0-9]*) __ukit_ep_stage_ms=2000 ;;
  esac
  [ "$__ukit_ep_stage_ms" -gt 0 ] 2>/dev/null || __ukit_ep_stage_ms=2000
  printf -v __ukit_ep_stage_s '%d.%03d' $((__ukit_ep_stage_ms / 1000)) $((__ukit_ep_stage_ms % 1000))
  # TASK-002: detach the watchdog's inherited stdout/stderr — otherwise a
  # captured-stdio caller (hook-chain-runner) sees the pipe held open ~2s
  # after the script exits, inflating the SessionEnd residual to ~2000ms.
  # Marked while it forks: a copy killed before it drops the EXIT trap must not run it (see hook-input.sh).
  UKIT_HOOK_FORKING=1
  ( sleep "$__ukit_ep_stage_s"; kill "$UKIT_HEAD_PID" 2>/dev/null ) >/dev/null 2>&1 &
  UKIT_WATCH_PID=$!
  UKIT_HOOK_FORKING=0
  wait "$UKIT_HEAD_PID" 2>/dev/null
  kill "$UKIT_WATCH_PID" 2>/dev/null
fi

# Gate + session extraction in one bounded node step; all failures → exit 0.
# UKIT_HOOK_DEADLINE_MS:-5000 — keeps the registered 8s timeout comfortably
# above stage (2s) + deadline (5s) + margin (1s).
node -e '
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || "", 10) || 5000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();

const fs = require("fs");
const fsp = fs.promises;
const { spawn } = require("child_process");

const inputFile = process.argv[1];
const configPath = process.argv[2];
const projectRoot = process.argv[3];

// W2-D06: every filesystem and child-process wait inside the armed block is
// async — a wedged sync read/spawnSync used to park the event loop so the
// deadline above could never fire.
async function readJson(filePath) {
  try {
    return JSON.parse((await fsp.readFile(filePath, "utf8")).replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

// Bounded child: resolves on close; the timeout hard-kills so a hung `ukit`
// can never hold the hook — and even that timeout is only a backstop for the
// armed deadline, which is now free to preempt any residual wait.
function runBounded(cmd, args, { timeout, cwd, env, shell } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(cmd, args, {
        stdio: "ignore",
        timeout,
        killSignal: "SIGKILL",
        ...(shell ? { shell: true } : {}),
        ...(cwd ? { cwd } : {}),
        ...(env ? { env } : {}),
      });
    } catch {
      resolve({ ok: false });
      return;
    }
    let timedOut = false;
    child.on("error", () => resolve({ ok: false }));
    child.on("close", (code, signal) => {
      resolve({ ok: !timedOut && code === 0 && !signal });
    });
    child.on("timeout", () => { timedOut = true; });
  });
}

(async () => {
  let payload = {};
  try {
    const raw = await fsp.readFile(inputFile, "utf8");
    payload = JSON.parse(raw || "{}") || {};
  } catch {}

  const config = (await readJson(configPath)) || {};
  if (config?.learning?.episodes?.autoWrite !== true) process.exit(0);

  const sessionId = typeof payload.session_id === "string" && payload.session_id.trim()
    ? payload.session_id.trim()
    : null;

  // 3.3.0: prefer the absolute node + CLI recorded by `ukit install`
  // (.ukit/storage/cli.json, validated by resolveCliLocator) — GUI-launched
  // hosts often lack nvm/volta on PATH, which made the bare `ukit` spawn fail
  // silently. PATH lookup stays the fallback for pre-locator installs.
  let trigger = null;
  try {
    trigger = await import(require("url").pathToFileURL(process.argv[4]).href);
  } catch {}
  // 3.5.4: one shared resolver. cli.json wins; a PATH `ukit` older than the project
  // runtime is refused (it writes the wrong record shape) and the reason is left in
  // .ukit/storage/learning/episode-cli.json for `ukit doctor`. The PATH version probe is
  // cached by binary path + mtime and async, inside this armed step.
  const cli = trigger?.resolveEpisodeCli
    ? await trigger.resolveEpisodeCli(projectRoot)
    : { cmd: "ukit", pre: [], shell: true };
  if (cli.reason) return;

  // Only a PATH `ukit` needs the probe: the recorded CLI was just checked (its files and its package name),
  // and one more start of it is a third of what the end of a session costs.
  if (cli.pre.length === 0) {
    const probe = await runBounded(cli.cmd, ["--version"], { timeout: 2000, shell: cli.shell });
    if (!probe.ok) return;
  }

  await runBounded(cli.cmd, [...cli.pre, "memory", "episode"], {
    timeout: 4000,
    shell: cli.shell,
    cwd: projectRoot,
    env: sessionId
      ? { ...process.env, UKIT_SESSION_ID: sessionId }
      : process.env,
  });

  // Detached self-improve pass (episode backfill for sessions whose stop id
  // did not match their ledger, diagnostics, auto-tuning, telemetry
  // collect). Returns in ms; rate-limited inside the trigger.
  trigger?.triggerSelfImprove?.({ projectRoot });
})().catch(() => {}).finally(() => process.exit(0));
' "$UKIT_INPUT_FILE" "$CONFIG_FILE" "$PROJECT_ROOT" "$SCRIPT_DIR/../ukit/runtime/self-improve-trigger.mjs" 2>/dev/null || true

rm -f "$UKIT_INPUT_FILE" 2>/dev/null || true
exit 0
