// Shared harness: a real `runInstallPipeline` consumer (not a copy of template_project) driven through the installed hook.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

export const REPO = path.resolve(import.meta.dirname, '../..');
export async function installConsumer() {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'w163-inst-'));
  const pathConfig = {
    projectRoot: tmp, templatesRoot: path.join(REPO, 'template_project'), manifestPath: path.join(REPO, 'manifests/platform.full.yaml'),
    installMetaPath: path.join(tmp, '.claude/ukit/.ukit/install.json'), backupRoot: path.join(tmp, '.claude/ukit/.ukit/backups'),
  };
  const install = () => runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig, dryRun: false });
  await install();
  return { tmp, install, rm: () => fs.rm(tmp, { recursive: true, force: true }) };
}
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(UKIT_|CLAUDE_|CODEX_|OMP_)/.test(k)));
export function hookRunner(root) {
  return (payload) => {
    const r = spawnSync(process.execPath, [path.join(root, '.claude/ukit/runtime/hook-chain-runner.mjs'), '--emit-verdict', '-', `${path.join(root, '.claude/hooks/mission-capture.mjs')}:8`], {
      cwd: root, input: JSON.stringify({ session_id: 's1', ...payload }), encoding: 'utf8', env: { ...cleanEnv(), CLAUDE_PROJECT_DIR: root }, timeout: 30000,
    });
    const line = r.stdout.split('\n').find((l) => l.includes('permissionDecision'));
    return { code: r.status, verdict: line ? JSON.parse(line).hookSpecificOutput : null, stderr: r.stderr };
  };
}
export async function dispatches(root) {
  const base = path.join(root, '.ukit/storage/mission');
  const id = (await fs.readdir(base)).find((n) => n.startsWith('M-'));
  const text = await fs.readFile(path.join(base, id, 'events.jsonl'), 'utf8');
  return text.split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === 'dispatch');
}
