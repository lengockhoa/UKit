import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const PROJECT_ROOT = path.resolve(process.cwd());
const REINJECT_CONTEXT_HOOK = path.join(
  PROJECT_ROOT,
  'templates',
  '.claude',
  'hooks',
  'reinject-context.sh',
);

let tmpDir;

function runHookSync(cwd) {
  return execFileSync(REINJECT_CONTEXT_HOOK, [], {
    cwd,
    env: {
      ...process.env,
      CLAUDE_PROJECT_DIR: cwd,
    },
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-reinject-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('reinject-context hook', () => {
  it('reminds the model to auto-activate matching project-local skills', async () => {
    const output = runHookSync(tmpDir);

    expect(output).toContain('Auto-activate matching project-local skills');
  });

  it('surfaces recent skill signals discovered from tool usage', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          activeSkills: [
            { path: '.claude/skills/debugging-toolkit/SKILL.md' },
            { path: '.claude/skills/testing-quality/SKILL.md' },
          ],
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent skill signals');
    expect(output).toContain('.claude/skills/debugging-toolkit/SKILL.md');
    expect(output).toContain('.claude/skills/testing-quality/SKILL.md');
  });

  it('surfaces the compact recent routed lane from shared route summary', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          activeSkills: [
            { path: '.claude/skills/debugging-toolkit/SKILL.md' },
          ],
          routeSummary: {
            line: 'task=simple | targets=src/core/fileOps.js | tests=tests/core/fileOps.test.js | policy=auto-run-targeted | next=yarn test tests/core/fileOps.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).not.toContain('Recent skill signals');
    expect(output).toContain('Recent routed lane');
    expect(output).toContain('src/core/fileOps.js');
    expect(output).toContain('yarn test tests/core/fileOps.test.js');
  });

  it('keeps compact multi-skill hints when a routed lane exists but multiple active skills still matter', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          activeSkills: [
            { path: '.claude/skills/debugging-toolkit/SKILL.md' },
            { path: '.claude/skills/testing-quality/SKILL.md' },
          ],
          routeSummary: {
            line: 'task=simple | policy=auto-run-targeted | next=yarn test tests/core/fileOps.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('Recent skill signals');
    expect(output).toContain('.claude/skills/debugging-toolkit/SKILL.md');
    expect(output).toContain('+1 more');
    expect(output).not.toContain('.claude/skills/testing-quality/SKILL.md');
  });

  it('falls back to a compact legacy route line when routeSummary is missing', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          routingContext: {
            taskType: 'simple',
          },
          contextRecommendation: {
            command: 'node .claude/ukit/index/resolve-context.mjs "Fix writeFileAtomic EACCES" --target "src/core/fileOps.js" --type simple',
            preview: {
              primaryTargets: ['src/core/fileOps.js'],
              relatedTests: ['tests/core/applyPlan.test.js'],
            },
          },
          verificationRecommendation: {
            mode: 'targeted-tests-first',
            commands: ['yarn test tests/core/applyPlan.test.js'],
            executionPolicy: {
              policyMode: 'auto-run-targeted',
              shouldAutoRunPrimaryCommands: true,
              shouldAutoRunFallbacks: false,
            },
          },
          nextAction: {
            type: 'run-primary-verification',
            command: 'yarn test tests/core/applyPlan.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('task=simple');
    expect(output).toContain('tests=tests/core/applyPlan.test.js');
    expect(output).toContain('yarn test tests/core/applyPlan.test.js');
    expect(output).toContain('policy=auto-run-targeted');
  });

  it('surfaces helper hints for confirmation-only lanes from shared route state', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/tokenStore.js | policy=confirm-then-broad | next=ask-user-confirmation | helper=verify-context.mjs target=src/auth/tokenStore.js type=non-trivial',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('next=ask-user-confirmation');
    expect(output).toContain('helper=verify-context.mjs target=src/auth/tokenStore.js type=non-trivial');
  });

  it('surfaces recent delegation hints and keeps index-first ordering explicit after compaction', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          routeSummary: {
            delegateHint: 'bug-debugger',
            nextActionType: 'pull-indexed-context',
            line: 'task=non-trivial | targets=src/core/checkoutWorker.js | delegate=bug-debugger | next=pull-indexed-context | helper=resolve-context.mjs target=src/core/checkoutWorker.js type=non-trivial',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent delegation hint');
    expect(output).toContain('bug-debugger');
    expect(output).toContain('after indexed context');
  });

  it('reconstructs compact routed guidance from structured fields even when routeSummary.line is absent', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          activeSkills: [
            { path: '.claude/skills/debugging-toolkit/SKILL.md' },
          ],
          routingContext: {
            taskType: 'non-trivial',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            delegateHint: 'bug-debugger',
            nextActionType: 'pull-indexed-context',
            nextActionCommand: null,
            helperHint: 'resolve-context.mjs target=src/core/checkoutWorker.js type=non-trivial',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('task=non-trivial');
    expect(output).toContain('policy=confirm-then-broad');
    expect(output).toContain('next=pull-indexed-context');
    expect(output).toContain('helper=resolve-context.mjs target=src/core/checkoutWorker.js type=non-trivial');
    expect(output).not.toContain('targets=src/core/checkoutWorker.js');
    expect(output).not.toContain('tests=');
    expect(output).toContain('Recent delegation hint');
    expect(output).toContain('after indexed context');
  });

  it('prefers explicit structured next-action nulls over stale legacy nextAction payloads', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          routingContext: {
            taskType: 'non-trivial',
          },
          routeSummary: {
            policyMode: 'confirm-then-broad',
            nextActionType: 'pull-indexed-context',
            nextActionCommand: null,
            helperHint: 'resolve-context.mjs target=src/core/checkoutWorker.js type=non-trivial',
          },
          nextAction: {
            type: 'run-primary-verification',
            command: 'yarn test tests/core/checkoutWorker.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('next=pull-indexed-context');
    expect(output).not.toContain('yarn test tests/core/checkoutWorker.test.js');
    expect(output).toContain('helper=resolve-context.mjs target=src/core/checkoutWorker.js type=non-trivial');
  });

  it('does not resurrect stale routeSummary line policy/next/helper/delegate when structured fields explicitly clear them', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          routingContext: {
            taskType: 'non-trivial',
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/core/checkoutWorker.js | delegate=bug-debugger | policy=auto-run-targeted | next=yarn test tests/core/checkoutWorker.test.js | helper=verify-context.mjs target=src/core/checkoutWorker.js type=non-trivial',
            policyMode: null,
            delegateHint: null,
            nextActionType: null,
            nextActionCommand: null,
            helperHint: null,
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('task=non-trivial');
    expect(output).toContain('targets=src/core/checkoutWorker.js');
    expect(output).not.toContain('policy=auto-run-targeted');
    expect(output).not.toContain('yarn test tests/core/checkoutWorker.test.js');
    expect(output).not.toContain('helper=verify-context.mjs target=src/core/checkoutWorker.js type=non-trivial');
    expect(output).not.toContain('Recent delegation hint');
  });
});
