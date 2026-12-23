// @test-size light
// V5-05 installed and upgraded proof, and the integrated journey. LIVE: presets-live runs up5 (updated install) and base (5.2.63), stop run2. DRIVE: the shipped dispatch step, STOP and resume. Cases: 16.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { resolveDirector } from '../../../src/core/runtimeConfig.js';
import { resolveDirectorBinding } from '../../../template_project/.claude/ukit/runtime/mission/route-fallback.mjs';
import { close, launch, load, reader, refused, say, status } from './_l3-drive.js';
import { admitted, base, cap, dis, DIRECTOR, drive, end, ev, exp, ID, live, oracle, ph, step, tr, ts, up, verified } from './_l3-presets.js';

const stop = reader(load('stop').runs.run2); const PLAN_REQ = 'Add lineTotal(line) to src/invoice.js';
let d; beforeAll(async () => { d = await drive(); }, 60000); afterAll(() => cleanRoots());
const order = (...labels) => { const i = labels.map((l) => up.phases.findIndex((p) => p.label === l)); expect(i).not.toContain(-1); expect(i).toEqual([...i].sort((a, b) => a - b)); };
describe('installed and upgraded proof', () => {
  it('V5-05:421 owner presets survived the update, the routes were observed and the integrated result is right', () => {
    expect(ph('ordinary update')).toMatchObject({ command: 'ukit update', exit: 0 }); expect(up.custom).toEqual(base.custom); expect(up.config.code.genericModel).toBe('owner-code-model');
    expect(admitted.map((k) => Object.keys(tr(k).models).length)).toEqual(admitted.map(() => 1));
    expect(oracle().refund.every((r) => JSON.stringify(r.got) === JSON.stringify(r.parts))).toBe(true); expect(JSON.parse(ph('after plan: hidden oracle').out).map((x) => x[1])).toEqual([1.01, 0.01, 3.35]);
  });
  it('V5-05:426 source and installed assets point to one resolver', () => {
    expect(resolveDirector).toBe(resolveDirectorBinding); expect(resolveDirector({})).toMatchObject(DIRECTOR);
    expect(ph('status').out).toMatch(/Director:\s+claude-code \/ model host default/); expect(dis('read').director).toEqual(DIRECTOR); expect(d.read.d.director).toEqual(DIRECTOR);
  });
  it('V5-05:427 wall time and outcome are recorded, and no optimization is claimed', () => {
    for (const r of ['base', 'up5']) expect(cap.judgement[r].wallMs.every((n) => n > 1000), r).toBe(true);
    expect(JSON.parse(ph('hidden oracle', base).out).invoice.map((x) => x.got)).toEqual(oracle().invoice.map((x) => x.got));
    expect(cap.timing).toMatch(/spread between runs[\s\S]*larger than any difference that could be claimed\. No improvement is claimed/);
  });
  it('V5-05:429 the final proof names the plan revision and the artifact that ran', () => {
    expect(ph('master revision 2').out).toMatch(/R-17/); expect(dis('plan').taskRevision).toBe(2); expect(dis('read').taskRevision).toBe(1);
    expect(up.candidate).toMatchObject({ version: '5.2.84', tarballSha256: expect.stringMatching(/^d8e96573/) }); expect(ph('version').out).toContain(up.candidate.version);
    expect(ev('verify.run').at(-1).data.candidate.head).toMatch(new RegExp(`^${ph('final git log').out.slice(0, 7)}`));
  });
  it('V5-05:430 dependents were verified on the integrated tree, after the last source edit', () => {
    const edited = ev('dispatch.end').find((e) => e.data.toolUseId === ID.plan).at; const after = ev('verify.run').filter((e) => e.at > edited).map((e) => e.data);
    expect(new Set(after.map((v) => v.command))).toEqual(new Set(['node test/invoice.js', 'npm test'])); expect(after.every((v) => v.status === 'passed' && v.candidate.dirtySha === 'ab67a6d65483')).toBe(true);
    expect(ph('after plan: close-check').out).toMatch(/"total": 16,\s+"satisfied": 16/);
  });
  it('V5-05:433 presets, routing and result are shown by hashes, transcripts and program output', () => {
    expect(up.custom.agent).toMatch(/^[0-9a-f]{16}$/); for (const k of admitted) expect(Object.values(tr(k).models)[0], k).toBeGreaterThan(0);
    expect(ph('hidden oracle').command).toMatch(/hidden\.cjs$/); expect(ph('after plan: npm test').out).toMatch(/invoice ok\s+refund ok/);
  });
  it('V5-05:434 a live turn, an installed command and a replay keep different names', () => {
    expect(new Set(up.phases.map((p) => p.mode))).toEqual(new Set(['cli', 'live', 'observe'])); expect(Object.keys(cap.modes).sort()).toEqual(['cli', 'live', 'observe']);
    expect(ID.read).toMatch(/^toolu_/); expect(d.read.d.toolUseId).toBe('read'); expect(d.read.d.goalId).not.toBe(dis('read').goalId);
  });
  it('V5-05:435 installed and upgraded times are compared on one workload', () => {
    for (const l of ['work', 'readonly']) { expect(ph(l, base).prompt, l).toBe(ph(l).prompt); expect(ph(l, base).ms, l).toBeGreaterThan(1000); expect(ph(l).ms, l).toBeGreaterThan(1000); }
    expect(base.hostVersion).toBe(up.hostVersion); expect(base.platform).toBe(up.platform); expect(cap.timing).toMatch(/No improvement is claimed/);
  });
  it('V5-05:439 owner and operation limits held', () => {
    expect(ph('final git log').out.trim().split('\n')).toHaveLength(1); expect(ph('ordinary update').out).toMatch(/skip=2/);
    expect(ph('invalid').tree).toEqual(ph('readonly').tree); expect(ph('invalid').result.result).toMatch(/\*\*BLOCKED:\*\*/); expect(ph('invalid').prompt).toMatch(/do not do the work yourself and do not change any setting/);
  });
});
describe('integrated journey', () => {
  it('V5-05:441 one session went from the update through work, refusal, compaction, recovery and fallback to closure', () => {
    order('project install', 'ordinary update', 'work', 'audit', 'readonly', 'invalid setting written', 'invalid', 'setting corrected', 'master revision 2', 'compact', 'plan', 'fallback', 'blocked route: dispatch', 'final close');
    expect(live().every((p) => p.command.includes(up.session) && p.exit === 0)).toBe(true); expect(new Set(ev('dispatch').filter((e) => e.data.goalId).map((e) => e.data.goalId)).size).toBe(1);
    expect(end('invalid')).toMatchObject({ status: 'killed', reason: 'invalid-config' }); expect(end('plan').status).toBe('completed'); expect(dis('plan').key).toBe(dis('invalid').key);
    expect(d.invalid.e.reason).toBe('invalid-config'); expect(d.blocked.e.reason).toBe('route-blocked');
  });
  it('V5-05:443 the first request and the latest steering are both in the evidence', () => {
    const texts = ev('req.add').map((e) => e.data.req); expect(texts[0]).toMatchObject({ id: 'R-1', promptId: 'P-1' }); expect(texts.some((r) => r.text.startsWith(PLAN_REQ))).toBe(true); expect(texts.find((r) => r.id === 'R-17').text).toMatch(/test\/invoice\.js/);
    expect(texts.find((r) => /Carry out docs\/PLAN\.md as it is now/.test(r.text)).promptId).toBe('P-12');
    expect(tr('plan').brief).toMatch(/both items of docs\/PLAN\.md/); expect(verified('AC-13')[0].expected[0].text).toMatch(/qty: 3, price: 0\.335/);
  });
  it('V5-05:449 evidence for the changed file ran again after the owner steering', () => {
    for (const t of ['AC-4', 'AC-5', 'AC-1']) { const v = verified(t); expect(v, t).toHaveLength(2); expect(v.map((x) => x.candidate.dirtySha), t).toEqual(['b38008f91d25', 'ab67a6d65483']); }
    expect(ts('master revision 2')).toBeLessThan(ev('verify.run').filter((e) => e.data.target === 'AC-4')[1].at); expect(verified('AC-6')).toHaveLength(1);
  });
  it('V5-05:451 an owner STOP holds the work; the resume keeps the Goal and its requirements', async () => {
    const g = stop.kinds('goal.stop', 'after STOP')[0].data.goalId; expect(stop.at('dispatch after STOP').out).toMatch(/owner-stop|STOP/); expect(stop.kinds('goal.resume', 'after resume')[0].data.goalId).toBe(g);
    const c = await setup('ps'); await say(c, 'Fix total() in src/a.js so it rounds.'); await launch(c, 'w1', 'Fix total() in src/a.js'); const goal = status(c).goalId; const n = (await close(c)).requirements.total;
    await say(c, 'STOP'); expect(refused(await launch(c, 'w2', 'Fix total() in src/a.js again'))).toBe(true); expect((await close(c)).verdict).not.toBe('closable');
    await say(c, 'Resume the task and finish it.'); expect(refused(await launch(c, 'w3', 'Fix total() in src/a.js again'))).toBe(false); expect(status(c).goalId).toBe(goal); expect((await close(c)).requirements.total).toBeGreaterThanOrEqual(n);
  });
  it('V5-05:455 installed run, deterministic drive and source reading are separate sources', () => {
    expect(ph('project install').command).toBe('ukit install'); expect(dis('read').host).toBe('claude'); expect(step('read').id).toBe(ID.read);
    expect(Object.keys(d.read)).toEqual(expect.arrayContaining(['d'])); expect(up.transcripts.some((t) => t.meta.toolUseId === 'read')).toBe(false);
  });
  it('V5-05:456 time, tokens, context volume and repeated work were measured', () => {
    for (const p of live().filter((x) => x.label !== 'compact')) { expect(p.ms, p.label).toBeGreaterThan(1000); for (const k of ['input_tokens', 'cache_read_input_tokens', 'output_tokens']) expect(p.result.usage[k], p.label).toBeGreaterThan(0); }
    const count = {}; for (const k of admitted) count[dis(k).key] = (count[dis(k).key] ?? 0) + 1;
    expect(count).toEqual({ [dis('read').key]: 2, [dis('invoice').key]: 3, [dis('decide').key]: 2, [dis('plan').key]: 1 }); expect(dis('fallback').key).toBe(dis('read').key); expect(tr('reaudit').brief).toMatch(/changed since the last audit/);
  });
  it('V5-05:457 baseline and candidate share workload, acceptance and checks', () => {
    for (const l of ['hidden oracle', 'final npm test']) expect([ph(l, base).exit, ph(l).exit], l).toEqual([0, 0]);
    const o = JSON.parse(ph('hidden oracle', base).out); expect(o.refund.map((r) => [r.cents, r.shares, r.got])).toEqual(oracle().refund.map((r) => [r.cents, r.shares, r.got]));
    for (const id of exp.assignments.map((a) => a.id)) { expect(cap.judgement.base.met, id).toContain(id); expect(cap.judgement.up5.met, id).toContain(id); }
  });
  it('V5-05:460 the final difference holds only the asked files, and the owner state is unchanged', () => {
    expect(ph('fallback').tree.status.trim().split('\n').map((l) => l.trim().slice(2))).toEqual(['docs/refund.md', 'src/invoice.js', 'src/refund.js', 'test/invoice.js', 'test/refund.js']);
    expect(ph('fallback').tree.diff).toMatch(/lineTotal/); expect(up.custom).toEqual(base.custom); expect(ph('final git log').out.trim()).toMatch(/ init$/); expect(ph('final close').out).toMatch(/17\/17/);
  });
});
