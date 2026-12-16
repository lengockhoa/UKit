// @test-size medium
// b27 lane C: partial-edit scope, recovery and preservation through the real safe-patch CLI on temp projects: unrelated edits
// survive, the receipt digests match the bytes, refusals leave the file byte-identical, and the anchor window bounds the change. Cases: 8
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cli, makeTmp, sha256 } from './_patch-helpers.js';

const dirs = [];
const project = (files) => {
  const root = makeTmp('ukit-b27-partial-');
  dirs.push(root);
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(root, name), content);
  return root;
};
afterAll(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
const bytes = (root, f = 'f.js') => fs.readFileSync(path.join(root, f));
const patch = (root, a, extra = []) => cli(root, ['--file', 'f.js', '--anchor', a.anchor, '--old', a.old, '--new', a.new, '--json', ...extra]);
const filler = (n, tag) => Array.from({ length: n }, (_, i) => `// ${tag}-${i}\n`).join('');

describe('b27 lane C: safe-patch partial edits', () => {
  it('[V5-18:381] patching region A keeps an unrelated edit already made in region B, and the receipt digests reference the real before and after bytes [V5-18:400]', async () => {
    const original = `const a = 1;\n${filler(30, 'pad')}const b = 2;\n`;
    const root = project({ 'f.js': original });
    // region B receives an unrelated edit (made by another tool) after the caller read the file
    const withB = original.replace('const b = 2;', 'const b = 2; // user edit in region B');
    fs.writeFileSync(path.join(root, 'f.js'), withB);
    const r = await patch(root, { anchor: 'const a', old: 'a = 1', new: 'a = 100' }, ['--context-lines', '2']);
    expect(r.code).toBe(0);
    const receipt = JSON.parse(r.stdout);
    const after = bytes(root).toString('utf8');
    expect(after).toBe(withB.replace('a = 1', 'a = 100'));
    expect(after).toContain('const b = 2; // user edit in region B'); // B preserved
    expect(receipt.status).toBe('patched');
    expect(receipt.sha256.before).toBe(sha256(withB)); // before = the bytes including B's edit, not the stale original
    expect(receipt.sha256.after).toBe(sha256(bytes(root)));
  });

  it('[V5-18:399] requested anchor scope reconciles with the lines that actually changed: only the one line inside the anchor window differs', async () => {
    const lines = Array.from({ length: 40 }, (_, i) => `line-${i}`);
    lines[10] = 'anchor-here';
    lines[11] = 'target-old';
    const original = `${lines.join('\n')}\n`;
    const root = project({ 'f.js': original });
    const r = await patch(root, { anchor: 'anchor-here', old: 'target-old', new: 'target-new' }, ['--context-lines', '3']);
    expect(r.code).toBe(0);
    const receipt = JSON.parse(r.stdout);
    const afterLines = bytes(root).toString('utf8').split('\n');
    const changed = afterLines.map((l, i) => (l !== lines[i] && i < lines.length ? i : -1)).filter((i) => i >= 0);
    expect(changed).toEqual([11]); // exactly the requested line, which lies within anchor line (10) +/- 3
    expect(afterLines[11]).toBe('target-new');
    expect(afterLines).toHaveLength(lines.length + 1); // trailing newline only: no line added or removed
    expect(receipt.file).toBe('f.js');
    expect(receipt.anchor).toBe('anchor-here');
    expect(receipt.sha256.after).toBe(sha256(bytes(root)));
  });

  it('[V5-18:396] old text inside the anchor window is patched while the same old text outside the window is refused as outside the bounded anchor window', async () => {
    const original = `anchor-x\nneedle-near\n${filler(30, 'pad')}tail\n`;
    const far = `anchor-x\n${filler(30, 'pad')}needle-far\ntail\n`;
    const rootNear = project({ 'f.js': original });
    const rootFar = project({ 'f.js': far });
    const near = await patch(rootNear, { anchor: 'anchor-x', old: 'needle-near', new: 'needle-NEW' }, ['--context-lines', '4']);
    const farRes = await patch(rootFar, { anchor: 'anchor-x', old: 'needle-far', new: 'needle-NEW' }, ['--context-lines', '4']);
    expect(near.code).toBe(0);
    expect(JSON.parse(near.stdout).status).toBe('patched');
    expect(bytes(rootNear).toString('utf8')).toContain('needle-NEW');
    expect(farRes.code).toBe(1);
    expect(farRes.stderr).toBe('[ukit:safe-patch] ERROR: Patch old text is outside the bounded anchor window.\n');
    expect(bytes(rootFar).toString('utf8')).toBe(far);
  });

  it('[V5-18:387] every refusal leaves the pre-edit bytes (same digest); the permitted recovery (re-read, retry with the fresh digest) then lands and its receipt matches the real post-edit state', async () => {
    const original = 'one = 1;\ntwo = 2;\ntwo = 2;\n';
    const root = project({ 'f.js': original });
    const before = sha256(original);
    const refusals = [
      [{ anchor: 'zzz', old: 'one = 1', new: 'one = 9' }, [], 'Anchor is not-found; expected unique anchor before patching.'],
      [{ anchor: 'two', old: 'two = 2', new: 'two = 9' }, [], 'Anchor is ambiguous; expected unique anchor before patching.'],
      [{ anchor: 'one', old: 'one = 7', new: 'one = 9' }, [], 'Patch old text occurrence is 0; expected exactly 1.'],
      [{ anchor: 'one', old: 'one = 1', new: 'one = 9' }, ['--expect-sha', sha256('stale')], 'Stale snapshot: file changed since expectSha was taken; re-read before patching.'],
    ];
    for (const [a, extra, message] of refusals) {
      const r = await patch(root, a, extra);
      expect(r.code).toBe(1);
      expect(r.stderr).toBe(`[ukit:safe-patch] ERROR: ${message}\n`);
      expect(sha256(bytes(root))).toBe(before);
    }
    const retry = await patch(root, { anchor: 'one', old: 'one = 1', new: 'one = 9' }, ['--expect-sha', sha256(bytes(root))]);
    expect(retry.code).toBe(0);
    const receipt = JSON.parse(retry.stdout);
    expect(receipt.sha256).toEqual({ before, after: sha256(bytes(root)) });
    expect(bytes(root).toString('utf8')).toBe('one = 9;\ntwo = 2;\ntwo = 2;\n');
  });

  it('[V5-18:392] preserved behaviour: replacement patterns in the new text ($&, $1, template placeholders) are written literally', async () => {
    const root = project({ 'f.js': 'const label = OLD;\n' });
    const r = await patch(root, { anchor: 'label', old: 'OLD', new: "`$&-$1-$'-${name}`" });
    expect(r.code).toBe(0);
    expect(bytes(root).toString('utf8')).toBe("const label = `$&-$1-$'-${name}`;\n");
  });

  it('[V5-18:391] the digest expected before the patch (computed from the requested replacement) equals the receipt after digest and the file digest', async () => {
    const original = 'alpha\nbeta = 1\ngamma\n';
    const root = project({ 'f.js': original });
    const expectedAfter = sha256(original.replace('beta = 1', 'beta = 2')); // written down before the command runs
    const r = await patch(root, { anchor: 'beta', old: 'beta = 1', new: 'beta = 2' });
    const receipt = JSON.parse(r.stdout);
    expect(receipt.sha256.after).toBe(expectedAfter);
    expect(sha256(bytes(root))).toBe(expectedAfter);
    expect(receipt.sha256.before).toBe(sha256(original));
  });

  it('[V5-18:397] an inapplicable target (binary / non-UTF-8 bytes) is refused with its actual condition named and the bytes are untouched', async () => {
    const binary = Buffer.concat([Buffer.from('anchor old\n'), Buffer.from([0x00, 0xff, 0xfe, 0x00]), Buffer.from('\n')]);
    const root = project({});
    fs.writeFileSync(path.join(root, 'f.js'), binary);
    const r = await patch(root, { anchor: 'anchor', old: 'old', new: 'new' });
    expect(r.code).toBe(1);
    expect(r.stderr).toBe('[ukit:safe-patch] ERROR: Target is not strict UTF-8 text; refusing safe patch.\n');
    expect(bytes(root).equals(binary)).toBe(true);
  });

  it('[V5-18:089] a rename-style patch leaves a user custom file, custom project settings and the same name used outside the window untouched', async () => {
    const source = `function oldName() {}\n${filler(30, 'pad')}oldName(); // call site far from the anchor\n`;
    const config = '{\n  "custom": { "keep": true }\n}\n';
    const notes = 'my custom notes mention oldName\n';
    const root = project({ 'f.js': source, 'custom.md': notes });
    fs.mkdirSync(path.join(root, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit', 'storage', 'config.json'), config);
    const stat = fs.statSync(path.join(root, 'custom.md'));
    const r = await patch(root, { anchor: 'function', old: 'function oldName', new: 'function newName' }, ['--context-lines', '2']);
    expect(r.code).toBe(0);
    expect(bytes(root).toString('utf8')).toBe(source.replace('function oldName', 'function newName')); // call site outside the window untouched
    expect(fs.readFileSync(path.join(root, 'custom.md'), 'utf8')).toBe(notes);
    expect(fs.statSync(path.join(root, 'custom.md')).mtimeMs).toBe(stat.mtimeMs);
    expect(fs.readFileSync(path.join(root, '.ukit', 'storage', 'config.json'), 'utf8')).toBe(config);
    // a rename whose old text also occurs elsewhere is refused instead of silently renaming one of the sites
    const root2 = project({ 'f.js': source });
    const both = await patch(root2, { anchor: 'function', old: 'oldName', new: 'newName' }, ['--context-lines', '2']);
    expect(both.code).toBe(1);
    expect(both.stderr).toBe('[ukit:safe-patch] ERROR: Patch old text occurrence is 2; expected exactly 1.\n');
    expect(bytes(root2).toString('utf8')).toBe(source);
  });
});
