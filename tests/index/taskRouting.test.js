import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

let tmpDir;

async function createSkill(skillName) {
  const skillDir = path.join(tmpDir, '.claude', 'skills', skillName);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skillName}\n`, 'utf8');
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-task-route-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('deriveTaskRoute', () => {
  it('routes prompt + target into matching skills, indexed context, and a targeted next verification step', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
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

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix failing AdminHome test and add coverage',
      targetFile: 'src/pages/AdminHome.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual([
      'testing-quality',
      'debugging-toolkit',
    ]);
    expect(route.contextRecommendation.command).toContain('node .codex/ukit/index/resolve-context.mjs');
    expect(route.contextRecommendation.preview.relatedTests).toContain('tests/pages/AdminHome.test.js');
    expect(route.verificationRecommendation.executionPolicy.policyMode).toBe('auto-run-targeted');
    expect(route.nextAction.type).toBe('run-primary-verification');
    expect(route.nextAction.command).toBe('yarn test tests/pages/AdminHome.test.js');
    expect(route.routeSummary.line).toContain('task=simple');
    expect(route.routeSummary.line).toContain('targets=src/pages/AdminHome.js');
    expect(route.routeSummary.line).toContain('tests=tests/pages/AdminHome.test.js');
    expect(route.routeSummary.line).toContain('next=yarn test tests/pages/AdminHome.test.js');
    expect(route.routeSummary.primaryCommands).toEqual(['yarn test tests/pages/AdminHome.test.js']);
    expect(route.routeSummary.fallbackCommands).toEqual(['yarn lint', 'yarn typecheck']);
  });

  it('asks for confirmation when risky broad verification cannot be localized by the index', async () => {
    await createSkill('discover-security');
    await fs.mkdir(path.join(tmpDir, 'src/auth'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/auth/tokenStore.js'),
      `export function readToken() { return 'token'; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Review auth token permission flow',
      targetFile: 'src/auth/tokenStore.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['discover-security']);
    expect(route.verificationRecommendation.executionPolicy.policyMode).toBe('confirm-then-broad');
    expect(route.nextAction.type).toBe('ask-user-confirmation');
    expect(route.nextAction.reason).toContain('broad verification');
    expect(route.nextAction.helperCommand).toContain('node .codex/ukit/index/verify-context.mjs');
    expect(route.routeSummary.helperHint).toBe('verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
    expect(route.routeSummary.line).toContain('next=ask-user-confirmation');
    expect(route.routeSummary.primaryCommands).toEqual(['yarn test']);
    expect(route.routeSummary.fallbackCommands).toEqual(['yarn lint']);
  });

  it('skips skill file existence checks entirely when no routing signals match', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await createSkill('docs-quality');
    await buildCodeIndex({ rootDir: tmpDir });

    const accessSpy = vi.spyOn(fs, 'access');
    try {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Plan roadmap milestones for next quarter',
        commandNamespace: '.codex',
      });

      expect(route.activeSkills).toEqual([]);

      const skillAccesses = accessSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.claude${path.sep}skills${path.sep}`));

      expect(skillAccesses).toEqual([]);
    } finally {
      accessSpy.mockRestore();
    }
  });

  it('checks only the top scored skill candidates once enough existing skills are found', async () => {
    await createSkill('code-review');
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# Worklog\n', 'utf8');
    await buildCodeIndex({ rootDir: tmpDir });

    const accessSpy = vi.spyOn(fs, 'access');
    try {
      const route = await deriveTaskRoute({
        rootDir: tmpDir,
        promptText: 'Review failing tests and update docs coverage',
        commandText: 'vitest run',
        targetFile: 'docs/WORKLOG.md',
        commandNamespace: '.codex',
      });

      expect(route.activeSkills.map((item) => item.id)).toEqual([
        'testing-quality',
        'docs-quality',
      ]);

      const skillAccesses = accessSpy.mock.calls
        .map(([filePath]) => String(filePath))
        .filter((filePath) => filePath.includes(`${path.sep}.claude${path.sep}skills${path.sep}`))
        .map((filePath) => path.relative(tmpDir, filePath).replaceAll('\\', '/'))
        .sort();

      expect(skillAccesses).toEqual([
        '.claude/skills/docs-quality/SKILL.md',
        '.claude/skills/testing-quality/SKILL.md',
      ]);
    } finally {
      accessSpy.mockRestore();
    }
  });
});
