// @test-size small
// Proves the device/compute, CI-concurrency and service-restart policy proofs are all present and cited together by exact title
// (each behaviour is exercised in its own suite; this file fails if any of the three is renamed or removed). Cases: 1.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

const TITLES = [
  ['../../ci/w67ManualCiCompute.test.js', 'an operator maxJobs constraint is enforced by the guard and the entitlement share is reported'],
  ['../../release/w108VerifierClaims.test.js', 'lower concurrency is chosen on external load or low free memory and never exceeds the requested cap'],
  ['../../mission/w161OperatorAuthority.test.js', 'a restart of a service the owner did not name is attributed to (other), never to a required target'],
];

describe('device, service, CI and compute policy proofs', () => {
  it('[V5-04:164] the compute cap, the load-aware concurrency choice and the owner-named service restart policy each keep a real test', () => {
    for (const [rel, title] of TITLES) {
      const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
      expect(src, `${rel} lost "${title}"`).toContain(`it('${title}'`);
    }
  });
});
