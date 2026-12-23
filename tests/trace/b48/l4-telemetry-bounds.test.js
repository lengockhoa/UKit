// Limits of the telemetry sinks, foreign paths, retained receipts, reuse of unchanged evidence and the bounded fold.
// Cases: 11. The drive runs the shipped CLI and hooks in a real project; the schedule and fold cases run the shipped modules.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { drive } from './l4-telemetry-bounds-drive.mjs';
import { ukit, walk } from '../../../scripts/e2e/lib/update-world.mjs';
import { maybeRefreshSupport } from '../../../src/core/observability/support/schedule.js';
import { _foldFullForTest, foldCached } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { appendEventsLocked, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';

let d; const dirs = [];
beforeAll(() => { d = drive(); }, 180_000);
afterAll(() => { d?.close(); for (const x of dirs) fs.rmSync(x, { recursive: true, force: true }); });
const files = (dir) => Object.fromEntries(walk(dir).map((f) => [path.relative(dir, f), fs.readFileSync(f, 'utf8')]));
const ok = (r) => [r].flat().length > 0 && [r].flat().every((x) => (x.exit ?? x.status) === 0);
const lastRun = (re) => d.receipts.filter((r) => re.test(r.command)).at(-1);

describe('bounded sinks that never decide the work', () => {
  it('V5-19:361 a session log stays under its cap through rotation, and a job result is kept while the store cannot be written', () => {
    expect(Math.max(...d.cap.sizes)).toBeLessThanOrEqual(d.cap.cap); expect(d.cap.sizes.some((n, i) => i > 0 && n < d.cap.sizes[i - 1])).toBe(true); expect(d.cap.lastRow.toolUseId).toBe('r-13');
    expect(ok(d.fail.notice)).toBe(true); expect(d.fail.logGrew).toBe(0); expect(d.fail.collect.exit).toBe(2); expect(d.fail.collect.out).toMatch(/flush: error[^\n]*reason=io_eacces/); expect(d.fail.jobs.map((e) => e.kind)).toEqual(['goal.job', 'goal.job.end']); expect(d.fail.status).toMatch(/job bg completed/); expect(d.fail.next).toMatchObject({ kind: 'milestone', milestone: 'M1' });
  });
  it('V5-19:425 torn lines, repeated collection and an unwritable store lose no row and store none twice', () => {
    expect(d.collect1.out).toMatch(/hook_latency: read=(\d+) emitted=\d+ rejected=1/); expect(d.collect2.out).toMatch(/hook_latency: read=0 [\s\S]*written=0/); expect(d.torn).toMatchObject({ n2: d.torn.n1, broken: 0, ids: d.torn.n1 }); expect(d.partial.coverage.partial_tail_bytes).toBeGreaterThan(0); expect(d.partial.coverage.records_read).toBe(d.torn.n1); expect(d.collect3.exit).toBe(0);
    const left = Number(d.fail.collect.out.match(/remaining=(\d+)/)[1]); expect(left).toBeGreaterThan(0); expect(Number(d.recovered.out.match(/written=(\d+)/)[1])).toBeGreaterThanOrEqual(left); expect(d.recovered.out).toMatch(/status: complete/);
    const ids = d.final.recs.filter(Boolean).map((r) => r.record_id); expect(new Set(ids).size).toBe(ids.length); expect(d.final.digest).toMatchObject({ records_read: ids.length, corrupt_lines: 1 });
  });
  it('V5-19:370 a second project writes only its own store, and a store or support directory that points elsewhere receives nothing', () => {
    expect(d.otherExport.exit).toBe(0); expect(d.two.own).toHaveLength(1); expect(d.two.dirs).toHaveLength(2); expect(d.two.after).toEqual(d.two.before);
    expect(d.escape.collect.out).toMatch(/reason=unsafe_root/); expect(d.escape.away).toEqual([]); expect(ok(d.escape.prompt)).toBe(true); expect(d.escape.support.out).toMatch(/support_path_symlink/); expect(d.escape.theirs).toEqual(['not ours']);
  });
});

describe('receipts of the checks in the task record', () => {
  it('V5-19:375 the logger check keeps its command, the session that ran it and the exact resulting status', () => {
    const r = lastRun(/telemetry collect/); expect(d.receiptCmds.collect.exit).toBe(0); expect(r).toMatchObject({ status: 'passed', observed: { exitCode: 0, timedOut: false } }); expect(r.evidenceOwner).toMatch(/^[0-9a-f]{12}$/); expect(r.evidenceOwner).toBe(r.producer.session);
  });
  it('V5-19:352 the support output check keeps its command, owner and status, and the task lists it as evidence of the criterion', () => {
    const r = lastRun(/export-support/); expect(d.receiptCmds.export.exit).toBe(0); expect(r).toMatchObject({ command: 'ukit telemetry export-support', status: 'passed', observed: { exitCode: 0 } }); expect(r.evidenceOwner).toBe(r.producer.session);
    expect(d.detail.evidence.map((e) => e.status)).toEqual(['passed', 'passed', 'passed']); expect(JSON.stringify(d.detail.evidence)).toContain('ukit telemetry export-support');
  });
  it('V5-19:398 the gate observation is kept with its status when it passes and when it refuses', () => {
    const g = d.receipts.filter((r) => /mission guard/.test(r.command)); expect(g.map((r) => [r.status, r.observed.exitCode])).toEqual([['passed', 0], ['failed', 1]]); for (const r of g) { expect(r.command).toBe('ukit mission guard npm publish'); expect(r.evidenceOwner).toMatch(/^[0-9a-f]{12}$/); }
  });
  it('V5-19:376 V5-19:399 a receipt is accepted only for the result and scope it has: the refused run is logged but never evidence', () => {
    expect(d.receiptCmds.refusedGuard).toMatchObject({ exit: 1, out: expect.stringMatching(/exited 1[\s\S]*no evidence recorded \(the failed run is logged\)/) }); expect(d.receipts).toHaveLength(4); expect(d.detail.evidence).toHaveLength(3);
    for (const r of d.receipts) { expect(r.target).toBe('AC-1'); expect(r.expected.map((x) => x.ac)).toEqual(['AC-1']); expect(r.status === 'passed').toBe(r.observed.exitCode === 0); }
  });
});

describe('unchanged evidence is reused, changed evidence is read', () => {
  it('V5-19:158 V5-19:219 the support view is not projected again while the store is the same, and is projected again when it changed', async () => {
    const home = path.join(d.base, 'sched'); fs.mkdirSync(path.join(home, 'Documents'), { recursive: true }); const t0 = Date.now(); const at = (min) => maybeRefreshSupport({ projectRoot: d.p, config: { observability: { stage: 'canary' } }, homeDir: home, now: t0 + min * 60_000 });
    fs.rmSync(path.join(d.p, '.ukit/storage/observability/last-projection.json'), { force: true }); const view = path.join(home, 'Documents/UKit Support'); expect((await at(0)).status).toBe('refreshed'); const first = files(view); expect(Object.keys(first).length).toBeGreaterThan(3);
    expect(await at(16)).toEqual({ status: 'skipped', reason: 'evidence_unchanged' }); expect(files(view)).toEqual(first);
    fs.appendFileSync(path.join(d.p, '.ukit/storage/observability/segments/active.jsonl'), `\n${JSON.stringify({ ...d.final.recs.find(Boolean), record_id: '00000000-0000-4000-8000-000000000001' })}\n`); expect((await at(17)).status).toBe('refreshed'); expect(files(view)).not.toEqual(first);
  });
  it('V5-19:219 the digest answers twice from the same store with the same bytes and leaves every file as it was', () => {
    const store = path.join(d.p, '.ukit/storage'); for (const x of walk(store).filter((q) => /(goal|plan)-fold\.json$/.test(q))) fs.rmSync(x); // no cache: a digest that wrote one would show as a new file
    const before = files(store); const [a, b] = [0, 1].map(() => ukit(d.w, d.p, ['telemetry', 'digest', '--json'])); expect(a.exit).toBe(0); expect(b.stdout).toBe(a.stdout); expect(JSON.parse(a.stdout).task.status).toBe('recorded');
    const after = files(store); for (const f of Object.keys(before).filter((x) => /^(mission|observability)\//.test(x))) expect(after[f], f).toBe(before[f]); expect(Object.keys(after).filter((f) => /^mission\//.test(f) && !(f in before))).toEqual([]);
  });
  it('V5-19:188 V5-19:018 the fold reads only what is new, gives the view of the full fold, and is faster on a journal of thousands of events', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l4-fold-')); dirs.push(root); const M = 'M-1'; const own = (kind, data, i) => ({ kind, dedupeKey: `${kind}:${i}`, sessionKey: 's-1', data: { goalId: 'G-1', ...data } });
    const list = [own('goal.activate', { promptId: 'P-1' }, 0), ...Array.from({ length: 3000 }, (_, i) => [own('goal.job', { taskId: `j-${i % 40}`, command: 'npm test' }, i), own('goal.job.end', { taskId: `j-${i % 40}`, status: i % 7 ? 'completed' : 'failed' }, i)]).flat()]; expect(appendEventsLocked(root, M, list)).toBeTruthy();
    const full = () => _foldFullForTest(readEvents(root, M), 's-1'); const cold = foldCached(root, M, 's-1'); expect(cold.jobs).toHaveLength(40); expect(cold).toEqual(full());
    const time = (fn) => { const ms = Array.from({ length: 7 }, () => { const t = process.hrtime.bigint(); fn(); return Number(process.hrtime.bigint() - t) / 1e6; }); return ms.sort((a, b) => a - b); }; const fast = time(() => foldCached(root, M, 's-1')); const slow = time(full); expect(fast[3]).toBeLessThan(slow[0]);
    // an event before the stored position is not read again; a journal whose position no longer matches is folded from the start
    const f = walk(root).find((x) => x.endsWith('events.jsonl')); const text = fs.readFileSync(f, 'utf8'); const lines = text.trimEnd().split('\n'); const k = lines.findIndex((l) => l.includes('"goal.job.end"') && l.includes('"j-39"')); const swap = (i) => lines.map((l, j) => (j === i ? l.replace('npm test', 'npm tesT') : l)).join('\n').concat('\n'); expect(k).toBeGreaterThan(0);
    const lastStart = lines.findLastIndex((l) => l.includes('"goal.job"')); fs.writeFileSync(f, swap(lastStart)); expect(foldCached(root, M, 's-1')).toEqual(cold); expect(full()).not.toEqual(cold);
    const tail = lines.length - 1; fs.writeFileSync(f, swap(lastStart).replace(lines[tail], lines[tail].replace(/"id":"[^"]+"/, '"id":"E-other"'))); expect(foldCached(root, M, 's-1')).toEqual(full());
    fs.writeFileSync(f, text); expect(appendEventsLocked(root, M, [own('goal.job', { taskId: 'j-new', command: 'npm run build' }, 'n')])).toBeTruthy(); expect(foldCached(root, M, 's-1')).toEqual(full()); expect(foldCached(root, M, 's-1').jobs.at(-1).taskId).toBe('j-new');
  });
  it('V5-19:396 a capability the store does not have changes the observation, not the owner events', () => {
    expect(d.fail.jobs.at(-1)).toMatchObject({ kind: 'goal.job.end', data: { status: 'completed' } }); expect(d.fail.collect.out).toMatch(/status: degraded/); expect(d.collect1.out).toMatch(/status: complete/); const [before, after] = d.receipts.filter((r) => /mission guard/.test(r.command)); expect([before.status, after.status]).toEqual(['passed', 'failed']); expect(d.receiptCmds.refusedGuard.out).toMatch(/missing: plan/);
  });
});
