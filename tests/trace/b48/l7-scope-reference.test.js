// @test-size medium
// V5-09:098 and V5-09:159: the requirement and owner-prompt reference stays on the execution ledger while operation
// ownership moves between tasks, and on the recorded Stop continuation while its owner changes.
// Plan: 6 cases, one mission per case in a temp project. Real prompt hook, real receipts, no mocks.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { recordExecutionReceipt } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { recordStopContinuation } from '../../../template_project/.claude/ukit/runtime/mission/native-goal.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const say = (c, prompt) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: c.sessionKey, hook_event_name: 'UserPromptSubmit', prompt } });
const EXPORT = 'Add the export button to the report page.';
const TOOLTIP = 'Add a tooltip to the search field of the login page.';
const route = (c, taskInstanceId, more = {}) => {
  fs.mkdirSync(path.join(c.projectRoot, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(c.projectRoot, '.claude/ukit/skill-router-state.json'), JSON.stringify({
    requestKey: `req-${taskInstanceId}`, sessionId: c.sessionKey, taskInstanceId,
    routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['verification-evidence'] } }, ...more }));
};
const adopts = (c, from) => ({ predecessor: { predecessorTaskInstanceId: from, predecessorSessionKey: c.sessionKey, workspace: c.projectRoot } });
let n = 0;
const run = (c, command, exitCode = 0) => recordExecutionReceipt({ projectRoot: c.projectRoot, harness: 'claude-code', payload: {
  hook_event_name: 'PostToolUse', tool_name: 'Bash', session_id: c.sessionKey, tool_use_id: `tu-${n += 1}`, tool_input: { command }, tool_output: { output: 'ok', exitCode } } });
const ledger = (c) => JSON.parse(fs.readFileSync(path.join(c.projectRoot, '.ukit/storage/cache/exec-ledger', `${c.sessionKey}.json`), 'utf8'));
const ref = (c, requirement, promptId) => ({ missionId: c.missionId, promptId, requirements: [requirement], tasks: [expect.stringMatching(/^T-\d+$/)] });

describe('V5-09 the requirement reference survives a change of owner', () => {
  it('V5-09:098 a task that takes over earlier work names its own requirement and keeps the reference of the work it took over', async () => {
    const c = await setup();
    await say(c, EXPORT); route(c, 'task-1'); await run(c, 'yarn test');
    expect(ledger(c)).toMatchObject({ taskInstanceId: 'task-1', scopeRef: ref(c, 'R-1', 'P-1') });
    expect(ledger(c).priorScopes).toBeUndefined();
    await say(c, TOOLTIP); route(c, 'task-2', adopts(c, 'task-1')); await run(c, 'yarn test');
    const l = ledger(c);
    expect(l).toMatchObject({ taskInstanceId: 'task-2', adoptedFrom: 'task-1', scopeRef: ref(c, 'R-2', 'P-2'), priorScopes: [ref(c, 'R-1', 'P-1')] });
    expect(l.priorScopes).toHaveLength(1);
  });

  it('V5-09:098 the reference also survives when reconciliation drops the earlier evidence as out of date', async () => {
    const c = await setup();
    const file = path.join(c.projectRoot, 'a.js'); fs.writeFileSync(file, 'export const a = 1;\n');
    fs.writeFileSync(path.join(c.projectRoot, '.gitignore'), '.ukit/\n.claude/\n');
    for (const a of [['init', '-q'], ['add', '.'], ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-qm', 'i']]) execFileSync('git', a, { cwd: c.projectRoot, stdio: 'ignore' });
    await say(c, EXPORT); route(c, 'task-1'); await run(c, 'yarn test');
    fs.writeFileSync(file, 'export const a = 2;\n'); // the tested content is gone
    await say(c, TOOLTIP); route(c, 'task-2', adopts(c, 'task-1')); await run(c, 'yarn test');
    expect(ledger(c)).toMatchObject({ taskInstanceId: 'task-2', adoptionStale: true, scopeRef: ref(c, 'R-2', 'P-2'), priorScopes: [ref(c, 'R-1', 'P-1')] });
  });

  it('V5-09:098 the same task under a new request key keeps the earlier references', async () => {
    const c = await setup();
    await say(c, EXPORT); route(c, 'task-1'); await run(c, 'yarn test');
    await say(c, TOOLTIP); route(c, 'task-1', { requestKey: 'other' }); await run(c, 'yarn test');
    expect(ledger(c)).toMatchObject({ requestKey: 'other', scopeRef: ref(c, 'R-2', 'P-2'), priorScopes: [ref(c, 'R-1', 'P-1')] });
  });

  it('V5-09:098 a plain "continue" keeps the scope of the work it continues', async () => {
    const c = await setup();
    await say(c, EXPORT); route(c, 'task-1'); await run(c, 'yarn test');
    await say(c, 'continue'); await run(c, 'yarn test');
    expect(ledger(c).scopeRef).toMatchObject(ref(c, 'R-1', 'P-1'));
    expect(ledger(c).priorScopes).toBeUndefined();
  });

  it('V5-09:098 without a mission the ledger carries no reference', async () => {
    const c = { projectRoot: mkRoot(), sessionKey: 's1' };
    route(c, 'task-1'); await run(c, 'yarn test');
    expect(ledger(c).receipts.length).toBeGreaterThan(0);
    expect(ledger(c)).not.toHaveProperty('scopeRef');
  });

  it('V5-09:159 each recorded Stop continuation names the requirement, prompt and task while the owner changes from UKit to the host goal', async () => {
    const c = await setup();
    await say(c, EXPORT);
    const t = path.join(mkRoot(), 's.jsonl');
    fs.writeFileSync(t, `${JSON.stringify({ timestamp: '2026-12-15T01:00:00Z', version: '2.1.332', entrypoint: 'cli', isSidechain: false, type: 'system', subtype: 'local_command', content: '<local-command-stdout>Goal set: the export button works</local-command-stdout>', commandRun: { command: 'goal', args: 'the export button works' } })}\n`);
    const stop = (merged) => recordStopContinuation({ projectRoot: c.projectRoot, payload: { session_id: c.sessionKey, transcript_path: t }, merged });
    await stop({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' });
    await stop({ decision: 'block', policyOwner: 'mission-gate', terminalOutcome: 'CONTINUE_REQUIRED' }); // Stop hook runs again
    await stop({ terminalOutcome: 'COMPLETE_AND_STOP' });
    const seen = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'goal.continuation').map((e) => e.data);
    expect(seen.map((d) => d.owner)).toEqual(['ukit-stop-gate', 'host-native-goal']);
    for (const d of seen) expect(d.scope).toMatchObject(ref(c, 'R-1', 'P-1'));
  });
});
