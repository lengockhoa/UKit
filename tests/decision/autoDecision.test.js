// V5-03/14 Auto Decision: apply stage metadata, equivalence rule, config defaults, receipts.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DECISION_REGISTRY, validateEntry, listDecisions,
} from '../../src/decision/registry.js';
import {
  decideAcceptance, detectEquivalence, resolveAcceptPolicy, ACCEPT_DECISION_KEYS, OWNER_PREFERENCE_KEYS,
} from '../../src/decision/accept.js';
import { buildDefaultRuntimeConfig, validateRuntimeConfig } from '../../src/core/runtimeConfig.js';
import { logAcceptOutcome } from '../../template_project/.claude/ukit/index/decision-accept-route.mjs';

const CANDS = ['informational', 'mutation', 'investigation', 'review', 'delivery'];
const KEY = 'route.intent-kind.v1';
const res = (probabilities, value = 'review', confidence = 0.95) => ({
  status: 'accepted', contractVersion: 'c1', observedModel: 'gpt-6-luna',
  answers: [{ decisionKey: KEY, value, confidence, probabilities, validationStatus: 'valid' }],
});
const run = (result, extra = {}) => decideAcceptance({
  decisionKey: KEY, deterministicValue: 'mutation', candidates: CANDS, result,
  policy: { enabled: true, threshold: 0.8, equivalenceMargin: 0.05 }, ...extra,
});

describe('registry apply metadata', () => {
  it('only keys with safe reversible recommendations are applyClass apply', () => {
    const applied = DECISION_REGISTRY.filter((e) => e.applyClass === 'apply').map((e) => e.decisionKey);
    expect(applied).toEqual([KEY]);
    expect(applied).toEqual([...ACCEPT_DECISION_KEYS]);
  });
  it('every other key stays advisory at rolloutStage off', () => {
    for (const e of DECISION_REGISTRY.filter((x) => x.decisionKey !== KEY)) {
      expect(e.applyClass).toBe('advisory');
      expect(e.rolloutStage).toBe('off');
    }
    expect(listDecisions({ stage: 'default' }).map((e) => e.decisionKey)).toEqual([KEY]);
  });
  it('review/release-adjacent keys are never apply', () => {
    for (const e of listDecisions({ family: 'review' })) expect(e.applyClass).toBe('advisory');
  });
  it('rejects apply with a destructive/auth/publish constraint and unknown classes', () => {
    const base = { ...DECISION_REGISTRY[0], applyClass: 'apply', hardConstraints: ['no-destructive-ops'] };
    expect(validateEntry(base, 0, new Set()).join()).toMatch(/not allowed/);
    expect(validateEntry({ ...base, hardConstraints: ['x'], applyClass: 'maybe' }, 0, new Set()).join()).toMatch(/applyClass must be/);
    expect(validateEntry({ ...base, hardConstraints: ['lane-eligibility'] }, 0, new Set())).toEqual([]);
  });
  it('route.intent-kind is the only ownerPreference key and matches the accept constant', () => {
    expect(DECISION_REGISTRY.filter((e) => e.ownerPreference).map((e) => e.decisionKey)).toEqual([...OWNER_PREFERENCE_KEYS]);
  });
});

describe('equivalence rule', () => {
  it('detects near-tied top candidates, Recommended first', () => {
    const eq = detectEquivalence({ probabilities: { review: 0.42, mutation: 0.4, delivery: 0.1 }, candidates: CANDS });
    expect(eq).toMatchObject({ recommended: 'review', options: ['review', 'mutation'] });
  });
  it('returns null for a clear winner, one score, or no probabilities', () => {
    expect(detectEquivalence({ probabilities: { review: 0.9, mutation: 0.05 }, candidates: CANDS })).toBeNull();
    expect(detectEquivalence({ probabilities: { review: 0.9 }, candidates: CANDS })).toBeNull();
    expect(detectEquivalence({ candidates: CANDS })).toBeNull();
  });
  it('margin boundary is inclusive', () => {
    expect(detectEquivalence({ probabilities: { review: 0.5, mutation: 0.4 }, candidates: CANDS, margin: 0.1 })).not.toBeNull();
    expect(detectEquivalence({ probabilities: { review: 0.5, mutation: 0.39 }, candidates: CANDS, margin: 0.1 })).toBeNull();
  });
  it('ignores off-candidate scores', () => {
    expect(detectEquivalence({ probabilities: { review: 0.9, bogus: 0.89 }, candidates: CANDS })).toBeNull();
  });
});

describe('decideAcceptance with owner preference', () => {
  it('emits a simple choice list instead of applying when scores are near-tied', () => {
    const o = run(res({ review: 0.46, mutation: 0.44 }));
    expect(o).toMatchObject({ applied: false, reason: 'equivalent-options', value: 'mutation' });
    expect(o.choice).toMatchObject({ kind: 'simple-choice', recommended: 'review' });
    expect(o.choice.options).toEqual([
      { value: 'review', recommended: true }, { value: 'mutation', recommended: false },
    ]);
    expect(o.receipt.choice.recommended).toBe('review');
  });
  it('applies when one candidate clearly wins', () => {
    expect(run(res({ review: 0.9, mutation: 0.05 }))).toMatchObject({ applied: true, value: 'review' });
  });
  it('applies when probabilities are absent (no tie evidence)', () => {
    expect(run(res(undefined))).toMatchObject({ applied: true, value: 'review' });
  });
  it('non-owner-preference callers never get a choice list', () => {
    expect(run(res({ review: 0.46, mutation: 0.44 }), { ownerPreference: false }).applied).toBe(true);
  });
  it('invalid answers still fall back before the equivalence check', () => {
    expect(run(res({ review: 0.46, mutation: 0.44 }, 'bogus')).reason).toBe('off-candidate');
  });
});

describe('config defaults and validation', () => {
  it('ships accept enabled by default with documented toggles', () => {
    const accept = buildDefaultRuntimeConfig().decisionPlane.accept;
    expect(accept).toEqual({ enabled: true, confidenceThreshold: 0.8, equivalenceMargin: 0.05, inline: true, hookInline: false });
    const tpl = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../template_project/ukit/storage/config.json'), 'utf8'));
    expect(tpl.decisionPlane.accept).toEqual(accept);
  });
  it('default config resolves an enabled policy at the default stage, off when disabled', () => {
    const cfg = buildDefaultRuntimeConfig();
    expect(resolveAcceptPolicy(cfg, 'default')).toMatchObject({ enabled: true, equivalenceMargin: 0.05 });
    const off = { decisionPlane: { ...cfg.decisionPlane, accept: { enabled: false } } };
    expect(resolveAcceptPolicy(off, 'default').enabled).toBe(false);
    expect(resolveAcceptPolicy(cfg, 'off').enabled).toBe(false);
  });
  it('validator rejects malformed accept settings', () => {
    const cfg = buildDefaultRuntimeConfig();
    expect(validateRuntimeConfig(cfg).errors ?? validateRuntimeConfig(cfg)).toBeDefined();
    const bad = { ...cfg, decisionPlane: { ...cfg.decisionPlane, accept: { enabled: 'yes', equivalenceMargin: 2 } } };
    const out = JSON.stringify(validateRuntimeConfig(bad));
    expect(out).toMatch(/decisionPlane\.accept\.enabled/);
    expect(out).toMatch(/equivalenceMargin/);
  });
});

describe('decision log', () => {
  const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-autodec-'));
  const log = (d) => fs.readFileSync(path.join(d, '.ukit', 'storage', 'decisions.tsv'), 'utf8');
  it('records an applied decision with a short reason', async () => {
    const d = tmp();
    try {
      await logAcceptOutcome(d, run(res({ review: 0.9, mutation: 0.05 })), 'default');
      expect(log(d)).toMatch(/route-applied[\s\S]*reason=confident-in-candidate prev=mutation new=review/);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
  it('records an offered choice list and skips plain fallbacks', async () => {
    const d = tmp();
    try {
      await logAcceptOutcome(d, run(res({ review: 0.9, mutation: 0.05 }, 'bogus')), 'default');
      expect(fs.existsSync(path.join(d, '.ukit', 'storage', 'decisions.tsv'))).toBe(false);
      await logAcceptOutcome(d, run(res({ review: 0.46, mutation: 0.44 })), 'default');
      expect(log(d)).toMatch(/reason=equivalent-options recommended=review options=review\|mutation/);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});
