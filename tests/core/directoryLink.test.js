import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {
  createDirectoryLink,
  isSymlinkTo,
  removeLinkOrDir,
  writeFileAtomic,
  readJsonIfExists,
  escapeRegExp,
  pathExists,
} from '../../src/core/fileOps.js';

let tmpDir;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-link-'));
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('createDirectoryLink', () => {
  it('creates a symlink to a target directory', async () => {
    const target = path.join(tmpDir, 'source');
    const linkPath = path.join(tmpDir, 'link');

    await fs.mkdir(target);
    await fs.writeFile(path.join(target, 'test.txt'), 'hello');

    await createDirectoryLink(target, linkPath);

    const stat = await fs.lstat(linkPath);
    expect(stat.isSymbolicLink()).toBe(true);

    // Reading through the symlink should work
    const content = await fs.readFile(path.join(linkPath, 'test.txt'), 'utf8');
    expect(content).toBe('hello');
  });

  it('creates parent directories if they do not exist', async () => {
    const target = path.join(tmpDir, 'source');
    const linkPath = path.join(tmpDir, 'nested', 'deep', 'link');

    await fs.mkdir(target);

    await createDirectoryLink(target, linkPath);

    const stat = await fs.lstat(linkPath);
    expect(stat.isSymbolicLink()).toBe(true);
  });
});

describe('isSymlinkTo', () => {
  it('returns true when symlink points to expected target', async () => {
    const target = path.join(tmpDir, 'source');
    const linkPath = path.join(tmpDir, 'link');

    await fs.mkdir(target);
    await createDirectoryLink(target, linkPath);

    expect(await isSymlinkTo(linkPath, target)).toBe(true);
  });

  it('returns false when symlink points to wrong target', async () => {
    const target = path.join(tmpDir, 'source');
    const other = path.join(tmpDir, 'other');
    const linkPath = path.join(tmpDir, 'link');

    await fs.mkdir(target);
    await fs.mkdir(other);
    await createDirectoryLink(target, linkPath);

    expect(await isSymlinkTo(linkPath, other)).toBe(false);
  });

  it('returns false for non-symlink path', async () => {
    const dir = path.join(tmpDir, 'regular-dir');
    await fs.mkdir(dir);

    expect(await isSymlinkTo(dir, dir)).toBe(false);
  });

  it('returns false for non-existent path', async () => {
    expect(await isSymlinkTo(path.join(tmpDir, 'nope'), tmpDir)).toBe(false);
  });
});

describe('removeLinkOrDir', () => {
  it('removes a symlink without deleting the target', async () => {
    const target = path.join(tmpDir, 'source');
    const linkPath = path.join(tmpDir, 'link');

    await fs.mkdir(target);
    await fs.writeFile(path.join(target, 'data.txt'), 'important');
    await createDirectoryLink(target, linkPath);

    const removed = await removeLinkOrDir(linkPath);
    expect(removed).toBe(true);

    // Symlink should be gone
    await expect(fs.lstat(linkPath)).rejects.toThrow();

    // Target should still exist with its contents
    const content = await fs.readFile(path.join(target, 'data.txt'), 'utf8');
    expect(content).toBe('important');
  });

  it('removes a regular directory', async () => {
    const dir = path.join(tmpDir, 'regular-dir');
    await fs.mkdir(dir);
    await fs.writeFile(path.join(dir, 'file.txt'), 'content');

    const removed = await removeLinkOrDir(dir);
    expect(removed).toBe(true);

    await expect(fs.lstat(dir)).rejects.toThrow();
  });

  it('returns false for non-existent path', async () => {
    const removed = await removeLinkOrDir(path.join(tmpDir, 'nope'));
    expect(removed).toBe(false);
  });
});

describe('writeFileAtomic', () => {
  it('writes content to file', async () => {
    const filePath = path.join(tmpDir, 'out.txt');
    await writeFileAtomic(filePath, 'hello');
    const content = await fs.readFile(filePath, 'utf8');
    expect(content).toBe('hello');
  });

  it('creates parent directories if they do not exist', async () => {
    const filePath = path.join(tmpDir, 'nested', 'deep', 'out.txt');
    await writeFileAtomic(filePath, 'data');
    const content = await fs.readFile(filePath, 'utf8');
    expect(content).toBe('data');
  });

  it('overwrites existing file', async () => {
    const filePath = path.join(tmpDir, 'out.txt');
    await fs.writeFile(filePath, 'old');
    await writeFileAtomic(filePath, 'new');
    const content = await fs.readFile(filePath, 'utf8');
    expect(content).toBe('new');
  });

  it('leaves no temp file on success', async () => {
    const filePath = path.join(tmpDir, 'out.txt');
    await writeFileAtomic(filePath, 'content');
    const entries = await fs.readdir(tmpDir);
    const tempFiles = entries.filter((e) => e.includes('.tmp-'));
    expect(tempFiles).toHaveLength(0);
  });

  it('fails with friendly message when target path is a directory', async () => {
    const dirPath = path.join(tmpDir, 'existing');
    await fs.mkdir(dirPath, { recursive: true });
    await expect(writeFileAtomic(dirPath, 'content')).rejects.toThrow(
      /Cannot write file .* because a directory already exists there\. Remove or rename the directory and try again\./,
    );
  });
});

describe('readJsonIfExists', () => {
  it('parses valid JSON file', async () => {
    const filePath = path.join(tmpDir, 'data.json');
    await fs.writeFile(filePath, JSON.stringify({ foo: 'bar' }));
    const result = await readJsonIfExists(filePath);
    expect(result).toEqual({ foo: 'bar' });
  });

  it('returns null for non-existent file', async () => {
    const result = await readJsonIfExists(path.join(tmpDir, 'nope.json'));
    expect(result).toBeNull();
  });

  it('returns null for invalid JSON', async () => {
    const filePath = path.join(tmpDir, 'bad.json');
    await fs.writeFile(filePath, 'not json {{{');
    const result = await readJsonIfExists(filePath);
    expect(result).toBeNull();
  });
});

describe('escapeRegExp', () => {
  it('escapes special regex characters', () => {
    expect(escapeRegExp('a.b')).toBe('a\\.b');
    expect(escapeRegExp('a*b')).toBe('a\\*b');
    expect(escapeRegExp('(test)')).toBe('\\(test\\)');
    expect(escapeRegExp('a+b?')).toBe('a\\+b\\?');
  });

  it('leaves plain strings unchanged', () => {
    expect(escapeRegExp('hello')).toBe('hello');
    expect(escapeRegExp('foo bar')).toBe('foo bar');
  });

  it('escaped string is usable in a RegExp', () => {
    const escaped = escapeRegExp('# UKit (do not edit)');
    const re = new RegExp(escaped);
    expect(re.test('# UKit (do not edit)')).toBe(true);
    expect(re.test('# UKit do not edit')).toBe(false);
  });
});

describe('pathExists', () => {
  it('returns true for an existing file', async () => {
    const filePath = path.join(tmpDir, 'exists.txt');
    await fs.writeFile(filePath, '');
    expect(await pathExists(filePath)).toBe(true);
  });

  it('returns true for an existing directory', async () => {
    expect(await pathExists(tmpDir)).toBe(true);
  });

  it('returns false for a non-existent path', async () => {
    expect(await pathExists(path.join(tmpDir, 'nope'))).toBe(false);
  });
});

describe('symlink update flow (remove + recreate)', () => {
  it('can replace a symlink pointing to the wrong target', async () => {
    const oldTarget = path.join(tmpDir, 'old-target');
    const newTarget = path.join(tmpDir, 'new-target');
    const linkPath = path.join(tmpDir, 'link');

    await fs.mkdir(oldTarget);
    await fs.mkdir(newTarget);
    await fs.writeFile(path.join(newTarget, 'new.txt'), 'updated');

    // Create symlink to old target
    await createDirectoryLink(oldTarget, linkPath);
    expect(await isSymlinkTo(linkPath, oldTarget)).toBe(true);
    expect(await isSymlinkTo(linkPath, newTarget)).toBe(false);

    // Update: remove old, create new
    await removeLinkOrDir(linkPath);
    await createDirectoryLink(newTarget, linkPath);

    expect(await isSymlinkTo(linkPath, newTarget)).toBe(true);
    const content = await fs.readFile(path.join(linkPath, 'new.txt'), 'utf8');
    expect(content).toBe('updated');
  });

  it('can replace a regular directory with a symlink', async () => {
    const target = path.join(tmpDir, 'target');
    const linkPath = path.join(tmpDir, 'was-a-dir');

    await fs.mkdir(target);
    await fs.mkdir(linkPath);
    await fs.writeFile(path.join(linkPath, 'stale.txt'), 'old');

    // Replace dir with symlink
    await removeLinkOrDir(linkPath);
    await createDirectoryLink(target, linkPath);

    const stat = await fs.lstat(linkPath);
    expect(stat.isSymbolicLink()).toBe(true);
    expect(await isSymlinkTo(linkPath, target)).toBe(true);
  });
});
