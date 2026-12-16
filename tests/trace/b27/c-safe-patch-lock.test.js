// @test-size medium
// b27 lane C: the cross-process safe-patch lock (S28) under real OS-process races released by a barrier file. Every writer
// holds its read->write window open (beforeCommit delay) so, WITHOUT the lock, the later writers would all be refused as
// stale and the "all patched" assertions below would fail. Cases: 7
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { cli, makeTmp, race, sha256 } from './_patch-helpers.js';

const { applySafePatch } = await import('../../../template_project/.claude/ukit/index/safe-patch.mjs');
const dirs = [];
const tmp = (p) => { const d = makeTmp(p); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });

const ORIGINAL = `header\n${Array.from({ length: 8 }, (_, i) => `slot-${i}: old\n`).join('')}footer\n`;
const slotSpec = (i, extra = {}) => ({ file: 'f.txt', anchor: `slot-${i}:`, old: `slot-${i}: old`, new: `slot-${i}: new-${i}`, delayMs: 40, ...extra });
const project = (name, content = ORIGINAL) => {
  const root = tmp(`ukit-b27-${name}-`);
  fs.writeFileSync(path.join(root, 'f.txt'), content);
  return root;
};
const read = (root, f = 'f.txt') => fs.readFileSync(path.join(root, f), 'utf8');
// The receipts must form ONE linear chain: each writer's `before` digest is the previous writer's `after` digest.
const chainOf = (receipts, startSha) => {
  const byBefore = new Map(receipts.map((r) => [r.sha256.before, r]));
  const ordered = [];
  let cursor = startSha;
  while (byBefore.has(cursor)) { const r = byBefore.get(cursor); ordered.push(r); cursor = r.sha256.after; }
  return { ordered, end: cursor };
};

let race1; let race2; let root1; let root2; let baselineRoot;
beforeAll(async () => {
  root1 = project('distinct');
  race1 = await race(root1, Array.from({ length: 8 }, (_, i) => slotSpec(i)));
  // second race: the same 8 distinct requests plus 3 rivals that all want the same line as slot-0
  root2 = project('conflict');
  race2 = await race(root2, [...Array.from({ length: 8 }, (_, i) => slotSpec(i)), ...['A', 'B', 'C'].map((k) => slotSpec(0, { new: `slot-0: rival-${k}` }))]);
  // sequential baseline of the distinct requests (the same product function, one after the other)
  baselineRoot = project('baseline');
  const baseline = [];
  for (let i = 0; i < 8; i += 1) {
    baseline.push(await applySafePatch({ projectRoot: baselineRoot, filePath: 'f.txt', anchor: `slot-${i}:`, oldString: `slot-${i}: old`, newString: `slot-${i}: new-${i}`, contextLines: 50 }));
  }
  baselineRoot = { root: baselineRoot, receipts: baseline };
}, 60000);

describe('b27 lane C: safe-patch cross-process lock', () => {
  it('[V5-18:354] eight parallel safe-patch processes on distinct anchors of one file: every patched receipt is present in the final bytes', () => {
    expect(race1.map((r) => r.ok)).toEqual(Array(8).fill(true));
    const final = read(root1);
    race1.forEach((r, i) => {
      expect(r.receipt.status).toBe('patched');
      expect(r.receipt.anchor).toBe(`slot-${i}:`); // each receipt belongs to its own requested operation
      expect(final).toContain(`slot-${i}: new-${i}\n`);
      expect(final).not.toContain(`slot-${i}: old`);
    });
    expect(final.startsWith('header\n')).toBe(true);
    expect(final.endsWith('footer\n')).toBe(true);
  });

  it('[V5-18:353] receipt count reconciles with the changes present in the bytes and the requested scope; every refused rival changed nothing', () => {
    const final = read(root2);
    const patched = race2.filter((r) => r.ok);
    const refused = race2.filter((r) => !r.ok);
    // requested scope: 8 distinct lines + one contested line (4 requests on slot-0)
    expect(patched).toHaveLength(8);
    expect(refused).toHaveLength(3);
    expect(patched.every((r) => r.receipt.status === 'patched')).toBe(true);
    // actual result: the number of changed lines equals the number of patched receipts
    const changedLines = final.split('\n').filter((l) => /^slot-\d: (new-|rival-)/.test(l));
    expect(changedLines).toHaveLength(patched.length);
    expect(final.match(/slot-\d: old/g)).toBeNull();
    // refused ones: their text is absent and the error says why (the winning request already consumed the old text)
    for (const r of refused) expect(r.error).toBe('Patch old text occurrence is 0; expected exactly 1.');
    const winners = ['A', 'B', 'C'].filter((k) => final.includes(`slot-0: rival-${k}\n`)).concat(final.includes('slot-0: new-0\n') ? ['own'] : []);
    expect(winners).toHaveLength(1); // exactly one writer of the contested line survived
    expect(final).toContain('header\n');
    expect(final).toContain('footer\n');
  });

  it('[V5-18:358] the later writer re-reads the earlier writer bytes: receipts form one linear before/after digest chain ending at the final file', () => {
    const receipts = race1.map((r) => r.receipt);
    const { ordered, end } = chainOf(receipts, sha256(ORIGINAL));
    expect(ordered).toHaveLength(8); // a writer that rebuilt from an older read would share a `before` digest and break the chain
    expect(new Set(receipts.map((r) => r.sha256.before)).size).toBe(8);
    expect(end).toBe(sha256(fs.readFileSync(path.join(root1, 'f.txt'))));
  });

  it('[V5-18:356] the concurrent result equals the sequential baseline of the same patches (bytes and final digest)', () => {
    expect(read(root1)).toBe(read(baselineRoot.root));
    const seqEnd = baselineRoot.receipts.at(-1).sha256.after;
    const concEnd = chainOf(race1.map((r) => r.receipt), sha256(ORIGINAL)).end;
    expect(concEnd).toBe(seqEnd);
  });

  it('[V5-18:350] same-file writers are serialised while writers on different files run independently', async () => {
    const root = tmp('ukit-b27-cb-');
    fs.writeFileSync(path.join(root, 'a.txt'), ORIGINAL);
    fs.writeFileSync(path.join(root, 'b.txt'), ORIGINAL);
    const mk = (file, i) => slotSpec(i, { file, delayMs: 300 });
    const out = await race(root, [0, 1, 2, 3].map((i) => mk('a.txt', i)).concat([0, 1, 2, 3].map((i) => mk('b.txt', i))));
    expect(out.every((r) => r.ok)).toBe(true);
    const spans = (file) => out.filter((r) => r.receipt.file === file).map((r) => [r.enter, r.leave]).sort((x, y) => x[0] - y[0]);
    for (const file of ['a.txt', 'b.txt']) {
      const s = spans(file);
      expect(s).toHaveLength(4);
      for (let i = 1; i < s.length; i += 1) expect(s[i][0]).toBeGreaterThanOrEqual(s[i - 1][1] - 5); // critical sections of one file never overlap
    }
    const [a, b] = [spans('a.txt'), spans('b.txt')];
    const overlap = a.some(([s1, e1]) => b.some(([s2, e2]) => s1 < e2 && s2 < e1)); // different files are not blocked by each other
    expect(overlap).toBe(true);
    for (const file of ['a.txt', 'b.txt']) {
      const text = read(root, file);
      for (let i = 0; i < 4; i += 1) expect(text).toContain(`slot-${i}: new-${i}\n`);
      expect(text).toContain('slot-4: old\n');
    }
  });

  it('[V5-18:355] the lock is keyed by the real path: a symlink alias and the real file serialise instead of racing', async () => {
    const root = tmp('ukit-b27-alias-');
    fs.writeFileSync(path.join(root, 'real.txt'), ORIGINAL);
    fs.symlinkSync('real.txt', path.join(root, 'alias.txt'));
    const out = await race(root, [slotSpec(0, { file: 'real.txt', delayMs: 250 }), slotSpec(1, { file: 'alias.txt', delayMs: 250 }), slotSpec(2, { file: 'real.txt', delayMs: 250 }), slotSpec(3, { file: 'alias.txt', delayMs: 250 })]);
    expect(out.map((r) => r.ok)).toEqual([true, true, true, true]);
    const s = out.map((r) => [r.enter, r.leave]).sort((x, y) => x[0] - y[0]);
    for (let i = 1; i < s.length; i += 1) expect(s[i][0]).toBeGreaterThanOrEqual(s[i - 1][1] - 5);
    expect(fs.lstatSync(path.join(root, 'alias.txt')).isSymbolicLink()).toBe(true);
    const text = read(root, 'real.txt');
    for (let i = 0; i < 4; i += 1) expect(text).toContain(`slot-${i}: new-${i}\n`);
    expect(chainOf(out.map((r) => r.receipt), sha256(ORIGINAL)).ordered).toHaveLength(4);
  });

  it('[V5-18:360] a material change made while the patch is being prepared refuses the patch as stale and the change is not overwritten', async () => {
    const root = project('stale');
    const target = path.join(root, 'f.txt');
    const external = `${ORIGINAL}appended-by-another-tool\n`;
    await expect(applySafePatch({
      projectRoot: root, filePath: 'f.txt', anchor: 'slot-1:', oldString: 'slot-1: old', newString: 'slot-1: new', contextLines: 50,
      beforeCommit: async () => { fs.writeFileSync(target, external); },
    })).rejects.toThrow('Stale snapshot: file changed while the patch was being prepared; re-read before patching.');
    expect(fs.readFileSync(target, 'utf8')).toBe(external);
    // a later CLI patch that still carries the pre-change digest is refused too; the changed file is still intact
    const late = await cli(root, ['--file', 'f.txt', '--anchor', 'slot-2:', '--old', 'slot-2: old', '--new', 'slot-2: new', '--expect-sha', sha256(ORIGINAL)]);
    expect(late.code).toBe(1);
    expect(late.stderr).toContain('[ukit:safe-patch] ERROR: Stale snapshot: file changed since expectSha was taken; re-read before patching.');
    expect(fs.readFileSync(target, 'utf8')).toBe(external);
  });
});
