// Shared b29 lane C3 installed-project harness (no test cases here): one or more real
// runInstallPipeline runs into a disposable consumer with an isolated HOME, capturing the
// pipeline result so tests can assert on the product's own outcome. Env restored in close().
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { vi } from 'vitest';
import { runInstallPipeline } from '../../../src/core/runInstallPipeline.js';
import { REPO } from '../b27/_indexFixture.js';

const ENV_KEYS = ['HOME', 'USERPROFILE', 'UKIT_CODEX_PLUGIN', 'UKIT_SELF_IMPROVE', 'UKIT_TEST_FAULT_AT', 'UKIT_INDEX_EMBED_AUTO'];

export function openC3Project(prefix) {
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  const home = path.join(base, 'home');
  const proj = path.join(base, 'proj');
  fs.mkdirSync(home);
  fs.mkdirSync(proj);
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
    try {
      return await runInstallPipeline({ packageVersion: version, pathConfig: cfg, dryRun: false, homeDir: home });
    } finally { log.mockRestore(); warn.mockRestore(); }
  };
  const close = () => {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    fs.rmSync(base, { recursive: true, force: true });
  };
  return { base, proj, home, cfg, install, close, metaPath: cfg.installMetaPath };
}

/** Every file under `dir`: relative posix path -> { bytes, mtimeMs }. */
export function treeState(dir) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const abs = path.join(d, e.name);
      const rel = path.relative(dir, abs).split(path.sep).join('/');
      if (e.isSymbolicLink()) {
        const target = fs.readlinkSync(abs);
        let st; try { st = fs.statSync(abs); } catch { out[rel] = { bytes: Buffer.from(`link:${target}`), mtimeMs: 0 }; continue; }
        if (st.isDirectory()) walk(abs);
        else out[rel] = { bytes: fs.readFileSync(abs), mtimeMs: st.mtimeMs };
      } else if (e.isDirectory()) walk(abs);
      else if (e.isFile()) {
        const st = fs.statSync(abs);
        out[rel] = { bytes: fs.readFileSync(abs), mtimeMs: st.mtimeMs };
      }
    }
  };
  walk(dir);
  return out;
}
