// V5-19 wave-3: bounded segment storage, partial-write recovery, corrupt segment quarantine, advisory sink failure.
// Temp dirs only; no network. Requirement ids are named above each case.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';

import { appendRecord } from '../../src/core/observability/segments/retention.js';
import { readSegments } from '../../src/core/observability/segments/readSegments.js';
import { recoverTail, quarantineSegment } from '../../src/core/observability/segments/recovery.js';
import { appendTelemetryRow, buildTimingRow } from '../../template_project/.claude/ukit/runtime/hook-telemetry.mjs';

const dirs = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'w37d-')); dirs.push(d); return d; };
afterEach(() => { while (dirs.length) { const d = dirs.pop(); try { fs.chmodSync(d, 0o700); } catch { /* gone */ } fs.rmSync(d, { recursive: true, force: true }); } });

let s = 0;
const rec = (o = {}) => ({ record_type: 'fact', semantic_name: 'execution.completed', schema_version: 1, record_id: `r-${++s}`,
  boot_id: 'b', writer_id: 'w', sequence: s, wall_time_utc: '2026-12-10T10:00:00.000Z', importance: 'normal', privacy_class: 'internal',
  payload: { operation: 'x'.repeat(50) }, ...o });
const readAll = async (root, opts) => { const it = readSegments(root, opts); const ids = []; for await (const r of it) ids.push(r.record_id); return { ids, it }; };
const sha = (b) => `sha256:${crypto.createHash('sha256').update(b).digest('hex')}`;

describe('V5-19 rotation, partial writes and recovery', () => {
  // V5-19 #165 rotation seals segments and a reader still returns every record in write order across them
  it('records written across several rotations read back complete and in order', async () => {
    const root = tmp();
    const ids = [];
    for (let i = 0; i < 5; i += 1) { const r = rec(); ids.push(r.record_id); expect(await appendRecord(root, r, { maxSegmentBytes: 600 })).toEqual({ ok: true, written: true }); }
    expect(fs.readdirSync(root).filter((f) => f.startsWith('seg-') && f.includes('.jsonl')).length).toBeGreaterThanOrEqual(2);
    const { ids: got, it } = await readAll(root);
    expect(got).toEqual(ids);
    expect(it.ok).toBe(true);
  });

  // V5-19 #165 a partial tail row in the active segment is skipped and counted, never parsed as a record
  it('a torn final row is reported as partial tail bytes and the complete rows are served', async () => {
    const root = tmp();
    const a = rec(); const b = rec();
    await appendRecord(root, a); await appendRecord(root, b);
    fs.appendFileSync(path.join(root, 'active.jsonl'), '{"record_type":"fa');
    const { ids, it } = await readAll(root);
    expect(ids).toEqual([a.record_id, b.record_id]);
    expect(it.coverage.partial_tail_bytes).toBe(18);
  });

  // V5-19 #179 exact recovery: recoverTail drops only the torn tail, keeps the prefix byte-for-byte and recomputes the checksum
  it('tail recovery truncates to the last newline, marks the meta recovered and recomputes its checksum', async () => {
    const root = tmp();
    const seg = path.join(root, 'seg-000009-b-w.jsonl');
    const prefix = Buffer.from(`${JSON.stringify(rec())}\n${JSON.stringify(rec())}\n`);
    fs.writeFileSync(seg, Buffer.concat([prefix, Buffer.from('{"partial":')]));
    fs.writeFileSync(path.join(root, 'seg-000009-b-w.meta.json'), JSON.stringify({ checksum: 'sha256:stale' }));
    const r = await recoverTail(seg);
    expect(r).toEqual({ ok: true, recovered: true, droppedBytes: 11, droppedLines: 1 });
    expect(fs.readFileSync(seg).equals(prefix)).toBe(true);
    const meta = JSON.parse(fs.readFileSync(path.join(root, 'seg-000009-b-w.meta.json'), 'utf8'));
    expect(meta).toMatchObject({ recovered: true, recovered_dropped_bytes: 11, checksum: sha(prefix) });
  });

  // V5-19 #179 a complete segment is left untouched by recovery and its meta is not rewritten
  it('a segment ending in a newline is reported not recovered and keeps its bytes', async () => {
    const root = tmp();
    const seg = path.join(root, 'seg-000001-b-w.jsonl');
    fs.writeFileSync(seg, 'a\n');
    expect(await recoverTail(seg)).toEqual({ ok: true, recovered: false, droppedBytes: 0, droppedLines: 0 });
    expect(fs.readFileSync(seg, 'utf8')).toBe('a\n');
    expect(fs.existsSync(path.join(root, 'seg-000001-b-w.meta.json'))).toBe(false);
  });

  // V5-19 #165 #148 a corrupted sealed segment is quarantined, not served, and the remaining data is still read
  it('a sealed segment with a checksum mismatch is moved to quarantine and the other records still read', async () => {
    const root = tmp();
    const all = [];
    for (let i = 0; i < 4; i += 1) { const r = rec(); all.push(r.record_id); await appendRecord(root, r, { maxSegmentBytes: 600 }); }
    const sealed = fs.readdirSync(root).filter((f) => /^seg-.*\.jsonl(\.zst)?$/.test(f)).sort();
    fs.appendFileSync(path.join(root, sealed[0]), 'tamper');
    const { ids, it } = await readAll(root);
    expect(it.coverage.quarantined_segments).toBe(1);
    expect(it.ok).toBe(false);
    expect(fs.readdirSync(path.join(root, 'quarantine'))).toContain(sealed[0]);
    expect(ids).toEqual(all.slice(1)); // first sealed segment held only the first record
  });

  // V5-19 #148 read-only mode never mutates the store: a corrupt segment is skipped and reported, not moved
  it('a read-only read skips a corrupt segment without quarantining it', async () => {
    const root = tmp();
    for (let i = 0; i < 4; i += 1) await appendRecord(root, rec(), { maxSegmentBytes: 600 });
    const sealed = fs.readdirSync(root).filter((f) => /^seg-.*\.jsonl(\.zst)?$/.test(f)).sort();
    fs.appendFileSync(path.join(root, sealed[0]), 'tamper');
    const { it } = await readAll(root, { readOnly: true });
    expect(it.coverage.unquarantined_segments).toBe(1);
    expect(fs.existsSync(path.join(root, 'quarantine'))).toBe(false);
    expect(fs.existsSync(path.join(root, sealed[0]))).toBe(true);
  });

  // V5-19 #165 quarantine refuses a traversal name and never deletes data
  it('quarantine rejects a path-like segment name and keeps the file', async () => {
    const root = tmp();
    fs.writeFileSync(path.join(root, 'keep.jsonl'), 'x\n');
    expect(await quarantineSegment(root, '../keep.jsonl', 'bad')).toEqual({ ok: false, reason: 'unsafe_path' });
    expect(await quarantineSegment(root, 'keep.jsonl', 'bad')).toEqual({ ok: true });
    expect(fs.readFileSync(path.join(root, 'quarantine/keep.jsonl'), 'utf8')).toBe('x\n');
  });

  // V5-19 #180 an invalid record is refused at the storage gate with its errors, nothing is appended
  it('appendRecord refuses an invalid record with typed errors and writes nothing', async () => {
    const root = tmp();
    const r = await appendRecord(root, { semantic_name: 'execution.completed' });
    expect(r.ok).toBe(false);
    expect(r.reason).toBe('invalid_record');
    expect(r.errors.some((e) => e.startsWith('missing required field'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'active.jsonl'))).toBe(false);
  });
});

describe('V5-19 advisory sinks off the critical path', () => {
  // V5-19 #209 #240 an unwritable telemetry target returns false instead of throwing into the hook
  it('a telemetry row to an unwritable project root returns false and does not throw', () => {
    const root = tmp();
    fs.writeFileSync(path.join(root, '.ukit'), 'a file where a directory is expected');
    expect(appendTelemetryRow(root, 's1', buildTimingRow({ hook: 'h.mjs', elapsedMs: 1 }))).toBe(false);
    expect(fs.readFileSync(path.join(root, '.ukit'), 'utf8')).toBe('a file where a directory is expected');
  });

  // V5-19 #209 a non-object row is rejected without any write
  it('a malformed row is refused with false and creates no telemetry directory', () => {
    const root = tmp();
    expect(appendTelemetryRow(root, 's1', null)).toBe(false);
    expect(fs.existsSync(path.join(root, '.ukit'))).toBe(false);
  });
});
