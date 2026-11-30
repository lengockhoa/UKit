import { describe, it, expect } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  resolveGatewayBaseUrl,
  resolveGatewayApiKey,
  probeGateway,
} from '../../src/core/gatewayProbe.js';

// Helper: build a ReadableStream from an array of string chunks. Each chunk is yielded
// sequentially by `pull()`, so a `getReader()` reading one chunk at a time yields separate
// "reads" per chunk. A stream built with one chunk yields all bytes in one read.
function makeStreamFromChunks(chunks) {
  const encoder = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) {
        controller.enqueue(encoder.encode(chunks[i]));
        i += 1;
      } else {
        controller.close();
      }
    },
  });
}

function makeSingleChunkStream(text) {
  return makeStreamFromChunks([text]);
}

// Build an SSE payload body: a couple of `event: message_start` + `data: {...}` lines spread
// across the chunks so the streaming probe can count multiple events spread across reads.
function buildHealthyStreamingBody() {
  const start = 'event: message_start\ndata: {"type":"message_start"}\n\n';
  const delta =
    'event: content_block_delta\ndata: {"type":"content_block_delta","delta":{"type":"text_delta","text":"ok"}}\n\n';
  const stop = 'event: message_stop\ndata: {"type":"message_stop"}\n\n';
  // Spread across 3 chunks so the first read alone yields only 1 event and the probe sees
  // events across multiple reads (=> not buffered).
  return [start, delta, stop];
}

function buildHealthyNonStreamingBody() {
  return JSON.stringify({
    type: 'message',
    id: 'msg_01abc',
    content: [{ type: 'text', text: 'hi' }],
  });
}

function buildMalformedEnvelopeBody() {
  return JSON.stringify({
    error: { type: 'overloaded_error', message: 'gateway busy' },
  });
}

function makeHeaders(entries) {
  const map = new Map();
  for (const [k, v] of entries) map.set(k.toLowerCase(), v);
  return {
    get(name) {
      return map.get(String(name).toLowerCase()) ?? null;
    },
  };
}

function makeFetchOk({ streamingChunks, nonStreamingBody, requestId = 'req_test_001' }) {
  return async (_url, options = {}) => {
    const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
    if (isStream) {
      return {
        ok: true,
        status: 200,
        headers: makeHeaders([['content-type', 'text/event-stream'], ['request-id', requestId]]),
        body: makeStreamFromChunks(streamingChunks),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: makeHeaders([['content-type', 'application/json'], ['request-id', requestId]]),
      body: makeSingleChunkStream(nonStreamingBody),
    };
  };
}

function makeFetchMalformed() {
  return async (_url, options = {}) => {
    const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
    if (isStream) {
      return {
        ok: true,
        status: 200,
        headers: makeHeaders([['content-type', 'text/event-stream']]),
        body: makeStreamFromChunks(['event: ping\ndata: {}\n\n']),
      };
    }
    return {
      ok: true,
      status: 200,
      headers: makeHeaders([['content-type', 'application/json']]),
      body: makeSingleChunkStream(buildMalformedEnvelopeBody()),
    };
  };
}

// TASK-010: non-OK HTTP response fake. The fix reads the failure body, so these fakes must
// expose a `body` stream (failure responses previously needed no body at all).
function makeFetchHttpError({ status, bodyText = '', headers = [] } = {}) {
  return async (_url, options = {}) => {
    const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
    const responseHeaders = makeHeaders([
      ['content-type', isStream ? 'text/event-stream' : 'application/json'],
      ...headers,
    ]);
    return {
      ok: false,
      status,
      headers: responseHeaders,
      body: bodyText === null ? null : makeSingleChunkStream(bodyText),
    };
  };
}

function makeFetchThrow() {
  return async () => {
    const err = new Error('fetch failed');
    err.code = 'ECONNREFUSED';
    throw err;
  };
}

describe('gatewayProbe', () => {
  describe('resolveGatewayBaseUrl', () => {
    it('returns null baseUrl when nothing is configured', async () => {
      const fakeHome = '/tmp/ukit-gateway-probe-no-home';
      const fakeRoot = '/tmp/ukit-gateway-probe-no-root';
      const result = await resolveGatewayBaseUrl({
        projectRoot: fakeRoot,
        homeDir: fakeHome,
        env: {},
      });
      expect(result).toEqual({ baseUrl: null, source: null });
    });
  });

  describe('probeGateway', () => {
    it('healthy gateway → verdict pass', async () => {
      const fetchImpl = makeFetchOk({
        streamingChunks: buildHealthyStreamingBody(),
        nonStreamingBody: buildHealthyNonStreamingBody(),
        requestId: 'req_healthy_001',
      });
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.verdict).toBe('pass');
      expect(result.streaming.ok).toBe(true);
      expect(result.streaming.eventsReceived).toBeGreaterThanOrEqual(2);
      expect(result.streaming.buffered).toBe(false);
      expect(result.streaming.chunks).toBeGreaterThanOrEqual(2);
      expect(result.nonStreaming.ok).toBe(true);
      expect(result.nonStreaming.httpOk).toBe(true);
      expect(result.nonStreaming.isAnthropicMessage).toBe(true);
      expect(result.nonStreaming.requestIdPresent).toBe(true);
      // TASK-010: success results stay unchanged — errorDetail is absent (=> null-ish).
      expect(result.streaming.errorDetail == null).toBe(true);
      expect(result.nonStreaming.errorDetail == null).toBe(true);
      expect(result.hints).toEqual([]);
    });

    it('whole stream in one read → streaming buffered FAIL (reviewer finding)', async () => {
      const allChunksText = buildHealthyStreamingBody().join('');
      const fetchImpl = makeFetchOk({
        streamingChunks: [allChunksText], // single chunk => single read yields >=2 events
        nonStreamingBody: buildHealthyNonStreamingBody(),
        requestId: 'req_buffered_001',
      });
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.streaming.buffered).toBe(true);
      expect(result.streaming.eventsReceived).toBeGreaterThanOrEqual(2);
      expect(result.streaming.chunks).toBe(1);
      expect(result.streaming.ok).toBe(false);
      expect(result.verdict).toBe('fail');
      expect(result.hints.some((h) => h.includes('CLAUDE_STREAM_IDLE_TIMEOUT_MS'))).toBe(true);
      expect(result.hints.some((h) => h.includes('docs/GATEWAY.md'))).toBe(true);
    });

    it('HTTP 200 JSON but not a Message (888-byte incident) → nonStreaming FAIL', async () => {
      const fetchImpl = makeFetchMalformed();
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.nonStreaming.ok).toBe(false);
      expect(result.nonStreaming.isAnthropicMessage).toBe(false);
      expect(result.nonStreaming.requestIdPresent).toBe(false);
      expect(result.verdict).toBe('fail');
      expect(result.hints.some((h) => h.includes('CLAUDE_CODE_DISABLE_NONSTREAMING_FALLBACK'))).toBe(true);
      expect(result.hints.some((h) => h.includes('docs/GATEWAY.md'))).toBe(true);
    });

    it('fetch rejects → both probes fail, no exception escapes', async () => {
      const fetchImpl = makeFetchThrow();
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.verdict).toBe('fail');
      expect(result.streaming.ok).toBe(false);
      expect(result.nonStreaming.ok).toBe(false);
      expect(result.streaming.error).toBeDefined();
      expect(result.nonStreaming.error).toBeDefined();
    });

    // Regression pin for Reviewer Round-1 critical finding #1: the request body must
    // include `model` and `messages` (Anthropic Messages API contract). Without these,
    // every compliant gateway returns HTTP 400 and `ukit doctor --gateway` false-FAILs
    // healthy gateways. The fake fetch below asserts the body shape before answering.
    it('regression: probe request body includes required model + messages', async () => {
      let capturedBody = null;
      const fetchImpl = async (_url, options = {}) => {
        capturedBody = options?.body ? JSON.parse(String(options.body)) : null;
        const isStream = capturedBody && capturedBody.stream === true;
        if (isStream) {
          return {
            ok: true,
            status: 200,
            headers: makeHeaders([['content-type', 'text/event-stream'], ['request-id', 'req_shape_001']]),
            body: makeStreamFromChunks(buildHealthyStreamingBody()),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([['content-type', 'application/json'], ['request-id', 'req_shape_001']]),
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(capturedBody).not.toBeNull();
      expect(typeof capturedBody.model).toBe('string');
      expect(capturedBody.model.length).toBeGreaterThan(0);
      expect(Array.isArray(capturedBody.messages)).toBe(true);
      expect(capturedBody.messages.length).toBeGreaterThan(0);
      const firstMsg = capturedBody.messages[0];
      expect(firstMsg.role).toBe('user');
      expect(firstMsg.content).toBeDefined();
      expect(typeof capturedBody.max_tokens).toBe('number');
    });

    // Regression pin for Reviewer Round-1 important finding #3 (header scheme):
    // ANTHROPIC_API_KEY -> x-api-key + anthropic-version header.
    it('regression: ANTHROPIC_API_KEY env source sends x-api-key header (not Bearer)', async () => {
      let capturedHeaders = null;
      const fetchImpl = async (_url, options = {}) => {
        capturedHeaders = options?.headers ?? null;
        const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
        if (isStream) {
          return {
            ok: true,
            status: 200,
            headers: makeHeaders([['content-type', 'text/event-stream'], ['request-id', 'req_hdr_001']]),
            body: makeStreamFromChunks(buildHealthyStreamingBody()),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([['content-type', 'application/json'], ['request-id', 'req_hdr_001']]),
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      await probeGateway({
        baseUrl: 'https://example.test',
        fetchImpl,
        env: { ANTHROPIC_API_KEY: 'sk-real-key' },
      });
      expect(capturedHeaders).not.toBeNull();
      expect(capturedHeaders['x-api-key']).toBe('sk-real-key');
      expect(capturedHeaders['anthropic-version']).toBe('2023-06-01');
      expect(capturedHeaders['Authorization']).toBeUndefined();
    });

    // Regression pin for Reviewer Round-1 important finding #3: ANTHROPIC_AUTH_TOKEN
    // -> Authorization: Bearer header (this is how Claude Code itself forwards it).
    it('regression: ANTHROPIC_AUTH_TOKEN env source sends Authorization: Bearer (not x-api-key)', async () => {
      let capturedHeaders = null;
      const fetchImpl = async (_url, options = {}) => {
        capturedHeaders = options?.headers ?? null;
        const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
        if (isStream) {
          return {
            ok: true,
            status: 200,
            headers: makeHeaders([['content-type', 'text/event-stream'], ['request-id', 'req_hdr_002']]),
            body: makeStreamFromChunks(buildHealthyStreamingBody()),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([['content-type', 'application/json'], ['request-id', 'req_hdr_002']]),
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      await probeGateway({
        baseUrl: 'https://example.test',
        fetchImpl,
        env: { ANTHROPIC_AUTH_TOKEN: 'tok-real' },
      });
      expect(capturedHeaders).not.toBeNull();
      expect(capturedHeaders['Authorization']).toBe('Bearer tok-real');
      expect(capturedHeaders['x-api-key']).toBeUndefined();
      // 2026-09-16: anthropic-version is now sent for BOTH schemes — required by
      // Anthropic-native gateways, ignored by OpenAI-style proxies (live evidence: the
      // token-auth UNIC gateway returns 200 + a valid Anthropic Message with the header
      // present).
      expect(capturedHeaders['anthropic-version']).toBe('2023-06-01');
    });

    // 2026-09-16 live re-classification: the real UNIC gateway returns HTTP 200 + a valid
    // Anthropic Message with NO request-id header, and real sessions complete fine — the
    // old hard FAIL on missing request-id misreported a working route. The hard gate is
    // the Message shape (it still catches the 888-byte error-envelope class); a missing
    // request-id is an advisory hint only.
    it('requestId absent but Message shape valid → nonStreaming passes with advisory hint', async () => {
      const fetchImpl = async (_url, options = {}) => {
        const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
        if (isStream) {
          return {
            ok: true,
            status: 200,
            headers: makeHeaders([
              ['content-type', 'text/event-stream'],
              ['request-id', 'req_present'],
            ]),
            body: makeStreamFromChunks(buildHealthyStreamingBody()),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([['content-type', 'application/json']]), // no request-id
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.streaming.ok).toBe(true);
      expect(result.nonStreaming.ok).toBe(true);
      expect(result.nonStreaming.requestIdPresent).toBe(false);
      expect(result.nonStreaming.isAnthropicMessage).toBe(true);
      expect(result.verdict).toBe('pass');
      expect(result.hints.some((h) => h.includes('request-id'))).toBe(true);
      expect(result.hints.some((h) => h.includes('advisory'))).toBe(true);
    });

    // 2026-09-16 live regression: alias-based gateways provision ONLY the lane models
    // (ANTHROPIC_DEFAULT_*_MODEL); probing the built-in default `claude-sonnet-4-5`
    // returned HTTP 404 "No active credentials for provider: claude" while real sessions
    // on the alias models worked. The probe must resolve the alias chain first.
    it('probes the ANTHROPIC_DEFAULT_OPUS_MODEL alias when ANTHROPIC_MODEL is unset', async () => {
      let capturedModel = null;
      const fetchImpl = async (_url, options = {}) => {
        capturedModel = JSON.parse(String(options.body)).model;
        const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
        if (isStream) {
          return {
            ok: true,
            status: 200,
            headers: makeHeaders([['content-type', 'text/event-stream']]),
            body: makeStreamFromChunks(buildHealthyStreamingBody()),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([['content-type', 'application/json']]),
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        fetchImpl,
        env: { ANTHROPIC_DEFAULT_OPUS_MODEL: 'bao-opus' },
      });
      expect(capturedModel).toBe('bao-opus');
      expect(result.model).toBe('bao-opus');
    });

    it('ANTHROPIC_MODEL takes precedence over the DEFAULT_* aliases', async () => {
      let capturedModel = null;
      const fetchImpl = async (_url, options = {}) => {
        capturedModel = JSON.parse(String(options.body)).model;
        const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
        if (isStream) {
          return {
            ok: true,
            status: 200,
            headers: makeHeaders([['content-type', 'text/event-stream']]),
            body: makeStreamFromChunks(buildHealthyStreamingBody()),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([['content-type', 'application/json']]),
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        fetchImpl,
        env: {
          ANTHROPIC_MODEL: 'explicit-model',
          ANTHROPIC_DEFAULT_OPUS_MODEL: 'bao-opus',
          ANTHROPIC_DEFAULT_SONNET_MODEL: 'bao-sonnet',
        },
      });
      expect(capturedModel).toBe('explicit-model');
      expect(result.model).toBe('explicit-model');
    });

    // TASK-010 case 1 (regression): 2026-09-16 live evidence — HTTP 404 whose body carries
    // the operator-actionable cause ("No active credentials for provider: anthropic"). Today
    // doctor prints only `error=HTTP 404` and hides it; the fix surfaces it via errorDetail
    // plus the hint lines.
    it('nonStreaming HTTP 404 + credential-flap body → errorDetail surfaces in hints', async () => {
      const body = JSON.stringify({
        error: {
          message: 'No active credentials for provider: anthropic',
          type: 'invalid_request_error',
          code: 'model_not_found',
        },
      });
      const fetchImpl = makeFetchHttpError({ status: 404, bodyText: body });
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.nonStreaming.errorDetail).toBe(
        'No active credentials for provider: anthropic',
      );
      expect(result.nonStreaming.error).toBe('HTTP 404');
      expect(result.verdict).toBe('fail');
      expect(
        result.hints.some((h) => h.includes('No active credentials for provider: anthropic')),
      ).toBe(true);
      expect(result.hints.some((h) => h.includes('docs/GATEWAY.md'))).toBe(true);
    });

    // TASK-010 case 2 (happy): the streaming probe's failure must carry its own body message
    // so the streaming hint is actionable without disturbing the `HTTP <status>` format.
    it('streaming 404 + JSON error body → streaming hint carries the message', async () => {
      const errorBody = JSON.stringify({
        error: { message: 'streaming route blocked by upstream policy', type: 'invalid_request_error' },
      });
      const fetchImpl = async (_url, options = {}) => {
        const isStream = options?.body && /"stream"\s*:\s*true/.test(String(options.body));
        if (isStream) {
          return {
            ok: false,
            status: 404,
            headers: makeHeaders([['content-type', 'application/json']]),
            body: makeSingleChunkStream(errorBody),
          };
        }
        return {
          ok: true,
          status: 200,
          headers: makeHeaders([
            ['content-type', 'application/json'],
            ['request-id', 'req_case2'],
          ]),
          body: makeSingleChunkStream(buildHealthyNonStreamingBody()),
        };
      };
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.streaming.errorDetail).toBe('streaming route blocked by upstream policy');
      expect(result.streaming.error).toBe('HTTP 404');
      expect(result.nonStreaming.ok).toBe(true);
      expect(
        result.hints.some((h) => h.includes('streaming route blocked by upstream policy')),
      ).toBe(true);
      expect(result.hints.some((h) => h.includes('HTTP 404'))).toBe(true);
    });

    // TASK-010 case 3 (edge, malformed input): a non-JSON body (HTML error page) must not
    // crash and must leave errorDetail unset, falling back to today's wording.
    it('502 + non-JSON HTML body → no crash, errorDetail unset', async () => {
      const fetchImpl = makeFetchHttpError({ status: 502, bodyText: '<html>bad gateway</html>' });
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.verdict).toBe('fail');
      expect(result.streaming.errorDetail == null).toBe(true);
      expect(result.nonStreaming.errorDetail == null).toBe(true);
      expect(result.nonStreaming.error).toBe('HTTP 502');
      expect(result.hints.some((h) => h.includes('HTTP 502'))).toBe(true);
      expect(result.hints.some((h) => h.includes('docs/GATEWAY.md'))).toBe(true);
    });

    // TASK-010 case 4 (edge, boundary): PLAN §3/§4 contract — the errorDetail cap is exactly
    // 300 chars so a giant error page cannot flood the doctor output.
    it('error message longer than 300 chars → errorDetail truncated to 300', async () => {
      const longMessage = 'x'.repeat(500);
      const fetchImpl = makeFetchHttpError({
        status: 500,
        bodyText: JSON.stringify({ error: { message: longMessage } }),
      });
      const result = await probeGateway({
        baseUrl: 'https://example.test',
        apiKey: 'sk-test',
        fetchImpl,
      });
      expect(result.nonStreaming.errorDetail.length).toBe(300);
      expect(result.streaming.errorDetail.length).toBe(300);
    });
  });

  describe('resolveGatewayApiKey', () => {
    it('reads ANTHROPIC_AUTH_TOKEN from home settings when env is empty (3rd tier)', async () => {
      const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gwkey-'));
      try {
        const homeDir = path.join(tmpDir, 'home');
        await fs.mkdir(path.join(homeDir, '.claude'), { recursive: true });
        await fs.writeFile(
          path.join(homeDir, '.claude', 'settings.json'),
          JSON.stringify({ env: { ANTHROPIC_AUTH_TOKEN: 'tok-home' } }),
          'utf8',
        );
        const result = resolveGatewayApiKey({ projectRoot: null, homeDir, env: {} });
        expect(result).toEqual({ value: 'tok-home', scheme: 'auth-token', source: 'claude-settings' });
      } finally {
        await fs.rm(tmpDir, { recursive: true, force: true });
      }
    });

    it('env wins over settings files and preserves the api-key scheme', () => {
      const result = resolveGatewayApiKey({
        projectRoot: null,
        homeDir: '/tmp/ukit-gwkey-empty-home',
        env: { ANTHROPIC_API_KEY: 'sk-env' },
      });
      expect(result).toEqual({ value: 'sk-env', scheme: 'api-key', source: 'env' });
    });

    it('returns nulls when no key exists anywhere', () => {
      const result = resolveGatewayApiKey({
        projectRoot: null,
        homeDir: '/tmp/ukit-gwkey-missing-home',
        env: {},
      });
      expect(result).toEqual({ value: null, scheme: null, source: null });
    });
  });

  describe('resolveDecisionBaseUrl / resolveDecisionApiKey', () => {
    it('defaults to the UNIC openai endpoint when nothing is configured', async () => {
      const { resolveDecisionBaseUrl } = await import('../../src/core/gatewayProbe.js');
      const result = resolveDecisionBaseUrl({ homeDir: '/tmp/no-home-ukit', env: {} });
      expect(result).toEqual({ baseUrl: 'https://openai.unicjsc.com', source: 'default' });
    });

    it('env UKIT_DECISION_* beats the user files; gatewayDecision.json beats config.json', async () => {
      const { resolveDecisionBaseUrl, resolveDecisionApiKey } = await import('../../src/core/gatewayProbe.js');
      const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gw-'));
      await fs.mkdir(path.join(home, '.ukit', 'storage'), { recursive: true });
      await fs.writeFile(path.join(home, '.ukit', 'storage', 'gatewayDecision.json'), JSON.stringify({
        UKIT_DECISION_BASE_URL: 'https://lane.test', UKIT_DECISION_API_KEY: 'lane-key',
      }));
      await fs.writeFile(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify({
        decisionGateway: { UKIT_DECISION_BASE_URL: 'https://cfg.test', UKIT_DECISION_API_KEY: 'cfg-key', UKIT_DECISION_SCHEME: 'api-key' },
      }));

      // env outranks both user files
      const env = { UKIT_DECISION_BASE_URL: 'https://env.test', UKIT_DECISION_API_KEY: 'env-key' };
      expect(resolveDecisionBaseUrl({ homeDir: home, env }))
        .toEqual({ baseUrl: 'https://env.test', source: 'env' });
      expect(resolveDecisionApiKey({ projectRoot: null, homeDir: home, env }))
        .toEqual({ value: 'env-key', scheme: 'auth-token', source: 'env' });

      // without env the lane file wins over config.json, with its own scheme
      await fs.writeFile(path.join(home, '.ukit', 'storage', 'gatewayDecision.json'), JSON.stringify({
        UKIT_DECISION_BASE_URL: 'https://lane.test', UKIT_DECISION_API_KEY: 'lane-key', UKIT_DECISION_SCHEME: 'api-key',
      }));
      expect(resolveDecisionBaseUrl({ homeDir: home, env: {} }))
        .toEqual({ baseUrl: 'https://lane.test', source: 'gatewayDecision-json' });
      expect(resolveDecisionApiKey({ projectRoot: null, homeDir: home, env: {} }))
        .toEqual({ value: 'lane-key', scheme: 'api-key', source: 'gatewayDecision-json' });
    });

    it('config.json decisionGateway block supplies values when the lane file is absent', async () => {
      const { resolveDecisionBaseUrl, resolveDecisionApiKey } = await import('../../src/core/gatewayProbe.js');
      const home = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-gw-'));
      await fs.mkdir(path.join(home, '.ukit', 'storage'), { recursive: true });
      await fs.writeFile(path.join(home, '.ukit', 'storage', 'config.json'), JSON.stringify({
        decisionGateway: { UKIT_DECISION_BASE_URL: 'https://cfg.test', UKIT_DECISION_API_KEY: 'cfg-key', UKIT_DECISION_SCHEME: 'api-key' },
      }));
      expect(resolveDecisionBaseUrl({ homeDir: home, env: {} }))
        .toEqual({ baseUrl: 'https://cfg.test', source: 'ukit-config-json' });
      expect(resolveDecisionApiKey({ projectRoot: null, homeDir: home, env: {} }))
        .toEqual({ value: 'cfg-key', scheme: 'api-key', source: 'ukit-config-json' });
    });

    it('never falls back to Claude credentials when no decision key exists (3.5.40)', async () => {
      const { resolveDecisionApiKey } = await import('../../src/core/gatewayProbe.js');
      const result = resolveDecisionApiKey({
        projectRoot: '/tmp/no-root-ukit',
        homeDir: '/tmp/no-home-ukit',
        env: { ANTHROPIC_AUTH_TOKEN: 'claude-tok', ANTHROPIC_API_KEY: 'claude-key' },
      });
      expect(result).toEqual({ value: null, scheme: null, source: null });
    });
  });
});