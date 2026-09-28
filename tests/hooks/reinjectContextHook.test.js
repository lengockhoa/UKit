import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import {
  RESUMABLE_RUN_SCHEMA_VERSION,
  writeResumableRun,
  resumableRunSourceFingerprint,
} from '../../template_project/.claude/ukit/runtime/resumable-run.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const REINJECT_CONTEXT_HOOK = path.join(
  PROJECT_ROOT,
  'template_project',
  '.claude',
  'hooks',
  'reinject-context.sh',
);

let tmpDir;

function runHookSync(cwd, extraEnv = {}, input = '') {
  return execFileSync(REINJECT_CONTEXT_HOOK, [], {
    cwd,
    input,
    env: {
      ...process.env,
      ...extraEnv,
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

  it('prefers one compact current-lane guidance line instead of listing all task lanes', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'simple',
            promptText: 'Fix writeFileAtomic EACCES bug',
            lastExplicitUserPromptText: 'Fix writeFileAtomic EACCES bug',
          },
          routeSummary: {
            line: 'task=simple | targets=src/core/fileOps.js | next=pull-indexed-context | helper=resolve-context.mjs target=src/core/fileOps.js type=simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Current lane: simple');
    expect(output).toContain('docs/MEMORY.md');
    expect(output).toContain('context resolver');
    expect(output).not.toContain('Trivial: act directly; no doc reads.');
    expect(output).not.toContain('Non-trivial: read docs/MEMORY.md + docs/PROJECT.md + docs/CODE_MAP.md.');
  });

  it('preserves the current approach-selector lane and completion debt from shared route state', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            executionMode: 'shared-edit',
            promptText: 'Update the shared hook safely',
            lastExplicitUserPromptText: 'Update the shared hook safely',
          },
          routeSummary: {
            line: 'task=non-trivial | targets=.claude/hooks/skill-router.sh',
            executionMode: 'shared-edit',
            approachSelector: {
              executionMode: 'shared-edit',
              riskLevel: 'shared',
              contextPolicy: 'bounded-with-related-tests',
              verificationPolicy: 'targeted-then-widen-on-risk',
              completionRule: 'require-write-and-verification',
            },
            executionContract: {
              verificationPolicy: 'targeted-then-widen-on-risk',
              completionRule: 'require-write-and-verification',
            },
            completionState: {
              claimAllowed: false,
              missingEvidence: ['write-evidence', 'verification-evidence'],
              reason: 'implement request has not produced an edit yet',
            },
            continuationState: {
              required: true,
              reasons: ['missing-write-evidence', 'missing-verification-evidence'],
              doneLanguageBlocked: true,
              stopAllowedOnlyFor: ['real-blocker'],
              nextMilestone: 'produce-write-evidence',
              repeatCount: 2,
              stuckRisk: 'elevated',
              rescueMode: 'finish-write-before-more-analysis',
              wideningBlocked: true,
              milestonePriority: 'execute-current-milestone',
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Current approach: shared-edit | risk=shared | context=bounded-with-related-tests | verify=targeted-then-widen-on-risk');
    expect(output).toContain('Completion debt: write-evidence, verification-evidence | gate=require-write-and-verification');
    expect(output).toContain('Continuation required: yes | reasons=missing-write-evidence, missing-verification-evidence');
    expect(output).toContain('while completion debt remains, do not end with done/applied/fixed language');
    expect(output).toContain('Execution rule: execute the next safe milestone first');
    expect(output).toContain('Stuck-lane rescue: active | repeats=2 | risk=elevated | mode=finish-write-before-more-analysis');
    expect(output).toContain('Rescue rule: do not widen reads yet');
    expect(output).toContain('If one safe path is clear, execute it');
  });

  it('surfaces the anti-stop continue rule when routed work is still waiting on indexed context', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: false },
        tokenPipeline: { inputCompression: false, outputCompression: false, promptCache: false },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 320 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'simple',
            promptText: 'Fix writeFileAtomic EACCES bug',
            lastExplicitUserPromptText: 'Fix writeFileAtomic EACCES bug',
          },
          routeSummary: {
            nextActionType: 'pull-indexed-context',
            line: 'task=simple | targets=src/core/fileOps.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Continuation required: yes | reasons=pending-bounded-context');
    expect(output).toContain('pull-indexed-context is an internal continuation step');
  });

  it('surfaces recent skill signals discovered from tool usage', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          activeSkills: [
            { id: 'debugging-toolkit' },
            { id: 'testing-quality' },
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

  it('reuses compact shared previous context from route state before scanning memory', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            promptText: 'Implement PostgreSQL authentication flow',
            lastExplicitUserPromptText: 'Implement PostgreSQL authentication flow',
          },
          previousContext: {
            line: '[project] Demo Project — decisions: Use PostgreSQL — rules: quality first | [session] Implement authentication flow — outcome: done — actions: added login endpoint — next: add refresh token flow',
            selectedIds: ['project:demo-project', 'session:auth-flow'],
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Previous context');
    expect(output).toContain('Use PostgreSQL');
    expect(output).toContain('Implement authentication flow');
    expect(output).toContain('add refresh token flow');
  });

  it('injects previous context from shared memory and records compact runtime metrics', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo-project' }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [{ what: 'Use PostgreSQL', why: 'Need ACID guarantees' }],
        activeRules: ['quality first'],
        updatedAt: Date.now(),
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'),
      JSON.stringify({
        id: 's1',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        nextSteps: ['add refresh token flow'],
        endedAt: Date.now(),
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            promptText: 'Implement PostgreSQL authentication flow',
            lastExplicitUserPromptText: 'Implement PostgreSQL authentication flow',
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const first = runHookSync(tmpDir);
    const second = runHookSync(tmpDir);

    expect(first).toContain('Previous context');
    expect(first).toContain('Use PostgreSQL');
    expect(first).toContain('Implement authentication flow');
    expect(second).toBe(first);

    const promptCache = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'), 'utf8'),
    );
    expect(promptCache.entries[0]?.kind).toBe('precompact-reinject');
    expect(promptCache.entries[0]?.hitCount).toBe(1);

    const compactHistory = JSON.parse(
      await fs.readFile(path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-history.json'), 'utf8'),
    );
    expect(compactHistory.entries[0]?.source).toBe('precompact-reinject');
    expect(compactHistory.entries[0]?.savedTokens).toBeGreaterThan(0);
  });

  it('compacts long previous context from shared memory before reinjection', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo-project' }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: false },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [
          { what: 'Use PostgreSQL', why: 'Need ACID guarantees' },
          { what: 'Use Prisma', why: 'Need schema sync' },
          { what: 'Partition auth tables', why: 'Need scale' },
        ],
        activeRules: ['quality first', 'avoid token waste', 'keep diffs small'],
        updatedAt: Date.now(),
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'),
      JSON.stringify({
        id: 's1',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint', 'added token guard', 'added audit trail'],
        nextSteps: ['add refresh token flow', 'add e2e coverage'],
        endedAt: Date.now(),
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            promptText: 'Implement PostgreSQL authentication flow',
            lastExplicitUserPromptText: 'Implement PostgreSQL authentication flow',
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Previous context');
    expect(output).toContain('Use PostgreSQL');
    expect(output).toContain('quality first');
    expect(output).toContain('added login endpoint');
    expect(output).toContain('add refresh token flow');
    expect(output).toContain('+2 more');
    expect(output).not.toContain('Partition auth tables');
    expect(output).not.toContain('added audit trail');
  });

  it('keeps routed lane and previous-context anchors even under a tight compaction budget', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'demo-project' }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: false },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 28 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'projects', 'demo-project.json'),
      JSON.stringify({
        id: 'demo-project',
        name: 'Demo Project',
        decisions: [{ what: 'Use PostgreSQL', why: 'Need ACID guarantees' }],
        activeRules: ['quality first'],
        updatedAt: Date.now(),
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'sessions', 's1.json'),
      JSON.stringify({
        id: 's1',
        projectId: 'demo-project',
        taskDescription: 'Implement authentication flow',
        outcome: 'done',
        keyActions: ['added login endpoint'],
        nextSteps: ['add refresh token flow'],
        endedAt: Date.now(),
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            promptText: 'Implement PostgreSQL authentication flow',
            lastExplicitUserPromptText: 'Implement PostgreSQL authentication flow',
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent routed lane');
    expect(output).toContain('src/auth/login.js');
    expect(output).toContain('Previous context');
    expect(output).toContain('Use PostgreSQL');
  });

  it('surfaces recent compressed command output from shared runtime cache', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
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
      }, null, 2) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent command output');
    expect(output).toContain('invalid token');
    expect(output).toContain('1 failed | 42 passed');
  });

  it('switches to layered threshold compact mode when estimated pressure crosses the configured threshold', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true, tokenThreshold: 600, askBeforeDrop: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: false },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 260 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
      JSON.stringify({
        updatedAt: Date.now(),
        softThreshold: 600,
        hardThreshold: 720,
        estimatedTotalTokens: 760,
        phase: 'hard',
        taskMode: 'coding',
        recentPrompts: [
          {
            kind: 'prompt',
            timestamp: Date.now(),
            tokens: 340,
            summary: 'Implement authentication flow in src/auth/login.js and keep refresh token follow-up intact.',
          },
          {
            kind: 'prompt',
            timestamp: Date.now() - 2_000,
            tokens: 260,
            summary: 'Keep the PostgreSQL decision and quality-first rule; compact repeated chatter only.',
          },
        ],
        recentOutputs: [
          {
            kind: 'output',
            timestamp: Date.now(),
            command: 'npx vitest run tests/auth/login.test.js',
            profile: 'test-runner',
            tokensBefore: 240,
            tokensAfter: 96,
            savedTokens: 144,
            summary: [
              '- Recent command: npx vitest run tests/auth/login.test.js (exit 1)',
              '- FAIL tests/auth/login.test.js > login flow > should reject invalid token',
              '- Error: invalid token',
              '- at src/auth/login.js:41:13',
            ].join('\n'),
          },
        ],
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            targetFile: 'src/auth/login.js',
            promptText: 'Implement PostgreSQL authentication flow',
            lastExplicitUserPromptText: 'Implement PostgreSQL authentication flow',
          },
          previousContext: {
            line: '[project] Demo Project — decisions: Use PostgreSQL — rules: quality first | [session] Implement authentication flow — outcome: done — actions: added login endpoint — next: add refresh token flow',
            selectedIds: ['project:demo-project', 'session:auth-flow'],
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Threshold compact');
    expect(output).toContain('hard');
    expect(output).toContain('Memory bridge');
    expect(output).toContain('Recent routed lane');
    expect(output).toContain('Previous context');
    expect(output).toContain('Recent command output');
    expect(output).toContain('Ask-before-drop');
  });

  it('keeps threshold compact active across a small pressure dip and uses a tighter hard-phase reinject budget', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true, tokenThreshold: 600, askBeforeDrop: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: false },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 320 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
      JSON.stringify({
        updatedAt: Date.now(),
        softThreshold: 600,
        hardThreshold: 960,
        estimatedTotalTokens: 1000,
        phase: 'hard',
        taskMode: 'coding',
        recentPrompts: [
          {
            kind: 'prompt',
            timestamp: Date.now(),
            tokens: 320,
            summary: 'Implement auth flow in src/auth/login.js and keep PostgreSQL decision intact.',
          },
          {
            kind: 'prompt',
            timestamp: Date.now() - 2_000,
            tokens: 280,
            summary: 'Keep quality-first rule, active task, and refresh token follow-up.',
          },
        ],
        recentOutputs: [
          {
            kind: 'output',
            timestamp: Date.now(),
            command: 'npx vitest run tests/auth/login.test.js',
            profile: 'test-runner',
            tokensBefore: 260,
            tokensAfter: 100,
            savedTokens: 160,
            summary: [
              '- Recent command: npx vitest run tests/auth/login.test.js (exit 1)',
              '- FAIL tests/auth/login.test.js > login flow > should reject invalid token',
              '- Error: invalid token',
              '- at src/auth/login.js:41:13',
            ].join('\n'),
          },
        ],
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            targetFile: 'src/auth/login.js',
            promptText: 'Implement PostgreSQL authentication flow',
            lastExplicitUserPromptText: 'Implement PostgreSQL authentication flow',
          },
          previousContext: {
            line: '[project] Demo Project — decisions: Use PostgreSQL — rules: quality first | [session] Implement authentication flow — outcome: done — actions: added login endpoint — next: add refresh token flow',
          },
          routeSummary: {
            line: 'task=non-trivial | targets=src/auth/login.js | next=yarn test tests/auth/login.test.js',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Threshold compact');
    expect(output).toContain('hard');
    expect(output).toContain('Recent routed lane');
    expect(output).toContain('Previous context');
    expect(output).toContain('Recent command output');
    expect(output).not.toContain('WORKLOG: read only for continuation/debugging.');
  });

  it('compacts long recent command output to anchor lines before reinjection', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'cache'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        compact: { enabled: true },
        tokenPipeline: { inputCompression: true, outputCompression: true, promptCache: true },
        memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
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
              '- FAIL tests/auth/login.test.js > login flow > should reject invalid token',
              '- Error: invalid token',
              '- at src/auth/login.js:41:13',
              '- AssertionError: expected 401 to be 403',
              '- Tests 1 failed | 42 passed (43)',
              '- Duration 1.23s',
            ].join('\n'),
            timestamp: Date.now(),
            tokensBefore: 900,
            tokensAfter: 280,
            savedTokens: 620,
          },
        ],
      }, null, 2) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Recent command output');
    expect(output).toContain('FAIL tests/auth/login.test.js');
    expect(output).toContain('invalid token');
    expect(output).toContain('src/auth/login.js:41:13');
    expect(output).toContain('Tests 1 failed | 42 passed');
    expect(output).toContain('+2 more');
    expect(output).not.toContain('Duration 1.23s');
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

  it('suppresses generic resolver hints when the routed lane already points to resolve-context explicitly', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, '.cache', 'index'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.cache', 'index', 'analogs.json'),
      JSON.stringify({ generatedAtMs: Date.now(), items: [] }, null, 2) + '\n',
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routingContext: {
            taskType: 'simple',
            promptText: 'Fix writeFileAtomic EACCES bug',
            lastExplicitUserPromptText: 'Fix writeFileAtomic EACCES bug',
          },
          routeSummary: {
            line: 'task=simple | targets=src/core/fileOps.js | next=pull-indexed-context | helper=resolve-context.mjs target=src/core/fileOps.js type=simple',
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('helper=resolve-context.mjs target=src/core/fileOps.js type=simple');
    expect(output).not.toContain('Context resolver available:');
    expect(output).not.toContain('Use analog retrieval for clone/follow-pattern tasks.');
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

  it('honors memory.maxInjectionTokens inside [160, 640] and clamps outside it', async () => {
    // Non-anchor dynamic line long enough to exceed the 160-token floor but fit a
    // 500/640 budget: 'Recent skill signals' is not in the anchor-prefix list, so
    // it is the only line the token clamp can actually drop.
    const longSkillId = `skill-${'checkpoint'.repeat(90)}`;
    // compressLine normalizes ': ' → ':' and the line gains a ', +N more' suffix —
    // assert on the skill path substring.
    const skillSignalLine = `.claude/skills/${longSkillId}/SKILL.md`;
    async function seedFixture() {
      await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
      await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
        JSON.stringify(
          {
            ts: Date.now(),
            routingContext: {
              taskType: 'non-trivial',
              promptText: 'Implement authentication flow',
              lastExplicitUserPromptText: 'Implement authentication flow',
            },
            activeSkills: [{ id: longSkillId }, { id: 'secondary-skill' }],
          },
          null,
          2,
        ) + '\n',
        'utf8',
      );
    }

    async function runWithBudget(maxInjectionTokens) {
      await fs.writeFile(
        path.join(tmpDir, '.ukit', 'storage', 'config.json'),
        JSON.stringify({
          compact: { enabled: true },
          tokenPipeline: { inputCompression: true, outputCompression: false, promptCache: false },
          memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens },
        }, null, 2) + '\n',
        'utf8',
      );
      return runHookSync(tmpDir);
    }

    await seedFixture();

    // Inside the widened clamp: 500 is honored, so the long non-anchor line survives.
    const honored = await runWithBudget(500);
    expect(honored).toContain(skillSignalLine);

    // Above the clamp: 1000 must clamp to 640 — still enough for the long line.
    const clampedHigh = await runWithBudget(1000);
    expect(clampedHigh).toContain(skillSignalLine);

    // Below the clamp: 10 must clamp to 160 — the long line no longer fits.
    const clampedLow = await runWithBudget(10);
    expect(clampedLow).not.toContain(skillSignalLine);
  });

  // TASK-007 (M04.1, FR-015): on compaction resume the hook consumes the same C10
  // record route-task persisted — phase/nextAction/hypotheses reinjected bounded,
  // no master-doc reread. Stage off → the record is ignored entirely.
  it('reinjects the persisted resumable run phase and next action after compaction', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ continuity: { resumableRun: { stage: 'shadow' } } }),
      'utf8',
    );
    const fingerprint = await resumableRunSourceFingerprint(tmpDir);
    const write = await writeResumableRun(tmpDir, {
      schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
      taskId: 'task-resume-1',
      taskBoundary: 'boundary-resume-1',
      route: { routeVersion: 'rv1', mode: 'local-build', rigor: 'R1', contractVersion: 'cv1' },
      budget: { policyVersion: 'pv1', consumed: 100, remaining: 900 },
      workflow: { workflowId: 'wf', workflowVersion: 'wv1', phase: 'implement', completedBlocks: ['scope'] },
      invariants: [],
      hypotheses: ['h1: the lock timeout lost the receipt'],
      decisions: [],
      evidenceRefs: [],
      escalationHistory: [],
      unresolvedFailures: [],
      nextAction: 'produce-verification-evidence',
      sourceSnapshot: fingerprint,
    }, { config: { continuity: { resumableRun: { stage: 'shadow' } } } });
    expect(write.ok).toBe(true);

    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routeSummary: {
            line: 'task=non-trivial | targets=src/core/fileOps.js',
            resumableRun: { taskId: 'task-resume-1', taskBoundary: 'boundary-resume-1', stage: 'shadow' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).toContain('Resumed run phase: implement');
    expect(output).toContain('Resumed next action: produce-verification-evidence');
    expect(output).toContain('h1: the lock timeout lost the receipt');
  });

  it('emits a state-verify line naming the record-vs-worktree fingerprint check on resume', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ continuity: { resumableRun: { stage: 'shadow' } } }),
      'utf8',
    );
    const fingerprint = await resumableRunSourceFingerprint(tmpDir);
    const write = await writeResumableRun(tmpDir, {
      schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
      taskId: 'task-resume-verify',
      taskBoundary: 'boundary-verify',
      route: { routeVersion: 'rv1', mode: 'local-fix', rigor: 'R1', contractVersion: 'cv1' },
      budget: { policyVersion: 'pv1', consumed: 0, remaining: 0 },
      workflow: { workflowId: 'wf', workflowVersion: 'wv1', phase: 'implement', completedBlocks: [] },
      invariants: [],
      hypotheses: [],
      decisions: [],
      evidenceRefs: [],
      escalationHistory: [],
      unresolvedFailures: [],
      nextAction: 'continue at cursor',
      sourceSnapshot: fingerprint,
    }, { config: { continuity: { resumableRun: { stage: 'shadow' } } } });
    expect(write.ok).toBe(true);

    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routeSummary: {
            line: 'task=non-trivial | targets=src/core/fileOps.js',
            resumableRun: { taskId: 'task-resume-verify', taskBoundary: 'boundary-verify', stage: 'shadow' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    // TASK-C86-024 (BL-024): the pickup path announces the state-verify receipt
    // the session-pickup playbook requires before continuing.
    expect(output).toContain('Resumed state verify: fresh');
  });

  it('names the changed fingerprint keys when the resumed record is stale', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ continuity: { resumableRun: { stage: 'shadow' } } }),
      'utf8',
    );
    const write = await writeResumableRun(tmpDir, {
      schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
      taskId: 'task-resume-stale',
      taskBoundary: 'boundary-stale',
      route: { routeVersion: 'rv1', mode: 'local-fix', rigor: 'R1', contractVersion: 'cv1' },
      budget: { policyVersion: 'pv1', consumed: 0, remaining: 0 },
      workflow: { workflowId: 'wf', workflowVersion: 'wv1', phase: 'implement', completedBlocks: ['scope'] },
      invariants: [],
      hypotheses: [],
      decisions: [],
      evidenceRefs: ['receipt:write:src/a.js'],
      escalationHistory: [],
      unresolvedFailures: [],
      nextAction: 'continue at cursor',
      // Stale snapshot: every live fingerprint key differs on resume.
      sourceSnapshot: { index: 'snap-old', config: 'snap-old', source: 'snap-old' },
    }, { config: { continuity: { resumableRun: { stage: 'shadow' } } } });
    expect(write.ok).toBe(true);

    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routeSummary: {
            line: 'task=non-trivial | targets=src/core/fileOps.js',
            resumableRun: { taskId: 'task-resume-stale', taskBoundary: 'boundary-stale', stage: 'shadow' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    // The stale receipt names the divergent keys — reconcile before continue,
    // never a silent re-do of verified steps.
    expect(output).toContain('Resumed state verify: stale');
    expect(output).toContain('index');
    expect(output).toContain('config');
    expect(output).toContain('Resumed run phase: implement');
  });

  it('ignores the resumable record when continuity.resumableRun.stage is off', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ continuity: { resumableRun: { stage: 'off' } } }),
      'utf8',
    );
    const fingerprint = await resumableRunSourceFingerprint(tmpDir);
    const write = await writeResumableRun(tmpDir, {
      schemaVersion: RESUMABLE_RUN_SCHEMA_VERSION,
      taskId: 'task-resume-off',
      taskBoundary: 'boundary-off',
      route: { routeVersion: 'rv1', mode: 'local-build', rigor: 'R1', contractVersion: 'cv1' },
      budget: { policyVersion: 'pv1', consumed: 0, remaining: 0 },
      workflow: { workflowId: 'wf', workflowVersion: 'wv1', phase: 'implement', completedBlocks: [] },
      invariants: [],
      hypotheses: [],
      decisions: [],
      evidenceRefs: [],
      escalationHistory: [],
      unresolvedFailures: [],
      nextAction: 'produce-verification-evidence',
      sourceSnapshot: fingerprint,
    }, { config: { continuity: { resumableRun: { stage: 'shadow' } } } });
    expect(write.ok).toBe(true);

    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          ts: Date.now(),
          routeSummary: {
            line: 'task=non-trivial | targets=src/core/fileOps.js',
            resumableRun: { taskId: 'task-resume-off', taskBoundary: 'boundary-off', stage: 'off' },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).not.toContain('Resumed run phase');
    expect(output).not.toContain('Resumed next action');
  });

  // TASK-005 (M01-05): reinject consumes memory-policy.mjs — expired/stale
  // records are excluded via eligible(), and the progressiveRetrieval gate
  // stays authoritative.
  it('excludes expired v2 records from reinjected previous context', async () => {
    const homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-reinject-home-'));
    try {
      const realRoot = await fs.realpath(tmpDir);
      await fs.mkdir(path.join(homeDir, '.ukit', 'storage', 'projects'), { recursive: true });
      await fs.writeFile(
        path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json'),
        JSON.stringify({
          schemaVersion: 1,
          projects: {
            prj_aaaaaaaaaaaaaaaa: {
              roots: [realRoot],
              gitCommonDirs: [],
              aliases: [],
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            },
          },
          aliasIndex: {},
        }, null, 2),
        'utf8',
      );
      await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2'), { recursive: true });
      const record = (id, text, validUntil) => ({
        id,
        type: 'episode',
        scope: 'session',
        text,
        provenance: 'manual',
        source_fingerprint: null,
        confidence: 1,
        created_by: 'test',
        created_at: Date.now() - 1000,
        valid_until: validUntil,
        status: 'active',
        project_id: 'prj_aaaaaaaaaaaaaaaa',
        meta: {},
      });
      await fs.writeFile(
        path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'),
        JSON.stringify({
          schemaVersion: 2,
          records: [
            record('mem_111111111111', 'fresh postgresql note', Date.now() + 60_000),
            record('mem_222222222222', 'expired postgresql note', Date.now() - 60_000),
          ],
        }, null, 2),
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpDir, '.ukit', 'storage', 'config.json'),
        JSON.stringify({
          memory: { enabled: true, progressiveRetrieval: true, maxInjectionTokens: 240 },
        }, null, 2) + '\n',
        'utf8',
      );
      await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
        JSON.stringify({
          ts: Date.now(),
          routingContext: {
            taskType: 'non-trivial',
            promptText: 'postgresql note',
            lastExplicitUserPromptText: 'postgresql note',
          },
          routeSummary: { line: 'task=non-trivial' },
        }, null, 2) + '\n',
        'utf8',
      );

      const output = runHookSync(tmpDir, { HOME: homeDir, USERPROFILE: homeDir });

      expect(output).toContain('fresh postgresql note');
      expect(output).not.toContain('expired postgresql note');
    } finally {
      await fs.rm(homeDir, { recursive: true, force: true });
    }
  });

  it('returns no previous context when memory.progressiveRetrieval is disabled', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'memory', 'v2', 'records.json'),
      JSON.stringify({
        schemaVersion: 2,
        records: [{
          id: 'mem_111111111111',
          type: 'episode',
          scope: 'session',
          text: 'postgresql note',
          provenance: 'manual',
          source_fingerprint: null,
          confidence: 1,
          created_by: 'test',
          created_at: Date.now(),
          valid_until: null,
          status: 'active',
          project_id: null,
          meta: {},
        }],
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({
        memory: { enabled: true, progressiveRetrieval: false, maxInjectionTokens: 240 },
      }, null, 2) + '\n',
      'utf8',
    );
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify({
        ts: Date.now(),
        routingContext: {
          taskType: 'non-trivial',
          promptText: 'postgresql note',
          lastExplicitUserPromptText: 'postgresql note',
        },
        routeSummary: { line: 'task=non-trivial' },
      }, null, 2) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir);

    expect(output).not.toContain('postgresql note');
    expect(output).not.toContain('Previous context');
  });

  it('regression (W3-RI1): never reinjects another session\'s route state — sessionId is compared, not ignored', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    // Session B's fresh route state on disk; session A compacts and must NOT
    // adopt B's lane/plans (W3-RI1).
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          sessionId: 'sess-B',
          ts: Date.now(),
          routingContext: {
            taskType: 'simple',
            promptText: 'session-b lane marker',
            lastExplicitUserPromptText: 'session-b lane marker',
          },
          routeSummary: {
            line: 'task=simple | targets=src/b.js',
            continuationState: {
              required: true,
              reasons: ['b-only-reason'],
              doneLanguageBlocked: true,
            },
          },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir, {}, JSON.stringify({ session_id: 'sess-A' }));

    expect(output).toContain('=== PROJECT CONTEXT (post-compaction) ===');
    expect(output).not.toContain('Current lane:');
    expect(output).not.toContain('b-only-reason');
    expect(output).not.toContain('Continuation required: yes | reasons=b-only-reason');
  });

  it('reinjects route state when the stored sessionId matches the compacting session', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'ukit'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, '.claude', 'ukit', 'skill-router-state.json'),
      JSON.stringify(
        {
          sessionId: 'sess-A',
          ts: Date.now(),
          routingContext: {
            taskType: 'simple',
            promptText: 'own lane',
            lastExplicitUserPromptText: 'own lane',
          },
          routeSummary: { line: 'task=simple | targets=src/a.js' },
        },
        null,
        2,
      ) + '\n',
      'utf8',
    );

    const output = runHookSync(tmpDir, {}, JSON.stringify({ session_id: 'sess-A' }));

    expect(output).toContain('Current lane: simple');
  });
});
