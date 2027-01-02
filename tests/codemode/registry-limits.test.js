// Registry: tool-schema complexity + context-limit counters (88, 94) and per-integration keys (96). ~8 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as reg from '../../template_project/.claude/ukit/codemode/registry.mjs';

let root;
const T0 = 1_700_000_000_000;
const KEY = reg.modelKeyOf({ integration: 'claude', reportedModel: 'model-a', alias: 'sonnet' });
beforeEach(() => { root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'cm-regl-'))); fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true }); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });

const nested = (d) => (d <= 1 ? { type: 'string' } : { type: 'object', properties: { a: nested(d - 1), b: { type: 'number' } } });

describe('schemaComplexity', () => {
  it('measures depth and property count, and survives a cyclic schema', () => {
    expect(reg.schemaComplexity({ type: 'object', properties: { a: { type: 'string' }, b: { type: 'array', items: { type: 'object', properties: { c: { type: 'number' } } } } } })).toEqual({ depth: 4, props: 3 });
    const cyc = { type: 'object', properties: {} }; cyc.properties.self = cyc;
    expect(reg.schemaComplexity(cyc).props).toBeGreaterThan(0);
    expect(reg.schemaComplexity(null)).toEqual({ depth: 0, props: 0 });
  });
});

describe('registry schema complexity counters (88)', () => {
  it('tracks the largest accepted and the smallest refused complexity', () => {
    reg.recordCapability(root, KEY, { schema: nested(3), now: T0 });
    reg.recordCapability(root, KEY, { schema: nested(6), now: T0 + 1 });
    reg.recordCapability(root, KEY, { schema: nested(4), now: T0 + 2 });
    reg.recordCapability(root, KEY, { schema: nested(9), category: 'invalid-args', now: T0 + 3 });
    reg.recordCapability(root, KEY, { schema: nested(7), category: 'invalid-args', now: T0 + 4 });
    const s = reg.listEntries(root, { now: T0 + 5 })[0].limits;
    expect(s).toMatchObject({ schemaAccepted: 3, schemaRefused: 2, maxDepthOk: 6, minDepthRefused: 7 });
    expect(s.maxPropsOk).toBeGreaterThan(5);
  });
  it('accepts precomputed {depth, props} and an explicit schemaAccepted flag', () => {
    reg.recordCapability(root, KEY, { schema: { depth: 5, props: 12 }, schemaAccepted: true, now: T0 });
    reg.recordCapability(root, KEY, { schema: { depth: 8, props: 40 }, schemaAccepted: false, category: 'gateway', now: T0 + 1 });
    expect(reg.getEntry(root, KEY, { now: T0 + 2 }).limits).toMatchObject({ maxDepthOk: 5, maxPropsOk: 12, minDepthRefused: 8, minPropsRefused: 40 });
  });
  it('an outcome without schema leaves the schema counters untouched', () => {
    reg.recordCapability(root, KEY, { now: T0 });
    expect(reg.getEntry(root, KEY, { now: T0 + 1 }).limits.schemaAccepted).toBeUndefined();
  });
});

describe('registry context-limit counters (94)', () => {
  it('counts truncations, output-too-large overflows and the largest result that worked', () => {
    reg.recordCapability(root, KEY, { resultBytes: 1000, now: T0 });
    reg.recordCapability(root, KEY, { resultBytes: 40_000, truncated: 2, now: T0 + 1 });
    reg.recordCapability(root, KEY, { category: 'output-too-large', resultBytes: 900_000, now: T0 + 2 });
    expect(reg.listEntries(root, { now: T0 + 3 })[0].limits).toEqual({ maxResultBytesOk: 40_000, truncations: 2, overflows: 1 });
  });
  it('ignores negative/NaN inputs', () => {
    reg.recordCapability(root, KEY, { resultBytes: -5, truncated: Number.NaN, now: T0 });
    expect(reg.getEntry(root, KEY, { now: T0 + 1 }).limits).toEqual({});
  });
});

describe('per-integration keys (96)', () => {
  it('two integrations with the same model keep separate entries and counters', () => {
    const a = reg.modelKeyOf({ integration: 'claude', reportedModel: 'm1', alias: 'x' });
    const b = reg.modelKeyOf({ integration: 'codex', reportedModel: 'm1', alias: 'x' });
    expect(a).not.toBe(b);
    reg.recordCapability(root, a, { schema: nested(5), now: T0 });
    reg.recordCapability(root, a, { category: 'syntax', now: T0 + 1 });
    reg.recordCapability(root, b, { schema: nested(2), category: 'invalid-args', now: T0 + 2 });
    const ea = reg.getEntry(root, a, { now: T0 + 3 }); const eb = reg.getEntry(root, b, { now: T0 + 3 });
    expect([ea.integration, eb.integration]).toEqual(['claude', 'codex']);
    expect(ea.limits).toMatchObject({ maxDepthOk: 5 });
    expect(eb.limits).toMatchObject({ minDepthRefused: 2 });
    expect(ea.counters.syntaxTotal).toBe(2);
    expect(eb.counters.syntaxTotal).toBe(1);
    expect(reg.listEntries(root, { now: T0 + 3 })).toHaveLength(2);
  });
});

describe('policy.recordOutcome feeds the registry schema and context counters (88, 94)', () => {
  it('passes schema, truncation count and result bytes through to the capability entry', async () => {
    const policy = await import('../../template_project/.claude/ukit/codemode/policy.mjs');
    policy.recordOutcome({ projectRoot: root, modelKey: KEY, schema: { depth: 3, props: 6 }, truncated: 2, resultBytes: 1234, now: T0 });
    policy.recordOutcome({ projectRoot: root, modelKey: KEY, category: 'invalid-args', schema: { depth: 5, props: 9 }, now: T0 + 1 });
    expect(reg.getEntry(root, KEY, { now: T0 + 2 }).limits).toMatchObject({ schemaAccepted: 1, maxDepthOk: 3, maxPropsOk: 6, schemaRefused: 1, minDepthRefused: 5, truncations: 2, maxResultBytesOk: 1234 });
  });
});
