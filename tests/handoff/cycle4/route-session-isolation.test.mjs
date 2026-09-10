#!/usr/bin/env node

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const worktreeRoot = path.resolve(__dirname, '../../..');
const routeTaskPath = path.join(worktreeRoot, '.claude', 'ukit', 'index', 'route-task.mjs');
const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-route-session-'));
const fakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-route-session-home-'));
const cacheProjectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-route-cache-session-'));
const cacheFakeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-route-cache-session-home-'));
const statePath = path.join(projectRoot, '.claude', 'ukit', 'skill-router-state.json');
const cacheStatePath = path.join(cacheProjectRoot, '.claude', 'ukit', 'skill-router-state.json');
const cachePath = path.join(cacheProjectRoot, '.claude', 'ukit', 'route-cache.json');

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2));
}

const boundState = {
  sessionId: 'session-a',
  requestKey: 'bound-session-request',
  fingerprint: 'bound-session-fingerprint',
  source: 'skill-router',
  activeSkills: [{ id: 'debugging-toolkit' }],
  routingContext: {
    lastExplicitUserPromptText: 'continue the existing session task',
  },
  routeSummary: {
    line: 'task=local-fix',
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence'] },
  },
};

function routeTaskEnv(home) {
  return {
    ...process.env,
    HOME: home,
    UKIT_TEST_HOME: home,
    ANTHROPIC_BASE_URL: '',
    OPENAI_BASE_URL: '',
  };
}

function runRouteTask(root, home, prompt = 'fix src/app.js') {
  return execFileSync(
    process.execPath,
    [routeTaskPath, '--root', root, prompt, '--target', 'src/app.js'],
    {
      cwd: worktreeRoot,
      encoding: 'utf8',
      env: routeTaskEnv(home),
      timeout: 30000,
    },
  );
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function runFreshRoute(root, home) {
  writeJson(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), {});
  writeJson(path.join(root, '.claude', 'ukit', 'route-cache.json'), {});
  runRouteTask(root, home);
  return {
    state: readJson(path.join(root, '.claude', 'ukit', 'skill-router-state.json')),
    cache: readJson(path.join(root, '.claude', 'ukit', 'route-cache.json')),
  };
}

function runWithBoundCache(root, home) {
  const seeded = runFreshRoute(root, home);
  const cacheEntry = {
    ...seeded.cache.entries[0],
    sessionId: 'session-a',
  };
  writeJson(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), {});
  writeJson(path.join(root, '.claude', 'ukit', 'route-cache.json'), {
    requestKey: cacheEntry.requestKey,
    updatedAt: cacheEntry.updatedAt,
    entries: [cacheEntry],
  });
  return { cacheEntry, stdout: runRouteTask(root, home) };
}

function assertUnchangedJson(filePath, expected, message) {
  assert.deepEqual(readJson(filePath), expected, message);
}

try {
  writeJson(path.join(projectRoot, 'package.json'), { packageManager: 'yarn@1.22.22' });
  fs.mkdirSync(path.join(projectRoot, 'src'), { recursive: true });
  fs.writeFileSync(path.join(projectRoot, 'src', 'app.js'), 'export function app() { return true; }\n');
  writeJson(statePath, boundState);

  const stdout = runRouteTask(projectRoot, fakeHome);

  assert.match(stdout, /\[ukit:route\]/, 'route-task should still print the computed route');
  const after = JSON.parse(fs.readFileSync(statePath, 'utf8'));
  assert.deepEqual(
    after,
    boundState,
    'route-task without session identity must not overwrite a session-bound shared route state',
  );

  writeJson(path.join(cacheProjectRoot, 'package.json'), { packageManager: 'yarn@1.22.22' });
  fs.mkdirSync(path.join(cacheProjectRoot, 'src'), { recursive: true });
  fs.writeFileSync(path.join(cacheProjectRoot, 'src', 'app.js'), 'export function app() { return true; }\n');
  const { cacheEntry, stdout: cacheStdout } = runWithBoundCache(cacheProjectRoot, cacheFakeHome);
  const newerUnrelatedEntry = {
    requestKey: 'route-v2:unrelated-newer-entry',
    updatedAt: cacheEntry.updatedAt + 1000,
    activeSkills: [],
    routingContext: {},
    routeSummary: { line: 'task=simple' },
  };
  writeJson(cachePath, {
    requestKey: newerUnrelatedEntry.requestKey,
    updatedAt: newerUnrelatedEntry.updatedAt,
    entries: [newerUnrelatedEntry, cacheEntry],
  });

  const cacheStdoutAfterTouchAttempt = runRouteTask(cacheProjectRoot, cacheFakeHome);
  assert.match(cacheStdout, /\[ukit:route\]/, 'cache seed route-task should print the route');
  assert.match(cacheStdoutAfterTouchAttempt, /\[ukit:route\]/, 'cached route-task should still print the route');
  const cacheAfter = readJson(cachePath);
  assert.deepEqual(
    cacheAfter.entries,
    [newerUnrelatedEntry, cacheEntry],
    'route-task without session identity must not touch a session-bound route-cache entry',
  );
  assertUnchangedJson(
    cacheStatePath,
    {},
    'cached route-task must not materialize a session-bound route into shared state',
  );

  const unboundRoute = runFreshRoute(projectRoot, fakeHome);
  assert.ok(unboundRoute.state.routeSummary, 'unbound route-task state should still persist normally');
  assert.ok(unboundRoute.cache.entries.length > 0, 'unbound route-task cache should still persist normally');

  console.log('route-session-isolation OK');
} finally {
  fs.rmSync(projectRoot, { recursive: true, force: true });
  fs.rmSync(fakeHome, { recursive: true, force: true });
  fs.rmSync(cacheProjectRoot, { recursive: true, force: true });
  fs.rmSync(cacheFakeHome, { recursive: true, force: true });
}
