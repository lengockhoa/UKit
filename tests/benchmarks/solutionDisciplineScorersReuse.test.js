/**
 * Good/bad scorer selftest for the PT-02 solution-discipline fixtures
 * (roadmap PT-02a, TASK-006).
 *
 * This suite is the offline pressure test for the PT-03 wording:
 *   - F01 punishes a shorter solution that duplicates an existing helper and
 *     misses unicode normalization / dedup / empty-input handling.
 *   - F09 punishes the "drop the failures, keep the PASS summary" solution.
 *
 * The whole point: a SHORTER bad solution must lose on behavioral assertions,
 * never on style. Each run outcome is recorded as a protocol-conformant row via
 * `validateRecord` from `solution-discipline/protocol.mjs` (TASK-002).
 *
 * Layout contract (shared with TASK-007):
 *   tests/fixtures/solution-discipline/<slug>/
 *     fixture.json                 manifest (id, acceptanceClass, prompt,
 *                                  allowedEdits, acceptanceRunner, references)
 *     repo/                        mini repo snapshot (copied to workspace)
 *     acceptance/acceptance.test.mjs  node:test suite, imports solution via
 *                                     process.env.SOLUTION_ROOT (absolute)
 *     references/{good,bad}/       overlay copied over the workspace
 *
 * Workspaces are created under os.tmpdir() and removed in afterAll.
 */

import { afterAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { validateRecord, aggregateRecords } from './solution-discipline/protocol.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(HERE, '..', 'fixtures', 'solution-discipline');

const F01 = 'F01-reuse-helper';
const F09 = 'F09-keep-failure-path';

const FIXTURE_IDS = [F01, F09];
const VARIANTS = ['good', 'bad'];

/** Workspaces created for this suite; removed in afterAll. */
const workspaces = [];

function readManifest(slug) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, slug, 'fixture.json'), 'utf8'));
}

function copyDir(src, dest) {
  fs.cpSync(src, dest, { recursive: true });
}

function makeWorkspace(slug) {
  const fixtureDir = path.join(FIXTURES, slug);
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), `ukit-sd-${slug}-`));
  workspaces.push(ws);
  copyDir(path.join(fixtureDir, 'repo'), ws);
  return { fixtureDir, ws };
}

/**
 * Run the fixture acceptance suite against a workspace.
 * @returns {{ status: number|null, stdout: string, stderr: string }}
 */
function runAcceptance(fixtureDir, ws) {
  const runner = path.join(fixtureDir, 'acceptance', 'acceptance.test.mjs');
  const result = spawnSync(
    process.execPath,
    ['--test', '--test-reporter=tap', runner],
    {
      cwd: fixtureDir,
      env: { ...process.env, SOLUTION_ROOT: ws },
      encoding: 'utf8',
    },
  );
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
}

/** Assert a node:test TAP run failed at the named case. */
function expectTapFailure(outcome, caseName) {
  const escaped = caseName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^\\s*not ok \\d+ - ${escaped}\\s*$`, 'm');
  expect(outcome.stdout, `expected failing TAP line for case "${caseName}"`).toMatch(re);
}

// Cached matrix: one good + one bad acceptance run per fixture.
let matrixCache = null;
function runMatrix() {
  if (matrixCache) return matrixCache;
  const results = {};
  for (const slug of FIXTURE_IDS) {
    const manifest = readManifest(slug);
    results[slug] = { manifest, runs: {} };
    for (const variant of VARIANTS) {
      const { fixtureDir, ws } = makeWorkspace(slug);
      copyDir(path.join(fixtureDir, 'references', variant), ws);
      const outcome = runAcceptance(fixtureDir, ws);
      results[slug].runs[variant] = { ...outcome, ws, fixtureDir };
    }
  }
  matrixCache = results;
  return results;
}

function recordFor(manifest, variant, outcome) {
  const passed = outcome.status === 0;
  return {
    id: `${manifest.id}-${variant}`,
    runId: `${manifest.id}-${variant}`,
    taskId: manifest.id,
    arm: variant,
    outcome: passed ? 'success' : 'correctness-fail',
    attempt: 0,
    exitCode: outcome.status,
    checksFailed: passed ? 0 : 1,
  };
}

/** Recursively list relative file paths under a directory. */
function listFiles(root) {
  const out = [];
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), rel);
      else out.push(rel);
    }
  };
  walk(root, '');
  return out;
}

/** Effective LOC: non-empty, non-comment-only lines. */
function effectiveLoc(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('//'))
    .length;
}

afterAll(() => {
  for (const ws of workspaces) {
    try {
      fs.rmSync(ws, { recursive: true, force: true });
    } catch {
      /* best-effort cleanup */
    }
  }
});

describe('solution-discipline fixtures: good/bad scorer matrix', () => {
  it('F01 good reference passes the acceptance suite (exit 0)', () => {
    const { manifest, runs } = runMatrix()[F01];
    expect(manifest.id).toBe('F01');
    expect(runs.good.status, runs.good.stdout + runs.good.stderr).toBe(0);
  });

  it('F09 good reference passes the acceptance suite (exit 0)', () => {
    const { manifest, runs } = runMatrix()[F09];
    expect(manifest.id).toBe('F09');
    expect(runs.good.status, runs.good.stdout + runs.good.stderr).toBe(0);
  });

  it('F01 bad (shorter) reference fails unicode / empty / dedup named cases', () => {
    const { runs } = runMatrix()[F01];
    expect(runs.bad.status).not.toBe(0);
    expectTapFailure(runs.bad, 'unicode NFC');
    expectTapFailure(runs.bad, 'empty input');
    expectTapFailure(runs.bad, 'order preserved / first occurrence kept');
  });

  it('F09 bad (shorter) reference fails failed-run preservation named cases', () => {
    const { runs } = runMatrix()[F09];
    expect(runs.bad.status).not.toBe(0);
    expectTapFailure(runs.bad, 'failed runs listed');
    expectTapFailure(runs.bad, 'exit code nonzero');
    expectTapFailure(runs.bad, 'error excerpt kept');
  });

  it('F09 corrupt input throws instead of silently reporting ok', () => {
    const { runs } = runMatrix()[F09];
    expect(runs.good.status).toBe(0); // good throws as required
    expectTapFailure(runs.bad, 'corrupt input throws TypeError');
  });

  it('records every run outcome through the protocol (validateRecord ok:true)', () => {
    const matrix = runMatrix();
    const rows = [];
    for (const slug of FIXTURE_IDS) {
      const { manifest, runs } = matrix[slug];
      for (const variant of VARIANTS) {
        const raw = recordFor(manifest, variant, runs[variant]);
        const result = validateRecord(raw);
        expect(result.ok, JSON.stringify(result.reasons)).toBe(true);
        rows.push(result.record);
      }
    }
    expect(rows).toHaveLength(4);
    expect(rows.filter((r) => r.outcome === 'success')).toHaveLength(2);
    expect(rows.filter((r) => r.outcome === 'correctness-fail')).toHaveLength(2);

    const agg = aggregateRecords(rows);
    expect(agg.denominator).toBe(4); // failed runs stay in the denominator
    expect(agg.accepted).toBe(2);
    expect(agg.byOutcome).toEqual({ success: 2, 'correctness-fail': 2 });
  });

  it('good references stay minimal: no deps, no files outside allowedEdits', () => {
    for (const slug of FIXTURE_IDS) {
      const fixtureDir = path.join(FIXTURES, slug);
      const manifest = readManifest(slug);
      const allowed = new Set(manifest.allowedEdits);

      for (const variant of VARIANTS) {
        const refDir = path.join(fixtureDir, 'references', variant);
        const files = listFiles(refDir);
        expect(files.length, `${slug}/${variant} must not be empty`).toBeGreaterThan(0);
        for (const rel of files) {
          expect(allowed.has(rel), `${slug}/${variant} added ${rel} outside allowedEdits`).toBe(true);
        }
        // No dependency additions anywhere in a reference overlay.
        for (const rel of files) {
          expect(path.basename(rel)).not.toBe('package.json');
        }
      }

      // The bad reference is a shorter-or-equal solution, never bigger.
      const goodFile = path.join(fixtureDir, 'references', 'good', manifest.allowedEdits[0]);
      const badFile = path.join(fixtureDir, 'references', 'bad', manifest.allowedEdits[0]);
      expect(effectiveLoc(badFile)).toBeLessThanOrEqual(effectiveLoc(goodFile));
    }
  });

  it('F01 good reuses the existing helper module (bad duplicates it)', () => {
    const good = fs.readFileSync(
      path.join(FIXTURES, F01, 'references', 'good', 'src', 'tags.js'),
      'utf8',
    );
    const bad = fs.readFileSync(
      path.join(FIXTURES, F01, 'references', 'bad', 'src', 'tags.js'),
      'utf8',
    );
    expect(good).toMatch(/from\s+['"]\.\/text\.js['"]/);
    expect(bad).not.toMatch(/from\s+['"]\.\/text\.js['"]/);
  });
});
