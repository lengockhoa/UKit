// @test-size large
// V5-14 publish/push guard and grant applicability of the INSTALLED package: this tree is packed, installed into an
// isolated prefix/HOME, and one drive of its CLI and Claude hook serves every case below. The baseline is the same
// drive of the published 5.2.83 (captured by scripts/e2e/v5-guard-installed.mjs --spec @ngockhoale/ukit@5.2.83).
// Plan: 10 cases, one heavy fixture in beforeAll, removed in afterAll.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getPackedFiles, getSharedDir, PACKAGE_ROOT } from '../../helpers/packageArtifactFixture.mjs';
import { driveGuard, installSpec, outcomes } from '../../../scripts/e2e/v5-guard-installed.mjs';

const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const PLAN = 'template_project/.claude/ukit/runtime/mission/plan.mjs';
const missing = (list) => new RegExp(`REFUSED - release gate unmet \\(not-eligible; missing: ${list}\\)`);
let work; let inst; let run; let at;
beforeAll(async () => {
  work = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-l7-guard-'));
  const [meta] = await getPackedFiles({ dryRun: false, packDestination: work });
  inst = installSpec({ spec: path.join(work, meta.filename), work });
  run = driveGuard(inst);
  at = outcomes(run.rows);
}, 600_000);
afterAll(async () => {
  for (const d of [work, await getSharedDir()]) if (d) fs.rmSync(d, { recursive: true, force: true });
});
/** What a caller acts on: exit code, the missing gates and whether STOP/channel refused. */
const verdict = (o) => ({ exit: o.exit, missing: /missing: ([^)]*)/.exec(o.out)?.[1] ?? null, stop: /owner STOP is in effect/.test(o.out), channel: /channel cannot be verified/.test(o.out) });

describe('installed publish and push guard', () => {
  it('V5-14:348 the driven caller is the installed package at the candidate version, not this checkout', () => {
    expect(inst.version).toBe(JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version);
    expect(inst.bin.startsWith(fs.realpathSync(inst.prefix))).toBe(true);
    expect(inst.root.startsWith(fs.realpathSync(PACKAGE_ROOT) + path.sep)).toBe(false);
    // the runtime that answered is the packaged one, byte for byte, in the project the CLI ran in
    const project = path.join(inst.project, '.claude/ukit/runtime/mission/plan.mjs');
    expect([sha(project), sha(path.join(inst.root, PLAN))]).toEqual([sha(path.join(PACKAGE_ROOT, PLAN)), sha(path.join(PACKAGE_ROOT, PLAN))]);
    // and that caller re-evaluates an outdated selection only when its candidate moved
    expect([at['grant-exact'].exit, at['candidate-changed'].exit, at['candidate-restored'].exit]).toEqual([0, 1, 0]);
  });

  it('V5-14:321 only the exact grant authorizes: absent, wrong-version, wrong-channel and stale grants are refused', () => {
    for (const id of ['review-without-grant', 'grant-other-version', 'grant-other-channel']) {
      expect(at[id].exit, id).toBe(1);
      expect(at[id].out, id).toMatch(missing('release-grant'));
    }
    expect(at['candidate-changed']).toMatchObject({ exit: 1 });
    expect(at['candidate-changed'].out).toMatch(missing('release-verify, review, release-grant'));
    expect([at['grant-exact-next'].exit, at['grant-exact'].exit]).toEqual([0, 0]);
    // independently enforced: a valid grant neither settles the channel nor outlives an owner STOP
    expect(at['channel-unsettled'].out).toMatch(/channel cannot be verified \(shell expansion\)/);
    expect(verdict(at['owner-stop-publish'])).toEqual({ exit: 1, missing: null, stop: true, channel: false });
  });

  it('V5-14:328 a command with no authorized effect is reported as outside the guard, even under STOP', () => {
    // a guarded command names its kind and the gates it met; an inapplicable one carries neither
    expect(at['grant-exact'].out).toBe('[UKit] mission guard: allowed (publish command; no STOP, gates met).');
    for (const id of ['inapplicable-test', 'inapplicable-pack', 'owner-stop-inapplicable']) {
      expect(at[id], id).toEqual({ exit: 0, out: '[UKit] mission guard: allowed.' });
    }
  });

  it('V5-14:351 a policy that names no grant leaves the grant inapplicable after a version change, and says which gates applied', () => {
    // 1.0.2 has no grant at all; the policy without release-grant is the scope condition that makes it inapplicable
    expect(run.effect.plan.releaseGates).toEqual(['release-verify', 'review']);
    expect(run.effect.plan.candidate.version).toBe('1.0.2');
    expect(run.effect.plan.evidence.filter((e) => e.kind === 'release-grant').map((e) => e.ref)).not.toContain('publish@1.0.2');
    expect(at['policy-without-grant'].exit).toBe(0);
    // with the grant gate in force the same 1.0.2 was refused: the 1.0.1 grant does not carry over to a corrected version
    expect(at['version-corrected'].exit).toBe(1);
    expect(at['version-corrected'].out).toMatch(missing('release-grant'));
    // the same candidate under the tightened policy was refused on the added gate only
    expect(at['policy-tightened'].out).toMatch(missing('legal'));
  });

  it('V5-14:359 candidate and policy changes take effect through the ordinary installed CLI', () => {
    expect(['grant-exact', 'candidate-changed', 'candidate-restored', 'policy-tightened', 'policy-without-grant'].map((id) => verdict(at[id]).missing))
      .toEqual([null, 'release-verify, review, release-grant', null, 'legal', null]);
    expect(fs.existsSync(path.join(inst.project, '.claude/ukit/runtime/mission/plan.mjs'))).toBe(true);
    expect(inst.env.NODE_PATH).toBe('');
  });

  it('V5-14:130 guard evidence keeps its own source and artifact: who recorded it, what it cites, which candidate', () => {
    const ev = run.effect.plan.evidence.map(({ kind, ref, candidate, by }) => ({ kind, ref, candidate, session: by?.session ?? null }));
    const S = 'guard-owner';
    expect(ev).toEqual([
      { kind: 'release-verify', ref: 'verify-log', candidate: run.head, session: S },
      { kind: 'review', ref: 'review-1', candidate: run.head, session: S },
      { kind: 'release-grant', ref: 'publish@1.0.0', candidate: run.head, session: S },
      { kind: 'release-grant', ref: 'publish@1.0.1#next', candidate: run.head, session: S },
      { kind: 'release-grant', ref: 'publish@1.0.1', candidate: run.head, session: S },
    ]);
  });

  it('V5-14:133 STOP is enforced the way each host can: a Claude hook denial, a non-zero guard exit without hooks', () => {
    expect(run.hookBefore.denied).toEqual([]);
    expect(at['push-allowed'].exit).toBe(0);
    expect(run.hookAfterStop.denied.length).toBeGreaterThan(0);
    expect(run.hookAfterStop.denied[0]).toMatch(/^Owner STOP is in effect/);
    expect(verdict(at['owner-stop-push'])).toEqual({ exit: 1, missing: null, stop: true, channel: false });
  });

  it('V5-14:231 one installed entry leads through the decision and the real push to a verified receipt', () => {
    expect(at['push-allowed'].exit).toBe(0);
    expect(run.effect).toMatchObject({ before: '', pushExit: 0, remoteHeadMatches: true });
    const m = run.effect.plan.mutations.find((x) => x.id === 'push-main');
    expect(m).toMatchObject({ target: 'origin main', status: 'success', ref: run.head, candidate: run.head });
  });

  const baseline = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'docs/release/evidence/v5-b48-l7-guard-baseline-5.2.83.json'), 'utf8'));
  const same = (ids) => {
    expect(baseline).toMatchObject({ version: '5.2.83', observation: 'installed-cli', spec: '@ngockhoale/ukit@5.2.83' });
    for (const id of ids) expect(verdict(at[id]), id).toEqual(verdict(baseline.outcomes[id]));
  };
  it('V5-14:333 release and push guards decide exactly as the published 5.2.83 does', () => {
    same(['no-mission-plan', 'nothing-proved', 'channel-unsettled', 'inapplicable-test', 'inapplicable-pack', 'push-allowed', 'owner-stop-publish', 'owner-stop-push', 'owner-stop-inapplicable']);
  });
  it('V5-14:356 grants and candidate or policy changes apply exactly as in the published 5.2.83', () => {
    same(['review-without-grant', 'grant-other-version', 'grant-other-channel', 'grant-exact-next', 'grant-exact', 'candidate-changed', 'candidate-restored', 'policy-tightened', 'policy-without-grant']);
    expect(Object.keys(baseline.outcomes)).toEqual(Object.keys(at));
    // the one deliberate difference: 5.2.83 ignored a corrected version, so the grant for the old version still passed
    expect([baseline.outcomes['version-corrected'].exit, at['version-corrected'].exit]).toEqual([0, 1]);
  });
});
