// @test-size medium
import { describe, it, expect, beforeEach, afterEach, afterAll } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  PACKAGE_ROOT,
  cleanupShared,
  disableDecisionPlane,
  execFileAsync,
  installPackedCli,
  preparePackedArtifact,
  sharedDirPath,
} from '../helpers/packageArtifactFixture.mjs';

let tmpDir;

afterAll(cleanupShared);

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-package-artifact-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('release artifact smoke: packed install contracts', { timeout: process.platform === 'win32' ? 180_000 : 60_000 }, () => {
  it('resolves packed CLI dependencies without repository node_modules', async () => {
    const artifactRoot = await preparePackedArtifact();
    const { stdout } = await execFileAsync(process.execPath, ['--input-type=module', '-e', `
      import { createRequire } from 'node:module';
      import fs from 'node:fs';
      const require = createRequire(process.argv[1]);
      // .native = same resolver as fs.promises.realpath below (win32: expands 8.3 names like RUNNER~1).
      console.log(JSON.stringify(fs.realpathSync.native(require.resolve('yaml'))));
    `, path.join(artifactRoot, 'package.json')], {
      cwd: tmpDir,
      env: { ...process.env, NODE_PATH: '', NODE_OPTIONS: '' },
    });
    const resolved = JSON.parse(stdout);
    expect(resolved.startsWith(`${await fs.realpath(sharedDirPath())}${path.sep}`), resolved).toBe(true);
    expect(resolved.startsWith(`${await fs.realpath(PACKAGE_ROOT)}${path.sep}`), resolved).toBe(false);
  });

  it('ships and installs the handoff planning gates and frozen-scope helpers', async () => {
    const projectDir = path.join(tmpDir, 'handoff-consumer');
    await fs.mkdir(projectDir);
    const artifactRoot = await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    const helpers = [
      'index/source-snapshot.mjs',
      'index/ready-gate.mjs',
      'index/amend-guard.mjs',
      'index/plan-count.mjs',
      'runtime/handoff-task-scope.mjs',
      'index/land-worktree.mjs',
      'runtime/task-record-reconciliation.mjs',
      'index/allocate-task-worktree.mjs',
      'runtime/worktree-allocation.mjs',
      'runtime/async-lock.mjs',
      'runtime/resumable-run.mjs',
    ];
    for (const helper of helpers) {
      const shipped = await fs.readFile(path.join(artifactRoot, 'template_project', '.claude', 'ukit', helper));
      const installed = await fs.readFile(path.join(projectDir, '.claude', 'ukit', helper));
      expect(installed.equals(shipped), helper).toBe(true);
    }
    const { stdout: landingUsage } = await execFileAsync('node', [
      path.join(projectDir, '.claude', 'ukit', 'index', 'land-worktree.mjs'), '--help',
    ], { cwd: projectDir });
    expect(landingUsage).toContain('--reconcile-metadata');
    const gateRoot = path.join(projectDir, 'gate-probe');
    await fs.mkdir(gateRoot);
    await fs.writeFile(path.join(gateRoot, 'INDEX.md'), '# Empty planning probe\n');
    const { stdout } = await execFileAsync('node', [
      path.join(projectDir, '.claude', 'ukit', 'index', 'ready-gate.mjs'), gateRoot,
    ], { cwd: projectDir });
    expect(stdout).toContain('READY_GATE: ok');
  });

  it('preserves Vietnamese repair orders through packed install and project refresh', async () => {
    const projectDir = path.join(tmpDir, 'vietnamese-consumer');
    await fs.mkdir(projectDir);
    const artifactRoot = await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    const resolverPath = path.join(projectDir, '.claude', 'ukit', 'index', 'route-resolver.mjs');
    const probe = `
      import { pathToFileURL } from 'node:url';
      const { classifyTaskSemantics } = await import(pathToFileURL(process.argv[1]));
      console.log(JSON.stringify(process.argv.slice(2).map(promptText => classifyTaskSemantics({ promptText }).taskKind)));
    `;
    const prompts = [
      'Sửa đúng nguồn gây lỗi nếu xác định được; kiểm tra payload cuối cùng.',
      'Chỉ điều tra. Vui lòng đừng sửa code.',
      'Chỉ điều tra. Xin đừng sửa code.',
      'Kiểm tra log. Không sửa code.',
    ];
    const assertClassification = async () => {
      for (const modulePath of [resolverPath, path.join(artifactRoot, 'src', 'core', 'executionContracts.js')]) {
        const { stdout } = await execFileAsync('node', ['--input-type=module', '-e', probe, modulePath, ...prompts], { cwd: projectDir });
        expect(JSON.parse(stdout), modulePath).toEqual(['CODE_IMPLEMENTATION', 'READ_ONLY', 'READ_ONLY', 'READ_ONLY']);
      }
    };
    await assertClassification();
    // Refresh uses the install path shared by ukit update; no global npm mutation here.
    const ownerPath = path.join(projectDir, 'owner-notes.txt');
    const ownerBytes = Buffer.from('Owner data must survive refresh.\r\n', 'utf8');
    await fs.writeFile(ownerPath, ownerBytes);
    const installedResolver = await fs.readFile(resolverPath, 'utf8');
    expect(installedResolver).toContain('export');
    await fs.writeFile(resolverPath, '// stale managed runtime before refresh\n');
    await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    await assertClassification();
    expect(await fs.readFile(ownerPath)).toEqual(ownerBytes);
    for (const relativePath of ['ukit/index/route-resolver.mjs', 'hooks/skill-router.sh']) {
      const shipped = await fs.readFile(path.join(artifactRoot, 'template_project', '.claude', relativePath));
      expect(await fs.readFile(path.join(projectDir, '.claude', relativePath)), relativePath).toEqual(shipped);
    }
  });

  it('preserves exact Round4 contracts through packed install, neutral legacy Stop shim and refresh', async () => {
    const projectDir = path.join(tmpDir, 'semantic-consumer');
    await fs.mkdir(projectDir);
    await fs.writeFile(path.join(projectDir, 'package.json'), JSON.stringify({ name: 'semantic-consumer' }));
    await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    await disableDecisionPlane(projectDir);
    const cases = [
      ['round4-final-acceptance-review-owner.txt', 'READ_ONLY'],
      ['round4-current-task-implementation-owner.txt', 'CODE_IMPLEMENTATION'],
    ];
    const replay = async () => {
      for (const [fixture, kind] of cases) {
        const prompt = await fs.readFile(path.join(PACKAGE_ROOT, 'tests/fixtures/p1', fixture), 'utf8');
        const session_id = fixture;
        const options = { cwd: projectDir, env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir }, maxBuffer: 4 * 1024 * 1024 };
        // execFile rejects a nonzero native exit; semantic Stop decisions are checked separately.
        const invoke = `import {spawnSync} from 'node:child_process'; const r=spawnSync('bash',[process.argv[1]],{input:process.argv[2],encoding:'utf8',env:process.env}); if(r.error) throw r.error; process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exit(r.status??1);`;
        await execFileAsync(process.execPath, ['--input-type=module', '-e', invoke, '.claude/hooks/skill-router.sh', JSON.stringify({ session_id, prompt })], options);
        const state = JSON.parse(await fs.readFile(path.join(projectDir, '.claude/ukit/skill-router-state.json'), 'utf8'));
        expect(state.routeSummary.executionContract.taskKind).toBe(kind);
        expect(state.semanticIdentity.promptFingerprint).toBeTruthy();
        const { stdout, stderr: stopStderr } = await execFileAsync(process.execPath, ['--input-type=module', '-e', invoke, '.claude/hooks/completion-gate.sh', JSON.stringify({ session_id, hook_event_name: 'Stop', stop_hook_active: false })], options);
        const stopDiag = `Stop stdout=${stdout.slice(0, 600)} stderr=${String(stopStderr).slice(0, 600)}`;
        // UKit v4: the packed legacy completion-gate.sh is a neutral shim — empty stdout/stderr for every
        // task kind, never a block or a continuation request, even with write evidence missing.
        // v3.9 gate restored: READ_ONLY releases silently; an implementation task with no evidence blocks (finite).
        if (kind === 'READ_ONLY') expect(stdout.trim() ? JSON.parse(stdout).decision : undefined, stopDiag).not.toBe('block');
        else expect(JSON.parse(stdout).decision, stopDiag).toBe('block');
      }
    };
    await replay();
    await installPackedCli({ projectDir, args: ['install', '--tools=none'] });
    await disableDecisionPlane(projectDir);
    await replay();
  });
});
