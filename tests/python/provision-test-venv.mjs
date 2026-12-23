#!/usr/bin/env node
// Explicit provisioning for the test-only Python venv (never run by vitest).
//   yarn test:python:setup
// The name does not start with "setup": UVE reads such a file as one the test runner loads for every test.
// Creates a standard venv and installs tests/python/requirements-test.txt with
// pip: wheel-only, hash-verified, --no-deps (the lock lists the whole closure),
// TLS verification untouched, ignoring user/global pip config. Idempotent: a
// venv already marked ready for the current requirements is left alone.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import {
  IMPORT_PROBE,
  READY_MARKER,
  REQUIREMENTS_FILE,
  findBasePython,
  requirementsDigest,
  venvDirFor,
  venvPython,
} from '../helpers/testPythonSite.mjs';

function run(cmd, args, label) {
  const res = spawnSync(cmd, args, { stdio: 'inherit' });
  if (res.status !== 0) {
    console.error(`[ukit:test-python:setup] ${label} failed (exit ${res.status ?? res.error?.message})`);
    process.exit(res.status || 1);
  }
}

const base = findBasePython();
const venvDir = venvDirFor(base);
const markerPath = path.join(venvDir, READY_MARKER);
const digest = requirementsDigest();

try {
  if (JSON.parse(fs.readFileSync(markerPath, 'utf8')).requirements === digest) {
    console.log(`[ukit:test-python:setup] already provisioned: ${venvDir} (0 downloads)`);
    process.exit(0);
  }
} catch {
  // needs provisioning
}

// Only an unmarked (never-ready) dir is replaced: tests refuse to run on it.
fs.rmSync(venvDir, { recursive: true, force: true });
run(base.cmd, [...base.args, '-m', 'venv', venvDir], 'venv creation');

const cacheDir = path.join(os.tmpdir(), `ukit-test-pip-cache-${base.abi}`);
run(
  venvPython(venvDir),
  [
    '-m', 'pip', 'install',
    '--isolated', '--disable-pip-version-check',
    '--only-binary=:all:', '--no-deps', '--require-hashes',
    '--cache-dir', cacheDir,
    '-r', REQUIREMENTS_FILE,
  ],
  'pip install',
);

const probeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-test-py-home-'));
const probe = spawnSync(venvPython(venvDir), ['-I', '-c', IMPORT_PROBE], {
  encoding: 'utf8',
  env: { ...process.env, HOME: probeHome, USERPROFILE: probeHome },
});
fs.rmSync(probeHome, { recursive: true, force: true });
if (probe.status !== 0) {
  console.error(`[ukit:test-python:setup] import probe failed:\n${probe.stderr}`);
  process.exit(1);
}
fs.writeFileSync(
  markerPath,
  JSON.stringify({ requirements: digest, abi: base.abi, provisionedAt: new Date().toISOString() }, null, 2),
);
console.log(`[ukit:test-python:setup] ready: ${venvDir}`);
