import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// UVE 742/743/751-756: `ukit update` on an existing project must leave user-owned assets
// byte-identical. Hermetic: packs THIS checkout, serves it from a local scoped registry,
// installs it globally into an isolated prefix/HOME, runs the real `ukit install`, seeds
// owner assets, then runs the real `ukit update` (npm install -g + project refresh).
// Needs the public npm registry only for the `yaml` dependency.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const E2E = path.join(REPO, 'scripts', 'release', 'migration-e2e.mjs');
const PKG = '@ngockhoale/ukit';

let tmp; let proj; let env; let registry; let updateOut; let updateStatus;
const seeded = {};
const sh = (cmd, args, opts = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 400000, ...opts });
const read = (rel) => fs.readFileSync(path.join(proj, rel));

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-preserve-'));
  const home = path.join(tmp, 'home'); const prefix = path.join(tmp, 'prefix'); proj = path.join(tmp, 'proj');
  for (const d of [home, prefix, proj]) fs.mkdirSync(d, { recursive: true });
  const pack = sh('npm', ['pack', '--ignore-scripts', '--pack-destination', tmp, '--json'], { cwd: REPO });
  if (pack.status !== 0) throw new Error(`npm pack failed: ${pack.stderr.slice(-400)}`);
  const info = JSON.parse(pack.stdout)[0];
  const version = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
  const child = spawn(process.execPath, [E2E, '--serve', path.join(tmp, info.filename), version], { stdio: ['ignore', 'pipe', 'inherit'] });
  registry = child;
  const port = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.once('data', (d) => resolve(Number(String(d).trim())));
  });
  const npmrc = path.join(tmp, 'npmrc');
  fs.writeFileSync(npmrc, `@ngockhoale:registry=http://127.0.0.1:${port}/\n`);
  env = {
    ...process.env, HOME: home, USERPROFILE: home, npm_config_prefix: prefix, npm_config_cache: path.join(tmp, 'cache'),
    NPM_CONFIG_USERCONFIG: npmrc, CI: '1', PATH: `${path.join(prefix, 'bin')}${path.delimiter}${process.env.PATH}`,
  };
  delete env.CLAUDE_PROJECT_DIR;
  const g = sh('npm', ['install', '-g', PKG], { env });
  if (g.status !== 0) throw new Error(`global install failed: ${g.stderr.slice(-400)}`);

  sh('git', ['init', '-q'], { cwd: proj, env });
  fs.writeFileSync(path.join(proj, 'package.json'), `${JSON.stringify({
    name: 'preserve-fixture', version: '1.2.3', private: true,
    scripts: { test: 'vitest run', 'release:check': 'node scripts/release-check.mjs', lint: 'echo lint-ok' },
  }, null, 2)}\n`);
  const inst = sh('ukit', ['install'], { cwd: proj, env });
  if (inst.status !== 0) throw new Error(`ukit install failed: ${inst.stderr.slice(-400)}`);

  // Owner assets (written AFTER install so they are not template content).
  seeded['tests/user.test.js'] = "import { it, expect } from 'vitest';\nit('owner', () => expect(1).toBe(1));\n";
  seeded['vitest.config.js'] = "export default { test: { include: ['tests/**/*.test.js'], testTimeout: 12345 } };\n";
  seeded['scripts/release-check.mjs'] = "console.log('owner release check');\nprocess.exit(0);\n";
  seeded['scripts/my-tool.mjs'] = '#!/usr/bin/env node\nconsole.log("owner tool éè");\n';
  seeded['PROJECT_IMPORTANT.md'] = '# Project Important Instructions\n\nOWNER STOP POLICY: never deploy on Fridays.\nSECURITY: no secrets in logs.\n';
  seeded['docs/MEMORY.md'] = '# Memory\n\n- OWNER-DECISION-77: keep Postgres.\n';
  for (const [rel, body] of Object.entries(seeded)) {
    fs.mkdirSync(path.dirname(path.join(proj, rel)), { recursive: true });
    fs.writeFileSync(path.join(proj, rel), body);
  }
  seeded['package.json'] = fs.readFileSync(path.join(proj, 'package.json'), 'utf8');

  const upd = sh('ukit', ['update'], { cwd: proj, env });
  updateStatus = upd.status; updateOut = upd.stdout + upd.stderr;
}, 900000);

afterAll(() => {
  try { registry?.kill(); } catch { /* ignore */ }
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

describe('ukit update preserves user-owned assets (UVE 742/743/751-756)', () => {
  it('update itself succeeds and refreshed the project', () => {
    expect(updateStatus, updateOut.slice(-800)).toBe(0);
    expect(updateOut).toContain('project refreshed');
  });

  it('user test file and custom vitest.config are byte-identical (742, 751)', () => {
    expect(read('tests/user.test.js').toString()).toBe(seeded['tests/user.test.js']);
    expect(read('vitest.config.js').toString()).toBe(seeded['vitest.config.js']);
  });

  it('package.json is byte-identical incl. release check script (743, 752)', () => {
    expect(read('package.json').toString()).toBe(seeded['package.json']);
    expect(JSON.parse(read('package.json')).scripts['release:check']).toBe('node scripts/release-check.mjs');
  });

  it('user-created scripts/ files are byte-identical (753)', () => {
    expect(read('scripts/release-check.mjs').toString()).toBe(seeded['scripts/release-check.mjs']);
    expect(read('scripts/my-tool.mjs').toString()).toBe(seeded['scripts/my-tool.mjs']);
  });

  it('owner policy PROJECT_IMPORTANT.md (STOP/security) is byte-identical (754)', () => {
    expect(read('PROJECT_IMPORTANT.md').toString()).toBe(seeded['PROJECT_IMPORTANT.md']);
  });

  it('owner docs/MEMORY.md decision is preserved (755)', () => {
    expect(read('docs/MEMORY.md').toString()).toBe(seeded['docs/MEMORY.md']);
  });

  it('install metadata records the new version and owner files are not claimed as managed (756)', () => {
    const inst = JSON.parse(read('.claude/ukit/.ukit/install.json'));
    const pkgVersion = JSON.parse(fs.readFileSync(path.join(REPO, 'package.json'), 'utf8')).version;
    expect(inst.version).toBe(pkgVersion);
    const managed = new Set((inst.files ?? []).map((e) => (typeof e === 'string' ? e : e?.p)));
    for (const rel of ['tests/user.test.js', 'vitest.config.js', 'scripts/release-check.mjs', 'scripts/my-tool.mjs', 'package.json']) {
      expect(managed.has(rel), rel).toBe(false);
    }
  });
});
