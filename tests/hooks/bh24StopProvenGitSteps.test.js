import { describe, expect, it } from 'vitest';
import { classifyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';
import { beyondProvenGit, restsOnOneOrder } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';

describe('order parts already proven by git', () => {
  it('leaves only what git cannot prove', () => {
    const both = ['commit', 'push'];
    for (const all of ['commit and push', 'commit rồi push', 'commit và push', 'commit, then push']) expect(beyondProvenGit(all, both)).toBe('');
    expect(beyondProvenGit('fix the constant in src/a.js then commit', ['commit'])).toBe('fix the constant in src/a.js');
    expect(restsOnOneOrder([beyondProvenGit('fix the constant in src/a.js then commit', ['commit'])])).toBe(true);
    expect(beyondProvenGit('rebase and push', ['push'])).toBe('rebase');
    expect(beyondProvenGit('commit and push', ['commit'])).toBe('commit and push');
    expect(beyondProvenGit('commit and email the team', ['commit'])).toBe('commit and email the team');
    expect(beyondProvenGit('commit and push', undefined)).toBe('commit and push');
  });

  it.each([
    'commit lên github', 'commit code lên github giúp em', 'commit to origin', 'commit the changes to github', 'commit code lên origin main',
    'commit and push to main', 'commit to main', 'commit rồi push lên main', 'commit and push to origin main',
    'commit, then push to origin', 'commit and push to github', 'commit rồi đẩy lên origin',
  ])('keeps "%s": nothing proves that destination', (order) => {
    expect(beyondProvenGit(order, order.includes('push') ? ['commit', 'push'] : ['commit'])).not.toBe('');
  });

  it.each(['commit, push', 'commit and push please', 'commit the current changes and push'])('leaves nothing of "%s"', (order) => {
    expect(beyondProvenGit(order, ['commit', 'push'])).toBe('');
  });
});

describe('a push ordered in Vietnamese', () => {
  const verbs = (promptText) => [...(classifyTaskSemantics({ promptText }).operationGoal?.requiredTargets ?? [])].sort();
  it('is required when it directly follows the commit', () => {
    expect(verbs('commit rồi đẩy lên origin')).toEqual(['commit', 'push']);
  });
  it.each(['commit, đẩy lên github sau', 'commit nếu đã đẩy lên origin', 'commit thôi, chưa đẩy lên origin'])('is not read out of "%s"', (order) => {
    expect(verbs(order)).toEqual(['commit']);
  });
});
