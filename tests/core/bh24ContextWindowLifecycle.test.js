// The owner's window through real installs: Claude settings, omp and Codex, a second install, the way back, uninstall.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmpDir;
let projectRoot;
let homeDir;
const at = (...parts) => path.join(projectRoot, ...parts);
const read = (...parts) => fs.readFile(at(...parts), 'utf8');

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-window-life-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot);
  await fs.mkdir(homeDir);
});
afterEach(async () => { await fs.rm(tmpDir, { recursive: true, force: true }); });

const install = () => runInstallPipeline({
  packageVersion: '0.1.0-test',
  dryRun: false,
  homeDir,
  pathConfig: {
    projectRoot,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.user.yaml'),
    installMetaPath: at('.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: at('.claude', 'ukit', '.ukit', 'backups'),
  },
});
const setWindow = async (tokens) => {
  const config = JSON.parse(await read('.ukit', 'storage', 'config.json'));
  config.compact.contextWindowTokens = tokens;
  await fs.writeFile(at('.ukit', 'storage', 'config.json'), JSON.stringify(config, null, 2));
};
const hosts = async () => {
  const { env } = JSON.parse(await read('.claude', 'settings.json'));
  const codex = await read('.codex', 'config.toml').catch(() => null);
  return {
    claude: [env.CLAUDE_CODE_MAX_CONTEXT_TOKENS, env.CLAUDE_CODE_AUTO_COMPACT_WINDOW].map(Number),
    omp: YAML.parse(await read('.omp', 'config.yml')).compaction.thresholdTokens,
    codex: codex && [...codex.matchAll(/^model_\w+ = (\d+)$/gm)].map((m) => Number(m[1])),
  };
};
const DEFAULTS = { claude: [240_000, 220_000], omp: 200_000, codex: null };
const LARGE = { claude: [400_000, 376_000], omp: 333_333, codex: [400_000, 333_333] };

describe('compact.contextWindowTokens through installs', { timeout: 180_000 }, () => {
  it('reaches all three hosts, survives the next install and goes back', async () => {
    await install();
    expect(await hosts()).toEqual(DEFAULTS);
    await setWindow(400_000);
    await install();
    expect(await hosts()).toEqual(LARGE);
    await install();
    expect(await hosts()).toEqual(LARGE);
    await setWindow(1_000);
    expect((await install()).contextWindow.ignored).toContain('is below 100,000');
    expect(await hosts()).toEqual(DEFAULTS);
    await setWindow(240_000);
    await install();
    expect(await hosts()).toEqual(DEFAULTS);
  });

  it('an omp threshold and a Codex window the owner wrote stay, and uninstall leaves only the owner\'s lines', async () => {
    await install();
    await fs.writeFile(at('.omp', 'config.yml'), (await read('.omp', 'config.yml')).replace('thresholdTokens: 200000', 'thresholdTokens: 160000'));
    const own = 'model_context_window = 300000\n[tools]\nx = 1\n';
    await fs.writeFile(at('.codex', 'config.toml'), own);
    await setWindow(400_000);
    const { contextWindow } = await install();
    expect(contextWindow.codex.kept).toEqual(['model_context_window']);
    expect(await hosts()).toEqual({ ...LARGE, omp: 160_000, codex: [333_333, 300_000] });
    await uninstallUkit({ projectRoot });
    expect(await read('.codex', 'config.toml')).toBe(own);
  });
});
