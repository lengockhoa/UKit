import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { appendEvent } from '../../../src/core/agentRuntime/eventStore.js';
import { sanitizeForSupport } from '../../../src/core/observability/privacy/sanitizeForSupport.js';
import { REDACTION_VERSION } from '../../../src/core/observability/privacy/allowlist.js';
import { scanText } from '../../../src/core/sensitiveValueScanner.js';
import { buildRuntimeSupportRecords } from '../../../src/core/agentRuntime/runtimeSupport.js';

let dir;
beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-rtsupport-'));
});
afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

function validEvent(operationId, seq, overrides = {}) {
  return {
    eventId: `evt-${operationId}-${seq}`,
    operationId,
    seq,
    eventType: 'operation.transition',
    observedAt: `2026-09-25T00:00:0${seq}.000Z`,
    producerVersion: '3.0.8',
    contractVersion: CONTRACT_VERSION,
    privacyClass: 'internal',
    artifactRefs: [],
    safePayload: { from: 'queued', to: 'starting' },
    ...overrides,
  };
}

const transition = (operationId, seq, from, to, extra = {}, overrides = {}) =>
  validEvent(operationId, seq, {
    safePayload: { from, to, ...extra },
    ...overrides,
  });

async function seedTwoOps() {
  // op-a: completed, one artifact digest
  await appendEvent(dir, transition('op-a', 1, 'queued', 'starting'));
  await appendEvent(dir, transition('op-a', 2, 'starting', 'running'));
  await appendEvent(dir, transition('op-a', 3, 'running', 'completed', { exit_code: 0 }, {
    artifactRefs: [{ stream: 'stdout', sha256: 'a'.repeat(64), bytes: 12 }],
    observedAt: '2026-09-25T00:00:05.000Z',
  }));
  // op-b: failed via recovery code
  await appendEvent(dir, transition('op-b', 1, 'queued', 'running'));
  await appendEvent(dir, transition('op-b', 2, 'running', 'failed', {
    resolution: 'terminal_appended',
    code: 'process_exited_nonzero',
  }));
}

describe('G7 runtimeSupport — buildRuntimeSupportRecords', () => {
  it('1. two-op runtime dir → sanitized record set (counts/codes/digests only)', async () => {
    await seedTwoOps();
    const bundle = await buildRuntimeSupportRecords(dir);
    expect(bundle.records).toHaveLength(2);
    for (const rec of bundle.records) {
      const gate = sanitizeForSupport(rec);
      expect(gate.ok).toBe(true);
      expect(rec.redaction_version).toBe(REDACTION_VERSION);
      expect(typeof rec.payload.status).toBe('string');
      expect(typeof rec.payload.count).toBe('number');
      expect(typeof rec.payload.duration_ms).toBe('number');
    }
    const a = bundle.records.find((r) => r.payload.status === 'completed');
    const b = bundle.records.find((r) => r.payload.status === 'failed');
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    // artifact digests carried as fingerprints, not paths/raw refs
    expect(a.payload.fingerprint.length).toBeGreaterThan(0);
    // recovery/error code captured as allowlisted code field
    const codeField = b.payload.error_code ?? b.payload.reason_code;
    expect(codeField).toBeDefined();
    // no raw strings: serialized output must not contain operationIds/paths
    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain('op-a');
    expect(serialized).not.toContain('op-b');
    expect(scanText(serialized).hasSecret).toBe(false);
    expect(bundle.coverage.read).toBe(2);
    expect(bundle.coverage.rejected_records).toBe(0);
  });

  it('2. pseudonymization — raw operationId never emitted; salt-scoped', async () => {
    await seedTwoOps();
    const b1 = await buildRuntimeSupportRecords(dir, { salt: 's1' });
    const b2 = await buildRuntimeSupportRecords(dir, { salt: 's1' });
    const b3 = await buildRuntimeSupportRecords(dir, { salt: 's2' });
    expect(JSON.stringify(b1)).not.toContain('op-a');
    const ids1 = b1.records.map((r) => r.record_id).sort();
    const ids2 = b2.records.map((r) => r.record_id).sort();
    const ids3 = b3.records.map((r) => r.record_id).sort();
    expect(ids1).toEqual(ids2); // same salt → stable
    expect(ids1).not.toEqual(ids3); // different salt → different
    for (const id of ids1) expect(id).toMatch(/^ref-[0-9a-f]{16}$/);
  });

  it('3. record that would fail the support gate → dropped + counted, never repaired', async () => {
    // terminal state set to a POSIX-path string → containsForbiddenContent
    await appendEvent(dir, transition('op-bad', 1, 'queued', 'running'));
    await appendEvent(dir, validEvent('op-bad', 2, {
      safePayload: { from: 'running', to: '/etc/shadow/leaked' },
    }));
    const bundle = await buildRuntimeSupportRecords(dir);
    expect(bundle.records).toHaveLength(0);
    expect(bundle.coverage.rejected_records).toBe(1);
    const reasons = Object.keys(bundle.coverage.rejection_reasons);
    expect(reasons.length).toBeGreaterThan(0);
    expect(JSON.stringify(bundle)).not.toContain('/etc/shadow');
  });

  it('4. safePayload with secret-shaped text → zero payload text emitted', async () => {
    const secret = 'AKIA1234567890ABCDEF';
    await appendEvent(dir, transition('op-sec', 1, 'queued', 'running'));
    await appendEvent(dir, validEvent('op-sec', 2, {
      eventType: 'tool.output.summary',
      safePayload: { note: `key ${secret} leaked`, to: 'failed' },
    }));
    const bundle = await buildRuntimeSupportRecords(dir);
    const serialized = JSON.stringify(bundle);
    expect(serialized).not.toContain(secret);
    expect(serialized).not.toContain('leaked');
    expect(scanText(serialized).hasSecret).toBe(false);
  });

  it('5. empty + corrupt runtime dir → typed coverage, never throws, never fabricates', async () => {
    const empty = await buildRuntimeSupportRecords(dir);
    expect(empty.records).toEqual([]);
    expect(empty.coverage.read).toBe(0);

    // truncated tail is recoverable; mid-file corruption drops the op
    await fs.mkdir(path.join(dir, 'events'), { recursive: true });
    const good = validEvent('op-tail', 1);
    await fs.writeFile(
      path.join(dir, 'events', 'op-tail.jsonl'),
      `${JSON.stringify(good)}\n{"truncated`,
    );
    const mid = validEvent('op-corrupt', 1);
    await fs.writeFile(
      path.join(dir, 'events', 'op-corrupt.jsonl'),
      `${JSON.stringify(mid)}\nnot-json\n${JSON.stringify(validEvent('op-corrupt', 2))}\n`,
    );
    const bundle = await buildRuntimeSupportRecords(dir);
    // op-tail read (truncated tail discarded); op-corrupt dropped, counted
    expect(bundle.records).toHaveLength(1);
    expect(bundle.coverage.read).toBe(2);
    expect(bundle.coverage.rejected_records).toBe(1);
    expect(bundle.coverage.rejection_reasons.journal_corrupt).toBe(1);
  });

  it('6. redaction_version stamped; oversized set bounded by caps (drop-and-count)', async () => {
    await seedTwoOps();
    const bundle = await buildRuntimeSupportRecords(dir);
    expect(bundle.redaction_version).toBe(REDACTION_VERSION);

    const capped = await buildRuntimeSupportRecords(dir, { maxRecords: 1 });
    expect(capped.records).toHaveLength(1);
    expect(capped.coverage.read).toBe(2);
    expect(capped.coverage.dropped_records).toBe(1);
  });
});
