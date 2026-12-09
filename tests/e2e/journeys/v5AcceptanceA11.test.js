// V5-03/V5-05 acceptance A11 (task-specific route): one main task, three assignments (narrow file investigation,
// implementation, high-risk migration decision) dispatched through the INSTALLED PreToolUse hook of a golden-install
// clone. Asserts the lane/tier/effort each dispatch record carries, the configured model-tier aliases (requestedTier),
// and a fix-loop lane escalation (lease read from the session route state) with its evidence reason.
import { describe, it, expect, afterEach, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cloneSandbox, installGolden, disposeGolden, cleanupAll, runInstalledHook, runNode, TIMEOUT } from './_harness.js';

let golden;
beforeAll(() => { golden = installGolden('claude'); }, TIMEOUT);
afterAll(() => disposeGolden(golden));
afterEach(cleanupAll);

const SID = 'a11-session';
const hook = (s, event, matcher, payload) => runInstalledHook(s, event, matcher, { session_id: SID, ...payload });
const agent = (s, id, text, extra = {}) => hook(s, 'PreToolUse', 'MultiEdit|NotebookEdit|Agent|Task', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: text, prompt: text, subagent_type: 'general-purpose', run_in_background: true, ...extra } });
const events = (s) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/events.*\.jsonl$/.test(e.name)) out.push(...fs.readFileSync(p, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))); } };
  const root = path.join(s.project, '.ukit/storage/mission');
  if (fs.existsSync(root)) walk(root);
  return out;
};
const dispatches = (s) => Object.fromEntries(events(s).filter((e) => e.kind === 'dispatch').map((e) => [e.data.toolUseId, e.data]));
const cfgFile = (s) => path.join(s.project, '.ukit/storage/config.json');
const patchConfig = (s, fn) => { const c = JSON.parse(fs.readFileSync(cfgFile(s), 'utf8')); fs.writeFileSync(cfgFile(s), JSON.stringify(fn(c))); };

const MAIN = 'Look into the checkout export, implement the fix, and decide how to run the database migration.';
const INVESTIGATE = 'Investigate how `formatPrice` in src/contract.js is used; read-only, report findings and change nothing.';
const IMPLEMENT = 'Update the copyright year in the footer to 2026.';
const MIGRATE = 'Decide whether to run a database schema migration that drops the legacy customers column; it risks data loss in production, so assess the migration and rollback plan.';

const evalInstalled = (s, body) => {
  const r = runNode(s, ['--input-type=module', '-e', body]);
  if (r.status !== 0) throw new Error(`installed snippet failed: ${r.stderr.slice(-600)}`);
  return JSON.parse(r.stdout.trim().split('\n').pop());
};

function startMain(s) { hook(s, 'UserPromptSubmit', null, { prompt: MAIN }); }

// Write a fix-loop escalation lease on the session's route state with the INSTALLED escalation + compaction code.
function writeEscalation(s, { stage = 'default' } = {}) {
  const ukitDir = path.join(s.project, '.claude/ukit');
  const href = (rel) => `file://${path.join(ukitDir, rel)}`;
  return evalInstalled(s, `
    import fs from 'node:fs';
    import { applyFixLoopEscalation } from '${href('index/fix-loop-escalation.mjs')}';
    import { compactRouteSummary } from '${href('index/route-task.mjs')}';
    const routeSummary = { executionMode: 'local-fix', historySignals: { fixLoopCount: 2, priorAttemptCount: 2, sameSymptomReask: true } };
    const config = { decisionPlane: { enabled: true, stage: 'default', timeoutMs: 500 }, routing: { escalation: { stage: ${JSON.stringify(stage)} } }, orchestration: { escalation: { enabled: true, debugLoopThreshold: 2, laneDeepening: true } } };
    await applyFixLoopEscalation({ routeSummary, config, routeFingerprint: 'fp-a11',
      ask: async () => ({ status: 'accepted', answers: [
        { decisionKey: 'lane.deepening.v1', value: 'find-cause', validationStatus: 'valid' },
        { decisionKey: 'verification.depth.v1', value: 'runnable', validationStatus: 'valid' } ] }),
      appendReceipt: () => {} });
    const f = ${JSON.stringify(path.join(s.project, '.claude/ukit/skill-router-state.json'))};
    fs.writeFileSync(f, JSON.stringify({ sessionId: ${JSON.stringify(SID)}, routeSummary: compactRouteSummary(routeSummary) }));
    console.log(JSON.stringify({ escalatedLane: routeSummary.escalatedLane, reason: routeSummary.escalateReason }));
  `);
}

describe('A11 task-specific route (installed PreToolUse, one main task)', () => {
  it('each of three assignments records its own lane, tier and effort', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    agent(s, 'inv', INVESTIGATE);
    agent(s, 'imp', IMPLEMENT);
    agent(s, 'mig', MIGRATE);
    const d = dispatches(s);
    for (const id of ['inv', 'imp', 'mig']) expect(d[id]).toMatchObject({ lane: expect.any(String), tier: expect.any(String), effort: expect.any(String) });
    expect(d.inv).toMatchObject({ lane: 'find-cause', tier: 'code', effort: 'medium' });
    expect(d.imp).toMatchObject({ lane: 'local-fix', tier: 'code', effort: 'medium' });
    expect(d.mig).toMatchObject({ lane: 'shared-edit', tier: 'smart', effort: 'high' });
    expect(new Set([d.inv.lane, d.imp.lane, d.mig.lane]).size).toBe(3);
  }, TIMEOUT * 4);

  it('narrow investigation is the read/trace lane, not a write lane', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    agent(s, 'inv', INVESTIGATE);
    agent(s, 'imp', IMPLEMENT);
    const d = dispatches(s);
    expect(['local-build', 'local-fix', 'shared-edit', 'tiny-fix']).not.toContain(d.inv.lane);
    expect(d.inv.lane).toBe('find-cause');
    expect(['local-build', 'local-fix']).toContain(d.imp.lane);
  }, TIMEOUT * 3);

  it('the high-risk migration decision is smart tier + high effort with its risk codes as the reason, above the investigation', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    agent(s, 'inv', INVESTIGATE);
    agent(s, 'mig', MIGRATE);
    const d = dispatches(s);
    expect(d.mig).toMatchObject({ tier: 'smart', effort: 'high' });
    expect(d.mig.laneReason).toMatch(/^high-risk: .*schema-change/);
    expect(d.inv.tier).toBe('code');
    expect(d.inv.effort).not.toBe('high');
    expect(d.inv.laneReason).toBeUndefined();
  }, TIMEOUT * 3);

  it('risk floor: a lower-tier subagent model cannot lower the migration lane; it is flagged via requestedTier', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    const r = agent(s, 'mig', MIGRATE, { model: 'claude-haiku-4-5' });
    const d = dispatches(s);
    expect(d.mig).toMatchObject({ tier: 'smart', effort: 'high', requestedTier: 'lite' });
    expect(r.json?.hookSpecificOutput?.additionalContext || r.stdout).toMatch(/routes to .*smart tier.*lite tier/);
  }, TIMEOUT * 2);

  it('provider configuration: requestedTier follows the project modelTiers aliases', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    agent(s, 'before', IMPLEMENT, { model: 'acme-fast-1' });
    expect(dispatches(s).before.requestedTier ?? null).toBe(null); // unknown model: no tier
    patchConfig(s, (c) => ({ ...c, orchestration: { ...c.orchestration, modelTiers: { ...c.orchestration.modelTiers, lite: { ...c.orchestration.modelTiers.lite, genericModel: 'acme-fast-1' } } } }));
    agent(s, 'after', IMPLEMENT, { model: 'acme-fast-1' });
    agent(s, 'smart', INVESTIGATE, { model: 'claude-opus-5' });
    const d = dispatches(s);
    expect(d.after.requestedTier).toBe('lite');
    expect(d.smart.requestedTier).toBe('smart');
  }, TIMEOUT * 4);

  it('justified escalation: the looping assignment gets the escalated lane with the fix-loop reason; unrelated dispatches keep theirs', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    const esc = writeEscalation(s);
    expect(esc.escalatedLane).toBe('find-cause');
    agent(s, 'loop', IMPLEMENT);
    agent(s, 'other', 'Rename the label "Save" to "Submit" in the toolbar.');
    agent(s, 'inv', INVESTIGATE);
    agent(s, 'mig', MIGRATE);
    const d = dispatches(s);
    expect(d.loop.lane).toBe('find-cause');
    expect(d.loop.laneReason).toMatch(/^lane local-fix->find-cause fix-loop:/);
    expect(d.loop.laneReason).toContain(esc.reason.slice(0, 40));
    expect(d.other.lane).toBe('local-build');
    expect(d.inv).toMatchObject({ lane: 'find-cause', tier: 'code' });
    expect(d.mig).toMatchObject({ tier: 'smart', effort: 'high' });
    expect(d.mig.lane).not.toBe('find-cause');
  }, TIMEOUT * 5);

  it('escalation without current evidence does not apply: shadow stage, lease dropped, or no escalation', () => {
    const s = cloneSandbox(golden);
    startMain(s);
    writeEscalation(s);
    patchConfig(s, (c) => ({ ...c, routing: { ...c.routing, escalation: { stage: 'shadow' } } }));
    agent(s, 'shadow', IMPLEMENT);
    expect(dispatches(s).shadow.lane).toBe('local-fix');
    // escalatedLane kept on the route state, lease removed -> no current evidence -> router lane
    const s3 = cloneSandbox(golden);
    startMain(s3);
    expect(writeEscalation(s3).escalatedLane).toBe('find-cause');
    const f = path.join(s3.project, '.claude/ukit/skill-router-state.json');
    const st = JSON.parse(fs.readFileSync(f, 'utf8'));
    expect(st.routeSummary.escalatedLane).toBe('find-cause');
    expect(st.routeSummary.escalationLease).toBeTruthy();
    delete st.routeSummary.escalationLease;
    fs.writeFileSync(f, JSON.stringify(st));
    agent(s3, 'droppedlease', IMPLEMENT);
    expect(dispatches(s3).droppedlease.lane).toBe('local-fix');
    const s2 = cloneSandbox(golden);
    startMain(s2);
    agent(s2, 'nolease', IMPLEMENT);
    expect(dispatches(s2).nolease.lane).toBe('local-fix');
  }, TIMEOUT * 5);
});
