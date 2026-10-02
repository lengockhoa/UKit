import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { MUTATION_KINDS } from '../../src/core/observability/evaluation/perturbation.js';
import { REPLAY_LIMITATIONS } from '../../src/core/observability/evaluation/replay.js';
import { createOptimizationStore } from '../../src/core/observability/evaluation/optimizationKnowledge.js';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const DOC_PATH = path.join(repoRoot, 'docs/AI_HANDOFF/archive/cycle-91/inventory/w5-evaluation-evidence.md');
const EVAL_DIR = path.join(repoRoot, 'src/core/observability/evaluation');
const ANALYTICS_DIR = path.join(repoRoot, 'src/core/observability/analytics');
const TESTS_DIR = path.join(repoRoot, 'tests/core/observability');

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

function jsFiles(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => path.join(dir, f));
}


describe('w5 evaluation evidence contract (G5-FR07/09/10)', () => {
  it('every test name cited in the doc exists verbatim in its named suite', () => {
    const doc = readDoc();
    const citations = citedTests(doc);
    expect(citations.length).toBeGreaterThan(0);
    for (const { file, name } of citations) {
      const filePath = path.join(TESTS_DIR, file);
      expect(fs.existsSync(filePath), `cited suite missing: ${file}`).toBe(true);
      const names = testNamesOf(file);
      expect(names.has(name), `dangling citation: ${file}#${name}`).toBe(true);
    }
  });

  it('every REPLAY_LIMITATIONS constant appears in the doc limits section', () => {
    const doc = readDoc();
    const constants = Object.values(REPLAY_LIMITATIONS).flat();
    expect(constants.length).toBeGreaterThan(0);
    for (const c of constants) {
      expect(doc.includes(c), `doc missing limitation constant: ${c}`).toBe(true);
    }
  });

  it('eval path cannot auto-apply policy: no fs writes outside optimizationKnowledge, no network, no eval', () => {
    const FS_WRITE = /\bfs\s*\.\s*(writeFileSync|writeFile|appendFileSync|appendFile|mkdirSync|mkdir|rmSync|rm|renameSync|rename|unlinkSync|unlink)\b/;
    const FS_IMPORT = /from\s+['"]node:fs['"]|require\(['"]node?fs['"]/;
    const NET = /from\s+['"]node:(http|https|net)['"]|require\(['"](node:)?(http|https|net)['"]|\bfetch\s*\(|\bsocket\b|\bWebSocket\b/;
    const DYN = /\beval\s*\(|new\s+Function\b/;

    for (const file of jsFiles(EVAL_DIR)) {
      const src = fs.readFileSync(file, 'utf8');
      const base = path.basename(file);
      if (base !== 'optimizationKnowledge.js') {
        expect(FS_WRITE.test(src), `fs write path in ${base}`).toBe(false);
        expect(FS_IMPORT.test(src), `fs import in ${base}`).toBe(false);
      }
      expect(NET.test(src), `network reference in ${base}`).toBe(false);
      expect(DYN.test(src), `dynamic code in ${base}`).toBe(false);
    }
    for (const file of jsFiles(ANALYTICS_DIR)) {
      const src = fs.readFileSync(file, 'utf8');
      const base = path.basename(file);
      expect(FS_WRITE.test(src), `fs write path in analytics/${base}`).toBe(false);
      expect(FS_IMPORT.test(src), `fs import in analytics/${base}`).toBe(false);
      expect(NET.test(src), `network reference in analytics/${base}`).toBe(false);
      expect(DYN.test(src), `dynamic code in analytics/${base}`).toBe(false);
    }
  });

  it('promoted without evidence refs → TypeError; unsupported+applied → TypeError; valid hypothesis → {id}', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-w5-kb-'));
    const store = createOptimizationStore({ root, clock: () => '2026-09-25T00:00:00.000Z' });
    const supported = {
      opportunity_id: 'opp-1',
      hypothesis: 'h',
      evidence_refs: ['ev-1'],
      provenance: { source: 'derived_metric' },
    };

    expect(
      () => store.recordOptimization({ ...supported, decision: 'promoted' }),
      'promoted without controlled_rollout.evidence_refs must throw',
    ).toThrow(TypeError);

    expect(
      () =>
        store.recordOptimization({
          ...supported,
          decision: 'promoted',
          controlled_rollout: { evidence_refs: [] },
        }),
      'promoted with empty rollout evidence must throw',
    ).toThrow(TypeError);

    expect(
      () => store.recordOptimization({ ...supported, decision: 'unsupported', applied: true }),
      'unsupported+applied must throw',
    ).toThrow(TypeError);

    const ok = store.recordOptimization({ ...supported, decision: 'hypothesis' });
    expect(typeof ok.id).toBe('string');
    expect(ok.id.startsWith('opt-')).toBe(true);
  });

  it('doc names every MUTATION_KINDS literal and the --perturb report fields', () => {
    const doc = readDoc();
    for (const kind of MUTATION_KINDS) {
      expect(doc.includes(kind), `doc missing mutation kind: ${kind}`).toBe(true);
    }
    for (const field of ['metric_version', 'bench', 'seed', 'corpus', 'injected', 'detected', 'missed', 'manifest']) {
      expect(doc.includes(field), `doc missing --perturb report field: ${field}`).toBe(true);
    }
  });
});
