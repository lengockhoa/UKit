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
