import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  REQUIRED_PACKAGES,
  materializeSiteClosure,
  cachedTestPythonSite,
} from '../helpers/testPythonSite.mjs';

// Companion coverage for tests/helpers/testPythonSite.mjs (C91-026 blocker A):
// the managed test Python site must stay HOME-independent at runtime and fail
// closed when the source site-packages lacks a required package.

describe('managed test Python site', () => {
  it('materializes a HOME-independent site that imports the full dependency closure', () => {
    const pySite = cachedTestPythonSite();

    expect(pySite.env.PYTHONPATH).toBeTruthy();
    expect(pySite.managedDir.startsWith(os.tmpdir() + path.sep)).toBe(true);

    const realHome = process.env.UKIT_TEST_REAL_HOME || os.homedir();
    expect(pySite.managedDir.startsWith(realHome + path.sep)).toBe(false);

    const manifest = JSON.parse(fs.readFileSync(path.join(pySite.managedDir, 'manifest.json'), 'utf8'));
    for (const pkg of REQUIRED_PACKAGES) {
      expect(manifest.versions[pkg.distName]).toBeTruthy();
    }

    // The same probe verifyManagedSite runs, now against the vitest-isolated
    // HOME: children must import Pillow + python-pptx without the real home.
    const res = spawnSync(pySite.python, ['-c', 'from PIL import Image, ImageDraw, ImageFont; import pptx, lxml'], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, ...pySite.env },
    });
    expect(res.status, res.stderr).toBe(0);
  });

  it('fails closed when the source site-packages is missing a required package', () => {
    const emptySource = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-pysite-empty-'));
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-pysite-target-'));
    try {
      expect(() =>
        materializeSiteClosure({
          python: process.env.UKIT_TEST_PYTHON || 'python3',
          env: process.env,
          sourceDir: emptySource,
          managedDir: target,
          versions: Object.fromEntries(REQUIRED_PACKAGES.map((pkg) => [pkg.distName, '0.0.0-test'])),
        }),
      ).toThrow(/missing 'PIL'/);
    } finally {
      fs.rmSync(emptySource, { recursive: true, force: true });
      fs.rmSync(target, { recursive: true, force: true });
    }
  });
});
