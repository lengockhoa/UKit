#!/usr/bin/env node
// Peak memory, process count, processor time and disk use of one command and everything it starts (macOS, Linux).
//   node scripts/bench/run-resources.mjs --out <record.json> [--dir <folder it writes to>]… [--every 2000] -- <command> [args…]
// The process tree is read with `ps`; a process that starts and ends between two samples is not seen, so every figure is a lower bound.
// Processor time: the last value seen for each process of the tree. Disk: free bytes of the volume of each --dir, as the drop from the start.
import fs from 'node:fs';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** `ps` time ([[dd-]hh:]mm:ss[.cc]) in seconds. */
export function seconds(text) {
  const [rest, days = '0'] = text.split('-').reverse();
  return rest.split(':').reduce((sum, part) => sum * 60 + Number(part), 0) + Number(days) * 86400;
}
/** Rows `pid ppid rssKb time` of the given root and all its descendants. */
export function tree(table, root) {
  const rows = table.trim().split('\n').map((line) => line.trim().split(/\s+/)).map(([pid, ppid, rss, time]) => ({ pid: Number(pid), ppid: Number(ppid), rssKb: Number(rss), cpu: seconds(time) }));
  const wanted = new Set([root]);
  for (let grown = true; grown;) { grown = false; for (const row of rows) if (wanted.has(row.ppid) && !wanted.has(row.pid)) { wanted.add(row.pid); grown = true; } }
  return rows.filter((row) => wanted.has(row.pid));
}

export function summarize(samples, cpuByPid, wallMs) {
  const peak = (key) => samples.reduce((top, s) => (s[key] > top[key] ? s : top), samples[0]);
  const cpuSeconds = [...cpuByPid.values()].reduce((sum, v) => sum + v, 0);
  return { samples: samples.length, peakRssMb: peak('rssMb').rssMb, peakRssAtMs: peak('rssMb').atMs, peakProcesses: peak('processes').processes, processesSeen: cpuByPid.size,
    cpuSeconds: Math.round(cpuSeconds), averageCores: Number((cpuSeconds / (wallMs / 1000)).toFixed(2)), peakDiskMb: peak('diskMb').diskMb };
}

async function main(argv) {
  const cut = argv.indexOf('--'); const own = argv.slice(0, cut); const [command, ...args] = argv.slice(cut + 1);
  const all = (name) => own.flatMap((a, i) => (a === name ? [own[i + 1]] : [])); const [out] = all('--out'); const every = Number(all('--every')[0] ?? 2000); const dirs = all('--dir');
  if (cut < 0 || !command || !out) { console.error('usage: run-resources.mjs --out <record.json> [--dir <folder>] [--every ms] -- <command> [args]'); return 2; }
  const free = () => dirs.map((d) => { const s = fs.statfsSync(d); return s.bavail * s.bsize; }); const before = free();
  const startedAt = new Date().toISOString(); const load = os.loadavg()[0]; const start = performance.now(); const samples = []; const cpuByPid = new Map();
  const child = spawn(command, args, { stdio: 'inherit' });
  const sample = () => {
    const r = spawnSync('ps', ['-axo', 'pid=,ppid=,rss=,time='], { encoding: 'utf8', timeout: 10_000, maxBuffer: 1 << 26 }); if (r.status !== 0) return;
    const rows = tree(r.stdout, child.pid).filter((row) => row.pid !== r.pid); if (!rows.length) return;
    for (const row of rows) cpuByPid.set(row.pid, Math.max(cpuByPid.get(row.pid) ?? 0, row.cpu));
    samples.push({ atMs: Math.round(performance.now() - start), processes: rows.length, rssMb: Math.round(rows.reduce((n, row) => n + row.rssKb, 0) / 1024), diskMb: Math.max(0, ...free().map((now, i) => Math.round((before[i] - now) / 1048576))) });
  };
  const timer = setInterval(sample, every); setTimeout(sample, 50);
  const code = await new Promise((done) => { child.on('error', () => done(127)); child.on('close', (c, signal) => done(c ?? (signal ? 1 : 0))); }); clearInterval(timer);
  const wallMs = Math.round(performance.now() - start);
  if (!samples.length) { console.error('run-resources: no sample was taken'); return code || 1; }
  fs.writeFileSync(out, `${JSON.stringify({ command: [command, ...args].join(' '), exit: code, startedAt, wallMs, everyMs: every, host: { platform: `${process.platform}-${process.arch}`, cpus: os.cpus().length, memoryMb: Math.round(os.totalmem() / 1048576), node: process.version, loadAtStart: Number(load.toFixed(2)) }, summary: summarize(samples, cpuByPid, wallMs), samples }, null, 1)}\n`);
  return code;
}
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
