// Test-only stand-in for the retired .sh staging wrappers: stage stdin into INPUT_FILE, set
// PROJECT_ROOT, run the hook's .mjs entry (module direct-run / *-core CLI) and mirror its exit.
// Behaviour under test lives in the .mjs; this only supplies the env contract the wrapper did.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TARGETS = {
  'block-dangerous': 'hooks/block-dangerous.mjs',
  'protect-files': 'hooks/protect-files.mjs',
  'auto-allow-bash': 'ukit/runtime/auto-allow-bash-core.mjs',
  'context-hardcap-gate': 'ukit/runtime/context-hardcap-core.mjs',
  'verification-guard': 'ukit/runtime/verification-guard-core.mjs',
};

export function runCli(name, { claudeDir = process.env.UKIT_TEST_CLAUDE_DIR || path.join(REPO, 'template_project/.claude') } = {}) {
  const input = fs.readFileSync(0);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hook-cli-'));
  const file = path.join(tmp, 'in.json');
  fs.writeFileSync(file, input);
  try {
    const res = spawnSync('node', [path.join(claudeDir, TARGETS[name])], {
      env: { ...process.env, INPUT_FILE: file, PROJECT_ROOT: process.env.CLAUDE_PROJECT_DIR || process.cwd() },
      encoding: 'utf8',
    });
    if (res.stdout) process.stdout.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
    // The core CLIs SIGKILL themselves after announcing a deadline degrade; the retired wrapper reported that as exit 0.
    process.exitCode = res.status ?? (res.signal && res.stdout ? 0 : 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
