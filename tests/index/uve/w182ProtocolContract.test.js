// @test-size small
// UVE worker protocol batch 9, the contract without processes: requests, frames and the reader of a control file.
// Plan: unit, 8 cases, every control file is removed by its reader.
import { describe, it, expect } from 'vitest';
import {
  validateRequest, validateResponse, encodeFrame, chunkResults, readFrames, makeRequest, MAX_MESSAGE_BYTES, MAX_TESTS,
} from '../../../template_project/.claude/ukit/index/uve-worker-protocol.mjs';
import { answer } from '../../helpers/uveBatchWorker.js';
import { ADAPTER_MANIFESTS, adapterManifest } from '../../../template_project/.claude/ukit/index/test-batches-adapters.mjs';

const req = (o = {}) => makeRequest({ adapter: 'vitest', tests: ['a.test.js', 'b.test.js'], timeoutMs: 1000, ...o });
const ids = (r) => ({ protocol: 1, requestId: r.requestId, attemptId: r.attemptId, actionId: r.actionId, snapshotId: r.snapshotId, candidateId: r.candidateId });
const lines = (...fs) => `${fs.map((f) => JSON.stringify(f)).join('\n')}\n`;

describe('request schema and size bounds', () => {
  it('accepts a complete request and rejects each malformed field with a named error', () => {
    expect(validateRequest(req())).toEqual({ ok: true, errors: [] });
    const bad = (o) => validateRequest({ ...req(), ...o }).errors.join(' | ');
    expect(bad({ protocol: 2 })).toMatch(/unsupported protocol/);
    expect(bad({ requestId: 'has space' })).toMatch(/requestId/);
    expect(bad({ candidateId: undefined })).toMatch(/candidateId/);
    expect(bad({ adapter: 'nope' })).toMatch(/unknown adapter/);
    expect(bad({ tests: [] })).toMatch(/tests must be/);
    expect(bad({ tests: ['ok', ''] })).toMatch(/tests must be/);
    expect(bad({ inputs: [] })).toMatch(/inputs must be an object/);
    expect(bad({ env: { 'BAD-NAME': 'x' } })).toMatch(/NAME/);
    expect(bad({ env: { GOOD: 1 } })).toMatch(/NAME/);
    expect(bad({ timeoutMs: 0 })).toMatch(/timeoutMs/);
    expect(validateRequest(null).ok).toBe(false);
    expect(validateRequest([]).ok).toBe(false);
  });

  it('enforces the test-count and byte-size bounds', () => {
    const many = Array.from({ length: MAX_TESTS + 1 }, (_, i) => `t${i}`);
    expect(validateRequest(req({ tests: many })).ok).toBe(false);
    const big = validateRequest(req({ tests: ['x'.repeat(MAX_MESSAGE_BYTES)] }));
    expect(big.ok).toBe(false);
    expect(big.errors.join()).toMatch(/exceeds/);
    expect(validateRequest(req({ tests: Array.from({ length: MAX_TESTS }, (_, i) => `t${i}`) })).ok).toBe(true);
  });

  it('frames above the limit are refused on encode and rejected (not parsed) on read', () => {
    const r = req();
    expect(() => encodeFrame({ pad: 'x'.repeat(MAX_MESSAGE_BYTES) })).toThrow(/exceeds/);
    const ok = JSON.stringify({ ...ids(r), type: 'progress' });
    const huge = JSON.stringify({ ...ids(r), type: 'progress', pad: 'x'.repeat(MAX_MESSAGE_BYTES) });
    const { frames, rejected } = readFrames(`${huge}\n${ok}\n`, r);
    expect(frames).toHaveLength(1);
    expect(rejected).toEqual([{ line: 1, reason: 'oversize frame' }]);
  });

  it('chunking keeps every frame within the bound and reassembles gaplessly through the real assembler', () => {
    const r = req({ tests: ['a.test.js'] });
    const results = Array.from({ length: 400 }, (_, i) => ({ id: `case-${i}`, outcome: 'passed' }));
    const frames = chunkResults(ids(r), results, { maxBytes: 2048 });
    expect(frames.length).toBeGreaterThan(5);
    for (const f of frames) expect(Buffer.byteLength(encodeFrame(f))).toBeLessThanOrEqual(2048);
    expect(frames.map((f) => f.seq)).toEqual(frames.map((_, i) => i));
    const text = lines(...frames, { ...ids(r), type: 'final', status: 'ok', chunks: frames.length, executed: r.tests });
    const res = answer(r, text);
    expect(res.status).toBe('ok');
    expect(res.results).toEqual(results);
    expect(() => chunkResults(ids(r), [{ id: 'y'.repeat(5000), outcome: 'passed' }], { maxBytes: 2048 })).toThrow(/single result/);
  });
});

describe('response integrity', () => {
  it('rejects frames whose request, attempt, action, snapshot or candidate differ, and unknown types', () => {
    const r = req();
    const good = { ...ids(r), type: 'progress' };
    const text = lines(
      { ...good, requestId: 'req-x' }, { ...good, attemptId: 'attempt-x' }, { ...good, actionId: 'act-x' },
      { ...good, snapshotId: 'snap-x' }, { ...good, candidateId: 'cand-x' }, { ...good, type: 'weird' }, { ...good, protocol: 2 }, good,
    );
    const { frames, rejected } = readFrames(text, r);
    expect(frames).toHaveLength(1);
    expect(rejected.map((x) => x.reason)).toEqual(['requestId mismatch', 'attemptId mismatch', 'actionId mismatch', 'snapshotId mismatch', 'candidateId mismatch', 'unknown frame type "weird"', 'not a v1 frame']);
  });

  it('a worker cannot answer a different request: validateResponse names each mismatching id', () => {
    const r = req();
    const res = { ...ids(r), status: 'ok', candidateId: 'cand-other', snapshotId: 'snap-other' };
    const v = validateResponse(res, r);
    expect(v.ok).toBe(false);
    expect(v.errors.join()).toMatch(/candidateId mismatch/);
    expect(v.errors.join()).toMatch(/snapshotId mismatch/);
    expect(validateResponse({ ...ids(r), status: 'maybe' }, r).errors.join()).toMatch(/unknown status/);
    expect(validateResponse({ ...ids(r), status: 'ok', protocol: 2 }, r).ok).toBe(false);
  });

  it('incomplete or ambiguous channels are infra-failure: missing/duplicate final, chunk gap, duplicate or extra executed ids', () => {
    const r = req();
    const fin = { ...ids(r), type: 'final', status: 'ok', chunks: 0, executed: r.tests };
    expect(answer(r, '').error).toMatch(/no final frame/);
    expect(answer(r, lines(fin, fin)).error).toMatch(/more than one final/);
    const chunk = (seq) => ({ ...ids(r), type: 'chunk', seq, results: [{ id: 'a', outcome: 'passed' }] });
    expect(answer(r, lines(chunk(0), chunk(2), { ...fin, chunks: 2 })).error).toMatch(/chunks incomplete/);
    expect(answer(r, lines(chunk(0), fin)).error).toMatch(/chunks incomplete/); // chunk the final did not declare
    expect(answer(r, lines({ ...fin, executed: ['a.test.js', 'a.test.js'] })).incomplete).toBe(true);
    expect(answer(r, lines({ ...fin, executed: [...r.tests, 'extra.test.js'] })).incomplete).toBe(true);
    expect(answer(r, lines({ ...fin, status: 'timeout' })).error).toMatch(/invalid final status/);
    expect(answer(r, lines(fin)).status).toBe('ok'); // control: the same frame set with the exact scope passes
  });
});

describe('adapter isolation declarations', () => {
  it('every adapter explicitly declares reuseSafe=false and a reason; an unknown adapter has no manifest and cannot be requested', () => {
    const names = Object.keys(ADAPTER_MANIFESTS);
    expect(names.length).toBeGreaterThan(0);
    for (const n of names) {
      expect(adapterManifest(n).isolation).toMatchObject({ reuseSafe: false });
      expect(adapterManifest(n).isolation.reason).toBeTruthy();
      expect(adapterManifest(n).isolation.default).toMatch(/^process-per-/); // fresh process by default
    }
    expect(adapterManifest('made-up')).toBeNull();
    expect(validateRequest(req({ adapter: 'made-up' })).errors.join()).toMatch(/unknown adapter/);
  });
});
