// b48 lane 4: the cold index build with each native step, against JavaScript, after one more operation (`mentions`) was moved (V5-13:174).
//   node tests/trace/b48/l4-native-step.mjs <rounds> <out.json> <program>      (rules: docs/release/evidence/v5-b48-l4-native-scope-4-expected.json)
// Every sample is the whole installed command on a copy of this repository. All arms with a program go through the same small shell wrapper, which
// hides the operations an arm does not have; its cost is in the native arms only.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { median, profileShares } from './l4-native-scope.mjs';

/** From the smallest native step to the whole change: what the wrapper hides. `null` = no program at all. */
export const HIDDEN = { js: null, discover: ['strip', 'mentions'], strip: ['mentions'], mentions: [] };
const NATIVE_ARMS = ['discover', 'strip', 'mentions'];
/** The decision, from the raw samples and the committed rule only. */
export function decide({ samples, unquiet = null }, { contract, margin, rounds, sharedRounds }) {
  const of = (arm) => samples.filter((s) => s.arm === arm).sort((a, b) => a.round - b.round).map((s) => s.wallMs); const js = of('js'); const same = new Set(samples.map((s) => s.index)).size === 1;
  const wall = Object.fromEntries(Object.keys(HIDDEN).map((a) => [a, median(of(a))])); const ratio = Object.fromEntries(NATIVE_ARMS.map((a) => [a, Number((wall[a] / wall.js).toFixed(3))]));
  const within = Object.fromEntries(NATIVE_ARMS.map((a) => [a, of(a).filter((ms, i) => ms <= js[i] * contract).length])); const complete = !unquiet && Object.keys(HIDDEN).every((a) => of(a).length === rounds);
  const meets = (a) => complete && same && ratio[a] <= margin && within[a] >= sharedRounds;
  return { wall, ratio, within, same, complete, smallest: NATIVE_ARMS.find(meets) ?? null };
}
/** One hash over the Rust sources a program is built from, so a record names what it measured. */
export function nativeSourceHash(repo) {
  const files = spawnSync('git', ['ls-files', '-co', '--exclude-standard', 'native/Cargo.toml', 'native/Cargo.lock', 'native/crates'], { cwd: repo, encoding: 'utf8' }).stdout.trim().split('\n').sort(); const h = createHash('sha256'); for (const f of files) h.update(`${f}\0`).update(fs.readFileSync(path.join(repo, f))).update('\0'); return h.digest('hex');
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { mkBase, packPrefix, repoCopy, REPO, sha256 } = await import('./l5-installed.js'); const N = await import('./l5-installed-native.js'); const [rounds, out, given] = process.argv.slice(2); const rule = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l4-native-scope-4-expected.json'), 'utf8'));
  const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8' }).stdout.trim(); const base = mkBase('step'); const prefix = packPrefix(base); const root = repoCopy(base, 'work', prefix); const program = path.join(base, 'ukit-native'); fs.copyFileSync(path.resolve(given), program); fs.chmodSync(program, 0o755);
  const wrapper = (arm) => { const f = path.join(base, `ukit-native-${arm}`); const hide = HIDDEN[arm].map((c) => `-e 's/"${c}"/"off"/'`).join(' ') || '-e p -n'; fs.writeFileSync(f, `#!/bin/sh\nt=$(mktemp)\ncat > "$t"\nif grep -q '"op":"handshake"' "$t"; then '${program}' < "$t" | sed ${hide}; else '${program}' < "$t"; fi\nrm "$t"\n`, { mode: 0o755 }); return f; };
  const env = Object.fromEntries(Object.keys(HIDDEN).map((a) => [a, HIDDEN[a] ? { UKIT_NATIVE: '1', UKIT_NATIVE_BIN: wrapper(a) } : { UKIT_NATIVE: '0', UKIT_NATIVE_BIN: '' }])); const load = () => Number(os.loadavg()[0].toFixed(1));
  const go = (arm, node = []) => {
    fs.rmSync(path.join(root, '.cache/index'), { recursive: true, force: true }); const l = load(); const t = performance.now();
    const r = spawnSync(process.execPath, [...node, path.join(root, '.claude/ukit/index/build-index.mjs')], { cwd: root, env: { ...prefix.env, CLAUDE_PROJECT_DIR: root, ...env[arm] }, encoding: 'utf8', timeout: 170_000, maxBuffer: 1e9 }); const wallMs = Math.round(performance.now() - t); if (r.status !== 0) throw new Error(`${arm}: ${r.stderr.slice(-400)}`);
    const { generatedAt, ...graph } = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/edit-graph.json'), 'utf8')); return { arm, wallMs, load: l, index: createHash('sha256').update(JSON.stringify([N.content(root), graph])).digest('hex').slice(0, 16) };
  };
  const quiet = async () => { const until = Date.now() + rule.quiet.waitMinutes * 60_000; while (load() > rule.quiet.maxLoad) { if (Date.now() > until) return false; await new Promise((ok) => { setTimeout(ok, 5000); }); } return true; };
  const rec = { kind: 'ukit-v5-b48-l4-native-step', command: `node tests/trace/b48/l4-native-step.mjs ${rounds} <out> <program>`, commit: git('rev-parse', 'HEAD'), changed: git('status', '--porcelain', '--', 'template_project', 'src', 'native').split('\n').filter(Boolean), host: { platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length }, program: { build: 'cargo build --release --locked --offline', sha256: sha256(program), sourceHash: nativeSourceHash(REPO) }, startedAt: new Date().toISOString(), unquiet: null, profiles: {}, samples: [] };
  const arms = Object.keys(HIDDEN); for (const a of arms) go(a); // file cache, not counted
  for (let i = 0; i < Number(rounds); i += 1) { if (!(await quiet())) { rec.unquiet = `round ${i}: load ${load()} after ${rule.quiet.waitMinutes} minutes`; break; } for (let k = 0; k < arms.length; k += 1) rec.samples.push({ round: i, ...go(arms[(i + k) % arms.length]) }); }
  for (const a of ['js', 'mentions']) { const dir = path.join(base, `prof-${a}`); const s = go(a, ['--cpu-prof', '--cpu-prof-dir', dir]); const p = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')); rec.profiles[a] = { wallMs: s.wallMs, load: s.load, functions: profileShares(p, (f) => /\/\.claude\/ukit\//.test(f.url) || /^\((?!root)/.test(f.functionName)).slice(0, 15) }; }
  rec.files = JSON.parse(fs.readFileSync(path.join(root, '.cache/index/files.json'), 'utf8')).items.length; rec.decision = decide(rec, rule); rec.finishedAt = new Date().toISOString(); fs.writeFileSync(out, `${JSON.stringify(rec, null, 1)}\n`); console.log(JSON.stringify(rec.decision)); fs.rmSync(base, { recursive: true, force: true });
}
