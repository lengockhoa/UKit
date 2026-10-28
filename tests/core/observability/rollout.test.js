import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  SEAM_NAMES,
  SEAM_MIN_STAGE,
  resolveSeamStages,
  resolveSeamConfig,
  killSwitch,
} from '../../../src/core/observability/rollout.js';
import { createRecorder } from '../../../src/core/observability/emit/recorder.js';
import { readSegments } from '../../../src/core/observability/segments/readSegments.js';
import { rebuildIndex } from '../../../src/core/observability/analytics/rebuild.js';
import { renderTraceDigest } from '../../../src/core/observability/analytics/digest.js';
import { projectSupport } from '../../../src/core/observability/support/projector.js';
import { validateSupportBundle } from '../../../src/core/observability/support/import.js';
import { buildEvaluatorPacket } from '../../../src/core/observability/evaluation/aiPacket.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const corpusPath = path.join(repoRoot, 'tests/fixtures/observability/corpus.json');
const leakPath = path.join(repoRoot, 'tests/fixtures/observability/leak-corpus.json');

// Set when this suite is itself spawned inside `yarn release:verify` — the
// release-parity test must not recursively re-run the verifier.
const NESTED = process.env.UKIT_ROLLOUT_NESTED === '1';

const tmpRoots = [];

function tmp(prefix = 'ukit-rollout-') {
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

function supportOpts(homeDir, config, extra = {}) {
  return { homeDir, env: {}, platform: 'linux', config, ...extra };
}

function rec(sequence, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}`,
    trace_id: 'trace-rollout',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-rollout',
    session_id: 'session-rollout',
    project_ref: 'project-rollout',
    boot_id: 'boot-R',
    writer_id: 'writer-R',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'private',
    payload: { operation: 'task' },
    ...overrides,
  };
}

async function collect(root) {
  const records = [];
  const it = readSegments(root);
  for await (const r of it) records.push(r);
  return { records, coverage: it.coverage, ok: it.ok };
}

function allFileBytes(dir) {
  const chunks = [];
  const walk = (d) => {
    for (const name of fs.readdirSync(d).sort()) {
      const p = path.join(d, name);
      const st = fs.statSync(p);
      if (st.isDirectory()) walk(p);
      else if (st.isFile()) chunks.push(fs.readFileSync(p));
    }
  };
  walk(dir);
  return Buffer.concat(chunks);
}

describe('rollout — staged promotion per seam', () => {
  it('resolves effective stage per seam: recorder+analytics@shadow, projector@canary, evaluation@default', () => {
    // Absent/malformed config can never promote a seam.
    expect(resolveSeamStages()).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });
    expect(resolveSeamStages({})).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });
    expect(resolveSeamStages({ observability: 'nope' })).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });
    expect(resolveSeamStages({ observability: { stage: 'bogus' } })).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });

    // Global ladder: each stage activates exactly the seams at/below its rank.
    expect(resolveSeamStages({ observability: { stage: 'off' } })).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });
    expect(resolveSeamStages({ observability: { stage: 'shadow' } })).toEqual({
      recorder: 'shadow', analytics: 'shadow', projector: 'off', evaluation: 'off',
    });
    expect(resolveSeamStages({ observability: { stage: 'canary' } })).toEqual({
      recorder: 'canary', analytics: 'canary', projector: 'canary', evaluation: 'off',
    });
    expect(resolveSeamStages({ observability: { stage: 'default' } })).toEqual({
      recorder: 'default', analytics: 'default', projector: 'default', evaluation: 'default',
    });

    // Per-seam overrides are restrictive-only: they can lower a seam, never
    // raise it above the global stage — a global 'off' kill is absolute.
    expect(resolveSeamStages({
      observability: { stage: 'default', seams: { projector: { stage: 'off' } } },
    })).toEqual({
      recorder: 'default', analytics: 'default', projector: 'off', evaluation: 'default',
    });
    expect(resolveSeamStages({
      observability: { stage: 'off', seams: { recorder: { stage: 'default' } } },
    })).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });
    // Malformed override = 'off' for that seam only.
    expect(resolveSeamStages({
      observability: { stage: 'default', seams: { recorder: { stage: 'bogus' } } },
    })).toEqual({
      recorder: 'off', analytics: 'default', projector: 'default', evaluation: 'default',
    });
    expect(SEAM_NAMES).toEqual(['recorder', 'analytics', 'projector', 'evaluation']);
    expect(SEAM_MIN_STAGE).toEqual({
      recorder: 'shadow', analytics: 'shadow', projector: 'canary', evaluation: 'default',
    });
  });

  it('analytics seam: shadow+ effective, malformed off, override restrictive-only', () => {
    // Analytics binds to the shadow rung alongside the recorder: it derives
    // only from retained segments, so it can run wherever facts are written.
    const stages = resolveSeamStages;
    expect(stages({ observability: { stage: 'shadow' } }).analytics).toBe('shadow');
    expect(stages({ observability: { stage: 'canary' } }).analytics).toBe('canary');
    expect(stages({ observability: { stage: 'default' } }).analytics).toBe('default');

    // Malformed override resolves 'off' for analytics only.
    expect(stages({
      observability: { stage: 'default', seams: { analytics: { stage: 'bogus' } } },
    }).analytics).toBe('off');
    expect(stages({
      observability: { stage: 'default', seams: { analytics: { stage: 42 } } },
    }).analytics).toBe('off');

    // Override can lower, never raise above global.
    expect(stages({
      observability: { stage: 'default', seams: { analytics: { stage: 'off' } } },
    }).analytics).toBe('off');
    expect(stages({
      observability: { stage: 'off', seams: { analytics: { stage: 'default' } } },
    }).analytics).toBe('off');
    expect(stages({
      observability: { stage: 'shadow', seams: { analytics: { stage: 'default' } } },
    }).analytics).toBe('shadow');

    // Bound view reports the analytics effective stage; killSwitch can pin it.
    const config = { observability: { stage: 'canary' } };
    const view = resolveSeamConfig(config, 'analytics');
    expect(view.observability.stage).toBe('canary');
    killSwitch(config, 'analytics');
    expect(view.observability.stage).toBe('off');
    // The rest of the ladder is untouched by an analytics-only kill.
    expect(resolveSeamStages(config)).toEqual({
      recorder: 'canary', analytics: 'off', projector: 'canary', evaluation: 'off',
    });
  });

  it('shadow: recorder writes, projector skipped; canary: both run when Documents resolvable', async () => {
    const shadowConfig = { observability: { stage: 'shadow' } };
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: resolveSeamConfig(shadowConfig, 'recorder') });
    expect(recorder.emit(rec(1)).status).toBe('accepted');
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.written).toBe(1);
    expect((await collect(root)).records).toHaveLength(1);

    const homeDir = fakeHome();
    const proj = await projectSupport(
      { records: [rec(1)] },
      supportOpts(homeDir, resolveSeamConfig(shadowConfig, 'projector')),
    );
    expect(proj).toEqual({ status: 'skipped', reason: 'stage_off', bytes: 0 });
    expect(fs.existsSync(supportDirOf(homeDir))).toBe(false);

    const canaryConfig = { observability: { stage: 'canary' } };
    const proj2 = await projectSupport(
      { records: [rec(1)] },
      supportOpts(homeDir, resolveSeamConfig(canaryConfig, 'projector')),
    );
    expect(proj2.status).toBe('written');
    expect(fs.existsSync(supportDirOf(homeDir))).toBe(true);
  });

  it('off at any seam: zero writes, zero throws; kill switch respected on next call', async () => {
    const config = { observability: { stage: 'default' } };
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: resolveSeamConfig(config, 'recorder') });
    const homeDir = fakeHome();

    // Per-seam kill: projector off while recorder keeps running.
    killSwitch(config, 'projector');
    const proj = await projectSupport(
      { records: [rec(1)] },
      supportOpts(homeDir, resolveSeamConfig(config, 'projector')),
    );
    expect(proj).toEqual({ status: 'skipped', reason: 'stage_off', bytes: 0 });
    expect(fs.existsSync(supportDirOf(homeDir))).toBe(false);
    expect(recorder.emit(rec(1)).status).toBe('accepted');

    // Global kill: recorder stops on the very next emit — stage is re-read live.
    killSwitch(config);
    expect(recorder.emit(rec(2))).toEqual({ status: 'dropped', reason: 'stage-off' });
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.written).toBe(1); // only the pre-kill record
    expect((await collect(root)).records.map((r) => r.sequence)).toEqual([1]);

    // Global kill is absolute: re-raising the global stage cannot revive a seam.
    config.observability.stage = 'default';
    expect(resolveSeamStages(config)).toEqual({
      recorder: 'off', analytics: 'off', projector: 'off', evaluation: 'off',
    });

    // killSwitch input validation.
    expect(() => killSwitch(null)).toThrow(TypeError);
    expect(() => killSwitch({}, 'bogus-seam')).toThrow(RangeError);
  });
});

describe('rollout — end-to-end evidence chain', () => {
  it('corpus → emit → segments → rebuild → digest → support → import round-trip with zero leak bytes', async () => {
    const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
    const leak = JSON.parse(fs.readFileSync(leakPath, 'utf8'));
    const forbidden = [...new Set(leak.entries.flatMap((e) => e.forbidden))];
    const inputs = corpus.traces.flatMap((t) => t.records);
    expect(inputs.length).toBeGreaterThan(0);

    const config = { observability: { stage: 'default' } };
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({ root, config: resolveSeamConfig(config, 'recorder') });
    for (const r of inputs) recorder.emit(r);
    const flush = await recorder.flush({ deadlineMs: 30_000 });
    expect(flush.status).toBe('ok');
    expect(flush.written).toBeGreaterThan(0);
    expect(flush.remaining).toBe(0);

    const { records: stored, ok } = await collect(root);
    expect(ok).toBe(true);
    expect(stored.length).toBeGreaterThan(0);

    // Derived index rebuilds from retained facts; dropped-telemetry trace is
    // honestly incomplete.
    const rebuilt = await rebuildIndex(root);
    expect(rebuilt.ok).toBe(true);
    expect(rebuilt.summaries.length).toBeGreaterThan(0);
    const dropped = rebuilt.summaries.find((s) => s.trace_id === 'trace-0004');
    expect(dropped).toBeTruthy();
    expect(dropped.telemetry_complete).toBe(false);
    const clean = rebuilt.summaries.find((s) => s.trace_id === 'trace-0001');
    expect(clean.telemetry_complete).toBe(true);

    // Digest + evaluator packet render from summaries only.
    const digest = renderTraceDigest(dropped, { records: stored });
    expect(digest).toContain('telemetry_complete: false');
    const packet = buildEvaluatorPacket(rebuilt.summaries);
    expect(packet.trace_count).toBe(rebuilt.summaries.length);

    // Support projection reads the canonical store, then the written bundle
    // round-trips through the importer.
    const homeDir = fakeHome();
    const proj = await projectSupport(
      { root, project_ref: 'project-rollout' },
      supportOpts(homeDir, resolveSeamConfig(config, 'projector')),
    );
    expect(proj.status).toBe('written');
    const dir = projDirOf(homeDir);
    const imported = await validateSupportBundle({ path: dir });
    expect(imported.ok).toBe(true);

    // Byte-scan of EVERY written artifact: segments, support view, digest,
    // evaluator packet — zero leak-corpus strings, zero corpus secret.
    const needles = [...forbidden, 'FIXTURE_SECRET_DO_NOT_LEAK_7f3a9c'];
    const surfaces = [
      ['segments', allFileBytes(root)],
      ['support', allFileBytes(dir)],
      ['digest', Buffer.from(digest, 'utf8')],
      ['evaluator-packet', Buffer.from(JSON.stringify(packet), 'utf8')],
    ];
    for (const [label, bytes] of surfaces) {
      for (const needle of needles) {
        expect(bytes.includes(needle), `${label} leaked ${JSON.stringify(needle)}`).toBe(false);
      }
    }
  });
});

describe('rollout — security gates independent', () => {
  it('recorder+projector force-enabled with writer failure → hook suite unaffected, task never blocked', async () => {
    const config = { observability: { stage: 'default' } };
    const root = path.join(tmp(), 'segments');
    const recorder = createRecorder({
      root,
      config: resolveSeamConfig(config, 'recorder'),
      writer: () => { throw new Error('disk full'); },
    });
    expect(recorder.emit(rec(1)).status).toBe('accepted');
    // Writer failure is typed and non-fatal — the user task path never throws.
    const flush = await recorder.flush({ deadlineMs: 5000 });
    expect(flush.status).not.toBe('ok');
    const proj = await projectSupport(
      { records: [rec(1)] },
      supportOpts(fakeHome(), resolveSeamConfig(config, 'projector')),
    );
    expect(['written', 'skipped', 'degraded']).toContain(proj.status);

    // Existing security/permission behavior is unaffected: rerun the
    // permission-policy suite (worktree-safe — hook dev-mirror suites require
    // the gitignored .claude/ mirror and only run in the main checkout).
    const res = spawnSync(
      'yarn',
      ['vitest', 'run', 'tests/core/permissionPolicy.test.js'],
      { cwd: repoRoot, encoding: 'utf8', timeout: 300_000, env: { ...process.env, UKIT_ROLLOUT_NESTED: '1' } },
    );
    expect(res.status, res.stderr || res.stdout).toBe(0);
  }, { timeout: 320_000 });
});

describe('rollout — update/uninstall ownership', () => {
  it('projection never deletes user-created foreign files in the support dir', async () => {
    const homeDir = fakeHome();
    const dir = supportDirOf(homeDir);
    fs.mkdirSync(dir, { recursive: true });
    // Foreign files a user dropped into the support dir before an "upgrade"
    // (re-projection) — none of these names are projector-owned.
    const foreign = {
      'my-notes.txt': 'user content',
      'export-2026.csv': 'a,b,c',
      'digest-manual.md': 'hand-written',
    };
    for (const [name, body] of Object.entries(foreign)) {
      fs.writeFileSync(path.join(dir, name), body);
    }

    const config = { observability: { stage: 'default' } };
    const res = await projectSupport(
      { records: [rec(1)] },
      supportOpts(homeDir, resolveSeamConfig(config, 'projector')),
    );
    expect(res.status).toBe('written');

    for (const [name, body] of Object.entries(foreign)) {
      const p = path.join(dir, name);
      expect(fs.existsSync(p), `foreign file deleted: ${name}`).toBe(true);
      expect(fs.readFileSync(p, 'utf8')).toBe(body);
    }
  });
});

describe('rollout — version + artifact + docs parity', () => {
  it('npm pack version === package.json version; release:verify and docs:render:check green', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));

    const pack = spawnSync('npm', ['pack', '--dry-run', '--json'], {
      cwd: repoRoot, encoding: 'utf8', timeout: 120_000,
    });
    expect(pack.status, pack.stderr).toBe(0);
    const packed = JSON.parse(pack.stdout);
    expect(packed[0].version).toBe(pkg.version);

    const docs = spawnSync('yarn', ['docs:render:check'], {
      cwd: repoRoot, encoding: 'utf8', timeout: 120_000,
    });
    expect(docs.status, docs.stderr || docs.stdout).toBe(0);

    // `release:verify` is a restricted, owner-authorized lane: an ordinary `vitest run` must never start it
    // (Round4 protocol breach, 2026-10-27). It runs here only on an explicit opt-in, and never when already
    // inside a live verifier (UKIT_RELEASE_VERIFY_ACTIVE) or a nested run, which would repeat the ~4 min suite.
    if (process.env.UKIT_ROLLOUT_RUN_VERIFIER === '1' && !NESTED && process.env.UKIT_RELEASE_VERIFY_ACTIVE !== '1') {
      const verify = spawnSync('yarn', ['release:verify'], {
        cwd: repoRoot,
        encoding: 'utf8',
        timeout: 20 * 60_000,
        env: { ...process.env, UKIT_ROLLOUT_NESTED: '1' },
      });
      expect(verify.status, (verify.stderr || '') + (verify.stdout || '').slice(-2000)).toBe(0);
    }
  }, { timeout: 21 * 60_000 });
});
