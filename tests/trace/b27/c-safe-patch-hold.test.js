// @test-size medium
// b27 lane C: a safe-patch writer that holds the lock past the deadline (real CLI contender, real holder process), a reader
// (source-snapshot) that never takes the writer lock, and the tmp lock fallback that keeps the protections effective. Cases: 3
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cli, makeTmp, race, REPO, sha256, startRace } from './_patch-helpers.js';

const SNAPSHOT = path.join(REPO, 'template_project', '.claude', 'ukit', 'index', 'source-snapshot.mjs');
const dirs = [];
const tmp = (p) => { const d = makeTmp(p); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const run = (args, cwd) => new Promise((resolve) => {
  const p = spawn(process.execPath, args, { cwd });
  let stdout = ''; let stderr = '';
  p.stdout.on('data', (d) => { stdout += d; });
  p.stderr.on('data', (d) => { stderr += d; });
  p.on('close', (code) => resolve({ code, stdout, stderr }));
});
const waitFor = async (file) => { const end = Date.now() + 15000; while (!fs.existsSync(file)) { if (Date.now() > end) throw new Error('holder never entered the locked section'); await new Promise((r) => setTimeout(r, 10)); } };

const ORIGINAL = 'alpha\nbeta\ngamma\n';
const lockEntries = (root) => {
  const dir = path.join(root, '.ukit', 'storage', 'locks', 'safe-patch');
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null;
};

const held = {};
beforeAll(async () => {
  const root = tmp('ukit-b27-hold-');
  const file = path.join(root, 'f.txt');
  fs.writeFileSync(file, ORIGINAL);
  const holdSignal = path.join(root, 'held.flag');
  // the holder is a separate OS process that patches `beta` but keeps its locked read->write window open for 17 s
  const holder = await startRace(root, [{ file: 'f.txt', anchor: 'beta', old: 'beta', new: 'beta-HOLDER', delayMs: 17000, holdSignal }]);
  holder.release();
  await waitFor(holdSignal);
  held.root = root;
  held.lockDuring = lockEntries(root);
  // reader: source-snapshot while the writer holds the lock
  const snapPath = path.join(root, 'snap.md');
  const t0 = Date.now();
  held.snap = await run([SNAPSHOT, file, snapPath], root);
  held.snapMs = Date.now() - t0;
  held.check = await run([SNAPSHOT, '--check', snapPath, file], root);
  held.snapText = fs.readFileSync(snapPath, 'utf8');
  held.lockAfterReader = lockEntries(root);
  held.bytesAfterReader = fs.readFileSync(file, 'utf8');
  // contender through the real CLI: must give up at the 15 s deadline without writing
  held.contender = await cli(root, ['--file', 'f.txt', '--anchor', 'gamma', '--old', 'gamma', '--new', 'gamma-CONTENDER']);
  held.bytesAfterContender = fs.readFileSync(file, 'utf8');
  held.holderResult = (await holder.results())[0];
  held.finalBytes = fs.readFileSync(file, 'utf8');
  holder.cleanup();
}, 60000);

describe('b27 lane C: holder, reader and lock fallback', () => {
  it('[V5-18:357] a writer that cannot get the lock before the deadline reports the exact error and recovery (retry) and writes nothing', () => {
    expect(held.lockDuring).toHaveLength(1); // the holder really owns the one lock for this file
    expect(held.contender.code).toBe(1);
    expect(held.contender.stdout).toBe('');
    expect(held.contender.stderr).toBe('[ukit:safe-patch] ERROR: Another safe patch holds the lock on f.txt; nothing was written, retry.\n');
    expect(held.bytesAfterContender).toBe(ORIGINAL); // nothing half-written while the holder was still inside its window
    expect(held.holderResult.ok).toBe(true); // the holder is unaffected and lands its own change
    expect(held.finalBytes).toBe('alpha\nbeta-HOLDER\ngamma\n');
    expect(held.finalBytes).not.toContain('CONTENDER');
  });

  it('[V5-18:160] [V5-18:190] the writer owns the lock and canonical bytes; a source-snapshot reader never takes the lock, is not blocked and gets a consistent header and digest', () => {
    expect(held.snap.code).toBe(0);
    expect(held.snapMs).toBeLessThan(10000); // not queued behind the 17 s writer window
    expect(held.lockAfterReader).toEqual(held.lockDuring); // the reader created no lock entry and removed none
    expect(held.snapText).toContain(`- SHA-256: ${sha256(ORIGINAL)}`);
    expect(held.snapText).toContain(`- Bytes: ${Buffer.byteLength(ORIGINAL)}`);
    expect(held.check.code).toBe(0);
    expect(held.check.stdout).toContain(`copy matches recorded sha256 ${sha256(ORIGINAL)} and the live original`);
    expect(held.bytesAfterReader).toBe(ORIGINAL); // the reader contributed evidence only; it never changed the writer-owned file
  });

  it('[V5-18:150] with unwritable project lock storage the lock falls back to the tmp dir, keeps serialising writers, preserves the custom CRLF/BOM profile and still refuses a symlink out of the project', async () => {
    const root = tmp('ukit-b27-fallback-');
    const fakeTmp = tmp('ukit-b27-faketmp-');
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'locks'), 'not a directory'); // project lock storage cannot be created
    const original = `﻿head\r\n${Array.from({ length: 4 }, (_, i) => `slot-${i}: old\r\n`).join('')}tail\r\n`;
    fs.writeFileSync(path.join(root, 'f.txt'), original);
    const env = { TMPDIR: fakeTmp, TMP: fakeTmp, TEMP: fakeTmp };
    const out = await race(root, [0, 1, 2, 3].map((i) => ({ file: 'f.txt', anchor: `slot-${i}:`, old: `slot-${i}: old`, new: `slot-${i}: new`, delayMs: 60 })), env);
    expect(out.map((r) => r.ok)).toEqual([true, true, true, true]); // serialised by the fallback lock (a lockless race would refuse stale)
    expect(fs.existsSync(path.join(fakeTmp, 'ukit-safe-patch-locks'))).toBe(true);
    expect(fs.readFileSync(path.join(root, '.ukit', 'storage', 'locks'), 'utf8')).toBe('not a directory');
    const bytes = fs.readFileSync(path.join(root, 'f.txt'));
    expect(bytes.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(true); // BOM kept
    const text = bytes.toString('utf8');
    expect(text).toBe(`﻿head\r\n${Array.from({ length: 4 }, (_, i) => `slot-${i}: new\r\n`).join('')}tail\r\n`); // CRLF kept, no bare LF
    // ownership protection: a link that escapes the project is still refused, the outside file is untouched
    const outside = tmp('ukit-b27-outside-');
    fs.writeFileSync(path.join(outside, 'o.txt'), 'outside secret\n');
    fs.symlinkSync(path.join(outside, 'o.txt'), path.join(root, 'link.txt'));
    const esc = await cli(root, ['--file', 'link.txt', '--anchor', 'outside', '--old', 'secret', '--new', 'changed'], env);
    expect(esc.code).toBe(1);
    expect(esc.stderr).toContain('Path escapes project root: link.txt');
    expect(fs.readFileSync(path.join(outside, 'o.txt'), 'utf8')).toBe('outside secret\n');
  });
});
