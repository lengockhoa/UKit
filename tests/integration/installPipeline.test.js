import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'templates'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    ukitRoot: path.join(tmpDir, 'ukit', '.ukit'),
    backupsRoot: path.join(tmpDir, 'ukit', '.ukit', 'backups'),
    installMetaPath: path.join(tmpDir, 'ukit', '.ukit', 'install.json'),
    historyRoot: path.join(tmpDir, 'ukit', '.ukit', 'history'),
  };
}

describe('install pipeline integration', () => {
  it('creates all expected files in an empty project', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(result.summary.create).toBeGreaterThan(0);
    expect(result.summary.update).toBe(0);
    expect(result.summary.skip).toBe(0);

    // Core files should exist
    const ukitCommandExists = await fileExists(
      path.join(tmpDir, '.claude', 'commands', 'ukit.md'),
    );
    const deliveryExists = await fileExists(
      path.join(tmpDir, '.claude', 'skills', 'delivery', 'SKILL.md'),
    );
    const orchestratorExists = await fileExists(
      path.join(tmpDir, '.claude', 'agents', 'orchestrator.md'),
    );
    const docsProjectExists = await fileExists(
      path.join(tmpDir, 'docs', 'PROJECT.md'),
    );
    const docsInstallExists = await fileExists(
      path.join(tmpDir, 'docs', 'INSTALL.md'),
    );
    const docsUsageGuideExists = await fileExists(
      path.join(tmpDir, 'docs', 'UKIT_USAGE_GUIDE.md'),
    );
    const docsMcpSummaryExists = await fileExists(
      path.join(tmpDir, 'docs', 'MCP_IMPLEMENTATION_SUMMARY.md'),
    );
    const claudeMdExists = await fileExists(path.join(tmpDir, 'CLAUDE.md'));
    const agentMdExists = await fileExists(path.join(tmpDir, 'AGENTS.md'));

    expect(ukitCommandExists).toBe(true);
    expect(deliveryExists).toBe(true);
    expect(orchestratorExists).toBe(true);
    expect(docsProjectExists).toBe(true);
    expect(docsInstallExists).toBe(false);
    expect(docsUsageGuideExists).toBe(false);
    expect(docsMcpSummaryExists).toBe(false);
    expect(claudeMdExists).toBe(true);
    expect(agentMdExists).toBe(true);
  });

  it('writes install metadata', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const metaExists = await fileExists(pc.installMetaPath);
    expect(metaExists).toBe(true);

    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    expect(meta.tool).toBe('ukit');
    expect(meta.version).toBe('0.1.0-test');
    expect(meta.manifest.name).toBe('ukit-full-platform');
  });

  it('is idempotent - second run produces no updates', async () => {
    const pc = pathConfig();

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const result2 = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // prepend/append strategies should detect already-inserted content
    expect(result2.summary.create).toBe(0);
    expect(result2.summary.update).toBe(0);
  });

  it('dryRun does not write files', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: true,
    });

    const ukitCommandExists = await fileExists(
      path.join(tmpDir, '.claude', 'commands', 'ukit.md'),
    );
    const claudeMdExists = await fileExists(path.join(tmpDir, 'CLAUDE.md'));
    const agentMdExists = await fileExists(path.join(tmpDir, 'AGENTS.md'));

    expect(ukitCommandExists).toBe(false);
    expect(claudeMdExists).toBe(false);
    expect(agentMdExists).toBe(false);
  });

  it('creates backup when updating existing files', async () => {
    const pc = pathConfig();

    // Write conflicting files that should be merged with backup
    await fs.mkdir(path.join(tmpDir, '.claude', 'commands'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'commands', 'ukit.md'),
      '# Old content\n',
    );
    await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# Old CLAUDE.md\n');
    await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# Old AGENTS.md\n');

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(result.backup.backupId).toBeTruthy();
    expect(result.backup.files.length).toBeGreaterThan(0);

    const backedUpPaths = result.backup.files.map((file) => file.relativePath);
    expect(backedUpPaths).toContain('CLAUDE.md');
    expect(backedUpPaths).toContain('AGENTS.md');

    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');

    expect(claudeMd.startsWith('# CLAUDE.md —')).toBe(true);
    // AGENTS.md uses overwrite_with_backup — old content is backed up, not preserved
    expect(agentsMd.startsWith('# AGENTS.md —')).toBe(true);
    // CLAUDE.md now uses overwrite_with_backup — old content is replaced, backup kept
    expect(claudeMd).not.toContain('# Old CLAUDE.md\n');
  });

  it('renders template variables into output files', async () => {
    // Create a package.json so project name and stack are detected
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'test-project',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          vue: '^2.7.0',
          express: '^5.0.0',
          pg: '^8.0.0',
        },
      }),
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // delivery/SKILL.md uses {{project.name}}
    const deliveryDoc = await fs.readFile(
      path.join(tmpDir, '.claude', 'skills', 'delivery', 'SKILL.md'),
      'utf8',
    );
    expect(deliveryDoc).toContain('test-project');

    // root files should render project/runtime/stack variables
    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');

    expect(claudeMd).toContain('test-project');
    expect(claudeMd).toContain('yarn');
    expect(claudeMd).toContain('frontend,backend-api,postgres');

    expect(agentMd).toContain('test-project');
    expect(agentMd).toContain('frontend,backend-api,postgres');
  });

  it('does not install frontend skills for core-only project', async () => {
    // Don't create package.json with frontend deps -- so detectedPacks = ['core'] only
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Frontend skills should NOT exist
    const frontendSkillExists = await fileExists(
      path.join(tmpDir, '.claude', 'skills', 'frontend', 'SKILL.md'),
    );
    const frontendVueSkillExists = await fileExists(
      path.join(tmpDir, '.claude', 'skills', 'frontend-vue', 'SKILL.md'),
    );

    expect(frontendSkillExists).toBe(false);
    expect(frontendVueSkillExists).toBe(false);

    // Core skills should exist
    const deliveryExists = await fileExists(
      path.join(tmpDir, '.claude', 'skills', 'delivery', 'SKILL.md'),
    );
    expect(deliveryExists).toBe(true);
  });

  it('generates smart complexity scorecard in orchestrator agent', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const orchestratorContent = await fs.readFile(
      path.join(tmpDir, '.claude', 'agents', 'orchestrator.md'),
      'utf8',
    );

    expect(orchestratorContent).toContain('Classify Complexity');
    expect(orchestratorContent).toContain('Trivial');
  });

  it('installs frontend skills when frontend stack is detected', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'frontend-project',
        dependencies: { vue: '^2.7.0' },
      }),
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const frontendSkillExists = await fileExists(
      path.join(tmpDir, '.claude', 'skills', 'frontend', 'SKILL.md'),
    );
    expect(frontendSkillExists).toBe(true);
  });

  it('installs consolidated skills and ignores legacy/optional ones in core profile', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Consolidated skills should exist
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'debugging-toolkit', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'testing-quality', 'SKILL.md'))).toBe(true);

    // Legacy individual skills should NOT exist
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'systematic-debugging', 'SKILL.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'test-driven-development', 'SKILL.md'))).toBe(false);

    // Optional heavy skills should NOT exist in core profile
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'pdf-processing', 'SKILL.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'docx', 'SKILL.md'))).toBe(false);
  });

  it('clean-replaces docs and root guidance files on re-install', async () => {
    const existingProject = 'Existing project notes\nLine 2\n';
    const existingMemory = 'Existing memory notes\n';
    const existingClaude = 'Existing CLAUDE local rules\n';

    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'PROJECT.md'), existingProject);
    await fs.writeFile(path.join(tmpDir, 'docs', 'MEMORY.md'), existingMemory);
    await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), existingClaude);

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const projectDoc = await fs.readFile(path.join(tmpDir, 'docs', 'PROJECT.md'), 'utf8');
    const memoryDoc = await fs.readFile(path.join(tmpDir, 'docs', 'MEMORY.md'), 'utf8');
    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');

    expect(projectDoc.startsWith('# Project Context')).toBe(true);
    expect(memoryDoc.startsWith('# Project Memory')).toBe(true);
    expect(claudeMd.startsWith('# CLAUDE.md —')).toBe(true);

    // overwrite_with_backup strategy: old content is replaced, not preserved
    expect(projectDoc).not.toContain(existingProject);
    expect(memoryDoc).not.toContain(existingMemory);
    expect(claudeMd).not.toContain(existingClaude);
  });

  it('does not install unmanaged templates when auto-discovery is disabled', async () => {
    // Create an unmanaged template file
    await fs.mkdir(path.join(PACKAGE_ROOT, 'templates', 'extra'), { recursive: true });
    await fs.writeFile(path.join(PACKAGE_ROOT, 'templates', 'extra', 'unmanaged.md'), '# Unmanaged');

    try {
      const result = await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      });

      // Should NOT be installed because autoDiscoverTemplates is false in manifest
      const unmanagedExists = await fileExists(path.join(tmpDir, 'extra', 'unmanaged.md'));
      expect(unmanagedExists).toBe(false);
    } finally {
      // Cleanup
      await fs.rm(path.join(PACKAGE_ROOT, 'templates', 'extra'), { recursive: true, force: true });
    }
  });

  // ── Antigravity adapter tests ──

  it('installs only selected adapter items when adapter selection is provided', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      selectedAdapterItemIds: [
        'multi-antigravity-skills-link',
        'multi-antigravity-commands-link',
        'multi-antigravity-rules',
      ],
    });

    expect(await fileExists(path.join(tmpDir, '.antigravity', 'skills'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'commands'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'rules', 'rules.md'))).toBe(true);

    expect(await fileExists(path.join(tmpDir, '.antigravity', 'README.md'))).toBe(false);
  });

  it('skips all optional adapter items when adapter selection is empty', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      selectedAdapterItemIds: [],
    });

    expect(await fileExists(path.join(tmpDir, '.antigravity', 'skills'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'commands'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'rules', 'rules.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'README.md'))).toBe(false);
  });

  it('creates AGENTS.md for Antigravity', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const agentsMdExists = await fileExists(path.join(tmpDir, 'AGENTS.md'));
    expect(agentsMdExists).toBe(true);

    const content = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    expect(content).toContain('AGENTS.md');
    expect(content).toContain('.antigravity/skills/');
    expect(content).not.toContain('Codex');
    expect(content).not.toContain('Kilo Code');
  });

  it('creates skills and commands symlinks for Antigravity', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Check symlinks exist
    for (const linkPath of [
      '.antigravity/skills',
      '.antigravity/commands',
    ]) {
      const fullPath = path.join(tmpDir, linkPath);
      const stat = await fs.lstat(fullPath);
      expect(stat.isSymbolicLink()).toBe(true);

      // Verify symlink resolves to matching .claude directory
      const target = await fs.readlink(fullPath);
      const resolved = path.resolve(path.dirname(fullPath), target);
      const expectedDir = linkPath.includes('commands') ? 'commands' : 'skills';
      expect(resolved).toBe(path.join(tmpDir, '.claude', expectedDir));
    }
  });

  it('creates Antigravity commands, rules, and README', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.antigravity', 'commands'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'rules', 'rules.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.antigravity', 'README.md'))).toBe(true);
  });

  it('skills symlinks resolve to actual skill files', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // The canonical skill should exist
    const canonicalSkill = path.join(tmpDir, '.claude', 'skills', 'delivery', 'SKILL.md');
    expect(await fileExists(canonicalSkill)).toBe(true);

    // Reading through the symlink should yield the same content
    const viaSkillSymlink = path.join(tmpDir, '.antigravity', 'skills', 'delivery', 'SKILL.md');
    const canonicalSkillContent = await fs.readFile(canonicalSkill, 'utf8');
    const skillSymlinkContent = await fs.readFile(viaSkillSymlink, 'utf8');
    expect(skillSymlinkContent).toBe(canonicalSkillContent);

    // Commands should also be readable through adapter symlink
    const canonicalCommand = path.join(tmpDir, '.claude', 'commands', 'ukit', 'brainstorm.md');
    const viaCommandSymlink = path.join(tmpDir, '.antigravity', 'commands', 'ukit', 'brainstorm.md');
    expect(await fileExists(canonicalCommand)).toBe(true);
    const canonicalCommandContent = await fs.readFile(canonicalCommand, 'utf8');
    const commandSymlinkContent = await fs.readFile(viaCommandSymlink, 'utf8');
    expect(commandSymlinkContent).toBe(canonicalCommandContent);
  });

  it('multi-tool adapters are idempotent on second run', async () => {
    const pc = pathConfig();

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const result2 = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // All items should be unchanged on second run
    expect(result2.summary.create).toBe(0);
    expect(result2.summary.update).toBe(0);
  });

  it('handles backup correctly when regular directories exist at symlink paths', async () => {
    const pc = pathConfig();

    // Create regular directory where symlink should go
    await fs.mkdir(path.join(tmpDir, '.antigravity', 'skills'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.antigravity', 'skills', 'stale.txt'), 'old');

    // Install should NOT crash — link entries should be skipped during backup
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // Link entries were updated (replaced dirs with symlinks)
    expect(result.summary.update).toBeGreaterThan(0);

    // Symlink should now be in place
    const antigravityStat = await fs.lstat(path.join(tmpDir, '.antigravity', 'skills'));
    expect(antigravityStat.isSymbolicLink()).toBe(true);

    // Backup should NOT contain link entries (they can't be copied as files)
    const backedUpPaths = result.backup.files.map((file) => file.relativePath);
    expect(backedUpPaths).not.toContain(path.join('.antigravity', 'skills'));
  });
});
