// Shared helpers for the w131 mission tests: disposable git repo + codex-shaped capture + closure check.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { setup } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';

export const git = (c, ...a) => execFileSync('git', ['-c', 'user.name=w131', '-c', 'user.email=w131@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: c.projectRoot, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
export const write = (c, rel, body) => { const f = path.join(c.projectRoot, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body); };
export const lib = (c) => ({ projectRoot: c.projectRoot, missionId: c.missionId });
export const check = (c, sessionKey = c.sessionKey) => closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey });
export const cap = (c, prompt, sessionKey = c.sessionKey, harness = 'codex') => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: sessionKey, ukit_harness: harness } });
export async function repo(sessionKey = 's1') {
  const c = await setup(sessionKey);
  git(c, 'init', '-q');
  write(c, '.gitignore', '.ukit\n'); write(c, 'src/a.js', 'export const a = 1;\n');
  git(c, 'add', '.'); git(c, 'commit', '-qm', 'init');
  return c;
}
