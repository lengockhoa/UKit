import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { resolveSupportDir } from '../../../src/core/observability/support/paths.js';
import { projectSupport } from '../../../src/core/observability/support/projector.js';
import { pruneSupportView } from '../../../src/core/observability/support/retention.js';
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
    wall_time_utc: '2026-09-24T00:00:00.010Z',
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
    wall_time_utc: '2026-09-24T00:00:01.000Z',
    monotonic_ns: 1_000_000,
  });
  const end = rec({
    semantic_name: 'execution.failed',
    trace_id: traceId,
    span_id: `${traceId}-s1`,
    project_ref: projectRef,
    importance: 'critical',
    wall_time_utc: '2026-09-24T00:00:02.000Z',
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
    wall_time_utc: '2026-09-24T00:00:03.000Z',
    monotonic_ns: 3_000_000,
  });
  const end = rec({
    semantic_name: 'execution.completed',
    trace_id: traceId,
    span_id: `${traceId}-s1`,
    project_ref: projectRef,
    wall_time_utc: '2026-09-24T00:00:04.000Z',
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

  it('resolves under USERPROFILE on win32', async () => {
    const profile = tmp('ukit-prof-');
    fs.mkdirSync(path.join(profile, 'Documents'), { recursive: true });
    const res = await resolveSupportDir({
      homeDir: '/nonexistent-home',
      env: { USERPROFILE: profile },
      platform: 'win32',
    });
    expect(res.ok).toBe(true);
    expect(res.dir).toBe(path.join(profile, 'Documents', 'UKit Support'));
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

    const dir = supportDirOf(homeDir);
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

    const dir = supportDirOf(homeDir);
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
    const dir = supportDirOf(homeDir);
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
    const dir = supportDirOf(homeDir);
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
    const m1 = JSON.parse(fs.readFileSync(path.join(supportDirOf(homeDir), 'manifest.json'), 'utf8'));
    const b = await projectSupport(
      { records: cleanTrace('t2', 'project-beta'), project_ref: 'project-beta' },
      enabledOpts(homeDir),
    );
    const m2 = JSON.parse(fs.readFileSync(path.join(supportDirOf(homeDir), 'manifest.json'), 'utf8'));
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
    const dir = supportDirOf(homeDir);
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
      fs.readFileSync(path.join(supportDirOf(homeDir), 'manifest.json'), 'utf8'),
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
    const dir = supportDirOf(homeDir);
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
    expect(fs.existsSync(path.join(supportDirOf(homeDir), 'manifest.json'))).toBe(true);
  });
});

describe('pruneSupportView — support-view retention (separate from canonical)', () => {
  it('removes owned files past age cap and enforces byte cap, keeping core files', async () => {
    const homeDir = fakeHome();
    await projectSupport({ records: cleanTrace('t') }, enabledOpts(homeDir));
    const dir = supportDirOf(homeDir);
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
      generated_at: '2026-09-24T00:00:00.000Z',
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
