import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { recordExecutionReceipt, readExecutionLedger, evaluateFeatureAcceptance } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Round 5 closure — full-playbook completeness. An omitted mandatory requirement (here: step 6
// `impact-evidence`, or an unknown contract) must never yield a full-playbook PASS even when the
// runtime slice (steps 2/4/5 + delegation) is clean. Guidance steps (1/3) never block and are
// never reported as verified.

const SESSION = 'sess-r5-complete';
let root;
let useId = 0;
const state = (routeSummary = {}) => ({
  sessionId: SESSION, taskInstanceId: 'task-r5-C', requestKey: 'req-r5-c',
  routingContext: { lastExplicitUserPromptText: 'implement the export button' },
  routeSummary: {
    executionMode: 'local-build', taskType: 'non-trivial', playbookId: 'feature-implementation',
    tierLane: { policy: 'disallow-by-default' },
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
    ...routeSummary,
  },
});
const seed = (routeSummary) => {
  fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify(state(routeSummary)));
};
const touch = (rel) => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), `// ${Math.random()}\n`); };
const record = (toolName, toolInput, output = { output: 'ok' }) => recordExecutionReceipt({
  projectRoot: root, harness: 'claude-code',
  payload: { hook_event_name: 'PostToolUse', tool_name: toolName, session_id: SESSION, tool_use_id: `tu-${++useId}`, tool_input: toolInput, tool_response: output },
});
const run = async (stateOverride) => {
  const ledger = await readExecutionLedger(root, { session_id: SESSION });
  return evaluateFeatureAcceptance({ state: state(stateOverride), ledger, cwd: root });
};
const implement = async () => {
  await record('Read', { file_path: 'src/analog.js' });
  touch('src/export.js');
  await record('Edit', { file_path: 'src/export.js' });
  await record('Bash', { command: 'yarn vitest run tests/a' }, { output: 'pass', exitCode: 0 });
};
const IMPACT = { expectedSourceFiles: ['src/impact.js'], executionContract: { completionEvidence: ['write-evidence', 'verification-evidence', 'impact-evidence'] } };

beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-r5c-')); touch('src/analog.js'); touch('src/impact.js'); });
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('full-playbook vs runtime-slice acceptance', () => {
  it('S2: a fully evidenced local-build run can PASS; steps 1/3 are guidance, step 6 is not applicable', async () => {
    seed();
    await implement();
    const a = await run();
    expect(a.verdict).toBe('PASS');
    expect(a.scope).toBe('full-playbook');
    expect(a.runtimeSlice.verdict).toBe('PASS');
    expect(a.coverage.guidance).toEqual([1, 3]);
    expect(a.coverage.conditional).toEqual([{ mdStep: 6, evidence: 'impact-evidence', status: 'not-applicable' }]);
  });

  it('S1: a map-impact run that never read the routed surface is NOT_PASS even though the runtime slice is clean', async () => {
    seed(IMPACT);
    await implement();
    const a = await run(IMPACT);
    expect(a.runtimeSlice.verdict).toBe('PASS');
    expect(a.verdict).toBe('NOT_PASS');
    expect(a.reasons).toContain('contract-evidence-missing:impact-evidence');
    expect(a.coverage.conditional[0].status).toBe('missing');
  });

  it('step 6 evidenced by a real read of the routed surface → PASS', async () => {
    seed(IMPACT);
    await implement();
    await record('Read', { file_path: 'src/impact.js' });
    const a = await run(IMPACT);
    expect(a.coverage.conditional[0].status).toBe('verified');
    expect(a.verdict).toBe('PASS');
  });

  it('a missing write/verification can never PASS (no omitted mandatory step)', async () => {
    seed();
    await record('Read', { file_path: 'src/analog.js' });
    touch('src/export.js');
    await record('Edit', { file_path: 'src/export.js' });
    const a = await run();
    expect(a.verdict).toBe('NOT_PASS');
  });

  it('an unknown contract is UNVERIFIED, never PASS', async () => {
    const bare = { executionContract: {}, completionState: {} };
    seed(bare);
    await implement();
    const a = await run(bare);
    expect(a.unsupported).toContain('contract-evidence-unknown');
    expect(a.verdict).toBe('UNVERIFIED');
  });

  it('prose (an assistant claim of impact analysis) cannot satisfy step 6', async () => {
    seed(IMPACT);
    await implement();
    await record('Bash', { command: 'echo "impact checked: src/impact.js unaffected"' }, { output: 'impact checked', exitCode: 0 });
    expect((await run(IMPACT)).verdict).toBe('NOT_PASS');
  });
});
