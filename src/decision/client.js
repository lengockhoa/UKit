/**
 * client.js (TASK-002 / M07)
 *
 * Typed client for the owner's LOCAL `unic-decision` model in UNIC Provider.
 * It uses Lava/JEV technology and is NOT an LLM. OpenAI-compatible
 * `POST <baseUrl>/v1/chat/completions` is only its interoperability transport,
 * not evidence of remote hosting, generative semantics, or LLM pricing.
 * See docs/pstack/UNIC_DECISION_SPEC.md (identity, §3/§15/§16).
 *
 * Prefer bounded classify/select/rank/score questions when decisionPlane.stage
 * enables the caller; derive candidates in code, pass compact state and typed
 * questions to createDecisionClient(...).requestBatch({ statePacket, questions }),
 * then validate the outcome and retain deterministic safety/permission gates.
 * The client does not itself switch a disabled rollout stage on.
 *
 * - Endpoint + credentials resolve via gatewayProbe env indirection only —
 *   no literal keys, no new credential store.
 * - Auth uses ONLY the lane's own key (UKIT_DECISION_API_KEY / gatewayDecision.json);
 *   scheme 'auth-token' → `Authorization: Bearer`, 'api-key' → `x-api-key`.
 *   Claude/engine credentials are never forwarded; no key → 'unavailable',
 *   zero requests (3.5.40 security fix).
 * - Typed outcomes: accepted | abstained | invalid | unavailable | timeout |
 *   blocked-sensitive | unsupported.
 * - One bounded same-request retry for transient failures inside deadlineMs;
 *   circuit breaker (failureThreshold + cooldownMs) short-circuits to
 *   'unavailable' while open.
 * - `tool_calls` in responses are data only — parsed, never dispatched.
 */

import { createHash } from 'node:crypto';
import {
  resolveDecisionBaseUrl,
  resolveDecisionApiKey,
} from '../core/gatewayProbe.js';
import {
  encodeBatch,
  parseBatchResponse,
  classifyLanguage,
  DECISION_CONTRACT_VERSION,
  observedModelOf,
} from './protocol.js';
import {
  redactStatePacket,
  assertStateBudget,
  serializeStatePacket,
} from './statePacket.js';

const DEFAULT_CHECKPOINTS = {
  // Locked 2026-09-26: every language class routes to the single
  // credential-safe 'unic-decision' model — the provider swaps the backend
  // (Lava/JEV) behind that name, so UKit never needs per-class variants.
  default: 'unic-decision',
  english: 'unic-decision',
  unknownLanguage: 'unic-decision',
};
// Credential-safe alias: every UNIC decision credential binds the bare name.
// On model_not_found the client falls back here once per batch — the bare
// name is also the only checkpoint name UKit ever sends.
const FALLBACK_CHECKPOINT = 'unic-decision';

const DEFAULT_TIMEOUT_MS = 5000;

// Join `<baseUrl>/v1/chat/completions` tolerantly: users reasonably paste a
// base that already ends in /v1 (OpenAI convention). Strip a trailing /v1
// before appending so `.../v1` and `.../` yield the same endpoint.
function decisionCompletionsUrl(baseUrl) {
  const trimmed = String(baseUrl).replace(/\/+$/, '').replace(/\/v1$/i, '');
  return `${trimmed}/v1/chat/completions`;
}

const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_BREAKER = { failureThreshold: 3, cooldownMs: 30_000 };

function decisionPlaneConfig(config) {
  const dp = config?.decisionPlane ?? config ?? {};
  return dp && typeof dp === 'object' ? dp : {};
}

/**
 * Checkpoint resolution (UNIC_DECISION_SPEC §3 / FR-004):
 *   multilingual → checkpoints.default   (laya-multilingual)
 *   english      → checkpoints.english   (laya) — only for proven-English state
 *   unknown      → checkpoints.unknownLanguage (auto)
 * The English checkpoint NEVER receives Vietnamese/mixed state — callers must
 * pass the output of `classifyLanguage`, not a guess.
 *
 * @param {'english'|'multilingual'|'unknown'} languageClass
 * @param {object} config runtime config (or the decisionPlane block itself)
 * @returns {string} checkpoint model id
 */
export function resolveCheckpoint(languageClass, config) {
  const checkpoints = {
    ...DEFAULT_CHECKPOINTS,
    ...(decisionPlaneConfig(config).checkpoints ?? {}),
  };
  if (languageClass === 'english') return checkpoints.english;
  if (languageClass === 'unknown') return checkpoints.unknownLanguage;
  return checkpoints.default;
}

// Latency classes for receipts — bands, never raw volatile numbers.
function latencyClass(ms) {
  if (!Number.isFinite(ms) || ms < 0) return 'unknown';
  if (ms < 250) return 'fast';
  if (ms < 2000) return 'normal';
  return 'slow';
}

function requestFingerprint(body) {
  return createHash('sha256').update(body).digest('hex').slice(0, 16);
}

function buildAuthHeaders(key) {
  if (!key?.value) return {};
  if (key.scheme === 'auth-token') {
    return { Authorization: `Bearer ${key.value}` };
  }
  return { 'x-api-key': key.value };
}

function isTransientStatus(status) {
  return status === 429 || (status >= 500 && status <= 599);
}

// The UNIC decision endpoint streams the completion even without stream:true —
// the body is one JSON object followed by an SSE "data: [DONE]" trailer.
// Parse the first JSON object, ignore the trailer.
function parseMaybeSse(text) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed.startsWith('{')) {
    // SSE frames: a single full-completion payload parses directly; a chunked
    // stream is one chunk object per `data:` frame and needs delta merge.
    const payloads = trimmed
      .split('\n')
      .filter((line) => line.startsWith('data:') && !line.includes('[DONE]'))
      .map((line) => line.slice(5).trim());
    const chunks = [];
    for (const payload of payloads) {
      try {
        const parsed = JSON.parse(payload);
        if (parsed && typeof parsed === 'object') chunks.push(parsed);
      } catch { /* unparseable frame — drop it, merge what survives */ }
    }
    try {
      const joined = JSON.parse(payloads.join('') || trimmed);
      // A lone `data:` frame may itself be one chunk object — merge it so
      // callers always see a completion, never a raw chunk.
      if (joined?.choices?.[0]?.delta === undefined) return joined;
    } catch { /* joined payload is not one object — merge chunks below */ }
    if (chunks.length > 0) return mergeSseChunks(chunks);
    return JSON.parse(trimmed); // let the caller map the parse error
  }
  // JSON object possibly followed by a glued SSE trailer (`}data: [DONE]`,
  // observed live) — extract the balanced object, strings/comments aware.
  let depth = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '"' || ch === "'") {
      for (let j = i + 1; j < trimmed.length; j += 1) {
        if (trimmed[j] === '\\') j += 1;
        else if (trimmed[j] === ch) { i = j; break; }
      }
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return JSON.parse(trimmed.slice(0, i + 1));
    }
  }
  return JSON.parse(trimmed);
}

// Fold chat.completion.chunk frames into a single completion-shaped object:
// deltas merge into `choices[0].message`, per-index tool_calls arguments
// concatenate. Throws (typed malformed-response upstream) when no chunk is
// usable.
function mergeSseChunks(chunks) {
  const mergedCalls = [];
  let finishReason = null;
  let role = null;
  for (const chunk of chunks) {
    const choice = chunk?.choices?.[0];
    if (!choice) continue;
    if (choice.finish_reason) finishReason = choice.finish_reason;
    const delta = choice.delta ?? {};
    if (delta.role) role = delta.role;
    for (const call of delta.tool_calls ?? []) {
      const slot = mergedCalls[call.index ?? 0] ??= {
        id: call.id ?? null,
        type: call.type ?? 'function',
        function: { name: call.function?.name ?? '', arguments: '' },
      };
      if (call.function?.arguments) slot.function.arguments += call.function.arguments;
    }
  }
  if (mergedCalls.length === 0) {
    throw new SyntaxError('unusable SSE stream — no tool_call chunks');
  }
  return {
    choices: [{
      index: 0,
      finish_reason: finishReason,
      message: { role: role ?? 'assistant', content: null, tool_calls: mergedCalls },
    }],
  };
}

// Abort-aware race: fetch's signal does not cover res.text()/res.json() once
// headers arrived, and injected transports may ignore it entirely — the read
// is bounded by the caller's remaining deadline either way.
function abortError() {
  return new DOMException('The operation was aborted.', 'AbortError');
}

function raceAbort(promise, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(signal.reason ?? abortError()); return; }
    const onAbort = () => reject(signal.reason ?? abortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    Promise.resolve(promise).then(
      (v) => { signal?.removeEventListener('abort', onAbort); resolve(v); },
      (e) => { signal?.removeEventListener('abort', onAbort); reject(e); },
    );
  });
}

async function readResponseBody(res) {
  if (res && typeof res.text === 'function') return parseMaybeSse(await res.text());
  if (res && typeof res.json === 'function') return res.json();
  return res;
}

/**
 * Create a decision client.
 *
 * @param {{config?: object, transport?: Function, now?: Function,
 *          projectRoot?: string, homeDir?: string, env?: object}} options
 *   transport: fetch-compatible `async (url, init) => response`; tests inject a
 *   fake — the client itself performs no I/O beyond it.
 *   now: ms clock, injectable for deterministic circuit-breaker tests.
 * @returns {{requestBatch: Function, healthProbe: Function, circuitState: Function}}
 */
export function createDecisionClient({
  config,
  transport = globalThis.fetch?.bind(globalThis),
  now = () => Date.now(),
  projectRoot,
  homeDir,
  env = process.env,
} = {}) {
  const dp = decisionPlaneConfig(config);
  const breakerCfg = { ...DEFAULT_BREAKER, ...(dp.circuitBreaker ?? {}) };
  const timeoutMs = Number.isFinite(dp.timeoutMs) ? dp.timeoutMs : DEFAULT_TIMEOUT_MS;
  const maxStateTokens = dp.maxStateTokens ?? {};

  // Circuit breaker state: consecutive transport-level failures open the
  // circuit; after cooldownMs a single half-open probe is allowed through.
  let consecutiveFailures = 0;
  let openedAt = null;
  // Half-open admits exactly one in-flight probe; concurrent callers get a
  // defined contention result instead of piling onto a possibly-dead gateway.
  let probeInFlight = false;

  function circuitState() {
    if (openedAt === null) return 'closed';
    return now() - openedAt >= breakerCfg.cooldownMs ? 'half-open' : 'open';
  }

  function recordSuccess() {
    consecutiveFailures = 0;
    openedAt = null;
  }

  function recordFailure() {
    consecutiveFailures += 1;
    if (consecutiveFailures >= breakerCfg.failureThreshold && openedAt === null) {
      openedAt = now();
    }
  }

  function outcome(status, extra = {}) {
    return {
      status,
      finishReason: null,
      answers: [],
      circuitState: circuitState(),
      ...extra,
    };
  }

  async function resolveEndpoint() {
    // Decision lane resolves its own endpoint (gatewayDecision.json →
    // env → openai.unicjsc.com default), independent of the host's LLM
    // endpoint — the UNIC provider is used even when the engine points
    // elsewhere.
    const base = await resolveDecisionBaseUrl({ projectRoot, homeDir, env });
    if (!base?.baseUrl) return null;
    const key = await resolveDecisionApiKey({ projectRoot, homeDir, env });
    if (!key?.value) return { missingKey: true };
    return {
      url: `${decisionCompletionsUrl(base.baseUrl)}`,
      headers: buildAuthHeaders(key),
    };
  }

  // `deadlineAt` covers the WHOLE request lifetime — headers plus body
  // consumption — not just the fetch() call. The abort timer is cleared only
  // by release(), invoked after readBody()/discard() settle or on transport
  // failure; until then a stalled body still aborts (W3-UD1).
  async function postWithDeadline(url, headers, body, deadlineAt) {
    const controller = new AbortController();
    const remaining = () => deadlineAt - now();
    const timer = setTimeout(() => controller.abort(), Math.max(0, remaining()));
    const release = () => {
      clearTimeout(timer);
      controller.abort(); // signal any stale readers; settled callers unaffected
    };
    let res;
    try {
      // Race the transport await too — a transport that ignores the abort
      // signal (or a hung socket before headers) must not outlive deadlineAt.
      res = await raceAbort(
        transport(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body,
          signal: controller.signal,
        }),
        controller.signal,
      );
    } catch (err) {
      release();
      throw err;
    }
    const readBody = async (target = res) => {
      try {
        return await raceAbort(readResponseBody(target), controller.signal);
      } finally {
        release();
      }
    };
    // Release the socket without parsing — the caller only needed headers.
    const discard = async () => {
      try {
        if (typeof res?.body?.cancel === 'function') await res.body.cancel();
        else if (typeof res?.text === 'function') {
          await raceAbort(res.text(), controller.signal);
        } else if (typeof res?.destroy === 'function') res.destroy();
      } catch { /* best-effort release */ }
      release();
    };
    return { res, readBody, discard };
  }

  /**
   * Send one C13 batch. `batch` = {batchId?, boundary?, statePacket, questions,
   * deadlineMs?}. Returns a typed DecisionBatchResult; never throws for
   * transport-level failures.
   */
  async function requestBatch(batch) {
    if (dp.enabled === false) {
      return outcome('unavailable', { fallbackCode: 'decision-plane-disabled' });
    }
    if (circuitState() === 'open' || probeInFlight) {
      return outcome('unavailable', { fallbackCode: 'circuit-open' });
    }
    if (!transport) {
      return outcome('unsupported', { fallbackCode: 'no-transport' });
    }
    const questions = Array.isArray(batch?.questions) ? batch.questions : [];
    if (questions.length === 0) {
      return outcome('invalid', { fallbackCode: 'empty-batch' });
    }

    if (questions.some(q => q === null || typeof q !== 'object' || Array.isArray(q))) {
      return outcome('invalid', { fallbackCode: 'malformed-question' });
    }

    const maxBatch = dp.maxBatchQuestions ?? 8;
    const maxEnum = dp.maxEnumLabels ?? 11;
    if (![maxBatch, maxEnum].every(n => Number.isInteger(n) && n > 0)) {
      return outcome('unsupported', { fallbackCode: 'invalid-decision-limits' });
    }
    if (questions.length > maxBatch) {
      return outcome('unsupported', { fallbackCode: 'max-batch-questions' });
    }
    if (questions.some(q => Array.isArray(q.candidates) && q.candidates.length > maxEnum)) {
      return outcome('unsupported', { fallbackCode: 'max-enum-labels' });
    }
    if (new Set(questions.map(q => q.decisionKey)).size !== questions.length) {
      return outcome('invalid', { fallbackCode: 'duplicate-question' });
    }

    // Language classification covers state + question text; the English
    // checkpoint is reachable only when the whole request proves English.
    // Malformed batch input (cyclic state, non-serializable values, internal
    // budget-gate faults) resolves to a typed 'invalid' outcome instead of
    // throwing — requestBatch never throws (unic-decision.mjs:575-586 parity).
    let serialized;
    let checkpoint;
    try {
      serialized = serializeStatePacket(batch.statePacket ?? {});
      const questionText = questions
        .map(
          (q) =>
            `${q.decisionKey} ${q.instruction} ${(q.candidates ?? []).join(' ')}`,
        )
        .join(' ');
      const languageClass = classifyLanguage(`${serialized} ${questionText}`);
      checkpoint = resolveCheckpoint(languageClass, config);

      // Budget gate — oversize state is never silently truncated.
      assertStateBudget(serialized, languageClass, maxStateTokens);
    } catch (err) {
      if (err?.code === 'state-too-large') {
        return outcome('invalid', {
          fallbackCode: 'state-too-large',
          checkpoint: checkpoint ?? null,
        });
      }
      return outcome('invalid', {
        fallbackCode: 'malformed-question',
        checkpoint: checkpoint ?? null,
        detail: err?.message ?? String(err),
      });
    }

    // Sensitive-value gate before serialization leaves the process.
    const gate = redactStatePacket(serialized, { config });
    if (gate.status === 'blocked-sensitive') {
      return outcome('blocked-sensitive', { checkpoint });
    }

    // Claim the half-open probe slot synchronously — before the first await —
    // so concurrent callers see probeInFlight and get 'circuit-open' instead
    // of a second probe. finally clears it on every exit path.
    const probing = circuitState() === 'half-open';
    if (probing) probeInFlight = true;
    try {
      const endpoint = await resolveEndpoint();
      if (endpoint?.missingKey) {
        return outcome('unavailable', {
          fallbackCode: 'decision-key-unconfigured',
          checkpoint,
        });
      }
      if (!endpoint) {
        return outcome('unsupported', {
          fallbackCode: 'endpoint-unconfigured',
          checkpoint,
        });
      }

      let body;
      try {
        body = JSON.stringify(
          encodeBatch({ model: checkpoint, statePacket: serialized, questions }),
        );
      } catch (error) {
        return outcome('invalid', {
          fallbackCode: 'malformed-question',
          checkpoint,
          detail: error?.message ?? String(error),
        });
      }
      let fingerprint = requestFingerprint(body);
      const deadlineMs = Number.isFinite(batch?.deadlineMs)
        ? batch.deadlineMs
        : timeoutMs;
      // Cumulative budget: every attempt (headers AND body read) must finish
      // before deadlineAt — retries share the caller's budget, they do not
      // each get a fresh deadlineMs (W3-UD2).
      const deadlineAt = now() + deadlineMs;

      // A half-open probe is a single trial — no retry against a possibly-dead
      // gateway; a closed circuit gets the bounded transient retry.
      const maxAttempts = probing ? 1 : 1 + DEFAULT_MAX_RETRIES;
      let lastError = null;
      let lastStatus = null;
      let httpStatus = null;
      for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
        const startedAt = now();
        if (deadlineAt - startedAt <= 0) {
          lastError = 'timeout';
          lastStatus = null;
          httpStatus = null;
          break;
        }
        let call;
        try {
          call = await postWithDeadline(endpoint.url, endpoint.headers, body, deadlineAt);
        } catch (err) {
          const isTimeout =
            err?.name === 'AbortError' || err?.code === 'ABORT_ERR';
          lastError = isTimeout ? 'timeout' : 'unavailable';
          lastStatus = null;
          httpStatus = null;
          // Timeouts never retry; transient transport errors retry once inside
          // the remaining budget.
          if (isTimeout || attempt + 1 >= maxAttempts) break;
          continue;
        }
        const { res, readBody, discard } = call;

        const status = res?.status ?? (res?.ok === false ? 500 : 200);
        if (res?.ok === false || status < 200 || status >= 300) {
          // A checkpoint without bound credentials returns a 4xx
          // model_not_found body — retry once on the bare `unic-decision`
          // model, the credential-safe alias the owner provisions first.
          if (checkpoint !== FALLBACK_CHECKPOINT) {
            let notFound = status === 404;
            let consumed = false;
            try {
              const clone = typeof res?.clone === 'function' ? res.clone() : null;
              if (clone) {
                const errBody = await readBody(clone);
                consumed = true;
                if (errBody?.error?.code === 'model_not_found') notFound = true;
              }
            } catch { /* keep status-based guess */ }
            if (notFound) {
              if (!consumed) await discard();
              checkpoint = FALLBACK_CHECKPOINT;
              try {
                body = JSON.stringify(
                  encodeBatch({ model: checkpoint, statePacket: serialized, questions }),
                );
              } catch { /* keep prior body */ }
              // The receipt hash must cover the bytes actually sent — after
              // the fallback re-encode the original fingerprint is stale.
              fingerprint = requestFingerprint(body);
              continue;
            }
          }
          await discard();
          if (isTransientStatus(status) && attempt + 1 < maxAttempts) continue;
          if (status === 401 || status === 403) {
            lastError = 'unavailable';
            lastStatus = 'auth-rejected';
            httpStatus = status;
          } else if (status === 400 || status === 404 || status === 422) {
            lastError = 'unsupported';
            lastStatus = 'endpoint-rejected';
            httpStatus = status;
          } else {
            lastError = 'unavailable';
            lastStatus = 'gateway-error';
            httpStatus = status;
          }
          break;
        }

        let parsed;
        try {
          parsed = await readBody();
        } catch (err) {
          if (err?.name === 'AbortError' || err?.code === 'ABORT_ERR') {
            // The body stream outlived the deadline — typed timeout, not a
            // malformed response.
            lastError = 'timeout';
            lastStatus = null;
            httpStatus = null;
          } else {
            lastError = 'invalid';
            lastStatus = 'malformed-response';
            httpStatus = null;
          }
          break;
        }

        const result = parseBatchResponse(parsed, questions);
        recordSuccess();
        return {
          batchId: batch?.batchId ?? null,
          checkpoint,
          finishReason: result.finishReason,
          status: result.status,
          answers: result.answers,
          contractVersion: DECISION_CONTRACT_VERSION,
          observedModel: observedModelOf(parsed),
          requestFingerprint: fingerprint,
          latencyClass: latencyClass(now() - startedAt),
          circuitState: circuitState(),
        };
      }

      // Only transport-class failures (timeout/unavailable) count toward the
      // breaker — deterministic outcomes (unsupported endpoint, malformed body,
      // auth rejection) would otherwise open the circuit on a misconfigured
      // endpoint and mask the precise typed outcome behind circuit-open.
      if (lastError === 'timeout' || lastError === 'unavailable') {
        recordFailure();
        // A failed half-open probe re-opens the circuit with a fresh cooldown —
        // otherwise openedAt stays stale and the circuit is half-open forever,
        // probing a dead gateway on every request.
        if (probing) openedAt = now();
      }
      return outcome(lastError ?? 'unavailable', {
        batchId: batch?.batchId ?? null,
        checkpoint,
        fallbackCode:
          lastStatus ?? (lastError === 'timeout' ? 'deadline-exceeded' : 'transport-error'),
        ...(httpStatus !== null ? { httpStatus } : {}),
        requestFingerprint: fingerprint,
      });
    } finally {
      if (probing) probeInFlight = false;
    }
  }

  /**
   * Explicit no-tools health probe — the ONLY request allowed to carry no
   * tools (UNIC_DECISION_SPEC §9). Returns {status:'ok'|'unavailable'|...}.
   */
  async function healthProbe() {
    if (dp.enabled === false) return { status: 'unavailable' };
    if (!transport) return { status: 'unsupported' };
    const endpoint = await resolveEndpoint();
    if (endpoint?.missingKey) return { status: 'unavailable', fallbackCode: 'decision-key-unconfigured' };
    if (!endpoint) return { status: 'unsupported' };
    const checkpoint = resolveCheckpoint('multilingual', config);
    const body = JSON.stringify({
      model: checkpoint,
      messages: [{ role: 'user', content: 'ping' }],
      max_tokens: 1,
    });
    try {
      const { res, discard } = await postWithDeadline(
        endpoint.url,
        endpoint.headers,
        body,
        now() + timeoutMs,
      );
      const status = res?.status ?? (res?.ok === false ? 500 : 200);
      // The probe only needed the headers — cancel the body so the keep-alive
      // socket is released instead of idling to its own timeout.
      await discard();
      if (res?.ok === false || status < 200 || status >= 300) {
        return { status: 'unavailable', httpStatus: status };
      }
      return { status: 'ok', checkpoint };
    } catch (err) {
      return {
        status: err?.name === 'AbortError' ? 'timeout' : 'unavailable',
      };
    }
  }

  return { requestBatch, healthProbe, circuitState };
}
