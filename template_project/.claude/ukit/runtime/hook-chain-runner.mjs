#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
// TASK-016: children run through the process-tree runner instead of bare
// spawnSync — a timed-out child is TERM→KILLed as a whole POSIX process group,
// so a bash wrapper can no longer orphan the Node grandchildren it spawned.
import { runHookProcess, resolveHookCommand, SPAWN_UNAVAILABLE_CODES } from './hook-process.mjs';
// Repeated identical blocks (a model respawning an agent into the same refusal) get a
// "stop and report verbatim" directive appended. Advisory + fail-open; see block-breaker.mjs.
// Loaded dynamically so a partially-updated runtime (module missing) degrades to "no advice"
// instead of crashing the whole fail-closed chain on a static-import error.
let adviseOnBlock = () => '';
let recordAllowedSuccess = () => 0;
try { ({ adviseOnBlock, recordAllowedSuccess } = await import('./block-breaker.mjs')); } catch { /* advisory only */ }
// TASK-019: chain rows and direct-hook rows share one versioned schema and one
// append API (hook-telemetry.mjs) — including safeName for session files.
import { capPromptInjection, DEFAULT_MAX_PROMPT_INJECTION_CHARS } from './prompt-injection-cap.mjs';
import { appendTelemetryRow, recordHookTiming, TELEMETRY_VERSION } from './hook-telemetry.mjs';
// V5-19: trace/span identity per hook step (cheap: mission pointer read, no recorder).
import { createHookTrace } from './hook-span.mjs';
// TASK-018 review fix round 1: the chain budget is resolved by ONE shared module
// so the runner's inner deadline and the bridge's outer pi.exec timeout can never
// disagree. Kept as a per-run resolution (not module constants) so an operator's
// env change is honored without a reimport.
import {
  resolveChainBaseBudgetMs,
  resolveChainBudgetMs,
  resolveChainCeilingMs,
  resolveChainChildBudgetMs,
} from './hook-chain-budget.mjs';

const FAIL_CLOSED_SCRIPTS = new Set([
  'protect-files.sh',
  'stale-spec-guard.sh',
  'handoff-model-guard.sh',
  'context-hardcap-gate.sh',
  'block-dangerous.sh',
  // TASK-001 (SPEC §FR-002): in-proc module steps join the fail-closed registry.
  // The runner's static set is authoritative for .mjs steps — an import that
  // never finishes cannot declare `hookFailClosed`. Basenames only; the `:N`
  // suffix is stripped before lookup by the same parser used for .sh args.
  'sensitive-data-guard.mjs',
  'block-dangerous.mjs',
  'security-batch-guard.mjs',
  'context-hardcap-gate.mjs',
  'handoff-model-guard.mjs',
  'stale-spec-guard.mjs',
  'protect-files.mjs',
]);

const MAX_BUFFER_BYTES = 2 * 1024 * 1024;

// C97 (SPEC §FR-002): bound for replaying a triggering step's already-captured
// stderr diagnostic in the skippedFailClosed verdict. Large enough for real
// causes, small enough that a flooded capture cannot drown the skipped-gate
// notice. The excerpt is cut at a UTF-8 code-point boundary so the emitted
// diagnostic is always valid UTF-8.
const CAUSE_EXCERPT_MAX_BYTES = 4096;

function boundedUtf8Excerpt(text, maxBytes = CAUSE_EXCERPT_MAX_BYTES) {
  const buf = Buffer.from(String(text ?? ''), 'utf8');
  if (buf.length <= maxBytes) return { text: buf.toString('utf8'), truncated: false };
  let end = maxBytes;
  // Back off over UTF-8 continuation bytes (0b10xxxxxx) so the cut never
  // splits a code point.
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  return { text: buf.subarray(0, end).toString('utf8'), truncated: true };
}

// TASK-234 review fix (critical): stdin staging must be bounded. The old
// `fs.readFileSync(0)` blocked until the producer closed the pipe — a stalled
// producer held the runner until the settings timeout SIGKILLed it, so every
// fail-closed gate in the chain silently failed OPEN (no verdict emitted).
// Bound the read: at most MAX_STDIN_BYTES and at most STDIN_STAGE_MS, then
// mark the payload degraded so children see the same truncated-input contract
// hook-input.sh gives them (UKIT_INPUT_TRUNCATED=1 → fail-closed gates deny).
const MAX_STDIN_BYTES = 2 * 1024 * 1024;
// A typo'd/non-positive env value must fall back: NaN/negative made setTimeout fire at once, so every
// stdin read was cut to nothing and fail-closed gates denied every call.
function positiveEnvMs(name, fallback) {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}
const STDIN_STAGE_MS = positiveEnvMs('UKIT_HOOK_STDIN_STAGE_MS', 2000);

async function readStdinBounded() {
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;
    const finish = (truncated) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      process.stdin.removeAllListeners();
      process.stdin.unref?.();
      // A UTF-8 BOM (some Windows pipes prepend one) is not part of the JSON document.
      resolve({ text: Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''), truncated });
    };
    const timer = setTimeout(() => finish(true), STDIN_STAGE_MS);
    process.stdin.on('data', (chunk) => {
      chunks.push(chunk);
      bytes += chunk.length;
      if (bytes > MAX_STDIN_BYTES) finish(true);
    });
    process.stdin.on('end', () => finish(false));
    process.stdin.on('error', () => finish(true));
    process.stdin.resume();
  });
}

// TASK-018 failure taxonomy (chain level; distinct from hook-process.mjs's
// process-level kinds). Overflow, timeout, signal, and exit-code failures are
// distinct values so downstream consumers never have to guess:
//   'ok'               — child exited 0 on its own
//   'exit-code'        — child exited non-zero on its own (a verdict, possibly a block)
//   'output-overflow'  — captured output exceeded maxBuffer; the tree was culled
//   'timeout'          — this runner killed the child at its deadline
//   'signal'           — the child died from a signal this runner did not send
//   'error'            — the child never spawned (ENOENT and friends)
//   'budget-exhausted' — the script never ran: the chain total budget was spent
//   'spawn-unavailable' — win32 bash launcher not found or could not start the .sh script (no process ran); warned, never blocks
function chainFailureKind(processResult) {
  switch (processResult?.failureKind) {
    case 'overflow':
      return 'output-overflow';
    case 'deadline':
      return 'timeout';
    case 'signal':
      return 'signal';
    case 'error':
      return 'error';
    default:
      return (processResult?.code ?? 1) === 0 ? 'ok' : 'exit-code';
  }
}

// Micro-fix #6: Claude Code parses a hook's stdout as ONE JSON document. Several chain steps
// (post-edit-verify, record-execution, task-watchdog on PostToolUse:Edit) each emit their own
// `{"systemMessage":…}` object, and plain concatenation yields two documents back to back —
// "Hook output looks like a JSON object but is not valid JSON". When EVERY byte of the replayed
// stdout is a sequence of top-level JSON objects, merge them into one (serialised with
// JSON.stringify, never string-spliced). Anything else — plain-text context, a lone document,
// unparseable text — is returned untouched, so the block/allow policy and context replay are
// unchanged. Merge rules: systemMessage values join with "\n"; `continue:false` and
// `decision:"block"` (with its reason) are sticky; any other key: the later step wins.
// Events whose context-only hookSpecificOutput (additionalContext, no decision) is advisory: it merges with the
// other steps' output and never owns the verdict. UserPromptSubmit joined in v5 — mission-capture's per-prompt
// context would otherwise swallow the skill router's plain-text route lines.
const CONTEXT_EVENTS = new Set(['PostToolUse', 'UserPromptSubmit']);

function splitTopLevelJsonObjects(text) {
  const docs = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    while (i < n && /\s/.test(text[i])) i += 1;
    if (i >= n) break;
    if (text[i] !== '{') return null;
    let depth = 0;
    let inString = false;
    let escaped = false;
    let end = -1;
    for (let j = i; j < n; j += 1) {
      const ch = text[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}') {
        depth -= 1;
        if (depth === 0) { end = j; break; }
      }
    }
    if (end < 0) return null;
    let parsed;
    try { parsed = JSON.parse(text.slice(i, end + 1)); } catch { return null; }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    docs.push(parsed);
    i = end + 1;
  }
  return docs;
}

function coalesceJsonStdout(text) {
  if (typeof text !== 'string' || text.length === 0) return text;
  const split = splitTopLevelJsonObjects(text);
  // Mixed stream: single-line JSON documents plus plain text lines. Only when every
  // JSON line is PostToolUse context-only (and at least one exists) is the text folded
  // into the document's additionalContext; anything else (deny + log line) stays byte-exact.
  let plain = [];
  let docs = split;
  if (!split) {
    docs = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      let obj = null;
      if (line.trimStart().startsWith('{')) { try { obj = JSON.parse(line); } catch { obj = null; } }
      if (obj && typeof obj === 'object' && !Array.isArray(obj)) docs.push(obj); else plain.push(line.trim());
    }
    // A pretty-printed JSON fragment is not a log line: leave the stream untouched.
    // Bracketed log prefixes such as "[ukit-safe-patch] OK" stay plain text.
    if (plain.some((l) => /^[{}[\]],?$/.test(l) || l.startsWith('{') || /^"[^"]*"\s*(:|,?$)/.test(l))) return text;
    const verdictFree = (d) => !('decision' in d) && d.continue !== false && !('stopReason' in d)
      && (!d.hookSpecificOutput || (CONTEXT_EVENTS.has(d.hookSpecificOutput.hookEventName)
        && !('permissionDecision' in d.hookSpecificOutput) && !('decision' in d.hookSpecificOutput)));
    if (!plain.length || !docs.some((d) => d.hookSpecificOutput) || !docs.every(verdictFree)) return text;
  }
  if (!docs || (docs.length < 2 && !plain.length)) return text;
  const merged = {};
  const messages = [];
  for (const d of docs) {
    for (const [key, value] of Object.entries(d)) {
      if (key === 'systemMessage') {
        if (typeof value === 'string' && value) messages.push(value);
        continue;
      }
      if (key === 'hookSpecificOutput' && value && typeof value === 'object' && merged.hookSpecificOutput
        && typeof merged.hookSpecificOutput === 'object') {
        // Two steps may each carry context: join with a newline, never let the later win.
        const prev = merged.hookSpecificOutput;
        const joined = [prev.additionalContext, value.additionalContext].filter((t) => typeof t === 'string' && t);
        merged.hookSpecificOutput = { ...prev, ...value, ...(joined.length ? { additionalContext: joined.join('\n') } : {}) };
        continue;
      }
      if (key === 'continue' && merged.continue === false) continue;
      if (key === 'decision' && merged.decision === 'block') continue;
      if (key === 'reason' && merged.decision === 'block' && d.decision !== 'block') continue;
      merged[key] = value;
    }
  }
  if (plain.length) {
    // Plain lines are trimmed and placed before the documents' context (original order/indentation not preserved).
    const h = merged.hookSpecificOutput;
    h.additionalContext = [...plain, h.additionalContext].filter((t) => typeof t === 'string' && t).join('\n');
  }
  if (messages.length) merged.systemMessage = messages.join('\n');
  return `${JSON.stringify(merged)}\n`;
}

function readPromptInjectionCap(projectRoot) {
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(projectRoot, '.ukit', 'storage', 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
    const n = Number(cfg?.compact?.maxPromptInjectionChars);
    return Number.isFinite(n) && n > 0 ? n : DEFAULT_MAX_PROMPT_INJECTION_CHARS;
  } catch { return DEFAULT_MAX_PROMPT_INJECTION_CHARS; }
}

function promptProjectRoot(payload, firstScriptArg) {
  const first = firstScriptArg ? parseScriptArg(firstScriptArg).scriptPath : '';
  return first ? path.resolve(path.dirname(first), '../..') : (payload.cwd || process.cwd());
}

// Text given once per context epoch (epoch-once.mjs) is marked by the steps as they write it; when the cap below then
// cuts the prompt context, that text did not reach the model whole, so the marks of this run are taken back.
async function snapshotPromptMarks(payloadText, firstScriptArg) {
  try {
    if (!payloadText?.includes('UserPromptSubmit')) return null;
    const payload = JSON.parse(payloadText);
    if (payload?.hook_event_name !== 'UserPromptSubmit') return null;
    const epoch = await import(new URL('./epoch-once.mjs', import.meta.url).href);
    const snapshot = epoch.snapshotGiven(promptProjectRoot(payload, firstScriptArg), payload.session_id ?? payload.sessionId);
    return snapshot ? { epoch, snapshot } : null;
  } catch { return null; }
}

function capPromptOutput(out, payloadText, firstScriptArg, marks = null) {
  try {
    const payload = JSON.parse(payloadText || '{}');
    if (payload?.hook_event_name !== 'UserPromptSubmit') return out;
    const capped = capPromptInjection(out, readPromptInjectionCap(promptProjectRoot(payload, firstScriptArg)));
    if (capped !== out && marks) marks.epoch.restoreGiven(marks.snapshot);
    return capped;
  } catch { return out; }
}

// B1 (TASK-001, SPEC §FR-001): a child that emits a `hookSpecificOutput`
// permission decision owns the verdict. `hookSpecificOutput` alone is NOT
// enough — a child killed mid-write can carry the marker in a truncated
// capture, and calling that a decision would exempt a genuinely-skipped gate
// from the fail-closed verdict. A real decision is a clean exit-0 verdict.
// WP-C: behaviour is exactly as at HEAD (any clean marker-carrying entry owns
// stdout) except for ONE shape: stdout whose every document parses and is a
// PostToolUse context-only `hookSpecificOutput` (additionalContext, no
// permissionDecision/decision). That is advisory context, not a verdict, and
// must merge with other steps' output instead of ending the chain.
function isPostToolUseContextOnly(stdout) {
  const docs = typeof stdout === 'string' ? splitTopLevelJsonObjects(stdout) : null;
  return Boolean(docs) && docs.length > 0 && docs.every((d) => {
    const h = d?.hookSpecificOutput;
    return h && typeof h === 'object' && CONTEXT_EVENTS.has(h.hookEventName)
      && !('permissionDecision' in h) && !('decision' in h)
      && !('decision' in d) && d.continue !== false && !('stopReason' in d);
  });
}

function emitsPermissionDecision(entry) {
  return Boolean(entry)
    && !entry.killed
    && entry.code === 0
    && entry.failureKind === 'ok'
    && typeof entry.stdout === 'string'
    && entry.stdout.includes('"hookSpecificOutput"')
    && !isPostToolUseContextOnly(entry.stdout);
}

// Emit-time owner lookup: HEAD's loose marker lookup, skipping only a CLEAN
// PostToolUse context-only entry; unclean marker-carrying entries stay candidates.
function isDecisionOwnerCandidate(r) {
  if (!r || typeof r.stdout !== 'string' || !r.stdout.includes('"hookSpecificOutput"')) return false;
  const clean = !r.killed && r.code === 0 && r.failureKind === 'ok';
  return !(clean && isPostToolUseContextOnly(r.stdout));
}

function recordTiming(projectRoot, payload, timing) {
  // Timing telemetry is advisory and must never delay or block a tool call;
  // appendTelemetryRow carries the same posture (and the per-session cap).
  appendTelemetryRow(projectRoot, payload?.session_id, timing);
}
// TASK-234: a script arg may carry a per-script timeout suffix `<path>:<seconds>`
// so consolidated settings.json chains keep each hook's original settings.json
// `timeout` instead of sharing one child budget. The suffix is stripped before
// the path is used; absent → resolveChainChildBudgetMs() fallback, unchanged.
// A `:0` or negative suffix is rejected (falls back) — zero would mean "no
// budget", which silently disables the deadline; that is never a valid hook
// contract.
// TASK-001 (C8 / SPEC §FR-006): "rejected silently" was the bug. A `:0`/`: -1`
// typo used to leave the suffix on the path, so the child never spawned and the
// hook silently vanished from the chain. It now warns (never hard-fails — a
// config typo must not block every tool call in a fail-closed chain) and runs
// the script under the DEFAULT child budget.
const TIMEOUT_SUFFIX_RE = /^(.*):(-?\d+(?:\.\d+)?)$/;

// The ONE suffix stripper. Identity checks that need a script's declared name
// (fail-closed lookups, skipped-gate reporting) go through it too: a `:-1` arg
// must not look like an advisory script there while `parseScriptArg` already
// normalized it to a gate for execution.
function stripTimeoutSuffix(arg) {
  const match = TIMEOUT_SUFFIX_RE.exec(String(arg ?? ''));
  return match ? match[1] : String(arg ?? '');
}

function failClosedName(arg) {
  return path.basename(stripTimeoutSuffix(arg));
}

function parseScriptArg(arg) {
  const suffix = TIMEOUT_SUFFIX_RE.exec(String(arg ?? ''));
  if (!suffix) return { scriptPath: arg, timeoutMs: null };
  const seconds = Number(suffix[2]);
  if (!Number.isFinite(seconds) || seconds <= 0) {
    process.stderr.write(
      `[ukit] ignoring invalid timeout suffix "${arg}" — using default child budget\n`,
    );
    return { scriptPath: suffix[1], timeoutMs: null };
  }
  return { scriptPath: suffix[1], timeoutMs: Math.round(seconds * 1000) };
}

// TASK-001 (SPEC §FR-001, §8): a chain arg ending in `.mjs` is an IN-PROC step —
// `await import()` + `mod.runHook(ctx)` instead of a spawned child. The result
// is shaped like a hook-process result so `chainFailureKind` and the results[]
// entry stay identical: throw → failureKind 'error'; deadline → 'deadline' →
// 'timeout'. The deadline is enforced by Promise.race + AbortSignal; the
// rejection race keeps running in the background (in-proc code cannot be
// SIGKILLed) but its late return value is discarded.
// FR-004: warning for a step whose win32 bash launcher never started. Single
// Windows fixText — this classification is unreachable off win32 (`viaBash`).
const SPAWN_UNAVAILABLE_FIX =
  'Fix: install Git for Windows (https://git-scm.com/download/win) or set UKIT_BASH_BIN to the full path of bash.exe.';

function spawnUnavailableWarning(scriptName, cause) {
  const gateText = FAIL_CLOSED_SCRIPTS.has(scriptName)
    ? 'fail-closed gate NOT enforced'
    : 'advisory hook skipped';
  return `UKit WARNING: hook ${scriptName} could not be launched (${cause}) and was SKIPPED — ${gateText}. ${SPAWN_UNAVAILABLE_FIX}\n`;
}

// Session start on a win32 machine without bash: every step still warns on stderr, but the context text owns
// stdout, so the user saw nothing. One short message per session says what is off and how to fix it.
const NO_BASH_NOTICE = 'UKit: bash was not found, so the skill and vision routers, context-window guard, after-edit checks, task watchdog, Stop completion gate, compaction and handoff restore, bash output pruning and session memory are off (PROJECT_IMPORTANT.md and the command safety blocks still work). '
  + `${SPAWN_UNAVAILABLE_FIX} Then restart the session.`;
const RULES_STEP = 'project-important.mjs';
const NO_RULES_STEP_NOTICE = `UKit: .claude/hooks/${RULES_STEP} is missing, so PROJECT_IMPORTANT.md was not loaded into this session. Run \`ukit install\`, then restart the session.`;
const NOTICE_MARKER_LIMIT = 20;

// The settings name the owner-rules step, the project has rules, and the step's file is gone.
function rulesStepMissing(scriptPaths) {
  return scriptPaths.map((p) => parseScriptArg(p).scriptPath).some((file) => path.basename(file) === RULES_STEP
    && !fs.existsSync(file) && fs.existsSync(path.resolve(path.dirname(file), '../..', 'PROJECT_IMPORTANT.md')));
}

// SessionStart fires again on resume and compact: remember which sessions were told. Any fault means "tell".
function noticeDue(projectRoot, sessionId, name) {
  if (!sessionId) return true;
  const marker = path.join(projectRoot, '.ukit', 'storage', 'cache', `${name}.json`);
  let told = [];
  try { told = JSON.parse(fs.readFileSync(marker, 'utf8')); } catch { /* first time */ }
  if (!Array.isArray(told)) told = [];
  if (told.includes(sessionId)) return false;
  try {
    fs.mkdirSync(path.dirname(marker), { recursive: true });
    fs.writeFileSync(marker, JSON.stringify([...told, sessionId].slice(-NOTICE_MARKER_LIMIT)));
  } catch { /* told again next time */ }
  return true;
}

// The owner's report about constant compaction. It is asked for here, not from a chain step: a step's own message is not
// shown next to the plain context of the others, and Claude Code drops the messages of its compaction events.
async function compactNotice(projectRoot, payload, scriptPaths) {
  // Session start runs two chains at once; the one with the owner rules asks, so the report comes once.
  if (payload.agent_id || !scriptPaths.some((p) => path.basename(parseScriptArg(p).scriptPath) === RULES_STEP)) return [];
  try {
    const { ownerNotice } = await import('./compact-report.mjs');
    const text = await ownerNotice({ projectRoot, sessionId: payload.session_id, transcriptPath: payload.transcript_path });
    return text ? [text] : [];
  } catch { return []; }
}

// Claude Code shows `systemMessage` only when stdout is one JSON document, so the plain context moves into
// additionalContext byte for byte; a step's own one-line JSON message or context is folded in. The owner-rules
// step is never read as JSON: every line of it is the owner's text, whatever it looks like.
const OWNER_TEXT_STEPS = new Set(['project-important.mjs', 'project-important.sh']);

function withSystemMessage(results, message) {
  const messages = [];
  const contexts = [];
  for (const { scriptName, stdout } of results) {
    if (!stdout) continue;
    const plain = [];
    for (const line of OWNER_TEXT_STEPS.has(scriptName) ? [stdout] : stdout.split('\n')) {
      let doc = null;
      if (!OWNER_TEXT_STEPS.has(scriptName) && line.startsWith('{')) { try { doc = JSON.parse(line); } catch { doc = null; } }
      const hso = doc?.hookSpecificOutput;
      const foldable = doc && Object.keys(doc).every((k) => k === 'systemMessage' || k === 'hookSpecificOutput')
        && (!hso || Object.keys(hso).every((k) => k === 'hookEventName' || k === 'additionalContext'));
      if (!foldable) { plain.push(line); continue; }
      if (doc.systemMessage) messages.push(doc.systemMessage);
      if (hso?.additionalContext) plain.push(hso.additionalContext);
    }
    const text = plain.join('\n').replace(/\n+$/, '');
    if (text) contexts.push(text);
  }
  const additionalContext = contexts.join('\n');
  return `${JSON.stringify({
    systemMessage: [...messages, message].join('\n'),
    ...(additionalContext ? { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext } } : {}),
  })}\n`;
}

// A PreToolUse refusal is said twice: exit 2 with the reason on stderr, and a JSON deny on stdout. Claude Code
// reads stderr on exit 2 and the JSON on exit 0, so the call stays blocked when the shell replaces the status
// (sh runs the shipped `exit $LastExitCode` with an inherited variable of that name, e.g. LastExitCode=0).
function isPreToolUse(payloadText) {
  try { return JSON.parse(payloadText || '{}').hook_event_name === 'PreToolUse'; } catch { return false; }
}

// The refusing step's own stdout is read, not the joined output: an earlier step's plain text would stop it parsing.
// `step` is null when no single step refused (a fail-closed gate never ran); the joined output is read then.
function denyDocument(printed, told, step) {
  let own = null;
  for (const text of [step?.stdout, printed]) {
    try { own = JSON.parse(text); break; } catch { own = null; }
  }
  const said = own?.hookSpecificOutput?.permissionDecisionReason || own?.reason || own?.systemMessage;
  // a step with no stderr gave its reason in that JSON; what UKit adds comes after it
  const reason = (step && !step.stderr ? [said, told.trim()].filter(Boolean).join('\n') : told.trim() || said)
    || 'UKit blocked this call (exit 2).';
  return JSON.stringify({
    ...(typeof own?.systemMessage === 'string' ? { systemMessage: own.systemMessage } : {}),
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
  });
}

// The refusal for a payload that could not be read: a prompt is refused with the top-level `decision: block` that
// UserPromptSubmit reads (a PreToolUse-shaped deny there is no refusal, so the unscanned prompt went through).
// The event comes from the cut-off text itself, else from the chain (only prompt chains carry the prompt routers).
function refusalVerdict(payloadText, scriptPaths, reason) {
  const named = /"hook_event_name"\s*:\s*"([A-Za-z]+)"/.exec(String(payloadText || '').slice(0, 65536))?.[1];
  const prompt = named ? named === 'UserPromptSubmit'
    : scriptPaths.some((p) => /(?:skill-router|mission-capture|vision-router)\.(?:sh|mjs)/.test(String(p)));
  return JSON.stringify(prompt ? { decision: 'block', reason }
    : { hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
}

async function runModuleStep({ scriptPath, payload, payloadText, projectRoot, env, deadlineMs }) {
  const controller = new AbortController();
  let timer;
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => {
      controller.abort();
      resolve({ failureKind: 'deadline' });
    }, Math.max(1, deadlineMs));
  });
  const invoke = (async () => {
    // FR-001: module-level self-deadlines that call process.exit must never arm
    // inside the runner — scrub the env var before the import executes module
    // top-level code AND from the ctx.env the step inspects. The deadline is
    // passed explicitly via ctx.deadlineMs/ctx.signal.
    const scrubbed = 'UKIT_HOOK_DEADLINE_MS' in process.env
      ? process.env.UKIT_HOOK_DEADLINE_MS : undefined;
    delete process.env.UKIT_HOOK_DEADLINE_MS;
    try {
      const mod = await import(pathToFileURL(scriptPath).href);
      const childEnv = { ...env };
      delete childEnv.UKIT_HOOK_DEADLINE_MS;
      const out = await mod.runHook({
        payload,
        payloadText,
        projectRoot,
        env: childEnv,
        deadlineMs,
        signal: controller.signal,
      });
      return {
        code: Number.isFinite(out?.code) ? out.code : 1,
        stdout: typeof out?.stdout === 'string' ? out.stdout : '',
        stderr: typeof out?.stderr === 'string' ? out.stderr : '',
      };
    } finally {
      // Skip the restore once this step was aborted: the race already returned,
      // so this finally can run while the NEXT step is mid-import — restoring
      // the var then would arm that module's top-level self-deadline inside the
      // runner. Every step re-scrubs before its own import, so leaking the
      // deletion is safe.
      if (scrubbed !== undefined && !controller.signal.aborted) {
        process.env.UKIT_HOOK_DEADLINE_MS = scrubbed;
      }
    }
  })();
  try {
    return await Promise.race([invoke, timeout]);
  } catch (error) {
    return { failureKind: 'error', stderr: error?.message || String(error) };
  } finally {
    clearTimeout(timer);
  }
}

// The two steps left out would speak for bash: allow the command, or rewrite what it printed.
const BASH_ONLY_STEPS = new Set(['auto-allow-bash.mjs', 'compress-output.mjs']);

async function asShellPayload(payloadText, scriptPaths) {
  let payload;
  try { payload = JSON.parse(payloadText); } catch { return { payloadText, scriptPaths }; }
  if (payload?.tool_name !== 'PowerShell') return { payloadText, scriptPaths };
  let read;
  try {
    read = (await import('./shell-tools.mjs')).shellPayload(payload);
  } catch {
    // without the reader the guards still judge the command text itself
    read = { ...payload, tool_name: 'Bash', ukit_shell: 'PowerShell' };
  }
  return { payloadText: JSON.stringify(read), scriptPaths: scriptPaths.filter((p) => !BASH_ONLY_STEPS.has(path.basename(parseScriptArg(p).scriptPath))) };
}

async function run(payloadText, scriptArgs, { chainMarker = true, decisionShortCircuit = false, stdinStageMs = null } = {}) {
  const parsedArgs = scriptArgs.map(parseScriptArg);
  const scriptPaths = parsedArgs.map((a) => a.scriptPath);
  const payload = JSON.parse(payloadText || '{}');
  // The omp bridge stamps `ukit_harness` on every payload it builds. pi.exec drops its environment
  // option and the host's spawn inherits the launch-time snapshot, so a runtime process.env write in
  // the bridge never reaches hook children (live: omp ledger harness 'claude-code', main tier read
  // from .claude/settings.json). Setting it here covers this runner, its in-proc .mjs steps and the
  // .sh children (stepEnv spreads process.env).
  if (typeof payload?.ukit_harness === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(payload.ukit_harness)) {
    process.env.UKIT_HARNESS = payload.ukit_harness;
  }
  const firstScript = scriptPaths[0] || '';
  const projectRoot = firstScript
    ? path.resolve(path.dirname(firstScript), '../..')
    : (payload.cwd || process.cwd());
  const startedAt = Date.now();
  // The chain budget must always be able to run EVERY child at its full per-child
  // budget — a fixed total silently starves later scripts once a chain grows
  // (UserPromptSubmit now carries 4 hooks). The floor keeps short chains at 10s,
  // and TASK-018's explicit ceiling stops the per-chain growth from running away.
  // Resolved per run (not at import) so an env change takes effect immediately.
  const defaultChildBudgetMs = resolveChainChildBudgetMs();
  const childBudgetsMs = parsedArgs.map((a) => a.timeoutMs ?? defaultChildBudgetMs);
  // TASK-234: with per-script budgets the total must cover the SUM of declared
  // budgets (not count × shared fallback) or a 6-hook Edit chain would be capped
  // below its own scripts' combined timeouts. When EVERY script declares a
  // budget the declared sum IS the inner budget — the count×fallback floor
  // would otherwise exceed the registered outer timeout (PostToolUse Edit|Write:
  // 3×12s=36s inner vs 34s outer → host kills the runner mid-chain). Mixed
  // chains keep the floor so undeclared scripts still get the fallback.
  const declaredTotalMs = childBudgetsMs.reduce((sum, ms) => sum + ms, 0);
  const allDeclared = parsedArgs.every((a) => a.timeoutMs != null);
  // TASK-234 review fix (important): the ceiling bounds FALLBACK-driven growth,
  // never the declared contract — a 52s ceiling clamping a 63s declared sum
  // starves the last fail-closed gate (context-hardcap-gate) and turns a legal
  // edit into a block. Only EXPLICIT `:N` budgets raise the ceiling floor —
  // fallback-filled budgets must not, or bare bridge chains would bypass the
  // ceiling entirely (ompHookBridge TASK-018 pins that bound).
  const explicitDeclaredMs = parsedArgs.reduce((sum, a) => sum + (a.timeoutMs ?? 0), 0);
  const ceilingMs = Math.max(
    resolveChainCeilingMs(),
    resolveChainBaseBudgetMs(),
    explicitDeclaredMs,
  );
  const totalBudgetMs = Math.min(
    allDeclared
      ? declaredTotalMs
      : Math.max(resolveChainBudgetMs(scriptPaths.length), declaredTotalMs),
    ceilingMs,
  );
  const deadline = startedAt + totalBudgetMs;
  let trace = null;
  try { trace = createHookTrace(projectRoot, payload?.session_id); } catch { /* advisory */ }
  const results = [];
  let budgetExhausted = false;
  let decisionEmitted = false;
  for (let scriptIndex = 0; scriptIndex < scriptPaths.length; scriptIndex++) {
    const scriptPath = scriptPaths[scriptIndex];
    const scriptName = path.basename(scriptPath);
    const remainingMs = deadline - Date.now();
    if (remainingMs <= 0) {
      results.push({
        scriptName,
        code: 1,
        stdout: '',
        stderr: `hook chain exceeded its ${totalBudgetMs}ms total budget`,
        failureKind: 'budget-exhausted',
        killed: true,
        elapsedMs: 0,
      });
      budgetExhausted = true;
      break;
    }

    const childStartedAt = Date.now();
    const span = trace ? trace.step() : undefined;
    const stepEnv = {
      ...process.env,
      CLAUDE_PROJECT_DIR: projectRoot,
      // TASK-234: the marker selects the omp structured-decision contract
      // (ask + exit 2). Under --emit-verdict the runner replays the direct
      // Claude contract (deny + exit 0), so children must NOT see it.
      ...(chainMarker ? { UKIT_HOOK_CHAIN_RUNNER: '1' } : {}),
      // BUG-3 (TASK-003): the runner owns hook-latency rows for every chained
      // step (see recordHookTiming below). This marker keeps hook-telemetry.sh
      // unarmed in `.sh` children so they spawn no `--finish` node/sleep.
      // Distinct from UKIT_HOOK_CHAIN_RUNNER, which is withheld under
      // --emit-verdict; this one is set in both modes. Direct invocations
      // (no runner) never see it and stay armed.
      UKIT_HOOK_TELEMETRY_BY_RUNNER: '1',
      // Claude Code shows one hook's output only up to 10,000 characters and a 2,000-character preview beyond it, so
      // the restore step has to know what the steps before it already printed.
      ...(!chainMarker && payload?.hook_event_name === 'SessionStart'
        ? { UKIT_HOOK_CONTEXT_USED: String(results.reduce((sum, r) => sum + r.stdout.length, 0)) } : {}),
    };
    const stepDeadlineMs = Math.min(childBudgetsMs[scriptIndex], remainingMs);
    // TASK-001: `.mjs` args run in-proc via runHook(ctx); `.sh` stays a child
    // process. Both paths share deadline/budget, results[] shape, and break
    // conditions.
    // FR-003/FR-004: non-.mjs steps launch through the resolver (absolute Git
    // Bash on win32 for `.sh`, the script itself everywhere else). `viaBash`
    // is the ONLY thing that can turn a launch failure into spawn-unavailable.
    const launch = scriptPath.endsWith('.mjs')
      ? { command: scriptPath, args: [], viaBash: false }
      : resolveHookCommand(scriptPath);
    const { viaBash } = launch;
    const result = scriptPath.endsWith('.mjs')
      ? await runModuleStep({
          scriptPath,
          payload,
          payloadText,
          projectRoot,
          env: stepEnv,
          deadlineMs: stepDeadlineMs,
        })
      : launch.command === null
        // No bash found on win32: nothing is spawned (never a bare `bash`).
        ? { code: 1, stdout: '', stderr: '', failureKind: 'error', spawnFailed: true, errorCode: null }
        : await runHookProcess({
          command: launch.command,
          deadlineMs: stepDeadlineMs,
          args: launch.args,
          input: payloadText,
          maxBuffer: MAX_BUFFER_BYTES,
          cwd: projectRoot,
          // TASK-223 (HK-401): mark chain-spawned children so their structured
          // permission decisions keep the omp contract (stdout parsed on
          // exit 2). Direct Claude Code invocations carry no marker and exit 0
          // instead — a non-zero exit there discards stdout, killing the
          // decision JSON.
          env: stepEnv,
        });
    const launchFailed = viaBash && (
      launch.command === null
      || (result.spawnFailed === true && SPAWN_UNAVAILABLE_CODES.has(result.errorCode))
    );
    if (launchFailed && scriptName !== 'block-dangerous.sh' && fs.existsSync(scriptPath)) {
      const stepElapsedMs = Date.now() - childStartedAt;
      results.push({
        scriptName,
        code: 0,
        stdout: '',
        stderr: spawnUnavailableWarning(scriptName, launch.command === null ? 'bash.exe not found' : result.errorCode),
        failureKind: 'spawn-unavailable',
        killed: false,
        elapsedMs: stepElapsedMs,
      });
      recordHookTiming({
        projectRoot,
        sessionId: payload?.session_id,
        event: payload?.hook_event_name || null,
        tool: payload?.tool_name || null,
        toolUseId: payload?.tool_use_id || null,
        hook: scriptName,
        elapsedMs: stepElapsedMs,
        outcome: 'spawn-unavailable',
        span,
      });
      continue;
    }
    if (launch.command === null) {
      // Resolver found no bash but the step does not qualify for the degrade
      // (script missing / block-dangerous.sh): fail closed exactly like a spawn error.
      result.stderr = `UKit hook ${scriptName} could not be launched: bash.exe not found\n`;
    }
    const failureKind = chainFailureKind(result);
    // FR-001: on infra failure (error/timeout — no module verdict) the result
    // code is 2 when the step is fail-closed, else 1.
    const code = Number.isFinite(result.code)
      ? result.code
      : (FAIL_CLOSED_SCRIPTS.has(scriptName) ? 2 : 1);
    // `killed` keeps its old meaning for the bridge: the child was stopped before
    // a natural exit. The DISTINCT cause lives in failureKind — an overflowing
    // child is no longer reported as a generic kill or a timeout.
    const killed =
      failureKind === 'output-overflow' ||
      failureKind === 'timeout' ||
      failureKind === 'signal';
    results.push({
      scriptName,
      code,
      // TASK-018: an overflowed child's capture is truncated mid-stream and may
      // embed anything (secrets included) — it never leaves this process. The
      // emitting hook should keep its own output bounded; this is the backstop.
      stdout: failureKind === 'output-overflow' ? '' : (result.stdout || ''),
      stderr: result.stderr || '',
      failureKind,
      killed,
      elapsedMs: Date.now() - childStartedAt,
    });

    // TASK-001 (FR-003) / TASK-003 (BUG-3): the runner is the single telemetry
    // owner for every chained step. `.mjs` steps run in-proc and cannot write
    // their own row; `.sh` children are told via UKIT_HOOK_TELEMETRY_BY_RUNNER
    // not to spawn hook-telemetry.mjs --finish. One row per step, hook =
    // basename incl. extension; elapsedMs includes bash start-up.
    recordHookTiming({
      projectRoot,
      sessionId: payload?.session_id,
      event: payload?.hook_event_name || null,
      tool: payload?.tool_name || null,
      toolUseId: payload?.tool_use_id || null,
      hook: scriptName,
      elapsedMs: Date.now() - childStartedAt,
      outcome: failureKind,
      span,
    });

    // B1 (TASK-001, SPEC §FR-001): under `--emit-verdict` a child that emits a
    // `hookSpecificOutput` permission decision owns the verdict even at exit 0
    // (the direct Claude contract: deny + exit 0 still blocks). The chain stops
    // HERE, before the next child spawns — filtering the decision at emit time
    // instead would still let the next script's side effects run (e.g.
    // pre-edit-backup.sh backing up a file whose edit was just denied) and its
    // stdout would be concatenated in front of the decision JSON, which Claude
    // Code rejects as invalid JSON. The predicate is shared with the emit-time
    // lookup so a truncated capture can never count as a decision here.

    if (decisionShortCircuit && emitsPermissionDecision(results[results.length - 1])) {
      decisionEmitted = true;
    }
    if (decisionEmitted || code === 2 || killed || (code !== 0 && FAIL_CLOSED_SCRIPTS.has(scriptName))) {
      break;
    }
  }

  // TASK-234 review fix (critical): a mid-chain break (killed advisory, budget
  // exhausted, or a fail-closed non-zero) leaves later scripts unrun. When any
  // of those unrun scripts is fail-closed, the chain must fail CLOSED — the old
  // per-script path ran every hook independently, so a timed-out advisory never
  // skipped a gate. `skippedFailClosed` carries that signal to the verdict.
  // ... unless this break WAS the decision: a decision owns the verdict, so the
  // unrun gates are not a fail-closed gap (SPEC §FR-001 — the verdict must stay
  // exit 0 with the decision JSON).
  // ... and unless the break was a REAL block: a script that ran to completion and
  // exited 2 (e.g. handoff-model-guard: exit 2 + systemMessage, no decision JSON) is
  // itself the verdict. Reporting "chain broke before <later gate>" instead hides the
  // actual reason, so the agent cannot fix it and retries blind (token burn).
  const brokeAt = results[results.length - 1];
  const realBlock = Boolean(brokeAt)
    && brokeAt.code === 2
    && brokeAt.failureKind === 'exit-code'
    && !brokeAt.killed;
  const skippedFailClosed = !decisionEmitted && !realBlock && scriptPaths
    .slice(results.length)
    .some((p) => FAIL_CLOSED_SCRIPTS.has(failClosedName(p)));

  const elapsedMs = Date.now() - startedAt;
  // TASK-019: versioned rows shared with direct hooks. `outcome` reuses this
  // runner's own failure taxonomy — the aggregate of the worst child result —
  // so consumers never re-measure or guess across the two hook paths.
  const firstFailure = results.find((result) => result.failureKind !== 'ok');
  recordTiming(projectRoot, payload, {
    v: TELEMETRY_VERSION,
    ts: Date.now(),
    hook: 'hook-chain-runner',
    elapsedMs,
    outcome: budgetExhausted ? 'budget-exhausted' : (firstFailure?.failureKind ?? 'ok'),
    hookEvent: payload?.hook_event_name || null,
    toolName: payload?.tool_name || null,
    toolUseId: payload?.tool_use_id || null,
    ...(trace ? trace.chain : {}),
    elapsedMs,
    // O3 (SPEC §FR-009): the row's wall time split into the stdin stage — the
    // bounded read this process waits on while the producer writes — and the
    // chain's own execution. A producer holding the pipe open is then
    // attributable instead of looking like a slow hook (the reported artifact:
    // project-important.sh p95 = 1539ms with no row doing real work ≥ 1s).
    // Clamped to `elapsedMs` because the split describes the row it sits on
    // (the two are measured from different origins). Absent — not 0 and not
    // null — when this invocation never read stdin, so a v1 reader sees the
    // row it always saw.
    ...(stdinStageMs === null
      ? {}
      : { stdinStageMs: Math.min(Math.max(0, Math.round(stdinStageMs)), elapsedMs) }),
    budgetMs: totalBudgetMs,
    budgetExhausted,
    scripts: results.map(({ scriptName, code, killed, failureKind, elapsedMs: scriptElapsedMs }) => ({
      scriptName,
      code,
      killed,
      failureKind,
      elapsedMs: scriptElapsedMs,
      // TASK-007 (SPEC §FR-012): which steps the runner treated as gates. The
      // doctor reads this flag instead of importing FAIL_CLOSED_SCRIPTS — the
      // runner is the only component that knows which paths it gated, and a
      // second copy of a security-relevant list is a drift hazard. Additive and
      // optional: v1 readers that read the five original keys keep working.
      failClosed: FAIL_CLOSED_SCRIPTS.has(scriptName),
    })),
  });

  return { results, elapsedMs, budgetMs: totalBudgetMs, budgetExhausted, skippedFailClosed };
}

// TASK-006 (SPEC §S6, F-RC-2): a timed-out in-proc step abandons its
// Promise.race loser — when that loser holds ref'd libuv handles (timers,
// watchers, sockets) the event loop stays pinned and the host waits the full
// registered 30–73s timeout for a process that already produced its verdict.
// Every emit path ends here: flush stdout/stderr, then exit explicitly. The
// flush is bounded — a reader that never drains must not turn the fix into a
// new stall.
const FLUSH_EXIT_MS = positiveEnvMs('UKIT_HOOK_FLUSH_EXIT_MS', 2000);

function flushStream(stream) {
  return new Promise((resolve) => {
    try {
      // end() flushes every queued chunk before invoking the callback —
      // including when the stream was already ended/destroyed (the callback
      // still fires, with an error we deliberately ignore).
      stream.end(() => resolve());
    } catch {
      resolve();
    }
  });
}

async function flushAndExit(code) {
  await Promise.race([
    Promise.all([flushStream(process.stdout), flushStream(process.stderr)]),
    new Promise((resolve) => setTimeout(resolve, FLUSH_EXIT_MS).unref()),
  ]);
  process.exit(code);
}

try {
  let argv = process.argv.slice(2);
  // TASK-234: `--emit-verdict` adapts the runner for Claude Code settings.json
  // hooks, where the command's own stdout/exit-code IS the verdict — not the
  // JSON aggregate the omp bridge parses. In this mode the runner replays the
  // last executed script's stdout verbatim and maps the chain outcome onto the
  // single-command contract: exit 0 normally; exit 2 + the child's stderr when
  // a child blocked (code 2) or a FAIL_CLOSED script could not produce a
  // verdict (killed/error/budget-exhausted). Non-fail-closed transport failures
  // stay fail-open (exit 0), matching today's per-script behavior where a
  // timed-out advisory hook never blocks the call.
  const emitVerdict = argv[0] === '--emit-verdict';
  if (emitVerdict) argv = argv.slice(1);
  let [payloadArg = '{}', ...scriptPaths] = argv;
  // Only PreToolUse refusals feed the breaker (a Stop/PostToolUse "block" is not a retry loop
  // of the same tool call). Never throws; returns '' when off / under threshold.
  const breakerAdvice = (reason) => {
    try {
      const payload = JSON.parse(payloadText || '{}');
      if (payload.hook_event_name && payload.hook_event_name !== 'PreToolUse') return '';
      const first = scriptPaths[0] ? parseScriptArg(scriptPaths[0]).scriptPath : '';
      const root = first ? path.resolve(path.dirname(first), '../..') : (payload.cwd || process.cwd());
      return adviseOnBlock({ projectRoot: root, payload, reason });
    } catch {
      return '';
    }
  };
  // The bridge passes the payload as a temp file (`@path`) when it can: argv is capped
  // (~256KB per arg on macOS) and PostToolUse Bash payloads embed whole tool outputs.
  // A leading '@' cannot occur in raw JSON, so the two forms are unambiguous.
  // '-' reads the payload from stdin — the form Claude Code hook commands use.
  let payloadText = payloadArg;
  let stdinTruncated = false;
  // O3: the stage window is measured HERE, around the bounded read, and not
  // inside run() — run() starts after the payload is already in hand, and a
  // truncated read exits before run() is ever called.
  let stdinStageMs = null;
  if (payloadArg === '-') {
    const stageStartedAt = Date.now();
    const staged = await readStdinBounded();
    stdinStageMs = Date.now() - stageStartedAt;
    payloadText = staged.text;
    stdinTruncated = staged.truncated;
  } else if (payloadArg.startsWith('@')) {
    try {
      payloadText = fs.readFileSync(payloadArg.slice(1), 'utf8');
    } catch {
      payloadText = '{}';
    }
  }
  // A truncated stdin means the payload was never fully read — the same
  // degraded contract hook-input.sh enforces (uninspected input must never be
  // treated as a clean scan). Children stage their own stdin and cannot see
  // the runner's truncation, so the runner owns the degraded verdict: when the
  // chain carries a fail-closed gate, emit deny now instead of letting gates
  // pass on a payload they never fully received.
  if (stdinTruncated) {
    const hasFailClosed = scriptPaths.some((p) => FAIL_CLOSED_SCRIPTS.has(failClosedName(p)));
    if (hasFailClosed) {
      const deny = refusalVerdict(payloadText, scriptPaths,
        'UKit could not fully read this tool-call payload (stdin staging was cut at the deadline/size bound), so the fail-closed gate chain cannot prove it safe.');
      if (emitVerdict) {
        process.stdout.write(deny);
      } else {
        process.stdout.write(JSON.stringify({
          results: [],
          wrapperError: 'stdin staging truncated — fail-closed chain refused',
          stdinTruncated: true,
        }));
      }
      // TASK-006: flush before exit — a bare process.exit can truncate a
      // verdict still queued on the pipe.
      await flushAndExit(emitVerdict ? 0 : 2);
    }
  }
  // An advisory chain (no fail-closed gate: PostToolUse, Stop, SessionStart, PreCompact...) that was
  // handed a cut-off or unparseable payload used to throw out of run() into the outer catch and exit 1
  // with a `{"results":[],"wrapperError":...}` document — a host-visible hook error on every large
  // Edit/Write result (the PostToolUse payload carries the whole original file) or BOM-prefixed
  // input. Nothing here can block, so degrade: announce it once and exit 0.
  if (!scriptPaths.some((p) => FAIL_CLOSED_SCRIPTS.has(failClosedName(p)))) {
    let readable = !stdinTruncated;
    if (readable) { try { JSON.parse(payloadText || '{}'); } catch { readable = false; } }
    if (!readable) {
      const notice = 'UKit hook chain: the hook payload was cut off or not valid JSON, so the advisory hooks for this event were skipped (nothing was blocked).';
      process.stdout.write(emitVerdict
        ? JSON.stringify({ systemMessage: notice })
        : JSON.stringify({ results: [], stdinTruncated: stdinTruncated || undefined, degraded: true }));
      await flushAndExit(0);
    }
  }
  // An unparseable payload under --emit-verdict used to throw into the outer catch, which exits 1:
  // Claude Code treats exit 1 as a NON-blocking error, so a fail-closed gate chain silently failed
  // OPEN on a payload it could not inspect. Deny instead (exit 0 + decision JSON, as for truncation).
  if (emitVerdict && scriptPaths.some((p) => FAIL_CLOSED_SCRIPTS.has(failClosedName(p)))) {
    let parseable = true;
    try { JSON.parse(payloadText || '{}'); } catch { parseable = false; }
    if (!parseable) {
      process.stdout.write(refusalVerdict(payloadText, scriptPaths,
        'UKit could not parse this tool-call payload as JSON, so the fail-closed gate chain cannot prove it safe.'));
      await flushAndExit(0);
    }
  }
  // PowerShell is judged and recorded as what it does: see shell-tools.mjs.
  if (payloadText.includes('"PowerShell"')) ({ payloadText, scriptPaths } = await asShellPayload(payloadText, scriptPaths));
  const promptMarks = await snapshotPromptMarks(payloadText, scriptPaths[0]);
  const chain = await run(payloadText, scriptPaths, {
    chainMarker: !emitVerdict,
    // B1: only the --emit-verdict contract short-circuits on a decision; the
    // omp bridge parses the JSON envelope and needs every step's context stdout.
    decisionShortCircuit: emitVerdict,
    stdinStageMs,
  });
  // Allowed-success invalidation (stop-reconciliation read side): an unblocked PostToolUse
  // chain whose tool_response is not an error proves the tool ran, so a stale exhausted
  // denial for THAT tool in THIS session/task must not release a later stop as blocked —
  // the condition is resolved. Best-effort and advisory: never throws, never changes
  // the verdict of this chain.
  try {
    const eventPayload = JSON.parse(payloadText || '{}');
    if (eventPayload.hook_event_name === 'PostToolUse' && eventPayload.tool_response?.is_error !== true
      && !chain.results.some((r) => {
        if (!r) return false;
        if (r.code === 2) return true;
        if (typeof r.stdout !== 'string' || !r.stdout.includes('"hookSpecificOutput"')) return false;
        try { return JSON.parse(r.stdout)?.hookSpecificOutput?.permissionDecision === 'deny'; } catch { return false; }
      })) {
      const first = scriptPaths[0] ? parseScriptArg(scriptPaths[0]).scriptPath : '';
      const root = first ? path.resolve(path.dirname(first), '../..') : (eventPayload.cwd || process.cwd());
      recordAllowedSuccess({ projectRoot: root, payload: eventPayload });
    }
  } catch { /* advisory only */ }
  if (!emitVerdict) {
    // omp-bridge aggregate mode: the block reason travels inside the aggregate's
    // per-result stderr (the bridge's translateExecResult owns the verdict text), so
    // the stop-and-report directive must be appended THERE — the runner's own stderr
    // never reaches the model on this transport. Mirrors the --emit-verdict priority:
    // a structured deny's reason first, else the exit-2 stderr. Advisory only.
    try {
      const blocked = chain.results.find((r) => {
        if (!r) return false;
        if (r.code === 2) return true;
        if (typeof r.stdout !== 'string' || !r.stdout.includes('"hookSpecificOutput"')) return false;
        try { return JSON.parse(r.stdout)?.hookSpecificOutput?.permissionDecision === 'deny'; } catch { return false; }
      });
      if (blocked) {
        const structured = typeof blocked.stdout === 'string' && blocked.stdout.includes('"hookSpecificOutput"')
          ? (() => { try { return JSON.parse(blocked.stdout)?.hookSpecificOutput ?? null; } catch { return null; } })()
          : null;
        const reason = structured?.permissionDecision === 'deny'
          ? String(structured.permissionDecisionReason || blocked.stderr || '')
          : String(blocked.stderr || `${blocked.scriptName} blocked (exit 2) with no reason`);
        const advice = breakerAdvice(reason);
        if (advice) {
          if (structured?.permissionDecision === 'deny') {
            structured.permissionDecisionReason = `${structured.permissionDecisionReason || ''}\n${advice}`;
            blocked.stdout = JSON.stringify({ hookSpecificOutput: structured });
          } else {
            blocked.stderr = `${blocked.stderr || ''}${advice}`;
          }
        }
      }
    } catch { /* advisory only */ }
    process.stdout.write(JSON.stringify(chain));
  } else {
    // TASK-234: a script that emits a hookSpecificOutput decision JSON owns the
    // verdict even when it exits 0 (the direct Claude contract: deny + exit 0
    // still blocks). The first decision wins, matching per-script semantics
    // where each hook's output is its own verdict and a deny short-circuits.
    // The loose lookup decides which entry is REPORTED as the verdict owner (a
    // non-zero decision emitter stays routed through the code-2/fail-closed
    // paths below, per SPEC §FR-001); the strict predicate decides whether that
    // entry may claim stdout outright.
    const decisionResult = chain.results.find(isDecisionOwnerCandidate);
    const decisionOwnsVerdict = emitsPermissionDecision(decisionResult);
    const last = decisionResult ?? chain.results[chain.results.length - 1];

    // B1 (SPEC §FR-001): a clean decision owns the ENTIRE stdout — no context
    // text before or after it. Claude Code parses stdout as one JSON document,
    // so leading context turns a valid deny into "Hook JSON output validation
    // failed"; the chain already stopped at the decision, so no later script's
    // output can be concatenated in.

    // TASK-234 review fix (critical): context stdout must be REPLAYED, not
    // dropped. SessionStart/UserPromptSubmit hooks emit plain-text context
    // (PROJECT_IMPORTANT mandate, skill-router guidance) — replaying only the
    // decision owner's or last script's stdout loses every earlier emission.
    // Concatenate every script's non-decision stdout in order, then append the
    // decision JSON last so the verdict still parses.
    const contextStdout = chain.results
      .filter((r) => r !== decisionResult && r !== last && typeof r.stdout === 'string' && r.stdout.length > 0)
      .map((r) => r.stdout)
      .join('');
    // FR-005: spawn-unavailable steps never block, but must stay visible. Their
    // warnings go to stderr exactly ONCE (here) and, where stdout is a clean
    // JSON document the runner owns, into `systemMessage`.
    const warnings = chain.results
      .filter((r) => r.failureKind === 'spawn-unavailable')
      .map((r) => r.stderr)
      .join('');
    if (warnings) process.stderr.write(warnings);
    // Everything for stdout is held until the exit code is known: a PreToolUse refusal is written as a JSON deny.
    let printed = '';
    let told = '';
    const print = (text) => { printed += text; };
    const tell = (text) => { told += text; process.stderr.write(text); };
    if (decisionOwnsVerdict) {
      let verdictOut = decisionResult.stdout;
      try {
        const doc = JSON.parse(verdictOut);
        const hso = doc?.hookSpecificOutput;
        let changed = false;
        if (hso?.permissionDecision === 'deny') {
          const advice = breakerAdvice(hso.permissionDecisionReason);
          if (advice) {
            hso.permissionDecisionReason = `${hso.permissionDecisionReason}\n${advice}`;
            changed = true;
          }
        }
        if (warnings && doc && typeof doc === 'object' && !Array.isArray(doc)) {
          doc.systemMessage = typeof doc.systemMessage === 'string' && doc.systemMessage
            ? `${doc.systemMessage}\n${warnings.trimEnd()}`
            : warnings.trimEnd();
          changed = true;
        }
        if (changed) verdictOut = JSON.stringify(doc);
      } catch { /* unparseable verdict: replay it untouched */ }
      print(verdictOut);
      if (decisionResult.stderr) tell(decisionResult.stderr);
      process.exitCode = 0;
    } else if (chain.skippedFailClosed) {
      // TASK-234 review fix (critical): a mid-chain break that skipped a
      // fail-closed gate must fail CLOSED — the old per-script path ran every
      // hook independently, so a killed advisory never skipped a gate.
      // C97 (SPEC §FR-002): the old emission named the unrun gates but dropped
      // the triggering step's already-captured diagnostic entirely (the
      // sibling fail-closed branch below DOES replay `last.stderr`), so an
      // exit-1 gate's cause never reached the operator. Provenance now names
      // the triggering result's step + failureKind — an actual child as the
      // attempted step; the synthetic budget-exhausted result (elapsedMs 0,
      // killed true: the script never launched) explicitly as unattempted —
      // and replays the step's captured stderr ONCE, bounded. An
      // output-overflow capture is truncated mid-stream and may embed anything
      // (payloads, secrets), so it never leaves this process; the generic
      // stdout message carries no raw stderr.
      if (contextStdout) print(contextStdout);
      const broke = chain.results[chain.results.length - 1] ?? null;
      const skipped = scriptPaths
        .slice(chain.results.length)
        .map((p) => failClosedName(p))
        .filter((name) => FAIL_CLOSED_SCRIPTS.has(name))
        .join(', ');
      const unattempted = broke?.failureKind === 'budget-exhausted';
      const causeLabel = !broke
        ? 'unknown step'
        : unattempted
          ? `${broke.scriptName} (${broke.failureKind}, unattempted — budget exhausted before launch)`
          : `${broke.scriptName} (${broke.failureKind}, attempted step)`;
      const provenanceMsg = `UKit hook chain broke at ${causeLabel}.\n`;
      const brokeMsg = `UKit hook chain broke before fail-closed gate(s) ran: ${skipped}\n`;
      tell(provenanceMsg);
      const causeText = broke
        && broke.failureKind !== 'output-overflow'
        && typeof broke.stderr === 'string'
        ? broke.stderr
        : '';
      if (causeText.trim()) {
        const excerpt = boundedUtf8Excerpt(causeText);
        tell(
          excerpt.truncated
            ? `${excerpt.text}\n[ukit] cause excerpt truncated at ${CAUSE_EXCERPT_MAX_BYTES} UTF-8 bytes\n`
            : (excerpt.text.endsWith('\n') ? excerpt.text : `${excerpt.text}\n`),
        );
      }
      tell(brokeMsg + breakerAdvice(brokeMsg));
      if (!contextStdout) {
        // Otherwise-empty stdout: emit exactly ONE parseable JSON document so
        // the host still gets a single valid verdict — the generic failure
        // (step/kind/skipped gates), never the raw cause. Appending it after
        // prior stdout would create an invalid two-document stream, so prior
        // stdout suppresses it entirely.
        print(JSON.stringify({
          systemMessage: `${provenanceMsg.trimEnd()} ${brokeMsg.trimEnd()}`,
        }));
      }
      process.exitCode = 2;
    } else if (!last) {
      // No script ran at all (empty chain or budget spent before the first
      // child). With fail-closed scripts declared in the chain this must not
      // fail open.
      const hasFailClosed = scriptPaths.some((p) => FAIL_CLOSED_SCRIPTS.has(failClosedName(p)));
      if (hasFailClosed) {
        tell('UKit hook chain produced no verdict — fail-closed gate did not run\n');
        process.exitCode = 2;
      }
    } else {
      const lastIsFailClosed = FAIL_CLOSED_SCRIPTS.has(last.scriptName);
      const lastFailedToVerdict = last.killed || last.failureKind === 'error' || last.failureKind === 'budget-exhausted';
      // Check failed-to-verdict BEFORE `last.code === 2`: infra failures on a
      // fail-closed step now synthesize code 2, so a killed gate would
      // otherwise take the plain code-2 branch and lose the "(<failureKind>)"
      // diagnostic. A REAL code 2 has no killed/error/budget failureKind, so
      // the reorder can't misroute a legitimate block.
      if (lastIsFailClosed && lastFailedToVerdict) {
        if (contextStdout) print(contextStdout);
        const gateMsg = last.stderr || `UKit fail-closed hook ${last.scriptName} could not produce a verdict (${last.failureKind})\n`;
        tell(gateMsg + breakerAdvice(gateMsg));
        process.exitCode = 2;
      } else if (last.code === 2) {
        print(coalesceJsonStdout(`${contextStdout}${last.stdout || ''}`));
        if (last.stderr) tell(last.stderr + breakerAdvice(last.stderr));
        else tell(breakerAdvice(`${last.scriptName} blocked (exit 2) with no reason`));
        process.exitCode = 2;
      } else {
        const out = coalesceJsonStdout(`${contextStdout}${last.stdout || ''}`);
        let payload = null;
        const noRules = rulesStepMissing(scriptPaths);
        const compacted = payloadText?.includes('"compact"'); // cheap look first: most calls are not a compaction
        if (warnings || noRules || compacted) { try { payload = JSON.parse(payloadText || '{}'); } catch { payload = null; } }
        const atStart = payload?.hook_event_name === 'SessionStart' && (last.code === 0 || !lastIsFailClosed);
        if (atStart) {
          const root = path.resolve(path.dirname(parseScriptArg(scriptPaths[0]).scriptPath), '../..');
          const notices = [
            ...(warnings && noticeDue(root, payload.session_id, 'no-bash-notice') ? [NO_BASH_NOTICE] : []),
            ...(noRules && noticeDue(root, payload.session_id, 'no-rules-step-notice') ? [NO_RULES_STEP_NOTICE] : []),
            ...(payload.source === 'compact' ? await compactNotice(root, payload, scriptPaths) : []),
          ];
          print(notices.length ? withSystemMessage(chain.results, notices.join('\n')) : out);
        } else {
          print(capPromptOutput(out, payloadText, scriptPaths[0], promptMarks));
        }
        // A spawn-unavailable `last` carries only the warning already written above.
        if (last.stderr && last.failureKind !== 'spawn-unavailable') tell(last.stderr);
        process.exitCode = last.code === 0 ? 0 : (lastIsFailClosed ? 2 : 0);
        // FR-005(c): exiting 0 with an otherwise empty stdout — surface the warning
        // to the host as a systemMessage. Plain context stdout is left untouched.
        if (!atStart && warnings && process.exitCode === 0 && !contextStdout && !last.stdout) {
          print(JSON.stringify({ systemMessage: warnings.trimEnd() }));
        }
      }
    }
    const refused = process.exitCode === 2 && isPreToolUse(payloadText);
    const step = !chain.skippedFailClosed && last?.code === 2 ? last : null;
    process.stdout.write(refused ? denyDocument(printed, told, step) : printed);
  }
  // TASK-006 (F-RC-2): the verdict is on the wire — exit now. Waiting for a
  // natural exit lets an abandoned in-proc step's ref'd handles pin the loop
  // until the host's registered timeout kills us.
  await flushAndExit(process.exitCode ?? 0);
} catch (error) {
  process.stdout.write(JSON.stringify({
    results: [],
    wrapperError: error?.message || String(error),
  }));
  await flushAndExit(1);
}
