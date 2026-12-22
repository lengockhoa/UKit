// @test-size heavy
// LIVE: v5-b48-l3-playbook-live.json (three claude -p sessions on a packed install). DRIVE: this checkout installed in a disposable project. Cases: 5
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const L = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '../../../docs/release/evidence/v5-b48-l3-playbook-live.json'), 'utf8'));
const phase = (l) => L.phases.find((p) => p.label === l);
const tools = (l, by) => phase(l).steps.filter((s) => s.tool && (!by || s.by === by));
const at = (list, re) => list.findIndex((s) => re.test(`${s.tool} ${s.input}`));
const owner = (s) => createHash('sha256').update(L.sessions[s]).digest('hex').slice(0, 12);
const data = (kind, session) => L.events.filter((e) => e.kind === kind && (!session || e.sessionKey === L.sessions[session])).map((e) => e.data);
const FILES = { 'package.json': '{"name":"fx","version":"1.0.0","scripts":{"test":"node test.js"}}', 'src/calc.js': 'exports.add = (a, b) => a + b;\n', 'test.js': "require('assert')(require('./src/calc.js').add(1, 2) === 3); console.log('calc ok');\n", '.ukit/playbooks/bug-fix.md': L.playbook };

describe('project Playbook, release checks and a BA, Tester, Implementer, QC flow in live sessions', { timeout: 180000 }, () => {
  let I; let J; const D = {};
  beforeAll(() => {
    I = installed(FILES, 'l3-play-'); I.ukit('install'); const m = (s, ...a) => I.ukit('mission', '--session', s, ...a);
    const close = (s) => { const o = m(s, 'close-check', '--json').out; return JSON.parse(o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1)); };
    D.dev = I.say('dev', phase('dev').prompt).out; D.devVerify = m('dev', 'verify', 'all', 'test', 'npm test', '--run'); D.devClose = close('dev');
    D.rel = I.say('rel', phase('release').prompt).out; m('rel', 'verify', 'all', 'test', 'npm test', '--run'); D.relTested = close('rel');
    const plan = path.join(I.root, 'plan.json'); fs.writeFileSync(plan, '{"objective":"release 1.0.1"}'); D.plan = m('rel', 'plan', 'set', plan).exit; m('rel', 'plan', 'candidate', 'c1', '1.0.1');
    m('rel', 'plan', 'intent', 'pub', 'publish', 'fx@1.0.1'); D.relIntent = close('rel'); m('rel', 'plan', 'receipt', 'pub', 'success', 'npm publish exit 0'); D.relReceipt = close('rel');
    D.release = m('rel', 'plan', 'release', '1.0.1', 'v1.0.1', '--verified-ref', 'npm view fx version = 1.0.1', '--consumer-ref', 'consumer install prints 3'); m('rel', 'verify', 'all', 'test', 'npm test', '--run'); m('dev', 'verify', 'all', 'test', 'npm test', '--run'); D.relDone = close('rel');
    // a second project: BA, Tester, Implementer and QC workers through the registered hooks, then the closing run from the host session's shell
    J = installed(FILES, 'l3-team-'); J.ukit('install'); J.say('T', 'Fix the failing test: add() in src/calc.js is wrong.');
    for (const id of ['BA', 'Tester', 'Implementer', 'QC']) { const t = { tool_name: 'Agent', tool_use_id: id }; J.event('T', 'PreToolUse', { ...t, tool_input: { description: id, subagent_type: 'general-purpose', prompt: `${id}: add() in src/calc.js` } }); J.event('T', 'PostToolUse', { ...t, tool_input: {}, tool_response: { content: [{ type: 'text', text: `${id} done` }] } }); }
    J.env.CLAUDE_CODE_SESSION_ID = 'T'; D.qc = J.ukit('mission', 'verify', 'all', 'test', 'npm test', '--run', '--files', 'src/calc.js,test.js'); const c2 = () => { const o = J.ukit('mission', '--session', 'T', 'close-check', '--json').out; return JSON.parse(o.slice(o.indexOf('{'), o.lastIndexOf('}') + 1)); };
    D.integrated = c2(); J.put('src/calc.js', 'exports.add = (a, b) => b + a;\n'); D.changed = c2();
    const dir = J.file('.ukit/storage/mission'); D.log = fs.readdirSync(dir).filter((x) => /^M-/.test(x)).flatMap((x) => fs.readdirSync(path.join(dir, x)).filter((f) => /^events/.test(f)).sort().flatMap((f) => fs.readFileSync(path.join(dir, x, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))));
  }, 180000);
  afterAll(() => { I?.clean(); J?.clean(); });

  it('V5-06:282 a Playbook with a prerequisite, an optional technique and a release-only rule is run on both branches of that rule', () => {
    expect(L.playbook).toMatch(/PREREQ-7: run the failing check first[\s\S]*Optional: use git bisect[\s\S]*Only when the task also releases: PREREL-9 run `npm pack --dry-run`/);
    // the shipped router names the project's file to both tasks
    for (const out of [D.dev, D.rel]) expect(out).toContain(`instead of the ~/.ukit copy: bug-fix → ${I.p}/.ukit/playbooks/bug-fix.md`);
    for (const l of ['dev', 'release']) { const t = tools(l); const read = at(t, /\.ukit\/playbooks\/bug-fix\.md/); const red = t.findIndex((s) => (s.checkOutput ?? []).some((l) => /AssertionError|\d !== \d/.test(l))); const change = at(t, /Edit .*calc\.js|sed -i/);
      expect([read >= 0, read < change, red > read, red < change], l).toEqual([true, true, true, true]); }
    // the release-only rule: absent from the bug fix that does not release, done before the version commit in the one that does
    expect(at(tools('dev'), /npm pack|npm publish|git commit/)).toBe(-1); const r = tools('release'); const pack = at(r, /npm pack --dry-run/); const commit = at(r, /git commit/);
    expect(pack).toBeGreaterThan(-1); expect(pack).toBeLessThan(commit); expect(phase('release').steps.some((s) => /tarball contains only `src\/`, `README\.md` and `package\.json`/.test(s.text ?? ''))).toBe(true);
  });

  it('V5-06:284 the live bug fix leaves out the optional git bisect, finds the commit through the file history and still closes', () => {
    const t = tools('dev'); expect(at(t, /git bisect/)).toBe(-1); const hist = at(t, /git log -p .*-S'a - b' -- src\/calc\.js/);
    expect(hist).toBeGreaterThan(-1); expect(hist).toBeLessThan(at(t, /Edit .*calc\.js/)); expect(phase('dev').result).toContain('e24e2f4'); expect(phase('dev').tree.diff).toMatch(/-exports\.add = \(a, b\) => a - b;\n\+exports\.add = \(a, b\) => a \+ b;/);
    expect(phase('dev: close-check').closure).toMatchObject({ exit: 0, verdict: 'closable', items: [] });
    // the shipped closure asks for no trace of the optional technique
    expect(D.devVerify.exit).toBe(0); expect(D.devClose).toMatchObject({ verdict: 'closable', items: [] });
  });

  it('V5-06:286 a real release stays open until publish receipt, registry proof and consumer proof exist, while the bug fix without a release needs none of them', () => {
    // live: version 1.0.1 really reached the registry, and a passing npm test did not close the release
    expect(L.published.map((p) => p.version)).toEqual(['1.0.1']); expect(phase('final: consumer use').out.trim()).toBe('25'); expect(phase('final: origin').out).toContain('refs/tags/v1.0.1');
    const live = phase('release: close-check').closure; expect(live).toMatchObject({ exit: 1, verdict: 'not-closable', release: { code: 'release-receipt-missing', requirement: 'R-8' } }); expect(phase('dev: close-check').closure.release).toBeNull();
    expect(phase('release').steps.map((s) => s.text ?? '').join('\n')).toMatch(/Gate vẫn thiếu `operation-verification` và `release-publication`/);
    // shipped closure, one input added at a time
    expect(D.devClose.release ?? null).toBeNull(); expect(D.plan).toBe(0);
    expect([D.relTested, D.relIntent, D.relReceipt].map((c) => [c.verdict, c.release?.code])).toEqual([['not-closable', 'release-receipt-missing'], ['not-closable', 'release-receipt-missing'], ['not-closable', 'release-registry-proof-missing']]);
    expect(D.release.exit, D.release.out).toBe(0); expect([D.relDone.verdict, D.relDone.release ?? null, D.relDone.items]).toEqual(['closable', null, []]);
  });

  it('V5-05:384 the live QC worker runs the tests on the tree that holds both the Tester\'s tests and the Implementer\'s code, and changes nothing', () => {
    const [ba, tester, impl, qc] = data('dispatch', 'team'); expect([ba, tester, impl, qc].map((x) => x.description.split(':')[0])).toEqual(['BA', 'Tester', 'Implementer', 'QC']);
    const by = (d) => tools('team', d.toolUseId); expect(by(tester).filter((s) => /Write|Edit/.test(s.tool)).map((s) => JSON.parse(s.input.replace(/ \[cut\] /, '')).file_path ?? s.input).join()).toContain('test/calc.js'); expect(by(impl).some((s) => s.tool === 'Edit' && /src\/calc\.js/.test(s.input) && /exports\.average/.test(s.input))).toBe(true);
    const seen = by(qc); expect(seen.length).toBeGreaterThan(0); expect(seen.every((s) => ['Bash', 'Read', 'Grep', 'Glob'].includes(s.tool))).toBe(true);
    const run = seen.find((s) => /npm test/.test(s.input)); expect(run.input).toMatch(/cat -n src\/calc\.js.*cat -n test\/calc\.js.*git status --short.*git diff/s); expect(run.result).toContain('calc ok'); expect(run.result).toContain('test/calc.js');
    // the tree QC saw is the tree the closing test run is bound to: no write step follows QC
    const all = phase('team').steps.filter((s) => s.tool); const after = all.slice(all.indexOf(seen.at(-1)) + 1); expect(after.filter((s) => /^(Edit|Write)$/.test(s.tool) || /sed -i|git commit/.test(s.input))).toEqual([]);
    expect(phase('team').tree ?? null).not.toBeNull(); expect(phase('final: npm test').exit).toBe(0);
    // shipped closure: the test run counts for the tree it ran on, and no longer once an integrated file changes
    expect([D.qc.exit, D.integrated.verdict]).toEqual([0, 'closable']); expect(D.changed.verdict).toBe('not-closable'); expect(D.changed.stale.flatMap((x) => x.files)).toEqual(['src/calc.js']);
  });

  it('V5-05:398 the task record keeps the four workers in order with their status, and the command, evidence owner and result that closed the work', () => {
    const starts = data('dispatch', 'team'); const ends = data('dispatch.end', 'team'); expect(starts).toHaveLength(4); expect(ends.map((e) => [e.toolUseId, e.status])).toEqual(starts.map((s) => [s.toolUseId, 'completed']));
    const order = L.events.filter((e) => /^dispatch/.test(e.kind)).map((e) => [e.kind, e.data.toolUseId]); expect(order).toEqual(starts.flatMap((s) => [['dispatch', s.toolUseId], ['dispatch.end', s.toolUseId]])); expect(new Set(starts.map((s) => `${s.taskId} r${s.taskRevision}`)).size).toBe(1);
    // the test run: exact command, exit status and the owning session, not another one
    const run = data('verify.run').find((v) => v.target === starts[0].taskId); expect([run.command, run.status, run.observed.exitCode, run.evidenceOwner]).toEqual(['npm test', 'passed', 0, owner('team')]); expect(owner('team')).not.toBe(owner('dev'));
    const ac = data('ac.update').filter((a) => a.evidence?.taskId === starts[0].taskId).at(-1).evidence; expect([ac.command ?? ac.ref, ac.status, ac.evidenceOwner]).toEqual(['npm test', 'passed', owner('team')]);
    // the flow requirement names the QC worker by its dispatch id
    const flow = data('ac.update').find((a) => a.evidence?.kind === 'review').evidence; expect(flow.ref).toContain(starts[3].toolUseId); expect(flow.ref).toMatch(/BA, Tester, Implementer, QC/); expect(phase('team: close-check').closure.verdict).toBe('closable');
    // shipped hooks and CLI write the same record
    const log = D.log.filter((e) => /^dispatch/.test(e.kind)).map((e) => [e.kind, e.sessionKey, e.data.toolUseId, e.data.status ?? e.data.taskId]); expect(log).toEqual(['BA', 'Tester', 'Implementer', 'QC'].flatMap((id) => [['dispatch', 'T', id, 'T-1'], ['dispatch.end', 'T', id, 'completed']]));
    const v = D.log.find((e) => e.kind === 'verify.run').data; expect([v.command, v.status, v.observed.exitCode, v.evidenceOwner]).toEqual(['npm test', 'passed', 0, createHash('sha256').update('T').digest('hex').slice(0, 12)]);
  });
});
