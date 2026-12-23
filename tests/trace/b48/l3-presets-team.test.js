// @test-size light
// V5-05 team contribution and route fallback. LIVE: presets-live run up5. DRIVE: the shipped dispatch step with a closed lite route and with no route. Cases: 14.
import { beforeAll, describe, expect, it } from 'vitest';
import { admitted, base, cap, dis, DIRECTOR, drive, end, ev, ID, live, ph, step, tr, ts, up } from './_l3-presets.js';

const inapplicable = (re) => cap.inapplicable.find((x) => re.test(x.case));
const workers = () => ev('dispatch').filter((e) => e.at < ts('audit'));
let d; beforeAll(async () => { d = await drive(); }, 60000);
describe('flexible team contribution', () => {
  it('V5-05:381 only useful roles ran and the main session integrated and tested the result itself', () => {
    expect(workers().map((e) => e.data.toolUseId)).toEqual([ID.read, ID.invoice, ID.decide, ID.refund]);
    const mine = ph('work').steps.filter((s) => s.by === 'main'); const last = mine.findLastIndex((s) => /npm test/.test(s.input ?? '') && s.tool === 'Bash');
    expect(last).toBeGreaterThan(mine.findIndex((s) => s.id === ID.refund)); expect(mine[last].result).toMatch(/invoice ok[\s\S]*refund ok|pass/);
    expect(up.transcripts.every((t) => t.meta.spawnDepth === 1 && !t.tools.includes('Agent'))).toBe(true);
  });
  it('V5-05:388 the team result comes from live turns; checks by command are marked as such', () => {
    for (const k of admitted) expect(live().some((p) => p.steps.some((s) => s.id === ID[k])), k).toBe(true);
    expect(['hidden oracle', 'final npm test', 'close-check'].map((l) => ph(l).mode)).toEqual(['cli', 'cli', 'cli']);
    expect(ph('blocked route: dispatch').mode).toBe('cli'); expect(up.transcripts.some((t) => t.meta.toolUseId === ID.blocked)).toBe(false);
  });
  it('V5-05:389 reported time of the team is set beside the same work on 5.2.63, without a claim', () => {
    expect(ph('work', base).prompt).toBe(ph('work').prompt); expect(ph('readonly', base).prompt).toBe(ph('readonly').prompt);
    for (const r of ['base', 'up5']) { expect(cap.judgement[r].wallMs, r).toHaveLength(2); expect(ph('hidden oracle', cap.runs[r]).exit, r).toBe(0); expect(ph('final npm test', cap.runs[r]).out, r).toMatch(/invoice ok\s+refund ok/); }
    expect(cap.timing).toMatch(/One run for each candidate[\s\S]*No improvement is claimed/);
  });
  it('V5-05:390 platform, mode, configuration and policy limits are explicit and match the run', () => {
    expect(cap.scope.platform).toBe('darwin arm64 only'); expect(up.platform).toMatch(/^darwin .*arm64$/);
    expect(cap.scope.hosts).toMatch(/2\.1\.332 in print mode with bypassPermissions/); expect(live().every((p) => /-p .*--permission-mode bypassPermissions/.test(p.command))).toBe(true);
    expect(cap.scope.configuration).toMatch(/own Skill and own agent/); expect(cap.scope.policy).toMatch(/no commit, no publish/); expect(ph('final git log').out.trim()).toMatch(/^[0-9a-f]+ init$/);
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'interactive mode']));
  });
  it('V5-05:395 each role is linked to the requirement that asked for it', () => {
    const texts = ev('req.add').map((e) => e.data.req.text).join('\n');
    for (const k of admitted) expect(texts, k).toContain(dis(k).subagentType);
    expect(inapplicable(/reviewer, tester, planner/).condition).toMatch(/owner named the workers/);
  });
  it('V5-05:397 roles that were not needed are recorded with the condition, and did not run', () => {
    expect(inapplicable(/reviewer, tester, planner and business analyst/).condition).toMatch(/three small items with their own tests/);
    const ran = new Set(up.transcripts.map((t) => t.meta.agentType)); for (const n of ['code-reviewer', 'handoff-planner', 'ukit-vision-analyst', 'bug-debugger']) expect(ran.has(n), n).toBe(false);
  });
  it('V5-05:399 receipts, worker results and the asked scope agree before the goal closes', () => {
    for (const k of admitted) expect([end(k).status, tr(k).meta.finished], k).toEqual(['completed', true]);
    expect(ph('final close').out).toMatch(/closable \(17\/17[\s\S]*goal closed \(closure-verified\)/); expect(ts('final close')).toBeGreaterThan(ts('fallback'));
    expect(ph('plan').tree.status.trim().split('\n').map((l) => l.trim().slice(2))).toEqual(['docs/refund.md', 'src/invoice.js', 'src/refund.js', 'test/invoice.js', 'test/refund.js']);
  });
  it('V5-05:400 every role points at its host call and its own transcript', () => {
    expect(new Set(admitted.map((k) => tr(k).file)).size).toBe(8); expect(up.transcripts).toHaveLength(8);
    for (const k of admitted) expect([step(k).tool, dis(k).toolUseId, tr(k).meta.toolUseId], k).toEqual(['Agent', ID[k], ID[k]]);
  });
});
describe('route fallback and constraints', () => {
  it('V5-05:407 action, authorization and result after the fallback', () => {
    expect(dis('fallback').modelApplied).toMatchObject({ applied: 'applied-host-input', model: 'sonnet' }); expect(end('fallback').status).toBe('completed');
    expect(new Set(tr('fallback').tools)).toEqual(new Set(['Read', 'Glob'])); expect(ph('fallback').tree).toEqual(ph('plan').tree);
    expect(ph('fallback').result.result).toMatch(/T-1 và T-3 đã có[\s\S]*T-2 thì chưa/);
    expect(d.fallback.r).toMatchObject({ permissionDecision: 'allow', updatedInput: { model: 'sonnet', subagent_type: 'ukit-small-task-maintainer' } });
  });
  it('V5-05:410 the substitute is proven by its transcript and a refusal by the missing one', () => {
    expect(Object.keys(tr('fallback').models)).toEqual(['claude-sonnet-5-6']); expect(Object.keys(tr('read').models)).toEqual(['gpt-6.1-terra']);
    for (const k of ['invalid', 'blocked']) { expect(tr(k), k).toBeUndefined(); expect(end(k).status, k).toBe('killed'); }
    expect(up.mainEfforts).toEqual({ medium: 83 }); expect(live('fallback')[0].init.model).toBe(live('work')[0].init.model);
  });
  it('V5-05:411 the live substitute and the refused command are told apart', () => {
    expect(ph('fallback').mode).toBe('live'); expect(ph('blocked route: dispatch').mode).toBe('cli'); expect(ph('lite route unavailable').mode).toBe('observe');
    expect(cap.scope.adapters.codex).toMatch(/not run here; the refused route was asked through the ukit command/);
  });
  it('V5-05:413 the limits of the fallback evidence are explicit', () => {
    expect(cap.scope.adapters).toMatchObject({ claude: 'live', omp: 'not run here' }); expect(cap.scope.configuration).toMatch(/route settings changed as the phases say/);
    expect(ph('lite route unavailable').orchestration.routeFallback).toEqual({ unavailable: { lite: 'quota' } }); expect(ph('every route closed').orchestration.routeFallback).toEqual({ unavailable: { lite: 'quota', smart: 'quota' }, prohibited: ['code'] });
    expect(cap.scope.policy).toMatch(/owner forbids the worker's own work to be replaced/);
  });
  it('V5-05:418 the substitute links to its request; Director and authority stay as they were', () => {
    expect(dis('fallback').packet.anchors).toContain('R-22 (P-13 0-105)'); expect(ev('req.add').find((e) => e.data.req.id === 'R-22').data.req.text).toMatch(/ukit-small-task-maintainer tell me/);
    for (const k of ['fallback', 'blocked', 'invalid']) { expect(dis(k).director, k).toEqual(DIRECTOR); expect(d[k].d.director, k).toEqual(DIRECTOR); }
    expect(d.blocked.r.permissionDecisionReason).toMatch(/every substitute tier is unavailable or prohibited/);
    expect(cap.openLimits.some((x) => /Codex and omp did not run these presets/.test(x.what))).toBe(true);
  });
  it('V5-05:420 Director substitution did not apply, with its condition', () => {
    expect(inapplicable(/Director substitution/).condition).toBe('the Director was available in the whole run');
    expect(live().every((p) => p.exit === 0 && p.result.subtype === 'success')).toBe(true);
  });
});
