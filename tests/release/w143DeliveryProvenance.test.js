// @test-size medium
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fixture, evidence, guard, decisionOf, fakeNpm, postPublish, git, VERSION } from './w108DeliveryHarness.js';

let prevHome;
let home;
beforeAll(() => {
  prevHome = process.env.HOME;
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'w143-rel-home-'));
  process.env.HOME = home;
});
afterAll(() => {
  process.env.HOME = prevHome;
  fs.rmSync(home, { recursive: true, force: true });
});

describe('V5-03 final delivery provenance and authority', () => {
  // V5-03 #464
  it('git head and the tag at head are recorded as the source provenance of the candidate and a later commit is not mistaken for it', () => {
    const root = fixture({ commit: true, tag: `v${VERSION}` });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.source.gitHead).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(d.source.tags).toEqual([`v${VERSION}`]);
    expect(d.candidate).toBe(built.fp);
  });

  // V5-03 #464
  it('an untagged commit records its head with no tags', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.source.gitHead).toBe(git(root, 'rev-parse', 'HEAD'));
    expect(d.source.tags).toEqual([]);
  });

  // V5-03 #466
  it('the exact artifact contents are checked: matching registry tarball integrity passes and a mismatch fails with both values named', () => {
    const root = fixture();
    expect(postPublish(root, fakeNpm(root)).status).toBe(0);
    const bad = postPublish(root, fakeNpm(root, { published: 'sha512-REG', local: 'sha512-PACK' }));
    expect(bad.status).toBe(1);
    expect(bad.out).toContain('registry sha512-REG != local pack sha512-PACK');
  });

  // V5-03 #466
  it('a registry version or dist-tag that differs from the candidate fails the final check', () => {
    const root = fixture();
    expect(postPublish(root, fakeNpm(root, { version: '0.0.1' })).status).toBe(1);
    expect(postPublish(root, fakeNpm(root, { latest: '0.0.1' })).status).toBe(1);
  });

  // V5-03 #466
  it('the source relationship is verified: edited bytes after review are refused and no decision is written', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'edited after review\n');
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/drift/);
    expect(fs.existsSync(path.join(built.dir, `publish-${VERSION}.json`))).toBe(false);
  });

  // V5-03 #469
  it('valid authority is reused while the exact action and scope match: same evidence yields the same candidate and receipt binding', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const first = decisionOf(built);
    expect(guard(root, built.args).status).toBe(0);
    const second = decisionOf(built);
    expect(second.candidate).toBe(first.candidate);
    expect(second.review.receiptSha256).toBe(first.review.receiptSha256);
    expect(second.channel).toBe('latest');
  });

  // V5-03 #469
  it('authority is not reused when the recorded scope no longer matches: changed channel is a new decision and changed source is refused', () => {
    const root = fixture();
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    expect(guard(root, built.args, { npm_config_tag: 'next' }).status).toBe(0);
    expect(decisionOf(built).channel).toBe('next');
    fs.writeFileSync(path.join(root, 'src/a.js'), 'drifted\n');
    expect(guard(root, built.args).status).toBe(1);
  });
});
