// WP-12: native `impact` is live in a fresh install AND after an upgrade (re-install over an
// older project that lacks the native binary), reported as plan.authority.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { prebuildKeyFor } from '../../src/native/prebuilds.js';
import { makeProject, universeOf, BASIC } from '../helpers/uveFixture.mjs';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..', '..');
const hasPrebuild = Boolean(prebuildKeyFor()) && Boolean(await fs.stat(path.join(PACKAGE_ROOT, 'prebuilds', prebuildKeyFor() ?? '-')).catch(() => null));
const dirs = [];
const savedEnv = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
beforeEach(() => { delete process.env.UKIT_NATIVE; delete process.env.UKIT_NATIVE_BIN; });
afterEach(async () => {
  for (const [k, v] of [['UKIT_NATIVE', savedEnv.n], ['UKIT_NATIVE_BIN', savedEnv.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  while (dirs.length) await fs.rm(dirs.pop(), { recursive: true, force: true });
});

const pathConfig = (root) => ({
  projectRoot: root,
  packageRoot: PACKAGE_ROOT,
  templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
  manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
  installMetaPath: path.join(root, '.claude', 'ukit', '.ukit', 'install.json'),
  backupRoot: path.join(root, '.claude', 'ukit', '.ukit', 'backups'),
});
const install = async (root, version) => { await runInstallPipeline({ packageVersion: version, pathConfig: pathConfig(root), dryRun: false }); };

// Drive the INSTALLED uve.mjs (not the repo copy) through cold -> checkpoint -> warm change.
async function authorityOf(root) {
  const base = pathToFileURL(path.join(root, '.claude', 'ukit', 'index')).href;
  const uve = await import(`${base}/uve.mjs`);
  const native = await import(`${base}/lib/native.mjs`);
  native.resetNativeBackendCache();
  const p = makeProject(BASIC);
  dirs.push(p.root);
  const idx = () => ({ ...p.index(), testsMap: universeOf(p.root).map((t) => ({ sourceFile: t, tests: [t] })) });
  const args = { root: p.root, universe: universeOf(p.root), lastEnv: null, semanticEnabled: false };
  const cold = await uve.planWithUve({ ...args, index: idx(), changed: [] });
  if (cold.native?.backend !== 'native') return { authority: cold.authority, reason: cold.native?.reason ?? cold.native?.backend ?? 'no-native-status' };
  await uve.commitImpactCheckpoint(cold);
  p.write('src/leaf.js', 'export const leaf = 2;\n');
  const warm = await uve.planWithUve({ ...args, index: idx(), changed: ['src/leaf.js'] });
  return { authority: warm.authority, reason: warm.native?.reason ?? null };
}

function expectAuthority(res) {
  if (hasPrebuild && process.platform === 'darwin') expect(res.authority).toBe('native-impact');
  else if (hasPrebuild) expect(['native-impact', 'conservative-fallback']).toContain(res.authority);
  else { expect(res.authority).toBe('conservative-fallback'); expect(res.reason).toBeTruthy(); }
  if (res.authority === 'conservative-fallback') expect(res.reason).toBeTruthy();
}

describe('native impact is active after install and after upgrade', { timeout: 120_000 }, () => {
  it('fresh install reports native-impact (or conservative-fallback with a reason)', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-wp12-fresh-'));
    dirs.push(root);
    await install(root, '0.1.0-test');
    expectAuthority(await authorityOf(root));
  });

  it('upgraded project (older install without native binary, then update) reports the same', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-wp12-upg-'));
    dirs.push(root);
    await install(root, '0.1.0-test');
    await fs.rm(path.join(root, '.claude', 'ukit', 'native'), { recursive: true, force: true }); // pre-native install
    await install(root, '0.1.1-test'); // ukit update re-runs the install pipeline
    if (hasPrebuild) await fs.stat(path.join(root, '.claude', 'ukit', 'native', 'manifest.json'));
    expectAuthority(await authorityOf(root));
  });
});
