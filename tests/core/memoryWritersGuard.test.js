// TASK-008 — module writers via mutateMemory (SPEC §5 FR-026, FR-027; §10).
// learningCandidates + deltaOverlays must write through mutateMemory with
// idempotency keys and trust tiers: observations 'observation', candidates
// 'candidate', approved overlays/candidates 'verified'. Secret-bearing
// signals are rejected (no record), re-observation/re-registration are
// idempotent, and stale expectedRevision updates conflict without writing.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  observeLearningSignal,
  maybeCreateCandidate,
  OBSERVATION_PROVENANCE,
  CANDIDATE_PROVENANCE,
} from '../../src/core/memory/learningCandidates.js';
import {
  registerOverlay,
  persistOverlayStatus,
  listOverlays,
  OVERLAY_PROVENANCE,
} from '../../src/core/memory/deltaOverlays.js';
import { resolvePatternCandidate } from '../../src/core/memory/store.js';
import { queryRecords } from '../../src/core/memory/storeV2.js';

let tmpDir;

const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');

async function writeConfig(learning) {
  await fs.mkdir(path.dirname(path.join(tmpDir, CONFIG_REL)), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, CONFIG_REL),
    JSON.stringify({ learning }),
  );
}

const correction = (sessionId, extra = {}) => ({
  kind: 'correction',
  text: 'Prefer ControlInput over raw input',
  sessionId,
  projectId: 'demo-project',
  evidenceRef: `ev-${sessionId}`,
  ...extra,
});

const overlay = (extra = {}) => ({
  overlayVersion: 1,
  id: 'ov_guard_1',
  scope: 'project',
  baseContract: 'routing-policy',
  baseVersion: 'v3',
  condition: 'when routing policy v3 is active',
  operations: [{ op: 'replace-field', field: 'rules.maxTokens', value: 512 }],
  evidenceRefs: ['ev-1'],
  enabled: true,
  status: 'proposed',
  ...extra,
});

async function seedCandidate() {
  await writeConfig({
    candidates: { stage: 'shadow', minOccurrences: 3, minSessions: 2 },
  });
  await observeLearningSignal(tmpDir, correction('s1'));
  await observeLearningSignal(tmpDir, correction('s2'));
  await observeLearningSignal(tmpDir, correction('s3'));
  return maybeCreateCandidate(tmpDir);
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-writers-guard-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('observeLearningSignal via mutateMemory', () => {
  it("writes an observation record with trust_tier 'observation' at stage 'shadow'", async () => {
    await writeConfig({ candidates: { stage: 'shadow' } });

    const record = await observeLearningSignal(tmpDir, correction('s1'));

    expect(record).toBeTruthy();
    expect(record.provenance).toBe(OBSERVATION_PROVENANCE);
    expect(record.trust_tier).toBe('observation');
  });

  it('rejects a secret-bearing signal — no record written, returns null', async () => {
    await writeConfig({ candidates: { stage: 'shadow' } });

    const record = await observeLearningSignal(
      tmpDir,
      correction('s1', { text: 'token ghp_0123456789abcdef0123456789abcdefABCD leaked' }),
    );

    expect(record).toBeNull();
    const records = await queryRecords(tmpDir, {});
    expect(records.filter((r) => r.provenance === OBSERVATION_PROVENANCE)).toHaveLength(0);
  });

  it('is idempotent — the same signal observed twice yields one record', async () => {
    await writeConfig({ candidates: { stage: 'shadow' } });

    const first = await observeLearningSignal(tmpDir, correction('s1'));
    const second = await observeLearningSignal(tmpDir, correction('s1'));

    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    const records = await queryRecords(tmpDir, {});
    const observations = records.filter((r) => r.provenance === OBSERVATION_PROVENANCE);
    expect(observations).toHaveLength(1);
    expect(second.id).toBe(first.id);
  });
});

describe('maybeCreateCandidate via mutateMemory', () => {
  it("promotes eligible observations into a candidate with trust_tier 'candidate'", async () => {
    const candidate = await seedCandidate();

    expect(candidate).toBeTruthy();
    expect(candidate.provenance).toBe(CANDIDATE_PROVENANCE);
    expect(candidate.trust_tier).toBe('candidate');
    expect(candidate.meta.status).toBe('proposed');
  });
});

describe('registerOverlay via mutateMemory', () => {
  it('is idempotent on overlay.id — re-registering yields one record', async () => {
    await writeConfig({ overlays: { stage: 'canary' } });

    const first = await registerOverlay(tmpDir, overlay());
    const second = await registerOverlay(tmpDir, overlay());

    expect(first).toBeTruthy();
    expect(second).toBeTruthy();
    const records = await queryRecords(tmpDir, {});
    const overlays = records.filter((r) => r.provenance === OVERLAY_PROVENANCE);
    expect(overlays).toHaveLength(1);
    expect(second.id).toBe(first.id);
  });
});

describe('trust-tier transitions', () => {
  it("approving a proposed candidate transitions the record to trust_tier 'verified'", async () => {
    const candidate = await seedCandidate();
    expect(candidate.trust_tier).toBe('candidate');

    const resolved = await resolvePatternCandidate(
      tmpDir,
      'demo-project',
      candidate.meta.candidateId,
      'approve',
    );
    expect(resolved.status).toBe('approved');

    const records = await queryRecords(tmpDir, {});
    const stored = records.find((r) => r.id === candidate.id);
    expect(stored.trust_tier).toBe('verified');
  });
});

describe('conflict-safe status transitions', () => {
  it('persistOverlayStatus with a stale expectedRevision conflicts — no write performed', async () => {
    await writeConfig({ overlays: { stage: 'canary' } });
    const registered = await registerOverlay(tmpDir, overlay());
    expect(registered).toBeTruthy();

    const result = await persistOverlayStatus(tmpDir, overlay().id, 'approved', {}, {
      expectedRevision: (registered.revision ?? 1) + 5,
    });

    expect(result).toBeNull();
    const stored = (await listOverlays(tmpDir)).find((o) => o.id === overlay().id);
    expect(stored.status).toBe('proposed');
  });
});
