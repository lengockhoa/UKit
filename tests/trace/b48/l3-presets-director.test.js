// @test-size light
// V5-05 Director and preset ownership. LIVE: presets-live run up5 (Claude Code 2.1.332, updated install). DRIVE: the shipped dispatch step and resolver. Cases: 13.
import { beforeAll, describe, expect, it } from 'vitest';
import { resolveDirector } from '../../../src/core/runtimeConfig.js';
import { resolveDirectorBinding } from '../../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { admitted, base, cap, dis, DIRECTOR, drive, end, ev, exp, ID, live, ph, step, tr, ts, up } from './_l3-presets.js';

let d; beforeAll(async () => { d = await drive(); }, 60000);
describe('Director resolver, start path and presets', () => {
  it('V5-05:248 the installed start path asks one resolver, with the intended policy', () => {
    expect(resolveDirector).toBe(resolveDirectorBinding);
    expect(up.config.director).toEqual(DIRECTOR);
    for (const k of Object.keys(ID)) expect(dis(k).director, k).toEqual(DIRECTOR);
    for (const k of Object.keys(d)) expect(d[k].d.director, k).toEqual(DIRECTOR);
    expect(ph('work').command).toMatch(/^claude -p .*--session-id/);
  });
  it('V5-05:250 what no run observed for the Director is named with its prerequisite', () => {
    const gap = cap.openLimits.find((x) => /neither ran as Director/.test(x.what));
    expect(gap.what).toMatch(/Codex and omp/); expect(gap.prerequisite).toMatch(/live run/);
    expect(up.events.filter((e) => e.kind === 'dispatch' && e.data.director.engine !== 'claude-code')).toEqual([]);
    expect(cap.judgement.up5.met.join()).not.toMatch(/codex|\bomp\b/i);
  });
  it('V5-05:252 the default Director holds after the ordinary update, a resume and a compaction', () => {
    expect(ph('ordinary update').out).toMatch(/5\.2\.63 -> 5\.2\.84/);
    expect(ph('status').out).toMatch(/Director:\s+claude-code \/ model host default/);
    expect(live().slice(1).every((p) => p.command.includes(`--resume ${up.session}`))).toBe(true);
    const order = up.phases.map((p) => p.label); expect(order.indexOf('compact')).toBeLessThan(order.indexOf('plan'));
    expect([dis('audit').director, dis('plan').director]).toEqual([DIRECTOR, DIRECTOR]);
    expect(ph('final status').out).toMatch(/Director:\s+claude-code \/ model host default/);
  });
  it('V5-05:254 the start path ran on the accepted plan revision', () => {
    expect(ph('master revision 2').out).toMatch(/docs\/PLAN\.md revised: 1 new requirement\(s\) \(R-17\), 1 unchanged/);
    expect(ts('master revision 2')).toBeLessThan(ev('dispatch').find((e) => e.data.toolUseId === ID.plan).at);
    expect(dis('plan')).toMatchObject({ taskRevision: 2, director: DIRECTOR });
    expect(up.candidate).toMatchObject({ version: '5.2.84', commit: expect.stringMatching(/^b4339883/) });
    expect(ph('version').out).toContain('5.2.84');
  });
  it('V5-05:255 what depends on the Director start (workers, tests, closure) was verified on the final tree', () => {
    for (const k of admitted) { expect(end(k).status, k).toBe('completed'); expect(tr(k).meta.finished, k).toBe(true); }
    expect(ph('after plan: npm test').out).toMatch(/invoice ok\s+refund ok/); expect(ph('after plan: npm test').exit).toBe(0);
    expect(ph('final close').out).toMatch(/closable \(17\/17/);
  });
  it('V5-05:258 host transcripts, not only the journal, show who directed and who worked', () => {
    expect(Object.keys(up.mainEfforts)).toEqual(['medium']);
    expect(live('work')[0].init.model).toBe('unic-opus');
    expect(live('work')[0].steps.filter((s) => s.tool === 'Agent').every((s) => s.by === 'main')).toBe(true);
    for (const k of admitted) { expect(step(k).by, k).toBe('main'); expect(tr(k).meta.spawnDepth, k).toBe(1); }
  });
  it('V5-05:259 live turns, commands and operator writes are marked apart', () => {
    expect(cap.modes).toMatchObject({ live: expect.stringMatching(/real claude -p turn/), cli: expect.stringMatching(/installed ukit command/), observe: expect.stringMatching(/test operator/) });
    for (const p of up.phases) { expect(Object.keys(cap.modes), p.label).toContain(p.mode); expect(Boolean(p.init), p.label).toBe(p.mode === 'live'); }
    expect(ph('blocked route: dispatch').mode).toBe('cli'); expect(ph('invalid setting written').mode).toBe('observe');
  });
  it('V5-05:283 each representative preset reached its own lane, tier, model and tools', () => {
    const row = (k) => [dis(k).subagentType, dis(k).tier, tr(k).meta.agentType, Object.keys(tr(k).models).join()];
    expect(row('read')).toEqual(['ukit-small-task-maintainer', 'lite', 'ukit-small-task-maintainer', 'gpt-6.1-terra']);
    expect(row('invoice')).toEqual(['feature-implementer', 'code', 'feature-implementer', 'claude-sonnet-5-6']);
    expect(row('decide')).toEqual(['ukit-deep-reasoner', 'smart', 'ukit-deep-reasoner', 'claude-opus-5-6']);
    expect(new Set(tr('read').tools)).toEqual(new Set(['Read']));
    expect([d.read.d.tier, d.implement.d.tier, d.decide.d.tier]).toEqual(['lite', 'code', 'smart']);
  });
  it('V5-05:300 the lane registry and preset files in use belong to the updated candidate', () => {
    expect(ph('status').out).toMatch(/Worker lanes:\s+lite .*unic-lite.*code .*owner-code-model.*smart .*unic-smart/);
    expect(ph('ordinary update').out).toMatch(/update=62/);
    for (const n of ['feature-implementer', 'ukit-deep-reasoner', 'ukit-small-task-maintainer', 'code-reviewer', 'bug-debugger']) expect(live('work')[0].init.agents.filter((a) => a === n), n).toHaveLength(1);
    expect(dis('plan').taskRevision).toBe(2);
  });
  it('V5-05:306 the owner agent still starts after the update, with its own model and tools', () => {
    expect(up.custom.agent).toBe(base.custom.agent);
    for (const k of ['audit', 'reaudit']) { expect(tr(k).meta).toMatchObject({ agentType: 'acme-auditor', finished: true }); expect([...new Set(tr(k).tools)], k).toEqual(['Read']); expect(Object.keys(tr(k).models), k).toEqual(['gpt-6.1-terra']); }
    expect(ph('audit').tree).toEqual(ph('work').tree);
    expect(ph('audit').result.result).toMatch(/1\.004999999999999/);
  });
  it('V5-05:368 effort lines were committed before the run and are judged one by one', () => {
    expect(exp.reruns.at(-1).writtenBefore).toMatch(/committed before this rerun/);
    expect(exp.effortRun.map((x) => x.id)).toEqual(['effort', 'own-agent', 'own-model']);
    const all = [...exp.assignments, ...exp.expect, ...exp.extra, ...exp.effortRun].map((x) => x.id);
    expect([...cap.judgement.up5.met].sort()).toEqual([...all].sort());
  });
  it('V5-05:391 the expected roles were written down first, then compared', () => {
    expect(exp.expect.find((x) => x.id === 'roles').expect).toMatch(/Only these useful roles start/);
    const inWork = ev('dispatch').filter((e) => e.at < ts('audit')).map((e) => e.data.subagentType).sort();
    expect(inWork).toEqual(['feature-implementer', 'feature-implementer', 'ukit-deep-reasoner', 'ukit-small-task-maintainer']);
  });
  it('V5-05:414 the expected fallback was written down first, then compared', () => {
    expect(exp.extra.find((x) => x.id === 'fallback').expect).toMatch(/from lite to code with the reason/);
    expect(dis('fallback').routeFallback).toEqual({ from: 'lite', to: 'code', reason: 'quota' });
    expect(Object.keys(tr('fallback').models)).toEqual(['claude-sonnet-5-6']);
    expect(ph('fallback').tree).toEqual(ph('plan').tree);
  });
});
