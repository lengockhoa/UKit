import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const PROMPT = 'fix the crash in src/parse.js when the token is empty; the README and changelog are unrelated';

export function makeProject(prefix = 'w143-adapt-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.cpSync(path.join(ROOT, 'template_user', 'playbooks'), path.join(dir, '.ukit', 'playbooks'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.ukit', 'storage'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'src'));
  fs.writeFileSync(path.join(dir, 'src', 'parse.js'), 'export const a = 1;\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', type: 'module' }));
  return dir;
}

export function installHook(dir) {
  fs.cpSync(path.join(ROOT, 'template_project', '.claude'), path.join(dir, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ model: 'sonnet' }));
  const stage = { stage: 'default' };
  fs.writeFileSync(path.join(dir, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ routing: { routeSchema: stage, rigor: stage, fastPath: stage, escalation: stage } }));
}

export function runHook(dir, prompt, sessionId = 's1') {
  const r = spawnSync('bash', [path.join(dir, '.claude', 'hooks', 'skill-router.sh')], {
    input: JSON.stringify({ session_id: sessionId, cwd: dir, hook_event_name: 'UserPromptSubmit', prompt }),
    encoding: 'utf8',
    env: { ...process.env, CLAUDE_PROJECT_DIR: dir, ANTHROPIC_MODEL: '' },
  });
  const statePath = path.join(dir, '.claude', 'ukit', 'skill-router-state.json');
  const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf8')) : null;
  return { stdout: r.stdout, status: r.status, state };
}
