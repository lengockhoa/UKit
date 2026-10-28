import { describe, it, expect } from 'vitest';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { foldOperationEvidence, operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

// PRIVATE publication evidence must survive the real sequence ls-remote -> gh repo view -> clean status
// (each a separate state receipt under the same key), be invalidated by a later failed/public/wrong-repo
// observation or by a later mutation, and never be inherited by another task or session.
const SHA = 'a'.repeat(40);
const GOAL = { domain: 'git-integrity', target: null, desiredState: 'verified', completionSemantics: 'execute-and-verify',
  requiredTargets: ['commit', 'push'], visibility: 'PRIVATE' };
const LS = ['git ls-remote origin refs/heads/main', `${SHA}\trefs/heads/main\n`, true];
const GH = (over = {}) => ['gh repo view owner/repo --json url,visibility',
  JSON.stringify({ url: 'https://github.com/owner/repo', visibility: 'PRIVATE', ...over.body }), over.ok ?? true];
const STATUS_CLEAN = ['git status --porcelain', '', true];
const COMMIT = ['git commit -m docs', '', true];
const PUSH = ['git push origin main', '', true];

function ledgerFor(task = 't', session = 's') {
  return { taskInstanceId: task, sessionKey: session, operationBank: {},
    gitAuthority: { head: SHA, branch: 'main', remote: 'origin', remoteUrl: 'git@github.com:owner/repo.git', clean: true } };
}

// Applies receipts in order; each gets its own toolUseId/sequence, scoped to the given task/session.
function apply(ledger, steps, { task = 't', session = 's', startSeq = 1 } = {}) {
  steps.forEach(([cmd, output, success], i) => {
    const r = bashOperationReceipt(cmd, output, success, GOAL, { sessionId: session, harness: 'claude' });
    if (r) {
      ledger.operationBank = foldOperationEvidence(ledger.operationBank,
        { ...r, taskInstanceId: task, sessionKey: session, toolUseId: `u${startSeq + i}`, sequence: startSeq + i }, ledger);
    }
  });
  return ledger;
}
const statusOf = (ledger, session = 's') => operationEvidenceStatus({ ...GOAL, scope: `session:${session}` }, ledger);

describe('PRIVATE evidence carryover (ls-remote -> gh PRIVATE -> clean status)', () => {
  it('retains BOTH the remote-parity and the gh PRIVATE observation across a later clean status', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), STATUS_CLEAN]);
    const op = Object.values(ledger.operationBank).map((e) => e.state?.operation).find((o) => o?.github);
    expect(op.remoteSync).toMatchObject({ sha: SHA, ref: 'refs/heads/main' });
    expect(op.github).toMatchObject({ visibility: 'PRIVATE', url: 'https://github.com/owner/repo' });
    expect(statusOf(ledger)).toEqual({ complete: true, operationProof: 'remote-parity' });
  });

  it('a later failed gh observation invalidates the earlier PRIVATE proof', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), GH({ ok: false }), STATUS_CLEAN]);
    expect(statusOf(ledger).complete).toBe(false);
  });

  it('a later dirty status invalidates PRIVATE carryover until visibility is reobserved', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), ['git status --porcelain', ' M docs/note.md', true], STATUS_CLEAN]);
    expect(statusOf(ledger).complete).toBe(false);
  });

  it('failed Git-state transport does not replace authoritative state, unlike failed gh visibility', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), ['git status --porcelain', '', false], STATUS_CLEAN]);
    expect(statusOf(ledger).complete).toBe(true);
  });

  it('a later PUBLIC observation invalidates the earlier PRIVATE proof', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), GH({ body: { visibility: 'PUBLIC' } }), STATUS_CLEAN]);
    expect(statusOf(ledger).complete).toBe(false);
  });

  it('a later wrong-repo observation invalidates the earlier PRIVATE proof', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), GH({ body: { url: 'https://github.com/other/repo' } }), STATUS_CLEAN]);
    expect(statusOf(ledger).complete).toBe(false);
  });

  it('a later mutation stales the earlier gh PRIVATE observation (no carryover past a mutation)', () => {
    const ledger = apply(ledgerFor(), [COMMIT, PUSH, LS, GH(), COMMIT, LS, STATUS_CLEAN]);
    const op = Object.values(ledger.operationBank).map((e) => e.state?.operation).find((o) => o?.remoteSync);
    expect(op.github).toBeUndefined();
    expect(statusOf(ledger).complete).toBe(false);
  });

  it('a foreign task never inherits the gh PRIVATE proof', () => {
    const ledger = apply(ledgerFor('t'), [COMMIT, PUSH, LS, GH(), STATUS_CLEAN]);
    const foreign = { ...ledger, taskInstanceId: 'other-task' };
    expect(statusOf(foreign).complete).toBe(false);
  });

  it('a foreign session never inherits the gh PRIVATE proof', () => {
    const ledger = apply(ledgerFor('t', 's'), [COMMIT, PUSH, LS, GH(), STATUS_CLEAN]);
    const foreign = { ...ledger, sessionKey: 'other-session' };
    expect(operationEvidenceStatus({ ...GOAL, scope: 'session:other-session' }, foreign).complete).toBe(false);
  });
});
