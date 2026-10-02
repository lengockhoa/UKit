import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

// C70 W0 G0 wave gate: contract-checks every data-foundation W0 artifact
// (TASK-001 inventory/governance docs + TASK-002 metrics/baseline docs).
// Doc existence is asserted up front so a missing artifact names the file,
// not a cascade of parse errors.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);

const W0_ARTIFACTS = [
  // TASK-001 — inventory + governance
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-owners-inventory.md',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-df-capabilities.yaml',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-df-capability-matrix.md',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-threat-model.md',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-adr-evidence-boundaries.md',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-glossary.md',
  // TASK-002 — metrics + corpus + baseline
  'docs/AI_HANDOFF/benchmark/w0-metric-definitions.md',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-baseline-report.md',
  'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-baseline-report.json',
  'tests/fixtures/observability/golden/cases.json',
];

const ENGINES = ['claude-code', 'codex', 'omp'];
const CELL_STATES = ['tested', 'observed', 'unknown', 'unsupported'];

const CAP_YAML = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-df-capabilities.yaml';
const BASELINE_JSON = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-baseline-report.json';
const METRIC_DEFS = 'docs/AI_HANDOFF/benchmark/w0-metric-definitions.md';

// Intra-doc relative links: [text](relpath) — skip http(s)/mailto/anchors.
function mdLinks(docPath) {
  const text = fs.readFileSync(abs(docPath), 'utf8');
  const links = [];
  const re = /\]\(([^)\s]+)\)/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const href = m[1].replace(/#.*$/, '');
    if (!href || /^(https?:|mailto:)/.test(href)) continue;
    links.push(href);
  }
  return links;
}

// Extract {engine: cell} pairs regardless of whether the manifest nests
// cells under capabilities.<name>.<engine> (SPEC §4 shape) or
// hosts.<engine>.capabilities.<name>.state (operation-capabilities shape).
function capabilityCells(doc) {
  const cells = [];
  if (doc && typeof doc === 'object') {
    if (doc.capabilities && typeof doc.capabilities === 'object') {
      for (const [cap, row] of Object.entries(doc.capabilities)) {
        if (!row || typeof row !== 'object') continue;
        for (const engine of ENGINES) {
          if (engine in row) cells.push({ cap, engine, cell: row[engine] });
        }
      }
    }
    if (doc.hosts && typeof doc.hosts === 'object') {
      for (const engine of ENGINES) {
        const caps = doc.hosts[engine]?.capabilities;
        if (!caps || typeof caps !== 'object') continue;
        for (const [cap, entry] of Object.entries(caps)) {
          const cell = entry && typeof entry === 'object' && 'state' in entry
            ? entry.state
            : entry;
          cells.push({ cap, engine, cell });
        }
      }
    }
  }
  return cells;
}

describe('W0 inventory artifacts (SPEC §4)', () => {
  it('every W0 artifact exists', () => {
    const missing = W0_ARTIFACTS.filter((p) => !fs.existsSync(abs(p)));
    expect(missing, `missing W0 artifacts: ${missing.join(', ')}`).toEqual([]);
  });

  it('intra-doc relative links resolve', () => {
    const broken = [];
    for (const doc of W0_ARTIFACTS.filter((p) => p.endsWith('.md'))) {
      if (!fs.existsSync(abs(doc))) continue;
      for (const href of mdLinks(doc)) {
        const target = path.resolve(path.dirname(abs(doc)), href);
        if (!fs.existsSync(target)) broken.push(`${doc} -> ${href}`);
      }
    }
    expect(broken, `broken links: ${broken.join('; ')}`).toEqual([]);
  });
});

describe('w0-df-capabilities.yaml contract', () => {
  const doc = fs.existsSync(abs(CAP_YAML))
    ? yaml.parse(fs.readFileSync(abs(CAP_YAML), 'utf8'))
    : null;

  it('pins baseline_sha 4e5dcdef', () => {
    expect(doc, `${CAP_YAML} missing or unparsable`).toBeTruthy();
    expect(doc.baseline_sha).toBe('4e5dcdef');
  });

  it('all capability cells use the closed vocabulary', () => {
    expect(doc, `${CAP_YAML} missing`).toBeTruthy();
    const cells = capabilityCells(doc);
    expect(cells.length, 'no engine cells found — manifest shape unrecognized').toBeGreaterThan(0);
    const bad = cells.filter(({ cell }) => !CELL_STATES.includes(cell));
    expect(
      bad,
      `cells outside ${CELL_STATES.join('|')}: ${bad.map((c) => `${c.cap}.${c.engine}=${JSON.stringify(c.cell)}`).join(', ')}`,
    ).toEqual([]);
  });

  it('unknown-never-zero honesty: claude-code and codex each carry ≥1 unknown cell', () => {
    expect(doc, `${CAP_YAML} missing`).toBeTruthy();
    const cells = capabilityCells(doc);
    for (const engine of ['claude-code', 'codex']) {
      const unknowns = cells.filter((c) => c.engine === engine && c.cell === 'unknown');
      expect(
        unknowns.length,
        `engine ${engine} has no 'unknown' cell — unprobed coverage must be unknown, never fabricated`,
      ).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('w0-baseline-report.json contract (SPEC §4 shape)', () => {
  const report = fs.existsSync(abs(BASELINE_JSON))
    ? JSON.parse(fs.readFileSync(abs(BASELINE_JSON), 'utf8'))
    : null;

  it('records sha/environment/commands/coverage', () => {
    expect(report, `${BASELINE_JSON} missing`).toBeTruthy();
    expect(report.sha).toBe('4e5dcdef');
    for (const key of ['node', 'os', 'arch', 'fs', 'date']) {
      expect(report[key], `report.${key} missing`).toBeTruthy();
    }
    expect(Array.isArray(report.commands)).toBe(true);
    expect(report.commands.length).toBeGreaterThanOrEqual(4);
    for (const cmd of report.commands) {
      expect(typeof cmd.cmd).toBe('string');
      expect(typeof cmd.exit).toBe('number');
      expect(typeof cmd.durationMs).toBe('number');
      expect(cmd.verdict).toBeTruthy();
    }
    expect(report.coverage).toBeTruthy();
    expect(typeof report.coverage.known_pct).toBe('number');
    expect(typeof report.coverage.unknown_pct).toBe('number');
  });
});

describe('w0-metric-definitions.md contract (SPEC G0-FR05)', () => {
  it('defines the W0 metric vocabulary incl. proxy label + token sources', () => {
    expect(fs.existsSync(abs(METRIC_DEFS)), `${METRIC_DEFS} missing`).toBe(true);
    const text = fs.readFileSync(abs(METRIC_DEFS), 'utf8');
    for (const term of [
      'latency_to_success',
      'tokens_to_success',
      'writeOk_rate',
      'correction_observed',
      'PROVIDER',
      'LOCAL_TOKENIZER',
      'ESTIMATED',
      'UNKNOWN',
      'numerator',
      'denominator',
      'cohort',
      'missingness',
    ]) {
      expect(text.includes(term), `metric definitions missing term: ${term}`).toBe(true);
    }
  });
});
