// @test-size small
// V5-02 native Goal adapter: reads the host goal (Claude transcript, Codex app-server, omp unobservable), decides the one
// continuation owner, and builds the compact English goal condition. Fixture shapes copy Claude Code 2.1.332 records
// observed live (docs/release/v5-02-native-goal.md).
import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, mkRoot, setup } from './_wp3-helpers.js';
import {
  readClaudeNativeGoal, readCodexNativeGoal, ompNativeGoal, toNativeSupport, decideContinuationOwner, buildGoalCondition, NATIVE_GOAL_MAX_CONDITION,
} from '../../template_project/.claude/ukit/runtime/mission/native-goal.mjs';
import { putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const COND = 'all acceptance criteria of task T-1 are verified';
const meta = (ts) => ({ timestamp: ts, entrypoint: 'cli', version: '2.1.332', isSidechain: false });
const att = (ts, a) => ({ type: 'attachment', attachment: { type: 'goal_status', condition: COND, ...a }, ...meta(ts) });
const cmd = (ts, args, out) => ({ type: 'system', subtype: 'local_command', content: `<local-command-stdout>${out}</local-command-stdout>`, commandRun: { command: 'goal', args }, ...meta(ts) });
const user = (ts, text) => ({ type: 'user', message: { role: 'user', content: text }, ...meta(ts) });
function transcript(lines) {
  const f = path.join(mkRoot(), 't.jsonl');
  fs.writeFileSync(f, `${lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n')}\n`);
  return f;
}

describe('Claude transcript reader (#082 #102 #282)', () => {
  it('reads a goal set with /goal as active, with host version and entrypoint', () => {
    const f = transcript([user('2026-12-15T00:00:00Z', 'hi'), att('2026-12-15T00:00:01Z', { met: false, sentinel: true }), cmd('2026-12-15T00:00:01Z', COND, `Goal set: ${COND}`)]);
    expect(readClaudeNativeGoal(f)).toMatchObject({ host: 'claude', status: 'active', condition: COND, version: '2.1.332', entrypoint: 'cli', source: 'transcript' });
  });
  it('keeps an evaluator not-met verdict as active and carries its reason', () => {
    const f = transcript([cmd('a', COND, `Goal set: ${COND}`), att('2026-12-15T00:01:00Z', { met: false, reason: 'T-1 not found' })]);
    expect(readClaudeNativeGoal(f)).toMatchObject({ status: 'active', met: false, reason: 'T-1 not found', observedAt: '2026-12-15T00:01:00Z' });
  });
  it('reads an evaluator met verdict as met (the host has cleared it)', () => {
    const f = transcript([cmd('a', COND, `Goal set: ${COND}`), att('b', { met: true })]);
    expect(readClaudeNativeGoal(f)).toMatchObject({ status: 'met', met: true });
  });
  it('reads /goal clear (sentinel record then command output) as cleared', () => {
    const f = transcript([cmd('a', COND, `Goal set: ${COND}`), att('b', { met: true, sentinel: true }), cmd('c', 'clear', `Goal cleared: ${COND}`)]);
    expect(readClaudeNativeGoal(f)).toMatchObject({ status: 'cleared', condition: COND });
  });
  it('a condition that itself mentions "Goal cleared" is still read as a set goal', () => {
    const tricky = 'Goal cleared message must never appear before T-1 is verified';
    const f = transcript([cmd('a', tricky, `Goal set: ${tricky}`)]);
    expect(readClaudeNativeGoal(f)).toMatchObject({ status: 'active', condition: tricky });
  });
  it('ignores sidechain records and goal text inside other records', () => {
    const side = { ...att('x', { met: false }), isSidechain: true };
    const blob = { type: 'api-request-blob', body: JSON.stringify(att('y', { met: false })) };
    const f = transcript([user('a', `please run /goal ${COND}`), side, blob, 'not json goal_status']);
    expect(readClaudeNativeGoal(f).status).toBe('none');
  });
  it('says none only after scanning the whole file, unknown for a partial tail', () => {
    const lines = [att('a', { met: false, sentinel: true }), ...Array.from({ length: 200 }, (_, i) => user(`u${i}`, 'x'.repeat(100)))];
    const f = transcript(lines);
    expect(readClaudeNativeGoal(f, { maxBytes: 4096 })).toMatchObject({ status: 'unknown', reason: 'no-goal-record-in-scanned-tail' });
    expect(readClaudeNativeGoal(f, { maxBytes: 1 << 20, chunkBytes: 4096 }).status).toBe('active');
    expect(readClaudeNativeGoal(transcript(lines.slice(1)), { chunkBytes: 4096 }).status).toBe('none');
  });
  it('reads a record split across chunk boundaries, including multi-byte text', () => {
    const vi = att('a', { met: false, reason: 'chưa tìm thấy tác vụ T-1 '.repeat(400) });
    const f = transcript([vi, ...Array.from({ length: 30 }, (_, i) => user(`u${i}`, 'ă'.repeat(300)))]);
    for (const chunkBytes of [4096, 5000, 7777]) {
      const r = readClaudeNativeGoal(f, { chunkBytes });
      expect(r.status).toBe('active');
      expect(r.reason).toContain('chưa tìm thấy');
    }
  });
  it('reports a missing transcript or path honestly', () => {
    expect(readClaudeNativeGoal(null)).toMatchObject({ status: 'unknown', reason: 'no-transcript-path' });
    expect(readClaudeNativeGoal(path.join(mkRoot(), 'nope.jsonl'))).toMatchObject({ status: 'unknown', reason: 'transcript-missing' });
  });
});

// A fake `codex app-server`: answers initialize and thread/goal/get with the given reply (or never, or fails to start).
function fakeCodex(goalReply, { fail = false, silent = false, epipe = false } = {}) {
  const calls = [];
  const spawnImpl = (bin, args) => {
    calls.push([bin, ...args]);
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.kill = () => {};
    if (fail) { setImmediate(() => child.emit('error', Object.assign(new Error('spawn codex ENOENT'), { code: 'ENOENT' }))); return child; }
    let buf = '';
    child.stdin.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1);
        calls.push(m.method);
        if (silent) continue;
        // Server closes its stdin right after answering initialize: the next client write fails with EPIPE.
        if (epipe && m.method !== 'initialize') continue; // stdin is closed: later requests are never read
        if (epipe && m.method === 'initialize') { child.stdout.write(`${JSON.stringify({ id: m.id, result: { userAgent: 'codex_cli_rs/0.172.0' } })}\n`); setImmediate(() => child.stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }))); continue; }
        if (m.method === 'initialize') child.stdout.write(`${JSON.stringify({ id: m.id, result: { userAgent: 'codex_cli_rs/0.172.0 (Mac OS)' } })}\n`);
        if (m.method === 'thread/goal/get') child.stdout.write(`${JSON.stringify({ id: m.id, ...goalReply })}\n`);
      }
    });
    return child;
  };
  return { spawnImpl, calls };
}

describe('Codex app-server reader (#082 #102 #282)', () => {
  it('reads an active thread goal through read-only thread/goal/get', async () => {
    const f = fakeCodex({ result: { goal: { threadId: 'th1', objective: COND, status: 'active' } } });
    const r = await readCodexNativeGoal({ threadId: 'th1', spawnImpl: f.spawnImpl });
    expect(r).toMatchObject({ host: 'codex', status: 'active', condition: COND, version: '0.172.0', source: 'app-server' });
    expect(f.calls).toEqual([['codex', 'app-server'], 'initialize', 'initialized', 'thread/goal/get']);
  });
  it('maps a missing goal to none and a completed goal to met', async () => {
    expect((await readCodexNativeGoal({ threadId: 't', spawnImpl: fakeCodex({ result: { goal: null } }).spawnImpl })).status).toBe('none');
    expect(await readCodexNativeGoal({ threadId: 't', spawnImpl: fakeCodex({ result: { goal: { objective: COND, status: 'complete' } } }).spawnImpl })).toMatchObject({ status: 'met', met: true });
  });
  it('maps an unknown thread, a missing binary and a silent server to honest statuses', async () => {
    expect(await readCodexNativeGoal({ threadId: 't', spawnImpl: fakeCodex({ error: { code: -32600, message: 'thread not found: t' } }).spawnImpl })).toMatchObject({ status: 'unknown', reason: 'thread-not-found' });
    expect(await readCodexNativeGoal({ threadId: 't', spawnImpl: fakeCodex(null, { fail: true }).spawnImpl })).toMatchObject({ status: 'unavailable', reason: 'codex-not-runnable' });
    expect(await readCodexNativeGoal({ threadId: 't', timeoutMs: 200, spawnImpl: fakeCodex(null, { silent: true }).spawnImpl })).toMatchObject({ status: 'unknown', reason: 'app-server-timeout' });
    expect(await readCodexNativeGoal({})).toMatchObject({ status: 'unknown', reason: 'no-thread-id' });
  });
  it('an EPIPE on the server stdin settles as unknown instead of crashing the CLI', async () => {
    expect(await readCodexNativeGoal({ threadId: 't', timeoutMs: 2000, spawnImpl: fakeCodex(null, { epipe: true }).spawnImpl })).toMatchObject({ status: 'unknown', reason: 'app-server-exited' });
  });
});

describe('support mapping and the one continuation owner (#086 #284 #095)', () => {
  it('omp is recorded as unobservable, never guessed', () => {
    expect(ompNativeGoal()).toMatchObject({ host: 'omp', status: 'unobservable' });
    expect(toNativeSupport(ompNativeGoal())).toMatchObject({ available: false, verified: false });
  });
  it('a read host state is verified; an unread one is not', () => {
    expect(toNativeSupport({ host: 'claude', status: 'active', condition: COND })).toMatchObject({ available: true, verified: true, operation: 'transcript:goal_status', state: { status: 'active' } });
    expect(toNativeSupport({ host: 'codex', status: 'none' })).toMatchObject({ verified: true, operation: 'app-server:thread/goal/get' });
    expect(toNativeSupport({ host: 'claude', status: 'unknown' }).verified).toBe(false);
  });
  it.each([
    [true, 'active', 'ukit-stop-gate'],
    [true, 'none', 'ukit-stop-gate'],
    [false, 'active', 'host-native-goal'],
    [false, 'met', 'none'],
    [false, 'cleared', 'none'],
    [false, 'unknown', 'none'],
  ])('ukit blocks=%s, native=%s -> owner %s', (ukitBlocks, status, owner) => {
    const d = decideContinuationOwner({ ukitBlocks, ukitPolicy: 'mission-gate', native: { status } });
    expect(d.owner).toBe(owner);
    expect(d.inputs).toEqual([ukitBlocks ? 'ukit-stop:block(mission-gate)' : 'ukit-stop:release', `native-goal:${status}`]);
  });
  it('a native met/cleared goal is reported as not UKit closure (#087 #285)', () => {
    expect(decideContinuationOwner({ native: { status: 'met' } }).nativeMetIsNotClosure).toBe(true);
    expect(decideContinuationOwner({ native: { status: 'active' } }).nativeMetIsNotClosure).toBeUndefined();
  });
});

describe('goal condition (#083)', () => {
  it('links an English prompt and the closure predicate, within the host limit, unauthorized until the owner sets it', async () => {
    const c = await setup();
    const { prompt } = await feed(c, 'Add a retry flag to the deploy script and cover it with a test.');
    const r = buildGoalCondition(c);
    expect(r.condition).toContain(`UKit mission ${c.missionId} prompt ${prompt.promptId}: Add a retry flag`);
    expect(r.condition).toContain('`ukit mission close-check` reports closable');
    expect(r.condition).toContain('BLOCKED');
    expect(r).toMatchObject({ summarySource: 'original', authorized: false });
    expect(r.length).toBeLessThanOrEqual(NATIVE_GOAL_MAX_CONDITION);
  });
  it('uses only the stored English normalization for a Vietnamese prompt', async () => {
    const c = await setup();
    const vi = 'Hãy thêm cờ thử lại cho script triển khai và viết test cho nó nhé.';
    const { prompt } = await feed(c, vi);
    expect(buildGoalCondition(c)).toMatchObject({ summarySource: 'missing-normalization' });
    expect(buildGoalCondition(c).condition).not.toContain('Hãy');
    putNormalized({ ...c, sha: prompt.textSha256, english: 'Add a retry flag to the deploy script and test it.', source: vi });
    expect(buildGoalCondition(c)).toMatchObject({ summarySource: 'stored-normalization' });
    expect(buildGoalCondition(c).condition).toContain('Add a retry flag to the deploy script and test it.');
  });
  it('clips a long task summary so the condition stays compact', async () => {
    const c = await setup();
    await feed(c, `Implement the following: ${'refactor the module and keep behaviour. '.repeat(200)}`);
    const r = buildGoalCondition(c);
    expect(r.length).toBeLessThan(900);
  });
});
