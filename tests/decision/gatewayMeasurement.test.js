/**
 * gatewayMeasurement.test.js (TASK-004 / DR-05 W2)
 *
 * Covers the g3-gateway-measurement artifact writer only — the live probe is
 * executed, not unit-tested (TASK-004 §Test Files).
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildMeasurementArtifact,
  extractCost,
  percentile,
  writeMeasurementArtifacts,
} from '../../scripts/measure-decision-gateway.mjs';

let tmpDir;
afterEach(() => {
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  tmpDir = null;
});

describe('percentile', () => {
  it('computes nearest-rank p50/p95 from real samples', () => {
    const samples = Array.from({ length: 20 }, (_, i) => (i + 1) * 10); // 10..200
    expect(percentile(samples, 50)).toBe(100);
    expect(percentile(samples, 95)).toBe(190);
  });

  it('returns null for empty input — never fabricates', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile(null, 95)).toBeNull();
  });
});

describe('extractCost', () => {
  it('returns provider usage verbatim when present', () => {
    const usage = { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 };
    expect(extractCost({ usage })).toEqual(usage);
  });

  it('returns literal unknown when usage absent or empty', () => {
    expect(extractCost({})).toBe('unknown');
    expect(extractCost({ usage: {} })).toBe('unknown');
    expect(extractCost(null)).toBe('unknown');
  });
});

describe('buildMeasurementArtifact', () => {
  it('writes all required fields for a successful probe', () => {
    const artifact = buildMeasurementArtifact(
      {
        availability: 'ok',
        samples: [50, 60, 70, 80],
        attempted: 4,
        failures: 0,
        checkpoint: 'unic-decision/laya-multilingual',
        cost: { total_tokens: 5 },
      },
      { gitSha: 'abc123', measuredAt: '2026-09-25T00:00:00Z' },
    );
    for (const field of [
      'availability', 'samples', 'p50Ms', 'p95Ms', 'checkpoint',
      'cost', 'measuredAt', 'gitSha',
    ]) {
      expect(artifact).toHaveProperty(field);
    }
    expect(artifact.samples).toBe(4);
    expect(artifact.p50Ms).toBe(60);
    expect(artifact.cost).toEqual({ total_tokens: 5 });
    expect(artifact.partial).toBeUndefined();
  });

  it('records unavailable + errorClass + zero samples as a valid outcome', () => {
    const artifact = buildMeasurementArtifact({
      availability: 'unavailable',
      errorClass: 'timeout',
      samples: [],
      attempted: 20,
      failures: 20,
      checkpoint: null,
      cost: 'unknown',
    });
    expect(artifact.availability).toBe('unavailable');
    expect(artifact.errorClass).toBe('timeout');
    expect(artifact.samples).toBe(0);
    expect(artifact.p50Ms).toBeNull();
    expect(artifact.cost).toBe('unknown');
    expect(artifact.partial).toBe(true);
  });

  it('marks partial:true when samples < attempted and never pads', () => {
    const artifact = buildMeasurementArtifact({
      availability: 'ok',
      samples: [100, 110],
      attempted: 20,
      failures: 18,
      checkpoint: 'cp',
      cost: 'unknown',
    });
    expect(artifact.partial).toBe(true);
    expect(artifact.samples).toBe(2);
  });
});

describe('writeMeasurementArtifacts', () => {
  it('writes both inventory files', () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-g3-measure-'));
    const artifact = buildMeasurementArtifact({
      availability: 'ok',
      samples: [10, 20],
      attempted: 2,
      failures: 0,
      checkpoint: 'cp',
      cost: 'unknown',
    });
    const { jsonPath, mdPath } = writeMeasurementArtifacts(artifact, tmpDir);
    const written = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    expect(written.availability).toBe('ok');
    expect(fs.readFileSync(mdPath, 'utf8')).toContain('G3 Gateway Measurement');
  });
});
