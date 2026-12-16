// b21 lane 1: task-wide worker cap, lower effective host limits and the single primary integration owner, exercised on the
// real mission-capture PreToolUse hook (Claude Code Agent and omp task payloads share it; Codex records via the same runtime).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { runHook } from '../../../template_project/.claude/hooks/mission-capture.mjs';
import { acquireController } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);
const writeConfig = (c, cfg) => { const d = path.join(c.projectRoot, '.ukit', 'storage'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, 'config.json'), JSON.stringify(cfg)); };
const hook = (c, payload, sid = c.sessionKey) => runHook({ projectRoot: c.projectRoot, deadlineMs: 6000, env: {}, payload: { session_id: sid, ...payload } });
const say = (c, prompt, sid) => hook(c, { hook_event_name: 'UserPromptSubmit', prompt }, sid);
const agent = (c, id, { harness = null, sid } = {}) => hook(c, { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: id, ...(harness ? { ukit_harness: harness } : {}), tool_input: { description: `review module ${id}`, prompt: `Review module ${id} and report findings.`, subagent_type: 'general', run_in_background: true } }, sid);
const denyOf = (r) => { try { const o = JSON.parse(r.stdout).hookSpecificOutput; return o?.permissionDecision === 'deny' ? o.permissionDecisionReason : null; } catch { return null; } };
const ends = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch.end');
const starts = (c) => readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'dispatch');

describe('task-wide worker cap and lower effective host limits', () => {
  it('[V5-09:015][V5-01:015] a lower omp host limit (2) binds omp dispatches below the task-wide cap while Claude Code is held at the task-wide cap of 8, and every admitted dispatch names one Director integration owner', async () => {
    const cfg = { orchestration: { hostSubagentLimits: { omp: 2 } } };
    // omp: the lower host limit controls
    const o = await setup();
    writeConfig(o, cfg);
    await say(o, 'Review every module of the reports service.');
    for (const id of ['o1', 'o2']) expect(denyOf(await agent(o, id, { harness: 'omp' }))).toBeNull();
    const oDeny = denyOf(await agent(o, 'o3', { harness: 'omp' }));
    expect(oDeny).toContain('2 subagents already running for this task (omp host limit)');
    const oEnd = ends(o).find((e) => e.data.toolUseId === 'o3');
    expect(oEnd.data.reason).toBe('over-cap');
    expect(starts(o).find((e) => e.data.toolUseId === 'o3').data).toMatchObject({ cap: 2, capBound: 'host:omp' });
    // Claude Code in the same configuration: no host limit below the cap, so the task-wide cap 8 applies
    const k = await setup();
    writeConfig(k, cfg);
    await say(k, 'Review every module of the reports service.');
    for (let i = 1; i <= 8; i++) expect(denyOf(await agent(k, `k${i}`))).toBeNull();
    const kDeny = denyOf(await agent(k, 'k9'));
    expect(kDeny).toContain('8 subagents already running for this task');
    expect(kDeny).not.toContain('host limit');
    expect(starts(k).find((e) => e.data.toolUseId === 'k9').data.cap).toBe(8);
    expect(ends(k).filter((e) => e.data.reason === 'over-cap').map((e) => e.data.toolUseId)).toEqual(['k9']);
    // one primary integration owner: every admitted worker records the same single Director binding
    for (const c of [o, k]) {
      const directors = new Set(starts(c).map((e) => JSON.stringify(e.data.director)));
      expect([...directors]).toEqual([JSON.stringify({ engine: 'claude-code', model: null })]);
    }
  });

  it('[V5-09:015][V5-01:015] while the primary session holds the controller lease, a second session of the same task cannot launch workers of its own', async () => {
    const c = await setup('primary');
    await say(c, 'Review every module of the reports service.', 'primary');
    expect((await acquireController({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'primary' })).ok).toBe(true);
    expect(denyOf(await agent(c, 'p1', { sid: 'primary' }))).toBeNull();
    const second = denyOf(await agent(c, 's1', { sid: 'secondary' }));
    expect(second).toContain('Another session holds the controller lease');
    expect(starts(c).map((e) => e.data.toolUseId)).toEqual(['p1']);
  });
});
