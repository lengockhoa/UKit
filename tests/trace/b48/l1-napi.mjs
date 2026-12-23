// b48 lane 1: the same requests over the same files through each real boundary: JavaScript in process, the shipped prebuilt command, and a
// Node-API addon around the same ukit-core entry point (l1-napi-spike, never shipped). V5-16:322.
//   cargo build --release --manifest-path tests/trace/b48/l1-napi-spike/Cargo.toml   then copy the library to <addon.node>
//   node l1-napi.mjs run <addon.node> <empty dir> <rounds>     prints one JSON object with every raw sample
// One fresh node process per sample; it makes the request twice. `first` includes what the boundary has to load, `next` does not.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolveHostBinary } from '../../native/helpers/hostBinary.js';

export const MAX_BYTES = 2 * 1024 * 1024;
export const OPS = ['strip', 'hash'];
export const ARMS = ['js', 'cli', 'addon'];
const line = (i) => `/* block "q" ${i} */ export function f${i}(a) { return 'a//b' + a; } // tail\n`;
const fill = (text, bytes) => text.repeat(Math.ceil(bytes / Buffer.byteLength(text)));
/** class -> [file count, content of file i] */
export const CLASSES = {
  short: [20, (i) => line(i)],
  many: [1000, (i) => fill(line(i), 2_000)],
  large: [8, (i) => fill(line(i), 1_000_000)],
  unicode: [20, (i) => fill(`// lỗi ${i}\nconst a${i} = 'xin chào 😀'; /* İ */\n`, 50_000)],
  crlf: [20, (i) => fill(line(i).replace('\n', '\r\n'), 50_000)],
  binary: [20, (i) => Buffer.from(Array.from({ length: 50_000 }, (_, k) => (k * 7 + i) % 256))],
  oversize: [3, (i) => fill(line(i), MAX_BYTES + 1)],
};
export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export function make(dir) { for (const [name, [n, text]] of Object.entries(CLASSES)) { fs.mkdirSync(path.join(dir, name), { recursive: true }); for (let i = 0; i < n; i += 1) fs.writeFileSync(path.join(dir, name, `f${i}.js`), text(i)); } }

const HERE = fileURLToPath(import.meta.url); const LIB = path.resolve(HERE, '../../../../template_project/.claude/ukit/index/lib');
/** One arm, one operation, one class: two calls and a digest of what the caller got. */
export async function sample(arm, op, root, addonFile, tamper = (x) => x) {
  const { hashFileContent, stripCommentsStringAware } = await import(pathToFileURL(path.join(LIB, 'index-core.mjs')).href); const native = await import(pathToFileURL(path.join(LIB, 'native.mjs')).href);
  const files = fs.readdirSync(root).sort(); const key = op === 'strip' ? 'stripped' : 'sha256'; let addon;
  const call = async () => {
    if (arm === 'js') return new Map(await Promise.all(files.map(async (f) => { const p = path.join(root, f); if ((await fs.promises.stat(p)).size > MAX_BYTES) return [f, null]; return [f, op === 'hash' ? await hashFileContent(p) : stripCommentsStringAware(await fs.promises.readFile(p, 'utf8'))]; })));
    if (arm === 'cli') { const m = await (op === 'hash' ? native.nativeHashFiles : native.nativeStripFiles)(root, files, { maxBytes: MAX_BYTES, env: { ...process.env, UKIT_NATIVE: '1', UKIT_NATIVE_BIN: resolveHostBinary() } }); if (!m) throw new Error(`cli did not answer: ${JSON.stringify(native.getLastNativeStatus())}`); return m; }
    addon ??= createRequire(import.meta.url)(addonFile); const r = JSON.parse(addon(JSON.stringify({ op, protocol: 1, root, files, maxBytes: MAX_BYTES }))); if (!r.ok) throw new Error(JSON.stringify(r)); return new Map(r.files.map((x) => [x.path, x[key] ?? null]));
  };
  const timed = async () => { const t = performance.now(); const v = await call(); return [Number((performance.now() - t).toFixed(2)), v]; };
  const [first, out] = await timed(); const [next] = await timed(); const h = crypto.createHash('sha256');
  for (const f of files) h.update(`${f}\0${tamper(out.get(f) ?? null)}\0`);
  return { arm, op, first, next, digest: h.digest('hex').slice(0, 16) };
}
export function summarize(samples) {
  const rows = [];
  for (const cls of Object.keys(CLASSES)) for (const op of OPS) {
    const of = samples.filter((s) => s.cls === cls && s.op === op); if (!of.length) continue;
    rows.push({ cls, op, same: new Set(of.map((s) => s.digest)).size === 1, ...Object.fromEntries(ARMS.map((a) => [a, { n: of.filter((s) => s.arm === a).length, first: median(of.filter((s) => s.arm === a).map((s) => s.first)), next: median(of.filter((s) => s.arm === a).map((s) => s.next)) }])) });
  }
  return rows;
}
/** Rounds alternate the order of the arms; every sample is one process. */
export function run(addonFile, dir, rounds, classes = Object.keys(CLASSES)) {
  make(dir); const samples = [];
  for (const cls of classes) for (const op of OPS) for (let i = 0; i < rounds; i += 1) for (let k = 0; k < 3; k += 1) {
    const arm = ARMS[(i + k) % 3]; const r = spawnSync(process.execPath, [HERE, 'one', arm, op, path.join(dir, cls), addonFile], { encoding: 'utf8', maxBuffer: 1e8 });
    if (r.status !== 0) throw new Error(`${arm} ${op} ${cls}: ${r.stderr.slice(-500)}`); samples.push({ cls, load: Number(os.loadavg()[0].toFixed(1)), ...JSON.parse(r.stdout) });
  }
  return { rows: summarize(samples), samples };
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(HERE)) {
  const [mode, a, b, c, d] = process.argv.slice(2);
  if (mode === 'one') console.log(JSON.stringify(await sample(a, b, c, d)));
  else { const at = new Date().toISOString(); console.log(JSON.stringify({ kind: 'live', at, node: process.version, host: `${process.platform}-${process.arch}`, addonBytes: fs.statSync(a).size, maxBytes: MAX_BYTES, ...run(a, b, Number(c)) })); }
}
