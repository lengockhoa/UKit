// @test-size small
// Two fix workers that returned normally, with the check still failing after each, are two failed attempts: the next
// assignment on that file is escalated and its reason names the check. The check comes from the host's own tool result.
import { afterEach, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordExecutionReceipt } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

afterEach(cleanRoots);
const config = { orchestration: { maxConcurrentSubagents: 8, criticalFreeMb: 0 } };
const brief = (file) => `Fix the rounding in ${file} so that the totals check passes.`;

function session(harness = 'claude-code') {
  const root = mkRoot(); let n = 0;
  const base = { session_id: 's1', tool_name: 'Agent', permission_mode: 'bypassPermissions', ...(harness === 'claude-code' ? {} : { ukit_harness: harness }) };
  const row = (id) => goalStatus(root, ensureMission({ projectRoot: root, sessionKey: 's1' }).missionId, 's1').dispatches.find((d) => d.toolUseId === id);
  const start = async (file) => {
    const id = `t${++n}`; const tool_input = { description: 'fix', subagent_type: 'feature-implementer', prompt: brief(file) };
    const res = await dispatchStep({ projectRoot: root, config, payload: { ...base, hook_event_name: 'PreToolUse', tool_use_id: id, tool_input } });
    expect(res.ok).toBe(true);
    return { row: row(id), res, end: () => dispatchStep({ projectRoot: root, config, payload: { ...base, hook_event_name: 'PostToolUse', tool_use_id: id, tool_input, tool_response: { content: [{ type: 'text', text: 'Done, the rounding is fixed.' }] } } }) };
  };
  return {
    start,
    attempt: async (file) => { const a = await start(file); await a.end(); expect(row(a.row.toolUseId).status).toBe('completed'); await new Promise((r) => setTimeout(r, 5)); return a.row; },
    check: async (exit) => { await recordExecutionReceipt({ projectRoot: root, harness, payload: { session_id: 's1', hook_event_name: exit ? 'PostToolUseFailure' : 'PostToolUse', tool_name: 'Bash', tool_use_id: `c${Math.random()}`, tool_input: { command: 'npm test' }, ...(exit ? { error: `Exit code ${exit}\n1 failing` } : { tool_response: { stdout: '3 passing', stderr: '', exitCode: 0 } }) } }); await new Promise((r) => setTimeout(r, 5)); },
  };
}

describe('escalation after finished attempts whose check still fails', () => {
  for (const harness of ['claude-code', 'codex', 'omp']) {
    it(`V5-04 raises the third attempt one tier with the failing check as its reason (${harness})`, async () => {
      const s = session(harness);
      const first = await s.attempt('src/total.js'); await s.check(1);
      const second = await s.attempt('src/total.js'); await s.check(1);
      const { row, res } = await s.start('src/total.js');
      expect([first.tier, second.tier]).toEqual(['code', 'code']); expect(String(second.laneReason)).not.toMatch(/escalated/);
      expect(row).toMatchObject({ tier: 'smart', effort: 'high' });
      expect(String(row.laneReason)).toMatch(/^escalated: repeat-count=2 threshold=2 failed=2 check=npm test/);
      if (harness === 'claude-code') expect(res.verdict.updatedInput.model).toBe('opus');
    });
  }
  it('does not escalate once the check passes, for another file, or when no check ran', async () => {
    const s = session();
    await s.attempt('src/total.js'); await s.check(1); await s.attempt('src/total.js'); await s.check(1);
    expect(String((await s.start('src/other.js')).row.laneReason)).not.toMatch(/escalated/);
    await s.check(0);
    expect((await s.start('src/total.js')).row).toMatchObject({ tier: 'code' });
    const u = session();
    await u.attempt('src/total.js'); await u.attempt('src/total.js');
    expect((await u.start('src/total.js')).row).toMatchObject({ tier: 'code' });
  });
});
