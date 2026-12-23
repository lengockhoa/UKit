// telemetryCommand.test.js (TASK-009, SPEC §5 DF2-FR09, §9) — the
// `ukit telemetry` maintainer surface: collect / status / digest /
// export-support / import over the flight-recorder store.
// Exit codes: 0 success, 2 typed failure, 1 usage error.

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { appendRecord, rotateIfNeeded } from '../../src/core/observability/segments/retention.js';
import { SCHEMA_VERSION } from '../../src/core/observability/schema/constants.js';
import { projectDirName } from '../../src/core/observability/support/projector.js';

const execFileAsync = promisify(execFile);
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const binPath = path.join(repoRoot, 'bin', 'ukit');

let tmpDir;
let homeDir;
let chmodTargets = [];

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-telemetry-cli-'));
  homeDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-telemetry-home-'));
});

afterEach(async () => {
  // chmod-0 fixtures must be restored before rm can traverse them.
  for (const target of chmodTargets) {
    await fs.chmod(target, 0o755).catch(() => {});
  }
  chmodTargets = [];
  await fs.rm(tmpDir, { recursive: true, force: true });
  await fs.rm(homeDir, { recursive: true, force: true });
});

function env() {
  return { ...process.env, HOME: homeDir, USERPROFILE: homeDir, XDG_DOCUMENTS_DIR: '' };
}

async function runTelemetry(args, opts = {}) {
  try {
    const res = await execFileAsync('node', [binPath, 'telemetry', ...args], {
      cwd: opts.cwd ?? tmpDir,
      env: env(),
    });
    return { code: 0, stdout: res.stdout, stderr: res.stderr };
  } catch (error) {
    return {
      code: error.code ?? 1,
      stdout: error.stdout ?? '',
      stderr: error.stderr ?? '',
    };
  }
}

// Canonical-envelope fact mirroring the segments.test.js rec() shape —
// readSegments validates the full envelope before serving a row.
function rec(sequence, overrides = {}) {
  return {
    record_type: 'fact',
    semantic_name: 'execution.started',
    schema_version: SCHEMA_VERSION,
    record_id: `rec-${sequence}-${crypto.randomBytes(4).toString('hex')}`,
    trace_id: 'trace-cli',
    span_id: `span-${sequence}`,
    parent_span_id: null,
    execution_id: 'exec-cli',
    session_id: 'session-cli',
    project_ref: 'project-cli',
    boot_id: 'boot-CLI',
    writer_id: 'writer-CLI',
    sequence,
    wall_time_utc: '2026-01-01T00:00:00.010Z',
    monotonic_ns: sequence * 1_000_000,
    importance: 'normal',
    privacy_class: 'internal',
    payload: { operation: 'task' },
    ...overrides,
  };
}

const SEGMENTS_REL = path.join('.ukit', 'storage', 'observability', 'segments');

// One sealed segment (two records) + one active record on disk.
// appendRecord's resolveRoot requires the PARENT to exist (mkdir -p covers
// only the root itself), so the observability root is created first.
async function seedSegments(projectRoot) {
  await fs.mkdir(path.join(projectRoot, SEGMENTS_REL, '..'), { recursive: true });
  const root = path.join(projectRoot, SEGMENTS_REL);
  await appendRecord(root, rec(1));
  await appendRecord(root, rec(2));
  await rotateIfNeeded(root, { maxSegmentBytes: 1 });
  await appendRecord(root, rec(3));
}

function seedConfig(projectRoot, observability = { stage: 'default' }) {
  const file = path.join(projectRoot, '.ukit', 'storage', 'config.json');
  fsSync.mkdirSync(path.dirname(file), { recursive: true });
  fsSync.writeFileSync(file, JSON.stringify({ observability }));
}

function hookRow(overrides = {}) {
  return {
    v: 1,
    ts: Date.UTC(2026, 8, 21, 10),
    hookEvent: 'PostToolUse',
    hook: 'hook-telemetry.sh',
    toolName: 'Edit',
    elapsedMs: 12,
    outcome: 'ok',
    ...overrides,
  };
}

// Minimal STORED-entry zip containing exactly the given files.
function buildZip(files) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const data = Buffer.from(content, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8); // STORED
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBuf, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(0, 38);
    cd.writeUInt32LE(offset, 42);
    central.push(Buffer.concat([cd, nameBuf]));
    offset += 30 + nameBuf.length + data.length;
  }
  const cdBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(central.length, 8);
  eocd.writeUInt16LE(central.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, cdBuf, eocd]);
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

describe('ukit telemetry status', () => {
  it('prints stage, segments, counters, support lag and crashes on a seeded store', async () => {
    await seedSegments(tmpDir);
    const r = await runTelemetry(['status']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/stage:/);
    expect(r.stdout).toMatch(/segments:\s+active=1\s+sealed=1\s+bytes=\d+/);
    expect(r.stdout).toMatch(/records:\s+3/);
    expect(r.stdout).toMatch(/counters:/);
    expect(r.stdout).toMatch(/support_lag:/);
    expect(r.stdout).toMatch(/crashes:/);
  });

  it('--json prints a parseable object with the declared keys', async () => {
    await seedSegments(tmpDir);
    const r = await runTelemetry(['status', '--json']);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed).toHaveProperty('stage');
    expect(parsed).toHaveProperty('segments');
    expect(parsed).toHaveProperty('counters');
    expect(parsed).toHaveProperty('support_lag_ms');
    expect(parsed).toHaveProperty('crashes');
    expect(parsed.segments.sealed).toBe(1);
    expect(parsed.segments.active).toBe(1);
    expect(parsed.segments.bytes).toBeGreaterThan(0);
  });

  it('on an empty root prints zero counts and unknown lag, exit 0', async () => {
    const r = await runTelemetry(['status']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/segments:\s+active=0\s+sealed=0\s+bytes=0/);
    expect(r.stdout).toMatch(/records:\s+0/);
    expect(r.stdout).toMatch(/support_lag:\s+unknown/);
    const parsed = JSON.parse((await runTelemetry(['status', '--json'])).stdout);
    expect(parsed.segments.bytes).toBe(0);
    expect(parsed.counters.flushed).toBe(0);
  });
});

describe('ukit telemetry collect', () => {
  it('ingests stored hook-latency rows and prints coverage', async () => {
    seedConfig(tmpDir);
    const latencyDir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'hook-latency');
    await fs.mkdir(latencyDir, { recursive: true });
    await fs.writeFile(
      path.join(latencyDir, '2026-09-21.jsonl'),
      [hookRow(), hookRow({ toolName: 'Read' })].map((r2) => JSON.stringify(r2)).join('\n') + '\n',
    );

    const r = await runTelemetry(['collect']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/telemetry collect:/);
    expect(r.stdout).toMatch(/hook_latency:\s+read=2\s+emitted=2\s+rejected=0\s+skipped=0/);
    expect(r.stdout).toMatch(/flush:\s+ok\s+written=2/);

    // Cursors committed: a second collect sees no new rows.
    const r2 = await runTelemetry(['collect']);
    expect(r2.stdout).toMatch(/hook_latency:\s+read=0\s+emitted=0/);
  });

  it('with an unwritable observability root prints a typed degrade and exits 2', async () => {
    seedConfig(tmpDir);
    const latencyDir = path.join(tmpDir, '.ukit', 'storage', 'cache', 'hook-latency');
    await fs.mkdir(latencyDir, { recursive: true });
    await fs.writeFile(path.join(latencyDir, 'a.jsonl'), JSON.stringify(hookRow()) + '\n');
    const obsRoot = path.join(tmpDir, '.ukit', 'storage', 'observability');
    await fs.mkdir(obsRoot, { recursive: true });
    await fs.chmod(obsRoot, 0o000);
    chmodTargets.push(obsRoot);

    const r = await runTelemetry(['collect']);
    expect(r.code).toBe(2);
    expect(r.stdout + r.stderr).toMatch(/status:\s+(degraded|partial|error)|io_|eacces/i);
  });

  it('refreshes the support view after collect and interval-gates a repeat (DF2-FR12)', async () => {
    seedConfig(tmpDir);
    await seedSegments(tmpDir);
    const documents = path.join(homeDir, 'Documents');
    await fs.mkdir(documents, { recursive: true });

    const r = await runTelemetry(['collect']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/support:\s+(refreshed|skipped)/);

    const supportRoot = path.join(documents, 'UKit Support');
    const entries = await fs.readdir(supportRoot);
    const projDir = entries.find((n) => n.startsWith('proj-'));
    expect(projDir).toBeTruthy();
    const bundle = await fs.readdir(path.join(supportRoot, projDir));
    expect(bundle).toContain('SUMMARY.md');
    expect(bundle).toContain('manifest.json');

    // The same invocation stamps .ukit/storage/observability/last-projection.json
    // so an immediate re-collect is gated, not re-projected.
    const stamp = JSON.parse(
      await fs.readFile(
        path.join(tmpDir, '.ukit', 'storage', 'observability', 'last-projection.json'),
        'utf8',
      ),
    );
    expect(stamp.format).toBe('ukit-last-projection/1');

    const r2 = await runTelemetry(['collect']);
    expect(r2.code).toBe(0);
    expect(r2.stdout).toMatch(/support:\s+skipped reason=min_interval/);
  });

});

describe('ukit telemetry digest', () => {
  it('prints an ## anomalies section plus trace digests', async () => {
    await seedSegments(tmpDir);
    const r = await runTelemetry(['digest']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/## anomalies/);
    expect(r.stdout).toMatch(/## traces|# trace digest/);
    expect(Buffer.byteLength(r.stdout, 'utf8')).toBeLessThan(128 * 1024);
  });

  it('names the task state from the mission record, and says no data when there is none', async () => {
    const empty = await runTelemetry(['digest']);
    expect(empty.stdout).toMatch(/## task state\n- no data \(no_mission_recorded\)/);
    const rt = path.resolve(import.meta.dirname, '../../template_project/.claude/ukit/runtime/mission');
    const [store, plan] = await Promise.all(['store.mjs', 'plan.mjs'].map((f) => import(path.join(rt, f))));
    const { missionId } = store.ensureMission({ projectRoot: tmpDir, sessionKey: 's1' });
    await plan.setPlan({ projectRoot: tmpDir, missionId, objective: 'fix totals', milestones: [{ id: 'M1', title: 'fix a.js' }], sessionKey: 's1' });
    const secret = ['sk-ant-', 'api03-', 'PLANTEDKEY0123456789abcdef'].join('');
    await store.appendEvent(tmpDir, missionId, { kind: 'delay.start', sessionKey: 's1', data: { id: 'q1', reason: 'quota', note: `limit ${secret}` } });
    const r = await runTelemetry(['digest']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/- owner STOP: not in effect\n- PLAN r\S+ fix totals/);
    expect(r.stdout).toMatch(/- next \(milestone\): .*M1/);
    expect(r.stdout).toMatch(/- waiting quota q1 0 min · limit/);
    expect(r.stdout).not.toContain(secret);
    expect(JSON.parse((await runTelemetry(['digest', '--json'])).stdout).task).toMatchObject({ status: 'recorded', next: { kind: 'milestone' }, stopped: false, waits: [{ reason: 'quota' }] });
  });

  it('--json prints a parseable digest object', async () => {
    await seedSegments(tmpDir);
    const r = await runTelemetry(['digest', '--json']);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed).toHaveProperty('ok');
    expect(parsed).toHaveProperty('coverage');
    expect(parsed).toHaveProperty('anomalies');
    expect(parsed.coverage.records_read).toBe(3);
  });
});

describe('ukit telemetry export-support / import', () => {
  it('export-support writes a bundle and reports the written dir', async () => {
    seedConfig(tmpDir);
    await seedSegments(tmpDir);
    const documents = path.join(homeDir, 'Documents');
    await fs.mkdir(documents, { recursive: true });

    const r = await runTelemetry(['export-support']);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/export-support:\s+written/);
    const supportRoot = path.join(documents, 'UKit Support');
    const entries = await fs.readdir(supportRoot);
    expect(entries.some((n) => n.startsWith('proj-'))).toBe(true);
    const projDir = path.join(supportRoot, entries.find((n) => n.startsWith('proj-')));
    const bundle = await fs.readdir(projDir);
    expect(bundle).toContain('SUMMARY.md');
    expect(bundle).toContain('manifest.json');
  });

  // Regression (C81 review): the CLI used to carry a private copy of the
  // projector's proj-<sha256(key).slice(0,12)> convention — divergent copies
  // report a dir the projector never wrote. The CLI must consume
  // projectDirName() so reported and materialized names are one source.
  it('export-support reports the same proj- dir the projector materializes', async () => {
    seedConfig(tmpDir);
    await seedSegments(tmpDir);
    const documents = path.join(homeDir, 'Documents');
    await fs.mkdir(documents, { recursive: true });

    const r = await runTelemetry(['export-support']);
    expect(r.code).toBe(0);
    const reported = r.stdout.match(/dir=UKit Support\/(proj-[0-9a-f]+)/);
    expect(reported).toBeTruthy();

    const supportRoot = path.join(documents, 'UKit Support');
    const entries = await fs.readdir(supportRoot);
    const written = entries.find((n) => n.startsWith('proj-'));
    expect(written).toBeTruthy();
    expect(reported[1]).toBe(written);

    // process.cwd() inside the spawned CLI is realpath-normalized, so hash
    // the real path of tmpDir — the same key projectKeyFor selects.
    expect(written).toBe(projectDirName(fsSync.realpathSync(tmpDir)));
  });

  it('import on a forged bundle prints the typed reason and exits 2', async () => {
    const badZip = path.join(tmpDir, 'bad.zip');
    await fs.writeFile(badZip, buildZip({ 'README.md': '# forged\n' }));
    const r = await runTelemetry(['import', badZip]);
    expect(r.code).toBe(2);
    expect(r.stdout + r.stderr).toMatch(/import:\s+missing_manifest|missing_manifest/);
  });

  it('import without a path prints usage and exits 1', async () => {
    const r = await runTelemetry(['import']);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
  });
});

describe('ukit telemetry export-run', () => {
  // W2-A03: the operand becomes a journal/state filename inside
  // agent-runtime — a traversal opId must be rejected as a usage error
  // (exit 1) before any path math, and must never produce a bundle. The
  // charset is the eventStore rule (TASK-C91-010): ^[A-Za-z0-9._:-]+$
  // with `..` denied.
  it.each([
    '../..',
    '../../etc/passwd',
    'a..b',
    'a/b',
    'a\\b',
    'a b',
    'op;id',
  ])('rejects unsafe operationId %s with usage + exit 1 and writes no bundle', async (bad) => {
    const r = await runTelemetry(['export-run', bad]);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
    expect(r.stdout + r.stderr).toMatch(/invalid_operation_id/);
    expect(r.stdout + r.stderr).not.toMatch(/export-run: written/);
    // Nothing was bundled anywhere under the support root.
    const supportRoot = path.join(homeDir, 'Documents', 'UKit Support');
    if (fsSync.existsSync(supportRoot)) {
      for (const proj of await fs.readdir(supportRoot)) {
        const kids = await fs.readdir(path.join(supportRoot, proj));
        expect(kids.filter((k) => k.startsWith('run-'))).toEqual([]);
      }
    }
  });

  it('export-run without an operand prints usage and exits 1', async () => {
    const r = await runTelemetry(['export-run']);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
  });

  it('a well-formed operationId reaches the bundle lane', async () => {
    const documents = path.join(homeDir, 'Documents');
    await fs.mkdir(documents, { recursive: true });
    const r = await runTelemetry(['export-run', 'plan-1:node-2']);
    // No journal exists for this id — the lane may write an
    // all-missing bundle or skip it; either way the operand was accepted
    // (never the invalid_operation_id usage rejection).
    expect(r.code).not.toBe(1);
    expect(r.stdout + r.stderr).not.toMatch(/invalid_operation_id/);
  });
});

describe('ukit telemetry evaluate', () => {
  // Row 8 (TASK-014): the evaluator lane is provider-gated — with no
  // observability.evaluator config it reports skipped/no-provider and
  // exits 0 (a lane that never ran is not a failure), in both human and
  // --json output. No provider was configured, so no network call and no
  // KB write can happen at all.
  it('no evaluator config → skipped/no-provider, exit 0, --json status block', async () => {
    seedConfig(tmpDir); // stage default, no evaluator node

    const plain = await runTelemetry(['evaluate']);
    expect(plain.code).toBe(0);
    expect(plain.stdout).toMatch(/evaluate:\s+skipped/);
    expect(plain.stdout).toMatch(/no-provider/);

    const json = await runTelemetry(['evaluate', '--json']);
    expect(json.code).toBe(0);
    const parsed = JSON.parse(json.stdout);
    expect(parsed.status).toBe('skipped');
    expect(parsed.reason).toBe('no-provider');
    expect(parsed.findings_accepted).toBe(0);
    expect(parsed.kb_ids).toEqual([]);

    // Zero KB writes on a skipped run.
    expect(
      fsSync.existsSync(
        path.join(tmpDir, '.ukit', 'storage', 'observability', 'optimization-kb.jsonl'),
      ),
    ).toBe(false);
  });

  it('rejects unknown flags with usage + exit 1', async () => {
    const r = await runTelemetry(['evaluate', '--bogus']);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
  });
});

// TASK-C98-006 (SPEC §5 FR-07, §8-§10): `ukit telemetry usage [--json]` — the
// read-only usage-readiness scan. Fixtures here are synthetic schema-contract
// fixtures, never real producer output (SPEC §11).
describe('telemetry usage (C98 FR-07)', () => {
  function usageRec(sequence) {
    return rec(sequence, {
      semantic_name: 'model.completed',
      payload: {
        operation: 'model',
        usage_categories: {
          fresh_input_tokens: { value: 120, source: 'PROVIDER' },
          cache_read_tokens: { value: null, source: 'UNKNOWN' },
          output_tokens: { value: 77, source: 'PROVIDER' },
        },
      },
    });
  }

  async function seedUsageStore(projectRoot) {
    await fs.mkdir(path.join(projectRoot, SEGMENTS_REL, '..'), { recursive: true });
    const root = path.join(projectRoot, SEGMENTS_REL);
    await appendRecord(root, usageRec(1));
    await rotateIfNeeded(root, { maxSegmentBytes: 1 });
  }

  // Recursive sha256+mtime fingerprint of every file under dir.
  async function snapshotTree(dir) {
    const out = {};
    const walk = async (d, prefix) => {
      for (const entry of await fs.readdir(d, { withFileTypes: true })) {
        const key = prefix ? `${prefix}/${entry.name}` : entry.name;
        const full = path.join(d, entry.name);
        if (entry.isDirectory()) {
          await walk(full, key);
        } else {
          const [buf, st] = await Promise.all([fs.readFile(full), fs.stat(full)]);
          out[key] = `${crypto.createHash('sha256').update(buf).digest('hex')}:${st.mtimeMs}`;
        }
      }
    };
    await walk(dir, '');
    return out;
  }

  it('case 1: --json on one synthetic provider-categorized model.completed reports categorized', async () => {
    await seedUsageStore(tmpDir);
    const r = await runTelemetry(['usage', '--json']);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.verdict).toBe('categorized');
    expect(parsed.categories.output_tokens.by_source.PROVIDER.total).toBe(77);
    expect(parsed.records_scanned).toBe(1);
  });

  it('case 2: --json on an empty project reports no_data and creates no .ukit directory', async () => {
    const r = await runTelemetry(['usage', '--json']);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.verdict).toBe('no_data');
    expect(parsed.records_scanned).toBe(0);
    expect(fsSync.existsSync(path.join(tmpDir, '.ukit'))).toBe(false);
  });

  it('case 3: corrupt sealed segment stays exit 0, unquarantined, store byte-identical', async () => {
    await seedSegments(tmpDir);
    const segDir = path.join(tmpDir, SEGMENTS_REL);
    const sealed = (await fs.readdir(segDir)).find((n) => /^seg-.*\.jsonl/.test(n));
    expect(sealed).toBeTruthy();
    const segPath = path.join(segDir, sealed);
    const buf = await fs.readFile(segPath);
    buf[0] ^= 0xff;
    await fs.writeFile(segPath, buf);

    const obsDir = path.join(tmpDir, '.ukit', 'storage', 'observability');
    const before = await snapshotTree(obsDir);
    const r = await runTelemetry(['usage', '--json']);
    expect(r.code).toBe(0);
    const parsed = JSON.parse(r.stdout);
    expect(parsed.coverage.unquarantined_segments).toBe(1);
    expect(fsSync.existsSync(path.join(segDir, 'quarantine'))).toBe(false);
    expect(await snapshotTree(obsDir)).toEqual(before);
  });

  it('case 4: human output on an empty store is honest; --json is exactly one document', async () => {
    const r = await runTelemetry(['usage']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('Readiness: no_data');
    expect(r.stdout).toContain('unknown');
    expect(r.stdout).toContain('not a provider prompt cache');
    expect(r.stdout).not.toMatch(/billing/i);

    const json = await runTelemetry(['usage', '--json']);
    expect(json.code).toBe(0);
    const parsed = JSON.parse(json.stdout);
    expect(parsed.report_version).toBe('df-usage-1');
  });

  it('case 5: unknown flag and extra positional are usage errors with exit 1', async () => {
    const badFlag = await runTelemetry(['usage', '--bogus']);
    expect(badFlag.code).toBe(1);
    expect(badFlag.stdout + badFlag.stderr).toMatch(/usage/i);

    const extra = await runTelemetry(['usage', 'extra']);
    expect(extra.code).toBe(1);
    expect(extra.stdout + extra.stderr).toMatch(/usage/i);
  });

  it('case 6: segments path present as a regular file exits 2 with a typed stderr line, no stack', async () => {
    await fs.mkdir(path.join(tmpDir, '.ukit', 'storage', 'observability'), { recursive: true });
    await fs.writeFile(path.join(tmpDir, '.ukit', 'storage', 'observability', 'segments'), 'not a directory');
    const r = await runTelemetry(['usage', '--json']);
    expect(r.code).toBe(2);
    expect(r.stderr.startsWith('[UKit] telemetry usage failed:')).toBe(true);
    expect(r.stderr).not.toMatch(/\n\s+at /);
  });

  it('case 7: telemetry --help and top-level help both mention the usage subcommand', async () => {
    const help = await runTelemetry(['--help']);
    expect(help.code).toBe(0);
    expect(help.stdout).toMatch(/usage\s+Read-only usage readiness/);

    const top = await execFileAsync('node', [binPath, '--help'], { cwd: tmpDir, env: env() });
    expect(top.stdout).toMatch(/Flight recorder \(.*\busage\b/);
  });
});

describe('ukit telemetry dispatch', () => {
  it('unknown subcommand prints usage and exits 1', async () => {
    const r = await runTelemetry(['bogus']);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
  });

  it('bare ukit telemetry prints usage and exits non-zero (W2-A04)', async () => {
    const r = await runTelemetry([]);
    expect(r.code).toBe(1);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
  });

  it('ukit telemetry --help still exits 0 with usage', async () => {
    const r = await runTelemetry(['--help']);
    expect(r.code).toBe(0);
    expect(r.stdout + r.stderr).toMatch(/usage/i);
  });

  it('ukit help lists the telemetry command', async () => {
    const { stdout } = await execFileAsync('node', [binPath, 'help'], { cwd: tmpDir, env: env() });
    expect(stdout).toMatch(/telemetry/);
  });
});
