import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import { closeSync, openSync, readFileSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFile, execFileSync, spawn, spawnSync } from 'node:child_process';
import { promisify } from 'node:util';
import { evaluateAutoAllowBash } from '../../template_project/.claude/ukit/runtime/auto-allow-bash-core.mjs';
import { evaluateVerificationGuard } from '../../template_project/.claude/ukit/runtime/verification-guard-core.mjs';

const execFileAsync = promisify(execFile);

const PROJECT_ROOT = path.resolve(process.cwd());
const AUTO_ALLOW_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'auto-allow-bash.mjs');
const AUTO_PRUNE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'auto-prune-bash.sh');
const VERIFICATION_GUARD_HOOK = path.join(PROJECT_ROOT, 'tests', 'helpers', 'hook-cli', 'verification-guard.mjs');
const RESET_SCRIPT = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'index', 'reset-auto-permissions.mjs');

const RUNTIME_DIR = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
let tmpDir;
// Bulk cases call the hook cores in-process (same functions the CLI entries run); calls marked `{ boundary: true }`
// (<=2 per hook) still go through the real CLI process, stdio and exit code.
async function inProcess(scriptPath, { env, input }) {
  const root = env?.CLAUDE_PROJECT_DIR || process.cwd();
  let payload = {};
  try { payload = JSON.parse(input || '{}'); } catch {}
  const deadlineMs = Number.parseInt(env?.UKIT_HOOK_DEADLINE_MS || '', 10) || (scriptPath === AUTO_ALLOW_HOOK ? 8000 : 3000);
  if (scriptPath === AUTO_ALLOW_HOOK) {
    return { status: 0, stdout: await evaluateAutoAllowBash({ payload, projectRoot: root, env, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
  }
  return { status: 0, stdout: await evaluateVerificationGuard({ payload, projectRoot: root, runtimeDir: RUNTIME_DIR, deadlineMs }), stderr: '' };
}


async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, 'utf8'));
}

async function runHookSync(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) { await inProcess(scriptPath, { env, input }); return; }
  execFileSync(scriptPath, [], {
    cwd,
    env,
    input,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

async function runHookResult(scriptPath, { cwd, env, input = '', boundary = false }) {
  if (!boundary && (scriptPath === AUTO_ALLOW_HOOK || scriptPath === VERIFICATION_GUARD_HOOK)) return inProcess(scriptPath, { env, input });
  try {
    const stdout = execFileSync(scriptPath, [], {
      cwd,
      env,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    return {
      status: 0,
      stdout,
      stderr: '',
    };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
    };
  }
}

// TASK-015 fix round 1 (R4.5 review): a stalled project filesystem is modelled by
// making hook-authored SYNCHRONOUS fs calls busy-wait. A blocking call cannot be
// preempted by the hook's unref'd self-deadline timer because the loop never
// turns; the awaited fs/promises equivalents are untouched and stay fast. The
// preload deliberately excludes Node's own module loader (its readFileSync is a
// platform property, not a hook decision), so only hook source is slowed.
//
// The test-side kill bound turns a starved hook into a failed assertion instead
// of a stuck suite. A preload is required because the sync calls the finding
// names are indistinguishable from the async ones by signature alone.
const STALL_KILL_MS = 8000;
const SLOW_FS_PRELOAD = path.join(PROJECT_ROOT, 'tests', 'hooks', 'fixtures', 'slow-sync-fs-preload.cjs');

function runHookBounded(scriptPath, { args = [], cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
  const startedAt = Date.now();
  try {
    const stdout = execFileSync(scriptPath, args, {
      cwd,
      env,
      input,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      timeout: timeoutMs,
      killSignal: 'SIGKILL',
    });

    return { status: 0, stdout, stderr: '', elapsedMs: Date.now() - startedAt, timedOut: false };
  } catch (error) {
    return {
      status: Number(error.status ?? error.code ?? 1),
      stdout: error.stdout?.toString?.() ?? '',
      stderr: error.stderr?.toString?.() ?? '',
      elapsedMs: Date.now() - startedAt,
      timedOut: error.code === 'ETIMEDOUT' || error.signal === 'SIGKILL',
    };
  }
}

async function runInlineNodeBounded(program, { cwd, env, input = '', timeoutMs = STALL_KILL_MS }) {
  const inputFile = path.join(cwd, 'hook-input.json');
  await fs.writeFile(inputFile, input, 'utf8');
  return runHookBounded(process.execPath, {
    args: [program],
    cwd,
    env: {
      ...env,
      INPUT_FILE: inputFile,
      PROJECT_ROOT: cwd,
    },
    timeoutMs,
  });
}

// The guard logic lives in the runtime core module (CLI entry: INPUT_FILE + PROJECT_ROOT env).
const VERIFICATION_NODE_PROGRAM = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'verification-guard-core.mjs');

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-auto-perm-'));
  await fs.mkdir(path.join(tmpDir, '.claude'), { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('verification-guard hook', () => {
  it('allows the routed targeted primary command immediately and records progress', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-0',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
              'yarn lint',
            ],
            nextActionType: 'run-primary-verification',
            nextActionCommand: 'yarn test tests/pages/AdminHome.test.js',
            helperHint: 'verify-context.mjs target=src/pages/AdminHome.js type=simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });

    expect(result.status).toBe(0);

    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test tests/pages/AdminHome.test.js');
  });

  it('advises before broad fallback verification until targeted commands were attempted first', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1',
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "fix AdminHome" --target "src/pages/AdminHome.js"',
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint', 'yarn typecheck'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: true,
              shouldAutoRunFallbacks: true,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test',
                'yarn lint',
                'yarn typecheck',
              ],
              reasons: ['relatedTests', 'sharedScope'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('yarn test tests/pages/AdminHome.test.js');
  });

  it('stays advisory even when a stale UKIT_VERIFICATION_GUARD_ENFORCE=1 is inherited', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        fingerprint: 'stale-enforce',
        routeSummary: {
          policyMode: 'auto-run-targeted',
          primaryCommands: ['yarn test tests/unit/example.test.js'],
        },
      }),
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      boundary: true, // boundary: the inherited env var must reach the real hook process
      cwd: tmpDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: tmpDir, UKIT_VERIFICATION_GUARD_ENFORCE: '1' },
      input: JSON.stringify({ tool_input: { command: 'yarn test' } }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
  });

  it('compacts long targeted-first guard messages so they keep the first commands without dumping the full lane', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1-long',
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "fix AdminHome" --target "src/pages/AdminHome.js" --type simple',
            commands: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test tests/pages/AdminHome.a11y.test.js',
              'yarn test tests/pages/AdminHome.visual.test.js',
            ],
            fallbackCommands: ['yarn test', 'yarn lint', 'yarn typecheck'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: true,
              shouldAutoRunFallbacks: true,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test tests/pages/AdminHome.a11y.test.js',
                'yarn test tests/pages/AdminHome.visual.test.js',
                'yarn test',
                'yarn lint',
                'yarn typecheck',
              ],
              reasons: ['relatedTests', 'sharedScope'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('yarn test tests/pages/AdminHome.test.js | yarn test tests/pages/AdminHome.a11y.test.js | +1 more');
    expect(result.stdout).not.toContain('yarn test tests/pages/AdminHome.visual.test.js');
  });

  it('can enforce verification order from compact routeSummary state without the verbose recommendation payload', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1b',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint', 'yarn typecheck'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
              'yarn lint',
              'yarn typecheck',
            ],
            helperHint: 'verify-context.mjs target=src/pages/AdminHome.js type=simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('verify-context.mjs target=src/pages/AdminHome.js type=simple');
  });

  it('prefers the current recommendation helper over stale legacy nextAction helper text', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-1c',
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "fix AdminHome" --target "src/pages/AdminHome.js" --type simple',
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test',
                'yarn lint',
              ],
            },
          },
          nextAction: {
            type: 'run-primary-verification',
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "old stale helper" --target "src/legacy/OldAdminHome.js" --type simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Run targeted verification first');
    expect(result.stdout).toContain('verify-context.mjs target=src/pages/AdminHome.js type=simple');
    expect(result.stdout).not.toContain('src/legacy/OldAdminHome.js');
  });

  it('allows broader fallback verification after targeted commands were already attempted', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2',
          verificationRecommendation: {
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test', 'yarn lint'],
            executionPolicy: {
              policyMode: 'auto-run-targeted-then-fallback',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: true,
              shouldAutoRunFallbacks: true,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn test',
                'yarn lint',
              ],
              reasons: ['relatedTests', 'sharedScope'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2',
          attemptedCommands: ['yarn test tests/pages/AdminHome.test.js'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);

    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test');
  });

  it('compacts long preferred-order guard messages after targeted verification was already attempted', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2-long',
          verificationRecommendation: {
            commands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn lint', 'yarn typecheck', 'yarn test'],
            executionPolicy: {
              policyMode: 'auto-run-targeted',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunTargetedVerification: true,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: false,
              preferredOrder: [
                'yarn test tests/pages/AdminHome.test.js',
                'yarn lint',
                'yarn typecheck',
                'yarn test',
              ],
              reasons: ['relatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-2-long',
          attemptedCommands: ['yarn test tests/pages/AdminHome.test.js'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn lint' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Broader verification is not the default');
    expect(result.stdout).toContain('Preferred order: yarn test tests/pages/AdminHome.test.js -> yarn lint -> +2 more');
    expect(result.stdout).not.toContain('-> yarn typecheck -> yarn test');
  });

  it('advises before broad verification that requires explicit user confirmation', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-3',
          routingContext: {
            lastExplicitUserPromptText: 'review auth token permission flow',
          },
          verificationRecommendation: {
            helperCommand: 'node .claude/ukit/index/verify-context.mjs "review auth token permission flow" --target "src/auth/tokenStore.js" --type non-trivial',
            commands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            executionPolicy: {
              policyMode: 'confirm-then-broad',
              shouldAutoRunPrimaryCommands: false,
              shouldAutoRunTargetedVerification: false,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: true,
              preferredOrder: ['yarn test', 'yarn lint'],
              reasons: ['riskySkillOrTask', 'noRelatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('ADVISORY: Ask the user before broad verification');
  });

  it('allows broad verification when the user explicitly requested the full suite', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-4',
          routingContext: {
            lastExplicitUserPromptText: 'run the full test suite after this auth change',
          },
          verificationRecommendation: {
            commands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            executionPolicy: {
              policyMode: 'confirm-then-broad',
              shouldAutoRunPrimaryCommands: false,
              shouldAutoRunTargetedVerification: false,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: true,
              preferredOrder: ['yarn test', 'yarn lint'],
              reasons: ['riskySkillOrTask', 'noRelatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows broad verification when the user explicitly requested the full suite in Vietnamese', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-4-vn',
          routingContext: {
            lastExplicitUserPromptText: 'chạy full test suite giúp tôi sau khi sửa auth này',
          },
          verificationRecommendation: {
            commands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            executionPolicy: {
              policyMode: 'confirm-then-broad',
              shouldAutoRunPrimaryCommands: false,
              shouldAutoRunTargetedVerification: false,
              shouldEscalateToFallbacks: false,
              shouldAutoRunFallbacks: false,
              requiresHumanConfirmationForBroadOrRisky: true,
              preferredOrder: ['yarn test', 'yarn lint'],
              reasons: ['riskySkillOrTask', 'noRelatedTests'],
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows broad verification when Vietnamese plan execution wording explicitly asks for the full PRD plan', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-4-vn-prd',
          routingContext: {
            lastExplicitUserPromptText: 'chạy full luôn cả PRD plan rồi verify giúp tôi',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows broad verification when a later route overwrote prompt text but recent route cache preserved broad consent', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          requestKey: 'route-current',
          fingerprint: 'verify-plan-4-vn-prd-overwritten',
          routingContext: {
            lastExplicitUserPromptText: 'fix hook guard wording',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'),
      JSON.stringify(
        {
          entries: [
            {
              requestKey: 'route-current',
              updatedAt: Date.now(),
              routingContext: {
                lastExplicitUserPromptText: 'fix hook guard wording',
              },
            },
            {
              requestKey: 'route-previous',
              updatedAt: Date.now(),
              routingContext: {
                lastExplicitUserPromptText: 'chạy full luôn cả PRD plan rồi verify giúp tôi',
              },
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('keeps targeted verification progress when route fingerprint changes between hook calls', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-new-fingerprint',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
            ],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-old-fingerprint',
          updatedAt: Date.now(),
          attemptedCommands: ['yarn test tests/pages/AdminHome.test.js'],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows confirm-then-broad when a recent targeted route lane was already completed', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          requestKey: 'route-current-confirm',
          fingerprint: 'verify-plan-current-confirm',
          routingContext: {
            lastExplicitUserPromptText: 'continue implementation',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'route-cache.json'),
      JSON.stringify(
        {
          entries: [
            {
              requestKey: 'route-current-confirm',
              updatedAt: Date.now(),
              routeSummary: {
                policyMode: 'confirm-then-broad',
                primaryCommands: ['yarn test'],
                fallbackCommands: ['yarn lint'],
              },
            },
            {
              requestKey: 'route-previous-targeted',
              updatedAt: Date.now(),
              routeSummary: {
                policyMode: 'auto-run-targeted-then-fallback',
                primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
                fallbackCommands: ['yarn test'],
              },
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-previous-targeted',
          updatedAt: Date.now(),
          recentAttempts: [
            {
              command: 'yarn test tests/pages/AdminHome.test.js',
              ts: Date.now(),
            },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test' },
      }),
    });

    expect(result.status).toBe(0);
  });

  it('allows a different targeted test when related-file work moves beyond the originally routed primary command', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-related-file-target',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: [
              'yarn test tests/pages/AdminHome.test.js',
              'yarn test',
            ],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.related.test.js' },
      }),
    });

    expect(result.status).toBe(0);

    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test tests/pages/AdminHome.related.test.js');
  });

  it('allows targeted tests under confirm-then-broad because only broad verification needs confirmation', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-confirm-targeted',
          routingContext: {
            lastExplicitUserPromptText: 'continue related implementation',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            primaryCommands: ['yarn test'],
            fallbackCommands: ['yarn lint'],
            preferredOrder: ['yarn test', 'yarn lint'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.related.test.js' },
      }),
    });

    expect(result.status).toBe(0);
  });

  // TASK-015: the progress lock used to be a synchronous Atomics.wait backoff
  // loop. While blocked there, the unref'd 3s self-deadline timer could never
  // fire, so a contended lock hung the hook past its own deadline (up to the
  // 5s fail-open bound). The lock must poll asynchronously so the event loop
  // stays live and the deadline can preempt it.
  it('keeps the event loop live under a contended lock so the self-deadline still fires', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-lock-contended',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    // Live foreign owner (this vitest process) holds the lock: no takeover is
    // possible, so the guard must wait — asynchronously, under the deadline.
    const lockPath = path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock');
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'external-live-owner', ts: Date.now() }),
      'utf8',
    );

    const startedAt = Date.now();
    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      boundary: true, // boundary: a live FOREIGN lock owner and the self-deadline need a real separate process
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '3000',
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });
    const elapsedMs = Date.now() - startedAt;

    expect(result.status).toBe(0);
    expect(elapsedMs).toBeLessThan(
      4500,
      `contended lock must not hold the hook past its 3s self-deadline (took ${elapsedMs}ms)`,
    );
  }, 15000);

  it('takes over a stale lock owned by a dead process and still persists the attempt', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-lock-stale',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    const exited = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
    const lockPath = path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock');
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: exited.pid, token: 'dead-owner', ts: Date.now() - 60000 }),
      'utf8',
    );
    const stale = new Date(Date.now() - 30000);
    await fs.utimes(lockPath, stale, stale);

    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });

    expect(result.status).toBe(0);
    const progress = await readJson(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'));
    expect(progress.attemptedCommands).toContain('yarn test tests/pages/AdminHome.test.js');
  });

  it('gives up at the short slice on a live-owner lock and skips the unlocked persist (TASK-028 fail-closed)', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-lock-failopen',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    // Live owner + generous deadline: the acquisition budget (remaining hook deadline
    // minus a cleanup reserve, capped at a short slice) must end the wait far below
    // the deadline, and the guard must NOT persist the attempt unlocked — the next
    // uncontended run re-records it instead.
    const lockPath = path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json.lock');
    await fs.mkdir(lockPath, { recursive: true });
    await fs.writeFile(
      path.join(lockPath, 'owner'),
      JSON.stringify({ pid: process.pid, token: 'external-live-owner', ts: Date.now() }),
      'utf8',
    );

    const startedAt = Date.now();
    const result = await runHookResult(VERIFICATION_GUARD_HOOK, {
      boundary: true, // boundary: a live FOREIGN lock owner needs a real separate process
      cwd: tmpDir,
      env: {
        ...process.env,
        CLAUDE_PROJECT_DIR: tmpDir,
        UKIT_HOOK_DEADLINE_MS: '12000',
      },
      input: JSON.stringify({
        tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' },
      }),
    });
    const elapsedMs = Date.now() - startedAt;

    expect(result.status).toBe(0);
    expect(elapsedMs).toBeLessThan(4500, 'wait must end at the short configured slice, not hang or ride out the deadline');
    // No unlocked write: the progress file was never created behind the live owner's back.
    await expect(
      fs.access(path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json')),
    ).rejects.toThrow();
    expect(await readJson(path.join(lockPath, 'owner'))).toEqual({
      pid: process.pid,
      token: 'external-live-owner',
      ts: expect.any(Number),
    });
  }, 15000);

  // TASK-015 fix round 1 (R4.5 review): removing execFileSync/Atomics.wait was not
  // enough. The payload/state reads and the progress-file mutation still ran
  // through the SYNCHRONOUS fs API, which parks the event loop for as long as the
  // underlying syscall takes — the unref'd watchdog then cannot fire, so a stalled
  // project filesystem reintroduces the exact C19 hang class. These regressions
  // slow every hook-authored sync fs call and assert the hook still ends inside a
  // bound derived from its own self-deadline.
  const slowSyncEnv = (extra = {}) => ({
    ...process.env,
    CLAUDE_PROJECT_DIR: tmpDir,
    NODE_OPTIONS: `--require ${SLOW_FS_PRELOAD}`,
    SLOW_SYNC_FS_MS: '6000',
    SLOW_SYNC_FS_ROOT: tmpDir,
    ...extra,
  });

  it('preload really blocks hook-authored sync fs calls (fixture self-check)', async () => {
    const probe = path.join(tmpDir, 'probe.cjs');
    await fs.writeFile(
      probe,
      [
        "const fs = require('fs');",
        `fs.writeFileSync(${JSON.stringify(path.join(tmpDir, 'unused.marker'))}, 'x');`,
        "process.stdout.write('done');",
        '',
      ].join('\n'),
    );
    const startedAt = Date.now();
    const result = runHookBounded(process.execPath, {
      args: [probe],
      cwd: tmpDir,
      env: {
        ...process.env,
        NODE_OPTIONS: `--require ${SLOW_FS_PRELOAD}`,
        SLOW_SYNC_FS_MS: '6000',
        SLOW_SYNC_FS_ROOT: tmpDir,
      },
      input: '',
      timeoutMs: 1200,
    });
    // The probe's own writeFileSync is slowed past the 1.2s bound: if it ever
    // returns quickly the model is wrong and the assertions below prove nothing.
    expect(result.timedOut, 'the slow-sync-fs preload must actually block sync fs calls').toBe(true);
    expect(Date.now() - startedAt).toBeGreaterThanOrEqual(1000);
  }, 20000);

  it('fires the self-deadline while the state-file read is stalled on the project filesystem', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-state-stall',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const result = await runInlineNodeBounded(VERIFICATION_NODE_PROGRAM, {
      cwd: tmpDir,
      env: slowSyncEnv({ UKIT_HOOK_DEADLINE_MS: '2000' }),
      input: JSON.stringify({ tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' } }),
    });

    expect(result.timedOut, 'hook never exited — the test-side SIGKILL bound caught it').toBe(false);
    expect(result.status).toBe(0);
    expect(result.elapsedMs).toBeLessThan(
      3500,
      `a stalled state read must not outlive the 2s self-deadline (took ${result.elapsedMs}ms) — `
        + 'a synchronous read parks the event loop so the watchdog can never fire',
    );
  }, 25000);

  it('fires the self-deadline while the progress-file mutation is stalled under the lock', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          fingerprint: 'verify-plan-write-stall',
          routeSummary: {
            policyMode: 'auto-run-targeted-then-fallback',
            primaryCommands: ['yarn test tests/pages/AdminHome.test.js'],
            fallbackCommands: ['yarn test'],
            preferredOrder: ['yarn test tests/pages/AdminHome.test.js', 'yarn test'],
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );
    // A pre-existing progress file makes the lock acquire succeed and the
    // persist path run, so the sync mutation is what a stalled filesystem blocks.
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'verification-progress.json'),
      JSON.stringify({ fingerprint: 'verify-plan-write-stall', updatedAt: Date.now(), attemptedCommands: [] }) + '\n',
      'utf8',
    );

    const result = await runInlineNodeBounded(VERIFICATION_NODE_PROGRAM, {
      cwd: tmpDir,
      env: slowSyncEnv({ UKIT_HOOK_DEADLINE_MS: '2000' }),
      input: JSON.stringify({ tool_input: { command: 'yarn test tests/pages/AdminHome.test.js' } }),
    });

    expect(result.timedOut, 'hook never exited — the test-side SIGKILL bound caught it').toBe(false);
    expect(result.status).toBe(0);
    expect(result.elapsedMs).toBeLessThan(
      3500,
      `a stalled progress mutation must not outlive the 2s self-deadline (took ${result.elapsedMs}ms) — `
        + 'synchronous read/write/rename park the event loop so the watchdog can never fire',
    );
  }, 25000);
});
