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
 * Host lane adapters (V-02, AGENT_VM_RUNTIME_PLAN item V2) live at the
 * end of this module: HOST_ADAPTERS is the frozen capability registry
 * for the owned-runner host lanes (omp / claude-code / codex),
 * detectHost best-effort resolves the ambient engine session from env
 * markers, and probeHostAdapter evaluates one lane against the current
 * environment + injectable primitives — honest statuses only
 * ('supported' | 'unsupported-probe' | 'unsupported'), never a faked
 * supported.
 *
 * `artifactStore` protocol (injected): `put(buffer)` →
 * `Promise<string | { path: string }>`; the returned ref is recorded on
 * `event.artifactRefs` and in the result `artifactRefs` list.
 */

import crypto from 'node:crypto';
import { spawn } from 'node:child_process';

import {
  validateSemanticEvent,
  validateTaskContract,
  validateResultEnvelope,
  CONTRACT_VERSION,
  MAX_SAFE_PAYLOAD_BYTES,
} from './contract.js';
import { resolveConfigStage } from '../runtimeConfig.js';
import { resolveRunArtifact } from './eventStore.js';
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

// --- V-02: host lane adapters (AGENT_VM_RUNTIME_PLAN item V2) ---------
// The owned runner (supervisor.js) is primitive-level identical on every
// engine: Node child_process spawn, detached process-group kill, and
// kill(pid, 0) liveness — UKit-owned children only; no engine's own
// process lifecycle is hijacked. The lanes below describe that contract
// per host honestly: no engine exposes a host-owned durable completion
// API, so completionApi is UKit's own durable journal on every lane.
//
// Status ladder (G-V2 — never fake a completion signal):
//   'supported'         — primitives present AND live host E2E evidence
//                         was explicitly declared (opts.liveHostE2E).
//                         Absent live evidence a probe never upgrades.
//   'unsupported-probe' — the lane contract is available at the
//                         primitive level but live host E2E has NOT
//                         been proven in this environment. The owned
//                         runner may launch; capability reports stay
//                         honest about the evidence gap.
//   'unsupported'       — a required primitive is absent (win32 process-
//                         group kill, no spawnImpl, …) or the host is
//                         unknown. Never runnable.

export const HOST_NAMES = Object.freeze(['omp', 'claude-code', 'codex']);

export const HOST_SUPPORTED = 'supported';
export const HOST_UNSUPPORTED_PROBE = 'unsupported-probe';
export const HOST_UNSUPPORTED = 'unsupported';

// No engine exposes a host-owned durable completion API today; every
// lane's durable completion channel is the eventStore journal.
export const OWNED_COMPLETION_API = 'eventStore-journal';

// Frozen per-lane descriptor — static contract only; environment truth
// comes from probeHostAdapter, never from this table.
export const HOST_ADAPTERS = Object.freeze({
  'omp': Object.freeze({
    name: 'omp',
    completionApi: OWNED_COMPLETION_API,
    ownedProcessGroups: true,
  }),
  'claude-code': Object.freeze({
    name: 'claude-code',
    completionApi: OWNED_COMPLETION_API,
    ownedProcessGroups: true,
  }),
  'codex': Object.freeze({
    name: 'codex',
    completionApi: OWNED_COMPLETION_API,
    ownedProcessGroups: true,
  }),
});

// Documented session env markers for ambient engine detection. Explicit
// identity always wins: UKIT_HOST, then UKIT_AGENT_ID, then the marker
// sets — a hit in >1 marker set is ambiguous and resolves null (never a
// guessed lane).
const HOST_ENV_MARKERS = {
  'omp': ['OMP_HOME', 'OMP_SESSION_ID', 'PI_SESSION_ID', 'ORCA_OMP_SOURCE_AGENT_DIR'],
  'claude-code': ['CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT'],
  'codex': ['CODEX_SANDBOX', 'CODEX_CI', 'ORCA_CODEX_HOME'],
};

/**
 * Best-effort ambient host resolution.
 * @param {object} [env] default process.env
 * @returns {string|null} a HOST_NAMES member, or null when absent/ambiguous.
 */
export function detectHost(env = process.env) {
  const source = env && typeof env === 'object' ? env : {};
  const explicit = source.UKIT_HOST ?? source.UKIT_AGENT_ID;
  if (typeof explicit === 'string' && Object.hasOwn(HOST_ADAPTERS, explicit)) return explicit;
  const hits = HOST_NAMES.filter(
    (name) => HOST_ENV_MARKERS[name].some((key) => source[key] != null),
  );
  return hits.length === 1 ? hits[0] : null;
}

/**
 * Evaluate the owned-runner primitives for one lane. Shared by the host
 * lanes (probeHostAdapter) and the owned-vm lane
 * (probeSubagentCapabilities) so both speak the same status ladder.
 *
 * @param {object} [opts]
 * @param {boolean} [opts.liveHostE2E] declare live host E2E evidence —
 *   the ONLY path to 'supported'. Never derived from primitive presence.
 * @param {Function} [opts.spawnImpl] required primitive (default Node spawn)
 * @param {Function} [opts.killImpl] required primitive (default process.kill)
 * @param {Function} [opts.probeImpl] required liveness primitive (default sig-0)
 * @param {string} [opts.platform] default process.platform
 * @returns {{supported:string, reason:string|null, primitives:object}}
 */
function probeRunnerPrimitives(opts = {}) {
  const platform = typeof opts.platform === 'string' ? opts.platform : process.platform;
  // `undefined` picks the Node defaults; any other non-function value is a
  // caller-supplied (possibly deliberately absent) primitive — probes must
  // evaluate what was given, never silently fall back.
  const spawnImpl = opts.spawnImpl === undefined
    ? (argv, spawnOpts) => spawn(argv[0], argv.slice(1), spawnOpts)
    : opts.spawnImpl;
  const killImpl = opts.killImpl === undefined
    ? (signal, target) => process.kill(target, signal)
    : opts.killImpl;
  const probeImpl = opts.probeImpl === undefined
    ? (pid) => {
      try { process.kill(pid, 0); return true; } catch { return false; }
    }
    : opts.probeImpl;
  const primitives = {
    spawn: typeof spawnImpl === 'function',
    processGroupKill: platform !== 'win32' && typeof killImpl === 'function',
    livenessProbe: typeof probeImpl === 'function',
  };
  if (platform === 'win32') {
    return {
      supported: HOST_UNSUPPORTED,
      reason: 'process_group_kill_unavailable',
      primitives,
    };
  }
  if (!primitives.spawn || !primitives.livenessProbe || !primitives.processGroupKill) {
    return {
      supported: HOST_UNSUPPORTED,
      reason: 'host_spawn_unavailable',
      primitives,
    };
  }
  if (opts.liveHostE2E === true) {
    return { supported: HOST_SUPPORTED, reason: null, primitives };
  }
  return {
    supported: HOST_UNSUPPORTED_PROBE,
    reason: 'live_host_e2e_unproven',
    primitives,
  };
}

/**
 * Evaluate one host lane against the current environment.
 *
 * @param {string} name lane name (HOST_NAMES member or arbitrary string)
 * @param {object} [opts] same options as probeRunnerPrimitives
 * @returns {{name:string|null, supported:string, reason:string|null,
 *   completionApi:string|null, primitives:object}}
 */
export function probeHostAdapter(name, opts = {}) {
  const descriptor = typeof name === 'string' && Object.hasOwn(HOST_ADAPTERS, name) ? HOST_ADAPTERS[name] : undefined;
  if (!descriptor) {
    return {
      name: null,
      supported: HOST_UNSUPPORTED,
      reason: 'unknown_host',
      completionApi: null,
      primitives: {},
    };
  }
  const probe = probeRunnerPrimitives(opts);
  return {
    name,
    supported: probe.supported,
    reason: probe.reason,
    completionApi: descriptor.completionApi,
    primitives: probe.primitives,
  };
}

/**
 * Probe every registered lane. Returns `{hostName: probe}` — one entry
 * per HOST_NAMES member, in registry order.
 */
export function listHostAdapters(opts = {}) {
  const out = {};
  for (const name of HOST_NAMES) out[name] = probeHostAdapter(name, opts);
  return out;
}

// --- C89-004: subagent-orchestration capability probe (SPEC §8 FR-06, §12) --
// Truth table the orchestrator reads before promising lazy disclosure, tool
// filtering, model binding, or a real fork. Statuses:
//   'supported'   — UKit owns the mechanism (owned-runner completion
//                   journal) OR the caller declared live evidence
//                   (opts.liveHostE2E + a per-capability evidenceRef).
//   'advisory'    — a surface exists but UKit cannot bound how the host
//                   consumes it (catalog mirrors, modelRoles hints,
//                   frontmatter tool lists, artifactDir scoping).
//   'unsupported' — the capability does not exist on this lane: no host
//                   API. Evidence can never promote these cells.
//   'unverified'  — reachable in principle but unproven here (fixture-only
//                   or no declared live evidence). The only promotable class.
// Published mirror: manifests/hostCapabilities.yaml `subagentOrchestration`
// + docs/HOST_CAPABILITY_MATRIX.md § Subagent orchestration (SPEC §12).

export const SUBAGENT_CAPABILITIES = Object.freeze([
  'spawn',
  'toolFiltering',
  'skillCatalog',
  'agentCatalog',
  'writeScope',
  'modelBind',
  'fork',
  'usageCache',
  'completionSignal',
]);

export const SUBAGENT_CAPABILITY_LANES = Object.freeze([
  ...HOST_NAMES,
  'owned-vm',
]);

// Status words for capability cells — distinct namespace from the lane
// ladder (supported/unsupported-probe/unsupported) on purpose.
const CAP_SUPPORTED = 'supported';
const CAP_ADVISORY = 'advisory';
const CAP_UNSUPPORTED = 'unsupported';
const CAP_UNVERIFIED = 'unverified';

// Owned completion journal is UKit machinery, identical on every lane and
// exercised by real-subprocess tests — supported by construction, with an
// evidenceRef so the cell is never an empty claim.
const OWNED_COMPLETION_EVIDENCE = 'tests/core/agentRuntime/hostAdapters.test.js';

// Per-lane static baselines. Only 'unverified' cells promote to
// 'supported' via caller evidence; 'advisory' is a fixed bound (a surface
// UKit cannot bound is advisory no matter how often it is exercised) and
// 'unsupported' names a missing API evidence cannot fabricate.
const SUBAGENT_CAPABILITY_BASELINES = Object.freeze({
  'omp': Object.freeze({
    toolFiltering: { status: CAP_ADVISORY, reason: 'advisory_only' },
    skillCatalog: { status: CAP_ADVISORY, reason: 'advisory_only' },
    agentCatalog: { status: CAP_ADVISORY, reason: 'advisory_only' },
    writeScope: { status: CAP_ADVISORY, reason: 'advisory_only' },
    modelBind: { status: CAP_ADVISORY, reason: 'advisory_only' },
    fork: { status: CAP_UNSUPPORTED, reason: 'no_host_state_inheritance_api' },
    usageCache: { status: CAP_ADVISORY, reason: 'advisory_only' },
  }),
  'claude-code': Object.freeze({
    toolFiltering: { status: CAP_ADVISORY, reason: 'advisory_only' },
    skillCatalog: { status: CAP_ADVISORY, reason: 'advisory_only' },
    agentCatalog: { status: CAP_ADVISORY, reason: 'advisory_only' },
    writeScope: { status: CAP_ADVISORY, reason: 'advisory_only' },
    modelBind: { status: CAP_ADVISORY, reason: 'advisory_only' },
    fork: { status: CAP_UNSUPPORTED, reason: 'no_host_state_inheritance_api' },
    usageCache: { status: CAP_ADVISORY, reason: 'advisory_only' },
  }),
  'codex': Object.freeze({
    toolFiltering: { status: CAP_UNSUPPORTED, reason: 'no_host_tool_filtering_api' },
    skillCatalog: { status: CAP_ADVISORY, reason: 'advisory_only' },
    agentCatalog: { status: CAP_ADVISORY, reason: 'advisory_only' },
    writeScope: { status: CAP_UNSUPPORTED, reason: 'no_host_write_scope_api' },
    modelBind: { status: CAP_UNSUPPORTED, reason: 'no_host_model_binding_api' },
    fork: { status: CAP_UNSUPPORTED, reason: 'no_host_state_inheritance_api' },
    usageCache: { status: CAP_UNSUPPORTED, reason: 'no_provider_usage_api' },
  }),
  'owned-vm': Object.freeze({
    toolFiltering: { status: CAP_UNSUPPORTED, reason: 'no_child_tool_surface' },
    skillCatalog: { status: CAP_UNSUPPORTED, reason: 'no_child_catalog_surface' },
    agentCatalog: { status: CAP_UNSUPPORTED, reason: 'no_child_catalog_surface' },
    writeScope: { status: CAP_ADVISORY, reason: 'advisory_only' },
    modelBind: { status: CAP_UNSUPPORTED, reason: 'no_child_model_binding' },
    fork: { status: CAP_UNSUPPORTED, reason: 'no_host_state_inheritance_api' },
    usageCache: { status: CAP_UNSUPPORTED, reason: 'no_provider_usage_api' },
  }),
});

function capCell(status, reason, evidenceRef) {
  const cell = { status, reason: reason ?? null };
  if (typeof evidenceRef === 'string' && evidenceRef !== '') {
    cell.evidenceRef = evidenceRef;
  }
  return cell;
}

/**
 * Probe one lane's subagent-orchestration control surface.
 *
 * Never fabricates control: a host API UKit does not have stays
 * 'unsupported', advisory surfaces stay 'advisory', and 'supported' exists
 * only where UKit owns the mechanism (completionSignal — the eventStore
 * journal) or where the caller declared live evidence for a promotable
 * (default-'unverified') cell.
 *
 * @param {string|null|undefined} [host] lane name; undefined → ambient
 *   detectHost(opts.env) — ambiguous/absent markers resolve a null lane
 *   and every cell reports unverified/unsupported, never a guessed lane.
 * @param {object} [opts]
 * @param {object} [opts.env] env map for ambient detection
 * @param {boolean} [opts.liveHostE2E] declared live E2E evidence for the
 *   owned-runner spawn surface (same bar as probeHostAdapter)
 * @param {Object<string,string>} [opts.evidence] per-capability evidence
 *   refs; a promotable cell reports 'supported' only with BOTH live
 *   evidence context (liveHostE2E for spawn) and a non-empty ref.
 * @param {Function} [opts.spawnImpl] owned-runner primitive override
 * @param {Function} [opts.killImpl] owned-runner primitive override
 * @param {Function} [opts.probeImpl] owned-runner primitive override
 * @param {string} [opts.platform] default process.platform
 * @returns {{host:string|null, capabilities:
 *   Record<string,{status:string, reason:string|null, evidenceRef?:string}>}}
 */
export function probeSubagentCapabilities(host, opts = {}) {
  const lane = host === undefined || host === null
    ? detectHost(opts.env)
    : host;
  const resolved = SUBAGENT_CAPABILITY_LANES.includes(lane) ? lane : null;
  const capabilities = {};

  if (resolved === null) {
    // Unknown explicit name or unresolved ambient markers → conservative
    // fallback: runner-bound cells report the lane probe verdict, the rest
    // stay unverified. Nothing is ever guessed or faked supported.
    const probe = lane === undefined || lane === null
      ? { supported: HOST_UNSUPPORTED, reason: 'host_unresolved' }
      : probeHostAdapter(lane, opts);
    const unresolved = lane === undefined || lane === null;
    for (const cap of SUBAGENT_CAPABILITIES) {
      if (cap === 'spawn') {
        capabilities[cap] = capCell(
          unresolved || probe.supported !== HOST_UNSUPPORTED
            ? CAP_UNVERIFIED
            : CAP_UNSUPPORTED,
          unresolved ? 'host_unresolved' : (probe.reason ?? 'host_unresolved'),
        );
      } else {
        // completionSignal and every host-exposed control: unknown or
        // unresolved lane → unverified. The owned journal exists, but it
        // is never promised for a lane we cannot name.
        capabilities[cap] = capCell(
          CAP_UNVERIFIED,
          unresolved ? 'host_unresolved' : (probe.reason ?? 'unknown_host'),
        );
      }
    }
    return { host: resolved, capabilities };
  }

  const baselines = SUBAGENT_CAPABILITY_BASELINES[resolved];
  const runner = probeRunnerPrimitives(opts);
  const evidence = opts.evidence && typeof opts.evidence === 'object'
    ? opts.evidence
    : {};
  const liveSpawn = opts.liveHostE2E === true
    && typeof evidence.spawn === 'string'
    && evidence.spawn !== '';

  for (const cap of SUBAGENT_CAPABILITIES) {
    if (cap === 'spawn') {
      // Runner primitive status mirrors the lane probe; 'supported' only
      // with declared live E2E AND a cell-level evidenceRef.
      if (runner.supported === HOST_UNSUPPORTED) {
        capabilities.spawn = capCell(CAP_UNSUPPORTED, runner.reason);
      } else if (runner.supported === HOST_SUPPORTED && liveSpawn) {
        capabilities.spawn = capCell(CAP_SUPPORTED, null, evidence.spawn);
      } else {
        capabilities.spawn = capCell(
          CAP_UNVERIFIED,
          runner.supported === HOST_SUPPORTED
            ? 'evidence_ref_required'
            : runner.reason,
        );
      }
      continue;
    }
    if (cap === 'completionSignal') {
      capabilities.completionSignal = runner.supported === HOST_UNSUPPORTED
        ? capCell(CAP_UNSUPPORTED, runner.reason)
        : capCell(CAP_SUPPORTED, null, OWNED_COMPLETION_EVIDENCE);
      continue;
    }
    const base = baselines[cap];
    const ref = typeof evidence[cap] === 'string' && evidence[cap] !== ''
      ? evidence[cap]
      : null;
    if (base.status === CAP_UNVERIFIED && ref && runner.supported === HOST_SUPPORTED) {
      capabilities[cap] = capCell(CAP_SUPPORTED, null, ref);
    } else {
      capabilities[cap] = capCell(base.status, base.reason);
    }
  }
  return { host: resolved, capabilities };
}

// --- C89-003: ResultEnvelope ingestion on the owned runner (SPEC §5, §11) --
// `subagentOrchestrator.referenceHandoff.stage` gates the whole lane: 'off'
// (or absent/malformed config) is a typed no-op — no fs access, no schema
// work, the legacy stdout/stderr surface is byte-identical. When enabled the
// runner accepts a child's compact ResultEnvelope, verifies every evidence/
// artifact ref through `resolveRunArtifact` inside the run root, and returns
// the compact control result. An envelope that claims 'complete' while any
// of its evidence is missing, corrupt, truncated, or out-of-scope downgrades
// to 'partial' — false completeness is never served.

const REFERENCE_HANDOFF_FLAG = 'subagentOrchestrator.referenceHandoff.stage';
/** Cap on refs resolved per envelope — ingestion work stays bounded. */
const MAX_ENVELOPE_REFS = 64;

/**
 * Ingest one child ResultEnvelope on the owned runner.
 *
 * @param {object} args
 * @param {object} [args.config] runtime config (stage gate)
 * @param {string} args.runRoot run directory the refs are scoped to
 * @param {object} args.caller `{runId, role?}` — resolution authorization
 * @param {object} [args.contract] TaskContract the child ran under; when
 *   present it is validated before the envelope is even looked at
 * @param {object} args.envelope ResultEnvelope v1
 * @returns {Promise<{ok:false, code:string, errors?:string[]}
 *          |{ok:true, status:string, summary:string, claims:object[],
 *            resolvedRefs:object[], unresolvedRefs:object[],
 *            provenance:object}>}
 */
export async function ingestResultEnvelope({
  config = null,
  runRoot,
  caller,
  contract,
  envelope,
} = {}) {
  if (resolveConfigStage(config, REFERENCE_HANDOFF_FLAG) === 'off') {
    return { ok: false, code: 'reference_handoff_off' };
  }
  if (contract !== undefined) {
    const v = validateTaskContract(contract);
    if (!v.valid) return { ok: false, code: 'invalid_contract', errors: v.errors };
  }
  const v = validateResultEnvelope(envelope);
  if (!v.valid) return { ok: false, code: 'invalid_envelope', errors: v.errors };

  // Review fix (C89 R1): claim-level evidenceRefs were schema-validated but
  // never resolved — a 'complete' envelope with all claim evidence missing
  // would still report complete. Resolve every declared ref through the same
  // bounded loop; failures land in unresolvedRefs and downgrade status.
  const claimRefs = (envelope.claims ?? []).flatMap((claim) => claim.evidenceRefs ?? []);
  const refs = [...envelope.evidenceRefs, ...envelope.artifactRefs, ...claimRefs];
  const resolvedRefs = [];
  const unresolvedRefs = [...envelope.unresolved];
  for (const ref of refs.slice(0, MAX_ENVELOPE_REFS)) {
    const resolved = await resolveRunArtifact(ref, { runRoot, caller });
    if (resolved.status === 'unavailable') {
      unresolvedRefs.push({ ref, reason: resolved.reason });
    } else {
      resolvedRefs.push({ ref, verified: true, sha256: resolved.sha256 });
      if (resolved.truncated === true) {
        unresolvedRefs.push({ ref, reason: 'truncated' });
      }
    }
  }
  for (const ref of refs.slice(MAX_ENVELOPE_REFS)) {
    unresolvedRefs.push({ ref, reason: 'ref_cap_exceeded' });
  }

  // Never upgrade a child's own status; 'complete' downgrades to 'partial'
  // the moment any declared evidence fails to resolve verified.
  const status = envelope.status === 'complete' && unresolvedRefs.length > 0
    ? 'partial'
    : envelope.status;

  return {
    ok: true,
    status,
    summary: envelope.summary,
    claims: envelope.claims,
    resolvedRefs,
    unresolvedRefs,
    provenance: envelope.provenance,
  };
}
