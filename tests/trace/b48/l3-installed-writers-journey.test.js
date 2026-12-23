// @test-size large
// V5-04 on the installed package: this tree is packed, installed into an isolated prefix/HOME and driven once through the hook
// commands of the installed settings, the installed CLI and the installed helper scripts (_l3-schedule-journey.mjs).
// This file reads the writers and the proof of their combined result. The baseline is the same drive of 5.2.63.
// Controlled replay: the script plays the primary agent and the workers are child processes; no AI host runs here. The git trees,
// commits, landings, the test suite, its processes and its memory are real.
// Plan: one heavy fixture in beforeAll, every case only reads what it observed, removed in afterAll.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { installAndDrive, readers, verdict } from './_l3-schedule-journey.mjs';

const WORDS = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta'];
const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l3-schedule-baseline-5.2.63.json'), 'utf8'));
let work; let O; let S; let ev; let row; let start; let endOf; let runs;
beforeAll(async () => { work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l3-sj-')); O = await installAndDrive(work, ['writers', 'proof']); S = O.steps; ev = O.events; ({ row, start, endOf, runs } = readers(O)); }, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const replay = async (list) => { const dir = fs.mkdtempSync(path.join(work, 'rep-')); const id = ev[0].missionId; const at = path.join(dir, '.ukit/storage/mission', id); fs.mkdirSync(at, { recursive: true }); fs.writeFileSync(path.join(at, 'events.jsonl'), list.map((e) => `${JSON.stringify(e)}\n`).join('')); const { scheduleEvidence } = await import(path.join(O.packageRoot, 'template_project/.claude/ukit/runtime/mission/schedule.mjs')); return scheduleEvidence({ projectRoot: dir, missionId: id }); };

describe('installed journey: writers, shared contract and integration', () => {
  it('V5-04:160 the shared contract has one owner and lands first; another worker may read it and report meanwhile', () => {
    expect(S.sameFile.denied).toContain('c-owner'); expect(S.reader.denied).toBeNull();
    expect(endOf('c-reader').seq).toBeLessThan(endOf('c-owner').seq);
    expect(start('c-reader').data).toMatchObject({ parentAgent: 'agent-other' }); expect(start('c-reader').data.files ?? []).toEqual([]);
    expect(S.trees.map((t) => t.base)).toEqual(Array(8).fill(S.contract.shared));
    expect(S.contract.shared).not.toBe(S.contract.ownerBase);
    expect(start('f-alpha').seq).toBeGreaterThan(endOf('c-owner').seq);
  });

  it('V5-04:129 the session that claimed a worktree stays its owner while another session contributes a check', () => {
    expect(S.worktrees.foreignClaim).toMatchObject({ exit: 1, out: expect.stringContaining('foreign-session: jrn-a') });
    expect(JSON.parse(S.worktrees.other)).toEqual([]);
    expect(JSON.parse(S.worktrees.foreignRemove).removed).toEqual([]); expect(S.worktrees.stillThere).toBe(true);
    expect(S.control.afterRelease.exit).toBe(0);
    const mine = JSON.parse(S.control.claims);
    expect(mine).toHaveLength(10); expect(mine.every((t) => t.bound && t.reason === 'claimed-by-session')).toBe(true);
  });

  it('V5-04:139 a writer hands over a landing receipt, or the exact reason why its change cannot land', () => {
    const r = S.contract.land.receipt;
    expect(r).toMatchObject({ taskId: 'TASK-100', baseCommit: S.contract.ownerBase, changedPaths: ['src/contract.js'], sourceBranch: 'w-contract' });
    expect(r.resultTree).toMatch(/^[0-9a-f]{40}$/);
    expect(S.combined).toBe(JSON.stringify(WORDS.map((w) => `[${w}]`))); // the next caller used what was handed over
    expect(S.staleLand).toMatchObject({ exit: 2, receipt: null, kept: true, out: expect.stringContaining('"reason":"apply-conflict"') });
    expect(S.staleLand.out).toContain('src/f1.js');
  });

  it('V5-04:331 every change keeps the base it was built on, and the owner\'s own uncommitted edit stays where it was', () => {
    expect(S.lands).toEqual(Array(8).fill({ exit: 0, base: S.contract.shared, receipt: true }));
    expect(S.ownerNote.text).toBe('journey\nowner note, not committed\n');
    expect(S.ownerNote.status).toMatch(/^ ?M README\.md$/m); expect(S.ownerNote.mainHead).toBe(O.base); expect(S.ownerNote.inTrees).toBe(0);
  });

  it('V5-04:360 a shared change after the dependent work makes the old proof stale and refuses the outdated landing', () => {
    expect(verdict(S.proven)).toEqual(['closable', '3/3']);
    const stale = JSON.parse(S.stale); expect(stale.verdict).toBe('not-closable');
    expect(stale.items.every((x) => x.includes('src/contract.js'))).toBe(true); expect(stale.items).toHaveLength(3);
    expect(S.staleLand).toMatchObject({ exit: 2, kept: true });
  });

  it('V5-04:358 after the corrective change the proof is run again, not reused', () => {
    expect(verdict(S.stale)).toEqual(['not-closable', '0/3']);
    expect(S.reproof.exit).toBe(0); expect(verdict(S.fresh)).toEqual(['closable', '3/3']);
    const [a, b] = runs('node check.mjs');
    expect(a.data.candidate.dirtySha).not.toBe(b.data.candidate.dirtySha); expect([a, b].map((e) => e.data.observed.exitCode)).toEqual([0, 0]);
  });

  it('V5-04:233 a limit lowered while eight run decides the next start and leaves the running ones alone', () => {
    expect(S.alive).toBe(8);
    expect(S.lowered.denied).toMatch(/^2 subagents already running for this task/);
    expect(S.loweredView.caps.dispatchCap).toBe(2); expect(S.loweredView.states.active).toBe(8);
    expect(S.ninthAgain.denied).toBeNull();
    expect(WORDS.map((w) => row(`f-${w}`).outcome)).toEqual(Array(8).fill('completed'));
  });

  it('V5-04:333 isolated writers behave as in 5.2.63: same bases, same landings, same combined result, same refused landing', () => {
    const b = base.observed; const view = (s) => ({ eight: s.eight.map((x) => x.denied), trees: s.trees.map((t) => t.exit), lands: s.lands.map((l) => [l.exit, l.receipt]), combined: s.combined, stale: [s.staleLand.exit, s.staleLand.kept], owner: s.ownerNote.text, inTrees: s.ownerNote.inTrees });
    expect(base.package).toBe('@ngockhoale/ukit@5.2.63'); expect(view(S)).toEqual(view(b));
  });

  it('V5-04:356 one writer per file as in 5.2.63, and generated files and metadata are held as well since this candidate', () => {
    const b = base.observed; expect(S.sameFile.denied).toBe(b.sameFile.denied); expect([S.afterOwner.denied, b.afterOwner.denied]).toEqual([null, null]);
    expect(b.generated.map((x) => Boolean(x.denied))).toEqual([false, false, false, false]); // measured difference, not a claim
    expect(S.generated.map((x) => Boolean(x.denied))).toEqual([false, true, true, false]);
  });

  it('V5-04:431 a journal without the ends or without one start gives a different, incomplete measurement', async () => {
    const full = await replay(ev); expect(full).toMatchObject({ peakConcurrency: 8, admitted: S.report.admitted });
    const noEnd = await replay(ev.filter((e) => !(e.kind === 'dispatch.end' && e.data.toolUseId === 'f-beta')));
    expect(noEnd.dispatchRows.find((r) => r.toolUseId === 'f-beta')).toMatchObject({ durationMs: 'UNKNOWN' }); expect(noEnd.unknown.length).toBeGreaterThan(full.unknown.length);
    const noStart = await replay(ev.filter((e) => e.data?.toolUseId !== 'f-gamma')); expect([noStart.admitted, noStart.peakConcurrency]).toEqual([full.admitted - 1, 7]);
  });
});
