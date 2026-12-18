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

describe('install pipeline integration (2/7)', { timeout: 60_000 }, () => {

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
    await installOnce();

    const securitySkill = await fs.readFile(
      path.join(tmpDir, '.claude', 'skills', 'discover-security', 'SKILL.md'),
      'utf8',
    );

    expect(securitySkill).toContain('.claude/skills/code-review/SKILL.md');
    expect(securitySkill).not.toContain(['~', '.claude/skills/security'].join('/'));
  });

  it('routes documentation intents to the project-local docs-quality skill', async () => {
    await installOnce();

    const claudeMd = await fs.readFile(path.join(tmpDir, 'CLAUDE.md'), 'utf8');
    const agentsMd = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');

    expect(claudeMd).toContain('.claude/skills/docs-quality/SKILL.md');
    expect(agentsMd).toContain('.claude/skills/docs-quality/SKILL.md');
  });

  it('tells Claude and Codex to auto-activate matching skills from prompt and tool signals', async () => {
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
    await installOnce();

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    expect(await fileExists(path.join(tmpDir, '.claude', 'hooks', 'verification-guard.mjs'))).toBe(true);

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
    await installOnce();

    const settings = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'settings.json'), 'utf8'),
    );

    for (const rel of [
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
    await installOnce();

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
    await installOnce();

    const reinjectHook = await fs.readFile(
      path.join(tmpDir, '.claude', 'hooks', 'reinject-context.sh'),
      'utf8',
    );

    expect(reinjectHook).toContain('Recent routed lane');
    expect(reinjectHook).toContain('skill-router-state.json');
  });

  it('teaches Codex and reinject hooks to prefer compact verification lanes derived from routed context', async () => {
    await installOnce();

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
    await installOnce();

    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', 'index', 'verify-context.mjs'))).toBe(true);
  });

  it('reuses cached resolve-context helper results when the indexed snapshot and request are unchanged', async () => {
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
    await installOnce();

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
});
