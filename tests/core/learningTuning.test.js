import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { computeTuningSuggestions } from '../../src/learning/tuning.js';
import { writeTunedDocument } from '../../src/learning/tunedOverlay.js';

const CACHE_DIR = path.join('.ukit', 'storage', 'cache');
const LEARNING_DIR = path.join('.ukit', 'storage', 'learning');
const LANES_FILE = path.join(CACHE_DIR, 'retriever-lanes.jsonl');
const FEEDBACK_ARTIFACT = path.join(LEARNING_DIR, 'feedback-events.json');
const SUGGESTIONS_FILE = path.join(LEARNING_DIR, 'suggestions.json');
const CONFIG_FILE = path.join('.ukit', 'storage', 'config.json');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-learning-tuning-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function writeLaneEvents({ events = 60, dominant = 'exact', weak = 'vector' } = {}) {
  await fs.mkdir(path.join(tmpDir, CACHE_DIR), { recursive: true });
  const lines = [];
  for (let i = 0; i < events; i += 1) {
    const lanes = { [dominant]: { hits: 3, weightUsed: 1.0 } };
    if (i === 0) {
      lanes[weak] = { hits: 1, weightUsed: 0.6 };
    }
    lines.push(JSON.stringify({
      ts: i + 1,
      query: 'ab'.repeat(32),
      mode: 'route',
      lanes,
      mergedPaths: ['a.js'],
      merge: 'rrf',
    }));
  }
  await fs.writeFile(path.join(tmpDir, LANES_FILE), lines.join('\n') + '\n');
}

async function writeConfig(weights = { vector: 0.6 }, debugLoopThreshold = 2) {
  await fs.mkdir(path.dirname(path.join(tmpDir, CONFIG_FILE)), { recursive: true });
  await fs.writeFile(path.join(tmpDir, CONFIG_FILE), JSON.stringify({
    version: '0.0.0',
    codeIntel: { retriever: { weights } },
    orchestration: { escalation: { debugLoopThreshold } },
  }));
}

async function writeFeedbackEvents(repeatStalls) {
  await fs.mkdir(path.join(tmpDir, LEARNING_DIR), { recursive: true });
  const events = [];
  for (let i = 0; i < repeatStalls; i += 1) {
    events.push({ ts: i + 1, kind: 'repeat-stall', detail: 'repeatCount=2', source: 'derived' });
  }
  await fs.writeFile(path.join(tmpDir, FEEDBACK_ARTIFACT), JSON.stringify({
    generatedAt: new Date().toISOString(),
    auditRowsScanned: repeatStalls,
    ledgersScanned: 0,
    byKind: { rescue: 0, 're-route': 0, 'repeat-stall': repeatStalls, 'user-correction': 0 },
    events,
  }));
}

describe('computeTuningSuggestions (TASK-232)', () => {
  // case 4
  it('suggests a clamped ±0.1 weight step when a lane dominates and another starves', async () => {
    await writeLaneEvents({ events: 60 });
    await writeConfig({ exact: 2.0, vector: 0.1 });

    const result = await computeTuningSuggestions(tmpDir);

    const weak = result.suggestions.find((s) => s.target === 'codeIntel.retriever.weights.vector');
    expect(weak).toBeDefined();
    expect(weak.current).toBe(0.1);
    expect(weak.suggested).toBe(0.1); // -0.1 step clamped to 0.1 floor
    expect(weak.evidence.events).toBe(60);
    expect(weak.evidence.contribution).toBeLessThan(0.02);

    const dominant = result.suggestions.find((s) => s.target === 'codeIntel.retriever.weights.exact');
    expect(dominant).toBeDefined();
    expect(dominant.suggested).toBe(2.0); // +0.1 step clamped to 2.0 cap
    expect(dominant.evidence.contribution).toBeGreaterThan(0.5);
  });

  // case 5
  it('suggests lowering debugLoopThreshold one step when repeat-stall events >= 10', async () => {
    await writeFeedbackEvents(12);
    await writeConfig({}, 2);

    const result = await computeTuningSuggestions(tmpDir);

    const suggestion = result.suggestions.find(
      (s) => s.target === 'orchestration.escalation.debugLoopThreshold',
    );
    expect(suggestion).toBeDefined();
    expect(suggestion.current).toBe(2);
    expect(suggestion.suggested).toBe(1);
    expect(suggestion.evidence.repeatStalls).toBe(12);
  });

  it('never suggests debugLoopThreshold below 1', async () => {
    await writeFeedbackEvents(15);
    await writeConfig({}, 1);

    const result = await computeTuningSuggestions(tmpDir);

    const suggestion = result.suggestions.find(
      (s) => s.target === 'orchestration.escalation.debugLoopThreshold',
    );
    expect(suggestion.suggested).toBe(1);
  });

  it('does not suggest lowering threshold below 10 repeat-stall events', async () => {
    await writeFeedbackEvents(9);
    await writeConfig({}, 2);

    const result = await computeTuningSuggestions(tmpDir);

    expect(result.suggestions.find(
      (s) => s.target === 'orchestration.escalation.debugLoopThreshold',
    )).toBeUndefined();
  });

  // case 6
  it('returns skipped entries with reasons and empty suggestions on sparse data', async () => {
    const result = await computeTuningSuggestions(tmpDir);

    expect(result.suggestions).toEqual([]);
    expect(result.applied).toEqual([]);
    expect(result.skipped.length).toBeGreaterThan(0);
    for (const entry of result.skipped) {
      expect(typeof entry.target).toBe('string');
      expect(typeof entry.reason).toBe('string');
    }
  });

  it('writes .ukit/storage/learning/suggestions.json atomically', async () => {
    const result = await computeTuningSuggestions(tmpDir);

    const raw = await fs.readFile(path.join(tmpDir, SUGGESTIONS_FILE), 'utf8');
    const persisted = JSON.parse(raw);
    expect(persisted.suggestions).toEqual(result.suggestions);
    expect(persisted.skipped).toEqual(result.skipped);
    expect(typeof persisted.generatedAt).toBe('string');
    expect(persisted.applied).toEqual([]);
  });

  it('honours learning.tuning.enabled=false / applyMode=off by skipping computation', async () => {
    await writeLaneEvents({ events: 60 });
    await writeFeedbackEvents(12);
    await fs.mkdir(path.dirname(path.join(tmpDir, CONFIG_FILE)), { recursive: true });
    await fs.writeFile(path.join(tmpDir, CONFIG_FILE), JSON.stringify({
      version: '0.0.0',
      learning: { tuning: { enabled: false } },
    }));

    const result = await computeTuningSuggestions(tmpDir);

    expect(result.suggestions).toEqual([]);
    expect(result.skipped.some((s) => /disabled|off/i.test(s.reason))).toBe(true);
  });
});

describe('TASK-C91-009 — overlay ratchet + tmp entropy', () => {
  // W3-F2: `suggested` must be computed from the effective (overlay-applied)
  // value. With the raw baseline the second pass emits the same suggestion and
  // applyTuning short-circuits on `overrides[key] === value` — ratchet dead.
  it('recomputes suggested from the applied overlay so the ratchet keeps moving', async () => {
    await writeLaneEvents({ events: 60 });
    await writeConfig({ vector: 0.6 }, 2);

    const first = await computeTuningSuggestions(tmpDir);
    const firstVec = first.suggestions.find(
      (s) => s.target === 'codeIntel.retriever.weights.vector',
    );
    expect(firstVec).toBeDefined();
    expect(firstVec.current).toBe(0.6);
    expect(firstVec.suggested).toBe(0.5);

    // Simulate the auto-apply persisting the step into tuned.json.
    await writeTunedDocument(tmpDir, {
      overrides: { 'codeIntel.retriever.weights.vector': firstVec.suggested },
      lastAppliedAt: { 'codeIntel.retriever.weights.vector': 1 },
      history: [],
    });

    const second = await computeTuningSuggestions(tmpDir);
    const secondVec = second.suggestions.find(
      (s) => s.target === 'codeIntel.retriever.weights.vector',
    );
    expect(secondVec).toBeDefined();
    expect(secondVec.current).toBe(0.5);
    expect(secondVec.suggested).toBe(0.4);
  });

  // C90-15: two artifact writes in one process must not share a tmp name —
  // a pid-only name lets a concurrent write truncate the other's tmp file.
  it('uses per-call entropy in the suggestions tmp name', async () => {
    const tmpNames = new Set();
    const realWrite = fs.writeFile;
    const spy = vi.spyOn(fs, 'writeFile').mockImplementation(async (target, data, opts) => {
      const name = String(target);
      if (name.includes('.suggestions-')) tmpNames.add(name);
      return realWrite(target, data, opts);
    });
    try {
      await Promise.all([
        computeTuningSuggestions(tmpDir),
        computeTuningSuggestions(tmpDir),
      ]);
    } finally {
      spy.mockRestore();
    }
    expect(tmpNames.size).toBe(2);
  });

  it('writeTunedDocument uses per-call entropy in the tuned.json tmp name', async () => {
    const tmpNames = new Set();
    const realWrite = fs.writeFile;
    const spy = vi.spyOn(fs, 'writeFile').mockImplementation(async (target, data, opts) => {
      const name = String(target);
      if (name.includes('tuned.json.tmp-')) tmpNames.add(name);
      return realWrite(target, data, opts);
    });
    try {
      await Promise.all([
        writeTunedDocument(tmpDir, { overrides: {}, lastAppliedAt: {}, history: [] }),
        writeTunedDocument(tmpDir, { overrides: {}, lastAppliedAt: {}, history: [] }),
      ]);
    } finally {
      spy.mockRestore();
    }
    expect(tmpNames.size).toBe(2);
  });
});
