// @test-size small
// The owner reports of V5-02, V5-05 and V5-06 (docs/release/evidence/v5-b48-l3-{goal,presets,guidance}-report.vi.md). Every figure is
// computed here again from the raw captures; the parts a report does not repeat are linked in v5-b48-l3-remaining.json. Cases: 14
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { WORKER_GUIDANCE_CAP } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';

const text = (p) => fs.readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
const read = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l3-${n}.json`));
const R = Object.fromEntries(['goal', 'presets', 'guidance'].map((k) => [k, text(`docs/release/evidence/v5-b48-l3-${k}-report.vi.md`)]));
const section = (k, h) => { const i = R[k].indexOf(`### ${h}`); expect(i, h).toBeGreaterThan(-1); const j = R[k].slice(i + 4).search(/^#{2,3} /m); return R[k].slice(i, j < 0 ? undefined : i + 4 + j); };
const rows = (s) => s.split('\n').filter((l) => /^\|(?!---)/.test(l)).slice(1).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const by = (k, h) => Object.fromEntries(rows(section(k, h)).map(([a, ...b]) => [a, b]));
const secs = (ms) => (ms / 1000).toFixed(1);
const str = (x) => (typeof x === 'string' ? x : JSON.stringify(x ?? ''));
// events repeat in later snapshots of one run and long payloads were cut, so they are kept as text and counted once
const eventsOf = (phases) => { const seen = new Map(); for (const p of phases) for (const e of p.events ?? []) seen.set(e.id ?? `${e.kind}${e.seq ?? ''}${e.ts ?? e.at ?? ''}${str(e.data).slice(0, 160)}`, { ...e, phase: p.label, raw: str(e.data) }); return [...seen.values()]; };
const goalId = (e) => /"goalId":"([^"]+)"/.exec(e.raw)?.[1];
const J = read('journey').runs.run1; const JE = eventsOf(J.phases); const MAIN = goalId(JE.find((e) => e.kind === 'goal.activate')); const mine = (k) => JE.filter((e) => e.kind === k && goalId(e) === MAIN);
const P = read('presets-live').runs; const A = read('adapters'); const C = read('catalog-live').runs; const PB = read('playbook-live'); const OWN = read('preset-owner'); const INST = read('catalog-installed').run;
const phase = (r, l) => r.phases.find((p) => p.label === l);
const dispatches = (list) => list.filter((e) => e.kind === 'dispatch').map((e) => str(e.data));
const walk = (o, out = []) => { if (o && typeof o === 'object') { if (o.kind === 'dispatch' && o.data) out.push(o); for (const v of Object.values(o)) walk(v, out); } return out; };

describe('owner reports of the goal, preset and guidance workstreams', () => {
  it('V5-02:489 V5-05:487 V5-06:487 the shipped report check accepts each report and refuses it when its remaining work is hidden', () => {
    const closure = { verdict: 'not-closable', status: 'unverified', items: [1], requirements: { satisfied: 0, total: 0 } };
    for (const [k, r] of Object.entries(R)) {
      expect(checkOwnerReport({ reply: r, closure }), k).toEqual({ ok: true, findings: [] });
      const hidden = `${r.slice(0, r.indexOf('## Cần làm thêm'))}## Cần làm thêm\n\nKhông có.\n`; expect(checkOwnerReport({ reply: hidden, closure }).findings.map((f) => f.code), k).toContain('open-items-hidden');
      for (const w of ['Windows và Linux', 'bản phát hành cuối cùng']) expect(r.slice(r.indexOf('## Cần làm thêm')), k).toContain(w);
    }
  });
  it('V5-02:442 the outcome is one live goal from first dispatch through work, checks, review and recovery to a verified close', () => {
    const t = by('goal', 'Từ lúc mở tới lúc đóng'); expect(Object.keys(t)).toEqual(['Mở', 'Làm', 'Kiểm tra', 'Review', 'Phục hồi', 'Đóng']);
    const order = JE.filter((e) => goalId(e) === MAIN).map((e) => e.kind); expect(order.slice(0, 2)).toEqual(['goal.activate', 'dispatch']); expect(mine('goal.activate')).toHaveLength(1); expect(order.at(-1)).toBe('goal.close');
    const done = mine('dispatch.end').filter((e) => /"status":"completed"/.test(e.raw)); expect([done.length, mine('goal.job').length]).toEqual([2, 2]); expect(t['Làm'][0]).toContain('2 worker sửa code, 2 việc nền');
    const seen = J.phases.flatMap((p) => (p.steps ?? []).map((s) => [p.label, str(s.result)])).flatMap(([l, r]) => [...r.matchAll(/(not-)?closable \((\d+)\/(\d+) requirement/g)].map((m) => [l, Boolean(m[1]), Number(m[2]), Number(m[3])])).filter((m) => m[3] === 12);
    expect(seen.map((m) => [m[1], m[2]])).toEqual([[true, 0], [true, 11], [false, 12]]); expect(t['Kiểm tra'][0]).toContain('0 và 11 trên 12');
    // recovery: the host was killed with the job open; the job ended once and was not started again
    const killed = J.phases[0]; expect(killed.killed ?? killed.signal).toBeTruthy(); const job = /"taskId":"([^"]+)"/.exec(mine('goal.job')[0].raw)[1]; expect(mine('goal.job')[0].phase).toBe(killed.label); expect(mine('goal.job.end').filter((e) => e.raw.includes(job))).toHaveLength(1);
    expect(mine('goal.close')[0].raw).toContain('closure-verified'); expect(phase(J, 'A close').out).toContain('closable (12/12'); expect(t['Đóng'][0]).toContain('12 trên 12');
    const N = eventsOf(read('nested').runs.run1.phases); const sol = N.find((e) => e.kind === 'goal.work'); expect(sol.raw).toMatch(/"kind":"sol","stage":"plan","outcome":"APPROVED"/); expect(goalId(sol)).toBe(goalId(N.find((e) => e.kind === 'goal.activate')));
    expect(section('goal', 'Từ lúc mở tới lúc đóng')).toContain('hai phiên khác nhau');
  });
  it('V5-02:489 how the goal continues is reported per host from its own activation record, and the native goal from a live /goal session', () => {
    const t = by('goal', 'Cách giữ mục tiêu trên từng công cụ'); const act = walkKind(A, 'goal.activate'); const of = (h) => act.find((s) => s.includes(`"host":"${h}"`));
    for (const h of ['claude', 'omp', 'codex']) expect(of(h), h).toContain('"mode":"ukit-continuation"');
    expect(of('claude')).toMatch(/"probe":"transcript:goal_status","nativeState":\{"status":"none"\}/); expect(of('omp')).toContain('"status":"unobservable"'); expect(of('codex')).toMatch(/"probe":"app-server:thread\/goal\/get".*thread-not-found/);
    expect(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v[1]]))).toEqual({ 'Claude Code': 'UKit tự theo dõi', omp: 'UKit tự theo dõi', Codex: 'UKit tự theo dõi' }); expect([t['Claude Code'][0], t.omp[0], t.Codex[0]]).toEqual(['Đọc được; phiên này chưa đặt `/goal`', 'Không đọc được từ bên ngoài', 'Có kiểm tra, không tìm thấy phiên']);
    const native = phase(read('dispatch').runs.run2, 'R5 native goal'); expect(native.command).toMatch(/^claude -p /); expect(native.prompt).toMatch(/^\/goal /); expect(str(native.steps)).toMatch(/Goal set:/);
  });
  it('V5-02:493 V5-05:493 V5-06:493 every remaining part named by the row is linked in the task record to accepted rows with resolvable proof', () => {
    const { 'V5-02': a, 'V5-05': b, 'V5-06': c } = read('remaining'); const want = { 'V5-02': ['progress-aware lifecycle', 'stop and explicit resume', 'requirement changes and closure', 'installed verification and efficiency'], 'V5-05': ['effort and justified escalation', 'flexible team contribution', 'runtime fallback and constraints', 'normal installed and upgraded proof'], 'V5-06': ['user customization and migration', 'Rust workflows and deterministic tools', 'independent capabilities and policy interaction', 'catalog adoption and outcome measurement'] };
    for (const [slice, rec] of Object.entries({ 'V5-02': a, 'V5-05': b, 'V5-06': c })) {
      expect(Object.keys(rec)).toEqual(want[slice]); const { requirements: ledger, refs } = JSON.parse(text(`docs/release/v5-trace/${slice}.json`));
      for (const [part, ids] of Object.entries(rec)) for (const id of ids) {
        const row = ledger.find((r) => r.id === id); expect(row?.status, `${slice}:${id} ${part}`).toBe('done'); const tests = JSON.stringify(row.evidence.map((r) => refs[r] ?? r)).match(/tests\/[\w./-]+\.test\.js/g) ?? []; expect(tests.length, `${slice}:${id}`).toBeGreaterThan(0);
        for (const f of new Set(tests)) expect(fs.existsSync(new URL(`../../../${f}`, import.meta.url)), f).toBe(true);
      }
    }
  });
  it('V5-02:495 the goal report states both sides of the delivery comparison with its workload, and says that the candidate is slower', () => {
    const { summary: s, decision, runs } = read('delivery'); const t = by('goal', 'Trước và sau'); const cell = (x) => [`${secs(x.medianWaitMs)} giây`, `${secs(x.minWaitMs)}–${secs(x.maxWaitMs)} giây`, `${x.closable} trên ${x.runs}`];
    expect(t).toEqual({ '5.2.63': cell(s.predecessor), 'Bản thử': cell(s.ordinary), 'Bản thử, có worker': cell(s.delegated) }); expect(str(runs).length).toBeGreaterThan(100);
    const ratio = s.ordinary.medianWaitMs / s.predecessor.medianWaitMs; expect(ratio).toBeGreaterThan(1.25); expect(str(decision)).toMatch(/"met":false/); const p = section('goal', 'Trước và sau'); expect(p).toContain(`**chậm hơn** ${ratio.toFixed(2)} lần, vượt mức 1.25`); expect(p).toContain('chưa đạt');
    const { comparison } = read('baseline'); expect(p).toContain(`${comparison.length} phép đo`); for (const x of comparison) { expect(x.claim).toMatch(/^no improvement and no regression claimed/); expect(x.candidate.minMs).toBeLessThan(x.predecessor.maxMs); expect(x.predecessor.minMs).toBeLessThan(x.candidate.maxMs); }
    expect(p).toMatch(/Cùng một việc nhỏ .* mỗi cách 5 phiên thật/);
  });
  it('V5-05:487 every recorded dispatch keeps the Director on Claude Code with model null, and so does the saved configuration after the update', () => {
    const all = [...walk(P), ...walk(A)].map((e) => str(e.data)); const host = (h) => all.filter((d) => d.includes(`"host":"${h}"`)).length;
    for (const d of all) expect(d).toContain('"director":{"engine":"claude-code","model":null}');
    const t = by('presets', 'Vai điều phối'); expect(t['Lệnh giao việc'][0]).toContain(`${all.length} lần giao việc (${host('claude')} trên Claude Code, ${host('codex')} trên Codex, ${host('omp')} trên omp)`);
    for (const [k, r] of Object.entries(P)) expect(r.config.director, k).toEqual({ engine: 'claude-code', model: null }); expect(P.base.candidate).not.toEqual(P.up5.candidate); expect(section('presets', 'Vai điều phối')).toContain('đây không phải điểm mới');
  });
  it('V5-05:442 V5-05:001 the outcome is bound to live observations: eligibility, preserved presets and an effort that has a reason', () => {
    const t = by('presets', 'Giao việc theo mục tiêu'); const up = P.up5; const d = dispatches(up.events);
    const fb = d.find((x) => /"reason":"quota"/.test(x)); expect(fb).toMatch(/"routeFallback":\{"from":"lite","to":"code"/); expect(phase(up, 'fallback').mode).toBe('live'); const closed = phase(up, 'blocked route: dispatch'); expect(closed).toMatchObject({ mode: 'cli', exit: 1 }); expect(closed.out).toContain('REFUSED'); expect(t['Model đang dùng được'][0]).toMatch(/chuyển sang model code; tắt hết thì lệnh UKit từ chối/);
    expect(up.config.code).toEqual(P.base.config.code); expect(up.config.code.genericModel).toBe('owner-code-model'); expect(up.custom).toEqual(P.base.custom); expect(Object.values(up.custom).every(Boolean)).toBe(true); expect(t['Giữ cài đặt của bạn'][0]).toContain('giữ nguyên');
    const a11 = read('a11'); const raised = a11.assignments.filter((x) => x.recorded.escalatedFrom); expect(raised.length).toBeGreaterThan(0); expect(raised[0].recorded.laneReason).toMatch(/failed=2 check=/); expect(a11.checks.filter((c) => c.red && c.at < raised[0].at).length).toBeGreaterThanOrEqual(2); expect(t['Mức suy nghĩ có lý do'][0]).toContain('sau 2 lần kiểm tra vẫn lỗi');
    for (const l of ['work', 'readonly']) expect(phase(up, l).command).toMatch(/^claude -p /); expect(phase(up, 'ordinary update').command).toBe('ukit update'); expect(phase(up, 'final npm test').exit).toBe(0);
  });
  it('V5-05:495 the before and after of routing and effort are the recorded ones, and one session per version supports no speed claim', () => {
    const pick = (r, t) => { const x = dispatches(r.events).find((s) => s.includes(`"subagentType":"${t}"`)); return [/"tier":"(\w+)"/.exec(x)[1], /"effort":"(\w+)"/.exec(x)[1], x]; };
    expect(pick(P.base, 'ukit-small-task-maintainer').slice(0, 2)).toEqual(['smart', 'high']); expect(pick(P.up5, 'ukit-small-task-maintainer').slice(0, 2)).toEqual(['lite', 'medium']); expect(pick(P.base, 'ukit-deep-reasoner')[1]).toBe('medium'); expect(pick(P.up5, 'ukit-deep-reasoner')[1]).toBe('high'); expect(pick(P.up5, 'ukit-deep-reasoner')[2]).toContain('"applied":"applied-host-input"');
    expect(by('presets', 'Trước và sau')).toEqual({ 'Việc nhỏ chỉ đọc': ['model mạnh, suy nghĩ mức cao', 'model nhẹ, mức vừa'], 'Việc cần quyết định thiết kế': ['mức vừa', 'mức cao, đã áp dụng thật'] });
    const s = section('presets', 'Trước và sau'); expect(phase(P.base, 'work').prompt).toBe(phase(P.up5, 'work').prompt); expect(s).toContain(`${secs(phase(P.base, 'work').ms)} giây trên 5.2.63 và ${secs(phase(P.up5, 'work').ms)} giây trên bản thử`); expect(s).toContain('**không kết luận nhanh hơn**');
  });
  it('V5-06:487 the provenance figures come from the installed inventory, and each changed artifact has the active caller that the report names', () => {
    const o = INST.owned; const s = section('guidance', 'Nguồn gốc và nơi đang dùng'); const n = (x) => (Array.isArray(x) ? x.length : x); const total = n(o.files ?? o.total); expect(s).toContain(`${total} file do UKit quản lý. ${n(o.recorded)} file có ghi mã kiểm tra, ${n(o.exact)} file giống hệt bản gốc trong gói. ${n(o.composed)} file được ghép`);
    expect(o.composed.map((c) => c[0])).toContain('CLAUDE.md'); expect(o.codeReview.src).toBe(o.codeReview.disk);
    const T = 'template_project/.claude/'; const calls = (f, dep) => expect(text(f), `${f} <- ${dep}`).toMatch(new RegExp(`(from |import\\(|HOOK_DIR/|new URL\\(|join\\()[^\\n]*${dep.replace('.', '\\.')}`));
    const t = by('guidance', 'Nguồn gốc và nơi đang dùng'); expect(Object.keys(t)).toHaveLength(4);
    calls(`${T}ukit/index/route-task.mjs`, 'route-catalog.mjs'); calls(`${T}ukit/runtime/skill-router-core.mjs`, 'route-catalog.mjs'); calls(`${T}ukit/index/route-task.mjs`, 'playbook-registry.mjs'); calls(`${T}hooks/skill-router.sh`, 'skill-router-core.mjs'); calls(`${T}ukit/runtime/mission/hooks.mjs`, 'route-task.mjs');
    const settings = JSON.parse(text(`${T}settings.json`)).hooks; expect(str(settings.UserPromptSubmit)).toContain('skill-router.sh'); expect(str(settings.PreToolUse)).toContain('mission-capture.mjs');
    for (const [src, own] of [['routeCatalog', 'route-catalog'], ['playbookRegistry', 'playbook-registry']]) expect(text(`src/index/${src}.js`)).toMatch(new RegExp(`^// Re-export only[^\\n]*\\nexport \\* from '[^']*/${own}\\.mjs';\\n$`)); // one implementation, and the CLI side only passes it on
  });
  it('V5-06:489 required, optional and inapplicable guidance had different effects in the live sessions', () => {
    expect(PB.playbook).toMatch(/1\. PREREQ-7[\s\S]*2\. Optional: use git bisect[\s\S]*4\. Only when the task also releases/); const t = by('guidance', 'Bắt buộc, tùy chọn và không áp dụng'); expect(Object.keys(t)).toHaveLength(3);
    const calls = (l) => PB.phases.find((p) => p.label === l).steps.filter((s) => s.tool).map((s) => `${s.tool} ${str(s.input)}`); const at = (l, re) => calls(l).findIndex((c) => re.test(c));
    for (const l of ['dev', 'release']) { expect(at(l, /git bisect/), l).toBe(-1); expect(PB.phases.find((p) => p.label === l).command, l).toMatch(/^claude -p /); }
    expect(at('dev', /npm test/)).toBeGreaterThan(-1); expect(at('dev', /npm test/)).toBeLessThan(at('dev', /^Edit .*calc\.js/)); expect(at('dev', /npm pack/)).toBe(-1); expect(at('release', /npm pack --dry-run/)).toBeGreaterThan(-1);
  });
  it('V5-06:490 the rule changed the worker edit in both guided runs and in no control run, inside the size limit', () => {
    const { arms } = read('worker-guidance'); expect(new Set(arms.map((a) => a.prompt)).size).toBe(1); const given = (a) => (a.subagentStart.map((s) => s.out || '').join('').match(/<ukit-worker-guidance>.*?<\/ukit-worker-guidance>/s) || [''])[0]; const edit = (a) => a.calls.find((c) => c.by === 'subagent' && c.tool === 'Edit').input.new_string;
    const cell = (n) => { const l = arms.filter((a) => a.arm === n); const sizes = new Set(l.map((a) => given(a).length)); expect(sizes.size, n).toBe(1); return [`${l.filter((a) => edit(a).includes('// ZETA-MARK')).length} trên ${l.length}`, `${[...sizes][0]} ký tự`]; };
    expect(by('guidance', 'Quy định thay đổi cách worker làm')).toEqual({ 'Có nhận quy định': cell('guided'), 'Không nhận': cell('control') }); for (const a of arms) expect(given(a).length).toBeLessThanOrEqual(WORKER_GUIDANCE_CAP);
  });
  it('V5-06:492 after the update one UKit file owns each role, the owner files stay, and a leftover duplicate is named', () => {
    const c = OWN.runs.controlled; const at = (l) => c.find((s) => s.label === l); const files = (s) => Object.fromEntries(s.inventory.claude.files.map((f) => [f.file, f])); const before = files(at('before')); const after = files(at('after update'));
    const twice = (f) => Object.values(f).filter((x) => Object.values(f).some((y) => y.file !== x.file && y.name === x.name)).map((x) => x.file); expect(twice(before)).toEqual(expect.arrayContaining(['debug-agent.md', 'review-agent.md']));
    expect(after['review-agent.md']).toBeUndefined(); expect(twice(after)).toEqual(['bug-debugger.md', 'debug-agent.md']); for (const f of ['debug-agent.md', 'owner-auditor.md']) expect(after[f].sha, f).toBe(before[f].sha); expect(at('update').out).toMatch(/Pruned 2 obsolete .* backups/); expect(at('status').out).toContain('duplicate bug-debugger (bug-debugger.md, debug-agent.md)');
    expect(str(OWN.beforeFix)).toContain('review-agent.md'); const s = section('guidance', 'Mỗi vai chỉ có một bản đang dùng'); for (const w of ['2 file vai cũ', 'có sao lưu', 'giữ file bạn đã sửa', 'báo tên file bị trùng', 'script chạy trên gói đã cài']) expect(s).toContain(w);
  });
  it('V5-06:442 each part of the outcome names its source, and script runs are not presented as live sessions', () => {
    const t = by('guidance', 'Kết quả theo mục tiêu'); expect(Object.fromEntries(Object.entries(t).map(([k, v]) => [k, v[0]]))).toEqual({ 'Dùng đúng hướng dẫn': 'Phiên thật', 'Dùng Skill của bạn': 'Script', 'Giữ phần bạn sửa': 'Script', 'Kiểm tra được': 'Phiên thật' });
    const guide = { dev: /playbooks\/bug-fix\.md/, rust: /skills\/debugging-toolkit\/SKILL\.md/, review: /skills\/code-review\/SKILL\.md/, release: /playbooks\/release\.md/ }; const change = /sed -i|"old_string"|npm version|git commit|npm publish/;
    for (const [l, re] of Object.entries(guide)) { const p = phase(C.up, l); expect(p.command, l).toMatch(/^claude -p /); const calls = p.steps.filter((s) => s.tool).map((s) => str(s.input)); const opened = calls.findIndex((x) => re.test(x)); expect(opened, l).toBeGreaterThan(-1); const edit = calls.findIndex((x) => change.test(x)); expect(edit > -1, l).toBe(l === 'dev' || l === 'release'); if (edit > -1) expect(opened, l).toBeLessThan(edit); }
    const outs = (l, re) => phase(C.up, l).steps.filter((s) => s.tool && re.test(str(s.input))).map((s) => str(s.result)); const dev = outs('dev', /npm test/); expect(dev[0]).toMatch(/^Exit code 1/); expect(dev.at(-1)).toContain('calc ok');
    const rust = outs('rust', /git archive/); expect(rust.map((o) => /^Exit code 101/.test(o))).toEqual([true, false]); expect(rust[1]).toContain('Finished `test` profile'); const cargo = phase(C.up, 'final: cargo test'); expect([cargo.exit, /test result: ok/.test(cargo.out)]).toEqual([0, true]); expect(outs('rust', change)).toEqual([]);
    const step = (l) => INST.steps.find((s) => s.label === l); expect(step('A').out).toContain('.claude/skills/ledger-marker/SKILL.md'); expect(step('predecessor route').out).not.toContain('ledger-marker'); expect(step('A').command.replace('UserPromptSubmit A', 'UserPromptSubmit P')).toBe(step('predecessor route').command);
  });
  it('V5-06:495 the four paired sessions are stated with both times and no improvement claim', () => {
    const cell = (l) => [`${secs(phase(C.base, l).ms)} giây`, `${secs(phase(C.up, l).ms)} giây`]; for (const l of ['dev', 'rust', 'review', 'release']) expect(phase(C.base, l).prompt, l).toBe(phase(C.up, l).prompt);
    expect(by('guidance', 'Trước và sau')).toEqual({ 'Sửa lỗi': cell('dev'), Rust: cell('rust'), Review: cell('review'), 'Phát hành': cell('release') }); const s = section('guidance', 'Trước và sau'); expect(s).toContain('**không nhanh hơn**'); expect(s).toContain('chỉ có một phiên'); expect(s).toContain('máy đang bận');
    for (const l of ['dev', 'rust', 'review', 'release']) expect(phase(C.up, l).ms, l).toBeGreaterThan(phase(C.base, l).ms);
  });
});

function walkKind(o, kind, out = []) { if (o && typeof o === 'object') { if (o.kind === kind && o.data) out.push(str(o.data)); for (const v of Object.values(o)) walkKind(v, kind, out); } return out; }
