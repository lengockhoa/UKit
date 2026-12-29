// @test-size medium
// bh24 x6-text fix 2: what the steps before the restore printed (UKIT_HOOK_CONTEXT_USED) counts against the host limit of
// 10,000 characters per hook entry. With little left, the hint block goes first and the entry never passes the limit.
// Cases: 2
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TPL = path.resolve('template_project');
const RUNTIME = path.join(TPL, '.claude/ukit/runtime');
const { captureStep } = await import(pathToFileURL(path.join(RUNTIME, 'mission/hooks.mjs')).href);
const CAP = 10_000;
const SID = 'sess-room';

let project;
beforeEach(() => { project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'bh24-x6-reinject-')); });
afterEach(() => { fs.rmSync(project, { recursive: true, force: true, maxRetries: 5 }); });

const say = (prompt) => captureStep({ projectRoot: project, payload: { hook_event_name: 'UserPromptSubmit', session_id: SID, prompt } });
const reinject = (used) => spawnSync(process.execPath, [path.join(RUNTIME, 'reinject-context.mjs')], {
  cwd: project, encoding: 'utf8', timeout: 30_000,
  input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'compact', session_id: SID, cwd: project }),
  env: { ...process.env, HOME: project, USERPROFILE: project, CLAUDE_PROJECT_DIR: project, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_CONTEXT_USED: String(used) },
});
const routeState = () => {
  fs.mkdirSync(path.join(project, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(project, '.claude/ukit/skill-router-state.json'), JSON.stringify({
    sessionId: SID, ts: Date.now(), requestKey: 'r1', routingContext: { lastExplicitUserPromptText: 'x' },
    routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      completionState: { missingEvidence: ['write-evidence', 'verification-evidence'] } },
  }));
};
async function longMission() {
  for (let i = 0; i < 14; i += 1) await say(`Fix the total in src/m${i}.js so number ${i} is rounded after the tax. Do not change src/keep${i}.js because team ${i} owns it. Add a test for number ${i}.`);
  routeState();
}

describe('the restore step fits what is left of the entry', () => {
  it('never passes 10,000 characters together with what came before, however much that was', async () => {
    await longMission();
    for (const used of [6000, 8100, 8500, 9000, 9500]) {
      const { stdout, status } = reinject(used);
      expect(status, String(used)).toBe(0);
      expect(stdout.length + used, String(used)).toBeLessThanOrEqual(CAP);
    }
  }, 120_000);

  it('with little room the hint block goes first and the next step stays', async () => {
    await longMission();
    const { stdout } = reinject(8500);
    expect(stdout).not.toContain('PROJECT CONTEXT (post-compaction)');
    expect(stdout).toMatch(/^NEXT: /m);
  });
});
