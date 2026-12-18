// Golden-clone fixture for the guidance-binding suites: the "in-flight CODING task" precondition is routed once
// per surface (hook / canonical hook / CLI / canonical CLI) and every test clones that routed tree instead of
// paying a real router spawn plus a runtime copy per case. The assertions still spawn the real surface for the
// guidance turn itself, so only the precondition is shared.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { cloneTree } from './fastFixture.js';

export const CODING = 'Fix the bug in src/auth/login.js where the OMP config merge crashes, then add regression tests and verify';
const TEMPLATE_INDEX = path.resolve('template_project/.claude/ukit/index');
const SURFACES = {
  hook: { hook: path.resolve('template_project/.claude/hooks/skill-router.sh') },
  canon: { hook: path.resolve('.claude/hooks/skill-router.sh') },
  cli: { cli: path.join(TEMPLATE_INDEX, 'route-task.mjs') },
  cliCanon: { cli: path.resolve('.claude/ukit/index/route-task.mjs') },
};

let base = null;
const goldens = new Map();

function buildBase() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guidance-golden-'));
  fs.mkdirSync(path.join(dir, '.claude/skills/debugging-toolkit'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.claude/skills/debugging-toolkit/SKILL.md'), '# d\n');
  fs.cpSync(path.resolve('template_project/.claude/ukit/runtime'), path.join(dir, '.claude/ukit/runtime'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.claude/ukit/index'), { recursive: true });
  fs.copyFileSync(path.join(TEMPLATE_INDEX, 'route-catalog.mjs'), path.join(dir, '.claude/ukit/index/route-catalog.mjs'));
  fs.copyFileSync(path.join(TEMPLATE_INDEX, 'lane-signals.mjs'), path.join(dir, '.claude/ukit/index/lane-signals.mjs'));
  return dir;
}

// A fresh project tree (runtime + catalog + one skill), cloned from a once-built base.
export function freshRoot() {
  base ??= buildBase();
  return cloneTree(base, fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-guidance-bind-')));
}

// Overlay the routed-CODING tree for a surface onto `root` (which must not hold route state yet).
export function seedCoding(surface, root) {
  const spec = SURFACES[surface];
  if (!spec) throw new Error(`unknown surface ${surface}`);
  if (fs.existsSync(path.join(root, '.claude/ukit/skill-router-state.json'))) throw new Error('seedCoding must be the first routing step of a test');
  if (!goldens.has(surface)) {
    const dir = freshRoot();
    const res = spec.hook
      ? spawnSync(spec.hook, [], { cwd: dir, env: { ...process.env, CLAUDE_PROJECT_DIR: dir, UKIT_HOOK_DEADLINE_MS: '15000', UKIT_HOOK_STAGE_MS: '15000' }, input: JSON.stringify({ session_id: 'S1', prompt: CODING }), encoding: 'utf8' })
      : spawnSync(process.execPath, [spec.cli, CODING, '--root', dir, '--session-id', 'S1', '--adapter', 'codex'], { cwd: path.resolve('.'), env: { ...process.env, UKIT_SELF_IMPROVE: '0' }, encoding: 'utf8' });
    if (res.status !== 0) throw new Error(`golden ${surface} route failed: ${res.stderr}`);
    goldens.set(surface, dir);
  }
  cloneTree(goldens.get(surface), root);
}

export function disposeGoldens() {
  for (const dir of [base, ...goldens.values()]) if (dir) fs.rmSync(dir, { recursive: true, force: true });
  base = null;
  goldens.clear();
}

// Async stand-in for spawnSync (same { status, stdout, stderr } shape) so concurrent cases overlap their child
// processes. A hook that exits before reading stdin makes the stdin write raise EPIPE: swallow it.
export function spawnAsync(cmd, args, { input, encoding, ...opts } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { ...opts, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = ''; let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (d) => { stdout += d; });
    child.stderr.setEncoding('utf8').on('data', (d) => { stderr += d; });
    child.stdin.on('error', () => {});
    child.on('error', reject);
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
    child.stdin.end(input ?? '');
  });
}
