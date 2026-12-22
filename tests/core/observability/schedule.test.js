// schedule.test.js (TASK-012, SPEC §5 DF2-FR12, §10) — scheduled support
// projection: `maybeRefreshSupport` interval gate + `last-projection.json`
// stamp + the lifecycle refresh timer. The collect-driven path end-to-end
// lives in tests/cli/telemetryCommand.test.js.
//
//   - interval floor 15min (`observability.projector.min_interval_ms` can
//     lengthen, never shorten — the floor is a write-spam bound)
//   - corrupt/missing stamp ≡ absent → refresh once, never a crash-loop
//   - projector seam below canary → skipped/stage_off, nothing written
//   - lifecycle timer is unref'd, serialized, and cleared by stop()

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

import {
  maybeRefreshSupport,
  MIN_PROJECTION_INTERVAL_MS,
} from '../../../src/core/observability/support/schedule.js';
import {
  getRecorder,
  startLifecycle,
  resetForTests,
  observabilityRoot,
  segmentsRoot,
} from '../../../src/core/observability/emit/lifecycle.js';
import { readCrashReports, registerCrashCapture } from '../../../src/core/observability/emit/crash.js';
import { appendRecord } from '../../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../../src/core/observability/schema/constants.js';
import { REDACTION_VERSION } from '../../../src/core/observability/privacy/allowlist.js';

const tmpRoots = [];

function tmp(prefix = 'ukit-sched-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(dir);
  return dir;
}

beforeEach(() => {
  resetForTests();
});

afterEach(async () => {
  resetForTests();
  vi.useRealTimers();
  while (tmpRoots.length) {
    fs.rmSync(tmpRoots.pop(), { recursive: true, force: true });
  }
});

function fakeHome({ documents = true } = {}) {
  const homeDir = tmp('ukit-sched-home-');
  if (documents) fs.mkdirSync(path.join(homeDir, 'Documents'), { recursive: true });
  return homeDir;
}

function supportDirOf(homeDir) {
  return path.join(homeDir, 'Documents', 'UKit Support');
}

function projDirOf(homeDir, key) {
  const hash = crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
  return path.join(supportDirOf(homeDir), `proj-${hash}`);
}

function stampPathOf(projectRoot) {
  return path.join(observabilityRoot(projectRoot), 'last-projection.json');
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

// One active segment with two canonical records; appendRecord's resolveRoot
// requires the PARENT dir to exist (same constraint as the CLI seed).
async function seedSegments(projectRoot) {
  fs.mkdirSync(observabilityRoot(projectRoot), { recursive: true });
  const root = segmentsRoot(projectRoot);
  await appendRecord(root, rec());
  await appendRecord(root, rec());
}

const CANARY = { observability: { stage: 'canary' } };

function scheduleOpts(projectRoot, homeDir, extra = {}) {
  return {
    projectRoot,
    homeDir,
    env: {},
    platform: 'linux',
    config: CANARY,
    ...extra,
  };
}

describe('maybeRefreshSupport — interval gate + stamp (DF2-FR12)', () => {
  it('first refresh projects the segments and stamps last-projection.json', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);

    const res = await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { now: 1_000_000 }));

    expect(res.status).toBe('refreshed');
    const projDir = projDirOf(homeDir, projectRoot);
    expect(fs.existsSync(path.join(projDir, 'SUMMARY.md'))).toBe(true);
    expect(fs.existsSync(path.join(projDir, 'manifest.json'))).toBe(true);

    const stamp = JSON.parse(fs.readFileSync(stampPathOf(projectRoot), 'utf8'));
    expect(stamp.projected_at).toBe(1_000_000);
    expect(stamp.format).toBe('ukit-last-projection/1');
  });

  it('a second refresh inside 15min is skipped with reason min_interval', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);

    const t0 = 1_000_000;
    const first = await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { now: t0 }));
    expect(first.status).toBe('refreshed');

    const second = await maybeRefreshSupport(
      scheduleOpts(projectRoot, homeDir, { now: t0 + 60_000 }),
    );
    expect(second.status).toBe('skipped');
    expect(second.reason).toBe('min_interval');

    // The stamp still names the ORIGINAL projection — a skipped call never
    // touches the file.
    const stamp = JSON.parse(fs.readFileSync(stampPathOf(projectRoot), 'utf8'));
    expect(stamp.projected_at).toBe(t0);
  });

  it('a refresh at/after the floor projects again and re-stamps', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);

    const t0 = 1_000_000;
    await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { now: t0 }));
    await appendRecord(segmentsRoot(projectRoot), rec());
    const res = await maybeRefreshSupport(
      scheduleOpts(projectRoot, homeDir, { now: t0 + MIN_PROJECTION_INTERVAL_MS }),
    );
    expect(res.status).toBe('refreshed');
    const stamp = JSON.parse(fs.readFileSync(stampPathOf(projectRoot), 'utf8'));
    expect(stamp.projected_at).toBe(t0 + MIN_PROJECTION_INTERVAL_MS);
  });

  // V5-19 #158: the same completed projection is not repeated while its evidence is the same.
  it('unchanged evidence reuses the view; a new record, a crash, a lost view or the age cap rebuilds it', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);
    const step = MIN_PROJECTION_INTERVAL_MS;
    let now = 1_000_000;
    const run = () => maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { now }));
    const supportRoot = supportDirOf(homeDir);
    const manifestPath = () => path.join(supportRoot, fs.readdirSync(supportRoot).find((n) => n.startsWith('proj-')), 'manifest.json');

    expect((await run()).status).toBe('refreshed');
    const before = fs.readFileSync(manifestPath(), 'utf8');
    now += step;
    expect(await run()).toEqual({ status: 'skipped', reason: 'evidence_unchanged' });
    expect(fs.readFileSync(manifestPath(), 'utf8')).toBe(before);
    expect(JSON.parse(fs.readFileSync(stampPathOf(projectRoot), 'utf8'))).toMatchObject({ projected_at: 1_000_000, confirmed_at: now });

    await appendRecord(segmentsRoot(projectRoot), rec());
    now += step;
    expect((await run()).status).toBe('refreshed');

    const crashes = path.join(observabilityRoot(projectRoot), 'crashes');
    fs.mkdirSync(crashes, { recursive: true });
    fs.writeFileSync(path.join(crashes, 'crash-b-1.json'), '{}');
    now += step;
    expect((await run()).status).toBe('refreshed');

    fs.rmSync(path.dirname(manifestPath()), { recursive: true });
    now += step;
    expect((await run()).status).toBe('refreshed');

    now += 24 * 60 * 60_000;
    expect((await run()).status).toBe('refreshed');
  });

  it('a real crash report is counted in the projected view', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);
    const capture = registerCrashCapture({ root: observabilityRoot(projectRoot), writerId: 'w', bootId: 'b' });
    try { capture._onError(new Error('boom'), 'uncaught_exception'); } finally { capture.dispose(); }
    const written = readCrashReports(observabilityRoot(projectRoot)).crashes.length;
    expect(written).toBe(1);
    await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { now: Date.now() }));
    const dir = path.join(supportDirOf(homeDir), fs.readdirSync(supportDirOf(homeDir)).find((n) => n.startsWith('proj-')));
    expect(fs.readFileSync(path.join(dir, 'SUMMARY.md'), 'utf8')).toContain('crash_count: 1');
  });

  it('config min_interval_ms lengthens the gate but cannot shrink below the floor', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);
    const config = {
      observability: {
        stage: 'canary',
        projector: { min_interval_ms: 60 * 60_000 }, // 60min override
      },
    };

    const t0 = 1_000_000;
    await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { config, now: t0 }));
    const tooSoon = await maybeRefreshSupport(
      scheduleOpts(projectRoot, homeDir, { config, now: t0 + 30 * 60_000 }),
    );
    expect(tooSoon.status).toBe('skipped');
    expect(tooSoon.reason).toBe('min_interval');
    await appendRecord(segmentsRoot(projectRoot), rec());
    const ok = await maybeRefreshSupport(
      scheduleOpts(projectRoot, homeDir, { config, now: t0 + 60 * 60_000 }),
    );
    expect(ok.status).toBe('refreshed');
  });

  it('a corrupt stamp is treated as absent — refresh once, never a crash-loop', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);
    const stampPath = stampPathOf(projectRoot);
    fs.writeFileSync(stampPath, '{ not json !!!');

    const res = await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { now: 5_000_000 }));
    expect(res.status).toBe('refreshed');
    const stamp = JSON.parse(fs.readFileSync(stampPath, 'utf8'));
    expect(stamp.projected_at).toBe(5_000_000);
  });

  it('projector seam below canary → skipped/stage_off, nothing is written', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome();
    await seedSegments(projectRoot);
    const config = { observability: { stage: 'shadow' } };

    const res = await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir, { config }));
    expect(res.status).toBe('skipped');
    expect(res.reason).toBe('stage_off');
    expect(fs.existsSync(stampPathOf(projectRoot))).toBe(false);
    expect(fs.existsSync(supportDirOf(homeDir))).toBe(false);
  });

  it('missing Documents → skipped with a typed documents_* reason', async () => {
    const projectRoot = tmp();
    const homeDir = fakeHome({ documents: false });
    await seedSegments(projectRoot);

    const res = await maybeRefreshSupport(scheduleOpts(projectRoot, homeDir));
    expect(res.status).toBe('skipped');
    expect(res.reason).toMatch(/^documents_|^no_home$/);
    expect(fs.existsSync(stampPathOf(projectRoot))).toBe(false);
  });
});

describe('lifecycle — scheduled projection refresh timer (DF2-FR12)', () => {
  it('the unref’d timer invokes the refresh seam; stop() clears it', async () => {
    vi.useFakeTimers();
    const projectRoot = tmp();
    const recorder = getRecorder({ projectRoot, config: CANARY });
    const refreshSupport = vi.fn(async () => ({ status: 'skipped', reason: 'min_interval' }));

    const lifecycle = startLifecycle({
      projectRoot,
      config: CANARY,
      recorder,
      refreshSupport,
      projectionIntervalMs: 100,
    });

    await vi.advanceTimersByTimeAsync(150);
    expect(refreshSupport).toHaveBeenCalledTimes(1);
    const arg = refreshSupport.mock.calls[0][0];
    expect(arg.projectRoot).toBe(projectRoot);
    expect(arg.config).toBe(CANARY);
    expect(arg.recorder).toBe(recorder);

    await lifecycle.stop();
    await vi.advanceTimersByTimeAsync(1000);
    expect(refreshSupport).toHaveBeenCalledTimes(1);
  });
});
