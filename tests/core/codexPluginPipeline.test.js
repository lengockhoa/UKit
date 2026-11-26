// Fixture test: the plugin step is mocked to throw; a real install must still succeed.
import { describe, it, expect, vi, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

vi.mock('../../src/core/codexPlugin.js', async (importOriginal) => ({
  ...(await importOriginal()),
  installCodexPlugin: vi.fn().mockRejectedValue(new Error('boom')),
}));

import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
let tmpDir;
afterEach(async () => { await fs.rm(tmpDir, { recursive: true, force: true }); });

function pc() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(ROOT, 'template_project'),
    manifestPath: path.join(ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
    backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
  };
}

describe('install pipeline codex plugin step', () => {
  it('a throwing plugin step is advisory; dry-run never spawns', async () => {
    tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-codexplug-'));
    const dry = await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc(), dryRun: true });
    expect(dry.codexPlugin.status).toBe('dry-run');
    const real = await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pc(), dryRun: false });
    expect(real.codexPlugin.status).toBe('failed');
    expect(real.codexPlugin.reason).toContain('boom');
    expect(real.summary).toBeTruthy();
  }, 60000);
});
