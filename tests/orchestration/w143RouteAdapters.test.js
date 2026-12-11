// @test-size medium
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { routeTask } from '../../template_project/.claude/ukit/index/route-task.mjs';
import { PROMPT, makeProject, installHook, runHook } from './w143RouteAdaptersHarness.js';

const ADAPTERS = [['claude', '.claude'], ['codex', '.codex'], ['omp', '.omp']];
let dir;
let hookDir;
let hook;
let prevHome;
const homes = [];
const route = (adapter, ns, sessionId, prompt = PROMPT, root = dir) =>
  routeTask({ rootDir: root, promptText: prompt, adapter, commandNamespace: ns, sessionId }, { deadlineMs: 20000 });

beforeAll(() => {
  prevHome = process.env.HOME;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'w143-home-'));
  homes.push(home);
  process.env.HOME = home;
  dir = makeProject();
  hookDir = makeProject('w143-hook-');
  installHook(hookDir);
  hook = runHook(hookDir, PROMPT);
});
afterAll(() => {
  process.env.HOME = prevHome;
  for (const d of [dir, hookDir, ...homes]) fs.rmSync(d, { recursive: true, force: true });
});

describe('V5-03 cross adapter playbook routing', () => {
  // V5-03 #133
  it('claude codex and omp keep their host identity while resolving the same playbook and lane', async () => {
    const out = {};
    for (const [adapter, ns] of ADAPTERS) out[adapter] = await route(adapter, ns, `s-${adapter}`);
    for (const [adapter] of ADAPTERS) {
      expect(out[adapter].routingContext.adapter).toBe(adapter);
      expect(out[adapter].routeSummary.playbookId).toBe('bug-fix');
      expect(out[adapter].routeSummary.executionMode).toBe('find-cause');
    }
    expect(new Set(ADAPTERS.map(([a]) => out[a].routingContext.adapter)).size).toBe(3);
  });

  // V5-03 #340
  it('the shipped skill-router hook boundary with the project fixture and policy routes the real prompt to bug-fix', () => {
    expect(hook.status).toBe(0);
    expect(hook.state.routeSummary.playbookId).toBe('bug-fix');
    expect(hook.state.routeSummary.executionMode).toBe('find-cause');
    expect(hook.stdout).toContain('bug-fix');
  });

  // V5-03 #140
  it('entry point hook and direct routeTask caller own the same classification and playbook for the same prompt', async () => {
    const direct = await route('claude', '.claude', 's-direct');
    expect(hook.state.routeSummary.playbookId).toBe(direct.routeSummary.playbookId);
    expect(hook.state.routeSummary.executionMode).toBe(direct.routeSummary.executionMode);
    expect(hook.state.routingContext.taskType).toBe(direct.routingContext.taskType);
    expect(hook.state.routingContext.intentMode).toBe(direct.routingContext.intentMode);
  });

  // V5-03 #136
  it('concurrent routes for different sessions keep session scope and distinct task instances', async () => {
    const res = await Promise.all(ADAPTERS.map(([a, ns]) => route(a, ns, `conc-${a}`)));
    expect(res.map((r) => r.sessionId)).toEqual(['conc-claude', 'conc-codex', 'conc-omp']);
    expect(new Set(res.map((r) => r.taskInstanceId)).size).toBe(3);
    for (const r of res) expect(r.routeSummary.playbookId).toBe('bug-fix');
  });
});
