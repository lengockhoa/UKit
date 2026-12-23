// @test-size small
// The owner report about concurrent work (docs/release/evidence/v5-b48-l3-schedule-report.vi.md). Every figure in it is computed here
// again from the raw captures, and every line must carry the kind of observation its source really has. Cases: 13
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { accepted, journal, modules, overlap, phases, ran, workers } from './_l3-live.js';

const url = (p) => new URL(`../../../${p}`, import.meta.url);
const read = (n) => JSON.parse(fs.readFileSync(url(`docs/release/evidence/v5-b48-l3-${n}.json`), 'utf8'));
const report = fs.readFileSync(url('docs/release/evidence/v5-b48-l3-schedule-report.vi.md'), 'utf8');
const section = (h) => { const i = report.indexOf(`### ${h}`); expect(i, h).toBeGreaterThan(-1); const j = report.slice(i + 4).search(/^#{2,3} /m); return report.slice(i, j < 0 ? undefined : i + 4 + j); };
const rows = (s) => s.split('\n').filter((l) => /^\|(?!---)/.test(l)).slice(1).map((l) => l.split('|').slice(1, -1).map((c) => c.trim()));
const LIVE = '**Chạy thật**'; const REPLAY = '**Chạy mô phỏng**';
const conc = read('concurrency'); const scn = read('concurrency-scenario'); const stop = read('stop'); const mem = read('constrained-memory'); const a11 = read('a11'); const r4 = read('routing-r4'); const a12 = read('a12');
const journey = (n) => fs.readFileSync(url(`tests/trace/b48/${n}.test.js`), 'utf8');
// long payloads were cut in the capture; only their id is read
const parsed = (d) => { if (typeof d !== 'string') return d; try { return JSON.parse(d); } catch { return { toolUseId: /"toolUseId":"([^"]+)"/.exec(d)?.[1] }; } };
const events = stop.runs.run2.phases.flatMap((p) => p.events ?? []).map((e) => ({ ...e, data: parsed(e.data) }));

describe('owner report on concurrent work', () => {
  it('V5-04:259 the live peak of eight under one primary and the replayed admission are separate rows, each backed by its own source', () => {
    const [live, replay, ...more] = rows(section('Một phiên chính và tối đa 8 worker')); expect(more).toEqual([]);
    expect([live[0], replay[0]]).toEqual([LIVE, REPLAY]);
    expect(scn.observation).toBe('live'); expect(live[2]).toContain('v5-b48-l3-concurrency-scenario.json');
    const nine = ran(scn.run).filter((w) => w.type === 'feature-implementer' && /\bm[1-9]\b/.test(w.description));
    expect(live[1]).toContain(`${nine.length} việc độc lập, cao nhất ${overlap(nine).peak} worker cùng lúc`); expect(new Set(nine.map((w) => w.by))).toEqual(new Set(['main']));
    const ninth = nine.sort((a, b) => a.start - b.start)[8]; expect(nine.some((w) => w.end < ninth.start)).toBe(true);
    expect(Object.values(scn.run.oracle)).toEqual(Array(9).fill('pass'));
    expect(replay[2]).toBe('`l3-installed-schedule-journey.test.js`'); expect(journey('l3-installed-schedule-journey')).toMatch(/Controlled replay/);
  });
  it('V5-04:388 the full suite seen live had enough memory; the failure without memory is reported as a replay with a process limit', () => {
    const s = section('Đủ test và báo lỗi đúng khi thiếu RAM'); const [live, replay, ...more] = rows(s); expect(more).toEqual([]); expect([live[0], replay[0]]).toEqual([LIVE, REPLAY]);
    const marks = scn.run.suiteLog.trim().split('\n').map((l) => l.split(' ')[0]); expect(marks).toEqual(['start', 'end', 'start', 'end']); // never two at once
    expect(live[1]).toContain(`chạy ${marks.length / 2} lần`); expect(live[1]).toContain('Máy không thiếu RAM');
    expect(workers(scn.run).filter((w) => w.refused && /heavyJobCap 1/.test(w.refused))).toHaveLength(1);
    expect(mem.observation).toBe('installed replay'); expect(mem.free.inventory).toEqual(mem.tight.inventory); const { free, tight } = mem;
    expect(replay[1]).toContain(`Cùng ${free.inventory.tests} test: đủ RAM thì ${free.verdict} ${free.counts.passed}. Giới hạn ${mem.heapLimitMb} MB mỗi tiến trình thì ${tight.verdict}: ${tight.counts.passed} đạt, ${tight.counts.skipped} không chạy được`);
    expect(replay[1]).toContain(`\`${tight.fileErrors[0]}\``); expect(s).toContain('Chưa thử trên máy thật sự thiếu RAM');
  });
  it('V5-04:411 what the live STOP showed about late work is kept apart from what a script sent', () => {
    const s = section('Kết quả đến muộn không làm sai việc khác'); const [live, sent, replay, ...more] = rows(s); expect(more).toEqual([]); expect([live[0], sent[0], replay[0]]).toEqual([LIVE, REPLAY, REPLAY]);
    const at = events.findIndex((e) => e.kind === 'goal.stop'); const resume = events.findIndex((e) => e.kind === 'goal.resume'); const between = events.slice(at + 1, resume);
    const { running } = events[at].data; expect(running).toHaveLength(1); expect(events.filter((e) => e.kind === 'dispatch.end' && e.data.toolUseId === running[0])).toHaveLength(1);
    const job = events.slice(0, at).filter((e) => e.kind === 'goal.job').at(-1).data.taskId; expect(events.filter((e) => e.kind === 'goal.job.end' && e.data.taskId === job)).toHaveLength(1);
    expect(live[1]).toContain('1 worker và 1 việc nền đang chạy đều dừng, mỗi cái được ghi kết thúc đúng 1 lần');
    // the only starts between STOP and resume are the two the runner sent through the installed command, both refused
    const starts = between.filter((e) => e.kind === 'dispatch').map((e) => e.data.toolUseId); expect(starts).toEqual(['late1', 'late2']); expect(between.filter((e) => e.kind === 'goal.job')).toEqual([]);
    for (const id of starts) expect(between.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === id).data).toMatchObject({ status: 'killed', reason: 'owner-stop' });
    const step = (l) => stop.runs.run2.phases.find((p) => p.label === l); expect(step('late job result after STOP')).toMatchObject({ mode: 'cli', out: expect.stringContaining('unknown-job') }); expect(step('dispatch after STOP').mode).toBe('cli');
    expect(sent[1]).toMatch(/script gửi thêm 1 kết quả muộn .* 2 yêu cầu mở worker/); expect(s).toMatch(/Chưa gặp trong phiên thật: một worker tự báo kết thúc 2 lần/);
  });
  it('V5-04:434 overlap and total time come from live runs of one task on one package, and the replay claims no time', () => {
    const s = section('Mức chồng nhau và tổng thời gian tới khi đạt'); expect(conc.observation).toMatch(/^live/); const table = rows(s); expect(table.map((r) => r[0]).sort()).toEqual(conc.runs.map((r) => r.name).sort());
    expect(new Set(conc.runs.map((r) => r.candidate.tarballSha256)).size).toBe(1); expect(new Set(conc.runs.map((r) => JSON.stringify(r.oracle))).size).toBe(1); expect(new Set(conc.runs.map((r) => r.command.replace(/--session-id \S+/, ''))).size).toBe(1);
    const time = {};
    for (const [name, cap, mean, peak, total] of table) { const r = conc.runs.find((x) => x.name === name); const o = overlap(modules(r)); expect([cap, mean, peak, total], name).toEqual([String(r.cap), o.mean.toFixed(2), String(o.peak), `${accepted(r).toFixed(1)} giây`]); (time[cap] ??= []).push(accepted(r)); }
    expect(Math.max(...time[8])).toBeLessThan(Math.min(...time[1])); expect(Math.max(...time[4])).toBeGreaterThan(Math.min(...time[1]));
    expect(s).toContain('Giới hạn 4: **chưa chứng minh được là nhanh hơn**'); expect(s).toContain('**Chạy mô phỏng** không được dùng để nói về thời gian');
  });
  it('V5-04:427 A09, A10, A11 and A24 are each reported with the kind of evidence they have and what it does not cover', () => {
    const table = rows(section('Bốn tình huống nghiệm thu')); expect(table.map((r) => [r[0], r[1]])).toEqual([['A09', LIVE], ['A10', LIVE], ['A11', LIVE], ['A24', REPLAY]]); for (const r of table) expect(r[3].length).toBeGreaterThan(3);
    // A10: separate folders, no shared file, green at the end
    const built = scn.run.git.commits.filter((c) => c.parents === 1 && c.files.some((f) => /^src\/m[1-8]\.js$/.test(f))).flatMap((c) => c.files); expect(new Set(built).size).toBe(built.length); expect(scn.run.after['npm test after'].exit).toBe(0);
    // A11: three routes; the raise came after two red checks
    expect(a11.observation).toBe('live'); const routes = ['Explore', 'feature-implementer', 'ukit-deep-reasoner'].map((t) => { const r = a11.assignments.find((a) => a.type === t).recorded; return `${r.lane}/${r.tier}`; }); expect(new Set(routes).size).toBe(3);
    const raised = a11.assignments.filter((a) => a.recorded.escalatedFrom); expect(raised[0].recorded.laneReason).toMatch(/failed=2 check=/);
    // A24 rests on the installed suite journey, which is a replay
    expect(journey('l3-installed-heavy-journey')).toMatch(/Controlled replay/); expect(table[3][3]).toBe('Máy thật sự thiếu RAM');
  });
  it('V5-04:227 only the environment that was really run is marked live; every other one says it is not verified', () => {
    const table = rows(section('Mức phủ chạy thật theo môi trường')); const seen = Object.fromEntries(table.map(([env, ...cells]) => [env, cells]));
    expect(Object.keys(seen)).toEqual(['Claude Code, macOS arm64', 'omp, macOS arm64', 'Codex, macOS arm64', 'Windows', 'Linux']);
    expect(seen['Claude Code, macOS arm64']).toEqual(Array(3).fill('đã chạy thật')); for (const [env, cells] of Object.entries(seen)) if (!env.startsWith('Claude')) expect(cells, env).toEqual(Array(3).fill('chưa kiểm chứng'));
    // the captures behind the three columns were all made by Claude Code on that system and name the rest as not covered
    for (const r of [scn.run, ...conc.runs]) expect(r.command).toMatch(/^claude -p /); expect(stop.runs.run2.command).toMatch(/^claude -p /); expect(stop.runs.run2.platform).toMatch(/^darwin .*arm64$/);
    expect(stop.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'Codex', 'omp'])); expect(conc.notObserved).toEqual(expect.arrayContaining(['Codex and omp with four or eight workers at the same time', 'Windows and Linux', 'a machine that is really short of memory']));
    const open = report.slice(report.indexOf('## Cần làm thêm')); for (const w of ['omp và Codex', 'Windows và Linux', 'thiếu RAM']) expect(open).toContain(w);
  });
  it('V5-04:227 the shipped report check accepts the report and refuses it without its remaining work', () => {
    const closure = { verdict: 'not-closable', status: 'unverified', items: [1], requirements: { satisfied: 0, total: 0 } };
    expect(checkOwnerReport({ reply: report, closure })).toEqual({ ok: true, findings: [] });
    const hidden = `${report.slice(0, report.indexOf('## Cần làm thêm'))}## Cần làm thêm\n\nKhông có.\n`; expect(checkOwnerReport({ reply: hidden, closure }).findings.map((f) => f.code)).toContain('open-items-hidden');
  });
  it('V5-04:487 V5-04:488 the places UKit reserved are the workers that Claude Code really ran, and one primary never had more than eight', () => {
    const [live, ...more] = rows(section('Số chỗ đã giữ và số worker thật chạy')); expect(more).toEqual([]); const { run } = scn; const asked = workers(run); const kind = (k) => run.events.filter((e) => e.kind === k).map((e) => e.data);
    const starts = kind('dispatch'); const ends = kind('dispatch.end'); const ids = (l) => l.map((d) => d.toolUseId).sort(); expect(ids(starts)).toEqual(asked.map((w) => w.id).sort()); expect(ids(ends)).toEqual(ids(starts));
    const done = ran(run); const refused = asked.filter((w) => w.refused); expect(done.length + refused.length).toBe(asked.length); expect(ends.filter((e) => e.reason === 'heavy-cap').map((e) => e.toolUseId)).toEqual(refused.map((w) => w.id));
    const peak = overlap(done).peak; expect(journal(run).peakConcurrent).toBe(peak); expect(peak).toBe(8); expect(new Set(done.map((w) => w.by))).toEqual(new Set(['main']));
    for (const r of conc.runs) { expect(overlap(ran(r)).peak, r.name).toBeLessThanOrEqual(r.cap); expect(r.events.filter((e) => e.kind === 'dispatch').length, r.name).toBe(workers(r).length); }
    expect(live[1]).toContain(`${asked.length} yêu cầu mở worker, UKit ghi đủ ${starts.length}. ${done.length} worker chạy và đều được ghi kết thúc; ${refused.length} yêu cầu bị từ chối`); expect(live[1]).toContain(`Cao nhất ${peak} worker`);
  });
  it('V5-04:489 the overlap counts only for sessions that ended in an accepted, merged result, and the slower level is said to be unproven', () => {
    for (const r of conc.runs) { expect(accepted(r), r.name).toBeGreaterThan(0); expect(Object.values(r.oracle), r.name).toEqual(Array(9).fill('pass')); }
    const at = (cap) => conc.runs.filter((r) => r.cap === cap); expect(Math.min(...at(8).map((r) => overlap(modules(r)).mean))).toBeGreaterThan(3); expect(Math.max(...at(8).map(accepted))).toBeLessThan(Math.min(...at(1).map(accepted)));
    expect(section('Mức chồng nhau và tổng thời gian tới khi đạt')).toContain('Giới hạn 8: cả hai phiên nhanh hơn cả hai phiên một worker.');
  });
  it('V5-04:490 the live routes are reported per host, with owner requirement and acceptance, and with what UKit cannot set', () => {
    const s = section('Giao đúng vai, kèm yêu cầu gốc và tiêu chí đạt'); const [cc, other, ...more] = rows(s); expect(more).toEqual([]); expect([cc[0], other[0]]).toEqual([LIVE, LIVE]);
    expect(new Set(r4.assignments.map((a) => a.recorded.lane)).size).toBe(5); expect(cc[1]).toContain(`${r4.assignments.length} việc đi 5 đường khác nhau`); for (const a of r4.assignments) { expect(a.recorded.packet.anchors[0]).toMatch(/^R-1 /); expect(a.recorded.packet.proof).toContain('AC-1'); }
    for (const h of ['codex', 'omp']) { const d = a12.dispatches.filter((x) => x.phase === `${h}: saved and default` && x.journalEngine === h && x.end?.status === 'completed'); expect(d, h).toHaveLength(3); for (const x of d.filter((y) => y.effortApplied)) expect(x.effortApplied.applied, h).toBe('advisory'); }
    const look = r4.assignments[0]; expect([look.type, look.recorded.modelFrom]).toEqual(['Explore', 'host-default']); expect(look.effective.models[0]).toMatch(/opus/); expect(s).toContain('model mạnh do Claude Code tự chọn');
  });
  it('V5-04:491 V5-04:492 eight branches from one contract commit were merged unchanged, that contract changed once, and the owner drafts stayed', () => {
    const [free] = rows(section('Các phần độc lập và bản nháp của bạn')); const [shared] = rows(section('Phần dùng chung chỉ sửa một lần')); expect([free[0], shared[0]]).toEqual([LIVE, LIVE]); for (const c of [free, shared]) expect(c[1]).toContain(`Cả ${conc.runs.length} phiên`);
    for (const r of conc.runs) {
      const log = r.git.log.map((l) => ({ hash: l.split('|')[0].trim().split(' '), subject: l })); const contract = log.filter((l) => /contract/i.test(l.subject) && !/\bm[1-8]\b/i.test(l.subject)); expect(contract, r.name).toHaveLength(1);
      const built = log.filter((l) => l.hash[1] === contract[0].hash[0] && l.hash.length === 2).map((l) => l.hash[0]); expect(built.length, r.name).toBeGreaterThanOrEqual(8); expect(new Set(log.filter((l) => l.hash.length === 3).map((l) => l.hash[2])).size, r.name).toBe(8);
      for (const m of modules(r)) expect(m.start, r.name).toBeGreaterThan(phases(r).contract.end); expect(r.after['npm test after'].exit).toBe(0);
      expect(r.git.ownerFiles).toEqual({ 'README.md': true, 'NOTES.local': true }); expect(r.git.status).toBe(' M README.md\n?? NOTES.local\n');
    }
  });
  it('V5-04:493 each other part of the proof is linked in the slice record to a case that exists and a row that is accepted', () => {
    const { remaining } = read('schedule-slice'); expect(Object.keys(remaining)).toEqual(['heavy-job budgeting', 'sequential batching and aggregate proof', 'stop, failure, and controlled takeover', 'comparable concurrency measurement']);
    const text = fs.readdirSync(url('tests/trace/b48')).filter((f) => /^l3-.*\.test\.js$/.test(f)).map((f) => fs.readFileSync(url(`tests/trace/b48/${f}`), 'utf8')).join('\n'); const ledger = JSON.parse(fs.readFileSync(url('docs/release/v5-trace/V5-04.json'), 'utf8')).requirements;
    for (const [part, ids] of Object.entries(remaining)) for (const id of ids) { expect(text, `${part} ${id}`).toMatch(new RegExp(`\\bit\\('[^']*${id}\\b`)); expect(ledger.find((r) => `V5-04:${r.id}` === id).status, id).toBe('done'); }
  });
  it('V5-04:495 before and after are stated with their workload and conditions, and what cannot be compared is left out', () => {
    const s = section('Trước và sau'); const [built, routed, time, ...more] = rows(s); expect(more).toEqual([]); for (const r of [built, routed, time]) expect(r[3]).toMatch(/^\*\*Chạy (thật|mô phỏng)\*\*/);
    const first = conc.firstSeries.filter((r) => r.cap > 1 && r.workers); expect(first).toHaveLength(2); for (const r of first) { expect(r.passed).toBe(false); expect(new Set(r.workers.filter((w) => w.ran && /\bm[1-8]\b/.test(w.description)).map((w) => /\bm[1-8]\b/.exec(w.description)[0])).size, r.name).toBe(1); expect(built[3]).toContain(r.candidate.commit.slice(0, 8)); }
    for (const r of conc.runs.filter((x) => x.cap > 1)) expect(modules(r), r.name).toHaveLength(8); expect(built.slice(1, 3)).toEqual(['1 trên 8', '8 trên 8']);
    const wrong = read('routing').earlier.length; expect(routed.slice(1, 3)).toEqual([`${wrong} trên ${wrong}`, `0 trên ${wrong}`]); expect(journey('l3-routing-live')).toMatch(/none of those briefs gets its wrong lane now/); expect(routed[3]).toContain('không phải tỉ lệ sai chung');
    const span = (cap) => { const t = conc.runs.filter((r) => r.cap === cap).map(accepted); return `${Math.min(...t).toFixed(1)}–${Math.max(...t).toFixed(1)} giây`; }; expect(time[1]).toContain(span(1)); expect(time[2]).toContain(span(8));
    const alone = conc.firstSeries.find((r) => r.cap === 1); expect(s).toContain(`đạt sau ${alone.secondsToAccepted} giây`); expect(alone.candidate.tarballSha256).not.toBe(conc.runs[0].candidate.tarballSha256);
  });
});
