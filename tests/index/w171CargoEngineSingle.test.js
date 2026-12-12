// @test-size small
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

import * as src from '../../src/index/verificationPlan.js';
import * as tpl from '../../template_project/.claude/ukit/index/verification-plan.mjs';

describe('V5-06 cargo dispatch uses the V5-16 engine without duplicating it', () => {
  // supporting V5-06 cargo evidence (not a ledger claim)
  it('the package surface re-exports the single V5-16 cargo engine and holds no logic of its own', () => {
    expect(src.deriveCargoCommands).toBe(tpl.deriveCargoCommands);
    expect(src.deriveVerificationPlan).toBe(tpl.deriveVerificationPlan);
    expect(src.nestedCargoFingerprintEntries).toBe(tpl.nestedCargoFingerprintEntries);
    const body = fs.readFileSync(new URL('../../src/index/verificationPlan.js', import.meta.url), 'utf8')
      .split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
    expect(body).toEqual(["export * from '../../template_project/.claude/ukit/index/verification-plan.mjs';"]);
  });
});
