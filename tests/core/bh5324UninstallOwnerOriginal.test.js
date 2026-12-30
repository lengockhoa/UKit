import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { uninstallUkit } from '../../src/core/uninstall.js';
import { writeInstallMetadata } from '../../src/core/metadata.js';

// Install replaced the owner's own .omp/AGENTS.md (kept as an .edited.bak); uninstall used to delete UKit's copy and
// leave the path empty, so the owner's committed file was gone.
const sha = (text) => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');
const REL = '.omp/AGENTS.md';
const BACKUP_REL = '.claude/ukit/.ukit/backups/.omp/AGENTS.md.1.edited.bak';
const UKIT_TEXT = '# UKit omp rules\n';
const OWNER_TEXT = '# my omp rules\n\nUse pnpm.\n';

async function installed(dir, { originals = { [REL]: BACKUP_REL } } = {}) {
  await fs.mkdir(path.join(dir, '.omp'), { recursive: true });
  await fs.mkdir(path.dirname(path.join(dir, BACKUP_REL)), { recursive: true });
  await fs.writeFile(path.join(dir, REL), UKIT_TEXT);
  await fs.writeFile(path.join(dir, BACKUP_REL), OWNER_TEXT);
  await fs.writeFile(path.join(dir, '.claude/ukit/.ukit/install.json'), JSON.stringify({
    tool: 'ukit', version: '0.0.0-test', installedAt: new Date().toISOString(),
    files: [{ p: REL, t: 'config', h: sha(UKIT_TEXT) }],
    ...(originals ? { ownerOriginals: originals } : {}),
  }));
}

describe('uninstall gives back the owner file install replaced', () => {
  let dir;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5324-orig-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('puts the original back when UKit\'s copy is unchanged', async () => {
    await installed(dir);
    const result = await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, REL), 'utf8')).toBe(OWNER_TEXT);
    expect(result.restoredOriginals).toEqual([path.join(dir, REL)]);
    expect(result.preservedOwnerEdited).not.toContain(path.join(dir, BACKUP_REL));
  });

  it('dry run names the file and writes nothing', async () => {
    await installed(dir);
    const result = await uninstallUkit({ projectRoot: dir, dryRun: true });
    expect(result.restoredOriginals).toEqual([path.join(dir, REL)]);
    expect(await fs.readFile(path.join(dir, REL), 'utf8')).toBe(UKIT_TEXT);
  });

  it('keeps a copy the owner edited after install, and its backup', async () => {
    await installed(dir);
    await fs.writeFile(path.join(dir, REL), `${UKIT_TEXT}my edit\n`);
    const result = await uninstallUkit({ projectRoot: dir });
    expect(await fs.readFile(path.join(dir, REL), 'utf8')).toBe(`${UKIT_TEXT}my edit\n`);
    expect(result.restoredOriginals).toEqual([]);
    expect(result.preservedOwnerEdited).toContain(path.join(dir, BACKUP_REL));
  });

  it('ignores a record that points outside the backups folder', async () => {
    await installed(dir, { originals: { [REL]: 'docs/elsewhere.edited.bak' } });
    await fs.mkdir(path.join(dir, 'docs'), { recursive: true });
    await fs.writeFile(path.join(dir, 'docs/elsewhere.edited.bak'), 'x');
    const result = await uninstallUkit({ projectRoot: dir });
    expect(result.restoredOriginals).toEqual([]);
    await expect(fs.lstat(path.join(dir, REL))).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('install.json ownerOriginals record', () => {
  let dir;
  beforeEach(async () => { dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-bh5324-meta-')); });
  afterEach(async () => { await fs.rm(dir, { recursive: true, force: true }); });

  it('keeps the first record across later installs and drops untracked paths', async () => {
    const installMetaPath = path.join(dir, '.claude/ukit/.ukit/install.json');
    const base = {
      installMetaPath, projectRoot: dir, packageVersion: '0.0.0-test', manifest: { name: 'm', version: 1 },
      stackContext: {}, providerContext: {}, summary: {},
      writes: [{ targetPath: path.join(dir, REL), type: 'config' }],
    };
    await writeInstallMetadata({ ...base, ownerOriginals: { [REL]: BACKUP_REL, 'not/tracked.md': 'x.edited.bak' } });
    await writeInstallMetadata({ ...base, ownerOriginals: { [REL]: 'later.edited.bak' } });
    const data = JSON.parse(await fs.readFile(installMetaPath, 'utf8'));
    expect(data.ownerOriginals).toEqual({ [REL]: BACKUP_REL });
  });
});
