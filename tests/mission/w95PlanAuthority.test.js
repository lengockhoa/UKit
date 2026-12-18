// @test-size medium
// Wave 9 (N=5): release authority is reused only while action, version, candidate and channel match; independent
// work continues while a grant is pending; Git commit + tags are the recorded source provenance of a release.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import {
  setPlan, setCandidate, addEvidence, grantRelease, recordRelease, updateMilestone, setPlanBlocker, startJob,
  readPlan, nextStep, publishDecision, explainMissing, guardCommand, renderPlan,
} from '../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
const A = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
const st = (c) => readPlan(c.projectRoot, c.missionId);
const cli = async (c, ...argv) => { const lines = []; process.exitCode = 0; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); const code = process.exitCode; process.exitCode = 0; return { out: lines.join('\n'), code }; };
const git = (root, ...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' }).trim();

async function gatedPlan(version = '2.0.0', cand = 'cand-A') {
  const c = await setup('s1');
  await setPlan({ ...A(c), objective: 'ship', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'impl', title: 'implement' }, { id: 'docs', title: 'docs' }, { id: 'release', title: 'publish', after: ['impl'] }] });
  await setCandidate({ ...A(c), id: cand, version });
  await addEvidence({ ...A(c), kind: 'release-verify', ref: 'yarn release:verify PASS' });
  await addEvidence({ ...A(c), kind: 'review', ref: 'APPROVED' });
  return c;
}

describe('authority reuse while the exact action and scope match', () => {
  // V5-07 #469
  // V5-04 #469
  // V5-05 #469
  it('one recorded grant keeps authorizing the same publish across reads, plan revisions and unrelated evidence', async () => {
    const c = await gatedPlan();
    await grantRelease({ ...A(c), version: '2.0.0', by: 'owner' });
    expect(publishDecision(st(c), { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    await setPlan({ ...A(c), objective: 'ship (revised wording)', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'impl', title: 'implement' }, { id: 'release', title: 'publish' }] });
    await addEvidence({ ...A(c), kind: 'note', ref: 'unrelated lint run' });
    const s = st(c);
    expect(s.revision).toBe(2);
    expect(s.evidence.filter((e) => e.kind === 'release-grant')).toHaveLength(1);
    expect(publishDecision(s, { version: '2.0.0' })).toEqual({ decision: 'eligible', missing: [] });
    expect(guardCommand('npm publish', { st: s })).toEqual({ allowed: true, kind: 'publish' });
  });

  // V5-07 #469
  // V5-05 #469
  it('the grant does not stretch to another action or version: those stay missing with the reason named', async () => {
    const c = await gatedPlan();
    await grantRelease({ ...A(c), version: '2.0.0', action: 'deploy' });
    expect(publishDecision(st(c), { version: '2.0.0' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st(c), { version: '2.0.0' })).toEqual(['release-grant: granted for deploy@2.0.0, not publish@2.0.0']);
    await grantRelease({ ...A(c), version: '2.0.0' });
    expect(publishDecision(st(c), { version: '2.0.1' }).decision).toBe('not-eligible');
    expect(explainMissing(st(c), { version: '2.0.1' })).toEqual(['release-grant: granted for publish@2.0.0, not publish@2.0.1']);
  });
});

describe('reevaluation when source, package or channel changes', () => {
  // V5-07 #471
  // V5-04 #471
  // V5-05 #471
  it('a source change (new candidate) makes grant, review and verification stale and names the superseded candidate', async () => {
    const c = await gatedPlan();
    await grantRelease({ ...A(c), version: '2.0.0' });
    await setCandidate({ ...A(c), id: 'cand-B', version: '2.0.0' });
    const s = st(c);
    expect(s.evidence.filter((e) => ['release-grant', 'review', 'release-verify'].includes(e.kind)).every((e) => e.stale)).toBe(true);
    expect(publishDecision(s, { version: '2.0.0' }).missing).toEqual(['release-verify', 'review', 'release-grant']);
    expect(explainMissing(s, { version: '2.0.0' })[2]).toBe('release-grant: bound to superseded candidate cand-A, current is cand-B');
  });

  // V5-07 #471
  // V5-04 #471
  // V5-05 #471
  it('a package version change requires a new grant while the unaffected verification and review of the same bytes stay valid', async () => {
    const c = await gatedPlan('2.0.0');
    await grantRelease({ ...A(c), version: '2.0.0' });
    expect(publishDecision(st(c), { version: '2.0.0' }).decision).toBe('eligible');
    expect(publishDecision(st(c), { version: '2.0.1' })).toEqual({ decision: 'not-eligible', missing: ['release-grant'] });
    await grantRelease({ ...A(c), version: '2.0.1' });
    expect(publishDecision(st(c), { version: '2.0.1' })).toEqual({ decision: 'eligible', missing: [] });
  });

  // V5-07 #471
  // V5-04 #471
  // V5-05 #471
  it('an intended channel change is reevaluated: a latest grant does not authorize publish to next, and a next grant does not authorize latest', async () => {
    const c = await gatedPlan();
    await grantRelease({ ...A(c), version: '2.0.0' });
    expect(publishDecision(st(c), { version: '2.0.0', channel: 'next' }).missing).toEqual(['release-grant']);
    expect(explainMissing(st(c), { version: '2.0.0', channel: 'next' })).toEqual(['release-grant: granted for publish@2.0.0, not publish@2.0.0#next']);
    expect(guardCommand('npm publish --tag next', { st: st(c) })).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['release-grant'] });
    expect(guardCommand('npm publish', { st: st(c) }).allowed).toBe(true);

    const d = await gatedPlan();
    await grantRelease({ ...A(d), version: '2.0.0', channel: 'next' });
    expect(st(d).evidence.find((e) => e.kind === 'release-grant').ref).toBe('publish@2.0.0#next');
    expect(guardCommand('npm publish --tag=next', { st: st(d) }).allowed).toBe(true);
    expect(guardCommand('npm publish', { st: st(d) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
  });

  // V5-07 #471
  // V5-07 #183
  it('the Codex CLI path applies the same channel binding: plan grant --channel and mission guard', async () => {
    const c = await gatedPlan();
    expect((await cli(c, 'plan', 'grant', '2.0.0', '--by', 'owner')).code).toBe(0);
    const refused = await cli(c, 'guard', 'npm', 'publish', '--tag', 'next');
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/REFUSED - release gate unmet .*missing: release-grant/);
    const g = await cli(c, 'plan', 'grant', '2.0.0', '--channel', 'next');
    expect(g.out).toMatch(/release grant 2\.0\.0 \(channel next\) recorded/);
    const ok = await cli(c, 'guard', 'npm', 'publish', '--tag', 'next');
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/allowed \(publish command/);
  });
});

describe('independent work while approval is pending', () => {
  // V5-07 #470
  // V5-04 #470
  // V5-05 #470
  // V5-05 #454
  it('a missing grant parks only the release milestone; independent preparation and verification still proceed', async () => {
    const c = await gatedPlan();
    await setPlanBlocker({ ...A(c), id: 'grant', cause: 'owner grant pending', prerequisite: 'owner grants publish@2.0.0', milestone: 'release' });
    await updateMilestone({ ...A(c), id: 'impl', status: 'done' });
    expect(nextStep(st(c))).toMatchObject({ kind: 'milestone', milestone: 'docs' });
    expect(guardCommand('npm publish', { st: st(c) })).toMatchObject({ allowed: false, missing: ['release-grant'] });
    expect(guardCommand('git commit -m docs', { st: st(c) })).toEqual({ allowed: true, kind: 'git' });
    await addEvidence({ ...A(c), kind: 'test', ref: 'docs check PASS' });
    await updateMilestone({ ...A(c), id: 'docs', status: 'done' });
    const n = nextStep(st(c));
    expect(n.kind).toBe('blocked');
    expect(n.blockers.map((b) => b.prerequisite)).toEqual(['owner grants publish@2.0.0']);
  });

  // V5-05 #454
  // V5-07 #470
  it('while a reviewer job gates the release milestone an independent milestone is offered as ready work', async () => {
    const c = await gatedPlan();
    await setPlan({ ...A(c), objective: 'ship', releaseGates: ['release-verify', 'review', 'release-grant'], milestones: [{ id: 'docs', title: 'docs' }, { id: 'release', title: 'publish' }] });
    expect((await startJob({ ...A(c), jobId: 'rev-1', kind: 'review', blocks: 'release', hostId: 'agent-7' })).ok).toBe(true);
    const n = nextStep(st(c));
    expect(n.kind).toBe('await-job');
    expect(n.jobs[0]).toMatchObject({ jobId: 'rev-1', hostId: 'agent-7', blocks: 'release' });
    expect(n.ready).toEqual({ milestone: 'docs', action: 'Start docs: docs' });
  });
});

describe('release provenance from Git', () => {
  // V5-07 #464
  // V5-04 #464
  // V5-05 #464
  it('plan release records an explicitly supplied commit and its tags as reported provenance', async () => {
    const c = await gatedPlan();
    const r = c.projectRoot;
    execFileSync('git', ['init', '-q', r]);
    fs.writeFileSync(path.join(r, 'a.txt'), 'x\n');
    git(r, 'add', 'a.txt');
    git(r, '-c', 'user.email=t@example.invalid', '-c', 'user.name=t', 'commit', '-q', '-m', 'c1');
    git(r, 'tag', 'v2.0.0');
    const out = await cli(c, 'plan', 'release', '2.0.0', 'latest', git(r, 'rev-parse', 'HEAD'), '--verified-ref', 'verify-release --post-publish PASS');
    expect(out.code).toBe(0);
    const rel = st(c).releases[0];
    expect(rel.gitHead).toBe(git(r, 'rev-parse', 'HEAD'));
    expect(rel.gitTags).toEqual(['v2.0.0']);
    expect(rel.candidate).toBe('cand-A');
    expect(renderPlan(st(c), 4000)).toContain(`last release 2.0.0@latest ${rel.gitHead.slice(0, 8)} [v2.0.0] (post-publish verified)`);
  });

  // V5-07 #464
  it('outside a git checkout no commit or tag is invented, and a later verification ref keeps the earlier provenance', async () => {
    const c = await gatedPlan();
    expect((await cli(c, 'plan', 'release', '2.0.0')).code).toBe(0);
    expect(st(c).releases[0]).toMatchObject({ gitHead: '', gitTags: [] });
    await recordRelease({ ...A(c), version: '2.0.1', gitHead: 'abc1234def', gitTags: ['v2.0.1'] });
    await recordRelease({ ...A(c), version: '2.0.1', verifiedRef: 'post-publish PASS' });
    const rel = st(c).releases.find((x) => x.version === '2.0.1');
    expect(rel).toMatchObject({ gitHead: 'abc1234def', gitTags: ['v2.0.1'], verifiedRef: 'post-publish PASS' });
  });
});

describe('grant provenance', () => {
  // V5-07 #191
  it('a grant recorded by a session keeps its producing session and who granted it, distinct from unattributed evidence', async () => {
    const c = await gatedPlan();
    await grantRelease({ ...A(c), sessionKey: 's1', version: '2.0.0', by: 'owner' });
    const ev = st(c).evidence;
    expect(ev.find((e) => e.kind === 'release-grant')).toMatchObject({ ref: 'publish@2.0.0', summary: 'granted by owner', candidate: 'cand-A', by: { session: 's1' } });
    expect(ev.find((e) => e.kind === 'review').by).toBeUndefined();
  });
});
