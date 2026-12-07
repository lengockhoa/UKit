import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { fileExists } from '../helpers.js';
import { toSelectedAdapterItemIds, resolveOptionalToolKeys } from '../../src/cli/adapters.js';
import { installFromGolden, disposeGoldens } from '../helpers/installGolden.js';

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

// Install-once: first call per file installs into a golden dir, later calls clone it (tests/helpers/installGolden.js).
async function installOnce(tools) {
  const variant = tools ?? 'default';
  const extra = tools
    ? { selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(tools)) }
    : {};
  if (!(await installFromGolden(tmpDir, variant, extra))) {
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: false, ...extra });
  }
}

afterAll(() => disposeGoldens());

describe('install pipeline integration (1/7)', { timeout: 60_000 }, () => {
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
    await installOnce();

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

    // CLAUDE.md and AGENTS.md use managed_template — owner content stays, template sections are added
    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');
    expect(claudeMd).toContain('# Old CLAUDE.md');
    expect(agentsMd).toContain('# Old AGENTS.md');
    expect(claudeMd).toContain('## Core Rule');
    expect(agentsMd).toContain('## Core Rule');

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
});
