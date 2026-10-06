import { describe, it, expect, afterEach, vi } from 'vitest';
import fsp from 'node:fs/promises';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  scanCompactBoundary,
  syncCompactPressureStateWithTranscript,
  detectLatestCompactBoundaryAt,
} from '../../template_project/.claude/ukit/runtime/compact-threshold.mjs';

const T0 = Date.parse('2026-10-06T10:00:00.000Z');
const HOUR = 3_600_000;
const iso = (ms) => new Date(ms).toISOString();
const boundaryLine = (ms) => `${JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: iso(ms) })}\n`;
const fillerLine = (n = 200) => `${JSON.stringify({ type: 'user', message: 'x'.repeat(n) })}\n`;
const filler = (bytes) => fillerLine(200).repeat(Math.ceil(bytes / fillerLine(200).length));

let tmpDirs = [];
function tmpFile(name = 'transcript.jsonl', content = '') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-probe-'));
  tmpDirs.push(dir);
  const file = path.join(dir, name);
  fs.writeFileSync(file, content);
  return file;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of tmpDirs) fs.rmSync(dir, { recursive: true, force: true });
  tmpDirs = [];
});

const sync = (state, file, extra = {}) => syncCompactPressureStateWithTranscript(state, {}, file, { now: T0, ...extra });

describe('incremental transcript boundary probe (FR-005)', () => {
  it('unchanged transcript size past the TTL → no read and probed false', async () => {
    const boundaryAt = T0 - HOUR;
    const file = tmpFile('t.jsonl', boundaryLine(boundaryAt) + filler(1024 * 1024));
    const first = await sync({}, file);
    expect(first.state.lastCompactBoundaryAt).toBe(boundaryAt);

    const openSpy = vi.spyOn(fsp, 'open');
    const second = await sync(first.state, file, { now: T0 + 60_000 });
    expect(second.probed).toBe(false);
    expect(second.reset).toBe(false);
    expect(second.state.transcriptBoundaryProbe.boundaryAt).toBe(boundaryAt);
    expect(openSpy).toHaveBeenCalledTimes(0);
  });

  it('a boundary appended after the last probe is detected on the next call by scanning only the delta', async () => {
    const accounted = T0 - HOUR;
    const file = tmpFile('t.jsonl', boundaryLine(accounted) + filler(1024 * 1024));
    const first = await sync({}, file);
    const fromOffset = first.state.transcriptBoundaryProbe.scannedSize;
    expect(fromOffset).toBe(fs.statSync(file).size);

    const newTs = T0 - 1000;
    const appended = fillerLine(100) + boundaryLine(newTs);
    fs.appendFileSync(file, appended);

    const scan = await scanCompactBoundary(file, { fromOffset });
    expect(scan.boundaryAt).toBe(newTs);
    expect(scan.scannedSize - fromOffset).toBeLessThanOrEqual(Buffer.byteLength(appended) + 1);

    const second = await sync(first.state, file, { now: T0 + 60_000 });
    expect(second.reset).toBe(true);
    expect(second.state.lastCompactBoundaryAt).toBe(Date.parse(iso(newTs)));
    expect(second.probed).toBe(true);
  });

  it('transcript smaller than scannedSize triggers a full tail rescan', async () => {
    const file = tmpFile('t.jsonl', boundaryLine(T0 - HOUR) + filler(64 * 1024));
    const first = await sync({}, file);
    fs.writeFileSync(file, filler(8 * 1024));
    const second = await sync(first.state, file, { now: T0 + 60_000 });
    expect(second.probed).toBe(true);
    expect(second.state.transcriptBoundaryProbe.boundaryAt).toBe(0);
    expect(second.state.transcriptBoundaryProbe.scannedSize).toBe(fs.statSync(file).size);
  });

  it('a probe without scannedSize does one full scan then goes incremental', async () => {
    const file = tmpFile('t.jsonl', filler(32 * 1024));
    const legacy = { transcriptBoundaryProbe: { path: file, checkedAt: T0, boundaryAt: 0 } };
    const first = await sync(legacy, file, { now: T0 + 60_000 });
    expect(first.probed).toBe(true);
    expect(first.state.transcriptBoundaryProbe.scannedSize).toBe(fs.statSync(file).size);
    const second = await sync(first.state, file, { now: T0 + 120_000 });
    expect(second.probed).toBe(false);
  });

  it('a trailing line without newline is not counted as scanned and a boundary completed later is detected', async () => {
    const head = filler(4 * 1024);
    const file = tmpFile('t.jsonl', head);
    const first = await sync({}, file);
    const partial = '{"type":"system","subtype":"compact_b';
    fs.appendFileSync(file, partial);
    const second = await sync(first.state, file, { now: T0 + 60_000 });
    expect(second.state.transcriptBoundaryProbe.scannedSize).toBe(Buffer.byteLength(head));
    expect(second.reset).toBe(false);

    const newTs = T0 - 500;
    fs.writeFileSync(file, head + boundaryLine(newTs));
    const third = await sync(second.state, file, { now: T0 + 120_000 });
    expect(third.reset).toBe(true);
    expect(third.state.lastCompactBoundaryAt).toBe(newTs);
  });

  it('a different transcript path forces a full scan', async () => {
    const a = tmpFile('a.jsonl', boundaryLine(T0 - 2 * HOUR) + filler(8 * 1024));
    const b = tmpFile('b.jsonl', boundaryLine(T0 - HOUR) + filler(8 * 1024));
    const first = await sync({}, a);
    const second = await sync(first.state, b, { now: T0 + 60_000 });
    expect(second.probed).toBe(true);
    expect(second.state.transcriptBoundaryProbe.path).toBe(b);
    expect(second.state.transcriptBoundaryProbe.boundaryAt).toBe(T0 - HOUR);
  });

  it('growth below persistDeltaBytes without a new boundary returns probed false; at/above it returns probed true', async () => {
    const file = tmpFile('t.jsonl', boundaryLine(T0 - HOUR) + filler(16 * 1024));
    const first = await sync({}, file);
    fs.appendFileSync(file, filler(1024));
    const small = await sync(first.state, file, { now: T0 + 60_000 });
    expect(small.probed).toBe(false);
    expect(small.state.transcriptBoundaryProbe.scannedSize).toBeGreaterThan(first.state.transcriptBoundaryProbe.scannedSize);

    fs.appendFileSync(file, filler(300 * 1024));
    // persisted probe is still `first.state`: delta is measured against what is on disk
    const big = await sync(first.state, file, { now: T0 + 120_000 });
    expect(big.probed).toBe(true);
  });

  it('missing transcript returns reset false and never throws', async () => {
    const missing = path.join(os.tmpdir(), 'ukit-probe-does-not-exist', 'nope.jsonl');
    const result = await sync({}, missing);
    expect(result.reset).toBe(false);
    expect(result.state.transcriptBoundaryProbe.boundaryAt).toBe(0);
    expect(await detectLatestCompactBoundaryAt(missing)).toBe(0);
  });
  describe('corrupt or unusable persisted probe state fails safe to a full scan', () => {
    const corruptValues = [
      ['fractional 100.5', 100.5],
      ['negative -1', -1],
      ['NaN', Number.NaN],
      ['numeric string', '1024'],
      ['null', null],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['larger than the file', 10 * 1024 * 1024],
    ];

    for (const [label, corrupt] of corruptValues) {
      it(`persisted scannedSize ${label} still detects a newly appended compact_boundary`, async () => {
        const accounted = T0 - HOUR;
        const file = tmpFile('t.jsonl', boundaryLine(accounted) + filler(64 * 1024));
        const first = await sync({}, file);
        const newTs = T0 - 1000;
        fs.appendFileSync(file, fillerLine(100) + boundaryLine(newTs));

        const corruptState = {
          ...first.state,
          transcriptBoundaryProbe: { ...first.state.transcriptBoundaryProbe, scannedSize: corrupt },
        };
        const second = await sync(corruptState, file, { now: T0 + 60_000 });
        expect(second.reset).toBe(true);
        expect(second.state.lastCompactBoundaryAt).toBe(newTs);
        expect(second.probed).toBe(true);
        // Self-heals: the stored probe is a valid integer again.
        expect(Number.isSafeInteger(second.state.transcriptBoundaryProbe.scannedSize)).toBe(true);
        expect(second.state.transcriptBoundaryProbe.scannedSize).toBe(fs.statSync(file).size);
      });
    }

    it('an incremental read that throws falls back to one full scan and still detects the new boundary', async () => {
      const accounted = T0 - HOUR;
      const file = tmpFile('t.jsonl', boundaryLine(accounted) + filler(64 * 1024));
      const first = await sync({}, file);
      const newTs = T0 - 1000;
      fs.appendFileSync(file, fillerLine(100) + boundaryLine(newTs));

      const openSpy = vi.spyOn(fsp, 'open').mockRejectedValueOnce(Object.assign(new Error('boom'), { code: 'EIO' }));
      const second = await sync(first.state, file, { now: T0 + 60_000 });
      expect(openSpy).toHaveBeenCalledTimes(2);
      expect(second.reset).toBe(true);
      expect(second.state.lastCompactBoundaryAt).toBe(newTs);
      expect(second.probed).toBe(true);
    });

    it('when the full scan fails too, the previous boundary is kept and nothing throws', async () => {
      const file = tmpFile('t.jsonl', boundaryLine(T0 - HOUR) + filler(16 * 1024));
      const first = await sync({}, file);
      fs.appendFileSync(file, fillerLine(100));
      vi.spyOn(fsp, 'open').mockRejectedValue(new Error('boom'));
      const second = await sync(first.state, file, { now: T0 + 60_000 });
      expect(second.reset).toBe(false);
      expect(second.state.transcriptBoundaryProbe.boundaryAt).toBe(T0 - HOUR);
    });

    it('a transcript replaced by a larger file with different content is fully rescanned', async () => {
      const file = tmpFile('t.jsonl', filler(8 * 1024));
      const first = await sync({}, file);
      const newTs = T0 - 1000;
      // Larger replacement whose boundary sits inside [0, old scannedSize) and mid-line at the old offset.
      const replacement = `${'y'.repeat(10)}\n` + boundaryLine(newTs) + filler(32 * 1024);
      fs.writeFileSync(file, replacement);
      const second = await sync(first.state, file, { now: T0 + 60_000 });
      expect(second.reset).toBe(true);
      expect(second.state.lastCompactBoundaryAt).toBe(newTs);
    });
  });
});
