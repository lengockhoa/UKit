// Install-once golden tree for installPipeline-style tests (fast-tests pattern 2).
// The first call per test file runs one real install into a golden dir; later calls
// clone it into the (empty) test dir. A non-empty target dir (the test staged state
// before installing) or a different variant falls back to the real pipeline, so the
// install behaviour under test is never skipped.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { cloneTree } from './fastFixture.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const goldens = new Map();

export function pathConfigFor(root) {
  return {
    projectRoot: root,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(root, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(root, '.claude', 'ukit', '.ukit', 'backups'),
  };
}

async function goldenFor(variant, extra) {
  if (!goldens.has(variant)) {
    goldens.set(variant, (async () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-golden-'));
      const result = await runInstallPipeline({
        packageVersion: '0.1.0-test', pathConfig: pathConfigFor(root), dryRun: false, ...extra,
      });
      return { root, result };
    })());
  }
  return goldens.get(variant);
}

// Returns true when the target was filled from the golden clone, false when the caller must run a real install.
export async function installFromGolden(targetDir, variant = 'default', extra = {}) {
  if (fs.readdirSync(targetDir).length > 0) return false;
  const golden = await goldenFor(variant, extra);
  cloneTree(golden.root, targetDir);
  return true;
}

export function disposeGoldens() {
  for (const p of goldens.values()) p.then(({ root }) => fs.rmSync(root, { recursive: true, force: true }), () => {});
  goldens.clear();
}
