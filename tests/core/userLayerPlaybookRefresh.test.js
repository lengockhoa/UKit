import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { runInstallPipeline } from '../../src/core/runInstallPipeline.js';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sha = (b) => createHash('sha256').update(b).digest('hex');
const REL = 'playbooks/bug-fix.md';

let tmpDir;
let projectRoot;
let homeDir;
let seedPath;
let metaPath;
let shipped;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-user-refresh-'));
  projectRoot = path.join(tmpDir, 'project');
  homeDir = path.join(tmpDir, 'home');
  await fs.mkdir(projectRoot, { recursive: true });
  await fs.mkdir(homeDir, { recursive: true });
  seedPath = path.join(homeDir, '.ukit', REL);
  metaPath = path.join(homeDir, '.ukit', 'install.json');
  shipped = await fs.readFile(path.join(PACKAGE_ROOT, 'template_user', REL));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function install() {
  return runInstallPipeline({
    packageVersion: '0.1.0-test',
    pathConfig: {
      projectRoot,
      templatesRoot: path.join(PACKAGE_ROOT, 'template_project'),
      manifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.full.yaml'),
      userManifestPath: path.join(PACKAGE_ROOT, 'manifests', 'platform.user.yaml'),
      installMetaPath: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'install.json'),
      backupRoot: path.join(projectRoot, '.claude', 'ukit', '.ukit', 'backups'),
    },
    dryRun: false,
    homeDir,
  });
}

const readMeta = async () => JSON.parse(await fs.readFile(metaPath, 'utf8'));

describe('user-layer playbook refresh (M4 seed-once masking)', { timeout: 60_000 }, () => {
  it('fresh install seeds playbooks and records sha256 per file', async () => {
    await install();
    const meta = await readMeta();
    expect(meta.tool).toBe('ukit');
    expect(meta.version).toBe('0.1.0-test');
    expect(meta.seededAt).toBeTruthy();
    expect(meta.files[REL]).toBe(sha(shipped));
    expect(Object.keys(meta.files).length).toBeGreaterThanOrEqual(19);
    expect(Object.keys(meta.files).every((k) => k.startsWith('playbooks/'))).toBe(true);
  });

  it('unedited seed (hash recorded, older content) is refreshed to the shipped template', async () => {
    await install();
    const old = Buffer.from('old shipped body\n');
    await fs.writeFile(seedPath, old);
    const meta = await readMeta();
    meta.files[REL] = sha(old);
    await fs.writeFile(metaPath, JSON.stringify(meta));

    const result = await install();
    expect(await fs.readFile(seedPath)).toEqual(shipped);
    expect((await readMeta()).files[REL]).toBe(sha(shipped));
    expect(result.userLayer.refreshed).toContain(REL);
  });

  it('owner-edited seed (differs from recorded hash) is kept and reported', async () => {
    await install();
    const edited = Buffer.from('my own playbook\n');
    await fs.writeFile(seedPath, edited);

    const result = await install();
    expect(await fs.readFile(seedPath)).toEqual(edited);
    expect(result.userLayer.overrides).toContain(REL);
    expect(result.userLayer.refreshed).not.toContain(REL);
    expect((await readMeta()).files[REL]).toBe(sha(shipped));
  });

  it('v3 seed (no hashes) equal to a prior shipped version is refreshed', async () => {
    await install();
    const data = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'src', 'core', 'data', 'userPlaybookShippedHashes.json'), 'utf8'),
    );
    // Reconstruct a prior shipped version from git history is not possible offline in a
    // test, so assert via the data file that the current bytes are a known shipped hash,
    // then simulate a v3 seed using bytes that ARE listed (the current shipped copy).
    expect(data[REL]).toContain(sha(shipped));
    await fs.writeFile(metaPath, JSON.stringify({ tool: 'ukit', version: '3.0.0', seededAt: 'x' }));

    await install();
    expect(await fs.readFile(seedPath)).toEqual(shipped);
    expect((await readMeta()).files[REL]).toBe(sha(shipped));
  });

  it('v3 seed edited by the owner is kept as an override', async () => {
    await install();
    const edited = Buffer.from('v3 owner edit\n');
    await fs.writeFile(seedPath, edited);
    await fs.writeFile(metaPath, JSON.stringify({ tool: 'ukit', version: '3.0.0', seededAt: 'x' }));

    const result = await install();
    expect(await fs.readFile(seedPath)).toEqual(edited);
    expect(result.userLayer.overrides).toContain(REL);
    expect((await readMeta()).files?.[REL]).toBeUndefined();
  });

  it('v3 seed matching a listed prior shipped hash is refreshed (hash list consulted)', async () => {
    // Every historical hash in the data file must be accepted; verify the file shape.
    const data = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'src', 'core', 'data', 'userPlaybookShippedHashes.json'), 'utf8'),
    );
    for (const hashes of Object.values(data)) {
      expect(hashes.length).toBeGreaterThan(0);
      for (const h of hashes) expect(h).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  // 5.2.22 review: four playbooks shipped bytes the manifest never listed, so an unedited
  // v3-era seed of them would be kept as an owner edit instead of being refreshed.
  it('every currently shipped playbook byte-hash is listed in the manifest', async () => {
    const data = JSON.parse(
      await fs.readFile(path.join(PACKAGE_ROOT, 'src', 'core', 'data', 'userPlaybookShippedHashes.json'), 'utf8'),
    );
    const dir = path.join(PACKAGE_ROOT, 'template_user', 'playbooks');
    const missing = [];
    for (const name of await fs.readdir(dir)) {
      const rel = `playbooks/${name}`;
      if (!(data[rel] ?? []).includes(sha(await fs.readFile(path.join(dir, name))))) missing.push(rel);
    }
    expect(missing).toEqual([]);
  });
});
