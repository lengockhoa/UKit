// @test-size medium — honest resource profile: one real git fixture project with per-leg working
// tree mutations and commits (evidence.mjs candidate/hashes/env staleness), plus one bound graph
// record. No spawns beyond git in the temp root.
// Cases: 1.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { candidateOf, evidenceStale, staleFiles } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import { bindFiles } from '../../../template_project/.claude/ukit/runtime/mission/evidence.mjs';
import {
  expectRowIdentity,
  makeGitProject,
  makeTmpTracker,
  sentenceOf,
} from './lane5-helpers.mjs';

const tracker = makeTmpTracker();
afterAll(() => tracker.teardown());

describe('b36 lane 5 — candidate drift and scope (V5-10:101)', () => {
  it('[V5-10:101] "[Implement Candidate drift and scope] Establish the current implementation and expected effect of source, dirty inputs, configuration, and dependency impact." — per-file hashes name the drifted source, dirty inputs and moved HEAD change the candidate, a changed environment goes stale, and a committed diff stays current', { timeout: 30_000 }, async () => {
    expectRowIdentity('101');
    expect(expect.getState().currentTestName, 'V5-10:101 the it() title carries the exact master sentence').toContain('[Implement Candidate drift and scope]');
    const { root, git } = makeGitProject(tracker, 'drift');
    const evBase = { kind: 'test', ref: 'vitest run tests/a.test.js', runBound: { exitCode: 0, via: 'run', ts: 1 } };

    // SOURCE: hashes are bound at record time (bindFiles); editing a tracked file makes exactly
    // that file stale — staleFiles names it and evidenceStale reports it, not the sibling.
    const bound = { ...evBase, files: ['src/a.js', 'README.md'], ...bindFiles(root, ['src/a.js', 'README.md']) };
    expect(staleFiles(root, bound), 'V5-10:101 the fresh bound record has no stale files').toEqual([]);
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 2;\n');
    expect(staleFiles(root, bound), 'V5-10:101 the drifted source file is named by staleFiles').toEqual(['src/a.js']);
    expect(evidenceStale(root, bound), 'V5-10:101 source drift makes the evidence stale with the exact file').toEqual({ files: ['src/a.js'] });
    // Per-file hashes are authoritative: even with the file edited BACK to the recorded bytes the
    // record is current again (the hash decides, not the candidate around it).
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 1;\n');
    expect(evidenceStale(root, bound), 'V5-10:101 restored source bytes make the hashed record current again').toBeNull();

    // DIRTY INPUTS: an unhashed record binds the candidate (head + dirtySha); touching the working
    // tree changes dirtySha and the record goes stale as candidate-changed.
    const cand = candidateOf(root);
    const candEv = { ...evBase, candidate: cand };
    fs.writeFileSync(path.join(root, 'src/a.js'), 'export const a = 3;\n');
    const now = candidateOf(root);
    expect(now.dirtySha, 'V5-10:101 the dirty input changes the candidate dirty sha').not.toBe(cand.dirtySha);
    expect(evidenceStale(root, candEv, now), 'V5-10:101 dirty-input drift marks the unhashed record candidate-changed').toEqual({ reason: 'candidate-changed', files: [] });

    // COMMIT CASE: the same verified diff, committed, is NOT stale — git diff against the recorded
    // HEAD still reproduces the recorded dirty sha (the verified content did not change).
    const dirtyEv = { ...evBase, candidate: candidateOf(root) }; // dirty tree recorded
    git(['add', '-A']);
    git(['commit', '-qm', 'apply the verified diff']);
    const committed = candidateOf(root);
    expect(committed.head, 'V5-10:101 the commit moves HEAD').not.toBe(dirtyEv.candidate.head);
    expect(evidenceStale(root, dirtyEv, committed), 'V5-10:101 the committed verified diff stays current (commit-case rule)').toBeNull();

    // DEPENDENCY IMPACT: a committed dependency bump moves HEAD for a record whose diff was NOT the
    // committed one — that record cannot prove the new candidate and goes candidate-changed.
    const beforeBump = { ...evBase, candidate: candidateOf(root) };
    fs.writeFileSync(path.join(root, 'package.json'), '{\n  "name": "drift-fixture",\n  "dependencies": { "left-pad": "2.0.0" }\n}\n');
    git(['add', '-A']);
    git(['commit', '-qm', 'bump dependency']);
    expect(evidenceStale(root, beforeBump, candidateOf(root)), 'V5-10:101 a dependency commit that is not the verified diff leaves the old record candidate-changed').toEqual({ reason: 'candidate-changed', files: [] });

    // CONFIGURATION: the recorded environment stamp (platform/arch/node) decides currentness
    // independently of files and candidate.
    const envEv = { ...evBase, env: { platform: 'sunos', arch: process.arch } };
    expect(evidenceStale(root, envEv), 'V5-10:101 a recorded environment that no longer matches goes environment-changed').toEqual({ reason: 'environment-changed', files: [] });
    const envOk = { ...evBase, env: { platform: process.platform, arch: process.arch } };
    expect(evidenceStale(root, envOk), 'V5-10:101 the matching environment stamp stays current').toBeNull();
  });
});
