// Native adoption gate: index artifacts built with native hashing forced on must be
// byte-identical (modulo timestamps/root) to the JS reference, for both builder twins,
// across full build, incremental (--changed) refresh and style-hash paths.
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resetNativeBackendCache } from '../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from './helpers/hostBinary.js';
import { STRIP_SAMPLES } from './helpers/stripSamples.js';

const repo = path.resolve(import.meta.dirname, '..', '..');
// The op-logging wrapper below is a /bin/sh script: only the two tests that use it skip on win32.
const realBin = resolveHostBinary();

const twins = {
  src: () => import('../../src/index/buildIndex.js'),
  runtime: () => import('../../template_project/.claude/ukit/index/lib/index-core.mjs'),
};

const tmps = [];
const mk = () => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-adopt-'))); tmps.push(d); return d; };
const saved = { n: process.env.UKIT_NATIVE, b: process.env.UKIT_NATIVE_BIN };
function setMode(mode, bin) {
  if (mode === 'js') { process.env.UKIT_NATIVE = '0'; delete process.env.UKIT_NATIVE_BIN; }
  else { process.env.UKIT_NATIVE = ''; process.env.UKIT_NATIVE_BIN = bin; }
  resetNativeBackendCache();
}
beforeEach(() => resetNativeBackendCache());
afterEach(() => {
  for (const [k, v] of [['UKIT_NATIVE', saved.n], ['UKIT_NATIVE_BIN', saved.b]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
  resetNativeBackendCache();
  while (tmps.length) fs.rmSync(tmps.pop(), { recursive: true, force: true });
});

// Wrapper that records each op sent to the real binary so tests prove native really ran.
function loggingBin(dir) {
  const log = path.join(dir, 'ops.log');
  const p = path.join(dir, 'logging-native');
  fs.writeFileSync(p, `#!/bin/sh\ncat > "${dir}/in.tmp"\ngrep -o '"op":"[a-z]*"' "${dir}/in.tmp" >> "${log}"\nexec "${realBin}" "$@" < "${dir}/in.tmp"\n`, { mode: 0o755 });
  return { bin: p, ops: () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '') };
}

const FILES = {
  'src/a.js': 'export const a = 1;\n',
  'src/b.js': "import { a } from './a.js';\nexport const b = a + 1;\n",
  'src/ünï.ts': 'export function f(): number { return 1; }\n',
  'src/styles/main.css': '.a { color: red; }\n',
  'src/styles/theme.scss': '$c: red;\n.b { color: $c; }\n',
  'README.md': '# fixture\n',
  // the imports found in these depend on the comments that were stripped; a component is stripped by JS in both modes
  ...Object.fromEntries(Object.entries(STRIP_SAMPLES).map(([name, text]) => [`src/strip/${name}`, text])),
  'src/strip/cmp.vue': '<script>\nimport a from "./a.js" // c\n</script>\n',
};
function write(root, rel, content) {
  const abs = path.join(root, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  fs.utimesSync(abs, 1_700_000_000, 1_700_000_000); // deterministic mtimes across runs
}
function seed(root, files = FILES) { for (const [r, c] of Object.entries(files)) write(root, r, c); }

function snapshot(root) {
  const dir = path.join(root, '.cache', 'index');
  const out = {};
  for (const name of fs.readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) {
    const text = fs.readFileSync(path.join(dir, name), 'utf8').split(JSON.stringify(root).slice(1, -1)).join('<ROOT>'); // as JSON writes it: Windows paths are escaped
    const json = JSON.parse(text);
    delete json.generatedAt;
    // The digests cover generatedAt, so they differ per build: compare which files they cover and that each one is right.
    if (json.artifactDigests) json.artifactDigests = Object.fromEntries(Object.entries(json.artifactDigests).map(([n, d]) => [n, d === crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, n))).digest('hex')]));
    out[name] = json;
  }
  return out;
}
const allHashes = (snap) => (snap['files.json']?.items ?? []).map((i) => [i.filePath, i.sha256]);

describe.skipIf(!realBin)('native adoption parity (JS reference vs forced-native)', () => {
  for (const [twin, load] of Object.entries(twins)) {
    describe(`twin: ${twin}`, () => {
      it.skipIf(process.platform === 'win32')('full build: artifacts identical and native op was used', async () => {
        const { buildCodeIndex } = await load();
        const jsRoot = mk(); const natRoot = mk(); const spy = loggingBin(mk());
        seed(jsRoot); seed(natRoot);
        setMode('js'); await buildCodeIndex({ rootDir: jsRoot });
        setMode('native', spy.bin); await buildCodeIndex({ rootDir: natRoot });
        expect(spy.ops()).toMatch(/"op":"(discover|hash)"/);
        expect(spy.ops()).toContain('"op":"strip"');
        const js = snapshot(jsRoot); const nat = snapshot(natRoot);
        expect(allHashes(js).length).toBeGreaterThanOrEqual(4);
        expect(allHashes(nat)).toEqual(allHashes(js));
        expect(JSON.stringify(js['imports.json'])).toContain('./y.js');
        expect(nat).toEqual(js);
      });

      it.skipIf(process.platform === 'win32')('incremental refresh (modify + add + delete + style change) is identical', async () => {
        const { buildCodeIndex } = await load();
        const roots = { js: mk(), native: mk() };
        const spy = loggingBin(mk());
        const snaps = {};
        for (const mode of ['js', 'native']) {
          const root = roots[mode];
          seed(root);
          setMode(mode, spy.bin);
          await buildCodeIndex({ rootDir: root });
          write(root, 'src/a.js', 'export const a = 42; // changed\n');
          write(root, 'src/c.js', "export const c = 'new';\n");
          fs.rmSync(path.join(root, 'src/b.js'));
          write(root, 'src/styles/main.css', '.a { color: blue; }\n');
          write(root, 'src/styles/extra.css', '.x { margin: 0; }\n');
          fs.rmSync(path.join(root, 'src/styles/theme.scss'));
          const summary = await buildCodeIndex({
            rootDir: root,
            changedFiles: ['src/a.js', 'src/c.js', 'src/b.js', 'src/styles/main.css', 'src/styles/extra.css', 'src/styles/theme.scss'],
          });
          expect(summary.mode).toMatch(/incremental/);
          snaps[mode] = snapshot(root);
        }
        expect(spy.ops()).toContain('"op":"hash"');
        const hashes = allHashes(snaps.native).map(([p]) => p);
        expect(hashes).toContain('src/c.js');
        expect(hashes).not.toContain('src/b.js');
        expect(snaps.native).toEqual(snaps.js);
      });

      it('incremental refresh with only a style file changed hashes styles identically', async () => {
        const { buildCodeIndex } = await load();
        const roots = { js: mk(), native: mk() };
        const snaps = {};
        for (const mode of ['js', 'native']) {
          seed(roots[mode]);
          setMode(mode, realBin);
          await buildCodeIndex({ rootDir: roots[mode] });
          write(roots[mode], 'src/styles/theme.scss', '$c: green;\n');
          await buildCodeIndex({ rootDir: roots[mode], changedFiles: ['src/styles/theme.scss'] });
          snaps[mode] = snapshot(roots[mode]);
        }
        expect(snaps.native['meta.json'].sourceFingerprint).toEqual(snaps.js['meta.json'].sourceFingerprint);
        expect(snaps.native).toEqual(snaps.js);
      });

      it('style-bearing project: fingerprint digest tracks style content under both backends', async () => {
        const { buildCodeIndex } = await load();
        const digests = {};
        for (const mode of ['js', 'native']) {
          const root = mk();
          seed(root);
          setMode(mode, realBin);
          await buildCodeIndex({ rootDir: root });
          const before = snapshot(root);
          write(root, 'src/styles/main.css', '.a { color: green; }\n');
          await buildCodeIndex({ rootDir: root });
          const after = snapshot(root);
          expect(after['relations.json'].sourceSnapshot.styleFiles).toEqual(['src/styles/main.css', 'src/styles/theme.scss']);
          digests[mode] = [before['meta.json'].sourceFingerprint.digest, after['meta.json'].sourceFingerprint.digest];
        }
        expect(digests.native).toEqual(digests.js);
        expect(digests.js[0]).not.toBe(digests.js[1]);
      });
    });
  }
});
