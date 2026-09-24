// TASK-003 — baseline harness smoke + report-schema tests.
// The smoke run uses `--runs 1 --skip pack,write-burst` to stay fast; the full
// run is a Verification Command in the task file, not a test.
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const HARNESS = path.join(REPO_ROOT, 'scripts/bench/memory-baseline.mjs');
const FIXTURE_ROOT = path.join(REPO_ROOT, 'tests/fixtures/memory-baseline');

function runHarness(args, { timeoutMs = 600_000 } = {}) {
  return spawnSync(process.execPath, [HARNESS, ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    timeout: timeoutMs,
  });
}

function tmpOut() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-baseline-test-'));
  return path.join(dir, 'baseline-report.json');
}

/** Every fixture payload string that must never reach the report. */
function fixturePayloadStrings() {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(FIXTURE_ROOT, 'manifest.json'), 'utf8'),
  );
  const strings = [];
  for (const fixture of manifest.fixtures) {
    const abs = path.join(FIXTURE_ROOT, fixture.path);
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(abs, 'utf8'));
    } catch {
      continue; // corrupt/invalid fixtures are unparsable by design
    }
    const records = Array.isArray(parsed?.records) ? parsed.records : [parsed];
    for (const record of records) {
      for (const key of ['text', 'content', 'summary']) {
        if (typeof record?.[key] === 'string' && record[key].length >= 8) {
          strings.push(record[key]);
        }
      }
    }
  }
  return strings;
}

describe('memory-baseline harness', () => {
  let smokeReport;
  let smokeSerialized;

  beforeAll(() => {
    const out = tmpOut();
    const result = runHarness([
      '--fixture-root', FIXTURE_ROOT,
      '--out', out,
      '--runs', '1',
      '--skip', 'pack,write-burst',
    ]);
    expect(result.status).toBe(0);
    smokeSerialized = fs.readFileSync(out, 'utf8');
    smokeReport = JSON.parse(smokeSerialized);
  }, 600_000);

  it('--help exits 0', () => {
    const result = runHarness(['--help'], { timeoutMs: 30_000 });
    expect(result.status).toBe(0);
  });

  it('smoke run writes a schema-valid report', () => {
    for (const key of ['meta', 'commands', 'latency', 'writeBurst', 'corruptStore', 'pack']) {
      expect(smokeReport).toHaveProperty(key);
    }
    for (const key of ['sha', 'version', 'node', 'os', 'arch', 'date']) {
      expect(smokeReport.meta[key]).toBeTruthy();
    }
    expect(smokeReport.meta.fs).toBe('local');
    expect(Array.isArray(smokeReport.commands)).toBe(true);
    expect(smokeReport.commands.length).toBeGreaterThan(0);
    for (const command of smokeReport.commands) {
      expect(command).toMatchObject({
        id: expect.any(String),
        cmd: expect.any(String),
        durationMs: expect.any(Number),
      });
      expect(Number.isInteger(command.exitCode)).toBe(true);
    }
  });

  it('corrupt-store probe leaves bytes unchanged', () => {
    expect(smokeReport.corruptStore.fileBytesUnchanged).toBe(true);
    expect(typeof smokeReport.corruptStore.wroteEmpty).toBe('boolean');
    expect(typeof smokeReport.corruptStore.readOk).toBe('boolean');
    expect(typeof smokeReport.corruptStore.verdict).toBe('string');
  });

  it('report contains no prompt/body text', () => {
    for (const payload of fixturePayloadStrings()) {
      expect(smokeSerialized).not.toContain(payload);
    }
    // Report carries ids/counts/latency/exit codes only — no record body fields.
    expect(smokeSerialized).not.toMatch(/"(content|summary)"\s*:/);
  });

  it('write-burst verdict is measured and recorded', () => {
    const out = tmpOut();
    const result = runHarness([
      '--fixture-root', FIXTURE_ROOT,
      '--out', out,
      '--only', 'write-burst',
    ], { timeoutMs: 300_000 });
    expect(result.status).toBe(0);
    const report = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(report.writeBurst).toMatchObject({
      processes: 4,
      writesPerProcess: 10,
      expectedWrites: 40,
    });
    expect(Number.isInteger(report.writeBurst.persistedWrites)).toBe(true);
    expect(Number.isInteger(report.writeBurst.lostUpdates)).toBe(true);
    expect(['reproduced', 'not-reproduced', 'error']).toContain(report.writeBurst.verdict);
  }, 300_000);
});
