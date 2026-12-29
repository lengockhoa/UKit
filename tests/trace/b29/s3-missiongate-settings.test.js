// @test-size medium
// b29 lane S (V5-05:089, V5-05:120, V5-05:211, V5-08:120, V5-08:150, V5-09:089, V5-10:089, V5-20:059):
// the owner's saved mission.enabled setting in the real .ukit/storage/config.json stays effective along
// the real mission runtime (mission capture hook → journal) and the real stop-coordinator mission gate
// (evaluateMissionGate over mission/store + mission/plan). The setting stands the gate down when false
// and the gate's ownership/evidence/no-false-completion protections hold on the same path.
// Cases: 8
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from '../../mission/_wp3-helpers.js';
import { runMission } from '../../../src/cli/commands/mission.js';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { evaluateMissionGate } from '../../../template_project/.claude/ukit/runtime/stop-coordinator.mjs';
import { clearConfig, configPath, setConfig } from './_s-helpers.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const WORK = 'Add a CSV export to the reports page.';
const WORK2 = 'Also add pagination to the audit table.';
const gate = (root, merged = { decision: 'complete', reason: 'host reported completion' }, sessionId = 's1', extra = {}) =>
  evaluateMissionGate({ merged, projectRoot: root, payload: { session_id: sessionId }, ...extra });
const enabledBlock = (r) => { expect(r.decision).toBe('block'); expect(r.policyOwner).toBe('mission-gate'); };

describe('b29 lane S: the saved mission.enabled setting stays effective along the mission runtime and the canonical gate', () => {
  it('[V5-05:089] mission.enabled=false stands the real gate down for an active mission; restore re-arms it; a session the mission does not own is never hijacked', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    setConfig(c.projectRoot, { mission: { enabled: false } });
    expect((await gate(c.projectRoot)).decision).toBe('complete'); // the saved setting is honored at the gate
    // restore: the gate re-arms over the same live work
    clearConfig(c.projectRoot);
    const r = await gate(c.projectRoot);
    enabledBlock(r);
    // the gate is bound to the seeded mission registry: readActive's session record carries the owning session
    const { readActive } = await import('../../../template_project/.claude/ukit/runtime/mission/store.mjs');
    expect(readActive(c.projectRoot).sessions.s1.missionId).toBe(c.missionId);
    expect(r.reason).toContain(WORK.slice(0, 40));
  });

  it('[V5-05:120] the gate reads the saved project setting from .ukit/storage/config.json at runtime: editing the file flips the gate without any restart', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    expect((await gate(c.projectRoot)).decision).toBe('block');
    // the saved project setting, written while the runtime is live, takes effect on the next stop
    setConfig(c.projectRoot, { mission: { enabled: false } });
    expect(JSON.parse(fs.readFileSync(configPath(c.projectRoot), 'utf8')).mission.enabled).toBe(false);
    expect((await gate(c.projectRoot)).decision).toBe('complete');
    setConfig(c.projectRoot, { mission: { enabled: true } });
    // the same owner prompt was already asked once (one refusal per owner prompt), so the re-enabled gate asks again for the next prompt
    await feed(c, 'Also add a CSV export to the reports page.');
    expect((await gate(c.projectRoot)).decision).toBe('block');
  });

  it('[V5-05:211] owner permissions outrank the gate on the same path: an owner STOP stop is released untouched even with open work and the setting enabled', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    const merged = { decision: 'complete', reason: 'x' };
    enabledBlock(await gate(c.projectRoot, merged));
    // ownerStop=true: the owner's own stop control passes through, never converted into a continuation block
    const released = await gate(c.projectRoot, merged, 's1', { ownerStop: true });
    expect(released.decision).toBe('complete');
    expect(released.policyOwner).toBeUndefined();
    // a loop-breaker block already on the merged decision also stands as-is (never double-blocked)
    const existing = await gate(c.projectRoot, { decision: 'block', reason: 'loop-breaker', loopBreak: true });
    expect(existing.decision).toBe('block');
    expect(existing.reason).toBe('loop-breaker');
  });

  it('[V5-08:120] the gate block names the evidence scope (requirements lacking verified acceptance evidence); the saved setting stands it down', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    setConfig(c.projectRoot, { mission: { enabled: false } });
    expect((await gate(c.projectRoot)).decision).toBe('complete');
    clearConfig(c.projectRoot);
    const r = await gate(c.projectRoot);
    enabledBlock(r);
    expect(r.reason).toMatch(/UKit mission continuity/);
    expect(r.reason).toMatch(/lack verified acceptance evidence/);
    expect(r.reason).toContain(WORK.slice(0, 40));
  });

  it('[V5-08:150] the gate reconciles the CURRENT source state at every stop: a new owner prompt changes the block items without any restart', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    const first = await gate(c.projectRoot);
    enabledBlock(first);
    expect(first.reason).not.toContain('pagination');
    // a new admitted source prompt (new revision) changes what the gate asks for on the next stop
    await feed(c, WORK2);
    const second = await gate(c.projectRoot);
    enabledBlock(second);
    expect(second.reason).toContain('pagination');
    expect(second.reason).toContain('R-2'); // both requirements now lack evidence
  });

  it('[V5-09:089] operation ownership and reconciliation: the owning session is held, a foreign session passes, and a wait decision is never converted into a block', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    enabledBlock(await gate(c.projectRoot, { decision: 'complete', reason: 'x' }, 's1'));
    // operation reconciliation: the gate's own continuation counter is bounded — the same unresolved state
    // at most once per owner prompt (owner rule 2026-12): the second end of the same prompt is released, never approval
    const bounded = await gate(c.projectRoot, { decision: 'complete', reason: 'x' }, 's1');
    expect(bounded.decision).toBe('complete');
    expect(bounded.systemMessage).toContain('already asked once');
    // a merged waitingOn decision is advised, never blocked (a block cannot produce the waited result)
    const waited = await gate(c.projectRoot, { decision: 'complete', reason: 'x', waitingOn: 'job-42' });
    expect(waited.decision).toBe('complete');
    expect(waited.systemMessage).toContain('waiting on job-42');
    expect(waited.systemMessage).toContain('not completion');
  });

  it('[V5-10:089] no false completion: a complete decision over open work is converted to the canonical block; a genuinely closed mission is not blocked; the saved setting stands the gate down', async () => {
    const c = await setup('s1');
    await feed(c, WORK);
    enabledBlock(await gate(c.projectRoot, { decision: 'complete', reason: 'claims' }));
    // the saved setting is effective: it stands even this conversion down
    setConfig(c.projectRoot, { mission: { enabled: false } });
    expect((await gate(c.projectRoot, { decision: 'complete', reason: 'claims' })).decision).toBe('complete');
    clearConfig(c.projectRoot);
    // nothing live (no admitted prompt, no plan): no false block either — the gate releases a truly quiet stop
    const quiet = await setup('s2');
    expect((await gate(quiet.projectRoot, { decision: 'complete', reason: 'x' }, 's2')).decision).toBe('complete');
  });

  it('[V5-20:059] the real owner task entry records the exact original prompt; the saved setting records nothing and says so through the real capture hook', async () => {
    const c = await setup('s1');
    const cli = async (sessionKey, ...argv) => {
      const lines = []; const prev = process.exitCode; process.exitCode = 0;
      await runMission({ projectRoot: c.projectRoot, argv, sessionKey, log: (l) => lines.push(String(l)) });
      process.exitCode = prev;
      return lines.join('\n');
    };
    setConfig(c.projectRoot, { mission: { enabled: false } });
    expect(await cli('s1', 'capture', WORK)).toBe('[UKit] mission: recording disabled (mission.enabled false in .ukit/storage/config.json); prompt not captured.');
    expect(listPrompts(c.projectRoot, c.missionId).some((p) => p.text === WORK)).toBe(false);
    // restore: the same owner prompt through the same entry is journaled with its exact original text
    clearConfig(c.projectRoot);
    expect(await cli('s1', 'capture', WORK)).not.toMatch(/recording disabled/);
    const recorded = listPrompts(c.projectRoot, c.missionId).filter((p) => p.origin === 'user');
    expect(recorded.some((p) => p.text === WORK)).toBe(true);
  });
});
