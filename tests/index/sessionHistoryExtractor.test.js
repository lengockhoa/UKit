import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

// TASK-C85-013 (BL-013): the bounded session-history extractor reads the
// transcript tail (<=16KiB) and emits bounded counters/enums only — never raw
// transcript text. Missing/unreadable input degrades to a zeroed struct with
// `degraded:true`, never a throw.
import {
  DEFAULT_HISTORY_MAX_BYTES,
  extractHistorySignals,
  extractHistorySignalsAsync,
  normalizeHistorySignals,
} from '../../src/index/sessionHistoryExtractor.js';

let tmpDir;
let transcriptPath;

const REQUEST_KEY = 'route-v3:fixture-request';
const ROUTE_FINGERPRINT = 'routefp-v3:fixture-fp';

function routeMarker(overrides = {}) {
  return {
    type: 'ukit-route',
    requestKey: REQUEST_KEY,
    routeFingerprint: ROUTE_FINGERPRINT,
    ...overrides,
  };
}

async function writeTranscript(entries, { trailingNewline = true } = {}) {
  const lines = entries.map((entry) => (
    typeof entry === 'string' ? entry : JSON.stringify(entry)
  ));
  await fs.writeFile(
    transcriptPath,
    lines.join('\n') + (trailingNewline ? '\n' : ''),
    'utf8',
  );
  return transcriptPath;
}

const EXTRACT_ARGS = {
  routeFingerprint: ROUTE_FINGERPRINT,
  requestKey: REQUEST_KEY,
};

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-history-extractor-'));
  transcriptPath = path.join(tmpDir, 'session.jsonl');
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('extractHistorySignals — happy path', () => {
  it('failed fix attempt followed by a same-fingerprint re-ask yields counters', async () => {
    // Two-prompt fixture: the first route on this fingerprint failed, then the
    // user re-asked (the current prompt is the last user entry).
    await writeTranscript([
      routeMarker({ outcome: 'failed', ts: 1 }),
      { type: 'user', message: { content: 'fix the save button, still failing' } },
    ]);

    const signals = await extractHistorySignals({
      transcriptPath,
      ...EXTRACT_ARGS,
    });

    expect(signals).not.toBeNull();
    expect(signals.priorAttemptCount).toBeGreaterThanOrEqual(1);
    expect(signals.fixLoopCount).toBeGreaterThanOrEqual(1);
    expect(signals.sameSymptomReask).toBe(true);
    expect(signals.correctionEvents).toBeGreaterThanOrEqual(0);
    expect(signals.degraded).toBe(false);
  });

  it('a clean transcript with no matching markers returns zeroed non-degraded counters', async () => {
    await writeTranscript([
      { type: 'user', message: { content: 'how does the cache work?' } },
      { type: 'assistant', message: { content: 'it keeps a ring of entries' } },
      routeMarker({ requestKey: 'route-v3:other-prompt', routeFingerprint: 'routefp-v3:other' }),
    ]);

    const signals = await extractHistorySignals({ transcriptPath, ...EXTRACT_ARGS });

    expect(signals.priorAttemptCount).toBe(0);
    expect(signals.fixLoopCount).toBe(0);
    expect(signals.sameSymptomReask).toBe(false);
    expect(signals.correctionEvents).toBe(0);
    expect(signals.degraded).toBe(false);
  });

  it('explicit correction markers count as correctionEvents', async () => {
    await writeTranscript([
      { type: 'user', message: { content: "no, that's wrong — I meant the cancel button" } },
      { type: 'user', message: { content: 'that is not what i asked for' } },
      { type: 'user', message: { content: 'thanks, looks right now' } },
    ]);

    const signals = await extractHistorySignals({ transcriptPath, ...EXTRACT_ARGS });

    expect(signals.correctionEvents).toBe(2);
    expect(signals.degraded).toBe(false);
  });
});

describe('extractHistorySignals — degraded inputs', () => {
  it('missing transcript path yields a zeroed struct with degraded:true and a reason', async () => {
    const signals = await extractHistorySignals({
      transcriptPath: '',
      ...EXTRACT_ARGS,
    });

    expect(signals).toMatchObject({
      priorAttemptCount: 0,
      sameSymptomReask: false,
      correctionEvents: 0,
      fixLoopCount: 0,
      degraded: true,
    });
    expect(typeof signals.reason).toBe('string');
    expect(signals.reason.length).toBeGreaterThan(0);
  });

  it('nonexistent transcript file yields a zeroed struct with degraded:true', async () => {
    const signals = await extractHistorySignals({
      transcriptPath: path.join(tmpDir, 'does-not-exist.jsonl'),
      ...EXTRACT_ARGS,
    });

    expect(signals.degraded).toBe(true);
    expect(signals.reason).toBeTruthy();
    expect(signals.priorAttemptCount).toBe(0);
  });

  it('unreadable transcript (directory at path) yields degraded without throwing', async () => {
    const signals = await extractHistorySignals({
      transcriptPath: tmpDir, // a directory, not a file
      ...EXTRACT_ARGS,
    });

    expect(signals.degraded).toBe(true);
    expect(signals.reason).toBeTruthy();
  });
});

describe('extractHistorySignals — malformed lines', () => {
  it('skips corrupt and partial JSONL lines, counting only well-formed events', async () => {
    await writeTranscript([
      routeMarker({ outcome: 'failed', ts: 1 }),
      '{broken json, no closing brace',
      '{"type":"user","message":{"content":"half a line"   <-- truncated, unclosed',
      routeMarker({ outcome: 'verified', ts: 2 }),
      { type: 'user', message: { content: 'one more try please' } },
    ]);

    const signals = await extractHistorySignals({ transcriptPath, ...EXTRACT_ARGS });

    // Only the two well-formed markers may count.
    expect(signals.priorAttemptCount).toBe(2);
    expect(signals.fixLoopCount).toBe(1);
    expect(signals.sameSymptomReask).toBe(true);
    expect(signals.degraded).toBe(false);
  });
});

describe('extractHistorySignals — bounded tail + clamps', () => {
  it('clamps counters at 99 without flagging degraded', async () => {
    const markers = Array.from({ length: 130 }, (_, index) =>
      routeMarker({ outcome: index % 2 === 0 ? 'failed' : 'verified', ts: index }),
    );
    await writeTranscript(markers);

    const signals = await extractHistorySignals({ transcriptPath, ...EXTRACT_ARGS });

    expect(signals.priorAttemptCount).toBe(99);
    expect(signals.fixLoopCount).toBeLessThanOrEqual(99);
    expect(signals.degraded).toBe(false);
  });

  it('reads only the bounded tail of a giant transcript', async () => {
    // Pad the head far beyond the 16KiB tail window: the old markers must not
    // be seen, only the tail ones count.
    const padding = 'x'.repeat(DEFAULT_HISTORY_MAX_BYTES * 2);
    await writeTranscript([
      { type: 'assistant', message: { content: padding } },
      routeMarker({ outcome: 'failed', ts: 1 }),
      { type: 'user', message: { content: 'try again' } },
    ]);

    const signals = await extractHistorySignals({ transcriptPath, ...EXTRACT_ARGS });

    expect(signals.priorAttemptCount).toBe(1);
    expect(signals.fixLoopCount).toBe(1);
    expect(signals.degraded).toBe(false);
  });

  it('honors an explicit maxBytes override', async () => {
    const marker = JSON.stringify(routeMarker({ outcome: 'failed' }));
    const padBytes = JSON.stringify({ type: 'assistant', message: { content: 'y'.repeat(2000) } });
    await fs.writeFile(
      transcriptPath,
      `${marker}\n${padBytes}\n`,
      'utf8',
    );

    const signals = await extractHistorySignals({
      transcriptPath,
      ...EXTRACT_ARGS,
      maxBytes: 256,
    });

    // The marker is outside the 256-byte tail window.
    expect(signals.priorAttemptCount).toBe(0);
    expect(signals.degraded).toBe(false);
  });
});

describe('extractHistorySignalsAsync + normalizeHistorySignals', () => {
  it('the async variant returns the identical result on the same fixture', async () => {
    await writeTranscript([
      routeMarker({ outcome: 'failed' }),
      { type: 'user', message: { content: 'fix the save button' } },
    ]);

    const [syncResult, asyncResult] = await Promise.all([
      extractHistorySignals({ transcriptPath, ...EXTRACT_ARGS }),
      extractHistorySignalsAsync({ transcriptPath, ...EXTRACT_ARGS }),
    ]);

    expect(asyncResult).toEqual(syncResult);
  });

  it('normalizeHistorySignals clamps and null-tolerates', () => {
    expect(normalizeHistorySignals(null)).toBeNull();
    expect(normalizeHistorySignals('garbage')).toBeNull();
    expect(normalizeHistorySignals({ priorAttemptCount: 250 })).toMatchObject({
      priorAttemptCount: 99,
      degraded: false,
    });
    expect(normalizeHistorySignals({ degraded: true, reason: 'x' })).toMatchObject({
      degraded: true,
      reason: 'x',
    });
  });
});
