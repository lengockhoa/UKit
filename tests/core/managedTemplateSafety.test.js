import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { diffInstallPlan } from '../../src/core/diffPlan.js';
import { applyDiffResults } from '../../src/core/applyPlan.js';
import { uninstallUkit } from '../../src/core/uninstall.js';

// CR-13 I/O/provenance review: unreadable targets must never be overwritten, and a
// `.ukit-new` sidecar is UKit's ONLY when install.json records the hash of its bytes.
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

let tmpDir;
beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-managed-safety-'));
});
afterEach(async () => {
  await fs.chmod(path.join(tmpDir, 'docs', 'AI_HANDOFF'), 0o755).catch(() => {});
  await fs.rm(tmpDir, { recursive: true, force: true });
});

function managedEntry(overrides = {}) {
  return {
    id: 'docs-ai-handoff',
    type: 'config',
    targetPath: path.join(tmpDir, 'docs', 'AI_HANDOFF', 'RULES.md'),
    renderedContent: '# new template\n',
    mergeStrategy: 'managed_template',
    ...overrides,
  };
}

async function writeInstallMeta(extra = {}) {
  const metaPath = path.join(tmpDir, '.claude', 'ukit', '.ukit', 'install.json');
  await fs.mkdir(path.dirname(metaPath), { recursive: true });
  await fs.writeFile(metaPath, JSON.stringify({
    tool: 'ukit',
    version: '0.0.0-test',
    installedAt: new Date().toISOString(),
    files: [{ p: 'docs/AI_HANDOFF/RULES.md', t: 'config' }],
    ...extra,
  }));
}

describe('managed_template diff: only a confirmed absence may create', () => {
  it('chmod-000 target is conflict (never create/update), file left untouched', async () => {
    if (isRoot) return; // root bypasses mode bits — no EACCES to exercise
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const target = path.join(dir, 'RULES.md');
    await fs.writeFile(target, 'OWNER BYTES\n');
    await fs.chmod(target, 0o000);

    let results;
    try {
      results = await diffInstallPlan({ entries: [managedEntry({ targetPath: target })] });
    } catch (error) {
      // Some platforms surface EACCES from lstat itself — that is still "unreadable", not absent.
      expect(error.code).toBe('EACCES');
      return;
    }

    expect(results[0].action).toBe('conflict');
    expect(results[0].exists).toBe(true);
    await fs.chmod(target, 0o644);
    expect(await fs.readFile(target, 'utf8')).toBe('OWNER BYTES\n');
  });

  it('symlinked target is a conflict and is never followed', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const outside = path.join(tmpDir, 'outside.md');
    await fs.writeFile(outside, 'OUTSIDE OWNER BYTES\n');
    await fs.symlink(outside, path.join(dir, 'RULES.md'));

    const results = await diffInstallPlan({ entries: [managedEntry()] });

    expect(results[0].action).toBe('conflict');
    expect(await fs.readFile(outside, 'utf8')).toBe('OUTSIDE OWNER BYTES\n');
  });

  it('a real directory at the target is a conflict, not a create', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF', 'RULES.md');
    await fs.mkdir(dir, { recursive: true });

    const results = await diffInstallPlan({ entries: [managedEntry()] });

    expect(results[0].action).toBe('conflict');
    expect((await fs.lstat(dir)).isDirectory()).toBe(true);
  });
});

describe('managed_template queued README bootstrap', () => {
  it('preserves a legacy README and writes the exact shipped template to a recorded sidecar', async () => {
    const target = path.join(tmpDir, 'docs', 'AI_HANDOFF', 'queued', 'README.md');
    const template = await fs.readFile(new URL('../../template_project/docs/AI_HANDOFF/queued/README.md', import.meta.url));
    const owner = Buffer.from('# Owner queue\r\nKeep this legacy admission policy.\r\n');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, owner);

    const diff = await diffInstallPlan({ entries: [managedEntry({ targetPath: target, renderedContent: template })] });
    expect(diff[0].action).toBe('sidecar');
    const applied = await applyDiffResults(diff, { projectRoot: tmpDir });

    expect(await fs.readFile(target)).toEqual(owner);
    expect(await fs.readFile(`${target}.ukit-new`)).toEqual(template);
    expect(applied.sidecarHashes).toEqual({ [`${target}.ukit-new`]: sha(template) });
  });

  it('writes nothing when the queued README already matches the template without install metadata', async () => {
    const target = path.join(tmpDir, 'docs', 'AI_HANDOFF', 'queued', 'README.md');
    const template = await fs.readFile(new URL('../../template_project/docs/AI_HANDOFF/queued/README.md', import.meta.url));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, template);

    const diff = await diffInstallPlan({ entries: [managedEntry({ targetPath: target, renderedContent: template })] });
    expect(diff[0].action).toBe('unchanged');
    const applied = await applyDiffResults(diff, { projectRoot: tmpDir });

    expect(applied.writes).toEqual([]);
    expect(await fs.readFile(target)).toEqual(template);
    await expect(fs.lstat(`${target}.ukit-new`)).rejects.toMatchObject({ code: 'ENOENT' });
  });
});

describe('managed_template apply: sidecar provenance', () => {
  const sidecarEntry = (overrides = {}) => managedEntry({
    action: 'sidecar',
    exists: true,
    existingContent: Buffer.from('owner edit\n'),
    ...overrides,
  });

  it('does not overwrite an owner-authored .ukit-new (no recorded hash)', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const ownerSidecar = path.join(dir, 'RULES.md.ukit-new');
    await fs.writeFile(ownerSidecar, 'OWNER FILE, NOT UKIT\n');

    const result = await applyDiffResults([sidecarEntry()], { projectRoot: tmpDir });

    expect(await fs.readFile(ownerSidecar, 'utf8')).toBe('OWNER FILE, NOT UKIT\n');
    expect(result.sidecarHashes).toEqual({});
  });

  it('updates a sidecar only when the recorded hash matches current bytes', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const sidecar = path.join(dir, 'RULES.md.ukit-new');
    await fs.writeFile(sidecar, 'old generated template\n');
    const recorded = new Map([[sidecar, sha(Buffer.from('old generated template\n'))]]);

    const result = await applyDiffResults([sidecarEntry()], {
      projectRoot: tmpDir,
      recordedSidecarHashes: recorded,
    });

    expect(await fs.readFile(sidecar, 'utf8')).toBe('# new template\n');
    expect(result.sidecarHashes[sidecar]).toBe(sha(Buffer.from('# new template\n')));
  });

  it('preserves an owner-modified generated sidecar (recorded hash no longer matches)', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const sidecar = path.join(dir, 'RULES.md.ukit-new');
    await fs.writeFile(sidecar, 'owner merged this\n');
    const recorded = new Map([[sidecar, sha(Buffer.from('stale generated\n'))]]);

    const result = await applyDiffResults([sidecarEntry()], {
      projectRoot: tmpDir,
      recordedSidecarHashes: recorded,
    });

    expect(await fs.readFile(sidecar, 'utf8')).toBe('owner merged this\n');
    expect(result.sidecarHashes).toEqual({});
  });

  it('cleans up an unchanged managed file’s generated sidecar, keeps an owner-authored one', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const generated = path.join(dir, 'RULES.md.ukit-new');
    await fs.writeFile(generated, 'generated\n');
    const recorded = new Map([[generated, sha(Buffer.from('generated\n'))]]);

    await applyDiffResults([{ ...managedEntry(), action: 'unchanged', removeSidecar: true }], {
      projectRoot: tmpDir,
      recordedSidecarHashes: recorded,
    });
    await expect(fs.lstat(generated)).rejects.toMatchObject({ code: 'ENOENT' });

    const owner = path.join(dir, 'RULES.md.ukit-new');
    await fs.writeFile(owner, 'owner file\n');
    await applyDiffResults([{ ...managedEntry(), action: 'unchanged', removeSidecar: true }], {
      projectRoot: tmpDir,
      recordedSidecarHashes: new Map(),
    });
    expect(await fs.readFile(owner, 'utf8')).toBe('owner file\n');
  });

  it('never writes through or deletes a symlinked sidecar', async () => {
    const dir = path.join(tmpDir, 'docs', 'AI_HANDOFF');
    await fs.mkdir(dir, { recursive: true });
    const outside = path.join(tmpDir, 'outside-sidecar.md');
    await fs.writeFile(outside, 'OUTSIDE\n');
    const sidecar = path.join(dir, 'RULES.md.ukit-new');
    await fs.symlink(outside, sidecar);

    const result = await applyDiffResults([sidecarEntry()], {
      projectRoot: tmpDir,
      recordedSidecarHashes: new Map([[sidecar, sha(Buffer.from('whatever\n'))]]),
    });

    expect(await fs.readFile(outside, 'utf8')).toBe('OUTSIDE\n');
    expect(result.sidecarHashes).toEqual({});
    expect((await fs.lstat(sidecar)).isSymbolicLink()).toBe(true);
  });
});

describe('managed_template uninstall: sidecar provenance', () => {
  async function installFixture({ sidecarBytes, recordedHash, trackedPath = 'docs/AI_HANDOFF/RULES.md' }) {
    const dir = path.dirname(path.join(tmpDir, trackedPath));
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(tmpDir, trackedPath), 'owner edit\n');
    if (sidecarBytes !== undefined) {
      await fs.writeFile(path.join(tmpDir, `${trackedPath}.ukit-new`), sidecarBytes);
    }
    const sidecars = recordedHash ? { [`${trackedPath}.ukit-new`]: recordedHash } : undefined;
    await writeInstallMeta({
      files: [{ p: trackedPath, t: 'config' }],
      ...(sidecars ? { sidecars } : {}),
    });
  }

  it('removes a recorded, unmodified generated sidecar', async () => {
    await installFixture({ sidecarBytes: 'generated\n', recordedHash: sha(Buffer.from('generated\n')) });
    const result = await uninstallUkit({ projectRoot: tmpDir });
    await expect(fs.lstat(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'))).rejects.toMatchObject({ code: 'ENOENT' });
    expect(result.preservedSidecars).toEqual([]);
  });

  it('preserves an owner-authored sidecar beside a tracked non-managed file', async () => {
    await installFixture({ trackedPath: 'docs/other.md', sidecarBytes: 'owner sidecar\n' });
    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(await fs.readFile(path.join(tmpDir, 'docs/other.md.ukit-new'), 'utf8')).toBe('owner sidecar\n');
    expect(result.preservedSidecars).toContain(path.join(tmpDir, 'docs/other.md.ukit-new'));
  });

  it('preserves an owner-modified generated sidecar (hash mismatch)', async () => {
    await installFixture({ sidecarBytes: 'owner merged\n', recordedHash: sha(Buffer.from('generated\n')) });
    const result = await uninstallUkit({ projectRoot: tmpDir });
    expect(await fs.readFile(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'), 'utf8')).toBe('owner merged\n');
    expect(result.preservedSidecars).toContain(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'));
  });

  it('dry-run lists only the recorded sidecar and writes nothing', async () => {
    await installFixture({ sidecarBytes: 'generated\n', recordedHash: sha(Buffer.from('generated\n')) });
    const dry = await uninstallUkit({ projectRoot: tmpDir, dryRun: true });
    expect(dry.wouldRemove).toContain(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'));
    expect(await fs.readFile(path.join(tmpDir, 'docs/AI_HANDOFF/RULES.md.ukit-new'), 'utf8')).toBe('generated\n');
    expect(dry.preservedSidecars).toEqual([]);
  });
});
