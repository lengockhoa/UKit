// @test-size heavy
// V5-06 evidence authority, Skill boundaries, Rust checks and adoption counters on an installed project.
// CAPTURE: v5-b48-l3-catalog-installed.json (the packed candidate over a 5.2.63 project, harness-written hook payloads). DRIVE: the same scenario with this checkout's CLI (_l3-catalog-drive.js). Cases: 19.
import { beforeAll, describe, expect, it } from 'vitest';
import { load } from './_l3-drive.js';
import { CARGO, drive } from './_l3-catalog-drive.js';

const cap = load('catalog-installed'); const C = cap.run; let D; const arms = () => [['drive', D], ['capture', C]]; const each = (f) => { for (const [n, d] of arms()) f(d, n); };
const st = (d, l) => { const s = d.steps.find((x) => x.label === l); if (!s) throw new Error(`no step ${l}`); return s; }; const ix = (d, l) => d.steps.findIndex((x) => x.label === l);
const row = (d, l, text) => { const i = d.rustRuns.at(-1).expected.concat(d.updateRuns[0].expected).find((e) => e.text.includes(text)).ac.replace('AC', 'R'); return st(d, l).report.audit.find((a) => a.id === i); };
const table = (out) => Object.fromEntries(out.split('\nskills\n')[1].split('\n\n')[0].split('\n').slice(1).map((l) => l.trim().split('\t')).map(([k, t, j, a]) => [k, [Number(t), Number(j), a]]));
const RUN = 'cargo test -p acme --manifest-path native/Cargo.toml'; const PORT = 'port_ok must accept ports'; const NAMES = 'names Acme on port_ok';
beforeAll(() => { D = drive({ cargoBin: CARGO }); }, 400000);

describe('b48 lane 3: evidence authority and Skill adoption in an installed project', () => {
  it('V5-06:129 a worker report, a command that UKit ran and another session each have their own authority over a requirement', () => {
    each((d) => {
      expect(st(d, 'A worker end').command).toBe('PostToolUse Agent wa'); expect(d.dispatchEnds.find((e) => e[0] === 'wa')[1]).toBe('completed'); expect(st(d, 'A after worker').report.requirements.satisfied).toBe(0);
      expect(st(d, 'A verify').out).toMatch(/verified AC-/); expect(st(d, 'A verified').report.requirements.satisfied).toBe(2);
      // Session Z may add evidence for its own request only.
      expect(st(d, 'Z verify').out).toMatch(/\d+ acceptance criterion\(s\) belong to another session's request and were left to it/); const ok = (l) => st(d, l).report.audit.filter((a) => a.outcome === 'satisfied').map((a) => a.id); expect(ok('Z close').filter((i) => !ok('U close').includes(i))).toEqual([st(d, 'Z close').report.audit.at(-1).id]);
    });
  });
  it('V5-06:140 the check that the installed helper names is the command that UKit runs and records', () => {
    each((d) => {
      const helper = st(d, 'verify helper rust'); expect(helper.command).toMatch(/^node \.claude\/ukit\/index\/verify-context\.mjs/); expect(helper.out).toMatch(/autoRunPrimary: yes/); const named = /^commands: (.+)$/m.exec(helper.out)[1]; expect(named).toBe(RUN);
      expect(st(d, 'R verify').command).toContain(`verify all test ${named} --run`); expect(d.rustRuns[0]).toMatchObject({ invocation: named, status: 'passed', observed: { exitCode: 0 } }); expect(row(d, 'R verified', PORT).results).toEqual([expect.objectContaining({ kind: 'test', ref: named })]);
      expect(st(d, 'verify helper js').out).not.toMatch(/cargo/);
    });
  });
  it('V5-06:188 a Rust result is reused while its file is unchanged, and not after an edit', () => {
    each((d) => {
      expect(st(d, 'R verified again').report.audit).toEqual(st(d, 'R verified').report.audit); expect(row(d, 'R verified again', PORT).outcome).toBe('satisfied');
      // Close checks ran in between; the only cargo runs are the two that were asked for.
      expect(d.rustRuns).toHaveLength(d.steps.filter((s) => s.label.startsWith('R verify')).length); expect(row(d, 'R changed', PORT).outcome).toBe('stale'); expect(st(d, 'R changed').report.stale.every((s) => s.files.join() === 'native/src/lib.rs')).toBe(true);
    });
  });
  it('V5-06:189 each Rust worker gets the requirement of its own request, and the first ones keep their ids when a third is added', () => {
    each((d) => {
      const id = (t) => row(d, 'R final', t); const [w1, w2] = d.rustDispatches; expect(w1.anchors.some((a) => a.startsWith(`${id(PORT).id} (${id(PORT).promptId} `))).toBe(true); expect(w1.files).toEqual(['native/src/lib.rs']);
      expect(w2.anchors.some((a) => a.startsWith(`${id(NAMES).id} (${id(NAMES).promptId} `))).toBe(true); const js = st(d, 'A verified').report.audit.map((a) => a.id); for (const a of [...w1.anchors, ...w2.anchors]) expect(js).not.toContain(a.split(' ')[0]);
      expect(st(d, 'R final').report.audit.slice(0, -1).map((a) => [a.id, a.promptId])).toEqual(st(d, 'R verified').report.audit.map((a) => [a.id, a.promptId]));
    });
  });
  it('V5-06:190 a Rust worker that says "cargo test passed" adds no evidence; the run that UKit owns does', () => {
    each((d) => {
      expect(d.dispatchEnds.find((e) => e[0] === 'wr')[1]).toBe('completed'); expect(row(d, 'R after worker', PORT)).toMatchObject({ outcome: 'unverified', results: [] }); expect(row(d, 'R verified', PORT).outcome).toBe('satisfied');
      for (const r of d.rustRuns) { expect(r.owner).toMatch(/^[0-9a-f]{12}$/); expect(r.expected.map((e) => e.text).join()).not.toMatch(/calc\.js|ledger/); } expect(new Set(d.rustRuns.map((r) => r.owner)).size).toBe(1); expect(d.updateRuns[0].owner).not.toBe(d.rustRuns[0].owner);
    });
  });
  it('V5-06:201 a Skill is chosen for its own subject, requires nothing by itself and gives no authority against the owner', () => {
    each((d) => {
      const s = (l) => st(d, l).state.skills; expect(s('R')).toContain('rust'); for (const l of ['A', 'B', 'C']) expect(s(l)).not.toContain('rust'); expect(s('B')).toEqual(['code-review']); expect(s('A')).not.toContain('code-review');
      for (const l of ['A', 'B', 'C', 'R']) { expect(st(d, l).state.policy.required).toEqual([]); expect(st(d, l).state.policy.activeSkillIds).toEqual(s(l)); }
      // The Skills of session A are still in its policy record, and the owner STOP refuses its worker all the same.
      expect(st(d, 'stop').state.policy.activeSkillIds).toEqual(s('A')); expect(st(d, 'stopped worker').out).toMatch(/"permissionDecision":"deny"/);
    });
  });
  it('V5-06:212 a Skill choice, its dispatch and its Goal stay with the session that asked', () => {
    each((d) => {
      for (const [l, id] of [['A', 'wa'], ['B', 'wb']]) { const w = d.dispatches.find((x) => x.id === id); expect([w.session, st(d, l).state.sessionId]).toEqual([l, l]); expect(d.auditAB.find((a) => a.taskInstanceId === st(d, l).state.taskInstanceId).skillIds).toEqual(st(d, l).state.skills); }
      const [a, b] = ['wa', 'wb'].map((id) => d.dispatches.find((x) => x.id === id)); expect(a.goalId).not.toBe(b.goalId); expect(a.taskId).not.toBe(b.taskId); expect(a.anchors).not.toEqual(b.anchors);
      const back = st(d, 'stop').state; expect([back.sessionId, back.taskInstanceId]).toEqual(['A', st(d, 'A').state.taskInstanceId]);
    });
  });
  it('V5-06:213 the prompt event, the text it carried, the answer and the records it wrote are all kept', () => {
    each((d) => {
      const s = st(d, 'B'); expect(s.command).toBe(`UserPromptSubmit B: ${s.state.prompt}`); expect(s.exit).toEqual([0]);
      const said = JSON.parse(s.out.trim().split('\n').find((l) => l.startsWith('{'))).hookSpecificOutput; expect(said.hookEventName).toBe('UserPromptSubmit'); expect(said.additionalContext).toContain('Read skills: .claude/skills/code-review/SKILL.md');
      expect(d.auditAB.filter((a) => a.requestKey === s.state.requestKey)).toHaveLength(1); const before = st(d, 'A verified').report.audit.length; expect(st(d, 'R after worker').report.audit.length).toBeGreaterThan(before);
    });
  });
  it('V5-06:214 under review guidance the independent commands ran, and the reviewed file did not change', () => {
    each((d) => {
      expect(st(d, 'B').state).toMatchObject({ skills: ['code-review'], mode: 'review-release' }); for (const l of ['B npm test', 'B git diff']) expect(st(d, l).exit).toBe(0); expect(st(d, 'B npm test').out).toContain('calc ok');
      expect(d.source).toBe('exports.add = (a, b) => a + b;\n'); expect(st(d, 'B worker end').exit).toEqual([0]);
    });
    const live = load('catalog-live').runs.up.phases.find((p) => p.label === 'review'); expect(live.steps.some((s) => s.tool === 'Bash')).toBe(true); expect(live.steps.some((s) => ['Edit', 'Write'].includes(s.tool))).toBe(false);
  });
  it('V5-06:218 the owner STOP is checked before the effect: a worker does not start and a push is not recorded as intended', () => {
    each((d) => {
      const w = st(d, 'stopped worker'); expect(w.command).toBe('PreToolUse Agent ws'); expect(w.out).toMatch(/"permissionDecision":"deny"/); expect(d.dispatchEnds.at(-1)).toEqual(['ws', 'killed', 'owner-stop']);
      expect(st(d, 'stopped intent')).toMatchObject({ exit: 1 }); expect(st(d, 'stopped intent').out).toMatch(/owner STOP is in effect[^\n]*no new job or side effect \(commit\/tag\/publish\)/);
      // The same call before the STOP was admitted.
      expect(st(d, 'A worker').out).not.toMatch(/"permissionDecision":"deny"/);
    });
  });
  it('V5-06:219 the same request reuses the Skill decision, and a changed Skill set makes a new one', () => {
    each((d, arm) => {
      // The recorded package kept the quick first answer for a repeated request; now the finished route is carried forward.
      const [a, b] = ['R', 'R again'].map((l) => st(d, l).state); expect(b.source).toBe(arm === 'drive' ? 'skill-router' : 'skill-router-provisional'); expect(a.source).toBe('skill-router'); expect([b.requestKey, b.skills, b.mode]).toEqual([a.requestKey, a.skills, a.mode]); expect(d.audit.filter((x) => x.requestKey === a.requestKey)).toHaveLength(1);
      const lost = st(d, 'no skill').state; expect(lost.prompt).toBe(st(d, 'B').state.prompt); expect(lost.skills).toEqual([]); expect(lost.source).toBe('skill-router');
    });
  });
  it('V5-06:220 a new request changes the Skill set and leaves the earlier requirement references as they were', () => {
    each((d) => {
      expect(st(d, 'R').state.skills).toEqual(['rust', 'debugging-toolkit']); expect(st(d, 'R steered').state.skills).toEqual(['rust']); expect(st(d, 'R steered').state.requestKey).not.toBe(st(d, 'R').state.requestKey);
      const at = (l) => { const r = row(d, l, PORT); return [r.id, r.promptId, [...new Set(r.results.map((x) => x.acId))]]; }; expect(at('R final')).toEqual(at('R verified')); expect(row(d, 'R final', NAMES).promptId).not.toBe(row(d, 'R final', PORT).promptId);
    });
  });
  it('V5-06:221 each installed diagnostic has its own effect: status, doctor, diff and metrics', () => {
    each((d) => {
      expect(st(d, 'status').exit).toBe(0); expect(st(d, 'status').out).toMatch(/Director:\s+claude-code/); expect(st(d, 'status').out).toMatch(/Worker lanes:.*owner-code-model/); expect(st(d, 'doctor')).toMatchObject({ exit: 0 }); expect(st(d, 'doctor').out).toContain('All checks passed.');
      // With one managed Skill gone, diff names it. Doctor does not: that is its current reach, kept here as observed.
      expect(st(d, 'diff without skill').out).toContain('- [create] code-review-skill -> .claude/skills/code-review/SKILL.md'); expect(st(d, 'doctor without skill').out).toContain('All checks passed.'); expect(st(d, 'doctor without skill').out).not.toContain('code-review-skill');
      expect(table(st(d, 'metrics').out)['ledger-marker']).toEqual([1, 1, '1.00']);
    });
  });
  it('V5-06:227 the Vietnamese report gives activation, execution and ownership with the numbers of the run', () => {
    const r = cap.reportVi; expect(r.match(/^## .+$/gm)).toEqual(['## Kích hoạt', '## Thực thi', '## Quyền sở hữu', '## Chưa quan sát']); const n = (re) => { const m = re.exec(r); if (!m) throw new Error(String(re)); return m.slice(1).map(Number); };
    for (const [k, v] of Object.entries(C.accuracyLater.skills)) expect(n(new RegExp(`${k} (?:được chọn )?(\\d+) lần`))).toEqual([v.triggers]); expect(st(C, 'predecessor route').state.skills).not.toContain('ledger-marker'); expect(r).toMatch(/bản 5\.2\.63 với cùng câu lệnh không chọn Skill này/);
    const refused = C.dispatchEnds.filter((e) => e[2] === 'owner-stop').length; expect(n(/(\d+) lượt giao việc, (\d+) lượt chạy xong, (\d+) lượt bị từ chối/)).toEqual([C.stopDispatches.length, C.dispatchEnds.filter((e) => e[1] === 'completed').length, refused]);
    expect(n(/cargo test (\d+) lần và ukit install (\d+) lần/)).toEqual([C.rustRuns.length, C.updateRuns.length]); const q = st(C, 'Z close').report; expect(n(/có (\d+)\/(\d+) yêu cầu đạt/)).toEqual([q.requirements.satisfied, q.requirements.total]); expect(q.items.join()).toMatch(/release-receipt-missing/); expect(r).toMatch(/thiếu biên nhận publish/);
    expect(n(/(\d+) file do UKit quản lý/)).toEqual([C.owned.files]); expect(n(/(\d+) file nhị phân/)).toEqual([C.owned.noItem.length]); expect(C.after.managedEdit).toBe(false); expect(r).toMatch(/đã bị bản của UKit thay thế/); expect(r).toMatch(/Chưa chạy kịch bản này trên omp, Codex, Windows và Linux/);
  });
  it('V5-06:232 adoption is read from the existing route audit, config key and CLI command, without a second store', () => {
    each((d) => {
      for (const [l, a] of [['metrics', d.accuracy], ['metrics later', d.accuracyLater]]) { expect(st(d, l).command).toBe('ukit metrics'); expect(Object.fromEntries(Object.entries(table(st(d, l).out)))).toEqual(Object.fromEntries(Object.entries(a.skills).map(([k, v]) => [k, [v.triggers, v.joined, v.accuracy === null ? 'n/a' : v.accuracy.toFixed(2)]]))); }
      for (const a of d.audit) expect(a).toMatchObject({ requestKey: expect.stringMatching(/^route-v3:/), taskInstanceId: expect.stringMatching(/^task-/), skillIds: expect.any(Array) }); expect(d.accuracyLater.auditRowsScanned).toBe(d.audit.length);
      expect(st(d, 'metrics off').out).toMatch(/\nskills\n {2}\(none\)/);
    });
  });
  it('V5-06:237 a later process counts the whole history again from the audit rows', () => {
    each((d) => {
      const count = (rows) => rows.flatMap((a) => a.skillIds ?? []).reduce((m, k) => ({ ...m, [k]: (m[k] ?? 0) + 1 }), {}); const of = (a) => Object.fromEntries(Object.entries(a.skills).map(([k, v]) => [k, v.triggers]));
      expect(of(d.accuracyLater)).toEqual(count(d.audit)); expect(of(d.accuracy)).toEqual(count(d.auditAB)); for (const [k, v] of Object.entries(of(d.accuracy))) expect(of(d.accuracyLater)[k]).toBeGreaterThanOrEqual(v); expect(ix(d, 'state lost')).toBeLessThan(ix(d, 'metrics later'));
      const old = d.auditAB.map((a) => a.requestKey); expect(d.audit.map((a) => a.requestKey)).toEqual(expect.arrayContaining(old));
    });
  });
  it('V5-06:238 an accuracy number appears only with the switch on, a routed row and a joined result of the work', () => {
    each((d) => {
      const t = table(st(d, 'metrics later').out); expect(t['ledger-marker'][2]).toBe('1.00'); expect(t['debugging-toolkit']).toEqual([expect.any(Number), 0, 'n/a']); expect(t['debugging-toolkit'][0]).toBeGreaterThan(0);
      // A report-only review is joined and still gives no score, because no edit was asked for.
      expect(t['code-review'][1]).toBeGreaterThan(0); expect(t['code-review'][2]).toBe('n/a'); expect(d.accuracyLater.skills['code-review'].reportOnly).toBe(t['code-review'][1]);
      expect(t).not.toHaveProperty('postgres'); expect(st(d, 'metrics off').out).not.toContain('ledger-marker'); expect(d.accuracyOff).toEqual(d.accuracyLater);
    });
  });
  it('V5-06:352 the task record keeps the command that regenerated the packaged guidance, its owner and its status', () => {
    each((d) => {
      const [r] = d.updateRuns; expect(r).toMatchObject({ session: 'U', invocation: 'ukit install', status: 'passed', observed: { exitCode: 0, timedOut: false } }); expect(r.owner).toMatch(/^[0-9a-f]{12}$/);
      const q = row(d, 'U close', 'Update UKit in this project'); expect(q).toMatchObject({ outcome: 'satisfied', results: [expect.objectContaining({ kind: 'test', ref: 'ukit install' })] }); expect(row(d, 'Z close', 'Update UKit in this project')).toEqual(q);
      const merged = (o) => o.composed.filter(([, how]) => how !== 'skip'); expect(merged(d.ownedEnd)).toEqual(merged(d.owned)); expect(d.ownedEnd.missing).toEqual(d.owned.missing); expect(d.ownedEnd.missing.filter((p) => /\.(md|mjs|sh|json|yml|js)$/.test(p))).toEqual([]); expect(d.ownedEnd.codeReview.disk).toBe(d.ownedEnd.codeReview.src);
    });
  });
  it('V5-06:375 the owner rule that must survive the update is its own requirement with the same command, owner and status', () => {
    each((d) => {
      const e = d.updateRuns[0].expected; expect(e.map((x) => x.text)).toEqual(['Verified: Update UKit in this project', 'Verified: My own rules in CLAUDE.md must stay']); expect(st(d, 'U verify all').command).toContain('--files CLAUDE.md'); expect(d.updateRuns[0].status).toBe('passed');
      const q = row(d, 'U close', 'My own rules in CLAUDE.md'); expect(q.results).toEqual([expect.objectContaining({ acId: e[1].ac, kind: 'test', ref: 'ukit install' })]); expect(d.end.section).toBe(true); expect(d.end.skill).toBe(d.before.skill); expect(d.end.key).toEqual({ x: 1 });
    });
  });
});
