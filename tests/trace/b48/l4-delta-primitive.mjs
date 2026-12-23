#!/usr/bin/env node
// b48 lane 4 (V5-15): how the check after an edit counts the changed lines, three ways over the same file, the same edit
// and the same fresh backup state: `whole` (LCS over the whole file, coarse above 2,000,000 cells), `coarse` (always one
// block) and `middle` (LCS over the part between the unchanged head and tail). The rule was written before the first run:
// a way that miscounts a small edit is out, whatever its time; among the exact ones the lowest total of medians wins.
// Record: node tests/trace/b48/l4-delta-primitive.mjs <commit before> <commit with the change> <reps> <out.json>
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const RULE = 'exact in every workload first; then the lowest sum of medians';
export const SHAPES = {
  small: { lines: 200, at: [100], truth: { changedLines: 2, hunkCount: 1 } },
  near: { lines: 1300, at: [600, 620], truth: { changedLines: 4, hunkCount: 2 } },
  large: { lines: 4000, at: [1900, 1950, 2000], truth: { changedLines: 6, hunkCount: 3 } },
  spread: { lines: 1300, at: [5, 1290], truth: { changedLines: 4, hunkCount: 2 } },
};
export const text = ({ lines, at }, edited) => Array.from({ length: lines }, (_, i) => `export const v${i} = ${edited && at.includes(i) ? 'changed' : i % 7};`).join('\n');
const FILE = '.claude/hooks/big-owner-hook.js';

/** One edit through the real pair of commands: backup before, the write, the check after. */
export function editOnce(root, shape, { index = path.join(root, '.claude/ukit/index'), maxCells = null } = {}) {
  fs.rmSync(path.join(root, '.ukit/storage/backups'), { recursive: true, force: true });
  const file = path.join(root, FILE); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text(shape, false));
  const config = path.join(root, '.ukit/storage/config.json'); const kept = fs.existsSync(config) ? fs.readFileSync(config, 'utf8') : null;
  if (maxCells) { const c = JSON.parse(kept || '{}'); fs.mkdirSync(path.dirname(config), { recursive: true }); fs.writeFileSync(config, JSON.stringify({ ...c, safePatch: { ...c.safePatch, deltaMaxDiffCells: maxCells } })); }
  const input = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: FILE } });
  const run = (name, ...args) => spawnSync(process.execPath, [path.join(index, name), ...args], { cwd: root, env: { ...process.env, CLAUDE_PROJECT_DIR: root }, input, encoding: 'utf8', timeout: 60_000 });
  const pre = run('pre-edit-backup.mjs'); if (pre.status !== 0) throw new Error(pre.stderr);
  fs.writeFileSync(file, text(shape, true));
  const t0 = process.hrtime.bigint(); const r = run('post-edit-verify.mjs'); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  if (kept !== null) fs.writeFileSync(config, kept); else if (maxCells) fs.rmSync(config);
  const dir = path.join(root, '.ukit/storage/backups'); const day = fs.readdirSync(dir)[0];
  const row = fs.readFileSync(path.join(dir, day, 'manifest.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).at(-1);
  return { ms: Math.round(ms * 10) / 10, exit: r.status, err: r.stderr, ...row.delta };
}

const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/** The rule, over raw samples only. */
export function choose(samples) {
  const arms = [...new Set(samples.map((s) => s.arm))].map((arm) => {
    const mine = samples.filter((s) => s.arm === arm); const wrong = [...new Set(mine.filter((s) => s.changedLines !== SHAPES[s.shape].truth.changedLines || s.hunkCount !== SHAPES[s.shape].truth.hunkCount).map((s) => s.shape))].sort();
    const medians = Object.fromEntries(Object.keys(SHAPES).map((k) => [k, median(mine.filter((s) => s.shape === k).map((s) => s.ms))]));
    return { arm, wrong, medians, total: Math.round(Object.values(medians).reduce((a, b) => a + b, 0) * 10) / 10 };
  });
  return { arms, chosen: arms.filter((a) => !a.wrong.length).sort((a, b) => a.total - b.total)[0]?.arm ?? null };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [before, after, reps, out] = process.argv.slice(2); const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'l4-delta-')));
  const index = {};
  for (const [k, sha] of Object.entries({ before, after })) {
    const dir = path.join(base, k); fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'package.json'), '{"type":"module"}');
    const tar = path.join(base, `${k}.tar`); for (const [c, a] of [['git', ['archive', '-o', tar, sha, 'template_project/.claude/ukit']], ['tar', ['-xf', tar, '-C', dir]]]) { const r = spawnSync(c, a, { cwd: REPO, encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); }
    index[k] = path.join(dir, 'template_project/.claude/ukit/index');
  }
  const ARMS = { whole: { index: index.before }, coarse: { index: index.before, maxCells: 1 }, middle: { index: index.after } };
  const roots = Object.fromEntries(Object.keys(ARMS).map((a) => { const r = path.join(base, `p-${a}`); fs.mkdirSync(r); return [a, r]; }));
  const samples = []; const startedAt = new Date().toISOString(); const load = os.loadavg()[0];
  for (let i = 0; i < Number(reps); i += 1) for (const shape of Object.keys(SHAPES)) { const order = Object.keys(ARMS); for (let k = 0; k < i % 3; k += 1) order.push(order.shift()); for (const arm of order) { const { err, ...s } = editOnce(roots[arm], SHAPES[shape], ARMS[arm]); samples.push({ rep: i, shape, arm, ...s }); } }
  const sha = (r) => spawnSync('git', ['rev-parse', r], { cwd: REPO, encoding: 'utf8' }).stdout.trim();
  fs.writeFileSync(out, `${JSON.stringify({ kind: 'ukit-v5-b48-l4-delta-primitive', rule: RULE, startedAt, endedAt: new Date().toISOString(), command: 'node tests/trace/b48/l4-delta-primitive.mjs <before> <after> <reps> <out>', commits: { before: sha(before), after: sha(after) }, host: { platform: `${process.platform}-${process.arch}`, node: process.version, load: [Number(load.toFixed(1)), Number(os.loadavg()[0].toFixed(1))] }, shapes: SHAPES, result: choose(samples), samples }, null, 1)}\n`);
}
