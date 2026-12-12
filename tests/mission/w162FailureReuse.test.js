// @test-size medium
// V5-20 wave 16: failure/uncertainty/safe continuation of the English normalization, and durable reuse across
// compaction, sessions and worker fan-out. Temp dirs only; no real sleeps (reservation age is injected via ts).
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots } from './_wp3-helpers.js';
import { preCompactStep, sessionRestoreStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { getNormalized, languageState, requestNormalized, reserveNormalized, releaseNormalizedIntent, putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { viMission, cli, store, worker, VI, EN_GOOD } from './w162LanguageHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const LONG = `${VI}\n${'004. Giữ nguyên mọi tệp khác trong thư mục `src/legacy`.\n'.repeat(12)}`;
const st = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const dirOf = (c) => path.join(missionDir(c.projectRoot, c.missionId), 'normalized');
const args = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.prompt().textSha256, source: LONG });

describe('V5-20 failure, uncertainty and safe continuation of normalization', () => {
  // V5-20 #174
  it('a producer that throws leaves no record and no stuck reservation and the prompt stays readable from the original', async () => {
    const c = await viMission('sess-f', LONG);
    await expect(requestNormalized({ ...args(c), produce: async () => { throw new Error('provider down'); } })).rejects.toThrow('provider down');
    expect(getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256)).toBeNull();
    expect(fs.existsSync(path.join(dirOf(c), `${c.prompt().textSha256}.intent.json`))).toBe(false);
    expect(st(c).prompts[0]).toMatchObject({ path: 'required', calls: 0 });
    expect(st(c).calls).toBe(0);
  });

  // V5-20 #371
  it('the one call budget is preserved after a failed attempt and spent exactly once afterwards', async () => {
    const c = await viMission('sess-b1', LONG);
    await requestNormalized({ ...args(c), produce: async () => { throw new Error('x'); } }).catch(() => {});
    let calls = 0;
    const ok = await requestNormalized({ ...args(c), produce: async () => { calls += 1; return EN_GOOD; } });
    expect(ok).toMatchObject({ status: 'accepted', produced: true });
    const again = await requestNormalized({ ...args(c), produce: async () => { calls += 1; return 'other'; } });
    expect(again).toMatchObject({ status: 'accepted', reused: true });
    expect(calls).toBe(1);
    expect(st(c).calls).toBe(1);
  });

  // V5-20 #372
  it('the stored record lists the exact source blocks it covers so the affected scope stays truthful', async () => {
    const c = await viMission('sess-s', LONG);
    await requestNormalized({ ...args(c), produce: async () => EN_GOOD });
    const rec = getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256);
    // English covers 3 of the 15 source blocks: the other blocks stay unmapped instead of being claimed
    expect(rec.coverage.sourceBlocks).toBe(15);
    expect(rec.coverage.mapped).toBe(3);
    expect(rec.coverage.unmapped).toBe(12);
    expect(rec.mapping.filter((m) => !m.en).length).toBe(12);
  });

  // V5-20 #175
  it('the record names its canonical producer and a concurrent requester waits for it instead of calling a second time', async () => {
    const c = await viMission('sess-p', LONG);
    let calls = 0; let release;
    const gate = new Promise((r) => { release = r; });
    const a = requestNormalized({ ...args(c), owner: 'worker-A', produce: async () => { calls += 1; await gate; return EN_GOOD; } });
    const b = requestNormalized({ ...args(c), owner: 'worker-B', waitMs: 2000, pollMs: 5, produce: async () => { calls += 1; return 'second'; } });
    await new Promise((r) => setTimeout(r, 20));
    release();
    const [ra, rb] = await Promise.all([a, b]);
    expect(calls).toBe(1);
    expect(ra.produced).toBe(true);
    expect(rb).toMatchObject({ status: 'accepted', reused: true });
    const rec = getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256);
    expect(rec.producer).toBe('worker-A');
    expect(rec.english).toBe(EN_GOOD);
  });

  // V5-20 #376
  it('a live reservation reports pending to a second requester and a stale one is taken over by exactly one producer', async () => {
    const c = await viMission('sess-t', LONG);
    const a = args(c);
    expect(reserveNormalized({ ...a, owner: 'w1' }).status).toBe('reserved');
    expect(reserveNormalized({ ...a, owner: 'w2' })).toMatchObject({ status: 'pending', owner: 'w1' });
    const f = path.join(dirOf(c), `${a.sha}.intent.json`);
    fs.writeFileSync(f, JSON.stringify({ owner: 'dead', ts: Date.now() - 10 * 60 * 1000, missionId: c.missionId, sha: a.sha }));
    expect(reserveNormalized({ ...a, owner: 'w3' }).status).toBe('reserved');
    expect(JSON.parse(fs.readFileSync(f, 'utf8')).owner).toBe('w3');
  });

  // V5-20 #175
  it('a worker can only release its own reservation and an unrelated owner leaves it in place', async () => {
    const c = await viMission('sess-o', LONG);
    const a = args(c);
    reserveNormalized({ ...a, owner: 'pid-111' });
    expect(releaseNormalizedIntent({ ...a, ownerPrefix: 'pid-222' })).toMatchObject({ released: false, owner: 'pid-111' });
    expect(st(c).prompts[0].path).toBe('pending');
    expect(releaseNormalizedIntent({ ...a, ownerPrefix: 'pid-111' }).released).toBe(true);
    expect(st(c).prompts[0].path).toBe('required');
  });

  // V5-20 #174
  it('an empty english result is refused and counts no call', async () => {
    const c = await viMission('sess-e', LONG);
    expect(putNormalized({ ...args(c), english: '   ' })).toEqual({ ok: false, reason: 'empty' });
    expect(st(c).calls).toBe(0);
    const bad = await cli(c, 'normalize', '--prompt', 'P-1', '--file', path.join(c.projectRoot, 'missing.md'));
    expect(bad.code).toBe(1);
    expect(st(c).prompts[0].path).toBe('required');
  });
});

describe('V5-20 durable reuse across compaction, sessions and worker fan-out', () => {
  // V5-20 #193
  it('pre-compact and a fresh restore keep the same stored normalization and add no call', async () => {
    const c = await viMission('sess-c', LONG);
    await store(c, EN_GOOD);
    const before = fs.readFileSync(path.join(dirOf(c), `${c.prompt().textSha256}.json`), 'utf8');
    await preCompactStep({ projectRoot: c.projectRoot, payload: { session_id: 'sess-c', ukit_harness: 'codex' } });
    const restored = await sessionRestoreStep({ projectRoot: c.projectRoot, payload: { session_id: 'sess-c', ukit_harness: 'codex' } });
    expect(String(restored.text ?? restored)).toMatch(/LANGUAGE: operating en \/ delivery vi \(bound\); normalization calls 1; P-1 vi normalized \(1 call, normalized\//);
    expect(fs.readFileSync(path.join(dirOf(c), `${c.prompt().textSha256}.json`), 'utf8')).toBe(before);
  });

  // V5-20 #193
  it('after compaction a reserve request is answered from the stored record and opens no reservation', async () => {
    const c = await viMission('sess-c2', LONG);
    await store(c, EN_GOOD);
    await preCompactStep({ projectRoot: c.projectRoot, payload: { session_id: 'sess-c2', ukit_harness: 'codex' } });
    const r = reserveNormalized({ ...args(c) });
    expect(r.status).toBe('accepted');
    expect(fs.existsSync(path.join(dirOf(c), `${c.prompt().textSha256}.intent.json`))).toBe(false);
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--reserve')).out).toContain('already stored');
  });

  // V5-20 #390
  it('parallel workers of one mission read the same english record and the budget is unchanged', async () => {
    const c = await viMission('sess-w', VI);
    await store(c, EN_GOOD);
    const [d1, d2] = await Promise.all([worker(c, 'w1', 'T-1'), worker(c, 'w2', 'T-2')]);
    expect(d1.verdict.additionalContext).toContain('- R-2 (P-1 English): 002. Must keep the label "Xuất CSV"');
    expect(d2.verdict.additionalContext).toContain('- R-3 (P-1 English): 003. If the file is larger than 5 MB');
    expect(st(c).calls).toBe(1);
    expect(fs.readdirSync(dirOf(c)).filter((n) => n.endsWith('.json') && !n.includes('intent'))).toHaveLength(1);
  });

  // V5-20 #394
  it('a record written for another mission is not served by this mission', async () => {
    const c = await viMission('sess-m1', VI);
    const o = await viMission('sess-m2', VI);
    await store(c, EN_GOOD);
    expect(c.prompt().textSha256).toBe(o.prompt().textSha256);
    expect(getNormalized(o.projectRoot, o.missionId, o.prompt().textSha256)).toBeNull();
    expect(st(o).prompts[0].path).toBe('short');
    expect(st(o).calls).toBe(0);
  });
});
