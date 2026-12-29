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
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-route-'));
  dirs.push(root);
  const proj = path.join(root, 'proj');
  const home = path.join(root, 'home');
  await fs.mkdir(home, { recursive: true });
  await fs.cp(template, path.join(proj, '.claude'), { recursive: true });
  const env = { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: path.join(home, 'codex'), CLAUDE_PROJECT_DIR: proj };
  const file = path.join(proj, '.ukit/storage/cache/route-state/s1.json');
  const route = () => spawnSync(process.execPath, [path.join(proj, '.claude/ukit/index/route-task.mjs'), '--prompt', 'fix bug in a.js', '--session-id', 's1'], { cwd: proj, env, encoding: 'utf8', timeout: 30000 });
  const hook = (prompt = 'fix bug in a.js') => spawnSync('bash', [path.join(proj, '.claude/hooks/skill-router.sh')], {
    cwd: proj, env, encoding: 'utf8', timeout: 30000,
    input: JSON.stringify({ prompt, session_id: 's1', hook_event_name: 'UserPromptSubmit', cwd: proj }),
  });
  return { file, route, hook };
}

const damaged = ['', '{"sessionId":"s1","taskInst'];

describe('a half-written session route file', () => {
  it.each(damaged)('is rewritten by the next route-task run (%j)', async (bytes) => {
    const { file, route } = await project();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
    expect(route().status).toBe(0);
    expect(JSON.parse(await fs.readFile(file, 'utf8')).sessionId).toBe('s1');
  });

  it.skipIf(process.platform === 'win32').each(damaged)('is rewritten by the next prompt hook (%j)', async (bytes) => {
    const { file, hook } = await project();
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, bytes);
    const result = hook();
    expect(result.stdout + result.stderr).not.toContain('existing session route unavailable');
    expect(JSON.parse(await fs.readFile(file, 'utf8')).sessionId).toBe('s1');
  });

  it.skipIf(process.platform === 'win32').each(damaged)('keeps an owner STOP the shared state still shows (%j)', async (bytes) => {
    const { file, hook } = await project();
    hook();
    hook('stop');
    expect(JSON.parse(await fs.readFile(file, 'utf8')).ownerControl?.kind).toBe('stop');
    await fs.writeFile(file, bytes);
    hook('what is the status?');
    expect(JSON.parse(await fs.readFile(file, 'utf8')).ownerControl?.kind).toBe('stop');
  });

  it('still refuses a route that names another session, and keeps it', async () => {
    const { file, route } = await project();
    const foreign = JSON.stringify({ sessionId: 's2', taskInstanceId: 't2' });
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, foreign);
    expect(route().stderr).toContain('existing session route unavailable');
    expect(await fs.readFile(file, 'utf8')).toBe(foreign);
  });
});
