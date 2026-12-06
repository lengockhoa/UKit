import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { createOptimizationStore } from '../../src/core/observability/evaluation/optimizationKnowledge.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOC_PATH = path.join(repoRoot, 'docs/AI_HANDOFF/archive/cycle-91/inventory/w6-closed-loop-evidence.md');
const EVAL_DIR = path.join(repoRoot, 'src/core/observability/evaluation');
const TESTS_DIR = path.join(repoRoot, 'tests/core/observability');
// Suites whose module was deleted as dead code (docs/release/v5-lean-audit.md). The archive is a frozen historical
// record, so its citations of them stay as written and are not checked against the live tree.
const RETIRED_SUITES = new Set(['experimentPlan.test.js']);

function readDoc() {
  return fs.readFileSync(DOC_PATH, 'utf8');
}

function testNamesOf(file) {
  const src = fs.readFileSync(path.join(TESTS_DIR, file), 'utf8');
  const names = new Set();
  for (const m of src.matchAll(/\bit\(\s*'([^']+)'/g)) names.add(m[1]);
  return names;
}

// Doc citation convention: `tests/core/observability/<file>#<test name>` inside
// backticks. The test name must match an it('…') in that suite verbatim.
function citedTests(doc) {
  const refs = [];
  for (const m of doc.matchAll(/`tests\/core\/observability\/([A-Za-z0-9_.-]+\.test\.js)#([^`]+)`/g)) {
    refs.push({ file: m[1], name: m[2].trim() });
  }
  return refs;
}

describe('w6 closed-loop evidence contract (G6-FR08/09)', () => {
  it('doc exists and names each shipped module, field, and the prepare-only posture', () => {
    expect(fs.existsSync(DOC_PATH), 'w6 evidence doc missing').toBe(true);
    const doc = readDoc();
    for (const token of [
      'optimizationKnowledge.js',
      'findings.js',
      'alternative_explanations',
      'prepare-only',
    ]) {
      expect(doc.includes(token), `doc missing required token: ${token}`).toBe(true);
    }
  });

  it('every test name cited in the doc exists verbatim in its named suite', () => {
    const doc = readDoc();
    const citations = citedTests(doc);
    expect(citations.length).toBeGreaterThan(0);
    for (const { file, name } of citations) {
      if (RETIRED_SUITES.has(file)) continue;
      const filePath = path.join(TESTS_DIR, file);
      expect(fs.existsSync(filePath), `cited suite missing: ${file}`).toBe(true);
      expect(testNamesOf(file).has(name), `dangling citation: ${file}#${name}`).toBe(true);
    }
  });

  it('findings.js is pure: no node:fs, no killSwitch/resolveSeamConfig mutation usage', () => {
    const FS_IMPORT = /from\s+['"](node:)?fs['"]|require\(['"](node:)?fs['"]/;
    // Mutation APIs the planner/validator must never call. Read-only SEAM
    // constants (SEAM_MIN_STAGE, SEAM_NAMES) are allowed.
    const MUTATION_API = /\b(killSwitch|resolveSeamConfig)\s*\(/;
    for (const base of ['findings.js']) {
      const src = fs.readFileSync(path.join(EVAL_DIR, base), 'utf8');
      expect(FS_IMPORT.test(src), `fs import in ${base}`).toBe(false);
      expect(MUTATION_API.test(src), `mutation-API call in ${base}`).toBe(false);
    }
  });

  it('promoted fixture without alternative_explanations throws TypeError (construction pin)', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w6-kb-'));
    const store = createOptimizationStore({ root, clock: () => '2026-09-25T00:00:00.000Z' });
    const promoted = {
      opportunity_id: 'opp-w6',
      hypothesis: 'h',
      evidence_refs: ['ev-1'],
      provenance: { source: 'derived_metric' },
      decision: 'promoted',
      controlled_rollout: { evidence_refs: ['rollout-rec-1'] },
    };
    expect(
      () => store.recordOptimization(promoted),
      'promoted without alternative_explanations must throw',
    ).toThrow(TypeError);
  });

  it('release version discipline: a bump carries a matching CHANGELOG section', () => {
    const head = execSync('git show HEAD:package.json', { cwd: repoRoot, encoding: 'utf8' });
    const headVersion = JSON.parse(head).version;
    const worktree = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'),
    ).version;
    if (worktree === headVersion) return; // prepare-only cycle — nothing to check
    // 3.3.0+ release cycles bump deliberately; the bump must ship with a
    // changelog section so npm parity never lands without release notes.
    const changelog = fs.readFileSync(path.join(repoRoot, 'CHANGELOG.md'), 'utf8');
    expect(
      changelog.includes(`## ${worktree}`),
      `package.json bumped to ${worktree} but CHANGELOG.md has no "## ${worktree}" section`,
    ).toBe(true);
  });
});
