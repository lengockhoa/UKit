import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  TUNED_REL,
  TUNABLE_KEYS,
  clampTunable,
  sanitizeOverrides,
  readTunedDocument,
  writeTunedDocument,
  resolveApplyMode,
  applyOverrides,
  mergeTunedOverlay,
} from '../../src/learning/tunedOverlay.js';
import { applyTuning } from '../../src/learning/selfImprove.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-tuned-overlay-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('clampTunable', () => {
  it('clamps to the key bounds and rounds', () => {
    expect(clampTunable('codeIntel.retriever.weights.vector', 99)).toBe(2.0);
    expect(clampTunable('codeIntel.retriever.weights.vector', -5)).toBe(0.1);
    expect(clampTunable('codeIntel.retriever.weights.vector', 1.234)).toBe(1.23);
  });

  it('rounds integer keys and rejects non-tunable/non-numeric values', () => {
    expect(clampTunable('orchestration.escalation.debugLoopThreshold', 3.6)).toBe(4);
    expect(clampTunable('nope.key', 1)).toBeNull();
    expect(clampTunable('codeIntel.retriever.weights.vector', 'x')).toBeNull();
    expect(clampTunable('codeIntel.retriever.weights.vector', NaN)).toBeNull();
  });
});

describe('sanitizeOverrides', () => {
  it('drops unknown keys and non-numeric values, keeps clamped tunables', () => {
    const out = sanitizeOverrides({
      'codeIntel.retriever.weights.exact': 50, // clamps to 2.0
      'codeIntel.retriever.weights.bm25': 'abc',
      'evil.path': 1,
      'orchestration.escalation.debugLoopThreshold': 3,
    });
    expect(out).toEqual({
      'codeIntel.retriever.weights.exact': 2.0,
      'orchestration.escalation.debugLoopThreshold': 3,
    });
  });

  it('returns {} for non-object input', () => {
    expect(sanitizeOverrides(null)).toEqual({});
    expect(sanitizeOverrides([1, 2])).toEqual({});
  });
});

describe('tuned document IO', () => {
  it('returns null for a missing or corrupt overlay', async () => {
    expect(await readTunedDocument(tmpDir)).toBeNull();
    await fs.mkdir(path.join(tmpDir, path.dirname(TUNED_REL)), { recursive: true });
    await fs.writeFile(path.join(tmpDir, TUNED_REL), '{nope');
    expect(await readTunedDocument(tmpDir)).toBeNull();
  });

  it('round-trips a document and strips out-of-range/corrupt fields', async () => {
    await writeTunedDocument(tmpDir, {
      overrides: { 'codeIntel.retriever.weights.vector': 1.5, bad: 9 },
      lastAppliedAt: { 'codeIntel.retriever.weights.vector': 123 },
      history: [{ at: 'x', key: 'k', from: null, to: 1 }],
    });
    const doc = await readTunedDocument(tmpDir);
    expect(doc.version).toBe(1);
    expect(doc.overrides).toEqual({ 'codeIntel.retriever.weights.vector': 1.5 });
    expect(doc.lastAppliedAt['codeIntel.retriever.weights.vector']).toBe(123);
    expect(doc.history).toHaveLength(1);
  });
});

describe('resolveApplyMode / mergeTunedOverlay', () => {
  it('absent tuning resolves to auto; manual/off are honored', () => {
    expect(resolveApplyMode({})).toBe('auto');
    expect(resolveApplyMode({ learning: { tuning: { applyMode: 'manual' } } })).toBe('manual');
    expect(resolveApplyMode({ learning: { tuning: { applyMode: 'off' } } })).toBe('off');
    expect(resolveApplyMode({ learning: { tuning: { enabled: false } } })).toBe('off');
  });

  it('merges overlay overrides only in auto mode', async () => {
    await writeTunedDocument(tmpDir, {
      overrides: { 'orchestration.escalation.debugLoopThreshold': 4 },
      lastAppliedAt: {},
      history: [],
    });
    const base = { orchestration: { escalation: { debugLoopThreshold: 2 } } };
    const merged = await mergeTunedOverlay(tmpDir, base);
    expect(merged.orchestration.escalation.debugLoopThreshold).toBe(4);

    const manual = await mergeTunedOverlay(tmpDir, {
      ...base,
      learning: { tuning: { applyMode: 'manual' } },
    });
    expect(manual.orchestration.escalation.debugLoopThreshold).toBe(2);
  });
});

describe('applyOverrides', () => {
  it('sets dotted paths without mutating the input', () => {
    const base = { a: { b: 1 } };
    const next = applyOverrides(base, { 'a.c.d': 7 });
    expect(next.a.c.d).toBe(7);
    expect(next.a.b).toBe(1);
    expect(base.a.c).toBeUndefined();
  });
});

describe('applyTuning (self-improve)', () => {
  it('applies tunable suggestions once per cooldown window', async () => {
    const now = 1_000_000;
    const suggestions = [
      {
        target: 'codeIntel.retriever.weights.vector',
        current: 0.6,
        suggested: 0.9,
        evidence: { reason: 'lane weak' },
      },
      { target: 'unknown.key', suggested: 5 }, // dropped
    ];
    const applied = await applyTuning(tmpDir, suggestions, { now });
    expect(applied).toEqual([
      { key: 'codeIntel.retriever.weights.vector', from: 0.6, to: 0.9 },
    ]);

    // Second pass inside the cooldown window applies nothing.
    const again = await applyTuning(tmpDir, suggestions, { now: now + 60_000 });
    expect(again).toEqual([]);

    const doc = await readTunedDocument(tmpDir);
    expect(doc.overrides['codeIntel.retriever.weights.vector']).toBe(0.9);
    expect(doc.history).toHaveLength(1);
    expect(doc.history[0].key).toBe('codeIntel.retriever.weights.vector');
  });

  it('a fresh pass after the cooldown can move the key again', async () => {
    const t0 = Date.now();
    await applyTuning(tmpDir, [{
      target: 'orchestration.escalation.debugLoopThreshold', suggested: 4,
    }], { now: t0 });
    const applied = await applyTuning(tmpDir, [{
      target: 'orchestration.escalation.debugLoopThreshold', suggested: 5,
    }], { now: t0 + 25 * 60 * 60 * 1000 });
    expect(applied).toHaveLength(1);
    const doc = await readTunedDocument(tmpDir);
    expect(doc.overrides['orchestration.escalation.debugLoopThreshold']).toBe(5);
  });

  it('never writes when nothing applied', async () => {
    await applyTuning(tmpDir, [{ target: 'bad.key', suggested: 1 }]);
    expect(await readTunedDocument(tmpDir)).toBeNull();
  });
});
