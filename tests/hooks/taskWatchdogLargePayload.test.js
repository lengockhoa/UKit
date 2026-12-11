import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const ROOT = process.cwd();
const HOOK = path.join(ROOT, 'template_project', '.claude', 'hooks', 'task-watchdog.sh');

function run(input, projectRoot) {
  return spawnSync('bash', [HOOK], {
    input,
    encoding: 'utf8',
    timeout: 20000,
    killSignal: 'SIGKILL',
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectRoot },
  });
}

describe('task-watchdog: large complete payloads stage without a false truncation notice', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-wd-big-'));
  const rt = path.join(root, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(rt, { recursive: true });
  fs.writeFileSync(
    path.join(rt, 'stop-coordinator.mjs'),
    "let b='';process.stdin.on('data',c=>b+=c);process.stdin.on('end',()=>{let ok=false;try{JSON.parse(b);ok=true}catch{}process.stdout.write(JSON.stringify({systemMessage:'coordinator-saw-'+(ok?'complete':'broken')})+'\\n')});\n",
  );

  it('200 KiB Stop payload settles silently (v4: Stop is not a decision point)', () => {
    const payload = JSON.stringify({ hook_event_name: 'Stop', session_id: 's1', last_assistant_message: 'x'.repeat(200 * 1024) });
    const r = run(payload, root);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('stdin staging');
    expect(r.stdout).toContain('coordinator-saw-complete'); // v3.9: shim forwards to the coordinator
  });

  it('200 KiB PostToolUse payload (event name after big output) emits no truncation notice', () => {
    const payload = JSON.stringify({ tool_response: 'y'.repeat(200 * 1024), hook_event_name: 'PostToolUse' });
    const r = run(payload, root);
    expect(r.status).toBe(0);
    expect(r.stdout).not.toContain('stdin staging');
  });

  it('payload beyond the cap still fails open with exit 0', () => {
    const payload = JSON.stringify({ hook_event_name: 'Stop', pad: 'z'.repeat(3 * 1024 * 1024) });
    const r = run(payload, root);
    expect(r.status).toBe(0);
  });
});
