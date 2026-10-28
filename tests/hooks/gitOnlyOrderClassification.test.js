import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { classifyTaskSemantics as classifySrc, applyTaskSemantics } from '../../src/core/executionContracts.js';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import { foldOperationEvidence, operationEvidenceStatus } from '../../template_project/.claude/ukit/runtime/operation-evidence.mjs';

// Git-ONLY classification (native receipts): "Commit changes and push" (bare verbs, no `git `
// prefix, English or Vietnamese loanwords) ordered a native Git operation, but gitOperation in
// the canonical classifier only matched `git <verb>` / `push to origin`, so the request fell
// through to CODE_IMPLEMENTATION (write-evidence debt) and operationGoal stayed undefined —
// which makes bashOperationReceipt return null, so REAL native git commit/push proof was
// ignored and the gate could never close on the operation the owner actually ordered.
// Reproduction of the reported phrases; historical incident attribution is out of scope here.
// Guards kept: "push back" (negotiation), negated git push, prohibition lists, push to origin.
const both = (promptText) => [classifySrc({ promptText }), classifyInstalled({ promptText })];
const goalOf = (semantic) => semantic.operationGoal
  && { domain: semantic.operationGoal.domain, requiredTargets: [...semantic.operationGoal.requiredTargets] };

const GIT_ONLY_MATRIX = [
  ['bare imperative commit and push', 'Commit changes and push'],
  ['vietnamese loanword commit/push', 'commit va push code len remote'],
  ['polite bare order', 'hay commit va push'],
  ['bare commit with docs object', 'Commit and push the documentation updates'],
];

describe('Git-only orders route OPERATIONAL git-integrity (canonical + installed agree)', () => {
  it.each(GIT_ONLY_MATRIX)('%s', (_n, prompt) => {
    for (const c of both(prompt)) {
      expect(c.taskKind, prompt).toBe('OPERATIONAL');
      expect(goalOf(c), prompt).toEqual({ domain: 'git-integrity', requiredTargets: expect.arrayContaining(['commit', 'push']) });
      expect(applyTaskSemantics({ completionEvidence: ['write-evidence', 'verification-evidence'] }, c).completionEvidence, prompt)
        .toEqual(['operation-verification']);
    }
  });
  it('a fix order followed by a bare commit/push stays MIXED with the git operation goal', () => {
    for (const c of both('Fix src/a.js then commit and push')) {
      expect(c.taskKind).toBe('MIXED');
      expect(goalOf(c)).toEqual({ domain: 'git-integrity', requiredTargets: expect.arrayContaining(['commit', 'push']) });
    }
  });
  it('a new explicit order after a prohibition list keeps native obligations', () => {
    for (const c of both('No CI, commit, push. Now commit the docs and push')) {
      expect(c.operationGoal?.requiredTargets).toEqual(expect.arrayContaining(['commit', 'push']));
    }
  });
  it('a push-to-origin order keeps its named push target', () => {
    for (const c of both('push to origin main')) {
      expect(c.taskKind).toBe('OPERATIONAL');
      expect(goalOf(c)).toEqual({ domain: 'git-integrity', requiredTargets: expect.arrayContaining(['push']) });
    }
  });
});

describe('guards: descriptions, negations and prohibitions never become git orders', () => {
  it.each([
    ['push back is negotiation', 'Review PR and push back on the design'],
    ['negated git push after a fix', 'Sửa src/a.js. Không git push.'],
    ['prohibition list with bare verbs', 'Forbidden: commit, push.'],
    ['historical prohibition list', 'The original task explicitly prohibited commit, push, tag, release and npm publish.'],
    ['no-list includes CI and Git', '* No CI, commit, push, tag, npm publish or release.'],
    // A bare conjunction does not revoke a prohibition; require an explicit new order.
    ['ambiguous comma keeps prohibition', 'No commit, push the docs'],
    ['ambiguous conjunction keeps prohibition', 'No push and commit the docs now'],
  ])('%s stays without a git operation goal', (_n, prompt) => {
    for (const c of both(prompt)) expect(c.operationGoal, prompt).toBeUndefined();
  });
});

// The classifier goal must BIND the native git proof: goal → bashOperationReceipt → fold →
// operationEvidenceStatus (remote parity). This is the receipt half of the bug: with no
// operationGoal, bashOperationReceipt returned null and real native git evidence was ignored.
describe('classifier goal binds native git mutation + remote postcondition', () => {
  const SHA = 'a'.repeat(40);
  const ctx = { sessionId: 's1', harness: 'claude' };
  const base = { taskInstanceId: 't1', sessionKey: 's1' };
  const ls = [`git ls-remote origin refs/heads/main`, `${SHA}\trefs/heads/main\n`, true];
  const completeOn = (prompt, steps, auth = { head: SHA, branch: 'main', remote: 'origin', clean: true }) => {
    const goal = classifyInstalled({ promptText: prompt }).operationGoal;
    const scoped = { ...goal, scope: 'session:s1' };
    let bank = {}; let sequence = 0;
    const ledger = { ...base, operationBank: bank, gitAuthority: auth };
    for (const [command, response, ok = true] of steps) {
      const r = bashOperationReceipt(command, response, ok, goal, ctx);
      if (!r) continue;
      sequence += 1;
      bank = foldOperationEvidence(bank, { ...r, ...base, toolUseId: `u${sequence}`, sequence }, { ...ledger, operationBank: bank });
      ledger.operationBank = bank;
    }
    return operationEvidenceStatus(scoped, ledger);
  };
  it('bare commit+push order: native unmasked commit, push and ls-remote == HEAD, clean tree → complete', () => {
    expect(completeOn('Commit changes and push', [
      ['git commit -qm docs update', '[main abc] docs update'],
      ['git push -q origin main', ''],
      ls,
    ])).toMatchObject({ complete: true, operationProof: 'remote-parity' });
  });
  it('a masked commit/push exit cannot be closed by remote parity alone', () => {
    // Owner-strict: a masked chained/piped exit (`;` chain / pipe without pipefail) never proves
    // the mutation, even when a later ls-remote observation matches live HEAD — parity recovers
    // only after a successful UNMASKED retry (operationEvidenceStatus proof-success requirement).
    expect(completeOn('Commit changes and push', [
      ['git commit -qm docs update && git push -q origin main; echo done', 'done'],
      ls,
    ]).complete).toBe(false);
  });
  it('the same native proof cannot close the goal when the remote disagrees with live HEAD', () => {
    expect(completeOn('Commit changes and push', [
      ['git commit -qm docs update', 'ok'],
      ['git push -q origin main', ''],
      [`git ls-remote origin refs/heads/main`, `${'b'.repeat(40)}\trefs/heads/main\n`, true],
    ]).complete).toBe(false);
  });
  it('without the fix the goal is absent, so real native git proof minted no receipt at all', () => {
    // Pin the receipt-level contract the classifier regression would silently break:
    // the goal (not the receipt regex) is what admits native git evidence.
    const goal = classifyInstalled({ promptText: 'git commit and git push origin main' }).operationGoal;
    expect(goal).toMatchObject({ domain: 'git-integrity' });
    expect(bashOperationReceipt('git push -q origin main', '', true, goal, ctx))
      .toMatchObject({ success: true, operation: { domain: 'git-integrity', role: 'mutation', target: 'push' } });
  });
});

// Real-hook parity for the FS-01 B5 span tail: the embedded classifier copy inside skill-router.sh
// ports the same output-span neutralization + tail check, so a deliverable span followed by a git
// order classifies MIXED (write obligations kept) — never git-only OPERATIONAL — while a
// deliverable-only audit output stays READ_ONLY.
describe('embedded hook classifier keeps B5 write obligations (real hook run)', () => {
  let root;
  const state = () => JSON.parse(fs.readFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const route = (prompt) => spawnSync('bash', [path.join(root, '.claude/hooks/skill-router.sh')], {
    cwd: root,
    env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: path.join(root, '.home-empty'), USERPROFILE: path.join(root, '.home-empty') },
    input: JSON.stringify({ session_id: 'B5', prompt }), encoding: 'utf8', timeout: 60000,
  });
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b5hook-'));
    fs.cpSync(path.resolve('template_project/.claude'), path.join(root, '.claude'), { recursive: true });
    fs.mkdirSync(path.join(root, '.home-empty'), { recursive: true });
    fs.writeFileSync(path.join(root, 'README.md'), 'x\n');
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it.each([
    ['deliverable span + git order stays MIXED', 'Audit repo. Output: fix lists\ncommit the changes', 'MIXED'],
    ['deliverable-only audit output stays READ_ONLY', 'Audit repo. Output: fix lists', 'READ_ONLY'],
  ])('%s', (_n, prompt, expected) => {
    route(prompt);
    expect(state().routeSummary?.executionContract?.taskKind).toBe(expected);
    if (expected === 'MIXED') expect(state().routeSummary.executionContract.operationGoal?.domain).toBe('git-integrity');
  });
});
