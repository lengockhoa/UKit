import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { resolveProjectIdentity } from '../../src/core/memory/projectIdentity.js';
import { detectProjectContext } from '../../src/context/detectProjectContext.js';

let tmpDir;
let homeDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-prjid-'));
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(homeDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function registryPath() {
  return path.join(homeDir, '.ukit', 'storage', 'projects', 'registry.json');
}

describe('resolveProjectIdentity', () => {
  it('case 1: mints a stable prj_ id and re-resolves the same root to it', async () => {
    const repo = path.join(tmpDir, 'repo-a');
    await fs.mkdir(repo, { recursive: true });

    const first = await resolveProjectIdentity(repo, { homeDir });
    expect(first.projectId).toMatch(/^prj_[0-9a-f]{16}$/);
    expect(first.source).toBe('registry');
    expect(first.ambiguous).toBe(false);

    const second = await resolveProjectIdentity(repo, { homeDir });
    expect(second.projectId).toBe(first.projectId);
    expect(second.source).toBe('registry');
    expect(second.ambiguous).toBe(false);
  });

  it('case 2: linked worktree sharing commondir resolves to the same projectId', async () => {
    const main = path.join(tmpDir, 'main-repo');
    const mainGit = path.join(main, '.git');
    const wtGitDir = path.join(mainGit, 'worktrees', 'wt1');
    await fs.mkdir(wtGitDir, { recursive: true });
    await fs.writeFile(path.join(wtGitDir, 'commondir'), '../..\n');

    const worktree = path.join(tmpDir, 'wt-checkout');
    await fs.mkdir(worktree, { recursive: true });
    await fs.writeFile(path.join(worktree, '.git'), `gitdir: ${wtGitDir}\n`);

    const mainResult = await resolveProjectIdentity(main, { homeDir });
    expect(mainResult.projectId).toMatch(/^prj_/);

    const wtResult = await resolveProjectIdentity(worktree, { homeDir });
    expect(wtResult.projectId).toBe(mainResult.projectId);
    expect(wtResult.source).toBe('git-common-dir');
    expect(wtResult.ambiguous).toBe(false);
  });

  it('case 3: two repos with the same basename do not share an id (alias → ambiguous)', async () => {
    const repoA = path.join(tmpDir, 'a', 'app');
    const repoB = path.join(tmpDir, 'b', 'app');
    await fs.mkdir(repoA, { recursive: true });
    await fs.mkdir(repoB, { recursive: true });

    const first = await resolveProjectIdentity(repoA, { homeDir });
    expect(first.projectId).toMatch(/^prj_/);

    const second = await resolveProjectIdentity(repoB, { homeDir });
    expect(second.projectId).toBeNull();
    expect(second.ambiguous).toBe(true);
    expect(second.source).toBe('alias');
    expect(second.projectId).not.toBe(first.projectId);
  });

  it('case 4: corrupt registry degrades to unverified and is never overwritten', async () => {
    const regPath = registryPath();
    await fs.mkdir(path.dirname(regPath), { recursive: true });
    const garbage = '{ this is not json !!!';
    await fs.writeFile(regPath, garbage);

    const repo = path.join(tmpDir, 'repo-corrupt');
    await fs.mkdir(repo, { recursive: true });

    const result = await resolveProjectIdentity(repo, { homeDir });
    expect(result.projectId).toBeNull();
    expect(result.source).toBe('unverified');
    expect(result.ambiguous).toBe(false);

    const after = await fs.readFile(regPath, 'utf8');
    expect(after).toBe(garbage);
  });

  it('case 5: detectProjectContext exposes project.id; corrupt package.json still yields id + basename name', async () => {
    const repo = path.join(tmpDir, 'ctx-repo');
    await fs.mkdir(repo, { recursive: true });
    await fs.writeFile(path.join(repo, 'package.json'), '{ broken json');

    const ctx = await detectProjectContext(repo, { homeDir });
    expect(ctx.project.id).toMatch(/^prj_[0-9a-f]{16}$/);
    expect(ctx.project.name).toBe('ctx-repo');

    const resolved = await resolveProjectIdentity(repo, { homeDir });
    expect(ctx.project.id).toBe(resolved.projectId);
  });
});
