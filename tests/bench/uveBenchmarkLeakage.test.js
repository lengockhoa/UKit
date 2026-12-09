import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MANIFEST, projectChange, frozenOrder, canonicalJson, sha256 } from '../../scripts/bench/uve-benchmark.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCRIPT = fs.readFileSync(path.join(ROOT, 'scripts/bench/uve-benchmark.mjs'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));

describe('uve-benchmark leakage boundary', () => {
  it('selection view of a case carries no labels, evidence or review text', () => {
    for (const c of manifest.cases) {
      const v = projectChange(c);
      expect(Object.keys(v).sort()).toEqual(['from', 'id', 'mirror', 'path', 'to']);
      const blob = JSON.stringify(v);
      for (const f of [...c.labels.positives, ...c.labels.negatives]) expect(blob).not.toContain(f);
    }
  });

  it('select mode reaches cases only through projectChange and never reads labels', () => {
    const body = SCRIPT.slice(SCRIPT.indexOf('async function cmdSelect'), SCRIPT.indexOf('// ---- score'));
    expect(body).toContain('json.cases.map(projectChange)');
    for (const banned of ['labels', 'positives', 'negatives', 'hidden', '.original', 'evidence:']) expect(body).not.toContain(banned);
  });

  it('the shipped selector holds no benchmark case ids, labels or test-name lookups', () => {
    const uve = fs.readFileSync(path.join(ROOT, 'template_project/.claude/ukit/index/uve.mjs'), 'utf8');
    expect(uve).not.toMatch(/uve-real-cases|uve-benchmark|real-cases/);
    for (const c of manifest.cases) {
      expect(uve).not.toContain(c.id);
      for (const f of c.labels.positives) expect(uve).not.toContain(f);
    }
  });

  it('frozen order and digest do not depend on labels', () => {
    const a = frozenOrder(manifest.cases.map(projectChange));
    const relabelled = manifest.cases.map((c) => ({ ...c, labels: { positives: ['tests/x.test.js'], negatives: [], labelState: 'x' } }));
    const b = frozenOrder(relabelled.map(projectChange));
    expect(sha256(canonicalJson(a))).toBe(sha256(canonicalJson(b)));
  });

  it('manifest keeps all 29 original ids, provenance and parent links', () => {
    const orig = manifest.cases.filter((c) => c.cohort === 'original-29');
    expect(orig).toHaveLength(29);
    expect(manifest.provenance.reviewedCases.sha256).toBe('8f1a68e9e0ea968bf82e776f95fa71a433b702c7317c61f9cb29967d19983944');
    const ids = new Set(manifest.cases.map((c) => c.id));
    for (const c of manifest.cases) if (c.parent) expect(ids.has(c.parent)).toBe(true);
    expect(orig.find((c) => c.id === 'const-breaker-threshold').aliases).toContain('env-breaker-threshold');
  });

  it('evidence outputs never use the gate ledger prefix', () => {
    expect(SCRIPT).toContain("refusing a shadow-*.json output name");
  });
});
