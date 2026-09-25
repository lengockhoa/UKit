import { describe, it, expect } from 'vitest';
import { Readable } from 'node:stream';

import {
  adaptOutput,
  TOOL_PROFILES,
} from '../../../src/core/agentRuntime/adapters.js';
import {
  validateSemanticEvent,
  MAX_SAFE_PAYLOAD_BYTES,
} from '../../../src/core/agentRuntime/contract.js';

const VITEST_SUCCESS = `
 RUN  v1.6.0 /repo

 ✓ tests/a.test.js (8)
 ✓ tests/b.test.js (4)

 Test Files  2 passed (2)
      Tests  12 passed (12)
   Duration  1.23s
`;

const VITEST_FAILURE = `
 RUN  v1.6.0 /repo

 ✓ tests/a.test.js (8)
 FAIL  tests/b.test.js > suite > does the thing
 FAIL  tests/c.test.js > other suite > also fails

 Test Files  2 failed | 1 passed (3)
      Tests  2 failed | 10 passed (12)
   Duration  2.34s
`;

const GARBAGE = 'this is not vitest output at all \x00\x01 random bytes';

const now = () => '2026-09-25T00:00:00.000Z';

function payloadBytes(payload) {
  return Buffer.byteLength(JSON.stringify(payload), 'utf8');
}

function expectValid(event) {
  const v = validateSemanticEvent(event);
  expect(v.ok).toBe(true);
  expect(payloadBytes(event.safePayload)).toBeLessThanOrEqual(
    MAX_SAFE_PAYLOAD_BYTES,
  );
}

function makeStoreSpy() {
  const calls = [];
  return {
    calls,
    async put(buf) {
      calls.push(buf);
      return `artifact://mem/${calls.length}`;
    },
  };
}

describe('TOOL_PROFILES', () => {
  it('frozen list contains generic and vitest', () => {
    expect(Object.isFrozen(TOOL_PROFILES)).toBe(true);
    expect(TOOL_PROFILES).toContain('generic');
    expect(TOOL_PROFILES).toContain('vitest');
  });
});

describe('adaptOutput vitest profile', () => {
  it('1. success output → parsed events, status passed, exact counts', async () => {
    const store = makeStoreSpy();
    const res = await adaptOutput({
      chunks: [VITEST_SUCCESS],
      toolProfile: 'vitest',
      operationId: 'op-1',
      now,
      artifactStore: store,
    });

    expect(res.parseStatus).toBe('parsed');
    expect(res.events.length).toBeGreaterThan(0);
    for (const e of res.events) {
      expectValid(e);
      expect(e.eventType).toBe('tool.output.summary');
    }
    const summary = res.events[res.events.length - 1];
    expect(summary.safePayload.status).toBe('passed');
    expect(summary.safePayload.testsPassed).toBe(12);
    expect(summary.safePayload.testsFailed).toBe(0);
    expect(summary.safePayload.filesPassed).toBe(2);
    expect(summary.safePayload.filesFailed).toBe(0);
    expect(summary.safePayload.durationMs).toBe(1230);
  });

  it('2. failure output → status failed, bounded failed names, artifact ref', async () => {
    const store = makeStoreSpy();
    const res = await adaptOutput({
      stream: Readable.from([VITEST_FAILURE]),
      toolProfile: 'vitest',
      operationId: 'op-2',
      now,
      artifactStore: store,
    });

    expect(res.parseStatus).toBe('parsed');
    const summary = res.events[res.events.length - 1];
    expectValid(summary);
    expect(summary.safePayload.status).toBe('failed');
    expect(summary.safePayload.testsFailed).toBe(2);
    expect(summary.safePayload.testsPassed).toBe(10);
    expect(summary.safePayload.failedNames.length).toBeLessThanOrEqual(20);
    expect(summary.safePayload.failedNames.join(' ')).toContain(
      'does the thing',
    );
    expect(res.artifactRefs.length).toBeGreaterThan(0);
    expect(summary.artifactRefs).toEqual(res.artifactRefs);
    expect(store.calls.length).toBe(1);
  });

  it('3. garbage under vitest profile → parse_fallback, indeterminate never passed', async () => {
    const res = await adaptOutput({
      chunks: [GARBAGE],
      toolProfile: 'vitest',
      operationId: 'op-3',
      now,
    });

    expect(res.parseStatus).toBe('parse_fallback');
    expect(res.events.length).toBeGreaterThan(0);
    for (const e of res.events) {
      expectValid(e);
      expect(e.safePayload.status).not.toBe('passed');
    }
    const summary = res.events[res.events.length - 1];
    expect(summary.safePayload.status).toBe('indeterminate');
    expect(summary.safePayload.parseFallback).toBe(true);
  });
});

describe('adaptOutput generic profile', () => {
  it('4. unknown tool output → exit code + byte count + bounded tail digest only', async () => {
    const out = 'line one\nline two\nall done\n';
    const res = await adaptOutput({
      chunks: [out],
      toolProfile: 'generic',
      operationId: 'op-4',
      now,
      exitCode: 0,
    });

    expect(res.parseStatus).toBe('generic');
    const summary = res.events[res.events.length - 1];
    expectValid(summary);
    expect(summary.safePayload.exitCode).toBe(0);
    expect(summary.safePayload.status).toBe('passed');
    expect(summary.safePayload.byteCount).toBe(Buffer.byteLength(out));
    expect(summary.safePayload.tailDigest).toContain('all done');
    expect(summary.safePayload.testsPassed).toBeUndefined();
    // digest must not contain the whole output
    expect(summary.safePayload.tailDigest).not.toContain('line one');
  });

  it('4b. non-zero exit → failed; missing exit → indeterminate', async () => {
    const res = await adaptOutput({
      chunks: ['boom\n'],
      toolProfile: 'generic',
      operationId: 'op-4b',
      now,
      exitCode: 2,
    });
    expect(res.events[res.events.length - 1].safePayload.status).toBe(
      'failed',
    );

    const res2 = await adaptOutput({
      chunks: ['no exit info\n'],
      toolProfile: 'generic',
      operationId: 'op-4c',
      now,
    });
    expect(
      res2.events[res2.events.length - 1].safePayload.status,
    ).toBe('indeterminate');
  });
});

describe('adaptOutput bounds', () => {
  it('5. oversize stream → payload ≤ MAX, raw only via artifactRefs', async () => {
    const big = Buffer.alloc(64 * 1024, 'x');
    const chunks = [big.subarray(0, 40 * 1024), big.subarray(0, 30 * 1024)];
    const store = makeStoreSpy();
    const res = await adaptOutput({
      stream: Readable.from(chunks),
      toolProfile: 'generic',
      operationId: 'op-5',
      now,
      artifactStore: store,
      exitCode: 0,
    });

    for (const e of res.events) {
      expectValid(e);
      // no raw tail blob
      expect(JSON.stringify(e.safePayload)).not.toContain('x'.repeat(2048));
    }
    expect(res.artifactRefs.length).toBeGreaterThan(0);
    // store received the full concatenated bytes
    const stored = Buffer.concat(
      store.calls.map((c) => (Buffer.isBuffer(c) ? c : Buffer.from(c))),
    );
    expect(stored.length).toBe(70 * 1024);
  });

  it('6. SECRET= line absent from every safePayload and digest', async () => {
    const secret = 'abc123sup3rs3cr3t';
    const out = `ok start\nSECRET=${secret}\nok end\n`;
    const res = await adaptOutput({
      chunks: [out],
      toolProfile: 'generic',
      operationId: 'op-6',
      now,
      exitCode: 0,
    });

    for (const e of res.events) {
      expectValid(e);
      expect(JSON.stringify(e.safePayload)).not.toContain(secret);
      expect(e.safePayload.tailDigest ?? '').not.toContain(secret);
    }
  });
});
