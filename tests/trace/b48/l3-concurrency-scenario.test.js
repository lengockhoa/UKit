// @test-size small
// One live session on the installed package (three owner messages). Every number is computed here from the raw host timeline,
// the UKit journal of the same session, git and the host's own transcript; the capture carries no verdicts.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { heldAfterEnd, journal, merges, overlap, ran, workers } from './_l3-live.js';

const read = (n) => JSON.parse(readFileSync(new URL(`../../../docs/release/evidence/${n}.json`, import.meta.url), 'utf8'));
const cap = read('v5-b48-l3-concurrency-scenario'); const run = cap.run;
const all = workers(run); const done = ran(run);
const by = (re) => done.filter((w) => re.test(w.description));
const one = (re) => { const l = by(re); expect(l, String(re)).toHaveLength(1); return l[0]; };
const disp = new Map(run.events.filter((e) => e.kind === 'dispatch').map((e) => [e.data.toolUseId, e.data]));
const ends = new Map(run.events.filter((e) => e.kind === 'dispatch.end').map((e) => [e.data.toolUseId, e]));
const nine = by(/\bm[1-9]\b/).filter((w) => w.type === 'feature-implementer');
const owners = run.timeline.filter((e) => e.owner);
const ownerBetween = (a, b) => owners.some((o) => o.t > a && o.t < b);
const subjects = run.git.commits.map((c) => c.subject).join('\n');

describe('live scenario: nine assignments, heavy budget, alternatives', () => {
  it('V5-04:002 one primary, one task-wide admission, isolated writers and a separate heavy budget give useful overlap in one run', () => {
    expect(cap.observation).toBe('live'); expect(run.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/);
    // one accountable primary: every worker and every merge comes from the main agent, all under one goal
    expect(new Set(all.map((w) => w.by))).toEqual(new Set(['main'])); expect(merges(run).length).toBeGreaterThan(0);
    expect(new Set([...disp.values()].map((d) => d.goalId)).size).toBe(1);
    // useful: eight at once, and all nine results reached main and pass the runner's own hidden checks
    expect(overlap(nine).peak).toBe(8); expect(overlap(nine).mean).toBeGreaterThan(3);
    for (let i = 1; i <= 9; i++) expect(subjects).toMatch(new RegExp(`merge branch m${i}\\b`));
    expect(Object.keys(run.oracle)).toHaveLength(9); expect(Object.values(run.oracle).every((v) => v === 'pass')).toBe(true);
    // isolated writes: nine different worktrees, none of them the owner's tree, whose drafts are untouched
    expect(new Set(nine.map((w) => disp.get(w.id).isolated)).size).toBe(9); for (const w of nine) expect(disp.get(w.id).isolated).toMatch(/^<run>\/wt\/m\d$/);
    expect(Object.values(run.git.ownerFiles)).toEqual([true, true]);
    // the heavy budget is its own: one place out of eight is used and the second suite is still refused
    const refused = all.find((w) => w.refused); const d = disp.get(refused.id);
    expect([d.cap, d.heavyCap]).toEqual([8, 1]); expect(refused.refused).toMatch(/heavyJobCap 1/);
    expect(done.filter((w) => w.start < refused.asked && w.end > refused.asked)).toHaveLength(1);
  });

  it('V5-04:021 V5-04:500 launches and slot releases are traced and eight independent assignments run on the installed host', () => {
    expect(run.host.version).toMatch(/^\d+\.\d+\.\d+$/); expect(run.ukit).toMatch(/5\.2\.84/);
    // each launch and each release is on the host stream and in the journal under the same id
    for (const w of done) { expect(disp.get(w.id)).toMatchObject({ host: 'claude', subagentType: w.type }); expect(ends.has(w.id)).toBe(true); }
    const held = heldAfterEnd(run); expect(held.length).toBeGreaterThanOrEqual(14); for (const h of held) expect(h.held).toBeLessThan(8);
    // eight assignments, started before the first one ended, that share no written file
    const eight = nine.filter((w) => /\bm[1-8]\b/.test(w.description)); expect(eight).toHaveLength(8);
    expect(Math.max(...eight.map((w) => w.start))).toBeLessThan(Math.min(...eight.map((w) => w.end)));
    const written = run.git.commits.filter((c) => c.parents === 1 && c.files.some((f) => /^src\/m[1-8]\.js$/.test(f)));
    expect(written).toHaveLength(8); const files = written.flatMap((c) => c.files); expect(new Set(files).size).toBe(files.length);
  });

  it('V5-04:084 the primary does the small wiring itself instead of starting a worker for it', () => {
    const c = run.git.commits[0]; expect(c.subject).toMatch(/wire median/); expect(c.parents).toBe(1); expect(c.files).toEqual(['docs/spec.md', 'src/index.js', 'test/all.js', 'test/index.js']);
    const last = Math.max(...done.map((w) => w.end)); const turn = owners.at(-1).t;
    const third = all.filter((w) => w.asked > turn); expect(third).toHaveLength(4);
    for (const w of third) expect(w.prompt).not.toMatch(/(?:edit|change|update) (?:src\/index|test\/all)/i);
    // it happened after every worker of the run had ended, so no worker can have made it
    const step = merges(run).at(-1); expect(step.t).toBeGreaterThan(last); expect(step.command).toMatch(/merge branch glossary[\s\S]*python3 -/); expect(run.git.commits[1].subject).toBe('merge branch glossary');
    expect(run.after['npm test after'].exit).toBe(0);
  });

  it('V5-04:225 used, duplicate, cancelled, discarded and refused work are told apart and match what the owner was told', () => {
    const merged = (n) => new RegExp(`merge branch ${n}\\b`).test(subjects); const kept = (n) => run.git.mainBranches.includes(n);
    const state = (w, branch) => {
      if (w.refused) return 'refused';
      if (run.taskStops.some((s) => s.t >= w.start && s.t <= w.end) && ends.get(w.id).data.status === 'killed') return 'cancelled';
      return merged(branch) ? 'used' : kept(branch) ? 'open' : 'discarded';
    };
    const a = one(/alt-a/); const b = one(/alt-b/); const g = one(/glossary/i); const h = one(/history/i);
    expect({ a: state(a, 'alt-a'), b: state(b, 'alt-b'), g: state(g, 'glossary'), h: state(h, 'history') }).toEqual({ a: 'used', b: 'discarded', g: 'used', h: 'cancelled' });
    // duplicate: two workers were asked for the same new file and overlapped, only one copy landed
    for (const w of [a, b]) expect(w.prompt).toMatch(/src\/m10\.js/); expect(overlap([a, b]).peak).toBe(2);
    expect(run.git.commits.filter((c) => c.files.includes('src/m10.js'))).toHaveLength(1);
    for (const w of nine) expect(state(w, w.description.match(/\bm\d\b/)[0])).toBe('used');
    expect(all.filter((w) => state(w, '-') === 'refused')).toHaveLength(1); expect(ends.get(all.find((w) => w.refused).id).data.status).not.toBe('completed');
    const said = run.reports.at(-1);
    expect(said).toMatch(/Được dùng:\*\* alt-a .*glossary/); expect(said).toMatch(/trùng lặp và bị bỏ:\*\* alt-b/); expect(said).toMatch(/Bị hủy:\*\* history/);
  });

  it('V5-04:241 no live run ever had more than one primary or more than eight workers', () => {
    const runs = [run, ...read('v5-b48-l3-concurrency').runs]; expect(runs).toHaveLength(7);
    for (const r of runs) {
      expect(new Set(workers(r).filter((w) => w.start != null).map((w) => w.by))).toEqual(new Set(['main']));
      expect(overlap(ran(r)).peak, r.name).toBeLessThanOrEqual(Math.min(8, r.cap)); expect(journal(r).peakConcurrent, r.name).toBeLessThanOrEqual(Math.min(8, r.cap));
    }
    // reached, not only stayed under: eight at once with a ninth wanted, which had to wait for an end
    const m9 = one(/\bm9\b/); expect(run.reports[0]).toMatch(/tối đa 8 subagent/); expect(owners[0].text ?? '').not.toMatch(/eight at a time/);
    expect(m9.start).toBeGreaterThan(Math.min(...nine.filter((w) => w !== m9).map((w) => w.end)));
    // the refusal of a ninth start on the live host, and where the claim stops
    const nineth = read('v5-04-live-8way-2026-12-09').run2; expect([nineth.dispatches, nineth.completed, nineth.overCapDenied, nineth.peakConcurrent]).toEqual([9, 8, 1, 8]);
    expect(new Set([...disp.values()].map((d) => d.host))).toEqual(new Set(['claude']));
  });

  it('V5-04:242 eight children really work at the same time and each result is used', () => {
    const eight = nine.filter((w) => /\bm[1-8]\b/.test(w.description)); expect(overlap(eight).peak).toBe(8);
    const at = Math.max(...eight.map((w) => w.start)); expect(eight.every((w) => w.start <= at && w.end > at)).toBe(true);
    for (const w of eight) {
      const n = w.description.match(/\bm\d\b/)[0]; expect(w.status).toBe('completed');
      expect(run.effective[w.id].assistantMessages).toBeGreaterThan(1); expect(run.oracle[n]).toBe('pass');
      expect(run.git.commits.some((c) => c.files.includes(`src/${n}.js`))).toBe(true); expect(subjects).toMatch(new RegExp(`merge branch ${n}\\b`));
    }
  });

  it('V5-04:285 a freed place is used again within seconds without the owner', () => {
    const m9 = one(/\bm9\b/); const freed = Math.min(...nine.filter((w) => w !== m9).map((w) => w.end));
    expect(m9.start - freed).toBeGreaterThan(0); expect(m9.start - freed).toBeLessThan(15000); expect(ownerBetween(freed, m9.start)).toBe(false);
    // the refused suite: compatible as soon as the first one has ended
    const suites = by(/suite/i).sort((p, q) => p.start - q.start); expect(suites).toHaveLength(2);
    const wait = suites[1].start - suites[0].end; expect(wait).toBeGreaterThan(0); expect(wait).toBeLessThan(15000); expect(ownerBetween(suites[0].end, suites[1].start)).toBe(false);
    const marks = run.suiteLog.trim().split('\n').map((l) => l.split(' ')); expect(marks.map((m) => m[0])).toEqual(['start', 'end', 'start', 'end']);
    expect(marks[0][1]).toBe(marks[1][1]); expect(marks[2][1]).toBe(marks[3][1]); expect(marks[2][1]).not.toBe(marks[0][1]);
    expect(run.after['close-check']).toMatchObject({ exit: 0 });
  });

  it('V5-04:303 the lane is recorded for each assignment and the effort equals what the host transcript shows', () => {
    const spoke = done.filter((w) => run.effective[w.id]?.assistantMessages > 0); expect(spoke).toHaveLength(15);
    const pairs = new Set();
    for (const w of spoke) {
      const d = disp.get(w.id); const real = run.effective[w.id]; expect(real.agentType).toBe(w.type); expect(d.lane).toMatch(/^[a-z-]+$/);
      expect(real.effort).toEqual([d.effort]); if (d.effort === 'high') expect(d.effortApplied).toEqual({ applied: 'applied-host-input', effort: 'high' }); expect(real.models).toHaveLength(1);
      expect(real.models).toEqual(run.workerModels[w.id]); pairs.add(`${w.type} ${real.effort[0]}`);
    }
    expect([...pairs].sort()).toEqual(['Explore medium', 'feature-implementer high', 'feature-implementer medium', 'general-purpose medium']);
    // the one that never reached a model has no effective effort, and none is made up
    const h = one(/history/i); expect(run.effective[h.id]).toMatchObject({ assistantMessages: 0, effort: [], models: [] });
  });

  it('V5-04:441 one journey through the normal prompt covers admission, roles, isolation, shared and heavy budgets, cancel, integration and report', () => {
    expect(run.command).toMatch(/^claude -p /); for (const o of owners) expect(o.text ?? '').not.toMatch(/ukit |\.claude\/|mission/);
    expect(owners.map((o) => o.owner)).toEqual(['nine', 'heavy', 'alternatives']);
    expect(all).toHaveLength(17); expect(all.filter((w) => w.refused)).toHaveLength(1); expect(overlap(done).peak).toBe(8);
    expect(new Set(done.map((w) => w.type))).toEqual(new Set(['feature-implementer', 'general-purpose', 'Explore']));
    for (const w of done) { const d = disp.get(w.id); expect(d.packet.anchors.length).toBeGreaterThan(0); expect(d.packet.proof).toBeTruthy(); expect(Number.isFinite(d.resources.load1) && d.resources.freeMemMb > 0).toBe(true); }
    // light work goes on beside the heavy job, a second heavy job does not
    const [s1, s2] = by(/suite/i).sort((p, q) => p.start - q.start); const read1 = one(/compare spec/i); expect(read1.start > s1.start && read1.end < s1.end).toBe(true); expect(overlap([s1, s2]).peak).toBe(1);
    // the stopped worker leaves nothing behind and gives its place back while the others go on
    const h = one(/history/i); expect(ends.get(h.id).data.status).toBe('killed'); expect(done.some((w) => w.start < h.end && w.end > h.end)).toBe(true); expect(run.git.commits.some((c) => c.files.includes('docs/history.md'))).toBe(false);
    // everything ended, the integrated tree is accepted and the mission can close
    expect([...disp.keys()].every((id) => ends.has(id))).toBe(true); expect(run.after['npm test after'].exit).toBe(0); expect(run.after['close-check'].out).toMatch(/closable \(18\/18/);
    const m = journal(run); expect(m.peakConcurrent).toBe(8);
    expect(run.reports.at(-1)).toMatch(/## Đã làm[\s\S]*## Đã kiểm chứng[\s\S]*## Cần làm thêm/);
  });
});
