// G22 (RC2): split from skillRouterHook.p2.b — under the default balanced autonomy the Claude skill-router hook
// records auto-run-primary (`yarn test`) for a risky target whose only check is broad, instead of ask-user-confirmation.
// Category: hook integration (1 case, per-test tmpDir; the conservative ask stays in skillRouterHook.p2.b).
// @test-size large
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
const PROJECT_ROOT = path.resolve(process.cwd());
const SKILL_ROUTER_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'skill-router.sh',
);
const CACHE_UTILS_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'cache-utils.mjs',
);
const ROUTE_CATALOG_TEMPLATE = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'ukit',
  'index',
  'route-catalog.mjs',
);
let tmpDir;
function runHookSync({ cwd, input, env = {} }) {
  return execFileSync(SKILL_ROUTER_HOOK, [], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
      ...env,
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
  // cache-utils imports its locked/atomic writeJson from the runtime sibling — ship the
  // pair exactly like installs do. token-utils in turn imports async-lock.mjs for its
  // drop journal (TASK-004), so the lock module ships too.
  const runtimeDir = path.join(tmpDir, '.claude', 'ukit', 'runtime');
  await fs.mkdir(runtimeDir, { recursive: true });
  await fs.copyFile(
    path.join(path.dirname(CACHE_UTILS_TEMPLATE), '..', 'runtime', 'token-utils.mjs'),
    path.join(runtimeDir, 'token-utils.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(CACHE_UTILS_TEMPLATE), '..', 'runtime', 'async-lock.mjs'),
    path.join(runtimeDir, 'async-lock.mjs'),
  );
}
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-skill-router-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.claude', 'ukit', 'index'), { recursive: true });
  await fs.copyFile(
    ROUTE_CATALOG_TEMPLATE,
    path.join(tmpDir, '.claude', 'ukit', 'index', 'route-catalog.mjs'),
  );
  await fs.copyFile(
    path.join(path.dirname(ROUTE_CATALOG_TEMPLATE), 'lane-signals.mjs'),
    path.join(tmpDir, '.claude', 'ukit', 'index', 'lane-signals.mjs'),
  );
  // 3.5.1: the previous-context lane ranks through the shared recall engine and its
  // policy/flag siblings in the installed runtime dir — ship them exactly like installs do.
  const runtimeDir = path.join(tmpDir, '.claude', 'ukit', 'runtime');
  await fs.mkdir(runtimeDir, { recursive: true });
  for (const name of ['memory-recall.mjs', 'sensitive-value-scanner.mjs', 'memory-policy.mjs', 'memory-flags.mjs']) {
    await fs.copyFile(path.join(path.dirname(CACHE_UTILS_TEMPLATE), '..', 'runtime', name), path.join(runtimeDir, name));
  }
});
afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});
describe('skill-router hook — G22 autonomy', () => {
it('balanced (default) autonomy runs the broad risky verification itself instead of asking', async () => {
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

    expect(state).not.toHaveProperty('verificationRecommendation');
    expect(state.routeSummary.policyMode).toBe('auto-run-primary');
    expect(state.routeSummary.nextActionType).not.toBe('ask-user-confirmation');
    expect(state.routeSummary.nextActionCommand).toBe('yarn test');
    expect(state.helpers.verificationHelperHint).toBe('verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
    expect(state.routeSummary.primaryCommands).toEqual(['yarn test']);
    expect(state.routeSummary.fallbackCommands).toEqual(['yarn lint']);
  });
});
