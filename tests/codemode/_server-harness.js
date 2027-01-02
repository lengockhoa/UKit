// Shared harness for the tests/codemode/server-*.test.js files (MCP stdio server `ukit-codemode`).
// In-process: createServer with doubles for executeProgram. Spawned: server.mjs itself with an engine double loaded
// through the UKIT_CODEMODE_TEST_ENGINE seam. Every temp directory is removed by the caller's afterEach(cleanServerTemp).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createServer } from '../../template_project/.claude/ukit/codemode/server.mjs';
import { cleanTemp, CM, mkProject } from './_helpers.js';

export const statusOf = (status) => async () => ({ contract: 'ukit.codemode.result/1', status, ...(status === 'ok' ? { value: 1 } : {}) });
export function harness({ env = {}, exec = statusOf('ok'), extra = {} } = {}) {
  const out = [];
  const server = createServer({ projectRoot: '/p', env, write: (m) => out.push(m), deps: { executeProgram: exec, policy: { readCodeModeConfig: () => ({}) }, ...extra } });
  const send = async (msg) => { await server.handleLine(typeof msg === 'string' ? msg : JSON.stringify(msg)); return out.splice(0); };
  const rpc = async (method, params, id = 1) => (await send({ jsonrpc: '2.0', id, method, params }))[0];
  return { server, send, rpc, out };
}
export const call = (program = 'return 1;', more = {}) => ({ name: 'run', arguments: { program, ...more } });
export const textOf = (reply) => JSON.parse(reply.result.content[0].text);

// Condition-based wait: polls a predicate instead of sleeping a fixed time; throws with `what` when it never holds.
export async function waitUntil(predicate, { ms = 8000, what = 'condition' } = {}) {
  const end = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() >= end) throw new Error(`timed out after ${ms} ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 15));
  }
}

// ---- spawned server ------------------------------------------------------------------------------------------------
const SERVER = CM('server.mjs');
const made = [];
export function cleanServerTemp() {
  cleanTemp();
  while (made.length) fs.rmSync(made.pop(), { recursive: true, force: true });
}
export function tempDir(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}
export function enabledProject(files = {}) {
  const p = mkProject(files);
  fs.mkdirSync(path.join(p.root, '.ukit', 'storage'), { recursive: true });
  fs.writeFileSync(path.join(p.root, '.ukit', 'storage', 'config.json'), JSON.stringify({ codeMode: { enabled: true } }));
  return p;
}
// The double's body sees `o` (engine execute options), `fs`, and `mark(name)`, which drops a marker file in the double's
// own temp dir so a test can wait on (or assert) what the child actually did.
export function engineDouble(body) {
  const dir = tempDir('ukit-cm-eng-');
  const file = path.join(dir, 'engine.mjs');
  const mark = (name) => path.join(dir, name);
  fs.writeFileSync(file, `import fs from 'node:fs';
import path from 'node:path';
const mark = (name) => fs.writeFileSync(path.join(${JSON.stringify(dir)}, name), '');
export default { id: 'double', available: async () => ({ ok: true, reason: 'ready' }), execute: async (o) => { ${body} } };`);
  return { file, dir, marked: (name) => fs.existsSync(mark(name)) };
}
export function spawnServer({ cwd, env, args = [] }) {
  const child = spawn(process.execPath, [SERVER, ...args], { cwd, env, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '';
  const lines = [];
  child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { lines.push(JSON.parse(buf.slice(0, i))); buf = buf.slice(i + 1); } });
  const exited = new Promise((resolve) => child.on('exit', (code) => resolve(code)));
  const waitFor = async (n, ms = 8000) => { await waitUntil(() => lines.length >= n, { ms, what: `${n} reply line(s)` }).catch(() => {}); return lines; };
  return { child, lines, exited, waitFor, send: (m) => child.stdin.write(`${typeof m === 'string' ? m : JSON.stringify(m)}\n`) };
}
