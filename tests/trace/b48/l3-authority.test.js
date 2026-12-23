// "Establish owner, permission, and active controller for writes and external effects." V5-05 covers the writes of the Director and its lanes; V5-06 covers what leaves the project (publish intent, guard, evidence, receipt). Installed project, registered hooks and CLI.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO } from './_l3-drive.js';
import { drive } from './_l3-authority-drive.js';

let X;
beforeAll(() => { X = drive(); }, 600_000);
afterAll(() => X?.I.clean());
const denied = (o, why) => { expect(o.out).toMatch(/"permissionDecision":"deny"/); expect(o.out).toMatch(why); };
const refused = (o, why) => { expect(o.exit).not.toBe(0); expect(o.out).toMatch(why); };
const by = (kind) => X.events[kind].map((e) => e.data.by ?? e.data.producer);

describe('owner, permission and active controller', () => {
  it('V5-05:035 one named session controls the lanes, only it starts workers and writes plan state, and a tier the owner took away starts nothing', () => {
    expect(X.acquire.exit).toBe(0); expect(X.status.out).toMatch(/controller own-a generation 1 active/);
    expect(X.ownerLaunch.out).not.toMatch(/deny/); denied(X.otherLaunch, /Another session holds the controller lease for this mission \(session own-a, generation 1\): only it may dispatch/); refused(X.otherCli, /controller-held/);
    refused(X.otherPlan, /controller-held.*only the controller may write plan state/); expect(X.ownerPlan.exit).toBe(0); refused(X.otherMilestone, /controller-held/);
    expect(X.plan.milestones).toEqual([expect.objectContaining({ id: 'M1', status: 'pending' })]); expect(X.events['plan.set']).toHaveLength(1); expect(by('candidate.set')).toEqual([{ session: 'own-a', generation: 1 }]);
    denied(X.prohibited, /code tier is prohibited/); expect(X.allowed.out).not.toMatch(/deny/);
    // the write record names the owner session and the controller generation that admitted it
    const d = X.events.dispatch.map((e) => [e.data.toolUseId, e.sessionKey, e.data.controllerGeneration]); expect(d).toEqual(expect.arrayContaining([['own-1', 'own-a', 1], ['own-3', 'own-a', 1], ['other-3', 'own-b', 2]]));
    expect(d.filter((x) => x[1] === 'own-b')).toHaveLength(1); expect(d.map((x) => x[0]).filter((id) => /other-[12]/.test(id))).toEqual([]);
    refused(X.lost, /controller-held/);
  });
  it('V5-06:035 a publish needs the controlling session, met gates and no owner STOP, and its intent, evidence and receipt name that session and its controller generation', () => {
    refused(X.otherIntent, /controller-held/); refused(X.guardOpen, /REFUSED - release gate unmet .*missing: test/); expect(X.guardMet.out).toMatch(/allowed \(publish command; no STOP, gates met\)/);
    for (const o of [X.otherReceipt, X.otherEvidence, X.otherVerify]) refused(o, /controller-held/);
    expect([X.gate.exit, X.ownerIntent.exit, X.ownerReceipt.exit]).toEqual([0, 0, 0]);
    expect([by('evidence.add'), by('mutation.intent'), by('mutation.receipt')]).toEqual(Array(3).fill([{ session: 'own-a', generation: 1 }]));
    expect(X.events['mutation.intent'][0].data).toMatchObject({ id: 'pub' });
    denied(X.stopLaunch, /Owner STOP is in effect/); refused(X.stopIntent, /owner STOP is in effect.*no new job or side effect/); refused(X.stopGuard, /REFUSED - owner STOP/); denied(X.stopBash, /Owner STOP is in effect/);
    // the same order in a real release turn: the refusals after the owner's STOP, and one publish in the registry
    const run = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l3-release-live.json'), 'utf8')).runs; const at = (r, l) => run[r].phases.find((p) => p.label === l);
    expect(at('run1', 'stopped: dispatch').exit).toBe(1); expect(at('run1', 'stopped: publish intent').out).toMatch(/owner STOP is in effect/); expect(JSON.parse(at('run1b', 'closed: registry versions').out)).toEqual(['1.0.1']);
  });
});
