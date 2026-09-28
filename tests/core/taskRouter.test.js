import { describe, it, expect } from 'vitest';

import { routeTask, ROUTER_MODES } from '../../src/core/codeintel/router.js';
import { buildDefaultRuntimeConfig } from '../../src/core/runtimeConfig.js';

describe('task router v1 (SPEC §6)', () => {
  it('exposes a frozen ROUTER_MODES list covering all SPEC modes', () => {
    expect(Object.isFrozen(ROUTER_MODES)).toBe(true);
    for (const mode of ['none', 'peek', 'targeted', 'explore', 'impact', 'deep_flow', 'analogy']) {
      expect(ROUTER_MODES).toContain(mode);
    }
  });

  it('routes trivial prompts to none, error prompts to impact, open-ended prompts to explore', () => {
    const trivial = routeTask({ prompt: 'fix typo in README label' });
    expect(trivial.mode).toBe('none');
    expect(trivial.reasons.length).toBeGreaterThan(0);

    const withError = routeTask({
      prompt: 'TypeError: x is not a function in store.js',
      hasError: true,
    });
    expect(withError.mode).toBe('impact');
    expect(withError.reasons.length).toBeGreaterThan(0);

    const open = routeTask({ prompt: 'where is auth handled?' });
    expect(open.mode).toBe('explore');
    expect(open.reasons.length).toBeGreaterThan(0);
  });

  it('flags.mode forced mode overrides everything', () => {
    const forced = routeTask({ prompt: 'fix typo in README label', flags: { mode: 'peek' } });
    expect(forced.mode).toBe('peek');
    expect(forced.budget).toBeGreaterThan(0);
    expect(forced.reasons.length).toBeGreaterThan(0);
  });

  it('unknown forced mode falls back to explore gracefully', () => {
    const result = routeTask({ prompt: 'fix typo in README label', flags: { mode: 'bogus' } });
    expect(result.mode).toBe('explore');
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it('empty prompt never crashes and falls back to explore', () => {
    const result = routeTask({ prompt: '' });
    expect(result.mode).toBe('explore');
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it('none result carries budget 0', () => {
    const result = routeTask({ prompt: 'fix typo in README label' });
    expect(result.mode).toBe('none');
    expect(result.budget).toBe(0);
  });

  it('respects configured codeIntel.budgets for targeted mode', () => {
    const config = buildDefaultRuntimeConfig({
      codeIntel: { budgets: { targeted: 4321 } },
    });
    const result = routeTask(
      { prompt: 'update handler in src/core/router.js', filesHinted: ['src/core/router.js'] },
      { config },
    );
    expect(result.mode).toBe('targeted');
    expect(result.budget).toBe(4321);
  });
  // C92-F-09: "like" as a filler verb/preposition is not a similarity signal.
  it('"like" as an ordinary verb does not route to analogy', () => {
    for (const prompt of [
      'I would like to add a retry helper',
      'we like the current behaviour, keep it',
      'Id like you to document the runtime',
    ]) {
      const result = routeTask({ prompt });
      expect(result.mode).not.toBe('analogy');
    }
    const polite = routeTask({ prompt: 'I would like to add a retry helper' });
    expect(polite.mode).toBe('explore');
  });

  // Explicit similarity wording must still reach the analogy lane — narrowing
  // "like" must not narrow "similar to" / "same as" / real analogies.
  it('explicit similarity wording still routes to analogy', () => {
    for (const prompt of [
      'find something similar to the retriever',
      'same as the memory lane',
      'show me something like the retriever',
      'behaves like the old parser',
    ]) {
      const result = routeTask({ prompt });
      expect(result.mode).toBe('analogy');
      expect(result.budget).toBe(4000); // DEFAULT_BUDGETS.analogy
    }
  });
});
