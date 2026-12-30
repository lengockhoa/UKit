// @test-size medium
// b48 lane 5: recorded authority, exclusions and effects through the real `ukit mission` CLI in throwaway git projects.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, cliAs, events, missionOf, mkRoot, writeJson } from '../b25/_e-helpers.js';
import { readPlan, releaseAuthority } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const GUARD = path.join(ROOT, 'scripts/release/publish-guard-core.mjs');
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
async function project(plan = {}, session = 's1') {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'fixture-pkg', version: '1.0.0' }));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 1;\n');
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'config', 'user.email', 'fixture@example.invalid'); git(root, 'config', 'user.name', 'fixture');
  git(root, 'add', 'package.json', 'src/a.js'); git(root, 'commit', '-qm', 'init');
  const cli = cliAs(root, session);
  await cli('capture', 'Implement the exporter in src/a.js, then publish the package to npm.');
  const set = await cli('plan', 'set', writeJson(root, 'plan.json', { objective: 'export and publish', milestones: [{ id: 'M1', title: 'build' }, { id: 'M2', title: 'verify' }], ...plan }));
  expect(set.code).toBe(0);
  return { root, cli, plan: () => readPlan(root, missionOf(root)) };
}
const GATES = { releaseGates: ['release-verify', 'review', 'release-grant'] };
const qualify = async (p) => { await p.cli('plan', 'evidence', 'release-verify', 'run-1'); await p.cli('plan', 'evidence', 'review', 'receipt-1'); };

describe('b48 l5: recorded release authority', () => {
  it('V5-16:469 an exact action/version/candidate/channel match reuses the recorded grant; a request differing in any one is not covered', async () => {
    const p = await project(GATES);
    await p.cli('plan', 'candidate', 'cand-a', '1.0.0');
    expect((await p.cli('plan', 'grant', '1.0.0', '--by', 'owner')).out).toContain('release grant 1.0.0 recorded');
    // exact match: reused by the reader and by a repeated grant, and no second authority is recorded
    const hit = await p.cli('plan', 'authority', '1.0.0');
    expect(hit).toMatchObject({ code: 0 });
    expect(hit.out).toMatch(/REUSE publish@1\.0\.0 channel latest candidate cand-a; granted by owner/);
    expect((await p.cli('plan', 'grant', '1.0.0', '--by', 'owner')).out).toContain('already stands; reused');
    expect(events(p.root, 'evidence.add').filter((e) => e.data.kind === 'release-grant')).toHaveLength(1);
    // one field differs at a time: refused, naming exactly that field
    for (const [field, argv] of [
      ['action', ['1.0.0', '--action', 'unpublish']], ['version', ['1.0.1']],
      ['candidate', ['1.0.0', '--candidate', 'cand-b']], ['channel', ['1.0.0', '--channel', 'next']],
    ]) {
      const miss = await p.cli('plan', 'authority', ...argv);
      expect(miss.code, field).toBe(1);
      expect(miss.out, field).toMatch(new RegExp(`NOT COVERED .*differs in ${field}\\.$`));
    }
    // the publish gate uses the same decision
    await qualify(p);
    expect((await p.cli('guard', 'npm', 'publish')).code).toBe(0);
    expect((await p.cli('guard', 'npm', 'publish', '--tag', 'next')).out).toContain('missing: release-grant');
    // a later revocation of the exact scope withdraws it
    await p.cli('plan', 'evidence', 'release-grant', 'publish@1.0.0', '--fail');
    expect(releaseAuthority(p.plan(), { version: '1.0.0' })).toMatchObject({ reuse: false, differs: ['revoked'] });
    expect((await p.cli('guard', 'npm', 'publish')).out).toContain('missing: release-grant');
  });

  it('V5-16:470 preparation and verification finish while the publish approval is pending; only the publish waits', async () => {
    const p = await project(GATES);
    await p.cli('plan', 'candidate', 'cand-a', '1.0.0');
    const pending = async () => { const g = await p.cli('guard', 'npm', 'publish'); expect(g.code).toBe(1); expect(g.out).toContain('release-grant'); };
    await pending();
    // the plan keeps offering the independent work instead of stopping at the missing approval
    expect((await p.cli('plan', 'show')).out).toMatch(/next \(milestone\): Start M1/);
    await p.cli('plan', 'milestone', 'M1', 'done');
    expect((await p.cli('plan', 'show')).out).toMatch(/next \(milestone\): Start M2/);
    expect((await p.cli('plan', 'job', 'start', 'v1', 'verify')).code).toBe(0);
    await pending();
    expect((await p.cli('plan', 'job', 'end', 'v1', 'success', 'verify.log')).code).toBe(0);
    await qualify(p);
    await p.cli('plan', 'milestone', 'M2', 'done');
    // everything else is finished; the approval alone is missing
    const g = await p.cli('guard', 'npm', 'publish');
    expect(g.out).toMatch(/missing: release-grant\)/);
    expect(p.plan().milestones.map((m) => m.status)).toEqual(['done', 'done']);
    await p.cli('plan', 'grant', '1.0.0', '--by', 'owner');
    expect((await p.cli('guard', 'npm', 'publish')).code).toBe(0);
  });

  it('V5-16:471 a source, package-version or channel change makes the old proof and grant insufficient until the check really runs again', async () => {
    const p = await project(GATES);
    const candidateNow = async () => { const v = JSON.parse(fs.readFileSync(path.join(p.root, 'package.json'), 'utf8')).version; await p.cli('plan', 'candidate', candidateFingerprint(p.root), v); return v; };
    const ready = async (...tag) => (await p.cli('guard', 'npm', 'publish', ...tag));
    // the affected proof is a command that really runs against the bytes it is asked about
    fs.writeFileSync(path.join(p.root, 'check.mjs'), "import { a } from './src/a.js';\nimport fs from 'node:fs';\nif (a < 1 || JSON.parse(fs.readFileSync('package.json')).version < '1') process.exit(3);\n");
    git(p.root, 'add', 'check.mjs'); git(p.root, 'commit', '-qm', 'check');
    const prove = async () => (await p.cli('verify', 'all', 'test', 'node check.mjs', '--run')).code;
    const proof = async () => { const c = JSON.parse((await p.cli('close-check', '--json')).out); return c.unverified.length || c.stale.length || !c.requirements.satisfied ? 'open' : 'current'; };
    expect([await prove(), await proof()]).toEqual([0, 'current']);
    let v = await candidateNow(); await qualify(p); await p.cli('plan', 'grant', v, '--by', 'owner');
    expect((await ready()).code).toBe(0);
    // the real publish guard bound to the same candidate bytes: a PASS recorded for them stops applying after each change
    const passFile = path.join(mkRoot(), 'result.json'); const fp = candidateFingerprint(p.root);
    fs.writeFileSync(passFile, JSON.stringify({ result: 'passed', exitCode: 0, candidate: fp, startedAt: new Date(Date.now() - 9e4).toISOString(), finishedAt: new Date(Date.now() - 6e4).toISOString(), phases: releaseSteps.map((s) => ({ label: s.label, nativeExitCode: 0, terminationReason: 'native-exit', signal: null, candidateBefore: fp, candidateAfter: fp })) }));
    const publishGuard = () => spawnSync(process.execPath, [GUARD, '--verify-result', passFile, '--review-receipt', path.join(p.root, 'absent.json')], { cwd: p.root, encoding: 'utf8' }).stderr;
    expect(publishGuard()).toContain('review receipt not found'); // the proof itself is accepted for these bytes
    // source change
    fs.writeFileSync(path.join(p.root, 'src/a.js'), 'export const a = 0;\n');
    expect(await proof()).toBe('open');
    expect(await prove()).toBe(1); // the refreshed run judges the new source, it does not repeat the old pass
    fs.writeFileSync(path.join(p.root, 'src/a.js'), 'export const a = 2;\n');
    expect([await proof(), await prove(), await proof()]).toEqual(['open', 0, 'current']);
    expect(publishGuard()).toContain('candidate drift');
    await candidateNow();
    expect((await ready()).out).toMatch(/missing: release-verify, review, release-grant/);
    expect((await p.cli('plan', 'authority', '1.0.0')).out).toContain('differs in candidate');
    await qualify(p); await p.cli('plan', 'grant', v, '--by', 'owner');
    expect((await ready()).code).toBe(0);
    // package version change
    fs.writeFileSync(path.join(p.root, 'package.json'), JSON.stringify({ name: 'fixture-pkg', version: '1.1.0' }));
    expect([await proof(), await prove(), await proof()]).toEqual(['open', 0, 'current']);
    expect(publishGuard()).toContain('candidate drift');
    v = await candidateNow(); expect(v).toBe('1.1.0');
    expect((await ready()).out).toMatch(/missing: release-verify, review, release-grant/);
    expect((await p.cli('plan', 'authority', v)).out).toMatch(/differs in version, candidate/);
    await qualify(p); await p.cli('plan', 'grant', v, '--by', 'owner');
    expect((await ready()).code).toBe(0);
    // channel change: the bytes are the same so the proof still holds, only the authority is affected
    expect((await ready('--tag', 'next')).out).toMatch(/missing: release-grant\)/);
    expect((await p.cli('plan', 'authority', v, '--channel', 'next')).out).toMatch(/NOT COVERED .*differs in channel\.$/);
    expect(await proof()).toBe('current');
    await p.cli('plan', 'grant', v, '--channel', 'next', '--by', 'owner');
    expect((await ready('--tag', 'next')).code).toBe(0);
    // each channel keeps its own authority
    expect((await ready('--tag', 'beta')).out).toMatch(/missing: release-grant\)/);
    expect((await ready()).code).toBe(0);
  });
});

describe('b48 l5: exclusions, authorized effects, owner and controller', () => {
  it('V5-15:045 recorded exclusions and side-effect authority are shown and refuse an excluded or unauthorized effect', async () => {
    const p = await project({ exclusions: ['push', 'infra/prod'], effects: ['commit', 'tag', 'deploy', 'push'] });
    expect((await p.cli('plan', 'show')).out).toContain('- scope: excluded push, infra/prod; authorized effects commit, tag, deploy, push');
    // guard: authorized commit passes; excluded push and unauthorized publish are refused by name, also inside a compound command
    expect((await p.cli('guard', 'git', 'commit', '-m', 'x')).code).toBe(0);
    expect((await p.cli('guard', 'git', 'push')).out).toMatch(/REFUSED - excluded: "push" \(plan excludes push\)/);
    expect((await p.cli('guard', 'git commit -m x && git push')).out).toMatch(/excluded: "push"/);
    expect((await p.cli('guard', 'npm', 'publish')).out).toMatch(/effect-not-authorized: "publish" \(plan authorizes only commit, tag, deploy, push\)/);
    // intents: nothing is started for a refused effect
    expect((await p.cli('plan', 'intent', 'd1', 'deploy', 'infra/prod/db')).out).toMatch(/refused \(excluded\).*infra\/prod/);
    expect((await p.cli('plan', 'intent', 'p1', 'npm publish', 'npm')).out).toMatch(/refused \(effect-not-authorized\)/);
    expect((await p.cli('plan', 'intent', 'd2', 'deploy', 'infra/staging')).code).toBe(0);
    expect(events(p.root, 'mutation.intent').map((e) => e.data.id)).toEqual(['d2']);
    // a later plan revision that does not mention them keeps them; one that restates them replaces them
    await p.cli('plan', 'set', writeJson(p.root, 'plan2.json', { objective: 'export and publish', milestones: [{ id: 'M1', title: 'build' }] }));
    expect(p.plan()).toMatchObject({ exclusions: ['push', 'infra/prod'], effects: ['commit', 'tag', 'deploy', 'push'] });
    await p.cli('plan', 'set', writeJson(p.root, 'plan3.json', { objective: 'export and publish', milestones: [{ id: 'M1', title: 'build' }], exclusions: [] }));
    expect((await p.cli('guard', 'git', 'push')).code).toBe(0);
  });

  it('V5-13:035 V5-15:035 V5-16:035 a write or external effect names its owner, needs its permission and the active controller', async () => {
    const p = await project({ effects: ['commit'] });
    const other = cliAs(p.root, 's2');
    expect((await p.cli('controller', 'acquire')).out).toMatch(/controller acquire ok \(generation 1/);
    // another session is not the active controller: neither a plan write nor an effect may start
    for (const argv of [['plan', 'milestone', 'M1', 'in_progress'], ['plan', 'intent', 'c1', 'git commit', 'HEAD']]) {
      const r = await other(...argv);
      expect(r.code).toBe(1);
      expect(r.out).toContain('another session holds the controller lease');
    }
    // the controller itself still needs the recorded permission
    expect((await p.cli('plan', 'intent', 't1', 'git tag v1', 'v1')).out).toContain('refused (effect-not-authorized)');
    expect((await p.cli('plan', 'intent', 'c1', 'git commit', 'HEAD')).code).toBe(0);
    const intents = events(p.root, 'mutation.intent');
    expect(intents).toHaveLength(1);
    expect(intents[0].data).toMatchObject({ id: 'c1', by: { session: 's1', generation: 1 } });
    expect(p.plan().milestones[0].status).toBe('pending');
  });

  it('V5-16:452 an interrupted operation is reconciled against the real git destination before its effect may repeat', async () => {
    const p = await project();
    // case A: the effect landed, the receipt was lost
    expect((await p.cli('plan', 'intent', 'tag-a', 'git tag v1.0.0', 'v1.0.0')).code).toBe(0);
    git(p.root, 'tag', 'v1.0.0');
    expect((await p.cli('plan', 'intent', 'tag-a', 'git tag v1.0.0', 'v1.0.0')).out).toContain('unreconciled-intent');
    const a = await p.cli('plan', 'reconcile');
    expect(a.out).toContain('destination consulted: it SHOWS the effect (refs/tags/v1.0.0');
    expect(a.out).toContain('run ukit mission plan receipt tag-a success');
    await p.cli('plan', 'receipt', 'tag-a', 'success', 'refs/tags/v1.0.0');
    expect((await p.cli('plan', 'intent', 'tag-a', 'git tag v1.0.0', 'v1.0.0')).out).toContain('already-done');
    // case B: interrupted before the effect
    await p.cli('plan', 'intent', 'tag-b', 'git tag v1.1.0', 'v1.1.0');
    expect((await p.cli('plan', 'intent', 'tag-b', 'git tag v1.1.0', 'v1.1.0')).out).toContain('unreconciled-intent');
    const b = await p.cli('plan', 'reconcile');
    expect(b.out).toContain('it does NOT show the effect (refs/tags/v1.1.0 not found');
    await p.cli('plan', 'receipt', 'tag-b', 'absent');
    expect((await p.cli('plan', 'intent', 'tag-b', 'git tag v1.1.0', 'v1.1.0')).code).toBe(0);
    expect(p.plan().mutations.find((m) => m.id === 'tag-b').attempt).toBe(2);
  });
});
