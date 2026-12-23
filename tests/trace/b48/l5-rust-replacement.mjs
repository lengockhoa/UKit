// b48 lane 5, case A27: one native hot path (comment stripping for the import extractor) against the JavaScript it replaced, on the
// installed package. `node l5-rust-replacement.mjs --out <f.json>` records it; the test runs the same functions again. No speed verdict here:
// the measured effect is the pre-registered A/B in v5-b48-l5-native-ab.json, this file only adds what one crossing of the boundary costs.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import * as N from './l5-installed-native.js';
import { REPO, readJson, sha256, write } from './l5-installed.js';

/** Inputs on which a second implementation usually goes wrong. `null` marks what is not a readable file. */
export const EDGE = {
  'empty.js': '', 'blank.js': '\n\n', 'crlf.js': 'a // x\r\nb /* y\r\n z */ c\r\n', 'cr.js': 'a // x\rb\r', 'bom.js': '\uFEFF// head\nimport "./a.js";\n',
  'unicode.js': '/* İ lỗi 😀 */ const s = "xin chào // 😀"; // cuối\n', 'separators.js': 'a // x\u2028b /* y */ c\u2029\n', 'open-string.js': "const a = 'abc\n// after\nimport './b.js';\n",
  'open-comment.js': 'a /* never closed\nimport "./c.js";\n', 'template.js': 'const u = `a ${b /* c */} // keep ${`n /* m */`}`; // out\n', 'regex.js': 'const r = /\\/\\/[/*]x/g; const q = a / b / c; // out\nreturn /"/ // t\n',
  'escapes.js': "const e = 'it\\'s // in'; const f = \"\\\\\"; // out\n", 'nested.js': '/* a /* b */ c */ d //* e\n', 'nul.js': 'a\0b // c\0d\n', 'no-newline.js': 'x /* y */ // z',
  'latin1.js': Buffer.from([0x2f, 0x2f, 0x20, 0xe9, 0x0a, 0x61, 0xff, 0xfe, 0x20, 0x2f, 0x2a, 0xc3, 0x2a, 0x2f, 0x62]), 'half-surrogate.js': Buffer.from([0x61, 0xed, 0xa0, 0x80, 0x2f, 0x2f, 0x62, 0x0a, 0x63]),
};
const STRIP = `import crypto from 'node:crypto'; import fs from 'node:fs';
const lib = process.argv[1]; const n = await import(lib + 'native.mjs'); const { stripCommentsStringAware: js } = await import(lib + 'index-core.mjs'); const q = JSON.parse(fs.readFileSync(0, 'utf8')); const root = process.cwd();
const h = (t) => crypto.createHash('sha256').update(t).digest('hex').slice(0, 16); const text = (f) => fs.readFileSync(f, 'utf8'); const r = {};
if (q.compare) { const a = await n.nativeStripFiles(root, q.compare, { maxBytes: q.maxBytes ?? 8388608, ...(q.timeoutMs ? { timeoutMs: q.timeoutMs } : {}) }); r.status = n.getLastNativeStatus()?.reason ?? null; r.answered = a ? a.size : null; r.out = {}; r.differ = [];
  for (const f of q.compare) { let j = null; try { j = js(text(f)); } catch {} const x = a?.get(f); r.out[f] = [x === undefined ? null : h(x), j === null ? null : h(j)]; if (x !== undefined && x !== j) r.differ.push(f); } }
if (q.cost) { r.cost = []; await n.nativeStripFiles(root, q.cost[0], { maxBytes: 8388608 }); // the handshake is asked once per process
  for (let i = 0; i < q.rounds; i += 1) for (const [k, files] of q.cost.entries()) { const one = { files: files.length, bytes: files.reduce((s, f) => s + fs.statSync(f).size, 0) };
    const nat = async () => { const t = performance.now(); const a = await n.nativeStripFiles(root, files, { maxBytes: 8388608 }); one.nativeMs = +(performance.now() - t).toFixed(3); one.answered = a?.size ?? null; };
    const own = () => { const t = performance.now(); for (const f of files) js(text(f)); one.jsMs = +(performance.now() - t).toFixed(3); };
    if ((i + k) % 2) { own(); await nat(); } else { await nat(); own(); } r.cost.push(one); } }
console.log(JSON.stringify(r));`;
/** Ask the installed loader and the installed JavaScript the same question in one process. */
export function ask(q, { env = {}, dir = N.root } = {}) {
  const lib = pathToFileURL(path.join(dir, '.claude/ukit/index/lib/')).href;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', STRIP, lib], { cwd: dir, env: { ...N.prefix.env, UKIT_NATIVE: '', UKIT_NATIVE_BIN: '', ...env }, input: JSON.stringify(q), encoding: 'utf8', timeout: 120_000, maxBuffer: 1e9 });
  if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout);
}
ask.sha = (t) => createHash('sha256').update(t).digest('hex').slice(0, 16);
const jsFiles = (dir) => fs.readdirSync(path.join(N.root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? jsFiles(`${dir}/${e.name}`) : /\.(?:mjs|cjs|js|ts)$/.test(e.name) ? [`${dir}/${e.name}`] : [])).sort();
/** The installed project plus the package's own sources (realistic) and the edge files. */
export function prepare() {
  N.setup(); fs.cpSync(path.join(N.prefix.pkg, 'src'), path.join(N.root, 'real/src'), { recursive: true }); fs.cpSync(path.join(N.prefix.pkg, 'template_project/.claude'), path.join(N.root, 'real/claude'), { recursive: true });
  for (const [f, body] of Object.entries(EDGE)) { fs.mkdirSync(path.join(N.root, 'edge'), { recursive: true }); fs.writeFileSync(path.join(N.root, 'edge', f), body); }
  write(N.root, 'edge/part.vue', '<template><b>// no</b></template>\n<script>\n// c\nimport "./empty.js";\n</script>\n');
  return { real: jsFiles('real'), edge: Object.keys(EDGE).map((f) => `edge/${f}`) };
}
/** Files the native side must hand back to JavaScript instead of guessing. */
export function handedBack() {
  fs.mkdirSync(path.join(N.root, 'edge/folder.js'), { recursive: true }); fs.writeFileSync(path.join(N.base, 'outside.js'), 'x // y\n'); const link = path.join(N.root, 'edge/link.js'); if (!fs.existsSync(link)) fs.symlinkSync(path.join(N.base, 'outside.js'), link);
  try { return ask({ compare: ['edge/missing.js', 'edge/folder.js', 'edge/link.js', 'edge/unicode.js', '../outside.js', 'edge/crlf.js'], maxBytes: 40 }); } finally { fs.rmSync(path.join(N.root, 'edge/folder.js'), { recursive: true }); fs.rmSync(link); }
}
/** The installed index build with a count of how often the JavaScript stripper itself ran (V8 coverage). */
export function build(env = {}) {
  const cov = fs.mkdtempSync(path.join(N.base, 'cov-')); const tmp = fs.mkdtempSync(path.join(N.base, 'tmp-'));
  const r = N.index('build-index.mjs', { env: { ...env, NODE_V8_COVERAGE: cov, TMPDIR: tmp, TEMP: tmp, TMP: tmp } });
  const fn = fs.readdirSync(cov).flatMap((f) => readJson(path.join(cov, f)).result).filter((s) => s.url.endsWith('/lib/index-core.mjs')).flatMap((s) => s.functions).find((f) => f.functionName === 'stripCommentsStringAware');
  return { ...r, jsCalls: fn?.ranges[0].count ?? 0, left: fs.readdirSync(tmp) };
}
/** Stand-in backends: everything but `strip` is answered by the real binary; `strip` goes wrong in one way. */
export const FAULTS = { crash: 'kill -9 $$', garbage: "echo '{not json'", refused: `echo '{"protocol":1,"ok":false,"error":{"code":"internal","message":"x"}}'`, protocol: `echo '{"protocol":99,"ok":true,"files":[]}'`, short: `echo '{"protocol":1,"ok":true,"files":[]}'`, silent: 'exit 0', hang: 'echo $$ > "$0.pid"; exec sleep 90' };
export function fault(name) {
  const f = path.join(N.base, `ukit-native-${name}`); fs.writeFileSync(f, `#!/bin/sh\nq=$(cat)\ncase "$q" in *'"op":"strip"'*) ${FAULTS[name]} ;; *) printf '%s' "$q" | '${N.bin}' ;; esac\n`, { mode: 0o755 }); return f;
}
export const asked = (r) => r.log.find((l) => l.start === 'strip')?.files ?? 0;
export const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
export const costs = (samples) => [...new Set(samples.map((s) => s.files))].map((files) => { const s = samples.filter((x) => x.files === files); return { files, bytes: s[0].bytes, rounds: s.length, nativeMs: median(s.map((x) => x.nativeMs)), jsMs: median(s.map((x) => x.jsMs)) }; });

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(new URL(import.meta.url).pathname)) {
  const out = process.argv[process.argv.indexOf('--out') + 1]; const sets = prepare();
  try {
    const real = ask({ compare: sets.real }); const edge = ask({ compare: sets.edge }); const nat = build(); const js = build({ UKIT_NATIVE: '0' });
    const by = (n) => sets.real.slice(0, n); const samples = ask({ cost: [['edge/empty.js'], by(10), by(100), by(sets.real.length)], rounds: 15 }).cost;
    const faults = Object.fromEntries(Object.keys(FAULTS).filter((f) => f !== 'hang').map((f) => { const r = build({ UKIT_NATIVE_BIN: fault(f) }); return [f, { exit: r.code, jsCalls: r.jsCalls, sameIndex: JSON.stringify(r.content) === JSON.stringify(js.content) }]; }));
    const caller = (r) => ({ ops: r.ops, stripRequestFiles: asked(r), jsStripCalls: r.jsCalls, tempLeft: r.left });
    fs.writeFileSync(out, `${JSON.stringify({ kind: 'v5-b48-l5-rust-replacement', case: 'A27', origin: 'live', recordedAt: new Date().toISOString(), candidateCommit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim(), package: `@ngockhoale/ukit@${N.prefix.version}, npm pack, installed by npm into an isolated prefix`, host: `${process.platform}-${process.arch}, Node ${process.version}`, command: 'node tests/trace/b48/l5-rust-replacement.mjs --out <file>',
      replaced: { operation: 'comment stripping before import extraction', before: 'stripCommentsStringAware in .claude/ukit/index/lib/index-core.mjs', now: 'strip in ukit-native, asked by prepareNativeStrips of the same file', kept: 'the JavaScript function stays: it answers .vue/.svelte files, files native hands back, and hosts without a usable binary' }, binarySha256: sha256(N.bin),
      outputs: { real: { files: sets.real.length, answered: real.answered, differ: real.differ }, edge: { files: sets.edge.length, answered: edge.answered, differ: edge.differ, digests: Object.fromEntries(sets.edge.map((f) => [f, edge.out[f]])) } },
      caller: { script: 'build-index.mjs', native: caller(nat), javascript: caller(js), sameIndex: JSON.stringify(nat.content) === JSON.stringify(js.content) }, faults,
      boundary: { note: 'one request = one process start plus JSON both ways; interleaved with the JavaScript function on the same files, samples as measured', samples, medians: costs(samples) },
      effect: { record: 'docs/release/evidence/v5-b48-l5-native-ab-current.json', expectations: 'docs/release/evidence/v5-b48-l5-native-ab-expected.json' } }, null, 1)}\n`);
    console.log(JSON.stringify({ real: [sets.real.length, real.answered, real.differ], edge: [edge.answered, edge.differ], nat: caller(nat), js: caller(js), faults, cost: costs(samples) }, null, 1));
  } finally { N.teardown(); }
}
