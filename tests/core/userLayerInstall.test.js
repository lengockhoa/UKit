import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

let tmpDir;
let projectRoot;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-user-layer-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(homeDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig(overrides = {}) {
  return {
    projectRoot,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    userManifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.user.yaml'),
    installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'backups'),
    ...overrides,
  };
}

describe('user-layer install seeding (TASK-003)', { timeout: 60_000 }, () => {
  it('seeds missing user files under ~/.ukit', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      homeDir,
    });

    const userRoot = path.join(homeDir, '.ukit');
    expect(await fileExists(path.join(userRoot, 'storage', 'config.json'))).toBe(true);
    expect(await fileExists(path.join(userRoot, 'README.md'))).toBe(true);
    expect(await fileExists(path.join(userRoot, 'playbooks', 'bug-fix.md'))).toBe(true);
    expect(await fileExists(path.join(userRoot, 'playbooks', 'feature-implementation.md'))).toBe(true);
    // BL-020/FR-009 + C87 FR-008 + C88 FR-010: the playbook files seed through
    // the user manifest — the wave-1 set, the five C87 playbooks, and the
    // eight C88 sub-playbooks.
    for (const seeded of [
      'refactor.md',
      'runtime-forensics.md',
      'session-pickup.md',
      'verification.md',
      'skill-evaluation.md',
      'autonomous-run.md',
      'architecture-decision.md',
      'migration.md',
      'release.md',
      'prototype.md',
      'hillclimb.md',
      'babysit.md',
      'shipping.md',
      'orchestrate.md',
      'autopilot-full.md',
      'autopilot-stack.md',
      'worktree-cleanup.md',
      'open-pr.md',
    ]) {
      expect(await fileExists(path.join(userRoot, 'playbooks', seeded)),
        `missing seeded playbook ${seeded}`).toBe(true);
    }

    expect(result.userLayer).toBeDefined();
    expect(result.userLayer.error).toBeNull();
    expect(result.userLayer.seeded).toBeGreaterThanOrEqual(4);

    // UKit-managed marker written when the pass ran.
    const marker = JSON.parse(await fs.readFile(path.join(userRoot, 'install.json'), 'utf8'));
    expect(marker.tool).toBe('ukit');
    expect(marker.version).toBe('0.1.0-test');
    expect(typeof marker.seededAt).toBe('string');

    // User-layer writes are NOT tracked in the project install.json.
    const meta = JSON.parse(await fs.readFile(pathConfig().installMetaPath, 'utf8'));
    const tracked = (meta.files ?? []).map((entry) => entry?.p ?? entry);
    for (const rel of tracked) {
      expect(rel.startsWith('..')).toBe(false);
      expect(path.isAbsolute(rel)).toBe(false);
    }
  });

  it('reinstall keeps user-edited files byte-identical', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
      homeDir,
    });

    const configPath = path.join(homeDir, '.ukit', 'storage', 'config.json');
    const edited = '{\n  "modelRoles": { "judgment": "code" },\n  "editedBy": "user"\n}\n';
    await fs.writeFile(configPath, edited, 'utf8');

    const result = await runInstallPipeline({
      packageVersion: '0.1.1-test',
      pathConfig: pc,
      dryRun: false,
      homeDir,
    });

    expect(await fs.readFile(configPath, 'utf8')).toBe(edited);
    expect(result.userLayer.seeded).toBe(0);
    expect(result.userLayer.error).toBeNull();
  });

  it('user-pass failure warns but never fails the project install', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const result = await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig({
          userManifestPath: path.join(tmpDir, 'does-not-exist.yaml'),
        }),
        dryRun: false,
        homeDir,
      });

      // Project install still succeeded.
      expect(result.summary.create).toBeGreaterThan(0);
      expect(result.userLayer.error).toBeTruthy();
      expect(
        warnSpy.mock.calls.some((call) =>
          String(call[0]).includes('user-layer seeding skipped'),
        ),
      ).toBe(true);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('dryRun lists user rows without writing to ~/.ukit', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: true,
      homeDir,
    });

    expect(await fileExists(path.join(homeDir, '.ukit'))).toBe(false);

    const userRows = (result.rows ?? []).filter((row) => row.layer === 'user');
    expect(userRows.length).toBeGreaterThanOrEqual(4);
    for (const row of userRows) {
      expect(row.targetPath.startsWith(path.join(homeDir, '.ukit'))).toBe(true);
    }
    expect(result.userLayer).toBeDefined();
    expect(result.userLayer.seeded).toBeGreaterThanOrEqual(4);
    expect(result.userLayer.error).toBeNull();
  });
});

describe('Codex advisor via the install pipeline', { timeout: 60_000 }, () => {
  const skillMd = () => path.join(homeDir, '.agents', 'skills', 'ukit-advisor', 'SKILL.md');
  const agentsMd = () => path.join(homeDir, '.codex', 'AGENTS.md');

  it('install seeds $ukit-advisor and the alias; reinstall keeps exactly one block and user text', async () => {
    await fs.mkdir(path.join(homeDir, '.codex'), { recursive: true });
    await fs.writeFile(agentsMd(), '# personal codex rules\n');
    const first = await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: false, homeDir });
    expect(first.userLayer.codexAdvisor.skill.status).toBe('installed');
    expect(await fileExists(skillMd())).toBe(true);
    await runInstallPipeline({ packageVersion: '0.1.1-test', pathConfig: pathConfig(), dryRun: false, homeDir });
    const text = await fs.readFile(agentsMd(), 'utf8');
    expect(text.startsWith('# personal codex rules\n')).toBe(true);
    expect(text.match(/BEGIN UKIT-ADVISOR/g)).toHaveLength(1);
  });

  it('is skipped when the Codex adapter is deselected (--tools=claude)', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      homeDir,
      selectedAdapterItemIds: [],
    });
    expect(result.userLayer.codexAdvisor).toBeUndefined();
    expect(await fileExists(skillMd())).toBe(false);
  });

  it('dry-run (ukit diff) writes nothing to the Codex locations', async () => {
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: true, homeDir });
    expect(await fileExists(skillMd())).toBe(false);
  });
});
