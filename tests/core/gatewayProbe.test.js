import { describe, it, expect } from 'vitest';
import {
  resolveGatewayBaseUrl,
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
      // Anthropic-version header is NOT required when using Bearer auth — gateways that
      // proxy OpenAI-style endpoints ignore it; do not send it for the token path.
    });

    it('streaming-ok but requestId absent is still a nonStreaming FAIL (regression pin)', async () => {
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
      expect(result.nonStreaming.ok).toBe(false);
      expect(result.nonStreaming.requestIdPresent).toBe(false);
      expect(result.nonStreaming.isAnthropicMessage).toBe(true);
      expect(result.verdict).toBe('fail');
      expect(result.hints.length).toBeGreaterThan(0);
    });
  });
});