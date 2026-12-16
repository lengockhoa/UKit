// Shared installed-project harness for the b27 lane A installed files (no test cases here): one real install pipeline run
// into a disposable consumer with an isolated HOME; callers install in beforeAll and restore env in afterAll.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { REPO } from './_indexFixture.js';

const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT'];

export function openInstalledProject(prefix) {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const home = path.join(base, 'home');
  const proj = path.join(base, 'proj');
  fs.mkdirSync(home);
  fs.mkdirSync(proj);
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.UKIT_CODEX_PLUGIN = 'off';
  process.env.UKIT_SELF_IMPROVE = '0';
  delete process.env.UKIT_TEST_FAULT_AT;
  execFileSync('git', ['init', '-q'], { cwd: proj });
  const cfg = {
    projectRoot: proj,
    templatesRoot: path.join(REPO, 'template_project'),
    manifestPath: path.join(REPO, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(REPO, 'manifests', 'platform.user.yaml'),
    packageRoot: REPO,
    installMetaPath: path.join(proj, '.claude/ukit/.ukit/install.json'),
    backupRoot: path.join(proj, '.claude/ukit/.ukit/backups'),
  };
  const install = async (version) => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try { await runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: home }); } finally { log.mockRestore(); warn.mockRestore(); }
  };
  const close = () => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(base, { recursive: true, force: true });
  };
  return { base, proj, install, close, installedIndexDir: path.join(proj, '.claude', 'ukit', 'index') };
}

/** Every file under `dir` (relative path -> bytes), for byte-level installed-vs-package comparison. */
export function treeBytes(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs); else out[path.relative(dir, abs).split(path.sep).join('/')] = fs.readFileSync(abs);
    }
  };
  walk(dir);
  return out;
}
