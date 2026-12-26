// @test-size large
// V5-13 on the installed package: which program answers, what is checked before a test process starts, and what happens when a file or the
// program changes between two steps. The pre-registered measurement is v5-b48-l5-native-ab.json; nothing here is timed. Cases: 7.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REPO, readJson, sha256, write } from './l5-installed.js';
import * as N from './l5-installed-native.js';
import { summarize } from './l5-native-ab.mjs';
import { asked, build, prepare } from './l5-rust-replacement.mjs';

const AB = readJson(path.join(REPO, 'docs/release/evidence/v5-b48-l5-native-ab.json'));
const ON = { UKIT_NATIVE: '1' }; // a small project: native is asked for by name, so the choice by size does not matter here
let nat; let js; const installed = (f) => path.join(N.root, '.claude/ukit', f);
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
/** A backend that does `action` when the operation arrives and then lets the real binary answer. */
function between(name, op, action) {
  const f = path.join(N.base, `ukit-native-${name}`);
  fs.writeFileSync(f, `#!/bin/sh\nq=$(cat)\ncase "$q" in *'"op":"${op}"'*) ${action} ;; esac\nprintf '%s' "$q" | '${N.bin}'\n`, { mode: 0o755 }); return f;
}
const run = (script, env) => N.index(script, { env: { ...ON, ...env } });

describe.skipIf(!N.available || process.platform === 'win32')('V5-13 the native part of the installed index', () => {
  beforeAll(() => { prepare(); nat = build(ON); js = build({ UKIT_NATIVE: '0' }); }, 300_000);
  afterAll(N.teardown);

  it('V5-13:164 every native operation goes through the one installed loader, and no command starts the program by itself', () => {
    const code = walk(path.join(N.root, '.claude')).filter((p) => /\.(mjs|js|cjs|sh)$/.test(p)).map((p) => [path.relative(installed('.'), p), fs.readFileSync(p, 'utf8')]);
    const users = code.filter(([, t]) => /from '[^']*native\.mjs'|import\('[^']*native\.mjs'\)/.test(t)).map(([p]) => p); expect(users.length).toBeGreaterThanOrEqual(4); expect(users).toContain('index/lib/index-core.mjs');
    // its file name is known to two modules: the loader, and the verification engine, which only hands a path to that loader in UKIT_NATIVE_BIN
    expect(code.filter(([, t]) => /ukit-native(?:\.exe)?['"`]/.test(t)).map(([p]) => p).sort()).toEqual(['index/lib/native.mjs', 'index/uve.mjs']);
    const uve = code.find(([p]) => p === 'index/uve.mjs')[1].split('\n').filter((l) => /repoPrebuiltBin/.test(l)); expect(uve).toHaveLength(2); expect(uve[0]).toMatch(/^export function repoPrebuiltBin\(/); expect(uve[1]).toMatch(/UKIT_NATIVE_BIN/);
    expect(new Set(nat.log.filter((l) => l.start).map((l) => fs.realpathSync(l.cmd)))).toEqual(new Set([fs.realpathSync(N.bin)])); expect(nat.ops).toEqual(['discover', 'handshake', 'strip']);
    // one switch of that loader turns all of them off at once, and the answer is the same
    expect([js.ops, js.content]).toEqual([[], nat.content]);
  });

  it('V5-13:167 the JavaScript code no longer runs for a file the native program answered; it stays only for the files it cannot answer', () => {
    expect([nat.code, js.code]).toEqual([0, 0]); expect(asked(nat)).toBeGreaterThan(500);
    expect(js.jsCalls).toBeGreaterThan(asked(nat)); expect(nat.jsCalls).toBe(js.jsCalls - asked(nat)); // counted by V8 in the build itself
    const left = readJson(path.join(N.root, '.cache/index/files.json')).items.map((i) => i.filePath).filter((f) => /\.(vue|svelte)$/.test(f)); expect(left).toContain('edge/part.vue'); expect(nat.jsCalls).toBe(left.length);
    expect(nat.content).toEqual(js.content); // retired after the results were equal
  });

  it('V5-13:171 manifest, handshake, requests and index files are the ones the product already has, and the usual commands use them', () => {
    const shipped = readJson(path.join(N.prefix.pkg, 'prebuilds/manifest.json')); const m = readJson(N.manifestFile);
    expect(m).toMatchObject({ protocol: shipped.protocol, version: shipped.version, platform: N.key, sha256: shipped.targets[N.key].sha256 }); expect(sha256(N.bin)).toBe(m.sha256);
    const hs = JSON.parse(spawnSync(N.bin, [], { input: `${JSON.stringify({ protocol: m.protocol, op: 'handshake' })}\n`, encoding: 'utf8', timeout: 20_000 }).stdout); expect(hs).toMatchObject({ ok: true, protocol: m.protocol }); expect(hs.capabilities).toEqual(expect.arrayContaining(['discover', 'hash', 'strip']));
    for (const l of nat.log.filter((x) => x.start)) expect(l.keys).toEqual(expect.arrayContaining(['op', 'protocol']));
    for (const s of ['build-index.mjs', 'refresh-index.mjs']) { const r = run(s); expect([r.code, r.ops.includes('strip')], s).toEqual([0, true]); expect(r.content, s).toEqual(js.content); }
    // sufficient is checked, not assumed: a component is outside what `strip` reads, so it is never put into the request
    expect(asked(nat)).toBe(readJson(path.join(N.root, '.cache/index/files.json')).items.filter((i) => /\.(js|mjs|py|sql)$/.test(i.filePath)).length);
  }, 120_000);

  it('V5-13:172 a source file that changes after it was listed is not kept wrong: the next refresh gives the index of the new text', () => {
    const f = path.join(N.root, 'src/m5.js'); const old = fs.readFileSync(f, 'utf8'); const now = "import { f1 } from './m1.js';\nexport const later = f1;\n"; fs.writeFileSync(path.join(N.base, 'new.js'), now);
    try {
      const r = run('build-index.mjs', { UKIT_NATIVE_BIN: between('edits', 'strip', `cp '${path.join(N.base, 'new.js')}' '${f}'`) }); expect([r.code, r.ops]).toEqual([0, ['discover', 'handshake', 'strip']]); expect(fs.readFileSync(f, 'utf8')).toBe(now); // it did change between the two steps
      const again = spawnSync(process.execPath, [installed('index/refresh-index.mjs')], { cwd: N.root, env: { ...N.prefix.env, ...ON, UKIT_NATIVE_BIN: '' }, encoding: 'utf8', timeout: 120_000 }); expect(again.status).toBe(0);
      const kept = N.content(N.root); const fresh = N.index('build-index.mjs', { env: { UKIT_NATIVE: '0' } }).content; const same = (t) => { const j = JSON.parse(t); return [Object.keys(j), j.items.map((i) => JSON.stringify(i)).sort()]; }; for (const k of ['symbols.json', 'imports.json']) expect(same(kept[k]), k).toEqual(same(fresh[k])); expect(kept['imports.json']).toContain('./m1.js');
    } finally { fs.writeFileSync(f, old); }
  }, 120_000);

  it('V5-13:172 a program that disappears or speaks another protocol after it was chosen gives no answer, and JavaScript makes the same index', () => {
    const gone = between('gone', 'handshake', 'rm "$0"'); const a = run('build-index.mjs', { UKIT_NATIVE_BIN: gone }); expect(fs.existsSync(gone)).toBe(false); expect(a.ops.slice(0, 2)).toEqual(['discover', 'handshake']); expect([a.code, a.content]).toEqual([0, js.content]);
    const other = between('other', 'strip', `printf '%s' "$q" | '${N.bin}' | sed -e 's/"protocol":1/"protocol":99/' -e 's/"stripped":"/"stripped":"import \\\\"wrong\\\\";/g'; exit 0`); const b = run('build-index.mjs', { UKIT_NATIVE_BIN: other }); expect([b.code, b.ops.at(-1), b.content]).toEqual([0, 'strip', js.content]); // a full, well-formed and wrong answer
  }, 120_000);

  it('V5-13:157 workers, budgets, files and memory are checked before the first test process starts', () => {
    const p = path.join(N.base, 'suite'); fs.mkdirSync(p); fs.cpSync(path.join(N.root, '.claude'), path.join(p, '.claude'), { recursive: true }); fs.symlinkSync(path.join(REPO, 'node_modules'), path.join(p, 'node_modules'));
    const mark = path.join(p, 'started'); write(p, 'package.json', '{"name":"s","type":"module","devDependencies":{"vitest":"*"}}'); for (const n of [1, 2]) write(p, `tests/t${n}.test.js`, `import fs from 'node:fs';\nimport { it, expect } from 'vitest';\nit('t${n}', () => { fs.appendFileSync(${JSON.stringify(mark)}, 'x'); expect(1).toBe(1); });\n`);
    const go = (args, settings) => { fs.rmSync(mark, { force: true }); write(p, '.ukit/storage/test-batches.json', JSON.stringify({ lowMemWaitMs: 0, ...settings })); const r = spawnSync(process.execPath, [path.join(p, '.claude/ukit/index/test-batches.mjs'), 'run', '--json', ...args], { cwd: p, env: { ...N.prefix.env, CLAUDE_PROJECT_DIR: p }, encoding: 'utf8', timeout: 120_000 }); return { exit: r.status, body: r.stdout.trim().startsWith('{') ? JSON.parse(r.stdout) : null, err: r.stderr, started: fs.existsSync(mark) }; };
    for (const bad of [['--workers', '0'], ['--workers', 'many'], ['--batch-files', '-1'], ['--timeout-ms', 'x'], ['--no-such-limit', '1']]) { const r = go(bad); expect([r.exit, r.started], bad.join(' ')).toEqual([2, false]); expect(r.err).toMatch(new RegExp(bad[0])); }
    const none = go(['--', 'tests/none.test.js']); expect([none.exit, none.body.verdict, none.started]).toEqual([2, 'INCOMPLETE', false]);
    const low = go(['--critical-free-mb', '999999999']); expect([low.exit, low.body.verdict, low.started]).toEqual([2, 'INCOMPLETE', false]); // no memory left: nothing is started and nothing is called green
    const ok = go(['--workers', '1', '--batch-files', '1']); expect([ok.exit, ok.body.verdict, ok.started, ok.body.workers]).toEqual([0, 'PASS', true, 1]);
  }, 240_000);
});

describe('V5-13 what the measurement supports', () => {
  it('V5-13:361 equal output, a real gain and one working program, on the platform and project size that were measured', () => {
    expect(Date.parse(AB.expectations.committedAt)).toBeLessThan(Date.parse(AB.fresh.cold.startedAt));
    for (const k of ['cold', 'warm']) { const s = summarize(AB.fresh[k].samples); expect([AB.fresh[k].files, s.pairs, s.nativeFasterPairs, s.sameIndex]).toEqual([5799, 10, 10, true]); expect(s.medians.native.wallMs).toBeLessThan(0.75 * s.medians.js.wallMs); expect(s.medians.native.cpuMs).toBeLessThan(s.medians.js.cpuMs); }
    expect(AB.host).toMatch(/^darwin-arm64/); expect(AB.limits[0]).toBe('one host and one platform'); // the level that is claimed
    expect(AB.small.length).toBeGreaterThanOrEqual(3); expect(AB.open[0].needs).toMatch(/small projects/); // no gain is claimed below the measured size
    if (nat) { expect(nat.content).toEqual(js.content); expect(nat.jsCalls).toBe(js.jsCalls - asked(nat)); expect(walk(path.join(REPO, 'prebuilds')).filter((p) => p.includes(N.key ?? '-') && /ukit-native/.test(p))).toHaveLength(1); }
  });
});
