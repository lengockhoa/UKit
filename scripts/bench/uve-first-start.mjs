#!/usr/bin/env node
// How long the committed native program takes to start on a machine that never ran it, next to the starts that follow.
// Nothing may have started or read the file before, so run this first on a new machine, right after the checkout:
//   node scripts/bench/uve-first-start.mjs --out <file> [--target <prebuild key>] [--again 30]
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (name, fallback = null) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : fallback; };
const key = arg('--target', `${process.platform}-${process.arch}${process.platform === 'linux' ? '-gnu' : ''}`);
const bin = path.join(ROOT, 'prebuilds', key, process.platform === 'win32' ? 'ukit-native.exe' : 'ukit-native');
const start = (file, args) => { const t = performance.now(); const r = spawnSync(file, args, { encoding: 'utf8', timeout: 60_000 }); return { ms: +(performance.now() - t).toFixed(2), status: r.status, error: r.error?.code ?? null, out: (r.stdout ?? '').trim().slice(0, 200) }; };

// Process creation itself is warmed with an unrelated system program, so that the first figure is the program's own cost.
const other = process.platform === 'win32' ? ['cmd.exe', ['/c', 'exit 0']] : ['/bin/sh', ['-c', ':']];
const systemProgram = Array.from({ length: 5 }, () => start(...other).ms);
const uptimeS = Math.round(os.uptime());
const first = start(bin, ['--handshake']);
const again = Array.from({ length: Number(arg('--again', '30')) }, () => start(bin, ['--handshake']));
// The same bytes under a new path: what a fresh copy (an install, an update) costs on a machine that already ran the program.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-start-')); const copy = path.join(dir, path.basename(bin)); let copied;
try { fs.copyFileSync(bin, copy); fs.chmodSync(copy, 0o755); copied = [0, 1, 2].map(() => start(copy, ['--handshake']).ms); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
const sorted = again.map((x) => x.ms).sort((a, b) => a - b);
const doc = {
  schema: 1, kind: 'uve-first-start', date: new Date().toISOString(), target: key, commit: spawnSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8', timeout: 60_000 }).stdout.trim(),
  machine: { cpu: os.cpus()[0]?.model ?? null, cores: os.cpus().length, memGB: Math.round(os.totalmem() / 2 ** 30), node: process.version, os: `${os.type()} ${os.release()}`, uptimeS, hosted: process.env.RUNNER_ENVIRONMENT ?? null, image: process.env.ImageOS ?? null },
  program: { sha256: crypto.createHash('sha256').update(fs.readFileSync(bin)).digest('hex'), bytes: fs.statSync(bin).size }, systemProgramMs: systemProgram,
  first, again: { n: again.length, failed: again.filter((x) => x.status !== 0).length, medianMs: sorted[Math.floor(sorted.length / 2)], minMs: sorted[0], maxMs: sorted.at(-1) }, copyMs: copied,
};
const out = arg('--out'); if (out) fs.writeFileSync(out, `${JSON.stringify(doc, null, 1)}\n`); console.log(JSON.stringify(doc, null, 1));
process.exit(first.status === 0 && doc.again.failed === 0 ? 0 : 1);
