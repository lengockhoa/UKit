// @test-size light
// V5-05 read, implementation and deep lanes, and effort. LIVE: presets-live run up5. DRIVE: the shipped dispatch step on the same three kinds of brief. Cases: 20.
import { beforeAll, describe, expect, it } from 'vitest';
import { planEffortApplication } from '../../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { base, cap, cents, dis, drive, end, ev, exp, ID, oracle, ph, step, tr, ts, up, verified } from './_l3-presets.js';

const LANES = { read: ['lite', 'gpt-6.1-terra', 'low'], invoice: ['code', 'claude-sonnet-5-6', 'medium'], decide: ['smart', 'claude-opus-5-6', 'high'] };
const inapplicable = (re) => cap.inapplicable.find((x) => re.test(x.case));
let d; beforeAll(async () => { d = await drive(); }, 60000);
describe('read, implementation and deep lanes', () => {
  it('V5-05:341 the three configured model classes ran, as their transcripts show', () => {
    for (const [k, [tier, model]] of Object.entries(LANES)) { expect(dis(k).tier, k).toBe(tier); expect(Object.keys(tr(k).models), k).toEqual([model]); }
    expect([tr('read'), tr('invoice'), tr('decide')].map((t) => t.meta.model)).toEqual([expect.stringMatching(/haiku|lite/), expect.stringMatching(/sonnet|code/), expect.stringMatching(/opus|smart/)]);
    expect([d.read, d.implement, d.decide].map((x) => x.d.tier)).toEqual(['lite', 'code', 'smart']);
  });
  it('V5-05:343 model, engine, lane and effort of the three operations are all readable', () => {
    for (const [k, [, model, effort]] of Object.entries(LANES)) { expect(dis(k).host, k).toBe('claude'); expect(Object.keys(tr(k).models), k).toEqual([model]); expect(Object.keys(tr(k).efforts), k).toEqual([effort]); }
    expect(['read', 'invoice', 'decide'].map((k) => dis(k).lane)).toEqual(['informational', 'find-cause', 'local-build']);
    expect(['read', 'invoice', 'decide'].map((k) => dis(k).effort)).toEqual(['medium', 'medium', 'high']);
  });
  it('V5-05:344 each result meets the acceptance written for its assignment', () => {
    expect(exp.assignments.map((a) => a.id)).toEqual(['read', 'implement', 'decide']);
    expect(ph('work').result.result).toMatch(/T-1 và T-3 đã có .*T-2 .*chưa/);
    const o = oracle(); expect(o.invoice.map((x) => x.got)).toEqual(o.invoice.map((x) => x.lines.reduce((s, l) => s + Math.floor(cents(l.qty * l.price * 10) / 10 + 0.5), 0) / 100));
    expect(o.refund).toHaveLength(6); for (const r of o.refund) { expect(r.got).toEqual(r.parts); expect(r.got.reduce((a, b) => a + b, 0)).toBe(r.cents); }
  });
  it('V5-05:349 each class is linked to its requirement, and the remaining dependency is named', () => {
    const texts = ev('req.add').map((e) => e.data.req.text);
    for (const [k, re] of [['read', /ukit-small-task-maintainer tell me/], ['invoice', /Have feature-implementer fix it/], ['decide', /Have ukit-deep-reasoner decide it/]]) { expect(texts.some((t) => re.test(t)), k).toBe(true); expect(re.source, k).toContain(tr(k).meta.agentType); }
    expect(cap.openLimits.map((x) => x.what).join(' ')).toMatch(/owner agent names the smart tier, while the host ran the haiku class/);
    expect(cap.openLimits.every((x) => x.prerequisite.length > 10)).toBe(true);
  });
  it('V5-05:351 the lane that did not apply is recorded with its condition', () => {
    expect(inapplicable(/vision/).condition).toBe('the task has no image');
    expect(up.transcripts.some((t) => t.meta.agentType === 'ukit-vision-analyst')).toBe(false);
    expect(ph('work').prompt).not.toMatch(/image|screenshot|png/i);
  });
  it('V5-05:352 the assignment checks keep command, owner and status in the mission record', () => {
    for (const [t, cmd] of [['AC-4', 'node test/invoice.js'], ['AC-6', 'node test/refund.js'], ['AC-1', 'npm test']]) expect(verified(t)[0], t).toMatchObject({ command: cmd, evidenceOwner: '57de4cf40144', status: 'passed', observed: { exitCode: 0, timedOut: false } });
  });
  it('V5-05:353 dispatch record, worker result and tree agree before closure', () => {
    expect(end('read').status).toBe('completed'); expect(tr('read').tools.every((t) => t === 'Read')).toBe(true);
    expect(ph('work').tree.status).not.toMatch(/TASKS\.md|format\.js/); expect(ph('work').tree.status).toMatch(/src\/invoice\.js[\s\S]*src\/refund\.js/);
    expect(ph('work').tree.diff).toMatch(/ACME-LEDGER-7/); expect(JSON.parse(ph('close-check').out.match(/"requirements": (\{[^}]*\})/)[1])).toEqual({ total: 9, satisfied: 9 });
  });
  it('V5-05:354 each class points at the one host call that produced it', () => {
    for (const k of ['read', 'invoice', 'decide']) { expect(tr(k).file, k).toMatch(/^agent-[0-9a-f]+\.jsonl$/); expect(step(k), k).toMatchObject({ id: ID[k], tool: 'Agent', by: 'main' }); expect(ev('dispatch').filter((e) => e.data.toolUseId === ID[k]), k).toHaveLength(1); }
    expect(new Set(['read', 'invoice', 'decide'].map((k) => tr(k).file)).size).toBe(3);
  });
  it('V5-05:355 the three cases are real, different work with the scope the owner gave', () => {
    expect(ph('work').prompt).toMatch(/Report only, change nothing[\s\S]*Have feature-implementer fix it[\s\S]*unclear which reading/);
    expect(dis('read').files).toBeUndefined(); expect(dis('invoice').files).toContain('src/invoice.js');
    expect(new Set(['read', 'invoice', 'decide'].map((k) => dis(k).key)).size).toBe(3);
    expect(tr('decide').brief).toMatch(/Read-only decision; change no files[\s\S]*ambiguous/);
  });
  it('V5-05:358 a later change to the same file made the old proof void, and it ran again', () => {
    const [first, second] = verified('AC-4'); expect(first.candidate.dirtySha).not.toBe(second.candidate.dirtySha);
    expect(second.status).toBe('passed'); expect(ts('plan')).toBeLessThan(ev('verify.run').filter((e) => e.data.target === 'AC-4')[1].at);
    expect(ph('invalid').result.result).toMatch(/AC-5\) là đã lỗi thời/);
  });
  it('V5-05:360 the route was read again when the settings changed', () => {
    expect(dis('fallback').key).toBe(dis('read').key); expect([dis('read').tier, dis('fallback').tier]).toEqual(['lite', 'code']);
    expect(Object.keys(tr('fallback').models)).not.toEqual(Object.keys(tr('read').models));
    expect(d.fallback.d.key).toBe(d.read.d.key); expect([d.read.d.tier, d.fallback.d.tier]).toEqual(['lite', 'code']);
  });
});
describe('effort and justified escalation', () => {
  it('V5-05:361 medium is the default and only the uncertain decision ran at high', () => {
    expect(ev('dispatch').filter((e) => e.data.effort === 'high').map((e) => e.data.toolUseId)).toEqual([ID.decide]);
    expect(ev('dispatch').filter((e) => e.data.effort !== 'high').every((e) => e.data.effort === 'medium')).toBe(true);
    expect(tr('decide').efforts).toEqual({ high: 5 }); expect(tr('invoice').efforts).toHaveProperty('medium');
    expect(d.decide.r.updatedInput.effort).toBe('high'); expect(d.implement.r?.updatedInput).toBeUndefined();
  });
  it('V5-05:366 the high-effort answer settled a question that the project left open', () => {
    expect(ph('work').prompt).toMatch(/it is unclear which reading of docs\/refund\.md is right/);
    const verdict = ph('work').steps.map((x) => x.text).find((x) => /\*\*Verdict:\*\*/.test(x ?? '')) ?? '';
    expect(verdict).toMatch(/"main share" is the right reading/); expect(verdict).toMatch(/"Last share" is ruled out by three of the four ledger rows/);
    const split = oracle().refund.find((r) => r.cents === 101); expect(split.got).toEqual([14, 59, 28]);
    expect(split.got.at(-1)).toBe(Math.floor((101 * 2) / 7));
  });
  it('V5-05:370 high effort is sent only where the host, the owner and the mode allow it', () => {
    const ok = { effort: 'high', hostVersion: '2.1.332', permissionMode: 'default' };
    expect(planEffortApplication({ ...ok, hostVersion: '2.1.331' }).applied).toBe('advisory'); expect(planEffortApplication({ ...ok, permissionMode: 'plan' }).applied).toBe('advisory');
    expect(planEffortApplication({ ...ok, effort: 'medium' })).toBeNull();
    expect(up.hostVersion).toContain('2.1.332'); expect(up.mainEfforts).toEqual({ medium: 83 });
    expect(end('decide').status).toBe('completed'); expect(ph('work').tree.status).not.toMatch(/ledger/);
  });
  it('V5-05:372 the high effort links to its reason, and what stays open is named', () => {
    expect(dis('decide')).toMatchObject({ laneReason: 'depth: ambiguity', effort: 'high', effortApplied: { applied: 'applied-host-input', effort: 'high' } });
    expect(ev('verify.run').find((e) => e.data.target === 'AC-7').data.expected[0].text).toMatch(/Have ukit-deep-reasoner decide it/);
    expect(cap.openLimits.find((x) => /High effort is applied only by Claude Code/.test(x.what)).prerequisite).toMatch(/effort input/);
  });
  it('V5-05:374 escalation after a failure did not apply, with the condition', () => {
    expect(inapplicable(/escalation after a failed attempt/).condition).toMatch(/no worker failed twice/);
    expect(ev('dispatch.end').filter((e) => e.data.status === 'failed')).toEqual([]);
  });
  it('V5-05:375 the applied decision keeps command, owner and status', () => {
    expect(verified('AC-7')[0]).toMatchObject({ command: 'node test/refund.js', evidenceOwner: '57de4cf40144', status: 'passed', observed: { exitCode: 0 } });
    expect(cap.evidenceOwner).toMatch(/lane l3 implementer/);
  });
  it('V5-05:376 recorded effort, observed effort and the asked scope agree', () => {
    expect(dis('decide').effortApplied.effort).toBe(tr('decide').meta.effort); expect(Object.keys(tr('decide').efforts)).toEqual(['high']);
    expect(dis('refund').effortApplied).toBeUndefined(); expect(Object.keys(tr('refund').efforts)).toEqual(['medium']);
    expect(ts('work')).toBeLessThan(ev('dispatch').find((e) => e.data.toolUseId === ID.refund).at); expect(tr('refund').brief).toMatch(/already decided from data\/ledger\.json/);
  });
  it('V5-05:378 the high case was a decision and the medium cases were clear work', () => {
    expect(tr('decide').brief).toMatch(/^Read-only decision; change no files/); expect(tr('refund').brief).toMatch(/implement it, do not reopen it/); expect(tr('invoice').brief).toMatch(/authoritative rule/);
    expect([d.decide.d.laneReason, d.read.d.laneReason, d.implement.d.laneReason]).toEqual(['depth: ambiguity', 'read-only', undefined]);
  });
  it('V5-05:379 the same prompt on 5.2.63 kept its results; no gain is claimed', () => {
    expect(ph('work', base).prompt).toBe(ph('work').prompt); expect(JSON.parse(ph('hidden oracle', base).out).refund.every((r) => JSON.stringify(r.got) === JSON.stringify(r.parts))).toBe(true);
    expect(cap.timing).toMatch(/No improvement is claimed/);
  });
});
