// Bug hunt 5.2.93 lane 9: ci-check must not report PASS for a run that did not succeed.
import { describe, expect, it } from 'vitest';
import { buildReport, parseWorkflowFacts } from '../../template_project/.claude/ukit/index/ci-check.mjs';

const steps = ['checkout', 'setup-node', 'native gates', 'documentation registry', 'artifact checks', 'npm pack dry-run', 'user layer']
  .map((name) => ({ name, status: 'completed', conclusion: 'success' }));
const platformJobs = ['ubuntu', 'windows', 'macos'].map((name, i) => ({ databaseId: i + 1, name, status: 'completed', conclusion: 'success', steps }));
const report = (conclusion) => buildReport({
  databaseId: 1, status: 'completed', conclusion, headSha: 'a'.repeat(40),
  jobs: [...platformJobs, { databaseId: 9, name: 'lint', status: 'completed', conclusion: 'failure', steps: [] }],
});

describe('buildReport reads the conclusion of the whole run', () => {
  it.each([['failure', 'FAIL'], ['timed_out', 'FAIL'], ['startup_failure', 'FAIL'], ['cancelled', 'INCOMPLETE']])('%s is %s', (conclusion, verdict) => {
    expect(report(conclusion).verdict).toBe(verdict);
  });
  it('names the job outside the three platforms that failed', () => {
    expect(report('failure').failingStages).toContain('lint: job failure');
  });
});

describe('parseWorkflowFacts', () => {
  it('reads job keys in a workflow indented by four spaces', () => {
    const facts = parseWorkflowFacts('on:\n    workflow_dispatch:\njobs:\n    test:\n        runs-on: ubuntu-latest\n        timeout-minutes: 10\n        steps:\n            - run: echo\n              timeout-minutes: 99\n');
    expect(facts.jobs.map((j) => [j.id, j.runsOn, j.timeoutMinutes])).toEqual([['test', 'ubuntu-latest', 10]]);
  });
});
