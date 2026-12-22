// b48 lane 5: interleaved comparison of the installed index build with and without the shipped native binary.
//   node l5-native-ab.mjs <project with UKit installed> <pairs> [script=build-index.mjs] [--warm] [--neighbour]
// --neighbour runs an unrelated fixed job at the same time and alone, and records its result and its own time.
// Each sample is the whole command as a user runs it, measured by /usr/bin/time (children included). The order alternates per pair,
// the load is written down, and the index content must be equal in every sample. Prints one JSON object with every raw sample.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')); const warm = process.argv.includes('--warm');
const [root = '.', pairs, script = 'build-index.mjs'] = args; const out = path.join(root, '.cache/index');
const mac = process.platform === 'darwin';
const content = () => { const h = crypto.createHash('sha256'); for (const f of ['symbols', 'imports', 'calls', 'files', 'tests-map', 'relations']) h.update(JSON.stringify(JSON.parse(fs.readFileSync(path.join(out, `${f}.json`), 'utf8')), (k, v) => (/generatedAt|mtime|builtAt|updatedAt/i.test(k) ? undefined : v))); return h.digest('hex').slice(0, 16); };
export function once(mode) {
  if (!warm) fs.rmSync(out, { recursive: true, force: true });
  const env = { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_NATIVE: mode === 'js' ? '0' : '', UKIT_NATIVE_BIN: '' };
  const load = os.loadavg()[0]; const t = performance.now();
  const r = spawnSync('/usr/bin/time', [mac ? '-l' : '-v', process.execPath, path.join(root, '.claude/ukit/index', script)], { cwd: root, env, encoding: 'utf8', maxBuffer: 1e9 });
  const wallMs = Math.round(performance.now() - t); if (r.status !== 0) throw new Error(r.stderr.slice(-500));
  const num = (re) => Number(re.exec(r.stderr)?.[1]);
  const [user, sys, rss] = mac ? [num(/([\d.]+) user/), num(/([\d.]+) sys/), num(/(\d+)\s+maximum resident/) / 1048576] : [num(/User time.*: ([\d.]+)/), num(/System time.*: ([\d.]+)/), num(/Maximum resident.*: (\d+)/) / 1024];
  return { mode, wallMs, cpuMs: Math.round((user + sys) * 1000), rssMb: Math.round(rss), load: Number(load.toFixed(2)), index: content() };
}
export const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
export function summarize(samples) {
  const of = (mode, k) => samples.filter((s) => s.mode === mode).map((s) => s[k]); const js = samples.filter((s) => s.mode === 'js'); const nat = samples.filter((s) => s.mode === 'native');
  const medians = Object.fromEntries(['js', 'native'].map((m) => [m, Object.fromEntries(['wallMs', 'cpuMs', 'rssMb'].map((k) => [k, median(of(m, k))]))]));
  return { pairs: js.length, medians, nativeFasterPairs: js.filter((s, i) => nat[i].wallMs < s.wallMs).length, nativeLessCpuPairs: js.filter((s, i) => nat[i].cpuMs < s.cpuMs).length, sameIndex: new Set(samples.map((s) => s.index)).size === 1 };
}
// The neighbour: another project's job, single process, fixed amount of work, one checkable answer.
const JOB = "const c=require('crypto');const t=performance.now();let h='';for(let i=0;i<1500000;i++)h=c.createHash('sha256').update(h+i).digest('hex');console.log(JSON.stringify({result:h.slice(0,16),ms:Math.round(performance.now()-t)}))";
const neighbour = () => new Promise((done) => { const p = spawn(process.execPath, ['-e', JOB]); let o = ''; p.stdout.on('data', (d) => { o += d; }); p.on('close', () => done(JSON.parse(o))); });
const indexRun = (mode) => new Promise((done, fail) => {
  fs.rmSync(out, { recursive: true, force: true });
  const p = spawn(process.execPath, [path.join(root, '.claude/ukit/index', script)], { cwd: root, stdio: 'ignore', env: { ...process.env, CLAUDE_PROJECT_DIR: root, UKIT_NATIVE: mode === 'js' ? '0' : '', UKIT_NATIVE_BIN: '' } });
  const t = performance.now(); p.on('close', (c) => (c === 0 ? done({ wallMs: Math.round(performance.now() - t), index: content() }) : fail(new Error(`exit ${c}`))));
});
async function beside(mode) {
  const load = Number(os.loadavg()[0].toFixed(2)); const [job, index] = await Promise.all([neighbour(), mode === 'alone' ? null : indexRun(mode)]);
  return { mode, load, job, ...(index ? { index: index.index, wallMs: index.wallMs } : {}) };
}
export function summarizeBeside(samples) {
  const of = (m) => samples.filter((s) => s.mode === m);
  return { rounds: of('js').length, jobMs: Object.fromEntries(['alone', 'js', 'native'].map((m) => [m, median(of(m).map((s) => s.job.ms))])), indexMs: Object.fromEntries(['js', 'native'].map((m) => [m, median(of(m).map((s) => s.wallMs))])),
    nativeFasterRounds: of('js').filter((s, i) => of('native')[i].wallMs < s.wallMs).length, sameJobResult: new Set(samples.map((s) => s.job.result)).size === 1, sameIndex: new Set(samples.filter((s) => s.index).map((s) => s.index)).size === 1 };
}
// Controlled replay: `recorder` passes each request to the real binary and keeps the answer; `player` only gives back kept answers.
// Both are set as UKIT_NATIVE_BIN, so the loader reports them as an override. The remaining deadline differs per run and is not part of the key.
export function tape(dir, bin) {
  const kept = path.join(dir, 'tape'); fs.mkdirSync(kept, { recursive: true });
  const exe = (name, code) => { const f = path.join(dir, name); fs.writeFileSync(f, `#!${process.execPath}\nconst fs=require('fs');const q=fs.readFileSync(0);const k=JSON.stringify({...JSON.parse(q),deadlineMs:0});const f=${JSON.stringify(kept)}+'/'+require('crypto').createHash('sha256').update(k).digest('hex');\n${code}\n`); fs.chmodSync(f, 0o755); return f; };
  return { kept, recorder: exe('record-ukit-native', `const r=require('child_process').spawnSync(${JSON.stringify(bin)},[],{input:q,maxBuffer:1e9});fs.writeFileSync(f,r.stdout);process.stdout.write(r.stdout);`),
    player: exe('replay-ukit-native', 'if(!fs.existsSync(f))process.exit(9);process.stdout.write(fs.readFileSync(f));') };
}
if (process.argv[1]?.endsWith('l5-native-ab.mjs')) {
  once('js'); once('native'); // not counted: file cache
  const orders = process.argv.includes('--neighbour') ? [['alone', 'js', 'native'], ['native', 'alone', 'js'], ['js', 'native', 'alone']] : [['native', 'js'], ['js', 'native']];
  const startedAt = new Date().toISOString(); const samples = [];
  for (let i = 0; i < Number(pairs); i += 1) for (const mode of orders[i % orders.length]) samples.push(orders.length === 3 ? await beside(mode) : once(mode));
  const listed = JSON.parse(fs.readFileSync(path.join(out, 'files.json'), 'utf8'));
  console.log(JSON.stringify({ startedAt, script, warm, node: process.version, host: `${process.platform}-${process.arch}`, cpus: os.cpus().length, files: listed.items.length, summary: orders.length === 3 ? summarizeBeside(samples) : summarize(samples), samples }));
}
