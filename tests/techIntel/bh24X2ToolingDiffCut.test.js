import { describe, expect, it } from 'vitest';
import { diffInventory, projectForModel } from '../../src/core/techIntel/evidence.js';

const side = (exports) => ({ inventory: { exports } });
const names = (n) => Array.from({ length: n }, (_, i) => `handler${String(i).padStart(3, '0')}`);

describe('tech-intel compare with a long diff', () => {
  it('says first that the removed list is cut and how long it really is', () => {
    const { observations } = diffInventory(side(names(80)), side([]));

    expect(observations[0]).toMatchObject({ kind: 'diff-cut', text: expect.stringContaining('removed: only 60 of 80') });
    expect(observations.filter((o) => o.kind === 'diff')).toHaveLength(60);
  });

  it('adds no note when every item is listed', () => {
    const { observations } = diffInventory(side(names(60)), side([]));

    expect(observations.map((o) => o.kind)).toEqual(Array(60).fill('diff'));
  });

  it('keeps the note when a claim narrows the list', () => {
    const { observations } = diffInventory(side(names(80)), side([]));
    const text = projectForModel({ observations }, { claim: 'was handler005 removed' });

    expect(text).toContain('only 60 of 80');
    expect(text).toContain('handler005');
    expect(text).not.toContain('handler006');
  });
});
