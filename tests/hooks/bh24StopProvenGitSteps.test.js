import { describe, expect, it } from 'vitest';
import { beyondProvenGit, restsOnOneOrder } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

describe('order parts already proven by git', () => {
  it('leaves only what git cannot prove', () => {
    const both = ['commit', 'push'];
    for (const all of ['commit and push', 'commit rồi push', 'commit và push', 'commit, then push to origin main']) expect(beyondProvenGit(all, both)).toBe('');
    expect(beyondProvenGit('fix the constant in src/a.js then commit', ['commit'])).toBe('fix the constant in src/a.js');
    expect(restsOnOneOrder([beyondProvenGit('fix the constant in src/a.js then commit', ['commit'])])).toBe(true);
    expect(beyondProvenGit('rebase and push', ['push'])).toBe('rebase');
    expect(beyondProvenGit('commit and push', ['commit'])).toBe('commit and push');
    expect(beyondProvenGit('commit and email the team', ['commit'])).toBe('commit and email the team');
    expect(beyondProvenGit('commit and push', undefined)).toBe('commit and push');
  });

  it.each(['commit, push', 'commit and push please', 'commit the current changes and push', 'commit rồi đẩy lên origin'])('leaves nothing of "%s"', (order) => {
    expect(beyondProvenGit(order, ['commit', 'push'])).toBe('');
  });
});
