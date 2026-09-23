import { describe, it, expect } from 'vitest';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

// TASK-066 — BUG-C22-25: the omp chain runner gave each .sh child a 4000ms
// budget, but every staged hook needs up to ~10s internally (2000 stdin stage +
// 3000-8000 node deadline). A legally-running FAIL_CLOSED gate was killed
// mid-evaluation (failureKind:'timeout'). The child fallback is now 12000 and
// the ceiling scales with it.

const MODULES = [
  ['installed', path.resolve('.claude/ukit/runtime/hook-chain-budget.mjs')],
  ['template', path.resolve('template_project/.claude/ukit/runtime/hook-chain-budget.mjs')],
];

for (const [label, modPath] of MODULES) {
  describe(`BUG-C22-25 hook chain child budget (${label})`, () => {
    it('child fallback covers stage + max hook deadline + margin', async () => {
      const mod = await import(pathToFileURL(modPath).href);
      const childMs = mod.resolveChainChildBudgetMs({});
      // 2000 stage + 8000 worst-case deadline + margin.
      expect(childMs).toBeGreaterThanOrEqual(10_000);
    });

    it('ceiling still covers 4 chained children plus slack', async () => {
      const mod = await import(pathToFileURL(modPath).href);
      const childMs = mod.resolveChainChildBudgetMs({});
      const ceilingMs = mod.resolveChainCeilingMs({});
      expect(ceilingMs).toBeGreaterThanOrEqual(childMs * 2); // at least 2 children fit
      expect(mod.resolveChainBudgetMs(4, {})).toBeGreaterThanOrEqual(childMs * 4 - 1);
    });

    it('operator overrides still clamp inside [min, max]', async () => {
      const mod = await import(pathToFileURL(modPath).href);
      expect(mod.resolveChainChildBudgetMs({ UKIT_HOOK_CHILD_BUDGET_MS: '999999' })).toBe(60_000);
      expect(mod.resolveChainChildBudgetMs({ UKIT_HOOK_CHILD_BUDGET_MS: 'garbage' })).toBeGreaterThanOrEqual(10_000);
    });
  });
}
