import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { appendEvent, readJournalExcerpt } from '../../../src/core/agentRuntime/eventStore.js';
import { exportSupportBundle } from '../../../src/core/agentRuntime/diagnostics.js';
import { buildTraceExcerpt } from '../../../src/core/agentRuntime/telemetry.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { REDACTION_VERSION } from '../../../src/core/observability/privacy/allowlist.js';
import { verifyManifest } from '../../../src/core/observability/support/manifest.js';

let dir;
let outDir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-v06-store-'));
  outDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-v06-out-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
  await fs.rm(outDir, { recursive: true, force: true });
});

const FIXED_NOW = Date.parse('2026-09-26T12:00:00.000Z');

const onConfig = () => buildDefaultRuntimeConfig({
  decisionRuntime: { diagnostics: { stage: 'shadow' } },
});

function validEvent(overrides = {}) {
  return {
    eventId: `evt-${Math.random().toString(36).slice(2)}`,
    operationId: 'op-1',
    seq: 1,
    eventType: 'operation.transition',
    observedAt: '2026-09-25T00:00:00.000Z',
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { from: 'queued', to: 'starting' },
    ...overrides,
  };
}

function baseRecord(payload = {}, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.completed',
    schema_version: 1,
    record_id: 'rec-test-0001',
    trace_id: 'trace-test-0001',
    span_id: 'span-test-0001',
    execution_id: 'exec-test-0001',
    boot_id: 'boot-test-0001',
    writer_id: 'writer-test-0001',
    sequence: 7,
    wall_time_utc: '2026-09-24T00:00:00.000Z',
    monotonic_ns: 123456789,
    importance: 'normal',
    privacy_class: 'internal',
    redaction_version: REDACTION_VERSION,
    payload,
    ...overrides,
  };
}

async function seedJournal(count = 2) {
  const seqs = [['queued', 'starting'], ['starting', 'running'], ['running', 'completed']];
  for (let i = 0; i < count; i += 1) {
    const [from, to] = seqs[i % seqs.length];
    await appendEvent(dir, validEvent({ seq: i + 1, safePayload: { from, to } }));
  }
}

async function bundleFiles(root) {
  const out = new Map();
  for (const name of await fs.readdir(root)) {
    out.set(name, await fs.readFile(path.join(root, name)));
  }
  return out;
}

describe('readJournalExcerpt', () => {
  it('returns sanitized entries for a healthy journal', async () => {
    await seedJournal(2);
    const res = await readJournalExcerpt(dir, 'op-1');
    expect(res.status).toBe('ok');
    expect(res.entries).toHaveLength(2);
    expect(res.entries[0].summary).toContain('from=queued');
    expect(res.entries[0].summary).toContain('to=starting');
    expect(res.gaps).toHaveLength(0);
  });

  it('marks a missing journal instead of throwing', async () => {
    const res = await readJournalExcerpt(dir, 'nope');
    expect(res.status).toBe('missing');
    expect(res.entries).toHaveLength(0);
    expect(res.gaps).toEqual([{ seq: 0, code: 'journal_missing' }]);
  });

  it('keeps good lines and marks mid-file corruption', async () => {
    await seedJournal(1);
    await fs.appendFile(path.join(dir, 'events', 'op-1.jsonl'), 'not-json\n');
    const res = await readJournalExcerpt(dir, 'op-1');
    expect(res.status).toBe('corrupt');
    expect(res.entries).toHaveLength(1);
    expect(res.gaps[0].code).toBe('journal_corrupt');
  });

  it('bounds entries and marks truncation', async () => {
    await seedJournal(3);
    const res = await readJournalExcerpt(dir, 'op-1', { maxEntries: 2 });
    expect(res.entries).toHaveLength(2);
    expect(res.gaps.at(-1).code).toBe('excerpt_truncated');
  });
});

describe('exportSupportBundle', () => {
  it('stage off → skipped, zero writes', async () => {
    await seedJournal(2);
    const res = await exportSupportBundle(dir, 'op-1', {
      // 3.3.0: diagnostics ships 'default' — pin 'off' explicitly to test the gate.
      config: buildDefaultRuntimeConfig({ decisionRuntime: { diagnostics: { stage: 'off' } } }),
      outDir: path.join(outDir, 'b1'),
      now: FIXED_NOW,
    });
    expect(res.status).toBe('skipped');
    expect(res.reason).toBe('stage_off');
    await expect(fs.readdir(path.join(outDir, 'b1'))).rejects.toThrow();
  });

  it('bundle contains sanitized trace + journal fields', async () => {
    await seedJournal(2);
    const res = await exportSupportBundle(dir, 'op-1', {
      config: onConfig(),
      outDir: path.join(outDir, 'b2'),
      trace: [baseRecord({ operation: 'op-1', status: 'completed', duration_ms: 42 })],
      now: FIXED_NOW,
    });
    expect(res.status).toBe('written');
    const files = await bundleFiles(res.dir);
    expect([...files.keys()].sort()).toEqual(
      ['README.md', 'SUMMARY.md', 'journal.jsonl', 'manifest.json', 'trace.jsonl'],
    );

    const journalLines = files.get('journal.jsonl').toString('utf8').trim().split('\n')
      .map((l) => JSON.parse(l));
    expect(journalLines[0].eventType).toBe('operation.transition');
    expect(journalLines[0].summary).toContain('to=starting');
    expect(journalLines[0].seq).toBe(1);

    const traceLines = files.get('trace.jsonl').toString('utf8').trim().split('\n')
      .map((l) => JSON.parse(l));
    expect(traceLines[0].semantic_name).toBe('execution.completed');
    expect(traceLines[0].payload.duration_ms).toBe(42);
    // raw ids are pseudonymized — the trace_id string never survives
    expect(traceLines[0].trace_id).not.toBe('trace-test-0001');
    expect(traceLines[0].trace_id).toMatch(/^trace_id-[0-9a-f]{12}$/);

    const manifest = JSON.parse(files.get('manifest.json').toString('utf8'));
    expect(manifest.format).toBe('ukit-support/1');
    expect(manifest.coverage.journal.status).toBe('ok');
    expect(manifest.coverage.trace.kept).toBe(1);
    // manifest verifies against on-disk bytes
    const verified = verifyManifest(manifest, files, { strict: true });
    expect(verified.ok).toBe(true);
  });

  it('fixture secrets + absolute paths are absent post-redaction', async () => {
    await appendEvent(dir, validEvent({
      seq: 1,
      artifactRefs: ['/Users/alice/secrets/output.txt'],
      safePayload: { from: 'queued', to: 'starting', code: 'sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX' },
    }));
    const res = await exportSupportBundle(dir, 'op-1', {
      config: onConfig(),
      outDir: path.join(outDir, 'b3'),
      // a trace record whose payload carries a secret is rejected by the
      // support gate entirely — it can never reach disk
      trace: [baseRecord({ name: 'ghp_0123456789abcdef0123456789abcdef0123' })],
      now: FIXED_NOW,
    });
    expect(res.status).toBe('written');
    const files = await bundleFiles(res.dir);
    const allBytes = Buffer.concat([...files.values()]).toString('utf8');
    expect(allBytes).not.toContain('sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX');
    expect(allBytes).not.toContain('ghp_0123456789abcdef0123456789abcdef0123');
    expect(allBytes).not.toContain('/Users/alice');
    expect(allBytes).toContain('[REDACTED:');
    // secret-bearing trace record became a typed gap
    const traceLines = files.get('trace.jsonl').toString('utf8').trim().split('\n')
      .map((l) => JSON.parse(l));
    expect(traceLines.some((l) => l.gap === 'support_gate_rejected')).toBe(true);
  });

  it('missing journal still emits a bundle with marked gaps', async () => {
    const res = await exportSupportBundle(dir, 'ghost-op', {
      config: onConfig(),
      outDir: path.join(outDir, 'b4'),
      now: FIXED_NOW,
    });
    expect(res.status).toBe('written');
    const files = await bundleFiles(res.dir);
    const journal = files.get('journal.jsonl').toString('utf8');
    expect(journal).toContain('"gap":"journal_missing"');
    const manifest = JSON.parse(files.get('manifest.json').toString('utf8'));
    expect(manifest.coverage.journal.status).toBe('missing');
  });

  it('corrupt tail still emits a bundle marking the gap', async () => {
    await seedJournal(1);
    await fs.appendFile(path.join(dir, 'events', 'op-1.jsonl'), 'not-json\n');
    const res = await exportSupportBundle(dir, 'op-1', {
      config: onConfig(),
      outDir: path.join(outDir, 'b5'),
      now: FIXED_NOW,
    });
    expect(res.status).toBe('written');
    const manifest = JSON.parse(
      (await fs.readFile(path.join(res.dir, 'manifest.json'))).toString('utf8'),
    );
    expect(manifest.coverage.journal.status).toBe('corrupt');
  });

  it('size bound is honored deterministically', async () => {
    await seedJournal(3);
    const opts = {
      config: onConfig(),
      trace: [baseRecord({ operation: 'op-1', status: 'completed' })],
      maxBytes: 2500,
      now: FIXED_NOW,
    };
    const a = await exportSupportBundle(dir, 'op-1', { ...opts, outDir: path.join(outDir, 'cap-a') });
    const b = await exportSupportBundle(dir, 'op-1', { ...opts, outDir: path.join(outDir, 'cap-b') });
    expect(a.status).toBe('written');
    expect(b.status).toBe('written');
    expect(a.bytes).toBeLessThanOrEqual(2500);
    expect(a.coverage.dropped_lines).toBeGreaterThan(0);
    // deterministic: identical inputs → identical files
    const fa = await bundleFiles(a.dir);
    const fb = await bundleFiles(b.dir);
    expect([...fa.keys()].sort()).toEqual([...fb.keys()].sort());
    for (const name of fa.keys()) {
      expect(fa.get(name).equals(fb.get(name))).toBe(true);
    }
  });

  it('refuses to write into a dir holding foreign files', async () => {
    await seedJournal(1);
    const target = path.join(outDir, 'occupied');
    await fs.mkdir(target);
    await fs.writeFile(path.join(target, 'user-notes.txt'), 'keep me');
    const res = await exportSupportBundle(dir, 'op-1', {
      config: onConfig(), outDir: target, now: FIXED_NOW,
    });
    expect(res.status).toBe('skipped');
    expect(res.reason).toBe('bundle_dir_foreign');
    expect((await fs.readFile(path.join(target, 'user-notes.txt'))).toString()).toBe('keep me');
  });
});

describe('buildTraceExcerpt', () => {
  it('non-array input degrades to a typed gap', () => {
    const res = buildTraceExcerpt('nope');
    expect(res.entries).toHaveLength(0);
    expect(res.gaps[0].code).toBe('trace_unavailable');
  });


  it('rejects records with non-allowlisted payload keys as typed gaps', () => {

    const res = buildTraceExcerpt([
      baseRecord({ operation: 'op-1', status: 'completed', prompt: 'never allowed' }),
      baseRecord({ operation: 'op-1', status: 'completed', duration_ms: 9 }),
    ]);
    // The second gate is default-deny: the tainted record is rejected
    // whole and marked; the clean sibling survives.
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0].payload.duration_ms).toBe(9);
    expect(res.gaps).toHaveLength(1);
    expect(res.gaps[0].code).toBe('support_gate_rejected');
    expect(res.stats.rejected).toBe(1);
  });
});
