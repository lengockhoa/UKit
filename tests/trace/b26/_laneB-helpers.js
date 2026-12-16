// Shared temp-project helpers for the lane B trace files (no test cases here).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ensureMission } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const roots = [];
export function mkRoot(prefix = 'ukit-b26-') {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  roots.push(d);
  return d;
}
export function cleanRoots() {
  while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true });
}

export function setup(sessionKey = 's1', root = mkRoot()) {
  const { missionId } = ensureMission({ projectRoot: root, sessionKey });
  return { projectRoot: root, missionId, sessionKey };
}

const GIT_ID = ['-c', 'user.email=b26@example.invalid', '-c', 'user.name=b26', '-c', 'commit.gpgsign=false'];
export const git = (cwd, ...args) => execFileSync('git', [...GIT_ID, ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export function gitInit(root) {
  git(root, 'init', '-q', '-b', 'main');
  fs.writeFileSync(path.join(root, 'README.md'), 'b26\n');
  git(root, 'add', 'README.md');
  git(root, 'commit', '-q', '-m', 'init');
  return git(root, 'rev-parse', 'HEAD');
}

// Real CLI entry point (`ukit mission ...`), output captured; process.exitCode restored after each call.
export async function cli(projectRoot, sessionKey, ...argv) {
  const lines = [];
  const saved = process.exitCode;
  process.exitCode = undefined;
  try {
    await runMission({ projectRoot, argv: [...argv, '--session', sessionKey], log: (l) => lines.push(String(l)) });
    return { out: lines.join('\n'), exitCode: process.exitCode ?? 0 };
  } finally {
    process.exitCode = saved;
  }
}
