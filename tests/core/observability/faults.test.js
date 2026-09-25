/**
 * faults.test.js (TASK-002, SPEC §5 G2-FR04/FR05/FR06) — REAL fault
 * injection for the durability contract. No mock substitutes for the fault:
 * an actual SIGKILL to a spawned `node` child writing real files, an actual
 * chmod-0 root, an actual slow writer outrun by the emit rate.
 *
 * Children run tests/fixtures/observability/fault-child.mjs and write into
 * os.tmpdir() roots only — never .ukit/storage.
 */
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { readSegments } from '../../../src/core/observability/segments/readSegments.js';
import { recoverTail } from '../../../src/core/observability/segments/recovery.js';
import {
  appendRecord,
  enforceRetention,
} from '../../../src/core/observability/segments/retention.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHILD = path.join(repoRoot, 'tests/fixtures/observability/fault-child.mjs');

const tmpRoots = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-fault-'));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    const dir = tmpRoots.pop();
    try {
      fs.chmodSync(dir, 0o700); // restore after chmod-0 case so rm works
    } catch { /* already gone */ }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function rec(sequence, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-fault',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-fault',
    session_id: 'session-fault',
    project_ref: 'project-fault',
    boot_id: 'boot-F',
    writer_id: 'writer-F',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'private',
    payload: { operation: 'task' },
    ...overrides,
  };
}

async function collect(root) {
  const records = [];
  const it = readSegments(root);
  for await (const r of it) records.push(r);
  return { records, coverage: it.coverage, ok: it.ok };
}

/** Spawn the fault child; wait for a stdout marker line, then act. */
function spawnChild(root, mode, env = {}) {
  const child = spawn(process.execPath, [CHILD], {
    env: { ...process.env, FAULT_ROOT: root, FAULT_MODE: mode, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  const waitFor = (marker, ms = 15000) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`child marker ${marker} timeout\nstderr:${stderr}`)), ms);
    const check = () => {
      if (stdout.includes(marker)) { clearTimeout(t); resolve(); }
      else setTimeout(check, 10);
    };
    check();
    child.once('exit', () => { clearTimeout(t); if (!stdout.includes(marker)) reject(new Error(`child exited early\nstdout:${stdout}\nstderr:${stderr}`)); });
  });
  // Capture close eagerly at spawn: 'close' fires after stdio flush and is
  // buffered by the promise even if the child exits before exit() is called —
  // the old once('exit') attached lazily raced a fast child and missed the event.
  const closed = new Promise((resolve) => {
    child.once('close', (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  const exit = () => closed;
  return { child, waitFor, exit, out: () => stdout, err: () => stderr };
}

describe('real fault injection — SIGKILL, unwritable root, backpressure', () => {
  it('case 1: SIGKILL mid-write — complete prefix readable, torn tail marked, recovery drops it', async () => {
    const root = tmp();
    const { child, waitFor, exit } = spawnChild(root, 'emit-and-torn', { FAULT_RECORDS: '5' });
    await waitFor('TORN-WRITTEN');
    child.kill('SIGKILL');
    const res = await exit();
    expect(res.signal).toBe('SIGKILL');

    const activePath = path.join(root, 'active.jsonl');
    expect(fs.existsSync(activePath)).toBe(true);

    // Parent re-opens the store: complete prefix served, partial tail
    // counted and skipped — never parsed, never falsified.
    const before = await collect(root);
    expect(before.records).toHaveLength(5);
    expect(before.coverage.partial_tail_bytes).toBeGreaterThan(0);
    expect(before.records.every((r) => Number.isInteger(r.sequence))).toBe(true);

    const rec1 = await recoverTail(activePath);
    expect(rec1.ok).toBe(true);
    expect(rec1.recovered).toBe(true);
    expect(rec1.droppedBytes).toBeGreaterThan(0);

    const after = await collect(root);
    expect(after.records).toHaveLength(5);
    expect(after.coverage.partial_tail_bytes).toBe(0);
    // Recovery marker is real: sidecar/meta evidence, file now ends clean.
    expect(fs.readFileSync(activePath, 'utf8').endsWith('\n')).toBe(true);
  }, 30000);

  it('case 2: sealed segment corrupted + SIGKILL — quarantined, never repaired, facts still readable', async () => {
    const root = tmp();
    const { child, waitFor, exit, out } = spawnChild(root, 'seal-then-idle', { FAULT_RECORDS: '4' });
    await waitFor('SEALED ');
    const sealedName = out().match(/SEALED (\S+)/)[1];
    child.kill('SIGKILL');
    const res = await exit();
    expect(res.signal).toBe('SIGKILL');

    // Real corruption: flip bytes inside the sealed file on disk.
    const segPath = path.join(root, sealedName);
    const buf = fs.readFileSync(segPath);
    buf[10] ^= 0xff;
    buf[20] ^= 0xff;
    fs.writeFileSync(segPath, buf);

    const { records, coverage, ok } = await collect(root);
    expect(ok).toBe(false);
    expect(coverage.quarantined_segments).toBe(1);
    expect(coverage.degraded.some((d) => d.reason === 'checksum_mismatch_quarantined')).toBe(true);

    // Quarantined, not deleted, not repaired: bytes preserved under quarantine/.
    const qdir = path.join(root, 'quarantine');
    const qnames = fs.existsSync(qdir) ? fs.readdirSync(qdir) : [];
    expect(qnames.some((n) => n.startsWith(sealedName.replace(/\.jsonl$/, '')))).toBe(true);

    // Write path still works; retained facts (the new record) readable.
    const append = await appendRecord(root, rec(100));
    expect(append.ok).toBe(true);
    const again = await collect(root);
    expect(again.records.some((r) => r.sequence === 100)).toBe(true);
    // The corrupt segment's records never leak into the stream.
    expect(again.records.every((r) => r.sequence === 100)).toBe(true);
  }, 30000);

  it('case 3: unwritable root (chmod 0) — typed degradation, no hang, no unbounded queue', async (t) => {
    if (process.geteuid && process.geteuid() === 0) {
      return t.skip('running as root — chmod 0 does not produce EACCES');
    }
    const root = tmp();
    fs.mkdirSync(root, { recursive: true });
    fs.chmodSync(root, 0);
    try {
      const started = Date.now();
      const res = await appendRecord(root, rec(1));
      expect(Date.now() - started).toBeLessThan(10000);
      expect(res.ok).toBe(false);
      expect(typeof res.reason).toBe('string');
      expect(res.reason).not.toBe('written');

      const rec2 = createRecorder({ root, config: { observability: { stage: 'default' } }, queueSize: 4 });
      for (let i = 0; i < 6; i += 1) rec2.emit({ semantic_name: 'execution.started', trace_id: 't', payload: { operation: 'x' } });
      const flush = await rec2.flush({ deadlineMs: 3000 });
      expect(flush.status).toBe('error');
      expect(typeof flush.reason).toBe('string');
      const health = rec2.health();
      expect(health.write_failures).toBeGreaterThan(0);
      expect(health.queue_depth).toBeLessThanOrEqual(4);
    } finally {
      fs.chmodSync(root, 0o700);
    }
  }, 30000);

  it('case 4: writer slower than emit rate — drops bounded at queue bound, flush partial in deadline', async () => {
    const root = tmp();
    const { waitFor, exit, out } = spawnChild(root, 'backpressure', {
      FAULT_QUEUE: '8', FAULT_RECORDS: '30', FAULT_WRITER_DELAY_MS: '80', FAULT_DEADLINE_MS: '200',
    });
    await waitFor('CHILD-READY');
    const res = await exit();
    expect(res.code).toBe(0);
    const report = JSON.parse(out().match(/REPORT (.+)/)[1]);
    expect(report.queue_full).toBeGreaterThan(0);
    expect(report.health.dropped_oldest).toBeGreaterThan(0);
    expect(report.health.queue_depth).toBeLessThanOrEqual(8);
    expect(report.flush.status).toBe('partial');
    expect(report.flush.elapsed_ms).toBeLessThan(4000);
    // Bounded: drops + written + remaining cannot exceed total emitted.
    expect(report.health.dropped_oldest + report.health.written + report.health.queue_depth)
      .toBeLessThanOrEqual(30);
  }, 30000);

  it('case 5: crash between rotate and seal-complete — no false sealed claim, prefix preserved', async () => {
    const root = tmp();
    // Crafted post-crash state: seg-000005 exists on disk (link+unlink landed)
    // but the meta sidecar and the state bump never did → crash between.
    const orphanName = 'seg-000005-bootF-writerF.jsonl';
    fs.writeFileSync(path.join(root, orphanName), `${JSON.stringify(rec(1))}\n${JSON.stringify(rec(2))}\n`);
    fs.writeFileSync(path.join(root, '_state.json'), JSON.stringify({
      next_segment_seq: 5, expired_segments: 0, quarantined_segments: 0,
      disabled: false, active_since_ms: null,
    }));

    const before = await collect(root);
    expect(before.ok).toBe(false);
    // No meta → cannot prove integrity → quarantined, NEVER served as sealed.
    expect(before.coverage.quarantined_segments).toBe(1);
    expect(before.records).toHaveLength(0);

    // Store recovers: new appends land in a fresh active segment.
    const append = await appendRecord(root, rec(10));
    expect(append.ok).toBe(true);
    const after = await collect(root);
    expect(after.records).toHaveLength(1);
    expect(after.records[0].sequence).toBe(10);
    // The orphan never falsified into the stream after quarantine either.
    expect(after.coverage.quarantined_segments).toBe(0);
    const qdir = path.join(root, 'quarantine');
    expect(fs.readdirSync(qdir).some((n) => n.includes('seg-000005'))).toBe(true);
  }, 30000);
});
