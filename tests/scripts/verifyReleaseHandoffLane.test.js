import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// verify-release.mjs runs its gate at import time and exports nothing, so the lane's wiring is
// asserted against its source: the handoff lane must be a release step that runs the isolated
// `test:handoff` script, sit before the heavy core suite, and the script must stay isolated.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFY = readFileSync(path.join(ROOT, 'scripts', 'release', 'verify-release.mjs'), 'utf8');
const PKG = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

describe('release verifier includes the isolated handoff lane', () => {
  it('declares a Handoff isolated lane step that runs yarn test:handoff', () => {
    expect(VERIFY).toMatch(/label:\s*'Handoff isolated lane'/);
    const block = VERIFY.match(/label:\s*'Handoff isolated lane'[\s\S]*?\},/);
    expect(block).not.toBeNull();
    expect(block[0]).toMatch(/command:\s*'yarn'/);
    expect(block[0]).toMatch(/args:\s*\['test:handoff'\]/);
  });

  it('runs the handoff lane before the core suite, after the cheap contracts', () => {
    const handoff = VERIFY.indexOf("label: 'Handoff isolated lane'");
    const core = VERIFY.indexOf("label: 'Core test suite'");
    const docContracts = VERIFY.indexOf("label: 'Doc contracts'");
    expect(handoff).toBeGreaterThan(docContracts);
    expect(handoff).toBeLessThan(core);
  });

  it('the test:handoff script is the isolated runner, never an in-place install', () => {
    expect(PKG.scripts['test:handoff']).toBe('node ./scripts/test/run-handoff-isolated.mjs');
    expect(PKG.scripts['test:handoff']).not.toMatch(/bin\/ukit install/);
  });
});
