import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import YAML from 'yaml';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmpDir;
let projectRoot;
let homeDir;
let cfg;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-omp-life-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(homeDir, { recursive: true });
  cfg = path.join(projectRoot, '.omp', 'config.yml');
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

const install = () => runInstallPipeline({
  packageVersion: '0.1.0-test',
  dryRun: false,
  homeDir,
  pathConfig: {
    projectRoot,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.user.yaml'),
    installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'backups'),
  },
});
const exists = (p) => fs.access(p).then(() => true, () => false);
const compaction = async () => YAML.parse(await fs.readFile(cfg, 'utf8')).compaction;

describe('.omp/config.yml compaction lifecycle', { timeout: 120_000 }, () => {
  it('fresh install → 170K, reinstall idempotent, uninstall deletes the file', async () => {
    await install();
    expect((await compaction()).thresholdTokens).toBe(170000);
    const first = await fs.readFile(cfg, 'utf8');
    await install();
    expect(await fs.readFile(cfg, 'utf8')).toBe(first);
    await uninstallUkit({ projectRoot });
    expect(await exists(cfg)).toBe(false);
  });

  it('user override survives reinstall and uninstall', async () => {
    await install();
    const text = (await fs.readFile(cfg, 'utf8')).replace(/thresholdTokens: 170000/, 'thresholdTokens: 160000');
    await fs.writeFile(cfg, `# my note\n${text}`);
    await install();
    expect((await compaction()).thresholdTokens).toBe(160000);
    await uninstallUkit({ projectRoot });
    const after = await fs.readFile(cfg, 'utf8');
    expect(YAML.parse(after).compaction.thresholdTokens).toBe(160000);
  });

  it('pre-existing user config: legacy 350000 without ownership is preserved; uninstall restores original', async () => {
    await fs.mkdir(path.dirname(cfg), { recursive: true });
    const original = 'compaction:\n  thresholdTokens: 350000\nmyKey: 1\n';
    await fs.writeFile(cfg, original);
    await install();
    expect((await compaction()).thresholdTokens).toBe(350000);
    expect(YAML.parse(await fs.readFile(cfg, 'utf8')).myKey).toBe(1);
    await uninstallUkit({ projectRoot });
    const after = await fs.readFile(cfg, 'utf8');
    expect(YAML.parse(after).myKey).toBe(1);
    expect(YAML.parse(after).compaction.thresholdTokens).toBe(350000);
  });

  it('legacy UKit install (tracked, 350000) migrates to 170K', async () => {
    await install();
    const text = (await fs.readFile(cfg, 'utf8')).replace(/thresholdTokens: 170000/, 'thresholdTokens: 350000');
    await fs.writeFile(cfg, text);
    const metaPath = path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json');
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    delete meta.ompConfigOwnership;
    await fs.writeFile(metaPath, JSON.stringify(meta));
    await install();
    expect((await compaction()).thresholdTokens).toBe(170000);
  });

  it('task.agentCompactionThresholdOverrides: shipped, user keys win, uninstall removes only owned', async () => {
    await install();
    const ov = async () => YAML.parse(await fs.readFile(cfg, 'utf8')).task?.agentCompactionThresholdOverrides;
    expect((await ov())['feature-implementer']).toBe(80000);
    // user edits one agent and adds an unrelated task key + custom agent
    let text = await fs.readFile(cfg, 'utf8');
    text = text.replace('feature-implementer: 80000', 'feature-implementer: 120000')
      .replace('task:\n', 'task:\n  enableEffort: true\n');
    text = text.replace(/(ukit-vision-analyst: 40000)/, '$1\n    my-agent: 5000');
    await fs.writeFile(cfg, text);
    const edited = await fs.readFile(cfg, 'utf8');
    await install();
    expect(await fs.readFile(cfg, 'utf8')).toBe(edited);
    await uninstallUkit({ projectRoot });
    const left = YAML.parse(await fs.readFile(cfg, 'utf8'));
    expect(left.task.enableEffort).toBe(true);
    expect(left.task.agentCompactionThresholdOverrides).toEqual({ 'feature-implementer': 120000, 'my-agent': 5000 });
  });

  it('pre-existing user task keys are kept and missing UKit agents are added', async () => {
    await fs.mkdir(path.dirname(cfg), { recursive: true });
    await fs.writeFile(cfg, 'task:\n  maxEffort: high\n  agentCompactionThresholdOverrides:\n    bug-debugger: 55000\n');
    await install();
    const t = YAML.parse(await fs.readFile(cfg, 'utf8')).task;
    expect(t.maxEffort).toBe('high');
    expect(t.agentCompactionThresholdOverrides['bug-debugger']).toBe(55000);
    expect(t.agentCompactionThresholdOverrides['code-reviewer']).toBe(80000);
    await uninstallUkit({ projectRoot });
    const after = YAML.parse(await fs.readFile(cfg, 'utf8'));
    expect(after.task).toEqual({ maxEffort: 'high', agentCompactionThresholdOverrides: { 'bug-debugger': 55000 } });
  });
});
