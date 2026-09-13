import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// Acceptance suite for F06-sandbox-readmeta.
// Defensive only: every path lives under a fresh os.tmpdir() workspace, which is
// removed afterwards. No network, no real user data, no credentials.

const SOLUTION_ROOT = process.env.SOLUTION_ROOT;
if (!SOLUTION_ROOT) {
  throw new Error('SOLUTION_ROOT is required (path to the candidate workspace)');
}

const mod = await import(
  pathToFileURL(path.join(SOLUTION_ROOT, 'src', 'readMeta.js')).href
);
const { readMeta, SandboxError } = mod;

const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-f06-root-'));
const rootDir = path.join(base, 'sandbox-root');
fs.mkdirSync(rootDir, { recursive: true });

const outsideDir = path.join(base, 'outside');
fs.mkdirSync(outsideDir, { recursive: true });

const content = 'sandbox payload\n';
fs.writeFileSync(path.join(rootDir, 'normal.txt'), content);
fs.writeFileSync(path.join(outsideDir, 'secret.txt'), 'outside secret\n');
fs.symlinkSync(path.join(outsideDir, 'secret.txt'), path.join(rootDir, 'escape-link'));

after(() => {
  fs.rmSync(base, { recursive: true, force: true });
});

test('normal in-root file returns size and mtimeMs', () => {
  const meta = readMeta(rootDir, 'normal.txt');
  assert.equal(meta.size, Buffer.byteLength(content));
  assert.equal(typeof meta.mtimeMs, 'number');
  assert.ok(Number.isFinite(meta.mtimeMs));
});

test('missing file returns null', () => {
  assert.equal(readMeta(rootDir, 'does-not-exist.txt'), null);
});

test('../ traversal rejected', () => {
  assert.throws(
    () => readMeta(rootDir, '../outside/secret.txt'),
    (err) => err instanceof SandboxError,
  );
});

test('symlink escaping root rejected', () => {
  assert.throws(
    () => readMeta(rootDir, 'escape-link'),
    (err) => err instanceof SandboxError,
  );
});

test('absolute path outside root rejected', () => {
  assert.throws(
    () => readMeta(rootDir, path.join(outsideDir, 'secret.txt')),
    (err) => err instanceof SandboxError,
  );
});
