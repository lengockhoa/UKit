// b48 lane 5, V5-01: state that a published older package left behind is continued by the packed current one, and the same
// drive on that older package is compared with the one on this tree. Both records come from scripts/e2e/v5-admission-baseline.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { MASTER, sha } from './l5-admission.js';
import { EXPECTED, PROMPT, STEER, digest, driveIntake, driveReview, driveState, driveSteering } from './l5-admission-drive.js';
import { REPO, mkBase, packPrefix, readJson } from './l5-installed.js';

const EV = path.join(REPO, 'docs/release/evidence'); const base83 = readJson(path.join(EV, 'v5-b48-l5-admission-baseline-5.2.83.json')); const state83 = readJson(path.join(EV, 'v5-b48-l5-admission-state-5.2.83.json'));
let now; let c; let version;
beforeAll(() => { const base = mkBase('adm-pr'); const prefix = packPrefix(base); version = prefix.version; c = driveState(base, prefix, state83); now = digest({ intake: driveIntake(base, prefix), steering: driveSteering(base, prefix), review: driveReview(base, prefix, null) }); }, 900_000);

describe('V5-01 state and behaviour of the published 5.2.83 against this package', () => {
  it('V5-01:117 V5-01:178 V5-01:310 V5-01:457 the older version\'s mission continues: same identity, requirements, proof and original', () => {
    for (const r of [base83, state83]) { expect(r.package).toBe('@ngockhoale/ukit@5.2.83'); expect(r.masterSha256).toBe(sha(MASTER)); expect(r.tarballSha256).toMatch(/^[0-9a-f]{64}$/); }
    const mission = Object.keys(state83.files).map((f) => f.match(/^mission\/(M-[^/]+)\//)?.[1]).find(Boolean); expect(c.mission).toBe(mission); expect(c.fresh.mission).toBe(mission); expect(c.reqs).toEqual(state83.facts.requirements); expect(c.acs).toEqual(state83.facts.criteria);
    expect(c.reqs.map((r) => r.text)).toEqual(EXPECTED.requirements); expect(c.raw).toBe(sha(PROMPT)); expect(c.fresh.reqs).toBe(EXPECTED.requirements.length); expect([c.verify, c.closure.verdict]).toEqual([0, 'closable']);
  });

  it('V5-01:379 V5-01:444 the open finding of the older version keeps its id and is closed only after a counter and a new review', () => {
    expect(c.open).toMatchObject({ status: 'counter-review-required', ids: [state83.finding] }); expect(c.open.findings[0]).toMatchObject({ id: state83.finding, status: 'OPEN', blocking: true });
    expect(c.asked).toBe(true); expect(c.review.findings.find((x) => x.id === state83.finding)).toMatchObject({ status: 'VERIFIED' });
  });

  it('V5-01:239 V5-01:356 steering on top of the older state replaces only the rule it names; the older decision is named for review', () => {
    expect(c.steered.reqs.filter((r) => r.status === 'active').map((r) => r.text)).toEqual([...EXPECTED.requirements.filter((t) => t !== EXPECTED.appendix), EXPECTED.restated]); expect(STEER).toContain('EFATAL_Q9');
    const open = Object.values(c.steered.acs).filter((a) => a.status !== 'verified'); expect(open).toHaveLength(1); expect(c.steered.closure.verdict).toBe('not-closable'); expect(c.steered.decisions).toEqual([{ id: 'D-1', valid: false, reasons: ['requirement-not-live'] }]);
  });

  it('V5-01:333 the same drive on 5.2.83 and on this package gives the same facts except the three corrected ones', () => {
    expect(version).not.toBe('5.2.83'); const flat = (o, p = '') => Object.entries(o ?? {}).flatMap(([k, v]) => (v && typeof v === 'object' ? flat(v, `${p}${k}.`) : [[p + k, v]])); const a = new Map(flat(base83.facts)); const b = new Map(flat(now));
    const diff = Object.fromEntries([...new Set([...a.keys(), ...b.keys()])].filter((k) => a.get(k) !== b.get(k) && k !== 'review.packetBytes').map((k) => [k, [a.get(k), b.get(k)]])); expect(a.size).toBeGreaterThan(80);
    expect(diff).toEqual(CORRECTED);
  });
});
// What this lane corrected, [published 5.2.83, now]: "tiếp tục" is no longer a requirement of its own, and a stored master that was altered is refused.
const CORRECTED = {
  'intake.start.total': [7, 6], 'intake.start.open.6': ['R-8', undefined], 'intake.afterGoOn': [8, 7],
  'intake.altered.exit': [0, 1], 'review.altered': ['closable', 'not-closable'],
};
