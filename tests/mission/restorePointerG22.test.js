import { describe, it, expect, afterEach } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { setPlan } from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';

// G22 (RC5): the restore dedupe pointer ("context unchanged") used to drop the plan's `next` line and a
// standing owner STOP when it landed in a fresh window (same-id resume / compact without checkpoint).
// Category: unit (1 case, temp mission root per case via _wp3-helpers).

afterEach(cleanRoots);
const GIT = { head: 'aaaaaaa1', branch: 'main', dirty: false };

describe('mission restore pointer (G22)', () => {
  it('case 17b: the dedupe pointer still carries the plan next step and a standing owner STOP into a fresh window', async () => {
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
});
