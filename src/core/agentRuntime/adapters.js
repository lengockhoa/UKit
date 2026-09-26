/**
 * agentRuntime/adapters.js — decision-first-runtime G5 (DR-07), semantic
 * output adapters (SPEC §2 G5-FR01/02/03, §4).
 *
 * `adaptOutput` converts raw tool output (async-iterable stream or chunk
 * array) into contract-valid `SemanticEvent[]` (`eventType:
 * 'tool.output.summary'`) whose `safePayload` stays under
 * `MAX_SAFE_PAYLOAD_BYTES`. Raw output never enters an event payload:
 * the full bytes are reachable only through `artifactStore` refs.
 *
 * Profiles (`TOOL_PROFILES`):
 *   - `generic` — exit code + byte count + bounded tail digest (any tool).
 *   - `vitest`  — test files/tests passed/failed counts, bounded failed
 *     test names, duration.
 *
 * No fabricated PASS: when pass/fail cannot be established the summary
 * emits `status: 'indeterminate'` — never `passed`. A vitest profile that
 * cannot parse its input degrades to the generic event with a
 * `parseFallback` marker (`parseStatus: 'parse_fallback'`).
 *
 * Secret-shaped lines (`SECRET=...`, `*_KEY=...`, `*_TOKEN=...`,
 * `PASSWORD=...`, `AUTHORIZATION: ...`) are redacted before any payload
 * or digest is built.
 *
 * Pure module for summarization; the DF2-FR07 tool-span emit helpers
 * (beginToolSpan/endToolSpan) own `tool.*` records and emit through the
 * recorder via telemetry.js — synchronous, never-throw, stage-gated
 * inside emit(). `now` and `artifactStore` are injectable for tests.
 *
 * `artifactStore` protocol (injected): `put(buffer)` →
 * `Promise<string | { path: string }>`; the returned ref is recorded on
 * `event.artifactRefs` and in the result `artifactRefs` list.
 */

import crypto from 'node:crypto';

import {
  validateSemanticEvent,
  CONTRACT_VERSION,
  MAX_SAFE_PAYLOAD_BYTES,
} from './contract.js';
import {
  makeSpanContext,
  emitSpanRecord,
  durationMs,
  registryCode,
} from './telemetry.js';

export const TOOL_PROFILES = Object.freeze(['generic', 'vitest']);

const PRODUCER_VERSION = '3.0.8';
const PRIVACY_CLASS = 'internal';
const EVENT_TYPE = 'tool.output.summary';

/** Bounded tail digest: last 1 KiB of redacted text, line-sliced. */
const TAIL_DIGEST_BYTES = 1024;
/** Cap on failed test names surfaced in safePayload. */
const MAX_FAILED_NAMES = 20;
const MAX_FAILED_NAME_LEN = 200;

const SECRET_LINE_RE =
  /^(?:.*\b)?(?:SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTH(?:ORIZATION)?|CREDENTIAL)[\w.-]*\s*[:=][^\n]*$/i;
const SECRET_INLINE_RE =
  /\b(?:SECRET|PASSWORD|TOKEN|API_KEY|PRIVATE_KEY|ACCESS_KEY|AUTHORIZATION|CREDENTIAL)[\w.-]*\s*[:=]\s*\S+/gi;

function redactSecrets(text) {
  return text
    .split('\n')
    .map((line) =>
      SECRET_LINE_RE.test(line.trim()) ? '[REDACTED]' : line,
    )
    .join('\n')
    .replace(SECRET_INLINE_RE, '[REDACTED]');
}

async function collectInput({ stream, chunks }) {
  const parts = [];
  const source = chunks ?? stream;
  if (source == null) return Buffer.alloc(0);
  if (Array.isArray(source)) {
    for (const c of source) {
      parts.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
    }
    return Buffer.concat(parts);
  }
  for await (const c of source) {
    parts.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c)));
  }
  return Buffer.concat(parts);
}

function makeEvent(operationId, seq, safePayload, artifactRefs, now) {
  return {
    eventId: `${operationId}-output-${seq}`,
    operationId,
    seq,
    eventType: EVENT_TYPE,
    observedAt: now(),
    producerVersion: PRODUCER_VERSION,
    contractVersion: CONTRACT_VERSION,
    privacyClass: PRIVACY_CLASS,
    artifactRefs,
    safePayload,
  };
}

function tailDigest(text) {
  const buf = Buffer.from(text, 'utf8');
  const tail = buf.length > TAIL_DIGEST_BYTES ? buf.subarray(buf.length - TAIL_DIGEST_BYTES) : buf;
  const str = tail.toString('utf8').replace(/\n{3,}/g, '\n\n').trim();
  // Drop a partial first line.
  const idx = str.indexOf('\n');
  return idx >= 0 ? str.slice(idx + 1) : str;
}

function genericStatus(exitCode) {
  if (!Number.isInteger(exitCode)) return 'indeterminate';
  return exitCode === 0 ? 'passed' : 'failed';
}

function genericPayload({ raw, redacted, exitCode, parseFallback, profile }) {
  return {
    profile,
    status: genericStatus(exitCode),
    exitCode: Number.isInteger(exitCode) ? exitCode : null,
    byteCount: raw.length,
    sha256: crypto.createHash('sha256').update(raw).digest('hex'),
    tailDigest: tailDigest(redacted),
    ...(parseFallback ? { parseFallback: true } : {}),
  };
}

const RE_FILES =
  /Test Files\s+(?:(\d+)\s+failed\s*\|)?\s*(\d+)\s+passed(?:\s*\(\d+\))?/;
const RE_TESTS =
  /Tests\s+(?:(\d+)\s+failed\s*\|)?\s*(\d+)\s+passed(?:\s*\(\d+\))?/;
const RE_DURATION = /Duration\s+([\d.]+)\s*(ms|s)/;
const RE_FAIL_NAME = /^\s*FAIL\s+(.+?)\s*$/gm;

function parseVitest(redacted) {
  const files = RE_FILES.exec(redacted);
  const tests = RE_TESTS.exec(redacted);
  if (!files || !tests) return null;

  const filesFailed = files[1] ? Number(files[1]) : 0;
  const filesPassed = Number(files[2]);
  const testsFailed = tests[1] ? Number(tests[1]) : 0;
  const testsPassed = Number(tests[2]);

  const dur = RE_DURATION.exec(redacted);
  const durationMs = dur
    ? Math.round(Number(dur[1]) * (dur[2] === 's' ? 1000 : 1))
    : null;

  const failedNames = [];
  for (const m of redacted.matchAll(RE_FAIL_NAME)) {
    if (failedNames.length >= MAX_FAILED_NAMES) break;
    const name = m[1].trim().slice(0, MAX_FAILED_NAME_LEN);
    if (name) failedNames.push(name);
  }

  return {
    profile: 'vitest',
    status: testsFailed > 0 || filesFailed > 0 ? 'failed' : 'passed',
    filesPassed,
    filesFailed,
    testsPassed,
    testsFailed,
    failedNames,
    durationMs,
  };
}

async function storeArtifact(artifactStore, buf) {
  if (!artifactStore || typeof artifactStore.put !== 'function') return [];
  try {
    const ref = await artifactStore.put(buf);
    const out = typeof ref === 'string' ? ref : ref?.path;
    return out ? [out] : [];
  } catch {
    // Artifact persistence failure must not fabricate or drop the verdict —
    // emit the bounded event without a ref.
    return [];
  }
}

// --- DF2-FR07: tool.* span records (TASK-008) ------------------------------
// A tool span is a CHILD of the run's execution span — beginToolSpan is
// only ever called with a parent ctx emitted in the same trace, so
// parent_span_id always resolves (validator causality rule). Tool name is
// an opaque code string (`spec.toolName`, profile, or operationId) — raw
// command/argv/output are DENIED_PAYLOAD_FIELDS and never enter payloads.

/**
 * Open a `tool.started` span under a run ctx. Returns the child span ctx
 * (with start_ns) or null when telemetry is off — callers branch once on
 * null, the emit path itself is never reached.
 * @param {object|null} telemetry resolved lane (telemetry.js)
 * @param {object} parent run span ctx {trace_id, span_id, execution_id, agent_id?}
 * @param {object} [opts] {toolName?, operationId?, attempt?}
 */
export function beginToolSpan(telemetry, parent, { toolName, operationId, attempt } = {}) {
  if (telemetry == null || parent == null) return null;
  const ctx = makeSpanContext(parent);
  const name = typeof toolName === 'string' && toolName.length > 0
    ? toolName
    : String(operationId ?? 'tool');
  const payload = { operation: name, tool_name: name };
  if (Number.isInteger(attempt)) payload.attempt = attempt;
  emitSpanRecord(telemetry, ctx, 'tool.started', payload);
  return ctx;
}

/**
 * Close a tool span. `status` is 'completed' | 'failed' | 'blocked'; a
 * failure carries a registry error_code (UPPER_SNAKE only). Duration is
 * measured from the begin() ctx's start_ns on the same injected clock.
 * @param {object|null} telemetry
 * @param {object} ctx span ctx returned by beginToolSpan
 * @param {object} [opts] {status?, errorCode?, toolName?, operationId?, exitCode?}
 */
export function endToolSpan(telemetry, ctx, { status = 'completed', errorCode, toolName, operationId, exitCode } = {}) {
  if (telemetry == null || ctx == null) return;
  const semantic = `tool.${status === 'completed' ? 'completed' : status === 'blocked' ? 'blocked' : 'failed'}`;
  const name = typeof toolName === 'string' && toolName.length > 0
    ? toolName
    : String(operationId ?? 'tool');
  const payload = {
    operation: name,
    tool_name: name,
    duration_ms: durationMs(ctx.start_ns, ctx.nowNs ? ctx.nowNs() : null),
  };
  if (semantic === 'tool.failed') {
    payload.error_code = registryCode(errorCode);
  }
  if (Number.isInteger(exitCode)) payload.exit_code = exitCode;
  emitSpanRecord(telemetry, ctx, semantic, payload);
}

/**
 * @param {object} args
 * @param {AsyncIterable<Buffer|string>} [args.stream] async-iterable output.
 * @param {Array<Buffer|string>} [args.chunks] buffered output chunks.
 * @param {string} [args.toolProfile] 'generic'|'vitest' (unknown → generic).
 * @param {string} args.operationId
 * @param {number} [args.exitCode] child exit code when known.
 * @param {() => string} [args.now] injectable clock (ISO string).
 * @param {{put: (buf: Buffer) => Promise<string|{path:string}>}} [args.artifactStore]
 * @param {object} [args.telemetry] resolved telemetry lane (DF2-FR07).
 * @param {object} [args.toolSpan] open span ctx from beginToolSpan — when
 *   supplied, adaptOutput closes it as tool.completed/tool.failed using
 *   the summarized status (the adapter boundary IS the tool's outcome:
 *   'failed' status or a throw inside adaptation → tool.failed).
 * @returns {Promise<{events: object[], artifactRefs: string[],
 *   parseStatus: 'parsed'|'generic'|'parse_fallback'}>}
 */
export async function adaptOutput({
  stream,
  chunks,
  toolProfile = 'generic',
  operationId,
  exitCode,
  now = () => new Date().toISOString(),
  artifactStore,
  telemetry,
  toolSpan,
} = {}) {
  const raw = await collectInput({ stream, chunks });
  const redacted = redactSecrets(raw.toString('utf8'));
  const artifactRefs = await storeArtifact(artifactStore, raw);

  const profile = TOOL_PROFILES.includes(toolProfile) ? toolProfile : 'generic';

  let safePayload;
  let parseStatus;
  if (profile === 'vitest') {
    const parsed = parseVitest(redacted);
    if (parsed) {
      safePayload = parsed;
      parseStatus = 'parsed';
    } else {
      safePayload = genericPayload({
        raw,
        redacted,
        exitCode,
        parseFallback: true,
        profile: 'generic',
      });
      parseStatus = 'parse_fallback';
    }
  } else {
    safePayload = genericPayload({
      raw,
      redacted,
      exitCode,
      parseFallback: false,
      profile: 'generic',
    });
    parseStatus = 'generic';
  }

  const event = makeEvent(
    String(operationId ?? 'unknown'),
    0,
    safePayload,
    artifactRefs,
    now,
  );

  // Defensive: never emit an unvalidated envelope.
  const v = validateSemanticEvent(event);
  if (!v.ok) {
    event.safePayload = {
      profile: 'generic',
      status: 'indeterminate',
      byteCount: raw.length,
      shrinkReason: v.code,
    };
  }

  // DF2-FR07: the summarizer owns the tool invocation's terminal record.
  // status 'failed' (or an unparseable/indeterminate verdict never fakes
  // a completion — indeterminate still closes 'completed' because the
  // invocation itself finished; the payload carries the real status).
  if (toolSpan) {
    endToolSpan(telemetry, toolSpan, {
      status: safePayload.status === 'failed' ? 'failed' : 'completed',
      errorCode: safePayload.status === 'failed' ? 'HOST_BLIND' : undefined,
      toolName: safePayload.profile,
      operationId,
      exitCode,
    });
  }
  return { events: [event], artifactRefs, parseStatus };
}
