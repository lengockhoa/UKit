// @test-size medium
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, evidence, guard, decisionOf, fakeNpm, postPublish, git, VERSION } from './w108DeliveryHarness.js';
import { candidateFingerprint } from '../../scripts/release/candidate-state.mjs';

const PKG = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../package.json'), 'utf8'));

describe('w132 delivery closure codes', () => {
  // V5-01 #463
  it('npm publication runs the guard before packaging and the consumer check refuses a wrong registry version, channel or integrity', () => {
    expect(PKG.scripts.prepublishOnly).toBe('node ./scripts/release/publish-guard.mjs');
    expect(PKG.scripts['release:verify']).toBe('node ./scripts/release/verify-release.mjs');
    const root = fixture();
    expect(postPublish(root, fakeNpm(root)).status).toBe(0);
    const version = postPublish(root, fakeNpm(root, { version: '9.9.9' }));
    expect(version.status).toBe(1);
    expect(version.out).toContain(`registry version 9.9.9 !== package.json ${VERSION}`);
    const channel = postPublish(root, fakeNpm(root, { latest: '1.0.0' }));
    expect(channel.status).toBe(1);
    expect(channel.out).toContain('dist-tag latest or tarball integrity does not match');
    const integ = postPublish(root, fakeNpm(root, { published: 'sha512-X', local: 'sha512-Y' }));
    expect(integ.status).toBe(1);
    expect(integ.out).toContain('registry sha512-X != local pack sha512-Y');
  });
  // V5-01 #466
  it('the exact artifact bytes and source relationship: the decision binds fingerprint and git head, and a one-byte change breaks the match', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.candidate).toBe(candidateFingerprint(root));
    expect(d.source.gitHead).toBe(git(root, 'rev-parse', 'HEAD'));
    fs.appendFileSync(path.join(root, 'src/a.js'), 'x');
    expect(candidateFingerprint(root)).not.toBe(d.candidate);
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/candidate drift/);
  });
  // V5-01 #467
  it('required review and verification both bind the final candidate: dropping either refuses and no decision is written', () => {
    const root = fixture();
    const built = evidence(root);
    const noReview = guard(root, built.args.slice(0, 2));
    expect(noReview.status).not.toBe(0);
    const noVerify = guard(root, built.args.slice(2));
    expect(noVerify.status).not.toBe(0);
    expect(fs.existsSync(path.join(built.dir, `publish-${VERSION}.json`))).toBe(false);
    expect(guard(root, built.args).status).toBe(0);
    expect(decisionOf(built)).toMatchObject({ candidate: built.fp, review: { verdict: 'APPROVED' }, verified: { result: 'passed' } });
  });
});
