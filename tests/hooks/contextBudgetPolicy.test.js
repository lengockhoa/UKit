import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = path.resolve(import.meta.dirname, '../..');
const mod = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/context-budget-policy.mjs')));
const { evaluateContextBudget, shouldDecompose, summarizeUsage } = mod;

const tiered = { longContextThresholdTokens: 100_000 };
const sub = (id, scopeTokens, extra = {}) => ({ id, scopeTokens, files: [`${id}.js`], deps: [], ...extra });
const easy = [sub('a', 50_000), sub('b', 50_000), sub('c', 50_000)];

describe('context budget boundary (C01-C09)', () => {
  it.each([
    ['C01 70K', 70_000, 'ok'],
    ['C02 99K', 99_000, 'over-soft-budget'],
    ['C03 100K', 100_000, 'over-soft-budget'],
    ['C04 101K', 101_000, 'over-cost-boundary'],
  ])('%s', (_n, tokens, status) => {
    const r = evaluateContextBudget({ role: 'orchestrator', promptTokens: tokens, pricing: tiered });
    expect(r.status).toBe(status);
    expect(r.hardLimit).toBe(false);
  });
  it('C05 180K easy split decomposes', () => {
    const r = shouldDecompose({ estimatedTokens: 180_000, pricing: tiered, subtasks: easy });
    expect(r.decompose).toBe(true);
  });
  it('C06 130K tightly coupled stays whole', () => {
    expect(shouldDecompose({ estimatedTokens: 130_000, pricing: tiered, subtasks: easy, coupled: true }).reason).toBe('tightly-coupled');
  });
  it('C07 model without a cliff: boundary unknown, not over-boundary', () => {
    const r = evaluateContextBudget({ promptTokens: 150_000, pricing: {} });
    expect(r.boundary).toBe('unknown');
    expect(r.overBoundary).toBe(false);
  });
  it('C08 large cached input separated from uncached', () => {
    const u = summarizeUsage({ inputTokens: 5_000, cacheReadTokens: 120_000, cacheWriteTokens: 1_000 });
    expect(u).toEqual({ promptTokens: 126_000, uncachedTokens: 6_000, cachedTokens: 120_000 });
  });
  it('C09 missing price metadata is unknown, never an invented cliff', () => {
    expect(evaluateContextBudget({ promptTokens: undefined }).status).toBe('unknown');
    expect(evaluateContextBudget({ promptTokens: 500_000 }).overBoundary).toBe(false);
  });
});

describe('adaptive decomposition guards (P-series)', () => {
  it('P01 within boundary: no split', () => {
    expect(shouldDecompose({ estimatedTokens: 90_000, subtasks: easy }).reason).toBe('within-boundary');
  });
  it('P02 unknown size: no split', () => {
    expect(shouldDecompose({ subtasks: easy }).reason).toBe('unknown-size');
  });
  it('P03 single/no boundary: no split', () => {
    expect(shouldDecompose({ estimatedTokens: 200_000, subtasks: [sub('a', 10)] }).reason).toBe('no-clear-boundaries');
  });
  it('P04 subtask still over boundary: no split', () => {
    const r = shouldDecompose({ estimatedTokens: 300_000, subtasks: [sub('a', 150_000), sub('b', 150_000)] });
    expect(r.reason).toBe('subtask-still-over-boundary');
  });
  it('P05 not cost-effective: no split', () => {
    const r = shouldDecompose({ estimatedTokens: 110_000, subtasks: [sub('a', 60_000), sub('b', 60_000)] });
    expect(r.reason).toBe('not-cost-effective');
  });
  it('P06 same fingerprint is not replanned', () => {
    const first = shouldDecompose({ estimatedTokens: 180_000, subtasks: easy });
    const again = shouldDecompose({ estimatedTokens: 180_000, subtasks: easy, state: { seenFingerprints: [first.fingerprint] } });
    expect(again.reason).toBe('unchanged-decomposition');
  });
  it('P07 changed subtasks produce a new fingerprint', () => {
    const a = shouldDecompose({ estimatedTokens: 180_000, subtasks: easy });
    const b = shouldDecompose({ estimatedTokens: 180_000, subtasks: [sub('x', 50_000), sub('y', 50_000), sub('z', 50_000)] });
    expect(a.fingerprint).not.toBe(b.fingerprint);
  });
  it('P08 depth limit falls back to orchestrator', () => {
    expect(shouldDecompose({ estimatedTokens: 180_000, subtasks: easy, state: { depth: 2 } }).reason).toBe('depth-limit');
  });
  it('P09 attempt limit falls back to orchestrator', () => {
    expect(shouldDecompose({ estimatedTokens: 180_000, subtasks: easy, state: { attempts: 2 } }).reason).toBe('attempt-limit');
  });
  it('P10 incomplete subtasks rejected', () => {
    expect(shouldDecompose({ estimatedTokens: 180_000, subtasks: [{ id: 'a' }, sub('b', 1)] }).reason).toBe('incomplete-subtasks');
  });
});
