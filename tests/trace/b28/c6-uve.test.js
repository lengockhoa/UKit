// @test-size app-heavy
// b28 lane C: UVE on a real installed project across a real old-to-new update window (v1 -> v2, one install per
// direction). Pre-update evidence receipts survive the upgrade untouched and stay valid under the updated loader;
// shared-auth changes expand the security/integration coverage in evidence; dependency evidence is built
// incrementally where sound and falls back to the broader baseline when required; the essential existing workflows
// still run on the updated copy. Cases: 4
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { openInstalledProject } from '../b27/_installedProject.js';
import { makeProject, universeOf, nativeProvesAll } from '../../helpers/uveFixture.mjs';
import { makeRepo, refresh, query, hits, idx, read } from '../b27/_indexFixture.js';
import { cleanTmp, mkTmp, raceChildren, REPO } from './_c-helpers.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));

let ctx; let fx; let savedHome; let uveV2; let evidenceDirBefore; let receiptBytesBefore; let metaPath;
const okResult = { count: 2, passed: 2, failed: 0, batchComplete: true, batchExit: 0, durationMs: 3 };
const AUTH_TESTS = ['tests/unit.test.js', 'tests/security.test.js', 'tests/integration.test.js'];
const installedUve = async (tag) => import(`${pathToFileURL(path.join(ctx.proj, '.claude', 'ukit', 'index', 'uve.mjs')).href}?b28c6-${tag}`);
const build = (root, changed, provenUnaffected, extra = {}) => uveV2.buildPlan({
  root, universe: universeOf(root), changed, index: fx.index(), lastEnv: null,
  impact: nativeProvesAll(universeOf(root), { provenUnaffected: [...provenUnaffected] }), ...extra,
});
const recordWith = (loader, root, pl, files, runId) => loader.recordEvidence(root, pl, { runId, fileResults: Object.fromEntries(files.map((f) => [f, okResult])) }, files, { index: fx.index() });

beforeAll(async () => {
  ctx = openInstalledProject('ukit-b28-c6-');
  savedHome = process.env.HOME;
  metaPath = path.join(ctx.proj, '.claude/ukit/.ukit/install.json');
  await ctx.install('5.2.71-b28c6a');
  fx = makeProject({
    'src/auth.js': 'export function signToken(u) {\n  return `t-${u}`;\n}\n',
    'src/other.js': 'export const other = 1;\n',
    'tests/unit.test.js': "// unit lane\nimport { signToken } from '../src/auth.js';\n",
    'tests/security.test.js': "// security lane\nimport { signToken } from '../src/auth.js';\n",
    'tests/integration.test.js': "// integration lane\nimport { signToken } from '../src/auth.js';\n",
    'tests/misc.test.js': "import { other } from '../src/other.js';\n",
  });
  // evidence written by the PRE-update installation (v1 loader)
  const uveV1 = await installedUve('v1');
  const planAuth = uveV1.buildPlan({ root: fx.root, universe: universeOf(fx.root), changed: ['src/auth.js'], index: fx.index(), lastEnv: null, impact: nativeProvesAll(universeOf(fx.root), { provenUnaffected: ['tests/misc.test.js'] }) });
  expect(recordWith(uveV1, fx.root, planAuth, AUTH_TESTS, 'r1-pre-update').written).toBe(AUTH_TESTS.length);
  evidenceDirBefore = path.join(fx.root, '.ukit', 'storage', 'uve', 'evidence');
  receiptBytesBefore = Object.fromEntries(fs.readdirSync(evidenceDirBefore).map((n) => [n, fs.readFileSync(path.join(evidenceDirBefore, n), 'utf8')]));
  expect(Object.keys(receiptBytesBefore).length).toBe(AUTH_TESTS.length);
  // the supported update window: v2 over v1 (the user performs no manual cleanup)
  const pkgV2 = path.join(ctx.base, 'pkgV2');
  fs.mkdirSync(pkgV2, { recursive: true });
  for (const item of ['package.json', 'manifests', 'template_project', 'prebuilds', 'bin']) fs.cpSync(path.join(REPO, item), path.join(pkgV2, item), { recursive: true });
  const pkgPath = path.join(pkgV2, 'package.json');
  fs.writeFileSync(pkgPath, JSON.stringify({ ...readJson(pkgPath), version: '5.2.71-b28c6b' }, null, 2));
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await ctx.install('5.2.71-b28c6b');
  } finally { log.mockRestore(); warn.mockRestore(); }
  expect(readJson(metaPath).version).toBe('5.2.71-b28c6b');
  uveV2 = await installedUve('v2'); // the UPDATED loader, cache-busted by query
}, 180000);
afterAll(() => { fx?.cleanup(); ctx?.close(); cleanTmp(); if (savedHome !== undefined) process.env.HOME = savedHome; });

const runInstalled = (script, args, cwd) => {
  const r = execFileSync(process.execPath, [path.join(ctx.proj, '.claude', 'ukit', 'index', script), ...args], { cwd, encoding: 'utf8', timeout: 60000 });
  return r;
};
const runInstalledRouteTask = async (prompt) => raceChildren(path.join(HERE, '_rt-child.mjs'), [
  { cli: path.join(ctx.proj, '.claude', 'ukit', 'index', 'route-task.mjs'), prompt, root: ctx.proj, sessionId: 's-c6' },
]);

describe('b28 lane C: UVE across the update window and the essential workflows', () => {
  it('[UVE:460] the upgraded installation retains UVE functionality with no user-performed manual cleanup: pre-update receipts, planning and the gate all still work', () => {
    // the user did nothing: the receipt bytes on disk are exactly what the pre-update run wrote
    const evidenceDirNow = path.join(fx.root, '.ukit', 'storage', 'uve', 'evidence');
    expect(Object.fromEntries(fs.readdirSync(evidenceDirNow).map((n) => [n, fs.readFileSync(path.join(evidenceDirNow, n), 'utf8')]))).toEqual(receiptBytesBefore);
    const keys = Object.keys(receiptBytesBefore).map((n) => n.replace(/\.json$/, ''));
    for (const key of keys) {
      const rec = uveV2.readEvidence(fx.root, key); // the UPDATED loader validates the pre-update receipts
      expect(rec.ok, `key ${key}: ${JSON.stringify(rec)}`).toBe(true);
      expect(rec.record.receipt.runId).toBe('r1-pre-update');
      expect(uveV2.integrityValid(rec.record)).toBe(true);
    }
    // planning still works on the upgraded copy
    const pl = build(fx.root, ['src/auth.js'], ['tests/misc.test.js']);
    expect(pl.universe).toBe(4);
    expect(() => uveV2.assertInvariant(universeOf(fx.root), pl.files)).not.toThrow();
    // the gate workflow still works: write -> read -> purpose selection
    uveV2.writeGate(fx.root, { seeded: 0, missed: 0, extra: { note: 'b28' } });
    const gate = uveV2.readGate(fx.root);
    expect(gate).toBeTruthy();
    expect(uveV2.gateForPurpose(gate, 'daily')).toBeTruthy();
    expect(uveV2.purposeFromEnv({})).toBe('daily');
    expect(uveV2.purposeFromEnv({ UKIT_RELEASE_VERIFY: '1' })).toBe('release');
  });

  it('[UVE:467] changing the shared authentication logic expands the security and integration coverage in evidence', () => {
    fx.write('src/auth.js', 'export function signToken(u, opts) {\n  return `t2-${u}-${opts?.alg ?? \"hs256\"}`;\n}\n'); // the shared auth logic change itself
    const authPlan = build(fx.root, ['src/auth.js'], ['tests/misc.test.js']);
    expect(authPlan.counts.required).toBe(3); // the auth closure pulls in unit + security + integration
    for (const f of AUTH_TESTS) expect(authPlan.files[f].status).toBe('required');
    expect(authPlan.files['tests/misc.test.js'].status).toBe('unaffected'); // proven by native authority, not the closure
    const otherPlan = build(fx.root, ['src/other.js'], AUTH_TESTS);
    expect(otherPlan.counts.required).toBe(1); // an unrelated change does not expand auth coverage
    expect(otherPlan.files['tests/misc.test.js'].status).toBe('required');
    for (const f of AUTH_TESTS) expect(otherPlan.files[f].status).toBe('unaffected');
    // the expanded coverage lands in evidence: one verified receipt per affected file
    const written = recordWith(uveV2, fx.root, authPlan, AUTH_TESTS, 'r2-auth');
    expect(written.written).toBe(AUTH_TESTS.length);
    const evidenceDirNow = path.join(fx.root, '.ukit', 'storage', 'uve', 'evidence');
    const receiptNames = fs.readdirSync(evidenceDirNow);
    expect(receiptNames.length).toBeGreaterThanOrEqual(AUTH_TESTS.length * 2 - 1); // pre-update receipts + this run's keys
    for (const f of AUTH_TESTS) {
      const rec = uveV2.readEvidence(fx.root, authPlan.files[f].key);
      expect(rec.ok, `${f}: ${JSON.stringify(rec)}`).toBeTruthy(); // security + integration receipts are stored and integrity-valid
      expect(uveV2.integrityValid(rec.record)).toBe(true);
    }
  });

  it('[UVE:749] dependency evidence is built incrementally where sound and the broader baseline execution runs when required', () => {
    // sound: the just-recorded run is reusable evidence — the same inputs resolve to cached, not required
    const again = build(fx.root, ['src/auth.js'], ['tests/misc.test.js']);
    for (const f of AUTH_TESTS) expect(again.files[f].status).toBe('cached');
    expect(again.counts.cached).toBe(3);
    expect(again.counts.unaffected).toBe(1);
    expect(uveV2.assertInvariant(universeOf(fx.root), again.files).cached).toBe(3);
    // uncertain model on an unrecorded universe: nothing is proven — the broader baseline execution is planned
    const bare = makeProject({ 'src/auth.js': 'export const a = 1;\n', 'tests/only.test.js': "import { a } from '../src/auth.js';\n" });
    const bareU = universeOf(bare.root);
    const uncertain = uveV2.buildPlan({ root: bare.root, universe: bareU, changed: ['src/auth.js'], index: bare.index(), lastEnv: null, impact: nativeProvesAll(bareU, { uncertain: true }) });
    expect(uncertain.counts.required).toBe(bareU.length);
    expect(uncertain.counts.unaffected).toBe(0);
    expect(uncertain.authority).toMatch(/conservative|fallback/);
    // no index at all: the whole universe is required
    const noIndex = uveV2.buildPlan({ root: bare.root, universe: bareU, changed: ['src/auth.js'], index: undefined, lastEnv: null, impact: nativeProvesAll(bareU) });
    expect(noIndex.forcedAll?.[0] ?? '').toMatch(/index-unavailable/);
    expect(noIndex.counts.required).toBe(bareU.length);
    bare.cleanup();
  });

  it('[UVE:480] all essential existing UKit workflows remain functional after UVE integration', async () => {
    // classification/guidance workflow
    const routed = await runInstalledRouteTask('Add pagination to the audit table');
    expect(routed[0].body.code).toBe(0);
    expect(routed[0].body.stdout).toContain('summary: task=');
    // index workflows on the installed CLI
    const repo = makeRepo();
    const opts = { indexDir: ctx.installedIndexDir, cwd: ctx.proj };
    expect(refresh(repo, [], opts).status).toBe(0);
    const q = query(repo, 'parseWidget', [], opts);
    expect(q.status).toBe(0);
    expect(hits(q.out)[0]).toBe('src/alpha.js');
    expect(idx(repo, 'meta').schemaVersion).toBeGreaterThan(0);
    expect(read(repo, 'src/alpha.js')).toContain('parseWidget');
    fs.rmSync(repo, { recursive: true, force: true });
    // the UVE gate workflow through test-batches.mjs
    const gateOut = runInstalled('test-batches.mjs', ['uve', 'gate', '--root', fx.root], ctx.proj);
    expect(gateOut).toMatch(/\[uve gate\] (OPEN|CLOSED)/);
    // the mission requirement-extraction workflow
    const req = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import { extractRequirements } from ${JSON.stringify(path.join(ctx.proj, '.claude/ukit/runtime/mission/classify.mjs'))};
      console.log(JSON.stringify(extractRequirements('Never delete the audit log. See src/log.js.')));
    `], { encoding: 'utf8', timeout: 30000 });
    expect(JSON.parse(req.trim().split('\n').pop()).prohibitions).toEqual(['Never delete the audit log']);
  }, 90000);
});
