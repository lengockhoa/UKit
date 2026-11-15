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

// 3.5.4: modules under src/core/agentRuntime/ that no packed file imports (static, dynamic or
// by string); reachable only from tests and repo-only scripts. They are deliberately excluded from
// the tarball (package.json `files` negations + APPROVED_PACK_EXCLUSIONS). Anything else in the
// directory must ship. Adding a module to this list needs the same evidence the exclusion needs.
const REPO_ONLY = [
  'completionGate.js', // only qualityComparison.js (itself repo-only) imports it
  'context.js', // tests only; flag decisionRuntime.context has no loader
  'qualityComparison.js', // tests only
  'resourcePolicy.js', // only decision/runtimeScheduler.js (repo-only) + a bench script
  'runtimeSupport.js', // tests + a repo doc example only
];

const AGENT_RUNTIME_DIR = path.join(PACKAGE_ROOT, 'src', 'core', 'agentRuntime');

// Derived from disk so a newly added module is automatically required to ship (or be listed above).
const ALL_MODULES = (await fs.readdir(AGENT_RUNTIME_DIR)).filter((n) => n.endsWith('.js')).sort();
const SHIPPED_MODULES = ALL_MODULES.filter((n) => !REPO_ONLY.includes(n));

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
  it('REPO_ONLY entries exist on disk (no stale list)', () => {
    expect(REPO_ONLY.filter((n) => !ALL_MODULES.includes(n))).toEqual([]);
    expect(SHIPPED_MODULES.length).toBeGreaterThan(0);
  });

  it('ships every non-repo-only src/core/agentRuntime module in the packed artifact', async () => {
    const packedPaths = await getPackedPaths();
    const missing = SHIPPED_MODULES.filter(
      (name) => !packedPaths.has(`src/core/agentRuntime/${name}`),
    );
    expect(missing).toEqual([]);
  });

  it('does not pack any REPO_ONLY module', async () => {
    const packedPaths = await getPackedPaths();
    const leaked = REPO_ONLY.filter((name) => packedPaths.has(`src/core/agentRuntime/${name}`));
    expect(leaked).toEqual([]);
  });

  it('reports a deliberately absent name as missing (negative control)', async () => {
    const packedPaths = await getPackedPaths();
    const probed = [...SHIPPED_MODULES, 'does-not-exist.js'];
    const missing = probed.filter(
      (name) => !packedPaths.has(`src/core/agentRuntime/${name}`),
    );
    expect(missing).toEqual(['does-not-exist.js']);
  });
});
