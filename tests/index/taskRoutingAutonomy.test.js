import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';

// G22 (RC2): the confirm-first ask for a broad verification the index cannot localize is the owner's
// `conservative` opt-in. Under the default `balanced` autonomy Claude runs the check itself
// (`run-primary-verification`, `yarn test`) instead of handing it back to the user.
// Both entry points must agree: src deriveTaskRoute (Claude hook) and the route-task.mjs CLI
// (Codex/omp path), which reads `autonomy.level` from the project's merged config.
// Category: unit/integration (one shared read-only fixture, 4 cases; the config file is the only per-case state).

const ROUTE_TASK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');
let tmpDir;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-g22-autonomy-'));
  await fs.mkdir(path.join(tmpDir, '.claude', 'skills', 'discover-security'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, '.claude', 'skills', 'discover-security', 'SKILL.md'), '# discover-security\n', 'utf8');
  await fs.mkdir(path.join(tmpDir, 'src', 'auth'), { recursive: true });
  await fs.mkdir(path.join(tmpDir, '.ukit', 'storage'), { recursive: true });
  await fs.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ packageManager: 'yarn@1.22.22', scripts: { test: 'vitest', lint: 'eslint .' } }, null, 2), 'utf8');
  await fs.writeFile(path.join(tmpDir, 'src/auth/tokenStore.js'), "export function readToken() { return 'token'; }\n", 'utf8');
  await buildCodeIndex({ rootDir: tmpDir });
});

afterAll(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('G22 broad-verification ask follows the autonomy level', () => {
  it('balanced (default) runs the broad check itself instead of asking', async () => {
    const route = await deriveTaskRoute({
      rootDir: tmpDir,
      promptText: 'Review auth token permission flow',
      targetFile: 'src/auth/tokenStore.js',
      commandNamespace: '.codex',
      autonomyLevel: 'balanced',
    });
    expect(route.verificationRecommendation.executionPolicy.policyMode).toBe('auto-run-primary');
    expect(route.nextAction.type).toBe('run-primary-verification');
    expect(route.routeSummary.nextActionType).toBe('run-primary-verification');
    expect(route.routeSummary.nextActionCommand).toBe('yarn test');
    expect(route.routeSummary.helperHint).toBeNull(); // a concrete command replaces the helper hint
    expect(route.routeSummary.primaryCommands).toEqual(['yarn test']);
    expect(route.routeSummary.fallbackCommands).toEqual(['yarn lint']);
  });

  // Review finding: route-task.mjs ignored config autonomy, so Codex users on conservative lost the ask.
  // The second run of each level also proves the cached verification plan is keyed by autonomy level.
  it.each([
    ['conservative', 'confirm-then-broad', 'ask-user-confirmation'],
    ['balanced', 'auto-run-primary', 'yarn test'],
    ['conservative', 'confirm-then-broad', 'ask-user-confirmation'],
  ])('route-task.mjs CLI reads autonomy.level=%s from config → policy %s, next %s', async (level, policy, next) => {
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'config.json'), JSON.stringify({ autonomy: { level } }), 'utf8');
    const out = execFileSync(process.execPath, [ROUTE_TASK, 'Review auth token permission flow', '--target', 'src/auth/tokenStore.js', '--root', tmpDir], { cwd: tmpDir, encoding: 'utf8', env: { ...process.env, HOME: tmpDir } });
    expect(out).toContain(`policy=${policy}`);
    expect(out).toMatch(new RegExp(`^next: ${next}`, 'm'));
  });
});
