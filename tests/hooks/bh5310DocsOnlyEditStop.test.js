// A prose-only change the owner named (README typo, a new README section) has no runnable check: the end of the turn must
// not demand verification-evidence or the bug-fix repro floor for it. Anything that touched code, or a doc the owner did
// not name, keeps the normal rules.
import { describe, expect, it } from 'vitest';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

const ROOT = '/work/proj';
const state = (prompt, playbookId, executionMode) => ({ taskInstanceId: 't', requestKey: 'r',
  routingContext: { lastExplicitUserPromptText: prompt },
  routeSummary: { executionMode, playbookId, executionContract: { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] } } });
const write = (file, ts = 1) => ({ ts, kind: 'write', success: true, toolName: 'Edit', toolUseId: `e${ts}`, file, taskInstanceId: 't' });
const end = (prompt, receipts, playbookId = 'bug-fix', executionMode = 'find-cause') => evaluateCompletion({
  state: state(prompt, playbookId, executionMode),
  ledger: { taskInstanceId: 't', requestKey: 'r', playbookId, receipts, writeSucceeded: true, writeAttempted: true },
});

describe('owner-named prose edits end the turn', () => {
  it('"fix the typo in README" with only README.md edited is not blocked for verification or the repro floor', () => {
    const r = end('fix the typo in README', [write(`${ROOT}/README.md`)]);
    expect(r.continue).toBe(false);
    for (const item of ['verification-evidence', 'repro-before', 'repro-after', 'root-cause']) expect(r.missingEvidence).not.toContain(item);
  });
  it('a new section in a named docs file (plus a WORKLOG update) is released', () => {
    const r = end('add an Installation section to README.md', [write(`${ROOT}/README.md`), write(`${ROOT}/docs/WORKLOG.md`, 2)], 'small-feature', 'local-build');
    expect(r.continue).toBe(false);
    expect(r.missingEvidence).not.toContain('verification-evidence');
    expect(end('fix the typo in docs/PROJECT.md', [write(`${ROOT}/docs/PROJECT.md`)]).continue).toBe(false);
  });
});

describe('everything else keeps the normal rules', () => {
  it.each([
    ['a code defect with only a doc edited', 'fix the crash in src/auth.js', [write(`${ROOT}/README.md`)]],
    ['a doc the owner did not name', 'fix the login crash', [write(`${ROOT}/docs/guide.md`)]],
    ['a named doc plus a code edit', 'fix the typo in README', [write(`${ROOT}/README.md`), write(`${ROOT}/src/a.js`, 2)]],
    ['a Bash workspace change', 'fix the typo in README', [write(`${ROOT}/README.md`), write('bash-workspace:abc123', 2)]],
    ['a code typo', 'fix the typo in src/a.js', [write(`${ROOT}/src/a.js`)]],
    ['a word that only equals a doc name', 'fix the pay bug', [write(`${ROOT}/docs/pay.md`)]],
  ])('%s: still blocked for verification-evidence', (_, prompt, receipts) => {
    const r = end(prompt, receipts);
    expect(r.continue).toBe(true);
    expect(r.missingEvidence).toContain('verification-evidence');
  });
});
