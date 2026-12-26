import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

// Inspect the shared phase definition without executing the verifier. The handoff lane must
// run the isolated script after cheap contracts and before core; the verifier must consume it.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const VERIFY = readFileSync(path.join(ROOT, 'scripts', 'release', 'verify-release.mjs'), 'utf8');
const PKG = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8'));

describe('release verifier includes the isolated handoff lane', () => {
  it('declares a Handoff isolated lane step that runs yarn test:handoff', () => {
    expect(VERIFY).toContain("import { npmCacheDir, npmRegistryEnv, releaseSteps } from './release-steps.mjs'");
    expect(VERIFY).toMatch(/const steps = (?:suiteDir \? releaseSteps\.map\(.*\) : )?releaseSteps;/);
    const lane = releaseSteps.find((step) => step.label === 'Handoff isolated lane');
    expect(lane).toMatchObject({ command: 'yarn', args: ['test:handoff'] });
  });

  it('runs the handoff lane before the core suite, after the cheap contracts', () => {
    const handoff = releaseSteps.findIndex((step) => step.label === 'Handoff isolated lane');
    const core = releaseSteps.findIndex((step) => step.label.startsWith('Core test suite'));
    const docContracts = releaseSteps.findIndex((step) => step.label === 'Doc contracts');
    expect(docContracts).toBeGreaterThanOrEqual(0);
    expect(core).toBeGreaterThanOrEqual(0);
    expect(handoff).toBeGreaterThan(docContracts);
    expect(handoff).toBeLessThan(core);
  });

  it('the test:handoff script is the isolated runner, never an in-place install', () => {
    expect(PKG.scripts['test:handoff']).toBe('node ./scripts/test/run-handoff-isolated.mjs');
    expect(PKG.scripts['test:handoff']).not.toMatch(/bin\/ukit install/);
  });
});
