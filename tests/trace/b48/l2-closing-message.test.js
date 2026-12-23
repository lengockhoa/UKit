// @test-size small
// Part 2 section 18, step 10 (a clear completion result). When the completion check asks for one more round, the last message the
// user reads is the one after it. The request therefore says what that message has to hold, and how to give the proof in one try.
import { describe, expect, it } from 'vitest';
import { CLOSING_MESSAGE, evaluateCompletion } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const state = { taskInstanceId: 't', requestKey: 'r', routingContext: { lastExplicitUserPromptText: 'Fix the incorrect manday calculation.' }, routeSummary: { executionMode: 'find-cause', playbookId: 'bug-fix', executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } };
const run = (ts, success, command) => ({ ts, kind: 'verification', command, success, taskInstanceId: 't' });
const ask = (receipts, more = {}) => evaluateCompletion({ state, ledger: { taskInstanceId: 't', requestKey: 'r', playbookId: 'bug-fix', writeSucceeded: true, writeAttempted: true, receipts, ...more } });

describe('UVE part 2: the message a user reads last', () => {
  it('a request for one more round says that the next message is the whole result for the user, without the words of the check', () => {
    const r = ask([]); expect(r.continue).toBe(true); expect(r.missingEvidence).toContain('repro-before'); expect(r.reason).toContain(CLOSING_MESSAGE);
    for (const part of ['replaces the previous one', 'whole result in plain words', 'what was wrong', 'what changed', 'what was checked', 'what is left', 'do not mention this gate, receipts or the ledger']) expect(CLOSING_MESSAGE).toContain(part);
  });
  it('it says how to give the missing proof in one try: one plain command, the same text before and after', () => {
    expect(ask([]).reason).toMatch(/one plain command \(no `&&`, `;` or pipe\): the run after the fix must be the same text/);
    const half = ask([run(1, false, 'npx vitest run a.test.js')]); expect(half.missingEvidence).toContain('repro-after'); expect(half.reason).toContain('Use the exact text of the failing run, as one plain command.');
  });
  it('the advice is true: the same plain command before and after counts, a before-run inside a longer command does not match it', () => {
    const same = ask([run(1, false, 'npx vitest run a.test.js'), run(2, true, 'npx vitest run a.test.js')]).missingEvidence; expect(same).not.toContain('repro-before'); expect(same).not.toContain('repro-after');
    expect(ask([run(1, false, 'git checkout -- src/a.js && cat src/a.js && npx vitest run a.test.js; echo EXIT=$?'), run(2, true, 'npx vitest run a.test.js; echo EXIT=$?')]).missingEvidence).toContain('repro-after');
  });
  it('the turn is still free to end: after the bounded number of rounds the check lets go', () => {
    const r = ask([], { continuationCount: 99, notified: true }); expect(r.continue).toBe(false); expect(r.reason).not.toContain(CLOSING_MESSAGE);
  });
});
