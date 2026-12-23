// b48 lane 4: the cold index build before and after the change that the profile led to (docs/release/evidence/v5-b48-l4-native-scope.json).
//   node tests/trace/b48/l4-index-after.mjs <rounds> <commit before the change> <out.json>
// Whole installed commands in turn, over one copy of this repository; only lib/index-core.mjs differs between `before` and `after`.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { mkBase, packPrefix, repoCopy, REPO } from './l5-installed.js';
import { content } from './l5-installed-native.js';
import { profileShares } from './l4-native-scope.mjs';

const [rounds, before, out] = process.argv.slice(2); const FILE = 'template_project/.claude/ukit/index/lib/index-core.mjs'; const git = (...a) => spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }).stdout; const sha = (t) => createHash('sha256').update(t).digest('hex');
const base = mkBase('after'); const prefix = packPrefix(base); const root = repoCopy(base, 'work', prefix); const live = path.join(root, FILE.replace('template_project/', '')); const text = { before: git('show', `${before}:${FILE}`), after: fs.readFileSync(path.join(REPO, FILE), 'utf8') }; const load = () => Number(os.loadavg()[0].toFixed(1));
if (sha(fs.readFileSync(live)) !== sha(text.after)) throw new Error('the installed file is not the one of this checkout');
const ARMS = { before: ['before', '1'], after: ['after', '1'], 'after-js': ['after', '0'] };
const go = (arm, node = []) => { const [v, native] = ARMS[arm]; fs.writeFileSync(live, text[v]); fs.rmSync(path.join(root, '.cache/index'), { recursive: true, force: true }); const l = load(); const t = performance.now(); const r = spawnSync(process.execPath, [...node, path.join(root, '.claude/ukit/index/build-index.mjs')], { cwd: root, env: { ...prefix.env, CLAUDE_PROJECT_DIR: root, UKIT_NATIVE: native, UKIT_NATIVE_BIN: '' }, encoding: 'utf8', timeout: 170_000, maxBuffer: 1e9 }); const wallMs = Math.round(performance.now() - t); if (r.status !== 0) throw new Error(`${arm}: ${r.stderr.slice(-400)}`); return { arm, wallMs, load: l, index: sha(JSON.stringify(content(root))).slice(0, 16) }; };
const rec = { kind: 'ukit-v5-b48-l4-index-after', command: `node tests/trace/b48/l4-index-after.mjs ${rounds} ${before} <out>`, before: { commit: before, sha256: sha(text.before) }, after: { sha256: sha(text.after) }, host: { platform: `${process.platform}-${process.arch}`, node: process.version, cpus: os.cpus().length }, startedAt: new Date().toISOString(), samples: [] };
const order = Object.keys(ARMS); for (const a of order) go(a); // file cache, not counted
for (let i = 0; i < Number(rounds); i += 1) for (let k = 0; k < 3; k += 1) rec.samples.push({ round: i, ...go(order[(i + k) % 3]) });
const dir = path.join(base, 'prof'); go('after', ['--cpu-prof', '--cpu-prof-dir', dir]); const p = JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]), 'utf8')); rec.profile = profileShares(p, (f) => /\/\.claude\/ukit\//.test(f.url) || /^\((?!root)/.test(f.functionName)).slice(0, 12);
rec.finishedAt = new Date().toISOString(); fs.writeFileSync(out, `${JSON.stringify(rec, null, 1)}\n`); fs.rmSync(base, { recursive: true, force: true });
