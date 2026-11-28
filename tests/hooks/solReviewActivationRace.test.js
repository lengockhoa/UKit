import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// Activation race (R-d7d91304): a slow preflight must not let a late/older /ukit:sol-review expansion
// overwrite a newer one, nor ignore an owner STOP / cancel that happened during the preflight.
const ROOT = path.resolve('.');
const sol = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/ukit/runtime/sol-review.mjs')).href);
const gate = await import(pathToFileURL(path.join(ROOT, 'template_project/.claude/hooks/sol-review-gate.mjs')).href);

// The probe call (exec without --output-schema) waits for FAKE_GATE_FILE when set, so a test controls
// exactly when each expansion's preflight completes. FAKE_GATE_FILE.started marks "preflight in flight".
const FAKE = `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2);
const val = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
if (a[0] === '--version') { console.log('codex 9.9'); process.exit(0); }
if (a[0] === 'exec' && a.includes('--help')) { console.log('--output-schema --sandbox'); process.exit(0); }
if (a[0] === 'login') { console.log('Logged in'); process.exit(0); }
if (a[0] === 'exec') {
  if (process.env.FAKE_CODEX_LOG && val('--output-schema')) fs.appendFileSync(process.env.FAKE_CODEX_LOG, JSON.stringify(a) + '\\n');
  if (!val('--output-schema')) {
    const g = process.env.FAKE_GATE_FILE;
    if (g) {
      fs.writeFileSync(g + '.started', '1');
      const t0 = Date.now();
      const tick = () => { if (fs.existsSync(g) || Date.now() - t0 > 20000) { console.log('OK'); process.exit(0); } setTimeout(tick, 20); };
      tick(); return;
    }
    console.log('OK'); process.exit(0);
  }
  const out = val('-o');
  fs.writeFileSync(out, JSON.stringify({ verdict: 'ĐỒNG Ý', grounds: ['g'], findings: [] }));
  process.exit(0);
}
process.exit(1);
`;

let tmp; let saved;
const SID = 'sess-R';
const OPUS = { type: 'assistant', isSidechain: false, message: { model: 'claude-opus-5-5-20260101' } };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 10000) => { const t0 = Date.now(); while (!f()) { if (Date.now() - t0 > ms) throw new Error('timeout'); await wait(20); } };

beforeEach(() => {
  tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-solrace-')));
  fs.mkdirSync(path.join(tmp, 'bin'));
  fs.writeFileSync(path.join(tmp, 'bin/codex'), FAKE, { mode: 0o755 });
  fs.mkdirSync(path.join(tmp, 'src'));
  fs.writeFileSync(path.join(tmp, 'src/a.js'), 'export const a = 1;\n');
  const g = (...x) => execFileSync('git', x, { cwd: tmp, stdio: 'ignore' });
  g('init', '-q'); g('add', '.'); g('-c', 'user.email=a@b', '-c', 'user.name=t', 'commit', '-qm', 'i');
  fs.mkdirSync(path.join(tmp, 'codexhome'));
  fs.writeFileSync(path.join(tmp, 'codexhome/config.toml'), '[models.unic-sol]\nx = 1\n');
  saved = { ...process.env };
  process.env.PATH = `${path.join(tmp, 'bin')}${path.delimiter}${saved.PATH}`;
  process.env.CODEX_HOME = path.join(tmp, 'codexhome');
  delete process.env.UKIT_HARNESS;
  delete process.env.FAKE_GATE_FILE;
});
afterEach(() => { process.env = saved; fs.rmSync(tmp, { recursive: true, force: true }); });

const transcript = () => {
  const p = path.join(tmp, 't.jsonl'); fs.writeFileSync(p, `${JSON.stringify(OPUS)}\n`); return p;
};
const sidecar = (obj) => {
  const d = path.join(tmp, '.ukit/storage/cache/route-state'); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, `${SID}.json`), JSON.stringify({ sessionId: SID, engine: 'claude', ...obj }));
};
const gateFile = (n) => path.join(tmp, `gate-${n}`);
const expand = (args, { gated = null, afterCommit } = {}) => gate.runHook({
  projectRoot: tmp,
  env: { ...process.env, CLAUDE_PROJECT_DIR: tmp, UKIT_HOOK_CHAIN_RUNNER: '1', ...(gated ? { FAKE_GATE_FILE: gateFile(gated) } : {}) },
  payload: { hook_event_name: 'UserPromptExpansion', expansion_type: 'slash_command', command_name: 'ukit:sol-review', command_args: args, session_id: SID, transcript_path: transcript() },
  ...(afterCommit ? { afterCommit } : {}),
});
const started = (n) => until(() => fs.existsSync(`${gateFile(n)}.started`));
const release = (n) => fs.writeFileSync(gateFile(n), '1');
const state = () => sol.readSolState(tmp, SID);
const stopNow = (ts = Date.now()) => sidecar({ ownerControl: { kind: 'stop', sessionId: SID, ts } });

describe('sol-review activation race', () => {
  it('1. older A finishing after newer B activated is blocked; B state kept', async () => {
    const pa = expand('goal A', { gated: 'a' }); await started('a');
    const rb = await expand('goal B');
    expect(rb.code).toBe(0);
    release('a');
    const ra = await pa;
    expect(ra.code).toBe(2);
    expect(state().tasks.pending.goal).toBe('goal B');
  }, 30000);

  it('2. older A finishing before newer B (started during A) is blocked; B activates', async () => {
    const pa = expand('goal A', { gated: 'a' }); await started('a');
    const pb = expand('goal B', { gated: 'b' }); await started('b');
    release('a');
    expect((await pa).code).toBe(2);
    expect(state()?.tasks?.pending).toBeUndefined();
    release('b');
    expect((await pb).code).toBe(0);
    expect(state().tasks.pending.goal).toBe('goal B');
  }, 30000);

  it('3. STOP written during preflight blocks A with no pending', async () => {
    const pa = expand('goal A', { gated: 'a' }); await started('a');
    stopNow();
    release('a');
    const ra = await pa;
    expect(ra.code).toBe(2);
    expect(state()?.tasks?.pending).toBeUndefined();
  }, 30000);

  it('4. cancel CLI during preflight blocks A', async () => {
    const pa = expand('goal A', { gated: 'a' }); await started('a');
    sol.cancelSession(tmp, SID);
    release('a');
    const ra = await pa;
    expect(ra.code).toBe(2);
    expect(state()?.tasks?.pending?.cancelled === false).toBe(false);
    expect(state()?.activeTaskId ?? null).toBeNull();
  }, 30000);

  it('5. STOP/cancel from before A started does not block A', async () => {
    stopNow(Date.now() - 5000);
    sol.cancelSession(tmp, SID);
    await wait(10);
    const ra = await expand('goal A');
    expect(ra.code).toBe(0);
    expect(state().tasks.pending.goal).toBe('goal A');
    expect(state().activeTaskId).toBe('pending');
  }, 30000);

  it('6. a single uninterleaved expansion activates', async () => {
    const ra = await expand('goal A');
    expect(ra.code).toBe(0);
    expect(ra.stdout).toMatch(/sol-review ACTIVE/);
    expect(state().tasks.pending.goal).toBe('goal A');
  }, 30000);

  it('7. STOP between commit and post-commit re-read cancels the pending and blocks', async () => {
    const ra = await expand('goal A', { afterCommit: () => stopNow() });
    expect(ra.code).toBe(2);
    expect(state().tasks.pending.cancelled).toBe(true);
    expect(state().tasks.pending.cancelReason).toBe('owner-stop');
    const r = await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'p' });
    expect(r).toMatchObject({ status: 'failed', reason: 'no-active-task' });
  }, 30000);

  it('8. older reattach (empty args) after newer B claimed is refused; B stays active', async () => {
    expect((await expand('goal 0')).code).toBe(0);
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    sidecar({ taskInstanceId: 'T1' });
    const pa = expand('', { gated: 'a' }); await started('a');
    expect((await expand('goal B')).code).toBe(0);
    release('a');
    expect((await pa).code).toBe(2);
    expect(state().activeTaskId).toBe('pending');
    expect(state().tasks.pending.goal).toBe('goal B');
  }, 30000);

  it('9. STOP after commit and before runReview spawns no codex', async () => {
    expect((await expand('goal A')).code).toBe(0);
    sol.bindActivation(tmp, { sessionId: SID, taskInstanceId: 'T1' });
    sidecar({ taskInstanceId: 'T1', ownerControl: { kind: 'stop', sessionId: SID } });
    const log = path.join(tmp, 'codex.log');
    process.env.FAKE_CODEX_LOG = log;
    const r = await sol.runReview({ projectRoot: tmp, sessionId: SID, phase: 'plan', planText: 'plan v1' });
    expect(r.status).toBe('cancelled');
    expect(fs.existsSync(log)).toBe(false);
  }, 30000);
});
