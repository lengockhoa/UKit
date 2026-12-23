// Measuring one request in two installed projects: who owns the numbers, when two of them may be compared, and what ends an earlier result.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measureDrive } from './l4-speed-measure-drive.mjs';

let o; beforeAll(() => { o = measureDrive(); }, 600_000); afterAll(() => o?.close());

describe('measured work in an installed project', () => {
  it('V5-12:188 an unchanged measurement is reused: the saved baseline answers again and is not written by the comparison', () => {
    expect(o.again).toEqual(o.same); expect(o.same).toMatchObject({ comparable: true, caveats: [] }); expect(o.keptBaseline).toBe(true); expect(o.twice[0]).toEqual(o.twice[1]); expect(o.same.baseline.missionId).toBe(o.a.missionId);
    for (const [r, why] of [[o.host, 'host-differs'], [o.workload, 'workload-differs'], [o.mixed, 'observation-differs']]) { expect(r.comparable, why).toBe(false); expect(r.caveats).toEqual([why]); }
  });
  it('V5-12:324 the same check run again on unchanged code is counted as a repeat and adds no proof', () => {
    expect(o.firstRun).toMatchObject({ verifications: 0 }); expect(o.sameRunAgain).toMatchObject({ verifications: 1, items: [{ type: 'verification', key: 'AC-1|test@T-1r1' }] }); expect(o.rerunEvidence).toBe(1);
  });
  it('V5-12:190 the journal owns the numbers: a reader derives them, changes no byte of it, and another session reads the same', () => {
    expect(o.readOnly).toBe(true); expect(o.otherSession).toEqual([o.b]); expect(o.b.duplicates).toEqual({ dispatches: 0, verifications: 0, items: [] }); expect(o.a.duplicates).toMatchObject({ verifications: 1, items: [{ type: 'verification', key: 'AC-1|test@T-1r1' }] });
  });
  it('V5-12:196 what callers of the numbers relied on is still there: the text form, a comparison by id and a file saved by an older version', () => {
    expect(o.text).toMatch(/duplicate verifications -1/); expect(o.byId.delta).toMatchObject({ duplicateVerifications: 1 }); expect(o.noHost.delta).toEqual(o.same.delta); expect(o.noHost.candidate.completion).toEqual(o.same.candidate.completion); expect(o.b).toMatchObject({ missionId: expect.any(String), completion: expect.any(Object), duplicates: expect.any(Object) });
  });
  it('V5-12:195 each count points at the journal entry that made it, and the proof names who produced it', () => {
    expect(o.a.duplicates.items[0].seq).toBeGreaterThan(0); const [e] = o.evidence; expect(o.evidence).toHaveLength(1); expect(e.missionId).toBe(o.b.missionId); expect(e.producer.session).toMatch(/^[0-9a-f]{12}$/); expect(e.evidenceOwner).toBe(e.producer.session); expect(e.runBound).toMatchObject({ exitCode: 0, via: 'run' });
  });
  it('V5-12:198 another workload, host, kind of observation or end state each ends the comparison and is named', () => {
    expect([o.workload, o.host, o.mixed, o.open].map((r) => [r.comparable, r.caveats])).toEqual([[false, ['workload-differs']], [false, ['host-differs']], [false, ['observation-differs']], [false, ['acceptance-differs']]]); expect(o.partText).toMatch(/NOT a like-for-like comparison \(workload-differs\); deltas are not an efficiency effect/);
  });
  it('V5-12:200 the next reader gets the compared result, or the exact thing that is missing', () => {
    expect(o.text).toMatch(/duplicate verifications -1/); expect(o.text).toMatch(/equivalent workload and acceptance: yes/); expect(o.text).toContain(`${o.a.missionId} -> ${o.b.missionId}`); expect(o.unreadable).toMatchObject({ exit: 1 }); expect(o.unreadable.out).toMatch(/cannot read both runs/); expect(o.one.exit).toBe(1); expect(o.one.out).toMatch(/--compare <baseline> <candidate>/); expect(o.noHost.caveats).toEqual(['host-unrecorded']);
  });
  it('V5-12:388 a repeated script is labelled a replay and is never compared with live work as equal', () => {
    expect(o.replay.observation).toBe('replay'); expect(o.b.observation).toBe('live'); expect({ ...o.replay, observation: 'live' }).toEqual(o.b); expect(o.mixed).toMatchObject({ comparable: false, caveats: ['observation-differs'], baseline: { observation: 'live' }, candidate: { observation: 'replay' } });
  });
  it('V5-12:393 a measurement stays inside its project: the goal of another project has no numbers here', () => {
    expect(o.foreign.candidate).toMatchObject({ missionId: o.a.missionId, workload: null }); expect(o.foreign.comparable).toBe(false); expect(o.foreign.caveats).toContain('workload-unrecorded'); expect(o.otherSession.map((r) => r.missionId)).toEqual([o.b.missionId]);
  });
  it('V5-12:396 the host is read at the measurement, and two CPUs instead of the recorded number end the comparison', () => {
    expect(o.b.host).toEqual({ os: `${process.platform}-${process.arch}`, cpus: expect.any(Number), memMb: expect.any(Number), node: process.version }); expect(o.b.host.cpus).toBeGreaterThan(0); expect(o.host.candidate.host.cpus).toBe(2); expect(o.host.baseline.host).toEqual(o.a.host); expect(o.host.caveats).toEqual(['host-differs']); expect(o.host.delta).toEqual(o.same.delta);
  });
  it('V5-12:398 the goal keeps the command, the owner of the proof and the status it ended with', () => {
    expect(o.evidence[0]).toMatchObject({ kind: 'test', ref: 'node ok.js', command: 'node ok.js', status: 'passed', files: ['a.js'], reqId: 'R-1', taskId: 'T-1' }); expect(o.evidence[0].evidenceOwner).toBeTruthy(); expect(o.closed.audit).toEqual([{ id: 'R-1', promptId: 'P-1', outcome: 'satisfied', results: [{ acId: 'AC-1', kind: 'test', ref: 'node ok.js', taskRevision: 1 }] }]);
  });
  it('V5-12:228 a changed candidate, requirement or environment takes the earlier faster-or-equal answer away', () => {
    expect(o.same.comparable).toBe(true); for (const r of [o.workload, o.host, o.open]) expect(r.comparable).toBe(false); expect(o.workload.candidate.workload.hash).not.toBe(o.same.candidate.workload.hash); expect(o.byId.delta.duplicateVerifications).toBe(1);
  });
  it('V5-12:434 the saved comparison says of each side whether it was live or a replay', () => {
    expect([o.same.baseline.observation, o.same.candidate.observation]).toEqual(['live', 'live']); expect([o.mixed.baseline.observation, o.mixed.candidate.observation]).toEqual(['live', 'replay']); expect(o.mixed.caveats).toEqual(['observation-differs']);
  });
  it('V5-12:225 a number that was not recorded stays open: no delta is made up for it', () => {
    expect(o.incomplete.delta).toMatchObject({ duplicateVerifications: null, duplicateDispatches: null, medianLatencyMs: null, turns: 0 }); expect(o.same.delta.medianLatencyMs).toBeNull(); expect(o.text).toMatch(/median latency n\/a ms/); expect(o.noHost).toMatchObject({ comparable: false, caveats: ['host-unrecorded'] });
  });
  it('V5-12:238 the comparison is ready only when both runs are there with the same work, host and end state', () => {
    expect(o.same.comparable).toBe(true); expect([o.unreadable.exit, o.one.exit]).toEqual([1, 1]); expect([o.noHost, o.host, o.workload, o.open, o.foreign].map((r) => r.comparable)).toEqual([false, false, false, false, false]); expect(o.refused.exit).toBe(1); expect(JSON.parse(o.refused.stdout)).toMatchObject({ verdict: 'not-closable', goalClosed: false });
  });
});
