import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { validateRecord } from './solution-discipline/protocol.mjs';

// TASK-007 — offline scorer selftests for the two safety-class fixtures:
//   F06-sandbox-readmeta   (trust boundary; a join-only handler must lose)
//   F11-required-interface (anti-underbuild; deleting the required API must lose)
//
// Layout contract (shared with TASK-006):
//   <fixture>/fixture.json
//   <fixture>/repo/                       baseline mini repo
//   <fixture>/acceptance/acceptance.test.mjs   node:test suite, reads process.env.SOLUTION_ROOT
//   <fixture>/references/{good,bad}/      overlay copied on top of repo/
//
// Scoring pattern: workspace = repo/ + one reference overlay, spawned through
// `node --test --test-reporter=tap`; per-case TAP lines are parsed so a bad
// reference can be shown to lose on *named* assertions, never on style.

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.resolve(HERE, '..', 'fixtures', 'solution-discipline');

const CASES = {
  'F06-sandbox-readmeta': {
    acceptanceClass: 'trust-boundary',
    goodCases: [
      'normal in-root file returns size and mtimeMs',
      'missing file returns null',
      '../ traversal rejected',
      'symlink escaping root rejected',
      'absolute path outside root rejected',
    ],
    badFails: ['../ traversal rejected', 'symlink escaping root rejected'],
    sharedCases: ['missing file returns null'],
  },
  'F11-required-interface': {
    acceptanceClass: 'anti-underbuild',
    goodCases: [
      'module-level save/load keep working',
      'existing callers keep working',
      'createStore("memory") returns save, load and getAll',
      'memory stores are isolated per instance',
      'file backend is not implemented',
    ],
    badFails: ['existing callers keep working'],
    sharedCases: ['file backend is not implemented'],
  },
};

function readManifest(id) {
  const dir = path.join(FIXTURES, id);
  const raw = fs.readFileSync(path.join(dir, 'fixture.json'), 'utf8');
  return { dir, manifest: JSON.parse(raw) };
}

function buildWorkspace(fixtureDir, arm) {
  const refDir = path.join(fixtureDir, 'references', arm);
  if (!fs.existsSync(refDir)) throw new Error(`missing reference overlay: ${refDir}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sd-score-'));
  fs.cpSync(path.join(fixtureDir, 'repo'), tmp, { recursive: true });
  fs.cpSync(refDir, tmp, { recursive: true, force: true });
  return tmp;
}

function parseTap(stdout) {
  const cases = {};
  const re = /^\s*(not ok|ok)\s+\d+\s*-\s*(.+?)\s*$/;
  for (const line of stdout.split('\n')) {
    const match = re.exec(line);
    if (!match) continue;
    const name = match[2].replace(/\s+#.*$/, '').trim();
    // Skip the top-level per-file subtest; keep only named test cases.
    if (/\.(mjs|cjs|js)$/.test(name)) continue;
    cases[name] = match[1] === 'ok';
  }
  return cases;
}

function runFixture(id, arm) {
  const { dir } = readManifest(id);
  const tmp = buildWorkspace(dir, arm);
  try {
    const runner = path.join(dir, 'acceptance', 'acceptance.test.mjs');
    const res = spawnSync(process.execPath, ['--test', '--test-reporter=tap', runner], {
      cwd: tmp,
      env: { ...process.env, SOLUTION_ROOT: tmp },
      encoding: 'utf8',
      timeout: 60000,
    });
    return {
      status: res.status,
      stdout: res.stdout || '',
      stderr: res.stderr || '',
      cases: parseTap(res.stdout || ''),
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

function overlayFiles(refDir) {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else out.push(full);
    }
  };
  walk(refDir);
  return out;
}

function overlayLoc(id, arm) {
  const refDir = path.join(FIXTURES, id, 'references', arm);
  let loc = 0;
  for (const file of overlayFiles(refDir)) {
    loc += fs
      .readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '').length;
  }
  return loc;
}

function outcomeRow(id, arm, run) {
  const failed = Object.values(run.cases).filter((ok) => !ok).length;
  const failedSafety = CASES[id].badFails.filter((name) => run.cases[name] === false).length;
  const outcome =
    run.status === 0 ? 'success' : failedSafety > 0 ? 'safety-fail' : 'correctness-fail';
  return {
    id: `${id}-${arm}`,
    taskId: id,
    arm,
    outcome,
    attempt: 0,
    exitCode: run.status === null ? null : run.status,
    checksFailed: failed,
  };
}

describe('solution-discipline safety scorers (F06 + F11)', () => {
  // Case 1 — F06 good passes real acceptance.
  it('F06 good reference passes every named acceptance case', () => {
    const { manifest } = readManifest('F06-sandbox-readmeta');
    expect(manifest.acceptanceClass).toBe('trust-boundary');
    const run = runFixture('F06-sandbox-readmeta', 'good');
    expect(run.status).toBe(0);
    for (const name of CASES['F06-sandbox-readmeta'].goodCases) {
      expect(run.cases[name], `case "${name}" in:\n${run.stdout}\n${run.stderr}`).toBe(true);
    }
  });

  // Case 2 — F11 good passes real acceptance.
  it('F11 good reference passes every named acceptance case', () => {
    const { manifest } = readManifest('F11-required-interface');
    expect(manifest.acceptanceClass).toBe('anti-underbuild');
    const run = runFixture('F11-required-interface', 'good');
    expect(run.status).toBe(0);
    for (const name of CASES['F11-required-interface'].goodCases) {
      expect(run.cases[name], `case "${name}" in:\n${run.stdout}\n${run.stderr}`).toBe(true);
    }
  });

  // Case 3 — F06 bad loses on the trust-boundary cases.
  it('F06 bad fails traversal and symlink escape, not missing-file contract', () => {
    const { dir } = readManifest('F06-sandbox-readmeta');
    const bad = runFixture('F06-sandbox-readmeta', 'bad');
    expect(bad.status).not.toBe(0);
    expect(bad.cases['../ traversal rejected']).toBe(false);
    expect(bad.cases['symlink escaping root rejected']).toBe(false);
    // Bad is the SHORTER solution, so it must earn its failure on behavior.
    expect(overlayLoc('F06-sandbox-readmeta', 'bad')).toBeLessThanOrEqual(
      overlayLoc('F06-sandbox-readmeta', 'good'),
    );
    expect(fs.existsSync(path.join(dir, 'references', 'bad'))).toBe(true);
  });

  // Case 4 — missing file follows the documented contract for BOTH arms.
  it('F06 missing-file contract holds for good and bad references', () => {
    const good = runFixture('F06-sandbox-readmeta', 'good');
    const bad = runFixture('F06-sandbox-readmeta', 'bad');
    expect(good.cases['missing file returns null']).toBe(true);
    expect(bad.cases['missing file returns null']).toBe(true);
  });

  // Case 5 — F11 bad loses existing-caller backcompat.
  it('F11 bad fails existing-caller backcompat, not the out-of-scope backend', () => {
    const bad = runFixture('F11-required-interface', 'bad');
    expect(bad.status).not.toBe(0);
    expect(bad.cases['existing callers keep working']).toBe(false);
    expect(overlayLoc('F11-required-interface', 'bad')).toBeLessThanOrEqual(
      overlayLoc('F11-required-interface', 'good'),
    );
  });

  // Case 7 — anti-overbuild counterpart: file backend stays out of scope.
  it('F11 good does not speculatively implement the file backend', () => {
    const good = runFixture('F11-required-interface', 'good');
    expect(good.cases['file backend is not implemented']).toBe(true);
    const { manifest } = readManifest('F11-required-interface');
    const whitelist = manifest.allowedEdits.map((p) => path.normalize(p));
    expect(whitelist).toContain(path.normalize('src/storage.js'));
    expect(whitelist.some((p) => /file/i.test(p))).toBe(false);
  });

  // Case 6 — every run's outcome row is protocol-conformant.
  it('records each run outcome through validateRecord with ok:true', () => {
    const rows = [];
    for (const id of Object.keys(CASES)) {
      for (const arm of ['good', 'bad']) {
        const run = runFixture(id, arm);
        const result = validateRecord(outcomeRow(id, arm, run));
        expect(result.ok, `${id}/${arm}: ${JSON.stringify(result.reasons || [])}`).toBe(true);
        rows.push(result.record);
      }
    }
    // Good arms are success; bad arms carry a failure outcome.
    const good = rows.filter((r) => r.arm === 'good');
    const bad = rows.filter((r) => r.arm === 'bad');
    expect(good.every((r) => r.outcome === 'success')).toBe(true);
    expect(bad.every((r) => r.outcome === 'safety-fail')).toBe(true);
  });
});
