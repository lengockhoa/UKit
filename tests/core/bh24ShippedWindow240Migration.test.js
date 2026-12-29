// The shipped window moved from 200,000 to 240,000: a project that still carries the old shipped numbers follows,
// a project with a number of its own keeps everything it wrote.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { deriveHostBudget, loadShippedCompactBudget } from '../../src/core/compact/contextBudget.js';
import { isOldShippedSet, resolveContextTiers, scaleCompactToWindow, withoutShippedPins } from '../../template_project/.claude/ukit/runtime/context-capacity.mjs';

const shipped = JSON.parse(fs.readFileSync(new URL('../../template_project/ukit/storage/config.json', import.meta.url), 'utf8')).compact;
const OLD = { bestTokens: 100_000, okTokens: 150_000, mandatoryTokens: 200_000, stopTokens: 250_000, contextWindowTokens: 200_000, hostAutoCompactTokens: 180_000, ompCompactionThresholdTokens: 170_000 };
const NEW_TIERS = { bestTokens: 150_000, okTokens: 180_000, mandatoryTokens: 210_000, stopTokens: 240_000 };
const NEW_HOSTS = { contextWindowTokens: 240_000, autoCompactWindow: 220_000, ompCompactionThresholdTokens: 200_000 };

describe('the shipped numbers are the 240k set', () => {
  it('config.json carries them', () => {
    expect(shipped).toMatchObject({ ...NEW_TIERS, contextWindowTokens: 240_000, hostAutoCompactTokens: 220_000, ompCompactionThresholdTokens: 200_000 });
    expect(deriveHostBudget(shipped)).toMatchObject(NEW_HOSTS);
    expect(loadShippedCompactBudget()).toMatchObject(NEW_HOSTS);
  });
});

describe('a project that still holds the old shipped 200k set', () => {
  it.each([
    ['the whole old block', { ...shipped, ...OLD }],
    ['only the old block', { ...OLD }],
    ['without the two host numbers', { ...OLD, hostAutoCompactTokens: undefined, ompCompactionThresholdTokens: undefined }],
    ['old tiers with the new host numbers merged under them', { ...OLD, hostAutoCompactTokens: 220_000, ompCompactionThresholdTokens: 200_000 }],
  ])('moves to the new numbers: %s', (_name, compact) => {
    expect(isOldShippedSet(compact)).toBe(true);
    expect(resolveContextTiers({ compact })).toEqual(NEW_TIERS);
    expect(deriveHostBudget(compact)).toMatchObject(NEW_HOSTS);
    expect(scaleCompactToWindow(compact).bestTokens).toBeUndefined();
    expect(withoutShippedPins(compact).contextWindowTokens).toBeUndefined();
  });

  it('keeps the keys that are not part of the shipped set', () => {
    const own = withoutShippedPins({ ...OLD, maxPromptInjectionChars: 1234, hardBlock: true });
    expect(own).toEqual({ maxPromptInjectionChars: 1234, hardBlock: true });
  });
});

describe('a project with a number of its own keeps what it wrote', () => {
  it.each([
    ['a different stop tier', { ...OLD, stopTokens: 300_000 }, { stopTokens: 300_000, mandatoryTokens: 200_000, okTokens: 150_000, bestTokens: 100_000 }],
    ['a different best tier', { ...OLD, bestTokens: 90_000 }, { stopTokens: 250_000, mandatoryTokens: 200_000, okTokens: 150_000, bestTokens: 90_000 }],
    ['a different host number', { ...OLD, hostAutoCompactTokens: 170_000 }, { stopTokens: 250_000, mandatoryTokens: 200_000, okTokens: 150_000, bestTokens: 100_000 }],
  ])('%s', (_name, compact, tiers) => {
    expect(isOldShippedSet(compact)).toBe(false);
    expect(resolveContextTiers({ compact })).toMatchObject(tiers);
  });

  it('a window of 200,000 written alone is the owner\'s: the shipped tiers scale down to it', () => {
    const compact = { contextWindowTokens: 200_000 };
    expect(isOldShippedSet(compact)).toBe(false);
    expect(deriveHostBudget(compact)).toMatchObject({ contextWindowTokens: 200_000 });
    expect(resolveContextTiers({ compact })).toEqual({ bestTokens: 125_000, okTokens: 150_000, mandatoryTokens: 175_000, stopTokens: 200_000 });
  });

  it('a tier typed into an older file that equals a new shipped number is kept when the window changes', () => {
    const compact = { ...OLD, contextWindowTokens: 400_000, stopTokens: 240_000 };
    expect(isOldShippedSet(compact)).toBe(false);
    expect(resolveContextTiers({ compact })).toEqual({ bestTokens: 100_000, okTokens: 150_000, mandatoryTokens: 200_000, stopTokens: 240_000 });
    expect(deriveHostBudget(compact)).toMatchObject({ contextWindowTokens: 400_000, stopTokens: 240_000, autoCompactWindow: 180_000, ompCompactionThresholdTokens: 170_000 });
  });

  it('an older file whose tiers were all changed is still known by its old host numbers', () => {
    const compact = { ...OLD, contextWindowTokens: 400_000, bestTokens: 120_000, okTokens: 160_000, mandatoryTokens: 190_000, stopTokens: 240_000 };
    expect(resolveContextTiers({ compact })).toEqual({ bestTokens: 120_000, okTokens: 160_000, mandatoryTokens: 190_000, stopTokens: 240_000 });
    expect(deriveHostBudget(compact)).toMatchObject({ contextWindowTokens: 400_000, stopTokens: 240_000, autoCompactWindow: 180_000, ompCompactionThresholdTokens: 170_000 });
  });

  it('an older file known only by an old pin gives the same stop to the hooks and to the host numbers', () => {
    const compact = { contextWindowTokens: 400_000, bestTokens: 120_000, okTokens: 160_000, mandatoryTokens: 190_000, stopTokens: 240_000, hostAutoCompactTokens: 300_000, ompCompactionThresholdTokens: 270_000, autoCompactWindowRatio: 0.8 };
    expect(resolveContextTiers({ compact }).stopTokens).toBe(240_000);
    expect(deriveHostBudget(compact)).toMatchObject({ stopTokens: 240_000, autoCompactWindow: 239_999, ompCompactionThresholdTokens: 239_999 });
  });

  it('a new file with only the window changed still scales every shipped tier', () => {
    const compact = { ...shipped, contextWindowTokens: 400_000 };
    expect(resolveContextTiers({ compact })).toEqual({ bestTokens: 250_000, okTokens: 300_000, mandatoryTokens: 350_000, stopTokens: 400_000 });
  });

  it('a block that is missing one old tier key is not recognised', () => {
    const { okTokens, ...rest } = OLD;
    expect(isOldShippedSet(rest)).toBe(false);
  });
});

describe('a project already at the new numbers stays', () => {
  it('is not an old set and renders the same numbers', () => {
    expect(isOldShippedSet(shipped)).toBe(false);
    expect(withoutShippedPins(shipped)).toEqual(shipped);
    expect(resolveContextTiers({ compact: shipped })).toEqual(NEW_TIERS);
  });
  it.each([undefined, null, {}, 'x'])('malformed or empty compact %j is not an old set', (compact) => {
    expect(isOldShippedSet(compact)).toBe(false);
  });
});

describe('a 3.5.10-3.5.17 era install (window 250000 next to old pins)', () => {
  const ERA = { ...OLD, contextWindowTokens: 250_000, hardCapTokens: 235_000, tokenThreshold: 115_000, autoCompactWindowRatio: 0.8 };
  it.each([
    ['with the old tiers and host numbers', ERA],
    ['without the host numbers', { ...ERA, hostAutoCompactTokens: undefined, ompCompactionThresholdTokens: undefined }],
    ['with the 500000 / 150000 / 0.7 pins', { ...ERA, hardCapTokens: 500_000, tokenThreshold: 150_000, autoCompactWindowRatio: 0.7 }],
  ])('lands on the new numbers: %s', (_name, compact) => {
    expect(resolveContextTiers({ compact })).toEqual(NEW_TIERS);
    expect(deriveHostBudget(compact)).toMatchObject(NEW_HOSTS);
    const own = withoutShippedPins(compact);
    expect(own.hardCapTokens).toBeUndefined();
    expect(own.contextWindowTokens).toBeUndefined();
    expect(scaleCompactToWindow(compact).stopTokens).toBeUndefined();
  });

  it('runtime and host strip an old pin next to the old set the same way', () => {
    const compact = { ...OLD, hardCapTokens: 185_000 };
    expect(scaleCompactToWindow(compact)).toEqual(withoutShippedPins(compact));
    expect(resolveContextTiers({ compact }).stopTokens).toBe(240_000);
  });

  it('an owner pin of its own value next to the era block is still honoured', () => {
    const compact = { ...ERA, hardCapTokens: 400_000 };
    expect(withoutShippedPins(compact).hardCapTokens).toBe(400_000);
  });
});

describe('the omp threshold never sits above the stop tier', () => {
  it.each([[80_000], [60_000], [30_000]])('owner stop %i', (stopTokens) => {
    const b = deriveHostBudget({ stopTokens });
    expect(b.ompCompactionThresholdTokens).toBeLessThan(stopTokens);
  });
  it('window 100000 keeps host 100000 and omp 83333', () => {
    expect(deriveHostBudget({ contextWindowTokens: 100_000 })).toMatchObject({ autoCompactWindow: 100_000, ompCompactionThresholdTokens: 83_333 });
  });
});
