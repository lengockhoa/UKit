import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createUpdateSnapshot, restoreUpdateSnapshot } from '../../src/core/updateSafety.js';
import { inspectEpisodeCli } from '../../src/cli/commands/doctor.js';

let root; let outside;
beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'r12-root-'));
  outside = await fs.mkdtemp(path.join(os.tmpdir(), 'r12-out-'));
});
afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
  await fs.rm(outside, { recursive: true, force: true });
});

describe('round12 core', () => {
  it('restoreUpdateSnapshot never deletes through a symlinked parent', async () => {
    const meta = path.join(root, '.claude/ukit/.ukit');
    await fs.mkdir(meta, { recursive: true });
    await fs.writeFile(path.join(meta, 'install.json'), JSON.stringify({ tool: 'ukit', files: [] }));
    const { dir } = await createUpdateSnapshot({ projectRoot: root, now: 1 });
    // failed install tracks a path under a dir that is a symlink to outside the project
    await fs.writeFile(path.join(outside, 'victim.txt'), 'precious');
    await fs.symlink(outside, path.join(root, '.claude/linked'));
    await fs.writeFile(path.join(meta, 'install.json'), JSON.stringify({ tool: 'ukit', files: [{ p: '.claude/linked/victim.txt', t: 'f' }] }));
    await restoreUpdateSnapshot({ projectRoot: root, snapshotDir: dir });
    await expect(fs.readFile(path.join(outside, 'victim.txt'), 'utf8')).resolves.toBe('precious');
  });

  it('doctor flags a prerelease cli.json older than the release runtime', async () => {
    await fs.mkdir(path.join(root, '.ukit/storage'), { recursive: true });
    await fs.writeFile(path.join(root, '.ukit/storage/cli.json'), JSON.stringify({ node: process.execPath, bin: process.execPath, version: '3.8.2-beta.1' }));
    const out = (await inspectEpisodeCli({ projectRoot: root, runtimeVersion: '3.8.2' })).join('\n');
    expect(out).toMatch(/stale/);
  });
});

describe('round12 install pipeline symlinked parents', () => {
  it('pruneObsoleteManagedPaths does not delete through a symlinked skills dir', async () => {
    const { pruneObsoleteManagedPaths } = await import('../../src/core/runInstallPipeline.js');
    await fs.mkdir(path.join(root, '.claude'), { recursive: true });
    await fs.mkdir(path.join(outside, 'old'), { recursive: true });
    await fs.writeFile(path.join(outside, 'old', 'SKILL.md'), 'shared');
    await fs.symlink(outside, path.join(root, '.claude/skills'));
    const backupRoot = path.join(root, 'bk');
    await pruneObsoleteManagedPaths({
      installMetaData: { tool: 'ukit', files: [{ p: '.claude/skills/old/SKILL.md', t: 'f' }] },
      projectRoot: root,
      managedRelativePaths: new Set(),
      managedLinkRelativePaths: [],
      backupRoot,
    });
    await expect(fs.readFile(path.join(outside, 'old', 'SKILL.md'), 'utf8')).resolves.toBe('shared');
  });

  it('removeManagedDirectoriesForLinkTargets does not rm a dir reached through a symlinked parent', async () => {
    const { removeManagedDirectoriesForLinkTargets } = await import('../../src/core/runInstallPipeline.js');
    await fs.mkdir(path.join(root, '.claude'), { recursive: true });
    await fs.mkdir(path.join(outside, 'agents'), { recursive: true });
    await fs.writeFile(path.join(outside, 'agents', 'a.md'), 'x');
    await fs.symlink(outside, path.join(root, '.claude/linked'));
    const n = await removeManagedDirectoriesForLinkTargets({
      installMetaData: { tool: 'ukit', files: [{ p: '.claude/linked/agents/a.md', t: 'f' }] },
      projectRoot: root,
      plan: { entries: [{ type: 'link', targetPath: path.join(root, '.claude/linked/agents') }] },
    });
    expect(n).toBe(0);
    await expect(fs.readFile(path.join(outside, 'agents', 'a.md'), 'utf8')).resolves.toBe('x');
  });
});

describe('round12 memory registry prototype keys', () => {
  it.each(['constructor', 'toString', 'hasOwnProperty', '__proto__'])('lookupRegisteredProjectId(%s) is unknown on an empty registry', async (name) => {
    const { lookupRegisteredProjectId } = await import('../../src/core/memory/projectIdentity.js');
    expect(await lookupRegisteredProjectId(name, { homeDir: outside })).toBeNull();
  });
});

describe('round12 verificationMap prototype keys', () => {
  it('recipeForArtifact treats playbookId "__proto__" as unknown', async () => {
    const { recipeForArtifact } = await import('../../src/index/verificationMap.js');
    const map = { version: 1, playbooks: {}, artifactClasses: { cli: { check: 'x' } } };
    const r = await recipeForArtifact({ playbookId: '__proto__', artifactClass: 'cli', map });
    expect(r.playbook).toBeNull();
  });
});

describe('round12 tuned overlay prototype pollution', () => {
  it('applyOverrides ignores __proto__/constructor dotted keys', async () => {
    const { applyOverrides } = await import('../../src/learning/tunedOverlay.js');
    const out = applyOverrides({ a: 1 }, JSON.parse('{"__proto__.r12polluted":"yes","constructor.prototype.r12p2":1,"b.c":2}'));
    expect({}.r12polluted).toBeUndefined();
    expect({}.r12p2).toBeUndefined();
    expect(out.b.c).toBe(2);
  });
});

describe('round12 clampTunable prototype keys', () => {
  it.each(['constructor', 'toString', '__proto__'])('clampTunable(%s) is null', async (key) => {
    const { clampTunable } = await import('../../src/learning/tunedOverlay.js');
    expect(clampTunable(key, 5)).toBeNull();
  });
});
