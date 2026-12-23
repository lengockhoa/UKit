// b48 lane 5, V5-01: owner, permission and controller of writes and effects; the English working view and its one producer; an
// unreadable task graph. All on the packed package in an isolated prefix and HOME; the test itself does the damage in its own project.
import { beforeAll, describe, expect, it } from 'vitest';
import { sha } from './l5-admission.js';
import { EN, VI, driveAuthority } from './l5-admission-authority-drive.js';
import { mkBase, packPrefix } from './l5-installed.js';

let f; let v;
beforeAll(() => { const base = mkBase('adm-au'); f = driveAuthority(base, packPrefix(base)); v = f.vi; }, 600_000);
const missing = (r) => r.out.match(/missing: ([^)]*)\)/)?.[1];

describe('V5-01 authority, one producer and recovery on the installed package', () => {
  it('V5-01:035 writes and external effects have a named owner, a recorded permission and one active controller', () => {
    expect(f.unowned).toContain('no controller lease'); expect(f.controller).toContain('owner-1'); // the controller is a named session
    for (const r of f.foreign) { expect(r.exit).toBe(1); expect(r.out).toContain('controller-held'); } // another session gets neither a grant nor an effect
    expect(f.scope).toContain('authorized effects commit, publish'); expect(f.effect).toMatchObject({ exit: 1, out: expect.stringContaining('effect-not-authorized') }); expect(f.tag).toMatchObject({ exit: 1, out: expect.stringContaining('effect-not-authorized: "push"') });
    expect(f.reuse.out).toContain('granted by owner'); // who allowed the publish is on record
  });

  it('V5-01:470 a worker, the real check and the plan finish while the approval is missing; only the publish waits', () => {
    expect(missing(f.pending[0])).toBe('release-verify, review, release-grant'); expect(f.worker).toEqual([]); expect(f.ran).toEqual({ exit: 0, proof: 'closable' }); expect(f.job).toEqual([0, 0]); expect(f.milestones).toEqual(['done', 'done']);
    expect(f.pending[1].exit).toBe(1); expect(missing(f.pending[1])).toBe('release-grant'); expect(f.open.exit).toBe(0);
  });

  it('V5-01:469 the grant is reused for the same action, version, candidate and channel, and for nothing else', () => {
    expect(f.reuse).toEqual({ exit: 0, out: '[UKit] mission plan authority: REUSE publish@1.0.0 channel latest candidate cand-a; granted by owner (do not ask again).' }); expect(f.again.out).toContain('already stands; reused'); expect(f.grants).toBe(1);
    for (const [field, r] of Object.entries(f.differs)) { expect(r.exit, field).toBe(1); expect(r.out, field).toMatch(new RegExp(`NOT COVERED .*differs in ${field}\\.$`)); }
    expect(missing(f.next)).toBe('release-grant');
  });

  it('V5-01:471 a source, version or channel change asks for the proof and the grant again', () => {
    expect(f.source.proof).toBe('not-closable'); expect(f.source.rerun).toBe(1); expect(f.source.fixed).toEqual(['not-closable', 0, 'closable']); // the check really runs again and can fail
    expect(missing(f.source.publish)).toBe('release-verify, review, release-grant'); expect(f.source.authority.out).toContain('differs in candidate'); expect(f.source.renewed.exit).toBe(0);
    expect(f.version.proof).toEqual(['not-closable', 0, 'closable']); expect(missing(f.version.publish)).toBe('release-verify, review, release-grant'); expect(f.version.authority.out).toContain('differs in version, candidate'); expect(f.differs.channel.exit).toBe(1);
  });

  it('V5-01:295 a task graph damaged inside the fixture is reported with its condition and rebuilt without losing a requirement', () => {
    for (const t of [f.torn.restore, f.torn.dispatch]) expect(t).toContain('RECOVERY graph-snapshot-unreadable: graph.json unreadable');
    expect(f.torn.same).toBe(true); expect(f.torn.after).toEqual(f.torn.before); expect(f.torn.after).toHaveLength(7);
  });

  it('V5-01:129 the session that reserved the English view is its only producer; another session is refused and changes nothing', () => {
    expect(v.reserve.out).toContain('reserved normalization of P-1'); const [again, release, store] = v.other;
    expect(again.out).toContain('being produced by another worker'); expect(release).toMatchObject({ exit: 1, out: expect.stringContaining('release refused') }); expect(store).toMatchObject({ exit: 1, out: expect.stringMatching(/refused: P-1 is reserved by owner-1-\d+/) });
    expect(v.intentAfter).toEqual(v.intent); expect(v.view).toHaveLength(1); expect(v.view[0].english).toBe(EN); expect(v.reqsAfter).toEqual(v.reqs); expect(v.raw).toBe(sha(VI)); // the original stays the canonical text
  });

  it('V5-01:124 the stored view names its original, prompt, mission and owner session, and the next dispatch is pointed at it', () => {
    expect(v.view[0]).toMatchObject({ sourceSha256: sha(VI), promptId: 'P-1', missionId: v.mission, ownerSession: 'owner-1', calls: 1 }); expect(v.second).toMatchObject({ exit: 1, out: expect.stringContaining('already stored') }); expect(JSON.parse(v.read).english).toBe(EN);
    expect(v.late).toContain('Use the cached English representation of P-1'); expect(v.late).toContain(sha(VI)); expect(v.early).not.toContain('cached English');
  });

  it('V5-01:060 work in flight keeps the session and controller generation it was started under after another session takes over', () => {
    expect(v.next.mission).toBe(v.mission); expect(v.next.intent).toEqual(v.intent); expect(v.intent.binding).toEqual({ promptId: 'P-1', sessionKey: 'owner-1', controllerGeneration: 1 }); expect(v.next.reserve.out).toContain('controller generation 1');
    expect(v.stored.exit).toBe(0); expect(v.view[0]).toMatchObject({ producer: expect.stringMatching(/^owner-1-/), controllerGeneration: 1 }); expect(v.dispatches).toEqual([{ session: 'owner-1', tool: 'e1' }, { session: 'owner-2', tool: 'w1' }]);
  });

  it('V5-01:046 the installed diagnostic says what UKit received and that earlier host changes cannot be observed', () => {
    expect(v.detail.observed).toEqual({ boundary: 'mission-capture', engine: 'claude', receivedSha256: sha(VI), redactions: 0, hostTransformations: 'not-observable' });
  });
});
