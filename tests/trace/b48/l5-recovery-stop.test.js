// b48 lane 5, V5-08: an owner STOP seen from other sessions of the same task, and results that come from another mission, job, checkout or an
// older state of the source. Packed package, real detached job, real pushes logged by the remote.
import { beforeAll, describe, expect, it } from 'vitest';
import { driveForeign, driveStop } from './l5-recovery-drive.js';
import { mkBase, packPrefix } from './l5-installed.js';

let s; let f;
beforeAll(async () => { const base = mkBase('recst'); const prefix = packPrefix(base); f = driveForeign(base, prefix); s = await driveStop(base, prefix); }, 600_000);
const refused = (t) => { expect(t.dispatch.at(-1)).toContain('Owner STOP is in effect'); for (const r of [t.intent, t.guard]) expect(r).toMatchObject({ exit: 1, out: expect.stringMatching(/owner STOP is in effect/) }); expect(t.start.out).toContain('not attached'); };
const allowed = (t) => { expect(t.dispatch).toEqual([]); expect([t.intent.exit, t.guard.exit]).toEqual([0, 0]); expect(t.start.out).toContain('started on goal'); };

describe('V5-08 STOP across sessions on the installed package', () => {
  it('V5-08:161 V5-08:170 a STOP given in one session holds in the next one until the owner writes to go on', () => {
    refused(s.sameSession); refused(s.bBefore); expect(s.bRestore).toContain('OWNER STOP / BLOCKERS'); expect(s.bRestore).toContain('next (stopped): owner STOP in P-2'); expect(s.bClosure).toMatchObject({ verdict: 'not-closable', status: 'stopped', ownerStop: { promptId: 'P-2' } });
    expect(s.bMissionAfter).toBe(s.mission); expect(s.closure.ownerStop).toBe(null); allowed(s.cBefore);
  });

  it('V5-08:372 V5-08:169 the reconnected session gets the stopped task back, starts nothing and is told what still runs', () => {
    expect(s.bRestore).toContain(`mission ${s.mission}`); expect(s.bRestore).toContain('R-2 (P-1) [active] Add sum(a, b)'); expect(s.bClosure.openJobs).toEqual([]); expect(s.bClosure.audit.find((r) => r.id === 'R-2')).toMatchObject({ outcome: 'satisfied', promptId: 'P-1' });
    expect(s.jobsBefore.out).toBe(`[UKit] mission: job soak (started by session session-a) running pid=${s.pid} liveness=alive STILL ALIVE after owner STOP - kill it, then \`job end <id> killed\``); expect(s.bClosure.unverified.map((r) => r.id)).toEqual(['R-1', 'R-3', 'R-4']); expect(s.pushes).toEqual([]);
  });

  it('V5-08:172 a second STOP between permission and action stops what was allowed a moment ago, and names jobs of every session', () => {
    allowed(s.cBefore); refused(s.cAfterStop); expect(s.cStop).toContain(`job soak pid ${s.pid}`); expect(s.cStop).toContain('job again-3'); expect(s.stop).toContain(`job soak pid ${s.pid}`); allowed(s.resumed);
  });

  it('V5-08:375 the task record keeps STOP, resume and what was recorded in between with command, session and result', () => {
    expect(s.prompts.filter((e) => e.kind !== 'prompt').map((e) => [e.kind, e.session])).toEqual([['goal.stop', 'session-a'], ['goal.stop', 'session-c'], ['goal.resume', 'session-c']]);
    const [first, during] = s.bProof[1]; expect(first).toEqual({ ref: 'npm run test:sum', stop: null, by: expect.stringMatching(/^[0-9a-f]{12}$/), status: 'passed' }); expect(during).toMatchObject({ ref: 'read again during the stop', stop: 'P-2' }); expect(during.by).not.toBe(first.by); expect(s.cProof[1].at(-1)).toMatchObject({ ref: 'npm run test:sum', stop: 'P-4' });
  });

  it('V5-08:370 the STOP covers its own project only', () => allowed(s.neighbour));
});

describe('V5-08 foreign and stale results on the installed package', () => {
  it('V5-08:101 V5-08:109 a run of another project, an unknown job and a foreign checkout prove nothing here', () => {
    expect(f.missions[0]).not.toBe(f.missions[1]); expect(f.sender.exit).toBe(0); expect(f.claimed).toMatchObject({ exit: 1, out: expect.stringContaining('no passing run of `npm run test:sum` is recorded for this project') });
    expect(f.ghostJob.out).toContain('names no dispatch or job this mission recorded'); expect(f.ghostTree.out).toContain('is not a worktree this mission claimed or dispatched in'); for (const r of [f.afterGhost, f.afterTree]) expect(r.row).toEqual({ id: 'R-2', promptId: 'P-1', outcome: 'unverified', results: [] });
  });

  it('V5-08:108 V5-08:316 the next caller gets either the accepted result or the exact thing that is missing', () => {
    expect(f.afterGhost.items).toContain('R-2: receipt evidence carries no run provenance (bind it: --files, --job on a recorded job, a recorded run ref or a verify-result sha) and verify again');
    expect(f.unknown).toMatchObject({ exit: 1, out: expect.stringContaining('unavailable-evidence') }); expect(f.accepted.row).toEqual({ id: 'R-2', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-2', kind: 'test', ref: 'npm run test:sum', taskRevision: 1 }] });
    expect(f.changed.items).toContain('R-2: stale evidence (candidate-changed, src/sum.js)');
  });

  it('V5-08:111 V5-08:318 after the source changed neither the old result nor a claim repeated in words renews the proof', () => {
    expect(f.changed.row.outcome).toBe('stale'); expect(f.replay.out).toContain('it will not satisfy the closure audit until it is bound'); expect(f.replayTest.exit).toBe(1); expect(f.stillOpen.row).toEqual({ id: 'R-2', promptId: 'P-1', outcome: 'stale', results: [] }); expect([f.again.exit, f.renewed.row.outcome]).toEqual([0, 'satisfied']);
  });

  it('V5-08:317 V5-08:490 an accepted result says where it comes from and what it is valid for', () => {
    expect(f.binding).toMatchObject({ kind: 'test', command: 'npm run test:sum', status: 'passed', missionId: f.missions[0], reqId: 'R-2', taskRevision: 1, runBound: { exitCode: 0, via: 'run' }, files: ['src/sum.js'], candidate: { head: expect.stringMatching(/^[0-9a-f]{40}$/) }, env: { platform: process.platform, arch: process.arch } }); expect(f.binding.hashes['src/sum.js']).toMatch(/^[0-9a-f]{40}$/);
  });
});
