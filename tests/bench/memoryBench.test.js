// TASK-003 — memory bench runner tests (SPEC §5 FR-005/FR-006, §11).
// The happy-path run uses `--variants lexical --runs 3 --surfaces inproc` to
// stay fast; the full CLI/write-burst run is a Verification Command in the
// task file, not a test.
import { describe, it, expect, beforeAll, vi } from 'vitest';
import { spawnSync, execFile } from 'node:child_process';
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

function runBenchAsync(args, { timeoutMs = 300_000 } = {}) {
  return new Promise((resolve) => {
    const c = execFile(process.execPath, [RUNNER, ...args], { cwd: REPO_ROOT, encoding: 'utf8', timeout: timeoutMs }, (err, stdout, stderr) => resolve({ status: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout, stderr }));
    c.stdin?.on('error', () => {});
    c.stdin?.end();
  });
}

/** Recursive relative-path + mtime snapshot for isolation assertions. */
function snapshotTree(root, exclude = () => false) {
  const entries = new Map();
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const abs = path.join(dir, entry.name);
      const rel = path.relative(root, abs);
      if (exclude(rel)) continue;
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) entries.set(rel, fs.statSync(abs).mtimeMs);
    }
  };
  walk(root);
  return entries;
}

/**
 * Repo-state snapshot for case 2. The bench contract is "never write the repo's memory state", so the
 * snapshot covers exactly the memory-store lanes the runner's surfaces (`ukit memory search|add`,
 * route-task, reinject-context) would write if they resolved the repo instead of the temp fixture:
 * storage/memory/, storage/learning/ and storage/config.json.
 * An allowlist, not a denylist: every other lane of the repo's .ukit/ (test-batches state, run
 * receipts, rescue events, decisions.tsv, mission journal, caches, …) is written concurrently by the
 * live agent session, other sessions and the suite runner itself, so a denylist kept missing one
 * and flaked case 2 under load (5.2.22 release:verify run 2).
 */
const GUARDED_LANES = [path.join('storage', 'memory'), path.join('storage', 'learning')];
const GUARDED_FILES = [path.join('storage', 'config.json')];
function snapshotRepoState(repoUkit) {
  return snapshotTree(repoUkit, (rel) => {
    if (GUARDED_FILES.includes(rel)) return false;
    // keep walking the parents of a guarded lane, and everything inside it
    return !GUARDED_LANES.some((lane) => rel === lane || rel.startsWith(`${lane}${path.sep}`)
      || lane.startsWith(`${rel}${path.sep}`));
  });
}

describe('repo isolation snapshot', () => {
  it('never traverses excluded transient lanes and still observes memory/config changes', () => {
    const root = tmpDir('ukit-bench-snapshot-');
    const cache = path.join(root, 'storage', 'cache');
    const backups = path.join(root, 'storage', 'backups');
    const memory = path.join(root, 'storage', 'memory');
    for (const dir of [cache, backups, memory]) fs.mkdirSync(dir, { recursive: true });
    const config = path.join(root, 'storage', 'config.json');
    fs.writeFileSync(config, '{}');
    fs.writeFileSync(path.join(memory, 'entry.json'), '{}');
    const readdir = fs.readdirSync.bind(fs);
    const spy = vi.spyOn(fs, 'readdirSync').mockImplementation((dir, options) => {
      if (dir === cache || dir === backups) throw Object.assign(new Error('transient lane vanished'), { code: 'ENOENT' });
      return readdir(dir, options);
    });
    try {
      const before = snapshotRepoState(root);
      expect([...before.keys()].sort()).toEqual([
        path.join('storage', 'config.json'), path.join('storage', 'memory', 'entry.json'),
      ].sort());
      const changed = new Date(Date.now() + 10_000);
      fs.utimesSync(config, changed, changed);
      expect(snapshotRepoState(root).get(path.join('storage', 'config.json'))).not.toBe(before.get(path.join('storage', 'config.json')));
      fs.unlinkSync(path.join(memory, 'entry.json'));
      expect(snapshotRepoState(root).has(path.join('storage', 'memory', 'entry.json'))).toBe(false);
    } finally {
      spy.mockRestore();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('memory-bench runner', () => {
  let corpusRoot;
  let report;
  let reportRaw;
  let manifest;

  let iso; let isoOut; let isoBefore; let isoAfter; let ukitExisted; let existedAfter;
  let sab; let sabOut; let md; let mdOut;
  const repoUkit = path.join(REPO_ROOT, '.ukit');

  beforeAll(async () => {
    corpusRoot = makeCorpus();
    manifest = JSON.parse(fs.readFileSync(path.join(corpusRoot, 'manifest.json'), 'utf8'));
    const out = path.join(tmpDir('ukit-bench-out-'), 'report.json');
    // The independent runs for cases 2, 4 and 6 overlap with the main run (each has its own out dir); the repo
    // snapshot for the isolation case straddles all of them.
    ukitExisted = fs.existsSync(repoUkit);
    isoBefore = ukitExisted ? snapshotRepoState(repoUkit) : null;
    isoOut = path.join(tmpDir('ukit-bench-iso-'), 'report.json');
    const sabotage = path.join(tmpDir('ukit-bench-sabotage-'), 'bad-variant.mjs');
    fs.writeFileSync(sabotage, 'export function createVariant() { throw new Error("sabotaged"); }\n');
    sabOut = path.join(tmpDir('ukit-bench-inc-'), 'report.json');
    mdOut = path.join(tmpDir('ukit-bench-md-'), 'report.json');
    const common = ['--fixture-root', corpusRoot, '--surfaces', 'inproc'];
    const [result, isoRun, sabRun, mdRun] = await Promise.all([
      runBenchAsync([...common, '--variants', 'lexical', '--runs', '3', '--out', out]),
      runBenchAsync([...common, '--variants', 'lexical', '--runs', '1', '--out', isoOut]),
      runBenchAsync([...common, '--variants', 'sabotage', '--variant-module', sabotage, '--runs', '1', '--out', sabOut]),
      runBenchAsync([...common, '--variants', 'lexical', '--runs', '1', '--out', mdOut]),
    ]);
    iso = isoRun; sab = sabRun; md = mdRun;
    existedAfter = fs.existsSync(repoUkit);
    isoAfter = ukitExisted ? snapshotRepoState(repoUkit) : null;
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
    expect(iso.status).toBe(0);
    expect(existedAfter).toBe(ukitExisted);
    if (isoBefore) {
      expect([...isoAfter.keys()].sort()).toEqual([...isoBefore.keys()].sort());
      const changed = [...isoBefore].filter(([rel, mtime]) => isoAfter.get(rel) !== mtime).map(([rel]) => rel);
      expect(changed).toEqual([]);
    }
    // Report must not reference the real user store (~/.ukit) or the repo's.
    const raw = fs.readFileSync(isoOut, 'utf8');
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
    expect(sab.status).toBe(0);
    const partial = JSON.parse(fs.readFileSync(sabOut, 'utf8'));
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
    expect(md.status).toBe(0);
    const mdText = fs.readFileSync(mdOut.replace(/\.json$/i, '') + '.md', 'utf8');
    expect(mdText).toMatch(/env|node|os/i);
    expect(mdText).toContain('lexical');
    expect(mdText).toMatch(/\|.*variant|precision/i);
  });
});
