import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

// C73 W3 G3 (TASK-003): the measurement contract doc may claim only what
// the suite proves. Machine-checked honesty — never hardcoded expectations:
//   * doc exists and names the implemented W3 artifacts verbatim;
//   * every `cell:` citation exists verbatim in w0-df-capabilities.yaml
//     (unknown/unsupported cells may never be upgraded);
//   * no overclaim language (zero-loss / zero-cost / unknown=0 /
//     always-captured / cost-billing claims);
//   * every `test:` citation names an it()/describe() title that exists in
//     the named test file;
//   * rollback section states the facts-untouched contract and cites the
//     chain.test.js segment-hash invariance proof.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTRACT = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w3-measurement-contract.md';
const CAP_YAML = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-df-capabilities.yaml';

const ENGINES = new Set(['claude-code', 'codex', 'omp']);
const CELL_STATES = ['tested', 'observed', 'unsupported', 'unknown'];

// Overclaim vocabulary — the contract must never assert these anywhere.
const OVERCLAIM = [
  /zero[ -]loss/i,
  /\blossless\b/i,
  /no overhead/i,
  /zero overhead/i,
  /unknown\s*=\s*0/i,
  /unknown\s+(?:is|as)\s+0\b/i,
  /unknowns?\s+(?:are\s+)?(?:rendered|counted|treated)\s+as\s+0/i,
  /always captured/i,
  /never (?:misses?|missed|drops?|lost)\b/i,
  /billing/i,
  /\bcost per (?:request|trace|token)/i,
];

const IMPLEMENTED_FILES = [
  'src/core/observability/analytics/storeDigest.js',
  'src/core/observability/analytics/cohorts.js',
  'src/core/observability/rollout.js',
];

function loadDoc() {
  return fs.readFileSync(path.join(root, CONTRACT), 'utf8');
}

function loadYamlCaps() {
  const doc = yaml.parse(fs.readFileSync(path.join(root, CAP_YAML), 'utf8'));
  return doc.capabilities;
}

// `cell: <capability>.<engine> = <state>` citations.
function cellCitations(md) {
  const out = [];
  for (const m of md.matchAll(/^\s*-?\s*cell:\s*([a-z0-9-]+)\.([a-z-]+)\s*=\s*([a-z]+)\s*$/gim)) {
    out.push({ cap: m[1], engine: m[2], state: m[3].toLowerCase() });
  }
  return out;
}

// `test: <file> :: <exact it()/describe() name>` citations.
function testCitations(md) {
  const out = [];
  for (const m of md.matchAll(/^\s*-?\s*test:\s*(\S+)\s*::\s*(.+)$/gim)) {
    out.push({ file: m[1].trim(), name: m[2].trim() });
  }
  return out;
}

function caseNames(file) {
  const src = fs.readFileSync(path.join(root, file), 'utf8');
  const names = [];
  for (const m of src.matchAll(/\b(?:it|describe)\('([^']+)'/g)) names.push(m[1]);
  return names;
}

describe('w3-measurement-contract.md (G3 TASK-003)', () => {
  it('exists and names the implemented artifacts verbatim', () => {
    expect(fs.existsSync(path.join(root, CONTRACT)), `${CONTRACT} missing`).toBe(true);
    const md = loadDoc();
    // Implemented symbols named as implemented (not aspirational).
    for (const sym of [
      'renderStoreDigest',
      'digestStoreHash',
      'cohortize',
      'SEAM_MIN_STAGE',
      'resolveSeamStages',
    ]) {
      expect(md, `contract does not name implemented symbol ${sym}`).toContain(sym);
    }
    // Named symbols actually exist in the source files on disk.
    const digestSrc = fs.readFileSync(path.join(root, IMPLEMENTED_FILES[0]), 'utf8');
    const cohortSrc = fs.readFileSync(path.join(root, IMPLEMENTED_FILES[1]), 'utf8');
    const rolloutSrc = fs.readFileSync(path.join(root, IMPLEMENTED_FILES[2]), 'utf8');
    expect(digestSrc).toMatch(/export function renderStoreDigest/);
    expect(digestSrc).toMatch(/export function digestStoreHash/);
    expect(cohortSrc).toMatch(/export function cohortize/);
    expect(rolloutSrc).toMatch(/analytics/);
  });

  it('capability cells cited verbatim from w0-df-capabilities.yaml; unknowns never upgraded', () => {
    const caps = loadYamlCaps();
    const cites = cellCitations(loadDoc());
    expect(cites.length, 'doc cites no capability cells').toBeGreaterThan(0);
    for (const c of cites) {
      expect(ENGINES.has(c.engine), `citation ${c.cap}.${c.engine} uses non-engine axis`).toBe(true);
      expect(CELL_STATES, `citation ${c.cap}.${c.engine} state ${c.state} outside vocabulary`).toContain(c.state);
      expect(caps[c.cap], `citation ${c.cap} absent from yaml`).toBeDefined();
      expect(
        caps[c.cap][c.engine],
        `cell ${c.cap}.${c.engine}: doc cites "${c.state}" but yaml says "${caps[c.cap][c.engine]}" — never upgrade`,
      ).toBe(c.state);
      const yamlCell = caps[c.cap][c.engine];
      if (yamlCell === 'unknown' || yamlCell === 'unsupported') {
        expect(c.state, `${c.cap}.${c.engine} upgraded ${yamlCell} → ${c.state}`).toBe(yamlCell);
      }
    }
    // The usage/cache cells this cycle leans on must still be unknown in yaml.
    for (const cap of ['model-token-usage-events', 'prompt-cache-signal']) {
      for (const e of ENGINES) {
        expect(caps[cap][e], `yaml ${cap}.${e} drifted from unknown`).toBe('unknown');
      }
    }
  });

  it('makes no forbidden claim: no zero-loss/zero-cost/unknown=0/always-captured/cost-billing', () => {
    const md = loadDoc();
    for (const re of OVERCLAIM) {
      expect(md, `overclaim language ${re} found`).not.toMatch(re);
    }
    // Every standalone numeric claim line must carry a citation marker —
    // no bare numbers allowed to float as unsupported measurements.
    const inFence = { v: false };
    for (const line of md.split('\n')) {
      if (/^```/.test(line)) { inFence.v = !inFence.v; continue; }
      if (inFence.v) continue;
      if (/^#{1,6}\s/.test(line)) continue; // headings are labels, not claims
      // Strip inline code, § refs, component/file names carrying digits
      // (TASK-003, C73, G3-FR01, sha256, file paths).
      const bare = line
        .replace(/`[^`]*`/g, '')
        .replace(/\b(?:TASK|G3-FR|W|G|C|FR|§)\s?-?\d+\b/gi, '')
        .replace(/\b\d+\s*×\s*\d+\b/g, '')
        .replace(/\bsha\d+\b/gi, '')
        .replace(/\b[a-z0-9_.-]+\.[a-z]{1,4}\b/gi, '');
      // A "numeric claim" = a measurement-looking number: multi-digit,
      // or digit followed by a unit word. Bare 0/small digits in honesty
      // phrasing ("never coerced to 0") are rules, not measurements.
      const hasNumericClaim = /\b\d{2,}\b|\b\d+(?:\.\d+)?\s?(?:kb|mb|gb|bytes?|ms|s|traces?|records?|rows?|%)\b/i.test(bare);
      if (!hasNumericClaim) continue;
      // Any surviving numeric claim must sit on a cited line
      // (cell:/test:/SPEC table row naming an implemented artifact).
      const cited =
        /^(cell|test):/i.test(line.trim()) ||
        /SPEC|SEAM_MIN_STAGE|STORE_DIGEST_MAX_BYTES|at most|cap|test:/i.test(line);
      expect(cited, `uncited numeric claim line: "${line.trim()}"`).toBe(true);
    }
  });

  it('every test-name citation resolves to a real it()/describe() in the named file', () => {
    const cites = testCitations(loadDoc());
    expect(cites.length, 'doc cites no test cases').toBeGreaterThanOrEqual(10);
    const cache = new Map();
    for (const c of cites) {
      const abs = path.join(root, c.file);
      expect(fs.existsSync(abs), `cited test file missing: ${c.file}`).toBe(true);
      if (!cache.has(c.file)) cache.set(c.file, new Set(caseNames(c.file)));
      expect(
        cache.get(c.file).has(c.name),
        `citation not an it()/describe() title in ${c.file}: "${c.name}"`,
      ).toBe(true);
    }
  });

  it('rollback section states facts-untouched contract and cites segment-hash invariance proof', () => {
    const md = loadDoc();
    const rollback = md.split(/^## 6/m)[1];
    expect(rollback, '## 6 rollback section missing').toBeDefined();
    const section = rollback.split(/^## /m)[0];
    // Facts-untouched contract: derived output deletable, facts untouched.
    expect(section, 'rollback section lacks facts-untouched wording').toMatch(
      /deleting derived output only|derived output|facts.*(?:untouched|never touched)/i,
    );
    expect(section, 'rollback section lacks segment-hash invariance statement').toMatch(
      /sha256.*byte-identical|hash.*invarian/i,
    );
    // Cites the chain.test.js rollback it() by name.
    expect(section).toContain(
      'digest render + drop leaves segment-root file hashes byte-identical',
    );
    const names = new Set(caseNames('tests/core/observability/chain.test.js'));
    expect(
      names.has('digest render + drop leaves segment-root file hashes byte-identical'),
      'chain.test.js rollback case missing',
    ).toBe(true);
  });
});
