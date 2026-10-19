import { describe, it, expect } from 'vitest';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { foldOperationEvidence, operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

// Unit level (pure evaluator). A masked commit+push mints a failed, exit-unproven mutation receipt. It is only
// discharged by an AUTHORITATIVE remote observation (`git ls-remote`) equal to live HEAD on the tracking remote
// with a clean tree (gate-time `gitAuthority`). `git status -sb` (local tracking ref) is never proof.
// The full hook-chain behavior lives in completionClosure.test.js.
const goal = { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify', requiredTargets: ['commit', 'push'] };
const ctx = { sessionId: 's1', harness: 'claude' };
const base = { taskInstanceId: 't1', sessionKey: 's1' };
const goalWithScope = { ...goal, scope: 'session:s1' };
const SHA = 'a'.repeat(40);
const auth = { head: SHA, branch: 'main', remote: 'origin', clean: true };

function ledgerFrom(steps, gitAuthority = auth) {
  let bank = {}; let sequence = 0;
  const ledger = { ...base, operationBank: bank, gitAuthority };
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
const ls = (sha = SHA, ref = 'refs/heads/main', remote = 'origin') => [`git ls-remote ${remote} ${ref}`, `${sha}\t${ref}\n`, true];
const done = (steps, a) => operationEvidenceStatus(goalWithScope, ledgerFrom(steps, a));

describe('local Git integration postcondition', () => {
  const localGoal = { ...goal, requiredTargets: ['commit'], check: 'diff-check' };
  const local = (steps) => {
    let ledger = { ...base, operationBank: {} };
    steps.forEach(([command, response, success = true], i) => {
      const receipt = bashOperationReceipt(command, response, success, localGoal, ctx);
      if (receipt) ledger.operationBank = foldOperationEvidence(ledger.operationBank,
        { ...receipt, ...base, toolUseId: `local-${i}`, sequence: i + 1 }, ledger);
    });
    return operationEvidenceStatus({ ...localGoal, scope: 'session:s1' }, ledger);
  };
  it('recognizes native git diff --check after a successful local commit', () => {
    expect(local([['git commit -m integration', '[main abc1234] integration'], ['git diff --check', '']]))
      .toMatchObject({ complete: true, operationProof: 'executed-and-verified' });
  });
  it.each([
    [['git commit -m integration', 'failed', false], ['git diff --check', '']],
    [['git commit -m integration', 'ok']],
    [['git commit -m integration', 'ok'], ['git diff --check | cat', '']],
    [['git commit -m integration; echo ok', 'ok'], ['git diff --check', '']],
    [['git commit -m integration', 'ok'], ['git diff --check', 'whitespace error', false]],
  ])('missing, masked or failed native evidence stays incomplete: %j', (...steps) => {
    expect(local(steps).complete).toBe(false);
  });
});

describe('git-integrity remote-parity postcondition', () => {
  it('masked ship alone stays incomplete', () => expect(done([MASKED_SHIP]).complete).toBe(false));
  it('masked ship + ls-remote == HEAD, clean tree → complete', () =>
    expect(done([MASKED_SHIP, ls()])).toMatchObject({ complete: true, operationProof: 'remote-parity' }));
  it('git status -sb is never remote proof', () =>
    expect(done([MASKED_SHIP, ['git status -sb', '## main...origin/main\n', true]]).complete).toBe(false));
  it.each([
    ['remote behind HEAD', [MASKED_SHIP, ls('b'.repeat(40))], auth],
    ['dirty tree', [MASKED_SHIP, ls()], { ...auth, clean: false }],
    ['wrong remote', [MASKED_SHIP, ls(SHA, 'refs/heads/main', 'other')], auth],
    ['wrong branch', [MASKED_SHIP, ls(SHA, 'refs/heads/dev')], auth],
    ['no gate-time authority', [MASKED_SHIP, ls()], null],
    ['piped ls-remote', [MASKED_SHIP, [`git ls-remote origin refs/heads/main | cat`, `${SHA}\trefs/heads/main\n`, true]], auth],
    ['failed transport', [MASKED_SHIP, [`git ls-remote origin refs/heads/main`, `${SHA}\trefs/heads/main\n`, false]], auth],
    ['empty output', [MASKED_SHIP, ['git ls-remote origin refs/heads/main', '', true]], auth],
    ['observed BEFORE the mutation attempt', [ls(), MASKED_SHIP], auth],
  ])('%s → incomplete', (_n, steps, a) => expect(done(steps, a).complete).toBe(false));
  it.each([
    ['compound with unrelated stdout', 'git rev-parse HEAD && git status --porcelain && npm view x version', `${SHA}\n1.2.3\n`],
    ['masked status', 'git status --porcelain; echo done', ' M a\ndone\n'],
    ['transport-failed ls-remote', 'git ls-remote origin refs/heads/main', ''],
  ])('%s mints no state receipt, so it cannot overwrite valid proof', (n, cmd, out) => {
    const transport = !n.startsWith('transport-failed');
    expect(bashOperationReceipt(cmd, out, transport, goal, ctx)).toBeNull();
    expect(done([MASKED_SHIP, ls(), [cmd, out, transport]])).toMatchObject({ complete: true, operationProof: 'remote-parity' });
  });
  it('a standalone dirty status still overrides earlier success', () =>
    expect(done([MASKED_SHIP, ls(), ['git status --porcelain', ' M a\n', true]]).complete).toBe(false));
  it('another task does not inherit the observation', () =>
    expect(operationEvidenceStatus(goalWithScope, { ...ledgerFrom([MASKED_SHIP, ls()]), taskInstanceId: 't2' }).complete).toBe(false));
  it('does not cover non commit/push goals', () => {
    const g = { ...goalWithScope, requiredTargets: ['reset'] };
    expect(operationEvidenceStatus(g, ledgerFrom([MASKED_SHIP, ls()])).complete).toBe(false);
  });
});
