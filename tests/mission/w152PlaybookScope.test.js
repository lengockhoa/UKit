// @test-size small
import { describe, expect, it } from 'vitest';
import { assessWorkers, buildHandbackRecord, evaluatePlaybookAcceptance, foldPlaybookRun, sanitizeHandback } from '../../template_project/.claude/ukit/runtime/playbook-execution.mjs';

const brief = '[ukit-task T-7] [ukit-steps implement] [ukit-scope src/a, docs] build it';
const hb = () => buildHandbackRecord({ toolInput: { subagent_type: 'feature-implementer', prompt: brief, model: 'sonnet' }, toolResponse: { agentId: 'agent-w1', content: 'done' }, projectRoot: '/tmp' });
const base = () => foldPlaybookRun(null, { kind: 'handback', toolUseId: 'tu-1', success: true, handback: hb() }, { seq: 1 });

describe('w152 task and scope references survive playbook run changes', () => {
  // V5-10 #159
  it('the handback keeps its task marker, assigned steps and scope references through a store round trip', () => {
    const back = sanitizeHandback(JSON.parse(JSON.stringify(hb())));
    expect(back).toMatchObject({ markerTaskId: 'T-7', assignedSteps: ['implement'], scope: ['src/a', 'docs'] });
  });
  // V5-10 #159
  it('later receipts of other kinds (write, source) change the run but not the recorded scope or task reference', () => {
    let run = base();
    run = foldPlaybookRun(run, { kind: 'write', success: true, file: 'src/a/x.js', agentId: 'agent-w1', contentSha: 'abc' }, { seq: 2 });
    run = foldPlaybookRun(run, { kind: 'write', success: true, file: 'elsewhere/y.js', agentId: 'agent-w1', contentSha: 'def' }, { seq: 3 });
    expect(run.handbacks[0]).toMatchObject({ markerTaskId: 'T-7', scope: ['src/a', 'docs'] });
    expect(assessWorkers(run).outOfScope).toEqual(['elsewhere/y.js']);
  });
  // V5-10 #159
  it('switching the playbook id to a different playbook does not alter the run record and reports not applicable', () => {
    const run = base();
    const before = JSON.stringify(run);
    const other = evaluatePlaybookAcceptance({ playbookId: 'bug-fix', run });
    expect(other).toMatchObject({ applicable: false, verdict: 'NOT_APPLICABLE' });
    expect(JSON.stringify(run)).toBe(before);
    expect(evaluatePlaybookAcceptance({ playbookId: 'feature-implementation', run, contractEvidence: { required: [], missing: [] } }).applicable).toBe(true);
  });
});
