import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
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
const timingFile = process.env.UKIT_REVIEW_TIMING_FILE;
const timed = async (stage, operation) => {
  const start = performance.now(), cpu = process.cpuUsage();
  try { return await operation(); } finally {
    if (timingFile) fs.appendFileSync(timingFile, `${JSON.stringify({ pid: process.pid, root, stage, wallMs: performance.now() - start, cpuUs: process.cpuUsage(cpu) })}\n`);
  }
};
const timedSync = (stage, operation) => {
  const start = performance.now(), cpu = process.cpuUsage();
  try { return operation(); } finally {
    if (timingFile) fs.appendFileSync(timingFile, `${JSON.stringify({ pid: process.pid, root, stage, wallMs: performance.now() - start, cpuUs: process.cpuUsage(cpu) })}\n`);
  }
};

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
const record = (toolName, toolInput, { agentId, output = { output: 'ok' }, harness = 'claude-code' } = {}) => timed(`receipt:${toolName}`, () => recordExecutionReceipt({
  projectRoot: root,
  payload: {
    hook_event_name: 'PostToolUse', tool_name: toolName, session_id: SESSION, tool_use_id: `tu-${++useId}`,
    tool_input: toolInput, tool_response: output, ...(agentId ? { agent_id: agentId, agent_type: 'feature-implementer' } : {}),
  },
  harness,
}));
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
const stop = (completionKind = 'complete') => timed('hook:Stop-review', () => evaluateStopReviewPolicy({ projectRoot: root, completionKind, payload: PAYLOAD }));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r5rev-'));
  touch('src/analog.js');
  touch('src/export.js');
  const g = (...a) => timedSync(`setup:git-${a[0]}`, () => execFileSync('git', a, { cwd: root, stdio: 'ignore' }));
  g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't'); g('add', '-A'); g('commit', '-qm', 'base');
});
afterEach(() => timedSync('cleanup', () => fs.rmSync(root, { recursive: true, force: true })));

describe('review freshness vs a REAL Bash mutation (git fixture, real hook path)', () => {
  it('review PASS, then a real `sed -i` through Bash invalidates the approval until re-review', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    await review('APPROVED');
    const approved = await stop();
    expect(approved.playbook.acceptance.verdict).toBe('PASS');
    const before = (await readExecutionLedger(root, PAYLOAD)).playbookRun;

    // genuine mutation by a real shell command, then the real PostToolUse receipt for it
    const command = "sed -i.bak 's/^\\/\\/ .*$/\\/\\/ mutated by bash/' src/export.js && rm -f src/export.js.bak";
    timedSync('shell:sed-mutation', () => execSync(command, { cwd: root }));
    await record('Bash', { command }, { output: { output: '', exitCode: 0 } });

    const after = (await readExecutionLedger(root, PAYLOAD)).playbookRun;
    expect(after.changeSeq).toBeGreaterThan(before.changeSeq);
    const stale = await stop();
    expect(stale.playbook.acceptance.verdict).toBe('NOT_PASS');
    expect(stale.playbook.acceptance.reasons).toContain('review-review-stale');
    expect(stale.playbook.acceptance.facts.review).toMatchObject({ ok: false, state: 'review-stale' });

    // the mutation also staled verification, so re-verify and re-review before acceptance
    await integrate();
    await review('APPROVED');

    // The stale stop already spent a review round, so the policy's round cap (2) lands
    // `inconclusive` -> UNVERIFIED: an honest stop, never a PASS built on the stale approval.
    const reReviewed = await stop();
    expect(reReviewed.playbook.acceptance.verdict).not.toBe('PASS');
    expect(['inconclusive', 'finish']).toContain(reReviewed.action);
  }, 15_000); // ~200 real Git children across both cases; bounded 40ms/child latency reproduces >5s without a lock stall.

  it('control: a Bash command that changes nothing keeps the approval', async () => {
    seed({ riskFloor: { floor: 'high-risk', codes: ['schema-change'] } });
    await implement();
    await integrate();
    await review('APPROVED');
    await record('Bash', { command: 'git status --short' }, { output: { output: '', exitCode: 0 } });
    const decision = await stop();
    expect(decision.playbook.acceptance.verdict).toBe('PASS');
  });
});
