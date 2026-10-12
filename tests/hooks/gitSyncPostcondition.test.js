import { describe, it, expect } from 'vitest';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { foldOperationEvidence, operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

// A commit+push run inside a masked (heredoc / `;` / pipe) chain mints a failed, exit-unproven mutation
// receipt. A LATER standalone whole-tree `git status -sb` that shows a clean, in-sync branch is an independent
// postcondition observation and must discharge the git-integrity goal; nothing weaker may.
const goal = { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: ['commit', 'push'] };
const ctx = { sessionId: 's1', harness: 'claude' };
const base = { taskInstanceId: 't1', sessionKey: 's1' };
const goalWithScope = { ...goal, scope: 'session:s1' };

function ledgerFrom(steps) {
  let bank = {}; let sequence = 0;
  const ledger = { ...base, operationBank: bank };
  for (const [command, response, ok = true] of steps) {
    const r = bashOperationReceipt(command, response, ok, goal, ctx);
    if (!r) continue;
    sequence += 1;
    bank = foldOperationEvidence(bank, { ...r, ...base, toolUseId: `u${sequence}`, sequence }, { ...ledger, operationBank: bank });
    ledger.operationBank = bank;
  }
  return ledger;
}
const MASKED_SHIP = ['git add -A && git commit -qm x && git push -q origin main; npm publish --dry-run | tail -3', '', true];
const status = (out) => ['git status -sb', out, true];

describe('git-integrity synced-state postcondition', () => {
  it('masked ship alone stays incomplete', () => {
    expect(operationEvidenceStatus(goalWithScope, ledgerFrom([MASKED_SHIP])).complete).toBe(false);
  });
  it('masked ship + later standalone clean in-sync status → complete', () => {
    const l = ledgerFrom([MASKED_SHIP, status('## main...origin/main\n')]);
    expect(operationEvidenceStatus(goalWithScope, l)).toMatchObject({ complete: true, operationProof: 'synced-state' });
  });
  it.each([
    ['ahead of remote', '## main...origin/main [ahead 1]\n'],
    ['behind remote', '## main...origin/main [behind 2]\n'],
    ['dirty tree', '## main...origin/main\n M src/a.js\n'],
    ['no upstream', '## main\n'],
    ['gone upstream', '## main...origin/main [gone]\n'],
    ['empty output', ''],
  ])('%s → still incomplete', (_n, out) => {
    expect(operationEvidenceStatus(goalWithScope, ledgerFrom([MASKED_SHIP, status(out)])).complete).toBe(false);
  });
  it('a piped status is masked and never trusted', () => {
    const l = ledgerFrom([MASKED_SHIP, ['git status -sb | cat', '## main...origin/main\n', true]]);
    expect(operationEvidenceStatus(goalWithScope, l).complete).toBe(false);
  });
  it('status observed BEFORE a later mutation attempt does not cover it', () => {
    const l = ledgerFrom([status('## main...origin/main\n'), MASKED_SHIP]);
    expect(operationEvidenceStatus(goalWithScope, l).complete).toBe(false);
  });
  it('another task does not inherit the observation', () => {
    const l = ledgerFrom([MASKED_SHIP, status('## main...origin/main\n')]);
    expect(operationEvidenceStatus(goalWithScope, { ...l, taskInstanceId: 't2' }).complete).toBe(false);
  });
  it('a failed transport never counts', () => {
    const l = ledgerFrom([MASKED_SHIP, ['git status -sb', '## main...origin/main\n', false]]);
    expect(operationEvidenceStatus(goalWithScope, l).complete).toBe(false);
  });
});
