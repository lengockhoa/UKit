// b48 lane 5, V5-01: worker context, owner steering, compaction, a new session and the owner's STOP on the installed package.
import { beforeAll, describe, expect, it } from 'vitest';
import { sha } from './l5-admission.js';
import { EXPECTED, PROMPT, STEER, driveSteering } from './l5-admission-drive.js';
import { mkBase, packPrefix } from './l5-installed.js';

let f; const texts = (list) => list.map((r) => r.text); const byText = (list, t) => list.find((r) => r.text === t);
const KEPT = EXPECTED.requirements.filter((t) => t !== EXPECTED.appendix);
beforeAll(() => { const base = mkBase('adm-st'); f = driveSteering(base, packPrefix(base)); }, 600_000);

describe('V5-01 dispatch, steering and recovery on the installed package', () => {
  it('V5-01:141 V5-01:348 V5-01:359 the installed dispatcher gives a worker the goal, its requirement and the way to the full original', () => {
    expect(f.worker.denied).toEqual([]); const [d] = f.workerDispatch.filter((e) => e.kind === 'dispatch'); expect(d.session).toBe('owner-1');
    expect(d.data).toMatchObject({ goalId: expect.stringMatching(/^G-/), toolUseId: 'w1', taskId: expect.stringMatching(/^T-/) }); expect(d.data.packet.anchors[0]).toMatch(/^R-\d+ \(P-1 \d+-\d+\)$/);
    expect(f.role.raw).toBe(sha(PROMPT)); // the worker's session reads the whole original through the installed command
  });

  it('V5-01:361 V5-01:371 V5-01:180 V5-01:370 steering replaces exactly the rule it names, under the same Goal, and no other project', () => {
    expect(f.before.closure.verdict).toBe('closable'); expect(Object.values(f.before.acs).every((a) => a.status === 'verified')).toBe(true);
    expect(texts(f.after.reqs)).toEqual([...KEPT, EXPECTED.restated]); expect(byText(f.after.reqs, EXPECTED.restated).promptId).toBe('P-2');
    const old = byText(f.before.reqs, EXPECTED.appendix).id; const now = byText(f.after.reqs, EXPECTED.restated).id; expect(f.after.closure.superseded).toEqual([{ id: old, by: now }]); expect(f.after.closeText).toContain(`replaced: ${old} by ${now}`);
    for (const [id, ac] of Object.entries(f.before.acs)) if (ac.req !== old) expect(f.after.acs[id]).toEqual(ac); // untouched proof keeps its status and its source
    expect(Object.values(f.after.acs).filter((a) => a.status !== 'verified').map((a) => a.req)).toEqual([now]); expect(f.resumed.restore).toContain(f.workerDispatch[0].data.goalId);
    expect(f.elsewhere).toEqual(EXPECTED.requirements.map(() => 'active'));
  });

  it('V5-01:169 V5-01:222 after steering the closure is refused with the one missing result and names the decision to look at again', () => {
    const now = byText(f.after.reqs, EXPECTED.restated).id; expect(f.after.closure).toMatchObject({ exit: 1, verdict: 'not-closable', unverified: [{ id: now, reason: 'unverified-ac' }] });
    expect(f.after.closure.staleDecisions).toEqual([{ id: 'D-1', valid: false, reasons: ['requirement-not-live'] }]); expect(f.after.closeText).toContain('decision to reassess: D-1'); expect(f.after.closeText).not.toContain('D-2');
    expect([f.after.raw1, f.after.raw2]).toEqual([sha(PROMPT), STEER]);
    expect(f.role.audit.at(-1)).toMatchObject({ id: now, promptId: 'P-2', outcome: 'satisfied' }); // satisfied only once its own proof is there
  });

  it('V5-01:099 V5-01:068 V5-01:160 V5-01:190 V5-01:236 another role adds evidence under its own name and changes neither requirement, plan nor original', () => {
    const own = f.role.evidence.find((e) => e.ref === 'npm test').by; const other = f.role.evidence.find((e) => e.ref.startsWith('worker-note')).by; expect(own).toMatch(/^[0-9a-f]{12}$/); expect(other).toMatch(/^[0-9a-f]{12}$/); expect(other).not.toBe(own);
    const cited = f.role.producers; expect(cited.find((r) => r.ref.startsWith('worker-note')).session).toBe(other); expect(cited.filter((r) => r.ref === 'npm test').map((r) => r.session)).toEqual(expect.arrayContaining([own])); expect(cited.filter((r) => r.ref === 'npm test').every((r) => r.session === own)).toBe(true);
    expect(f.role.reqs).toEqual(f.after.reqs); expect(f.role.acquire).toBe(0); for (const r of [f.role.plan, f.role.verify]) { expect(r.exit).toBe(1); expect(r.out).toContain('controller-held'); } expect(f.role.decisions).toEqual(['D-1', 'D-2']);
  });

  it('V5-01:181 V5-01:375 a new session finds the same mission, the open worker and the unfinished side effect, and does not repeat it', () => {
    expect(f.resumed).toMatchObject({ same: true }); expect(texts(f.resumed.reqs)).toEqual([...KEPT, EXPECTED.restated]); expect(f.resumed.restore).toContain('await its result (do not relaunch)'); expect(f.compact).toContain(EXPECTED.restated);
    expect(f.reconcile.out).toContain('mutation I-1 (git commit -m retry) has an intent but no receipt'); expect(f.twice.exit).toBe(1); expect(f.twice.out).toContain('unreconciled-intent');
    expect(f.stop.closure.items.join('\n')).toContain('open-intent-unreceipted: I-1');
  });

  it('V5-01:451 the owner STOP outlives the session and the compaction; only the next owner order ends it', () => {
    expect(f.stop.guard.exit).toBe(1); expect(f.stop.agent.length).toBeGreaterThan(0); expect(f.stop.closure.items.join('\n')).toContain('standing owner STOP'); expect(f.stop.compact).toBe(true); expect(f.stop.agentAfter).toBeGreaterThan(0);
    expect(f.stop.fenced).toEqual([expect.stringContaining('Another session holds the controller lease')]); expect(f.stop.handover).toBe(0); // the lease of the session before is handed over, not ignored
    expect(f.stop.released).toEqual({ guard: 0, agent: [] }); expect(f.stop.closure.superseded).toHaveLength(1); // the steering survived the STOP
  });
});
