import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { runInstallAfterUpdate } from '../../src/core/update.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { runStatus } from '../../src/cli/commands/status.js';
import { fileExists } from '../helpers.js';
import { toSelectedAdapterItemIds, resolveOptionalToolKeys } from '../../src/cli/adapters.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const execFileAsync = promisify(execFile);

let tmpDir;

function computeStructuredRouteFingerprint(state) {
  const payload = {
    // Mirror of buildStructuredRouteFingerprintPayload (route-task.mjs).
    // C85-018 removed the session-volatile continuation/next-action/helper/
    // command fields — same request emits a stable join key now.
    skills: (state.activeSkills ?? []).map((item) => item.id),
    adapter: state.routingContext?.adapter ?? null,
    taskType: state.routingContext?.taskType ?? null,
    previousContextLine: state.previousContext?.line ?? null,
    previousContextIds: [...new Set((state.previousContext?.selectedIds ?? []).filter(Boolean))],
    recentOutputLine: state.recentOutput?.line ?? null,
    policyMode: state.routeSummary?.policyMode ?? null,
    executionMode: state.routeSummary?.executionMode ?? null,
    approachRiskLevel: state.routeSummary?.approachSelector?.riskLevel ?? null,
    approachContextPolicy: state.routeSummary?.approachSelector?.contextPolicy ?? null,
    approachVerificationPolicy: state.routeSummary?.approachSelector?.verificationPolicy ?? null,
    approachCompletionRule: state.routeSummary?.approachSelector?.completionRule ?? null,
    completionRule: state.routeSummary?.executionContract?.completionRule ?? null,
    preferredOrder: [...new Set((state.routeSummary?.preferredOrder ?? []).filter(Boolean))],
  };

  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
  return `routefp-v3:${digest}`;
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
    // Mirrors buildPathConfig (src/core/paths.js): production always supplies a
    // backup root, so the suite exercises overwrite_with_backup and the
    // C92-C-02 prune-backup lane rather than the refusal fallback.
    backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
  };
}

describe('install pipeline integration', { timeout: 60_000 }, () => {
  it('continues install when the optional packaged .gitignore template is missing', async () => {
    const templatesWithoutGitignore = path.join(tmpDir, 'templates-without-gitignore');
    await fs.cp(path.join(PACKAGE_ROOT, 'template_project'), templatesWithoutGitignore, { recursive: true });
    await fs.rm(path.join(templatesWithoutGitignore, '.gitignore'), { force: true });

    const pc = {
      ...pathConfig(),
      templatesRoot: templatesWithoutGitignore,
    };

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    await expect(fs.access(path.join(tmpDir, 'AGENTS.md'))).resolves.toBeUndefined();
    const gitignore = await fs.readFile(path.join(tmpDir, '.gitignore'), 'utf8');
    expect(gitignore).toContain('node_modules/');
    expect(gitignore).toContain('# UKit generated (do not edit)');
    expect(gitignore).toContain('.ukit/');
  });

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
    const smallTaskMaintainerExists = await fileExists(
      path.join(tmpDir, '.claude', 'agents', 'ukit-small-task-maintainer.md'),
    );
    const docsProjectExists = await fileExists(
      path.join(tmpDir, 'docs', 'PROJECT.md'),
    );
    const docsAiHandoffExists = await fileExists(
      path.join(tmpDir, 'docs', 'AI_HANDOFF', 'ACTIVE.md'),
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
    const impactContextExists = await fileExists(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'impact-context.mjs'),
    );
    const codexReadmeExists = await fileExists(path.join(tmpDir, '.codex', 'README.md'));
    const codexSettingsExists = await fileExists(path.join(tmpDir, '.codex', 'settings.json'));
    const codexSettingsLocalExists = await fileExists(
      path.join(tmpDir, '.codex', 'settings.local.json'),
    );
    const opencodeConfigExists = await fileExists(path.join(tmpDir, 'opencode.json'));
    const runtimeConfigExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'config.json'));
    const promptCacheExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'));
    const compactHistoryExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-history.json'));
    const compactPressureExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'));
    const outputHistoryExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'));
    const userMemoryExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'memory', 'user.json'));
    const projectMemorySeedExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', '.gitkeep'));
    const sessionMemorySeedExists = await fileExists(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', '.gitkeep'));

    expect(ukitCommandExists).toBe(false);
    expect(deliveryExists).toBe(true);
    expect(orchestratorExists).toBe(false);
    expect(featureImplementerExists).toBe(true);
    expect(bugDebuggerExists).toBe(true);
    expect(smallTaskMaintainerExists).toBe(true);

    // Worker agents are dispatched by the main agent, not exposed to an end user. A direct
    // "ask user" exit leaves the parent idle with no continuation, so preserve the hand-back
    // contract in the actual installed copies as well as in the template source.
    const [installedImplementer, installedDebugger] = await Promise.all([
      fs.readFile(path.join(tmpDir, '.claude', 'agents', 'feature-implementer.md'), 'utf8'),
      fs.readFile(path.join(tmpDir, '.claude', 'agents', 'bug-debugger.md'), 'utf8'),
    ]);
    expect(installedImplementer).not.toMatch(/^\s*-\s+.*→\s*ask (?:the )?user\b/im);
    expect(installedImplementer).toContain('parent agent');
    expect(installedDebugger).not.toMatch(/^\s*-\s+.*→\s*ask (?:the )?user\b/im);
    expect(installedDebugger).toContain('parent agent');
    expect(docsProjectExists).toBe(true);
    expect(docsAiHandoffExists).toBe(true);
    expect(docsInstallExists).toBe(false);
    expect(docsUsageGuideExists).toBe(false);
    expect(docsMcpSummaryExists).toBe(false);
    expect(claudeMdExists).toBe(true);
    expect(agentMdExists).toBe(true);
    expect(indexBuildExists).toBe(true);
    expect(indexLibExists).toBe(true);
    expect(impactContextExists).toBe(true);
    expect(codexReadmeExists).toBe(true);
    expect(codexSettingsExists).toBe(true);
    expect(codexSettingsLocalExists).toBe(true);
    // OpenCode support was removed — install must never write opencode.json.
    expect(opencodeConfigExists).toBe(false);
    expect(runtimeConfigExists).toBe(true);
    expect(promptCacheExists).toBe(true);
    expect(compactHistoryExists).toBe(true);
    expect(compactPressureExists).toBe(true);
    expect(outputHistoryExists).toBe(true);
    expect(userMemoryExists).toBe(true);
    expect(projectMemorySeedExists).toBe(true);
    expect(sessionMemorySeedExists).toBe(true);
  });

  it('keeps installed UKit files ignored in a fresh git repo', async () => {
    await execFileAsync('git', ['init', '-q'], { cwd: tmpDir });

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const { stdout } = await execFileAsync(
      'git',
      ['status', '--short', '--untracked-files=all'],
      { cwd: tmpDir },
    );

    expect(stdout).not.toContain('.claude/');
    expect(stdout).not.toContain('.codex/');
    expect(stdout).not.toContain('AGENTS.md');
    expect(stdout).not.toContain('CLAUDE.md');
  });

  it('migrates the legacy visible ukit runtime into hidden .ukit/ on reinstall', async () => {
    const pc = pathConfig();

    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', '.ukit'), { recursive: true });
    await fs.writeFile(
      pc.installMetaPath,
      JSON.stringify({ tool: 'ukit', version: '1.1.5', files: [] }, null, 2),
    );
    await fs.mkdir(path.join(tmpDir, 'ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'ukit', 'README.md'), '# legacy runtime\n');
    await fs.writeFile(
      path.join(tmpDir, 'ukit', 'storage', 'config.json'),
      JSON.stringify({ version: '1.1.5', agent: 'claude-code' }, null, 2),
    );
    await fs.writeFile(
      path.join(tmpDir, 'ukit', 'storage', 'cache', 'prompt-cache.json'),
      JSON.stringify({ entries: [] }, null, 2),
    );

    await runInstallPipeline({
      packageVersion: '1.3.0',
      pathConfig: pc,
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.ukit', 'README.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.ukit', 'storage', 'config.json'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, 'ukit'))).toBe(false);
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

  it('does not track skip-strategy docs and local settings as uninstall-owned files', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const trackedPaths = new Set(
      (meta.files ?? [])
        .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
        .filter(Boolean),
    );

    expect(trackedPaths.has('docs/PROJECT.md')).toBe(false);
    expect(trackedPaths.has('docs/MEMORY.md')).toBe(false);
    expect(trackedPaths.has('docs/AI_HANDOFF/ACTIVE.md')).toBe(false);
    expect(trackedPaths.has('docs/WORKLOG.md')).toBe(false);
    // CLAUDE.md/AGENTS.md now use overwrite_with_backup — they ARE tracked for uninstall
    expect(trackedPaths.has('CLAUDE.md')).toBe(true);
    expect(trackedPaths.has('AGENTS.md')).toBe(true);
    expect(trackedPaths.has('.claude/settings.local.json')).toBe(false);
    expect(trackedPaths.has('.codex/settings.local.json')).toBe(false);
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

    // Write conflicting files — CLAUDE.md/AGENTS.md now use overwrite_with_backup; docs use skip
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs/PROJECT.md'), '# Old Project\n');
    await fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# Old CLAUDE.md\n');
    await fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# Old AGENTS.md\n');

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(result.summary.skip).toBeGreaterThan(0);

    // CLAUDE.md and AGENTS.md use overwrite_with_backup — content is overwritten with backup
    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    expect(claudeMd).not.toContain('# Old CLAUDE.md');
    expect(agentsMd).not.toContain('# Old AGENTS.md');

    // docs/PROJECT.md uses skip — user content is preserved
    const projectMd = await fs.readFile(path.join(tmpDir, 'docs/PROJECT.md'), 'utf8');
    expect(projectMd).toContain('# Old Project');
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
    expect(claudeMd).toContain('.ukit/storage/config.json');
    expect(claudeMd).toContain('ukit memory export');
    expect(claudeMd).toContain('ukit memory recall');
    expect(agentMd).toContain('.ukit/storage/config.json');
    expect(agentMd).toContain('ukit memory recall');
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

  it('installs core agent set (feature + bug + UKit small-task maintainer)', async () => {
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
    const smallTaskContent = await fs.readFile(
      path.join(tmpDir, '.claude', 'agents', 'ukit-small-task-maintainer.md'),
      'utf8',
    );

    expect(featureContent).toContain('Implement requested behavior');
    expect(bugContent).toContain('Systematic debugging');
    expect(smallTaskContent).toContain("UKit's internal small-task maintainer");
    expect(smallTaskContent).toContain('.ukit/storage/config.json');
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
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'code-review', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'repo-maintenance', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'docs-quality', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'next-step', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'update-status', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'testing-quality', 'SKILL.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'docker-packaging', 'SKILL.md'))).toBe(true);

    // Legacy individual skills should NOT exist
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'systematic-debugging', 'SKILL.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'test-driven-development', 'SKILL.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'docs-manager', 'SKILL.md'))).toBe(false);

    // Optional heavy skills should NOT exist in core profile
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'pdf-processing', 'SKILL.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'docx', 'SKILL.md'))).toBe(false);
  });

  it('installs full companion bundles for default hidden skills that need references, scripts, or assets', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'nuxt-skill-bundles-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
        },
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'research', 'REFERENCE.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'pptx', 'html2pptx.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', '_shared', 'ooxml', 'scripts', 'validate.py'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'pdf', 'scripts', 'fill_fillable_fields.py'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'pdf-processing-pro', 'FORMS.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'canvas-design', 'canvas-fonts', 'Outfit-Regular.ttf'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'frontend-vue', 'composables', 'useSession.js'))).toBe(true);

    const pptxOoxmlPath = path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml');
    const pptxOoxmlStat = await fs.lstat(pptxOoxmlPath);
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(true);
    expect(
      await fs.readFile(path.join(pptxOoxmlPath, 'scripts', 'validate.py'), 'utf8'),
    ).toContain('PPTXSchemaValidator');
  });

  it('migrates a previously managed pptx ooxml directory into the shared symlink on reinstall', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml', 'scripts'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml', 'scripts', 'validate.py'),
      'legacy validate script\n',
      'utf8',
    );
    await fs.mkdir(path.dirname(pathConfig().installMetaPath), { recursive: true });
    await fs.writeFile(
      pathConfig().installMetaPath,
      JSON.stringify({
        tool: 'ukit',
        version: '0.0.9-test',
        files: [
          { p: '.claude/skills/pptx/ooxml/scripts/validate.py', t: 'skill' },
        ],
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const pptxOoxmlPath = path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml');
    const pptxOoxmlStat = await fs.lstat(pptxOoxmlPath);
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', '_shared', 'ooxml', 'scripts', 'validate.py'))).toBe(true);
    expect(
      await fs.readFile(path.join(pptxOoxmlPath, 'scripts', 'validate.py'), 'utf8'),
    ).toContain('PPTXSchemaValidator');
  });

  it('does not replace a previously managed pptx ooxml directory when it also contains an untracked empty subdirectory', async () => {
    const pptxOoxmlPath = path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml');
    await fs.mkdir(path.join(pptxOoxmlPath, 'scripts'), { recursive: true });
    await fs.writeFile(
      path.join(pptxOoxmlPath, 'scripts', 'validate.py'),
      'legacy validate script\n',
      'utf8',
    );
    await fs.mkdir(path.join(pptxOoxmlPath, 'user-empty-lane'), { recursive: true });
    await fs.mkdir(path.dirname(pathConfig().installMetaPath), { recursive: true });
    await fs.writeFile(
      pathConfig().installMetaPath,
      JSON.stringify({
        tool: 'ukit',
        version: '0.0.9-test',
        files: [
          { p: '.claude/skills/pptx/ooxml/scripts/validate.py', t: 'skill' },
        ],
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const pptxOoxmlStat = await fs.lstat(pptxOoxmlPath);
    expect(pptxOoxmlStat.isDirectory()).toBe(true);
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(false);
    expect(await fileExists(path.join(pptxOoxmlPath, 'user-empty-lane'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', '_shared', 'ooxml', 'scripts', 'validate.py'))).toBe(true);
  });

  it('does not replace an empty real pptx ooxml directory on reinstall when ownership is ambiguous', async () => {
    const pptxOoxmlPath = path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml');
    await fs.mkdir(pptxOoxmlPath, { recursive: true });
    await fs.mkdir(path.dirname(pathConfig().installMetaPath), { recursive: true });
    await fs.writeFile(
      pathConfig().installMetaPath,
      JSON.stringify({
        tool: 'ukit',
        version: '0.0.9-test',
        files: [
          { p: '.claude/skills/pptx/ooxml/scripts/validate.py', t: 'skill' },
        ],
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const pptxOoxmlStat = await fs.lstat(pptxOoxmlPath);
    expect(pptxOoxmlStat.isDirectory()).toBe(true);
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', '_shared', 'ooxml', 'scripts', 'validate.py'))).toBe(true);
  });

  it('does not delete a previously managed pptx ooxml directory during dry-run preview', async () => {
    const pptxOoxmlPath = path.join(tmpDir, '.claude', 'skills', 'pptx', 'ooxml');
    await fs.mkdir(path.join(pptxOoxmlPath, 'scripts'), { recursive: true });
    await fs.writeFile(
      path.join(pptxOoxmlPath, 'scripts', 'validate.py'),
      'legacy validate script\n',
      'utf8',
    );
    await fs.mkdir(path.dirname(pathConfig().installMetaPath), { recursive: true });
    await fs.writeFile(
      pathConfig().installMetaPath,
      JSON.stringify({
        tool: 'ukit',
        version: '0.0.9-test',
        files: [
          { p: '.claude/skills/pptx/ooxml/scripts/validate.py', t: 'skill' },
        ],
      }, null, 2),
      'utf8',
    );

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: true,
    });

    const pptxOoxmlStat = await fs.lstat(pptxOoxmlPath);
    expect(pptxOoxmlStat.isDirectory()).toBe(true);
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(false);
    expect(
      await fs.readFile(path.join(pptxOoxmlPath, 'scripts', 'validate.py'), 'utf8'),
    ).toBe('legacy validate script\n');
    expect(result.summary.create + result.summary.update).toBeGreaterThan(0);
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', '_shared', 'ooxml'))).toBe(false);
  });

  it('ships non-empty frontend-vue reference components in the installed hidden skill bundle', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'frontend-vue-bundle-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
        },
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const filesToCheck = [
      path.join(tmpDir, '.claude', 'skills', 'frontend-vue', 'components', 'ControlMobile', 'Dropdownlist.vue'),
      path.join(tmpDir, '.claude', 'skills', 'frontend-vue', 'components', 'View', 'Form.vue'),
    ];

    for (const filePath of filesToCheck) {
      const stat = await fs.stat(filePath);
      expect(stat.size, `${path.relative(tmpDir, filePath)} should not be empty`).toBeGreaterThan(0);
    }
  });

  it('keeps default security skill project-local instead of requiring home-directory skills', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const securitySkill = await fs.readFile(
      path.join(tmpDir, '.claude', 'skills', 'discover-security', 'SKILL.md'),
      'utf8',
    );

    expect(securitySkill).toContain('.claude/skills/code-review/SKILL.md');
    expect(securitySkill).not.toContain('~/.claude/skills/security');
  });

  it('routes documentation intents to the project-local docs-quality skill', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');

    expect(claudeMd).toContain('.claude/skills/docs-quality/SKILL.md');
    expect(agentsMd).toContain('.claude/skills/docs-quality/SKILL.md');
  });

  it('tells Claude and Codex to auto-activate matching skills from prompt and tool signals', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    const codexReadme = await fs.readFile(path.join(tmpDir, '.codex', 'README.md'), 'utf8');
    const codexSettings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.codex', 'settings.json'), 'utf8'),
    );

    expect(claudeMd).toContain('auto-activate the matching skill immediately');
    expect(agentsMd).toContain('auto-activate the matching skill immediately');
    expect(codexReadme).toContain('auto-activate the matching skill immediately');
    expect(claudeMd).toContain('Do not ask normal contributors to run internal helper commands');
    expect(codexReadme).toContain('Treat helper commands as internal orchestration');
    expect(claudeMd).toContain('treat it as an internal continuation step, not a stopping point');
    expect(agentsMd).toContain('treat it as an internal continuation step');
    expect(codexReadme).toContain('treat it as internal continuation');
    expect(codexReadme).toContain('.ukit/storage/config.json');
    expect(codexReadme).toContain('ukit status');
    expect(codexSettings.skillRouter.autoActivateOnPromptOrToolSignals).toBe(true);
    expect(codexSettings.skillRouter.preferToolEvidenceAfterPrompt).toBe(true);
    expect(codexSettings.skillRouter.contextBridge.enabled).toBe(true);
    expect(codexSettings.skillRouter.contextBridge.includeStyleFiles).toBe(true);
    expect(codexSettings.skillRouter.promptSignals.review).toContain('code-review');
    expect(codexSettings.skillRouter.toolSignals.bashTriage).toContain('debugging-toolkit');
  });

  it('installs the Claude skill-router hook and wires it to prompt/tool hook events', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    expect(await fileExists(path.join(tmpDir, '.claude', 'hooks', 'skill-router.sh'))).toBe(true);
    expect(settings.hooks.UserPromptSubmit).toBeTruthy();

    const preToolHookCommands = settings.hooks.PreToolUse
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');
    const promptHookCommands = settings.hooks.UserPromptSubmit
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');

    expect(preToolHookCommands.some((command) => command.includes('skill-router.sh'))).toBe(true);
    expect(promptHookCommands.some((command) => command.includes('skill-router.sh'))).toBe(true);
  });

  it('does not wire skill-router into the Read|Grep|Glob chain (reduced per-call overhead; UserPromptSubmit + Edit/Write still carry it)', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    const readOnlyMatcherEntry = settings.hooks.PreToolUse.find(
      (entry) => entry.matcher === 'Read|Grep|Glob',
    );

    expect(readOnlyMatcherEntry).toBeTruthy();
    expect(
      (readOnlyMatcherEntry.hooks || []).some((hook) => String(hook.command || '').includes('skill-router.sh')),
    ).toBe(false);
  });

  it('installs the Claude output compression hook on PostToolUse for Bash commands', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    expect(await fileExists(path.join(tmpDir, '.claude', 'hooks', 'compress-output.sh'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'runtime', 'output-compression.mjs'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'hooks', 'compress-output.mjs'))).toBe(true);

    const postToolHookCommands = (settings.hooks.PostToolUse || [])
      .filter((entry) => entry.matcher === 'Bash')
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');

    // v4 M6: the chain runs the in-proc module step; compress-output.sh stays as the direct-spawn wrapper.
    expect(postToolHookCommands.some((command) => command.includes('compress-output.mjs\":12'))).toBe(true);
  });

  it('ships the verification guard hook file and wires it into the default Bash chain (BUG-C21-16)', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    expect(await fileExists(path.join(tmpDir, '.claude', 'hooks', 'verification-guard.sh'))).toBe(true);

    const bashPreToolHookCommands = settings.hooks.PreToolUse
      .filter((entry) => entry.matcher === 'Bash')
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');

    // TASK-234: each matcher group is consolidated into one hook-chain-runner
    // command that lists its scripts in execution order — assert ordering on
    // the joined command sequence (script position), not array position.
    const bashChain = bashPreToolHookCommands.join(' ');
    const guardIndex = bashChain.indexOf('verification-guard.mjs');
    // TASK-005: block-dangerous now runs as an .mjs module step in the chain.
    const dangerousIndex = bashChain.indexOf('block-dangerous.mjs');

    // BUG-C21-16: shipped-but-never-registered was a silent dead gate; it is an
    // advisory PreToolUse Bash hook, so it belongs in this chain after the gates.
    expect(guardIndex).toBeGreaterThanOrEqual(0);
    expect(bashPreToolHookCommands.some((command) => command.includes('skill-router.sh'))).toBe(false);
    expect(dangerousIndex).toBeGreaterThanOrEqual(0);
    expect(dangerousIndex).toBeLessThan(guardIndex);
  });

  it('installs Safe Patch Protocol helpers and wires them before skill-router on Edit/Write', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    for (const rel of [
      '.claude/hooks/stale-spec-guard.sh',
      '.claude/hooks/pre-edit-backup.sh',
      '.claude/hooks/protect-files.mjs',
      '.claude/hooks/stale-spec-guard.mjs',
      '.claude/hooks/pre-edit-backup.mjs',
      '.claude/hooks/post-edit-verify.sh',
      '.claude/ukit/runtime/text-profile.mjs',
      '.claude/ukit/runtime/safe-patch-core.mjs',
      '.claude/ukit/index/stale-spec-check.mjs',
      '.claude/ukit/index/anchor-search.mjs',
      '.claude/ukit/index/safe-patch.mjs',
      '.claude/ukit/index/pre-edit-backup.mjs',
      '.claude/ukit/index/post-edit-verify.mjs',
    ]) {
      expect(await fileExists(path.join(tmpDir, rel))).toBe(true);
    }

    const editWriteHookCommands = settings.hooks.PreToolUse
      .filter((entry) => entry.matcher === 'Edit|Write')
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');

    // TASK-234: consolidated chain-runner command lists scripts in execution
    // order — assert script ordering inside the joined command sequence.
    const editWriteChain = editWriteHookCommands.join(' ');
    const protectIndex = editWriteChain.indexOf('protect-files.mjs');
    const staleIndex = editWriteChain.indexOf('stale-spec-guard.mjs');
    const backupIndex = editWriteChain.indexOf('pre-edit-backup.mjs');
    const routerIndex = editWriteChain.indexOf('skill-router.sh');

    expect(protectIndex).toBeGreaterThanOrEqual(0);
    expect(staleIndex).toBeGreaterThan(protectIndex);
    expect(backupIndex).toBeGreaterThan(staleIndex);
    expect(routerIndex).toBeGreaterThan(backupIndex);

    const postEditHookCommands = (settings.hooks.PostToolUse || [])
      .filter((entry) => entry.matcher === 'Edit|Write')
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');
    expect(postEditHookCommands.some((command) => command.includes('post-edit-verify.sh'))).toBe(true);
  });

  it('ships every packaged .claude/ukit/runtime module so relative imports resolve in the installed tree', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Generic completeness contract: the installed runtime dir must mirror the packaged
    // one file-for-file. autoDiscoverTemplates:false silently skips any template file the
    // manifest does not enumerate, which is how new runtime modules (async-lock.mjs,
    // hook-process.mjs, transcript-tail.mjs, ...) went missing and broke imports of the
    // installed execution-ledger.mjs. Pinning the whole dir makes a new module install
    // automatically instead of needing a manifest edit.
    const packagedRuntimeDir = path.join(PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
    const installedRuntimeDir = path.join(tmpDir, '.claude', 'ukit', 'runtime');
    const collectRelativeFiles = async (dir) => {
      const out = [];
      for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
        if (entry.name === '.DS_Store') continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          out.push(...(await collectRelativeFiles(fullPath)).map((rel) => path.join(entry.name, rel)));
        } else if (entry.isFile()) {
          out.push(entry.name);
        }
      }
      return out;
    };

    const packagedFiles = await collectRelativeFiles(packagedRuntimeDir);
    expect(packagedFiles.length).toBeGreaterThan(0);
    const missingInstalled = [];
    for (const rel of packagedFiles) {
      if (!(await fileExists(path.join(installedRuntimeDir, rel)))) {
        missingInstalled.push(rel);
      }
    }
    expect(missingInstalled, `installed runtime tree misses packaged files: ${missingInstalled.join(', ')}`).toEqual([]);

    // Every relative import of an installed runtime module must resolve to an installed
    // file — the failure mode users actually hit (ESM resolution error at hook time).
    const resolveFailureMessages = [];
    for (const rel of packagedFiles) {
      if (!rel.endsWith('.mjs')) continue;
      const source = await fs.readFile(path.join(installedRuntimeDir, rel), 'utf8');
      const importSpecifiers = [...source.matchAll(/(?:from\s+|import\()\s*['"](\.\.?\/[^'"]+)['"]/g)]
        .map((match) => match[1]);
      for (const specifier of importSpecifiers) {
        const resolvedFromInstaller = path.resolve(installedRuntimeDir, path.dirname(rel), specifier);
        if (!(await fileExists(resolvedFromInstaller))) {
          resolveFailureMessages.push(`${rel} imports ${specifier} (missing: ${path.relative(tmpDir, resolvedFromInstaller)})`);
        }
      }
    }
    expect(
      resolveFailureMessages,
      `installed runtime modules have unresolved relative imports:\n${resolveFailureMessages.join('\n')}`,
    ).toEqual([]);
  });

  it('teaches post-compaction context to reuse compact routed lanes from shared route memory', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const reinjectHook = await fs.readFile(
      path.join(tmpDir, '.claude', 'hooks', 'reinject-context.sh'),
      'utf8',
    );

    expect(reinjectHook).toContain('Recent routed lane');
    expect(reinjectHook).toContain('skill-router-state.json');
  });

  it('teaches Codex and reinject hooks to prefer compact verification lanes derived from routed context', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const codexSettings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.codex', 'settings.json'), 'utf8'),
    );
    const reinjectHook = await fs.readFile(
      path.join(tmpDir, '.claude', 'hooks', 'reinject-context.sh'),
      'utf8',
    );

    expect(codexSettings.skillRouter.verificationBridge.enabled).toBe(true);
    expect(codexSettings.skillRouter.verificationBridge.preferTargetedVerificationFromContext).toBe(true);
    expect(codexSettings.skillRouter.verificationBridge.executionPolicy.autoRunTargetedVerificationWhenSafe).toBe(true);
    expect(codexSettings.skillRouter.verificationBridge.executionPolicy.enforceTargetedBeforeBroadWhenLocalized).toBe(true);
    expect(codexSettings.skillRouter.verificationBridge.executionPolicy.preserveLastExplicitPromptAcrossToolSignals).toBe(true);
    expect(codexSettings.skillRouter.verificationBridge.executionPolicy.askBeforeBroadVerificationWithoutRelatedTests).toBe(true);
    expect(reinjectHook).toContain('Recent routed lane');
    expect(reinjectHook).toContain('policy=');
  });

  it('installs the index verification helper for AI-driven verify lanes', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'index', 'verify-context.mjs'))).toBe(true);
  });

  it('reuses cached resolve-context helper results when the indexed snapshot and request are unchanged', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const resolveCountPath = path.join(tmpDir, 'resolve-context-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'resolve-context-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('Fix failing AdminHome test');
    expect(cache.requestKey).not.toContain('"intent"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('keeps multiple recent resolve-context helper results so alternating lookups do not thrash the cache', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const resolveCountPath = path.join(tmpDir, 'resolve-context-lru-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/pages/AdminReports.js' ? 'tests/pages/AdminReports.test.js' : 'tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: targetFile === 'src/pages/AdminReports.js' ? 'tests/pages/AdminReports.test.js' : 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix AdminReports test',
        '--target',
        'src/pages/AdminReports.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');

    const cache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'resolve-context-cache.json'), 'utf8'),
    );
    expect(Array.isArray(cache.entries)).toBe(true);
    expect(cache.entries).toHaveLength(2);
  });

  it('checks fresh index state with one generatedAt read plus one source-aware stale check in resolve-context helper', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const counterPath = path.join(tmpDir, 'resolve-context-freshness-counts.json');
    await fs.writeFile(counterPath, JSON.stringify({ generatedAt: 0, stale: 0, build: 0 }), 'utf8');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function bump(key) {
  const counts = JSON.parse(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'));
  counts[key] = (counts[key] ?? 0) + 1;
  await fs.writeFile(${JSON.stringify(counterPath)}, JSON.stringify(counts), 'utf8');
}

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  await bump('build');
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  await bump('stale');
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  await bump('generatedAt');
  return Date.now();
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    const counts = JSON.parse(await fs.readFile(counterPath, 'utf8'));
    expect(counts).toEqual({
      generatedAt: 1,
      stale: 1,
      build: 0,
    });
  });

  it('reuses build freshness output on stale resolve-context helper rebuilds instead of rereading generatedAt', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const counterPath = path.join(tmpDir, 'resolve-context-stale-counts.json');
    await fs.writeFile(counterPath, JSON.stringify({ generatedAt: 0, stale: 0, build: 0 }), 'utf8');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function bump(key) {
  const counts = JSON.parse(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'));
  counts[key] = (counts[key] ?? 0) + 1;
  await fs.writeFile(${JSON.stringify(counterPath)}, JSON.stringify(counts), 'utf8');
}

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  await bump('build');
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000123,
  };
}

export async function isIndexStale() {
  await bump('stale');
  return true;
}

export async function getIndexArtifactGeneratedAt() {
  await bump('generatedAt');
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    const counts = JSON.parse(await fs.readFile(counterPath, 'utf8'));
    expect(counts).toEqual({
      generatedAt: 1,
      stale: 1,
      build: 1,
    });
  });

  it('keeps shipped resolve-context and verify-context intents free of flag values', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const callsPath = path.join(tmpDir, 'helper-intent-calls.json');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function recordCall(call) {
  let entries = [];
  try {
    entries = JSON.parse(await fs.readFile(${JSON.stringify(callsPath)}, 'utf8'));
  } catch {}
  entries.push(call);
  await fs.writeFile(${JSON.stringify(callsPath)}, JSON.stringify(entries), 'utf8');
}

export async function resolveContext({ intent = '', targetFile, taskType }) {
  await recordCall({ intent, targetFile, taskType });
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const helperArgs = [
      'Fix failing AdminHome test',
      '--target',
      'src/pages/AdminHome.js',
      '--type',
      'simple',
    ];

    await execFileAsync('node', ['.claude/ukit/index/resolve-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync('node', ['.claude/ukit/index/verify-context.mjs', ...helperArgs], { cwd: tmpDir });

    const calls = JSON.parse(await fs.readFile(callsPath, 'utf8'));
    expect(calls).toEqual([
      {
        intent: 'Fix failing AdminHome test',
        targetFile: 'src/pages/AdminHome.js',
        taskType: 'simple',
      },
    ]);
  });

  it('keeps shipped query-index and triage positional text free of flag values', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const callsPath = path.join(tmpDir, 'helper-query-calls.json');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function recordCall(call) {
  let entries = [];
  try {
    entries = JSON.parse(await fs.readFile(${JSON.stringify(callsPath)}, 'utf8'));
  } catch {}
  entries.push(call);
  await fs.writeFile(${JSON.stringify(callsPath)}, JSON.stringify(entries), 'utf8');
}

export async function queryCodeIndex({ query, limit }) {
  await recordCall({ kind: 'query', query, limit });
  return [];
}

export async function triageBug({ signature }) {
  await recordCall({ kind: 'triage', signature });
  return {
    lane: 'fast',
    confidence: 0.9,
    signature,
    suspectFiles: ['src/core/fileOps.js'],
    analogFiles: [],
    recommendedTestCommand: 'yarn test tests/core/fileOps.test.js',
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
        '--limit',
        '3',
        '--root',
        tmpDir,
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
        '--root',
        tmpDir,
      ],
      { cwd: tmpDir },
    );

    const calls = JSON.parse(await fs.readFile(callsPath, 'utf8'));
    expect(calls).toEqual([
      {
        kind: 'query',
        query: 'writeFileAtomic EACCES',
        limit: 3,
      },
      {
        kind: 'triage',
        signature: 'writeFileAtomic EACCES',
      },
    ]);
  });

  it('checks fresh index state with one generatedAt read plus one source-aware stale check in query-index and triage helpers', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const counterPath = path.join(tmpDir, 'query-triage-freshness-counts.json');
    await fs.writeFile(
      counterPath,
      JSON.stringify({
        query: { generatedAt: 0, stale: 0, build: 0 },
        triage: { generatedAt: 0, stale: 0, build: 0 },
      }),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function currentHelper() {
  const script = String(process.argv[1] || '');
  if (script.includes('triage.mjs')) return 'triage';
  return 'query';
}

async function bump(key) {
  const helper = currentHelper();
  const counts = JSON.parse(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'));
  counts[helper][key] = (counts[helper][key] ?? 0) + 1;
  await fs.writeFile(${JSON.stringify(counterPath)}, JSON.stringify(counts), 'utf8');
}

export async function queryCodeIndex() {
  return [];
}

export async function triageBug({ signature }) {
  return {
    lane: 'fast',
    confidence: 0.9,
    signature,
    suspectFiles: ['src/core/fileOps.js'],
    analogFiles: [],
    recommendedTestCommand: 'yarn test tests/core/fileOps.test.js',
  };
}

export async function buildCodeIndex() {
  await bump('build');
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  await bump('stale');
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  await bump('generatedAt');
  return Date.now();
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    const counts = JSON.parse(await fs.readFile(counterPath, 'utf8'));
    expect(counts).toEqual({
      query: {
        generatedAt: 1,
        stale: 1,
        build: 0,
      },
      triage: {
        generatedAt: 1,
        stale: 1,
        build: 0,
      },
    });
  });

  it('reuses build freshness output on stale query-index and triage helper rebuilds instead of rereading generatedAt', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const counterPath = path.join(tmpDir, 'query-triage-stale-counts.json');
    await fs.writeFile(
      counterPath,
      JSON.stringify({
        query: { generatedAt: 0, stale: 0, build: 0 },
        triage: { generatedAt: 0, stale: 0, build: 0 },
      }),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function currentHelper() {
  const script = String(process.argv[1] || '');
  if (script.includes('triage.mjs')) return 'triage';
  return 'query';
}

async function bump(key) {
  const helper = currentHelper();
  const counts = JSON.parse(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'));
  counts[helper][key] = (counts[helper][key] ?? 0) + 1;
  await fs.writeFile(${JSON.stringify(counterPath)}, JSON.stringify(counts), 'utf8');
}

export async function queryCodeIndex() {
  return [];
}

export async function triageBug({ signature }) {
  return {
    lane: 'fast',
    confidence: 0.9,
    signature,
    suspectFiles: ['src/core/fileOps.js'],
    analogFiles: [],
    recommendedTestCommand: 'yarn test tests/core/fileOps.test.js',
  };
}

export async function buildCodeIndex() {
  await bump('build');
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000123,
  };
}

export async function isIndexStale() {
  await bump('stale');
  return true;
}

export async function getIndexArtifactGeneratedAt() {
  await bump('generatedAt');
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    const counts = JSON.parse(await fs.readFile(counterPath, 'utf8'));
    expect(counts).toEqual({
      query: {
        generatedAt: 1,
        stale: 1,
        build: 1,
      },
      triage: {
        generatedAt: 1,
        stale: 1,
        build: 1,
      },
    });
  });

  it('reuses cached query-index helper results when the request and index are unchanged', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const queryCountPath = path.join(tmpDir, 'query-index-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function queryCodeIndex({ query, limit }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(queryCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(queryCountPath)}, String(count + 1), 'utf8');
  return [
    {
      filePath: 'src/core/fileOps.js',
      score: limit,
      tests: ['tests/core/fileOps.test.js'],
      reasons: [query],
    },
  ];
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
        '--limit',
        '3',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'writeFileAtomic EACCES',
        '--limit',
        '3',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(queryCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'query-index-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('AdminHome');
    expect(cache.requestKey).not.toContain('"query"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('reuses cached triage helper results when the request and index are unchanged', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const triageCountPath = path.join(tmpDir, 'triage-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function triageBug({ signature }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(triageCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(triageCountPath)}, String(count + 1), 'utf8');
  return {
    lane: 'fast',
    confidence: 0.9,
    signature,
    suspectFiles: ['src/core/fileOps.js'],
    analogFiles: ['src/core/fileOpsFallback.js'],
    recommendedTestCommand: 'yarn test tests/core/fileOps.test.js',
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/triage.mjs',
        'writeFileAtomic EACCES',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(triageCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'triage-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('writeFileAtomic EACCES');
    expect(cache.requestKey).not.toContain('"signature"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('reuses verification fingerprint entries instead of probing lockfiles again in verify-context helper', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const accessCountPath = path.join(tmpDir, 'verify-context-lock-access-count.txt');
    await fs.writeFile(accessCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-lock-access.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(accessCountPath)};
const originalAccess = fsp.access.bind(fsp);

fsp.access = async function patchedAccess(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(await fsp.readFile(counterPath, 'utf8'), 10) || 0;
    await fsp.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalAccess(filePath, ...args);
};

fs.promises.access = fsp.access;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    const resolveCountPath = path.join(tmpDir, 'verify-context-fingerprint-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return Date.now();
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    expect(await fs.readFile(accessCountPath, 'utf8')).toBe('0');
  });

  it('skips lockfile fingerprint probes in verify-context helper when packageManager is declared in package.json', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const statCountPath = path.join(tmpDir, 'verify-context-lock-stat-count.txt');
    await fs.writeFile(statCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-verify-lock-stat.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(statCountPath)};
const originalStat = fsp.stat.bind(fsp);

fsp.stat = async function patchedStat(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(await fs.promises.readFile(counterPath, 'utf8'), 10) || 0;
    await fs.promises.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalStat(filePath, ...args);
};

fs.promises.stat = fsp.stat;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return Date.now();
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    expect(await fs.readFile(statCountPath, 'utf8')).toBe('0');
  });

  it('reuses cached verify-context helper results when the request and verification env are unchanged', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const resolveCountPath = path.join(tmpDir, 'verify-context-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');

    const rawCache = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'), 'utf8');
    const cache = JSON.parse(rawCache);
    expect(cache.requestKey).toBeTruthy();
    expect(cache.requestKey).not.toContain('Fix failing AdminHome test');
    expect(cache.requestKey).not.toContain('"intent"');
    expect(rawCache).not.toContain('"projectFingerprint"');
    expect(rawCache).not.toContain('"indexGeneratedAtMs"');
    expect(cache).not.toHaveProperty('result');
    expect(cache.entries[0]).toHaveProperty('result');
    expect(cache.entries[0]).not.toHaveProperty('projectFingerprint');
    expect(cache.entries[0]).not.toHaveProperty('indexGeneratedAtMs');
    expect(rawCache).not.toContain('\n  "');
  });

  it('reuses resolve-context helper cache before recomputing context in verify-context helper', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const resolveCountPath = path.join(tmpDir, 'verify-uses-context-cache-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const helperArgs = [
      'Fix failing AdminHome test',
      '--target',
      'src/pages/AdminHome.js',
      '--type',
      'simple',
    ];

    await execFileAsync('node', ['.claude/ukit/index/resolve-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync('node', ['.claude/ukit/index/verify-context.mjs', ...helperArgs], { cwd: tmpDir });

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('does not rewrite resolve-context cache when verify-context reuses a non-last cached context entry', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const writeCountPath = path.join(tmpDir, 'verify-context-resolve-cache-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-verify-context-resolve-cache-write.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(writeCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);
const originalWriteFile = fsp.writeFile.bind(fsp);

fsp.writeFile = async function patchedWriteFile(filePath, ...args) {
  const base = path.basename(String(filePath ?? ''));
  if (base === 'resolve-context-cache.json' || base.startsWith('resolve-context-cache.json.tmp-')) {
    const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
    await originalWriteFile(counterPath, String(current + 1), 'utf8');
  }
  return originalWriteFile(filePath, ...args);
};

fs.promises.writeFile = fsp.writeFile;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/pages/Reports.js' ? 'tests/pages/Reports.test.js' : 'tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: targetFile === 'src/pages/Reports.js' ? 'tests/pages/Reports.test.js' : 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    await execFileAsync(
      'node',
      ['.claude/ukit/index/resolve-context.mjs', 'Fix AdminHome test', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      { cwd: tmpDir, env },
    );
    await execFileAsync(
      'node',
      ['.claude/ukit/index/resolve-context.mjs', 'Fix Reports test', '--target', 'src/pages/Reports.js', '--type', 'simple'],
      { cwd: tmpDir, env },
    );
    await execFileAsync(
      'node',
      ['.claude/ukit/index/verify-context.mjs', 'Fix AdminHome test', '--target', 'src/pages/AdminHome.js', '--type', 'simple'],
      { cwd: tmpDir, env },
    );

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('2');
  });

  it('keeps multiple recent verify-context helper results so alternating plans reuse cached context', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const resolveCountPath = path.join(tmpDir, 'verify-context-lru-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/pages/AdminReports.js' ? 'tests/pages/AdminReports.test.js' : 'tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix AdminReports test',
        '--target',
        'src/pages/AdminReports.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');

    const cache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'), 'utf8'),
    );
    expect(Array.isArray(cache.entries)).toBe(true);
    expect(cache.entries).toHaveLength(2);
  });

  it('invalidates verify-context helper cache when verification environment changes', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const packageJsonPath = path.join(tmpDir, 'package.json');
    await fs.writeFile(
      packageJsonPath,
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const resolveCountPath = path.join(tmpDir, 'verify-context-invalidate-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    await fs.writeFile(
      packageJsonPath,
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');
  });

  it('installs the task-routing helper so Codex can derive skill + context + verify next steps concretely', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const codexSettings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.codex', 'settings.json'), 'utf8'),
    );

    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'index', 'route-task.mjs'))).toBe(true);
    const runtimeConfig = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), 'utf8'),
    );

    expect(runtimeConfig._help.README.muc_dich).toContain('file cấu hình runtime duy nhất');
    expect(runtimeConfig._help.cac_chinh_sua_thuong_gap.compact_codex_khi_gan_150k_token.co_the_tang_len).toBe(150000);
    expect(runtimeConfig.compact.codexContext.budgetTokens).toBe(100000);
    expect(codexSettings.skillRouter.helperCommand).toContain('node .codex/ukit/index/route-task.mjs');
    expect(codexSettings.skillRouter.preferHelperForComplexRouting).toBe(true);
    expect(codexSettings.skillRouter.sharedStateFile).toBe('.claude/ukit/skill-router-state.json');
    expect(codexSettings.skillRouter.delegationBridge.sharedStateField).toBe('routeSummary.delegateHint');
    expect(codexSettings.skillRouter.delegationBridge.displaySummaryField).toBe('routeSummary.line');
    expect(codexSettings.skillRouter.delegationBridge.structuredLaneFields).toEqual([
      'routeSummary.nextActionType',
      'routeSummary.nextActionCommand',
      'routeSummary.helperHint',
      'routeSummary.policyMode',
    ]);
    expect(codexSettings.skillRouter.delegationBridge.preferIndexFirstBeforeDelegating).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel).toMatchObject({
      configPath: '.ukit/storage/config.json',
      configField: 'subagents.smallTaskModel',
      default: 'unic-lite',
      agent: 'ukit-small-task-maintainer',
      internalOnly: true,
    });
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('task-cleanup');
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('compact-decision');
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('codex-context-budget');
    expect(codexSettings.skillRouter.smallTaskModel.useFor).toContain('doc-summarization');
    expect(codexSettings.skillRouter.smallTaskModel.keepMainModelFor).toContain('security');
    expect(codexSettings.skillRouter.smallTaskModel.keepMainModelFor).toContain('deep-reasoning');
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.nonBlocking).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.executionMode).toBe('sidecar-parallel');
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.mustNotBlockMainTask).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.maxSidecarWaitMs).toBe(0);
    expect(codexSettings.skillRouter.smallTaskModel.decisionPolicy.decisions).toContain('step-budget-enough');
    expect(codexSettings.skillRouter.smallTaskModel.agentContext.preserveClaudePreCompact).toBe(true);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.budgetTokens).toBe(100000);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTarget).toBe(150);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTargetUnit).toBe('lines');
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTargetRecommendedRange).toEqual([120, 170]);
    expect(codexSettings.skillRouter.smallTaskModel.codexContext.compactTargetMax).toBe(170);
  });

  it('runs the installed route-task helper to suggest a concrete Codex next step from indexed context', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills:');
    expect(stdout).toContain('testing-quality');
    expect(stdout).toContain('debugging-toolkit');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/pages/AdminHome.js');
    expect(stdout).toContain('tests=tests/pages/AdminHome.test.js');
    expect(stdout).toContain('policy=auto-run-targeted');
    expect(stdout).toContain('next: yarn test tests/pages/AdminHome.test.js');
    expect(sharedState.source).toBe('task-route');
    expect(sharedState.activeSkills.map((item) => item.id)).toContain('testing-quality');
    expect(sharedState.activeSkills[0]).not.toHaveProperty('reasons');
    expect(sharedState.activeSkills[0]).not.toHaveProperty('score');
    expect(sharedState).not.toHaveProperty('nextAction');
    expect(sharedState.helpers.verificationHelperHint).toBe('verify-context.mjs target=src/pages/AdminHome.js type=simple');
    expect(sharedState).not.toHaveProperty('contextRecommendation');
    expect(sharedState).not.toHaveProperty('verificationRecommendation');
    expect(sharedState.routeSummary.policyMode).toBe('auto-run-targeted');
    expect(sharedState.routeSummary.nextActionType).toBe('run-primary-verification');
    expect(sharedState.routeSummary.nextActionCommand).toBe('yarn test tests/pages/AdminHome.test.js');
    expect(sharedState.routeSummary).not.toHaveProperty('nextAction');
    expect(sharedState.requestKey).toBeTruthy();
    expect(sharedState.requestKey).not.toContain('Fix failing AdminHome test and add coverage');
    expect(sharedState.requestKey).not.toContain('"promptText"');
    expect(sharedState.fingerprint).toBeTruthy();
    expect(sharedState.fingerprint).not.toContain('task=simple');
    expect(sharedState.fingerprint).not.toContain('yarn test tests/pages/AdminHome.test.js');
    expect(sharedState.fingerprint).toBe(computeStructuredRouteFingerprint(sharedState));
    expect(sharedState).not.toHaveProperty('indexGeneratedAtMs');
    expect(sharedState.routingContext.lastExplicitUserPromptText).toBe('Fix failing AdminHome test and add coverage');
    // Target is authoritative semantic identity, not disposable context detail.
    expect(sharedState.routingContext.targetFile).toBe('src/pages/AdminHome.js');
    expect(sharedState.semanticIdentity.targetFile).toBe(sharedState.routingContext.targetFile);
    expect(sharedState.routingContext).not.toHaveProperty('contextIntent');
    expect(sharedState.routeSummary).not.toHaveProperty('skillPaths');
    expect(sharedState.routeSummary).not.toHaveProperty('primaryTargets');
    expect(sharedState.routeSummary).not.toHaveProperty('relatedTests');
    expect(sharedState.routeSummary).not.toHaveProperty('styleFiles');
  });

  it('records compact route audit entries and flips repeated write-only routes into execute-current-milestone', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export function writeFileAtomic(input) { return input; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', () => expect(writeFileAtomic(true)).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update the small loading message in this page',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Add a one-line guard when the input is null',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update the small loading message in this page',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    const audit = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'route-audit.json'), 'utf8'),
    );

    // Implementation must still owe both concrete edits and verification; rescue
    // prioritizes the missing write without discarding the verification obligation.
    expect(sharedState.routeSummary.executionContract.completionEvidence).toEqual(
      expect.arrayContaining(['write-evidence', 'verification-evidence']),
    );
    expect(sharedState.routeSummary.continuationState).toMatchObject({
      required: true,
      reasons: ['missing-write-evidence', 'missing-verification-evidence'],
      repeatCount: 2,
      stuckRisk: 'elevated',
      rescueMode: 'finish-write-before-more-analysis',
      wideningBlocked: true,
      milestonePriority: 'execute-current-milestone',
      nextMilestone: 'finish-write-before-more-analysis',
    });
    expect(sharedState.routeSummary.nextActionType).toBe('execute-current-milestone');
    expect(sharedState.routeSummary.nextActionCommand).toBeNull();
    expect(sharedState.routeSummary.helperHint).toBeNull();

    expect(Array.isArray(audit.entries)).toBe(true);
    expect(audit.entries.length).toBeGreaterThan(0);
    expect(audit.entries[0]).toMatchObject({
      source: 'task-route',
      adapter: 'codex',
      executionMode: 'local-fix',
      nextActionType: 'execute-current-milestone',
      nextMilestone: 'finish-write-before-more-analysis',
      repeatCount: 2,
      rescueMode: 'finish-write-before-more-analysis',
      wideningBlocked: true,
    });
    expect(audit.entries[0].promptFingerprint).toBeTruthy();
    expect(audit.entries[0].candidateModes[0]).toMatchObject({
      mode: 'local-fix',
    });
    expect(audit.entries.some((entry) => entry.targetFile === 'src/pages/AdminHome.js')).toBe(true);
    expect(JSON.stringify(audit)).not.toContain('Update the small loading message in this page');
  });

  it('routes Vietnamese security review prompts through the installed Codex route-task helper', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/sessionGate.js'),
      `export function sessionGate() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Kiểm tra thay đổi xác thực đăng nhập và quyền truy cập',
        '--target',
        'src/core/sessionGate.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('skills:');
    expect(stdout).toContain('code-review');
    expect(stdout).toContain('discover-security');
    expect(sharedState.activeSkills.map((item) => item.id)).toEqual([
      'code-review',
      'discover-security',
    ]);
    expect(sharedState.routingContext.taskType).toBe('non-trivial');
  });

  it('finds English code paths from Vietnamese queries in the installed query-index helper', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/routeCache.js'),
      `export function readRouteCacheEntry() { return 'cache'; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/query-index.mjs',
        'sửa lỗi bộ nhớ đệm đường dẫn',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('src/core/routeCache.js');
  });

  it('routes installed living-status helper lanes without hijacking concrete docs edits', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest' },
      }, null, 2),
      'utf8',
    );
    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const openEnded = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Project đang ở đâu, nên làm gì tiếp theo?',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(openEnded.stdout).toContain('skills: next-step');

    const explicitStatusUpdate = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Wrap up this session and update STATUS.md with current state',
        '--target',
        'docs/WORKLOG.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(explicitStatusUpdate.stdout).toContain('skills: update-status');

    const docsEdit = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update STATUS.md template wording only',
        '--target',
        'docs/STATUS.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(docsEdit.stdout).toContain('skills: docs-quality');
    expect(docsEdit.stdout).not.toContain('skills: update-status');

    const tasksCleanup = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Dọn TASKS.md, clean completed duplicate tasks only',
        '--target',
        'docs/TASKS.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(tasksCleanup.stdout).toContain('skills: docs-quality');

    const queuedNext = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Pick next task from TASKS.md Ready for AI',
        '--target',
        'docs/TASKS.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(queuedNext.stdout).toContain('skills: next-step');
  });

  it('runs the installed canonical route-task helper for shared adapter routes too', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills: debugging-toolkit');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/core/fileOps.js');
    expect(stdout).toContain('next: yarn test tests/core/fileOps.test.js');
    expect(sharedState.routeSummary.nextActionCommand).toBe('yarn test tests/core/fileOps.test.js');
    expect(sharedState.fingerprint).toBe(computeStructuredRouteFingerprint(sharedState));
  });

  it('keeps Codex route state distinct from shared Claude route state while reusing canonical helper lanes', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
      ],
      { cwd: tmpDir },
    );
    const claudeState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    const codexState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills: debugging-toolkit');
    expect(codexState.routingContext.adapter).toBe('codex');
    expect(claudeState.routingContext.adapter).toBe('claude');
    expect(codexState.requestKey).not.toBe(claudeState.requestKey);
    expect(codexState.fingerprint).not.toBe(claudeState.fingerprint);
    expect(codexState.fingerprint).toBe(computeStructuredRouteFingerprint(codexState));
  });

  it('falls back to claude and emits a warning when unknown --adapter opencode is passed', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest' },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export async function writeFileAtomic() { return true; }\n',
      'utf8',
    );

    const { stdout, stderr } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'opencode',
      ],
      { cwd: tmpDir },
    );

    expect(stderr).toContain('route-task: unknown --adapter "opencode" — falling back to claude');
    expect(stdout).toContain('[ukit:route]');
    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.routingContext.adapter).toBe('claude');
  });

  it('runs the installed Codex-native route-task helper with native helper lanes', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('skills: debugging-toolkit');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/core/fileOps.js');
    expect(stdout).not.toContain('helper: resolve-context.mjs type=simple');
    expect(stdout).not.toContain('helper: resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(sharedState).not.toHaveProperty('helpers');
    expect(sharedState.routeSummary.helperHint).toBe('resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(sharedState.routeSummary.nextActionType).toBe('pull-indexed-context');
    expect(sharedState.routeSummary.nextActionCommand).toBeNull();
    expect(sharedState.fingerprint).toBe(computeStructuredRouteFingerprint(sharedState));
  });

  it('bridges compact previous context into the installed Codex route-task shared state automatically', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/auth'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/auth/login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/auth/login.test.js'),
      `import { login } from '../../src/auth/login.js';\ntest('login', () => expect(login()).toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: Date.UTC(2026, 3, 21, 8, 0, 0) },
        ],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 0, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 'auth-flow.json'),
      JSON.stringify({
        id: 'auth-flow',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        nextSteps: ['add refresh token flow'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('previous-context:');
    expect(stdout).toContain('Use PostgreSQL');
    expect(stdout).toContain('Implement authentication flow');
    expect(sharedState.previousContext?.line).toContain('Use PostgreSQL');
    expect(sharedState.previousContext?.line).toContain('Implement authentication flow');
    expect(sharedState.previousContext?.selectedIds).toContain('project:demo-project');
    expect(sharedState.previousContext?.selectedIds).toContain('session:auth-flow');
  });

  it('compacts long previous context snapshots before storing them in shared route state', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/auth'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/auth/login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/auth/login.test.js'),
      `import { login } from '../../src/auth/login.js';\ntest('login', () => expect(login()).toBe(true));\n`,
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: Date.UTC(2026, 3, 21, 8, 0, 0) },
          { what: 'Use Prisma', why: 'Need schema sync', when: Date.UTC(2026, 3, 21, 8, 10, 0) },
          { what: 'Partition auth tables', why: 'Need scale', when: Date.UTC(2026, 3, 21, 8, 20, 0) },
        ],
        activeRules: ['quality first', 'avoid token waste', 'keep diffs small'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 20, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 'auth-flow.json'),
      JSON.stringify({
        id: 'auth-flow',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint', 'added token guard', 'added audit trail'],
        nextSteps: ['add refresh token flow', 'add e2e coverage'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('previous-context:');
    expect(stdout).toContain('project=Demo Project');
    expect(stdout).toContain('session=Implement authentication flow');
    expect(stdout).toContain('Use PostgreSQL');
    expect(stdout).toContain('quality first');
    expect(stdout).toContain('added login endpoint');
    expect(stdout).toContain('add refresh token flow');
    expect(stdout).toContain('+2 more');
    expect(stdout).not.toContain('[project]');
    expect(stdout).not.toContain('[session]');
    expect(stdout).not.toContain('Partition auth tables');
    expect(stdout).not.toContain('added audit trail');
    expect(sharedState.previousContext?.line).toContain('+2 more');
    expect(sharedState.previousContext?.line).toContain('Use PostgreSQL');
    expect(sharedState.previousContext?.line).not.toContain('Partition auth tables');
  });

  it('skips previous-context memory injection for simple direct-target installed route-task lanes', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );

    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        memory: { enabled: true, progressiveRetrieval: true },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [{ what: 'Keep AdminHome tests stable', why: 'avoid regressions' }],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 0, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 'adminhome-test.json'),
      JSON.stringify({
        id: 'adminhome-test',
        projectId: 'demo-project',
        taskDescription: 'Fix failing AdminHome test',
        outcome: 'done',
        keyActions: ['updated AdminHome assertions'],
        nextSteps: ['add coverage'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).not.toContain('previous-context:');
    expect(sharedState.routingContext.taskType).toBe('simple');
    expect(sharedState).not.toHaveProperty('previousContext');
  });

  it('invalidates installed route-task reuse when shared previous context changes for the same prompt', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/auth'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/auth/login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/auth/login.test.js'),
      `import { login } from '../../src/auth/login.js';\ntest('login', () => expect(login()).toBe(true));\n`,
      'utf8',
    );

    const projectMemoryPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json');
    const sessionMemoryPath = path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 'auth-flow.json');

    await fs.writeFile(
      projectMemoryPath,
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees', when: Date.UTC(2026, 3, 21, 8, 0, 0) },
        ],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 8, 0, 0),
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      sessionMemoryPath,
      JSON.stringify({
        id: 'auth-flow',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        nextSteps: ['add refresh token flow'],
        endedAt: Date.UTC(2026, 3, 21, 9, 0, 0),
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const first = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    const firstState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    await fs.writeFile(
      projectMemoryPath,
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL schema-per-tenant', why: 'Need isolated auth data', when: Date.UTC(2026, 3, 21, 10, 0, 0) },
        ],
        activeRules: ['quality first'],
        updatedAt: Date.UTC(2026, 3, 21, 10, 0, 0),
      }, null, 2),
      'utf8',
    );

    const second = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement PostgreSQL authentication flow',
        '--target',
        'src/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    const secondState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(first.stdout).toContain('Use PostgreSQL');
    expect(second.stdout).toContain('Use PostgreSQL schema-per-tenant');
    expect(second.stdout).not.toContain('previous-context: [project] Demo Project — decisions: Use PostgreSQL — rules: quality first');
    expect(firstState.previousContext?.line).not.toBe(secondState.previousContext?.line);
    expect(firstState.requestKey).not.toBe(secondState.requestKey);
  });

  it('bridges recent compressed command output into the installed Codex route-task shared state automatically', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'),
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- Error: invalid token\n- Tests 1 failed | 42 passed (43)',
            timestamp: Date.now(),
            tokensBefore: 500,
            tokensAfter: 200,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('recent-output:');
    expect(stdout).toContain('invalid token');
    expect(stdout).toContain('1 failed | 42 passed');
    expect(sharedState.recentOutput?.line).toContain('invalid token');
    expect(sharedState.recentOutput?.line).toContain('1 failed | 42 passed');
  });

  it('compacts long recent output snapshots before storing them in shared route state', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'),
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: [
              '- Recent command: npx vitest run (exit 1)',
              '- FAIL tests/core/fileOps.test.js > file ops > writes atomically',
              '- Error: EACCES permission denied',
              '- at src/core/fileOps.js:41:13',
              '- AssertionError: expected true to be false',
              '- Tests 1 failed | 42 passed (43)',
              '- Duration 1.23s',
            ].join('\n'),
            timestamp: Date.now(),
            tokensBefore: 900,
            tokensAfter: 280,
            savedTokens: 620,
          },
        ],
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('recent-output:');
    expect(stdout).toContain('recent-output: cmd=npx vitest run (exit 1)');
    expect(stdout).toContain('FAIL tests/core/fileOps.test.js');
    expect(stdout).toContain('EACCES permission denied');
    expect(stdout).toContain('src/core/fileOps.js:41:13');
    expect(stdout).toContain('Tests 1 failed | 42 passed');
    expect(stdout).toContain('+2 more');
    expect(stdout).not.toContain('recent-output: - Recent command:');
    expect(stdout).not.toContain('Duration 1.23s');
    expect(sharedState.recentOutput?.line).toContain('+2 more');
    expect(sharedState.recentOutput?.line).toContain('src/core/fileOps.js:41:13');
    expect(sharedState.recentOutput?.line).not.toContain('Duration 1.23s');
  });

  it('skips recent-output snapshot reads for simple direct-target testing lanes in installed route-task', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `export function AdminHome() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe(true));\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json'),
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- FAIL tests/pages/AdminHome.test.js\n- Tests 1 failed | 42 passed (43)',
            timestamp: Date.now(),
            tokensBefore: 500,
            tokensAfter: 200,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    const readCountPath = path.join(tmpDir, 'route-task-output-read-count.txt');
    await fs.writeFile(readCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-route-output-history-read.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(readCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);

fsp.readFile = async function patchedReadFile(filePath, ...args) {
  const normalizedPath = String(filePath ?? '');
  if (normalizedPath.endsWith(path.join('ukit', 'storage', 'cache', 'output-history.json'))) {
    const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
    await fs.promises.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalReadFile(filePath, ...args);
};

fs.promises.readFile = fsp.readFile;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).not.toContain('recent-output:');
    expect(sharedState).not.toHaveProperty('recentOutput');
    expect(await fs.readFile(readCountPath, 'utf8')).toBe('0');
  });

  it('invalidates installed route-task reuse when recent compressed command output changes for the same prompt', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/core/fileOps.test.js'),
      `import { writeFileAtomic } from '../../src/core/fileOps.js';\ntest('writeFileAtomic', async () => await expect(writeFileAtomic()).resolves.toBe(true));\n`,
      'utf8',
    );

    const outputHistoryPath = path.join(tmpDir, '.ukit', 'storage', 'cache', 'output-history.json');
    await fs.writeFile(
      outputHistoryPath,
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- Error: invalid token\n- Tests 1 failed | 42 passed (43)',
            timestamp: Date.now(),
            tokensBefore: 500,
            tokensAfter: 200,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const first = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    const firstState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    await fs.writeFile(
      outputHistoryPath,
      JSON.stringify({
        entries: [
          {
            command: 'npx vitest run',
            summary: '- Recent command: npx vitest run (exit 1)\n- Error: unexpected semicolon\n- Tests 2 failed | 41 passed (43)',
            timestamp: Date.now() + 1_000,
            tokensBefore: 520,
            tokensAfter: 220,
            savedTokens: 300,
          },
        ],
      }, null, 2),
      'utf8',
    );

    const second = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    const secondState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(first.stdout).toContain('invalid token');
    expect(second.stdout).toContain('unexpected semicolon');
    expect(firstState.recentOutput?.line).not.toBe(secondState.recentOutput?.line);
    expect(firstState.requestKey).not.toBe(secondState.requestKey);
  });

  it('keeps installed context-only route summaries compact and surfaces the resolver as a helper hint', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('[ukit:route]');
    expect(stdout).toContain('summary: task=simple');
    expect(stdout).toContain('targets=src/core/fileOps.js');
    expect(stdout).not.toContain('next: pull-indexed-context');
    expect(stdout).not.toContain('helper: resolve-context.mjs type=simple');
    expect(stdout).not.toContain('helper: resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(stdout).not.toContain('summary: task=simple | targets=src/core/fileOps.js | next=node .codex/ukit/index/resolve-context.mjs');
    expect(stdout).not.toContain('summary: task=simple | targets=src/core/fileOps.js | next=pull-indexed-context | helper=');
    expect(sharedState).not.toHaveProperty('helpers');
    expect(sharedState.routeSummary.nextActionType).toBe('pull-indexed-context');
    expect(sharedState.routeSummary.nextActionCommand).toBeNull();
    expect(sharedState.routeSummary.helperHint).toBe('resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(sharedState.routeSummary.line).not.toContain('node .codex/ukit/index/resolve-context.mjs');
  });

  it('does not resurrect stale shared-state policy text in installed route-task summaries when structured policyMode is explicitly cleared', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedStatePath = path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json');
    const sharedState = JSON.parse(await fs.readFile(sharedStatePath, 'utf8'));
    sharedState.routeSummary = {
      ...sharedState.routeSummary,
      line: 'task=simple | targets=src/core/fileOps.js | policy=auto-run-targeted | next=yarn test tests/core/fileOps.test.js',
      policyMode: null,
      delegateHint: null,
      nextActionType: null,
      nextActionCommand: null,
      helperHint: null,
    };
    await fs.writeFile(sharedStatePath, JSON.stringify(sharedState), 'utf8');

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix this writeFileAtomic EACCES bug',
        '--target',
        'src/core/fileOps.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('summary: task=simple | targets=src/core/fileOps.js');
    expect(stdout).not.toContain('policy=auto-run-targeted');
    expect(stdout).not.toContain('next:');
  });

  it('loads the hidden duraone skill from the installed route-task helper when DuraOne signals appear', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'duraone'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'skills', 'duraone', 'SKILL.md'),
      '# duraone\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'FE_DuraOne', 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Refactor FE_DuraOne agreement composable theo đúng style DuraOne',
        '--target',
        'FE_DuraOne/src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(stdout).toContain('duraone');
    expect(sharedState.activeSkills.map((item) => item.id)).toContain('duraone');
  });

  it('auto-installs the hidden duraone skill on DuraOne-shaped projects with only ukit install', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'duraone-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'FE_DuraOne', 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(result.stackContext.detectedPacks).toContain('duraone');
    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'duraone', 'SKILL.md'))).toBe(true);
    expect(
      await fileExists(path.join(tmpDir, '.claude', 'skills', 'duraone', 'references', 'frontend.md')),
    ).toBe(true);

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Làm theo kiểu của thằng duraone cho agreement composable này',
        '--target',
        'FE_DuraOne/src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('duraone');
  });

  it('prunes stale DuraOne managed files on reinstall when DuraOne signals disappear', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'duraone-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(tmpDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const duraoneSkillPath = path.join(tmpDir, '.claude', 'skills', 'duraone', 'SKILL.md');
    const duraoneRefPath = path.join(tmpDir, '.claude', 'skills', 'duraone', 'references', 'frontend.md');
    expect(await fileExists(duraoneSkillPath)).toBe(true);
    expect(await fileExists(duraoneRefPath)).toBe(true);

    await fs.rm(path.join(tmpDir, 'apps'), { recursive: true, force: true });

    const result = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(result.stackContext.detectedPacks).not.toContain('duraone');
    expect(await fileExists(duraoneSkillPath)).toBe(false);
    expect(await fileExists(duraoneRefPath)).toBe(false);

    const metadata = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'), 'utf8'),
    );
    const trackedPaths = (metadata.files || []).map((entry) => (typeof entry === 'string' ? entry : entry?.p));
    expect(trackedPaths).not.toContain('.claude/skills/duraone/SKILL.md');
    expect(trackedPaths).not.toContain('.claude/skills/duraone/references/frontend.md');
  });


  it('prunes the obsolete managed UKit env example on reinstall', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const envExamplePath = path.join(tmpDir, '.claude', 'ukit', '.env.example');
    await fs.mkdir(path.dirname(envExamplePath), { recursive: true });
    await fs.writeFile(envExamplePath, 'UKIT_SMALL_TASK_MODEL=unic-lite\n', 'utf8');

    const metadataPath = path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json');
    const metadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
    metadata.files = [...(metadata.files || []), {
      p: '.claude/ukit/.env.example',
      t: 'config',
      h: crypto.createHash('sha256').update('UKIT_SMALL_TASK_MODEL=unic-lite\n').digest('hex'),
    }];
    await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2), 'utf8');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(envExamplePath)).toBe(false);

    const updatedMetadata = JSON.parse(await fs.readFile(metadataPath, 'utf8'));
    const trackedPaths = (updatedMetadata.files || []).map((entry) => (typeof entry === 'string' ? entry : entry?.p));
    expect(trackedPaths).not.toContain('.claude/ukit/.env.example');
  });

  it('backs up and reports pack-gated skill files pruned when a heuristic pack flips off (C92-C-02)', async () => {
    // Audit repro: the backend-api pack is keyed on `src/api` alone, so a plain
    // rename flips it off and the obsolete-path prune unlinks the skill file.
    // Before the fix that unlink was silent and wrote no .bak.
    const pc = {
      ...pathConfig(),
      backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
    };
    await fs.mkdir(path.join(tmpDir, 'src', 'api'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'prune-probe', version: '1.0.0' }, null, 2),
      'utf8',
    );
    const homeDir = path.join(tmpDir, 'home');

    const first = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
      homeDir,
    });
    expect(first.stackContext.detectedPacks).toContain('backend-api');

    const skillPath = path.join(tmpDir, '.claude', 'skills', 'backend-api', 'SKILL.md');
    expect(await fileExists(skillPath)).toBe(true);
    await fs.rename(path.join(tmpDir, 'src', 'api'), path.join(tmpDir, 'src', 'routes'));

    const second = await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
      homeDir,
    });
    expect(second.stackContext.detectedPacks).not.toContain('backend-api');
    expect(await fileExists(skillPath)).toBe(false);

    // The removed content must land in a timestamped .bak — same discipline
    // as every overwrite_with_backup write.
    const backups = (await fs.readdir(pc.backupRoot, { recursive: true }).catch(() => []))
      .map(String)
      .filter((name) => name.includes('.claude/skills/backend-api/SKILL.md'));
    expect(backups.length).toBeGreaterThanOrEqual(1);

    // And the removal must be surfaced — a silently unlinked file fails.
    expect(second.prune?.removed ?? 0).toBeGreaterThanOrEqual(1);
    expect(second.prune?.paths ?? []).toContain('.claude/skills/backend-api/SKILL.md');
  });

  it('keeps an owner-edited pack-gated skill file when its pack flips off (M5-S2)', async () => {
    const pc = {
      ...pathConfig(),
      backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
    };
    await fs.mkdir(path.join(tmpDir, 'src', 'api'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'prune-probe', version: '1.0.0' }, null, 2),
      'utf8',
    );
    const homeDir = path.join(tmpDir, 'home');
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false, homeDir });
    const skillPath = path.join(tmpDir, '.claude', 'skills', 'backend-api', 'SKILL.md');
    await fs.appendFile(skillPath, '\n# TEAM CUSTOMIZATION\n', 'utf8');
    await fs.rename(path.join(tmpDir, 'src', 'api'), path.join(tmpDir, 'src', 'routes'));

    const second = await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc, dryRun: false, homeDir });
    expect(await fileExists(skillPath)).toBe(true);
    expect(await fs.readFile(skillPath, 'utf8')).toContain('# TEAM CUSTOMIZATION');
    expect(second.prune?.keptModified ?? []).toContain('.claude/skills/backend-api/SKILL.md');
  });


  it('auto-routes installed frontend-vue, backend-api, and postgres skills from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'full-stack-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          express: '^5.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src', 'composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'api', 'auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'SQL', 'qas', 'view'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'composables', 'useAgreement.js'),
      `export function useAgreement() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'api', 'auth', 'login.js'),
      `export async function login() { return { ok: true }; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'SQL', 'qas', 'view', 'v_agreement.sql'),
      'select 1;\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout: frontendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Refactor Nuxt composable này và giữ đúng Vue pattern',
        '--target',
        'src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(frontendStdout).toContain('frontend-vue');

    const { stdout: backendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix API endpoint login bug này',
        '--target',
        'src/api/auth/login.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(backendStdout).toContain('backend-api');

    const { stdout: sqlStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Review PostgreSQL view optimization này',
        '--target',
        'SQL/qas/view/v_agreement.sql',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(sqlStdout).toContain('postgres');
  });

  it('auto-routes installed frontend and delivery skills from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'frontend-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'CheckoutCard.jsx'),
      `export function CheckoutCard() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'lib', 'invoiceExport.js'),
      `export function invoiceExport() { return true; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout: frontendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Polish this UI component accessibility and responsive layout',
        '--target',
        'src/components/CheckoutCard.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(frontendStdout).toContain('frontend');

    const { stdout: deliveryStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Implement invoice export feature end to end',
        '--target',
        'src/lib/invoiceExport.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(deliveryStdout).toContain('delivery');
  });

  it('auto-routes installed docker packaging work from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'docker-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Package this React app into Docker with a Dockerfile and docker compose setup',
        '--target',
        'src/components/App.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('docker-packaging');
    expect(stdout).toContain('frontend');
    expect(stdout).not.toContain('backend-api');
  });

  it('keeps the installed index-first route for prompt-only docker work when a code skill is also routed', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'docker-prompt-only-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'))).toBe(false);

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Build a Dockerfile and package this frontend UI into Docker for production deployment',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('docker-packaging');
    expect(stdout).toContain('frontend');
    expect(stdout).not.toContain('next: pull-indexed-context');
    expect(stdout).not.toContain('helper: resolve-context.mjs type=simple');
    expect(await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'))).toBe(true);
  });

  it('keeps the installed index mirror fresh after file moves even when the code file count stays the same', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'Foo.js'),
      `export function Foo() { return 'component'; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    await fs.rm(path.join(tmpDir, 'src', 'components'), { recursive: true, force: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'composables'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'composables', 'useFoo.js'),
      `export function useFoo() { return 'composable'; }\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const archetypes = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'archetypes.json'), 'utf8'),
    );

    expect(archetypes.items).toEqual([
      { filePath: 'src/composables/useFoo.js', archetype: 'composable' },
    ]);
  });

  it('ships the hotspot parser fixes in the installed index mirror for tsx bracket routes', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'routes'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'routes', '[id].tsx'),
      `export function Route() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'docs', 'BUG_INDEX.md'),
      '# BUG INDEX\n- Files changed: src/routes/[id].tsx\n',
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const hotspots = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'hotspots.json'), 'utf8'),
    );

    expect(hotspots.items).toContainEqual({
      filePath: 'src/routes/[id].tsx',
      count: 1,
    });
  });

  it('ships dynamic import relation parsing in the installed index mirror', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'LazyCard.js'),
      `export function LazyCard() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pages', 'AdminHome.js'),
      [
        'export async function AdminHome() {',
        "  const mod = await import('../components/LazyCard.js');",
        '  return mod.LazyCard();',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const imports = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'imports.json'), 'utf8'),
    );
    const relations = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'relations.json'), 'utf8'),
    );

    expect(imports.items).toContainEqual({
      from: 'src/pages/AdminHome.js',
      to: '../components/LazyCard.js',
      kind: 'dynamic-import',
    });
    expect(
      relations.items.find((item) => item.filePath === 'src/pages/AdminHome.js')?.relations?.components ?? [],
    ).toContain('src/components/LazyCard.js');
  });

  it('ships extensionless jsx/tsx import resolution in the installed index mirror', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'components', 'cards'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'components', 'forms'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'NavShell.jsx'),
      `export function NavShell() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'Pane.tsx'),
      `export function Pane() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'cards', 'index.jsx'),
      `export function CardGrid() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'forms', 'index.tsx'),
      `export function FormPanel() { return null; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pages', 'Home.jsx'),
      [
        "import { NavShell } from '../components/NavShell';",
        "import { Pane } from '../components/Pane';",
        "import { CardGrid } from '../components/cards';",
        "import { FormPanel } from '../components/forms';",
        'export function Home() {',
        '  return [NavShell(), Pane(), CardGrid(), FormPanel()];',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const relations = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'relations.json'), 'utf8'),
    );

    expect(
      relations.items.find((item) => item.filePath === 'src/pages/Home.jsx')?.relations?.components ?? [],
    ).toEqual(expect.arrayContaining([
      'src/components/NavShell.jsx',
      'src/components/Pane.tsx',
      'src/components/cards/index.jsx',
      'src/components/forms/index.tsx',
    ]));
  });

  it('ships immediate stale detection plus co-located .mjs/.cjs test handling in the installed index mirror', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'fileOps.js'),
      `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'fileOps.test.mjs'),
      `import { writeFileAtomic } from './fileOps.js';\ntest('writeFileAtomic works', async () => {\n  await writeFileAtomic('a', 'b');\n});\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'fileOps.spec.cjs'),
      `const { writeFileAtomic } = require('./fileOps.js');\ntest('writeFileAtomic works in cjs', async () => {\n  await writeFileAtomic('a', 'b');\n});\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const testsMap = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'tests-map.json'), 'utf8'),
    );
    expect(testsMap.items.find((item) => item.sourceFile === 'src/core/fileOps.js')?.tests ?? []).toEqual([
      'src/core/fileOps.spec.cjs',
      'src/core/fileOps.test.mjs',
    ]);

    const { stdout: queryStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'writeFileAtomic', '--limit', '10'],
      { cwd: tmpDir },
    );
    expect(queryStdout).toContain('src/core/fileOps.js');
    expect(queryStdout).not.toMatch(/\n\d+\.\s+src\/core\/fileOps\.test\.mjs\b/);
    expect(queryStdout).not.toMatch(/\n\d+\.\s+src\/core\/fileOps\.spec\.cjs\b/);

    await new Promise((resolve) => setTimeout(resolve, 20));
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'fileOps.js'),
      `export async function writeFileAtomic(filePath, content) {\n  return String(content).toUpperCase();\n}\n`,
      'utf8',
    );

    const { stdout: staleStdout } = await execFileAsync(
      'node',
      [
        '--input-type=module',
        '-e',
        [
          "import path from 'node:path';",
          "import { pathToFileURL } from 'node:url';",
          "const modulePath = pathToFileURL(path.join(process.cwd(), '.claude', 'ukit', 'index', 'lib', 'index-core.mjs')).href;",
          'const mod = await import(modulePath);',
          "const stale = await mod.isIndexStale({ rootDir: process.cwd(), maxAgeMs: 24 * 60 * 60 * 1000 });",
          'console.log(stale ? "true" : "false");',
        ].join('\n'),
      ],
      { cwd: tmpDir },
    );
    expect(staleStdout.trim()).toBe('true');
  });

  it('ships symlinked source-file indexing in the installed index mirror', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    try {
      await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, 'shared'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, 'shared', 'shared.js'),
        `export async function writeFileAtomic(filePath, content) {\n  return content;\n}\n`,
        'utf8',
      );
      // TASK-021: discovery only indexes a symlinked file when its real path
      // stays inside the project root, so the alias target must live in-root.
      await fs.symlink(
        path.join(tmpDir, 'shared', 'shared.js'),
        path.join(tmpDir, 'src', 'fileOps.js'),
      );

      await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

      const files = JSON.parse(
        await fs.readFile(path.join(tmpDir, '.cache', 'index', 'files.json'), 'utf8'),
      );
      expect(files.items.map((item) => item.filePath)).toContain('src/fileOps.js');

      const { stdout } = await execFileAsync(
        'node',
        ['.claude/ukit/index/query-index.mjs', 'writeFileAtomic', '--limit', '10'],
        { cwd: tmpDir },
      );
      expect(stdout).toContain('src/fileOps.js');
    } finally {
      await fs.rm(path.join(tmpDir, 'shared'), { recursive: true, force: true });
    }
  });

  it('ships specs-root test handling in the installed index mirror', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'specs', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pages', 'LoginFlow.js'),
      `export function LoginFlow() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'specs', 'pages', 'LoginFlow.js'),
      `import { LoginFlow } from '../../src/pages/LoginFlow.js';\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const testsMap = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'tests-map.json'), 'utf8'),
    );
    expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests ?? []).toEqual([
      'specs/pages/LoginFlow.js',
    ]);

    const { stdout: featureStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow page', '--limit', '10'],
      { cwd: tmpDir },
    );
    expect(featureStdout).toContain('src/pages/LoginFlow.js');
    expect(featureStdout).not.toMatch(/\n\d+\.\s+specs\/pages\/LoginFlow\.js\b/);

    const { stdout: testStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow spec', '--limit', '10'],
      { cwd: tmpDir },
    );
    expect(testStdout).toContain('specs/pages/LoginFlow.js');
  });

  it('ships root test-lane handling in the installed index mirror', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'test', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pages', 'LoginFlow.js'),
      `export function LoginFlow() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'test', 'pages', 'LoginFlow.js'),
      `import { LoginFlow } from '../../src/pages/LoginFlow.js';\ntest('LoginFlow', () => expect(LoginFlow()).toBe(true));\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const testsMap = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.cache', 'index', 'tests-map.json'), 'utf8'),
    );
    expect(testsMap.items.find((item) => item.sourceFile === 'src/pages/LoginFlow.js')?.tests ?? []).toEqual([
      'test/pages/LoginFlow.js',
    ]);

    const { stdout: featureStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow page', '--limit', '10'],
      { cwd: tmpDir },
    );
    expect(featureStdout).toContain('src/pages/LoginFlow.js');
    expect(featureStdout).not.toMatch(/\n\d+\.\s+test\/pages\/LoginFlow\.js\b/);

    const { stdout: testStdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'LoginFlow test', '--limit', '10'],
      { cwd: tmpDir },
    );
    expect(testStdout).toContain('test/pages/LoginFlow.js');
  });

  it('tolerates corrupt installed query artifacts without crashing the shipped query-index helper', async () => {
    await fs.mkdir(path.join(tmpDir, 'src', 'core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'fileOps.js'),
      `export function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });
    await fs.writeFile(path.join(tmpDir, '.cache', 'index', 'files.json'), '{not-json', 'utf8');

    const { stdout } = await execFileAsync(
      'node',
      ['.claude/ukit/index/query-index.mjs', 'writeFileAtomic'],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('[ukit:index:query] no matches');
  });

  it('auto-routes installed webapp-testing, debugging-toolkit, and research skills from natural prompt + target signals', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'research-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'e2e'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'core'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'e2e', 'checkout.spec.ts'),
      `test('checkout', async () => {});\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'core', 'session.js'),
      `export function createSession() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'components', 'App.jsx'),
      `export function App() { return null; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout: webappStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Use Playwright to verify the checkout flow in the local webapp and capture a screenshot',
        '--target',
        'e2e/checkout.spec.ts',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(webappStdout).toContain('webapp-testing');

    const { stdout: rootCauseStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Trace this deep stack trace back to the original trigger and find the root cause',
        '--target',
        'src/core/session.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(rootCauseStdout).toContain('debugging-toolkit');

    const { stdout: researchStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Research and compare TanStack Query vs SWR for this frontend stack using real-world examples',
        '--target',
        'src/components/App.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(researchStdout).toContain('research');
  });

  it('auto-routes installed sql optimization, uiux design, and static canvas design skills from explicit prompts', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'design-sql-demo',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          react: '^18.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'SQL', 'reporting'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src', 'pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'SQL', 'reporting', 'slow_orders.sql'),
      'select * from orders;\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src', 'pages', 'LandingPage.jsx'),
      `export function LandingPage() { return null; }\n`,
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout: sqlStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Use EXPLAIN ANALYZE to tune this slow Postgres query and eliminate the Seq Scan with better index tuning',
        '--target',
        'SQL/reporting/slow_orders.sql',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(sqlStdout).toContain('sql-optimization-patterns');
    expect(sqlStdout).toContain('postgres');

    const { stdout: frontendStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Build a premium landing page with a pixel-perfect hero, strong visual direction, and design system polish',
        '--target',
        'src/pages/LandingPage.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(frontendStdout).toContain('uiux');
    expect(frontendStdout).toContain('frontend');

    const { stdout: canvasStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Create a museum-quality poster as a static PNG artwork for this launch campaign',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(canvasStdout).toContain('canvas-design');
  });

  it('auto-routes installed executing-plans, file-organizer, pdf, and pptx from explicit task prompts', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'ops-docs-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'plans'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'incoming'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'slides'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'plans', 'checkout-rollout.md'),
      '# Checkout rollout plan\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'incoming', 'application.pdf'),
      'fake pdf bytes\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'slides', 'quarterly-review.pptx'),
      'fake pptx bytes\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout: plansStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Execute this plan in controlled batches and report back at review checkpoints',
        '--target',
        'plans/checkout-rollout.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(plansStdout).toContain('executing-plans');
    expect(plansStdout).toContain('delegate: subagent-driven-development');
    const plansState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(plansState.routeSummary.delegateHint).toBe('subagent-driven-development');

    const { stdout: organizerStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Help me organize this messy folder and dedupe duplicate files',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(organizerStdout).toContain('file-organizer');

    const { stdout: pdfStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fill this PDF form and extract the tables from the report',
        '--target',
        'incoming/application.pdf',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(pdfStdout).toContain('pdf');
    expect(pdfStdout).not.toContain('next: read-skill-instructions');
    expect(pdfStdout).not.toContain('helper: resolve-context.mjs');
    const pdfState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(pdfState.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfState.routeSummary.helperHint).toBeNull();
    expect(pdfState).not.toHaveProperty('helpers');

    const { stdout: pptxStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Update this presentation deck layout and speaker notes in the pptx file',
        '--target',
        'slides/quarterly-review.pptx',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(pptxStdout).toContain('pptx');
  });

  it('auto-routes installed pdf-processing-pro and sharing-skills from explicit specialist prompts', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'specialist-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'incoming'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'my-skill'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'incoming', 'scanned-invoices.pdf'),
      'fake scanned pdf bytes\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'skills', 'my-skill', 'SKILL.md'),
      '# My skill\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout: pdfProStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Build a production-ready batch OCR pipeline for scanned PDFs with validation and robust error handling',
        '--target',
        'incoming/scanned-invoices.pdf',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(pdfProStdout).toContain('pdf-processing-pro');
    expect(pdfProStdout).toContain('pdf');
    expect(pdfProStdout).not.toContain('next: read-skill-instructions');
    expect(pdfProStdout).not.toContain('helper: resolve-context.mjs');
    const pdfProState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(pdfProState.routeSummary.nextActionType).toBe('read-skill-instructions');
    expect(pdfProState).not.toHaveProperty('helpers');

    const { stdout: sharingStdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Contribute this skill upstream, create a branch, push it, and open a PR to share it',
        '--target',
        '.claude/skills/my-skill/SKILL.md',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    expect(sharingStdout).toContain('sharing-skills');
  });

  it('routes standalone specialist prompts without forcing index build or helper-cache writes', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'standalone-specialist-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'incoming'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'incoming', 'application.pdf'),
      'fake pdf bytes\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fill this PDF form and extract the tables from the report',
        '--target',
        'incoming/application.pdf',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('pdf');
    expect(stdout).not.toContain('next: read-skill-instructions');
    expect(stdout).not.toContain('helper: resolve-context.mjs');
    expect(await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);
  });

  it('does not auto-route installed pdf skill for debug prompts that only mention a PDF-only parameter error', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'pdf-debug-routing-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'The read failed because a PDF-only parameter was included, so I’ll retry without it. Tôi hay bị lỗi này.',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('debugging-toolkit');
    const routeState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(routeState.activeSkills.map((item) => item.id)).toEqual(['debugging-toolkit']);
  });

  it('routes docker compose specialist prompts without forcing index build or helper-cache writes', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'docker-compose-specialist-demo',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'compose.yaml'),
      'services:\n  web:\n    build: .\n',
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);

    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Package this app for Docker Compose production deployment',
        '--target',
        'compose.yaml',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('docker-packaging');
    expect(stdout).not.toContain('next: read-skill-instructions');
    expect(stdout).not.toContain('helper: resolve-context.mjs');
    expect(await fileExists(path.join(tmpDir, '.cache', 'index', 'files.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'resolve-context-cache.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'verify-context-cache.json'))).toBe(false);
  });

  it('reuses the same routed snapshot on repeated route-task calls without recomputing indexed context', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'resolve-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('does not rewrite route-cache on an immediate same-request route-task reuse', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const writeCountPath = path.join(tmpDir, 'route-cache-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-route-cache-write.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(writeCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);
const originalWriteFile = fsp.writeFile.bind(fsp);

fsp.writeFile = async function patchedWriteFile(filePath, ...args) {
  const base = path.basename(String(filePath ?? ''));
  if (base === 'route-cache.json' || base.startsWith('route-cache.json.tmp-')) {
    const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
    await originalWriteFile(counterPath, String(current + 1), 'utf8');
  }
  return originalWriteFile(filePath, ...args);
};

fs.promises.writeFile = fsp.writeFile;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const routeArgs = [
      '.codex/ukit/index/route-task.mjs',
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--adapter',
      'codex',
    ];

    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    await execFileAsync('node', routeArgs, { cwd: tmpDir, env });
    await execFileAsync('node', routeArgs, { cwd: tmpDir, env });

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('1');
  });

  it('reuses route policy while persisting a fresh task identity on an identical new request', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const writeCountPath = path.join(tmpDir, 'shared-state-write-count.txt');
    await fs.writeFile(writeCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-shared-state-write.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const counterPath = ${JSON.stringify(writeCountPath)};
const originalReadFile = fsp.readFile.bind(fsp);
const originalWriteFile = fsp.writeFile.bind(fsp);
const originalRename = fsp.rename.bind(fsp);

async function bumpSharedStateWriteCount() {
  const current = Number.parseInt(await originalReadFile(counterPath, 'utf8'), 10) || 0;
  await originalWriteFile(counterPath, String(current + 1), 'utf8');
}

fsp.writeFile = async function patchedWriteFile(filePath, ...args) {
  if (path.basename(String(filePath ?? '')) === 'skill-router-state.json') {
    await bumpSharedStateWriteCount();
  }
  return originalWriteFile(filePath, ...args);
};

// route-task persists the shared state via tmp+rename (writeJsonAtomic): the
// counter must observe the rename landing on skill-router-state.json, or an
// atomic write is invisible to this instrumentation.
fsp.rename = async function patchedRename(oldPath, newPath) {
  if (path.basename(String(newPath ?? '')) === 'skill-router-state.json') {
    await bumpSharedStateWriteCount();
  }
  return originalRename(oldPath, newPath);
};

fs.promises.writeFile = fsp.writeFile;
fs.promises.rename = fsp.rename;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const routeArgs = [
      '.codex/ukit/index/route-task.mjs',
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--adapter',
      'codex',
    ];
    const env = {
      ...process.env,
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
    };

    await execFileAsync('node', routeArgs, { cwd: tmpDir, env });
    const first = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude/ukit/skill-router-state.json'), 'utf8'));
    await execFileAsync('node', routeArgs, { cwd: tmpDir, env });
    const second = JSON.parse(await fs.readFile(path.join(tmpDir, '.claude/ukit/skill-router-state.json'), 'utf8'));

    expect(await fs.readFile(writeCountPath, 'utf8')).toBe('2');
    expect(second.taskInstanceId).not.toBe(first.taskInstanceId);
    expect(second.routeSummary).toEqual(first.routeSummary);
  });

  it('seeds resolve-context and verify-context helper caches from a fresh route-task computation', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-seeded-helper-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ intent = '', targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: intent || 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const prompt = 'Fix failing AdminHome test and add coverage';

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        prompt,
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        prompt,
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        prompt,
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('treats direct test targets as related tests in shipped helpers even without .test/.spec suffix', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'tests/pages/LoginFlow.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'tests/pages/LoginFlow.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index', generatedAtMs: 1700000000000 };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const helperArgs = [
      '--target',
      'tests/pages/LoginFlow.js',
      '--type',
      'simple',
    ];

    const resolveResult = await execFileAsync(
      'node',
      ['.claude/ukit/index/resolve-context.mjs', ...helperArgs],
      { cwd: tmpDir },
    );
    const verifyResult = await execFileAsync(
      'node',
      ['.claude/ukit/index/verify-context.mjs', ...helperArgs],
      { cwd: tmpDir },
    );

    expect(resolveResult.stdout).toContain('relatedTests: tests/pages/LoginFlow.js');
    expect(verifyResult.stdout).toContain('mode: targeted-tests-first');
    expect(verifyResult.stdout).toContain('commands: yarn test tests/pages/LoginFlow.js');
  });

  it('keeps shipped resolve-context output compact for simple direct-target tasks that already have direct tests', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/composables'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });

    await fs.writeFile(
      path.join(tmpDir, 'src/composables/useAuth.js'),
      `export function useAuth() { return { login: () => true }; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth(); }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminReports.js'),
      `import { useAuth } from '../composables/useAuth.js';\nexport function AdminReports() { return useAuth(); }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome renders', () => { expect(AdminHome()).toBeTruthy(); });\n`,
      'utf8',
    );

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: tmpDir });

    const { stdout } = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        'Fix failing AdminHome test',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(stdout).toContain('primaryTargets: src/pages/AdminHome.js');
    expect(stdout).toContain('relatedTests: tests/pages/AdminHome.test.js');
    expect(stdout).toContain('sharedAbstractions: none');
    expect(stdout).toContain('analogFiles: none');
  });

  it('compacts long fallback verification lanes in the shipped verify-context helper output', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/pages', 'AdminHome.js'), 'export function AdminHome() { return true; }\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.test.js'), 'test("a", () => expect(true).toBe(true));\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.a11y.test.js'), 'test("b", () => expect(true).toBe(true));\n', 'utf8');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType || 'non-trivial',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js', 'tests/pages/AdminHome.a11y.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000000,
  };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const verifyResult = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'review auth ui flow',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'non-trivial',
      ],
      { cwd: tmpDir },
    );

    expect(verifyResult.stdout).toContain('mode: targeted-tests-first');
    expect(verifyResult.stdout).toContain('commands: yarn test tests/pages/AdminHome.test.js | same-command: tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).toContain('fallback: yarn test, yarn lint, +1 more');
    expect(verifyResult.stdout).toContain('reasons: relatedTests, riskySkillOrTask');
    expect(verifyResult.stdout).not.toContain('commands: yarn test tests/pages/AdminHome.test.js, yarn test tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).not.toContain('fallback: yarn test, yarn lint, yarn typecheck');
  });

  it('compacts repeated npm targeted verification commands without hiding the shared executable prefix', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'npm@10.9.0',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/pages', 'AdminHome.js'), 'export function AdminHome() { return true; }\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.test.js'), 'test("a", () => expect(true).toBe(true));\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.a11y.test.js'), 'test("b", () => expect(true).toBe(true));\n', 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages', 'AdminHome.visual.test.js'), 'test("c", () => expect(true).toBe(true));\n', 'utf8');

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType || 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [
      'tests/pages/AdminHome.test.js',
      'tests/pages/AdminHome.a11y.test.js',
      'tests/pages/AdminHome.visual.test.js',
    ],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000000,
  };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const verifyResult = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'review auth ui flow',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(verifyResult.stdout).toContain('mode: targeted-tests-first');
    expect(verifyResult.stdout).toContain('commands: npm test -- tests/pages/AdminHome.test.js | same-command: tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).not.toContain('commands: npm test -- tests/pages/AdminHome.test.js, npm test -- tests/pages/AdminHome.a11y.test.js');
    expect(verifyResult.stdout).not.toContain('AdminHome.visual.test.js');
    expect(verifyResult.stdout).toContain('fallback: npm run lint, npm run typecheck');
    expect(verifyResult.stdout).toContain('policy: auto-run-targeted');
  });

  it('compacts docs-only verification notes in the shipped verify-context helper output', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          lint: 'eslint docs --ext .md',
        },
      }, null, 2),
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'PROJECT.md'), '# Demo Project\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType || 'simple',
    primaryTargets: [targetFile || 'docs/PROJECT.md'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return {
    fileCount: 0,
    symbolCount: 0,
    importCount: 0,
    testsMapCount: 0,
    hotspotCount: 0,
    parsedCodeFileCount: 0,
    reusedCodeFileCount: 0,
    indexDir: '.cache/index',
    generatedAtMs: 1700000000000,
  };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const verifyResult = await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        'refresh project docs',
        '--target',
        'docs/PROJECT.md',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(verifyResult.stdout).toContain('mode: docs-only');
    expect(verifyResult.stdout).toContain('fallback: yarn lint');
    expect(verifyResult.stdout).toContain('notes: docs-only: prefer docs syntax/format checks; broad tests not default');
    expect(verifyResult.stdout).not.toContain('Docs-focused change: prefer docs syntax/format verification if available; broad test runs are not the default.');
  });

  it('reuses route-seeded helper caches for target-only helper invocations', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const resolveCountPath = path.join(tmpDir, 'target-only-helper-cache-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ intent = '', targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: intent || 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index', generatedAtMs: 1700000000000 };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/resolve-context.mjs',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    await execFileAsync(
      'node',
      [
        '.claude/ukit/index/verify-context.mjs',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('reuses helper context caches before recomputing context in route-task', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-uses-helper-cache-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/pages/AdminHome.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/pages/AdminHome.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const helperArgs = [
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--type',
      'simple',
    ];

    await execFileAsync('node', ['.claude/ukit/index/resolve-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync('node', ['.claude/ukit/index/verify-context.mjs', ...helperArgs], { cwd: tmpDir });
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--type',
        'simple',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
  });

  it('invalidates route-task reuse when verification environment changes under the same index timestamp', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-verification-env-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    const routeArgs = [
      '.codex/ukit/index/route-task.mjs',
      'Fix failing AdminHome test and add coverage',
      '--target',
      'src/pages/AdminHome.js',
      '--adapter',
      'codex',
    ];

    await execFileAsync('node', routeArgs, { cwd: tmpDir });
    const firstSharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );

    await execFileAsync('node', routeArgs, { cwd: tmpDir });

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('1');
    expect(sharedState.requestKey).not.toBe(firstSharedState.requestKey);
    expect(sharedState.routeSummary.fallbackCommands).toContain('yarn typecheck');
  });

  it('reuses verification env snapshot instead of probing lockfiles again in route-task helper', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const accessCountPath = path.join(tmpDir, 'route-task-lock-access-count.txt');
    await fs.writeFile(accessCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-route-lock-access.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(accessCountPath)};
const originalAccess = fsp.access.bind(fsp);

fsp.access = async function patchedAccess(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(await fsp.readFile(counterPath, 'utf8'), 10) || 0;
    await fsp.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalAccess(filePath, ...args);
};

fs.promises.access = fsp.access;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return Date.now();
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    expect(await fs.readFile(accessCountPath, 'utf8')).toBe('0');
  });

  it('skips lockfile fingerprint probes in route-task helper when packageManager is declared in package.json', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'yarn.lock'), '# yarn lock\n', 'utf8');

    const statCountPath = path.join(tmpDir, 'route-task-lock-stat-count.txt');
    await fs.writeFile(statCountPath, '0', 'utf8');

    const preloadPath = path.join(tmpDir, 'count-route-lock-stat.cjs');
    await fs.writeFile(
      preloadPath,
      `
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { syncBuiltinESMExports } = require('node:module');

const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
const counterPath = ${JSON.stringify(statCountPath)};
const originalStat = fsp.stat.bind(fsp);

fsp.stat = async function patchedStat(filePath, ...args) {
  const basename = path.basename(String(filePath ?? ''));
  if (tracked.has(basename)) {
    const current = Number.parseInt(await fs.promises.readFile(counterPath, 'utf8'), 10) || 0;
    await fs.promises.writeFile(counterPath, String(current + 1), 'utf8');
  }
  return originalStat(filePath, ...args);
};

fs.promises.stat = fsp.stat;
syncBuiltinESMExports();
      `.trimStart(),
      'utf8',
    );

    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export async function getIndexArtifactGeneratedAt() {
  return Date.now();
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      {
        cwd: tmpDir,
        env: {
          ...process.env,
          NODE_OPTIONS: `${process.env.NODE_OPTIONS ? `${process.env.NODE_OPTIONS} ` : ''}--require=${preloadPath}`,
        },
      },
    );

    expect(await fs.readFile(statCountPath, 'utf8')).toBe('0');
  });

  it('reuses a recent non-last routed snapshot on route-task helper calls to avoid recomputing context', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'demo-project',
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminHome.js'), `export function AdminHome() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'src/pages/AdminReports.js'), `export function AdminReports() { return true; }\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminHome.test.js'), `test('AdminHome', () => expect(true).toBe(true));\n`, 'utf8');
    await fs.writeFile(path.join(tmpDir, 'tests/pages/AdminReports.test.js'), `test('AdminReports', () => expect(true).toBe(true));\n`, 'utf8');

    const resolveCountPath = path.join(tmpDir, 'route-lru-count.txt');
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'index', 'lib', 'index-core.mjs'),
      `
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(resolveCountPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(resolveCountPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    primaryTargets: [targetFile || 'src/pages/AdminHome.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/pages/AdminReports.js' ? 'tests/pages/AdminReports.test.js' : 'tests/pages/AdminHome.test.js'],
    styleFiles: [],
  };
}

export async function buildCodeIndex() {
  return { fileCount: 0, symbolCount: 0, importCount: 0, testsMapCount: 0, hotspotCount: 0, parsedCodeFileCount: 0, reusedCodeFileCount: 0, indexDir: '.cache/index' };
}

export const DEFAULT_INDEX_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export async function isIndexStale() {
  return false;
}

export async function getIndexArtifactGeneratedAt() {
  return 1700000000000;
}
      `.trimStart(),
      'utf8',
    );

    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminReports test and add coverage',
        '--target',
        'src/pages/AdminReports.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );
    await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Fix failing AdminHome test and add coverage',
        '--target',
        'src/pages/AdminHome.js',
        '--adapter',
        'codex',
      ],
      { cwd: tmpDir },
    );

    expect(await fs.readFile(resolveCountPath, 'utf8')).toBe('2');

    const routeCache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'), 'utf8'),
    );
    expect(Array.isArray(routeCache.entries)).toBe(true);
    expect(routeCache.entries).toHaveLength(2);
    expect(routeCache.entries[0]).not.toHaveProperty('source');
    expect(routeCache.entries[0]).not.toHaveProperty('ts');

    const sharedState = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(sharedState).not.toHaveProperty('indexGeneratedAtMs');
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

    // skip strategy: user docs (PROJECT, MEMORY) preserved; instruction files (CLAUDE.md, AGENTS.md) overwritten with backup
    expect(projectDoc).toContain(existingProject);
    expect(memoryDoc).toContain(existingMemory);
    // CLAUDE.md now uses overwrite_with_backup to keep instructions fresh across ukit upgrades
    // User content in CLAUDE.md is backed up before overwrite
    expect(claudeMd).not.toContain(existingClaude);
  });

  it('does not install unmanaged templates when auto-discovery is disabled', async () => {
    // Create an unmanaged template file
    await fs.mkdir(path.join(PACKAGE_ROOT, 'template_project', 'extra'), { recursive: true });
    await fs.writeFile(path.join(PACKAGE_ROOT, 'template_project', 'extra', 'unmanaged.md'), '# Unmanaged');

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
      await fs.rm(path.join(PACKAGE_ROOT, 'template_project', 'extra'), { recursive: true, force: true });
    }
  });

  // TASK-002 / SPEC FR-004 + security rule — case 3: install detects a leftover
  // opencode.json, warns via the canonical steer message, and never writes, merges,
  // repairs, or deletes it. The file is the user's to remove.
  it('leaves a pre-existing opencode.json untouched and emits the steer warning', async () => {
    const opencodeConfigPath = path.join(tmpDir, 'opencode.json');
    const before = '{ "legacy": true, "default_agent": "build" }\n';
    await fs.writeFile(opencodeConfigPath, before);
    const statBefore = await fs.stat(opencodeConfigPath);

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let warnCalls;
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      });
      // Capture before restore — mockRestore clears recorded calls.
      warnCalls = warnSpy.mock.calls.map((args) => args.join(' '));
    } finally {
      warnSpy.mockRestore();
    }

    expect(warnCalls.some((line) => line.includes('opencode.json detected'))).toBe(true);
    expect(warnCalls.some((line) => line.includes('rm opencode.json'))).toBe(true);

    // Content and mtime unchanged — install never opened it for writing.
    await expect(fs.readFile(opencodeConfigPath, 'utf8')).resolves.toBe(before);
    const statAfter = await fs.stat(opencodeConfigPath);
    expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs);
  });

  it('does not create opencode.json or .opencode/ on a fresh install', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, 'opencode.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.opencode'))).toBe(false);
  });

  it('installs shared route/output reuse guidance for the Codex adapter', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const agentsDoc = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    const codexReadme = await fs.readFile(path.join(tmpDir, '.codex', 'README.md'), 'utf8');

    expect(agentsDoc).toContain('.claude/ukit/skill-router-state.json');
    expect(agentsDoc).toContain('node .claude/ukit/index/route-task.mjs');
    expect(agentsDoc).toContain('.ukit/storage/cache/output-history.json');
    expect(agentsDoc).toContain('recent-output');
    expect(agentsDoc).toContain('Do not ask normal contributors to run internal helper commands');
    expect(codexReadme).toContain('node .codex/ukit/index/route-task.mjs');
    expect(codexReadme).toContain('recent-output');
    expect(codexReadme).toContain('never ask end users to run them');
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

  it('P0: ignores stray non-ukit install metadata on fresh install and preserves user-owned files', async () => {
    const pc = pathConfig();
    await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
    await fs.mkdir(path.dirname(pc.installMetaPath), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'delivery.md'), '# user-owned notes\n', 'utf8');
    await fs.writeFile(
      pc.installMetaPath,
      JSON.stringify({
        tool: 'someone-else',
        files: [{ p: '.claude/skills/delivery.md', t: 'skill' }],
      }, null, 2),
      'utf8',
    );

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.claude', 'skills', 'delivery.md'))).toBe(true);

    const metadata = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    const trackedPaths = (metadata.files ?? [])
      .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
      .filter(Boolean);

    expect(metadata.tool).toBe('ukit');
    expect(trackedPaths).not.toContain('.claude/skills/delivery.md');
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
    await fs.mkdir(path.join(tmpDir, '.codex', 'skills'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.codex', 'skills', 'user-content.txt'), 'important');

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });

    // Real directory must NOT be replaced — user content preserved
    const stat = await fs.lstat(path.join(tmpDir, '.codex', 'skills'));
    expect(stat.isDirectory()).toBe(true);
    expect(stat.isSymbolicLink()).toBe(false);
    const content = await fs.readFile(
      path.join(tmpDir, '.codex', 'skills', 'user-content.txt'),
      'utf8',
    );
    expect(content).toBe('important');
  });

  // ── omp adapter tests ──────────────────────────────────────────────────────
  //
  // NOTE: omp is not installed on this machine. Every assertion below is against
  // the generated .omp/ tree and the bridge module's shape -- none of it launches
  // omp. See TASK-008 Discussion for the manual smoke checklist that closes the gap.

  const OMP_PATHS = [
    '.omp/AGENTS.md',
    '.omp/RULES.md',
    '.omp/config.yml',
    '.omp/README.md',
    '.omp/hooks/pre/ukit-bridge.js',
    '.omp/agents/bug-debugger.md',
    '.omp/agents/code-reviewer.md',
    '.omp/agents/feature-implementer.md',
    '.omp/agents/handoff-planner.md',
    '.omp/agents/ukit-small-task-maintainer.md',
    '.omp/agents/ukit-vision-analyst.md',
    '.omp/agents/ukit-deep-reasoner.md',
  ];

  async function installWithTools(toolsArg) {
    return runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(toolsArg)),
    });
  }

  async function walkRelative(dir, root = dir) {
    const found = [];
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...(await walkRelative(entryPath, root)));
      else found.push(path.relative(root, entryPath).replace(/\\/g, '/'));
    }
    return found;
  }

  // case 1: an exact-set assertion, not a series of exists() checks --
  // autoDiscoverTemplates:false means an undeclared file silently never installs,
  // and the inverse error (an item shipping a file nobody meant to) is invisible
  // to presence-only checks.
  it('--tools=omp installs exactly the 11 omp paths and nothing else under .omp/', async () => {
    await installWithTools('omp');

    for (const relPath of OMP_PATHS) {
      expect(await fileExists(path.join(tmpDir, relPath))).toBe(true);
    }

    const installed = (await walkRelative(path.join(tmpDir, '.omp'))).sort();
    expect(installed).toEqual(OMP_PATHS.map((p) => p.slice('.omp/'.length)).sort());
  });

  // case 2
  it('--tools=omp installs no other optional adapter, but still installs .claude/', async () => {
    await installWithTools('omp');

    expect(await fileExists(path.join(tmpDir, '.codex', 'settings.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.codex', 'README.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, 'opencode.json'))).toBe(false);

    // .claude/ is not optional -- it is the base install.
    expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'agents', 'code-reviewer.md'))).toBe(true);
  });

  // case 3
  it('a default install (no --tools) includes omp alongside codex — opencode is gone', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    expect(await fileExists(path.join(tmpDir, '.omp', 'config.yml'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.codex', 'settings.json'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, 'opencode.json'))).toBe(false);
  });

  // case 4: absent by design (PLAN.md D10) -- omp's claude provider already reads
  // .claude/skills and .claude/commands, so a native-priority duplicate buys nothing.
  it('creates no omp symlinks', async () => {
    await installWithTools('omp');

    for (const forbidden of ['skills', 'commands', 'ukit']) {
      await expect(fs.lstat(path.join(tmpDir, '.omp', forbidden))).rejects.toThrow();
    }
  });

  // case 5: .omp/AGENTS.md must import the root AGENTS.md, not duplicate it.
  it('installs an .omp/AGENTS.md that imports rather than duplicates the root AGENTS.md', async () => {
    await installWithTools('omp');

    const ompAgents = await fs.readFile(path.join(tmpDir, '.omp', 'AGENTS.md'), 'utf8');
    const rootAgents = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');

    expect(ompAgents).toContain('@../AGENTS.md');
    expect(ompAgents.split('\n').length).toBeLessThan(40);
    expect(rootAgents.trim()).not.toBe('');

    // No 200-character run is shared between the two files.
    const shared = [];
    for (let i = 0; i + 200 <= ompAgents.length; i += 1) {
      if (rootAgents.includes(ompAgents.slice(i, i + 200))) shared.push(i);
    }
    expect(shared).toEqual([]);
  });

  // case 6: as close to "omp would load this" as we can get without the runtime.
  it('installs a bridge that is a loadable omp hook module with a callable default export', async () => {
    await installWithTools('omp');

    const bridgePath = path.join(tmpDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js');
    const source = await fs.readFile(bridgePath, 'utf8');
    expect(source.trim()).not.toBe('');
    expect(source).toContain('export default function hook');

    const module = await import(pathToFileURL(bridgePath).href);
    expect(typeof module.default).toBe('function');
  });

  // case 7: run the real binary, not resolveOptionalToolKeys. The filesystem assertions
  // below are only meaningful if something actually tried to install into tmpDir first —
  // against a never-touched directory they would pass even if the error path did write.
  it('--tools=antigravity fails cleanly with no partial write', async () => {
    const result = await execFileAsync(
      'node',
      [path.join(PACKAGE_ROOT, 'bin', 'ukit'), 'install', '--tools=antigravity'],
      { cwd: tmpDir },
    ).then(
      ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
      (error) => ({ code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' }),
    );

    expect(result.code).not.toBe(0);
    expect(result.stderr).toMatch(/Antigravity/);
    expect(result.stderr).toMatch(/removed/);
    // A raw stack trace here would mean the CLI crashed rather than rejecting the flag.
    expect(result.stderr).not.toMatch(/^\s+at /m);

    await expect(fs.lstat(path.join(tmpDir, '.antigravity'))).rejects.toThrow();
    expect(await fileExists(path.join(tmpDir, '.omp', 'config.yml'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.codex', 'settings.json'))).toBe(false);
    // The rejection must come before any adapter is written, including the always-on one.
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'))).toBe(
      false,
    );
  });

  // case 8: legacy migration. A pre-2.2.0 install left .antigravity/ links behind;
  // only this prune pass ever revisits them.
  it('install prunes a stale .antigravity/ symlink from a prior install', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    // Seed what a pre-2.2.0 install would have left: a real symlink plus its metadata entry.
    const stalePath = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(path.join(tmpDir, '.antigravity'), { recursive: true });
    await fs.symlink(path.join(tmpDir, '.claude', 'skills'), stalePath, 'dir');

    const metaPath = pathConfig().installMetaPath;
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    meta.files.push({ p: '.antigravity/skills', t: 'link' });
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await expect(fs.lstat(stalePath)).rejects.toThrow();
    const after = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    const trackedPaths = after.files.map((entry) => (typeof entry === 'string' ? entry : entry.p));
    expect(trackedPaths).not.toContain('.antigravity/skills');
  });

  // case 8, second half: the same prune must not eat a real directory the user owns.
  it('install skips a real .antigravity/ directory and preserves its content', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    const userDir = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(userDir, { recursive: true });
    await fs.writeFile(path.join(userDir, 'mine.md'), 'user content');

    const metaPath = pathConfig().installMetaPath;
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    meta.files.push({ p: '.antigravity/skills', t: 'link' });
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

    const warnings = [];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
      warnings.push(args.join(' '));
    });
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      });
    } finally {
      warnSpy.mockRestore();
    }

    expect(await fs.readFile(path.join(userDir, 'mine.md'), 'utf8')).toBe('user content');
    expect(warnings.join('\n')).toContain('possible user content');
  });

  // case 9: round-trip. The 11 strings here must match the manifest AND the
  // uninstall list -- a mismatch between those two surfaces exactly here.
  it('uninstall removes .omp/ but keeps unmanaged content', async () => {
    await installWithTools('omp');
    await fs.writeFile(path.join(tmpDir, '.omp', 'notes.md'), 'my notes');

    await uninstallUkit({ projectRoot: tmpDir });

    for (const relPath of OMP_PATHS) {
      expect(await fileExists(path.join(tmpDir, relPath))).toBe(false);
    }
    expect(await fileExists(path.join(tmpDir, '.omp', 'notes.md'))).toBe(true);
  });

  // case 11
  it('leaves no Antigravity surface after a default install', async () => {
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await expect(fs.lstat(path.join(tmpDir, '.antigravity'))).rejects.toThrow();

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await runStatus({ projectRoot: tmpDir });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Oh My Pi (omp)');
    expect(combined).not.toContain('Antigravity');
  });
});
describe('project identity registry — C92-C-03/C-04', { timeout: 60_000 }, () => {
  const registryPath = (homeDir) =>
    path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json');
  const pcFor = (root) => ({
    ...pathConfig(),
    projectRoot: root,
    installMetaPath: path.join(root, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(root, '.claude', 'ukit', '.ukit', 'backups'),
  });

  it('case 1: a real install still mints and re-resolves the same identity', async () => {
    const homeDir = path.join(tmpDir, 'install-home');
    // os.homedir stubbed to a third dir so a regressed pipeline can never leak
    // the mint into the real home registry (C92-C-04 trap).
    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(path.join(tmpDir, 'env-home'));
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
        homeDir,
      });
    } finally {
      homedirSpy.mockRestore();
    }


    const first = JSON.parse(await fs.readFile(registryPath(homeDir), 'utf8'));
    const realRoot = await fs.realpath(tmpDir);
    const idsFirst = Object.keys(first.projects);
    expect(idsFirst).toHaveLength(1);
    expect(first.projects[idsFirst[0]].roots).toContain(realRoot);

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      homeDir,
    });

    const second = JSON.parse(await fs.readFile(registryPath(homeDir), 'utf8'));
    expect(Object.keys(second.projects)).toEqual(idsFirst);
  });

  it('case 2: dryRun (ukit diff) writes nothing to the user layer', async () => {
    const homeDir = path.join(tmpDir, 'diff-home');
    // C92-C-04 guard: without stubbing os.homedir, a "no writes" assertion on
    // homeDir alone passes vacuously while the mint lands in the real home.
    const defaultHome = path.join(tmpDir, 'diff-default-home');
    await fs.mkdir(homeDir, { recursive: true });

    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(defaultHome);
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: true,
        homeDir,
      });
    } finally {
      homedirSpy.mockRestore();
    }

    // Auditor's repro: registry.json was the only file created in the whole
    // sandboxed home tree — assert the tree itself never appears.
    await expect(fs.stat(registryPath(homeDir))).rejects.toThrow();
    await expect(fs.stat(path.join(homeDir, '.ukit'))).rejects.toThrow();
    await expect(fs.stat(registryPath(defaultHome))).rejects.toThrow();
    await expect(fs.stat(path.join(defaultHome, '.ukit'))).rejects.toThrow();
  });

  it('case 6: homeDir isolates the identity write away from os.homedir()', async () => {
    const paramHome = path.join(tmpDir, 'param-home');
    const envHome = path.join(tmpDir, 'env-home');
    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(envHome);
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
        homeDir: paramHome,
      });
    } finally {
      homedirSpy.mockRestore();
    }

    await expect(fs.stat(registryPath(paramHome))).resolves.toBeDefined();
    await expect(fs.stat(registryPath(envHome))).rejects.toThrow();
  });

  it('case 8: two installs racing one registry do not lose an entry', async () => {
    const homeDir = path.join(tmpDir, 'race-home');
    const rootA = path.join(tmpDir, 'race-a');
    const rootB = path.join(tmpDir, 'race-b');
    await fs.mkdir(rootA, { recursive: true });
    await fs.mkdir(rootB, { recursive: true });

    const homedirSpy = vi.spyOn(os, 'homedir').mockReturnValue(path.join(tmpDir, 'race-env-home'));
    try {
      await Promise.all([
        runInstallPipeline({
          packageVersion: '0.1.0-test',
          pathConfig: pcFor(rootA),
          dryRun: false,
          homeDir,
        }),
        runInstallPipeline({
          packageVersion: '0.1.0-test',
          pathConfig: pcFor(rootB),
          dryRun: false,
          homeDir,
        }),
      ]);
    } finally {
      homedirSpy.mockRestore();
    }

    const registry = JSON.parse(await fs.readFile(registryPath(homeDir), 'utf8'));
    const roots = Object.values(registry.projects).flatMap((p) => p.roots ?? []);
    expect(roots).toEqual(
      expect.arrayContaining([await fs.realpath(rootA), await fs.realpath(rootB)]),
    );
  });
});


describe('PROJECT_IMPORTANT.md seed-once semantics (TASK-040)', { timeout: 60_000 }, () => {
  const SEED_PATH = 'PROJECT_IMPORTANT.md';

  async function install(pc = pathConfig()) {
    return runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: false,
    });
  }

  async function trackedFiles(pc) {
    const meta = JSON.parse(await fs.readFile(pc.installMetaPath, 'utf8'));
    return (meta.files ?? [])
      .map((entry) => (typeof entry === 'string' ? entry : entry?.p))
      .filter(Boolean);
  }

  it('fresh install creates the seed with exact template bytes, untracked in install.json', async () => {
    const pc = pathConfig();
    await install(pc);

    const expected = await fs.readFile(
      path.join(PACKAGE_ROOT, 'template_project', SEED_PATH),
    );
    const seeded = await fs.readFile(path.join(tmpDir, SEED_PATH));
    expect(seeded.equals(expected)).toBe(true);

    expect(await trackedFiles(pc)).not.toContain(SEED_PATH);
  });

  it('owner-deleted file is reseeded on the next install', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    await install(pc);

    const expected = await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', SEED_PATH));
    const reseeded = await fs.readFile(path.join(tmpDir, SEED_PATH));
    expect(reseeded.equals(expected)).toBe(true);
  });

  it('owner-modified file survives reinstall byte-identical with identical mode', async () => {
    const pc = pathConfig();
    await install(pc);

    const target = path.join(tmpDir, SEED_PATH);
    // BOM + CRLF + no trailing newline + custom mode — every preservation axis at once.
    const ownerBytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from('# My Rules\r\n\r\nDo not touch.\r\nlast line no newline'),
    ]);
    await fs.writeFile(target, ownerBytes);
    await fs.chmod(target, 0o600);
    const beforeMode = (await fs.stat(target)).mode & 0o777;

    await install(pc);

    const after = await fs.readFile(target);
    expect(after.equals(ownerBytes)).toBe(true);
    expect((await fs.stat(target)).mode & 0o777).toBe(beforeMode);
  });

  it('pre-seeded owner file survives even a fresh install', async () => {
    const target = path.join(tmpDir, SEED_PATH);
    const ownerBytes = Buffer.from('# pre-existing owner file\n');
    await fs.writeFile(target, ownerBytes);

    await install();

    expect((await fs.readFile(target)).equals(ownerBytes)).toBe(true);
  });

  it('symlink at the seed path is not replaced or followed', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    const realFile = path.join(tmpDir, 'elsewhere.md');
    await fs.writeFile(realFile, '# real\n');
    const target = path.join(tmpDir, SEED_PATH);
    await fs.symlink(realFile, target);

    await install(pc);

    const stat = await fs.lstat(target);
    expect(stat.isSymbolicLink()).toBe(true);
    expect(await fs.readFile(realFile, 'utf8')).toBe('# real\n');
  });

  it('broken symlink at the seed path is not replaced', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    const target = path.join(tmpDir, SEED_PATH);
    await fs.symlink(path.join(tmpDir, 'gone.md'), target);

    await install(pc);

    expect((await fs.lstat(target)).isSymbolicLink()).toBe(true);
  });

  it('directory at the seed path is not replaced and install continues', async () => {
    const pc = pathConfig();
    await install(pc);
    await fs.rm(path.join(tmpDir, SEED_PATH));

    const target = path.join(tmpDir, SEED_PATH);
    await fs.mkdir(target);
    await fs.writeFile(path.join(target, 'owner.txt'), 'keep me');

    await install(pc);

    expect((await fs.lstat(target)).isDirectory()).toBe(true);
    expect(await fs.readFile(path.join(target, 'owner.txt'), 'utf8')).toBe('keep me');
  });

  it('dry run creates nothing for the seed item', async () => {
    const pc = pathConfig();
    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pc,
      dryRun: true,
    });

    expect(await fileExists(path.join(tmpDir, SEED_PATH))).toBe(false);
  });
});

// TASK-C91-012 — FR-015 (W2-C1/W2-C2): `ukit update` must not treat a plain
// Claude Code repo as installed, and a corrupt install.json must surface a
// typed error instead of a raw SyntaxError crash.
describe('update markers + corrupt install.json (W2-C1/W2-C2)', () => {
  it('regression: post-update install never scaffolds a plain Claude Code repo', () => {
    // A repo that uses Claude Code but was never `ukit install`ed: .claude/ +
    // CLAUDE.md + AGENTS.md + .codex are NOT UKit-specific.
    fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
    fs.writeFile(path.join(tmpDir, 'CLAUDE.md'), '# my project');
    fs.writeFile(path.join(tmpDir, 'AGENTS.md'), '# agents');
    fs.mkdir(path.join(tmpDir, '.codex'), { recursive: true });

    const spawnSync = vi.fn();
    const result = runInstallAfterUpdate({ projectRoot: tmpDir, spawnSync });

    expect(result).toEqual({ ran: false, reason: 'not-a-ukit-project' });
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it('edge: corrupt install.json aborts the pipeline with a typed error, nothing written', async () => {
    const metaDir = path.join(tmpDir, '.claude', 'ukit', '.ukit');
    await fs.mkdir(metaDir, { recursive: true });
    await fs.writeFile(path.join(metaDir, 'install.json'), '{invalid', 'utf8');

    await expect(
      runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      }),
    ).rejects.toMatchObject({
      name: 'InstallMetadataError',
      code: 'install_metadata_corrupt',
    });

    // The metadata read is the pipeline's first act — a half-applied plan would
    // have scaffolded CLAUDE.md before the write phase.
    expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(false);
  });

  it('edge: corrupt install.json aborts `ukit diff` (dry-run pipeline) the same way', async () => {
    const metaDir = path.join(tmpDir, '.claude', 'ukit', '.ukit');
    await fs.mkdir(metaDir, { recursive: true });
    await fs.writeFile(path.join(metaDir, 'install.json'), '{invalid', 'utf8');

    await expect(
      runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: true,
      }),
    ).rejects.toMatchObject({ code: 'install_metadata_corrupt' });
  });
});
