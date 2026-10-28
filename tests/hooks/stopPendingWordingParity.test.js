import { describe, it, expect } from 'vitest';
import fs from 'node:fs';

// Round4 (OMP pending wording/capacity): the OMP bridge and the Claude/Codex coordinator must tell the
// same truth when a duplicate Stop finds an evaluation still owned elsewhere — pending OR capacity/lock
// unavailable, never "completion verified".
const read = (p) => fs.readFileSync(p, 'utf8');
const SENTENCE = 'Stop evaluation ownership is pending or unavailable (duplicate, claim capacity, or lock contention). No evaluator was admitted and no completion has been verified; a subsequent Stop can recheck ownership.';

describe('pending Stop ownership wording parity', () => {
  it.each([
    'template_project/.claude/ukit/runtime/stop-coordinator.mjs',
    'template_project/.omp/hooks/pre/ukit-bridge.js',
  ])('%s carries the shared capacity-aware sentence', (file) => {
    expect(read(file)).toContain(SENTENCE);
  });
  it('the OMP bridge no longer claims only a "preceding evaluation" is pending', () => {
    expect(read('template_project/.omp/hooks/pre/ukit-bridge.js')).not.toContain('the preceding Stop evaluation is still pending');
  });
});
