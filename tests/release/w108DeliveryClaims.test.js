// @test-size medium
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, evidence, guard, decisionOf, fakeNpm, postPublish, git, VERSION } from './w108DeliveryHarness.js';

describe('V5-05 final delivery provenance, exact candidate and authority reuse', () => {
  // V5-05 #464
  it('git commit and tag at HEAD become the source provenance of the actual candidate', () => {
    const root = fixture({ commit: true, tag: `v${VERSION}` });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.source.gitHead).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(d.source.tags).toEqual([`v${VERSION}`]);
  });

  // V5-05 #466
  it('the exact artifact is verified against the registry and a tarball mismatch fails the final check', () => {
    const root = fixture();
    expect(postPublish(root, fakeNpm(root)).status).toBe(0);
    const bad = postPublish(root, fakeNpm(root, { published: 'sha512-X', local: 'sha512-Y' }));
    expect(bad.status).toBe(1);
    expect(bad.out).toContain('registry sha512-X != local pack sha512-Y');
  });

  // V5-05 #466
  it('the source relationship is bound: the decision candidate equals the checkout fingerprint', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    expect(decisionOf(built).candidate).toBe(built.fp);
  });

  // V5-05 #467
  it('review and release verification both apply to the exact final candidate; changed bytes are refused', () => {
    const root = fixture();
    const built = evidence(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'changed after review\n');
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/drift/);
    expect(fs.existsSync(path.join(built.dir, `publish-${VERSION}.json`))).toBe(false);
  });

  // V5-05 #467
  it('release verification alone is not enough: the review receipt is required', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args.slice(0, 2)).status).not.toBe(0);
  });

  // V5-05 #469
  it('existing valid authority is reused: the same evidence authorizes the same action again', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const first = decisionOf(built);
    expect(guard(root, built.args).status).toBe(0);
    const second = decisionOf(built);
    expect(second.candidate).toBe(first.candidate);
    expect(second.review.receiptSha256).toBe(first.review.receiptSha256);
  });

  // V5-05 #471
  it('a changed source invalidates earlier proof and authority', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'edited later\n');
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/drift/);
  });

  // V5-05 #471
  it('a changed intended channel is recorded as a new decision rather than reusing the latest one', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    expect(decisionOf(built).channel).toBe('latest');
    expect(guard(root, built.args, { npm_config_tag: 'next' }).status).toBe(0);
    expect(decisionOf(built).channel).toBe('next');
  });

  // V5-05 #494
  it('the recorded decision states the exact final candidate and the verified phase scope', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.candidate).toBe(built.fp);
    expect(d.verified.candidate).toBe(built.fp);
    expect(d.verified.phases).toBeGreaterThan(0);
  });

  // V5-05 #496
  it('the post-publish report states version, channel and integrity of the real delivery', () => {
    const root = fixture();
    const r = postPublish(root, fakeNpm(root));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('integrity      = match');
    expect(r.out).toContain(VERSION);
  });
});
