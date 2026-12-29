// @test-size heavy
// The two baseline runs (ordinary long request, installed /ukit:sol-review): first dispatch, Playbook rules in real actions, the first correction on the production Stop seam, and the Director before its consolidation. Shipped hooks are driven on one installed project. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './_l3-drive.js';
import { installed } from './_l3-installed.js';

const rec = (n) => JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/evidence/v5-b48-l3-${n}.json`), 'utf8'));
const J = rec('journey'); const N = rec('nested'); const R = rec('playbook-rules'); const P = rec('presets-live').runs;
const phase = (run, l) => (run === 'A' ? J : N).runs.run1.phases.find((x) => x.label.startsWith(l));
const text = (x) => (typeof x === 'string' ? x : JSON.stringify(x));
const events = (I) => { const d = I.file('.ukit/storage/mission'); return fs.readdirSync(d, { recursive: true }).filter((f) => /events.*\.jsonl$/.test(f)).flatMap((f) => fs.readFileSync(path.join(d, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))).sort((a, b) => a.seq - b.seq); };
let I; const X = {};
beforeAll(() => {
  I = installed({ 'package.json': '{"name":"fx","version":"1.0.0","scripts":{"test":"node test.js"}}', 'src/a.js': 'exports.add = (a, b) => a - b;\n', 'src/b.js': 'exports.mul = (a, b) => a + b;\n', 'test.js': 'process.exit(0)\n' }, 'l3-first-');
  expect(I.ukit('install').exit).toBe(0);
  I.say('A', 'Add a function neg(a) to src/a.js that returns -a.'); X.beforeDispatch = events(I);
  const call = { tool_name: 'Agent', tool_use_id: 'w1', tool_input: { description: 'add neg', subagent_type: 'feature-implementer', prompt: '[ukit-task T-1] Add neg(a) to src/a.js' } };
  X.pre = I.event('A', 'PreToolUse', call); X.afterDispatch = events(I); I.event('A', 'PostToolUse', { ...call, tool_response: { content: [{ type: 'text', text: 'done' }] } });
  I.say('B', 'Two things please. 1) Add a function sub(a, b) to src/b.js that returns the difference. 2) Add a function dbl(a) to src/b.js that returns a * 2.');
  for (const [s, f, line] of [['A', 'src/a.js', 'exports.neg = (a) => -a;\n'], ['B', 'src/b.js', 'exports.sub = (a, b) => a - b;\n']]) I.edit(s, f, 'exports.', `${line}exports.`);
  for (const s of ['A', 'B']) I.bash(s, 'npm test');
  const stop = (s) => I.event(s, 'Stop', { stop_hook_active: false }).out; X.stopB = stop('B'); X.stopA = stop('A'); X.status = I.ukit('status').out;
}, 600_000);
afterAll(() => { for (let i = 0; i < 5; i += 1) try { I?.clean(); break; } catch { /* a detached helper is still writing */ } });

describe('baseline runs, first correction and normal callers', () => {
  it('V5-02:500 first dispatch is traced through one ordinary long request and one installed sol-review run, and the shipped hook does the same', () => {
    for (const [run, l, cmd] of [['A', 'A1', /^This calc package has two bugs/], ['S', 'S1', /^\/ukit:sol-review /]]) {
      const p = phase(run, l); expect(p.mode).toBe('live'); expect(p.command).toMatch(/^claude -p /); expect(p.prompt).toMatch(cmd);
      const ev = p.events; const at = (k) => ev.findIndex((e) => e.kind === k); const d = at('dispatch'); expect(at('goal.activate')).toBe(d - 1); expect(at('dispatch.end')).toBeGreaterThan(d);
      const goal = ev[d - 1].data.goalId; const disp = typeof ev[d].data === 'string' ? ev[d].data : JSON.stringify(ev[d].data); expect(disp).toContain(goal);
      const launch = p.steps.find((s) => s.tool === 'Agent'); expect(disp).toContain(launch.id); expect(ev[d - 1].data.sessionKey).toBe(p.command.match(/--session-id (\S+)/)[1]);
    }
    expect(phase('S', 'S1').events.find((e) => e.data.kind === 'sol').data.outcome).toBe('APPROVED');
    expect(X.beforeDispatch.some((e) => e.kind === 'goal.activate')).toBe(false);
    const k = X.afterDispatch.map((e) => e.kind); expect(k.filter((x) => x === 'goal.activate')).toHaveLength(1); expect(k.indexOf('goal.activate')).toBeLessThan(k.indexOf('dispatch'));
  });
  it('V5-02:036 each named Playbook rule is in the shipped Playbook, was read in the run, and governs an action or proof that the run shows', () => {
    const shipped = fs.readFileSync(path.join(REPO, R.playbook), 'utf8').replace(/\s+/g, ' ');
    const seen = {
      reproduce: (s) => /-1 !== 5/.test(text(s.result)) && /mul\(4,3\)= 7/.test(text(s.result)), smallest: (s) => s.tool === 'Edit' && s.input.old_string.length <= 6 && s.input.new_string.length === s.input.old_string.length,
      sameSurface: (s) => s.input.command === 'npm test' && /quick ok/.test(s.result), siblings: (s) => /src\/\*/.test(s.input.command) && /test\/\*/.test(s.input.command), reply: (s) => ['a - b', 'a + b', 'a * b', 'npm test', 'test:slow', 'feature-implementer'].every((w) => s.includes(w)),
    };
    expect(R.rules.map((r) => r.id).sort()).toEqual(Object.keys(seen).sort());
    for (const r of [...R.rules, ...R.notGoverning, ...R.partlyFollowed]) expect(shipped, r.rule).toContain(r.rule);
    for (const run of ['A', 'S']) {
      const first = phase(run, run === 'A' ? 'A1' : 'S1'); expect(first.steps.some((s) => /playbooks\/bug-fix\.md/.test(text(s.input)))).toBe(true);
      for (const r of R.rules) { expect(['action', 'proof obligation']).toContain(r.governs); const [l, i] = r[run]; const p = phase(run, l); expect(seen[r.id](i === 'result' ? p.result.result : r.id === 'reply' ? p.steps[i].text : p.steps[i]), `${run} ${r.id}`).toBe(true); }
      const edit = first.steps.findIndex((s) => s.tool === 'Edit'); expect(R.rules.find((r) => r.id === 'reproduce')[run][1]).toBeLessThan(edit);
    }
  });
  it('V5-02:037 the first correction is one shipped file and it is proven at the installed Stop hook of two sessions', () => {
    const f = R.firstCorrection; const c = J.changes[0]; expect(c.commit).toBe(f.commit); expect(c.files).toHaveLength(1); expect(c.files[0].file).toBe('template_project/.claude/ukit/runtime/stop-coordinator.mjs'); expect(c.files[0].added + c.files[0].removed).toBeLessThan(50);
    expect(J.changes[1].files.length).toBeGreaterThan(c.files.length); expect(J.judgement.find((x) => x.id === 'isolation').met).toBe(true);
    expect(X.stopB).toContain('src/b.js'); expect(X.stopB).not.toContain('src/a.js'); expect(X.stopA).not.toContain('src/b.js'); expect(X.stopA).not.toContain('"decision": "block"'); // A's single order was edited and then proved by npm test: its end is released at once, no repeated refusal
  });
  it('V5-05:034 a normal Claude Code worker launch was observed before the Director resolvers became one, and it binds the same Director afterwards', () => {
    // b4339883 made one Director resolver of two; up4 ran on its ancestor 1712c558, base on the published 5.2.63 before the update migrated the project
    const director = (run) => { const p = run.phases.find((x) => x.label === 'work'); expect(p.mode).toBe('live'); expect(p.exit).toBe(0); return run.events.filter((e) => e.kind === 'dispatch').map((e) => (typeof e.data === 'string' ? JSON.parse(e.data) : e.data).director); };
    expect(P.up4.candidate.commit).toMatch(/^1712c558/); expect(P.up5.candidate.commit).toMatch(/^b4339883/); expect(P.base.candidate.version).toBe('5.2.63'); expect([P.base.date < P.up4.date, P.up4.date < P.up5.date]).toEqual([true, true]);
    for (const run of [P.base, P.up4, P.up5]) { const d = director(run); expect(d.length).toBeGreaterThan(1); for (const x of d) expect(x).toEqual({ engine: 'claude-code', model: null }); }
    const now = X.afterDispatch.find((e) => e.kind === 'dispatch').data; expect(now.director).toEqual({ engine: 'claude-code', model: null }); expect(X.pre.out).not.toContain('"deny"');
  });
});
