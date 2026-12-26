// V5-14 wave 6: installed consent defaults (accept policy config) and per-engine host identity differences.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveAcceptPolicy, decideAcceptance, DEFAULT_ACCEPT_THRESHOLD, DEFAULT_EQUIVALENCE_MARGIN } from '../../template_project/.claude/ukit/index/decision-accept.mjs';
import { hostIdentity } from '../../template_project/.claude/ukit/runtime/sol-review.mjs';

const SHIPPED = JSON.parse(fs.readFileSync(path.resolve('template_project/ukit/storage/config.json'), 'utf8'));
const KEY = 'route.intent-kind.v1';
const CANDS = ['informational', 'mutation', 'review'];
const ans = (value, extra = {}) => ({ status: 'accepted', answers: [{ decisionKey: KEY, value, validationStatus: 'valid', ...extra }] });

describe('V5-14 installed consent defaults', () => {
  // V5-14 #181 #193
  it('the shipped config enables acceptance at the documented defaults and keeps hook-inline off', () => {
    expect(SHIPPED.decisionPlane.accept).toMatchObject({ enabled: true, confidenceThreshold: 0.8, equivalenceMargin: 0.05, inline: true, hookInline: false });
    expect(DEFAULT_ACCEPT_THRESHOLD).toBe(0.8);
    expect(DEFAULT_EQUIVALENCE_MARGIN).toBe(0.05);
    expect(SHIPPED.decisionPlane.accept.preferences).toBeUndefined(); // no owner preference is pre-consented
  });
  // V5-14 #181
  it('the shipped defaults resolve to an enabled policy only at the canary or default stage', () => {
    for (const stage of ['off', 'shadow', undefined]) expect(resolveAcceptPolicy(SHIPPED, stage).enabled).toBe(false);
    for (const stage of ['canary', 'default']) expect(resolveAcceptPolicy(SHIPPED, stage)).toMatchObject({ enabled: true, threshold: 0.8, equivalenceMargin: 0.05, preferences: {} });
  });
  // V5-14 #180 #149
  it('an invalid threshold or margin falls back to the shipped default instead of loosening consent', () => {
    const mk = (accept) => resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, ...accept } } }, 'default');
    for (const bad of [0, -1, 1.5, NaN, '0.1', null]) expect(mk({ confidenceThreshold: bad }).threshold).toBe(0.8);
    for (const bad of [-0.1, 0.5, 2, '0.1']) expect(mk({ equivalenceMargin: bad }).equivalenceMargin).toBe(0.05);
    expect(mk({ confidenceThreshold: 0.95 }).threshold).toBe(0.95);
  });
  // V5-14 #181
  it('acceptance needs an explicit enabled true: absent, false or non-boolean values stay disabled', () => {
    const p = (accept, plane = {}) => resolveAcceptPolicy({ decisionPlane: { enabled: true, ...plane, accept } }, 'default').enabled;
    expect(p(undefined)).toBe(false);
    expect(p({})).toBe(false);
    expect(p({ enabled: 'true' })).toBe(false);
    expect(p({ enabled: true })).toBe(true);
    expect(p({ enabled: true }, { enabled: false })).toBe(false);
  });
  // V5-14 #181
  it('only string preferences survive normalization, so a malformed saved preference never grants consent', () => {
    const pol = resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: { [KEY]: 'review', other: 5, empty: '', list: ['x'] } } } }, 'default');
    expect(pol.preferences).toEqual({ [KEY]: 'review' });
    expect(resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: ['review'] } } }, 'default').preferences).toEqual({});
  });
  // V5-14 #194
  it('a disabled policy reports accept-disabled and applies nothing even for a confident answer', () => {
    const r = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans('review', { confidence: 0.99 }), policy: resolveAcceptPolicy(SHIPPED, 'off') });
    expect(r).toMatchObject({ applied: false, value: 'mutation', reason: 'accept-disabled' });
    expect(r.receipt).toMatchObject({ applied: false, appliedValue: 'mutation', previousValue: 'mutation' });
  });
  // V5-14 #181
  it('a saved preference whose value is outside the tie is ignored and the owner is still asked', () => {
    const policy = resolveAcceptPolicy({ decisionPlane: { enabled: true, accept: { enabled: true, preferences: { [KEY]: 'informational' } } } }, 'default');
    const r = decideAcceptance({ decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result: ans('review', { confidence: 0.9, probabilities: { review: 0.46, mutation: 0.44, informational: 0.1 } }), policy });
    expect(r).toMatchObject({ applied: false, reason: 'equivalent-options' });
    expect(r.choice.options.map((o) => o.value)).toEqual(['review', 'mutation']);
  });
});

describe('V5-14 per-engine host identity differences', () => {
  // V5-14 #72 #133 #194
  it('each engine resolves only its own session variable and reports its engine name', () => {
    expect(hostIdentity({ CLAUDE_CODE_SESSION_ID: 'c1' })).toEqual({ id: 'c1', engine: 'claude' });
    expect(hostIdentity({ CLAUDE_SESSION_ID: 'c2' })).toEqual({ id: 'c2', engine: 'claude' });
    expect(hostIdentity({ OMP_SESSION_ID: 'o1' })).toEqual({ id: 'o1', engine: 'omp' });
    expect(hostIdentity({ PI_SESSION_ID: 'o2' })).toEqual({ id: 'o2', engine: 'omp' }); // the name omp itself gives its shell
    expect(hostIdentity({ CODEX_SESSION_ID: 'x1' })).toEqual({ id: 'x1', engine: 'codex' });
  });
  // V5-14 #72
  it('UKIT_HARNESS selects the named engine when several engines export an id, including the claude-code alias', () => {
    const env = { CLAUDE_CODE_SESSION_ID: 'c1', OMP_SESSION_ID: 'o1', CODEX_SESSION_ID: 'x1' };
    expect(hostIdentity({ ...env, UKIT_HARNESS: 'omp' })).toEqual({ id: 'o1', engine: 'omp' });
    expect(hostIdentity({ ...env, UKIT_HARNESS: 'codex' })).toEqual({ id: 'x1', engine: 'codex' });
    expect(hostIdentity({ ...env, UKIT_HARNESS: 'claude-code' })).toEqual({ id: 'c1', engine: 'claude' });
    expect(hostIdentity({ ...env, UKIT_HARNESS: 'CODEX' })).toEqual({ id: 'x1', engine: 'codex' });
  });
  // V5-14 #133
  it('ambiguous ids without a harness name, or a named harness with no id, yield no identity instead of a guess', () => {
    expect(hostIdentity({ CLAUDE_CODE_SESSION_ID: 'c1', OMP_SESSION_ID: 'o1' })).toBeNull();
    expect(hostIdentity({ CLAUDE_CODE_SESSION_ID: 'c1', UKIT_HARNESS: 'omp' })).toBeNull();
    expect(hostIdentity({})).toBeNull();
  });
});
