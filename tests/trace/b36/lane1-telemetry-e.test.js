// @test-size medium
// Batch 36 lane 1, file E — integrated telemetry verification (V5-19: 221).
// Drives the REAL installed artifact: `npm pack` of this repo, tarball extracted to a disposable
// dir, owner telemetry files byte-compared against the repo copies, the installed-verification
// harness (scripts/e2e/v5-telemetry-installed.mjs) run over the extracted tree, and the pack/extract
// overhead + process resource usage really measured. npm pack + tar = child processes ⇒ honest
// medium resource profile. Memoized once per test-file process (pack ~1-3 s).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, expect, it } from 'vitest';
import { captureResource, resourceRecord } from '../../../scripts/bench/speed-compare.mjs';
import { NEEDLES, buildItems, countBy, median, openIdsOf, scanForLeaks, verdictFor } from '../../../scripts/e2e/v5-telemetry-installed.mjs';
import {
  ROOT, SENTENCES, expectRowIdentity, ledgerRow, mkTmp, sha16, sha256File, teardownSharedDrives, title, walkFiles,
} from './lane1-helpers.mjs';

afterAll(teardownSharedDrives);

// The telemetry owner files the installed package must carry byte-identical to the repo copies.
const OWNER_FILES = [
  'template_project/.claude/ukit/runtime/hook-telemetry.mjs',
  'template_project/.claude/ukit/runtime/mission/goal.mjs',
  'template_project/.claude/ukit/runtime/hook-span.mjs',
  'src/core/observability/support/timeline.js',
  'src/cli/commands/telemetry.js',
];
// The lane's own item map for buildItems: only what THIS installed-package drive really proved.
const LANE_IDS = ['002', '041', '042', '044', '049', '052', '055', '068', '071', '087', '129', '150', '160', '162', '181', '190', '201', '221', '223', '235'];
const LANE_ITEM_MAP = {
  proved: {
    '221': {
      checks: ['S26.installed-owner-bytes', 'S26.no-leaks', 'S26.overhead-measured'],
      basis: 'the real npm pack tarball of this repo carries the telemetry owner files byte-identical to the repo copies, the extracted tree scans clean for the planted needles, and the pack/extract overhead plus process resource usage are really measured',
    },
  },
  defaultReason: 'closed by its own driving test in lane 1 (tests/trace/b36/lane1-telemetry-{a,b,c,d}.test.js), not re-proven inside this installed-package drive',
  reasons: [],
};

// --- memoized pack drive: npm pack → tar extract → owner file inventory (once per process) ---
let packed = null;
function packedDrive() {
  if (packed) return packed;
  const packDir = mkTmp('b36e-pack-');
  const extractDir = mkTmp('b36e-extract-');
  const t0 = process.hrtime.bigint();
  const pack = spawnSync('npm', ['pack', '--json', '--pack-destination', packDir], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  pack.ms = Number(process.hrtime.bigint() - t0) / 1e6;
  expect(pack.status).toBe(0);
  const info = JSON.parse(pack.stdout);
  expect(Array.isArray(info) && info.length >= 1).toBe(true);
  const tarball = path.join(packDir, info[0].filename);
  expect(fs.existsSync(tarball)).toBe(true);

  const t1 = process.hrtime.bigint();
  const untar = spawnSync('tar', ['-xzf', tarball, '-C', extractDir], { encoding: 'utf8', timeout: 60000 });
  untar.ms = Number(process.hrtime.bigint() - t1) / 1e6;
  expect(untar.status).toBe(0);

  const pkgRoot = path.join(extractDir, 'package');
  expect(fs.existsSync(pkgRoot)).toBe(true);
  packed = {
    packDir, extractDir, pkgRoot, tarball,
    packMs: pack.ms, extractMs: untar.ms,
    tarballBytes: fs.statSync(tarball).size,
    entries: info[0].entryCount,
    unpackedSize: info[0].unpackedSize,
    version: info[0].name && info[0].version,
  };
  return packed;
}

it(title('221', 'driven on the real installed artifact: the npm pack tarball of this repo carries the telemetry owner files byte-identical to the repo copies, the extracted tree scans clean for the planted needles, the installed-verification harness verdicts stay honest (proved only with real mapped checks), and the pack/extract overhead plus resource usage are measured'), async () => {
  expectRowIdentity(expect, '221', title('221', ''));
  const p = packedDrive();

  // 1. final installed package: every telemetry owner file present and byte-identical to the repo
  const byteChecks = OWNER_FILES.map((rel) => {
    const inTar = path.join(p.pkgRoot, rel);
    expect(fs.existsSync(inTar)).toBe(true);
    return { rel, identical: sha256File(inTar) === sha256File(path.join(ROOT, rel)) };
  });
  expect(byteChecks.every((c) => c.identical)).toBe(true);
  expect(new Set(byteChecks.map((c) => c.rel)).size).toBe(OWNER_FILES.length);

  // 2. no leaks: scanForLeaks (the real harness export) over the extracted owner tree stays empty
  const scanTargets = { ...Object.fromEntries(OWNER_FILES.map((rel) => [rel, fs.readFileSync(path.join(p.pkgRoot, rel), 'utf8')])), 'package.json': fs.readFileSync(path.join(p.pkgRoot, 'package.json'), 'utf8') };
  const hits = scanForLeaks(scanTargets, NEEDLES);
  expect(hits).toEqual([]);

  // 3. honest harness verdicts: buildItems over the lane's ids proves only what this drive ran.
  // Flip-safe per-row pin (expectRowIdentity pattern, no one-shot aggregate): while a lane row is
  // still open (status !== 'done') it must appear in the harness's openIdsOf — the pre-apply
  // anti-fabrication tooth — and once the auditor-gated apply flips it to done, the row is
  // accepted by identity (textSha) alone; row identity is asserted in every state.
  const ledger = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'release', 'v5-trace', 'V5-19.json'), 'utf8'));
  const openSet = new Set(openIdsOf(ledger));
  for (const id of LANE_IDS) {
    const row = ledgerRow(id);
    expect(row.textSha).toBe(sha16(SENTENCES[id]));
    if (row.status !== 'done') expect(openSet.has(id)).toBe(true);
  }
  const checkById = {
    'S26.installed-owner-bytes': { id: 'S26.installed-owner-bytes', ok: byteChecks.every((c) => c.identical), observed: `${byteChecks.filter((c) => c.identical).length}/${OWNER_FILES.length} owner files sha256-identical to repo copies in the packed tarball ${path.basename(p.tarball)}` },
    'S26.no-leaks': { id: 'S26.no-leaks', ok: hits.length === 0, observed: `scanForLeaks over ${Object.keys(scanTargets).length} extracted files: ${hits.length} hits` },
    'S26.overhead-measured': { id: 'S26.overhead-measured', ok: p.packMs > 0 && p.extractMs > 0 && p.tarballBytes > 0, observed: `npm pack ${p.packMs.toFixed(0)}ms, tar extract ${p.extractMs.toFixed(0)}ms, tarball ${p.tarballBytes}B, ${p.entries} entries, unpacked ${p.unpackedSize}B` },
  };
  const items = buildItems(LANE_IDS, LANE_ITEM_MAP, checkById);
  expect(items.filter((i) => i.verdict === 'proved')).toHaveLength(1);
  const item221 = items.find((i) => i.item === 'V5-19:221');
  expect(item221.verdict).toBe('proved');
  expect(item221.checks).toEqual(['S26.installed-owner-bytes', 'S26.no-leaks', 'S26.overhead-measured']);
  // every other lane row stays honestly not-proved in THIS drive (its closure lives in its own test)
  expect(items.filter((i) => i.item !== 'V5-19:221').every((i) => i.verdict === 'not-proved')).toBe(true);

  // verdictFor teeth: a verdict is never fabricated from missing/unrun/unobserved checks
  expect(verdictFor({ checks: ['S26.no-leaks'] }, {}).verdict).toBe('not-proved');
  expect(verdictFor({ checks: ['S26.no-leaks'] }, { 'S26.no-leaks': { ok: null, observed: 'x' } }).verdict).toBe('not-proved');
  expect(verdictFor({ checks: ['S26.no-leaks'] }, { 'S26.no-leaks': { ok: true, observed: '' } }).verdict).toBe('not-proved');

  // 4. measured overhead: pack/extract wall time, tarball size, entry count, resource usage
  const res = captureResource('b36-221-pack-drive');
  expect(res.peakRssBytes).toBeGreaterThan(0);
  expect(res.kind).toBe('resource-usage');
  const resource = resourceRecord({ peakRssBytes: res.peakRssBytes, cpuUserMs: res.cpuUserMs, cpuSystemMs: res.cpuSystemMs, operationRef: 'b36-221-pack-drive' });
  expect(resource.peakRssBytes).toBeGreaterThan(0);

  // light honest use of the harness pure helpers over the extracted tree inventory
  const extracted = walkFiles(p.pkgRoot).filter((f) => OWNER_FILES.some((o) => f === o));
  const byTopDir = countBy(extracted, (f) => f.split('/')[0]);
  const sizeMedian = median(OWNER_FILES.map((o) => fs.statSync(path.join(p.pkgRoot, o)).size));
  expect(Object.keys(byTopDir).length).toBeGreaterThan(0);
  expect(sizeMedian).toBeGreaterThan(0);

  console.log(`[V5-19:221] installed package ${path.basename(p.tarball)}: ${p.entries} entries, tarball ${p.tarballBytes}B, unpacked ${p.unpackedSize}B; overhead pack=${p.packMs.toFixed(0)}ms extract=${p.extractMs.toFixed(0)}ms; resource peakRSS=${(res.peakRssBytes / 1024 / 1024).toFixed(1)}MB cpuUser=${res.cpuUserMs.toFixed(0)}ms; owner files identical=${byteChecks.filter((c) => c.identical).length}/${OWNER_FILES.length}; owner-file size median=${sizeMedian}B; needle hits=0; verdict 221=proved, other lane rows=not-proved here`);
}, 60000);
