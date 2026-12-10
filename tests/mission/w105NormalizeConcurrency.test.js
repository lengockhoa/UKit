// @test-size small
// V5-20 wave 10: concurrent requesters of the same normalization share one producer (at most one call), ownership of a
// reservation is respected on release, and mission isolation holds. Short real waits only (poll 5 ms). Temp dirs only.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { getNormalized, releaseNormalizedIntent, requestNormalized, reserveNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';

afterEach(cleanRoots);
const VI = ['001. Không được đổi tên `src/a.js`.', '002. Phải thêm nút xuất CSV.'].join('\n');
const EN = ['001. Must not rename `src/a.js`.', '002. Must add a CSV export button.'].join('\n');
const mk = async () => { const c = await setup(); const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: VI }); return { ...c, sha: r.prompt.textSha256 }; };

describe('V5-20 at most one normalization under concurrency', () => {
  // V5-20 #276 #428 #75
  it('four concurrent requesters for the same digest cause exactly one produce call and all get the same record', async () => {
    const c = await mk();
    let calls = 0;
    const produce = async () => { calls += 1; await new Promise((r) => setTimeout(r, 20)); return EN; };
    const res = await Promise.all(['a', 'b', 'c', 'd'].map((o) => requestNormalized({ ...c, source: VI, produce, owner: o, waitMs: 2000, pollMs: 5 })));
    expect(calls).toBe(1);
    expect(res.every((r) => r.status === 'accepted' && r.record.english === EN)).toBe(true);
    expect(res.filter((r) => r.produced).length).toBe(1);
    expect(getNormalized(c.projectRoot, c.missionId, c.sha).calls).toBe(1);
  });

  // V5-20 #428
  it('a requester that does not wait gets pending with the live owner instead of a second call', async () => {
    const c = await mk();
    expect(reserveNormalized({ ...c, owner: 'w-live' })).toEqual({ status: 'reserved' });
    let calls = 0;
    const r = await requestNormalized({ ...c, source: VI, produce: async () => { calls += 1; return EN; }, owner: 'w2', waitMs: 0 });
    expect(r).toMatchObject({ status: 'pending', owner: 'w-live' });
    expect(calls).toBe(0);
  });

  // V5-20 #428
  it('a worker cannot release another workers reservation but can release its own', async () => {
    const c = await mk();
    reserveNormalized({ ...c, owner: 'worker-1' });
    expect(releaseNormalizedIntent({ ...c, ownerPrefix: 'worker-2' })).toEqual({ released: false, owner: 'worker-1' });
    expect(reserveNormalized({ ...c, owner: 'x' }).status).toBe('pending');
    expect(releaseNormalizedIntent({ ...c, ownerPrefix: 'worker-1' })).toEqual({ released: true, owner: 'worker-1' });
    expect(reserveNormalized({ ...c, owner: 'x' }).status).toBe('reserved');
  });

  // V5-20 #436 #428
  it('an English prompt needs no normalization so zero calls is the default and a stored result is reused with no second call', async () => {
    const c = await mk();
    await requestNormalized({ ...c, source: VI, produce: async () => EN });
    let again = 0;
    const r = await requestNormalized({ ...c, source: VI, produce: async () => { again += 1; return EN; } });
    expect(r).toMatchObject({ status: 'accepted', reused: true });
    expect(again).toBe(0);
  });

  // V5-20 #436
  it('a record stored in one mission is not served to another mission for the same digest', async () => {
    const a = await mk(); const b = await setup('other');
    await requestNormalized({ ...a, source: VI, produce: async () => EN });
    expect(getNormalized(b.projectRoot, b.missionId, a.sha)).toBeNull();
    expect(getNormalized(a.projectRoot, a.missionId, a.sha)).not.toBeNull();
  });
});
