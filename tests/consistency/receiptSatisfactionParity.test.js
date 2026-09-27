import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// C85 TASK-014 fix round — review finding (BLOCKING): the stop gate's
// evidenceSatisfied (template_project/.claude/ukit/runtime/execution-ledger.mjs)
// re-implements receiptEvidenceSatisfied semantics (src/index/verificationMap.js
// + its verification-map.mjs mirror) with no parity lock. The guard banks
// 'satisfied' findings through the reader copy and the gate consumes them
// through the ledger copy — a silent divergence (a new `|` alternative form, a
// renamed receipt field) would produce a gate the guard can never satisfy.
//
// A shared leaf is not possible: runtime/ must not import index/ (partial
// installs break — the ledger runs with the reader absent), and src/ cannot
// import template_project/ (the canonical ships via npm). So this test pins
// all three implementations to identical behavior over one fixture matrix —
// including the latest-finding-wins revocation rule and the playbookFindings
// bank surviving receipt eviction.

import * as canonical from '../../src/index/verificationMap.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const loadMirror = () => import(
  path.join(root, 'template_project', '.claude', 'ukit', 'index', 'verification-map.mjs')
);
const loadLedger = () => import(
  path.join(root, 'template_project', '.claude', 'ukit', 'runtime', 'execution-ledger.mjs')
);

const TOKENS = [
  'io-case',
  'render-observation|io-case',
  'doc-render',
  'io-case|render-observation|doc-render',
  '',
  '  ',
];

const LEDGERS = [
  {},
  { receipts: [] },
  { receipts: [{ kind: 'verification', success: true, evidence: { class: 'io-case' } }] },
  { receipts: [{ kind: 'verification', success: false, evidence: { class: 'io-case' } }] },
  { receipts: [{ kind: 'verification', success: true }] },
  { receipts: [{ kind: 'write', success: true, evidence: { class: 'render-observation' } }] },
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' }] },
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' }] },
  { receipts: [{ kind: 'playbook-finding', success: false, class: 'io-case', status: 'satisfied' }] },
  // Revocation: satisfied → missing must flip the verdict both directions.
  { receipts: [
    { kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' },
    { kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' },
  ] },
  { receipts: [
    { kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' },
    { kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' },
  ] },
  // Whole-token finding + single-alternative finding both match an anyOf token.
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'render-observation|io-case', status: 'satisfied' }] },
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'render-observation', status: 'satisfied' }] },
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'unrelated', status: 'satisfied' }] },
  { receipts: [{ kind: 'playbook-finding', success: true, status: 'satisfied' }] }, // no class
  // Banked findings survive receipt eviction — and revoke it.
  { receipts: [], playbookFindings: { 'io-case': { status: 'satisfied' } } },
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'satisfied' }],
    playbookFindings: { 'io-case': { status: 'missing' } } },
  { receipts: [{ kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' }],
    playbookFindings: { 'io-case': { status: 'satisfied' } } },
  { playbookFindings: { 'render-observation': { status: 'satisfied' } } },
  // Banked ts ordering: the newest matching entry governs an anyOf token.
  { playbookFindings: {
    'io-case': { status: 'missing', ts: 200 },
    'render-observation': { status: 'satisfied', ts: 100 },
  } },
  { playbookFindings: {
    'io-case': { status: 'satisfied', ts: 200 },
    'render-observation': { status: 'missing', ts: 100 },
  } },
  // Attestation is direct proof — a stale 'missing' finding cannot veto it.
  { receipts: [
    { kind: 'verification', success: true, evidence: { class: 'io-case' } },
    { kind: 'playbook-finding', success: true, class: 'io-case', status: 'missing' },
  ], playbookFindings: { 'io-case': { status: 'missing' } } },
  // Mixed junk must not satisfy or throw.
  { receipts: [null, { kind: 'playbook-finding' }, 'garbage', 42] },
  { receipts: [{ kind: 'verification', success: true, evidence: { class: ' io-case ' } }] },
];

describe('receipt satisfaction parity — canonical ↔ mirror ↔ stop-gate ledger', () => {
  it('all three implementations agree on every token × ledger fixture', async () => {
    const mirror = await loadMirror();
    const ledger = await loadLedger();
    expect(typeof ledger.receiptEvidenceSatisfied)
      .toBe('function');
    for (const token of TOKENS) {
      for (const fixture of LEDGERS) {
        const expected = canonical.receiptEvidenceSatisfied(token, fixture);
        const label = `${JSON.stringify(token)} × ${JSON.stringify(fixture).slice(0, 90)}`;
        expect(mirror.receiptEvidenceSatisfied(token, fixture), `mirror ${label}`)
          .toBe(expected);
        expect(ledger.receiptEvidenceSatisfied(token, fixture), `ledger ${label}`)
          .toBe(expected);
      }
    }
  });
});
