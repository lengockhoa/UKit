// @test-size large
import { describe, it, expect, afterEach } from 'vitest';
import { fakeCoreLaneShell } from '../helpers/fakeCoreLanes.mjs';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { releaseSteps } from '../../scripts/release/release-steps.mjs';

// Release prerequisite guard (3.4.72): the shipped wiring and real drives. The gate is wired as
// package.json `prepublishOnly` with the shipped dispatcher (repo-only core excluded from the pack),
// an actual `npm publish --dry-run` without prerequisites refuses, the packed artifact loads the real
// verifier, and verify-release persists per-phase native-exit evidence bound to the shared step list
// (release-steps.mjs).
// Fixture-level gate mechanics (verification parsing, candidate binding, receipt verdicts, native
// reviewer provenance, required findings) live in publishGuard.test.js, publishGuardReceipt.test.js,
// publishGuardNativeReview.test.js and publishGuardFindings.test.js.
// Real npm/pack/verifier subprocess drives — slow by nature, hence the large size.

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard-core.mjs');
const DISPATCHER = path.join(PACKAGE_ROOT, 'scripts/release/publish-guard.mjs');
const VERIFIER = path.join(PACKAGE_ROOT, 'scripts/release/verify-release.mjs');
const PKG = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));

const roots = [];
function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-publish-guard-'));
  roots.push(root);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'ukit-fixture', version: '3.4.72' }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src/a.js'), 'original\n');
  execFileSync('git', ['init', '-q', root]);
  execFileSync('git', ['-C', root, 'add', 'package.json', 'src/a.js']);
  return root;
}
afterEach(() => { for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true }); });

const outputOf = (result) => `${result.stdout ?? ''}${result.stderr ?? ''}`;

describe('publish guard wiring (shipped package)', () => {
  it('is wired as package.json prepublishOnly with the shipped dispatcher, shipped steps and repo-only core excluded', () => {
    expect(PKG.scripts.prepublishOnly).toBe('node ./scripts/release/publish-guard.mjs');
    expect(PKG.scripts['release:verify']).toBe('node ./scripts/release/verify-release.mjs');
    expect(PKG.files).toContain('!scripts/release/publish-guard-core.mjs');
    expect(PKG.files).not.toContain('!scripts/release/publish-guard.mjs'); // dispatcher ships
    expect(PKG.files).not.toContain('!scripts/release/release-steps.mjs'); // ships: shipped verifier imports it
    const packagingTest = fs.readFileSync(path.join(PACKAGE_ROOT, 'tests/integration/packageArtifact.test.js'), 'utf8');
    expect(packagingTest.includes(`'!scripts/release/publish-guard-core.mjs'`), 'APPROVED_PACK_EXCLUSIONS must justify the gate core exclusion').toBe(true);
    expect(packagingTest.includes(`'!scripts/release/release-steps.mjs'`), 'release-steps must NOT be an approved exclusion — it ships').toBe(false);
    const guard = fs.readFileSync(GUARD, 'utf8');
    expect(guard).toContain("from './candidate-state.mjs'");
    expect(guard).toContain("from './release-steps.mjs'");
    const verifier = fs.readFileSync(VERIFIER, 'utf8');
    expect(verifier).toContain("from './release-steps.mjs'"); // one shared step definition
    expect(verifier).not.toMatch(/label:\s*'Rendered instructions/); // no duplicated step list
  });
});

describe('prepublishOnly dispatcher (shipped)', () => {
  it('passes through to the gate core in the maintainer repo (usage refusal, no MODULE_NOT_FOUND)', () => {
    const result = spawnSync(process.execPath, [DISPATCHER], {
      cwd: PACKAGE_ROOT, encoding: 'utf8', timeout: 20_000,
      env: { ...process.env, UKIT_RELEASE_VERIFY_RESULT: '', UKIT_RELEASE_REVIEW_RECEIPT: '' },
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(2);
    expect(outputOf(result)).toContain('usage:');
  });

  it('fails closed with a clear refusal in an installed copy where the gate core is absent', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guard-installed-'));
    roots.push(dir);
    fs.mkdirSync(path.join(dir, 'scripts', 'release'), { recursive: true });
    fs.copyFileSync(DISPATCHER, path.join(dir, 'scripts', 'release', 'publish-guard.mjs'));
    const result = spawnSync(process.execPath, [path.join(dir, 'scripts', 'release', 'publish-guard.mjs')], {
      cwd: dir, encoding: 'utf8', timeout: 20_000,
    });
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('maintainer-only');
    expect(outputOf(result)).toContain('REFUSED');
    expect(outputOf(result)).not.toMatch(/MODULE_NOT_FOUND|Cannot find/);
  });
});

describe('wired gate end-to-end (real repo)', () => {
  it('refuses an actual npm publish --dry-run that has no prerequisites', async () => {
    const cacheDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-guard-npm-cache-'));
    try {
      const result = spawnSync('npm', ['publish', '--dry-run', '--cache', cacheDir], {
        cwd: PACKAGE_ROOT, encoding: 'utf8', timeout: 120_000,
        env: { ...process.env, UKIT_RELEASE_VERIFY_RESULT: '', UKIT_RELEASE_REVIEW_RECEIPT: '', npm_config_cache: cacheDir },
      });
      expect(result.status, outputOf(result)).not.toBe(0);
      expect(outputOf(result)).toContain('UKIT_RELEASE_VERIFY_RESULT');
    } finally {
      await fsp.rm(cacheDir, { recursive: true, force: true });
    }
  }, 150_000);

  it('loads the verifier --post-publish from a real packed artifact (no dangling imports, no publication)', async () => {
    const work = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-guard-packed-'));
    try {
      const pack = spawnSync('npm', ['pack', '--json', path.resolve(PACKAGE_ROOT)], {
        cwd: work, encoding: 'utf8', timeout: 120_000,
        env: { ...process.env, npm_config_cache: path.join(work, 'cache') },
      });
      expect(pack.status, pack.stderr).toBe(0);
      const tgz = path.join(work, JSON.parse(pack.stdout)[0].filename);
      fs.mkdirSync(path.join(work, 'x'));
      spawnSync('tar', ['-xzf', tgz, '-C', path.join(work, 'x')]);
      const installedVerifier = path.join(work, 'x', 'package', 'scripts', 'release', 'verify-release.mjs');
      expect(fs.existsSync(installedVerifier)).toBe(true);
      // Registry timeout forces an offline, publication-free run: loading must succeed (imports
      // resolve in the installed layout) and only the registry parity check may fail it.
      const result = spawnSync(process.execPath, [installedVerifier, '--post-publish'], {
        cwd: path.join(work, 'x', 'package'), encoding: 'utf8', timeout: 60_000,
        env: { ...process.env, UKIT_VERIFY_REGISTRY_TIMEOUT_MS: '100', npm_config_cache: path.join(work, 'cache') },
      });
      expect(outputOf(result)).toContain('Registry parity (post-publish)');
      expect(outputOf(result)).not.toMatch(/ERR_MODULE_NOT_FOUND|Cannot find module/);
      expect(result.status).toBe(1); // registry read unavailable offline — the intended failure mode
    } finally {
      await fsp.rm(work, { recursive: true, force: true });
    }
  }, 180_000);
});

describe('verify-release persists per-phase native-exit evidence', () => {
  it('records every official phase with native exit 0 and candidate before/after equal to the run candidate', () => {
    const root = fixture();
    const bin = path.join(root, 'fake-bin');
    fs.mkdirSync(bin);
    for (const name of ['yarn', 'npm']) {
      fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${name === 'yarn' ? `${fakeCoreLaneShell()}\n` : ''}exit 0\n`);
      fs.chmodSync(path.join(bin, name), 0o755);
    }
    const result = spawnSync(process.execPath, [VERIFIER], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    expect(result.status).toBe(0);
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    expect(run.expectedPhases).toBe(releaseSteps.length);
    expect(run.phases).toHaveLength(releaseSteps.length);
    run.phases.forEach((phase, i) => {
      expect(phase.label).toBe(releaseSteps[i].label);
      expect(phase.nativeExitCode).toBe(0);
      expect(phase.signal).toBeNull();
      expect(phase.terminationReason).toBe('native-exit');
      expect(phase.candidateBefore).toBe(run.candidate);
      expect(phase.candidateAfter).toBe(run.candidate);
    });
  });

  it('persists the offending phase with its drifted candidateAfter before refusing on candidate change', () => {
    const root = fixture();
    const bin = path.join(root, 'fake-bin');
    fs.mkdirSync(bin);
    // First phase mutates the candidate, then exits 0 — the run must record that phase
    // (with candidateBefore != candidateAfter) in phases[] before dying on the drift assert.
    fs.writeFileSync(path.join(bin, 'yarn'), '#!/bin/sh\ncase "$*" in *docs:render:check*) printf changed >> src/a.js;; esac\nexit 0\n');
    fs.chmodSync(path.join(bin, 'yarn'), 0o755);
    fs.writeFileSync(path.join(bin, 'npm'), '#!/bin/sh\nexit 0\n');
    fs.chmodSync(path.join(bin, 'npm'), 0o755);
    const result = spawnSync(process.execPath, [VERIFIER], {
      cwd: root, encoding: 'utf8', timeout: 60_000,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    expect(result.status).toBe(1);
    expect(outputOf(result)).toContain('candidate changed');
    const evidence = result.stdout.match(/run evidence ([^\n]+)/)[1];
    roots.push(evidence);
    const run = JSON.parse(fs.readFileSync(path.join(evidence, 'result.json'), 'utf8'));
    // DAG: sibling cheap phases may have finished too; the offending phase (the one that mutated, docs:render:check)
    // must be recorded. Not releaseSteps[0]: whether that sibling saw the drift depends on scheduling/concurrency.
    const mutator = releaseSteps.find((step) => step.args?.includes('docs:render:check'));
    const offending = [...run.phases, ...(run.discardedPhases ?? [])].find((phase) => phase.label === mutator.label);
    expect(offending).toBeTruthy();
    expect(offending.candidateBefore).toBe(run.candidate);
    expect(offending.candidateAfter).not.toBe(run.candidate);
  });
});
