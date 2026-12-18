import { describe, it, expect } from 'vitest';

// Opt-in: needs npm registry reads. Run with UKIT_E2E_NETWORK=1.
const enabled = process.env.UKIT_E2E_NETWORK === '1';

describe.skipIf(!enabled)('real published v3 -> candidate via old CLI `ukit update`', () => {
  it('upgrades in place, preserves owner files, doctor clean, idempotent', async () => {
    const { runRealV3Upgrade } = await import('../../scripts/e2e/real-v3-upgrade.mjs');
    const lines = [];
    const result = await runRealV3Upgrade({ log: (l) => lines.push(l) });
    const failed = result.checks.filter((c) => !c.ok);
    expect(failed, lines.join('\n')).toEqual([]);
  }, 900000);
});
