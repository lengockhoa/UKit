import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const execFileAsync = promisify(execFile);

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
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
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
    const featureImplementerExists = await fileExists(
      path.join(tmpDir, '.claude', 'agents', 'feature-implementer.md'),
    );
    const bugDebuggerExists = await fileExists(
      path.join(tmpDir, '.claude', 'agents', 'bug-debugger.md'),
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
    const indexBuildExists = await fileExists(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'build-index.mjs'),
    );
    const indexLibExists = await fileExists(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
    );
    const codexReadmeExists = await fileExists(path.join(tmpDir, '.codex', 'README.md'));
    const codexSettingsExists = await fileExists(path.join(tmpDir, '.codex', 'settings.json'));
    const codexSettingsLocalExists = await fileExists(
      path.join(tmpDir, '.codex', 'settings.local.json'),
    );

    expect(ukitCommandExists).toBe(false);
    expect(deliveryExists).toBe(true);
    expect(orchestratorExists).toBe(false);
    expect(featureImplementerExists).toBe(true);
    expect(bugDebuggerExists).toBe(true);
    expect(docsProjectExists).toBe(true);
    expect(docsInstallExists).toBe(false);
    expect(docsUsageGuideExists).toBe(false);
    expect(docsMcpSummaryExists).toBe(false);
    expect(claudeMdExists).toBe(true);
    expect(agentMdExists).toBe(true);
    expect(indexBuildExists).toBe(true);
    expect(indexLibExists).toBe(true);
    expect(codexReadmeExists).toBe(true);
    expect(codexSettingsExists).toBe(true);
    expect(codexSettingsLocalExists).toBe(true);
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

  it('installs runnable index scripts for target-project bug triage', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const indexFilesExists = await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'));
    const indexSymbolsExists = await fileExists(path.join(tmpDir, '.cache', 'index', 'symbols.json'));

    expect(indexFilesExists).toBe(true);
    expect(indexSymbolsExists).toBe(true);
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

  it('preserves skip files on re-install', async () => {
    const pc = pathConfig();

    // Write conflicting files — CLAUDE.md/AGENTS.md use skip
    await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# Old CLAUDE.md\n');
    await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# Old AGENTS.md\n');

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(result.summary.skip).toBeGreaterThan(0);

    // CLAUDE.md and AGENTS.md use skip — user content is preserved
    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    expect(claudeMd).toContain('# Old CLAUDE.md');
    expect(agentsMd).toContain('# Old AGENTS.md');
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

  it('installs minimal agent set (feature + bug)', async () => {
    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const featureContent = await fs.readFile(
      path.join(tmpDir, '.claude', 'agents', 'feature-implementer.md'),
      'utf8',
    );
    const bugContent = await fs.readFile(
      path.join(tmpDir, '.claude', 'agents', 'bug-debugger.md'),
      'utf8',
    );

    expect(featureContent).toContain('Implement requested behavior');
    expect(bugContent).toContain('Systematic debugging');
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

  it('preserves user-filled docs and config files on re-install (skip strategy)', async () => {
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

    // skip strategy: existing user content is always preserved on re-install
    expect(projectDoc).toContain(existingProject);
    expect(memoryDoc).toContain(existingMemory);
    expect(claudeMd).toContain(existingClaude);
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
        'multi-antigravity-rules',
      ],
    });

    expect(await fileExists(path.join(tmpDir, '.antigravity', 'skills'))).toBe(true);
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

  it('creates skills symlink for Antigravity', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Check symlinks exist
    for (const linkPath of ['.antigravity/skills']) {
      const fullPath = path.join(tmpDir, linkPath);
      const stat = await fs.lstat(fullPath);
      expect(stat.isSymbolicLink()).toBe(true);

      // Verify symlink resolves to matching .claude directory
      const target = await fs.readlink(fullPath);
      const resolved = path.resolve(path.dirname(fullPath), target);
      expect(resolved).toBe(path.join(tmpDir, '.claude', 'skills'));
    }
  });

  it('creates Antigravity rules and README', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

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

  it('P0-1: install.json includes tracked files list after install', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    expect(Array.isArray(meta.files)).toBe(true);
    expect(meta.files.length).toBeGreaterThan(0);
    // Entries should be objects with relative path and type fields
    const first = meta.files[0];
    expect(typeof first.p).toBe('string');
    expect(typeof first.t).toBe('string');
    // Paths must be relative (no leading /)
    expect(first.p.startsWith('/')).toBe(false);
    // Should include a known core file
    expect(
      meta.files.some(
        (f) =>
          f.p.includes('feature-implementer.md') ||
          f.p.includes('bug-debugger.md') ||
          f.p.includes('AGENTS.md'),
      ),
    ).toBe(true);
  });

  it('P0-1: re-install accumulates files across runs (tracked files not lost)', async () => {
    const pc = pathConfig();

    // First run
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });
    const meta1 = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const count1 = meta1.files.length;

    // Second run (idempotent — writes are empty, but files should be retained)
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false });
    const meta2 = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));

    // File count must not drop on re-install
    expect(meta2.files.length).toBeGreaterThanOrEqual(count1);
  });

  it('P1: does not delete user files with legacy-named paths on fresh install', async () => {
    // Create files with legacy names BEFORE any UKit install — these must survive.
    // cleanupLegacyPaths() must NOT run on a fresh install (no prior install.json).
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'delivery.md'), '# My delivery notes');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Legacy cleanup must NOT have run — user files preserved
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'delivery.md'))).toBe(true);
  });

  it('P1: runs legacy cleanup on reinstall (when install.json exists)', async () => {
    // First install — creates install.json
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Simulate legacy files that would appear after an older UKit version
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'delivery.md'), '# legacy flat');
    // Second install — install.json now exists, so cleanup runs
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Legacy files should be cleaned up on reinstall
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'delivery.md'))).toBe(false);
  });

  it('preserves real directories at symlink paths (user content protected, not replaced)', async () => {
    const pc = pathConfig();

    // Create regular directory where symlink would go — simulates user content
    await fs.mkdir(path.join(tmpDir, '.antigravity', 'skills'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.antigravity', 'skills', 'user-content.txt'), 'important');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // Real directory must NOT be replaced — user content preserved
    const stat = await fs.lstat(path.join(tmpDir, '.antigravity', 'skills'));
    expect(stat.isDirectory()).toBe(true);
    expect(stat.isSymbolicLink()).toBe(false);
    const content = await fs.readFile(
      path.join(tmpDir, '.antigravity', 'skills', 'user-content.txt'),
      'utf8',
    );
    expect(content).toBe('important');
  });
});
