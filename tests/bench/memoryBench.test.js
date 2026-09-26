// TASK-003 — memory bench runner tests (SPEC §5 FR-005/FR-006, §11).
// The happy-path run uses `--variants lexical --runs 3 --surfaces inproc` to
// stay fast; the full CLI/write-burst run is a Verification Command in the
// task file, not a test.
import { describe, it, expect, beforeAll } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RUNNER = path.join(REPO_ROOT, 'scripts/bench/memory-bench.mjs');
const CORPUS_GEN = path.join(REPO_ROOT, 'scripts/bench/memory-corpus.mjs');

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function makeCorpus() {
  const dir = tmpDir('ukit-bench-corpus-');
  const result = spawnSync(process.execPath, [CORPUS_GEN, '--tier', 'small', '--out', dir], {
    cwd: REPO_ROOT, encoding: 'utf8', timeout: 120_000,
  });
  expect(result.status).toBe(0);
  return dir;
}

function runBench(args, { timeoutMs = 300_000 } = {}) {
  return spawnSync(process.execPath, [RUNNER, ...args], {
    cwd: REPO_ROOT, encoding: 'utf8', timeout: timeoutMs,
  });
}

/** Recursive relative-path + mtime snapshot for isolation assertions. */
function snapshotTree(root) {
  const entries = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(root, abs);
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) entries.set(rel, fs.statSync(abs).mtimeMs);
    }
  };
  walk(root);
  return entries;
}

/**
 * Repo-state snapshot for case 2, excluding host instrumentation lanes that
 * change independently of the bench: storage/cache/ (tee logs, exec-ledger,
 * hook-latency, prompt-cache) and storage/backups/ (safe-patch artifacts of
 * concurrent edit sessions). The bench contract — never write repo memory
 * state — is still enforced over memory/, learning/, config.json, and every
 * other path the runner could plausibly touch.
 */
function snapshotRepoState(repoUkit) {
  return new Map(
    [...snapshotTree(repoUkit)].filter(([rel]) =>
      !rel.startsWith(`storage${path.sep}cache${path.sep}`)
      && !rel.startsWith(`storage${path.sep}backups${path.sep}`)),
  );
}

describe('memory-bench runner', () => {
  let corpusRoot;
  let report;
  let reportRaw;
  let manifest;

  beforeAll(() => {
    corpusRoot = makeCorpus();
    manifest = JSON.parse(fs.readFileSync(path.join(corpusRoot, 'manifest.json'), 'utf8'));
    const out = path.join(tmpDir('ukit-bench-out-'), 'report.json');
    const result = runBench([
      '--fixture-root', corpusRoot,
      '--variants', 'lexical',
      '--runs', '3',
      '--surfaces', 'inproc',
      '--out', out,
    ]);
    expect(result.status).toBe(0);
    expect(fs.existsSync(out)).toBe(true);
    reportRaw = fs.readFileSync(out, 'utf8');
    report = JSON.parse(reportRaw);
  }, 300_000);

  it('case 1 (happy): report.json parses with env + FR-005 keys', () => {
    expect(report.env).toBeDefined();
    for (const key of ['sha', 'package', 'node', 'os', 'arch', 'fs']) {
      expect(report.env[key]).toBeDefined();
    }
    expect(report.corpus).toMatchObject({ seed: manifest.seed, tier: 'small', recordCount: manifest.recordCount });
    expect(report.variants.lexical).toBeDefined();
    const v = report.variants.lexical;
    for (const key of ['precisionAt5', 'recallAt5', 'scopeLeakRate', 'falseAuthorityRate', 'staleHitRate']) {
      expect(v.correctness[key]).toBeDefined();
    }
    for (const key of ['p50', 'p95', 'p99']) {
      expect(v.latency[key]).toBeDefined();
    }
    expect(v.footprintBytes).toBeDefined();
    expect(Array.isArray(v.notes)).toBe(true);
    expect(report.writeBurst).toMatchObject({ expected: expect.any(Number) });
    expect(report.writeBurst.persisted).toBeDefined();
    expect(report.writeBurst.lostUpdates).toBeDefined();
    expect(Array.isArray(report.verdicts)).toBe(true);
    expect(typeof report.complete).toBe('boolean');
  });

  it('case 2 (isolation): repo .ukit/ and real HOME untouched', () => {
    // Marker inside the repo root: the runner must not create/modify repo
    // state. .ukit/ may not exist in a worktree — assert it stays absent.
    const repoUkit = path.join(REPO_ROOT, '.ukit');
    const ukitExisted = fs.existsSync(repoUkit);
    const before = ukitExisted ? snapshotRepoState(repoUkit) : null;
    const out = path.join(tmpDir('ukit-bench-iso-'), 'report.json');
    const result = runBench([
      '--fixture-root', corpusRoot,
      '--variants', 'lexical',
      '--runs', '1',
      '--surfaces', 'inproc',
      '--out', out,
    ]);
    expect(result.status).toBe(0);
    expect(fs.existsSync(repoUkit)).toBe(ukitExisted);
    if (before) {
      const after = snapshotRepoState(repoUkit);
      expect([...after.keys()].sort()).toEqual([...before.keys()].sort());
      for (const [rel, mtime] of before) expect(after.get(rel)).toBe(mtime);
    }
    // Report must not reference the real user store (~/.ukit) or the repo's.
    const raw = fs.readFileSync(out, 'utf8');
    expect(raw.includes(path.join(os.homedir(), '.ukit'))).toBe(false);
    expect(raw.includes(repoUkit)).toBe(false);
  });
  it('case 3 (redaction): query text absent, query ids present', () => {
    for (const q of manifest.queries) {
      expect(reportRaw.includes(q.text)).toBe(false);
      expect(reportRaw.includes(q.id)).toBe(true);
    }
  });

  it('case 4 (incomplete): sabotaged variant module → complete:false + error verdict, exit 0', () => {
    const sabotage = path.join(tmpDir('ukit-bench-sabotage-'), 'bad-variant.mjs');
    fs.writeFileSync(sabotage, 'export function createVariant() { throw new Error("sabotaged"); }\n');
    const out = path.join(tmpDir('ukit-bench-inc-'), 'report.json');
    const result = runBench([
      '--fixture-root', corpusRoot,
      '--variants', 'sabotage',
      '--variant-module', sabotage,
      '--runs', '1',
      '--surfaces', 'inproc',
      '--out', out,
    ]);
    expect(result.status).toBe(0);
    const partial = JSON.parse(fs.readFileSync(out, 'utf8'));
    expect(partial.complete).toBe(false);
    expect(partial.variants.sabotage.verdict).toBe('error');
    expect(partial.verdicts.some((v) => v.verdict === 'error')).toBe(true);
  });

  it('case 5 (usage): missing --fixture-root/--out → exit 1 + usage, no report', () => {
    const dir = tmpDir('ukit-bench-usage-');
    const out = path.join(dir, 'report.json');
    const missing = runBench(['--variants', 'lexical', '--out', out]);
    expect(missing.status).toBe(1);
    expect(`${missing.stdout}${missing.stderr}`).toMatch(/usage/i);
    expect(fs.existsSync(out)).toBe(false);
    const noOut = runBench(['--fixture-root', corpusRoot]);
    expect(noOut.status).toBe(1);
  });

  it('case 6 (schema): report.md sibling emitted with env + per-variant table', () => {
    const out = path.join(tmpDir('ukit-bench-md-'), 'report.json');
    const result = runBench([
      '--fixture-root', corpusRoot,
      '--variants', 'lexical',
      '--runs', '1',
      '--surfaces', 'inproc',
      '--out', out,
    ]);
    expect(result.status).toBe(0);
    const md = fs.readFileSync(out.replace(/\.json$/i, '') + '.md', 'utf8');
    expect(md).toMatch(/env|node|os/i);
    expect(md).toContain('lexical');
    expect(md).toMatch(/\|.*variant|precision/i);
  });
});
