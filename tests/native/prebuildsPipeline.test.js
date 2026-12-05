// End-to-end: runInstallPipeline copies the host's prebuild and tracks it for uninstall.
import { describe, it, expect, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { prebuildKeyFor } from '../../src/native/prebuilds.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-pbpipe-'));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const exe = process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native';
const hostBuilt = prebuildKeyFor() && fs.existsSync(path.join(ROOT, 'prebuilds', prebuildKeyFor(), exe));

describe('install pipeline native step', () => {
  it('installs the host binary + manifest and records both in install.json (or skips cleanly)', async () => {
    const project = path.join(tmp, 'p');
    fs.mkdirSync(project);
    const home = path.join(tmp, 'home');
    fs.mkdirSync(home);
    const pathConfig = {
      packageRoot: ROOT,
      projectRoot: project,
      templatesRoot: path.join(ROOT, 'template_project'),
      manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
      installMetaPath: path.join(project, '.claude', 'ukit', '.ukit', 'install.json'),
      backupRoot: path.join(project, '.claude', 'ukit', '.ukit', 'backups'),
    };
    const result = await runInstallPipeline({ packageVersion: '0.0.0-test', pathConfig, homeDir: home });
    const dir = path.join(project, '.claude', 'ukit', 'native');
    if (!hostBuilt) {
      expect(result.nativePrebuild.status).toBe('skipped');
      expect(fs.existsSync(dir)).toBe(false);
      return;
    }
    expect(result.nativePrebuild.status).toBe('installed');
    expect(fs.readdirSync(dir).sort()).toEqual(['manifest.json', exe].sort());
    const tracked = JSON.parse(fs.readFileSync(pathConfig.installMetaPath, 'utf8')).files.map((f) => f.p);
    expect(tracked).toContain(`.claude/ukit/native/${exe}`);
    expect(tracked).toContain('.claude/ukit/native/manifest.json');
  }, 120000);
});
