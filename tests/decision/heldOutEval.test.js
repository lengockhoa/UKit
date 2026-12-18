import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { referenceBucket, referenceLabelFor, validateReferenceLabels, blindPayload, cohenKappa, scoreAgreement, DEFAULT_HELD_OUT_GATE, HELD_OUT_LABEL_RULE } from '../../src/decision/heldOutEval.js';
import { buildReviewVerdictBatch } from '../../template_project/.claude/ukit/index/review-verdict.mjs';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

const root = path.resolve(import.meta.dirname, '../..');
const pairs = (spec) => spec.flatMap(([r, p, n]) => Array.from({ length: n }, () => ({ reference: r, predicted: p })));

describe('cohenKappa', () => {
  it('perfect = 1, chance-level = 0, worse than chance < 0', () => {
    expect(cohenKappa(pairs([['A', 'A', 5], ['B', 'B', 5]]))).toBe(1);
    expect(cohenKappa(pairs([['A', 'A', 25], ['A', 'B', 25], ['B', 'A', 25], ['B', 'B', 25]]))).toBeCloseTo(0, 10);
    expect(cohenKappa(pairs([['A', 'B', 5], ['B', 'A', 5]]))).toBeLessThan(0);
  });
  it('known value (textbook 2x2: 20/5/10/15 -> 0.4)', () => {
    expect(cohenKappa(pairs([['A', 'A', 20], ['A', 'B', 5], ['B', 'A', 10], ['B', 'B', 15]]))).toBeCloseTo(0.4, 10);
  });
  it('empty -> null; single constant category agreement = 1', () => {
    expect(cohenKappa([])).toBeNull();
    expect(cohenKappa(pairs([['A', 'A', 3]]))).toBe(1);
  });
});

describe('promotion gate', () => {
  it('defaults: kappa >= 0.6, accuracy >= 0.85, >= 50 items', () => {
    expect(DEFAULT_HELD_OUT_GATE).toEqual({ minKappa: 0.6, minAccuracy: 0.85, minItems: 50 });
    expect(buildDefaultRuntimeConfig().decisionPlane.heldOutEval).toEqual({ minKappa: 0.6, minAccuracy: 0.85, minItems: 50 });
  });
  it('passes only when all three thresholds hold', () => {
    const good = pairs([['A', 'A', 27], ['B', 'B', 20], ['A', 'B', 2], ['B', 'A', 1]]);
    expect(scoreAgreement(good).promotable).toBe(true);
    expect(scoreAgreement(good.slice(0, 40)).reasons.join()).toMatch(/items/);
    const lowAcc = pairs([['A', 'A', 20], ['B', 'B', 20], ['A', 'B', 10]]);
    expect(scoreAgreement(lowAcc).promotable).toBe(false);
    expect(scoreAgreement([]).promotable).toBe(false);
  });
});

describe('reference labels and provenance', () => {
  it('labels depend only on severity and adjudicated status', () => {
    expect(referenceBucket('critical', 'VERIFIED')).toBe('Act on');
    expect(referenceBucket('minor', 'DISPUTED')).toBe('Dismissed');
    expect(referenceBucket('minor', 'CLOSED')).toBe('Noted');
    expect(referenceBucket('suggestion', 'VERIFIED')).toBe('Consider');
    expect(referenceBucket('critical', 'OPEN')).toBeNull();
  });
  it('every produced item carries labelSource; missing/unknown source is rejected', () => {
    const it = referenceLabelFor({ id: 'R-1', severity: 'minor', solStatus: 'CLOSED' }, 'Noted');
    expect(it.labelSource).toBe(HELD_OUT_LABEL_RULE);
    expect(validateReferenceLabels([it])).toEqual([]);
    expect(validateReferenceLabels([{ id: 'x', label: 'Noted' }]).join()).toMatch(/labelSource/);
    expect(validateReferenceLabels([{ id: 'x', label: 'Noted', labelSource: 'model:unic-decision' }]).join()).toMatch(/labelSource/);
    expect(validateReferenceLabels([{ ...it, label: 'bogus' }]).join()).toMatch(/invalid label/);
  });
  it('committed reference file: provenance on all items, original reviewed labels file untouched, >= 30 items', () => {
    const ref = JSON.parse(fs.readFileSync(path.join(root, 'scripts/bench/data/decision-holdout3.reference.json'), 'utf8'));
    expect(validateReferenceLabels(ref.items)).toEqual([]);
    expect(ref.items.length).toBeGreaterThanOrEqual(30);
    const orig = JSON.parse(fs.readFileSync(path.join(root, 'scripts/bench/data/decision-holdout3.json'), 'utf8'));
    expect(orig.labels).toMatch(/^reviewed: /);
    expect(orig.cases[0].labelSource).toBeUndefined();
  });
});

describe('blind evaluation', () => {
  it('blindPayload strips label and provenance keys deeply', () => {
    const out = blindPayload({ id: 1, claim: 'c', expect: 'Act on', labelSource: 'x', nested: [{ label: 'Noted', keep: 1, routerBaseline: 'Noted' }] });
    expect(JSON.stringify(out)).toBe('{"id":1,"claim":"c","nested":[{"keep":1}]}');
  });
  it('the wire payload built for a case never contains label keys or provenance', () => {
    const { batch } = buildReviewVerdictBatch({ findings: [{ id: 'R-1', severity: 'minor', file: 'n/a', claim: 'something odd happens' }] });
    const wire = JSON.stringify({ statePacket: batch.statePacket, questions: batch.questions });
    expect(wire).not.toMatch(/labelSource|routerBaseline|draftExpect|"expect"|solStatus/);
  });
});
