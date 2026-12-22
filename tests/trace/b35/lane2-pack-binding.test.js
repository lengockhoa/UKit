// @test-size large — honest resource profile: ONE real `npm pack` of the worktree package (cached
// per worker, torn down in afterAll) + a real subprocess drive of the PACKAGED generator entry
// point from the unpacked tarball bytes. Never a source-only read.
//
// b35 lane 2, npm-pack per-slice binding (pool-plan §Lane 2 family shape: "…with npm-pack contents
// binding the slice"). Supporting drive for the lane-2 rows (461 "[Applicable npm delivery] …",
// 469/470/471/452/450 V5-16 release-state singles): the delivery-scope determination mechanism is
// part of the REAL npm delivery — it ships in the package — and the packaged generator, invoked
// from the unpacked published-package bytes, produces the same per-slice candidate-bound record.
// Cases: 2.
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_EVIDENCE, GENERATOR, PUBLISHED_CANDIDATE, PUBLISHED_VERSION, ROOT,
  expectSentenceIdentity, makeTmpTracker,
} from './lane2-helpers.mjs';

const { tmp, teardown } = makeTmpTracker();
afterEach(teardown);

// ---------------------------------------------------------------------------
// One real npm pack per worker process (the b34 p-finalcheck-harness pattern).
// ---------------------------------------------------------------------------
let packCtx = null;
let packPromise = null;

const buildPack = () => {
  const packDir = fs.realpathSync(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-b35-l2-pack-')));
  const out = execFileSync('npm', ['pack', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 240_000, stdio: ['ignore', 'pipe', 'ignore'] });
  const tgz = path.join(packDir, out.trim().split('\n').pop().trim());
  const extractDir = path.join(packDir, 'extract');
  fs.mkdirSync(extractDir);
  execFileSync('tar', ['-xzf', tgz, '-C', extractDir], { timeout: 120_000 });
  const packagedRoot = path.join(extractDir, 'package');
  const packagedFiles = [];
  const walk = (dir, pre = '') => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name), `${pre}${e.name}/`) : [`${pre}${e.name}`]);
  packagedFiles.push(...walk(packagedRoot));
  const packagedGenerator = path.join(packagedRoot, GENERATOR);
  const packagedPkg = JSON.parse(fs.readFileSync(path.join(packagedRoot, 'package.json'), 'utf8'));
  return { packDir, tgz, packagedRoot, packagedFiles, packagedGenerator, packagedPkg };
};

const ensurePackagedCandidate = () => {
  packPromise ??= Promise.resolve().then(() => { packCtx = buildPack(); return packCtx; });
  return packPromise;
};

afterAll(() => {
  if (packCtx?.packDir) fs.rmSync(packCtx.packDir, { recursive: true, force: true });
  packCtx = null;
  packPromise = null;
});

describe('b35 lane 2 — npm-pack contents bind the delivery-scope slice record to the real package', () => {
  it('pack binding: the delivery-scope generator ships in the npm package and the packaged package.json carries the released identity', async () => {
    expectSentenceIdentity('V5-16', '461');
    const { packDir, tgz, packagedFiles, packagedGenerator, packagedPkg } = await ensurePackagedCandidate();
    expect(fs.existsSync(tgz), 'the real npm pack tarball was built').toBe(true);
    expect(packagedFiles, 'the npm package SHIPS the delivery-scope generator (the [Applicable npm delivery] clause)').toContain(GENERATOR);
    expect(fs.existsSync(packagedGenerator), 'the packaged generator exists in the unpacked tarball').toBe(true);
    // the packaged identity matches the repo identity (same candidate bytes, same version)
    const repoPkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(packagedPkg.name, 'the packaged package is @ngockhoale/ukit').toBe('@ngockhoale/ukit');
    expect(packagedPkg.version, 'the packaged version equals the repo version').toBe(repoPkg.version);
    void packDir;
  }, 300_000);

  it('pack binding: the PACKAGED generator, driven as a real subprocess, emits the per-slice candidate-bound record', async () => {
    expectSentenceIdentity('V5-01', '461');
    const { packagedGenerator, packagedPkg } = await ensurePackagedCandidate();
    const out = path.join(tmp('ukit-b35-l2-packdrive-'), 'determination.json');
    const run = spawnSync('node', [packagedGenerator, '--version', PUBLISHED_VERSION, '--candidate', PUBLISHED_CANDIDATE, '--ledger', path.join(ROOT, 'docs/release/v5-trace'), '--out', out], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 });
    expect(run.status, `the packaged generator subprocess exits 0: ${run.stderr || ''}`).toBe(0);
    const record = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(record.schema, 'the packaged record declares the delivery-scope schema').toBe('ukit-delivery-scope-determination/1');
    expect(record.package, 'the packaged record names the npm-delivered package').toBe(packagedPkg.name);
    expect(record.version, 'the packaged record binds the published version').toBe(PUBLISHED_VERSION);
    expect(record.candidate, 'the packaged record binds the published candidate fingerprint').toBe(PUBLISHED_CANDIDATE);
    // per-slice binding: one candidate-bound entry for every V5 workstream slice
    expect(record.slices, 'one entry per V5 workstream slice').toHaveLength(20);
    for (const e of record.slices) {
      expect(e.version, `${e.workstream} entry binds the published version`).toBe(PUBLISHED_VERSION);
      expect(e.candidate, `${e.workstream} entry binds the candidate fingerprint`).toBe(PUBLISHED_CANDIDATE);
      expect(e.evidence.closure, `${e.workstream} entry carries the evidence pointer`).toBe(DEFAULT_EVIDENCE);
      expect(e.evidence.item, `${e.workstream} entry names its slice item`).toBe(`${e.workstream}:461`);
    }
    expect(record.publishGate.required, 'the packaged record keeps publishGate.required = true').toBe(true);
    // the V5-16 release-state slice is bound per-slice (the release-state singles' artifact)
    const entry = record.slices.find((e) => e.workstream === 'V5-16');
    expect(entry, 'the V5-16 release-state slice entry is present').toBeTruthy();
    expect(entry.determination, 'the V5-16 slice is carried forward into the open v5 integration').toBe('carried-forward');
  }, 120_000);
});
