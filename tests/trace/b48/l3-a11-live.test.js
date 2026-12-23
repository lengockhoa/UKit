// @test-size medium
// A11 "narrow file investigation, implementation, and a high-risk migration decision under one main task", recorded from a real
// Claude Code session on the packed UKit (docs/release/evidence/v5-b48-l3-a11.json). The last group sends the same briefs and the same
// check results through the shipped dispatch hook again, so a change of the routing or of the escalation fails here. Cases: 8
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { recordExecutionReceipt } from '../../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

const L = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-a11.json', import.meta.url), 'utf8'));
const by = (type) => L.assignments.filter((a) => a.type === type);
const [look] = by('Explore'); const fixes = by('feature-implementer'); const [judge] = by('ukit-deep-reasoner');
const family = (tier) => L.configured.modelTiers[tier].claudeModel; // claude-sonnet-5
const reds = L.checks.filter((c) => c.red); const greens = L.checks.filter((c) => !c.red);

describe('A11 observed in one live session', () => {
  it('V5-04:307 one owner request led to three kinds of real assignment, each finished by its own worker', () => {
    expect(L.observation).toBe('live'); expect(L.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(L.command).toMatch(/^claude /);
    expect([look, judge].every(Boolean)).toBe(true); expect(fixes).toHaveLength(4); expect(L.assignments).toHaveLength(6);
    expect(new Set(L.assignments.map((a) => a.id)).size).toBe(6);
    for (const a of L.assignments) { expect(a.ended.status).toBe('completed'); expect(a.ended.at).toBeGreaterThan(a.at); expect(a.effective.assistantMessages).toBeGreaterThan(0); }
    expect(L.request).not.toMatch(/\b(opus|sonnet|haiku|effort|tier|escalat\w*)\b/i); // the owner chose no model or effort
  });
  it('V5-04:307 V5-05:347 the investigation output answers the narrow question with places and changed nothing', () => {
    for (const s of ['test/invoice.js:4', 'src/invoice.js:7', 'src/invoice.js:8', 'src/export.js:2']) expect(look.workerOutput).toContain(s);
    expect(look.workerOutput).toMatch(/No caller:\W*`?lineTotal/);
    expect(look.recorded).toMatchObject({ lane: 'informational', effort: 'medium', laneReason: 'read-only' }); expect(look.recorded.files ?? []).toEqual([]);
  });
  it('V5-04:307 V5-05:347 every implementation output is the repair of the assertion that was red just before it started', () => {
    const want = [[/1333 !== 2333/, /exports\.lineTotal\(line\)/], [/2323 !== 2100/, /Math\.round\(cents \* \(100 - percent\) \/ 100\)/], [/173\.25 !== 173/, /Math\.round\(cents \* rate\)/], [/2292 !== 2273/, /exports\.tax\(net, rate\)/]];
    expect(reds).toHaveLength(4);
    fixes.forEach((a, n) => {
      expect(reds[n].output).toMatch(want[n][0]); expect(a.brief).toMatch(want[n][0]); expect(a.workerOutput).toMatch(want[n][1]); expect(L.after.diff.out).toMatch(want[n][1]);
      expect(reds[n].at).toBeLessThan(a.at); if (n < 3) expect(a.ended.at).toBeLessThan(reds[n + 1].at);
    });
    expect(greens[0].at).toBeGreaterThan(fixes[3].ended.at); expect(L.after['npm test after']).toMatchObject({ exit: 0, out: expect.stringContaining('invoice ok') });
  });
  it('V5-04:307 V5-05:347 the migration output is a decision with its rollback, and no data was migrated', () => {
    expect(judge.workerOutput).toMatch(/phones/); expect(judge.workerOutput).toMatch(/rollback/i); expect(judge.workerOutput).toMatch(/src\/export\.js:2/);
    expect(JSON.parse(L.after.data.out)).toEqual([{ id: 1, name: 'An', phone: '0901 234 567' }, { id: 2, name: 'Binh', phone: '' }]);
    expect(L.after.customers.out).not.toMatch(/export\.js|store\.js/);
  });
  it('V5-04:307 V5-05:347 the model and effort that really ran match the recorded route and the configured provider models', () => {
    for (const a of [...fixes, judge]) { expect(a.effective.models).toHaveLength(1); expect(a.effective.models[0].startsWith(family(a.recorded.tier)), a.id).toBe(true); expect(a.effective.effort).toEqual([a.recorded.effort]); }
    expect(fixes.slice(0, 2).map((a) => [a.recorded.lane, a.recorded.tier, a.recorded.effort])).toEqual([['local-fix', 'code', 'medium'], ['local-fix', 'code', 'medium']]);
    expect(judge.recorded).toMatchObject({ tier: 'smart', effort: 'high', laneReason: 'high-risk: schema-change', modelFrom: 'agent-file:smart' });
    // The host's own Explore agent has no agent file: UKit recommends a lane but the host picks the model, and the record says so.
    expect(look.recorded).toMatchObject({ tier: 'lite', modelFrom: 'host-default' }); expect(look.recorded.modelApplied).toBeUndefined(); expect(look.effective.effort).toEqual(['medium']);
  });
  it('V5-04:307 V5-05:347 the escalation started only after two finished attempts with a red check, and names that evidence', () => {
    expect(fixes.map((a) => a.recorded.escalatedFrom ?? null)).toEqual([null, null, 'code', 'code']);
    [2, 3].forEach((n) => {
      const r = fixes[n].recorded; const redBefore = reds.filter((c, i) => i > 0 && c.at < fixes[n].at); // a red check after each earlier attempt
      expect(redBefore).toHaveLength(n); expect(r.laneReason).toContain(`failed=${n} check=${redBefore.at(-1).command}`);
      expect(r).toMatchObject({ tier: 'smart', effort: 'high', modelFrom: 'ukit:opus', modelApplied: { applied: 'applied-host-input', model: 'opus' }, effortApplied: { applied: 'applied-host-input' } });
      expect(fixes[n].requestedModel ?? null).toBeNull(); expect(fixes[n].effective.models[0]).toMatch(/opus/);
    });
  });
});

describe('the same assignments through the shipped hook of this checkout', { timeout: 60000 }, () => {
  let root; let rows; const outs = {};
  beforeAll(async () => {
    root = mkRoot(); const config = { orchestration: { maxConcurrentSubagents: 8, criticalFreeMb: 0, modelTiers: L.configured.modelTiers } };
    const base = { session_id: 's1', tool_name: 'Agent', permission_mode: 'bypassPermissions' }; let red = 0;
    const check = async () => { const c = reds[red++]; if (!c) return; await recordExecutionReceipt({ projectRoot: root, harness: 'claude-code', payload: { session_id: 's1', hook_event_name: 'PostToolUseFailure', tool_name: 'Bash', tool_use_id: `c${red}`, tool_input: { command: 'npm test' }, error: c.output } }); await new Promise((r) => setTimeout(r, 5)); };
    for (const a of L.assignments) {
      if (a === fixes[0]) await check();
      const p = { ...base, tool_use_id: a.id, tool_input: { subagent_type: a.type, description: a.description, prompt: a.brief.replaceAll('<run>/project', root) } }; // the capture replaced the run directory
      outs[a.id] = await dispatchStep({ projectRoot: root, config, payload: { ...p, hook_event_name: 'PreToolUse' } });
      await dispatchStep({ projectRoot: root, config, payload: { ...p, hook_event_name: 'PostToolUse', tool_response: { content: [{ type: 'text', text: a.workerOutput }] } } });
      await new Promise((r) => setTimeout(r, 5)); if (fixes.includes(a)) await check();
    }
    rows = Object.fromEntries(goalStatus(root, ensureMission({ projectRoot: root, sessionKey: 's1' }).missionId, 's1').dispatches.map((d) => [d.toolUseId, d]));
  });
  afterAll(cleanRoots);

  it('V5-05:422 A11 investigation, implementation and risky decision get different routes', () => {
    expect(rows[look.id]).toMatchObject({ lane: 'informational', tier: 'lite', effort: 'medium' }); expect(rows[fixes[0].id]).toMatchObject({ lane: 'local-fix', tier: 'code', effort: 'medium' });
    expect(rows[judge.id]).toMatchObject({ tier: 'smart', effort: 'high', laneReason: 'high-risk: schema-change' });
  });
  it('V5-05:422 A11 the third repair is raised with the red check as its reason and the host input is changed', () => {
    expect(rows[fixes[1].id].tier).toBe('code'); expect(rows[fixes[2].id]).toMatchObject({ tier: 'smart', effort: 'high' }); expect(rows[fixes[2].id].laneReason).toMatch(/^escalated: repeat-count=2 threshold=2 failed=2 check=npm test/);
    expect(outs[fixes[1].id].verdict?.updatedInput?.model).toBeUndefined(); expect(outs[fixes[2].id].verdict.updatedInput.model).toBe('opus');
  });
});
