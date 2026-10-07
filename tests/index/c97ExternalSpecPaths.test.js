import { describe, it, expect, beforeEach, afterEach, beforeAll, afterAll, vi } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// TASK-C97-001 (SPEC §5 FR-001): the shared project resolver THROWS
// "Path escapes project root" on containment misses, and checkStaleSpec called
// it uncaught — so an absolute host-plan target outside the project, a relative
// `../` escape, or the project root itself as file_path crashed this
// project-only checker (unhandled rejection → hook exit 1) instead of producing
// a structured result. The fix scopes external absolute targets at the checker
// boundary (skipped/outside-project, no fs probe of that target) and turns
// relative escapes / root-as-file into a structured blocked result
// (invalid-project-target). Internal strict checks are unchanged.

import { checkStaleSpec } from '../../template_project/.claude/ukit/index/stale-spec-check.mjs';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';
import { buildPathConfig } from '../../src/core/paths.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATE_CHECKER = path.join(
  PACKAGE_ROOT, 'template_project', '.claude', 'ukit', 'index', 'stale-spec-check.mjs',
);

let tmpDir; // disposable project root (never the real repo)
let siblingDir; // disposable external "host plan" fixture root — NOT the denied real host plan
let accessSpy;
let readFileSpy;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-ext-paths-'));
  siblingDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-ext-sibling-'));
  // fs-probe instrumentation: the outside-project skip must classify the path
  // lexically and return BEFORE any access/read of the external target.
  // Spies keep the original implementation (call-through) so in-project reads
  // (config, internal targets) behave normally.
  accessSpy = vi.spyOn(fs, 'access');
  readFileSpy = vi.spyOn(fs, 'readFile');
});

afterEach(async () => {
  vi.restoreAllMocks();
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(siblingDir, { recursive: true, force: true });
});

async function writeStrictWorker() {
  const target = path.join(tmpDir, '.claude', 'ukit', 'index', 'worker.mjs');
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, 'const uniqueAnchor = 1;\n', 'utf8');
  return target;
}

describe('C97 stale-spec checker external path scoping (FR-001)', () => {
  it('case 1 (happy): internal unique anchor stays ok/specStatus exact', async () => {
    await writeStrictWorker();
    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/worker.mjs',
          old_string: 'const uniqueAnchor = 1;',
          new_string: 'const uniqueAnchor = 2;',
        },
      },
    });
    expect(result.status).toBe('ok');
    expect(result.specStatus).toBe('exact');
  });

  it('case 2 (regression): absolute external host-plan target is scoped skipped/outside-project, not a crash', async () => {
    // Disposable sibling fixture — never the real external host plan.
    const externalPlan = path.join(siblingDir, 'host-plan.md');
    const planBytes = '# disposable sibling host plan fixture\n';
    await fs.writeFile(externalPlan, planBytes, 'utf8');

    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: externalPlan,
          old_string: 'host plan',
          new_string: 'mutated plan',
        },
      },
    });

    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('outside-project');
    // Skip is NOT authorization: the external fixture must be untouched.
    expect(await fs.readFile(externalPlan, 'utf8')).toBe(planBytes);
  });

  it('case 3 (empty edge): missing file path keeps skipped/no-file', async () => {
    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: { tool_name: 'Edit', tool_input: { old_string: 'a', new_string: 'b' } },
    });
    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('no-file');
  });

  it('case 4 (security edge): relative ../ traversal returns structured blocked invalid-project-target', async () => {
    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '../host-plan.md',
          old_string: 'host plan',
          new_string: 'mutated plan',
        },
      },
    });
    expect(result.status).toBe('blocked');
    expect(result.code).toBe('invalid-project-target');
    expect(typeof result.message).toBe('string');
    expect(result.message.startsWith('BLOCKED:')).toBe(true);
  });

  it('case 4b (security edge): project root as file_path (absolute and ./) is blocked invalid-project-target', async () => {
    for (const filePath of [tmpDir, '.']) {
      const result = await checkStaleSpec({
        projectRoot: tmpDir,
        payload: {
          tool_name: 'Edit',
          tool_input: { file_path: filePath, old_string: 'a', new_string: 'b' },
        },
      });
      expect(result.status).toBe('blocked');
      expect(result.code).toBe('invalid-project-target');
    }
  });

  it('case 5 (regression/security): internal stale anchor keeps blocked/stale-spec', async () => {
    await writeStrictWorker();
    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: {
          file_path: '.claude/ukit/index/worker.mjs',
          old_string: 'const missing = 0;',
          new_string: 'const missing = 1;',
        },
      },
    });
    expect(result.status).toBe('blocked');
    expect(result.code).toBe('stale-spec');
  });

  it('case 6 (boundary): nonexistent external absolute target skips outside-project before any fs probe', async () => {
    const missingExternal = path.join(siblingDir, 'does-not-exist-c97.md');

    const result = await checkStaleSpec({
      projectRoot: tmpDir,
      payload: {
        tool_name: 'Edit',
        tool_input: { file_path: missingExternal, old_string: 'a', new_string: 'b' },
      },
    });

    expect(result.status).toBe('skipped');
    expect(result.reason).toBe('outside-project');
    const probed = [...accessSpy.mock.calls, ...readFileSpy.mock.calls].flat();
    expect(probed.some((arg) => typeof arg === 'string' && arg === missingExternal)).toBe(false);
    expect(probed.some((arg) => Buffer.isBuffer(arg) === false && arg === missingExternal)).toBe(false);
  });

  it('case 7 (integration): Claude/omp/Codex tool-name shapes get identical scoped outcomes', async () => {
    await writeStrictWorker();
    const externalPlan = path.join(siblingDir, 'host-plan.md');
    await fs.writeFile(externalPlan, '# disposable sibling host plan fixture\n', 'utf8');

    const shapes = [
      { tool_name: 'Edit' },
      { tool: 'Edit' },
      { name: 'Edit' },
    ];
    for (const toolShape of shapes) {
      const external = await checkStaleSpec({
        projectRoot: tmpDir,
        payload: { ...toolShape, tool_input: { file_path: externalPlan, old_string: 'a', new_string: 'b' } },
      });
      expect(external.status).toBe('skipped');
      expect(external.reason).toBe('outside-project');

      const traversal = await checkStaleSpec({
        projectRoot: tmpDir,
        payload: { ...toolShape, tool_input: { file_path: '../host-plan.md', old_string: 'a', new_string: 'b' } },
      });
      expect(traversal.status).toBe('blocked');
      expect(traversal.code).toBe('invalid-project-target');
    }
  });
});

describe('C97 stale-spec twin parity (FR-003)', { timeout: 120_000 }, () => {
  let installedRoot;

  beforeAll(async () => {
    installedRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-c97-install-'));
    await runInstallPipeline({
      packageVersion: '0.0.0-test',
      pathConfig: buildPathConfig({ packageRoot: PACKAGE_ROOT, projectRoot: installedRoot }),
      dryRun: false,
    });
  });

  afterAll(async () => {
    await fs.rm(installedRoot, { recursive: true, force: true });
  });

  it('installed copy of stale-spec-check.mjs is byte-identical to the template twin', async () => {
    const templateSource = await fs.readFile(TEMPLATE_CHECKER, 'utf8');
    const installedSource = await fs.readFile(
      path.join(installedRoot, '.claude', 'ukit', 'index', 'stale-spec-check.mjs'),
      'utf8',
    );
    expect(installedSource).toBe(templateSource);
  });
});
