import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import zlib from 'node:zlib';

import { readSegments } from '../../../src/core/observability/segments/readSegments.js';
import { recoverTail } from '../../../src/core/observability/segments/recovery.js';
import {
  appendRecord,
  rotateIfNeeded,
  enforceRetention,
} from '../../../src/core/observability/segments/retention.js';
import {
  metaPathFor,
  zstdAvailable,
} from '../../../src/core/observability/segments/internal.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-seg-'));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function rec(sequence, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-seg',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-seg',
    session_id: 'session-seg',
    project_ref: 'project-seg',
    boot_id: 'boot-A',
    writer_id: 'writer-A',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'private',
    payload: { operation: 'task' },
    ...overrides,
  };
}

const BIG = { maxSegmentBytes: 1024 * 1024, maxSegmentAgeMs: 86_400_000, maxTotalBytes: 64 * 1024 * 1024 };

function recordBytes(r) {
  return Buffer.byteLength(JSON.stringify(r), 'utf8') + 1;
}

function liveSegmentBytes(root) {
  let total = 0;
  for (const name of fs.readdirSync(root)) {
    if (name.endsWith('.jsonl')) {
      total += fs.statSync(path.join(root, name)).size;
    }
  }
  return total;
}

function sealedNames(root) {
  return fs.readdirSync(root).filter((n) => /^seg-.*\.jsonl(\.zst)?$/.test(n)).sort();
}

function sealedMeta(root, name) {
  return JSON.parse(fs.readFileSync(metaPathFor(path.join(root, name)), 'utf8'));
}

async function collect(root, opts) {
  const records = [];
  const it = readSegments(root, opts);
  for await (const r of it) records.push(r);
  return { records, coverage: it.coverage, ok: it.ok };
}

describe('segment store — integrity, recovery, rotation, hard caps', () => {
  it('rotates at threshold and continues into a fresh sealed segment', async () => {
    const root = tmp();
    const r1 = rec(1);
    const policy = { ...BIG, maxSegmentBytes: recordBytes(r1) };

    expect((await appendRecord(root, r1, policy)).ok).toBe(true);
    // First record already fills the segment: next append must seal it first.
    expect((await appendRecord(root, rec(2), policy)).ok).toBe(true);
    expect((await appendRecord(root, rec(3), policy)).ok).toBe(true);

    const sealed = sealedNames(root);
    expect(sealed.length).toBeGreaterThanOrEqual(2);

    for (const name of sealed) {
      const meta = sealedMeta(root, name);
      expect(meta.checksum).toMatch(/^sha256:[0-9a-f]{64}$/);
      const actual = 'sha256:' + crypto.createHash('sha256').update(fs.readFileSync(path.join(root, name))).digest('hex');
      expect(meta.checksum).toBe(actual);
      expect(meta.record_count).toBeGreaterThanOrEqual(1);
      expect(meta.boot_id).toBe('boot-A');
      expect(meta.writer_id).toBe('writer-A');
      expect(Number.isInteger(meta.sealed_seq)).toBe(true);
    }

    const { records, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(records.map((r) => r.sequence)).toEqual([1, 2, 3]);
  });

  it('recovery preserves the complete prefix and quarantines corrupt sealed segments', async () => {
    const root = tmp();
    for (let i = 1; i <= 3; i++) {
      expect((await appendRecord(root, rec(i), BIG)).ok).toBe(true);
    }
    const activePath = path.join(root, 'active.jsonl');
    // Simulated hard kill: partial JSONL row appended without newline.
    fs.appendFileSync(activePath, '{"record_type":"fact","semantic_name":"exec');

    const res = await recoverTail(activePath);
    expect(res.ok).toBe(true);
    expect(res.recovered).toBe(true);
    expect(res.droppedBytes).toBeGreaterThan(0);

    const lines = fs.readFileSync(activePath, 'utf8').split('\n').filter(Boolean);
    expect(lines.length).toBe(3);
    for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();

    const meta = JSON.parse(fs.readFileSync(path.join(root, 'active.meta.json'), 'utf8'));
    expect(meta.recovered).toBe(true);

    // Corrupt sealed segment → quarantined, never falsified.
    const root2 = tmp();
    const small = { ...BIG, maxSegmentBytes: recordBytes(rec(1)) };
    await appendRecord(root2, rec(1), small);
    await appendRecord(root2, rec(2), small); // seals segment holding rec(1)
    const sealed = sealedNames(root2);
    expect(sealed.length).toBe(1);
    const segPath = path.join(root2, sealed[0]);
    const buf = fs.readFileSync(segPath);
    buf[10] = buf[10] === 65 ? 66 : 65; // flip a byte → checksum mismatch
    fs.writeFileSync(segPath, buf);

    const { records, coverage } = await collect(root2);
    expect(records.find((r) => r.sequence === 1)).toBeUndefined();
    expect(coverage.quarantined_segments).toBe(1);
    expect(fs.existsSync(segPath)).toBe(false);
    expect(fs.existsSync(path.join(root2, 'quarantine', sealed[0]))).toBe(true);
    // The surviving record is still served.
    expect(records.map((r) => r.sequence)).toEqual([2]);
  });

  it('hard cap holds under pressure: low-importance evicted first, then disabled', async () => {
    const root = tmp();
    const probe = rec(8, { importance: 'high' });
    const cap = recordBytes(probe) * 3 + 8;
    // 'none' compression keeps the cap math in raw record bytes — this case
    // is about eviction order and the disabled latch, not payload encoding.
    const NONE = { zlib: { zstdCompressSync: undefined } };
    const policy = { ...BIG, ...NONE, maxSegmentBytes: recordBytes(probe), maxTotalBytes: cap };

    for (let i = 1; i <= 8; i++) {
      const importance = i <= 4 ? 'low' : 'high';
      const res = await appendRecord(root, rec(i, { importance }), policy);
      expect(res.ok).toBe(true);
    }

    expect(liveSegmentBytes(root)).toBeLessThanOrEqual(cap);
    const { records, coverage } = await collect(root);
    // Oldest low-importance segments evicted first; newest high-importance kept.
    expect(records.map((r) => r.sequence)).toEqual([6, 7, 8]);
    expect(records.every((r) => r.importance === 'high')).toBe(true);
    expect(coverage.expired_segments).toBeGreaterThanOrEqual(5);

    // Unhittable cap → typed disabled state, never unbounded growth.
    const root2 = tmp();
    const tiny = { ...BIG, ...NONE, maxSegmentBytes: recordBytes(probe), maxTotalBytes: 8 };
    const res = await appendRecord(root2, rec(1), tiny);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('disabled');
    const again = await appendRecord(root2, rec(2), tiny);
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('disabled');
    // Growth stays bounded: at most one segment's worth of bytes on disk.
    expect(liveSegmentBytes(root2)).toBeLessThanOrEqual(recordBytes(probe) * 2);
  });

  it('typed degraded results on unwritable root, io timeout, clock jump, parallel writers', async () => {
    // Unwritable root: parent component is a file → typed error, no throw.
    const base = tmp();
    const blocker = path.join(base, 'blocker');
    fs.writeFileSync(blocker, 'x');
    const badRoot = path.join(blocker, 'observability');
    const wres = await appendRecord(badRoot, rec(1), BIG);
    expect(wres.ok).toBe(false);
    expect(typeof wres.reason).toBe('string');
    const bad = await collect(badRoot);
    expect(bad.ok).toBe(false);
    expect(bad.coverage.degraded.length).toBeGreaterThan(0);

    // No unbounded wait: zero io budget → typed timeout, operation returns.
    const t = await appendRecord(tmp(), rec(1), { ...BIG, ioTimeoutMs: 0 });
    expect(t).toEqual({ ok: false, reason: 'io_timeout' });

    // Clock jump: wall clock runs backwards — read order follows (boot,writer,sequence), not wall time.
    const root2 = tmp();
    await appendRecord(root2, rec(1, { wall_time_utc: '2026-01-03T00:00:00.000Z' }), BIG);
    await appendRecord(root2, rec(2, { wall_time_utc: '2026-01-01T00:00:00.000Z' }), BIG);
    const jumped = await collect(root2);
    expect(jumped.records.map((r) => r.sequence)).toEqual([1, 2]);

    // Parallel writers: interleaved appends → every row intact, per-writer
    // sequence order preserved, gaps visible where the other writer's rows sit.
    const root3 = tmp();
    for (let i = 0; i < 10; i++) {
      await Promise.all([
        appendRecord(root3, rec(i, { writer_id: 'wA', boot_id: 'bA', record_id: `A-${i}` }), BIG),
        appendRecord(root3, rec(i, { writer_id: 'wB', boot_id: 'bB', record_id: `B-${i}` }), BIG),
      ]);
    }
    const raw = fs.readFileSync(path.join(root3, 'active.jsonl'), 'utf8').split('\n').filter(Boolean);
    expect(raw.length).toBe(20);
    const parsed = raw.map((l) => JSON.parse(l)); // throws if any row interleaved/corrupt
    const seqA = parsed.filter((r) => r.writer_id === 'wA').map((r) => r.sequence);
    const seqB = parsed.filter((r) => r.writer_id === 'wB').map((r) => r.sequence);
    expect(seqA).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(seqB).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    // Visible gaps: wA rows are separated by wB rows in file order.
    const writers = parsed.map((r) => r.writer_id);
    const firstA = writers.indexOf('wA');
    const lastA = writers.lastIndexOf('wA');
    expect(writers.slice(firstA, lastA + 1).includes('wB')).toBe(true);
  });

  it('rejects path traversal and never follows symlinks outside the root', async () => {
    const base = tmp();
    const storage = path.join(base, 'storage');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(storage);
    fs.mkdirSync(outside);

    // '..' inside the root path → rejected before any fs touch.
    const trav = await appendRecord(`${storage}/../escape`, rec(1), BIG);
    expect(trav.ok).toBe(false);
    expect(trav.reason).toBe('unsafe_root');
    expect(fs.existsSync(path.join(base, 'escape'))).toBe(false);

    // Symlinked root resolving outside its parent → rejected.
    fs.symlinkSync(outside, path.join(storage, 'observability'));
    const sym = await appendRecord(path.join(storage, 'observability'), rec(1), BIG);
    expect(sym.ok).toBe(false);
    expect(sym.reason).toBe('unsafe_root');

    // recoverTail refuses traversal too.
    const rt = await recoverTail(`${storage}/../outside/x.jsonl`);
    expect(rt.ok).toBe(false);
    expect(rt.reason).toBe('unsafe_path');

    // A symlinked segment file inside a real root is never followed.
    const root = path.join(base, 'root');
    fs.mkdirSync(root);
    const secret = path.join(outside, 'secret.jsonl');
    fs.writeFileSync(secret, JSON.stringify(rec(99, { record_id: 'outside-rec' })) + '\n');
    fs.symlinkSync(secret, path.join(root, 'seg-000001-b-w.jsonl'));
    const { records, coverage } = await collect(root);
    expect(records.find((r) => r.record_id === 'outside-rec')).toBeUndefined();
    expect(coverage.degraded.length).toBeGreaterThan(0);
  });

  it('refuses to append through a symlinked active.jsonl', async () => {
    const base = tmp();
    const root = path.join(base, 'root');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(root);
    fs.mkdirSync(outside);
    const target = path.join(outside, 'escaped.jsonl');
    fs.writeFileSync(target, '');
    fs.symlinkSync(target, path.join(root, 'active.jsonl'));

    const res = await appendRecord(root, rec(1), BIG);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('unsafe_path');
    // Nothing escaped the storage root.
    expect(fs.readFileSync(target, 'utf8')).toBe('');
    expect((await rotateIfNeeded(root, BIG)).reason).toBe('unsafe_path');
  });

  it('reads retained facts only and reports expired segment coverage', async () => {
    const root = tmp();
    const t0 = 1_000_000;
    const policy = {
      maxSegmentBytes: recordBytes(rec(1)),
      maxSegmentAgeMs: 1000,
      maxTotalBytes: 64 * 1024 * 1024,
      now: t0,
    };
    for (let i = 1; i <= 4; i++) {
      expect((await appendRecord(root, rec(i), policy)).ok).toBe(true);
    }
    // Advance the clock past maxSegmentAgeMs → all sealed segments expire
    // (rec4 is still active — active segments are never evicted).
    const res = await enforceRetention(root, { ...policy, now: t0 + 5000 });
    expect(res.ok).toBe(true);
    expect(res.expired).toBe(3);

    for (let i = 5; i <= 6; i++) {
      expect((await appendRecord(root, rec(i), { ...policy, now: t0 + 5000 })).ok).toBe(true);
    }

    const { records, coverage } = await collect(root);
    expect(records.map((r) => r.sequence)).toEqual([4, 5, 6]);
    expect(coverage.expired_segments).toBe(3);

    // Cursor + limit semantics over retained facts.
    const idOf4 = records[0].record_id;
    const from4 = await collect(root, { fromInclusive: idOf4 });
    expect(from4.records.map((r) => r.sequence)).toEqual([4, 5, 6]);
    const lim = await collect(root, { limit: 1 });
    expect(lim.records.map((r) => r.sequence)).toEqual([4]);
    const miss = await collect(root, { fromInclusive: 'rec-does-not-exist' });
    expect(miss.coverage.cursor_missed).toBe(true);
    // Contract: a missed cursor still yields ALL retained records.
    expect(miss.records.map((r) => r.sequence)).toEqual([4, 5, 6]);
  });
});

describe('readSegments readOnly (C98 FR-01)', () => {
  const SMALL = { ...BIG, maxSegmentBytes: recordBytes(rec(1)) };

  async function sealedFixture() {
    const root = tmp();
    await appendRecord(root, rec(1), SMALL);
    await appendRecord(root, rec(2), SMALL);
    return { root, name: sealedNames(root)[0] };
  }

  function snapshotFiles(root) {
    const files = [];
    const visit = (dir) => {
      for (const name of fs.readdirSync(dir).sort()) {
        const file = path.join(dir, name);
        const stat = fs.statSync(file);
        if (stat.isDirectory()) visit(file);
        else files.push({ path: path.relative(root, file), sha256: crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'), mtimeMs: stat.mtimeMs });
      }
    };
    visit(root);
    return files;
  }

  it('serves valid sealed and active segments with no unquarantined segments', async () => {
    const root = tmp();
    const first = rec(1);
    const second = rec(2);
    const small = { ...BIG, maxSegmentBytes: recordBytes(first) };
    await appendRecord(root, first, small);
    await appendRecord(root, second, small);

    const normal = await collect(root);
    const readOnly = await collect(root, { readOnly: true });
    expect(readOnly.records.map((r) => r.record_id)).toEqual(normal.records.map((r) => r.record_id));
    expect(readOnly.coverage.unquarantined_segments).toBe(0);
    expect(readOnly.ok).toBe(true);
  });

  it('skips checksum-mismatched segments without quarantining them', async () => {
    const { root, name } = await sealedFixture();
    const segPath = path.join(root, name);
    const bytes = fs.readFileSync(segPath);
    bytes[10] ^= 1;
    fs.writeFileSync(segPath, bytes);

    const { records, coverage } = await collect(root, { readOnly: true });
    expect(records.map((r) => r.sequence)).toEqual([2]);
    expect(coverage.degraded).toContainEqual({ reason: 'checksum_mismatch_unquarantined', file: name });
    expect(coverage.unquarantined_segments).toBe(1);
    expect(coverage.quarantined_segments).toBe(0);
  });

  it('leaves every file unchanged for corrupt and missing-meta segments', async () => {
    const root = tmp();
    const small = { ...BIG, maxSegmentBytes: recordBytes(rec(1)) };
    for (let i = 1; i <= 3; i++) await appendRecord(root, rec(i), small);
    const names = sealedNames(root);
    expect(names).toHaveLength(2);
    const corruptPath = path.join(root, names[0]);
    const bytes = fs.readFileSync(corruptPath);
    bytes[10] ^= 1;
    fs.writeFileSync(corruptPath, bytes);
    fs.unlinkSync(metaPathFor(path.join(root, names[1])));
    const before = snapshotFiles(root);

    const { coverage } = await collect(root, { readOnly: true });

    expect(snapshotFiles(root)).toEqual(before);
    expect(fs.existsSync(path.join(root, 'quarantine'))).toBe(false);
    expect(coverage.unquarantined_segments).toBe(2);
  });

  it.skipIf(!zstdAvailable())('skips a zstd segment whose verified bytes fail decoding', async () => {
    const root = tmp();
    const small = { ...BIG, maxSegmentBytes: recordBytes(rec(1)) };
    await appendRecord(root, rec(1), small);
    await appendRecord(root, rec(2), small);
    const name = sealedNames(root).find((entry) => entry.endsWith('.zst'));
    expect(name).toBeTruthy();
    const segPath = path.join(root, name);
    const invalidBytes = Buffer.from('not a zstd stream');
    fs.writeFileSync(segPath, invalidBytes);
    const metaPath = metaPathFor(segPath);
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
    meta.checksum = `sha256:${crypto.createHash('sha256').update(invalidBytes).digest('hex')}`;
    fs.writeFileSync(metaPath, JSON.stringify(meta));

    const { records, coverage } = await collect(root, { readOnly: true });
    expect(records.map((r) => r.sequence)).toEqual([2]);
    expect(coverage.degraded).toContainEqual({ reason: 'decode_failed_unquarantined', file: name });
    expect(coverage.unquarantined_segments).toBe(1);
    expect(fs.existsSync(segPath)).toBe(true);
    expect(fs.existsSync(path.join(root, 'quarantine'))).toBe(false);
  });

  it('keeps default-mode quarantine behavior and coverage shape', async () => {
    const { root, name } = await sealedFixture();
    const segPath = path.join(root, name);
    const bytes = fs.readFileSync(segPath);
    bytes[10] ^= 1;
    fs.writeFileSync(segPath, bytes);

    const { coverage } = await collect(root);
    expect(coverage.quarantined_segments).toBe(1);
    expect(Object.hasOwn(coverage, 'unquarantined_segments')).toBe(false);
    expect(fs.existsSync(segPath)).toBe(false);
    expect(fs.existsSync(path.join(root, 'quarantine', name))).toBe(true);
  });

  it.each(['yes', 1])('treats readOnly %j as false', async (readOnly) => {
    const { root, name } = await sealedFixture();
    const segPath = path.join(root, name);
    const bytes = fs.readFileSync(segPath);
    bytes[10] ^= 1;
    fs.writeFileSync(segPath, bytes);

    const { coverage } = await collect(root, { readOnly });
    expect(coverage.quarantined_segments).toBe(1);
    expect(Object.hasOwn(coverage, 'unquarantined_segments')).toBe(false);
    expect(fs.existsSync(segPath)).toBe(false);
  });
});

describe('sealed-segment .zst compression (TASK-003)', () => {
  const SMALL = { ...BIG, maxSegmentBytes: 1024 };

  it('seals to .zst when zstd is available and readSegments decodes transparently', async () => {
    const root = tmp();
    const inputs = [];
    const policy = { ...SMALL, maxSegmentBytes: recordBytes(rec(1)) * 3 };
    for (let i = 1; i <= 6; i++) {
      const r = rec(i);
      inputs.push(r);
      expect((await appendRecord(root, r, policy)).ok).toBe(true);
    }
    // Force-seal the active tail (active.jsonl itself is never compressed).
    expect((await rotateIfNeeded(root, { ...policy, maxSegmentAgeMs: 0 })).rotated).toBe(true);

    const sealed = sealedNames(root);
    expect(sealed.length).toBe(2);
    if (!zstdAvailable()) {
      // Dev Node <22.15: the 'none' contract applies to the real path too.
      for (const name of sealed) {
        expect(name.endsWith('.jsonl')).toBe(true);
        expect(sealedMeta(root, name).compression).toBe('none');
      }
    } else {
      expect(sealed.every((n) => n.endsWith('.jsonl.zst'))).toBe(true);
      let decoded = '';
      for (const name of sealed) {
        const meta = sealedMeta(root, name);
        expect(meta.compression).toBe('zst');
        const stored = fs.readFileSync(path.join(root, name));
        expect(meta.checksum).toBe(
          'sha256:' + crypto.createHash('sha256').update(stored).digest('hex'),
        );
        decoded += zlib.zstdDecompressSync(stored).toString('utf8');
      }
      // Byte-identical record stream: decompressed payload === appended lines.
      expect(decoded).toBe(inputs.map((r) => `${JSON.stringify(r)}\n`).join(''));
    }

    const { records, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(records.map((r) => JSON.stringify(r))).toEqual(inputs.map((r) => JSON.stringify(r)));
  });

  it('falls back to compression none when zstd is unavailable (injected zlib)', async () => {
    const root = tmp();
    const policy = { ...SMALL, maxSegmentBytes: recordBytes(rec(1)), zlib: { zstdCompressSync: undefined } };
    expect(zstdAvailable(policy)).toBe(false);
    await appendRecord(root, rec(1), policy);
    await appendRecord(root, rec(2), policy); // seals segment holding rec(1)

    const sealed = sealedNames(root);
    expect(sealed.length).toBe(1);
    expect(sealed[0].endsWith('.jsonl')).toBe(true);
    expect(sealed[0].endsWith('.zst')).toBe(false);
    expect(sealedMeta(root, sealed[0]).compression).toBe('none');

    const { records, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(records.map((r) => r.sequence)).toEqual([1, 2]);
  });

  it('quarantines a truncated .zst sealed segment like a corrupt .jsonl', async () => {
    if (!zstdAvailable()) return; // .zst cannot be produced on this Node; row 2 covers 'none'
    const root = tmp();
    const small = { ...SMALL, maxSegmentBytes: recordBytes(rec(1)) };
    await appendRecord(root, rec(1), small);
    await appendRecord(root, rec(2), small); // seals rec(1) as .zst

    const zst = sealedNames(root).find((n) => n.endsWith('.jsonl.zst'));
    expect(zst).toBeTruthy();
    const zstPath = path.join(root, zst);
    const stored = fs.readFileSync(zstPath);
    fs.writeFileSync(zstPath, stored.subarray(0, Math.max(1, stored.length - 4)));

    const { records, coverage, ok } = await collect(root);
    expect(ok).toBe(false);
    expect(coverage.quarantined_segments).toBe(1);
    expect(fs.existsSync(zstPath)).toBe(false);
    expect(fs.existsSync(path.join(root, 'quarantine', zst))).toBe(true);
    expect(records.map((r) => r.sequence)).toEqual([2]);
  });

  it('enumerates legacy .jsonl and new .jsonl.zst segments in sealed order', async () => {
    const root = tmp();
    const line1 = `${JSON.stringify(rec(1))}\n`;
    fs.writeFileSync(path.join(root, '_state.json'), JSON.stringify({ next_segment_seq: 2 }));
    fs.writeFileSync(path.join(root, 'seg-000001-legacy-w.jsonl'), line1);
    fs.writeFileSync(
      path.join(root, 'seg-000001-legacy-w.meta.json'),
      JSON.stringify({
        sealed_seq: 1,
        compression: 'none',
        checksum: 'sha256:' + crypto.createHash('sha256').update(Buffer.from(line1, 'utf8')).digest('hex'),
      }),
    );

    const small = { ...SMALL, maxSegmentBytes: recordBytes(rec(2)) };
    await appendRecord(root, rec(2), small);
    await appendRecord(root, rec(3), small); // seals seq 2

    const sealed = sealedNames(root);
    expect(sealed.length).toBe(2);
    expect(sealed[0]).toBe('seg-000001-legacy-w.jsonl');
    if (zstdAvailable()) expect(sealed[1].endsWith('.jsonl.zst')).toBe(true);

    const { records, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(records.map((r) => r.sequence)).toEqual([1, 2, 3]);
  });

  it('preserves (boot,writer,sequence) ordering across compressed sealed segments', async () => {
    const root = tmp();
    const small = { ...SMALL, maxSegmentBytes: recordBytes(rec(1)) * 2 };
    for (let i = 0; i < 8; i++) {
      await Promise.all([
        appendRecord(root, rec(i, { writer_id: 'wA', boot_id: 'bA', record_id: `zA-${i}` }), small),
        appendRecord(root, rec(i, { writer_id: 'wB', boot_id: 'bB', record_id: `zB-${i}` }), small),
      ]);
    }
    if (zstdAvailable()) {
      expect(sealedNames(root).some((n) => n.endsWith('.jsonl.zst'))).toBe(true);
    }
    const { records, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(records.length).toBe(16);
    const seqA = records.filter((r) => r.writer_id === 'wA').map((r) => r.sequence);
    const seqB = records.filter((r) => r.writer_id === 'wB').map((r) => r.sequence);
    expect(seqA).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(seqB).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('treats a zero-byte .zst payload as corrupt and quarantines it', async () => {
    const root = tmp();
    const name = 'seg-000001-b-w.jsonl.zst';
    fs.writeFileSync(path.join(root, name), Buffer.alloc(0));
    fs.writeFileSync(
      path.join(root, `${name}.meta.json`),
      JSON.stringify({
        sealed_seq: 1,
        compression: 'zst',
        checksum: 'sha256:' + crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'),
      }),
    );
    await appendRecord(root, rec(9), BIG); // live record alongside the forged file

    const { records, coverage } = await collect(root);
    expect(records.map((r) => r.sequence)).toEqual([9]);
    if (zstdAvailable()) {
      // Decode attempted, fails → quarantined like a corrupt .jsonl.
      expect(coverage.quarantined_segments).toBe(1);
      expect(fs.existsSync(path.join(root, 'quarantine', name))).toBe(true);
    } else {
      // No decoder on this Node → typed degrade, never a record.
      expect(coverage.quarantined_segments).toBe(0);
      expect(coverage.degraded.some((d) => d.reason === 'zstd_unavailable' && d.file === name)).toBe(true);
    }
  });
});
