// V5-19 wave-4: bounded recorder queue, delayed sink flush, segment rotation and hard-cap behaviour.
// Temp segment roots only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createRecorder } from '../../src/core/observability/emit/recorder.js';
import { appendRecord } from '../../src/core/observability/segments/retention.js';
import { readSegments } from '../../src/core/observability/segments/readSegments.js';

let base; let n = 0;
beforeAll(() => { base = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w46s-')); });
afterAll(() => fs.rmSync(base, { recursive: true, force: true }));
const dir = () => { const d = path.join(base, `s${n++}`); fs.mkdirSync(d); return d; };
const ON = () => ({ observability: { stage: 'default' } });
const ev = (op, o = {}) => ({ semantic_name: 'execution.completed', trace_id: 'tr-w46', payload: { operation: op }, ...o });
const readAll = async (root) => { const s = readSegments(root); const out = []; for await (const r of s) out.push(r); return { out, coverage: s.coverage }; };
const NOZ = { zlib: {} };

describe('V5-19 recorder stage and queue', () => {
  // V5-19 #177 #172 stage is read per emit: switching config to off mid-run drops the next emit immediately
  it('turning the stage off after an accepted emit drops the next emit as stage-off', () => {
    const config = ON();
    const r = createRecorder({ root: dir(), config, writer: async () => ({ ok: true }) });
    expect(r.emit(ev('a'))).toEqual({ status: 'accepted' });
    config.observability.stage = 'off';
    expect(r.emit(ev('b'))).toEqual({ status: 'dropped', reason: 'stage-off' });
    expect(r.health()).toMatchObject({ stage: 'off', accepted: 1, dropped_stage_off: 1, queue_depth: 1 });
  });

  // V5-19 #177 an absent or malformed stage resolves to off, so a bad config never records
  it('a missing or unknown stage value never promotes the recorder', () => {
    for (const config of [null, {}, { observability: { stage: 'ON' } }, { observability: 'default' }]) {
      expect(createRecorder({ root: dir(), config }).emit(ev('x'))).toEqual({ status: 'dropped', reason: 'stage-off' });
    }
  });

  // V5-19 #161 #174 nothing reaches the sink at emit time; the queue is drained only by flush
  it('emit only queues and the sink sees records after flush', async () => {
    const seen = [];
    const r = createRecorder({ root: dir(), config: ON(), writer: async (rec) => { seen.push(rec.payload.operation); return { ok: true }; } });
    r.emit(ev('one')); r.emit(ev('two'));
    expect(seen).toEqual([]);
    expect(r.health().queue_depth).toBe(2);
    expect(await r.flush({ deadlineMs: 2000 })).toMatchObject({ status: 'ok', written: 2, remaining: 0 });
    expect(seen).toEqual(['one', 'two']);
  });

  // V5-19 #175 #176 the recorder stamps its own writer and boot identity plus a sequence for every record it owns
  it('records without identity get the recorder writer and boot ids and increasing sequence', async () => {
    const got = [];
    const r = createRecorder({ root: dir(), config: ON(), writer: async (rec) => { got.push(rec); return { ok: true }; } });
    r.emit(ev('a')); r.emit(ev('b'));
    await r.flush({ deadlineMs: 2000 });
    const h = r.health();
    expect(got.map((x) => [x.writer_id, x.boot_id])).toEqual([[h.writer_id, h.boot_id], [h.writer_id, h.boot_id]]);
    expect(got[1].sequence).toBe(got[0].sequence + 1);
  });

  // V5-19 #175 caller supplied writer identity and sequence pass through untouched
  it('a caller supplied writer_id and sequence are preserved', async () => {
    const got = [];
    const r = createRecorder({ root: dir(), config: ON(), writer: async (rec) => { got.push(rec); return { ok: true }; } });
    r.emit(ev('a', { writer_id: 'adapter-x', sequence: 41 }));
    await r.flush({ deadlineMs: 2000 });
    expect(got[0]).toMatchObject({ writer_id: 'adapter-x', sequence: 41 });
  });
});

describe('V5-19 delayed sink outcomes', () => {
  // V5-19 #169 #170 a slow sink past the deadline returns partial and keeps the record queued for the next flush
  it('a sink slower than the deadline yields partial with the record still queued', async () => {
    let release; const gate = new Promise((res) => { release = res; });
    let calls = 0;
    const r = createRecorder({ root: dir(), config: ON(), writer: async () => { calls += 1; if (calls === 1) await gate; return { ok: true }; } });
    r.emit(ev('slow'));
    const first = await r.flush({ deadlineMs: 30 });
    expect(first).toMatchObject({ status: 'partial', reason: 'deadline', written: 0, remaining: 1 });
    release();
    const second = await r.flush({ deadlineMs: 2000 });
    expect(second).toMatchObject({ status: 'ok', written: 1, remaining: 0 });
  });

  // V5-19 #169 #176 a failing sink returns a typed error, drops only the failed record and records last_error
  it('a sink failure reports error with its reason and the next record still flushes', async () => {
    let fail = true;
    const r = createRecorder({ root: dir(), config: ON(), writer: async () => { if (fail) { fail = false; return { ok: false, reason: 'io_eacces' }; } return { ok: true }; } });
    r.emit(ev('a')); r.emit(ev('b'));
    expect(await r.flush({ deadlineMs: 2000 })).toMatchObject({ status: 'error', reason: 'io_eacces', dropped: 1, remaining: 1 });
    expect(r.health()).toMatchObject({ dropped_write: 1, write_failures: 1, last_error: 'io_eacces' });
    expect(await r.flush({ deadlineMs: 2000 })).toMatchObject({ status: 'ok', written: 1, remaining: 0 });
  });

  // V5-19 #172 a throwing sink is converted to write-failed instead of rejecting the flush
  it('a throwing sink becomes a write-failed error result', async () => {
    const r = createRecorder({ root: dir(), config: ON(), writer: () => { throw new Error('disk gone'); } });
    r.emit(ev('a'));
    const res = await r.flush({ deadlineMs: 2000 });
    expect(res).toMatchObject({ status: 'error', reason: 'write-failed' });
    expect(JSON.stringify(r.health())).not.toContain('disk gone');
  });

  // V5-19 #161 overflow keeps the newest records: the oldest is evicted and the sink never sees it
  it('a full queue evicts the oldest record and the sink receives only the newest', async () => {
    const seen = [];
    const r = createRecorder({ root: dir(), config: ON(), queueSize: 2, writer: async (rec) => { seen.push(rec.payload.operation); return { ok: true }; } });
    r.emit(ev('a')); r.emit(ev('b'));
    expect(r.emit(ev('c'))).toEqual({ status: 'dropped', reason: 'queue-full' });
    await r.flush({ deadlineMs: 2000 });
    expect(seen).toEqual(['b', 'c']);
    expect(r.health()).toMatchObject({ dropped_oldest: 1, queue_bound: 2 });
  });

  // V5-19 #136 two concurrent flushes are serialized and every record is written exactly once
  it('concurrent flushes write each record once', async () => {
    const seen = [];
    const r = createRecorder({ root: dir(), config: ON(), writer: async (rec) => { await new Promise((res) => setTimeout(res, 2)); seen.push(rec.payload.operation); return { ok: true }; } });
    for (const op of ['a', 'b', 'c', 'd']) r.emit(ev(op));
    await Promise.all([r.flush({ deadlineMs: 2000 }), r.flush({ deadlineMs: 2000 })]);
    expect(seen).toEqual(['a', 'b', 'c', 'd']);
    expect(r.health().flushes).toBe(2);
  });
});

describe('V5-19 segment store rotation and caps', () => {
  // V5-19 #171 #178 the real segment writer rotates small segments and readSegments returns every record in order
  it('rotated segments read back in append order with clean coverage', async () => {
    const root = dir();
    const r = createRecorder({ root, config: ON(), writer: (rec) => appendRecord(root, rec, { maxSegmentBytes: 600, ...NOZ }) });
    for (let i = 0; i < 6; i += 1) r.emit(ev(`t${i}`));
    expect(await r.flush({ deadlineMs: 5000 })).toMatchObject({ status: 'ok', written: 6 });
    expect(fs.readdirSync(root).filter((f) => f.endsWith('.meta.json')).length).toBeGreaterThan(1);
    const { out, coverage } = await readAll(root);
    expect(out.map((x) => x.payload.operation)).toEqual(['t0', 't1', 't2', 't3', 't4', 't5']);
    expect(coverage).toMatchObject({ quarantined_segments: 0, corrupt_lines: 0, degraded: [] });
  });

  // V5-19 #175 a sealed segment meta names its writer, record count, sequence range and checksum
  it('sealed segment meta carries writer identity, counts, sequence range and a checksum', async () => {
    const root = dir();
    const r = createRecorder({ root, config: ON(), writer: (rec) => appendRecord(root, rec, { maxSegmentBytes: 600, ...NOZ }) });
    for (let i = 0; i < 4; i += 1) r.emit(ev(`m${i}`));
    await r.flush({ deadlineMs: 5000 });
    const metaName = fs.readdirSync(root).filter((f) => f.endsWith('.meta.json')).sort()[0];
    const meta = JSON.parse(fs.readFileSync(path.join(root, metaName), 'utf8'));
    expect(meta).toMatchObject({ writer_id: r.health().writer_id, boot_id: r.health().boot_id, compression: 'none', recovered: false });
    expect(meta.record_count).toBeGreaterThan(0);
    expect(meta.seq_max).toBeGreaterThanOrEqual(meta.seq_min);
    expect(meta.checksum).toMatch(/[0-9a-f]{64}/);
  });

  // V5-19 #161 #177 a hard cap that cannot be met disables the store with a typed reason instead of growing
  it('an unsatisfiable total cap disables the store and later appends report disabled', async () => {
    const root = dir();
    const r = createRecorder({ root, config: ON(), writer: (rec) => appendRecord(root, rec, { maxTotalBytes: 10, maxSegmentBytes: 5, ...NOZ }) });
    for (let i = 0; i < 3; i += 1) r.emit(ev(`z${i}`));
    const res = await r.flush({ deadlineMs: 5000 });
    expect(res).toMatchObject({ status: 'error', reason: 'disabled' });
    expect(JSON.parse(fs.readFileSync(path.join(root, '_state.json'), 'utf8')).disabled).toBe(true);
    let captured = null;
    const cap = createRecorder({ root, config: ON(), writer: async (rec) => { captured = rec; return { ok: true }; } });
    cap.emit(ev('later')); await cap.flush({ deadlineMs: 2000 });
    expect(await appendRecord(root, captured, NOZ)).toEqual({ ok: false, reason: 'disabled' });
  });
});
