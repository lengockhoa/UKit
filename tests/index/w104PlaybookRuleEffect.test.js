// @test-size medium
// V5-03 wave-10: a selected Playbook rule observably changes the completion check, and the trace names the rule it applied.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolvePlaybookRoute } from '../../template_project/.claude/ukit/index/playbook-registry.mjs';
import { buildPlaybookTrace, evaluateCompletion, playbookTraceMissingSteps, formatPlaybookTrace } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

let home; let project;
beforeAll(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w104-home-'));
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w104-proj-'));
});
afterAll(() => { fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(project, { recursive: true, force: true }); });

const route = (promptText, executionMode) => resolvePlaybookRoute({ promptText, executionMode, projectRoot: project, homeDir: home });
const receipts = [
  { ts: 1, kind: 'write', success: true, toolName: 'Edit', file: 'src/a.js' },
  { ts: 2, kind: 'verification', success: true, toolName: 'Bash', command: 'yarn test' },
];
const stop = (playbookId, ledgerReceipts = receipts) => evaluateCompletion({
  state: {
    requestKey: 'r1', routingContext: { lastExplicitUserPromptText: 'fix the pay bug' },
    routeSummary: { executionMode: 'local-fix', playbookId, executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] } },
  },
  ledger: { requestKey: 'r1', playbookId, writeAttempted: true, writeSucceeded: true, verificationAttempted: true, verificationSucceeded: true, receipts: ledgerReceipts },
});

describe('the selected rule changes the check and is traced', () => {
  // V5-03 #321 #323 #345
  it('the same docs-only edit plus green test is complete without a Playbook but blocked on repro and root cause under bug-fix', () => {
    // A successful SOURCE edit waives the floor (owner decision); only a docs/config-only change still owes it.
    const docsOnly = receipts.map((r) => (r.kind === 'write' ? { ...r, file: 'docs/a.md' } : r));
    const none = stop(null, docsOnly);
    expect([none.continue, none.missingEvidence]).toEqual([false, []]);
    const rule = stop('bug-fix', docsOnly);
    expect(rule.continue).toBe(true);
    expect(rule.outcome).toBe('blocked');
    expect(rule.missingEvidence).toEqual(['repro-before', 'repro-after', 'root-cause']);
  });
  it('after a successful source edit the same green test completes under bug-fix too: repro and root cause are advice only', () => {
    const rule = stop('bug-fix');
    expect([rule.continue, rule.missingEvidence]).toEqual([false, []]);
  });
  // V5-03 #323 #36
  it('the trace compares executed operations to the rule: required steps listed, done steps backed by the receipts, the rest missing', () => {
    const trace = buildPlaybookTrace({ startedAt: 1, playbookId: 'bug-fix', taskType: 'non-trivial', receipts }, 'bug-fix');
    expect(trace.requiredSteps).toEqual(['reproduce', 'locate', 'fix', 'verify']);
    expect(trace.stepsDone.map((s) => [s.id, s.evidence])).toEqual([['fix', 'src/a.js'], ['verify', 'yarn test']]);
    expect(playbookTraceMissingSteps(trace)).toEqual(['reproduce', 'locate']);
    expect(formatPlaybookTrace(trace)).toBe('playbook bug-fix: 2/4 steps, missing: reproduce, locate');
  });
  // V5-03 #322
  it('adjacent guidance for a different rule in the prompt does not change the selected Playbook', async () => {
    const plain = await route('fix the crash in login when the token is empty', 'find-cause');
    const adjacent = await route('fix the crash in login when the token is empty; the sidebar colors are fine and the footer text stays', 'find-cause');
    expect(plain.playbookId).toBe('bug-fix');
    expect(adjacent.playbookId).toBe('bug-fix');
    expect(adjacent.reason).toBeNull();
  });
  // V5-03 #325 #126
  it('a prompt claimed by two rules is reported ambiguous with the candidate rules instead of guessing one', async () => {
    const r = await route('fix the crash in login when token is empty, the docs mention a release someday', 'local-fix');
    expect(r).toMatchObject({ playbookId: null, reason: 'ambiguous-route', candidates: ['bug-fix', 'release'] });
  });
  // V5-03 #321
  it('a trivial lane carries no Playbook ceremony and an empty prompt resolves no rule', async () => {
    expect(await route('rename the label on the button', 'tiny-fix')).toMatchObject({ playbookId: null, reason: 'trivial-lane' });
    expect(await route('', 'local-fix')).toMatchObject({ playbookId: null, reason: 'no-route-match' });
  });
});
