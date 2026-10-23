import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync, symlinkSync, chmodSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const RUNNER = path.join(ROOT, 'scripts', 'test', 'run-handoff-isolated.mjs');

// Build a tiny fake project so the runner's safety contract can be proven without
// running the (slow) real handoff suite or mutating the real checkout.
function makeFixture() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ukit-runner-fixture-'));
  mkdirSync(path.join(dir, 'bin'), { recursive: true });
  mkdirSync(path.join(dir, 'tests', 'handoff'), { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'fixture', version: '0.0.0', type: 'module' }));
  // "install" mutates the tree exactly like the real CLI does.
  writeFileSync(
    path.join(dir, 'bin', 'ukit'),
    "#!/usr/bin/env node\nimport fs from 'node:fs';\nfs.mkdirSync('.ukit', { recursive: true });\nfs.writeFileSync('.ukit/installed.txt', 'installed');\n",
  );
  return dir;
}

function runRunner(cwd, args = [], env = {}) {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    timeout: 60_000,
  });
}

describe('run-handoff-isolated runner safety', () => {
  it('never mutates the source checkout (install runs only in a disposable copy)', () => {
    const fixture = makeFixture();
    try {
      writeFileSync(path.join(fixture, 'tests', 'handoff', 'probe.test.mjs'),
        "import { test } from 'node:test'; test('ok', () => {});\n");
      const before = readFileSync(path.join(fixture, 'package.json'), 'utf8');
      const res = runRunner(fixture);
      expect(res.status).toBe(0);
      expect(existsSync(path.join(fixture, '.ukit', 'installed.txt'))).toBe(false);
      expect(readFileSync(path.join(fixture, 'package.json'), 'utf8')).toBe(before);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('does not inherit live handoff state or the caller HOME', () => {
    const fixture = makeFixture();
    try {
      mkdirSync(path.join(fixture, 'docs/AI_HANDOFF/ARCHIVE'), { recursive: true });
      writeFileSync(path.join(fixture, 'docs/AI_HANDOFF/ARCHIVE/secret.md'), 'owner history');
      mkdirSync(path.join(fixture, '.ukit/storage/runs'), { recursive: true });
      writeFileSync(path.join(fixture, '.ukit/storage/runs/claims.json'), 'owner claims');
      writeFileSync(path.join(fixture, 'tests/handoff/probe.test.mjs'), `
        import { test } from 'node:test';
        import assert from 'node:assert/strict';
        import fs from 'node:fs';
        test('isolated', () => {
          assert.notEqual(process.env.HOME, process.env.OWNER_HOME);
          assert.equal(fs.existsSync('docs/AI_HANDOFF/ARCHIVE/secret.md'), false);
          assert.equal(fs.existsSync('.ukit/storage/runs/claims.json'), false);
        });
      `);
      const res = runRunner(fixture, [], { OWNER_HOME: process.env.HOME });
      expect(res.status, `${res.stdout}${res.stderr}`).toBe(0);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('rejects targeted test paths escaping the copy', () => {
    const fixture = makeFixture();
    try {
      const res = runRunner(fixture, ['../outside.test.mjs']);
      expect(res.status).not.toBe(0);
      expect(`${res.stdout}${res.stderr}`).toContain('invalid handoff test path');
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('refuses source symlinks that resolve outside the copied tree', () => {
    const fixture = makeFixture();
    const outside = mkdtempSync(path.join(os.tmpdir(), 'ukit-runner-outside-'));
    try {
      writeFileSync(path.join(outside, 'owner.txt'), 'unchanged');
      symlinkSync(outside, path.join(fixture, 'external'), process.platform === 'win32' ? 'junction' : 'dir');
      const res = runRunner(fixture);
      expect(res.status).not.toBe(0);
      expect(`${res.stdout}${res.stderr}`).toContain('unsafe source symlink');
      expect(readFileSync(path.join(outside, 'owner.txt'), 'utf8')).toBe('unchanged');
    } finally {
      rmSync(fixture, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('does not write through shared dependencies', () => {
    const fixture = makeFixture();
    try {
      mkdirSync(path.join(fixture, 'node_modules'), { recursive: true });
      writeFileSync(path.join(fixture, 'node_modules/owner.txt'), 'unchanged');
      writeFileSync(path.join(fixture, 'tests/handoff/probe.test.mjs'), `
        import { test } from 'node:test';
        import fs from 'node:fs';
        test('dependency cache', () => fs.writeFileSync('node_modules/owner.txt', 'child cache'));
      `);
      const res = runRunner(fixture, [], { UKIT_HANDOFF_DEPS_ROOT: fixture });
      expect(res.status, `${res.stdout}${res.stderr}`).toBe(0);
      expect(readFileSync(path.join(fixture, 'node_modules/owner.txt'), 'utf8')).toBe('unchanged');
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('does not carry dependency symlinks that point outside node_modules', () => {
    const fixture = makeFixture();
    const outside = mkdtempSync(path.join(os.tmpdir(), 'ukit-runner-deps-outside-'));
    try {
      mkdirSync(path.join(fixture, 'node_modules'), { recursive: true });
      symlinkSync(outside, path.join(fixture, 'node_modules', 'escape'), process.platform === 'win32' ? 'junction' : 'dir');
      writeFileSync(path.join(fixture, 'tests/handoff/probe.test.mjs'), `
        import { test } from 'node:test';
        import assert from 'node:assert/strict';
        import fs from 'node:fs';
        test('no escaping dependency link', () => {
          assert.equal(fs.existsSync('node_modules/escape'), false);
        });
      `);
      const res = runRunner(fixture);
      expect(res.status, `${res.stdout}${res.stderr}`).toBe(0);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it.skipIf(process.platform === 'win32')('stops before install when git snapshot setup fails', () => {
    const fixture = makeFixture();
    try {
      const fakeBin = path.join(fixture, 'fake-bin');
      mkdirSync(fakeBin);
      writeFileSync(path.join(fakeBin, 'git'), '#!/bin/sh\nexit 7\n');
      chmodSync(path.join(fakeBin, 'git'), 0o755);
      const res = runRunner(fixture, [], { PATH: `${fakeBin}${path.delimiter}${process.env.PATH}` });
      expect(res.status).toBe(7);
      expect(`${res.stdout}${res.stderr}`).toContain('git snapshot setup failed');
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('propagates a failing child native exit code', () => {
    const fixture = makeFixture();
    try {
      writeFileSync(path.join(fixture, 'tests', 'handoff', 'fail.test.mjs'),
        "import { test } from 'node:test'; test('boom', () => { throw new Error('boom'); });\n");
      const res = runRunner(fixture);
      expect(res.status).toBe(1);
      expect(`${res.stdout}${res.stderr}`).toContain('boom');
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('propagates a failing install exit code instead of reporting success', () => {
    const fixture = makeFixture();
    try {
      writeFileSync(path.join(fixture, 'bin', 'ukit'), "#!/usr/bin/env node\nprocess.exit(3);\n");
      writeFileSync(path.join(fixture, 'tests', 'handoff', 'ok.test.mjs'),
        "import { test } from 'node:test'; test('ok', () => {});\n");
      const res = runRunner(fixture);
      expect(res.status).toBe(3);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it('removes its disposable copy on failure', () => {
    const fixture = makeFixture();
    try {
      writeFileSync(path.join(fixture, 'tests', 'handoff', 'fail.test.mjs'),
        "import { test } from 'node:test'; test('boom', () => { throw new Error('boom'); });\n");
      const res = runRunner(fixture);
      expect(res.status).not.toBe(0);
      const m = /\[handoff-isolated\] copy=(\S+)/.exec(`${res.stdout}${res.stderr}`);
      expect(m).not.toBeNull();
      expect(existsSync(m[1])).toBe(false);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });
});
