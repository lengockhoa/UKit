// TASK-009 — M04.2 delta overlays (SPEC §5 FR-017, FR-018; C11).
// DeltaOverlay: narrow insert/suppress/replace-field operations over a base
// contract/workflow version — never a full copy. Base-version mismatch →
// 'conflict' status + rebase review, never silent apply. Only approved+enabled
// overlays apply; rollbackOverlay expires the overlay so the base is restored.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  OVERLAY_OPS,
  OVERLAY_PROVENANCE,
  validateOverlay,
  applyOverlay,
  registerOverlay,
  rollbackOverlay,
  listOverlays,
  overlayFromCandidate,
} from '../../src/core/memory/deltaOverlays.js';

let tmpDir;

const CONFIG_REL = path.join('.ukit', 'storage', 'config.json');

async function writeConfig(learning) {
  await fs.mkdir(path.dirname(path.join(tmpDir, CONFIG_REL)), { recursive: true });
  await fs.writeFile(
    path.join(tmpDir, CONFIG_REL),
    JSON.stringify({ learning }),
  );
}

const basePolicy = () => ({
  contract: 'routing-policy',
  version: 'v3',
  rules: {
    maxTokens: 320,
    mode: 'safe',
    fallback: 'legacy',
  },
});

const overlay = (extra = {}) => ({
  overlayVersion: 1,
  id: 'ov_test_1',
  scope: 'project',
  baseContract: 'routing-policy',
  baseVersion: 'v3',
  condition: 'when routing policy v3 is active',
  operations: [
    { op: 'replace-field', field: 'rules.maxTokens', value: 512 },
    { op: 'insert', field: 'rules.experimental', value: true },
    { op: 'suppress', field: 'rules.fallback' },
  ],
  evidenceRefs: ['ev-1', 'ev-2'],
  enabled: true,
  status: 'approved',
  ...extra,
});

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-delta-overlays-'));
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('applyOverlay — happy path', () => {
  it('applies an approved overlay as a delta; patched view reflects only the ops, base unchanged', async () => {
    const base = basePolicy();
    const result = await applyOverlay(base, overlay());

    expect(result.status).toBe('applied');
    expect(result.patched.rules.maxTokens).toBe(512);
    expect(result.patched.rules.experimental).toBe(true);
    expect(result.patched.rules.fallback).toBeUndefined();
    // Untouched fields survive — delta, not a copy.
    expect(result.patched.rules.mode).toBe('safe');
    expect(result.patched.contract).toBe('routing-policy');
    expect(result.patched.version).toBe('v3');
    // Base object is never mutated.
    expect(base.rules.maxTokens).toBe(320);
    expect(base.rules.experimental).toBeUndefined();
    expect(base.rules.fallback).toBe('legacy');
  });
});

describe('rollbackOverlay', () => {
  it('expires the overlay so the base policy is restored exactly', async () => {
    await writeConfig({ overlays: { stage: 'shadow' } });
    const base = basePolicy();
    const ov = overlay();

    await registerOverlay(tmpDir, ov);
    const applied = await applyOverlay(base, ov);
    expect(applied.status).toBe('applied');
    expect(applied.patched.rules.maxTokens).toBe(512);

    const rolledBack = await rollbackOverlay(tmpDir, ov.id);
    expect(rolledBack).not.toBeNull();
    expect(rolledBack.meta.status).toBe('expired');
    expect(rolledBack.meta.enabled).toBe(false);

    // After rollback the overlay no longer applies — the stable view is the base.
    const stored = (await listOverlays(tmpDir)).find((o) => o.id === ov.id);
    expect(stored.status).toBe('expired');
    const reverted = await applyOverlay(base, stored);
    expect(reverted.status).toBe('skipped');
    expect(reverted.patched).toBeUndefined();
    expect(base).toEqual(basePolicy());
  });

  it('returns null for an unknown overlay id', async () => {
    await writeConfig({ overlays: { stage: 'shadow' } });
    expect(await rollbackOverlay(tmpDir, 'ov_missing')).toBeNull();
  });
});

describe('applyOverlay — base-version conflict', () => {
  it('returns conflict (never silent apply) when overlay.baseVersion ≠ current base', async () => {
    const base = { ...basePolicy(), version: 'v4' };
    const result = await applyOverlay(base, overlay({ baseVersion: 'v3' }));

    expect(result.status).toBe('conflict');
    expect(result.patched).toBeUndefined();
    expect(result.review).toBeDefined();
    expect(result.review.reason).toBe('base-version-mismatch');
    expect(result.review.expectedBaseVersion).toBe('v3');
    expect(result.review.actualBaseVersion).toBe('v4');
    expect(base.version).toBe('v4');
  });

  it('persists conflict status on the stored overlay for rebase review', async () => {
    await writeConfig({ overlays: { stage: 'shadow' } });
    const stale = overlay({ id: 'ov_stale', baseVersion: 'v3' });
    await registerOverlay(tmpDir, stale);

    const result = await applyOverlay(
      { ...basePolicy(), version: 'v4' },
      stale,
      { projectRoot: tmpDir },
    );
    expect(result.status).toBe('conflict');

    const stored = (await listOverlays(tmpDir)).find((o) => o.id === 'ov_stale');
    expect(stored.status).toBe('conflict');
  });
});

describe('validateOverlay — shape guards', () => {
  it('accepts a well-formed overlay', () => {
    const { valid, errors } = validateOverlay(overlay());
    expect(valid).toBe(true);
    expect(errors).toEqual([]);
  });

  it('rejects unknown operations', () => {
    const { valid, errors } = validateOverlay(overlay({
      operations: [{ op: 'rewrite-workflow', field: 'rules.mode', value: 'x' }],
    }));
    expect(valid).toBe(false);
    expect(errors.some((e) => e.includes('rewrite-workflow'))).toBe(true);
  });

  it('rejects a full-workflow copy attempt', () => {
    for (const field of ['workflow', 'workflow.blocks', '*', '', 'routing-policy']) {
      const { valid } = validateOverlay(overlay({
        operations: [{ op: 'replace-field', field, value: { a: 1 } }],
      }));
      expect(valid).toBe(false);
    }
  });

  it('rejects operations missing a field path or required value', () => {
    expect(validateOverlay(overlay({
      operations: [{ op: 'insert', value: 1 }],
    })).valid).toBe(false);
    expect(validateOverlay(overlay({
      operations: [{ op: 'replace-field', field: 'rules.mode' }],
    })).valid).toBe(false);
    expect(validateOverlay(overlay({ operations: [] })).valid).toBe(false);
  });

  it('rejects missing/invalid identity fields', () => {
    expect(validateOverlay(overlay({ id: '' })).valid).toBe(false);
    expect(validateOverlay(overlay({ baseContract: '' })).valid).toBe(false);
    expect(validateOverlay(overlay({ baseVersion: '' })).valid).toBe(false);
    expect(validateOverlay(overlay({ scope: 'global' })).valid).toBe(false);
    expect(validateOverlay(overlay({ overlayVersion: 0 })).valid).toBe(false);
    expect(validateOverlay(null).valid).toBe(false);
  });

  it('rejects an oversized delta (a copy wearing an overlay costume)', () => {
    const { valid } = validateOverlay(overlay({
      operations: [{ op: 'insert', field: 'rules.blob', value: 'x'.repeat(9000) }],
    }));
    expect(valid).toBe(false);
  });
});

describe('authority — unapproved/disabled overlays never apply', () => {
  it('skips a proposed overlay', async () => {
    const result = await applyOverlay(basePolicy(), overlay({ status: 'proposed' }));
    expect(result.status).toBe('skipped');
    expect(result.patched).toBeUndefined();
  });

  it('skips a disabled overlay', async () => {
    const result = await applyOverlay(basePolicy(), overlay({ enabled: false }));
    expect(result.status).toBe('skipped');
    expect(result.patched).toBeUndefined();
  });

  it('skips rejected/expired/conflict overlays', async () => {
    for (const status of ['rejected', 'expired', 'conflict']) {
      const result = await applyOverlay(basePolicy(), overlay({ status }));
      expect(result.status).toBe('skipped');
    }
  });

  it('stage off → registerOverlay and listOverlays are inert', async () => {
    await writeConfig({ overlays: { stage: 'off' } });
    expect(await registerOverlay(tmpDir, overlay())).toBeNull();
    expect(await listOverlays(tmpDir)).toEqual([]);
  });
});

describe('listOverlays', () => {
  it('round-trips registered overlays and filters by scope/enabled/status', async () => {
    await writeConfig({ overlays: { stage: 'shadow' } });
    await registerOverlay(tmpDir, overlay({ id: 'ov_a' }));
    await registerOverlay(tmpDir, overlay({ id: 'ov_b', scope: 'user', enabled: false }));
    await registerOverlay(tmpDir, overlay({ id: 'ov_c', status: 'proposed' }));

    const all = await listOverlays(tmpDir);
    expect(all.map((o) => o.id).sort()).toEqual(['ov_a', 'ov_b', 'ov_c']);

    const enabled = await listOverlays(tmpDir, { enabled: true });
    expect(enabled.map((o) => o.id).sort()).toEqual(['ov_a', 'ov_c']);

    const project = await listOverlays(tmpDir, { scope: 'project' });
    expect(project.map((o) => o.id).sort()).toEqual(['ov_a', 'ov_c']);

    const approved = await listOverlays(tmpDir, { status: 'approved' });
    expect(approved.map((o) => o.id).sort()).toEqual(['ov_a', 'ov_b']);
  });
});

describe('overlayFromCandidate — TASK-008 bridge', () => {
  const candidate = (meta = {}) => ({
    id: 'mem_abc123',
    provenance: 'learning-candidate',
    meta: {
      status: 'approved',
      scope: 'project',
      condition: 'when verification-gap recurs',
      proposedDelta: { field: 'rules.maxTokens', value: 512 },
      evidenceRefs: ['ev-9'],
      ...meta,
    },
  });

  it('builds a valid overlay draft from an approved candidate', () => {
    const draft = overlayFromCandidate(candidate(), {
      baseContract: 'routing-policy',
      baseVersion: 'v3',
    });
    expect(draft).not.toBeNull();
    expect(draft.status).toBe('approved');
    expect(draft.baseContract).toBe('routing-policy');
    expect(draft.operations).toEqual([
      { op: 'replace-field', field: 'rules.maxTokens', value: 512 },
    ]);
    expect(validateOverlay(draft).valid).toBe(true);
  });

  it('refuses unapproved candidates — promotion stays manual', () => {
    for (const status of ['proposed', 'rejected', 'expired']) {
      expect(overlayFromCandidate(candidate({ status }), {
        baseContract: 'routing-policy',
        baseVersion: 'v3',
      })).toBeNull();
    }
  });

  it('maps suppression candidates to suppress operations', () => {
    const draft = overlayFromCandidate(candidate({
      proposalType: 'constraint',
      proposedDelta: { field: 'rules.fallback' },
    }), { baseContract: 'routing-policy', baseVersion: 'v3' });
    expect(draft.operations).toEqual([{ op: 'suppress', field: 'rules.fallback' }]);
  });
});

describe('exports', () => {
  it('exposes the operation vocabulary and provenance', () => {
    expect(OVERLAY_OPS).toEqual(['insert', 'suppress', 'replace-field']);
    expect(OVERLAY_PROVENANCE).toBe('delta-overlay');
  });
});
