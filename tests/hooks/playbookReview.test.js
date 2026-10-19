import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { evaluateStopReviewPolicy } from '../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';

// Round 5 Phase 4 + 5 — risk-based independent review, persisted decision, final acceptance,
// all through the real Stop-side evaluator (evaluateStopReviewPolicy) on a tmp project.
// The review policy and reviewer agent are the EXISTING ones; nothing here adds a decision plane.

const TASK = 'task-r5-R';
const SESSION = 'sess-r5-review';
const PAYLOAD = { session_id: SESSION };

let root;
let useId = 0;

const routeState = (routeSummary = {}) => ({
  sessionId: SESSION,
  taskInstanceId: TASK,
  requestKey: 'req-r5-review',
  routingContext: { lastExplicitUserPromptText: 'implement the export button' },
  routeSummary: {
    executionMode: 'local-build',
    taskType: 'non-trivial',
    playbookId: 'feature-implementation',
    tierLane: { policy: 'allow-by-default', delegationRequired: true },
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    ...routeSummary,
  },
});
const seed = (routeSummary) => {
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(routeState(routeSummary)));
};
const touch = (rel) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), `// ${Date.now()} ${Math.random()}\n`); };
const record = (toolName, toolInput, { agentId, output = { output: 'ok' }, harness = 'claude-code' } = {}) => recordExecutionReceipt({
  projectRoot: root,
  payload: {
    hook_event_name: 'PostToolUse', tool_name: toolName, session_id: SESSION, tool_use_id: `tu-${++useId}`,
    tool_input: toolInput, tool_response: output, ...(agentId ? { agent_id: agentId, agent_type: 'feature-implementer' } : {}),
  },
  harness,
});
const implement = async (files = ['src/export.js']) => {
  await record('Read', { file_path: 'src/analog.js' });
  for (const f of files) { touch(f); await record('Edit', { file_path: f }, { agentId: 'agent-w1' }); }
  await record('Bash', { command: 'yarn vitest run tests/a' }, { agentId: 'agent-w1', output: { output: 'pass', exitCode: 0 } });
  await record('Agent', { subagent_type: 'feature-implementer', description: 'impl', prompt: `[ukit-task ${TASK}] implement` },
    { output: { agentId: 'agent-w1', content: [{ type: 'text', text: 'done, tests pass' }] } });
};
const integrate = () => record('Bash', { command: 'yarn vitest run tests/a' }, { output: { output: 'pass', exitCode: 0 } });
const review = (verdict, findings = []) => record('Agent', { subagent_type: 'code-reviewer', description: 'review', prompt: 'review the diff' },
  { output: { agentId: 'agent-rev1', content: [{ type: 'text', text: `Verdict: ${verdict}\n${findings.map((f) => `- ${f}`).join('\n')}` }] } });
const stop = (completionKind = 'complete') => evaluateStopReviewPolicy({ projectRoot: root, completionKind, payload: PAYLOAD });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r5rev-'));
  touch('src/analog.js');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('S12: review triggers only when justified or required', () => {
  it('ordinary low-risk delegated run with verified worker + integration → no review, acceptance PASS', async () => {
    seed();
    await implement();
    await integrate();
    const decision = await stop();
    expect(decision.action).toBe('finish');
    expect(decision.playbook.acceptance.verdict).toBe('PASS');
    expect(decision.playbook.acceptance.facts.review).toMatchObject({ required: false, state: 'not-required' });
    expect(decision.playbook.reviewDispatch).toBeNull();
  });

  it('a released stop whose completion output carried the playbook note (kind advisory) still finishes on proven contract evidence', async () => {
    // Real Claude Code pilot: the completion evaluator attaches "playbook acceptance: PASS (advisory)",
    // so the coordinator sees kind 'advisory'. Route criteria must come from receipts, not that label.
    seed();
    await implement();
    await integrate();
    const decision = await stop('advisory');
    expect(decision.action).toBe('finish');
    expect(decision.playbook.acceptance.verdict).toBe('PASS');
    expect(decision.playbook.acceptance.facts.contractEvidence).toMatchObject({ known: true, missing: [] });
  });

  it('kind advisory with the contract evidence unproven (no write receipts) is still not a finish', async () => {
    seed();
    const decision = await stop('advisory');
    expect(decision.action).not.toBe('finish');
    expect(decision.playbook?.acceptance?.verdict ?? 'NOT_PASS').not.toBe('PASS');
  });

  it('high-risk delegated run requires an independent review; PASS only after an approving reviewer handback', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    const first = await stop();
    expect(first.action).toBe('independent-review');
    expect(first.playbook.acceptance.verdict).toBe('NOT_PASS');
    expect(first.playbook.acceptance.reasons).toContain('review-review-pending');
    expect(first.playbook.reviewDispatch).toMatchObject({ subagent_type: 'code-reviewer' });

    await review('APPROVED');
    const second = await stop();
    expect(second.playbook.acceptance.facts.review).toMatchObject({ ok: true, state: 'approved' });
    expect(second.playbook.acceptance.verdict).toBe('PASS');
  });

  it('a CHANGES-REQUESTED reviewer verdict is NOT_PASS and its findings are persisted (bounded)', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    await review('CHANGES-REQUESTED', ['export ignores empty rows', 'no test for csv escaping']);
    const decision = await stop();
    expect(decision.playbook.acceptance.verdict).toBe('NOT_PASS');
    expect(decision.playbook.acceptance.reasons).toContain('review-changes-requested');
    const run = (await readExecutionLedger(root, PAYLOAD)).playbookRun;
    expect(run.reviewer).toMatchObject({ verdict: 'CHANGES-REQUESTED' });
    expect(run.reviewer.findings).toEqual(['export ignores empty rows', 'no test for csv escaping']);
  });

  it('an approval that predates a later product edit is stale, not satisfied', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    await review('APPROVED');
    touch('src/export.js');
    await record('Edit', { file_path: 'src/export.js' });
    await integrate();
    const decision = await stop();
    expect(decision.playbook.acceptance.facts.review.state).toBe('review-stale');
    expect(decision.playbook.acceptance.verdict).toBe('NOT_PASS');
  });

  it('persists the review decision on the ledger for a delegated run', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    await stop();
    const run = (await readExecutionLedger(root, PAYLOAD)).playbookRun;
    expect(run.reviewDecision).toMatchObject({ action: 'independent-review' });
  });

  it('respects the round cap: after the cap the decision is inconclusive → UNVERIFIED, never a PASS and never an endless review', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] }, reviewRounds: 2 });
    await implement();
    await integrate();
    const decision = await stop();
    expect(decision.action).toBe('inconclusive');
    expect(decision.playbook.reviewDispatch).toBeNull();
    expect(decision.playbook.acceptance.verdict).toBe('UNVERIFIED');
    expect(decision.playbook.acceptance.unsupported).toContain('review-inconclusive');
  });

  it('a claim-only worker (text PASS, no receipts) is a suspicion, never a finish', async () => {
    seed();
    await record('Read', { file_path: 'src/analog.js' });
    await record('Agent', { subagent_type: 'feature-implementer', description: 'impl', prompt: `[ukit-task ${TASK}] implement` },
      { output: { agentId: 'agent-w1', content: [{ type: 'text', text: 'All tests pass' }] } });
    await integrate();
    const decision = await stop();
    expect(decision.action).not.toBe('finish');
    expect(decision.playbook.acceptance.verdict).toBe('NOT_PASS');
  });
});

describe('high effort on the review dispatch needs justification AND native support', () => {
  it('plain high-risk review stays Medium; a justified one (conflicting worker writes) goes High on a bound host only', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    expect((await stop()).playbook.reviewDispatch.effort).toBe('medium');

    // second worker rewrites the same file → conflict + suspicion → justified
    touch('src/export.js');
    await record('Edit', { file_path: 'src/export.js' }, { agentId: 'agent-w2' });
    await record('Agent', { subagent_type: 'feature-implementer', description: 'second', prompt: `[ukit-task ${TASK}] second` },
      { output: { agentId: 'agent-w2', content: [{ type: 'text', text: 'done' }] } });
    await integrate();
    const justified = await stop();
    expect(justified.playbook.reviewDispatch).toMatchObject({ subagent_type: 'code-reviewer', effort: 'high' });
  });
});

describe('non-delegated and unrelated runs are unchanged', () => {
  it('a feature run with no delegation records no review decision and no handback state', async () => {
    seed({ tierLane: { policy: 'disallow-by-default' } });
    await record('Read', { file_path: 'src/analog.js' });
    touch('src/export.js');
    await record('Edit', { file_path: 'src/export.js' });
    await integrate();
    const decision = await stop();
    expect(decision.playbook.acceptance.delegated).toBe(false);
    const run = (await readExecutionLedger(root, PAYLOAD)).playbookRun;
    expect(run.reviewDecision).toBeNull();
    expect(run.handbacks).toEqual([]);
  });

  it('another playbook gets no playbook field and no ledger playbookRun', async () => {
    seed({ playbookId: 'bug-fix' });
    await record('Read', { file_path: 'src/analog.js' });
    const decision = await stop();
    expect(decision?.playbook).toBeUndefined();
    expect((await readExecutionLedger(root, PAYLOAD))?.playbookRun ?? null).toBeNull();
  });
});
