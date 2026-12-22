// Task recovery (recoveryDrive), the saved term index and the reuse of memory in real sessions: one new drive of this tree
// beside the capture on the packed candidate and on 5.2.83. Cases: 36.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAP, CHANGE, METHOD, REPO, S, at, changed, json, recoveryDrive, row, src, world } from './l4-memory-drive.mjs';
import { envFor, sh } from '../../../scripts/e2e/lib/update-world.mjs';

let r; let x;
const INDEX = '.ukit/storage/memory/bm25-index.json'; const STORE = '.ukit/storage/memory/v2/records.json'; const ASK = 'when does the release train leave';
function indexDrive() {
  const { base, w, install, close } = world('l4-midx-'); const p = install('idx'); const m = at(w, p); const o = { base, close, p, m }; const f = path.join(p, INDEX); const q = () => m.mem('search', ASK); const mem = (t) => Object.fromEntries(Object.entries(t).filter(([k]) => k.startsWith('.ukit/storage/memory/')));
  m.approve('The shop release train leaves on Tuesday at nine'); m.approve('The warehouse gate opens at seven'); fs.rmSync(f, { force: true });
  const t0 = mem(m.tree()); o.cold = q(); o.written = changed(t0, mem(m.tree())); const t1 = mem(m.tree()); o.warm = q(); o.warmWritten = changed(t1, mem(m.tree())); const good = fs.readFileSync(f, 'utf8'); o.index = JSON.parse(good);
  o.off = sh(path.join(w.prefix, 'bin/ukit'), ['memory', 'search', ASK], { cwd: p, env: { ...envFor(w), UKIT_MEMORY_BM25_CACHE: '0' } }); fs.writeFileSync(f, good.slice(0, 40)); o.damaged = q(); o.repaired = JSON.parse(fs.readFileSync(f, 'utf8'));
  const old = JSON.parse(good); for (const k of Object.keys(old)) if (typeof old[k] === 'string') old[k] = 'an index of an earlier release'; fs.writeFileSync(f, JSON.stringify(old)); o.oldFormat = q(); o.oldRepaired = JSON.parse(fs.readFileSync(f, 'utf8')); o.empty = m.mem('search', 'the of');
  const store = path.join(p, STORE); const was = JSON.parse(fs.readFileSync(store, 'utf8')); o.id = m.approve('The canteen closes at two'); o.found = m.mem('search', 'when does the canteen close'); m.mem('forget', o.id); o.gone = m.mem('search', 'when does the canteen close'); o.afterForget = JSON.parse(fs.readFileSync(f, 'utf8')); o.before = was.records.length; return o;
}
beforeAll(() => { r = recoveryDrive(); x = indexDrive(); }, 240_000);
afterAll(() => { r?.close(); x?.close(); });
const { recovery: R, perf: F, live: V } = S; const size = (n) => F.sizes[String(n)]; const med = (l) => [...l].sort((a, b) => a - b)[l.length >> 1];
const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1e8 }); const has = (c) => git('cat-file', '-e', `${c}^{commit}`).status === 0;
const plain = (v) => ({ kind: v.nextStep.kind, milestones: v.milestones, blockers: v.blockers.map((b) => b.id ?? b) });
const pairs = V.pairs; const side = (k, f) => pairs.map((p) => f(p[k]));

describe('an active task after compaction', () => {
  it('V5-17:362 V5-17:171 after compaction and in a new session the same goal, milestones and blocker come back', () => {
    for (const c of r.compact) expect(c.exit).toBe(0); expect(r.text).toMatch(/fix the acme totals/); expect(r.text).toMatch(/M1:done M2:pending/); expect(r.after).toEqual(r.before); expect(r.otherView).toEqual(r.before); expect(plain(R.after)).toEqual(plain(R.before)); expect(plain(R.afterNew)).toEqual(plain(R.before)); expect(R.compact.exits).toEqual([0]);
  });
  it('V5-17:169 the next caller receives the open prerequisite and the original request by its own reference', () => {
    expect(r.other).toMatch(/net needs mirror answers on port 443/); expect(r.other).toMatch(/P-1: fix the totals bug in a\.js without touching docs/); expect(r.other).toMatch(/raw <P- id>/); expect(r.m.mis('s-new', 'raw', 'P-1').out).toMatch(/fix the totals bug in a\.js without touching docs/);
  });
  it('V5-17:170 V5-17:371 the restore that ran is the module of the installed package, reached from its hooks and its command', () => {
    expect(R.module.length).toBeGreaterThan(1); for (const m of R.module) expect(m.installed, m.file).toBe(m.package); expect(R.restore.command).toMatch(/^ukit mission/); expect(R.restore.out).toMatch(/M1:done M2:pending/); expect(r.other).toMatch(/PLAN r1: fix the acme totals/); expect(r.restore.out).toMatch(/unchanged/); expect(CAP.candidate.integrity).toMatch(/^sha512-/);
  });
  it('V5-17:177 the step is ready only when the blocker is cleared and no stop of the owner is in effect', () => {
    expect(r.before.nextStep.kind).toBe('blocked'); expect(r.stopped.view.nextStep.kind).toBe('stopped'); expect(r.resumed.nextStep).toMatchObject({ kind: 'milestone', milestone: 'M2' }); expect(R.resumed.nextStep.milestone).toBe('M2');
  });
  it('V5-17:367 continuity is recorded with its time, runs and case', () => {
    expect(METHOD.coverage.A02).toMatchObject({ requirements: ['V5-17:362'], scenarios: ['recovery'] }); expect(R.cycleMs.n).toBe(6); expect(R.cycleMs.median).toBeLessThan(R.cycleMs.max + 1); expect(METHOD.measured.recovery.claim).toMatch(/1\.2 s \(6 runs\)/); expect(R.cycleMs.median / 1000).toBeCloseTo(1.2, 1);
  });
  it('V5-17:370 a compaction writes only into the storage of its own project and a stop still refuses new work', () => {
    expect(r.changed.length).toBeGreaterThan(0); for (const f of r.changed) expect(f).toMatch(/^\.ukit\/storage\//); expect(r.sibling).toEqual([]); expect(r.siblingRestore.out).toMatch(/none active/); expect(r.stopped.start.exit).toBe(1); expect(R.siblingChanged).toEqual([]);
  });
  it('V5-17:376 a milestone marked done without a run does not satisfy the request, close-check compares both', () => {
    expect(r.claimed.exit).toBe(0); expect(r.afterClaim.milestones).toEqual(['M1:done', 'M2:done']); expect(r.closeCheck.exit).toBe(1); expect(r.closeCheck.out).toMatch(/not-closable[\s\S]*no verified AC evidence/); expect(r.nothing.restore.out).toMatch(/none active \(nothing captured yet\)/);
  });
});

describe('the saved term index', () => {
  it('V5-17:152 trigger, input, return value and written file of the index are as recorded', () => {
    const c = METHOD.indexContract; expect(x.written).toEqual(c.sideEffects); expect(x.cold.out).toMatch(/Tuesday at nine/); expect(x.warm.out).toBe(x.cold.out); expect(x.off.out).toBe(x.cold.out); expect(x.warmWritten).toEqual([]); expect(c.input).toMatch(/fingerprint and the format number/); expect(c.trigger).toMatch(/ukit memory search/);
  });
  it('V5-17:233 an index that is damaged, unwritable or switched off between two lookups changes no answer and no record', () => {
    expect(x.damaged.out).toBe(x.cold.out); expect(x.repaired).toEqual(x.index); expect(x.off.exit).toBe(0); for (const s of Object.values(F.sizes)) { expect(s.brokenIndex).toEqual({ sameAnswer: true, storeSame: true }); expect(s.unwritableIndex).toEqual({ sameAnswer: true, storeSame: true }); }
  });
  it('V5-17:239 an index left by an earlier release is rebuilt, and both releases read the same store alike', () => {
    expect(x.oldFormat.out).toBe(x.cold.out); expect(x.oldRepaired).toEqual(x.index); for (const s of Object.values(F.sizes)) expect(s.previousAnswer).toBe(s.answer); expect(size(10000).bytes.previousIndex).not.toBe(size(10000).bytes.index);
  });
  it('V5-17:142 the time of query, index construction and invalidation and the peak memory were profiled', () => {
    for (const n of [200, 2000, 10000]) { const p = size(n).profile; for (const k of ['identity', 'readStore', 'loadIndex', 'searchWithIndex', 'searchBuildingIndex', 'searchAgain']) expect(p[k], k).toBeGreaterThan(0); expect(p.sameHits).toBe(true); expect(size(n).modes.changed.cpu.n).toBe(7); expect(size(n).modes.cold.rss.median).toBeGreaterThan(50); }
  });
  it('V5-17:146 V5-17:345 cold, warm, changed and index-free lookups have time and peak memory at three sizes', () => {
    expect(Object.keys(F.sizes)).toEqual(['200', '2000', '10000']); for (const s of Object.values(F.sizes)) for (const k of ['off', 'cold', 'warm', 'changed', 'previousCold', 'previousWarm']) for (const q of ['cpu', 'wall', 'rss']) { const v = s.modes[k][q]; expect(v.n).toBe(7); expect(v.min).toBeLessThanOrEqual(v.median); expect(v.max).toBeGreaterThanOrEqual(v.median); } expect(size(10000).modes.cold.rss.median).toBeGreaterThan(size(200).modes.cold.rss.median);
  });
  it('V5-17:306 the warm lookup is compared with the cold one at every size and is cheaper on the large store', () => {
    for (const s of Object.values(F.sizes)) expect(s.modes.warm.cpu.median).toBeLessThanOrEqual(s.modes.cold.cpu.median); const m = size(10000).modes; expect(m.warm.cpu.max).toBeLessThan(m.cold.cpu.min + 1); expect(m.warm.rss.max).toBeLessThan(m.cold.rss.min);
  });
  it('V5-17:344 one edited record refreshes one entry of the index and its time was taken', () => {
    for (const s of Object.values(F.sizes)) { expect(s.afterEdit.length).toBeGreaterThan(3); for (const e of s.afterEdit) expect(e).toMatchObject({ found: true, entriesChanged: 1 }); for (const e of s.edits) expect(e.ms).toBeGreaterThan(0); expect(s.modes.changed.cpu.n).toBe(7); }
  });
  it('V5-17:347 the faster lookup finds the current text at once and drops a forgotten one', () => {
    expect(x.found.out).toMatch(/canteen closes at two/); expect(x.gone.out).not.toMatch(/canteen/); expect(JSON.stringify(x.afterForget)).not.toContain(x.id); for (const s of Object.values(F.sizes)) expect(s.distinctAnswersAcrossModes).toBe(1); expect(size(2000).answer).toMatch(/^mem_/);
  });
  it('V5-17:341 V5-17:354 V5-17:260 the first lookup on a large store needs less memory and CPU than on 5.2.83 with the same answer', () => {
    const m = size(10000).modes; expect(m.cold.rss.max).toBeLessThan(m.previousCold.rss.min); expect(m.cold.cpu.max).toBeLessThanOrEqual(m.previousCold.cpu.min); expect(size(10000).bytes.index).toBeLessThan(size(10000).bytes.previousIndex * 0.8); expect(size(10000).answer).toBe(size(10000).previousAnswer); expect(size(10000).answer).toMatch(/^mem_/); expect(F.workload).toMatch(/whole process, 7 interleaved runs per mode/);
  });
  it('V5-17:349 each measured gain names its capture and requirement, and where there is no gain that is said', () => {
    const c = METHOD.choices.find((y) => y.id === 'packed term index'); const m = size(10000).modes; for (const v of [m.cold.rss, m.previousCold.rss, m.cold.cpu, m.previousCold.cpu]) expect(c.gain).toContain(String(Math.round(v.median))); expect(c.noGain).toMatch(/warm lookup costs the same/); expect(Math.abs(m.warm.cpu.median - m.previousWarm.cpu.median)).toBeLessThan(m.previousWarm.cpu.max - m.previousWarm.cpu.min);
    expect(size(200).modes.warm.rss.median).toBeGreaterThan(size(200).modes.previousWarm.rss.median); expect(METHOD.acceptance.map((a) => a.item)).toContain('V5-17:341'); expect(METHOD.limits.open).toContain('other platforms');
  });
  it('V5-17:351 a query of only ignored words has nothing to look up, warm or cold', () => {
    const i = METHOD.indexContract.inapplicable; expect(i.condition).toMatch(/no term is left to look up/); expect(x.empty.exit).toBe(0); expect(x.empty.out.trim()).toBe(i.answer); for (const s of Object.values(F.sizes)) expect(s.empty.out.trim()).toBe(i.answer);
  });
  it('V5-17:018 the saved index was preferred only because it is cheaper on a large store and answers the same', () => {
    const m = size(10000).modes; expect(m.warm.cpu.median).toBeLessThan(m.off.cpu.median); expect(m.warm.rss.median).toBeLessThan(m.off.rss.median); expect(x.off.out).toBe(x.warm.out); expect(size(10000).previousAnswer).toBe(size(10000).answer); expect(METHOD.choices[0]).toMatchObject({ id: 'saved term index', capture: 'perf.sizes.10000.modes' });
  });
});

describe('memory in real sessions', () => {
  it('V5-17:167 V5-17:301 with the approved record the sessions answer from it and need fewer calls and tools', () => {
    expect(pairs).toHaveLength(3); for (const p of pairs) for (const k of ['with', 'without']) { expect(p[k].mode).toBe('live-host'); expect(p[k].exit).toBe(0); expect(p[k].result).toMatch(/640/); } expect(med(side('with', (s) => s.main.calls))).toBeLessThan(med(side('without', (s) => s.main.calls))); expect(med(side('with', (s) => s.tools.length))).toBeLessThan(med(side('without', (s) => s.tools.length)));
    expect(side('without', (s) => /grep/.test(JSON.stringify(s.tools)))).toEqual([true, true, true]); expect(side('with', (s) => /grep -r/.test(JSON.stringify(s.tools))).filter(Boolean).length).toBeLessThan(3);
  });
  it('V5-17:223 answers, repeated reads, time, context and process memory are compared on the same question and store', () => {
    expect(new Set(pairs.flatMap((p) => [p.with.prompt, p.without.prompt])).size).toBe(1); expect(new Set(pairs.flatMap((p) => [p.with.model, p.without.model])).size).toBe(1); const all = ['with', 'without'].map((k) => ({ sum: med(side(k, (s) => s.main.sum)), ms: med(side(k, (s) => s.ms)), tools: med(side(k, (s) => s.tools.length)) })); expect(all[0].sum).toBeLessThan(all[1].sum); expect(all[0].ms).toBeLessThan(all[1].ms); expect(all[0].tools).toBeLessThan(all[1].tools);
    expect(pairs[0].with.main.sum).toBeGreaterThan(pairs[0].without.main.sum); expect(METHOD.measured.liveReuse.claim).toMatch(/in the first of the three pairs the run with the record was the more expensive one/); expect(size(10000).modes.warm.rss.n).toBe(7);
  });
  it('V5-17:304 one bounded worker was started and its context is set beside the main session, without a claimed saving', () => {
    expect(V.delegated.tools.filter((t) => t.name === 'Agent')).toHaveLength(1); expect(V.delegated.command).toMatch(/--max-turns 10/); expect(V.delegated.worker.peak).toBeGreaterThan(0); expect(V.delegated.worker.peak).toBeLessThan(V.delegated.main.peak); expect(V.direct.worker.calls).toBe(0); expect(V.delegated.main.peak).toBeGreaterThan(V.direct.main.peak); expect(METHOD.measured.worker.claim).toMatch(/no context saving is claimed/);
  });
  it('V5-17:231 the question went from the session through the installed command to the record that owns the answer', () => {
    for (const p of pairs) expect(JSON.stringify(p.with.tools[0].input)).toMatch(/ukit memory recall/); expect(V.record.id).toMatch(/^mem_/); expect(S.learn.callers.realpath).toMatch(/node_modules\/@ngockhoale\/ukit\/bin\/ukit$/); expect(x.found.out).toContain(x.id);
  });
  it('V5-17:435 the comparison names its workload, its runs and what the machine was doing', () => {
    expect(CAP.host).toMatchObject({ node: expect.any(String), cpus: 10 }); expect(CAP.host.load).toHaveLength(3); expect(METHOD.limits.machine).toMatch(/never between runs/); expect(new Set(pairs.flatMap((p) => [p.with.command, p.without.command])).size).toBe(1); expect(F.workload).toMatch(/interleaved/);
  });
  it('V5-17:225 V5-17:426 host, move and platform limits and what each missing measurement needs are named', () => {
    const l = METHOD.limits; expect(l.host).toContain(V.direct.hostVersion); expect(l.identity).toMatch(/until `ukit install` runs in the new place/); expect(S.identity.copyAskedFirst.out).toMatch(/Tuesday at nine/); expect(S.precedence.candidate.expiry.why).toEqual(['invalid-record', 'invalid-record']); expect(l.open.join()).toMatch(/expiry by validUntil/); for (const u of l.unmeasured) expect(u.prerequisite.length).toBeGreaterThan(20); expect(l.unmeasured.map((u) => u.what).join()).toMatch(/Windows and Linux[\s\S]*Codex and omp/);
  });
});

describe('the size of the change', () => {
  const MEM = CHANGE.changes.filter((c) => /^memory-/.test(c.slice)); const files = [...new Set(MEM.flatMap((c) => c.files))]; const known = () => has(CHANGE.baseCommit) && has(CHANGE.headCommit);
  const importers = (c, f) => git('grep', '-lE', `(from|import\\()\\s*['"\`][^'"\`]*/${path.basename(f).replace('.', '\\.')}['"\`]`, c, '--', 'src', 'bin', 'template_project/.claude').stdout.trim().split('\n').filter(Boolean).map((l) => l.slice(c.length + 1)).sort();
  const exported = (c, f) => [...git('show', `${c}:${f}`).stdout.matchAll(/^export (?:async )?(?:function|const|class|let) (\w+)/gm)].map((m) => m[1]);
  it('V5-17:051 V5-17:112 V5-17:173 V5-17:234 no memory module gained a caller or lost an exported name against the base', () => {
    expect(files.length).toBeGreaterThan(6); if (!known()) return expect(files.every((f) => fs.existsSync(path.join(REPO, f)))).toBe(true); for (const f of files.filter((y) => /\.m?js$/.test(y))) { expect(importers(CHANGE.headCommit, f), f).toEqual(importers(CHANGE.baseCommit, f)); expect(exported(CHANGE.headCommit, f), f).toEqual(expect.arrayContaining(exported(CHANGE.baseCommit, f))); }
  });
  it('V5-17:052 V5-17:113 V5-17:235 the memory diff is exactly the recorded files and each slice says what it leaves alone', () => {
    for (const c of MEM) { expect(c.scope, c.slice).toMatch(/unchanged/); for (const [f, l] of Object.entries(c.symbols)) for (const s of l) expect(src(f)).toContain(s); }
    if (known()) { const d = git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', 'src/core/memory', 'template_project/.claude/ukit/runtime/memory*', 'template_project/.claude/ukit/index/route-task.mjs', 'template_project/docs/MEMORY.md').stdout.trim().split('\n').sort(); expect(d).toEqual([...files].sort()); }
  });
  it('V5-17:174 task recovery needed no change, so its restore module is the one of the base', () => {
    if (known()) expect(git('diff', '--name-only', CHANGE.baseCommit, CHANGE.headCommit, '--', 'template_project/.claude/ukit/runtime/mission/restore.mjs', 'template_project/.claude/ukit/runtime/mission/hooks.mjs').stdout).toBe(''); expect(CHANGE.changes.flatMap((c) => c.files).join()).not.toMatch(/mission\/restore/); expect(r.after).toEqual(r.before);
  });
  it('V5-17:098 V5-17:128 V5-17:159 each changed slice keeps its requirement or scope, and an acceptance row keeps the text it was read with', () => {
    const by = Object.fromEntries(MEM.map((c) => [c.slice, c])); expect(by['memory-owner-note'].requirements).toEqual(['V5-17:083', 'V5-17:089']); expect(by['memory-term-index'].scope).toMatch(/Scores, order and answers are unchanged/); for (const id of ['V5-17:123', 'V5-17:281', 'V5-17:341', 'V5-17:344']) expect(METHOD.acceptance.find((a) => a.item === id).textSha, id).toBe(row(id).textSha); for (const c of MEM) for (const id of c.requirements) expect(row(id), id).toBeTruthy(); expect(json('docs/release/evidence/v5-b48-l4-memory-expectations.json').ownership.forgetInCopy).toMatch(/store of the original/);
  });
});
