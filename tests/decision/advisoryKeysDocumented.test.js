// V5-03: every advisory-only decision key is explained in the spec (section 10.1) and nothing but
// the intent-kind key is applied. 3 cases (unit budget).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { DECISION_REGISTRY } from '../../src/decision/registry.js';

const spec = fs.readFileSync(path.resolve(import.meta.dirname, '../../docs/pstack/UNIC_DECISION_SPEC.md'), 'utf8');
const advisory = DECISION_REGISTRY.filter((e) => e.applyClass === 'advisory');

describe('advisory-only keys are documented', () => {
  it('spec 10.1 lists every advisory key with its registry reason', () => {
    const section = spec.slice(spec.indexOf('### 10.1'), spec.indexOf('## 11.'));
    expect(advisory.length).toBeGreaterThan(0);
    for (const e of advisory) {
      expect(section).toContain(`\`${e.decisionKey}\``);
      expect(section).toContain(e.advisoryReason.replace(/\|/g, '/'));
    }
  });
  it('spec 10.1 names the single apply key and no advisory key is apply', () => {
    const applied = DECISION_REGISTRY.filter((e) => e.applyClass === 'apply').map((e) => e.decisionKey);
    expect(applied).toEqual(['route.intent-kind.v1']);
    expect(spec).toContain('Exactly one key is `apply` (`route.intent-kind.v1`');
  });
  it('spec 10.1 states advisory never overrides STOP, permissions, safety or release gates', () => {
    expect(spec).toMatch(/never overrides STOP, permissions, safety or release gates/);
  });
});
