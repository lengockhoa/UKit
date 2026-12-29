// @test-size medium
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  cleanupShared,
  execFileAsync,
  installPackedCli,
} from '../helpers/packageArtifactFixture.mjs';

let tmpDir;

afterAll(cleanupShared);

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-package-artifact-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('release artifact smoke: packed project installs', { timeout: process.platform === 'win32' ? 180_000 : 60_000 }, () => {
  it('can install a project from the packed artifact and run the shipped index/router helpers', async () => {
    const projectDir = path.join(tmpDir, 'project');
    await fs.mkdir(path.join(projectDir, 'src', 'components'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'release-smoke-app',
        packageManager: 'yarn@1.22.22',
        dependencies: { react: '^18.2.0' },
        scripts: { test: 'vitest' },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(projectDir, 'src', 'components', 'App.jsx'),
      'export function App() { return <div>Hello</div>; }\n',
      'utf8',
    );

    const artifactRoot = await installPackedCli({ projectDir, args: ['install', '--tools=codex'] });

    // Exercise the consumer's own loader and binary, never a checkout fallback.
    const { prebuildKeyFor, binaryNameFor, sha256File } = await import('../../src/native/prebuilds.js');
    const target = prebuildKeyFor();
    const nativeOff = /^(0|off|false)$/i.test(process.env.UKIT_NATIVE?.trim() ?? '');
    // CI cells are all prebuilt targets: never let CI pass without the installed-binary checks.
    if (process.env.CI) expect({ target, nativeOff }).toMatchObject({ target: expect.any(String), nativeOff: false });
    if (target && !nativeOff) {
      const nativeDir = path.join(projectDir, '.claude', 'ukit', 'native');
      const bin = path.join(nativeDir, binaryNameFor(process.platform));
      const packed = JSON.parse(await fs.readFile(path.join(artifactRoot, 'prebuilds', 'manifest.json'), 'utf8'));
      const installed = JSON.parse(await fs.readFile(path.join(nativeDir, 'manifest.json'), 'utf8'));
      const { sha256, size } = packed.targets[target];
      expect(installed).toMatchObject({ target, sha256, size, version: packed.version });
      expect(await sha256File(bin)).toBe(sha256);
      // Load the loader in a plain child node, as the consumer would: Vite's import transform
      // cannot resolve file URLs with %7E (Windows 8.3 short temp paths such as RUNNER~1).
      const probe = [
        "import { pathToFileURL } from 'node:url';",
        'const [loader, nativeDir] = process.argv.slice(1);',
        'const { resolveNativeBackend, runNativeOp } = await import(pathToFileURL(loader).href);',
        'const options = { nativeDir, env: {}, timeoutMs: 15000 };',
        'const backend = resolveNativeBackend(options);',
        "const handshake = await runNativeOp('handshake', {}, options);",
        'process.stdout.write(JSON.stringify({ backend, handshake }));',
      ].join('\n');
      const loader = path.join(projectDir, '.claude', 'ukit', 'index', 'lib', 'native.mjs');
      const { stdout: probeOut } = await execFileAsync(
        process.execPath,
        ['--input-type=module', '-e', probe, loader, nativeDir],
        { cwd: projectDir },
      );
      const { backend, handshake } = JSON.parse(probeOut);
      expect(backend).toMatchObject({ ok: true, source: 'installed', bin });
      expect(handshake.ok).toBe(true);
      expect(handshake.value.capabilities).toContain('impact');
    }

    await expect(fs.access(path.join(projectDir, 'CLAUDE.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, 'AGENTS.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.codex', 'settings.local.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'settings.local.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, 'opencode.json'))).rejects.toThrow();
    await expect(fs.access(path.join(projectDir, '.claude', 'ukit', 'index', 'build-index.mjs'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.ukit', 'storage', 'config.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.ukit', 'storage', 'cache', 'prompt-cache.json'))).resolves.toBeUndefined();

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], {
      cwd: projectDir,
    });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Package this app into Docker with docker compose',
        '--target',
        'src/components/App.jsx',
        '--adapter',
        'codex',
      ],
      { cwd: projectDir },
    );

    expect(stdout).toContain('docker-packaging');
  });

  it('supports the default packed install path with codex adapter intact', async () => {
    const projectDir = path.join(tmpDir, 'default-install-project');
    await fs.mkdir(path.join(projectDir, 'src', 'lib'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'default-install-project',
        packageManager: 'yarn@1.22.22',
        dependencies: { react: '^18.2.0' },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(projectDir, 'src', 'lib', 'feature.js'),
      'export const feature = true;\n',
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install'] });

    await expect(fs.access(path.join(projectDir, '.codex', 'settings.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'settings.local.json'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'research', 'REFERENCE.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'pptx', 'html2pptx.md'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', '_shared', 'ooxml', 'scripts', 'validate.py'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'pdf', 'scripts', 'fill_fillable_fields.py'))).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.claude', 'skills', 'canvas-design', 'canvas-fonts', 'Outfit-Regular.ttf'))).resolves.toBeUndefined();

    const pptxOoxmlStat = await fs.lstat(path.join(projectDir, '.claude', 'skills', 'pptx', 'ooxml'));
    expect(pptxOoxmlStat.isSymbolicLink()).toBe(true);
  });

  it('installs and routes the hidden DuraOne lane from the packed artifact on nested monorepo layouts', async () => {
    const projectDir = path.join(tmpDir, 'duraone-packed-project');
    await fs.mkdir(path.join(projectDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables'), {
      recursive: true,
    });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'duraone-packed-project',
        packageManager: 'yarn@1.22.22',
        dependencies: {
          nuxt: '^3.0.0',
          pg: '^8.0.0',
        },
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(
      path.join(projectDir, 'apps', 'web', 'FE_DuraOne', 'src', 'composables', 'useAgreement.js'),
      'export function useAgreement() { return true; }\n',
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install'] });

    await expect(
      fs.access(path.join(projectDir, '.claude', 'skills', 'duraone', 'SKILL.md')),
    ).resolves.toBeUndefined();

    await execFileAsync('node', ['.claude/ukit/index/build-index.mjs'], { cwd: projectDir });
    const { stdout } = await execFileAsync(
      'node',
      [
        '.codex/ukit/index/route-task.mjs',
        'Làm theo kiểu của thằng duraone cho agreement composable này',
        '--target',
        'apps/web/FE_DuraOne/src/composables/useAgreement.js',
        '--adapter',
        'codex',
      ],
      { cwd: projectDir },
    );

    expect(stdout).toContain('duraone');
  });

  it('seeds PROJECT_IMPORTANT.md and wires the project-important hook from a packed install', async () => {
    const projectDir = path.join(tmpDir, 'pi-packed-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'pi-packed-project', packageManager: 'yarn@1.22.22' }, null, 2),
      'utf8',
    );

    const artifactRoot = await installPackedCli({ projectDir, args: ['install'] });

    // Seed created with exact template bytes.
    const expected = await fs.readFile(path.join(artifactRoot, 'template_project', 'PROJECT_IMPORTANT.md'));
    const seeded = await fs.readFile(path.join(projectDir, 'PROJECT_IMPORTANT.md'));
    expect(seeded.equals(expected)).toBe(true);

    // Runtime hook installed + executable, plus the runtime modules it resolves.
    const hookPath = path.join(projectDir, '.claude', 'hooks', 'project-important.sh');
    const hookStat = await fs.stat(hookPath);
    expect(hookStat.isFile()).toBe(true);
    if (process.platform !== 'win32') expect(hookStat.mode & 0o111).not.toBe(0); // no exec bit on Windows
    await expect(
      fs.access(path.join(projectDir, '.claude', 'ukit', 'runtime', 'project-important.mjs')),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(projectDir, '.claude', 'ukit', 'runtime', 'sensitive-value-scanner.mjs')),
    ).resolves.toBeUndefined();

    // Settings wiring: SessionStart carries the hook command.
    const settings = JSON.parse(
      await fs.readFile(path.join(projectDir, '.claude', 'settings.json'), 'utf8'),
    );
    const sessionStartCommands = (settings.hooks?.SessionStart ?? [])
      .flatMap((entry) => entry.hooks || [])
      .map((hook) => hook.command || '');
    expect(sessionStartCommands.some((command) => command.includes('project-important.mjs'))).toBe(true);
    // Spec: project-important.sh must run FIRST in SessionStart so the owner
    // instruction reaches the context before any other hook output.
    expect(sessionStartCommands[0]).toContain('project-important.mjs');
  });

  it('keeps owner edits to PROJECT_IMPORTANT.md byte-identical across a packed reinstall', async () => {
    const projectDir = path.join(tmpDir, 'pi-reinstall-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'pi-reinstall-project', packageManager: 'yarn@1.22.22' }, null, 2),
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install'] });

    const ownerBytes = Buffer.from('# Owner rules — do not overwrite.\ncustom line\n', 'utf8');
    await fs.writeFile(path.join(projectDir, 'PROJECT_IMPORTANT.md'), ownerBytes);

    await installPackedCli({ projectDir, args: ['install'] });

    const after = await fs.readFile(path.join(projectDir, 'PROJECT_IMPORTANT.md'));
    expect(after.equals(ownerBytes)).toBe(true);
  });

  it('ships the omp bridge mapping for project-important.sh in a packed omp install', async () => {
    const projectDir = path.join(tmpDir, 'pi-omp-packed-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ name: 'pi-omp-packed-project', packageManager: 'yarn@1.22.22' }, null, 2),
      'utf8',
    );

    await installPackedCli({ projectDir, args: ['install', '--tools=omp'] });

    const bridge = await fs.readFile(
      path.join(projectDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js'),
      'utf8',
    );
    expect(bridge).toContain('project-important.mjs');
    expect(bridge).toMatch(/session_start[^\n]*project-important\.mjs/);
  });

  it('installs the omp adapter from the packed artifact', async () => {
    const projectDir = path.join(tmpDir, 'omp-packed-project');
    await fs.mkdir(path.join(projectDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({
        name: 'omp-packed-project',
        packageManager: 'yarn@1.22.22',
      }, null, 2),
      'utf8',
    );
    await fs.writeFile(path.join(projectDir, 'src', 'feature.js'), 'export const x = 1;\n', 'utf8');

    await installPackedCli({ projectDir, args: ['install', '--tools=omp'] });

    await expect(fs.access(path.join(projectDir, '.omp', 'config.yml'))).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(projectDir, '.omp', 'agents', 'code-reviewer.md')),
    ).resolves.toBeUndefined();
    await expect(
      fs.access(path.join(projectDir, '.omp', 'hooks', 'pre', 'ukit-bridge.js')),
    ).resolves.toBeUndefined();
    await expect(fs.access(path.join(projectDir, '.antigravity'))).rejects.toThrow();
  });
});
