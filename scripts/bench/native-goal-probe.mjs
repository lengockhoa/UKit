#!/usr/bin/env node
// V5-02 live probe of the native Goal adapter against the INSTALLED hosts (no model calls, no cost).
//   codex: an isolated CODEX_HOME app-server stands in for the owner (thread/start + thread/goal/set|clear); the UKit
//          adapter (readCodexNativeGoal) then reads the goal from a SEPARATE process, as the CLI does.
//   claude: the adapter (readClaudeNativeGoal) reads Claude Code session transcripts that contain real `/goal` records.
//   omp: records that `--goal` is refused outside an interactive terminal (state not observable).
// Usage: node scripts/bench/native-goal-probe.mjs [--claude-transcript <jsonl>]... [--out <file>]
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const ng = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/mission/native-goal.mjs')).href);
const args = process.argv.slice(2);
const many = (name) => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]] : []));
const outFile = many('--out')[0] || null;
const ver = (bin, flag = '--version') => { const r = spawnSync(bin, [flag], { encoding: 'utf8', timeout: 10000 }); return r.status === 0 ? r.stdout.trim().split('\n')[0] : null; };
const ms = (t0) => Math.round((performance.now() - t0) * 10) / 10;

// The "owner" side for Codex: one app-server process that creates a thread and sets/clears its goal.
function ownerServer(home, cwd) {
  const child = spawn('codex', ['app-server'], { env: { ...process.env, CODEX_HOME: home }, cwd, stdio: ['pipe', 'pipe', 'ignore'] });
  const kill = setTimeout(() => child.kill('SIGKILL'), 60000);
  let buf = ''; let id = 0; const waiters = new Map();
  child.stdout.on('data', (d) => {
    buf += d; let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let m; try { m = JSON.parse(line); } catch { continue; }
      if (m.id != null && waiters.has(m.id)) { waiters.get(m.id)(m); waiters.delete(m.id); }
    }
  });
  // Every call settles: a silent or dead owner server yields an error reply after 15 s instead of hanging the probe.
  const call = (method, params) => new Promise((res) => {
    const n = ++id;
    const t = setTimeout(() => { waiters.delete(n); res({ error: { message: `owner ${method} timed out` } }); }, 15000);
    waiters.set(n, (m) => { clearTimeout(t); res(m); });
    try { child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: n, method, params })}\n`); } catch { /* the timeout settles it */ }
  });
  child.stdin.on('error', () => { /* settled by the per-call timeout */ });
  const notify = (method) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  return { call, notify, close: () => { clearTimeout(kill); child.kill(); } };
}

async function probeCodex() {
  const version = ver('codex');
  if (!version) return { host: 'codex', installed: false };
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-goal-home-'));
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-goal-cwd-'));
  const env = { ...process.env, CODEX_HOME: home };
  const owner = ownerServer(home, cwd);
  try {
    await owner.call('initialize', { clientInfo: { name: 'ukit-native-goal-probe', version: '1' }, capabilities: { experimentalApi: true } });
    owner.notify('initialized');
    const threadId = (await owner.call('thread/start', { cwd })).result?.thread?.id;
    const read = async () => { const t0 = performance.now(); const r = await ng.readCodexNativeGoal({ threadId, env, cwd, timeoutMs: 10000 }); return { ...r, ms: ms(t0) }; };
    const steps = {};
    steps.beforeSet = await read();
    const objective = 'UKit mission M-probe prompt P-1: probe goal. Met only when `ukit mission close-check` reports closable.';
    steps.ownerSet = (await owner.call('thread/goal/set', { threadId, objective })).error ? 'error' : 'ok';
    steps.afterSet = await read();
    // The real Codex path: `ukit mission dispatch start` in a project, with the session's CODEX_THREAD_ID, reads the goal
    // through the adapter before the UKit goal attaches and records it on goal.activate.
    const proj = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-goal-proj-'));
    try {
      const cli = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'ukit'), 'mission', ...a], { cwd: proj, env: { ...env, CODEX_THREAD_ID: threadId }, encoding: 'utf8', timeout: 30000 });
      cli('capture', 'Probe task: add a retry flag to the deploy script.');
      const t1 = performance.now();
      const d = cli('dispatch', 'start', 'w1', 'Add the retry flag');
      const dispatchMs = ms(t1);
      const st = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/mission/store.mjs')).href);
      const active = st.readActive(proj);
      const mid = active.activeMissionId;
      const ev = st.readEvents(proj, mid).find((e) => e.kind === 'goal.activate');
      steps.cliDispatch = { exit: d.status, ms: dispatchMs, support: ev?.data?.support || null };
    } finally { fs.rmSync(proj, { recursive: true, force: true }); }
    steps.ownerSetTooLong = (await owner.call('thread/goal/set', { threadId, objective: 'x'.repeat(ng.NATIVE_GOAL_MAX_CONDITION + 1) })).error?.message || 'accepted';
    steps.ownerClear = (await owner.call('thread/goal/clear', { threadId })).error ? 'error' : 'ok';
    steps.afterClear = await read();
    const t0 = performance.now();
    steps.unknownThread = { ...(await ng.readCodexNativeGoal({ threadId: '00000000-0000-0000-0000-000000000000', env, cwd, timeoutMs: 10000 })), ms: ms(t0) };
    const strip = (r) => ({ status: r.status, ...(r.condition ? { condition: r.condition } : {}), ...(r.nativeStatus ? { nativeStatus: r.nativeStatus } : {}), ...(r.reason ? { reason: r.reason } : {}), ...(r.version ? { version: r.version } : {}), ms: r.ms, support: ng.toNativeSupport(r) });
    return { host: 'codex', installed: true, version, readerProcess: 'separate app-server per read (the CLI path)', steps: { beforeSet: strip(steps.beforeSet), ownerSet: steps.ownerSet, afterSet: strip(steps.afterSet), cliDispatch: steps.cliDispatch, ownerSetTooLong: steps.ownerSetTooLong, ownerClear: steps.ownerClear, afterClear: strip(steps.afterClear), unknownThread: strip(steps.unknownThread) } };
  } finally {
    owner.close();
    fs.rmSync(home, { recursive: true, force: true }); fs.rmSync(cwd, { recursive: true, force: true });
  }
}

function probeClaude(files) {
  const version = ver('claude');
  const transcripts = files.map((f) => {
    const t0 = performance.now();
    const latest = ng.readClaudeNativeGoal(f, { maxBytes: 1 << 30 });
    const tookMs = ms(t0);
    const t1 = performance.now();
    const tail = ng.readClaudeNativeGoal(f); // production default: backward chunks, 8 MiB bound
    const tailMs = ms(t1);
    // Every top-level goal record, in order, to show the lifecycle the adapter parses.
    const kinds = {}; let first = null; let last = null; const lifecycle = [];
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      if (!line.includes('goal')) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      let k = null;
      if (o.type === 'attachment' && o.attachment?.type === 'goal_status') k = `goal_status:${o.attachment.met ? 'met' : 'not-met'}${o.attachment.sentinel ? ':sentinel' : ''}`;
      else if (o.type === 'system' && o.subtype === 'local_command' && o.commandRun?.command === 'goal') k = `local_command:goal ${o.commandRun.args === 'clear' ? 'clear' : '<condition>'}`;
      if (!k) continue;
      kinds[k] = (kinds[k] || 0) + 1; first ??= o.timestamp; last = o.timestamp;
      if (lifecycle.length < 6 || !k.startsWith('goal_status:not-met')) lifecycle.push(k);
    }
    const sample = fs.readFileSync(f, 'utf8').split('\n').find((l) => l.includes('"goal_status"'));
    let entry = null; try { const o = JSON.parse(sample); entry = { entrypoint: o.entrypoint, version: o.version }; } catch { /* none */ }
    return { transcript: path.basename(f), records: kinds, firstAt: first, lastAt: last, host: entry, lifecycle: lifecycle.slice(0, 20), adapterFullScan: { status: latest.status, ms: tookMs }, adapterDefault: { status: tail.status, ms: tailMs, ...(tail.reason ? { reason: tail.reason } : {}) } };
  });
  return { host: 'claude', installed: Boolean(version), version, maxCondition: ng.NATIVE_GOAL_MAX_CONDITION, transcripts };
}

function probeOmp() {
  const version = ver('omp');
  if (!version) return { host: 'omp', installed: false };
  const r = spawnSync('omp', ['-p', '--goal', 'ukit probe goal'], { encoding: 'utf8', timeout: 20000, input: '' });
  return { host: 'omp', installed: true, version, printModeGoal: { exit: r.status, message: `${r.stderr || ''}${r.stdout || ''}`.trim().split('\n')[0] }, adapter: ng.ompNativeGoal() };
}

const result = {
  probe: 'v5-02-native-goal', adapterVersion: ng.NATIVE_GOAL_ADAPTER_VERSION, ranAt: new Date().toISOString(),
  host: { platform: `${process.platform}-${process.arch}`, node: process.version },
  claude: probeClaude(many('--claude-transcript')),
  codex: await probeCodex(),
  omp: probeOmp(),
};
const text = `${JSON.stringify(result, null, 2)}\n`;
if (outFile) fs.writeFileSync(outFile, text); else process.stdout.write(text);
