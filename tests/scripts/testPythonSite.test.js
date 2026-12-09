import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import {
  IMPORT_PROBE,
  READY_MARKER,
  cachedTestPythonSite,
  findBasePython,
  requirementsDigest,
  resolveTestPythonSite,
  venvPython,
} from '../helpers/testPythonSite.mjs';

const execFileAsync = promisify(execFile);

// Companion coverage for the provisioned test venv (C91-026): resolution is
// read-only (never installs), independent of the developer HOME, and fails
// closed with setup instructions.

describe('provisioned test Python venv', () => {
  it('runs the venv interpreter and imports the full closure under the isolated HOME', () => {
    const site = cachedTestPythonSite();
    expect(site.python).toBe(venvPython(site.venvDir));
    // The venv lives in the real tmpdir (not the per-run tmpdir vitest globalSetup redirects to and deletes).
    expect(site.venvDir.startsWith((process.env.UKIT_REAL_TMPDIR || os.tmpdir()) + path.sep)).toBe(true);
    expect(site.marker.requirements).toBe(requirementsDigest());

    return execFileAsync(site.python, ['-I', '-c', `${IMPORT_PROBE}; import sys; print(sys.prefix)`], {
      env: process.env,
    }).then(({ stdout }) => {
      expect(fs.realpathSync(stdout.trim())).toBe(fs.realpathSync(site.venvDir));
    });
  });

  it('never resolves packages from the developer home / user site', async () => {
    const site = cachedTestPythonSite();
    const { stdout } = await execFileAsync(
      site.python,
      ['-c', 'import PIL, sys, site; print(PIL.__file__); print(site.ENABLE_USER_SITE)'],
      { env: process.env },
    );
    const [pilFile] = stdout.trim().split(/\r?\n/);
    expect(fs.realpathSync(pilFile).startsWith(fs.realpathSync(site.venvDir) + path.sep)).toBe(true);
    expect(pilFile.startsWith(process.env.UKIT_TEST_REAL_HOME + path.sep)).toBe(false);
  });

  it('two child processes share the same environment concurrently without interference', async () => {
    const site = cachedTestPythonSite();
    const run = () =>
      execFileAsync(site.python, ['-I', '-c', `${IMPORT_PROBE}; print('ok')`], { env: process.env });
    const results = await Promise.all([run(), run(), run(), run()]);
    expect(results.map((r) => r.stdout.trim())).toEqual(['ok', 'ok', 'ok', 'ok']);
  });

  it('fails closed with setup instructions when the venv is not provisioned', () => {
    const missing = path.join(os.tmpdir(), `ukit-test-venv-missing-${process.pid}-${Date.now()}`);
    expect(() => resolveTestPythonSite({ env: { ...process.env, UKIT_TEST_VENV: missing } })).toThrow(
      /missing or stale.*yarn test:python:setup/s,
    );
    expect(fs.existsSync(missing)).toBe(false); // resolution never creates or installs anything
  });

  it('fails closed when the venv exists but a dependency is missing (broken install)', () => {
    const fake = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-venv-broken-'));
    try {
      // Ready marker claims success, but the interpreter has no packages: bare python.
      const base = findBasePython();
      fs.writeFileSync(path.join(fake, READY_MARKER), JSON.stringify({ requirements: requirementsDigest() }));
      const interp = venvPython(fake);
      fs.mkdirSync(path.dirname(interp), { recursive: true });
      const exe = spawnSync(base.cmd, [...base.args, '-c', 'import sys;print(sys.executable)'], {
        encoding: 'utf8',
      }).stdout.trim();
      fs.symlinkSync(fs.realpathSync(exe), interp);
      // Make it a real isolated venv: without pyvenv.cfg a base interpreter that has the packages in its own
      // site-packages (e.g. Homebrew python with lxml/Pillow installed) would pass the probe.
      fs.writeFileSync(path.join(fake, 'pyvenv.cfg'), `home = ${path.dirname(fs.realpathSync(exe))}\ninclude-system-site-packages = false\n`);
      expect(() => resolveTestPythonSite({ env: { ...process.env, UKIT_TEST_VENV: fake } })).toThrow(
        /failed the import probe.*yarn test:python:setup/s,
      );
    } finally {
      fs.rmSync(fake, { recursive: true, force: true });
    }
  });
});
