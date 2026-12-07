import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadCorpus } from '../../../scripts/audit/subagent-cost/reader.mjs';
import { computeMetrics } from '../../../scripts/audit/subagent-cost/metrics.mjs';
import {
  classifyCacheRead, extractIdentity, CACHE_STATUS,
} from '../../../scripts/audit/subagent-cost/usage-fields.mjs';
import { fileURLToPath } from 'node:url';

const REPO_ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const temp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'usage-fields-'));
const ts = (s) => new Date(Date.UTC(2026, 0, 1, 0, 0, s)).toISOString();

function writeSession(dir, rows) {
  const id = path.basename(dir);
  fs.mkdirSync(path.join(dir, id), { recursive: true });
  const lines = rows.map((r, i) => typeof r === 'string' ? r : JSON.stringify({
    type: 'assistant', timestamp: ts(i + 1), uuid: `u${i}`,
    ...r, message: { id: `m${i}`, model: 'deepseek/x', content: [], ...r.message },
  }));
  fs.writeFileSync(path.join(dir, `${id}.jsonl`), `${lines.join('\n')}\n`);
}

describe('classifyCacheRead', () => {
  it('missing key is absent, not zero', () => {
    expect(classifyCacheRead({ input_tokens: 5 }).status).toBe(CACHE_STATUS.ABSENT);
    expect(classifyCacheRead(undefined).status).toBe(CACHE_STATUS.ABSENT);
    expect(classifyCacheRead({ cache_read_input_tokens: null }).status).toBe(CACHE_STATUS.ABSENT);
  });
  it('explicit zero stays present_zero', () => {
    expect(classifyCacheRead({ cache_read_input_tokens: 0 })).toEqual({ status: CACHE_STATUS.PRESENT_ZERO, value: 0 });
  });
  it('positive value is kept; alias key works', () => {
    expect(classifyCacheRead({ cache_read_tokens: 7 })).toEqual({ status: CACHE_STATUS.PRESENT_POSITIVE, value: 7 });
  });
  it('malformed values are invalid, never a miss', () => {
    for (const bad of ['abc', -3, NaN, {}, [], Infinity]) {
      expect(classifyCacheRead({ cache_read_input_tokens: bad }).status).toBe(CACHE_STATUS.INVALID);
    }
  });
});

describe('extractIdentity', () => {
  it('returns null (UNKNOWN) when no explicit keys exist, even for a provider-looking model', () => {
    const id = extractIdentity({ message: { model: 'deepseek/deepseek-v4.1-flash' } });
    expect(id).toEqual({ providerId: null, gatewayId: null, taskId: null, spawnPrefixHash: null });
  });
  it('reads explicit keys from record, message or meta', () => {
    const id = extractIdentity({ provider: 'p1', message: { gatewayId: 'g1' } }, { task_id: 't1', spawnPrefixHash: 'abc123' });
    expect(id).toEqual({ providerId: 'p1', gatewayId: 'g1', taskId: 't1', spawnPrefixHash: 'abc123' });
  });
  it('drops credential-like, oversized or non-string values', () => {
    const id = extractIdentity({ provider: 'sk-abcdefghij123', gatewayId: 'x'.repeat(500), taskId: 42, spawnPrefixHash: 'Bearer abc' });
    expect(id).toEqual({ providerId: null, gatewayId: null, taskId: null, spawnPrefixHash: null });
  });
  it('does not copy raw prompt text or unknown fields', () => {
    const id = extractIdentity({ prompt: 'secret prompt', provider: 'p1' });
    expect(JSON.stringify(id)).not.toContain('secret prompt');
  });
});

describe('reader + metrics integration', () => {
  const rows = [
    { message: { usage: { input_tokens: 10, output_tokens: 1 } } }, // missing cache keys
    { message: { usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } },
    { message: { usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 30, cache_creation_input_tokens: 0 } } },
    { message: { usage: { input_tokens: 10, output_tokens: 1, cache_read_input_tokens: 'bad' } } },
    'not json',
  ];

  it('tags each call with cache status and preserves numeric totals', async () => {
    const root = temp();
    try {
      writeSession(root, rows);
      const corpus = await loadCorpus(root);
      expect(corpus.calls.map((c) => c.cacheMetadataStatus)).toEqual(['absent', 'present_zero', 'present_positive', 'invalid']);
      expect(corpus.calls.map((c) => c.cacheRead)).toEqual([0, 0, 30, 0]);
      expect(corpus.calls.every((c) => c.providerId === null && c.gatewayId === null && c.taskId === null)).toBe(true);
      expect(corpus.stats.malformed).toBe(1);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('excludes absent/invalid calls from the hit-rate denominator without double counting', async () => {
    const root = temp();
    try {
      writeSession(root, rows);
      const corpus = await loadCorpus(root);
      const { cache, totals } = computeMetrics(corpus).metrics ?? computeMetrics(corpus);
      // known = present_zero (10) + present_positive (10+30) => inputSide 50, cacheRead 30
      expect(cache.main.knownCalls).toBe(2);
      expect(cache.main.unknownCalls).toBe(2);
      expect(cache.main.inputSide).toBe(50);
      expect(cache.main.cacheRead).toBe(30);
      expect(cache.main.hitRate).toBeCloseTo(0.6);
      // token totals still count every call once
      expect(totals.main.input).toBe(40);
      expect(totals.main.cacheRead).toBe(30);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it('historical calls without a status are treated as recorded (backward compatible)', () => {
    const calls = [{ agentType: null, input: 10, cacheRead: 30, cacheWrite: 0, output: 1, zero: false, turnId: 't', ts: 1, depth: 0, sessionId: 's' }];
    const out = computeMetrics({ calls, agents: [], turns: [], stats: {} });
    const cache = (out.metrics ?? out).cache;
    expect(cache.main.hitRate).toBeCloseTo(0.75);
    expect(cache.main.unknownCalls).toBe(0);
  });

  it('is a local pure computation: no network or child_process use in the helper', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT_DIR, 'scripts/audit/subagent-cost/usage-fields.mjs'), 'utf8');
    expect(src).not.toMatch(/fetch\(|node:http|node:https|child_process|anthropic|openai/i);
  });
});
