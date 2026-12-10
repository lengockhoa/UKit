import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

// Split from taskRouting.test.js (unit file time budget): deriveTaskRoute cases for docs/queue targets, path
// normalisation, skill lookups, lanes and autonomy. Same per-test tmpDir fixture as the parent file.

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

describe('deriveTaskRoute (part 2)', () => {
  it('normalizes inside absolute target paths and ignores outside absolute paths', async () => {
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'src/app.js'), 'export function app() { return true; }\n', 'utf8');
    await buildCodeIndex({ rootDir: tmpDir });

    const inside = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add tests for app',
      targetFile: path.join(tmpDir, 'src/app.js'),
    });
    const outside = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Add tests for app',
      targetFile: path.join(os.tmpdir(), 'outside.js'),
    });

    expect(inside.routingContext.targetFile).toBe('src/app.js');
    expect(outside.routingContext.targetFile).toBeNull();
  });

  it('routes queued next-task selection from TASKS.md to next-step, not docs editing', async () => {
    await createSkill('docs-quality');
    await createSkill('next-step');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'TASKS.md'), '# AI Task Queue\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Pick next task from TASKS.md Ready for AI',
      targetFile: 'docs/TASKS.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['next-step']);
    expect(route.routingContext.intentMode).toBe('open-ended-status');
    expect(route.contextRecommendation).toBeNull();
  });

  it('keeps concrete handoff docs edits on docs-quality instead of update-status', async () => {
    await createSkill('update-status');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'WORKLOG.md'), '# Worklog\n', 'utf8');

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Write handoff notes in WORKLOG.md for this docs task',
      targetFile: 'docs/WORKLOG.md',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['docs-quality']);
    expect(route.routingContext.intentMode).toBe('docs-specific');
  });

  it('keeps concrete debug prompts primary even when they ask for the next approach', async () => {
    await createSkill('debugging-toolkit');
    await createSkill('next-step');
    await createSkill('docs-quality');
    await fs.mkdir(path.join(tmpDir, 'src', 'auth'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, 'docs', 'STATUS.md'), '# Project Status\n', 'utf8');
    await fs.writeFile(
      path.join(tmpDir, 'src', 'auth', 'login.js'),
      `export function login() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Tôi đang fix bug login nhưng không chắc bước tiếp theo nên debug theo hướng nào',
      targetFile: 'src/auth/login.js',
      commandNamespace: '.codex',
    });

    expect(route.activeSkills.map((item) => item.id)).toEqual(['debugging-toolkit']);
    expect(route.routingContext.intentMode).toBe('scoped-advice');
    expect(route.contextRecommendation?.command).toContain('resolve-context.mjs');
    expect(route.nextAction.type).toBe('pull-indexed-context');
    expect(route.routeSummary.intentMode).toBe('scoped-advice');
  });

  it('routes a Vietnamese concrete bug prompt into the debug lane instead of losing it to dead word boundaries', async () => {
    // Regression for 2.2.14: `\b(lỗi|sửa|đăng nhập)\b` never matched because JS \b is
    // ASCII-only and those words have diacritic edges, so concrete Vietnamese debug
    // requests fell through to informational lanes.
    await createSkill('debugging-toolkit');
    await createSkill('next-step');
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'app bị lỗi khi đăng nhập, sửa giúp tôi',
      commandNamespace: '.codex',
    });

    expect(route.routingContext.intentMode).toBe('debug-specific');
    expect(route.routingContext.executionMode).toBe('find-cause');
    expect(route.routingContext.taskType).toBe('non-trivial');
    expect(route.activeSkills.map((item) => item.id)).toContain('debugging-toolkit');
  });

  it('routes a Vietnamese open-ended status question to next-step instead of a debug lane', async () => {
    await createSkill('next-step');
    await createSkill('debugging-toolkit');
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'tôi đang ở đâu trong project này, nên làm gì tiếp theo?',
      commandNamespace: '.codex',
    });

    expect(route.routingContext.intentMode).toBe('open-ended-status');
    expect(route.routingContext.executionMode).not.toBe('find-cause');
    expect(route.activeSkills.map((item) => item.id)).toContain('next-step');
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
        promptText: 'Coordinate hiring budget with finance leadership',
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

  it('includes autonomyLevel in routingContext and routeSummary', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix writeFileAtomic bug',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
      autonomyLevel: 'conservative',
    });

    expect(route.routingContext.autonomyLevel).toBe('conservative');
    expect(route.routeSummary.autonomyLevel).toBe('conservative');
  });

  it('propagates explicit vibecode autonomy into the route summary execution policy', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix writeFileAtomic bug until the goal is complete',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
      autonomyLevel: 'vibecode',
    });

    expect(route.routingContext.autonomyLevel).toBe('vibecode');
    expect(route.routeSummary.autonomyLevel).toBe('vibecode');
    expect(route.routeSummary.continuousExecution).toMatchObject({
      enabled: true,
      stopOn: ['completion-evidence', 'genuine-blocker', 'dangerous-command-decision'],
    });
  });

  it('keeps the normal bounded execution policy for balanced autonomy', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      `export async function writeFileAtomic() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix writeFileAtomic bug',
      targetFile: 'src/core/fileOps.js',
      commandNamespace: '.codex',
      autonomyLevel: 'balanced',
    });

    expect(route.routeSummary.autonomyLevel).toBe('balanced');
    expect(route.routeSummary.continuousExecution).toMatchObject({
      enabled: false,
    });
    expect(route.routeSummary.continuousExecution.maxContinuations).toBeUndefined();
  });

  it('keeps contextMode structured-only so LITE/FULL hints do not leak into route summary prose', async () => {
    await createSkill('testing-quality');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.mkdir(path.join(tmpDir, 'tests/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        packageManager: 'yarn@1.22.22',
        scripts: { test: 'vitest' },
      }),
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/Home.js'),
      `export function Home() { return true; }\n`,
      'utf8',
    );
    await fs.writeFile(
      path.join(tmpDir, 'tests/pages/Home.test.js'),
      `test('Home', () => expect(true).toBe(true));\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const simpleRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix Home test',
      targetFile: 'src/pages/Home.js',
    });
    expect(simpleRoute.routeSummary.contextMode).toBe('LITE');
    expect(simpleRoute.routeSummary.line).not.toContain('mode=LITE');

    const nonTrivialRoute = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Fix auth token security vulnerability',
      targetFile: 'src/pages/Home.js',
      taskType: 'non-trivial',
    });
    expect(nonTrivialRoute.routeSummary.contextMode).toBe('FULL');
    expect(nonTrivialRoute.routeSummary.line).not.toContain('mode=FULL');
  });

  it('routes tiny direct edits into tiny-fix', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export const label = 0;\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Change 0 to - in src/core/fileOps.js',
      targetFile: 'src/core/fileOps.js',
    });

    expect(route.routeSummary.executionMode).toBe('tiny-fix');
    expect(route.routeSummary.executionScores.editCertainty).toBeGreaterThanOrEqual(2);
    expect(route.routeSummary.approachSelector).toMatchObject({
      executionMode: 'tiny-fix',
      riskLevel: 'minimal',
      contextPolicy: 'confirm-target-only',
      completionRule: 'never-claim-done-without-write',
    });
    expect(route.routeSummary.continuationState).toMatchObject({
      required: true,
      doneLanguageBlocked: true,
      nextMilestone: 'complete-bounded-context-then-continue',
    });
    expect(route.routeSummary.continuationState.reasons).toContain('pending-bounded-context');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-write-evidence');
    expect(route.routeSummary.completionState.claimAllowed).toBe(false);
    expect(route.routeSummary.completionState.missingEvidence).toContain('write-evidence');
  });

  it('routes small explicit local edits into local-fix', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/adapter.js'),
      'export function adapt() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Adjust this adapter flow and keep compatibility with existing behavior',
      targetFile: 'src/core/adapter.js',
    });

    expect(route.routeSummary.executionMode).toBe('local-fix');
  });

  it('routes local implementation into local-build', async () => {
    await createSkill('frontend-vue');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/Home.js'),
      'export function Home() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update Home page to add a summary card and keep existing layout',
      targetFile: 'src/pages/Home.js',
    });

    expect(route.routeSummary.executionMode).toBe('local-build');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-write-evidence');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-verification-evidence');
    expect(route.routeSummary.completionState.missingEvidence).toContain('verification-evidence');
  });

  it('routes debug investigation into find-cause', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export async function writeFileAtomic() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Find the root cause of this writeFileAtomic EACCES bug',
      targetFile: 'src/core/fileOps.js',
    });

    expect(route.routeSummary.executionMode).toBe('find-cause');
  });

  it('routes shared runtime edits into shared-edit and requires verification evidence', async () => {
    await fs.mkdir(path.join(tmpDir, '.claude', 'hooks'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.claude', 'hooks', 'skill-router.sh'), '#!/bin/bash\n', 'utf8');

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update this hook to hide helper leakage',
      targetFile: '.claude/hooks/skill-router.sh',
    });

    expect(route.routeSummary.executionMode).toBe('shared-edit');
    expect(route.routeSummary.approachSelector).toMatchObject({
      executionMode: 'shared-edit',
      riskLevel: 'shared',
      contextPolicy: 'bounded-with-related-tests',
      verificationPolicy: 'targeted-then-widen-on-risk',
    });
    expect(route.routeSummary.continuationState).toMatchObject({
      required: true,
      doneLanguageBlocked: true,
    });
    expect(route.routeSummary.continuationState.reasons).toContain('missing-write-evidence');
    expect(route.routeSummary.continuationState.reasons).toContain('missing-verification-evidence');
    expect(route.routeSummary.completionState.missingEvidence).toContain('verification-evidence');
  });

  it('routes review prompts into review-release', async () => {
    await createSkill('code-review');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/router.js'),
      'export function route() { return true; }\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Review this routing change and verify release readiness',
      targetFile: 'src/core/router.js',
    });

    expect(route.routeSummary.executionMode).toBe('review-release');
  });

  it('routes release verification continuations to review-release without fabricated mutation debt', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Continue the Wave-5 freeze-class release: handle the pending diff-review result, fix any verified issue with tests if necessary; otherwise commit/tag/publish/push the standing-authorized 2.3.9 release, self-install, verify consistency, update status, and report exact results.',
      commandNamespace: '.codex',
    });

    expect(route.routeSummary.executionMode).toBe('review-release');
    expect(route.routeSummary.executionContract?.completionEvidence).toEqual(['verification-evidence']);
    expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
    expect(route.routeSummary.continuationState.reasons).not.toContain('missing-impact-evidence');
  });

  it('routes delivery-only requests without mutation debt, in English and Vietnamese', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    for (const promptText of [
      'push this to git',
      'đẩy bộ này lên git đi',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-verification-evidence');
    }
  });

  it('keeps delivery-worded edit requests out of the informational lane', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'push a fix to the login bug in git history view',
    });

    expect(route.routeSummary.executionMode).not.toBe('informational');
  });

  it('routes pure consultation questions without mutation debt, in English and Vietnamese', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // Real prompts from the 2026-09-13 incident: both are plain questions with no
    // English signal word and no target file, so every candidate mode scored ≤ 0 and
    // the ladder's upward bias resolved the find-cause/shared-edit tie to shared-edit —
    // fabricating write+verification debt that a text answer can never satisfy, and the
    // completion gate then blocked the answer turn six times until the cap released it.
    for (const promptText of [
      'Rồi việc kế tiếp của tôi phải làm gì để có những kết quả đó để so sánh và làm tiếp?',
      'Làm sao mà đo được khi tôi cài hệ thống này lên chỗ máy khác và làm việc trên máy khác?',
      'What should I do next to compare the results?',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('verification-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-verification-evidence');
    }
  });

  it('routes embedded-interrogative questions without mutation debt (isInformationalPrompt parity)', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // These carry no trailing '?' and no LEADING interrogative, so the 2.3.22
    // consultationOnlySignal does not catch them — they are the class that
    // isInformationalPrompt exists for. The src canonical copy was missing that helper, so it
    // fabricated a shared-edit write+verification contract here while the shipped templates
    // routed informational. Same prompt must not diverge between src and the shipped copies.
    for (const promptText of [
      'please tell me what the auth module does',
      'explain what files the installer writes',
      'I was reading about the router? can you clarify',
      'tell me which files matter',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).toBe('informational');
      expect(route.routeSummary.executionContract?.completionEvidence ?? []).not.toContain('write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-write-evidence');
      expect(route.routeSummary.continuationState.reasons).not.toContain('missing-verification-evidence');
    }
  });

  it('keeps implement- and debug-worded questions out of the consultation lane', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    for (const promptText of [
      'How do I fix the failing login test?',
      'Which files should I update to add this feature?',
    ]) {
      const route = await deriveTaskRoute({ rootDir: tmpDir, promptText });

      expect(route.routeSummary.executionMode).not.toBe('informational');
    }
  });

  it('routes Vietnamese how-questions that merely mention an action to the consultation lane, but keeps question-phrased edit orders out', async () => {
    await buildCodeIndex({ rootDir: tmpDir });

    // "cài" (install) inside a leading "Làm sao…?" how-question asks HOW something is
    // done — it must not fabricate a mutation contract for the answer turn.
    const consultative = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Làm sao mà đo được khi tôi cài hệ thống này lên chỗ máy khác và làm việc trên máy khác?',
    });
    expect(consultative.routeSummary.executionMode).toBe('informational');

    // A question-phrased Vietnamese edit order ("sửa… giúp tôi không?") is an order —
    // its write contract stays enforced.
    const editOrder = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'bạn có thể sửa module auth này giúp tôi không?',
    });
    expect(editOrder.routeSummary.executionMode).not.toBe('informational');
  });

  it('biases uncertain direct-edit prompts upward to local-build instead of overcommitting to tiny-fix', async () => {
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/fileOps.js'),
      'export const label = 0;\n',
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Change 0 to - in the fileOps helper',
    });

    expect(route.routeSummary.executionMode).toBe('local-build');
    expect(route.routeSummary.approachSelector).toMatchObject({
      executionMode: 'local-build',
      riskLevel: 'local',
      contextPolicy: 'bounded-with-related-files',
    });
  });

  it('conservative autonomy suppresses debug delegation for noisy lanes', async () => {
    await createSkill('debugging-toolkit');
    await fs.mkdir(path.join(tmpDir, 'src/core'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/core/checkoutWorker.js'),
      `export async function runCheckoutWorker() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Debug this flaky timeout crash stack trace in the checkout worker',
      targetFile: 'src/core/checkoutWorker.js',
      commandNamespace: '.codex',
      autonomyLevel: 'conservative',
    });

    expect(route.routeSummary.delegateHint).toBeNull();
  });

  it('does not misroute implementation prompts as code review just because a target path contains Review* tokens', async () => {
    await createSkill('code-review');
    await createSkill('frontend-vue');
    await createSkill('delivery');
    await fs.mkdir(path.join(tmpDir, 'pages', 'Collect_Point', 'ReviewTransaction'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'pages', 'Collect_Point', 'ReviewTransaction', '[id].vue'),
      `<template><div /></template>\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Update pages/Collect_Point/ReviewTransaction/[id].vue to keep the same summary table and inject Group4 detail rows',
      targetFile: 'pages/Collect_Point/ReviewTransaction/[id].vue',
    });

    expect(route.routingContext.intentMode).toBe('implement-specific');
    expect(route.activeSkills.map((item) => item.id)).not.toContain('code-review');
    expect(route.activeSkills.map((item) => item.id)).toContain('frontend-vue');
  });

  it('delegates uiux implementation lanes', async () => {
    await createSkill('uiux');
    await fs.mkdir(path.join(tmpDir, 'src/pages'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/pages/Home.jsx'),
      `export function Home() { return null; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Build a premium UI landing page with a strong visual direction across files',
      targetFile: 'src/pages/Home.jsx',
      commandNamespace: '.codex',
      taskType: 'non-trivial',
    });

    expect(route.activeSkills.map((item) => item.id)).toContain('uiux');
    expect(route.routeSummary.delegateHint).toBe('feature-implementer');
  });

  it('free-run autonomy lowers feature delegation threshold', async () => {
    await createSkill('delivery');
    await fs.mkdir(path.join(tmpDir, 'src/lib'), { recursive: true });
    await fs.writeFile(
      path.join(tmpDir, 'src/lib/invoiceExport.js'),
      `export function invoiceExport() { return true; }\n`,
      'utf8',
    );

    await buildCodeIndex({ rootDir: tmpDir });

    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Implement invoice export feature end to end',
      targetFile: 'src/lib/invoiceExport.js',
      commandNamespace: '.codex',
      autonomyLevel: 'free-run',
      taskType: 'simple',
    });

    expect(route.routeSummary.delegateHint).toBe('feature-implementer');
  });
});
