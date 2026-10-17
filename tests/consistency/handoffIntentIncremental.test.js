import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MOD = path.resolve('template_project/.claude/ukit/runtime/handoff-intent.mjs');
const { transcriptHandoffIntent } = await import(MOD);

const MiB = 1024 * 1024;
const userTurn = (cmd) => JSON.stringify({ type: 'user', message: { role: 'user', content: `<command-name>/ukit:${cmd}</command-name>` } }) + '\n';
const filler = (bytes) => {
  const line = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'x'.repeat(900) }] } }) + '\n';
  return line.repeat(Math.ceil(bytes / line.length));
};
const OPTS = (cacheDir, extra = {}) => ({ cacheDir, maxBytes: 1 * MiB, budgetMs: 5000, ...extra });

describe('P1-C incremental handoff intent scan', () => {
  let dir; let tp; let cache;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p1c-'));
    tp = path.join(dir, 't.jsonl');
    cache = path.join(dir, 'cache');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('below the window: whole-file scan is conclusive, with and without cache', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(200 * 1024));
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'create', known: true });
    expect(await transcriptHandoffIntent(tp, { maxBytes: MiB })).toEqual({ intent: 'create', known: true });
    fs.writeFileSync(tp, filler(200 * 1024));
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: null, known: true });
  });

  it('above the window: stateless stays inconclusive (fail-closed)', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(3 * MiB));
    expect(await transcriptHandoffIntent(tp, { maxBytes: MiB, cacheDir: false })).toEqual({ intent: null, known: false });
  });

  it('above the window: bounded backfill converges to the old intent, never scanning more than the window per call', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(3 * MiB));
    const results = [];
    for (let i = 0; i < 6; i += 1) results.push(await transcriptHandoffIntent(tp, OPTS(cache)));
    expect(results[0]).toEqual({ intent: null, known: false });
    expect(results.at(-1)).toEqual({ intent: 'create', known: true });
    // once conclusive it stays conclusive without rescanning the file
    const st = JSON.parse(fs.readFileSync(path.join(cache, fs.readdirSync(cache).find((n) => n.endsWith('.json'))), 'utf8'));
    expect(st.intent).toBe('create');
  });

  it('above the window with no intent anywhere: converges to known=true/null only after covering the whole file', async () => {
    fs.writeFileSync(tp, filler(3 * MiB));
    const r = [];
    for (let i = 0; i < 6; i += 1) r.push(await transcriptHandoffIntent(tp, OPTS(cache)));
    expect(r[0].known).toBe(false);
    expect(r.at(-1)).toEqual({ intent: null, known: true });
  });

  it('append: a newer intent supersedes the cached one', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(3 * MiB));
    for (let i = 0; i < 6; i += 1) await transcriptHandoffIntent(tp, OPTS(cache));
    fs.appendFileSync(tp, userTurn('handoff-fullstack'));
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'fullstack', known: true });
    fs.appendFileSync(tp, filler(10 * 1024));
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'fullstack', known: true });
  });

  it('append of a torn newest evidence record is unknown, not the older intent', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(50 * 1024));
    await transcriptHandoffIntent(tp, OPTS(cache));
    fs.appendFileSync(tp, '{"type":"user","message":{"role":"user","content":"<command-name>/ukit:handoff-implement</command');
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: null, known: false });
    // completing the line makes it a real fullstack claim
    fs.appendFileSync(tp, '-name>"}}\n');
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'fullstack', known: true });
  });

  it('truncate then rewrite invalidates the cache', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(100 * 1024));
    expect((await transcriptHandoffIntent(tp, OPTS(cache))).intent).toBe('create');
    fs.writeFileSync(tp, userTurn('handoff-fullstack') + filler(10 * 1024));
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'fullstack', known: true });
    fs.writeFileSync(tp, filler(5 * 1024));
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: null, known: true });
  });

  it('rotation / session reuse with a LARGER replacement file does not inherit the old intent', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(100 * 1024));
    await transcriptHandoffIntent(tp, OPTS(cache));
    fs.writeFileSync(tp, userTurn('handoff-status') + filler(400 * 1024));
    const r = await transcriptHandoffIntent(tp, OPTS(cache));
    expect(r.intent).not.toBe('create');
    expect(r.known).toBe(true);
  });

  it.each([
    ['garbage', 'not json'],
    ['wrong version', JSON.stringify({ v: 99, offset: 1 })],
    ['offset beyond file', JSON.stringify({ v: 1, offset: 9e9, coveredFrom: 0, headLen: 0, tailLen: 0, headFp: '', tailFp: '' })],
    ['forged intent without evidence', JSON.stringify({ v: 1, offset: 10, coveredFrom: 0, headLen: 0, tailLen: 0, headFp: 'x', tailFp: 'x', intent: 'create', evidence: null })],
    ['empty', ''],
  ])('malformed/forged cache (%s) is ignored and cannot authorize a verdict', async (_n, body) => {
    fs.writeFileSync(tp, userTurn('handoff-fullstack') + filler(50 * 1024));
    fs.mkdirSync(cache, { recursive: true });
    // pre-seed every possible cache name by running once to learn it, then corrupt
    await transcriptHandoffIntent(tp, OPTS(cache));
    const f = path.join(cache, fs.readdirSync(cache).find((n) => n.endsWith('.json')));
    fs.writeFileSync(f, body);
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'fullstack', known: true });
  });

  it('unreadable cache dir (a file) degrades to a stateless scan', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(20 * 1024));
    fs.writeFileSync(cache, 'i am a file');
    expect(await transcriptHandoffIntent(tp, OPTS(cache))).toEqual({ intent: 'create', known: true });
  });

  it('budget overrun stays unknown and does not poison later calls', async () => {
    fs.writeFileSync(tp, userTurn('handoff-create') + filler(2 * MiB));
    expect((await transcriptHandoffIntent(tp, OPTS(cache, { budgetMs: -1 }))).known).toBe(false);
    expect((await transcriptHandoffIntent(tp, OPTS(cache, { maxBytes: 8 * MiB }))).intent).toBe('create');
  });
});
