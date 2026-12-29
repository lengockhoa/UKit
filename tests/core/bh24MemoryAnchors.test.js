import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { anchorKey, captureAnchors, loadAnchors, withValidity } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';

const roots = [];
async function project(files) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-anchors-'));
  roots.push(root);
  for (const rel of files) {
    await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await fs.writeFile(path.join(root, rel), 'v1\n');
  }
  return root;
}
const doc = (i, text) => ({ id: `record:mem_${String(i).padStart(12, '0')}`, type: 'derived_fact', text });

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('source anchors', () => {
  it('keeps every anchor when notes are captured at the same time', async () => {
    const files = Array.from({ length: 8 }, (_, i) => `src/f${i}.js`);
    const root = await project(files);
    await Promise.all(files.map((rel, i) => captureAnchors(root, [doc(i, `rule about ${rel}`)])));
    expect(Object.keys((await loadAnchors(root)).anchors)).toHaveLength(8);
  });

  it('trims a large store to the size limit instead of dropping it all', async () => {
    const dir = 'packages/application-services/src/features/notifications';
    const files = [0, 1, 2].map((i) => `${dir}/notification-dispatcher-${i}.service.ts`);
    const root = await project(files);
    const docs = Array.from({ length: 1900 }, (_, i) => doc(i, `note ${i} ${files.join(' ')}`));
    const stored = await captureAnchors(root, docs);
    const stat = await fs.stat(path.join(root, '.ukit/storage/memory/v2/anchors.json'));
    expect(stat.size).toBeLessThanOrEqual(1024 * 1024);
    expect(stored).toBeGreaterThan(1000);
    expect(Object.keys((await loadAnchors(root)).anchors)).toHaveLength(stored);
    await fs.writeFile(path.join(root, files[0]), 'changed content\n');
    const [last] = await withValidity(root, [docs.at(-1)]);
    expect(last.validity).toBe('changed');
  });

  it('keeps the new anchor in a full store whose entries are dated ahead', async () => {
    const root = await project(['src/f0.js']);
    const file = path.join(root, '.ukit/storage/memory/v2/anchors.json');
    await fs.mkdir(path.dirname(file), { recursive: true });
    const at = Date.now() + 1e9;
    const old = Array.from({ length: 2000 }, (_, i) => [`record:old${i}`, { at, commit: null, files: {} }]);
    await fs.writeFile(file, JSON.stringify({ version: 1, anchors: Object.fromEntries(old) }));
    expect(await captureAnchors(root, [doc(1, 'rule about src/f0.js')])).toBe(1);
    expect(Object.keys((await loadAnchors(root)).anchors)).toContain(anchorKey(doc(1)));
  });

  it('says the store was busy rather than that nothing was named', async () => {
    const root = await project(['src/f0.js']);
    const lock = path.join(root, '.ukit/storage/memory/v2/anchors.json.lock');
    await fs.mkdir(lock, { recursive: true });
    // Another live process holds it. A lock stamped with our own pid and no holder in this
    // process counts as abandoned and is taken over.
    await fs.writeFile(path.join(lock, 'owner'), JSON.stringify({ pid: process.ppid, token: 'other', ts: Date.now() }));
    expect(await captureAnchors(root, [doc(1, 'rule about src/f0.js')])).toBe(null);
  }, 20000);
});
