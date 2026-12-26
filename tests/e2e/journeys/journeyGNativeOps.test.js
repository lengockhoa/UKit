// Journey G (native ops): every native op (discover/hash/grep/strip) runs through the INSTALLED runtime —
// the host binary copied to <project>/.claude/ukit/native/ resolved by the installed loader, not the repo build —
// and matches the JS reference. Skips with a reason when the host platform has no shipped prebuild.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { makeSandbox, cleanupAll, install, runNode, ROOT, TIMEOUT } from './_harness.js';
import { stripCommentsStringAware } from '../../../src/index/buildIndex.js';
import { prebuildKeyFor } from '../../../src/native/prebuilds.js';

afterEach(cleanupAll);

const FILES = {
  'package.json': '{"name":"native-app","version":"1.0.0"}',
  'src/a.js': "import x from './x.js'; // trailing\n/* block */ const s = '// kept';\nconst r = require('./z');\n",
  'src/b.js': 'export const Needle = 1;\nconst other = 2;\n// needle again\n',
  'src/c.md': '# doc\nnothing here\n',
};
const REL = ['src/a.js', 'src/b.js', 'src/c.md'];
const sha = (rel, root) => createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex');

const key = prebuildKeyFor();
const hasPrebuild = Boolean(key) && fs.existsSync(path.join(ROOT, 'prebuilds', key));

// Driven by the installed project's own copy of native.mjs; prints one JSON line.
function driveInstalled(s) {
  const loader = path.join(s.project, '.claude/ukit/index/lib/native.mjs');
  const r = runNode(s, ['--input-type=module', '-e', `
    const m = await import(${JSON.stringify(loader)});
    const root = ${JSON.stringify(s.project)};
    const rel = ${JSON.stringify(REL)};
    const backend = m.resolveNativeBackend();
    const caps = await m.getNativeCapabilities();
    const discover = await m.runNativeOp('discover', { root, extensions: ['.js', '.md', '.json'], excludedDirs: ['node_modules', '.git', '.cache'], deadlineMs: 20000, maxHashBytes: 1048576 }, { timeoutMs: 20000 });
    const hash = await m.nativeHashFiles(root, rel, { maxBytes: 1048576 });
    const grep = await m.nativeGrepFiles(root, rel, ['needle'], { maxBytes: 1048576, maxMatchesPerFile: 5 });
    const strip = await m.nativeStripFiles(root, rel, { maxBytes: 1048576 });
    console.log(JSON.stringify({ backend, caps, discover, hash: hash && [...hash], grep, strip: strip && [...strip] }));`]);
  expect(r.status, r.stderr).toBe(0);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

describe.skipIf(!hasPrebuild)('Journey G: all four native ops via the installed runtime', () => {
  it('resolves the installed host binary (not the repo build) and advertises every op', () => {
    const s = makeSandbox({ files: FILES });
    install(s);
    const out = driveInstalled(s);
    expect(out.backend.ok).toBe(true);
    expect(out.backend.source).toBe('installed');
    expect(fs.realpathSync(out.backend.bin)).toBe(fs.realpathSync(path.join(s.project, '.claude/ukit/native', path.basename(out.backend.bin))));
    expect(out.caps).toEqual(expect.arrayContaining(['discover', 'hash', 'grep', 'strip']));
  }, TIMEOUT * 2);

  it('discover and hash match the filesystem / sha256 reference', () => {
    const s = makeSandbox({ files: FILES });
    install(s);
    const out = driveInstalled(s);
    expect(out.discover.ok).toBe(true);
    const found = out.discover.value.files.filter((f) => f.path.startsWith('src/')).sort((a, b) => (a.path < b.path ? -1 : 1));
    expect(found.map((f) => f.path)).toEqual(REL);
    for (const f of found) {
      expect(f.size, f.path).toBe(fs.statSync(path.join(s.project, f.path)).size);
      expect(f.sha256, f.path).toBe(sha(f.path, s.project));
    }
    expect(Object.fromEntries(out.hash)).toEqual(Object.fromEntries(REL.map((r) => [r, sha(r, s.project)])));
  }, TIMEOUT * 2);

  it('grep and strip match the JS references byte for byte', () => {
    const s = makeSandbox({ files: FILES });
    install(s);
    const out = driveInstalled(s);
    const jsGrep = REL.map((rel) => {
      const text = fs.readFileSync(path.join(s.project, rel), 'utf8');
      const lines = [];
      text.toLowerCase().split('\n').forEach((l, i) => { if (l.includes('needle')) lines.push(i + 1); });
      return { size: Buffer.byteLength(text, 'utf8'), lines };
    });
    expect(out.grep).toEqual(jsGrep);
    expect(out.grep[1].lines).toEqual([1, 3]);
    expect(Object.fromEntries(out.strip)).toEqual(Object.fromEntries(REL.map((r) => [r, stripCommentsStringAware(fs.readFileSync(path.join(s.project, r), 'utf8'))])));
  }, TIMEOUT * 2);
});

if (!hasPrebuild) describe('Journey G: no prebuild for this host', () => {
  // 2026-12-06: a skip that is registered only on hosts with no shipped prebuild (reason in the title).
  it.skip(`no shipped prebuild for ${process.platform}-${process.arch}; native ops fall back to JS (UKIT_NATIVE=off journey covers it)`, () => {});
});
