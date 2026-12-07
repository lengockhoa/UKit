// UVE runtime coverage evidence (add-only). Dependency-free, pure except collectCoverage (reads files only).
// A test's V8 coverage (NODE_V8_COVERAGE, one dir per test-file run) says which source files it really executed.
// That can only ADD required seeds (covered-but-not-imported); it can never mark a test unaffected.
// Map shape: { version: 1, tests: { [testRel]: { testHash, sources: { [srcRel]: contentHash } } } }
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const posix = (p) => String(p).split(path.sep).join('/');
export function hashFile(root, rel) {
  try { return crypto.createHash('sha256').update(fs.readFileSync(path.join(root, rel))).digest('hex'); } catch { return null; }
}

// Source files (repo-relative, posix) that executed code in one NODE_V8_COVERAGE dir. node_modules / node: / outside root ignored.
export function executedFiles({ root, coverageDir }) {
  const out = new Set();
  let names = [];
  try { names = fs.readdirSync(coverageDir).filter((n) => n.endsWith('.json')); } catch { return []; }
  const rootAbs = path.resolve(root);
  for (const n of names) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(coverageDir, n), 'utf8')); } catch { continue; }
    for (const sc of j?.result ?? []) {
      if (typeof sc.url !== 'string' || !sc.url.startsWith('file://')) continue;
      let abs; try { abs = fileURLToPath(sc.url); } catch { continue; }
      const rel = posix(path.relative(rootAbs, abs));
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || rel.split('/').includes('node_modules')) continue;
      const ran = (sc.functions ?? []).some((f) => (f.ranges ?? []).some((r) => r.count > 0));
      if (ran) out.add(rel);
    }
  }
  return [...out].sort();
}

/** runs: [{ testFile, coverageDir }] -> coverage map keyed by content hash. */
export function collectCoverage({ root, runs, previous = null }) {
  const tests = { ...(previous?.tests ?? {}) };
  for (const { testFile, coverageDir } of runs ?? []) {
    const testHash = hashFile(root, testFile);
    if (!testHash) continue;
    const sources = {};
    for (const s of executedFiles({ root, coverageDir })) { if (s === testFile) continue; const h = hashFile(root, s); if (h) sources[s] = h; }
    tests[posix(testFile)] = { testHash, sources };
  }
  return { version: 1, tests };
}

/**
 * Extra seeds: tests whose recorded run executed a changed file. Stale entries are ignored: the test content changed,
 * or a recorded source that is NOT in changedFiles now hashes differently (drift the map never saw).
 * Returns [{ test, source, reason }] sorted. Add-only: callers must union these into required, never subtract.
 */
export function coverageSeeds({ root, changedFiles, coverageMap }) {
  if (coverageMap?.version !== 1 || !coverageMap.tests) return [];
  const changed = new Set((changedFiles ?? []).map(posix));
  const seeds = [];
  for (const [test, ent] of Object.entries(coverageMap.tests)) {
    const hit = Object.keys(ent?.sources ?? {}).filter((s) => changed.has(s)).sort();
    if (!hit.length) continue;
    if (hashFile(root, test) !== ent.testHash) continue; // stale: test edited since the run
    const drift = Object.entries(ent.sources).some(([s, h]) => !changed.has(s) && hashFile(root, s) !== h);
    if (drift) continue; // stale: an unchanged-per-git source differs from what was measured
    for (const s of hit) seeds.push({ test, source: s, reason: `runtime coverage: ${test} executed ${s}` });
  }
  return seeds.sort((a, b) => (a.test + a.source < b.test + b.source ? -1 : 1));
}
