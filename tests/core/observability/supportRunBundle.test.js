import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { CONTRACT_VERSION } from '../../../src/core/agentRuntime/contract.js';
import { appendEvent } from '../../../src/core/agentRuntime/eventStore.js';
import { exportSupportBundle } from '../../../src/core/agentRuntime/diagnostics.js';
import { buildDefaultRuntimeConfig } from '../../../src/core/runtimeConfig.js';
import { validateSupportBundle } from '../../../src/core/observability/support/import.js';
import { isSafeEntryName } from '../../../src/core/observability/support/manifest.js';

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

const onConfig = () => buildDefaultRuntimeConfig({
  decisionRuntime: { diagnostics: { stage: 'shadow' } },
});

async function seedJournal() {
  const seqs = [['queued', 'starting'], ['starting', 'running']];
  for (let i = 0; i < seqs.length; i += 1) {
    await appendEvent(dir, {
      eventId: `evt-${i}`,
      operationId: 'op-1',
      seq: i + 1,
      eventType: 'operation.transition',
      observedAt: '2026-09-25T00:00:00.000Z',
      producerVersion: '3.0.8',
      contractVersion: CONTRACT_VERSION,
      privacyClass: 'internal',
      artifactRefs: [],
      safePayload: { from: seqs[i][0], to: seqs[i][1] },
    });
  }
}

describe('V-06 run bundle — support tooling conformance', () => {
  it('emitted bundle validates through validateSupportBundle', async () => {
    await seedJournal();
    const res = await exportSupportBundle(dir, 'op-1', {
      config: onConfig(),
      outDir: path.join(outDir, 'run-1'),
      now: Date.parse('2026-09-26T12:00:00.000Z'),
    });
    expect(res.status).toBe('written');

    // every emitted name is import-safe (flat, no traversal/dotfiles)
    for (const name of res.files) {
      expect(isSafeEntryName(name)).toBe(true);
    }

    const imported = await validateSupportBundle({ path: res.dir });
    expect(imported.ok).toBe(true);
    expect(imported.bundle.checksums_verified).toBe(true);
    expect(imported.bundle.format).toBe('ukit-support/1');
    // gap declaration survives the round-trip through the manifest
    expect(imported.bundle.report.coverage_gaps ?? []).toEqual([]);
  });

  it('bundle dir coexists with the projected support layout', async () => {
    // Bundles land as run-* subdirs under the proj-* layout; a bundle dir
    // holds no records.jsonl/digest files so retention.isOwnedName never
    // claims its members — pruning leaves user-attached bundles intact.
    const { isOwnedName } = await import(
      '../../../src/core/observability/support/retention.js'
    );
    for (const name of ['README.md', 'journal.jsonl', 'trace.jsonl']) {
      expect(isOwnedName(name)).toBe(name === 'README.md');
    }
  });
});
