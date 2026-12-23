// @test-size small
// Six live Claude Code runs of one workload at 1, 4 and 8 workers on the installed package. Every number is recomputed here from
// the raw host timeline and UKit's own journal; the rule was written down before the first run (v5-b48-l3-concurrency-expect.json).
import crypto from 'node:crypto';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baselineRecord, chooseApproach, compareRuns, fairComparison, speedClaim, variability } from '../../../scripts/bench/speed-compare.mjs';
import { measureOverlap } from '../../../scripts/bench/v5-04-dispatch-overlap.mjs';
import { accepted, bashes, heldAfterEnd, journal, merges, modules, overlap, phases, ran, window, workers } from './_l3-live.js';

const read = (f) => JSON.parse(fs.readFileSync(`docs/release/evidence/${f}.json`, 'utf8'));
const live = read('v5-b48-l3-concurrency'); const expected = read('v5-b48-l3-concurrency-expect'); const record = read('v5-b48-l3-concurrency-record');
const runs = live.runs; const at = (cap) => runs.filter((r) => r.cap === cap); const secs = (cap) => at(cap).map(accepted);
const dispatches = (run) => run.events.filter((e) => e.kind === 'dispatch');
const own = (run) => { const ids = new Set(modules(run).map((m) => m.id)); return dispatches(run).filter((d) => ids.has(d.data.toolUseId)); };
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const CHECKS = ['npm test on main', 'nine hidden checks', 'owner files unchanged'];
/** One side of a comparison, built from the runs at one level. */
function side(cap, over = {}) {
  const list = at(cap);
  return baselineRecord({
    workload: { command: expected.workload.prompt, testScope: 'contract and m1 to m8', inputFixture: expected.workload.fixture, outputObligations: expected.acceptance },
    selectedChecks: CHECKS, acceptedEvidence: list.every((r) => accepted(r) !== null) ? CHECKS.map((check) => ({ check, ref: list.map((r) => r.name).join('+') })) : [{ check: CHECKS[0], ref: 'none', ok: false }],
    provenance: { commit: list[0].candidate.commit, candidate: list[0].candidate.tarballSha256 }, cacheState: 'cold', host: list[0].host, config: 'fixture config, worker cap aside',
    samplesMs: list.map((r) => accepted(r) * 1000), operationRef: list.map((r) => r.session).join('+'), observation: live.observation, ...over,
  });
}

describe('1, 4 and 8 workers on a live host', () => {
  it('V5-04:221 the starting point and the expected effect were fixed before the runs, for each level and the final merge', () => {
    expect(runs.map((r) => r.cap)).toEqual(expected.rerun.levels);
    expect(expected.rule).toHaveLength(4);
    // starting point: one worker at a time; expected: overlap up to the cap, then one integrated main
    for (const r of at(1)) { expect(overlap(modules(r)).peak).toBe(1); expect(dispatches(r).every((d) => d.data.cap === 1)).toBe(true); }
    for (const cap of [4, 8]) for (const r of at(cap)) { expect(overlap(modules(r)).peak).toBeGreaterThan(1); expect(overlap(modules(r)).peak).toBeLessThanOrEqual(cap); }
    for (const r of runs) expect(r.git.log.filter((l) => /\bmerge\b/i.test(l)).length).toBeGreaterThanOrEqual(8);
  });

  it('V5-04:222 every level gets the same eight independent modules and the same acceptance', () => {
    expect(crypto.createHash('sha256').update(expected.workload.prompt).digest('hex')).toBe(expected.workload.promptSha256);
    for (const r of runs) {
      const files = own(r).map((d) => d.data.files[0]);
      expect([...new Set(files)].sort()).toEqual([1, 2, 3, 4, 5, 6, 7, 8].map((n) => `src/m${n}.js`));
      expect(Object.keys(r.oracle).sort()).toEqual(Object.keys(runs[0].oracle).sort());
      expect(accepted(r)).toBeGreaterThan(0);
    }
  });

  it('V5-04:040 the one-worker runs are the baseline for time, resources and repeated work', () => {
    for (const r of at(1)) {
      expect(accepted(r)).toBeGreaterThan(0);
      const col = (k) => r.samples.rows.map((x) => x[r.samples.fields.indexOf(k)]);
      for (const k of ['load1', 'freePct', 'swapMb', 'processes', 'rssMb']) { expect(col(k).length).toBeGreaterThan(accepted(r) / 10); expect(col(k).every(Number.isFinite), k).toBe(true); }
      expect(Math.max(...col('rssMb'))).toBeGreaterThan(100);
      expect(phases(r).rework).toBeGreaterThan(0);
    }
    expect(fairComparison(side(1), side(8))).toEqual({ fair: true, reasons: [] });
  });

  it('V5-04:223 capacity used, provider conditions, cold state and limits come from the runs', () => {
    for (const r of runs) {
      expect(r.host).toMatchObject({ version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
      expect(Object.values(r.workerModels).flat().every((m) => /^claude-/.test(m))).toBe(true);
      const d = dispatches(r)[1].data;
      expect(d.cap).toBe(r.cap); expect(d.heavyCap).toBe(1);
      expect(d.resources).toMatchObject({ load1: expect.any(Number), freeMemMb: expect.any(Number), totalMemMb: expect.any(Number), cpus: 10 });
      expect(overlap(modules(r)).mean).toBeGreaterThan(0.9);
      expect(JSON.stringify(r.timeline)).not.toMatch(/rate.?limit(?:ed| exceeded| reached)|usage limit reached/i); // no limit was hit
    }
    expect(new Set(runs.map((r) => r.session)).size).toBe(runs.length);
    expect(live.cacheState).toMatch(/^cold project, home and session/);
  });

  it('V5-04:224 queue, worktree setup, review, merge, rework and final check each have their own time', () => {
    for (const r of runs) {
      const p = phases(r);
      for (const k of ['queued', 'setup', 'review', 'merge', 'rework', 'finalCheck']) expect(p[k], `${r.name} ${k}`).toBeGreaterThan(0);
      expect(p.contract.end).toBeLessThan(p.setupDone); expect(p.setupDone).toBeLessThan(p.reviewStart); expect(p.reviewStart).toBeLessThan(p.mergeStart);
      expect(p.merge + p.finalCheck).toBeLessThan(p.review); // the review, not the merge, is the long stage after the modules
    }
  });

  it('V5-04:286 active, queued, blocked and integrating time are compared between the levels', () => {
    const per = (cap, k) => mean(at(cap).map((r) => phases(r)[k]));
    expect(per(1, 'queued')).toBeGreaterThan(per(4, 'queued')); expect(per(4, 'queued')).toBeGreaterThan(per(8, 'queued'));
    for (const r of runs) {
      const p = phases(r); const total = accepted(r);
      expect(p.blocked).toBeGreaterThan(0); // every module waited for the shared contract
      // alone, a place stands empty between two modules; with more places the work of several fits into the same window
      if (r.cap === 1) expect(p.active).toBeLessThan(window(modules(r))); else expect(p.active).toBeGreaterThan(window(modules(r)));
      expect(p.blocked + p.review + p.rework + p.merge + p.finalCheck).toBeLessThan(total);
    }
    // the waiting shrinks with more workers, the shared first step does not
    expect(per(1, 'queued') / per(8, 'queued')).toBeGreaterThan(3);
    expect(per(1, 'blocked') / per(8, 'blocked')).toBeLessThan(3);
  });

  it('V5-04:421 with the same work 8 workers overlap and both runs are accepted sooner than either run with one; 4 workers are not separated', () => {
    for (const r of [...at(4), ...at(8)]) expect(overlap(modules(r)).mean).toBeGreaterThan(1.5);
    for (const r of at(1)) expect(overlap(modules(r)).mean).toBe(1);
    expect(Math.max(...secs(8))).toBeLessThan(Math.min(...secs(1)));
    expect(compareRuns(side(1), side(8)).verdict).toBe('faster');
    // the rule written beforehand does not let the better median of 4 count: its slower run lost to a one-worker run
    expect(Math.max(...secs(4))).toBeGreaterThan(Math.min(...secs(1)));
    expect(record.claims).toMatchObject([{ cap: 4, verdict: 'not separated' }, { cap: 8, verdict: 'faster' }]);
  });

  it('V5-04:281 useful overlap shortens the time to the integrated, tested main', () => {
    const useful = (r) => modules(r).filter((w) => new RegExp(`\\bm${w.description.match(/\bm([1-8])\b/)[1]}\\b`).test(r.git.log.join('\n'))).length;
    for (const r of runs) expect(useful(r)).toBe(8); // every overlapping worker's module is in the merged history
    const claim = speedClaim({ claim: '8 workers bring the merged result sooner than 1', baseline: side(1), candidate: side(8) });
    expect(claim).toMatchObject({ status: 'measured', result: { verdict: 'faster' } });
    expect(Math.max(...secs(8))).toBeLessThan(Math.min(...secs(1)));
  });

  it('V5-04:092 the overlap is measured on the module stage as well as on the whole request', () => {
    const w = (cap) => at(cap).map((r) => window(modules(r)));
    expect(Math.max(...w(8))).toBeLessThan(Math.min(...w(1)) / 2);
    expect(Math.max(...w(4))).toBeLessThan(Math.min(...w(1)) / 2);
    expect(new Set(runs.map((r) => r.candidate.tarballSha256)).size).toBe(1);
  });

  it('V5-04:423 observed overlap stands next to the total time of every verified result', () => {
    const rows = runs.map((r) => ({ cap: r.cap, mean: overlap(modules(r)).mean, seconds: accepted(r) }));
    expect(rows.map((r) => ({ ...r, mean: Number(r.mean.toFixed(2)) }))).toEqual(record.table.map(({ cap, meanOverlap, acceptedSeconds }) => ({ cap, mean: meanOverlap, seconds: acceptedSeconds })));
    expect(record.table.map((t) => t.spread)).toEqual(runs.map((r) => variability(secs(r.cap).map((s) => s * 1000)).status));
  });

  it('V5-04:226 the shorter verified run wins, not the one with more workers at once', () => {
    const [a, b] = at(8); const peak = (r) => overlap(modules(r)).peak;
    const [low, high] = peak(a) < peak(b) ? [a, b] : [b, a];
    expect(peak(high)).toBeGreaterThan(peak(low));
    const options = [low, high].map((r) => ({ name: r.name, endToEndProof: accepted(r) ? 'pass' : 'fail', totalMs: accepted(r) * 1000, isolatedMs: 1000 / peak(r) }));
    expect(chooseApproach(options)).toMatchObject({ chosen: low.name, looksFasterButLost: [high.name] });
    expect(chooseApproach(options.map((o) => (o.name === low.name ? { ...o, endToEndProof: 'fail' } : o))).chosen).toBe(high.name);
  });

  it('V5-04:228 a changed package, request or machine state makes the numbers unusable, and the first series shows it', () => {
    expect(expected.invalidatedBy.slice(0, 3)).toEqual(['another package commit or tarball', 'another prompt, fixture or check', 'another host version or model']);
    expect(live.firstSeries.filter((r) => r.passed).length).toBeLessThan(live.firstSeries.length); // no complete series, so nothing from it is used
    expect(live.firstSeries[0].candidate.tarballSha256).not.toBe(runs[0].candidate.tarballSha256);
    const base = side(1);
    expect(fairComparison(base, side(8, { workload: { ...base.workload, command: `${base.workload.command} Skip m8.` } })).reasons).toEqual(['workload differs']);
    expect(fairComparison(base, side(8, { host: { ...runs[0].host, version: '0.0.0' } })).reasons).toEqual(['host differs']);
    expect(fairComparison(base, side(8, { cacheState: 'warm' })).reasons[0]).toMatch(/^cache state differs/);
  });

  it('V5-04:229 all levels and their merges carry one package identity; a level from another source is not compared', () => {
    const id = (r) => `${r.candidate.commit}/${r.candidate.tarballSha256}`;
    expect(new Set(runs.map(id)).size).toBe(1);
    const usable = (list, ref) => list.filter((r) => r.candidate && id(r) === id(ref));
    expect(usable(live.firstSeries, runs[0])).toEqual([]);
    expect(record.reconciled.find((x) => x.what === 'package identity')).toMatchObject({ mismatch: 'first series', action: expect.stringMatching(/new series/) });
    for (const r of runs) for (const w of modules(r)) expect(dispatches(r).some((d) => d.data.toolUseId === w.id)).toBe(true);
  });

  it('V5-04:232 the numbers use the shipped dispatch events and the existing overlap reader', () => {
    for (const r of runs) {
      const j = journal(r);
      expect(j).toEqual(measureOverlap(r.events.filter((e) => /^dispatch(\.end)?$/.test(e.kind)).map((e) => ({ ...e, ts: e.at }))));
      expect(j.peakConcurrent).toBeGreaterThanOrEqual(overlap(ran(r)).peak); expect(j.peakConcurrent).toBeLessThanOrEqual(r.cap); expect(j.stillOpen).toBe(0);
      for (const d of dispatches(r)) expect(d.data).toMatchObject({ toolUseId: expect.stringMatching(/^toolu_/), startedAt: expect.any(Number), cap: r.cap, host: 'claude' });
    }
  });

  it('V5-04:236 the host stream is the measure; every journal entry points back to it', () => {
    expect(record.canonical).toMatchObject({ producer: 'host task events in runs[].timeline', diagnostic: 'UKit dispatch events in runs[].events', link: 'toolUseId' });
    for (const r of runs) {
      const host = new Set(workers(r).map((w) => w.id));
      for (const d of dispatches(r)) expect(host.has(d.data.toolUseId)).toBe(true);
      for (const h of heldAfterEnd(r)) expect(h.held).toBeGreaterThanOrEqual(0); // the journal only ever closes after the host
    }
  });

  it('V5-04:237 another session can continue: the request, order, rule, package and open points are in the record', () => {
    expect(expected.workload.prompt).toContain('eight branches'); expect(expected.rerun.levels).toEqual([1, 4, 8, 8, 4, 1]);
    for (const r of runs) { expect(r.command).toMatch(/^claude -p /); expect(r.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(r.baseCommit).toBeTruthy(); }
    expect(record.next.length).toBeGreaterThan(0);
    for (const n of record.next) expect(live.notObserved.some((x) => x === n.open)).toBe(true);
  });

  it('V5-04:230 each level hands its accepted main to the next step, or names what is missing', () => {
    for (const r of runs) {
      const last = merges(r).at(-1); const check = bashes(r, /npm test/).find((b) => b.done.t >= last.done.t);
      expect(check.done.result).toContain('all nine checks ok');
      expect(r.after['npm test after'].exit).toBe(0); // the next caller runs the same check on the handed-over main
    }
    expect(record.handoff).toMatchObject({ verified: runs.map((r) => r.name), nextCaller: expect.any(String) });
    expect(record.next.every((n) => n.prerequisite.length > 10)).toBe(true);
  });

  it('V5-04:291 a branch changed after its first result is checked again, and only the later time counts', () => {
    const changed = runs.filter((r) => ran(r).some((w) => /^(?:Fix|Bound)\b/.test(w.description)) || phases(r).rework > 30);
    expect(changed.length).toBeGreaterThanOrEqual(3);
    for (const r of changed) {
      const p = phases(r); const builtAt = Math.max(...modules(r).map((w) => w.end)) / 1000;
      expect(p.mergeStart / 1000).toBeGreaterThan(builtAt); // the change went in before the merge
      expect(accepted(r)).toBeGreaterThan(builtAt + p.rework);
    }
    expect(expected.rerun.why).toMatch(/invalidates the first series/);
  });

  it('V5-04:341 the shared contract is changed once and every module is built on exactly that commit', () => {
    for (const r of runs) {
      const hash = r.git.log.map((l) => l.split('|')[0].split(' ')); const line = r.git.log.find((l) => /contract/i.test(l) && !/merge/i.test(l));
      const contract = line.split(' ')[0];
      expect(r.git.log.filter((l) => /contract/i.test(l) && !/\bm[1-8]\b/i.test(l))).toHaveLength(1);
      expect(hash.filter((h) => h.length === 2 && h[1] === contract).length).toBeGreaterThanOrEqual(8);
      expect(Object.values(r.oracle).every((v) => v === 'pass')).toBe(true);
    }
  });

  it('V5-04:343 the contract worker ends before the first module worker starts', () => {
    for (const r of runs) {
      const { contract } = phases(r);
      for (const m of modules(r)) expect(m.start).toBeGreaterThan(contract.end);
      const ends = r.events.find((e) => e.kind === 'dispatch.end' && e.data.toolUseId === contract.id);
      for (const d of dispatches(r).filter((x) => x.data.isolated)) expect(d.at).toBeGreaterThan(ends.at);
    }
  });

  it('V5-04:322 writers run at the same time, each in its own worktree with its own file', () => {
    for (const r of [...at(4), ...at(8)]) {
      const list = own(r);
      expect(new Set(list.map((d) => d.data.isolated)).size).toBe(8); expect(new Set(list.map((d) => d.data.files[0])).size).toBe(8);
      expect(overlap(modules(r)).peak).toBeGreaterThanOrEqual(2);
    }
  });

  it('V5-04:321 the branches keep their base and the owner draft survives the merges', () => {
    for (const r of runs) {
      expect(r.git.ownerFiles).toEqual({ 'README.md': true, 'NOTES.local': true });
      expect(r.git.status).toBe(' M README.md\n?? NOTES.local\n');
      const heads = r.git.log.filter((l) => l.split('|')[0].trim().split(' ').length === 3).map((l) => l.split('|')[0].trim().split(' ')[2]);
      expect(new Set(heads).size).toBeGreaterThanOrEqual(8); // eight separate branch heads, merged unchanged
    }
  });

  it('V5-04:283 every worker result is part of the merged main', () => {
    for (const r of runs) for (const m of modules(r)) {
      const n = m.description.match(/\bm([1-8])\b/)[1];
      expect(m.status).toBe('completed');
      expect(r.oracle[`m${n}`] ?? r.oracle[Object.keys(r.oracle).find((k) => k.includes(`m${n}`))]).toBe('pass');
      expect(r.git.log.some((l) => /^\w+ \w+ \w+\|/.test(l) && new RegExp(`\\bm${n}\\b`).test(l))).toBe(true);
    }
  });

  it('V5-04:435 every reported effect names the one-worker run of the same request it is compared with', () => {
    for (const c of record.claims) {
      expect(fairComparison(side(c.baselineCap), side(c.cap))).toMatchObject({ fair: true });
      expect(compareRuns(side(c.baselineCap), side(c.cap)).deltaPct).toBe(c.medianDeltaPct);
      expect({ slowest: c.slowest, fastest: c.fastestOneWorker }).toEqual({ slowest: Math.max(...secs(c.cap)), fastest: Math.min(...secs(c.baselineCap)) });
      expect(c.verdict).toBe(c.slowest < c.fastestOneWorker ? 'faster' : 'not separated');
    }
    expect(record.claims.map((c) => c.cap)).toEqual([4, 8]);
  });

  it('V5-04:438 the behaviour that must stay is checked in the same runs', () => {
    for (const r of runs) {
      expect(r.after['npm test after'].out).toContain('contract ok'); expect(Object.values(r.git.ownerFiles)).toEqual([true, true]);
      expect(dispatches(r).every((d) => d.data.heavyCap === 1)).toBe(true); // the heavy budget did not grow with the workers
      expect(r.timeline.filter((e) => /git push|npm publish/.test(e.command || ''))).toEqual([]);
    }
  });

  it('V5-04:247 host, adapter, machine state and the peak the host really reached are in every run', () => {
    for (const [i, r] of runs.entries()) {
      expect(r.host.version).toBe('2.1.332'); expect(own(r).every((d) => d.data.host === 'claude' && d.data.resources.totalMemMb === 24576)).toBe(true);
      expect(record.table[i].peak).toBe(overlap(modules(r)).peak); expect(journal(r).peakConcurrent).toBeGreaterThanOrEqual(record.table[i].peak);
      const during = r.samples.rows.filter((x) => x[0] >= modules(r)[0].start && x[0] <= Math.max(...modules(r).map((m) => m.end)));
      expect(during.length).toBeGreaterThan(3); // load, memory, swap and processes were sampled while the modules ran
    }
    expect(Math.max(...at(8).map((r) => overlap(modules(r)).peak))).toBe(7); // less than the eight that were allowed, and recorded as seven
  });

  it('V5-04:439 the cap of the project, the owner files and the operation limits hold during the measurement', () => {
    for (const r of runs) {
      expect(overlap(ran(r)).peak).toBeLessThanOrEqual(r.cap);
      for (const w of workers(r).filter((x) => x.refused)) expect(w.refused).toMatch(new RegExp(`${r.cap} subagents already running for this task`));
    }
    expect(at(4).flatMap(workers).some((w) => w.refused)).toBe(true); // the limit was really reached
  });

  it('V5-04:071 the measured hold after a worker ended decides how much is added to slot accounting', () => {
    const held = runs.flatMap(heldAfterEnd).map((h) => h.held);
    const d = record.decisions.find((x) => x.item === '071');
    expect(Number(Math.max(...held).toFixed(1))).toBe(d.maxHeldSeconds); expect(d.maxHeldSeconds).toBeGreaterThan(5);
    expect(d).toMatchObject({ added: 'read the queued end notice before admission', cache: 'none', configuration: 'none' });
    const src = fs.readFileSync('template_project/.claude/ukit/runtime/mission/hooks.mjs', 'utf8');
    expect(src).toContain("const { scanTranscriptTail } = await import('../transcript-tail.mjs')"); // an existing reader, no new abstraction
  });

  it('V5-04:132 worktree setup is too small a share of the request to deserve a cache', () => {
    const share = runs.map((r) => phases(r).setup / accepted(r)); const d = record.decisions.find((x) => x.item === '132');
    expect(Number((Math.max(...share) * 100).toFixed(1))).toBe(d.maxSharePct); expect(d.maxSharePct).toBeLessThan(2);
    expect(d.decision).toBe('no worktree cache, setting or wrapper');
  });

  it('V5-04:130 each writer result keeps its host, worktree and commit', () => {
    for (const r of runs) {
      const list = own(r);
      for (const d of list) { expect(d.data.host).toBe('claude'); expect(d.data.isolated).toMatch(/wt\/m[1-8]$/); }
      const byTree = new Map(list.map((d) => [d.data.isolated, d.data.toolUseId])); expect(byTree.size).toBe(8);
      const heads = r.git.worktrees.filter((l) => /\/wt\/m\d/.test(l)).map((l) => l.trim().split(/\s+/)[1]);
      if (heads.length) expect(new Set(heads).size).toBe(heads.length);
      expect(r.candidate.tarballSha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
