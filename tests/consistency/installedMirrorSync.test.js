import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { buildPathConfig } from '../../src/core/paths.js';
import { GATEWAY_RESILIENCE_ENV_DEFAULTS } from '../../src/core/gatewayResilienceEnv.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const TOOL = path.join(PACKAGE_ROOT, 'scripts', 'install', 'sync-installed-mirror.mjs');

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-mirror-sync-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

// The fixture mirror is produced by the real install pipeline, so "clean" means
// exactly what `ukit install` would write — including rendered tokens and the
// gateway-injected env keys.
async function seedMirror() {
  await runInstallPipeline({
    packageVersion: '0.0.0-test',
    pathConfig: buildPathConfig({ packageRoot: PACKAGE_ROOT, projectRoot: tmpDir }),
    dryRun: false,
  });
}

function runTool(args = []) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [TOOL, ...args],
      { cwd: tmpDir, timeout: 120_000 },
      (error, stdout, stderr) => {
        resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr });
      },
    );
  });
}

describe('installed mirror sync tool', { timeout: 120_000 }, () => {
  it('reports no drift and exits 0 when the mirror matches the templates', async () => {
    await seedMirror();

    const { code, stdout, stderr } = await runTool(['--check']);

    expect(stderr).toBe('');
    expect(stdout).not.toMatch(/DRIFT|MIRROR-ONLY/);
    expect(code).toBe(0);
  });

  it('restores drifted mirror files — raw text and an unrendered token copy — and then reports clean', async () => {
    await seedMirror();

    const plainRelative = '.claude/ukit/runtime/task-watchdog.mjs';
    const plainPath = path.join(tmpDir, plainRelative);
    await fs.writeFile(plainPath, '// locally drifted\n', 'utf8');

    // C5's second failure mode: a raw `cp` of a tokenized template leaves the literal
    // `{{ token }}` in the mirror, which a byte-compare against the template accepts.
    const tokenRelative = '.claude/hooks/session-start.md';
    const tokenPath = path.join(tmpDir, tokenRelative);
    await fs.writeFile(
      tokenPath,
      await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', tokenRelative), 'utf8'),
      'utf8',
    );

    const check = await runTool(['--check']);
    expect(check.code).not.toBe(0);
    expect(check.stdout).toContain(plainRelative);
    expect(check.stdout).toContain(tokenRelative);

    const apply = await runTool([]);
    expect(apply.code).toBe(0);

    const plainTemplateBytes = await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', plainRelative));
    expect((await fs.readFile(plainPath)).equals(plainTemplateBytes)).toBe(true);

    const restoredTokens = await fs.readFile(tokenPath, 'utf8');
    expect(restoredTokens).not.toContain('{{');
    expect(restoredTokens).not.toBe(await fs.readFile(path.join(PACKAGE_ROOT, 'template_project', tokenRelative), 'utf8'));

    const recheck = await runTool(['--check']);
    expect(recheck.stdout).not.toMatch(/DRIFT|MIRROR-ONLY/);
    expect(recheck.code).toBe(0);
  });

  it('compares settings.json section-wise: managed env keys are tolerated in either direction', async () => {
    await seedMirror();

    const settingsPath = path.join(tmpDir, '.claude', 'settings.json');
    const settings = JSON.parse(await fs.readFile(settingsPath, 'utf8'));
    // Both managed keys present, one carrying a user override — the exact states
    // `applyGatewayResilienceEnv` can legitimately leave behind. Neither may read as drift,
    // because whole-file byte identity with the rendered template is impossible by design.
    settings.env = {
      ...settings.env,
      ...GATEWAY_RESILIENCE_ENV_DEFAULTS,
      CLAUDE_STREAM_IDLE_TIMEOUT_MS: '900000',
    };
    await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');

    const tolerated = await runTool(['--check']);
    expect(tolerated.stdout).not.toMatch(/DRIFT|MIRROR-ONLY/);
    expect(tolerated.code).toBe(0);

    // A meaningful settings change must still be caught: the carve-out is scoped to the
    // two gateway keys, not a licence to ignore the rest of the file.
    settings.env.CLAUDE_CODE_AUTO_COMPACT_WINDOW = '999999';
    await fs.writeFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`, 'utf8');

    const stale = await runTool(['--check']);
    expect(stale.code).not.toBe(0);
    expect(stale.stdout).toContain('.claude/settings.json');
  });

  it('F-3: protected runtime state under .ukit/storage is reported but is not drift, never rewritten or deleted', async () => {
    await seedMirror();
    const state = path.join(tmpDir, '.claude', 'ukit', 'runtime', '.ukit', 'storage', 'cache', 'task-watchdog', 'state.json');
    await fs.mkdir(path.dirname(state), { recursive: true });
    await fs.writeFile(state, '{"owner":"runtime"}\n', 'utf8');

    const check = await runTool(['--check']);
    expect(check.stdout).toContain('RUNTIME-STATE .claude/ukit/runtime/.ukit/storage/cache/task-watchdog/state.json');
    expect(check.stdout).not.toMatch(/DRIFT|MIRROR-ONLY/);
    expect(check.code).toBe(0);

    await runTool([]);
    await expect(fs.readFile(state, 'utf8')).resolves.toBe('{"owner":"runtime"}\n');

    // Negative control: a stray non-state file beside it still fails the check.
    await fs.writeFile(path.join(tmpDir, '.claude', 'ukit', 'runtime', 'stray-next-to-state.mjs'), '//x\n', 'utf8');
    const stray = await runTool(['--check']);
    expect(stray.code).not.toBe(0);
    expect(stray.stdout).toContain('MIRROR-ONLY .claude/ukit/runtime/stray-next-to-state.mjs');
  });
  it('reports a mirror-only file instead of deleting it', async () => {
    await seedMirror();

    const strayPath = path.join(tmpDir, '.claude', 'ukit', 'runtime', 'stray-mirror-only.mjs');
    await fs.writeFile(strayPath, '// not shipped by any template\n', 'utf8');

    const check = await runTool(['--check']);
    expect(check.code).not.toBe(0);
    expect(check.stdout).toContain('.claude/ukit/runtime/stray-mirror-only.mjs');
    expect(check.stdout).toContain('MIRROR-ONLY');

    const apply = await runTool([]);
    expect(apply.stdout).toContain('.claude/ukit/runtime/stray-mirror-only.mjs');
    await expect(fs.readFile(strayPath, 'utf8')).resolves.toBe('// not shipped by any template\n');
  });
});
