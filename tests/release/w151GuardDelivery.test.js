// @test-size medium
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fixture, evidence, guard, decisionOf, git, VERSION } from './w108DeliveryHarness.js';

let prevHome;
let home;
beforeAll(() => {
  prevHome = process.env.HOME;
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'w151-home-'));
  process.env.HOME = home;
});
afterAll(() => {
  process.env.HOME = prevHome;
  fs.rmSync(home, { recursive: true, force: true });
});

describe('V5-14 publish guard on the exact final candidate', () => {
  // V5-14 #464
  it('the git commit and the tag at HEAD are recorded as the source provenance of the candidate', () => {
    const root = fixture({ commit: true, tag: `v${VERSION}` });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.source).toEqual({ gitHead: git(root, 'rev-parse', 'HEAD'), tags: [`v${VERSION}`] });
  });

  // V5-14 #467
  it('required review and release verification apply to the exact candidate: bytes edited after both are refused', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'edited after review and verify\n');
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/candidate drift/);
    expect(fs.existsSync(path.join(built.dir, `publish-${VERSION}.json`))).toBe(false);
  });

  // V5-14 #467
  it('an APPROVED review of the candidate is required even when verification passed: a rejected verdict is refused', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    const receiptPath = built.args[3];
    const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    receipt.verdict = 'CHANGES-REQUESTED';
    fs.writeFileSync(receiptPath, JSON.stringify(receipt));
    const r = guard(root, built.args);
    expect(r.status).toBe(1);
    expect(r.out).toContain('final delta verdict must be exactly APPROVED');
  });

  // V5-14 #472
  it('publication proceeds only when the prerequisites are satisfied: with all present the decision authorizes npm publish for this version', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    expect(guard(root, built.args.slice(0, 2)).status).not.toBe(0);
    expect(guard(root, built.args).status).toBe(0);
    expect(decisionOf(built)).toMatchObject({ version: VERSION, effect: 'npm publish', candidate: built.fp, channel: 'latest' });
  });

  // V5-14 #446
  it('the decision record keeps the verifier result digest and the observed terminal status', () => {
    const root = fixture({ commit: true });
    const built = evidence(root);
    expect(guard(root, built.args).status).toBe(0);
    const d = decisionOf(built);
    expect(d.verified).toMatchObject({ result: 'passed', exitCode: 0, candidate: built.fp });
    expect(d.verified.resultSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(d.review.nativeReviewMessage).toMatchObject({ host: 'claude-code', layout: 'subagent', observedModel: 'unic-opus-review' });
  });
});
