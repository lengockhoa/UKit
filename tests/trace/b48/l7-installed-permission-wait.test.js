// @test-size large
// V5-14 one operation waits for the owner's permission, the other work of the same goal goes on: this tree is packed,
// installed into an isolated prefix/HOME and driven through its `ukit mission` CLI. The baseline is the same drive of the
// published 5.2.83 (scripts/e2e/v5-permission-wait-installed.mjs --spec @ngockhoale/ukit@5.2.83).
// Plan: 6 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { git, installSpec } from '../../../scripts/e2e/v5-guard-installed.mjs';
import { drivePermissionWait, REQUEST } from '../../../scripts/e2e/v5-permission-wait-installed.mjs';

const base = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-permission-wait-baseline-5.2.83.json'), 'utf8'));
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
let work; let inst; let at; let head;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-pw-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  inst = installSpec({ spec: path.join(work, meta.filename), work });
  ({ rows: at, head } = drivePermissionWait(inst));
}, 900_000);
afterAll(async () => { for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 }); });
const next = (r) => r.state.next.milestone ?? r.state.next.kind;
const owner = (r) => /controller (\w+) generation (\d+)/.exec(r.controller)?.slice(1).join('#') ?? 'none';

describe('installed permission wait and independent progress', () => {
  it('V5-14:371 the installed package, not this checkout, holds only the publish while the other work continues under the same goal', () => {
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    expect(inst.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version);
    const rel = 'template_project/.claude/ukit/runtime/mission/plan.mjs';
    expect(sha(path.join(inst.root, rel))).toBe(sha(path.join(PACKAGE_ROOT, rel)));
    // the publish is held; the next work is the first milestone that does not need the grant, then the one after it
    expect(at.waiting.state.blockers).toEqual([{ id: 'B1', milestone: 'M1' }]);
    expect(at['waiting-publish']).toMatchObject({ exit: 1, out: expect.stringContaining('missing: release-grant') });
    expect([next(at.waiting), next(at['independent-1'])]).toEqual(['M2', 'M3']);
    expect([at['independent-edit'].status, at['dependent-edit'].status]).toEqual(['patched', 'patched']);
    expect(at['independent-2'].state).toMatchObject({ next: { kind: 'blocked' }, milestones: { M1: 'pending', M2: 'done', M3: 'done', M4: 'pending' } });
    const same = ['waiting', 'independent-1', 'independent-2', 'released', 'dependent-ready', 'takeover', 'goal-finished'].map((id) => at[id]);
    expect(new Set(same.map((r) => r.mission)).size).toBe(1);
    expect(new Set(same.map((r) => r.state.objective))).toEqual(new Set([REQUEST]));
    expect(next(at['goal-finished'])).toBe('complete');
  });

  it('V5-14:370 the wait respects project, owner and operation limits: controller, exact grant, dependency order', () => {
    expect(at['waiting-other-command'].exit).toBe(0);
    expect(at['other-session-reads'].exit).toBe(0);
    for (const id of ['other-session-effect', 'other-session-clears', 'other-session-grants']) {
      expect(at[id], id).toMatchObject({ exit: 1, out: expect.stringContaining('controller-held') });
      expect(at[id].state, id).toEqual(at['independent-2'].state);
    }
    // a grant for another version opens nothing; the exact one does; what depends on the publish waits for its receipt
    expect([at['wrong-version-grant'].exit, at['wrong-version-publish'].exit]).toEqual([0, 1]);
    expect(next(at.granted)).toBe('blocked');
    expect([next(at.released), at['released-publish'].exit]).toEqual(['M1', 0]);
    expect(next(at.published)).toBe('reconcile-mutation');
    expect(next(at['dependent-ready'])).toBe('M4');
  });

  it('V5-14:035 owner, permission and active controller are established before a write or an external effect', () => {
    // controller: the lease holder writes, the other session is refused, and after a hand-over the roles swap
    expect(owner(at.waiting)).toBe('a#1'); expect(owner(at.takeover)).toBe('b#2');
    expect(at['late-first-session']).toMatchObject({ exit: 1, out: expect.stringContaining('controller-held') });
    // permission: an effect the plan excludes never gets an intent, and no intent is left behind by any refusal
    expect(at['excluded-effect']).toMatchObject({ exit: 1, out: expect.stringContaining('refused (excluded)') });
    for (const id of ['excluded-effect', 'other-session-effect', 'na-owner-stop']) expect(at[id].state.mutations, id).toEqual([]);
    // owner: STOP outranks everything that was granted
    expect(at['na-owner-stop']).toMatchObject({ exit: 1, out: expect.stringContaining('owner STOP') });
    expect(at.published.state.mutations).toEqual([{ id: 'publish', status: 'unknown' }]);
  });

  it('V5-14:325 an approving review alone never supplies the missing authority', () => {
    // release-verify and an APPROVED review are recorded before this guard call; only the grant is missing
    expect(at['waiting-publish']).toMatchObject({ exit: 1, out: expect.stringMatching(/missing: release-grant\)/) });
    expect(at['waiting-publish'].out).not.toMatch(/missing:[^)]*(review|release-verify)/);
    // where the owner gave standing authority for publishing, the review is one of the two gates and not a grant:
    expect(at['na-standing-authority'].exit).toBe(0);
    // and it still opens nothing the plan excludes or STOP forbids
    expect([at['excluded-effect'].exit, at['na-owner-stop'].exit]).toEqual([1, 1]);
  });

  it('V5-14:374 the cases where independent progress does not apply are recorded with the condition that excludes them', () => {
    const cond = {
      'na-global-blocker': (r) => r.state.blockers.every((b) => b.milestone === null), // the blocker names no milestone
      'na-no-independent-work': (r) => Object.keys(r.state.milestones).join() === 'M1,M4', // the rest depends on the waiting one
      'na-owner-stop': (r) => r.state.next.reason.startsWith('owner STOP'),
    };
    for (const [id, holds] of Object.entries(cond)) { expect(holds(at[id]), id).toBe(true); expect(['blocked', 'stopped'], id).toContain(at[id].state.next.kind); }
    // no permission wait exists when the plan needs no grant: nothing is parked and the publish is open
    expect(at['na-standing-authority'].state.blockers).toEqual([]);
    // the same blocker with a milestone does let the other work go on, so the condition is what decides
    expect(next(at.waiting)).toBe('M2');
    expect(next(at['excluded-other-work'])).toBe('M2');
  });

  it('V5-14:379 task state, queue and continuation owner equal the 5.2.83 baseline except the exclusion it did not enforce', () => {
    expect(base.version).toBe('5.2.83');
    const view = (r) => (r.state ? { exit: r.exit, milestones: r.state.milestones, next: next(r), owner: owner(r), mutations: r.state.mutations } : { status: r.status, sha: r.sha });
    const ids = Object.keys(base.rows); expect(Object.keys(at)).toEqual(ids);
    expect(ids.filter((id) => JSON.stringify(view(at[id])) !== JSON.stringify(view(base.rows[id])))).toEqual(['excluded-effect', 'excluded-other-work']);
    expect(base.rows['excluded-effect'].exit).toBe(0); // the baseline recorded an intent for an excluded publish
    expect(git(inst, 'rev-parse', 'HEAD').stdout.trim()).toBe(head);
  });
});
