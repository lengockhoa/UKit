// Shared lane-S settings-sweep helpers (no test cases here): temp projects whose
// .ukit/storage/config.json carries the toggle under test, and the real route CLI runner.
// Every test file restores/removes the config in its own afterEach.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const ROUTE_TASK_CLI = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'route-task.mjs');

const dirs = [];
export const mkTmp = (prefix = 'ukit-b29s-') => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
  dirs.push(d);
  return d;
};
export const cleanTmp = () => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); };

export const configPath = (root) => path.join(root, '.ukit', 'storage', 'config.json');

/** Write a toggle into the project's real .ukit/storage/config.json (never a synthetic key). */
export const setConfig = (root, obj) => {
  const f = configPath(root);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(obj));
};

export const clearConfig = (root) => { fs.rmSync(configPath(root), { force: true }); };

export const readConfig = (root) => {
  try { return JSON.parse(fs.readFileSync(configPath(root), 'utf8')); } catch { return null; }
};

/** One real route CLI run against the temp project (root passed via --root, like the hook does). */
export const runRoute = (root, args) => new Promise((resolve) => {
  execFile(process.execPath, [ROUTE_TASK_CLI, '--root', root, ...args], { cwd: REPO, encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 },
    (err, stdout, stderr) => resolve({ code: err && typeof err.code === 'number' ? err.code : (err ? 1 : 0), stdout, stderr }));
});
