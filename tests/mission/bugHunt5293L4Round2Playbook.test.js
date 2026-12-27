import { describe, expect, it } from 'vitest';
import {
  buildHandbackRecord, emptyPlaybookRun, evaluatePlaybookAcceptance, foldPlaybookRun,
} from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const hb = (type, id, resp) => buildHandbackRecord({ toolInput: { subagent_type: type, prompt: 'do it' }, toolResponse: { agentId: id, ...resp } });
const fold = (receipts) => receipts.reduce((run, r, i) => foldPlaybookRun(run, { success: true, ...r }, { seq: i + 1 }), emptyPlaybookRun());

describe('playbook execution', () => {
  it('a failed worker redone by a later evidenced one does not block acceptance forever', () => {
    const run = fold([
      { kind: 'handback', toolUseId: 'a', handback: hb('feature-implementer', 'agent-w1', { is_error: true, result: 'API overloaded' }) },
      { kind: 'write', file: 'src/a.js', agentId: 'agent-w2' },
      { kind: 'handback', toolUseId: 'b', handback: hb('feature-implementer', 'agent-w2', { result: 'done' }) },
      { kind: 'verification', command: 'npm test', verdict: { kind: 'test-verified' } },
    ]);
    const acceptance = evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, contractEvidence: { required: [], missing: [] } });
    expect(acceptance.reasons).toEqual([]);
    expect(acceptance.verdict).toBe('PASS');
  });

  it.each([
    'This cannot be APPROVED: the token is logged.',
    "This isn't APPROVED yet.",
    "I can't mark this APPROVED.",
  ])('a negated verdict is not an approval: %s', (text) => {
    const record = hb('code-reviewer', 'agent-rv', { content: [{ type: 'text', text }] });
    expect(record.reviewVerdict).toBeNull();
  });
});
