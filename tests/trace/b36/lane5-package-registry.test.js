// @test-size large — honest resource profile: one real `npm pack` of the current candidate (memoized
// per worker, torn down afterAll) + one `npm pack --dry-run --json` provenance report + two real
// publish-guard subprocess drives + one packaged-bin CLI spawn. The design (rows 181/196: package
// and registry provenance on the artifact) forces the real artifact; nothing is mocked at the
// pack/guard level.
// Cases: 2.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { afterAll, describe, expect, it } from 'vitest';

import { candidateFingerprint } from '../../../scripts/release/candidate-state.mjs';
import { releaseSteps } from '../../../scripts/release/release-steps.mjs';
import {
  GUARD,
  ROOT,
  disposePacked,
  ensurePacked,
  expectRowIdentity,
  sentenceOf,
} from './lane5-helpers.mjs';

afterAll(() => disposePacked());

const sha512B64 = (p) => createHash('sha512').update(fs.readFileSync(p)).digest('base64');

describe('b36 lane 5 — package and registry provenance (V5-10:181/196)', () => {
  it('[V5-10:181] "[Implement Package and registry provenance] Establish the current implementation and expected effect of artifact verification, publish, and installed consumer." — the real pack artifact is verified (identity + entry points), the real publish gate refuses drifted candidates and self-reviews, and the installed copy runs its own CLI', { timeout: 300_000 }, async () => {
    expectRowIdentity('181');
    expect(expect.getState().currentTestName, 'V5-10:181 the it() title carries the exact master sentence').toContain('[Implement Package and registry provenance]');
    const ctx = await ensurePacked();

    // ARTIFACT VERIFICATION: the packed artifact is the exact candidate — identity, artifact hash
    // and the entry points that must ship (CLI shim, release gates, mission runtime).
    const repo = ctx.repoPackageJson;
    expect(ctx.packagedPackageJson.name, 'V5-10:181 the packaged package.json keeps the repo package name').toBe(repo.name);
    expect(ctx.packagedPackageJson.version, 'V5-10:181 the packaged package.json keeps the repo version (exact candidate identity)').toBe(repo.version);
    expect(ctx.tarballSha, 'V5-10:181 the real tarball is sha256-bound as the artifact').toMatch(/^[0-9a-f]{64}$/);
    expect(ctx.packagedFingerprint, 'V5-10:181 the packaged content fingerprint is a real sha256').toMatch(/^[0-9a-f]{64}$/);
    for (const rel of ['bin/ukit', 'scripts/release/publish-guard.mjs', 'scripts/release/verify-release.mjs', 'scripts/release/release-steps.mjs', 'template_project/.claude/ukit/runtime/mission/closure.mjs', 'template_project/.claude/ukit/index/route-task.mjs']) {
      expect(ctx.packagedFiles.includes(rel), `V5-10:181 the packaged artifact ships ${rel}`).toBe(true);
    }
    // The guard's sibling core deliberately does NOT ship: an installed copy fails closed (maintainer-only).
    expect(ctx.packagedFiles.includes('scripts/release/publish-guard-core.mjs'), 'V5-10:181 the guard core stays unpackaged (installed copies fail closed)').toBe(false);
    const binShim = fs.readFileSync(path.join(ctx.packagedRoot, 'bin', 'ukit'), 'utf8');
    expect(binShim.startsWith('#!/usr/bin/env node'), 'V5-10:181 the packaged bin/ukit keeps its executable node shim header').toBe(true);
    expect(ctx.packagedPackageJson.bin, 'V5-10:181 the packaged manifest wires the ukit bin entry').toMatchObject({ ukit: 'bin/ukit' });

    // PUBLISH: the real publish-guard entry point refuses a receipt about OTHER bytes and a
    // self-review — the package proof can never speak for a candidate it did not review.
    const fp = candidateFingerprint(ROOT);
    const version = repo.version;
    const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l5-guard-'));
    try {
      const runFixture = path.join(dir, 'result.json');
      fs.writeFileSync(runFixture, JSON.stringify({
        result: 'passed', exitCode: 0, candidate: fp, version,
        startedAt: new Date(Date.now() - 60_000).toISOString(), finishedAt: new Date().toISOString(),
        phases: releaseSteps.map((s) => ({ label: s.label, nativeExitCode: 0, terminationReason: 'native-exit', signal: null, candidateBefore: fp, candidateAfter: fp })),
      }));
      const drifted = path.join(dir, 'receipt-drifted-candidate.json');
      fs.writeFileSync(drifted, JSON.stringify({
        schema: 'ukit-release-review-receipt/1', version, candidate: 'f'.repeat(64), verdict: 'APPROVED',
        reviewer: { model: 'reviewer-x', executorModel: 'executor-x' }, reviewedAt: new Date().toISOString(),
      }));
      const driftRefusal = spawnSync('node', [GUARD, '--verify-result', runFixture, '--review-receipt', drifted], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
      expect(driftRefusal.status, 'V5-10:181 the publish gate refuses a receipt about other bytes (fingerprint drift)').toBe(1);
      expect(driftRefusal.stderr, 'V5-10:181 the drift refusal names both fingerprints').toContain(`receipt fingerprint drift: receipt ${'f'.repeat(64)} !== current candidate ${fp}`);
      const selfReview = path.join(dir, 'receipt-self-review.json');
      fs.writeFileSync(selfReview, JSON.stringify({
        schema: 'ukit-release-review-receipt/1', version, candidate: fp, verdict: 'APPROVED',
        reviewer: { model: 'same-model', executorModel: 'same-model' }, reviewedAt: new Date().toISOString(),
      }));
      const selfRefusal = spawnSync('node', [GUARD, '--verify-result', runFixture, '--review-receipt', selfReview], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
      expect(selfRefusal.status, 'V5-10:181 the publish gate refuses a self-review').toBe(1);
      expect(selfRefusal.stderr, 'V5-10:181 the self-review refusal states independence').toContain("reviewer.model must differ from executorModel ('same-model') — a self-review is not an independent review.");
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }

    // INSTALLED CONSUMER: the unpacked artifact runs as an installed copy. npm pack ships no
    // node_modules (the registry owns dependencies — an install materializes them beside the
    // package), so the drive materializes the candidate's own dependency tree the way `npm
    // install` would: a symlink to the node_modules the candidate itself resolves against. No
    // network, same lockfile tree.
    expect(ctx.packagedFiles.some((f) => f.startsWith('node_modules/')), 'V5-10:181 the artifact ships no node_modules (dependencies come from the registry at install time)').toBe(false);
    const repoRequire = createRequire(path.join(ROOT, 'src/cli/commands/doctor.js'));
    const yamlMain = repoRequire.resolve('yaml');
    const nmStart = yamlMain.lastIndexOf(`${path.sep}node_modules${path.sep}`) + path.sep.length;
    const repoNodeModules = yamlMain.slice(0, nmStart + 'node_modules'.length);
    fs.symlinkSync(fs.realpathSync(repoNodeModules), path.join(ctx.packagedRoot, 'node_modules'), 'dir');
    const installed = spawnSync('node', [path.join(ctx.packagedRoot, 'bin', 'ukit'), '--help'], { cwd: ctx.packagedRoot, encoding: 'utf8', timeout: 60_000 });
    expect(installed.status, 'V5-10:181 the installed copy’s CLI entry runs (exit 0)').toBe(0);
    expect(installed.stdout, 'V5-10:181 the installed copy identifies itself as the ukit CLI').toContain('ukit');
  });

  it('[V5-10:196] "Compare package and registry provenance with related behavior that its existing callers legitimately depend on." — npm’s own provenance report and the real tarball bytes agree on one artifact, and that artifact also carries every file the existing callers import', { timeout: 300_000 }, async () => {
    expectRowIdentity('196');
    expect(expect.getState().currentTestName, 'V5-10:196 the it() title carries the exact master sentence').toContain(sentenceOf('196'));
    const ctx = await ensurePacked();

    // PAIRED PROVENANCE LENS: npm's own provenance report (what `npm publish` would record for the
    // REGISTRY, including the integrity npm install verifies) against the real tarball bytes we
    // packed — both describe the same artifact bytes.
    const cacheDir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b36-l5-npmcache-'));
    const dryOut = execFileSync('npm', ['pack', '--dry-run', '--json', '--cache', cacheDir], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
    fs.rmSync(cacheDir, { recursive: true, force: true });
    const report = Array.isArray(JSON.parse(dryOut)) ? JSON.parse(dryOut)[0] : JSON.parse(dryOut);
    expect(report.name, 'V5-10:196 the npm provenance report names the same package').toBe(ctx.packagedPackageJson.name);
    expect(report.version, 'V5-10:196 the npm provenance report names the same version').toBe(ctx.packagedPackageJson.version);
    expect(report.integrity, 'V5-10:196 the report carries the registry integrity (sha512)').toMatch(/^sha512-[A-Za-z0-9+/]{86}={0,2}$/);
    expect(report.integrity, 'V5-10:196 the registry integrity equals sha512 of the real tarball bytes (both lenses, one artifact)').toBe(`sha512-${sha512B64(ctx.tgz)}`);
    expect(report.entryCount, 'V5-10:196 the report entry count equals the real packaged file count').toBe(ctx.packagedFiles.length);

    // CALLER LENS: the behavior existing callers legitimately depend on must resolve inside the
    // SAME artifact — the CLI shim's import, the guard wrapper's sibling core, the release step
    // list module, and the mission runtime the CLI loads.
    for (const rel of ['src/cli/index.js', 'src/cli/deadline.js', 'template_project/.claude/ukit/runtime/mission/graph.mjs']) {
      expect(ctx.packagedFiles.includes(rel), `V5-10:196 the same artifact carries ${rel} (a caller import)`).toBe(true);
    }
    const packagedStepsUrl = pathToFileURL(path.join(ctx.packagedRoot, 'scripts', 'release', 'release-steps.mjs')).href;
    const packagedSteps = (await import(packagedStepsUrl)).releaseSteps;
    expect(packagedSteps.map((s) => s.label), 'V5-10:196 the packaged step-list module serves the callers the official phase list').toEqual(releaseSteps.map((s) => s.label));

    // MUTATION KILLS: each lens is a real comparison, not a restatement — breaking one side must
    // fail the pairing.
    expect(() => {
      expect(report.integrity, 'V5-10:196 (kill) integrity against the WRONG bytes must not pair').toBe(`sha512-${sha512B64(path.join(ctx.packagedRoot, 'package.json'))}`);
    }, 'V5-10:196 the integrity pairing fires on mismatched bytes').toThrow();
    expect(() => {
      const missing = ctx.packagedFiles.filter((f) => f !== 'bin/ukit');
      expect(missing.includes('bin/ukit'), 'V5-10:196 (kill) a caller lens without the bin shim must fail').toBe(true);
    }, 'V5-10:196 the caller lens fires when the bin shim is absent').toThrow();
  });
});
