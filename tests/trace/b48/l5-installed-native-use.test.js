// @test-size large
// b48 lane 5: an installed index build really runs ukit-native: route, result, side effects and cost.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { project, readJson, sha256, write } from './l5-installed.js';
import { available, setup, teardown, base, prefix, root, hook, bin, reference, key, NAME, NATIVE, INDEX, bulky, source, content, index, setManifest, install } from './l5-installed-native.js';

describe.skipIf(!available)('b48 l5: installed native backend in use', () => {
  beforeAll(setup, 240_000);
  afterAll(teardown);

  it('V5-13:170 followed from the packed install to the owner of the operation: installed command, installed loader, installed binary', () => {
    const r = index('refresh-index.mjs');
    expect(r.code).toBe(0);
    expect(r.ops).toEqual(expect.arrayContaining(['discover', 'handshake', 'strip']));
    expect(new Set(r.log.filter((l) => l.start).map((l) => fs.realpathSync(l.cmd)))).toEqual(new Set([fs.realpathSync(bin)]));
    expect(sha256(bin)).toBe(sha256(path.join(prefix.pkg, 'prebuilds', key, NAME)));
    expect(r.log.filter((l) => 'end' in l).every((l) => l.ok === true && l.code === 0)).toBe(true);
    if (process.platform === 'win32') return;
    // the binary owns the file list, it is not just started: withhold one file from its answer and the built index lacks it
    const real = path.join(base, 'real-backend'); fs.copyFileSync(bin, real); fs.chmodSync(real, 0o755);
    try {
      const filter = write(base, 'filter.cjs', `const r = require('node:child_process').spawnSync(${JSON.stringify(real)}, process.argv.slice(2), { input: require('node:fs').readFileSync(0), maxBuffer: 1e9 });
process.stdout.write(JSON.stringify(JSON.parse(r.stdout), (k, v) => (k === 'files' && Array.isArray(v) ? v.filter((f) => f.path !== 'src/m7.js') : v)));\n`);
      fs.writeFileSync(bin, `#!/bin/sh\nexec '${process.execPath}' '${filter}' "$@"\n`);
      setManifest({ sha256: sha256(bin) });
      const less = index('build-index.mjs');
      expect(less.log.filter((l) => 'end' in l).every((l) => l.ok)).toBe(true);
      expect(reference.content['files.json']).toContain('src/m7.js');
      expect(less.content['files.json']).toContain('src/m8.js');
      expect(less.content['files.json']).not.toContain('src/m7.js');
    } finally { install(); }
    expect(sha256(bin)).toBe(sha256(real));
  }, 60_000);

  it('V5-16:331 the parity claim refers to native requests seen during the build, and a silent JS fallback would fail it', () => {
    const native = index('build-index.mjs');
    expect(native.ops).toEqual(['discover', 'handshake', 'strip']);
    expect(native.log.find((l) => l.start === 'strip').files).toBeGreaterThanOrEqual(60);
    expect(native.content).toEqual(reference.content);
    expect(Object.keys(JSON.parse(reference.content['symbols.json'])).length).toBeGreaterThan(0);
    expect(reference.ops).toEqual([]); // the JS side of the comparison really was JS
  });

  it('V5-13:213 trigger, input, return value and side effects of a native index operation', () => {
    const stamp = () => { const out = {}; const walk = (rel) => { for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) { const p = path.posix.join(rel, e.name); if (p === '.git' || p === '.cache/index') continue; if (e.isDirectory()) walk(p); else if (e.isFile()) out[p] = sha256(path.join(root, p)); } }; walk('.'); return out; };
    const before = stamp();
    const r = index('build-index.mjs'); // trigger: the cold build command
    expect(r.log.find((l) => l.start === 'strip').keys).toEqual(['files', 'maxBytes', 'op', 'protocol', 'root', 'threads']); // input
    expect(r.log.filter((l) => 'end' in l).map((l) => [l.end, l.code, l.ok])).toEqual([['discover', 0, true], ['handshake', 0, true], ['strip', 0, true]]); // return
    expect(stamp()).toEqual(before); // side effects: the index directory only
    expect(fs.readdirSync(path.join(root, '.cache/index'))).toEqual(expect.arrayContaining(INDEX));
  });

  it('V5-13:169 verified digests are handed over; a slot native cannot settle is left to the caller, which settles it the same way', async () => {
    const probe = `const n = await import(${JSON.stringify(pathToFileURL(path.join(root, '.claude/ukit/index/lib/native.mjs')).href)}); const m = await n.nativeHashFiles(${JSON.stringify(root)}, ['src/m1.js','src/big.txt','src/gone.js'], { maxBytes: 2 * 1024 * 1024 }); console.log(JSON.stringify([...m]))`;
    const got = new Map(JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', probe], { env: { ...prefix.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '' }, encoding: 'utf8' }).stdout));
    expect(got.get('src/m1.js')).toBe(sha256(path.join(root, 'src/m1.js')));
    expect(got.get('src/big.txt')).toBeNull(); // too large: an answer
    expect(got.has('src/gone.js')).toBe(false); // missing: an open slot, not a null answer
    // the real caller: a warm refresh hashes what changed, natively and in JS, to the same records
    const warm = (env) => {
      index('build-index.mjs', { env });
      fs.appendFileSync(path.join(root, 'src/m1.js'), '// touched\n');
      const obs = path.join(base, 'warm.jsonl'); fs.rmSync(obs, { force: true });
      const r = spawnSync(process.execPath, ['--import', pathToFileURL(hook).href, path.join(root, '.claude/ukit/index/refresh-index.mjs')], { cwd: root, env: { ...prefix.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '', ...env, L5_OBS: obs }, encoding: 'utf8' });
      expect(r.status).toBe(0);
      const rec = content(root)['files.json'];
      fs.writeFileSync(path.join(root, 'src/m1.js'), bulky(1));
      return { rec, ops: fs.existsSync(obs) ? fs.readFileSync(obs, 'utf8') : '' };
    };
    const js = warm({ UKIT_NATIVE: '0' }); const nat = warm({});
    expect(js.ops).toBe('');
    expect(nat.ops).toContain('"start"');
    expect(nat.rec).toBe(js.rec);
  }, 60_000);

  it('V5-13:362 normal and edge inputs are timed on the installed consumer, each with equal output', () => {
    const edge = project(base, 'edge', { 'package.json': '{"name":"edge"}', 'src/empty.js': '', 'src/one.js': 'export const a = 1;', 'src/long.js': `export const s = '${'/*x*/'.repeat(60_000)}';\n`, 'src/ünï.js': '// é\nexport const u = 1;\n' }, prefix);
    const rows = {};
    for (const [name, dir] of [['normal', root], ['edge', edge]]) {
      const js = []; const nat = [];
      for (let i = 0; i < 3; i += 1) {
        const a = index('build-index.mjs', { dir, env: { UKIT_NATIVE: '0' } }); const b = index('build-index.mjs', { dir, env: name === 'edge' ? { UKIT_NATIVE: '1' } : {} }); // four files are below the native size
        expect(b.ops, name).toContain('strip'); expect(a.ops, name).toEqual([]);
        expect(b.content, name).toEqual(a.content);
        js.push(a.ms); nat.push(b.ms);
      }
      rows[name] = { js: Math.min(...js), native: Math.min(...nat) };
    }
    for (const r of Object.values(rows)) expect([r.js > 0, r.native > 0]).toEqual([true, true]);
    console.log(`[l5 bench] ${JSON.stringify(rows)}`);
  }, 120_000);

  it('V5-13:363 startup, copying, execution and end-to-end latency are measured separately', async () => {
    const { installNativePrebuild } = await import(pathToFileURL(path.join(prefix.pkg, 'src/native/prebuilds.js')).href);
    const target = path.join(base, 'copy'); fs.mkdirSync(target);
    let t = performance.now();
    expect((await installNativePrebuild({ packageRoot: prefix.pkg, projectRoot: target, env: {} })).status).toBe('installed');
    const copyMs = performance.now() - t;
    expect(sha256(path.join(target, NATIVE, NAME))).toBe(sha256(bin)); // the timed step really copied the binary
    const r = index('build-index.mjs');
    const ms = Object.fromEntries(r.log.filter((l) => 'end' in l).map((l) => [l.end, l.ms]));
    t = { copyMs: Math.round(copyMs), startupMs: ms.handshake, executionMs: ms.discover + ms.strip, endToEndMs: Math.round(r.ms) };
    for (const [k, v] of Object.entries(t)) expect(Number.isFinite(v) && v >= 0, k).toBe(true);
    expect(t.executionMs).toBeGreaterThan(0);
    expect(t.startupMs + t.executionMs).toBeLessThan(t.endToEndMs); // parts of one real build
    console.log(`[l5 latency] ${JSON.stringify(t)}`);
  }, 60_000);

  it('V5-16:313 the installed index build is profiled where the consumer runs it, and only that shows whether native took the comment-stripping cost', () => {
    // sampled every 100 us over ~4 MB of commented source, so the presence of the function does not hang on one lucky sample
    const dense = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`src/d${i}.js`, source(i).repeat(100)]));
    const root = project(base, 'dense', { 'package.json': '{"name":"dense","type":"module"}', ...dense }, prefix);
    const profile = (name, env) => {
      const dir = path.join(base, name);
      const r = index('build-index.mjs', { dir: root, env, node: ['--cpu-prof', '--cpu-prof-interval', '100', '--cpu-prof-dir', dir] });
      expect(r.code).toBe(0);
      expect(r.ops.includes('strip'), name).toBe(name === 'prof-native');
      const p = readJson(path.join(dir, fs.readdirSync(dir).find((f) => f.endsWith('.cpuprofile'))));
      return p.nodes.filter((n) => n.callFrame.url.includes('/.claude/ukit/index/')).map((n) => n.callFrame);
    };
    const js = profile('prof-js', { UKIT_NATIVE: '0' }); const nat = profile('prof-native', {});
    const installed = pathToFileURL(fs.realpathSync(path.join(root, '.claude/ukit/index'))).href;
    expect([...js, ...nat].every((f) => f.url.startsWith(installed))).toBe(true); // installed files, not this checkout
    const names = (frames) => new Set(frames.map((f) => f.functionName));
    expect(names(js)).toContain('stripCommentsStringAware'); // the hotspot of the JS build
    expect(names(nat)).toContain('runNativeOp');
    expect(names(nat)).not.toContain('stripCommentsStringAware'); // moved out of JS in the installed copy
  }, 60_000);
});
