// b48 lane 4: how much of the native gain comes from which operation, and what is left to move.
//   node tests/trace/b48/l4-native-scope.mjs <rounds> <out.json>      (rules: docs/release/evidence/v5-b48-l4-native-scope-expected.json)
// Every sample is the whole installed command. All arms with a program go through the same small shell wrapper, so its cost is in both.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export const ARMS = { js: [], discover: ['discover'], strip: ['discover', 'strip'] };
/** The two decisions, from raw samples and the profile only. */
export function decide({ samples, profiles }) {
  const wall = Object.fromEntries(Object.keys(ARMS).map((a) => [a, median(samples.filter((s) => s.arm === a).map((s) => s.wallMs))])); const same = new Set(samples.map((s) => s.index)).size === 1;
  const ratio = { discover: Number((wall.discover / wall.js).toFixed(3)), strip: Number((wall.strip / wall.js).toFixed(3)) }; const meets = (a) => same && ratio[a] <= 0.75;
  const left = profiles.strip.functions.filter((f) => f.share >= 0.2);
  return { wall, ratio, same, smallest: meets('discover') ? 'discover' : meets('strip') ? 'strip' : 'broader', left: left.map((f) => f.name), next: left.filter((f) => f.selfContained).map((f) => f.name) };
}
/** Time per function of a V8 profile, with everything it calls, as a share of the sampled time. Recursion is counted once. */
export function profileShares(prof, own = () => true) {
  const nodes = new Map(prof.nodes.map((n) => [n.id, n])); const parent = new Map(); for (const n of prof.nodes) for (const c of n.children ?? []) parent.set(c, n.id); const total = prof.timeDeltas.reduce((a, b) => a + b, 0); const by = new Map(); const self = new Map();
  prof.samples.forEach((id, i) => { const dt = prof.timeDeltas[i]; const seen = new Set(); for (let at = id, first = true; at !== undefined; at = parent.get(at), first = false) { const f = nodes.get(at).callFrame; if (!f.functionName || !own(f)) continue; const k = `${f.functionName} ${path.basename(f.url)}`; if (first) self.set(k, (self.get(k) ?? 0) + dt); if (seen.has(k)) continue; seen.add(k); by.set(k, (by.get(k) ?? 0) + dt); } });
  return [...by].map(([name, t]) => ({ name, share: Number((t / total).toFixed(3)), self: Number(((self.get(name) ?? 0) / total).toFixed(3)) })).sort((a, b) => b.share - a.share);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { mkBase, packPrefix, repoCopy, REPO } = await import('./l5-installed.js'); const N = await import('./l5-installed-native.js'); const [rounds, out] = process.argv.slice(2); const base = mkBase('scope'); const prefix = packPrefix(base); const root = repoCopy(base, 'work', prefix);
  const real = path.join(root, N.NATIVE, N.NAME); const wrapper = (arm) => { const f = path.join(base, `ukit-native-${arm}`); const drop = ['discover', 'hash', 'grep', 'strip', 'impact'].filter((c) => !ARMS[arm].includes(c)).map((c) => `-e 's/"${c}"/"off"/'`).join(' '); fs.writeFileSync(f, `#!/bin/sh\nt=$(mktemp)\ncat > "$t"\nif grep -q '"op":"handshake"' "$t"; then '${real}' < "$t" | sed ${drop}; else '${real}' < "$t"; fi\nrm "$t"\n`, { mode: 0o755 }); return f; };
  const env = { js: { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '' }, discover: { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: wrapper('discover') }, strip: { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: wrapper('strip') } }; const load = () => Number(os.loadavg()[0].toFixed(1)); const { createHash } = await import('node:crypto');
  const go = (arm, node = []) => { fs.rmSync(path.join(root, '.cache/index'), { recursive: true, force: true }); const l = load(); const t = performance.now(); const r = spawnSync(process.execPath, [...node, path.join(root, '.claude/ukit/index/build-index.mjs')], { cwd: root, env: { ...prefix.env, CLAUDE_PROJECT_DIR: root, ...env[arm] }, encoding: 'utf8', timeout: 170_000, maxBuffer: 1e9 }); const wallMs = Math.round(performance.now() - t); if (r.status !== 0) throw new Error(`${arm}: ${r.stderr.slice(-400)}`); return { arm, wallMs, load: l, index: createHash('sha256').update(JSON.stringify(N.content(root))).digest('hex').slice(0, 16) }; };
  const rec = { kind: 'ukit-v5-b48-l4-native-scope', command: `node tests/trace/b48/l4-native-scope.mjs ${rounds} <out>`, commit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: REPO, encoding: 'utf8' }).stdout.trim(), host: { platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length }, startedAt: new Date().toISOString(), profiles: {}, samples: [] };
  for (const a of Object.keys(ARMS)) go(a); // file cache, not counted
  for (const a of ['js', 'strip']) { const dir = path.join(base, `prof-${a}`); const s = go(a, ['--cpu-prof', '--cpu-prof-dir', dir]); const p = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')); rec.profiles[a] = { takenAt: new Date().toISOString(), wallMs: s.wallMs, load: s.load, functions: profileShares(p, (f) => /\/\.claude\/ukit\//.test(f.url) || /^\((?!root)/.test(f.functionName)).slice(0, 25) }; }
  const order = Object.keys(ARMS); for (let i = 0; i < Number(rounds); i += 1) for (let k = 0; k < 3; k += 1) rec.samples.push({ round: i, ...go(order[(i + k) % 3]) });
  rec.files = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items.length; rec.finishedAt = new Date().toISOString(); fs.writeFileSync(out, `${JSON.stringify(rec, null, 1)}\n`); fs.rmSync(base, { recursive: true, force: true });
}
