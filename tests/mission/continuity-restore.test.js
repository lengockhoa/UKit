import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { recordMemoryItem } from '../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { writeCheckpoint, latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import {
  pressureBand, recordCompaction, recordInjection, noteToolCall, thrash, repeatedInjection,
} from '../../template_project/.claude/ukit/runtime/mission/metrics.mjs';

afterEach(cleanRoots);
const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/mission/git-scenario.json', import.meta.url), 'utf8'));
const GIT = { head: 'aaaaaaa1', branch: 'main', dirty: false };

async function cycle(ctx, n, git = GIT) {
  let last;
  for (let i = 0; i < n; i += 1) {
    await writeCheckpoint({ ...ctx, trigger: 'precompact', git });
    recordCompaction({ ...ctx, ts: 1_000_000 + i * 3_600_000 });
    last = await renderRestore({ ...ctx, git, sessionKey: `post-compact-${i}` });
  }
  return last;
}

describe('mission restore (WP3)', () => {
  it('case 10: ten automatic checkpoint->restore cycles run with no user input; bands are advisory', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the dashboard');
    const r = await cycle(ctx, 10);
    expect(r.text).toContain('[mission');
    expect(pressureBand(45000, 100000)).toEqual({ pct: 45, band: 'prefer-compact', advisory: true });
    expect(pressureBand(10, 100)).toMatchObject({ band: 'normal' });
    expect(pressureBand(35, 100).band).toBe('consolidate');
    expect(pressureBand(55, 100).band).toBe('strong-prefer');
    expect(pressureBand(61, 100).band).toBe('native-fallback');
    expect(pressureBand(1, 0).band).toBe('unknown');
  });

  it('case 11/12: after 10 checkpoint->restore cycles the earliest prompt P-1 is still restorable', async () => {
    const ctx = await setup();
    await feed(ctx, 'ORIGINAL OBJECTIVE: build the billing portal');
    for (let i = 0; i < 10; i += 1) {
      await feed(ctx, `Also include invoice screen number ${i}`);
      await cycle(ctx, 1);
    }
    const r = await renderRestore({ ...ctx, git: GIT, sessionKey: 'fresh' });
    expect(r.text).toContain('objective P-1: ORIGINAL OBJECTIVE: build the billing portal');
    expect(r.text).toContain('(P-1)');
    expect(raw('P-1', ctx)).toBe('ORIGINAL OBJECTIVE: build the billing portal');
  });

  it('case 11: the section-9 five-prompt fixture survives 10 cycles with all relations intact', async () => {
    const ctx = await setup();
    for (const p of fixture.prompts) await feed(ctx, p);
    const edgesOf = async () => (await loadGraph(ctx)).edges().map((e) => `${e.from}>${e.to}:${e.type}`).sort();
    const before = await edgesOf();
    const r = await cycle(ctx, 10);
    const after = await edgesOf();
    expect(after).toEqual(before);
    expect(after.some((e) => e.endsWith(':REGRESSES'))).toBe(true);
    expect(after.some((e) => e.endsWith(':RELATES_TO'))).toBe(true);
    expect(r.text).toContain('(P-1)');
    expect(r.text).toMatch(/R-\d+ \(P-5\)/);
  });

  it('case 13: decisions are restored with status, rejected ones included', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the cache');
    await recordMemoryItem({ ...ctx, bucket: 'decision', text: 'Cache is write-through' });
    await recordMemoryItem({ ...ctx, bucket: 'decision', text: 'No LRU eviction', status: 'rejected' });
    await writeCheckpoint({ ...ctx, git: GIT });
    const r = await renderRestore({ ...ctx, git: GIT });
    expect(r.text).toMatch(/\[accepted\] Cache is write-through/);
    expect(r.text).toMatch(/\[rejected\] No LRU eviction/);
  });

  it('hypothesis never appears as a fact; labelled in restore', async () => {
    const ctx = await setup();
    await feed(ctx, 'Fix the flaky upload');
    await recordMemoryItem({ ...ctx, bucket: 'hypothesis', text: 'Race in the uploader' });
    await recordMemoryItem({ ...ctx, bucket: 'assumption', text: 'Staging mirrors prod' });
    const cp = await writeCheckpoint({ ...ctx, git: GIT });
    expect(cp.facts.some((f) => /Race/.test(f.text))).toBe(false);
    expect(cp.hypotheses[0].text).toBe('Race in the uploader');
    const r = await renderRestore({ ...ctx, git: GIT });
    expect(r.text).toContain('HYPOTHESIS (unverified)');
    expect(r.text).toContain('ASSUMPTION (needs validation)');
  });

  it('case 17: unchanged state is not re-injected (hash dedupe per session) but changed state is', async () => {
    const ctx = await setup('sess-a');
    await feed(ctx, 'Implement the feed');
    const a = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' });
    expect(a.deduped).toBe(false);
    expect(readActive(ctx.projectRoot).sessions['sess-a'].lastInjectHash).toBe(a.hash);
    const b = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' });
    expect(b.deduped).toBe(true);
    expect(b.text.split('\n')).toHaveLength(1);
    expect(b.text.length).toBeLessThan(200);
    expect((await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-b' })).deduped).toBe(false);
    await feed(ctx, 'Also include pagination');
    expect((await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' })).deduped).toBe(false);
  });

  it('case 17b (G22): the dedupe pointer still carries the plan next step and a standing owner STOP into a fresh window', async () => {
    const ctx = await setup('sess-a');
    await feed(ctx, 'Implement the feed');
    expect((await setPlan({ ...ctx, objective: 'ship the feed', milestones: [{ id: 'M1', title: 'write feed parser' }, { id: 'M2', title: 'verify feed' }] })).ok).toBe(true);
    const a = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' });
    const next = a.text.split('\n').find((l) => l.startsWith('- next ('));
    expect(next).toBeTruthy();
    const b = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' });
    expect(b.deduped).toBe(true);
    expect(b.text.split('\n')).toHaveLength(1);
    expect(b.text).toContain(next.replace(/^- /, '').slice(0, 40));
    expect(b.text).not.toMatch(/owner STOP/);
    await feed(ctx, 'STOP', { ownerStop: true }); // the capture hook flags it via classifyOwnerControl
    const c = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' });
    expect(c.text).toMatch(/owner STOP in P-/);
    const d = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-a' });
    expect(d.deduped).toBe(true);
    expect(d.text).toMatch(/owner STOP in P-\S+: wait for a new owner prompt/);
  });

  it('case 19: no duplicate execution after resume: verified work is not pending, in-progress is continued', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the parser');
    await feed(ctx, 'Implement the renderer');
    const g = await loadGraph(ctx);
    g.recordEvidence('AC-1', { kind: 'commit', ref: 'deadbeef' });
    g.setTaskStatus('T-2', 'in_progress');
    await persistGraph(g, ctx);
    const r = await renderRestore({ ...ctx, git: GIT });
    expect(r.text).toContain('ACTIVE TASK T-2 [in_progress]');
    expect(r.text).toContain('NEXT: Continue T-2');
    expect(r.text).not.toMatch(/- T-1 /);
  });

  it('case 21: overflow fallback: restore hard-capped at 6000 chars with 200 tasks', async () => {
    const ctx = await setup();
    const g = await loadGraph(ctx);
    for (let i = 0; i < 200; i += 1) {
      const rq = g.addRequirement({ promptId: `P-${i + 1}`, text: `Requirement ${i} ${'long text '.repeat(30)}` });
      const t = g.addTask({ reqIds: [rq.id], title: `Task ${i} ${'detail '.repeat(40)}` });
      g.addAc({ taskId: t.id, reqId: rq.id });
    }
    await persistGraph(g, ctx);
    await feed(ctx, 'Implement the final piece');
    await writeCheckpoint({ ...ctx, git: GIT });
    const r = await renderRestore({ ...ctx, git: GIT });
    expect(r.text.length).toBeLessThanOrEqual(6000);
    expect(r.text).toContain('objective');
    expect(r.text).toMatch(/ACTIVE TASK/);
    expect((r.text.match(/^- R-\d+ \(/gm) || []).length).toBeLessThanOrEqual(12);
    expect(pressureBand(95000, 100000).band).toBe('native-fallback');
    expect((await renderRestore({ ...ctx, git: GIT, sessionKey: 'x', maxChars: 500 })).text.length).toBeLessThanOrEqual(500);
  }, 60000);

  it('case 22: thrash detection: >=3 in 10 min or <5 tool calls between; repeated injection flagged', async () => {
    const ctx = await setup();
    const t0 = 5_000_000;
    recordCompaction({ ...ctx, ts: t0 });
    for (let i = 0; i < 20; i += 1) noteToolCall(ctx);
    recordCompaction({ ...ctx, ts: t0 + 30 * 60_000 });
    expect(thrash({ ...ctx, now: t0 + 31 * 60_000 })).toBe(false);
    for (let i = 0; i < 20; i += 1) noteToolCall(ctx);
    recordCompaction({ ...ctx, ts: t0 + 60 * 60_000 });
    expect(thrash({ ...ctx, now: t0 + 61 * 60_000 })).toBe(false);
    recordCompaction({ ...ctx, ts: t0 + 61 * 60_000 }); // 0 tool calls since previous
    expect(thrash({ ...ctx, now: t0 + 62 * 60_000 })).toBe(true);
    const ctx2 = await setup();
    for (let i = 0; i < 3; i += 1) { for (let j = 0; j < 9; j += 1) noteToolCall(ctx2); recordCompaction({ ...ctx2, ts: t0 + i * 120_000 }); }
    expect(thrash({ ...ctx2, now: t0 + 300_000 })).toBe(true);
    expect(thrash({ ...ctx2, now: t0 + 3 * 3_600_000 })).toBe(false);
    recordInjection(5000, { ...ctx2, hash: 'h1' });
    expect(repeatedInjection(ctx2).repeated).toBe(false);
    recordInjection(5000, { ...ctx2, hash: 'h1' });
    expect(repeatedInjection(ctx2)).toMatchObject({ repeated: true, count: 2, bytes: 10000 });
    recordInjection(80, { ...ctx2, hash: 'h1', deduped: true });
    expect(repeatedInjection(ctx2).count).toBe(2);
  });

  it('case 29: explicit session identity; mismatch yields RECONCILE BEFORE MUTATING prefix', async () => {
    const ctx = await setup('sess-1');
    await feed(ctx, 'Implement the thing');
    await writeCheckpoint({ ...ctx, trigger: 'precompact', git: GIT });
    const ok = await renderRestore({ ...ctx, git: GIT, sessionKey: 'sess-1' });
    expect(ok.text.startsWith('RECONCILE')).toBe(false);
    expect(ok.mismatches).toEqual([]);
    const moved = await renderRestore({ ...ctx, git: { head: 'bbbbbbb2', branch: 'feature/x' }, sessionKey: 'sess-2' });
    expect(moved.text.startsWith('RECONCILE BEFORE MUTATING:')).toBe(true);
    expect(moved.text).toMatch(/branch changed/);
    expect(moved.text).toMatch(/HEAD moved/);
    const other = await renderRestore({ ...ctx, missionId: 'M-other', git: GIT, sessionKey: 'sess-1' });
    expect(other.text.startsWith('RECONCILE BEFORE MUTATING:')).toBe(true);
    expect(readActive(ctx.projectRoot).sessions['sess-2'].lastInjectHash).toBe(moved.hash);
  });

  it('owner STOP and blockers render before the active task; secrets never leak', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the deploy script, password = hunter2hunter2');
    await feed(ctx, 'STOP everything now', { ownerStop: true });
    const g = await loadGraph(ctx);
    g.setBlocker('T-1', { code: 'PRETOOL_DENIED', reason: 'rm -rf denied', deniedOps: ['rm -rf /tmp/x'] });
    await persistGraph(g, ctx);
    const r = await renderRestore({ ...ctx, git: GIT });
    expect(r.text.indexOf('OWNER STOP')).toBeGreaterThan(-1);
    expect(r.text.indexOf('OWNER STOP')).toBeLessThan(r.text.indexOf('ACTIVE TASK'));
    expect(r.text).toContain('T-1 blocked [PRETOOL_DENIED]');
    expect(r.text).not.toContain('hunter2hunter2');
  });

  it('case 36: verification evidence survives 10 restore cycles', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the verifier');
    const g = await loadGraph(ctx);
    g.recordEvidence('AC-1', { kind: 'receipt', ref: 'rcpt-42' });
    await persistGraph(g, ctx);
    await cycle(ctx, 10);
    const cp = latestCheckpoint(ctx.projectRoot, ctx.missionId);
    expect(cp.facts.some((f) => f.src === 'receipt:rcpt-42')).toBe(true);
    expect((await loadGraph(ctx)).state.acs['AC-1'].status).toBe('verified');
  });
});
