import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'templates',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const CACHE_UTILS_TEMPLATE = path.join(
  PROJECT_ROOT,
  'templates',
  '.claude',
  'ukit',
  'index',
  'cache-utils.mjs',
);

let tmpDir;

function runHookSync({ cwd, input }) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
    },
    input: JSON.stringify(input),
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function createSkill(skillName) {
  const skillDir = path.join(tmpDir, '.claude', 'skills', skillName);
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), `# ${skillName}\n`, 'utf8');
}

async function createIndexCoreStub(contents) {
  const libDir = path.join(tmpDir, '.claude', 'ukit', 'index', 'lib');
  const indexDir = path.join(tmpDir, '.claude', 'ukit', 'index');
  await fs.mkdir(libDir, { recursive: true });
  await fs.writeFile(path.join(libDir, 'index-core.mjs'), contents, 'utf8');
  await fs.copyFile(CACHE_UTILS_TEMPLATE, path.join(indexDir, 'cache-utils.mjs'));
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-router-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('skill-router hook', () => {
  it('routes prompt signals to the smallest matching installed skill set', async () => {
    await createSkill('code-review');
    await createSkill('discover-security');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Review this auth token validation change for regressions',
      },
    });

    expect(output).toContain('.claude/skills/code-review/SKILL.md');
    expect(output).toContain('.claude/skills/discover-security/SKILL.md');
  });

  it('routes tool signals from triage commands to debugging-toolkit', async () => {
    await createSkill('debugging-toolkit');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        tool_input: {
          command: 'node .claude/ukit/index/triage.mjs "writeFileAtomic EACCES"',
        },
      },
    });

    expect(output).toContain('.claude/skills/debugging-toolkit/SKILL.md');
  });

  it('routes edit signals on docs files to docs-quality', async () => {
    await createSkill('docs-quality');

    const output = runHookSync({
      cwd: tmpDir,
      input: {
        tool_input: {
          file_path: 'docs/WORKLOG.md',
        },
      },
    });

    expect(output).toContain('.claude/skills/docs-quality/SKILL.md');
  });

  it('suppresses duplicate output for the same routed skills', async () => {
    await createSkill('testing-quality');

    const first = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Write a targeted test for this failing spec',
      },
    });
    const second = runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Write a targeted test for this failing spec',
      },
    });

    expect(first).toContain('.claude/skills/testing-quality/SKILL.md');
    expect(second.trim()).toBe('');
  });

  it('reuses the recent same-input route snapshot without recomputing indexed context', async () => {
    await createSkill('debugging-toolkit');
    const counterPath = path.join(tmpDir, 'resolve-count.txt');
    await createIndexCoreStub(`
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(counterPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: ['tests/core/fileOps.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/fileOps.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    expect(await fs.readFile(counterPath, 'utf8')).toBe('1');

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );
    expect(state.requestKey).toBeTruthy();
  });

  it('reuses a recent non-last routed snapshot from cache when the same task returns later', async () => {
    await createSkill('debugging-toolkit');
    const counterPath = path.join(tmpDir, 'resolve-lru-count.txt');
    await createIndexCoreStub(`
import fs from 'node:fs/promises';

export async function resolveContext({ targetFile, taskType }) {
  let count = 0;
  try {
    count = Number.parseInt(await fs.readFile(${JSON.stringify(counterPath)}, 'utf8'), 10) || 0;
  } catch {}
  await fs.writeFile(${JSON.stringify(counterPath)}, String(count + 1), 'utf8');
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [targetFile === 'src/core/applyPlan.js' ? 'tests/core/applyPlan.test.js' : 'tests/core/fileOps.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [{ filePath: targetFile === 'src/core/applyPlan.js' ? 'tests/core/applyPlan.test.js' : 'tests/core/fileOps.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this applyPlan bug',
        tool_input: {
          file_path: 'src/core/applyPlan.js',
        },
      },
    });
    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    expect(await fs.readFile(counterPath, 'utf8')).toBe('2');

    const routeCache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'), 'utf8'),
    );
    expect(Array.isArray(routeCache.entries)).toBe(true);
    expect(routeCache.entries).toHaveLength(2);
  });

  it('stores a resolve-context recommendation when index helpers are available', async () => {
    await createSkill('debugging-toolkit');
    await createIndexCoreStub(`
export async function resolveContext({ intent, targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: ['src/core/applyPlan.js'],
    sharedAbstractions: [],
    relatedTests: ['tests/core/applyPlan.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [{ filePath: 'src/core/applyPlan.js', reason: 'analog match' }],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/applyPlan.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this writeFileAtomic EACCES bug',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    const rawState = await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8');
    const state = JSON.parse(rawState);

    expect(state.helpers.contextCommand).toContain('node .claude/ukit/index/resolve-context.mjs');
    expect(state.helpers.contextCommand).toContain('Fix this writeFileAtomic EACCES bug');
    expect(state.helpers.contextCommand).toContain('--target "src/core/fileOps.js"');
    expect(state).not.toHaveProperty('contextRecommendation');
    expect(state.activeSkills[0]).not.toHaveProperty('reasons');
    expect(state.activeSkills[0]).not.toHaveProperty('score');
    expect(state.routeSummary.line).toContain('targets=src/core/fileOps.js');
    expect(state.routeSummary.line).toContain('tests=tests/core/applyPlan.test.js');
    expect(state.routeSummary.primaryTargets).toContain('src/core/fileOps.js');
    expect(state.routeSummary.relatedTests).toContain('tests/core/applyPlan.test.js');
    expect(state.routeSummary).not.toHaveProperty('nextAction');
    expect(rawState).not.toContain('\n  "');
  });

  it('stores a verification recommendation aligned to related tests and risky skill context', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('testing-quality');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'simple',
    contextBudget: { minFiles: 2, maxFiles: 5, taskType: taskType ?? 'simple' },
    primaryTargets: [targetFile || 'src/core/fileOps.js'],
    analogFiles: ['src/core/applyPlan.js'],
    sharedAbstractions: [],
    relatedTests: ['tests/core/applyPlan.test.js'],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/core/fileOps.js', reason: 'explicit target' }],
      analogFiles: [{ filePath: 'src/core/applyPlan.js', reason: 'analog match' }],
      sharedAbstractions: [],
      relatedTests: [{ filePath: 'tests/core/applyPlan.test.js', reason: 'test linked' }],
      styleFiles: [],
    },
  };
}
`);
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

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Fix this failing writeFileAtomic bug and add coverage',
        tool_input: {
          file_path: 'src/core/fileOps.js',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.helpers.verificationHelperCommand).toContain('node .claude/ukit/index/verify-context.mjs');
    expect(state).not.toHaveProperty('verificationRecommendation');
    expect(state.nextAction.type).toBe('run-primary-verification');
    expect(state.nextAction.command).toBe('yarn test tests/core/applyPlan.test.js');
    expect(state.nextAction).not.toHaveProperty('reason');
    expect(state.nextAction).not.toHaveProperty('followUpCommands');
    expect(state.routeSummary.nextActionType).toBe('run-primary-verification');
    expect(state.routeSummary.nextActionCommand).toBe('yarn test tests/core/applyPlan.test.js');
    expect(state.routeSummary.line).toContain('policy=auto-run-targeted');
    expect(state.routeSummary.primaryCommands).toEqual(['yarn test tests/core/applyPlan.test.js']);
    expect(state.routeSummary.fallbackCommands).toEqual(['yarn lint', 'yarn typecheck']);
  });

  it('preserves the last explicit user prompt across later tool-only rerouting', async () => {
    await createSkill('testing-quality');

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Run the full test suite after this auth change',
      },
    });

    runHookSync({
      cwd: tmpDir,
      input: {
        tool_input: {
          command: 'yarn test',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.routingContext.lastExplicitUserPromptText).toBe(
      'Run the full test suite after this auth change',
    );
  });

  it('marks broad risky verification for confirmation when there are no related tests', async () => {
    await createSkill('discover-security');
    await createIndexCoreStub(`
export async function resolveContext({ targetFile, taskType }) {
  return {
    taskType: taskType ?? 'non-trivial',
    contextBudget: { minFiles: 4, maxFiles: 8, taskType: taskType ?? 'non-trivial' },
    primaryTargets: [targetFile || 'src/auth/tokenStore.js'],
    analogFiles: [],
    sharedAbstractions: [],
    relatedTests: [],
    styleFiles: [],
    explanations: {
      primaryTargets: [{ filePath: targetFile || 'src/auth/tokenStore.js', reason: 'explicit target' }],
      analogFiles: [],
      sharedAbstractions: [],
      relatedTests: [],
      styleFiles: [],
    },
  };
}
`);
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

    runHookSync({
      cwd: tmpDir,
      input: {
        prompt: 'Review auth token permission flow',
        tool_input: {
          file_path: 'src/auth/tokenStore.js',
        },
      },
    });

    const state = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'),
    );

    expect(state.helpers.verificationHelperCommand).toContain('node .claude/ukit/index/verify-context.mjs');
    expect(state).not.toHaveProperty('verificationRecommendation');
    expect(state.routeSummary.helperHint).toBe('verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
    expect(state.routeSummary.line).toContain('next=ask-user-confirmation');
    expect(state.routeSummary.primaryCommands).toEqual(['yarn test']);
    expect(state.routeSummary.fallbackCommands).toEqual(['yarn lint']);
  });
});
