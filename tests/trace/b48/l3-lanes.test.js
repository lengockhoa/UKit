// @test-size heavy
// DRIVE: projects installed from this checkout; workers are dispatched through the registered hooks after each change that the owner makes in the project's own config.json. Cases: 7
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FILES, lanes } from './_l3-binding-drive.js';
import { installed } from './_l3-installed.js';

const LANES = ['find-cause', 'local-build', 'local-fix', 'map-impact', 'review-release', 'shared-edit', 'tiny-fix'];
const WORK = [['cause', 'feature-implementer', 'Fix add() in src/calc.js'], ['read', 'Explore', 'List the files that call add().'], ['race', 'general-purpose', 'Find the root cause of the race in src/calc.js; it is security relevant.'], ['review', 'code-reviewer', 'Review the diff of src/calc.js.'], ['label', 'feature-implementer', 'Rename a label in src/calc.js']];
const clean = (I) => { for (let i = 0; i < 5; i += 1) { try { I?.clean(); return; } catch { /* a hook child is still writing */ } } };

// The same five assignments under the seeded settings, under the owner's route rules, and after a second install.
function workloads() {
  const I = installed(FILES, 'l3-work-'); const CFG = '.ukit/storage/config.json'; I.ukit('install'); I.say('W', 'Fix the failing test: add() in src/calc.js is wrong.'); const out = {}; const own = { name: 'owner-lane-agent', body: '---\nname: owner-lane-agent\ndescription: Owner agent.\nmodel: opus\n---\nOwner text.\n' };
  const events = () => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readdirSync(path.join(d, x)).filter((f) => /^events.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(d, x, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)))); };
  const round = (k) => { for (const [n, type, prompt] of WORK) { const id = `${k}-${n}`; const r = I.event('W', 'PreToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: { description: id, subagent_type: type, prompt } }); const e = events().find((x) => x.kind === 'dispatch' && x.data.toolUseId === id)?.data ?? null; I.event('W', 'PostToolUse', { tool_name: 'Agent', tool_use_id: id, tool_input: {}, tool_response: { content: [{ type: 'text', text: 'done' }] } }); (out[k] ??= {})[n] = { denied: /"permissionDecision":\s*"deny"/.test(r.out), lane: e?.lane, tier: e?.tier, effort: e?.effort, fallback: e?.routeFallback ?? null, director: e?.director }; } };
  round('seeded'); const c = I.json(CFG); c.orchestration.routeFallback = { prohibited: ['smart'], unavailable: { code: 'quota' }, substitute: { code: 'lite' } }; c.orchestration.modelTiers.code.claudeModel = 'owner-code-model'; I.put(CFG, JSON.stringify(c, null, 2)); I.put(`.claude/agents/${own.name}.md`, own.body); const bytes = I.read(CFG);
  round('owner'); out.sameAfterWork = I.read(CFG) === bytes; out.install = I.ukit('install').exit; out.kept = { route: I.json(CFG).orchestration.routeFallback, model: I.json(CFG).orchestration.modelTiers.code.claudeModel, agent: I.read(`.claude/agents/${own.name}.md`) === own.body }; round('reinstalled'); clean(I); return out;
}

describe('lanes, route eligibility and owner settings on an installed project', { timeout: 300000 }, () => {
  let D; let S; let W; let role;
  beforeAll(() => {
    D = lanes(); S = D.steps; const { I } = D; const f = path.join(I.root, 'plan.json'); fs.writeFileSync(f, '{"objective":"keep add() right"}'); const plan = (...a) => I.ukit('mission', '--session', 'R', 'plan', ...a); plan('set', f); plan('candidate', 'c1', '9.9.9');
    const lane = () => ({ config: I.read('.ukit/storage/config.json'), contracts: I.read('.claude/ukit/index/execution-contracts.mjs'), agent: I.read('.claude/agents/feature-implementer.md') }); const before = lane();
    role = { ok: plan('evidence', 'review', 'lane local-fix checked', '--role', 'QC', '--scope', 'local-fix'), refused: plan('evidence', 'review', 'I own the lanes', '--role', 'Director', '--scope', 'all'), unscoped: plan('evidence', 'review', 'x', '--role', 'QC'), same: JSON.stringify(lane()) === JSON.stringify(before), stored: fs.readdirSync(I.file('.ukit/storage/mission')).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readFileSync(I.file(`.ukit/storage/mission/${x}/${fs.readdirSync(I.file(`.ukit/storage/mission/${x}`)).find((n) => /^events.*\.jsonl$/.test(n))}`), 'utf8').split('\n').filter((l) => l.includes('lane local-fix checked') && JSON.parse(l).kind === 'evidence.role')) };
    W = workloads();
  }, 600000);
  afterAll(() => clean(D?.I));
  const ev = (k) => S[k].event;

  it('V5-05:002 the Director stays Claude Code with model null while each worker gets a route from live eligibility, kept presets and the effort its work needs', () => {
    for (const k of ['seeded', 'owner model', 'capacity failure', 'after capacity', 'worker claim', 'one prohibited', 'repaired']) expect(ev(k).director, k).toEqual({ engine: 'claude-code', model: null });
    // live eligibility: one observed 429 moves the next worker; presets: the owner's values survive the install in between
    expect(ev('capacity failure').tier).toBe('code'); expect(S['capacity failure'].route[0][1]).toMatchObject({ tier: 'code', reason: 'capacity', toolUseId: 'w3' }); expect(ev('after capacity')).toMatchObject({ tier: 'smart', routeFallback: { from: 'code', to: 'smart', reason: 'capacity' } }); expect(S.reinstall.orch.contracts['local-fix'].maxReadPasses).toBe(4);
    // effort: only the uncertain, security relevant cause gets high
    expect(Object.fromEntries(Object.entries(W.seeded).map(([k, v]) => [k, v.effort]))).toEqual({ cause: 'medium', read: 'medium', race: 'high', review: 'medium', label: 'medium' });
  });
  it('V5-05:068 a worker claim about engine, model and lane is kept as a claim: config, Director and closure stay with their owner', () => {
    expect(S['worker claim'].end.status).toBe('completed'); expect(S['after claim']).toMatchObject({ same: true, contracts: true }); expect(S['after claim'].close.verdict).toBe('not-closable'); expect(S['after claim'].close.unverified.map((u) => u.id)).toContain('R-1'); expect(S['after claim'].director).toMatch(/Director:\s+claude-code/); expect(ev('one prohibited').director).toEqual({ engine: 'claude-code', model: null });
    expect(role.ok.exit).toBe(0); expect(role.stored.length).toBe(1); expect(role.stored[0]).toContain('"scope":"local-fix"');
  });
  it('V5-05:099 a QC role adds evidence about one lane, and the seven seeded lanes and their owner file do not change', () => {
    expect(Object.keys(S.install.orch.contracts).sort()).toEqual(LANES); expect(role.ok.exit).toBe(0); expect(role.stored[0]).toMatch(/"role":"QC"/); expect(role.same).toBe(true); expect([role.refused.exit, role.unscoped.exit]).toEqual([1, 1]); expect(role.stored.join('')).not.toContain('I own the lanes');
  });
  it('V5-05:081 install seeds the seven lanes, restores what UKit owns and keeps what the owner changed or added', () => {
    expect(S.install.exit).toBe(0); expect(Object.keys(S.install.orch.contracts).sort()).toEqual(LANES); expect(S.install.meta.files.some((f) => f.p === '.claude/agents/feature-implementer.md')).toBe(true);
    expect(S.reinstall.missing).toMatch(/create[^\n]*feature-implementer\.md/); expect(S.reinstall.restored).toBe(true); expect(Object.keys(S.reinstall.orch.contracts).sort()).toEqual([...LANES, 'owner-lane'].sort()); expect(S.reinstall.orch.contracts['map-impact']).toEqual(S.install.orch.contracts['map-impact']);
    expect(S.reinstall.orch.contracts['owner-lane']).toEqual({ maxReadPasses: 9, verificationPolicy: 'owner' }); expect(S.reinstall.orch.modelTiers.code.claudeModel).toBe('owner-code-model');
  });
  it('V5-05:131 before a worker is recorded as started, valid settings and an eligible tier must be resolved, and each open one is named', () => {
    const bad = S.invalid; expect(bad.denied).toBe(true); for (const t of ['orchestration.modelTiers.lite must be an object', 'routeFallback.prohibited entry "no-such-tier"', 'routeFallback.unavailable.code must be false or one of']) expect(bad.out).toContain(t); expect(bad.end).toMatchObject({ status: 'killed', reason: 'invalid-config' });
    const none = S['all prohibited']; expect(none.denied).toBe(true); expect(none.out).toMatch(/No eligible worker route[\s\S]*Next safe condition/); expect(none.end).toMatchObject({ status: 'killed', reason: 'route-blocked' }); expect(none.event.routeBlocked).toMatchObject({ preferred: 'code', reason: 'prohibited' });
    // resolved: the persisted record has route and task fields together, and the worker starts
    expect(S.repaired.denied).toBe(false); expect(ev('repaired')).toMatchObject({ lane: expect.any(String), tier: 'smart', taskId: 'T-1', taskRevision: expect.any(Number), files: ['src/calc.js'], packet: { anchors: [expect.stringContaining('R-1')] }, director: { engine: 'claude-code', model: null } }); expect(S.repaired.end.status).toBe('completed');
  });
  it('V5-05:150 five different assignments keep their characterization, while the owner rules, model and agent decide where they run, also after an install', () => {
    const lane = (k) => Object.values(W[k]).map((x) => x.lane); expect(new Set(lane('seeded')).size).toBeGreaterThan(2); expect(lane('owner')).toEqual(lane('seeded')); expect(lane('reinstalled')).toEqual(lane('seeded')); expect(Object.values(W.seeded).map((x) => x.tier)).toEqual(['code', 'code', 'smart', 'smart', 'code']);
    for (const k of ['owner', 'reinstalled']) for (const [n, x] of Object.entries(W[k])) { expect(x.denied, n).toBe(false); expect(x.tier, `${k} ${n}`).toBe('lite'); expect(x.fallback.from, n).toBe(W.seeded[n].tier); }
    expect([W.sameAfterWork, W.install]).toEqual([true, 0]); expect(W.kept).toEqual({ route: { prohibited: ['smart'], unavailable: { code: 'quota' }, substitute: { code: 'lite' } }, model: 'owner-code-model', agent: true });
  });
  it('V5-05:201 the lane of a worker is applied within what the host can take and what the owner permits', () => {
    expect(ev('after capacity').modelApplied).toMatchObject({ applied: 'advisory', effort: 'not-applicable-on-agent-tool' }); expect(ev('one prohibited')).toMatchObject({ tier: 'lite', modelApplied: { why: 'would-downgrade' } }); expect(S['all prohibited'].denied).toBe(true); expect(S['all prohibited'].out).toContain('orchestration.routeFallback.prohibited'); expect(S.repaired.denied).toBe(false);
  });
});
