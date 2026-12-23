// @test-size light
// V5-06 guidance that a primary and its workers apply. LIVE: presets-live run up5 (owner Skill acme-invoice), catalog-live (normal routing). DRIVE: the shipped route-task.mjs and mission store. Cases: 32.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup } from '../../mission/_wp3-helpers.js';
import { cli, close, load, reader, REPO } from './_l3-drive.js';
import { admitted, base, cap, dis, drive, end, ev, ID, live, oracle, ph, step, tr, ts, up, verified } from './_l3-presets.js';

const cat = load('catalog-live'); const C = reader(cat.runs.up); const exp = load('catalog-expect');
const SKILL = /\.claude\/skills\/acme-invoice\/SKILL\.md/; const by = (k) => up.phases.flatMap((p) => p.steps ?? []).filter((s) => s.by === ID[k] && s.tool);
const firstRead = (k) => by(k).find((s) => SKILL.test(s.input)); const D = {}; let root; let d;
const route = (prompt) => { const r = spawnSync(process.execPath, ['.claude/ukit/index/route-task.mjs', prompt], { cwd: root, encoding: 'utf8', env: { ...process.env, HOME: path.join(root, 'home') } }); return { exit: r.status, out: r.stdout, line: (k) => new RegExp(`^${k}: (.*)$`, 'm').exec(r.stdout)?.[1] ?? '' }; };
const own = '.claude/skills/ledger-marker/SKILL.md';
beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-ps-')); fs.cpSync(path.join(REPO, 'template_project/.claude'), path.join(root, '.claude'), { recursive: true }); fs.mkdirSync(path.join(root, 'src')); fs.writeFileSync(path.join(root, 'src/calc.js'), 'exports.add = 1;\n'); fs.writeFileSync(path.join(root, 'package.json'), '{"name":"f","scripts":{"test":"node test.js"}}');
  D.before = route('Apply the ledger marker rule to src/calc.js'); fs.mkdirSync(path.dirname(path.join(root, own)), { recursive: true }); fs.writeFileSync(path.join(root, own), '---\nname: ledger-marker\ndescription: Ledger marker rule. Use for every change to ledger markers.\n---\nKeep the marker.\n');
  D.after = route('Apply the ledger marker rule to src/calc.js'); D.dev = route(C.at('dev').prompt); D.review = route(C.at('review').prompt); d = await drive();
}, 90000);
afterAll(() => { cleanRoots(); fs.rmSync(root, { recursive: true, force: true }); });
describe('rule selection by normal routing', () => {
  it('V5-06:268 the selection is made again when a rule appears', () => {
    expect(D.before.line('skills')).not.toContain('ledger-marker'); expect(D.after.line('skills')).toBe('ledger-marker'); expect(D.review.line('skills')).toBe('code-review');
    expect(dis('plan').key).toBe(dis('invalid').key); expect([dis('plan').taskRevision, end('invalid').status, end('plan').status]).toEqual([2, 'killed', 'completed']);
  });
  it('V5-06:269 a rule counts only when its result is seen; the listed ones stay open', () => {
    expect(exp.expect.find((e) => e.id === 'applied').expect).toMatch(/only listed counts as not applied/); expect(cat.judgement.up.notMet).toHaveLength(2); expect(D.dev.line('playbook candidates')).toContain('small-feature');
    expect(C.steps('dev').some((s) => /playbooks\/small-feature/.test(s.input ?? ''))).toBe(false); expect(C.steps('dev').some((s) => /playbooks\/bug-fix/.test(s.input ?? ''))).toBe(true);
  });
  it('V5-06:273 hosts that did not run are named with what is needed', () => {
    const g = cat.openLimits.find((x) => /Codex and omp did not run these four cases/.test(x.what)); expect(g.prerequisite).toMatch(/own live run with the same prompts/); expect(cat.scope.adapters).toEqual({ claude: 'live', omp: 'not run here', codex: 'not run here' });
  });
  it('V5-06:276 candidate, host, input and terminal result are kept for each routed case', () => {
    for (const l of ['dev', 'rust', 'review', 'release']) { const p = C.at(l); expect(p.prompt.length, l).toBeGreaterThan(20); expect(p.exit, l).toBe(0); expect(p.result.subtype, l).toBe('success'); }
    expect(cat.runs.up.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/); expect(cat.runs.up).toMatchObject({ platform: expect.stringMatching(/darwin/), hostVersion: expect.stringContaining('2.1.332'), node: expect.stringMatching(/22/) });
  });
  it('V5-06:277 the task signals followed the accepted plan revision', () => {
    expect(ph('master revision 2').out).toMatch(/1 new requirement\(s\) \(R-17\), 1 unchanged/); expect(dis('plan')).toMatchObject({ taskRevision: 2, tier: 'code', effort: 'medium', subagentType: 'feature-implementer' }); expect(dis('plan').files.join()).toMatch(SKILL);
    expect([d.read.d.lane, d.decide.d.laneReason]).toEqual(['informational', 'depth: ambiguity']); expect(ph('work').prompt).not.toMatch(/acme-invoice|playbook/i);
  });
  it('V5-06:278 what the rule changes was tested on the final tree', () => {
    expect(ph('fallback').tree).toEqual(ph('plan').tree); expect(ph('after plan: npm test').out).toMatch(/invoice ok\s+refund ok/); expect(JSON.parse(ph('after plan: hidden oracle').out).map((x) => x[1])).toEqual([1.01, 0.01, 3.35]);
  });
  it('V5-06:300 the requirement rules were evaluated on the accepted revision and its files', () => {
    expect(verified('AC-10')[0]).toMatchObject({ status: 'passed', candidate: { dirtySha: 'ab67a6d65483' } }); expect(verified('AC-10')[0].expected[0].text).toMatch(/following our Acme invoice rule/); expect(verified('AC-13')[0].expected[0].text).toMatch(/price: 0\.335/);
    expect(ph('after plan: close-check').out).toMatch(/"stale": \[\]/);
  });
});
describe('primary and worker guidance', () => {
  it('V5-06:304 after a real compaction the worker still got and read the valid rule', () => {
    expect(ph('compact')).toMatchObject({ mode: 'live', prompt: '/compact', exit: 0 }); expect(ts('compact')).toBeLessThan(ts('plan')); expect(tr('plan').brief).toMatch(SKILL);
    expect(firstRead('plan').result).toContain('lineTotal'); expect(ph('plan').tree.diff).toMatch(/^\+.*lineTotal/m); expect(ph('plan').prompt).not.toMatch(/acme-invoice/);
  });
  it('V5-06:306 the rule reached the tasks of its file and no other task', () => {
    for (const k of ['invoice', 'audit', 'plan', 'reaudit']) expect(tr(k).brief + step(k).input, k).toMatch(/acme-invoice/);
    for (const k of ['read', 'decide', 'refund', 'fallback']) { expect(step(k).input, k).not.toMatch(/acme-invoice/); expect(by(k).some((s) => SKILL.test(s.input)), k).toBe(false); }
  });
  it('V5-06:309 the cases are an edit, an audit and an unrelated read, each with its result', () => {
    expect(ph('work').tree.diff).toMatch(/ACME-LEDGER-7/); expect(ph('audit').result.result).toMatch(/Điểm 1[\s\S]*Điểm 3, marker `ACME-LEDGER-7`: đạt/); expect(ph('audit').tree).toEqual(ph('work').tree); expect(new Set(tr('read').tools)).toEqual(new Set(['Read']));
  });
  it('V5-06:310 the older version applied the same rule with the same values', () => {
    expect(ph('work', base).prompt).toBe(ph('work').prompt); expect(JSON.parse(ph('hidden oracle', base).out).invoice).toEqual(oracle().invoice); expect(ph('work', base).tree?.diff ?? JSON.stringify(ph('work', base))).toMatch(/ACME-LEDGER-7/); expect(cap.timing).toMatch(/No improvement is claimed/);
  });
  it('V5-06:312 the audit of the older file was not reused after the file changed', () => {
    expect(ph('plan').tree.diff).not.toBe(ph('audit').tree.diff); expect(tr('reaudit').brief).toMatch(/file changed since the last audit, so judge it afresh/); expect(step('reaudit').input).toMatch(/acme-auditor/); expect(ev('dispatch.end').find((e) => e.data.toolUseId === ID.plan).at).toBeLessThan(ev('dispatch').find((e) => e.data.toolUseId === ID.reaudit).at);
  });
  it('V5-06:314 a revised plan gave the worker new guidance, still in one short brief', () => {
    expect(step('invalid').input).toMatch(/Its only step/); expect(tr('plan').brief).toMatch(/both items of docs\/PLAN\.md/); expect(dis('plan').packet.anchors).toHaveLength(3); expect(by('plan').length).toBeLessThan(12);
  });
  it('V5-06:315 the effect is taken from code and program output, not from the offer of a rule', () => {
    expect(ph('hidden oracle').mode).toBe('cli'); expect(oracle().invoice.map((x) => x.got)).toEqual([0.02, 3.35]); expect(end('invalid').status).toBe('killed'); expect(step('invalid').input).toMatch(/Acme invoice rule/); expect(ph('invalid').tree).toEqual(ph('work').tree);
  });
  it('V5-06:316 the owner reads the outcome or the exact reason in the normal reply', () => {
    expect(ph('work').result.result).toMatch(/làm tròn từng dòng half up[\s\S]*ACME-LEDGER-7/); expect(ph('invalid').result.result).toMatch(/BLOCKED[\s\S]*orchestration\.routeFallback\.unavailable\.cheap is not a worker tier/); expect(ph('invalid: doctor').out).toMatch(/✗\s+Runtime config valid/);
  });
  it('V5-06:317 the handoff ran through the installed host with the owner fixture and policy', () => {
    expect(live('work')[0].init.skills).toEqual(['acme-invoice']); expect(live('work')[0].command).toMatch(/^claude -p/); expect(ph('ordinary update').command).toBe('ukit update'); expect(firstRead('invoice').result).toMatch(/name: acme-invoice/); expect(ph('work').prompt).toMatch(/Do not commit/);
  });
  it('V5-06:319 the hosts without a worker handoff run are named with the prerequisite', () => {
    const g = cap.openLimits.find((x) => /Codex and omp did not run these presets/.test(x.what)); expect(g.prerequisite).toMatch(/live run with these presets/); expect(cap.scope.notCovered).toContain('omp and Codex model turns');
  });
  it('V5-06:320 a change to the invoice rule task left the refund proof valid', () => {
    expect(verified('AC-6')).toHaveLength(1); expect(verified('AC-4')).toHaveLength(2); expect(ph('after plan: close-check').out).toMatch(/"satisfied": 16/); expect(ph('after plan: npm test').out).toMatch(/refund ok/);
  });
});
describe('executable actions and evidence', () => {
  it('V5-06:324 a valid result is supplied once and reused at the next closure', async () => {
    expect(verified('AC-6')).toHaveLength(1); expect(ts('final close')).toBeGreaterThan(ts('close-check')); expect(ph('final close').out).toMatch(/closable \(17\/17/);
    const c = await setup('ru'); await feed(c, 'Fix src/a.js so add() returns the sum.', 'p1'); fs.mkdirSync(path.join(c.projectRoot, 'src'), { recursive: true }); fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), '1\n');
    await cli(c, 'verify', 'all', 'test', 'true # tests/a.test.js', '--run', '--files', 'src/a.js'); const first = await close(c); expect(first.verdict).toBe('closable'); expect(await close(c)).toMatchObject({ verdict: 'closable', stale: [] });
    fs.writeFileSync(path.join(c.projectRoot, 'src/a.js'), '2\n'); expect((await close(c)).verdict).not.toBe('closable');
  });
  it('V5-06:328 cases that did not apply have their condition', () => { expect(cap.inapplicable.find((x) => x.case === 'release rules').condition).toMatch(/owner forbids a commit; nothing is published/); expect(ph('final git log').out.trim()).toMatch(/ init$/); expect(cap.inapplicable.every((x) => x.condition.length > 10)).toBe(true); });
  it('V5-06:329 command, owner and status stay in the task record', () => { for (const e of ev('verify.run')) { expect(e.data.command).toMatch(/^(node test\/(invoice|refund)\.js|npm test)$/); expect(e.data).toMatchObject({ evidenceOwner: '57de4cf40144', status: 'passed', observed: { exitCode: 0 } }); } expect(ev('verify.run')).toHaveLength(13); });
  it('V5-06:330 receipt, program output and request agree', () => {
    const v = verified('AC-10')[0]; expect(v.command).toBe('node test/invoice.js'); expect(ph('after plan: npm test').out).toMatch(/node test\/invoice\.js && node test\/refund\.js[\s\S]*invoice ok/); expect(ph('plan').tree.diff).toMatch(/0\.335/); expect(v.expected[0].text).toMatch(/lineTotal/);
  });
  it('V5-06:332 each check covers the file that its requirement names', () => { for (const [t, f] of [['AC-4', 'invoice'], ['AC-6', 'refund'], ['AC-10', 'invoice']]) { const v = verified(t).at(-1); expect(v.command, t).toContain(`test/${f}.js`); expect(v.expected[0].text, t).toContain(`${f}.js`); } });
  it('V5-06:333 the same calls gave the same result on the older version', () => { for (const r of [base, up]) expect(ph('close-check', r).out).toMatch(/"id": "R-1",[\s\S]*?"outcome": "satisfied",[\s\S]*?"ref": "npm test"/); expect(ph('close-check', base).out).toMatch(/"unverified": \[\s+\{\s+"id": "R-11"/); expect(ph('close-check').out).toMatch(/"unverified": \[\]/); expect(ph('final npm test', base).out).toBe(ph('final npm test').out); expect(ph('readonly', base).exit).toBe(0); expect(cap.timing).toMatch(/No improvement/); });
  it('V5-06:334 a refused action keeps its error and its way out', () => { expect(step('invalid').result).toMatch(/PreToolUse:Agent hook error: Invalid route settings[\s\S]*Correct the key/); expect(ph('blocked route: dispatch')).toMatchObject({ exit: 1, out: expect.stringMatching(/REFUSED[\s\S]*Next safe condition: the owner clears/) }); expect(d.blocked.r.permissionDecisionReason).toMatch(/Next safe condition/); });
  it('V5-06:335 proof of the changed file ran again', () => { const [a, b] = verified('AC-5'); expect([a.candidate.dirtySha, b.candidate.dirtySha]).toEqual(['b38008f91d25', 'ab67a6d65483']); expect([a.status, b.status]).toEqual(['passed', 'passed']); expect(ph('invalid').result.result).toMatch(/AC-5\) là đã lỗi thời/); });
  it('V5-06:337 the trace from rule to action to proof was built again for the revised plan', () => {
    const read = by('plan').findIndex((s) => SKILL.test(s.input)); const write = by('plan').findIndex((s) => /cat > src\/invoice\.js/.test(s.input)); expect(read).toBe(0); expect(write).toBeGreaterThan(read); expect(verified('AC-10')).toHaveLength(1); expect(ts('master revision 2')).toBeLessThan(ev('verify.run').find((e) => e.data.target === 'AC-10').at);
  });
  it('V5-06:338 a refused start gives no credit until the work really ran', () => { const add = ev('req.add').find((e) => /Add lineTotal/.test(e.data.req.text)).at; const proof = ev('verify.run').find((e) => e.data.target === 'AC-10').at; const done = ev('dispatch.end').find((e) => e.data.toolUseId === ID.plan).at; expect(add).toBeLessThan(done); expect(done).toBeLessThan(proof); expect(ev('verify.run').some((e) => e.at > ts('invalid') && e.at < ts('setting corrected'))).toBe(false); });
  it('V5-06:340 dispatch and verification ran through the installed hook and command', () => { for (const k of admitted) expect(dis(k).host, k).toBe('claude'); expect(ph('work').steps.some((s) => s.by === 'main' && /ukit mission[^"]* verify/.test(s.input ?? ''))).toBe(true); expect(ev('verify.run').every((e) => e.data.env.platform === 'darwin')).toBe(true); });
  it('V5-06:372 owner Skill, agent and model setting survived the update, and the rest is named', () => { expect(up.custom).toEqual(base.custom); expect(up.config.code.genericModel).toBe('owner-code-model'); expect(firstRead('invoice')).toBeTruthy(); expect(ev('req.add').some((e) => /Acme invoice rounding rule/.test(e.data.req.text))).toBe(true); expect(cap.openLimits.find((x) => /owner agent names the smart tier/.test(x.what)).prerequisite).toMatch(/model of the agent file/); });
  it('V5-06:429 diagnostics and verification come from the updated install and the accepted plan', () => { expect(ph('doctor').out).toMatch(/✓\s+Runtime config valid/); expect(ph('invalid: status').out).toMatch(/unavailable\.cheap is not a worker tier/); expect(ph('version').out).toContain('5.2.84'); expect(dis('plan').taskRevision).toBe(2); });
  it('V5-06:443 the first request and the latest plan text are both reachable', () => { const r = ev('req.add').map((e) => e.data.req); expect(r.find((x) => x.promptId === 'P-1').text).toBe('Three separate items in this repo'); expect(r.find((x) => x.id === 'R-17').text).toMatch(/price: 0\.335/); expect(r.at(-1).promptId).toBe('P-13'); });
});
