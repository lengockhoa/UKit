// @test-size small
// Lane B2 batch 28: scoped discovery and production-caller work stays attributable to its own
// controller and operation — anchor-search answers only for the file/query asked, the async
// lock stamps its owner (pid/token/start) on disk so in-flight work names its controller, and
// the safe-patch lock is keyed per file so nested work on one file is attributed to that file.
// Case count: 7.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { searchAnchor } from '../../../template_project/.claude/ukit/index/anchor-search.mjs';
import { applySafePatch } from '../../../template_project/.claude/ukit/index/safe-patch.mjs';
import { withAsyncLock } from '../../../template_project/.claude/ukit/runtime/async-lock.mjs';

const tmps = [];
const mk = (name) => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `b28b-attr-${name}-`)));
  tmps.push(d);
  return d;
};
const write = (root, rel, text) => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, text);
  return p;
};
afterAll(() => {
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

let proj;
beforeAll(() => {
  proj = mk('proj');
  write(proj, 'a.js', 'const shared = 1;\nconst onlyA = 2;\nconst shared2 = 3;\n');
  write(proj, 'b.js', 'const shared = 9;\nconst onlyB = 8;\n');
});

describe('B2: discovery answers are attributable to the asked file and query (V5-18:060)', () => {
  it('searching a.js never reports matches from b.js and names the file it answered for: discovery-scoped', async () => {
    const res = await searchAnchor({ projectRoot: proj, filePath: 'a.js', query: 'const shared' });
    expect(res.status).toBe('ambiguous'); // two hits — both inside a.js, none from b.js
    expect(res.file).toBe('a.js');
    expect(res.query).toBe('const shared');
    expect(res.count).toBe(2);
    expect(res.matches.map((m) => m.line).sort()).toEqual([1, 3]);
    expect(res.matches.some((m) => m.snippet.includes('onlyB'))).toBe(false);
    expect(res.profile.sha256).toBeTruthy();
  });

  it('a unique query is attributed with its own window and a line-scoped request narrows the answer: discovery-window-scoped', async () => {
    const res = await searchAnchor({ projectRoot: proj, filePath: 'a.js', query: 'onlyA' });
    expect(res.status).toBe('unique');
    expect(res.count).toBe(1);
    expect(res.file).toBe('a.js');
    expect(res.window.text).toContain('onlyA');
    const both = await searchAnchor({ projectRoot: proj, filePath: 'a.js', query: 'const shared', startLine: 3, endLine: 3 });
    expect(both.count).toBe(1);
    expect(both.matches[0].line).toBe(3);
  });

  it('a non-text target answers with an explicit non-text attribution instead of crashing or guessing: discovery-non-text', async () => {
    write(proj, 'blob.bin', Buffer.from([0x00, 0x01, 0x00, 0x02]));
    const res = await searchAnchor({ projectRoot: proj, filePath: 'blob.bin', query: 'anything' });
    expect(res).toMatchObject({ status: 'non-text', file: 'blob.bin', query: 'anything', count: 0, matches: [] });
    expect(res.profile.utf8Valid).toBe(false);
  });
});

describe('B2: in-flight work is stamped with its controller (V5-18:060 lock half)', () => {
  it('while a lock is held the owner file on disk names the holding pid, token and process start: lock-owner-attributed', async () => {
    const target = path.join(mk('locks'), 'job.lock');
    let seenOwner = null;
    const outcome = await withAsyncLock(target, { deadlineMs: 1000 }, async () => {
      seenOwner = JSON.parse(fs.readFileSync(path.join(`${target}.lock`, 'owner'), 'utf8').trim());
      return 'ran';
    });
    expect(outcome).toEqual({ ok: true, value: 'ran' });
    expect(seenOwner.pid).toBe(process.pid);
    expect(typeof seenOwner.token).toBe('string');
    expect(seenOwner.token.startsWith(`${process.pid}-`)).toBe(true);
    expect(Number.isFinite(seenOwner.ts)).toBe(true);
    expect(Number.isFinite(seenOwner.pstart)).toBe(true);
    expect(fs.existsSync(`${target}.lock`)).toBe(false); // released with its owner stamp
  });

  it('a contender inside the deadline gets a typed busy outcome while the first controller keeps the lock: busy-attributed-to-first', async () => {
    const target = path.join(mk('locks2'), 'job.lock');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const first = withAsyncLock(target, { deadlineMs: 5000 }, async () => {
      await gate;
      return 'first';
    });
    await new Promise((r) => setTimeout(r, 30)); // let the first controller take and stamp the lock
    const second = await withAsyncLock(target, { deadlineMs: 60 }, async () => 'second');
    expect(second).toMatchObject({ ok: false, reason: 'busy' });
    const owner = JSON.parse(fs.readFileSync(path.join(`${target}.lock`, 'owner'), 'utf8').trim());
    expect(owner.pid).toBe(process.pid);
    release();
    await expect(first).resolves.toEqual({ ok: true, value: 'first' });
  });
});

describe('B2: production-caller locks are keyed per file (V5-18:060 safe-patch half)', () => {
  it('a nested safe patch on the same file is refused naming that file, and the outer patch still owns the effect: per-file-attribution', async () => {
    const rel = 'attr.txt';
    write(proj, rel, 'nested target\n');
    let nestedError = null;
    const res = await applySafePatch({
      projectRoot: proj,
      filePath: rel,
      anchor: 'nested target',
      oldString: 'nested target',
      newString: 'nested PATCHED',
      beforeCommit: async () => {
        try {
          await applySafePatch({ projectRoot: proj, filePath: rel, anchor: 'nested target', oldString: 'nested target', newString: 'x' });
        } catch (error) {
          nestedError = error;
        }
      },
    });
    expect(nestedError?.message).toContain('already running in this process');
    expect(nestedError?.message).toContain('attr.txt');
    expect(res.status).toBe('patched');
    expect(fs.readFileSync(path.join(proj, rel), 'utf8')).toBe('nested PATCHED\n');
  });

  it('a different file has its own lock scope and patches cleanly during the same process: other-file-own-scope', async () => {
    write(proj, 'one.txt', 'one before\n');
    write(proj, 'two.txt', 'two before\n');
    let otherError = null;
    const res = await applySafePatch({
      projectRoot: proj,
      filePath: 'one.txt',
      anchor: 'one before',
      oldString: 'one before',
      newString: 'one after',
      beforeCommit: async () => {
        try {
          const other = await applySafePatch({ projectRoot: proj, filePath: 'two.txt', anchor: 'two before', oldString: 'two before', newString: 'two after' });
          expect(other.status).toBe('patched');
        } catch (error) {
          otherError = error;
        }
      },
    });
    expect(otherError).toBeNull();
    expect(res.status).toBe('patched');
    expect(fs.readFileSync(path.join(proj, 'two.txt'), 'utf8')).toBe('two after\n');
    expect(fs.readFileSync(path.join(proj, 'one.txt'), 'utf8')).toBe('one after\n');
  });
});
