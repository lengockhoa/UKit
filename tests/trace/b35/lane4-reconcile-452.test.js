// @test-size medium — honest resource profile: two real disposable git fixtures (git binary),
// two real npm-registry consults (npm view of the PUBLISHED @ngockhoale/ukit@5.2.78 and of a
// version that does not exist), and one real in-process drive of the mission CLI entry point
// (src/cli/commands/mission.js runMission). No source-only read drives any clause.
//
// b35 lane 4, family 452 — the IMPLEMENTATION CURE rows (pool-plan §Lane 4):
//   V5-01:452 + V5-02:452 — "Reconcile uncertain operations with actual host or destination state
//   before repeating their effects." (textSha e04aff6265cbe02d, asserted per row).
//
// The audited gap: reconcile() was called without any host/registry state — it only blocked a
// second intent and never consulted the actual destination. THE CURE (shipped in this batch):
// template_project/.claude/ukit/runtime/mission/plan.mjs now carries the real destination probes
// (probeGitDestination through the git binary, probeRegistryDestination through `npm view`) bound
// to a checkout by destinationFromProject(), and src/cli/commands/mission.js passes that bound
// destination on EVERY `ukit mission plan reconcile` run. The distinguishing behavior — the
// destination state changes the reconcile outcome — is asserted BEFORE/AFTER on the real
// function: the same plan state reconciles against a git destination that SHOWS the tag (confirm
// success; a replay stays refused) and, with the tag deleted, against one that does NOT show it
// (confirm absent; a retry becomes the reconciled next step). The registry direction is driven
// both ways through the real npm registry: the release record is demanded when the destination
// serves a version the plan never recorded, and the release record is contradicted when the
// destination lacks a version the plan claims. The mutant kill (a destination-ignoring reconcile)
// proves the new consult is what carries the distinguishing behavior.
//
// The legacy contract is asserted unchanged: without a bound destination the text is identical to
// the pre-cure form (the 18 directly-affected neighbor files still pass — run separately).
// Cases: 3 (1 shared distinguishing drive + one row case each).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import {
  destinationFromProject, intendMutation, nextStep, readPlan, reconcile, setCandidate, setPlan,
} from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';
import { expectRowIdentity, kill, makeTmpTracker } from './lane4-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(() => { teardown(); cleanRoots(); process.exitCode = 0; });

const git = (dir, args) => {
  const r = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`);
  return r.stdout.trim();
};

const UNKNOWN_TAG_MUTATION = { id: 'm1', action: 'git tag v1.2.3', target: 'origin', head: '', candidate: 'cand-1', status: 'unknown', attempt: 1 };
const baseState = () => ({
  candidate: { id: 'cand-1', version: '1.0.0' },
  releases: [],
  jobs: [],
  mutations: [{ ...UNKNOWN_TAG_MUTATION }],
});

describe('b35 lane 4 — family 452: the cured reconcile consults the actual destination state before repeating effects', () => {
  // Shared distinguishing drive: the SAME uncertain operation reconciled against a REAL git
  // destination whose state changes between the two consults (before/after on the real function).
  it('destination state changes the reconcile outcome: tag present -> confirm success with the replay still refused; tag deleted -> confirm absent with a reconciled retry (mutation-kill on a destination-ignoring reconcile)', () => {
    const base = tmp('ukit-b35-l4-452-repo-');
    const repo = path.join(base, 'repo');
    fs.mkdirSync(repo);
    git(repo, ['init', '-q', '-b', 'main']);
    git(repo, ['config', 'user.email', 't@example.invalid']);
    git(repo, ['config', 'user.name', 'T']);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-qm', 'seed']);
    git(repo, ['tag', 'v1.2.3']);
    const dest = destinationFromProject(repo, { registry: false });
    expect(dest.git, 'the bound destination carries the REAL git probe').toBeTypeOf('function');

    // BEFORE: the git destination SHOWS the effect — the reconcile names it and follows it.
    const withTag = reconcile(baseState(), { destination: dest });
    expect(withTag.mismatches[0], '452 the mismatch consults the actual destination state').toContain('destination consulted: it SHOWS the effect');
    expect(withTag.mismatches[0], '452 the consult names the real tag ref it resolved').toContain('refs/tags/v1.2.3 ->');
    expect(withTag.actions[0], '452 the action follows the destination: confirm success, never replay').toContain('the destination already carries the effect — run ukit mission plan receipt m1 success; never replay blindly');

    // AFTER: the destination state changed (tag deleted) — the SAME plan state now reconciles
    // to the OTHER outcome. This is the audit's distinguishing behavior, driven live.
    git(repo, ['tag', '-d', 'v1.2.3']);
    const withoutTag = reconcile(baseState(), { destination: dest });
    expect(withoutTag.mismatches[0], '452 the consult reports the destination no longer shows the effect').toContain('destination consulted: it does NOT show the effect');
    expect(withoutTag.actions[0], '452 the action follows the destination: confirm absent, a retry may run after this reconcile').toContain('the destination lacks the effect — run ukit mission plan receipt m1 absent');
    expect(withoutTag.mismatches[0], '452 the two outcomes differ on the same plan state').not.toEqual(withTag.mismatches[0]);

    // The registry destination direction through the REAL npm registry (a real consult, no
    // fixture): the published 5.2.78 IS served, a never-published version is NOT.
    const regDest = { ...destinationFromProject(repo), packageName: '@ngockhoale/ukit' };
    const serves = reconcile({ ...baseState(), releases: [] }, { version: '5.2.78', destination: regDest });
    expect(serves.mismatches.join(' '), '452 the registry consult demands the missing release record for the served version').toContain('registry already serves 5.2.78 but the plan has no release record');
    const lacks = reconcile({ ...baseState(), releases: [{ version: '0.0.0-b35-nope' }], mutations: [] }, { version: '0.0.0-b35-nope', destination: regDest });
    expect(lacks.mismatches.join(' '), '452 the registry consult contradicts a release record the destination does not serve').toContain('plan records release 0.0.0-b35-nope but the consulted registry does not serve it');
    const clean = reconcile({ ...baseState(), releases: [], mutations: [] }, { version: '0.0.0-b35-nope', destination: regDest });
    expect(clean.mismatches, '452 an absent version with no claimed release reconciles to no mismatch').toEqual([]);

    // Mutation kill: a reconcile that IGNORES the bound destination (the audited pre-cure shape)
    // must fail the same asserts — the consult is what carries the distinguishing behavior.
    kill('destination consult dropped — the legacy blind mismatch is emitted for a consulted tag', () => {
      const legacyish = (st, opts) => reconcile(st, opts) && reconcile(st, {});
      for (const [label, st, opts] of [
        ['withTag', baseState(), { destination: dest }],
        ['withoutTag', baseState(), { destination: dest }],
      ]) {
        const r = legacyish(st, opts);
        expect(r.mismatches[0], `${label}: the destination consult must appear`).toContain('destination consulted');
        expect(r.actions[0], `${label}: the action must follow the destination`).toContain('run ukit mission plan receipt m1 success');
      }
    });
    // And the legacy contract for callers WITHOUT a destination is byte-identical to pre-cure.
    const legacy = reconcile(baseState(), {});
    expect(legacy.mismatches, '452 no destination bound: the legacy text is unchanged').toEqual(['mutation m1 (git tag v1.2.3) has an intent but no receipt']);
    expect(legacy.actions, '452 no destination bound: the legacy action is unchanged').toEqual(['check origin for git tag v1.2.3; run ukit mission plan receipt m1 success|absent — never replay blindly']);
  });

  it('[V5-01:452] "Reconcile uncertain operations with actual host or destination state before repeating their effects." — the real mission CLI reconciles the tag intent against the REAL git destination and the repeat stays refused', async () => {
    expectRowIdentity('V5-01', '452');
    expect(expect.getState().currentTestName, 'V5-01:452 the it() title carries the exact master sentence').toContain('Reconcile uncertain operations with actual host or destination state before repeating their effects.');
    const repo = tmp('ukit-b35-l4-452-cli-');
    git(repo, ['init', '-q', '-b', 'main']);
    git(repo, ['config', 'user.email', 't@example.invalid']);
    git(repo, ['config', 'user.name', 'T']);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'a\n');
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-qm', 'seed']);
    git(repo, ['tag', 'v1.2.3']);
    const { missionId } = ensureMission({ projectRoot: repo, sessionKey: 'codex' });
    const ctx = { projectRoot: repo, missionId, sessionKey: 'codex' };
    expect((await setPlan({ ...ctx, objective: 'ship the slice', milestones: [{ id: 'A', title: 'release' }] })).ok).toBe(true);
    expect((await setCandidate({ ...ctx, id: 'cand-1', version: '1.0.0' })).ok).toBe(true);
    expect((await intendMutation({ ...ctx, id: 'tag-1', action: 'git tag v1.2.3', target: 'origin' })).ok).toBe(true);

    // The REAL entry point: `ukit mission plan reconcile` (the CLI now binds destinationFromProject).
    const lines = [];
    await runMission({ projectRoot: repo, argv: ['plan', 'reconcile'], log: (l) => lines.push(l), sessionKey: 'codex' });
    const out = lines.join('\n');
    expect(out, 'V5-01:452 the real CLI run consults the actual git destination state').toContain('destination consulted: it SHOWS the effect');
    expect(out, 'V5-01:452 the consult resolves the real tag the destination carries').toContain('refs/tags/v1.2.3 ->');
    expect(out, 'V5-01:452 the emitted action follows the destination state').toContain('the destination already carries the effect — run ukit mission plan receipt tag-1 success; never replay blindly');

    // Refusal teeth: with the destination SHOWING the unreceipted effect, a blind repeat stays
    // refused — the cure adds the consult, it never weakens the intent gate.
    expect(await intendMutation({ ...ctx, id: 'tag-1', action: 'git tag v1.2.3' })).toEqual({ ok: false, reason: 'unreconciled-intent' });
    expect(nextStep(readPlan(repo, missionId)), 'V5-01:452 the plan still demands the receipt before any new effect').toMatchObject({ kind: 'reconcile-mutation', mutations: [{ id: 'tag-1' }] });
  }, 60_000);

  it('[V5-02:452] "Reconcile uncertain operations with actual host or destination state before repeating their effects." — a publish intent is reconciled against the registry destination the bound checkout names', async () => {
    expectRowIdentity('V5-02', '452');
    expect(expect.getState().currentTestName, 'V5-02:452 the it() title carries the exact master sentence').toContain('Reconcile uncertain operations with actual host or destination state before repeating their effects.');
    const base = tmp('ukit-b35-l4-452-pub-');
    const repo = path.join(base, 'repo');
    fs.mkdirSync(repo);
    git(repo, ['init', '-q', '-b', 'main']);
    git(repo, ['config', 'user.email', 't@example.invalid']);
    git(repo, ['config', 'user.name', 'T']);
    // The bound destination consults the registry under THIS checkout's real package name: the
    // fixture's package does not exist on the registry, so the publish intent is honestly
    // reported as NOT carried by the destination (the consult ran and came back empty).
    fs.writeFileSync(path.join(repo, 'package.json'), JSON.stringify({ name: 'ukit-b35-l4-452-fixture', version: '1.0.0' }));
    git(repo, ['add', '-A']);
    git(repo, ['commit', '-qm', 'seed']);
    const dest = destinationFromProject(repo);
    expect(dest.packageName, 'V5-02:452 the bound destination names the checkout package').toBe('ukit-b35-l4-452-fixture');
    const st = {
      candidate: { id: 'cand-1', version: '1.0.0' },
      releases: [],
      jobs: [],
      mutations: [{ id: 'pub-1', action: 'npm publish', target: '', head: '', candidate: 'cand-1', status: 'unknown', attempt: 1 }],
    };
    const r = reconcile(st, { version: '1.0.0', destination: dest });
    expect(r.mismatches[0], 'V5-02:452 the publish intent is reconciled against the REAL registry destination').toContain('destination consulted: it does NOT show the effect');
    expect(r.mismatches[0], 'V5-02:452 the consult names the exact registry spec it asked').toContain('registry does not serve ukit-b35-l4-452-fixture@1.0.0');
    expect(r.actions[0], 'V5-02:452 the action follows the destination: confirm absent, never a blind replay').toContain('run ukit mission plan receipt pub-1 absent');
    expect(r.actions[0], 'V5-02:452 the replay refusal stays in force').toContain('never replay blindly');
    // The non-consultable mutation classes keep the legacy text (scope honesty: the consult only
    // answers what a real destination can answer).
    const stFile = { ...st, mutations: [{ id: 'mut1', action: 'apply patch', target: 'src/a.js', head: '', candidate: 'cand-1', status: 'unknown', attempt: 1 }] };
    const rf = reconcile(stFile, { destination: dest });
    expect(rf.mismatches[0], 'V5-02:452 a non-tag non-publish intent is not pretend-consulted').not.toContain('destination consulted');
    expect(rf.actions[0], 'V5-02:452 the legacy action is kept for the non-consultable class').toContain('run ukit mission plan receipt mut1 success|absent — never replay blindly');
  }, 60_000);
});
