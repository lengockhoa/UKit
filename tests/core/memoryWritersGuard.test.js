// TASK-008 — module writers via mutateMemory (SPEC §5 FR-026, FR-027; §10).
// 3.5.6 removed the learningCandidates + deltaOverlays writers; what stays live
// is the trust-tier transition on a stored learning-candidate record (user
// stores may still hold them): approving a proposed candidate through
// resolvePatternCandidate promotes it to trust_tier 'verified'.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolvePatternCandidate } from '../../src/core/memory/store.js';
import { addRecord, queryRecords } from '../../src/core/memory/storeV2.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-writers-guard-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('trust-tier transitions', () => {
  it("approving a proposed legacy learning-candidate transitions the record to trust_tier 'verified'", async () => {
    const candidate = await addRecord(tmpDir, {
      type: 'derived_fact',
      scope: 'repo',
      text: 'Prefer ControlInput over raw input',
      provenance: 'learning-candidate',
      createdBy: 'learning-candidate',
      projectId: 'demo-project',
      trustTier: 'candidate',
      meta: { id: 'lc_guard_1', status: 'proposed' },
    });
    expect(candidate.trust_tier).toBe('candidate');

    const resolved = await resolvePatternCandidate(
      tmpDir,
      'demo-project',
      candidate.meta.id,
      'approve',
    );
    expect(resolved.status).toBe('approved');

    const records = await queryRecords(tmpDir, {});
    const stored = records.find((r) => r.id === candidate.id);
    expect(stored.trust_tier).toBe('verified');
  });
});
