import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { cleanRoots, setup, feed, loadGraph, persistGraph } from './_wp3-helpers.js';
import { buildWorkingMemory, recordMemoryItem } from '../../template_project/.claude/ukit/runtime/mission/working.mjs';
import { writeCheckpoint, latestCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { recall, detail, raw, buildIndex, MAX_TERMS_BYTES } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

describe('mission working/checkpoint/recall (WP3)', () => {
  it('working memory: focus, active task + AC, <=5 decisions, files, next action; persisted', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the login page in src/login.js');
    const g = await loadGraph(ctx);
    g.setTaskStatus('T-1', 'in_progress', { paths: ['src/login.js'] });
    await persistGraph(g, ctx);
    for (let i = 0; i < 7; i += 1) await recordMemoryItem({ ...ctx, bucket: 'decision', text: `Decision number ${i}` });
    await recordMemoryItem({ ...ctx, bucket: 'assumption', text: 'API is stable' });
    const w = await buildWorkingMemory(ctx);
    expect(w.activeTask.id).toBe('T-1');
    expect(w.ac).toHaveLength(1);
    expect(w.recentDecisions).toHaveLength(5);
    expect(w.files).toContain('src/login.js');
    expect(w.nextAction).toMatch(/Continue T-1/);
    expect(w.assumptions[0].text).toBe('API is stable');
    expect(fs.existsSync(path.join(missionDir(ctx.projectRoot, ctx.missionId), 'working.json'))).toBe(true);
  });

  it('case 36: evidence survives checkpoints; hypothesis is never a fact without ac.evidence; planned is not done', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the export feature');
    await feed(ctx, 'Add comprehensive testing for billing');
    await recordMemoryItem({ ...ctx, bucket: 'hypothesis', text: 'Cache invalidation is the root cause', acId: 'AC-1' });
    await recordMemoryItem({ ...ctx, bucket: 'hypothesis', text: 'Billing rounding might be off' });
    let cp = await writeCheckpoint({ ...ctx, trigger: 'precompact', git: { head: 'abc1234', branch: 'main' } });
    expect(cp.hypotheses.map((h) => h.text)).toContain('Cache invalidation is the root cause');
    expect(cp.facts).toEqual([]);
    expect(cp.pending.map((p) => p.id)).toEqual(expect.arrayContaining(['T-1', 'T-2']));
    const g = await loadGraph(ctx);
    g.setTaskStatus('T-2', 'done_unverified');
    expect(g.recordEvidence('AC-1', { kind: 'test', ref: 'vitest#export', gitRev: 'abc1234' })).toBe(true);
    await persistGraph(g, ctx);
    for (let i = 0; i < 8; i += 1) cp = await writeCheckpoint({ ...ctx, trigger: `c${i}` });
    expect(cp.facts.some((f) => f.src === 'test:vitest#export')).toBe(true);
    // the AC-linked hypothesis is promoted only because evidence exists; the unlinked one stays a hypothesis
    expect(cp.facts.some((f) => /Cache invalidation/.test(f.text))).toBe(true);
    expect(cp.hypotheses.map((h) => h.text)).toEqual(['Billing rounding might be off']);
    expect(cp.facts.some((f) => /rounding/.test(f.text))).toBe(false);
    expect(cp.pending.find((p) => p.id === 'T-2').status).toBe('done_unverified');
    expect(cp.facts.some((f) => f.text.includes('AC-2'))).toBe(false);
  });

  it('checkpoint keeps last 5, atomic (no tmp left), latestCheckpoint returns newest', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the thing');
    for (let i = 0; i < 8; i += 1) await writeCheckpoint({ ...ctx, trigger: `t${i}` });
    const dir = path.join(missionDir(ctx.projectRoot, ctx.missionId), 'checkpoints');
    const files = fs.readdirSync(dir);
    expect(files.filter((f) => f.endsWith('.json'))).toHaveLength(5);
    expect(files.some((f) => f.endsWith('.tmp'))).toBe(false);
    expect(latestCheckpoint(ctx.projectRoot, ctx.missionId).seq).toBe(8);
    expect(latestCheckpoint('/nonexistent-root', 'M-x')).toBeNull();
  });

  it('case 13: architectural decisions and rejected proposals are preserved in checkpoint', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the storage layer');
    await recordMemoryItem({ ...ctx, bucket: 'decision', text: 'Use JSONL append-only journal' });
    await recordMemoryItem({ ...ctx, bucket: 'decision', text: 'Use SQLite for the journal', status: 'rejected' });
    const cp = await writeCheckpoint({ ...ctx, trigger: 'manual' });
    expect(cp.decisions.map((d) => [d.text, d.status])).toEqual([['Use JSONL append-only journal', 'accepted'], ['Use SQLite for the journal', 'rejected']]);
  });

  it('case 16: selective recall index -> detail -> raw, redacted, terms.json <= 512 KiB', async () => {
    const ctx = await setup();
    const secret = ['sk', 'ant', 'api03', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('-');
    await feed(ctx, `Implement the invoice exporter using key ${secret}`);
    await feed(ctx, 'Implement the avatar uploader for profiles');
    await recordMemoryItem({ ...ctx, bucket: 'decision', text: 'Invoice exporter streams CSV rows' });
    const hits = await recall('invoice exporter', { ...ctx, limit: 5 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits[0]).toEqual(expect.objectContaining({ id: expect.any(String), kind: expect.any(String), snippet: expect.any(String), score: expect.any(Number) }));
    expect(hits.some((h) => h.id === 'P-1')).toBe(true);
    expect(hits.some((h) => h.id === 'P-2')).toBe(false);
    const d = await detail('P-1', ctx);
    expect(d.requirements.length).toBeGreaterThan(0);
    const reqDetail = await detail('R-1', ctx);
    expect(reqDetail.kind).toBe('requirement');
    expect(reqDetail.tasks.length).toBeGreaterThan(0);
    const txt = raw('P-1', ctx);
    expect(txt).toContain('Implement the invoice exporter');
    expect(txt).not.toContain(secret);
    expect(JSON.stringify(hits)).not.toContain(secret);
    const idx = await buildIndex(ctx);
    expect(Buffer.byteLength(JSON.stringify(idx))).toBeLessThanOrEqual(MAX_TERMS_BYTES);
    expect(fs.statSync(path.join(missionDir(ctx.projectRoot, ctx.missionId), 'terms.json')).size).toBeLessThanOrEqual(MAX_TERMS_BYTES);
  });

  it('case 16: recall covers closed (superseded) items; index stays bounded with many prompts', async () => {
    const ctx = await setup();
    await feed(ctx, 'Implement the git integration with branches');
    await feed(ctx, 'Instead of the git integration with branches, implement the git integration with tags');
    const hits = await recall('branches', ctx);
    expect(hits.some((h) => h.id === 'R-1' && h.kind === 'requirement')).toBe(true);
    // Same state as 150 `feed` calls, without reloading + persisting the whole graph per prompt: record each prompt,
    // apply them all to one in-memory graph, persist once.
    const g = await loadGraph(ctx);
    for (let i = 0; i < 150; i += 1) {
      const r = await recordPrompt({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey, text: `Implement widget ${i} alpha${i} beta${i} gamma${i} delta${i}` });
      g.applyPrompt(r.prompt);
    }
    await persistGraph(g, ctx);
    const idx = await buildIndex(ctx);
    expect(Buffer.byteLength(JSON.stringify(idx))).toBeLessThanOrEqual(MAX_TERMS_BYTES);
    expect(idx.docs['P-1']).toBeTruthy();
  }, 120000);

  it('case 17: recall never loads irrelevant memory and honours limit', async () => {
    const ctx = await setup();
    for (let i = 0; i < 10; i += 1) await feed(ctx, `Implement module${i} handler`);
    expect(await recall('zzzunrelated', ctx)).toEqual([]);
    expect((await recall('handler', { ...ctx, limit: 3 })).length).toBe(3);
    expect(await recall('', ctx)).toEqual([]);
  });
});
