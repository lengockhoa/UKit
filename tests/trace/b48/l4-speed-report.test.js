// V5-12 report record: every number in the Vietnamese report is computed again here from the recorded journeys, and every
// statement about files, commits and cases is compared with git and with the test files. Cases: 12, light, no fixture.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareRuns } from '../../../scripts/bench/speed-compare.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { REPO, json } from './l4-memory-drive.mjs';
import { ARMS, CHG, G, L, LV, M, Q, R, S, asRecord, git, range, suiteRuns, uniq } from './l4-speed-record.mjs';

const P = json('docs/release/evidence/v5-b48-l4-speed-report.json'); const report = P.reportVi.join('\n'); const text = (f) => fs.readFileSync(path.join(REPO, f), 'utf8'); const ledger = json('docs/release/v5-trace/V5-12.json');
const cases = fs.readdirSync(path.join(REPO, 'tests/trace/b48')).filter((f) => /^l4-speed-.*\.test\.js$/.test(f)).map((f) => text(`tests/trace/b48/${f}`)).join('\n');
const line = (t) => { const l = report.split('\n').find((x) => x.includes(t)); expect(l, t).toBeTruthy(); return l; }; const dec = (ms) => (ms / 1000).toFixed(1).replace('.', ',');
const sec = (l) => range(l).map(dec).join('–'); const mb = (l) => range(l).join('–'); const of = (a, f) => suiteRuns.filter((r) => r.a === a).map(f); const one = (l) => { expect(uniq(l)).toHaveLength(1); return l[0]; };
const fixes = ARMS.flatMap((a) => S.live.fix[a]); const spent = (k) => fixes.map((r) => r.session.segments.filter((s) => s.kind === k).reduce((t, s) => t + s.to - s.from, 0));

describe('V5-12 report', () => {
  it('V5-12:001 the slice is in the shipped files of this branch and ran through the installed commands, with a goal that was opened, proven and closed', () => {
    for (const c of P.checkout.commits) { expect(git('merge-base', '--is-ancestor', c, 'HEAD').status, c).toBe(0); expect(git('show', '--name-only', '--format=', c, '--', 'template_project').stdout.trim(), c).not.toBe(''); }
    expect([P.checkout.speedCandidate, P.checkout.loopCandidate]).toEqual([R.candidate.commit, Q.candidate.commit]); for (const j of [R, Q]) expect(j.candidate.installedVersion).toBe(j.candidate.version); expect([M.cand.version, M.cand.projectVersion]).toEqual([R.candidate.version, R.candidate.version]);
    expect(M.cand.closeEarly.verdict).toBe('not-closable'); expect(M.cand.verify).toMatchObject({ exit: 0 }); expect(M.cand.verify.command).toMatch(/^ukit mission verify AC-1 test .*--run$/); const e = M.cand.detail.evidence[0]; expect(e).toMatchObject({ status: 'passed', runBound: { exitCode: 0, via: 'run' }, reqId: 'R-1' }); expect(e.candidate.head).toMatch(/^[0-9a-f]{40}$/); expect(M.cand.closeAfterAll).toMatchObject({ verdict: 'closable', requirements: { total: 1, satisfied: 1 } });
    expect(P.master).toMatchObject({ ref: ledger.sources[0].ref, sha256: ledger.sources[0].sha256 }); for (const [id, sha] of Object.entries(P.master.rows)) expect(ledger.requirements.find((r) => r.id === id).textSha, id).toBe(sha);
  });
  it('V5-12:035 who may write is written down and was kept, nothing outside was changed, and each lasting effect has one controller in the shipped code', () => {
    const a = P.authority; expect(a.externalEffects).toEqual([]); for (const w of ['push', 'tag', 'publish']) expect(a.mayNot).toContain(w); expect(a.controllers).toHaveLength(4); for (const c of a.controllers) expect(text(c.file), c.symbol).toMatch(new RegExp(`export (?:async )?function ${c.symbol}\\b`));
    const files = git('log', '--name-only', '--format=', `${P.checkout.startedFrom}..${P.checkout.commits.at(-3)}`).stdout.split('\n').filter(Boolean); expect(files.length).toBeGreaterThan(10); expect(files.filter((f) => !a.mayWrite.some((d) => f.startsWith(d)))).toEqual([]); expect(JSON.stringify(S.delivery.runs)).not.toMatch(/npm publish/);
  });
  it('V5-12:227 baseline, final value, memory and processes, and the change behind them are in the Vietnamese report', () => {
    expect(checkOwnerReport({ reply: report, delivery: 'vi' })).toMatchObject({ ok: true });
    for (const n of LV) { const f = (a, g) => G.levels[n][a].map(g); expect(report).toContain(`| ${n} | ${sec(f('prev', (r) => r.ms))} giây | ${sec(f('cand', (r) => r.ms))} giây | ${mb(f('prev', (r) => r.sampled.peakTreeRssMb))} MB | ${mb(f('cand', (r) => r.sampled.peakTreeRssMb))} MB |`); }
    const [p, c] = ARMS.map((a) => one(of(a, (r) => r.phases.processes.list))); expect(line('**Tổng chi phí**')).toContain(`giảm từ ${p} xuống ${c}`); expect(line('**Tổng chi phí**')).toContain('hiệu quả trực tiếp của thay đổi đầu tiên');
    const m = (a) => G.levels[8][a].map((r) => r.sampled.peakTreeRssMb); expect(Math.min(...m('cand'))).toBeGreaterThan(Math.max(...m('prev'))); expect(line('**Thời gian cả bộ test**')).toContain('bản thử dùng nhiều bộ nhớ hơn'); expect(CHG.changes.find((x) => x.slice === 'suite-listing').scope).toMatch(/^One vitest listing/);
  });
  it('V5-12:482 A09, A10, A22, A23, A24 and A27 each point to an existing case', () => {
    expect(P.acceptance.map((a) => a.id)).toEqual(['A09', 'A10', 'A22', 'A23', 'A24', 'A27']); for (const a of P.acceptance) { expect(text(a.file), a.id).toContain(`it('${a.title}`); expect(a.open, a.id).toBeUndefined(); }
    const by = Object.fromEntries(P.acceptance.map((a) => [a.id, a])); expect(by.A27.reading).toBe(CHG.a27.reading); expect(line('test bị ngắt')).toContain('chạy lại toàn bộ');
    const w = json(by.A24.earlier); expect(w.runs.map((r) => r.label)).toEqual(expect.arrayContaining(['w1-fail'])); const f = w.runs.find((r) => r.label === 'w1-fail'); expect([f.verdict, f.exitCode, f.counts.failed, f.counts.skipped]).toEqual(['FAIL', 1, 1, 1]); expect(f.failedIds).toEqual(['tests/t01.test.js > controlled-real-failure']);
  });
  it('V5-12:482 A09 eight real agents with one test file each overlapped, and with fewer slots the next one started when a slot opened', () => {
    const at = Object.fromEntries(LV.map((n) => [n, S.live.workers[n]])); const ran = (n) => at[n].schedule.dispatchRows.filter((r) => r.outcome === 'completed'); const peak = (l) => Math.max(...l.map((r) => l.filter((x) => x.startedAt <= r.startedAt && x.endedAt > r.startedAt).length));
    for (const n of LV) { expect(at[n].session).toMatchObject({ mode: 'live-host', exit: 0 }); expect(at[n].schedule.caps.dispatchCap).toBe(n); const l = ran(n); expect(l, String(n)).toHaveLength(8); expect(new Set(l.map((r) => r.toolUseId)).size).toBe(8); expect(peak(l)).toBe(at[n].schedule.peakConcurrency); }
    expect(peak(ran(8))).toBe(8); expect(at[8].schedule.denied.total).toBe(0); expect(new Set(at[8].session.prompt.match(/tests\/decision\/\w+\.test\.js/g)).size).toBe(8);
    const four = ran(4).sort((a, b) => a.startedAt - b.startedAt); expect(peak(four)).toBe(4); expect(four[4].startedAt).toBeGreaterThanOrEqual(Math.min(...four.slice(0, 4).map((r) => r.endedAt)));
  });
  it('V5-12:487 the baseline is named, was repeated with the same cases and the same verdict, and the report says under which conditions', () => {
    const l = line('**Mốc so sánh**'); const base = of('prev', (r) => r); expect(one(base.map((r) => r.casesSha))).toBeTruthy(); expect(one(base.map((r) => `${r.verdict} ${r.exit}`))).toBe('PASS 0'); for (const n of LV) expect(G.levels[n].prev).toHaveLength(3);
    for (const t of [R.comparator.version, `${G.files} file`, `${base[0].cases} ca test`, '3 lần mỗi mức', R.host.cpuModel]) expect(l).toContain(t);
  });
  it('V5-12:488 the largest sinks are named operations: tools and model in the live fix, one expression in the index build', () => {
    const l = line('**Việc tốn thời gian nhất**'); expect(l).toContain(`chạy công cụ ${sec(spent('tool'))} giây`); expect(l).toContain(`chờ model ${sec(spent('provider'))} giây`); const total = (k) => spent(k).reduce((a, b) => a + b, 0); for (const k of ['startup', 'finish']) expect(total(k)).toBeLessThan(Math.min(total('tool'), total('provider')));
    const p = S.native.profile[0]; expect(p.top[0].fn).toMatch(/^RegExp/); expect(p.top[0].ms).toBe(Math.max(...p.top.map((x) => x.ms))); expect(l).toContain(`${p.top[0].ms} trong ${p.totalMs} ms`);
  });
  it('V5-12:489 the elapsed time at one, four and eight jobs is given only for tasks that all passed', () => {
    const l = line('**Tám việc độc lập**'); for (const n of LV) { const t = S.tasks.levels[n]; expect(t.rows).toHaveLength(8); expect(t.rows.every((r) => r.verdict === 'PASS' && r.exit === 0 && r.evidenceAccepted)).toBe(true); expect(Math.max(...t.rows.map((r) => t.rows.filter((x) => x.runStartedMs <= r.runStartedMs && x.endMs > r.runStartedMs).length))).toBe(n); expect(l).toContain(`${dec(t.elapsedMs)} giây khi chạy ${n} việc`); } expect(l).toContain('mỗi việc đều đạt test'); expect(l).toContain('Mỗi mức mới đo một lần');
  });
  it('V5-12:490 the same cases pass with less total work, and no time winner is named where the ranges overlap', () => {
    expect(uniq(suiteRuns.map((r) => `${r.casesSha} ${r.verdict}`))).toHaveLength(1); expect(Math.max(...of('cand', (r) => r.phases.processes.list))).toBeLessThan(Math.min(...of('prev', (r) => r.phases.processes.list)));
    for (const n of LV) { const [p, c] = ARMS.map((a) => range(G.levels[n][a].map((r) => r.ms))); expect(p[0] <= c[1] && c[0] <= p[1], String(n)).toBe(true); } expect(line('**Thời gian cả bộ test**')).toContain('không kết luận bản nào nhanh hơn'); expect(line('**Mốc so sánh**')).toContain('Mọi lần đều đạt đủ số ca');
  });
  it('V5-12:491 the scoped check answers with a third of the case runs, and the whole suite still ran and passed after it', () => {
    const l = line('**Phản hồi sau khi sửa một file**'); const [p, c] = ARMS.map((a) => L.leaf[a]); expect(l).toContain(`${one(p.map((e) => e.scoped.cases))} lượt test giảm còn ${one(c.map((e) => e.scoped.cases))}, vẫn đủ ${one([...p, ...c].map((e) => e.scoped.distinctCases))} ca`);
    expect(l).toContain(`${sec(p.map((e) => e.toScopedPassMs))} giây ở ${Q.comparator.version} và ${sec(c.map((e) => e.toScopedPassMs))} giây ở bản thử`); expect(Math.max(...c.map((e) => e.toScopedPassMs))).toBeGreaterThan(Math.min(...p.map((e) => e.toScopedPassMs))); expect(l).toContain('Hai khoảng này cũng chồng lên nhau');
    for (const e of [...p, ...c]) expect(e.gate.verdict).toBe('PASS'); expect(l).toContain(`bộ đầy đủ ${one([...p, ...c].map((e) => e.gate.cases))} ca vẫn chạy và đạt`); for (const e of c) expect(e.toScopedPassMs).toBeLessThan(e.gateMs);
  });
  it('V5-12:492 a repeated request costs less, while a made-up proof, an open goal and really new work are treated as before', () => {
    const l = line('**Yêu cầu lặp lại**'); const [p, c] = [M.prev, M.cand]; expect(l).toContain(`giảm từ ${p.closeAfterOneProof.requirements.total} xuống ${c.closeAfterOneProof.requirements.total}`); expect(l).toContain(`giảm từ ${p.extraVerifications} xuống ${c.extraVerifications}`);
    expect([p.refusedRef.exit, c.refusedRef.exit]).toEqual([1, 1]); expect(c.refusedRef.out).toBe(p.refusedRef.out); expect([p.closeEarly.verdict, c.closeEarly.verdict, c.closeWithNewWork.verdict]).toEqual(['not-closable', 'not-closable', 'not-closable']); expect([p.closeAfterAll.verdict, c.closeAfterAll.verdict]).toEqual(['closable', 'closable']);
  });
  it('V5-12:493 V5-12:495 the other parts of the proof have their cases, and before and after are stated with workload and conditions that compare', () => {
    expect(Object.keys(P.remaining)).toEqual(['owner turns and no-progress work', 'measurement hygiene and variability', 'proof parity and final delivery time', 'optimization choice', 'owner report']); for (const [k, ids] of Object.entries(P.remaining)) for (const id of ids) { expect(cases, `${k} ${id}`).toMatch(new RegExp(`\\bit\\('[^']*${id}\\b`)); expect(ledger.requirements.some((r) => `V5-12:${r.id}` === id)).toBe(true); }
    for (const n of LV) { const r = compareRuns(asRecord('prev', G.levels[n].prev), asRecord('cand', G.levels[n].cand)); expect(['not-comparable', 'not-accepted']).not.toContain(r.verdict); } const load = range(suiteRuns.flatMap((r) => r.load).map(Math.round)); expect(line('**Mốc so sánh**')).toContain(`tải máy ${load.join('–')}`); expect(line('**Mốc so sánh**')).toContain('chạy xen kẽ'); expect(line('Chưa đo trên')).toContain('Windows, Linux, Codex và omp');
  });
});
