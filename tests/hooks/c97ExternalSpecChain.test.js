import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

// TASK-C97-001 (SPEC §5 FR-001): installed-shape wrapper/chain integration.
// Before the fix an absolute external host-plan target crashed the installed
// stale-spec checker (unhandled "Path escapes project root" → exit 1), and
// stale-spec-guard.sh is fail-closed, so the whole chain stopped and the later
// sentinel gate never executed. The chain contract after the fix: the external
// target is a scoped skip (exit 0), the sentinel gate RUNS, and the external
// fixture is never written. Relative escapes / root-as-file keep the enforcing
// CLI contract (exit 2 + blocking systemMessage) and both advisory modes
// (safePatch.advisoryOnly config, UKIT_SAFE_PATCH_ADVISORY=1 env) convert the
// same blocked checker result to exit 0 + ADVISORY + continuation stderr with
// no blocking systemMessage.

const ROOT = path.resolve(import.meta.dirname, '../..');
const RUNNER = path.join(ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'hook-chain-runner.mjs');
const CHAIN_FILES = [
  '.claude/ukit/runtime/text-profile.mjs',
  '.claude/ukit/runtime/safe-patch-core.mjs',
  '.claude/ukit/runtime/mission/worktree-binding.mjs', // imported by safe-patch-core (V5-15)
  '.claude/ukit/runtime/async-lock.mjs',
  '.claude/ukit/index/lib/kit.mjs',
  '.claude/ukit/index/stale-spec-check.mjs',
  '.claude/hooks/stale-spec-guard.mjs',
];

let projectDir; // disposable installed-shape project
let siblingDir; // disposable external "host plan" fixture root — NOT the denied real host plan

async function installChainFixture() {
  for (const rel of CHAIN_FILES) {
    const to = path.join(projectDir, rel);
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(path.join(ROOT, 'template_project', rel), to);
    if (rel.endsWith('.sh')) await fs.chmod(to, 0o755);
  }
}

function writeSentinel(markerPath) {
  const script = path.join(projectDir, 'sentinel.sh');
  fsSync.writeFileSync(
    script,
    `#!/usr/bin/env bash\necho sentinel-executed > "${markerPath}"\necho sentinel-executed\n`,
    { mode: 0o755 },
  );
  return script;
}

function runChain(args, input = '{}', extraEnv = {}) {
  // Host shape: the settings.json hook passes the payload as `-` on stdin;
  // a literal JSON argv payload would bypass the chain input entirely.
  return spawnSync(process.execPath, [RUNNER, '-', ...args], {
    cwd: projectDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, ...extraEnv },
    input,
    encoding: 'utf8',
    timeout: 60000,
  });
}

function runHook(scriptPath, input, extraEnv = {}) {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'tests', 'helpers', 'hook-cli', 'stale-spec-guard.mjs')], {
    cwd: projectDir,
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, ...extraEnv },
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: 60000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function runCheckerJson(input, extraEnv = {}) {
  const result = spawnSync(
    process.execPath,
    [path.join(projectDir, '.claude', 'ukit', 'index', 'stale-spec-check.mjs'), '--json'],
    {
      cwd: projectDir,
      env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, ...extraEnv },
      input: JSON.stringify(input),
      encoding: 'utf8',
      timeout: 60000,
    },
  );
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function externalEditPayload(filePath) {
  return {
    tool_name: 'Edit',
    tool_input: { file_path: filePath, old_string: 'host plan', new_string: 'mutated plan' },
  };
}

beforeEach(async () => {
  projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-chain-'));
  siblingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-chain-sibling-'));
  await installChainFixture();
});

afterEach(async () => {
  await fs.rm(projectDir, { recursive: true, force: true });
  await fs.rm(siblingDir, { recursive: true, force: true });
});

describe('C97 external target through the installed-shape hook chain', () => {
  it('case 2 (regression): external absolute target skips the guard, sentinel gate executes, chain exits 0', async () => {
    const marker = path.join(projectDir, 'sentinel-marker.txt');
    const sentinel = writeSentinel(marker);
    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');
    const externalPlan = path.join(siblingDir, 'host-plan.md');
    const planBytes = '# disposable sibling host plan fixture\n';
    await fs.writeFile(externalPlan, planBytes, 'utf8');
    const payload = externalEditPayload(externalPlan);

    // Bridge mode: structured per-step results.
    const bridge = runChain([guard, sentinel], JSON.stringify(payload));
    expect(bridge.status).toBe(0);
    const aggregate = JSON.parse(bridge.stdout);
    expect(aggregate.results[0].scriptName).toBe('stale-spec-guard.mjs');
    expect(aggregate.results[0].code).toBe(0);
    expect(aggregate.results[0].failureKind).toBe('ok');
    expect(aggregate.results[1].scriptName).toBe('sentinel.sh');
    expect(aggregate.results[1].stdout).toContain('sentinel-executed');

    // Verdict mode: the host-visible contract — exit 0, sentinel context replayed.
    const verdict = runChain(['--emit-verdict', guard, sentinel], JSON.stringify(payload));
    expect(verdict.status).toBe(0);
    expect(verdict.stdout).toContain('sentinel-executed');
    expect(verdict.stderr).not.toContain('Path escapes project root');

    // The sentinel gate really ran; the external fixture was never written.
    await expect(fs.readFile(marker, 'utf8')).resolves.toBe('sentinel-executed\n');
    await expect(fs.readFile(externalPlan, 'utf8')).resolves.toBe(planBytes);
  });

  it('case 4 (security edge, enforcing): ../ traversal blocks with exit 2 and blocking systemMessage', async () => {
    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');
    const result = runHook(guard, externalEditPayload('../host-plan.md'));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('BLOCKED:');
    expect(result.stderr).toContain('invalid-project-target');
    expect(result.stdout).toContain('systemMessage');
  });

  it('case 4b (security edge, enforcing): project root as file_path blocks with exit 2', async () => {
    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');
    const result = runHook(guard, externalEditPayload(projectDir));
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('invalid-project-target');
  });

  it('case 8 (config advisory): checker stays blocked; CLI exits 0 with ADVISORY continuation, no blocking systemMessage', async () => {
    await fs.mkdir(path.join(projectDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ safePatch: { advisoryOnly: true } }),
      'utf8',
    );

    const checker = runCheckerJson(externalEditPayload('../host-plan.md'));
    expect(checker.status).toBe(0);
    const parsed = JSON.parse(checker.stdout);
    expect(parsed.status).toBe('blocked');
    expect(parsed.code).toBe('invalid-project-target');

    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');
    const result = runHook(guard, externalEditPayload('../host-plan.md'));
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('ADVISORY:');
    expect(result.stderr).toContain('invalid-project-target');
    expect(result.stderr).toContain('advisoryOnly=true');
    expect(result.stdout).not.toContain('systemMessage');
  });

  it('case 8 (env advisory): UKIT_SAFE_PATCH_ADVISORY=1 with config false exits 0 with ADVISORY continuation', async () => {
    await fs.mkdir(path.join(projectDir, '.ukit', 'storage'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ safePatch: { advisoryOnly: false } }),
      'utf8',
    );
    const env = { UKIT_SAFE_PATCH_ADVISORY: '1' };

    const checker = runCheckerJson(externalEditPayload('../host-plan.md'), env);
    expect(checker.status).toBe(0);
    const parsed = JSON.parse(checker.stdout);
    expect(parsed.status).toBe('blocked');
    expect(parsed.code).toBe('invalid-project-target');

    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');
    const result = runHook(guard, externalEditPayload('../host-plan.md'), env);
    expect(result.status).toBe(0);
    expect(result.stderr).toContain('ADVISORY:');
    expect(result.stderr).toContain('invalid-project-target');
    expect(result.stderr).toContain('advisoryOnly=true');
    expect(result.stdout).not.toContain('systemMessage');
  });

  it('case f1-e (RED regression): absolute internal ..internal.mjs is not scoped out of the wrapper — structured exit 2', async () => {
    // Root-level dot-name = first path segment — the reviewer's repro shape.
    const dotNameTarget = path.join(projectDir, '..internal.mjs');
    const filler = Array.from({ length: 216 }, (_, i) => `// filler line ${i} — ${'x'.repeat(950)}`).join('\n') + '\n';
    await fs.writeFile(dotNameTarget, filler, 'utf8');
    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');

    const result = runHook(guard, {
      tool_name: 'Edit',
      tool_input: {
        file_path: dotNameTarget,
        old_string: 'const missing anchor c97 = 0;',
        new_string: 'const missing anchor c97 = 1;',
      },
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('invalid-project-target');
    expect(result.stdout).toContain('systemMessage');
  });

  it('case 5 (regression/security): internal stale anchor still blocks with exit 2 through the wrapper', async () => {
    const target = path.join(projectDir, '.claude', 'ukit', 'index', 'worker.mjs');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, 'const uniqueAnchor = 1;\n', 'utf8');
    const guard = path.join(projectDir, '.claude', 'hooks', 'stale-spec-guard.mjs');
    const result = runHook(guard, {
      tool_name: 'Edit',
      tool_input: {
        file_path: '.claude/ukit/index/worker.mjs',
        old_string: 'const missing = 0;',
        new_string: 'const missing = 1;',
      },
    });
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('stale spec');
    expect(result.stdout).toContain('systemMessage');
  });
});
