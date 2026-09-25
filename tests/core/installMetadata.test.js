import { describe, it, expect, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { writeInstallMetadata, removeTrackedPathsFromMetadata } from '../../src/core/metadata.js';

// TASK-010 — BUG C79-12 / FR-012: writeInstallMetadata and
// removeTrackedPathsFromMetadata performed an unlocked cross-process
// read-modify-write on .ukit/install.json. Two concurrent installs both read
// the same previous file list and last-writer-wins the merge → tracked-file
// entries are lost → uninstall orphans managed files. Both flows are now
// serialized under withFileLock(installMetaPath); lock-wait expiry degrades
// explicitly (console.warn + skipped write), never an unlocked write.

const tmpDirs = [];
function mkTmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-install-meta-${prefix}-`));
  tmpDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

function makeRoot(prefix) {
  const projectRoot = mkTmp(prefix);
  const installMetaPath = path.join(projectRoot, '.ukit', 'install.json');
  return { projectRoot, installMetaPath };
}

const manifest = { name: '@ngockhoale/ukit', version: '9.9.9' };
const stackContext = { runtime: { node: 'test' } };
const providerContext = { providers: ['claude'] };
const summary = { create: 1, update: 0, skip: 0, unchanged: 0 };

function writeArgs(projectRoot, installMetaPath, relPaths) {
  return {
    installMetaPath,
    packageVersion: '9.9.9',
    manifest,
    stackContext,
    providerContext,
    summary,
    projectRoot,
    writes: relPaths.map((rel) => ({ targetPath: path.join(projectRoot, rel), type: 'command' })),
  };
}

function readMeta(installMetaPath) {
  return JSON.parse(fs.readFileSync(installMetaPath, 'utf8'));
}

// Plant a live-holder lock on install.json: owned by THIS pid (provably alive,
// so no stale reclaim) and fresh. Pre-fix code ignores it entirely — every
// reader sees the same pre-state → deterministic lost-update RED. Post-fix it
// serializes the two mutations; the test releases it once both are queued.
function holdLock(installMetaPath) {
  const lockDir = `${installMetaPath}.lock`;
  fs.mkdirSync(lockDir, { recursive: true });
  fs.writeFileSync(
    path.join(lockDir, 'owner'),
    `${JSON.stringify({ pid: process.pid, token: 'test-holder', ts: Date.now() })}\n`,
    'utf8',
  );
}
function releaseLock(installMetaPath) {
  fs.rmSync(`${installMetaPath}.lock`, { recursive: true, force: true });
}

describe('install metadata serialization (TASK-010 / C79-12)', () => {
  it('happy: single writeInstallMetadata writes tracked entries', async () => {
    const { projectRoot, installMetaPath } = makeRoot('happy-');
    await writeInstallMetadata(writeArgs(projectRoot, installMetaPath, ['.claude/commands/a.md']));

    const meta = readMeta(installMetaPath);
    expect(meta.tool).toBe('ukit');
    expect(meta.files).toEqual([{ p: '.claude/commands/a.md', t: 'command' }]);
    // Lock released after the write.
    expect(fs.existsSync(`${installMetaPath}.lock`)).toBe(false);
  });

  it('regression: two concurrent writers keep the UNION of tracked files', async () => {
    const { projectRoot, installMetaPath } = makeRoot('union-');
    holdLock(installMetaPath);

    const first = writeInstallMetadata(writeArgs(projectRoot, installMetaPath, ['.claude/commands/a.md']));
    const second = writeInstallMetadata(writeArgs(projectRoot, installMetaPath, ['.claude/hooks/b.mjs']));

    // Give both writers time to reach their read (buggy) or queue on the lock
    // (fixed) before the holder steps aside.
    await new Promise((resolve) => setTimeout(resolve, 150));
    releaseLock(installMetaPath);
    await Promise.all([first, second]);

    const paths = readMeta(installMetaPath).files.map((e) => e.p);
    expect(paths.sort()).toEqual(['.claude/commands/a.md', '.claude/hooks/b.mjs']);
    expect(fs.existsSync(`${installMetaPath}.lock`)).toBe(false);
  }, 20_000);

  it('regression: concurrent write + remove apply to the post-merge set', async () => {
    const { projectRoot, installMetaPath } = makeRoot('merge-remove-');
    fs.mkdirSync(path.dirname(installMetaPath), { recursive: true });
    fs.writeFileSync(
      installMetaPath,
      JSON.stringify({ tool: 'ukit', files: [{ p: '.claude/commands/old.md', t: 'command' }] }),
    );
    holdLock(installMetaPath);

    const writer = writeInstallMetadata(writeArgs(projectRoot, installMetaPath, ['.claude/commands/new.md']));
    const remover = removeTrackedPathsFromMetadata({
      installMetaPath,
      projectRoot,
      removeRelativePaths: ['.claude/commands/old.md'],
    });

    await new Promise((resolve) => setTimeout(resolve, 150));
    releaseLock(installMetaPath);
    await Promise.all([writer, remover]);

    // Serialized in either order the outcome is identical: union {old,new}
    // minus removed {old} = {new}. A lost update resurrects old or drops new.
    const paths = readMeta(installMetaPath).files.map((e) => e.p);
    expect(paths).toEqual(['.claude/commands/new.md']);
    expect(fs.existsSync(`${installMetaPath}.lock`)).toBe(false);
  }, 20_000);

  it('edge: lock held past maxWait warns and skips the write (never unlocked)', async () => {
    const { projectRoot, installMetaPath } = makeRoot('expired-');
    fs.mkdirSync(path.dirname(installMetaPath), { recursive: true });
    // Unstamped fresh lock: ownerless, never reclaimable inside a short budget.
    fs.mkdirSync(`${installMetaPath}.lock`);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    await expect(
      writeInstallMetadata({
        ...writeArgs(projectRoot, installMetaPath, ['.claude/commands/a.md']),
        lockMaxWaitMs: 200,
      }),
    ).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
    expect(fs.existsSync(installMetaPath)).toBe(false); // skipped — not written unlocked
  });

  it('edge: corrupt prior install.json surfaces the readJsonIfExists contract (throws)', async () => {
    const { projectRoot, installMetaPath } = makeRoot('corrupt-');
    fs.mkdirSync(path.dirname(installMetaPath), { recursive: true });
    fs.writeFileSync(installMetaPath, 'not-json{{', 'utf8');

    // readJsonIfExists only swallows ENOENT; a SyntaxError propagates. This is
    // the pre-existing contract — the fix moves the read under the lock but
    // must not swallow parse errors into a silent wipe.
    await expect(
      writeInstallMetadata(writeArgs(projectRoot, installMetaPath, ['.claude/commands/a.md'])),
    ).rejects.toThrow(SyntaxError);
    // The lock is released even when the critical section throws.
    expect(fs.existsSync(`${installMetaPath}.lock`)).toBe(false);
  });
});
