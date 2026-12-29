/**
 * gatewayProbe.js (TASK-012)
 *
 * Live self-test for the gateway currently configured for Claude Code. Two sub-probes:
 *   - streaming: posts a tiny `stream: true` request and counts SSE frames + distinct body
 *     reads. All frames in one read = buffering (the 300s stall signature).
 *   - non-streaming: posts a tiny `stream: false` request. PASS only if HTTP 200 + body is
 *     an Anthropic Message (type === 'message' && Array.isArray(content)) AND a `request-id`
 *     header is present. This is the exact check whose absence let the 888-byte gateway
 *     error envelope slip through and kill the user's turn.
 *
 * Self-contained and hermetic: `fetchImpl` is injectable. `resolveGatewayBaseUrl` mirrors the
 * 3-tier probe order from template_project/.claude/ukit/index/unic-gateway.mjs (env → project
 * .claude/settings.json → home ~/.claude/settings.json) but is intentionally duplicated
 * here per PLAN.md §3 (cross-task coupling is the cheaper-than-it-looks debt — see plan).
 *
 * Never throws: any unexpected error in an individual probe is captured and reflected in the
 * returned result so the doctor wiring stays safe and the test harness stays deterministic.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseHostJson } from './fileOps.js';
import { fetchWithOwnRedirect, REDIRECT_HINT } from '../../template_project/.claude/ukit/index/unic-decision.mjs';

const GATEWAY_DOC = 'docs/GATEWAY.md';
const SETTINGS_RELATIVE_PROBE_PATH = path.join('.claude', 'settings.json');
// --- Decision-plane gateway resolution (UNIC_DECISION_MIGRATION backlog) -----
// The decision plane is a SEPARATE lane from the host's LLM endpoint: it must
// reach the UNIC OpenAI-compatible provider no matter what Claude Code/omp is
// configured to. Override chain (first hit wins, per field):
//   1. env UKIT_DECISION_BASE_URL / UKIT_DECISION_API_KEY / UKIT_DECISION_SCHEME
//   2. ~/.ukit/storage/gatewayDecision.json — fields are named exactly like
//      the env vars ({UKIT_DECISION_BASE_URL, UKIT_DECISION_API_KEY,
//      UKIT_DECISION_SCHEME}); one file per lane: gateway<Lane>.json.
//   3. ~/.ukit/storage/config.json -> "decisionGateway" (same env-style names)
//   4. DEFAULT_DECISION_BASE_URL (endpoint only).
// The API key has NO fallback: Claude/engine credentials (ANTHROPIC_*, Claude
// settings env) are never read or forwarded for this lane (3.5.40 security
// fix). Missing key → the caller returns 'unavailable' WITHOUT sending any
// request and deterministic policy stays authoritative.
export const DEFAULT_DECISION_BASE_URL = 'https://openai.unicjsc.com';
const USER_GATEWAY_REL = path.join('.ukit', 'storage', 'gatewayDecision.json');
const USER_CONFIG_REL = path.join('.ukit', 'storage', 'config.json');

function readUserDecisionBlock(homeDir) {
  if (!homeDir) return {};
  const g = safeReadJson(path.join(homeDir, USER_GATEWAY_REL));
  const c = safeReadJson(path.join(homeDir, USER_CONFIG_REL))?.decisionGateway;
  const gj = g && typeof g === 'object' ? g : null;
  const cj = c && typeof c === 'object' ? c : null;
  // Field-level merge — the lane file wins field-by-field over the config
  // block (env still outranks both, applied by the resolvers below).
  const srcOf = (field) => (pickString(gj?.[field]) ? 'gatewayDecision-json'
    : (pickString(cj?.[field]) ? 'ukit-config-json' : null));
  return {
    baseUrl: pickString(gj?.UKIT_DECISION_BASE_URL, cj?.UKIT_DECISION_BASE_URL),
    apiKey: pickString(gj?.UKIT_DECISION_API_KEY, cj?.UKIT_DECISION_API_KEY),
    scheme: pickString(gj?.UKIT_DECISION_SCHEME, cj?.UKIT_DECISION_SCHEME),
    baseUrlSource: srcOf('UKIT_DECISION_BASE_URL'),
    apiKeySource: srcOf('UKIT_DECISION_API_KEY'),
    source: gj ? 'gatewayDecision-json' : (cj ? 'ukit-config-json' : null),
  };
}

// Endpoint for the decision lane. Never throws; file and env malformed values
// are ignored, the default is the final fallback (not ANTHROPIC_BASE_URL —
// that env may point at a non-decision gateway). Env wins over the user files.
export function resolveDecisionBaseUrl({ homeDir = os.homedir(), env = process.env } = {}) {
  const fromEnv = pickString(env?.UKIT_DECISION_BASE_URL);
  if (fromEnv) return { baseUrl: fromEnv, source: 'env' };
  const block = readUserDecisionBlock(homeDir);
  if (block.baseUrl) return { baseUrl: block.baseUrl, source: block.baseUrlSource };
  return { baseUrl: DEFAULT_DECISION_BASE_URL, source: 'default' };
}

// API key for the decision lane. `scheme` (env UKIT_DECISION_SCHEME or the
// file field of the same name): 'auth-token' → Authorization: Bearer (UNIC
// OpenAI-compatible default) | 'api-key' → x-api-key. Only a key configured
// for this lane counts — never the host's Claude/engine token.
export function resolveDecisionApiKey({ projectRoot, homeDir = os.homedir(), env = process.env } = {}) {
  const envKey = pickString(env?.UKIT_DECISION_API_KEY);
  if (envKey) {
    const envScheme = env?.UKIT_DECISION_SCHEME === 'api-key' ? 'api-key' : 'auth-token';
    return { value: envKey, scheme: envScheme, source: 'env' };
  }
  const block = readUserDecisionBlock(homeDir);
  if (block.apiKey) {
    const scheme = block.scheme === 'api-key' ? 'api-key' : 'auth-token';
    return { value: block.apiKey, scheme, source: block.apiKeySource };
  }
  return { value: null, scheme: null, source: null };
}

function safeReadFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }
}

function safeReadJson(filePath) {
  const raw = safeReadFile(filePath);
  if (raw == null) return null;
  try {
    return parseHostJson(raw);
  } catch {
    return null;
  }
}

function pickString(...candidates) {
  for (const candidate of candidates) {
    if (typeof candidate === 'string' && candidate.length > 0) return candidate;
  }
  return null;
}

function readEnvBaseUrl(env) {
  const value = pickString(env?.ANTHROPIC_BASE_URL);
  return value ? { baseUrl: value, source: 'env' } : null;
}

function readSettingsBaseUrl(filePath) {
  const json = safeReadJson(filePath);
  if (!json || typeof json !== 'object') return null;
  const envBlock = json.env;
  if (!envBlock || typeof envBlock !== 'object') return null;
  const value = pickString(envBlock.ANTHROPIC_BASE_URL);
  return value ? { baseUrl: value, source: 'claude-settings' } : null;
}

/**
 * Detects the current custom-gateway base URL using the same 3-tier probe order as
 * `template_project/.claude/ukit/index/unic-gateway.mjs` (generalized — fires on any non-empty
 * value, not only the UNIC token):
 *   1. env.ANTHROPIC_BASE_URL
 *   2. <projectRoot>/.claude/settings.json -> env.ANTHROPIC_BASE_URL
 *   3. <homeDir>/.claude/settings.json -> env.ANTHROPIC_BASE_URL
 *
 * First hit wins. Never throws: a missing or malformed file in any tier is skipped.
 *
 * @param {{ projectRoot: string, homeDir?: string, env?: object }} options
 * @returns {Promise<{ baseUrl: string|null, source: 'env'|'claude-settings'|null }>}
 */
export async function resolveGatewayBaseUrl({
  projectRoot,
  homeDir = os.homedir(),
  env = process.env,
}) {
  const probes = [
    () => readEnvBaseUrl(env ?? {}),
    () => readSettingsBaseUrl(path.join(projectRoot, '.claude', 'settings.json')),
    () => readSettingsBaseUrl(path.join(homeDir, '.claude', 'settings.json')),
  ];
  for (const probe of probes) {
    try {
      const hit = probe();
      if (hit) return hit;
    } catch {
      // a single probe failing must never abort detection
    }
  }
  return { baseUrl: null, source: null };
}

function readSettingsEnvBlock(filePath) {
  const json = safeReadJson(filePath);
  if (!json || typeof json !== 'object') return null;
  const envBlock = json.env;
  if (!envBlock || typeof envBlock !== 'object' || Array.isArray(envBlock)) return null;
  return envBlock;
}

/**
 * Resolves the API key the probe should authenticate with, mirroring the same 3-tier probe
 * order as `resolveGatewayBaseUrl`: env → project `.claude/settings.json` env → home
 * `~/.claude/settings.json` env. Plain terminals do not export ANTHROPIC_* (Claude Code
 * injects its settings env only into its own sessions), so without the settings tiers
 * `ukit doctor --gateway` probes keyless and misreports an auth-gated gateway.
 *
 * The `scheme` field mirrors `pickApiKey`'s source (`'api-key'` → x-api-key,
 * `'auth-token'` → Authorization: Bearer) so callers can pass it straight into
 * `probeGateway` as `apiKeySource`. Never throws.
 *
 * @param {{ projectRoot: string, homeDir?: string, env?: object }} options
 * @returns {{ value: string|null, scheme: 'api-key'|'auth-token'|null,
 *             source: 'env'|'claude-settings'|null }}
 */
export function resolveGatewayApiKey({
  projectRoot,
  homeDir = os.homedir(),
  env = process.env,
} = {}) {
  const envKey = pickApiKey(env ?? {});
  if (envKey) {
    return { value: envKey.value, scheme: envKey.source, source: 'env' };
  }
  const settingsPaths = [
    ...(projectRoot ? [path.join(projectRoot, SETTINGS_RELATIVE_PROBE_PATH)] : []),
    // homeDir may be explicitly null — never let path.join throw (contract:
    // this resolver never throws).
    ...(homeDir ? [path.join(homeDir, SETTINGS_RELATIVE_PROBE_PATH)] : []),
  ];
  for (const settingsPath of settingsPaths) {
    const envBlock = readSettingsEnvBlock(settingsPath);
    if (!envBlock) continue;
    const key = pickApiKey(envBlock);
    if (key) {
      return { value: key.value, scheme: key.source, source: 'claude-settings' };
    }
  }
  return { value: null, scheme: null, source: null };
}

function pickApiKey(envLike) {
  if (!envLike || typeof envLike !== 'object') return null;
  // Source matters: ANTHROPIC_API_KEY is sent by Claude Code as `x-api-key`, while
  // ANTHROPIC_AUTH_TOKEN is sent by Claude Code as `Authorization: Bearer`. Sending
  // the wrong header causes token-auth gateways to 401 the probe.
  if (typeof envLike.ANTHROPIC_API_KEY === 'string' && envLike.ANTHROPIC_API_KEY.length > 0) {
    return { value: envLike.ANTHROPIC_API_KEY, source: 'api-key' };
  }
  if (typeof envLike.ANTHROPIC_AUTH_TOKEN === 'string' && envLike.ANTHROPIC_AUTH_TOKEN.length > 0) {
    return { value: envLike.ANTHROPIC_AUTH_TOKEN, source: 'auth-token' };
  }
  return null;
}

function pickModel(envLike) {
  if (!envLike || typeof envLike !== 'object') return null;
  // ANTHROPIC_MODEL wins, then the per-lane alias mappings Claude Code itself resolves
  // (2026-09-16 live evidence: alias-based gateways provision ONLY the mapped lane models;
  // probing the built-in default `claude-sonnet-4-5` returned HTTP 404 `model_not_found` /
  // "No active credentials for provider: claude" on a gateway whose real sessions work).
  return pickString(
    envLike.ANTHROPIC_MODEL,
    envLike.ANTHROPIC_DEFAULT_OPUS_MODEL,
    envLike.ANTHROPIC_DEFAULT_SONNET_MODEL,
    envLike.ANTHROPIC_DEFAULT_HAIKU_MODEL,
  );
}

// Minimal VALID Anthropic Messages API body. The probe only measures transport shape
// (SSE framing, Message envelope, request-id header) — not model capability — so the
// prompt is intentionally tiny ("ping", 1 token of headroom). `max_tokens: 16` keeps
// the call essentially free on a billed gateway.
function buildRequestBody({ stream, model }) {
  return JSON.stringify({
    model,
    max_tokens: 16,
    stream,
    messages: [{ role: 'user', content: 'ping' }],
  });
}

// Auth headers must mirror how Claude Code itself forwards each env var:
//   * ANTHROPIC_API_KEY     -> x-api-key (Anthropic-native)
//   * ANTHROPIC_AUTH_TOKEN  -> Authorization: Bearer (OpenAI-style / proxy gateways)
// Without this split, token-auth gateways 401 the probe even when transport shape is
// valid (Reviewer Round-1 important finding #3). `anthropic-version` is sent for BOTH
// schemes: it is required by Anthropic-native gateways and ignored by OpenAI-style proxies
// (2026-09-16 live evidence: the token-auth UNIC gateway returns 200 + valid Message with
// the header present).
function buildAuthHeaders(keyValue, keySource) {
  if (!keyValue) return {};
  if (keySource === 'auth-token') {
    return { Authorization: `Bearer ${keyValue}`, 'anthropic-version': '2023-06-01' };
  }
  // Default to the Anthropic-native scheme — covers explicit apiKey arg and
  // ANTHROPIC_API_KEY env (the dominant case).
  return { 'x-api-key': keyValue, 'anthropic-version': '2023-06-01' };
}

function getRequestId(headers) {
  if (!headers || typeof headers.get !== 'function') return null;
  return (
    pickString(headers.get('request-id'), headers.get('anthropic-request-id')) ?? null
  );
}

function parseSseEvents(text) {
  // SSE frame is the chunk between blank lines; we count distinct `data:` lines as a
  // pragmatic proxy for "events received" (matches what the gateway actually streams).
  const lines = text.split(/\r?\n/);
  let count = 0;
  for (const line of lines) {
    if (line.startsWith('data:')) count += 1;
  }
  return count;
}

// TASK-010 (error-body surfacing): on a non-OK response the gateway body often carries the
// operator-actionable cause (2026-09-16 live evidence: HTTP 404 + `{"error":{"message":"No
// active credentials for provider: anthropic"}}`). The read is bounded and the surfaced
// message is capped at 300 chars (PLAN §3/§4 contract) so a giant HTML error page can never
// flood the doctor output.
const ERROR_DETAIL_MAX_CHARS = 300;
const ERROR_BODY_MAX_CHARS = 4096;

async function readBodyTextBounded(response) {
  const body = response?.body;
  if (!body || typeof body.getReader !== 'function') return '';
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  try {
    while (text.length < ERROR_BODY_MAX_CHARS) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) text += decoder.decode(value, { stream: true });
    }
  } catch {
    // A failing/unreadable error body must never turn into a probe crash — fall back to
    // whatever was collected so far (possibly empty).
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // reader may already be released
    }
  }
  return text;
}

/**
 * Extracts the gateway error message from a non-OK response body:
 * `JSON.parse(text).error.message`, truncated to `ERROR_DETAIL_MAX_CHARS`. Returns `null`
 * when the body is missing, unreadable, non-JSON, or carries no error message — callers
 * then leave `errorDetail` unset and keep today's `HTTP <status>` wording. Never throws.
 */
async function extractErrorDetail(response) {
  const text = await readBodyTextBounded(response);
  if (!text) return null;
  let parsed = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const message =
    parsed && typeof parsed === 'object' && typeof parsed?.error?.message === 'string'
      ? parsed.error.message
      : null;
  if (!message) return null;
  if (message.length <= ERROR_DETAIL_MAX_CHARS) return message;
  // Never end on a lone high surrogate (cut inside an emoji).
  const cut = /[\ud800-\udbff]/.test(message[ERROR_DETAIL_MAX_CHARS - 1]) && /[\udc00-\udfff]/.test(message[ERROR_DETAIL_MAX_CHARS])
    ? ERROR_DETAIL_MAX_CHARS - 1 : ERROR_DETAIL_MAX_CHARS;
  return message.slice(0, cut);
}

/**
 * Streaming probe: posts `stream: true` and counts SSE frames + distinct body reads.
 *
 * Buffered (the stall signature) is defined as: the FIRST body read alone already yields
 * >=2 SSE events. A non-buffering gateway delivers events incrementally across reads; a
 * buffering gateway dumps everything in one read.
 *
 * @returns {Promise<{ ok: boolean, eventsReceived: number, firstEventMs: number|null,
 *                    chunks: number, buffered: boolean, error?: string,
 *                    errorDetail?: string|null }>}
 */
async function runStreamingProbe({ url, headers, body: requestBody, fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  try {
    const response = await fetchWithOwnRedirect(fetchImpl, url, {
      method: 'POST',
      headers,
      body: requestBody,
      signal: controller.signal,
    });
    if (!response?.ok) {
      return {
        ok: false,
        eventsReceived: 0,
        firstEventMs: null,
        chunks: 0,
        buffered: false,
        error: `HTTP ${response?.status ?? 'unknown'}`,
        errorDetail: response?.status >= 300 && response?.status < 400 ? REDIRECT_HINT : await extractErrorDetail(response),
      };
    }
    const body = response.body;
    if (!body || typeof body.getReader !== 'function') {
      return {
        ok: false,
        eventsReceived: 0,
        firstEventMs: null,
        chunks: 0,
        buffered: false,
        error: 'no readable body',
      };
    }
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let eventsReceived = 0;
    let chunks = 0;
    let firstEventMs = null;
    let buffered = false;
    let buffer = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (!value) continue;
        chunks += 1;
        buffer += decoder.decode(value, { stream: true });
        // Process complete SSE frames accumulated so far.
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? ''; // keep incomplete trailing chunk
        for (const frame of frames) {
          if (!frame.trim()) continue;
          const frameEvents = parseSseEvents(frame);
          if (frameEvents > 0) {
            if (firstEventMs === null) firstEventMs = Date.now() - startedAt;
            eventsReceived += frameEvents;
          }
        }
        // Buffered criterion: the first body read alone already yields >=2 SSE events.
        if (chunks === 1 && eventsReceived >= 2) {
          buffered = true;
        }
      }
      // Flush any trailing buffer (no terminating blank line).
      if (buffer.trim()) {
        const trailing = parseSseEvents(buffer);
        if (trailing > 0) {
          if (firstEventMs === null) firstEventMs = Date.now() - startedAt;
          eventsReceived += trailing;
          // If we never got a second read, treat it as buffered when at least 2 events landed.
          if (chunks < 2 && eventsReceived >= 2) buffered = true;
        }
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // reader may already be released
      }
    }
    const ok = eventsReceived >= 1 && !buffered;
    return {
      ok,
      eventsReceived,
      firstEventMs,
      chunks,
      buffered,
    };
  } catch (error) {
    return {
      ok: false,
      eventsReceived: 0,
      firstEventMs: null,
      chunks: 0,
      buffered: false,
      error: error?.message ?? String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Non-streaming probe: posts `stream: false` and asserts the response is a real Anthropic
 * Message with a `request-id` header. This is the missing check that let the 888-byte
 * gateway error envelope slip through Claude Code's retry path and kill the user's turn.
 *
 * @returns {Promise<{ ok: boolean, httpOk: boolean, isAnthropicMessage: boolean,
 *                    requestIdPresent: boolean, bodyBytes: number|null, error?: string,
 *                    errorDetail?: string|null }>}
 */
async function runNonStreamingProbe({ url, headers, body: requestBody, fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchWithOwnRedirect(fetchImpl, url, {
      method: 'POST',
      headers,
      body: requestBody,
      signal: controller.signal,
    });
    const httpOk = Boolean(response?.ok);
    const requestIdPresent = getRequestId(response?.headers) !== null;
    if (!response?.ok) {
      return {
        ok: false,
        httpOk: false,
        isAnthropicMessage: false,
        requestIdPresent,
        bodyBytes: null,
        error: `HTTP ${response?.status ?? 'unknown'}`,
        errorDetail: response?.status >= 300 && response?.status < 400 ? REDIRECT_HINT : await extractErrorDetail(response),
      };
    }
    const body = response.body;
    if (!body || typeof body.getReader !== 'function') {
      return {
        ok: false,
        httpOk: true,
        isAnthropicMessage: false,
        requestIdPresent,
        bodyBytes: null,
        error: 'no readable body',
      };
    }
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value) text += decoder.decode(value, { stream: true });
      }
    } finally {
      try {
        reader.releaseLock();
      } catch {
        // reader may already be released
      }
    }
    const bodyBytes = Buffer.byteLength(text, 'utf8');
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const isAnthropicMessage =
      parsed !== null &&
      typeof parsed === 'object' &&
      parsed.type === 'message' &&
      Array.isArray(parsed.content);
    // 2026-09-16 live re-classification: the real UNIC gateway returns HTTP 200 + a valid
    // Anthropic Message with NO request-id header, and real sessions complete fine — the
    // hard pass/fail gate is the Message shape (which still catches the 888-byte error-
    // envelope class). A missing request-id is reported as an advisory hint instead of a
    // hard fail; see GATEWAY_DOC §3.
    const ok = isAnthropicMessage;
    return {
      ok,
      httpOk: true,
      isAnthropicMessage,
      requestIdPresent,
      bodyBytes,
    };
  } catch (error) {
    return {
      ok: false,
      httpOk: false,
      isAnthropicMessage: false,
      requestIdPresent: false,
      bodyBytes: null,
      error: error?.message ?? String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Migration-contract exemption (decision plane): the two `fetchImpl` calls below
 * are the ONLY generic-LLM HTTP calls under src/. They are diagnostic-only —
 * connectivity probes that send a trivial "pong?" message and measure the
 * transport (SSE events, buffering, Anthropic Message shape) — and are
 * intentionally NOT routed through the decision plane: no bounded verdict
 * vocabulary exists for a connectivity probe. Keep-as-probe; do not migrate.
 *
 * Runs both probes against `baseUrl`. Returns a structured result; never propagates exceptions
 * — every failure is reflected in the returned object so the CLI can print it.
 *
 * @param {{ baseUrl: string, apiKey?: string|null, model?: string|null,
 *           env?: object, fetchImpl?: typeof fetch, timeoutMs?: number }} options
 */
export async function probeGateway({
  baseUrl,
  apiKey = null,
  apiKeySource = null,
  model = null,
  env = process.env,
  fetchImpl = globalThis.fetch,
  timeoutMs = 30000,
}) {
  // Resolve effective api key + its source. Order of precedence matches Claude Code
  // itself: explicit apiKey arg wins; otherwise we read from env, preserving which env
  // var produced it so we can pick the matching header scheme.
  const envKey = pickApiKey(env);
  const resolvedValue = pickString(apiKey, envKey?.value) ?? null;
  const resolvedSource = apiKey
    ? (apiKeySource ?? 'api-key')
    : (envKey?.source ?? null);
  const effectiveModel = pickString(model, pickModel(env)) ?? 'claude-sonnet-4-5';

  // Contract: never propagates exceptions — a missing/non-string baseUrl is a
  // structured failure, not a TypeError on `.replace`.
  if (typeof baseUrl !== 'string' || baseUrl.trim().length === 0) {
    const failure = (error) => ({
      ok: false,
      eventsReceived: 0,
      firstEventMs: null,
      chunks: 0,
      buffered: false,
      httpOk: false,
      isAnthropicMessage: false,
      requestIdPresent: false,
      bodyBytes: null,
      error,
    });
    const reason = 'invalid baseUrl (non-empty string required)';
    return {
      streaming: failure(reason),
      nonStreaming: failure(reason),
      verdict: 'fail',
      hints: [`Gateway probe could not run: ${reason} — see ${GATEWAY_DOC}.`],
      model: effectiveModel,
    };
  }

  const url = `${baseUrl.replace(/\/+$/, '')}/v1/messages`;
  const headers = {
    'content-type': 'application/json',
    ...buildAuthHeaders(resolvedValue, resolvedSource),
  };

  const streamBody = buildRequestBody({ stream: true, model: effectiveModel });
  const nonStreamBody = buildRequestBody({ stream: false, model: effectiveModel });

  const [streaming, nonStreaming] = await Promise.all([
    runStreamingProbe({ url, headers, body: streamBody, fetchImpl, timeoutMs }),
    runNonStreamingProbe({ url, headers, body: nonStreamBody, fetchImpl, timeoutMs }),
  ]);

  const hints = [];
  if (!streaming.ok) {
    if (streaming.buffered) {
      hints.push(
        `Gateway buffers the entire stream (the stall signature). Managed posture: keep CLAUDE_STREAM_IDLE_TIMEOUT_MS low so the idle watchdog fires, and keep the non-streaming fallback ENABLED so the aborted stream recovers via a non-streaming retry; see ${GATEWAY_DOC}.`,
      );
    } else if (streaming.error) {
      const gatewayCause = streaming.errorDetail ? ` — ${streaming.errorDetail}` : '';
      hints.push(
        `Streaming probe failed: ${streaming.error}${gatewayCause} (probed model: ${effectiveModel}) — see ${GATEWAY_DOC}.`,
      );
    } else {
      hints.push(
        `Streaming probe returned no SSE events — see ${GATEWAY_DOC}.`,
      );
    }
  }
  if (!nonStreaming.ok) {
    if (nonStreaming.httpOk && !nonStreaming.isAnthropicMessage) {
      hints.push(
        `Non-streaming route returned JSON but not an Anthropic Message — leave CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK=1 (fallback must stay off); see ${GATEWAY_DOC}.`,
      );
    } else if (nonStreaming.error) {
      const gatewayCause = nonStreaming.errorDetail ? ` — ${nonStreaming.errorDetail}` : '';
      hints.push(
        `Non-streaming probe failed: ${nonStreaming.error}${gatewayCause} (probed model: ${effectiveModel}) — see ${GATEWAY_DOC}.`,
      );
    } else {
      hints.push(`Non-streaming probe failed — see ${GATEWAY_DOC}.`);
    }
  }
  if (nonStreaming.httpOk && nonStreaming.isAnthropicMessage && !nonStreaming.requestIdPresent) {
    hints.push(
      `Gateway did not set a request-id (or anthropic-request-id) header — advisory only, diagnosability is degraded but transport works; see ${GATEWAY_DOC}.`,
    );
  }

  const verdict = streaming.ok && nonStreaming.ok ? 'pass' : 'fail';
  return { streaming, nonStreaming, verdict, hints, model: effectiveModel };
}