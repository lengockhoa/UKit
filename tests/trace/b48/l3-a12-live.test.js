// @test-size medium
// A12 "saved approved lane, Default and invalid configuration across the applicable installed hosts" and the three kinds of assignment
// of A11, recorded on installed Claude Code, Codex and omp after a real 5.2.83 update (docs/release/evidence/v5-b48-l3-a12.json).
// The last group sends the recorded omp batches and settings through the shipped dispatch hook again. Cases: 9
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { cleanRoots, mkRoot } from '../../mission/_wp3-helpers.js';

const L = JSON.parse(fs.readFileSync(new URL('../../../docs/release/evidence/v5-b48-l3-a12.json', import.meta.url), 'utf8'));
const on = (host, phase = 'saved and default') => L.dispatches.filter((d) => d.phase === `${host}: ${phase}` && (phase === 'invalid' || d.journalEngine === host));
const [small, build, judge] = ['ukit-small-task-maintainer', 'feature-implementer', 'ukit-deep-reasoner'];
const role = (d) => d.subagentType || d.toolUseId; // Codex has no agent field; its dispatch id is the role name
const of = (host, type) => on(host).find((d) => role(d) === type);
const session = (host, phase) => L.sessions.find((s) => s.label === `${host}: ${phase}`);
const REFUSAL = 'Invalid route settings in .ukit/storage/config.json: orchestration.director.engine must be one of: claude-code, codex, omp.';
const HOSTS = ['claude', 'codex', 'omp'];

describe('A11 and A12 on the installed adapters', () => {
  it('V5-05:422 all three hosts were run live on one packed candidate installed over a predecessor', () => {
    expect(L.observation).toBe('live'); expect(L.candidate).toMatch(/^[0-9a-f]{40}$/); expect(L.predecessor).toBe('5.2.83');
    expect(L.settings.before.version).toContain('5.2.83'); expect(L.settings.updated.version).toContain('5.2.84');
    const starts = { claude: /^claude -p /, codex: /^codex exec /, omp: /^omp -p / };
    for (const h of HOSTS) for (const p of ['saved and default', 'invalid']) { expect(session(h, p).command).toMatch(starts[h]); expect(session(h, p).exit).toBe(0); expect(L.hosts[h]).toMatch(/\d+\.\d+/); }
  });
  it('V5-05:422 A12 the lane saved by the owner and the untouched Defaults are the same after the update', () => {
    const { before, saved, updated } = L.settings;
    expect(before.routeFallback).toBeNull(); expect(before.ompRoles).toContain('smol: unic-lite');
    expect(saved).toMatchObject({ routeFallback: { prohibited: ['lite'], substitute: { lite: 'code' } } }); expect(saved.ompRoles).toContain('smol: unic-code');
    for (const k of ['routeFallback', 'ompRoles', 'modelTiers', 'director']) expect(updated[k], k).toEqual(saved[k]);
    expect(updated.modelTiers).toEqual(before.modelTiers); expect(L.cli['doctor after the update'].exit).toBe(0);
  });
  it('V5-05:422 A12 the saved lane decides the small task on Claude Code and Codex, and the model on omp', () => {
    for (const h of ['claude', 'codex']) expect(of(h, small)).toMatchObject({ lane: 'informational', tier: 'code', routeFallback: { from: 'lite', to: 'code', reason: 'prohibited' }, end: { status: 'completed' } });
    expect(of('claude', small).modelApplied).toMatchObject({ applied: 'applied-host-input', model: 'sonnet' }); expect(of('codex', small).modelApplied).toMatchObject({ applied: 'advisory', why: 'codex-no-hooks' });
    expect(L.claudeWorkers.find((w) => w.toolUseId === of('claude', small).toolUseId).models[0]).toMatch(/sonnet/); // not the Haiku of the Default
    expect(session('omp', 'saved and default').sessions.find((s) => s.worker && /Audit which/.test(s.task)).models).toEqual(['unic/unic-code']); // not unic-lite
  });
  it('V5-05:422 A11 implementation keeps the Default lane and the migration decision gets the strongest one, on every host', () => {
    for (const h of HOSTS) {
      expect(of(h, build), h).toMatchObject({ tier: 'code', effort: 'medium', end: { status: 'completed' } }); expect(of(h, build).lane).toMatch(/^local-(fix|build)$/); expect(of(h, build).routeFallback).toBeUndefined();
      expect(of(h, judge), h).toMatchObject({ tier: 'smart', effort: 'high', laneReason: 'high-risk: schema-change', end: { status: 'completed' } });
    }
    const ran = (h, type) => L.claudeWorkers.find((w) => w.toolUseId === of(h, type).toolUseId);
    expect(ran('claude', build)).toMatchObject({ efforts: ['medium'] }); expect(ran('claude', build).models[0]).toMatch(/sonnet/);
    expect(ran('claude', judge)).toMatchObject({ efforts: ['high'] }); expect(ran('claude', judge).models[0]).toMatch(/opus/);
    const omp = session('omp', 'saved and default').sessions.filter((s) => s.worker); expect(omp.map((s) => s.models[0]).sort()).toEqual(['unic/unic-code', 'unic/unic-code', 'unic/unic-smart']);
    expect(omp.find((s) => s.models[0] === 'unic/unic-smart').task).toMatch(/migrate data\/customers\.json/);
  });
  it('V5-05:422 A11 an effort is called applied only on the host that lets UKit set it', () => {
    expect(of('claude', judge).effortApplied).toEqual({ applied: 'applied-host-input', effort: 'high' });
    expect(of('codex', judge).effortApplied).toEqual({ applied: 'advisory', why: 'codex-no-hooks' }); expect(of('omp', judge).effortApplied).toEqual({ applied: 'advisory', why: 'omp-bridge-cannot-rewrite-input' });
  });
  it('V5-05:422 the workers did the work: each implementation passes its check afterwards', () => {
    for (const [k, v] of Object.entries(L.cli).filter(([l]) => l.startsWith('check '))) expect([k, v.exit, v.lines.join()]).toEqual([k, 0, expect.stringMatching(/ ok$/)]);
    expect(Object.keys(L.cli).filter((l) => l.startsWith('check '))).toHaveLength(3);
  });
  it('V5-05:422 A12 the invalid value is refused with the same usable reason on every host and nothing is changed', () => {
    for (const h of HOSTS) {
      const d = on(h, 'invalid'); expect(d, h).toHaveLength(1); expect(d[0].end).toMatchObject({ status: 'killed', reason: 'invalid-config' });
      expect(session(h, 'invalid').reply.replaceAll('`', ''), h).toContain(h === 'claude' ? 'Invalid route settings in .ukit/storage/config.json: orchestration.director' : REFUSAL.slice(REFUSAL.indexOf('orchestration')));
    }
    expect(Object.values(L.sourcesAfterRefusals).join('\n')).not.toMatch(/checked/);
    expect(L.cli['invalid: status'].lines.join('\n')).toMatch(/not usable; resolved value above applies/); expect(L.cli['invalid: doctor'].exit).toBe(1);
    expect(L.settings.invalid.routeFallback).toEqual(L.settings.saved.routeFallback); // the refusal repaired or reset nothing by itself
    expect([L.cli['corrected: doctor'].exit, L.cli['corrected: dispatch'].exit]).toEqual([0, 0]); expect(L.dispatches.find((d) => d.phase === 'corrected')).toMatchObject({ tier: 'code', end: { status: 'completed' } });
  });
});

describe('the recorded omp work through the shipped hook of this checkout', { timeout: 60000 }, () => {
  let rows; const setOf = (s) => ({ orchestration: { ...s, maxConcurrentSubagents: 8, criticalFreeMb: 0 } });
  const send = (root, config, id, input) => dispatchStep({ projectRoot: root, config, payload: { session_id: 's1', ukit_harness: 'omp', hook_event_name: 'PreToolUse', tool_name: 'Task', tool_use_id: id, tool_input: input } });
  beforeAll(async () => {
    const root = mkRoot(); const { routeFallback, modelTiers, director } = L.settings.updated;
    for (const b of L.ompBriefs) await send(root, setOf({ routeFallback, modelTiers, director }), b.id, { context: b.context, tasks: b.tasks });
    await send(root, setOf({ routeFallback, modelTiers, director }), 'chore', { context: 'Repo root is your cwd.', tasks: [{ agent: small, task: 'Audit docs/TASKS.md and tick the entries that are done.' }] });
    await send(root, setOf({ routeFallback, modelTiers, director }), 'review', { context: 'Repo root is your cwd.', tasks: [{ agent: 'code-reviewer', task: 'Audit the diff of src/a.js. Do not edit any file.' }] });
    rows = goalStatus(root, ensureMission({ projectRoot: root, sessionKey: 's1' }).missionId, 's1').dispatches;
  });
  afterAll(cleanRoots);

  it('V5-05:422 A12 on omp the small worker with an audit brief stays a small task and follows the saved lane', () => {
    expect(L.found[0].toolUseId).toBe(of('omp', small).toolUseId); expect(of('omp', small)).toMatchObject({ lane: 'review-release', tier: 'smart' }); // what the live run showed
    // 5.3.4: a read-only audit with only a weak why/whether cue binds code directly (never lite), so no lite->code fallback is recorded here; the chore row below still proves the saved-lane fallback.
    expect(rows[0]).toMatchObject({ subagentType: small, lane: 'informational', tier: 'code', laneReason: 'read-only: weak deep cue' }); expect(rows[0].files ?? []).toEqual([]);
    const by = (id) => rows.find((r) => r.toolUseId.startsWith(id)); expect(by('chore')).toMatchObject({ lane: 'tiny-fix', tier: 'code' }); expect(by('review')).toMatchObject({ lane: 'review-release', tier: 'smart' });
  });
  it('V5-05:422 A11 the other two omp assignments route as they did live', () => {
    expect(rows[1]).toMatchObject({ subagentType: build, lane: 'local-fix', tier: 'code', effort: 'medium' }); expect(rows[2]).toMatchObject({ subagentType: judge, tier: 'smart', effort: 'high', laneReason: 'high-risk: schema-change' });
  });
});
