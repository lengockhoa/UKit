import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { resolveSupportDir } from '../../../src/core/observability/support/paths.js';
import { projectSupport, invalidateSupportView } from '../../../src/core/observability/support/projector.js';
import { pruneSupportView } from '../../../src/core/observability/support/retention.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { REDACTION_VERSION } from '../../../src/core/observability/privacy/allowlist.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const leakCorpus = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'tests/fixtures/observability/leak-corpus.json'), 'utf8'),
);
const FORBIDDEN = leakCorpus.entries.flatMap((e) => e.forbidden);

const tmpRoots = [];

function tmp(prefix = 'ukit-sup-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

afterEach(() => {
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function fakeHome({ documents = true } = {}) {
  const homeDir = tmp('ukit-home-');
  if (documents) fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  return homeDir;
}

function supportDirOf(homeDir) {
  return path.join(homeDir, 'Documents', 'UKit Support');
}

function projDirOf(homeDir, key = 'unknown') {
  const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
  return path.join(supportDirOf(homeDir), `proj-${hash}`);
}

// Keep ordinary records fresh without changing production retention or event ordering.
const traceEpoch = Date.now() - 60_000;
const traceTime = (offsetMs = 0) => new Date(traceEpoch + offsetMs).toISOString();
let seq = 0;
function rec(overrides = {}) {
  seq += 1;
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${seq}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-A',
    span_id: `span-${seq}`,
    parent_span_id: null,
    execution_id: 'exec-A',
    session_id: 'session-A',
    project_ref: 'project-raw-A',
    boot_id: 'boot-A',
    writer_id: 'writer-A',
    sequence: seq,
    wall_time_utc: traceTime(10),
    monotonic_ns: seq * 1_000_000,
    importance: 'normal',
    privacy_class: 'internal',
    redaction_version: REDACTION_VERSION,
    payload: { operation: 'task' },
    ...overrides,
  };
}

function failedTrace(traceId, projectRef = 'project-raw-A') {
  const start = rec({
    semantic_name: 'execution.started',
    trace_id: traceId,
    span_id: `${traceId}-s1`,
    project_ref: projectRef,
    wall_time_utc: traceTime(1000),
    monotonic_ns: 1_000_000,
  });
  const end = rec({
    semantic_name: 'execution.failed',
    trace_id: traceId,
    span_id: `${traceId}-s1`,
    project_ref: projectRef,
    importance: 'critical',
    wall_time_utc: traceTime(2000),
    monotonic_ns: 2_000_000,
    payload: { operation: 'task', status: 'failed', error_code: 'MODEL_ERROR', duration_ms: 900 },
  });
  return [start, end];
}

function cleanTrace(traceId, projectRef = 'project-raw-A') {
  const start = rec({
    semantic_name: 'execution.started',
    trace_id: traceId,
    span_id: `${traceId}-s1`,
    project_ref: projectRef,
    wall_time_utc: traceTime(3000),
    monotonic_ns: 3_000_000,
  });
  const end = rec({
    semantic_name: 'execution.completed',
    trace_id: traceId,
    span_id: `${traceId}-s1`,
    project_ref: projectRef,
    wall_time_utc: traceTime(4000),
    monotonic_ns: 4_000_000,
    payload: { operation: 'task', status: 'completed', duration_ms: 120 },
  });
  return [start, end];
}

function enabledOpts(homeDir, extra = {}) {
  return {
    homeDir,
    env: {},
    platform: 'linux',
    config: { observability: { stage: 'default' } },
    ...extra,
  };
}

function allFileBytes(dir) {
  const chunks = [];
  for (const name of fs.readdirSync(dir).sort()) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isFile()) chunks.push(fs.readFileSync(p));
  }
  return Buffer.concat(chunks);
}

function totalBytes(dir) {
  let total = 0;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isFile()) total += fs.statSync(p).size;
  }
  return total;
}

describe('resolveSupportDir — OS-native Documents resolution', () => {
  it('resolves ~/Documents/UKit Support on linux without XDG', async () => {
    const homeDir = fakeHome();
    const res = await resolveSupportDir({ homeDir, env: {}, platform: 'linux' });
    expect(res.ok).toBe(true);
    expect(res.dir).toBe(supportDirOf(homeDir));
  });

  it('prefers XDG_DOCUMENTS_DIR when set', async () => {
    const homeDir = fakeHome();
    const xdg = path.join(tmp('ukit-xdg-'), 'Docs');
    fs.mkdirSync(xdg, { recursive: true });
    const res = await resolveSupportDir({
      homeDir,
      env: { XDG_DOCUMENTS_DIR: xdg },
      platform: 'linux',
    });
    expect(res.ok).toBe(true);
    expect(res.dir).toBe(path.join(xdg, 'UKit Support'));
  });

  it('resolves under USERPROFILE on win32 with win32 join semantics', async () => {
    // On POSIX hosts the win32-joined path cannot stat, which proves the
    // injected platform — not the host — drives separator choice: a posix
    // join of the same profile WOULD resolve here.
    const profile = tmp('ukit-prof-');
    fs.mkdirSync(path.join(profile, 'Documents'), { recursive: true });
    const res = await resolveSupportDir({
      homeDir: '/nonexistent-home',
      env: { USERPROFILE: profile },
      platform: 'win32',
    });
    if (res.ok) {
      // real win32 host: profile resolved through win32 semantics
      expect(res.dir).toBe(path.win32.join(profile, 'Documents', 'UKit Support'));
    } else {
      expect(res.reason).toBe('documents_not_found');
    }
  });

  it('returns explicit unresolved state when Documents is absent — never assumes ~/Documents', async () => {
    const homeDir = fakeHome({ documents: false });
    const res = await resolveSupportDir({ homeDir, env: {}, platform: 'linux' });
    expect(res.ok).toBe(false);
    expect(typeof res.reason).toBe('string');
    expect(res.reason).toMatch(/^documents_/);
  });

  it('returns unresolved when no home and no env candidates exist', async () => {
    const res = await resolveSupportDir({ homeDir: null, env: {}, platform: 'linux' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_home');
  });

  it('returns typed reason when Documents exists but is not a directory', async () => {
    const homeDir = fakeHome({ documents: false });
    fs.writeFileSync(path.join(homeDir, 'Documents'), 'not a dir');
    const res = await resolveSupportDir({ homeDir, env: {}, platform: 'linux' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('documents_not_directory');
  });
});

describe('projectSupport — happy projection', () => {
  it('writes README/SUMMARY/manifest/digest/records atomically under cap with failure promoted', async () => {
    const homeDir = fakeHome();
    const records = [...failedTrace('trace-fail-1'), ...cleanTrace('trace-ok-1')];
    const res = await projectSupport({ records }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    expect(res.bytes).toBeGreaterThan(0);

    const dir = projDirOf(homeDir);
    const names = fs.readdirSync(dir);
    expect(names).toContain('README.md');
    expect(names).toContain('SUMMARY.md');
    expect(names).toContain('manifest.json');
    expect(names).toContain('records.jsonl');
    expect(names.some((n) => /^digest-[0-9a-f]{16}\.md$/.test(n))).toBe(true);
    // atomic temp-rename: no leftover temp files
    expect(names.some((n) => n.includes('.tmp-'))).toBe(false);

    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.redaction_version).toBe(REDACTION_VERSION);
    expect(typeof manifest.generated_at).toBe('string');
    expect(manifest.project_ref_pseudonym).toMatch(/^proj-[0-9a-f]{16}$/);
    expect(manifest.coverage).toBeTruthy();
    expect(manifest.caps).toBeTruthy();
    expect(manifest.files['records.jsonl'].sha256).toMatch(/^sha256:/);

    const summary = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8');
    expect(summary).toContain('lag');
    expect(summary).toContain('generated_at');

    // failure promotion: the failing trace's digest exists and is listed
    const digestNames = names.filter((n) => n.startsWith('digest-'));
    const digests = digestNames.map((n) => fs.readFileSync(path.join(dir, n), 'utf8'));
    expect(digests.some((d) => d.includes('failed'))).toBe(true);

    // bundle-local pseudonyms: no raw IDs anywhere in written bytes
    const bytes = allFileBytes(dir);
    for (const raw of ['trace-fail-1', 'trace-ok-1', 'project-raw-A', 'exec-A', 'session-A', 'boot-A', 'writer-A']) {
      expect(bytes.includes(raw), `raw id leaked: ${raw}`).toBe(false);
    }
    expect(totalBytes(dir)).toBeLessThanOrEqual(8 * 1024 * 1024);
  });
});

describe('projectSupport — byte-level leak scan', () => {
  it('writes zero forbidden strings, zero raw absolute paths, zero prompt/tee/feedback content', async () => {
    const homeDir = fakeHome();
    const hostile = [
      // forbidden content inside an allowlisted field → support gate must reject
      rec({ payload: { operation: 'task', error_code: 'sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' } }),
      rec({ payload: { operation: 'task', error_code: '/Users/khoa/secret/file.txt' } }),
      // denied content fields → never reach the view at all
      rec({ payload: { operation: 'task', prompt: 'raw prompt body', feedback: 'user said secret' } }),
      ...failedTrace('trace-fail-2'),
    ];
    const res = await projectSupport({ records: hostile }, enabledOpts(homeDir));
    expect(res.status).toBe('written');

    const dir = projDirOf(homeDir);
    const bytes = allFileBytes(dir);
    for (const needle of FORBIDDEN) {
      expect(bytes.includes(needle), `forbidden string leaked: ${JSON.stringify(needle)}`).toBe(false);
    }
    // zero raw absolute paths from the canonical store
    expect(bytes.includes('/Users/')).toBe(false);
    expect(bytes.includes(homeDir)).toBe(false);
    expect(bytes.includes('C:\\')).toBe(false);
    // zero prompt/tee/feedback content
    expect(bytes.includes('raw prompt body')).toBe(false);
    expect(bytes.includes('user said secret')).toBe(false);

    // rejected records are counted, never echoed
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.coverage.rejected_records).toBeGreaterThanOrEqual(3);
    expect(bytes.includes('sk-proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789')).toBe(false);
  });
});

describe('projectSupport — Documents absent/unwritable', () => {
  it('degrades with typed reason and writes nothing to a fallback location', async () => {
    const homeDir = fakeHome({ documents: false });
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(res.status).toBe('degraded');
    expect(typeof res.reason).toBe('string');
    // no leakier-path fallback: nothing created anywhere under the fake home
    expect(fs.readdirSync(homeDir)).toEqual([]);
  });

  it('degrades when Documents exists but is not a directory', async () => {
    const homeDir = fakeHome({ documents: false });
    fs.writeFileSync(path.join(homeDir, 'Documents'), 'occupied');
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(res.status).toBe('degraded');
    expect(res.reason).toBe('documents_not_directory');
  });
});

describe('projectSupport — symlink/foreign content at target', () => {
  it('never traverses a symlinked support dir; typed skip; link survives', async () => {
    const homeDir = fakeHome();
    const elsewhere = tmp('ukit-elsewhere-');
    const link = supportDirOf(homeDir);
    fs.symlinkSync(elsewhere, link);
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(res.status).toBe('skipped');
    expect(res.reason).toBe('support_path_symlink');
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readdirSync(elsewhere)).toEqual([]);
  });

  it('never overwrites or deletes foreign files; user-owned contents survive', async () => {
    const homeDir = fakeHome();
    const dir = projDirOf(homeDir);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'README.md'), 'MY OWN NOTES — do not touch');
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'user file');
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    // required file blocked → degraded, but foreign content survives byte-identical
    expect(res.status).toBe('degraded');
    expect(res.reason).toBe('required_file_blocked');
    expect(fs.readFileSync(path.join(dir, 'README.md'), 'utf8')).toBe('MY OWN NOTES — do not touch');
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('user file');
  });

  it('never writes through a symlinked file inside the support dir', async () => {
    const homeDir = fakeHome();
    const dir = projDirOf(homeDir);
    fs.mkdirSync(dir, { recursive: true });
    const victim = path.join(tmp('ukit-victim-'), 'victim.txt');
    fs.writeFileSync(victim, 'precious');
    fs.symlinkSync(victim, path.join(dir, 'SUMMARY.md'));
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(res.status).toBe('degraded');
    expect(fs.readFileSync(victim, 'utf8')).toBe('precious');
    expect(fs.lstatSync(path.join(dir, 'SUMMARY.md')).isSymbolicLink()).toBe(true);
  });
});

describe('projectSupport — rename / same basename / cap', () => {
  it('opaque per-project refs produce distinct bundle-local pseudonyms', async () => {
    const homeDir = fakeHome();
    const a = await projectSupport(
      { records: cleanTrace('t1', 'project-alpha'), project_ref: 'project-alpha' },
      enabledOpts(homeDir),
    );
    const m1 = JSON.parse(fs.readFileSync(path.join(projDirOf(homeDir), 'manifest.json'), 'utf8'));
    const b = await projectSupport(
      { records: cleanTrace('t2', 'project-beta'), project_ref: 'project-beta' },
      enabledOpts(homeDir),
    );
    const m2 = JSON.parse(fs.readFileSync(path.join(projDirOf(homeDir), 'manifest.json'), 'utf8'));
    expect(a.status).toBe('written');
    expect(b.status).toBe('written');
    expect(m1.project_ref_pseudonym).not.toBe(m2.project_ref_pseudonym);
    expect(m2.project_ref_pseudonym).toMatch(/^proj-[0-9a-f]{16}$/);
  });

  it('cap/age eviction keeps important errors ahead of noisy traces; lag declared', async () => {
    const homeDir = fakeHome();
    const records = [
      ...failedTrace('trace-important-fail'),
      ...cleanTrace('trace-noise-1'),
      ...cleanTrace('trace-noise-2'),
      ...cleanTrace('trace-noise-3'),
    ];
    const res = await projectSupport(
      { records },
      enabledOpts(homeDir, { caps: { maxDigests: 1, maxBytes: 64 * 1024 } }),
    );
    expect(res.status).toBe('written');
    const dir = projDirOf(homeDir);
    const digests = fs.readdirSync(dir).filter((n) => n.startsWith('digest-'));
    expect(digests.length).toBe(1);
    const digest = fs.readFileSync(path.join(dir, digests[0]), 'utf8');
    expect(digest).toContain('failed');
    expect(totalBytes(dir)).toBeLessThanOrEqual(64 * 1024);
    const summary = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8');
    expect(summary).toMatch(/lag/);
  });

  it('age cap expires old records and declares them in coverage', async () => {
    const homeDir = fakeHome();
    const old = rec({
      trace_id: 'trace-old',
      wall_time_utc: '2020-01-01T00:00:00.000Z',
    });
    const res = await projectSupport(
      { records: [old, ...cleanTrace('trace-new')] },
      enabledOpts(homeDir, { caps: { maxAgeMs: 24 * 60 * 60 * 1000 } }),
    );
    expect(res.status).toBe('written');
    const manifest = JSON.parse(
      fs.readFileSync(path.join(projDirOf(homeDir), 'manifest.json'), 'utf8'),
    );
    expect(manifest.coverage.expired_records).toBeGreaterThanOrEqual(1);
  });
});

describe('projectSupport — opt-out, invalidation, user deletion', () => {
  it('stage off ⇒ no projection, nothing written', async () => {
    const homeDir = fakeHome();
    const res = await projectSupport(
      { records: cleanTrace('t') },
      enabledOpts(homeDir, { config: { observability: { stage: 'off' } } }),
    );
    expect(res.status).toBe('skipped');
    expect(res.reason).toBe('stage_off');
    expect(fs.existsSync(supportDirOf(homeDir))).toBe(false);
  });

  it('support material is invalidated when REDACTION_VERSION bumps', async () => {
    const homeDir = fakeHome();
    await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    const dir = projDirOf(homeDir);
    const manifestPath = path.join(dir, 'manifest.json');
    const stale = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    stale.redaction_version = 'df-redact-1';
    fs.writeFileSync(manifestPath, JSON.stringify(stale));
    const res = await projectSupport({ records: cleanTrace('t2') }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(manifest.redaction_version).toBe(REDACTION_VERSION);
  });

  it('user deletes the folder → next projection recreates it cleanly', async () => {
    const homeDir = fakeHome();
    await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    fs.rmSync(supportDirOf(homeDir), { recursive: true, force: true });
    const res = await projectSupport({ records: cleanTrace('t2') }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    expect(fs.existsSync(path.join(projDirOf(homeDir), 'manifest.json'))).toBe(true);
  });
});

describe('pruneSupportView — support-view retention (separate from canonical)', () => {
  it('removes owned files past age cap and enforces byte cap, keeping core files', async () => {
    const homeDir = fakeHome();
    await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    const dir = projDirOf(homeDir);
    const digest = fs.readdirSync(dir).find((n) => n.startsWith('digest-'));
    // age the digest beyond the cap
    const old = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000);
    fs.utimesSync(path.join(dir, digest), old, old);
    const res = await pruneSupportView(dir, { maxAgeMs: 30 * 24 * 60 * 60 * 1000 });
    expect(res.removed).toContain(digest);
    expect(fs.existsSync(path.join(dir, digest))).toBe(false);
    // core files survive
    expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
    expect(fs.existsSync(path.join(dir, 'README.md'))).toBe(true);
  });

  it('never touches foreign files during pruning', async () => {
    const dir = tmp('ukit-supdir-');
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({
      generated_at: traceTime(),
      redaction_version: REDACTION_VERSION,
      files: { 'records.jsonl': { sha256: 'sha256:x', bytes: 5 } },
    }));
    fs.writeFileSync(path.join(dir, 'records.jsonl'), 'x'.repeat(5));
    fs.writeFileSync(path.join(dir, 'user-notes.txt'), 'mine');
    const res = await pruneSupportView(dir, { maxBytes: 1 });
    expect(fs.readFileSync(path.join(dir, 'user-notes.txt'), 'utf8')).toBe('mine');
    expect(res.removed).toContain('records.jsonl');
  });
});

describe('TASK-001 — host-path semantics for injected platform', () => {
  it('win32 injected on a POSIX host joins with win32 separators (cwd trick)', async () => {
    if (process.platform === 'win32') return; // host trick is POSIX-only
    // Create a directory literally named `C:\Users\A\Documents` and resolve
    // a relative `C:\Users\A` profile against it — on POSIX the backslashes
    // are plain filename chars, so a successful stat can ONLY happen if the
    // candidate was joined with win32 semantics as one opaque component.
    const base = tmp('ukit-win-');
    fs.mkdirSync(path.join(base, 'C:\\Users\\A\\Documents'), { recursive: true });
    const prevCwd = process.cwd();
    process.chdir(base);
    try {
      const res = await resolveSupportDir({
        homeDir: null,
        env: { USERPROFILE: 'C:\\Users\\A' },
        platform: 'win32',
      });
      expect(res.ok).toBe(true);
      expect(res.dir).toBe(path.win32.join('C:\\Users\\A', 'Documents', 'UKit Support'));
      expect(res.dir).toContain('\\');
      expect(res.dir).not.toContain('/');
    } finally {
      process.chdir(prevCwd);
    }
  });

  it('win32 injected falls back to homeDir with win32 semantics — posix-shaped home is not joined posix-style', async () => {
    const homeDir = fakeHome(); // posix tmp with Documents/ present
    const res = await resolveSupportDir({ homeDir, env: {}, platform: 'win32' });
    if (process.platform === 'win32') {
      expect(res.ok).toBe(true);
      expect(res.dir).toBe(path.win32.join(homeDir, 'Documents', 'UKit Support'));
    } else {
      // win32.join produces `tmp\Documents` — unresolvable on POSIX → typed
      // miss, proving posix separators were not used.
      expect(res.ok).toBe(false);
      expect(res.reason).toBe('documents_not_found');
    }
  });

  it('linux/darwin keep posix semantics and typed reasons unchanged', async () => {
    const homeDir = fakeHome();
    for (const platform of ['linux', 'darwin']) {
      const res = await resolveSupportDir({ homeDir, env: {}, platform });
      expect(res.ok).toBe(true);
      expect(res.dir).toBe(supportDirOf(homeDir));
      expect(res.dir).not.toContain('\\');
    }
    const miss = await resolveSupportDir({ homeDir: null, env: {}, platform: 'linux' });
    expect(miss).toEqual({ ok: false, reason: 'no_home' });
  });
});

describe('TASK-001 — per-project proj-<sha> layout', () => {
  it('two projectKeys project into two separate proj-* dirs, both written', async () => {
    const homeDir = fakeHome();
    const a = await projectSupport(
      { records: cleanTrace('t1') },
      enabledOpts(homeDir, { projectKey: 'key-alpha' }),
    );
    const b = await projectSupport(
      { records: cleanTrace('t2') },
      enabledOpts(homeDir, { projectKey: 'key-beta' }),
    );
    expect(a.status).toBe('written');
    expect(b.status).toBe('written');
    const dirA = projDirOf(homeDir, 'key-alpha');
    const dirB = projDirOf(homeDir, 'key-beta');
    expect(dirA).not.toBe(dirB);
    for (const dir of [dirA, dirB]) {
      expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);
      expect(fs.existsSync(path.join(dir, 'README.md'))).toBe(true);
    }
    // neither projection leaked foreign content into the other's dir
    const foreign = fs.readdirSync(supportDirOf(homeDir)).filter((n) => !n.startsWith('proj-'));
    expect(foreign).toEqual([]);
  });

  it('identity is the key, never the pathname: same key + different roots → same dir; same basename + different keys → different dirs', async () => {
    const homeDir = fakeHome();
    await projectSupport(
      { records: cleanTrace('t1') },
      enabledOpts(homeDir, { projectKey: 'shared-key', projectRoot: '/alpha/repo' }),
    );
    await projectSupport(
      { records: cleanTrace('t2') },
      enabledOpts(homeDir, { projectKey: 'shared-key', projectRoot: '/beta/repo-renamed' }),
    );
    const shared = projDirOf(homeDir, 'shared-key');
    expect(fs.existsSync(path.join(shared, 'manifest.json'))).toBe(true);

    await projectSupport(
      { records: cleanTrace('t3') },
      enabledOpts(homeDir, { projectKey: 'key-one', projectRoot: '/x/samebase' }),
    );
    await projectSupport(
      { records: cleanTrace('t4') },
      enabledOpts(homeDir, { projectKey: 'key-two', projectRoot: '/y/samebase' }),
    );
    expect(fs.existsSync(projDirOf(homeDir, 'key-one'))).toBe(true);
    expect(fs.existsSync(projDirOf(homeDir, 'key-two'))).toBe(true);
  });

  it('no projectKey/project_key/projectRoot → proj-<sha256("unknown")> and project_id_source:unknown', async () => {
    const homeDir = fakeHome();
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    const dir = projDirOf(homeDir, 'unknown');
    expect(fs.existsSync(dir)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.project_id_source).toBe('unknown');
    expect(manifest.format).toBe('ukit-support/1');
  });

  it('manifest project_id_source is additive: project_key vs project_root', async () => {
    const homeDir = fakeHome();
    await projectSupport(
      { records: cleanTrace('t1') },
      enabledOpts(homeDir, { projectKey: 'from-option' }),
    );
    const m1 = JSON.parse(
      fs.readFileSync(path.join(projDirOf(homeDir, 'from-option'), 'manifest.json'), 'utf8'),
    );
    expect(m1.project_id_source).toBe('project_key');

    await projectSupport(
      { records: cleanTrace('t2') },
      enabledOpts(homeDir, { projectRoot: '/some/root' }),
    );
    const m2 = JSON.parse(
      fs.readFileSync(path.join(projDirOf(homeDir, '/some/root'), 'manifest.json'), 'utf8'),
    );
    expect(m2.project_id_source).toBe('project_root');
  });
});

describe('TASK-001 — stage-off invalidation + invalidateSupportView', () => {
  it('stage off after a written projection removes owned files, preserves foreign keep.txt', async () => {
    const homeDir = fakeHome();
    const first = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(first.status).toBe('written');
    const dir = projDirOf(homeDir);
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'user file — do not touch');

    const res = await projectSupport(
      { records: cleanTrace('t2') },
      enabledOpts(homeDir, { config: { observability: { stage: 'off' } } }),
    );
    expect(res.status).toBe('skipped');
    expect(res.reason).toBe('stage_off');
    expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(false);
    expect(fs.existsSync(path.join(dir, 'records.jsonl'))).toBe(false);
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('user file — do not touch');
  });

  it('invalidateSupportView on a foreign-only dir removes nothing', async () => {
    const dir = tmp('ukit-foreign-');
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'mine');
    fs.writeFileSync(path.join(dir, 'notes.md'), 'mine too');
    const res = await invalidateSupportView(dir);
    expect(res).toEqual({ ok: true, removed: [] });
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('mine');
    expect(fs.readFileSync(path.join(dir, 'notes.md'), 'utf8')).toBe('mine too');
  });

  it('invalidateSupportView on a missing dir succeeds without throwing', async () => {
    const res = await invalidateSupportView(path.join(tmp('ukit-gone-'), 'nope'));
    expect(res.ok).toBe(true);
    expect(res.removed).toEqual([]);
  });

  it('invalidateSupportView refuses a symlinked dir with typed reason; link survives', async () => {
    const real = tmp('ukit-real-');
    const link = path.join(tmp('ukit-linkbase-'), 'linkdir');
    fs.symlinkSync(real, link);
    const res = await invalidateSupportView(link);
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('unsupported_file_type');
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.existsSync(real)).toBe(true);
  });

  it('invalidateSupportView removes owned names incl. manifest-listed, spares foreign + symlinks', async () => {
    const homeDir = fakeHome();
    await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    const dir = projDirOf(homeDir);
    fs.writeFileSync(path.join(dir, 'keep.txt'), 'user');
    const victim = path.join(tmp('ukit-vic-'), 'v.txt');
    fs.writeFileSync(victim, 'precious');
    fs.rmSync(path.join(dir, 'SUMMARY.md'));
    fs.symlinkSync(victim, path.join(dir, 'SUMMARY.md'));
    const res = await invalidateSupportView(dir);
    expect(res.ok).toBe(true);
    expect(res.removed).toContain('manifest.json');
    expect(res.removed).toContain('records.jsonl');
    // symlinked SUMMARY.md is skipped, not followed
    expect(fs.lstatSync(path.join(dir, 'SUMMARY.md')).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(victim, 'utf8')).toBe('precious');
    expect(fs.readFileSync(path.join(dir, 'keep.txt'), 'utf8')).toBe('user');
  });
});
describe('TASK-011 — anomaly + crash surfacing in projection', () => {
  function retryStormTraceRecords(traceId, attempts = 4) {
    const records = [
      rec({
        semantic_name: 'execution.started',
        trace_id: traceId,
        span_id: `${traceId}-root`,
        monotonic_ns: 1_000_000,
        payload: { operation: 'task' },
      }),
      rec({
        semantic_name: 'execution.completed',
        trace_id: traceId,
        span_id: `${traceId}-root`,
        monotonic_ns: 200_000_000,
        payload: { operation: 'task', status: 'completed', duration_ms: 199 },
      }),
    ];
    for (let i = 1; i <= attempts; i += 1) {
      records.push(
        rec({
          semantic_name: 'model.started',
          trace_id: traceId,
          span_id: `${traceId}-m${i}`,
          parent_span_id: `${traceId}-root`,
          monotonic_ns: i * 10_000_000,
          payload: { operation: 'chat', attempt_index: i },
        }),
        rec({
          semantic_name: 'model.completed',
          trace_id: traceId,
          span_id: `${traceId}-m${i}`,
          parent_span_id: `${traceId}-root`,
          monotonic_ns: i * 10_000_000 + 5_000_000,
          payload: { operation: 'chat', attempt_index: i, duration_ms: 5 },
        }),
      );
    }
    return records;
  }

  function writeCrashFile(root, name, bootId = 'boot-test') {
    const dir = path.join(root, 'crashes');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, name),
      JSON.stringify({
        schema_version: SCHEMA_VERSION,
        record_type: 'fact',
        semantic_name: 'telemetry.crashed',
        record_id: `rec-crash-${name}`,
        boot_id: bootId,
        writer_id: 'writer-test',
        sequence: 1,
        wall_time_utc: traceTime(),
        importance: 'critical',
        privacy_class: 'private',
        payload: { codes: ['uncaughtException'], digest: 'sha256:abc123' },
      }),
    );
  }

  it('SUMMARY.md carries an anomalies section with detected anomaly lines and crash_count; manifest covers both', async () => {
    const homeDir = fakeHome();
    // Real layout: <observability>/segments beside <observability>/crashes.
    const obsRoot = tmp('ukit-store-');
    const storeRoot = path.join(obsRoot, 'segments');

    // Seed the canonical segment store: one clean trace + one retry-storm trace.
    for (const r of [...cleanTrace('trace-ok-seg'), ...retryStormTraceRecords('trace-storm-seg')]) {
      const written = await appendRecord(storeRoot, r);
      expect(written.ok).toBe(true);
    }

    // Seed two crash reports beside the segment root, where crash capture writes them.
    writeCrashFile(obsRoot, 'crash-boot-test-1.json');
    writeCrashFile(obsRoot, 'crash-boot-test-2.json');

    const res = await projectSupport({ root: storeRoot }, enabledOpts(homeDir));
    expect(res.status).toBe('written');

    const dir = projDirOf(homeDir);
    const summary = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));

    // crash_count surfaces the parsed crash reports on this root.
    expect(summary).toMatch(/^crash_count: 2$/m);
    expect(manifest.coverage.crash_count).toBe(2);

    // Anomalies section: detected anomaly promoted with its kind + trace ref.
    expect(summary).toContain('## anomalies');
    const section = summary.split('## anomalies')[1].split('##')[0];
    expect(section).toContain('anomaly:retry-storm');
    // no raw trace id leaks — the line references the written digest name
    expect(section).not.toContain('trace-storm-seg');
    expect(manifest.coverage.anomalies_detected).toBe(1);
  });

  it('clean corpus with no crashes prints `none` and counts zero honestly', async () => {
    const homeDir = fakeHome();
    const storeRoot = tmp('ukit-store-clean-');
    for (const r of cleanTrace('trace-clean-seg')) {
      expect((await appendRecord(storeRoot, r)).ok).toBe(true);
    }
    const res = await projectSupport({ root: storeRoot }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    const dir = projDirOf(homeDir);
    const summary = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(summary).toContain('## anomalies\n- none');
    expect(summary).toMatch(/^crash_count: 0$/m);
    expect(manifest.coverage.crash_count).toBe(0);
    expect(manifest.coverage.anomalies_detected).toBe(0);
  });

  it('projection without a canonical root reports unknown crash state, never 0-as-truth', async () => {
    const homeDir = fakeHome();
    const res = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    const dir = projDirOf(homeDir);
    const summary = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(summary).toMatch(/^crash_count: unknown$/m);
    expect(manifest.coverage.crash_count).toBe(null);
  });
  it('span-less event-only traces project without TypeError; event detectors still fire (C81 fix)', async () => {
    const homeDir = fakeHome();
    const records = [
      rec({ semantic_name: 'telemetry.dropped', trace_id: 'trace-evt-drops', span_id: null, parent_span_id: null, monotonic_ns: 1_000_000, payload: { reason_code: 'SAMPLED_OUT', dropped_count: 4 } }),
      rec({ semantic_name: 'telemetry.dropped', trace_id: 'trace-evt-drops', span_id: null, parent_span_id: null, monotonic_ns: 2_000_000, payload: { reason_code: 'SAMPLED_OUT', dropped_count: 4 } }),
      rec({ semantic_name: 'telemetry.dropped', trace_id: 'trace-evt-drops', span_id: null, parent_span_id: null, monotonic_ns: 3_000_000, payload: { reason_code: 'SAMPLED_OUT', dropped_count: 4 } }),
      ...cleanTrace('trace-ok-evt'),
    ];
    const res = await projectSupport({ records }, enabledOpts(homeDir));
    expect(res.status).toBe('written');
    const dir = projDirOf(homeDir);
    const summary = fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8');
    expect(summary).toContain('anomaly:drop-rate-spike');
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.coverage.anomalies_detected).toBeGreaterThanOrEqual(1);
  });

  it('written bundle never exceeds maxBytes — SUMMARY.md and manifest are charged against the cap (C81 fix)', async () => {
    const homeDir = fakeHome();
    // Many traces: SUMMARY.md's ## traces listing and the manifest files
    // table grow past the old 4KB manifest reserve, so a bundle that only
    // charged digests against the cap would silently overflow.
    const records = [];
    for (let i = 0; i < 60; i += 1) records.push(...cleanTrace(`trace-cap-${i}`));
    const maxBytes = 40 * 1024;
    const res = await projectSupport(
      { records },
      enabledOpts(homeDir, { caps: { maxDigests: 64, maxBytes } }),
    );
    expect(res.status).toBe('written');
    const dir = projDirOf(homeDir);
    expect(totalBytes(dir)).toBeLessThanOrEqual(maxBytes);
    expect(fs.readdirSync(dir)).toContain('SUMMARY.md');
  });
});

describe('projectSupport — re-export into the same dir keeps manifest ⇔ disk consistent', () => {
  function sha256Of(buf) {
    return `sha256:${crypto.createHash('sha256').update(buf).digest('hex')}`;
  }

  it('re-export with zero kept records keeps the manifest-listed empty records.jsonl on disk', async () => {
    const homeDir = fakeHome();
    const dir = projDirOf(homeDir);
    const first = await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    expect(first.status).toBe('written');
    const m1 = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(m1.files['records.jsonl'].bytes).toBeGreaterThan(0);

    // Re-export into the SAME dir with a snapshot yielding zero records:
    // keptLines === 0 ⇒ records.jsonl is legitimately empty but is still
    // written and manifest-listed — stale-file cleanup must not reap it.
    // (A tiny maxBytes would also trip pruneSupportView retention, which
    // is a separate eviction mechanism, so we zero the records instead.)
    const second = await projectSupport({ records: [] }, enabledOpts(homeDir));
    expect(second.status).toBe('written');
    const m2 = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    expect(Object.hasOwn(m2.files, 'records.jsonl')).toBe(true);

    const onDisk = fs.readFileSync(path.join(dir, 'records.jsonl'));
    expect(onDisk.length).toBe(0);
    expect(m2.files['records.jsonl'].bytes).toBe(0);
    expect(m2.files['records.jsonl'].sha256).toBe(sha256Of(onDisk));
  });

  it('a digest genuinely dropped from the file set IS reaped on re-export', async () => {
    const homeDir = fakeHome();
    const dir = projDirOf(homeDir);
    const records = [...cleanTrace('t-a'), ...failedTrace('t-b')];
    const first = await projectSupport(
      { records },
      enabledOpts(homeDir, { caps: { maxDigests: 2 } }),
    );
    expect(first.status).toBe('written');
    const m1 = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    const digestNames = Object.keys(m1.files).filter((n) => n.startsWith('digest-'));
    expect(digestNames.length).toBe(2);
    for (const name of digestNames) {
      expect(fs.existsSync(path.join(dir, name))).toBe(true);
    }

    // Second run with maxDigests: 0 ⇒ digests are deleted from `files`, so
    // the stale-owned cleanup must remove them from disk.
    const second = await projectSupport(
      { records },
      enabledOpts(homeDir, { caps: { maxDigests: 0 } }),
    );
    expect(second.status).toBe('written');
    const m2 = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    for (const name of digestNames) {
      expect(Object.hasOwn(m2.files, name)).toBe(false);
      expect(fs.existsSync(path.join(dir, name))).toBe(false);
    }
  });
});
