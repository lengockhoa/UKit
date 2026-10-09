import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';

// P0 HOME isolation redirects every vitest worker's HOME, which hides the
// developer's Python user site-packages (~Library/Python/...). Tests that
// spawn tracked template scripts importing Pillow/python-pptx (C91-026)
// then fail with ModuleNotFoundError even though the machine has the deps.
//
// Fix is test-infrastructure only: materialize the needed packages ONCE into
// a managed site dir under os.tmpdir() and expose it to spawned children via
// PYTHONPATH. The managed copy is keyed by interpreter + package versions,
// HOME-independent at runtime (children keep the isolated HOME), and fails
// closed with a descriptive error when the deps cannot be resolved. PYTHONPATH
// never points at the real user site — only at the managed copy.

export const REQUIRED_PACKAGES = [
  {
    distName: 'Pillow',
    entries: ['PIL'],
    distInfoPrefix: 'pillow-',
    importProbe: 'from PIL import Image, ImageDraw, ImageFont',
  },
  {
    distName: 'python-pptx',
    entries: ['pptx'],
    distInfoPrefix: 'python_pptx-',
    importProbe: 'import pptx',
  },
  {
    distName: 'lxml',
    entries: ['lxml'],
    distInfoPrefix: 'lxml-',
    importProbe: 'import lxml',
  },
  {
    distName: 'typing_extensions',
    entries: ['typing_extensions.py'],
    distInfoPrefix: 'typing_extensions-',
    importProbe: 'import typing_extensions',
  },
  {
    distName: 'XlsxWriter',
    entries: ['xlsxwriter'],
    distInfoPrefix: 'xlsxwriter-',
    importProbe: 'import xlsxwriter',
  },
];

function runPython(python, args, env) {
  return execFileSync(python, args, { env, encoding: 'utf8' }).trim();
}

function pythonRuntimeId(python, env) {
  const version = runPython(python, ['-c', 'import platform; print(platform.python_version())'], env);
  return version.split('.').slice(0, 2).join('.');
}

function probeInstalledVersions(python, env) {
  const distNames = REQUIRED_PACKAGES.map((pkg) => pkg.distName);
  let out;
  try {
    out = runPython(
      python,
      [
        '-c',
        `from importlib.metadata import version\nfor name in ${JSON.stringify(distNames)}:\n    try:\n        print(name + '=' + version(name))\n    except Exception:\n        print(name + '=')`,
      ],
      env,
    );
  } catch (err) {
    throw new Error(
      `[ukit:test-python-site] cannot probe installed Python packages via ${python}: ${err.message}`,
    );
  }
  const versions = {};
  for (const line of out.split('\n')) {
    const [name, version] = line.split('=');
    versions[name] = version || '';
  }
  const missing = distNames.filter((name) => !versions[name]);
  if (missing.length > 0) {
    throw new Error(
      `[ukit:test-python-site] ${python} is missing required packages: ${missing.join(', ')}. ` +
        'Install them into the interpreter this repo tests with, or point UKIT_TEST_PYTHON at one that has them.',
    );
  }
  return versions;
}

function copyEntry(sourceDir, managedDir, entry) {
  const from = path.join(sourceDir, entry);
  if (!fs.existsSync(from)) {
    throw new Error(
      `[ukit:test-python-site] source site-packages is missing '${entry}' (looked in ${sourceDir}) — ` +
        'the Python environment this repo tests with is incomplete',
    );
  }
  fs.cpSync(from, path.join(managedDir, entry), { recursive: true });
}

function copyDistInfos(sourceDir, managedDir, prefix) {
  for (const entry of fs.readdirSync(sourceDir)) {
    if (entry.startsWith(prefix) && entry.endsWith('.dist-info')) {
      fs.cpSync(path.join(sourceDir, entry), path.join(managedDir, entry), { recursive: true });
    }
  }
}

function siteIsComplete(managedDir) {
  for (const pkg of REQUIRED_PACKAGES) {
    for (const entry of pkg.entries) {
      if (!fs.existsSync(path.join(managedDir, entry))) return false;
    }
  }
  return true;
}

function importProbeCommand() {
  return REQUIRED_PACKAGES.map((pkg) => pkg.importProbe).join('; ');
}

export function materializeSiteClosure({ python, env, sourceDir, managedDir, versions }) {
  fs.mkdirSync(managedDir, { recursive: true });
  for (const pkg of REQUIRED_PACKAGES) {
    for (const entry of pkg.entries) copyEntry(sourceDir, managedDir, entry);
    copyDistInfos(sourceDir, managedDir, pkg.distInfoPrefix);
  }
  const manifest = {
    python,
    pythonRuntime: pythonRuntimeId(python, env),
    source: sourceDir,
    versions,
    required: REQUIRED_PACKAGES.map((pkg) => pkg.distName),
  };
  fs.writeFileSync(path.join(managedDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

export function verifyManagedSite({ python, env, managedDir }) {
  const probeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-py-home-'));
  try {
    const res = spawnSync(python, ['-c', importProbeCommand()], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...env, HOME: probeHome, PYTHONPATH: managedDir },
    });
    if (res.status !== 0 || res.error) {
      throw new Error(
        `[ukit:test-python-site] managed site at ${managedDir} failed the import probe: ` +
          `${(res.stderr || res.error?.message || '').slice(-400)}`,
      );
    }
  } finally {
    fs.rmSync(probeHome, { recursive: true, force: true });
  }
}

function waitSync(ms) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    // bounded spin: materialization contention windows are milliseconds wide
  }
}

// Concurrent vitest workers may materialize at the same time. Whoever finds a
// complete site already published discards their staging copy instead of
// deleting the winner's dir; rename contention resolves by re-check + retry.
function publishStaging(staging, managedDir) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (siteIsComplete(managedDir)) {
      fs.rmSync(staging, { recursive: true, force: true });
      return;
    }
    try {
      fs.renameSync(staging, managedDir);
      return;
    } catch (err) {
      if (err.code !== 'ENOTEMPTY' && err.code !== 'EEXIST') throw err;
      waitSync(25 * (attempt + 1));
    }
  }
  fs.rmSync(managedDir, { recursive: true, force: true });
  fs.renameSync(staging, managedDir);
}

export function resolveTestPythonSite({
  env = process.env,
  python = env.UKIT_TEST_PYTHON || 'python3',
} = {}) {
  const realHome = env.UKIT_TEST_REAL_HOME || os.homedir();
  const probeEnv = { ...env, HOME: realHome };
  const sourceDir = runPython(python, ['-m', 'site', '--user-site'], probeEnv);
  const versions = probeInstalledVersions(python, probeEnv);

  const runtimeId = pythonRuntimeId(python, probeEnv);
  const managedDir = path.join(os.tmpdir(), `ukit-test-python-site-${runtimeId}`);
  const manifestPath = path.join(managedDir, 'manifest.json');

  let manifest = null;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    // first materialization
  }
  const stale =
    !manifest ||
    manifest.source !== sourceDir ||
    JSON.stringify(manifest.versions) !== JSON.stringify(versions) ||
    !siteIsComplete(managedDir);

  if (stale) {
    const staging = path.join(os.tmpdir(), `ukit-test-python-site-${runtimeId}.staging-${process.pid}`);
    fs.rmSync(staging, { recursive: true, force: true });
    try {
      materializeSiteClosure({ python, env: probeEnv, sourceDir, managedDir: staging, versions });
      publishStaging(staging, managedDir);
    } catch (err) {
      fs.rmSync(staging, { recursive: true, force: true });
      throw err;
    }
  }

  verifyManagedSite({ python, env, managedDir });
  return { python, managedDir, versions, env: { PYTHONPATH: managedDir } };
}

let cached;
export function cachedTestPythonSite(options) {
  if (!cached) cached = resolveTestPythonSite(options);
  return cached;
}
