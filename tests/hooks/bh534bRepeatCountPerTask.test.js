// @test-size small
// A repeat count (and the rescue / smart-tier escalation it drives) belongs to ONE task. Two unrelated requests in a
// row are not a loop: the second must start at one, on the hook path and on the route-task helper path.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const template = fileURLToPath(new URL('../../template_project/.claude', import.meta.url));
const dirs = [];
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function project() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh534b-repeat-'));
  dirs.push(root);
  const proj = path.join(root, 'proj');
  const home = path.join(root, 'home');
  await fs.mkdir(path.join(proj, 'docs'), { recursive: true });
  await fs.mkdir(home, { recursive: true });
  await fs.writeFile(path.join(proj, 'docs', 'MEMORY.md'), '# memory\n');
  await fs.cp(template, path.join(proj, '.claude'), { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, 'codex'), CLAUDE_PROJECT_DIR: proj, UKIT_CODEX_PLUGIN: 'off' };
  const state = async () => JSON.parse(await fs.readFile(path.join(proj, '.claude/ukit/skill-router-state.json'), 'utf8'));
  const route = (prompt) => spawnSync(process.execPath, [path.join(proj, '.claude/ukit/index/route-task.mjs'), prompt, '--session-id', 's1'], { cwd: proj, env, encoding: 'utf8', timeout: 30000 });
  const hook = (prompt) => spawnSync('bash', [path.join(proj, '.claude/hooks/skill-router.sh')], {
    cwd: proj, env, encoding: 'utf8', timeout: 30000,
    input: JSON.stringify({ prompt, session_id: 's1', hook_event_name: 'UserPromptSubmit', cwd: proj }),
  });
  return { route, hook, state };
}

const prompts = ['implement a csv export for the report page', 'add retry logic to the payment client', 'implement a csv export for the report page'];

describe('repeat count across unrelated requests', () => {
  it('route-task: every new request starts at one and is never escalated as a failure loop', async () => {
    const { route, state } = await project();
    for (const prompt of prompts) {
      const out = route(prompt);
      expect(out.status).toBe(0);
      expect(out.stdout).not.toMatch(/^escalationReason: repeat-count/m);
      const { routeSummary } = await state();
      expect(routeSummary.continuationState.repeatCount).toBe(1);
      expect(routeSummary.escalatedTier).toBeUndefined();
    }
  });

  it.skipIf(process.platform === 'win32')('skill router hook: every new request starts at one, with no rescue mode', async () => {
    const { hook, state } = await project();
    const ids = new Set();
    for (const prompt of prompts) {
      expect(hook(prompt).status).toBe(0);
      const s = await state();
      ids.add(s.taskInstanceId);
      expect(s.routeSummary.continuationState).toMatchObject({ repeatCount: 1, rescueMode: null, stuckRisk: null, wideningBlocked: false });
    }
    expect(ids.size).toBe(prompts.length);
  });
});
