import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';

import { registerCrashCapture, readCrashReports } from '../../../src/core/observability/emit/crash.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const crashModule = path.join(repoRoot, 'src/core/observability/emit/crash.js');

const tmpRoots = [];
const captures = [];

function tmp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-crash-'));
  tmpRoots.push(dir);
  return dir;
}

function capture(root, extra = {}) {
  const c = registerCrashCapture({ root, writerId: 'writer-test', bootId: 'boot-test', ...extra });
  captures.push(c);
  return c;
}

afterEach(() => {
  while (captures.length) {
    try { captures.pop().dispose(); } catch {}
  }
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function crashFiles(dir) {
  try {
    return fs.readdirSync(dir).filter((n) => n.startsWith('crash-') && n.endsWith('.json')).sort();
  } catch {
    return [];
  }
}

const ERROR_FIELD_DENYLIST = [
  'stack', 'stack_trace', 'traceback', 'path', 'file_path', 'filepath',
  'abs_path', 'cwd', 'home', 'home_dir', 'hostname', 'host', 'env',
  'argv', 'command', 'message', 'error_detail',
];

function assertPayloadClean(record) {
  expect(record.semantic_name).toBe('telemetry.crashed');
  expect(record.record_type).toBe('fact');
  expect(record.schema_version).toBe(SCHEMA_VERSION);
  expect(record.boot_id).toBe('boot-test');
  expect(record.writer_id).toBe('writer-test');
  expect(typeof record.wall_time_utc).toBe('string');
  expect(Number.isNaN(Date.parse(record.wall_time_utc))).toBe(false);
  expect(record.privacy_class).toBe('private');
  expect(record.redaction_version).toBeTruthy();
  const payload = record.payload;
  expect(payload && typeof payload === 'object').toBe(true);
  expect(Array.isArray(payload.codes)).toBe(true);
  expect(payload.codes.length).toBeGreaterThan(0);
  expect(typeof payload.digest).toBe('string');
  expect(payload.digest.startsWith('sha256:')).toBe(true);
  // No raw paths/args/stacks — deny-list keys absent, digest is hashed only.
  for (const key of ERROR_FIELD_DENYLIST) {
    expect(payload[key], `payload.${key} must be absent`).toBeUndefined();
  }
}

function childArgs(root, code) {
  const script =
    `const { registerCrashCapture } = await import(${JSON.stringify(crashModule)});\n` +
    `registerCrashCapture(${JSON.stringify({ root, writerId: 'w', bootId: 'b' })});\n` +
    code;
  return ['--input-type=module', '-e', script];
}

describe('crash capture — bounded crashes/ + signal handlers', () => {
  it('injected uncaught error writes one valid crash JSON record', () => {
    const root = tmp();
    const c = capture(root);
    expect(c.ok).toBe(true);

    c._onError(new Error('x'), 'uncaught_exception');

    const dir = path.join(root, 'crashes');
    const files = crashFiles(dir);
    expect(files).toEqual(['crash-boot-test-1.json']);
    const record = JSON.parse(fs.readFileSync(path.join(dir, files[0]), 'utf8'));
    assertPayloadClean(record);
    expect(record.payload.error_kind).toBe('Error');
    expect(record.payload.codes).toContain('UNCAUGHT_EXCEPTION');
  });

  it('rejects a thrown non-Error reason without leaking its content', () => {
    const root = tmp();
    const c = capture(root);
    c._onError('a secret string /tmp/leak', 'unhandled_rejection');
    const dir = path.join(root, 'crashes');
    const files = crashFiles(dir);
    expect(files.length).toBe(1);
    const raw = fs.readFileSync(path.join(dir, files[0]), 'utf8');
    const record = JSON.parse(raw);
    assertPayloadClean(record);
    expect(raw.includes('a secret string')).toBe(false);
    expect(raw.includes('/tmp/leak')).toBe(false);
    expect(record.payload.error_kind).toBe('non_error');
    expect(record.payload.codes).toContain('UNHANDLED_REJECTION');
  });

  it('keeps only the 10 newest crash files (FIFO)', () => {
    const root = tmp();
    const c = capture(root);
    for (let i = 0; i < 12; i += 1) c._onError(new Error(`e${i}`), 'uncaught_exception');
    const files = crashFiles(path.join(root, 'crashes'));
    expect(files.length).toBe(10);
    // FIFO: seq 1 and 2 evicted, 3..12 retained.
    expect(files).toEqual(
      [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((n) => `crash-boot-test-${n}.json`).sort(),
    );
    expect(fs.existsSync(path.join(root, 'crashes', 'crash-boot-test-1.json'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'crashes', 'crash-boot-test-2.json'))).toBe(false);
  });

  it('unwritable root → {ok:false, io_*}, handler installed but silent, never throws', () => {
    // A regular file occupying the root path makes crashes/ un-creatable for
    // every uid — chmod tricks are uid-0 sensitive, EEXIST is not.
    const parent = tmp();
    const fileRoot = path.join(parent, 'occupied');
    fs.writeFileSync(fileRoot, 'x');
    const c = capture(fileRoot);
    try {
      expect(c.ok).toBe(false);
      expect(c.reason).toMatch(/^io_/);
      expect(c._onError(new Error('x'), 'uncaught_exception')).toBeUndefined();
      expect(crashFiles(path.join(fileRoot, 'crashes'))).toEqual([]);
      expect(process.listenerCount('uncaughtException')).toBeGreaterThan(0);
    } finally {
      c.dispose();
    }
  });

  it('readCrashReports: 2 valid + 1 corrupt → crashes=2, corrupt=1', () => {
    const root = tmp();
    const c = capture(root);
    c._onError(new Error('a'), 'uncaught_exception');
    c._onError(new Error('b'), 'uncaught_exception');
    c.dispose();
    fs.writeFileSync(path.join(root, 'crashes', 'crash-boot-test-9.json'), '{not json');
    // A foreign file must not be counted at all.
    fs.writeFileSync(path.join(root, 'crashes', 'unrelated.json'), '{}');

    const res = readCrashReports(root);
    expect(res.ok).toBe(true);
    expect(res.crashes.length).toBe(2);
    expect(res.crashes.every((r) => r.semantic_name === 'telemetry.crashed')).toBe(true);
    expect(res.coverage).toEqual({ files: 3, parsed: 2, corrupt: 1, expired: 0 });
  });

  it('readCrashReports on missing crashes/ dir → empty coverage', () => {
    const root = tmp();
    const res = readCrashReports(root);
    expect(res).toEqual({
      ok: true,
      crashes: [],
      coverage: { files: 0, parsed: 0, corrupt: 0, expired: 0 },
    });
  });

  it('dispose() removes handlers and restores listener counts', () => {
    const before = {
      ue: process.listenerCount('uncaughtException'),
      ur: process.listenerCount('unhandledRejection'),
      si: process.listenerCount('SIGINT'),
      st: process.listenerCount('SIGTERM'),
    };
    const c = capture(tmp());
    expect(process.listenerCount('uncaughtException')).toBe(before.ue + 1);
    expect(process.listenerCount('unhandledRejection')).toBe(before.ur + 1);
    expect(process.listenerCount('SIGINT')).toBe(before.si + 1);
    expect(process.listenerCount('SIGTERM')).toBe(before.st + 1);
    c.dispose();
    expect(process.listenerCount('uncaughtException')).toBe(before.ue);
    expect(process.listenerCount('unhandledRejection')).toBe(before.ur);
    expect(process.listenerCount('SIGINT')).toBe(before.si);
    expect(process.listenerCount('SIGTERM')).toBe(before.st);
    // Idempotent dispose.
    c.dispose();
    expect(process.listenerCount('uncaughtException')).toBe(before.ue);
  });

  it('injected wall clock is honoured (now returns epoch ms)', () => {
    const root = tmp();
    const c = capture(root, { now: () => 1_700_000_000_000 });
    c._onError(new Error('x'), 'uncaught_exception');
    const [file] = crashFiles(path.join(root, 'crashes'));
    const record = JSON.parse(fs.readFileSync(path.join(root, 'crashes', file), 'utf8'));
    expect(record.wall_time_utc).toBe(new Date(1_700_000_000_000).toISOString());
  });
});

describe('crash capture — signal/error semantics preserved (subprocess)', () => {
  it('SIGTERM: record written, process dies by SIGTERM (re-emit preserved)', async () => {
    const root = tmp();
    const child = spawn(process.execPath, childArgs(root, 'setInterval(() => {}, 1e6);\n'), {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    child.kill('SIGTERM');
    const [code, signal] = await once(child, 'exit');
    expect(signal).toBe('SIGTERM');
    expect(code).toBeNull();

    const files = crashFiles(path.join(root, 'crashes'));
    expect(files.length).toBe(1);
    const record = JSON.parse(fs.readFileSync(path.join(root, 'crashes', files[0]), 'utf8'));
    expect(record.semantic_name).toBe('telemetry.crashed');
    expect(record.payload.signal).toBe('SIGTERM');
    expect(record.payload.codes).toContain('SIGTERM');
    expect(record.payload.exit_code).toBe(143);
  }, 15000);

  it('uncaughtException: record written AND Node default fatal print+exit preserved', async () => {
    const root = tmp();
    const child = spawn(
      process.execPath,
      childArgs(root, 'throw new Error("fatal-boom");\n'),
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const [code, signal] = await once(child, 'exit');
    expect(code).toBe(1);
    expect(signal).toBeNull();
    expect(stderr).toContain('fatal-boom');

    const files = crashFiles(path.join(root, 'crashes'));
    expect(files.length).toBe(1);
    const record = JSON.parse(fs.readFileSync(path.join(root, 'crashes', files[0]), 'utf8'));
    expect(record.payload.error_kind).toBe('Error');
    expect(record.payload.codes).toContain('UNCAUGHT_EXCEPTION');
    expect(stderr).not.toContain('sha256:');
  }, 15000);

  it('SIGINT with a surviving delegate listener → delegate runs, no re-kill', async () => {
    const root = tmp();
    const code =
      'process.on("SIGINT", () => { console.log("DELEGATE_RAN"); process.exit(42); });\n' +
      'setInterval(() => {}, 1e6);\n';
    const child = spawn(process.execPath, childArgs(root, code), { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    child.stdout.on('data', (d) => { stdout += d; });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    child.kill('SIGINT');
    const [exitCode, signal] = await once(child, 'exit');
    expect(signal).toBeNull();
    expect(exitCode).toBe(42);
    expect(stdout).toContain('DELEGATE_RAN');
    // Crash was still recorded once by our handler.
    const files = crashFiles(path.join(root, 'crashes'));
    expect(files.length).toBe(1);
  }, 15000);
});

describe('crash capture — regression: fatal path + double registration', () => {
  it('fatal stderr failure still exits (unconditional process.exit — STILL ALIVE regression)', async () => {
    const root = tmp();
    const code =
      'process.stderr.write = () => { throw new Error("dead stderr"); };\n' +
      'setInterval(() => {}, 1e6);\n' +
      'setTimeout(() => { throw new Error("boom"); }, 50);\n';
    const child = spawn(process.execPath, childArgs(root, code), { stdio: ['ignore', 'pipe', 'pipe'] });
    const [code2, signal] = await Promise.race([
      once(child, 'exit'),
      new Promise((_, reject) => setTimeout(() => { child.kill('SIGKILL'); reject(new Error('STILL ALIVE')); }, 8000)),
    ]);
    expect(signal).toBeNull();
    expect(code2).toBe(1);
  }, 15000);

  it('double registration: fatal signal still kills the process (mutual-defer regression)', async () => {
    const root = tmp();
    const code =
      `registerCrashCapture(${JSON.stringify({ root, writerId: 'w2', bootId: 'b' })});\n` +
      'setInterval(() => {}, 1e6);\n';
    const child = spawn(process.execPath, childArgs(root, code), { stdio: ['ignore', 'pipe', 'pipe'] });
    await new Promise((resolve) => setTimeout(resolve, 1200));
    child.kill('SIGTERM');
    const [code2, signal] = await Promise.race([
      once(child, 'exit'),
      new Promise((_, reject) => setTimeout(() => { child.kill('SIGKILL'); reject(new Error('STILL ALIVE — mutual defer')); }, 8000)),
    ]);
    expect(signal).toBe('SIGTERM');
    expect(code2).toBeNull();
    // Two registrations on the same root+bootId wrote distinct files —
    // the shared seq counter prevents `crash-b-1.json` overwrite.
    expect(crashFiles(path.join(root, 'crashes'))).toEqual(['crash-b-1.json', 'crash-b-2.json']);
  }, 15000);

  it('double registration: uncaught exception still exits 1 with fatal print', async () => {
    const root = tmp();
    const code =
      `registerCrashCapture(${JSON.stringify({ root, writerId: 'w2', bootId: 'b2' })});\n` +
      'setTimeout(() => { throw new Error("double-boom"); }, 50);\n';
    const child = spawn(process.execPath, childArgs(root, code), { stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const [code2, signal] = await Promise.race([
      once(child, 'exit'),
      new Promise((_, reject) => setTimeout(() => { child.kill('SIGKILL'); reject(new Error('STILL ALIVE')); }, 8000)),
    ]);
    expect(signal).toBeNull();
    expect(code2).toBe(1);
    expect(stderr).toContain('double-boom');
    // Distinct roots were captured in both crash dirs.
    const files = crashFiles(path.join(root, 'crashes'));
    expect(files.length).toBeGreaterThanOrEqual(1);
  }, 15000);
});

describe('readCrashReports ordering', () => {
  it('newest-first by mtime with numeric seq tiebreak (10 sorts after 9)', () => {
    const root = tmp();
    const dir = path.join(root, 'crashes');
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date(Date.now() - 24 * 60 * 60 * 1000); // inside CRASH_EXPIRY_MS regardless of today's date
    for (const seq of [9, 10, 2]) {
      const f = path.join(dir, `crash-b-${seq}.json`);
      fs.writeFileSync(f, JSON.stringify({ semantic_name: 'telemetry.crashed', seq }) + '\n');
      fs.utimesSync(f, stamp, stamp);
    }
    const res = readCrashReports(root);
    expect(res.ok).toBe(true);
    // Same mtime → numeric seq desc: 10, 9, 2 (lexical order would give 10, 2, 9).
    expect(res.crashes.map((r) => r.seq)).toEqual([10, 9, 2]);
  });
});
