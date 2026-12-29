#!/bin/bash
# UserPromptSubmit hook: detect image input (pasted / local path / URL) and mark it for
# the vision analyst by writing pending-<sha>.json markers via extract-image.mjs.
#
# FAILS OPEN, unconditionally: this hook must never block the user's prompt. Any
# failure (malformed stdin, missing extractor, node crash) degrades to "no hint,
# no markers" and exit 0. Advisory only — nothing is ever blocked.
#
# Detection only — never decodes an image, never writes an image file. Marker
# writing is delegated entirely to `extract-image.mjs --mark-pending`; this hook
# never computes a sha itself (PLAN §3.1).
#
# Runs on EVERY prompt, 8s budget: one shell-out to extract-image.mjs
# --detect --mark-pending --json, no decoding.
#
# Hint policy (dedup): the full dispatch hint fires ONLY when the extractor armed
# NEW pending markers this prompt. Mentions whose markers already carry
# analyzed-<sha>.json receipts are silent — re-hinting a closed, analyzed image on
# every unrelated prompt is the false-positive loop this version exists to kill.
# A named path that does not resolve from the project root gets a short note only.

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
    ukit_emit_input_degraded advisory "vision-router"
  fi
# BUG-C21-01: a truncated/stalled staged payload must be announced (SPEC §8), never silently passed.
ukit_input_degraded && ukit_emit_input_degraded advisory "vision-router"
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
    printf '%s\n' '{"systemMessage":"UKit vision-router: tool-call payload was truncated or stalled during stdin staging; skipped this pass rather than act on incomplete input."}'
    exit 0
  fi
  trap '[ -n "$UKIT_INPUT_FILE" ] && rm -f "$UKIT_INPUT_FILE"' EXIT
fi
PROJECT_ROOT="${CLAUDE_PROJECT_DIR:-$PWD}"

INPUT_FILE="$UKIT_INPUT_FILE" PROJECT_ROOT="$PROJECT_ROOT" node <<'NODE' || true
const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10) || 8000;
setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
const fs = require('fs').promises;
const path = require('path');
const { spawn } = require('child_process');
const { pathToFileURL } = require('url');

// TASK-015: a self-deadline can only preempt work that yields to the event
// loop. The extractor is spawned asynchronously with an abort timer armed
// strictly BEFORE HOOK_DEADLINE_MS (so the deadline always wins), killed with
// SIGKILL (no child can ignore it), and every live child is reaped on process
// exit as a backstop. The old synchronous spawn blocked the loop and made the
// unref'd watchdog above un-fireable — banned on this hot path.
const liveChildren = new Set();
process.on('exit', () => {
  for (const child of liveChildren) {
    try { child.kill('SIGKILL'); } catch {}
  }
});

// TASK-015 fix round 1: every hot-path fs call is awaited. A synchronous read
// parks the event loop for the whole syscall, so the unref'd self-deadline above
// could never fire while a project filesystem stalled.
async function readTextSafe(filePath) {
  try { return await fs.readFile(filePath, 'utf8'); } catch { return ''; }
}

(async () => {
  const rawInput = await readTextSafe(process.env.INPUT_FILE || '');
  const payload = (() => {
    try {
      const parsed = JSON.parse(rawInput);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })();
  const projectRoot = process.env.PROJECT_ROOT;

  function extractPromptText(p) {
    const candidates = [p?.prompt, p?.user_prompt, p?.text];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate.trim()) return candidate;
    }
    return '';
  }

  const promptText = extractPromptText(payload);

  // Tri-state: true | false | null(unknown). Only a positive false short-circuits.
  async function detectUnicModeSafe() {
    try {
      const gatewayPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');
      try { await fs.access(gatewayPath); } catch { return null; }
      const mod = await import(pathToFileURL(gatewayPath).href);
      if (typeof mod.detectUnicGateway !== 'function') return null;
      return !!mod.detectUnicGateway({ rootDir: projectRoot })?.unicMode;
    } catch {
      return null;
    }
  }

  const unicMode = await detectUnicModeSafe();

  // Off the UNIC gateway Claude reads images natively, so there is nothing to route and
  // nothing to gate. Exit before marking anything: an armed marker that the gate will
  // stand down on anyway is pure noise, and the advice text used to demand an analyst run
  // whose receipt could never be accepted. Only a POSITIVE false short-circuits; null
  // (detection failed) still routes, matching the gate's fail-safe direction.
  //
  // Cheaper than the old order, too: this replaces a synchronous node spawn
  // per prompt with one local import on the overwhelmingly common off-gateway
  // path.
  if (unicMode === false) {
    process.exit(0);
  }

  // URL images are checked first and stripped out so the local-path regex never
  // re-matches the tail of a URL (case c is a hint-only lane — no download here).
  // Matched one whitespace-free token at a time, from its first scheme: a
  // global `https?://\S+.ext` retried from every scheme inside one long token
  // and ran past the hook deadline on a large paste.
  const URL_IMAGE_RE = /^https?:\/\/\S+\.(?:png|jpe?g|gif|webp)\b/i;
  function takeImageUrls(text) {
    const urls = [];
    const rest = text.replace(/\S+/g, (token) => {
      const at = token.search(/https?:\/\//i);
      const match = at < 0 ? null : URL_IMAGE_RE.exec(token.slice(at));
      if (!match) return token;
      urls.push(match[0]);
      return `${token.slice(0, at)} ${token.slice(at + match[0].length)}`;
    });
    return { urls, rest };
  }
  // Local path regex deliberately tolerates a trailing run of punctuation /
  // brackets / quotes after the extension. A bare \b would stop at the first
  // closing quote and drop `'.` from `'/tmp/x.png'.`, leaving an unpairable
  // leading quote for stripPathNoise to fail on. The char class [PUNCT] is
  // hand-picked: it never matches a word char, so it still refuses to consume
  // `image.pngbar` (false image) — the class doesn't include letters/digits.
  // The negative lookahead `(?![A-Za-z0-9])` between the extension and the
  // punct class is what actually enforces "extension terminates at a
  // non-alphanumeric boundary": without it, `\S+` would backtrack past
  // `image.png` inside `image.pngbar` and emit a false positive match (which
  // then trips the unresolved-path advisory on every prompt of every
  // installed project). The lookahead keeps the trailing-punctuation
  // tolerance unchanged for real paths.
  const LOCAL_PATH_RE = /(?<!\S)\S+\.(?:png|jpe?g|gif|webp|bmp)(?![A-Za-z0-9])[()\[\]{}.,;:!?'"`]*/gi;

  // Mirror of extract-image.mjs's stripPathNoise() — the regex above greedily
  // captures trailing punctuation/quotes an LLM sometimes leaves on a named
  // path (`/tmp/x.png'.`, `(/tmp/x.png).`, `"/tmp/x.png"`). Without this
  // pre-clean the extractor receives `'/tmp/x.png` (leading quote, no close
  // pair) and silently skips it. Kept here as a small inline copy rather than
  // a cross-file import — the contract is a few lines, the cost of drift is
  // small, and the hook must stay self-contained (no module resolution).
  async function stripPathNoise(raw) {
    const value = String(raw ?? '').trim();
    if (!value) return value;
    const pairs = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
    // Walked from the end: an `[...]+$` regex is quadratic on a long
    // punctuation run that another character follows.
    const trimEndOf = (text, set) => {
      let end = text.length;
      while (end > 0 && set.includes(text[end - 1])) end -= 1;
      return text.slice(0, end);
    };
    const candidates = [];
    candidates.push(value);
    const noSoft = trimEndOf(value, '.,;:');
    if (noSoft !== value) candidates.push(noSoft);
    if (value.length >= 2) {
      const o = value[0];
      const c = value[value.length - 1];
      if (pairs[o] === c) candidates.push(value.slice(1, -1));
    }
    if (value.length >= 2) {
      const o = value[0];
      const c = value[value.length - 1];
      if (pairs[o] === c) {
        const inner = value.slice(1, -1);
        const innerTrim = trimEndOf(inner, '.,;:)]}"\'');
        if (innerTrim !== inner) candidates.push(innerTrim);
        if (innerTrim !== value.slice(1, -1)) candidates.push(innerTrim);
      }
    }
    if (noSoft.length >= 2) {
      const o = noSoft[0];
      const c = noSoft[noSoft.length - 1];
      if (pairs[o] === c) candidates.push(noSoft.slice(1, -1));
    }
    for (const c of candidates) {
      if (!c) continue;
      try {
        await fs.access(path.resolve(c));
        return c;
      } catch {
        // ignore
      }
    }
    return noSoft !== value ? noSoft : value;
  }

  // TASK-015: async spawn, one settle path per child. The abort timer fires
  // strictly before the hook deadline (min floor keeps it meaningful if the
  // deadline is configured tiny) and is unref'd so it never holds the loop
  // open by itself. Stdout capture is bounded; stream/child errors are absorbed
  // so an abort racing a child exit settles exactly once with no unhandled
  // rejection. Any failure degrades to a bounded diagnostic + advisory flow.
  function runExtractorAsync(args) {
    return new Promise((resolve, reject) => {
      let child;
      try {
        child = spawn('node', args, { cwd: projectRoot, stdio: ['ignore', 'pipe', 'pipe'] });
      } catch (err) {
        reject(err);
        return;
      }
      liveChildren.add(child);
      let stdout = '';
      let settled = false;
      let abortTimer = null;
      const settle = (err, text) => {
        if (settled) return;
        settled = true;
        if (abortTimer) clearTimeout(abortTimer);
        liveChildren.delete(child);
        if (err) reject(err);
        else resolve(text);
      };
      abortTimer = setTimeout(() => {
        try { child.kill('SIGKILL'); } catch {}
        settle(new Error(`extractor killed at ${HOOK_DEADLINE_MS}ms hook deadline`));
      }, Math.max(250, HOOK_DEADLINE_MS - 500));
      abortTimer.unref();
      child.stdout.on('error', () => {});
      child.stderr.on('error', () => {});
      child.stdout.on('data', (chunk) => {
        if (stdout.length < 1000000) stdout += chunk; // bounded capture
      });
      child.on('error', (err) => settle(err));
      child.on('close', (code) => {
        if (code === 0) {
          settle(null, stdout);
        } else {
          settle(new Error(code === null
            ? 'extractor was killed before exiting'
            : `extractor exited with code ${code}`));
        }
      });
    });
  }

  const { urls: urlMatches, rest: textWithoutUrls } = takeImageUrls(promptText);
  const localMatches = textWithoutUrls.match(LOCAL_PATH_RE) || [];

  // Shell out to the single owner of image detection + marker writing. Runs on every
  // prompt (cheap: --detect --mark-pending, never decodes). All three input forms are
  // armed here, not just pasted images. --ref hashes a local file's bytes / a URL
  // string inside the extractor.
  let extractorJson = null;
  const extractorPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'extract-image.mjs');
  try {
    await fs.access(extractorPath);
    const args = [extractorPath, '--detect', '--mark-pending', '--json'];
    if (typeof payload?.transcript_path === 'string' && payload.transcript_path.trim()) {
      args.push('--session', payload.transcript_path.trim());
    }
    if (typeof payload?.session_id === 'string' && payload.session_id.trim()) {
      args.push('--session-id', payload.session_id.trim());
    }
    for (const ref of [...localMatches, ...urlMatches]) {
      // Mirror extractor's resolveRefs input contract: the LLM sometimes leaves
      // trailing punctuation/quotes on a path named in a prompt. Clean before
      // handing off so the hook and the extractor agree on the ref string.
      args.push('--ref', await stripPathNoise(ref));
    }
    let out = null;
    try {
      out = await runExtractorAsync(args);
      extractorJson = JSON.parse(out);
    } catch (err) {
      // Bounded diagnostic: the head of whatever the extractor emitted (if
      // anything) plus the failure reason. Never the whole payload.
      const head = typeof out === 'string' && out ? `; output head: ${out.slice(0, 200)}` : '';
      process.stderr.write(`vision-router: extractor call skipped (${err?.message ?? err})${head}\n`);
      // BUG-C23-07: a failed extractor call abandons the configured vision hint —
      // announce the degrade (SPEC §8(ii)); fail-open posture kept.
      try {
        process.stdout.write(`${JSON.stringify({
          systemMessage: `UKit vision-router: image extractor call failed (${String(err?.message ?? err).slice(0, 150)}) — vision routing hint skipped this turn.`,
        })}\n`);
      } catch {}
    }
  } catch {
    // Missing extractor is a normal fail-open condition.
  }

  // TASK-006 contract: in --mark-pending --json mode `images[]` is the
  // MATERIALIZED-ONLY shape and stays empty; armed markers live in
  // `pendingMarkers[]` with `{path, sha, bytes: 0, source, ref}`. The hook
  // keys its armed/not-armed decision off `pendingMarkers[]`, never off
  // `images[]` — the latter would silently report zero armed for the
  // mark-pending path that is the entire point of this hook.
  const pendingMarkers = Array.isArray(extractorJson?.pendingMarkers)
    ? extractorJson.pendingMarkers
    : [];
  // Additive (SPEC FR-M5-001 §7/§8): a currently-named input whose marker already
  // existed is NOT newly armed, so it must not drive the NEW hint. It is still a
  // KNOWN local ref, so it must not fall through to the unresolved-path advisory
  // either. Absent (older extractor) degrades to [], i.e. today's behavior.
  const alreadyPending = Array.isArray(extractorJson?.alreadyPending)
    ? extractorJson.alreadyPending
    : [];
  const analyzed = Array.isArray(extractorJson?.alreadyAnalyzed) ? extractorJson.alreadyAnalyzed : [];
  const sessionId = typeof extractorJson?.sessionId === 'string' && extractorJson.sessionId
    ? extractorJson.sessionId
    : '';
  const armedCount = pendingMarkers.length;
  const armedRefs = new Set(
    pendingMarkers.filter((m) => typeof m?.ref === 'string').map((m) => m.ref)
  );
  const pendingRefs = new Set(
    alreadyPending.filter((m) => typeof m?.ref === 'string').map((m) => m.ref)
  );
  const analyzedRefs = new Set(analyzed.filter((a) => typeof a?.ref === 'string').map((a) => a.ref));
  // Compare the CLEANED ref (what was handed to the extractor via --ref), not the raw
  // regex match: `"/x/shot.png".` never equals the extractor's `/x/shot.png`.
  const cleanedLocal = [];
  for (const m of localMatches) cleanedLocal.push([m, (await stripPathNoise(m)).trim()]);
  const unresolvedLocal = cleanedLocal
    .filter(([m, c]) => !armedRefs.has(c) && !armedRefs.has(m.trim())
      && !pendingRefs.has(c) && !pendingRefs.has(m.trim())
      && !analyzedRefs.has(c) && !analyzedRefs.has(m.trim()))
    .map(([m]) => m);
  const cases = [];
  if (pendingMarkers.some((m) => !m?.source)) cases.push('pasted image');
  if (pendingMarkers.some((m) => m?.source === 'path')) cases.push('local file path');
  if (pendingMarkers.some((m) => m?.source === 'url')) cases.push('image URL');

  if (armedCount === 0) {
    // No NEW markers. Only speak up when a named path never resolved at all —
    // an already-analyzed mention is a closed case and stays silent.
    if (unresolvedLocal.length > 0) {
      const lines = [
        `UKIT VISION ROUTE — named image path did not resolve from the project root (${unresolvedLocal[0]}).`,
        'Nothing was armed for analysis. Resolve the real path or drop the reference;',
        'never guess at the contents of an image you cannot read.',
      ];
      process.stdout.write(`${lines.join('\n')}\n`);
    }
    process.exit(0);
    return;
  }

  // Forward the parent transcript path so step 1 below targets the parent
  // transcript, NOT whatever transcript happens to live in the parent's
  // session dir after a subagent spawn (which is empty and silently zero).
  // No path here ever came from `pendingMarkers[].path` — that field is a
  // pending-<sha>.json marker receipt and must never reach the hint.
  const transcriptPath = typeof payload?.transcript_path === 'string' && payload.transcript_path.trim()
    ? payload.transcript_path.trim()
    : '';
  const materializeArgv = ['node', '.claude/ukit/index/extract-image.mjs', '--json'];
  if (transcriptPath) {
    materializeArgv.push('--session', transcriptPath);
  }
  const materializeCmd = materializeArgv
    .map((tok) => (/[\s'"\\$`]/.test(tok) ? `'${tok.replace(/'/g, `'\\''`)}'` : tok))
    .join(' ');

  // Only unicMode true or null reach here. Resolve the gateway advisory ONCE
  // here so the hint can pick a lane-aware shape. Missing `aliasAvailable`
  // (older gateway) keeps today's behavior; strict `aliasAvailable === false`
  // forces the native-read fallback rather than dispatching a specialist that
  // the gateway itself says is unavailable.
  let gatewayResult = null;
  if (unicMode === true) {
    try {
      const gatewayPath = path.join(projectRoot, '.claude', 'ukit', 'index', 'unic-gateway.mjs');
      const mod = await import(pathToFileURL(gatewayPath).href);
      if (typeof mod.detectUnicGateway === 'function') {
        gatewayResult = mod.detectUnicGateway({ rootDir: projectRoot });
      }
    } catch {
      gatewayResult = null;
    }
  }
  const aliasAvailable = gatewayResult?.aliasAvailable;
  const laneUnavailable = aliasAvailable === false;

  if (laneUnavailable) {
    // Lane cannot be honored — say so, prefer native read, do NOT instruct
    // dispatching the analyst (a forced dispatch to a model the gateway
    // itself reports as unavailable is the failure mode that closed the
    // vision lane in the field).
    const lines = [
      `UKIT VISION ROUTE — new image input detected (${cases.join(', ')}).`,
      'Vision lane unavailable (unic-vision alias is not in the gateway catalog).',
      'Read the image directly with your VERIFIED native vision — do NOT dispatch',
      `ukit-vision-analyst: the gateway reports the alias as unavailable, and a`,
      'forced dispatch would fail at the provider.',
      '',
      `Materialize with: ${materializeCmd}`,
      'Then Read each ABSOLUTE path in images[].path as text (subagents do NOT',
      `inherit image blocks; they can only Read files). For pasted images the`,
      `--session arg above is required — without it the extractor picks the`,
      'newest transcript in the session dir, which after a subagent spawn is',
      'the empty subagent transcript.',
    ];
    if (sessionId) {
      lines.push(`Markers armed under sessionId: ${sessionId}; receipts land as analyzed-<sha>.json.`);
    }
    process.stdout.write(`${lines.join('\n')}\n`);
    process.exit(0);
    return;
  }

  // Lane honored (or unverified — missing aliasAvailable defaults to today's
  // dispatch). NATIVE-FIRST ordering (2026-09-11): field evidence showed
  // specialist dispatches landing on gateways/backends that could not return
  // the image through the Read tool_result (STATUS: WRONG_MODEL, self-reported
  // unic-lite / glm-5-turbo) while the parent — usually a Claude lane — could
  // have read the image itself. So the hint verifies the parent's own vision
  // FIRST by reading the materialized file, dispatches the specialist only as
  // a fallback, and defines a fallback when the specialist fails anyway —
  // an image must never end up unread just because one lane failed.
  const unicNote = (unicMode === true && gatewayResult?.visionModel)
    ? `  (UNIC gateway active — ${gatewayResult.visionModel} routes through it.)`
    : '';

  const lines = [
    `UKIT VISION ROUTE — new image input detected (${cases.join(', ')}).`,
    'Advisory: never guess at image contents. Verify a real reader before relying on them:',
    `  1. ${materializeCmd}`,
    '     Materialize to disk (--session targets the PARENT transcript, so a subagent',
    '     spawn cannot drop the image).',
    '  2. Read each ABSOLUTE path in images[].path YOURSELF, in the main session. If',
    '     the image actually arrives you have VERIFIED native vision: analyse it and',
    '     write receipts (analyzed-<sha>.json; sha/sessionId from the extractor output;',
    '     model = your actual model). No dispatch.',
    '  3. Only if your own Read shows no image: Agent(subagent_type: "ukit-vision-analyst")',
    '     [model: unic-vision] — send paths as TEXT (subagents do NOT inherit image',
    '     blocks) plus the task envelope: original prompt, visual question, goal.',
    '  4. Specialist answers WRONG_MODEL or NO_IMAGE → do not leave the image unread:',
    '     re-Read yourself; for a pasted image you can see directly, analyse from your',
    '     own view. No reader can see it → say so plainly, never fabricate.',
  ];
  if (sessionId) {
    lines.push(`  Markers armed under sessionId: ${sessionId} (receipts: analyzed-<sha>.json).`);
  }
  if (pendingMarkers.some((m) => m?.source === 'url')) {
    lines.push('  Image URL detected: ukit-vision-analyst downloads it with Bash into');
    lines.push('  .ukit/storage/cache/vision/, then Reads the downloaded file.');
  }
  if (unicNote) lines.push(unicNote);

  process.stdout.write(`${lines.join('\n')}\n`);
  process.exit(0);
})().catch((err) => {
  process.stderr.write(`vision-router: unexpected error (${err?.message ?? err})\n`);
  // BUG-C23-07: a crashed vision router abandons configured advisory work —
  // announce the degrade (SPEC §8(ii)); fail-open posture kept.
  try {
    process.stdout.write(`${JSON.stringify({
      systemMessage: `UKit vision-router crashed (${String(err?.message ?? err).slice(0, 200)}) — vision routing hint skipped this turn.`,
    })}\n`);
  } catch {}
  process.exit(0);
});
NODE

exit 0
