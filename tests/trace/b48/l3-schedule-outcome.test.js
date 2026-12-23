// @test-size small
// V5-04 as one outcome: what has to be settled before an isolated writer may start, who reviews and who integrates, and the live record
// behind each part of the outcome. A scripted `codex` stands in for Sol; git, the scheduler and the CLI are the shipped ones. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cli, git, gitInit, mkRoot, setup } from '../b26/_laneB-helpers.js';
import { claimWorktree, isolatedWorktreeOf, recordSessionBase } from '../../../template_project/.claude/ukit/runtime/mission/worktree-binding.mjs';
import { dispatchEnd, dispatchStart, goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import * as sol from '../../../template_project/.claude/ukit/runtime/sol-review.mjs';
import { checkOwnerReport } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { accepted, modules, overlap, phases, ran, workers } from './_l3-live.js';

const url = (p) => new URL(`../../../${p}`, import.meta.url); const text = (p) => fs.readFileSync(url(p), 'utf8');
const read = (n) => JSON.parse(text(`docs/release/evidence/v5-b48-l3-${n}.json`));
const saved = { ...process.env };
afterEach(() => { process.env = { ...saved }; cleanRoots(); });
const FAKE = `#!/usr/bin/env node
const fs = require('fs'); const a = process.argv.slice(2); if (a[0] !== 'exec') process.exit(0);
fs.writeFileSync(process.env.FAKE_OUT, JSON.stringify({ args: a, input: fs.readFileSync(0, 'utf8').length }));
fs.writeFileSync(a[a.indexOf('-o') + 1], JSON.stringify({ verdict: 'ĐẠT', grounds: ['read the diff'], findings: [] }));
`;

describe('V5-04 the outcome', () => {
  it('V5-04:131 project identity, session ownership and the current owner of the path are each settled before an isolated writer may start', async () => {
    const root = mkRoot(); gitInit(root); const other = mkRoot(); gitInit(other); const c = setup('s1', root); const base = { projectRoot: root, missionId: c.missionId, sessionKey: 's1', engine: 'claude' };
    const tree = (repo, name) => { const wt = path.join(mkRoot(), name); git(repo, 'worktree', 'add', '-q', '-b', name, wt); return fs.realpathSync(wt); };
    const claim = (worktree, sessionKey = 's1') => claimWorktree({ projectRoot: root, sessionKey, missionId: c.missionId, worktree });
    const start = (toolUseId, cwd) => { const isolated = isolatedWorktreeOf({ projectRoot: root, sessionKey: 's1', cwd }); return dispatchStart({ ...base, toolUseId, description: `edit a from ${toolUseId}`, files: ['src/a.js'], worktree: cwd, ...(isolated ? { isolated } : {}) }); };
    const mine = tree(root, 'iso'); const foreign = tree(other, 'iso'); expect((await dispatchStart({ ...base, toolUseId: 'owner', description: 'edit a', files: ['src/a.js'] })).ok).toBe(true);
    // the base of the session is not known yet
    expect(claim(mine)).toMatchObject({ claimed: false, reason: 'no-session-base' }); expect(await start('no-base', mine)).toMatchObject({ fileConflict: true, owner: 'owner', file: 'src/a.js' }); recordSessionBase(root, 's1'); recordSessionBase(root, 's2');
    // project identity: a worktree with the same branch name of another project proves nothing here
    expect(claim(foreign)).toMatchObject({ claimed: false, reason: 'not-listed-by-git' }); expect(isolatedWorktreeOf({ projectRoot: root, sessionKey: 's1', cwd: foreign })).toBeNull(); expect(await start('foreign', foreign)).toMatchObject({ fileConflict: true, owner: 'owner' });
    // session ownership: a worktree that another session holds is not this session's
    expect(claim(mine, 's2').claimed).toBe(true); expect(claim(mine)).toMatchObject({ claimed: false, reason: 'foreign-session', owner: 's2' }); expect(await start('held', mine)).toMatchObject({ fileConflict: true, owner: 'owner' });
    // all settled: the own tree of this project may write the same path beside its owner; the main tree has to wait for that owner
    const own = tree(root, 'iso2'); expect(claim(own).claimed).toBe(true); const iso = await start('isolated', own); expect(iso.ok).toBe(true); expect(iso.fileConflict).toBeUndefined();
    expect(await start('main', root)).toMatchObject({ fileConflict: true, owner: 'owner' }); await dispatchEnd({ projectRoot: root, missionId: c.missionId, toolUseId: 'owner', sessionKey: 's1' }); expect((await start('main2', root)).ok).toBe(true);
    // the same relative path in the other project was never held by this one
    const o = setup('s1', other); expect((await dispatchStart({ projectRoot: other, missionId: o.missionId, sessionKey: 's1', engine: 'claude', toolUseId: 'x', description: 'edit a', files: ['src/a.js'] })).ok).toBe(true);
  }, 60_000);

  it('V5-04:107 Sol reviews read-only beside the workers without taking a place, and its approval integrates and closes nothing', async () => {
    const root = mkRoot(); const bin = mkRoot(); gitInit(root); const S = 's1'; const out = path.join(bin, 'call.json');
    fs.writeFileSync(path.join(bin, 'codex'), FAKE, { mode: 0o755 }); if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'codex.cmd'), '@node "%~dp0codex" %*\r\n');
    Object.assign(process.env, { PATH: `${bin}${path.delimiter}${saved.PATH}`, FAKE_OUT: out, UKIT_HOST: 'claude-code' });
    await captureStep({ projectRoot: root, payload: { session_id: S, prompt: '1. Fix add() in src/add.js.\n' }, engine: 'claude' }); const { missionId } = setup(S, root);
    sol.writeActivation(root, { sessionId: S, goal: 'fix add', details: {} }); sol.bindActivation(root, { sessionId: S, taskInstanceId: 'T1' });
    const r = path.join(root, '.ukit/storage/cache/route-state'); fs.mkdirSync(r, { recursive: true }); fs.writeFileSync(path.join(r, `${S}.json`), JSON.stringify({ sessionId: S, engine: 'claude', taskInstanceId: 'T1' }));
    fs.mkdirSync(path.join(root, 'src')); fs.writeFileSync(path.join(root, 'src/add.js'), 'export const add = (a, b) => a + b;\n');
    expect((await dispatchStart({ projectRoot: root, missionId, sessionKey: S, engine: 'claude', toolUseId: 'w1', description: 'fix add', files: ['src/add.js'] })).ok).toBe(true);
    const places = () => goalStatus(root, missionId, S).dispatches.map((d) => d.toolUseId); const files = () => git(root, 'status', '--porcelain', '--', 'src', 'README.md'); const before = [places(), files(), git(root, 'rev-parse', 'HEAD')];
    const done = await sol.runReview({ projectRoot: root, sessionId: S, phase: 'final' }); expect(done).toMatchObject({ status: 'done', verdict: 'ĐẠT', gate: 'none' });
    const { args } = JSON.parse(fs.readFileSync(out, 'utf8')); expect(args.join(' ')).toMatch(/(--sandbox|-s) read-only/); expect(fs.realpathSync(path.dirname(args[args.indexOf('-C') + 1]))).not.toBe(root); // its own folder, not the project
    expect([places(), files(), git(root, 'rev-parse', 'HEAD')]).toEqual(before); expect(before[0]).toEqual(['w1']);
    // the approval is advice: the requirement stays open until the primary runs the check on the combined source
    expect((await cli(root, S, 'close-check')).exitCode).toBe(1); await dispatchEnd({ projectRoot: root, missionId, toolUseId: 'w1', sessionKey: S }); expect((await cli(root, S, 'close-check')).exitCode).toBe(1);
    expect((await cli(root, S, 'verify', 'AC-1', 'test', 'node -e 0', '--run', '--files', 'src/add.js')).exitCode).toBe(0); expect((await cli(root, S, 'close-check')).exitCode).toBe(0);
    // seen live: one worker, a Sol process that the primary started, and only the primary checked the combined diff and closed
    const [p] = read('nested').runs.run1.phases; expect(p.command).toMatch(/^claude -p /); const by = (re) => new Set(p.steps.filter((s) => s.tool && re.test(JSON.stringify(s.input))).map((s) => s.by));
    expect(by(/sol-review\.mjs plan/)).toEqual(new Set(['main'])); expect(by(/git status --short; git diff/)).toEqual(new Set(['main'])); expect(by(/ukit mission verify all/)).toEqual(new Set(['main']));
    const kinds = p.events.map((e) => (typeof e === 'string' ? /"kind":"([a-z.]+)"/.exec(e)[1] : e.kind)); expect(kinds.filter((k) => k === 'dispatch')).toHaveLength(1); expect(kinds.filter((k) => k === 'goal.work')).toHaveLength(1);
  }, 60_000);

  it('V5-04:442 each part of the outcome is shown by a live session: one primary, one cap for the task, separate folders, a separate heavy budget and useful overlap', () => {
    const scn = read('concurrency-scenario'); const conc = read('concurrency'); expect([scn.observation, /^live/.test(conc.observation)]).toEqual(['live', true]);
    const nine = ran(scn.run).filter((w) => w.type === 'feature-implementer' && /\bm[1-9]\b/.test(w.description)); expect(nine).toHaveLength(9); expect(new Set(nine.map((w) => w.by))).toEqual(new Set(['main'])); // one accountable primary
    expect(overlap(nine).peak).toBe(8); expect(overlap(ran(scn.run)).peak).toBeLessThanOrEqual(8); // every kind of worker counts in the one cap
    const built = scn.run.git.commits.filter((c) => c.parents === 1 && c.files.some((f) => /^src\/m[1-8]\.js$/.test(f))); expect(new Set(built.map((c) => c.files.join())).size).toBe(built.length); expect(built.every((c) => c.files.length === 1)).toBe(true); // isolated writes
    const heavy = workers(scn.run).filter((w) => w.refused); expect(heavy).toHaveLength(1); expect(heavy[0].refused).toMatch(/heavyJobCap 1/); // refused by the heavy budget, not by the worker cap
    expect(Object.values(scn.run.oracle)).toEqual(Array(9).fill('pass'));
    const t = (cap) => conc.runs.filter((r) => r.cap === cap); expect(Math.max(...t(8).map(accepted))).toBeLessThan(Math.min(...t(1).map(accepted))); for (const r of t(8)) { expect(modules(r)).toHaveLength(8); expect(phases(r).contract.end).toBeLessThan(Math.min(...modules(r).map((m) => m.start))); }
  });

  it('V5-04:442 V5-04:001 each result line of the owner report links a record that exists, and the installed journeys behind it are accepted rows', () => {
    const report = text('docs/release/evidence/v5-b48-l3-schedule-report.vi.md'); const lines = report.split('\n').filter((l) => /^\| \*\*Chạy /.test(l)); expect(lines.length).toBeGreaterThan(10);
    for (const l of lines) { const cited = l.split('|').at(-2); const names = [...cited.matchAll(/`([^`]+)`/g)].map((m) => m[1]); expect(names.length, l).toBeGreaterThan(0); for (const n of names) expect(fs.existsSync(url(n.endsWith('.json') ? `docs/release/evidence/${n}` : `tests/trace/b48/${n}`)), n).toBe(true); expect(l, l).toMatch(names[0].endsWith('.test.js') ? /Chạy mô phỏng/ : /Chạy (thật|mô phỏng)/); }
    const closure = { verdict: 'not-closable', status: 'unverified', items: [1], requirements: { satisfied: 0, total: 0 } }; expect(checkOwnerReport({ reply: report, closure })).toEqual({ ok: true, findings: [] });
    // normal installed workflow: package, registered hook, scheduler, runner, isolated writers
    const ledger = JSON.parse(text('docs/release/v5-trace/V5-04.json')).requirements; const state = (id) => ledger.find((r) => r.id === id).status;
    for (const [file, ids] of Object.entries({ 'l3-installed-schedule-journey': ['140', '014', '015', '099', '203', '441'], 'l3-installed-writers-journey': ['129', '160', '331', '360'], 'l3-installed-heavy-journey': ['161', '379'] })) for (const id of ids) { expect(text(`tests/trace/b48/${file}.test.js`), id).toContain(`V5-04:${id} `); expect(state(id), id).toBe('done'); }
  });
});
