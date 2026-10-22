// Separately metered real-host capability preflight, never an experimental arm.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';

const root = process.argv[2];
const model = process.argv[3];
if (!root || !['opus', 'sonnet'].includes(model)) throw Error('explicit control root and configured tier alias required');
const expected = model === 'opus' ? 'unic-opus' : 'unic-sonnet';
const mappingKey = `ANTHROPIC_DEFAULT_${model.toUpperCase()}_MODEL`;
if (process.env[mappingKey] !== expected) throw Error(`mapping drift: ${mappingKey}`);
const dir = path.join(root, 'host-preflight', `corrected-${model}`);
fs.mkdirSync(dir);
const invocation = JSON.parse(fs.readFileSync(path.join(root, 'host-preflight/invocation.json')));
const args = [...invocation.args];
args[args.indexOf('--model') + 1] = model;
const env = { ...process.env, CLAUDE_CONFIG_DIR: path.join(dir, 'config') };
delete env.CLAUDECODE;
const start = performance.now();
const child = spawn(invocation.binary, args, { cwd: dir, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
const out = fs.createWriteStream(path.join(dir, 'stream.jsonl'));
const err = fs.createWriteStream(path.join(dir, 'stderr.txt'));
child.stdout.pipe(out);
child.stderr.pipe(err);
let timedOut = false;
let killTimer;
const signalOwned = (signal) => { try { process.kill(-child.pid, signal); } catch (error) { if (error.code !== 'ESRCH') throw error; } };
const timer = setTimeout(() => {
  timedOut = true;
  signalOwned('SIGTERM');
  killTimer = setTimeout(() => signalOwned('SIGKILL'), 3000);
}, 90000);
child.on('error', (error) => { fs.writeFileSync(path.join(dir, 'spawn-error.txt'), error.message); });
child.on('close', (code, signal) => {
  clearTimeout(timer); clearTimeout(killTimer);
  const summary = { scope: 'capability-preflight-not-arm', model, code, signal, timedOut, wallMs: performance.now() - start };
  fs.writeFileSync(path.join(dir, 'lifecycle.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary));
  process.exitCode = code === 0 && !timedOut ? 0 : 1;
});
