import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { buildExecutionPlan, stampPlanRouting } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { EXECUTION_PLAN_VERSION, SUPPORTED_PLAN_VERSIONS, planRequiredEvidence } from '../../template_project/.claude/ukit/index/execution-contracts.mjs';

describe('ExecutionPlan v2', () => {
  it('carries goal, routing and decision beside the v1 fields', () => {
    const plan = buildExecutionPlan({ executionMode: 'local-fix', promptText: 'fix the typo in README' });
    expect(plan.planVersion).toBe(2);
    expect(plan.goal).toMatchObject({ taskKind: expect.any(String) });
    expect(plan.routing).toEqual({ skills: [], lane: 'local-fix', playbook: null });
    expect(plan.decision).toBeNull();
    expect(plan.native).toBeTruthy();
    expect(Array.isArray(plan.completionEvidence)).toBe(true);
  });

  it('stampPlanRouting mirrors skills, lane, playbook and the accept decision', () => {
    const plan = buildExecutionPlan({ executionMode: 'local-fix', promptText: 'fix the typo in README' });
    const accept = { applied: true, value: 'mutating' };
    const summary = { executionContract: plan, executionMode: 'local-fix', playbookId: 'bug-fix', decisionPlane: { stage: 'canary', accept } };
    stampPlanRouting(summary, [{ id: 'debugging-toolkit' }, { id: 'testing-quality' }]);
    expect(plan.routing).toEqual({ skills: ['debugging-toolkit', 'testing-quality'], lane: 'local-fix', playbook: 'bug-fix' });
    expect(plan.decision).toBe(accept);
  });

  it('leaves a persisted v1 plan untouched and still derives its evidence', () => {
    const v1 = { planVersion: 1, completionEvidence: ['write-evidence'] };
    const summary = { executionContract: v1, playbookId: 'bug-fix' };
    expect(stampPlanRouting(summary, [{ id: 'x' }])).toBe(v1);
    expect(v1.routing).toBeUndefined();
    expect(planRequiredEvidence(v1, summary)).toEqual(['write-evidence']);
    expect(SUPPORTED_PLAN_VERSIONS).toEqual([1, EXECUTION_PLAN_VERSION]);
  });
});

describe('single classifier implementation', () => {
  it('defines `function classifyTaskSemantics(` exactly once across template_project + src', () => {
    const root = path.resolve(import.meta.dirname, '../..');
    const hits = [];
    const walk = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === '.ukit') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (/\.(mjs|js|cjs|sh|ts)$/.test(entry.name) && fs.readFileSync(full, 'utf8').includes('function classifyTaskSemantics(')) hits.push(path.relative(root, full));
      }
    };
    walk(path.join(root, 'template_project'));
    walk(path.join(root, 'src'));
    expect(hits).toEqual(['template_project/.claude/ukit/index/publication-intent.mjs']);
  });
});
