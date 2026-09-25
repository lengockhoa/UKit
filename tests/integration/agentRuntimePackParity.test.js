import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);

const AGENT_RUNTIME_MODULES = [
  'adapters.js',
  'artifacts.js',
  'completionGate.js',
  'context.js',
  'contract.js',
  'diagnostics.js',
  'evaluation.js',
  'eventStore.js',
  'liveness.js',
  'planCompiler.js',
  'promotion.js',
  'qualityComparison.js',
  'recovery.js',
  'resourcePolicy.js',
  'runtimeSupport.js',
  'supervisor.js',
  'vmEngine.js',
];

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-agent-runtime-pack-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

async function getPackedPaths() {
  const cacheDir = path.join(tmpDir, 'npm-cache');
  await fs.mkdir(cacheDir, { recursive: true });

  const { stdout } = await execFileAsync(
    'npm',
    ['pack', '--dry-run', '--json'],
    {
      cwd: PACKAGE_ROOT,
      env: { ...process.env, npm_config_cache: cacheDir },
    },
  );
  const [packMeta] = JSON.parse(stdout);
  return new Set(packMeta.files.map((entry) => entry.path));
}

describe('agentRuntime pack parity', { timeout: 60_000 }, () => {
  it('ships every src/core/agentRuntime module in the packed artifact', async () => {
    const packedPaths = await getPackedPaths();
    const missing = AGENT_RUNTIME_MODULES.filter(
      (name) => !packedPaths.has(`src/core/agentRuntime/${name}`),
    );
    expect(missing).toEqual([]);
  });

  it('reports a deliberately absent name as missing (negative control)', async () => {
    const packedPaths = await getPackedPaths();
    const probed = [...AGENT_RUNTIME_MODULES, 'does-not-exist.js'];
    const missing = probed.filter(
      (name) => !packedPaths.has(`src/core/agentRuntime/${name}`),
    );
    expect(missing).toEqual(['does-not-exist.js']);
  });
});
