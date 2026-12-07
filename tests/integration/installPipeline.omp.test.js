import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { runStatus } from '../../src/cli/commands/status.js';
import { fileExists } from '../helpers.js';
import { toSelectedAdapterItemIds, resolveOptionalToolKeys } from '../../src/cli/adapters.js';
import { installFromGolden, disposeGoldens } from '../helpers/installGolden.js';

const PACKAGE_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..',
);
const execFileAsync = promisify(execFile);

let tmpDir;

function computeStructuredRouteFingerprint(state) {
  const payload = {
    // Mirror of buildStructuredRouteFingerprintPayload (route-task.mjs).
    // C85-018 removed the session-volatile continuation/next-action/helper/
    // command fields — same request emits a stable join key now.
    skills: (state.activeSkills ?? []).map((item) => item.id),
    adapter: state.routingContext?.adapter ?? null,
    taskType: state.routingContext?.taskType ?? null,
    previousContextLine: state.previousContext?.line ?? null,
    previousContextIds: [...new Set((state.previousContext?.selectedIds ?? []).filter(Boolean))],
    recentOutputLine: state.recentOutput?.line ?? null,
    policyMode: state.routeSummary?.policyMode ?? null,
    executionMode: state.routeSummary?.executionMode ?? null,
    approachRiskLevel: state.routeSummary?.approachSelector?.riskLevel ?? null,
    approachContextPolicy: state.routeSummary?.approachSelector?.contextPolicy ?? null,
    approachVerificationPolicy: state.routeSummary?.approachSelector?.verificationPolicy ?? null,
    approachCompletionRule: state.routeSummary?.approachSelector?.completionRule ?? null,
    completionRule: state.routeSummary?.executionContract?.completionRule ?? null,
    preferredOrder: [...new Set((state.routeSummary?.preferredOrder ?? []).filter(Boolean))],
  };

  const digest = crypto
    .createHash('sha256')
    .update(JSON.stringify(payload))
    .digest('base64url');
  return `routefp-v3:${digest}`;
}

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-integ-install-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function pathConfig() {
  return {
    projectRoot: tmpDir,
    templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
    manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
    installMetaPath: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'),
    // Mirrors buildPathConfig (src/core/paths.js): production always supplies a
    // backup root, so the suite exercises overwrite_with_backup and the
    // C92-C-02 prune-backup lane rather than the refusal fallback.
    backupRoot: path.join(tmpDir, '.claude', 'ukit', '.ukit', 'backups'),
  };
}

// Install-once: first call per file installs into a golden dir, later calls clone it (tests/helpers/installGolden.js).
async function installOnce(tools) {
  const variant = tools ?? 'default';
  const extra = tools
    ? { selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(tools)) }
    : {};
  if (!(await installFromGolden(tmpDir, variant, extra))) {
    await runInstallPipeline({ packageVersion: '0.1.0-test', pathConfig: pathConfig(), dryRun: false, ...extra });
  }
}

afterAll(() => disposeGoldens());

describe('install pipeline integration (omp adapter)', { timeout: 60_000 }, () => {
  // ── omp adapter tests ──────────────────────────────────────────────────────
  //
  // NOTE: omp is not installed on this machine. Every assertion below is against
  // the generated .omp/ tree and the bridge module's shape -- none of it launches
  // omp. See TASK-008 Discussion for the manual smoke checklist that closes the gap.

  const OMP_PATHS = [
    '.omp/AGENTS.md',
    '.omp/RULES.md',
    '.omp/config.yml',
    '.omp/README.md',
    '.omp/hooks/pre/ukit-bridge.js',
    '.omp/agents/bug-debugger.md',
    '.omp/agents/code-reviewer.md',
    '.omp/agents/feature-implementer.md',
    '.omp/agents/handoff-planner.md',
    '.omp/agents/ukit-small-task-maintainer.md',
    '.omp/agents/ukit-vision-analyst.md',
    '.omp/agents/ukit-deep-reasoner.md',
  ];

  async function installWithTools(toolsArg) {
    return runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
      selectedAdapterItemIds: toSelectedAdapterItemIds(resolveOptionalToolKeys(toolsArg)),
    });
  }

  async function walkRelative(dir, root = dir) {
    const found = [];
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const entryPath = path.join(dir, entry.name);
      if (entry.isDirectory()) found.push(...(await walkRelative(entryPath, root)));
      else found.push(path.relative(root, entryPath).replace(/\\/g, '/'));
    }
    return found;
  }

  // case 1: an exact-set assertion, not a series of exists() checks --
  // autoDiscoverTemplates:false means an undeclared file silently never installs,
  // and the inverse error (an item shipping a file nobody meant to) is invisible
  // to presence-only checks.
  it('--tools=omp installs exactly the 11 omp paths and nothing else under .omp/', async () => {
    await installOnce('omp');

    for (const relPath of OMP_PATHS) {
      expect(await fileExists(path.join(tmpDir, relPath))).toBe(true);
    }

    const installed = (await walkRelative(path.join(tmpDir, '.omp'))).sort();
    expect(installed).toEqual(OMP_PATHS.map((p) => p.slice('.omp/'.length)).sort());
  });

  // case 2
  it('--tools=omp installs no other optional adapter, but still installs .claude/', async () => {
    await installOnce('omp');

    expect(await fileExists(path.join(tmpDir, '.codex', 'settings.json'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.codex', 'README.md'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, 'opencode.json'))).toBe(false);

    // .claude/ is not optional -- it is the base install.
    expect(await fileExists(path.join(tmpDir, 'CLAUDE.md'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.claude', 'agents', 'code-reviewer.md'))).toBe(true);
  });

  // case 3
  it('a default install (no --tools) includes omp alongside codex — opencode is gone', async () => {
    await installOnce();

    expect(await fileExists(path.join(tmpDir, '.omp', 'config.yml'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, '.codex', 'settings.json'))).toBe(true);
    expect(await fileExists(path.join(tmpDir, 'opencode.json'))).toBe(false);
  });

  // case 4: absent by design (PLAN.md D10) -- omp's claude provider already reads
  // .claude/skills and .claude/commands, so a native-priority duplicate buys nothing.
  it('creates no omp symlinks', async () => {
    await installOnce('omp');

    for (const forbidden of ['skills', 'commands', 'ukit']) {
      await expect(fs.lstat(path.join(tmpDir, '.omp', forbidden))).rejects.toThrow();
    }
  });

  // case 5: .omp/AGENTS.md must import the root AGENTS.md, not duplicate it.
  it('installs an .omp/AGENTS.md that imports rather than duplicates the root AGENTS.md', async () => {
    await installOnce('omp');

    const ompAgents = await fs.readFile(path.join(tmpDir, '.omp', 'AGENTS.md'), 'utf8');
    const rootAgents = await fs.readFile(path.join(tmpDir, 'AGENTS.md'), 'utf8');

    expect(ompAgents).toContain('@../AGENTS.md');
    expect(ompAgents.split('\n').length).toBeLessThan(40);
    expect(rootAgents.trim()).not.toBe('');

    // No 200-character run is shared between the two files.
    const shared = [];
    for (let i = 0; i + 200 <= ompAgents.length; i += 1) {
      if (rootAgents.includes(ompAgents.slice(i, i + 200))) shared.push(i);
    }
    expect(shared).toEqual([]);
  });

  // case 6: as close to "omp would load this" as we can get without the runtime.
  it('installs a bridge that is a loadable omp hook module with a callable default export', async () => {
    await installOnce('omp');

    const bridgePath = path.join(tmpDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js');
    const source = await fs.readFile(bridgePath, 'utf8');
    expect(source.trim()).not.toBe('');
    expect(source).toContain('export default function hook');

    const module = await import(pathToFileURL(bridgePath).href);
    expect(typeof module.default).toBe('function');
  });

  // case 7: run the real binary, not resolveOptionalToolKeys. The filesystem assertions
  // below are only meaningful if something actually tried to install into tmpDir first —
  // against a never-touched directory they would pass even if the error path did write.
  it('--tools=antigravity fails cleanly with no partial write', async () => {
    const result = await execFileAsync(
      'node',
      [path.join(PACKAGE_ROOT, 'bin', 'ukit'), 'install', '--tools=antigravity'],
      { cwd: tmpDir },
    ).then(
      ({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
      (error) => ({ code: error.code ?? 1, stdout: error.stdout ?? '', stderr: error.stderr ?? '' }),
    );

    expect(result.code).not.toBe(0);
    expect(result.stderr).toMatch(/Antigravity/);
    expect(result.stderr).toMatch(/removed/);
    // A raw stack trace here would mean the CLI crashed rather than rejecting the flag.
    expect(result.stderr).not.toMatch(/^\s+at /m);

    await expect(fs.lstat(path.join(tmpDir, '.antigravity'))).rejects.toThrow();
    expect(await fileExists(path.join(tmpDir, '.omp', 'config.yml'))).toBe(false);
    expect(await fileExists(path.join(tmpDir, '.codex', 'settings.json'))).toBe(false);
    // The rejection must come before any adapter is written, including the always-on one.
    expect(await fileExists(path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json'))).toBe(
      false,
    );
  });

  // case 8: legacy migration. A pre-2.2.0 install left .antigravity/ links behind;
  // only this prune pass ever revisits them.
  it('install prunes a stale .antigravity/ symlink from a prior install', async () => {
    await installOnce();

    // Seed what a pre-2.2.0 install would have left: a real symlink plus its metadata entry.
    const stalePath = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(path.join(tmpDir, '.antigravity'), { recursive: true });
    await fs.symlink(path.join(tmpDir, '.claude', 'skills'), stalePath, 'dir');

    const metaPath = pathConfig().installMetaPath;
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    meta.files.push({ p: '.antigravity/skills', t: 'link' });
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

    await runInstallPipeline({
      packageVersion: '0.1.0-test',
      pathConfig: pathConfig(),
      dryRun: false,
    });

    await expect(fs.lstat(stalePath)).rejects.toThrow();
    const after = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    const trackedPaths = after.files.map((entry) => (typeof entry === 'string' ? entry : entry.p));
    expect(trackedPaths).not.toContain('.antigravity/skills');
  });

  // case 8, second half: the same prune must not eat a real directory the user owns.
  it('install skips a real .antigravity/ directory and preserves its content', async () => {
    await installOnce();

    const userDir = path.join(tmpDir, '.antigravity', 'skills');
    await fs.mkdir(userDir, { recursive: true });
    await fs.writeFile(path.join(userDir, 'mine.md'), 'user content');

    const metaPath = pathConfig().installMetaPath;
    const meta = JSON.parse(await fs.readFile(metaPath, 'utf8'));
    meta.files.push({ p: '.antigravity/skills', t: 'link' });
    await fs.writeFile(metaPath, JSON.stringify(meta, null, 2));

    const warnings = [];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation((...args) => {
      warnings.push(args.join(' '));
    });
    try {
      await runInstallPipeline({
        packageVersion: '0.1.0-test',
        pathConfig: pathConfig(),
        dryRun: false,
      });
    } finally {
      warnSpy.mockRestore();
    }

    expect(await fs.readFile(path.join(userDir, 'mine.md'), 'utf8')).toBe('user content');
    expect(warnings.join('\n')).toContain('possible user content');
  });

  // case 9: round-trip. The 11 strings here must match the manifest AND the
  // uninstall list -- a mismatch between those two surfaces exactly here.
  it('uninstall removes .omp/ but keeps unmanaged content', async () => {
    await installOnce('omp');
    await fs.writeFile(path.join(tmpDir, '.omp', 'notes.md'), 'my notes');

    await uninstallUkit({ projectRoot: tmpDir });

    for (const relPath of OMP_PATHS) {
      expect(await fileExists(path.join(tmpDir, relPath))).toBe(false);
    }
    expect(await fileExists(path.join(tmpDir, '.omp', 'notes.md'))).toBe(true);
  });

  // case 11
  it('leaves no Antigravity surface after a default install', async () => {
    await installOnce();

    await expect(fs.lstat(path.join(tmpDir, '.antigravity'))).rejects.toThrow();

    const output = [];
    const logSpy = vi.spyOn(console, 'log').mockImplementation((...args) => {
      output.push(args.join(' '));
    });
    try {
      await runStatus({ projectRoot: tmpDir });
    } finally {
      logSpy.mockRestore();
    }

    const combined = output.join('\n');
    expect(combined).toContain('Oh My Pi (omp)');
    expect(combined).not.toContain('Antigravity');
  });
});
