// b48 lane 1: what naming a missing native target costs, against installing a target that is there, and whether remembering the answer would
// pay (V5-16:193, V5-16:389). Same package, same project, the shipped installNativePrebuild and the shipped `ukit install`.
//   node l1-missing-target.mjs run <empty dir> <step rounds> <command rounds>     prints one JSON object
// The package is this checkout packed by npm. In `missing` only this host's target is taken out of it (folder and manifest entry).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { packPrefix, project, readJson, ukit } from './l5-installed.js';

export const ADOPT = 0.05; // fixed before the runs: a cache is added only when it saves a twentieth of the command the user runs
export const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const RESULT = '.claude/ukit/native';

/** The candidate: remembers "this package has no such target" next to the project, valid while the package manifest is the same file. */
export function remembering(install, file) {
  return async (o) => {
    const m = path.join(o.packageRoot, 'prebuilds/manifest.json'); const s = fs.statSync(m); const id = `${m}:${s.size}:${s.mtimeMs}`;
    try { const c = readJson(file); if (c.id === id) return c.result; } catch { /* first time */ }
    const result = await install(o); if (result.status === 'skipped') fs.writeFileSync(file, JSON.stringify({ id, result })); return result;
  };
}
/** The same package without this host's target. */
export function withoutTarget(prefix, dir, key) {
  fs.cpSync(prefix.pkg, dir, { recursive: true, verbatimSymlinks: true }); const file = path.join(dir, 'prebuilds/manifest.json'); const m = readJson(file); delete m.targets[key];
  fs.writeFileSync(file, JSON.stringify(m)); fs.rmSync(path.join(dir, 'prebuilds', key), { recursive: true }); return { ...prefix, pkg: dir };
}
export async function run(base, stepRounds, commandRounds) {
  const prefix = packPrefix(base); const { installNativePrebuild, prebuildKeyFor } = await import(pathToFileURL(path.join(prefix.pkg, 'src/native/prebuilds.js')).href); const key = prebuildKeyFor();
  const missing = withoutTarget(prefix, path.join(path.dirname(prefix.pkg), 'ukit-missing'), key); const root = project(base, 'p', { 'package.json': '{"name":"c"}', 'a.js': 'export const a = 1;\n' });
  const cached = remembering(installNativePrebuild, path.join(base, 'answer.json'));
  const arms = { present: () => installNativePrebuild({ packageRoot: prefix.pkg, projectRoot: root, env: {} }), missing: () => installNativePrebuild({ packageRoot: missing.pkg, projectRoot: root, env: {} }), remembered: () => cached({ packageRoot: missing.pkg, projectRoot: root, env: {} }) };
  await arms.remembered(); const names = Object.keys(arms); const step = []; const answers = {};
  for (let i = 0; i < stepRounds; i += 1) for (let k = 0; k < 3; k += 1) { const arm = names[(i + k) % 3]; fs.rmSync(path.join(root, RESULT), { recursive: true, force: true }); const t = performance.now(); const r = await arms[arm](); step.push({ arm, ms: Number((performance.now() - t).toFixed(3)) }); answers[arm] = [r.status, r.reason ?? null, r.key]; }
  const command = [];
  for (let i = 0; i < commandRounds; i += 1) for (const arm of i % 2 ? ['present', 'missing'] : ['missing', 'present']) {
    const p = project(base, `c${i}${arm}`, { 'package.json': '{"name":"c"}', 'a.js': 'export const a = 1;\n' }); const t = performance.now(); const r = ukit(arm === 'present' ? prefix : missing, p, ['install']); const ms = Math.round(performance.now() - t);
    if (r.status !== 0) throw new Error(r.stderr.slice(-500)); command.push({ arm, ms, load: Number(os.loadavg()[0].toFixed(1)), binary: fs.existsSync(path.join(p, RESULT, 'manifest.json')) }); fs.rmSync(p, { recursive: true, force: true });
  }
  return { key, answers, step, command, ...decide(step, command) };
}
export function decide(step, command) {
  const of = (list, arm) => median(list.filter((s) => s.arm === arm).map((s) => s.ms)); const medians = { step: Object.fromEntries(['present', 'missing', 'remembered'].map((a) => [a, of(step, a)])), command: Object.fromEntries(['present', 'missing'].map((a) => [a, of(command, a)])) };
  const savedShare = Number(((medians.step.missing - medians.step.remembered) / medians.command.missing).toFixed(5)); return { medians, savedShare, addCache: savedShare >= ADOPT };
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))) {
  const [, dir, a, b] = process.argv.slice(2); const base = fs.realpathSync(dir);
  console.log(JSON.stringify({ kind: 'live', at: new Date().toISOString(), node: process.version, host: `${process.platform}-${process.arch}`, adopt: ADOPT, ...await run(base, Number(a), Number(b)) }));
}
