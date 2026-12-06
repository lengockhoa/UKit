// Bounded keyed journal lookup: the notification / PostToolUse path must not parse the whole (possibly multi-GB)
// mission journal to end one dispatch. Observed: a 2.4 GB journal OOMed dispatchEnd, dispatch.end was never written and
// eight finished subagents kept their slots, so every new subagent was denied "8 already running".
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { appendEvent, missionDir, readEvents, readKeyedEvents } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { dispatchStart, dispatchEnd, goalStatus } from '../../template_project/.claude/ukit/runtime/mission/goal.mjs';

afterEach(cleanRoots);
const ev = (c, kind, data) => appendEvent(c.projectRoot, c.missionId, { kind, sessionKey: c.sessionKey, data });
// Move the live segment aside as a rotated one so later events land in a new segment.
const rotate = (c, n) => {
  const dir = missionDir(c.projectRoot, c.missionId);
  fs.renameSync(path.join(dir, 'events.jsonl'), path.join(dir, `events.${String(n).padStart(4, '0')}.jsonl`));
};

describe('readKeyedEvents', () => {
  it('returns exactly the events readEvents+filter returns, across rotated segments', async () => {
    const c = await setup();
    await ev(c, 'dispatch', { toolUseId: 'a1', description: 'x' });
    await ev(c, 'dispatch', { toolUseId: 'a10', description: 'similar id, must not match' });
    rotate(c, 1);
    await ev(c, 'note', { text: 'mentions "a1" in text only' });
    await ev(c, 'dispatch.end', { toolUseId: 'a1', status: 'completed' });
    const want = readEvents(c.projectRoot, c.missionId).filter((e) => e.data?.toolUseId === 'a1').map((e) => e.id);
    expect(readKeyedEvents(c.projectRoot, c.missionId, 'a1', { open: 'dispatch' }).map((e) => e.id)).toEqual(want);
    expect(want).toHaveLength(2);
  });
  it('stops at the segment holding the opening event (older segments are not read)', async () => {
    const c = await setup();
    await ev(c, 'dispatch', { toolUseId: 'old', description: 'earlier run' });
    rotate(c, 1);
    // Poison the older segment: if the scan reached it, the corrupt-but-matching line would be harmless, but an
    // unreadable file proves it is never opened.
    const older = path.join(missionDir(c.projectRoot, c.missionId), 'events.0001.jsonl');
    await ev(c, 'dispatch', { toolUseId: 'new', description: 'now' });
    fs.chmodSync(older, 0o000);
    try {
      expect(readKeyedEvents(c.projectRoot, c.missionId, 'new', { open: 'dispatch' }).map((e) => e.kind)).toEqual(['dispatch']);
    } finally { fs.chmodSync(older, 0o644); }
  });
  it('prefix mode finds omp batch ids (toolUseId:index) only', async () => {
    const c = await setup();
    await ev(c, 'dispatch', { toolUseId: 'b1:0' });
    await ev(c, 'dispatch', { toolUseId: 'b1:1' });
    await ev(c, 'dispatch', { toolUseId: 'b10:0' });
    const ids = readKeyedEvents(c.projectRoot, c.missionId, 'b1:', { prefix: true, kinds: /^dispatch$/ }).map((e) => e.data.toolUseId);
    expect(ids).toEqual(['b1:0', 'b1:1']);
  });
  it('fails safe on an empty key or a missing mission', () => {
    expect(readKeyedEvents('/nonexistent', 'M-x', 'a')).toEqual([]);
    expect(readKeyedEvents('/nonexistent', 'M-x', '')).toEqual([]);
  });
});

describe('dispatchEnd uses the bounded lookup', () => {
  it('ends a background dispatch whose start sits in an older segment and frees its slot', async () => {
    const c = await setup();
    const base = { projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, cap: 1 };
    await dispatchStart({ ...base, toolUseId: 'bg', background: true });
    rotate(c, 1);
    expect((await dispatchStart({ ...base, toolUseId: 'blocked' })).overCap).toBe(true);
    expect(await dispatchEnd({ projectRoot: c.projectRoot, missionId: c.missionId, toolUseId: 'bg', status: 'completed', force: true })).toMatchObject({ ok: true });
    expect(goalStatus(c.projectRoot, c.missionId, c.sessionKey).openJobs).toHaveLength(0);
    expect((await dispatchStart({ ...base, toolUseId: 'next' })).overCap).toBeUndefined();
  });
});
