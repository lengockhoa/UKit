// @test-size small
// V5-04 record of the scheduling slice: what was changed, why, how little, and what was kept, each entry checked against the git
// history, the shipped source and the installed records. Plan: 11 light cases, one temp mission store, removed after its case.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EXIT, aggregate } from '../../../template_project/.claude/ukit/index/test-batches.mjs';
import { resolveCriticalFreeMb, resolveEffectiveCap } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { resolveHeavyCap, scheduleEvidence } from '../../../template_project/.claude/ukit/runtime/mission/schedule.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const text = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8'); const has = (f) => fs.existsSync(path.join(ROOT, f));
const ev = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l3-${n}.json`));
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64e6 }).trim();
const s = ev('schedule-slice'); const base = ev('schedule-baseline-5.2.63');
const M = 'template_project/.claude/ukit/runtime/mission';
const change = (c) => s.changes.find((x) => x.commit === c);
const shipped = ['src', 'bin', 'template_project', 'scripts', 'native', 'prebuilds', '.github', 'package.json'];
const numstat = (c) => Object.fromEntries(git('show', '--numstat', '--format=', c, '--', ...shipped).split('\n').filter(Boolean).map((l) => { const [a, d, f] = l.split('\t'); return [f, [+a, +d]]; }));
// the source of one top-level function, from its declaration to the closing brace in column 0
const fn = (src, name) => { const i = src.search(new RegExp(`^(?:export )?(?:async )?function ${name}\\(`, 'm')); expect(i, name).toBeGreaterThan(-1); return src.slice(i, src.indexOf('\n}', i) + 2); };
// every entry of a change record is the real diff, names its requirement in the commit, and its reassessment points at tests that run
const minimal = (c, area) => {
  const r = change(c); expect(r.areas).toContain(area); expect(numstat(c)).toEqual(r.files);
  const subject = git('log', '-1', '--format=%s', c); for (const q of r.requirements) expect(subject).toContain(q);
  git('merge-base', '--is-ancestor', c, 'HEAD'); return r;
};

describe('V5-04 slice record', () => {
  it('V5-04:026 each host has the capability the record gives it', () => {
    expect(s.hosts.map((h) => h.host)).toEqual(['Claude Code', 'omp', 'Codex']);
    const pre = JSON.parse(text('template_project/.claude/settings.json')).hooks.PreToolUse.filter((h) => JSON.stringify(h).includes('mission-capture.mjs'));
    expect(pre.some((h) => /Agent/.test(h.matcher) && /Task/.test(h.matcher))).toBe(true);
    expect(text('template_project/.omp/hooks/pre/ukit-bridge.js')).toContain('mission-capture.mjs');
    expect(has('template_project/.codex/hooks.json')).toBe(false); expect(text('src/cli/commands/mission.js')).toContain('dispatchStep(');
    const seen = ev('master-revision-hosts').hosts; for (const [i, k] of ['claude', 'omp', 'codex'].entries()) expect(seen[k]).toContain(s.hosts[i].version); // read from the hosts themselves in the live run
    expect(s.hosts.slice(1).every((h) => h.live.startsWith('not observed'))).toBe(true);
  });

  it('V5-04:028 the gap was captured on real sessions and on the published release before it was corrected', () => {
    const first = ev('concurrency-expect').firstSeries; expect(first.candidate).toBe('aebdb045'); expect(first.reason).toMatch(/ended with one module built/);
    git('merge-base', '--is-ancestor', first.candidate, s.representativeFailure.correctedIn); // the failing candidate came before the correction
    // 5.2.63, installed: four workers told to rebuild the same generated files were all admitted
    expect(base.package).toBe('@ngockhoale/ukit@5.2.63'); expect(base.observed.generated).toHaveLength(4); expect(base.observed.generated.map((g) => g.denied)).toEqual([null, null, null, null]);
  });

  it('V5-04:034 a real session had been seen dispatching normally before the scheduler was changed', () => {
    const d = ev('dispatch'); const run = d.runs[s.workingBefore.run]; expect(s.workingBefore.record).toContain('l3-dispatch.json');
    git('merge-base', '--is-ancestor', run.candidate.commit, `${s.changes[0].commit}^`);
    expect(Date.parse(run.date)).toBeLessThan(Date.parse(git('log', '-1', '--format=%cI', s.changes[0].commit)));
    const judged = Object.fromEntries(d.judgement[s.workingBefore.run].map((j) => [j.id, j])); for (const id of s.workingBefore.judged) expect(judged[id].met, id).toBe(true);
    expect(judged.race.observed).toBe('One goal.activate and three dispatches under it.'); expect(judged.nested.observed).toContain('parentAgent and the Goal of the outer one');
    for (const [f, n] of s.reused.functions) expect(fn(git('show', `${run.candidate.commit}:${f}`), n), n).toBe(fn(git('show', `${s.changes[0].commit}^:${f}`), n));
  });

  it('V5-04:051 V5-04:052 the concurrency change is only what its two requirements need, and its wider effect was reassessed', () => {
    const r = minimal('aebdb045', 'effective concurrency');
    expect(git('diff', '--diff-filter=A', '--name-only', 'aebdb045^', 'aebdb045', '--', ...shipped)).toBe(''); // no new store, module or process
    expect(r.expands).toContain('refused for memory'); expect(r.reassessed.decision).toMatch(/never as an owner question/);
    const t = text(r.reassessed.by[0]); expect(t).toMatch(/it\('V5-04:166 .*an unknown reading never refuses/); expect(t).toMatch(/it\('V5-04:166 the threshold is 200 MB by default, can be switched off/);
  });

  it('V5-04:112 V5-04:113 V5-04:128 the change to what an assignment owns is minimal, names its requirement and stays bounded', () => {
    const r = minimal('119ab9cd', 'roles, lanes, and assignment packets'); expect(r.areas).toContain('isolated writer and path ownership');
    // the start still records the same fields, task, requirement and declared files among them; one of them reads one more source
    const call = (c) => git('show', `${c}:${M}/hooks.mjs`).split('\n').find((l) => l.includes('res = await dispatchStart({')); const [was, is] = [call('119ab9cd^'), call('119ab9cd')];
    for (const k of ['...bound', 'derived', 'files: dFiles', 'packet: assignmentPacket(']) expect(is).toContain(k);
    expect(git('show', `119ab9cd:${M}/hooks.mjs`)).toContain('bound = { taskId: t.id, taskRevision: taskRevision(t)');
    expect(is).not.toBe(was); expect(is.replace(' || (dFiles.length ? namedWorktreeOf({ projectRoot, sessionKey, text: it.text }) : null)', '')).toBe(was);
    expect(r.reassessed.decision).toMatch(/one linked worktree of this repository that no other session holds/);
    const t = text(r.reassessed.by[0]); expect(t).toMatch(/^\s*it\('workers in their own worktrees start together/m); expect(t).toMatch(/^\s*it\('a brief that also names a main-tree file, two worktrees, or another session/m);
  });

  it('V5-04:159 the write-ownership change names its requirement and touches one function', () => {
    const r = minimal('75f91967', 'coordinated write ownership and dependencies'); expect(r.requirements).toEqual(['V5-04:125']);
    const [a, b] = ['75f91967^', '75f91967'].map((c) => git('show', `${c}:${M}/schedule.mjs`));
    const names = [...b.matchAll(/^(?:export )?(?:async )?function (\w+)\(/gm)].map((m) => m[1]); const old = [...a.matchAll(/^(?:export )?(?:async )?function (\w+)\(/gm)].map((m) => m[1]);
    expect(names).toEqual(old); expect(names.filter((n) => fn(a, n) !== fn(b, n))).toEqual(['declaredFiles']);
  });

  it('V5-04:173 V5-04:174 the heavy-job change is one optional wait time; the budget itself and who may start is as before', () => {
    const r = minimal('119ab9cd', 'heavy-job budgeting'); const f = 'template_project/.claude/ukit/index/test-batches.mjs';
    const added = git('show', '--format=', '-U0', '119ab9cd', '--', f).split('\n').filter((l) => /^\+[^+]/.test(l)); expect(added).toHaveLength(r.files[f][0]); expect(added.join('\n')).toContain('lowMemWaitMs');
    for (const n of ['classifyHeavy', 'resolveHeavyCap']) expect(fn(git('show', `119ab9cd:${M}/schedule.mjs`), n), n).toBe(fn(git('show', `119ab9cd^:${M}/schedule.mjs`), n));
    expect([resolveHeavyCap({}), resolveHeavyCap({ orchestration: { heavyJobCap: 99 } })]).toEqual([1, 8]);
    expect(r.why).toContain('told to ask the owner'); // the reason for the change is the observed run, not a preference
  });

  it('V5-04:220 V5-04:234 V5-04:235 the cancelling state and the measurement change stay inside the requirement they name', () => {
    const r = minimal('aebdb045', 'worker cancel, owner fence and active state restore'); expect(r.areas).toContain('comparable concurrency measurement');
    const src = (c) => git('show', `${c}:${M}/schedule.mjs`); expect(src('aebdb045^')).not.toContain('cancelling'); expect(src('aebdb045')).toContain('cancelling');
    // the measurement still counts the same way; it only knows every reason for a start that never ran, where it knew one
    const m = (c) => fn(git('show', `${c}:scripts/bench/v5-04-dispatch-overlap.mjs`), 'measureOverlap'); const [was, is] = [m('aebdb045^'), m('aebdb045')]; expect(is).not.toBe(was);
    expect(is.replace('if (REFUSED.has(iv.status))', "if (iv.status === 'over-cap')").replace('!REFUSED.has(i.status)', "i.status !== 'over-cap'")).toBe(was);
    expect(r.files['scripts/bench/v5-04-dispatch-overlap.mjs']).toEqual([5, 2]);
  });

  it('V5-04:158 V5-04:164 what decides file, place and heavy ownership is unchanged, so its earlier proof is used; no CI, host or package policy moved', () => {
    for (const [f, n] of s.reused.functions) expect(fn(text(f), n), n).toBe(fn(git('show', `${s.reused.from}:${f}`), n));
    // extended later by another row: without a limit read from the host it gives the earlier source's answer for every setting
    const x = s.reused.extended; const [file, name] = x.function; expect(git('log', '-1', '--format=%s', x.by)).toContain(x.requirement);
    const earlier = git('show', `${s.reused.from}:${file}`); const was = new Function(`const MAX_SUBAGENTS = 8;\n${['resolveSubagentCap', name].map((n) => fn(earlier, n).replace(/^export /, '')).join('\n')}\nreturn ${name};`)();
    for (const own of [undefined, 0, 1, 3, 8, 20]) for (const host of [undefined, 0, 2, 5, 12]) for (const engine of ['claude', 'codex', 'omp', null]) { const c = { orchestration: { maxConcurrentSubagents: own, hostSubagentLimits: { claude: host, codex: host } } }; expect(resolveEffectiveCap(c, engine, null), JSON.stringify([own, host, engine])).toEqual(was(c, engine)); }
    for (const f of s.reused.proof) expect(text(f), f).toMatch(/^\s*(?:it|test)\(/m);
    const all = s.changes.flatMap((c) => Object.keys(numstat(c.commit))); for (const p of s.policyKept.untouched) expect(all.filter((f) => f === p || f.startsWith(p)), p).toEqual([]);
    expect({ heavyJobCap: resolveHeavyCap({}), maxSubagents: resolveEffectiveCap({}).cap }).toEqual(s.policyKept.defaults);
  });

  it('V5-04:239 settings and mission journals written before the change are still read, with the old meaning', () => {
    expect(resolveCriticalFreeMb({ orchestration: { heavyJobCap: 1, maxConcurrentSubagents: 4 } })).toBe(200);
    expect(resolveEffectiveCap({ orchestration: { maxConcurrentSubagents: 4 } })).toEqual({ cap: 4, bound: 'config' });
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-slice-'));
    try {
      const id = base.dispatchEvents[0].missionId; const dir = path.join(root, '.ukit/storage/mission', id); fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'events.jsonl'), base.dispatchEvents.map((e) => `${JSON.stringify(e)}\n`).join(''));
      const r = scheduleEvidence({ projectRoot: root, missionId: id }); const n = (k) => base.dispatchEvents.filter((e) => e.kind === k).length;
      expect(r.dispatches).toBe(n('dispatch')); expect(r.denied.byReason['memory-pressure']).toBeUndefined(); expect(r.denied.total).toBeGreaterThan(0); expect(r.peakConcurrency).toBe(8);
      expect(r.states.terminal + r.states.queued).toBe(r.dispatches);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
    expect(s.storedData.map((x) => x.needsMigration)).toEqual([false, false, false]);
  });

  it('V5-04:181 V5-04:201 what the runner and the owner fence do today is stated and holds on the shipped source and in the live record', () => {
    const [runner, fence] = s.established;
    for (const e of s.established) { for (const n of e.symbols) expect(text(e.owner), n).toMatch(new RegExp(`^export (?:async )?(?:function|const) ${n}\\b`, 'm')); for (const t of e.observedBy) expect(text(t), t).toMatch(/^\s*it\('V5-04:/m); }
    // "a file that dies, a batch not started or a missing case is never PASS"
    expect(runner.expected).toContain('never PASS');
    const inventory = { ids: ['a > 1', 'b > 1'], files: ['a', 'b'], duplicates: [] }; const batches = [{ index: 1, files: ['a'] }, { index: 2, files: ['b'] }];
    const ran = (i, f) => ({ index: i, files: [f], complete: true, results: [{ id: `${f} > 1`, file: f, outcome: 'passed' }] });
    const sum = (batchResults) => { const r = aggregate({ inventory, batches, batchResults, framework: 'vitest' }); return [r.verdict, r.exitCode]; };
    expect(sum([ran(1, 'a'), ran(2, 'b')])).toEqual(['PASS', EXIT.PASS]); expect(sum([ran(1, 'a')])).toEqual(['INCOMPLETE', EXIT.INCOMPLETE]);
    expect(sum([ran(1, 'a'), { index: 2, files: ['b'], complete: false, error: 'killed' }])).toEqual(['INCOMPLETE', EXIT.INCOMPLETE]);
    expect(sum([ran(1, 'a'), { ...ran(2, 'b'), results: [] }])).toEqual(['INCOMPLETE', EXIT.INCOMPLETE]); expect(sum([ran(1, 'a'), { ...ran(2, 'b'), fileErrors: [{ file: 'b', message: 'heap' }] }])).toEqual(['FAIL', EXIT.FAIL]);
    // the fence, as a real session met it
    expect(fence.live).toContain('stop.json'); const live = Object.fromEntries(ev('stop').judgement.run2.map((j) => [j.id, j]));
    for (const id of ['stop', 'late', 'resume']) expect(live[id].met, id).toBe(true); expect(live.late.observed).toContain('dispatches and the close were refused'); expect(live.resume.observed).toContain('same Goal');
  });
});
