import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveVerificationPlan } from '../../src/index/verificationPlan.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-verify-plan-'));
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('deriveVerificationPlan', () => {
  it('auto-runs targeted verification first and escalates fallbacks when shared abstractions are present in context', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'src/composables'), { recursive: true });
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
      path.join(tmpDir, 'src/composables/useAuth.js'),
      `export function useAuth() { return { user: 'admin' }; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/AdminHome.js'),
      `import { useAuth } from '../composables/useAuth.js';\nexport function AdminHome() { return useAuth().user; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/AdminHome.test.js'),
      `import { AdminHome } from '../../src/pages/AdminHome.js';\ntest('AdminHome', () => expect(AdminHome()).toBe('admin'));\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: ['src/composables/useAuth.js'],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.executionPolicy.policyMode).toBe('auto-run-targeted-then-fallback');
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(true);
    expect(plan.executionPolicy.shouldAutoRunTargetedVerification).toBe(true);
    expect(plan.executionPolicy.shouldEscalateToFallbacks).toBe(true);
    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(true);
    expect(plan.executionPolicy.requiresHumanConfirmationForBroadOrRisky).toBe(false);
    expect(plan.executionPolicy.reasons).toContain('sharedScope');
    expect(plan.executionPolicy.preferredOrder[0]).toBe('yarn test tests/pages/AdminHome.test.js');
  });

  it('prefers related tests first and keeps broader checks as fallback', async () => {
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

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
    });

    expect(plan.mode).toBe('targeted-tests-first');
    expect(plan.commands).toContain('yarn test tests/pages/AdminHome.test.js');
    expect(plan.fallbackCommands).toContain('yarn lint');
    expect(plan.fallbackCommands).toContain('yarn typecheck');
    expect(plan.reasons).toContain('relatedTests');
    expect(plan.executionPolicy.policyMode).toBe('auto-run-targeted');
    expect(plan.executionPolicy.shouldAutoRunTargetedVerification).toBe(true);
    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(false);
  });

  it('includes impact recommended tests before broad fallback', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ scripts: { test: 'vitest run' } }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      taskType: 'shared-simple',
      contextResult: {
        taskType: 'shared-simple',
        primaryTargets: ['src/index/buildIndex.js'],
        relatedTests: [],
        sharedAbstractions: [],
        analogFiles: [],
        styleFiles: [],
      },
      impactContext: {
        recommendedTestFiles: [
          'tests/index/indexing.test.js',
          'tests/integration/installPipeline.test.js',
        ],
        riskLabels: ['shared-index-runtime'],
        requiresImpactCheck: true,
      },
    });

    expect(plan.mode).toBe('impact-tests-first');
    expect(plan.commands).toEqual([
      'npm test -- tests/index/indexing.test.js',
      'npm test -- tests/integration/installPipeline.test.js',
    ]);
    expect(plan.reasons).toContain('impactTests');
    expect(plan.executionPolicy.policyMode).toMatch(/impact|targeted/);
  });

  it('keeps docs-only verification lightweight', async () => {
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'npm@10.0.0',
        scripts: {
          lint: 'eslint .',
          test: 'vitest',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'docs', 'WORKLOG.md'),
      '# Worklog\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'docs/WORKLOG.md',
      intent: 'update docs',
      taskType: 'simple',
    });

    expect(plan.mode).toBe('docs-only');
    expect(plan.commands).toEqual([]);
    expect(plan.fallbackCommands).toContain('npm run lint');
    expect(plan.reasons).toContain('docsOnly');
    expect(plan.executionPolicy.policyMode).toBe('docs-light');
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(false);
    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(false);
    expect(plan.executionPolicy.requiresHumanConfirmationForBroadOrRisky).toBe(false);
  });

  it('treats direct test-like targets as targeted verification even without .test/.spec suffix', async () => {
    await fs.mkdir(path.join(tmpDir, 'tests', 'pages'), { recursive: true });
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
      path.join(tmpDir, 'tests', 'pages', 'LoginFlow.js'),
      `test('LoginFlow', () => expect(true).toBe(true));\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'tests/pages/LoginFlow.js',
      taskType: 'simple',
    });

    expect(plan.mode).toBe('targeted-tests-first');
    expect(plan.commands).toContain('yarn test tests/pages/LoginFlow.js');
    expect(plan.reasons).toContain('relatedTests');
  });

  it('expands direct test-like targets from a provided contextResult before planning verification', async () => {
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

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'tests/pages/LoginFlow.js',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['tests/pages/LoginFlow.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: [],
        styleFiles: [],
      },
    });

    expect(plan.mode).toBe('targeted-tests-first');
    expect(plan.commands).toContain('yarn test tests/pages/LoginFlow.js');
    expect(plan.reasons).toContain('relatedTests');
  });

  it('skips lockfile fingerprint probes when packageManager is declared in package.json', async () => {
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

    const tracked = new Set(['pnpm-lock.yaml', 'yarn.lock', 'bun.lockb', 'bun.lock', 'package-lock.json']);
    let lockfileStatCount = 0;
    const originalStat = fs.stat.bind(fs);
    vi.spyOn(fs, 'stat').mockImplementation(async (filePath, ...args) => {
      const basename = path.basename(String(filePath ?? ''));
      if (tracked.has(basename)) {
        lockfileStatCount += 1;
      }
      return originalStat(filePath, ...args);
    });

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.packageManager).toBe('yarn');
    expect(lockfileStatCount).toBe(0);
  });

  it('detects bun from bun.lock fingerprint entries', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo-project', scripts: { test: 'vitest' } }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'bun.lock'), '', 'utf8');

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.packageManager).toBe('bun');
    expect(plan.commands).toContain('bun test tests/pages/AdminHome.test.js');
  });

  it('detects bun from bun.lockb fingerprint entries', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo-project', scripts: { test: 'vitest' } }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(tmpDir, 'bun.lockb'), '', 'utf8');

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.packageManager).toBe('bun');
    expect(plan.commands).toContain('bun test tests/pages/AdminHome.test.js');
  });

  it.each([
    ['conservative', true],
    ['balanced', false],
  ])('broad risky verification with no related tests under %s autonomy: confirm=%s (G22)', async (level, confirm) => {
    await fs.mkdir(path.join(tmpDir, 'src/auth'), { recursive: true });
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
      path.join(tmpDir, 'src/auth/tokenStore.js'),
      `export function readToken() { return 'token'; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/auth/tokenStore.js',
      intent: 'review auth token permissions change',
      taskType: 'non-trivial',
      autonomyLevel: level,
    });

    expect(plan.mode).toBe('broader-verification');
    expect(plan.commands).toContain('yarn test');
    // G22: only the owner's conservative opt-in keeps the confirm-first ask; balanced runs the broad check itself.
    expect(plan.executionPolicy.policyMode).toBe(confirm ? 'confirm-then-broad' : 'auto-run-primary');
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(!confirm);
    expect(plan.executionPolicy.shouldAutoRunTargetedVerification).toBe(false);
    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(!confirm);
    expect(plan.executionPolicy.requiresHumanConfirmationForBroadOrRisky).toBe(confirm);
    expect(plan.executionPolicy.reasons).toContain('noRelatedTests');
  });

  it('reuses the same verification plan object for repeated identical inputs in one process', async () => {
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

    const contextResult = {
      taskType: 'simple',
      primaryTargets: ['src/pages/AdminHome.js'],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: ['tests/pages/AdminHome.test.js'],
      styleFiles: [],
    };

    const first = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult,
    });
    const second = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult,
    });

    expect(second).toBe(first);
  });

  it('invalidates the cached verification plan when package scripts change', async () => {
    const packageJsonPath = path.join(tmpDir, 'package.json');
    await fs.writeFile(
      packageJsonPath,
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }, null, 2),
      'utf8',
    );

    const contextResult = {
      taskType: 'simple',
      primaryTargets: ['src/pages/AdminHome.js'],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: ['tests/pages/AdminHome.test.js'],
      styleFiles: [],
    };

    const first = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult,
    });

    await fs.writeFile(
      packageJsonPath,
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

    const second = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult,
    });

    expect(second).not.toBe(first);
    expect(second.fallbackCommands).toContain('yarn typecheck');
  });

  it('conservative autonomy does not auto-run fallbacks and asks before broad risky escalation', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      taskType: 'non-trivial',
      autonomyLevel: 'conservative',
      contextResult: {
        taskType: 'non-trivial',
        primaryTargets: ['src/auth/tokenStore.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: [],
        styleFiles: [],
      },
    });

    expect(plan.executionPolicy.requiresHumanConfirmationForBroadOrRisky).toBe(true);
    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(false);
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(false);
  });

  it.each([['conservative', true], ['balanced', false], ['vibecode', false], ['free-run', false]])('V5-14/G22 routine broad-verification ask under %s autonomy: confirm=%s', async (level, confirm) => {
    await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest', lint: 'eslint .' } }), 'utf8');
    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      taskType: 'non-trivial',
      autonomyLevel: level,
      contextResult: { taskType: 'non-trivial', primaryTargets: ['src/auth/tokenStore.js'], analogFiles: [], sharedAbstractions: [], relatedTests: [], styleFiles: [] },
    });
    expect(plan.executionPolicy.requiresHumanConfirmationForBroadOrRisky).toBe(confirm);
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(!confirm);
  });

  it('free-run autonomy auto-runs fallback verification', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      autonomyLevel: 'free-run',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: ['src/composables/useAuth.js'],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(true);
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(true);
  });

  it('conservative autonomy does not auto-run fallbacks even with shared scope', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
          typecheck: 'tsc --noEmit',
        },
      }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      autonomyLevel: 'conservative',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: ['src/composables/useAuth.js'],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.executionPolicy.shouldEscalateToFallbacks).toBe(true);
    expect(plan.executionPolicy.shouldAutoRunFallbacks).toBe(false);
    expect(plan.executionPolicy.shouldAutoRunPrimaryCommands).toBe(true);
  });

  it('includes autonomyLevel in cache key so different levels produce different plans', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: {
          test: 'vitest',
          lint: 'eslint .',
        },
      }),
      'utf8',
    );

    const contextResult = {
      taskType: 'simple',
      primaryTargets: ['src/pages/AdminHome.js'],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: ['tests/pages/AdminHome.test.js'],
      styleFiles: [],
    };

    const balanced = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult,
      autonomyLevel: 'balanced',
    });

    const conservative = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult,
      autonomyLevel: 'conservative',
    });

    expect(conservative).not.toBe(balanced);
  });

  // SPEC-typed-verdicts §2.5: the plan is honest about what each routed command can
  // prove — test runners mint `test-verified`, lint/typecheck-only `check-only`.
  it('tags routed commands with verdictKind hints', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest', lint: 'eslint .', typecheck: 'tsc --noEmit' },
      }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: ['tests/pages/AdminHome.test.js'],
        styleFiles: [],
      },
    });

    expect(plan.verdictKind['yarn test tests/pages/AdminHome.test.js']).toBe('test-verified');
    expect(plan.verdictKind['yarn lint']).toBe('check-only');
    expect(plan.verdictKind['yarn typecheck']).toBe('check-only');
  });

  it('warns when a runtime-proof lane routes only check-only commands', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { lint: 'eslint .', typecheck: 'tsc --noEmit' },
      }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'src/pages/AdminHome.js',
      taskType: 'non-trivial',
      contextResult: {
        taskType: 'non-trivial',
        primaryTargets: ['src/pages/AdminHome.js'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: [],
        styleFiles: [],
      },
    });

    expect(plan.commands.every((command) => plan.verdictKind[command] === 'check-only')).toBe(true);
    expect(plan.notes.some((note) => note.includes('check-only insufficient for this lane'))).toBe(true);
  });

  it('does not warn on docs-only lanes', async () => {
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { lint: 'eslint .' } }),
      'utf8',
    );

    const plan = await deriveVerificationPlan({
      rootDir: tmpDir,
      targetFile: 'docs/STATUS.md',
      taskType: 'simple',
      contextResult: {
        taskType: 'simple',
        primaryTargets: ['docs/STATUS.md'],
        analogFiles: [],
        sharedAbstractions: [],
        relatedTests: [],
        styleFiles: [],
      },
    });

    expect(plan.notes.some((note) => note.includes('check-only insufficient'))).toBe(false);
  });
});
