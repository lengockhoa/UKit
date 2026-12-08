import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Test-only Python environment for template-script tests (C91-026).
//
// P0 HOME isolation hides the developer's Python user site from spawned
// children, and that user site is not a legitimate dependency source anyway.
// Dependencies come from a standard venv provisioned from the pinned,
// hash-locked tests/python/requirements-test.txt via an EXPLICIT command
// (`yarn test:python:setup`). Test runs never install anything: they resolve
// the already-provisioned venv, probe it, and fail closed with instructions.
// The venv dir is content-addressed (requirements + OS + CPU + Python ABI),
// so it is never rewritten or deleted while tests use it.

export const REQUIREMENTS_FILE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../python/requirements-test.txt',
);
export const IMPORT_PROBE =
  'from PIL import Image, ImageDraw, ImageFont; import pptx, lxml, xlsxwriter, typing_extensions';
export const READY_MARKER = '.ukit-test-venv-ready.json';

// Interpreter discovery that is not POSIX-only: explicit override first, then
// python3 / python, then the Windows `py -3` launcher.
export function findBasePython({ env = process.env } = {}) {
  const candidates = env.UKIT_TEST_PYTHON
    ? [{ cmd: env.UKIT_TEST_PYTHON, args: [] }]
    : [
        { cmd: 'python3', args: [] },
        { cmd: 'python', args: [] },
        { cmd: 'py', args: ['-3'] },
      ];
  for (const candidate of candidates) {
    const res = spawnSync(
      candidate.cmd,
      [...candidate.args, '-c', 'import sys,platform;print(sys.version_info[0],sys.version_info[1],platform.machine(),sys.platform)'],
      { encoding: 'utf8', timeout: 15_000 },
    );
    if (res.status === 0) {
      const [major, minor, machine, platform] = res.stdout.trim().split(/\s+/);
      return { ...candidate, abi: `py${major}${minor}-${platform}-${machine}` };
    }
  }
  throw new Error(
    '[ukit:test-python] no usable Python found (tried UKIT_TEST_PYTHON, python3, python, py -3). ' +
      'Install Python 3.9+ or set UKIT_TEST_PYTHON.',
  );
}

export function requirementsDigest() {
  return crypto.createHash('sha256').update(fs.readFileSync(REQUIREMENTS_FILE)).digest('hex');
}

export function venvPython(venvDir, platform = process.platform) {
  return platform === 'win32'
    ? path.win32.join(venvDir, 'Scripts', 'python.exe')
    : path.posix.join(venvDir, 'bin', 'python');
}

export function venvDirFor(base, { env = process.env } = {}) {
  if (env.UKIT_TEST_VENV) return path.resolve(env.UKIT_TEST_VENV);
  // The venv is a persistent cache: resolve it from the real tmpdir, not the per-run tmpdir that vitest
  // globalSetup redirects to (and deletes after the run).
  return path.join(env.UKIT_REAL_TMPDIR || os.tmpdir(), `ukit-test-venv-${base.abi}-${requirementsDigest().slice(0, 12)}`);
}

export function setupHint(venvDir) {
  return `Run \`yarn test:python:setup\` once (explicit, wheel-only, hash-verified install into ${venvDir}).`;
}

export function resolveTestPythonSite({ env = process.env } = {}) {
  const base = findBasePython({ env });
  const venvDir = venvDirFor(base, { env });
  const markerPath = path.join(venvDir, READY_MARKER);
  let marker = null;
  try {
    marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
  } catch {
    // not provisioned
  }
  if (!marker || marker.requirements !== requirementsDigest()) {
    throw new Error(
      `[ukit:test-python] test venv is missing or stale at ${venvDir}. ${setupHint(venvDir)}`,
    );
  }
  const python = venvPython(venvDir);
  if (!fs.existsSync(python)) {
    throw new Error(`[ukit:test-python] venv interpreter ${python} not found. ${setupHint(venvDir)}`);
  }
  // Probe in a throwaway HOME so a pass cannot come from the developer's user site.
  const probeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-py-home-'));
  try {
    const res = spawnSync(python, ['-I', '-c', IMPORT_PROBE], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...env, HOME: probeHome, USERPROFILE: probeHome },
    });
    if (res.status !== 0 || res.error) {
      throw new Error(
        `[ukit:test-python] venv at ${venvDir} failed the import probe: ` +
          `${(res.stderr || res.error?.message || '').slice(-400)}. ${setupHint(venvDir)}`,
      );
    }
  } finally {
    fs.rmSync(probeHome, { recursive: true, force: true });
  }
  return { python, venvDir, marker, env: {} };
}

let cached;
export function cachedTestPythonSite(options) {
  if (!cached) cached = resolveTestPythonSite(options);
  return cached;
}
