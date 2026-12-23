// @test-size medium
// b48 lane 4: counting the names of sources in the test files as one native batch (V5-13:174). The JavaScript count (tokenCounts) is the reference
// and the answer for every file native leaves out. The cases that need the operation run on a program that has it; that the shipped
// program has it is held by tests/native/w101ProtocolParity.test.js. Cases: 7.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildCodeIndex } from '../../../src/index/buildIndex.js';
import { buildEditGraph, isTestSource, tokenCounts } from '../../../template_project/.claude/ukit/index/edit-graph.mjs';
import { getNativeChoices, nativeMentionCounts, resetNativeBackendCache, runNativeOpSync } from '../../../template_project/.claude/ukit/index/lib/native.mjs';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

const bin = resolveHostBinary(); const caps = bin ? JSON.parse(spawnSync(bin, [], { input: '{"op":"handshake"}\n', encoding: 'utf8' }).stdout).capabilities : [];
const posix = process.platform !== 'win32'; const has = posix && caps.includes('mentions');
const saved = [process.env.UKIT_NATIVE, process.env.UKIT_NATIVE_BIN]; let base; let dir;
const env = (n, b) => { [['UKIT_NATIVE', n], ['UKIT_NATIVE_BIN', b]].forEach(([k, v]) => { if (v === undefined) delete process.env[k]; else process.env[k] = v; }); resetNativeBackendCache(); };
beforeEach(() => { base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-mentions-'))); dir = path.join(base, 'p'); });
afterEach(() => { env(...saved); fs.rmSync(base, { recursive: true, force: true }); });
const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
/** A program made of shell: `mentions` runs for that request, everything else goes to `rest`. Requests are logged. */
const program = (mentions, rest, name = 'prog') => { const f = path.join(base, name); fs.writeFileSync(f, `#!/bin/sh\nt=$(mktemp "${base}/req.XXXXXX")\ncat > "$t"\nsed -n 's/.*"op":"\\([a-z]*\\)".*/\\1/p' "$t" >> "${base}/log"\necho >> "${base}/log"\nif grep -q '"op":"mentions"' "$t"; then ${mentions}; else ${rest}; fi\n`, { mode: 0o755 }); return f; };
const hello = (ops) => `echo '${JSON.stringify({ ok: true, protocol: 1, protocols: [1], version: '0', capabilities: ops })}'`;
const log = () => { try { return fs.readFileSync(path.join(base, 'log'), 'utf8').split('\n').filter(Boolean); } catch { return []; } };
const count = (rel, words) => { const all = tokenCounts(fs.readFileSync(path.join(dir, rel))); return words.filter((w) => all.has(w)).map((w) => [w, all.get(w)]); };
const SOURCES = ['payment', 'pay-flow', 'invoice_line', 'token', 'widget.panel', 'index', 'ab'];
function sample() {
  for (const s of SOURCES) put(`src/${s}.js`, `export const x = '${s}';\n`);
  put('tests/a.test.js', "import '../src/payment.js';\nPAYMENT payment payment-x Pay-Flow --pay-flow invoice_line$ invoice_line\n"); put('tests/b.test.js', 'payément étoken toKen toİen  token\r\ninvoice_line');
  put('tests/c.test.js', Buffer.concat([Buffer.from('token'), Buffer.from([0xff, 0xc3]), Buffer.from('payment \xf0token', 'latin1')])); put('tests/d.test.js', ''); put('tests/e.test.js', '﻿payment\0token pay-flow-- pay-flow');
}
const TESTS = ['a', 'b', 'c', 'd', 'e'].map((n) => `tests/${n}.test.js`); const WORDS = ['payment', 'pay-flow', 'invoice_line', 'token', 'widget.panel'];
const list = () => fs.readdirSync(dir, { recursive: true }).map((f) => f.split(path.sep).join('/')).filter((f) => fs.statSync(path.join(dir, f)).isFile() && !f.startsWith('.')).map((f) => ({ path: f, size: fs.statSync(path.join(dir, f)).size }));
const graph = async (countMentions) => (await buildEditGraph({ rootDir: dir, files: list(), countMentions })).files;

describe.skipIf(!has)('b48 l4: a program that has the operation', () => {
  it('V5-13:174 native counts equal the JavaScript counts: case, characters outside ASCII, broken UTF-8, empty files, and every test file next to this one', async () => {
    sample(); env('', bin); const native = await nativeMentionCounts(dir, TESTS, WORDS, { maxBytes: 1 << 19 }); expect([...native.keys()]).toEqual(TESTS);
    for (const t of TESTS) expect([...native.get(t)], t).toEqual(count(t, WORDS)); expect(native.get('tests/b.test.js').get('token')).toBe(3); expect(native.get('tests/a.test.js').get('payment')).toBe(3);
    dir = import.meta.dirname; const rels = fs.readdirSync(dir).filter((f) => isTestSource(`tests/${f}`)); const words = ['native', 'index-core', 'edit-graph', 'mentions', 'protocol', 'payment']; const all = await nativeMentionCounts(dir, rels, words, { maxBytes: 1 << 19 });
    expect(rels.length).toBeGreaterThan(20); for (const t of rels) expect([...all.get(t)], t).toEqual(count(t, words));
  });

  it('V5-13:174 a file time just before a full millisecond is the same number in the native and the JavaScript index', async (ctx) => {
    put('src/a.js', 'a\n'); const f = path.join(dir, 'src/a.js'); spawnSync('touch', ['-d', '2026-12-23T17:59:31.180999917', f]); const js = Math.floor(fs.statSync(f).mtimeMs);
    if (BigInt(js) === fs.statSync(f, { bigint: true }).mtimeNs / 1000000n) return ctx.skip('no such time on this file system'); env('', bin);
    expect(runNativeOpSync('discover', { root: dir, extensions: ['.js'], noGit: true }).value.files.map((x) => [x.path, x.mtimeMs])).toEqual([['src/a.js', js]]); expect(JSON.stringify(runNativeOpSync('hash', { root: dir, files: ['src/a.js'] }).value)).toContain(`"mtimeMs":${js},`);
  });

  it('V5-13:174 files native may not or cannot read are left to JavaScript: too large, missing, a directory, a link that leaves the project, a path outside it', async () => {
    sample(); put('tests/big.test.js', 'token '.repeat(400)); fs.mkdirSync(path.join(dir, 'tests/dir.test.js')); fs.writeFileSync(path.join(base, 'out.js'), 'token'); fs.symlinkSync(path.join(base, 'out.js'), path.join(dir, 'tests/link.test.js'));
    env('', bin); const got = await nativeMentionCounts(dir, ['tests/big.test.js', 'tests/none.test.js', 'tests/dir.test.js', 'tests/link.test.js', '../out.js', path.join(base, 'out.js'), 'tests/a.test.js'], WORDS, { maxBytes: 1024 }); expect([...got.keys()]).toEqual(['tests/a.test.js']);
  });

  it('V5-13:174 the index build asks for the operation once, and the index is the same as without a program', async () => {
    sample(); const f = program(`'${bin}' < "$t"`, `'${bin}' < "$t"`); const read = () => JSON.parse(fs.readFileSync(path.join(dir, '.cache/index/edit-graph.json'), 'utf8')).files;
    env('1', f); await buildCodeIndex({ rootDir: dir }); expect(log().filter((op) => op === 'mentions')).toHaveLength(1); const native = read(); const bytes = TESTS.reduce((n, t) => n + fs.statSync(path.join(dir, t)).size, 0); expect(getNativeChoices().mentions).toEqual({ native: true, reason: 'override', files: 5, bytes }); fs.rmSync(path.join(dir, '.cache'), { recursive: true });
    env('0'); await buildCodeIndex({ rootDir: dir }); expect(log().filter((op) => op === 'mentions')).toHaveLength(1); expect(read()).toEqual(native); fs.rmSync(path.join(dir, '.cache'), { recursive: true }); env(''); await buildCodeIndex({ rootDir: dir }); expect(getNativeChoices().mentions).toEqual({ native: false, reason: 'below-native-size', files: 5, bytes }); expect(read()).toEqual(native); expect(native['src/pay-flow.js'].t).toEqual(TESTS.filter((t) => 'ae'.includes(t[6])));
  });
});

describe.skipIf(!posix)('b48 l4: every other program', () => {
  it('V5-13:174 a program without the operation is not asked, one that fails is asked once, and both leave the same graph', async () => {
    sample(); const js = await graph(null); expect(js['src/payment.js'].t).toEqual(['tests/a.test.js', 'tests/c.test.js', 'tests/e.test.js']); expect(js['src/index.js']?.t ?? []).toEqual([]);
    env('', program('exit 1', hello(['discover', 'hash', 'grep', 'strip', 'impact']))); expect(await graph(nativeMentionCounts)).toEqual(js); expect(log()).toEqual(['handshake']);
    env('', program('exit 1', hello(['mentions']))); expect(await graph(nativeMentionCounts)).toEqual(js); expect(log()).toEqual(['handshake', 'handshake', 'mentions']);
    env('0'); expect(await graph(nativeMentionCounts)).toEqual(js); expect(log()).toHaveLength(3);
  });

  it('V5-13:174 only well-formed answers are used, file by file', async () => {
    sample(); const answer = [{ path: TESTS[0], counts: [[0, 3]] }, { path: TESTS[0], counts: [] }, { path: TESTS[2], reason: 'too-large', counts: [] }, { path: TESTS[3], counts: [[99, 1]] }, { path: TESTS[4], counts: [[0, -1]] }];
    env('', program(`echo '${JSON.stringify({ ok: true, protocol: 1, files: answer })}'`, hello(['mentions']))); const got = await nativeMentionCounts(dir, TESTS, WORDS, { maxBytes: 1024 }); expect([...got].map(([p, m]) => [p, [...m]])).toEqual([[TESTS[0], [['payment', 3]]]]);
    env('', program(`echo '${JSON.stringify({ ok: true, protocol: 1, files: answer.slice(1) })}'`, hello(['mentions']))); expect(await nativeMentionCounts(dir, TESTS, WORDS, { maxBytes: 1024 })).toBeNull();
    expect([await nativeMentionCounts(dir, [], WORDS), await nativeMentionCounts(dir, TESTS, [])]).toEqual([null, null]);
  });

  it('V5-13:174 the graph takes what the batch answered and counts the rest itself; an aborted build still ends as aborted', async () => {
    sample(); const js = await graph(null); const asked = []; const some = async (root, files, words) => { asked.push([root, files, words]); return new Map([[TESTS[0], tokenCounts(fs.readFileSync(path.join(dir, TESTS[0])))]]); };
    expect(await graph(some)).toEqual(js); expect(asked).toEqual([[dir, TESTS, ['invoice_line', 'pay-flow', 'payment', 'token', 'widget.panel']]]);
    expect((await graph(async () => new Map(TESTS.map((t) => [t, new Map([['token', 1]])]))))['src/token.js'].t).toEqual(TESTS); // a batch answer is taken as it is
    const stop = new AbortController(); await expect(buildEditGraph({ rootDir: dir, files: list(), signal: stop.signal, countMentions: async () => { stop.abort(); return null; } })).rejects.toThrow('aborted');
  });
});
