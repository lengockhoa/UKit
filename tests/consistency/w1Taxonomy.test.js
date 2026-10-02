import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';
import { REQUIRED_ENVELOPE_FIELDS } from '../../src/core/observability/schema/constants.js';
import { SEMANTIC_REGISTRY } from '../../src/core/observability/schema/registry.js';

// C71 W1 G1-FR05: the field taxonomy maps every required envelope field and
// every registry/payload producer onto w0-df-capabilities.yaml cells. The
// test parses the yaml directly and compares cells — machine-check honesty,
// never hardcoded expectations. `unknown`/`unsupported` are carried verbatim:
// never rendered as 0, N/A, empty, or upgraded to observed/tested.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const TAXONOMY = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w1-field-taxonomy.md';
const CAP_YAML = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-df-capabilities.yaml';

const ENGINES = ['claude-code', 'codex', 'omp'];
const CELL_STATES = ['tested', 'observed', 'unsupported', 'unknown'];
const FORBIDDEN_CELLS = new Set(['0', 'n/a', 'na', '-', '']);

function loadYamlCaps() {
  const doc = yaml.parse(fs.readFileSync(path.join(root, CAP_YAML), 'utf8'));
  return doc.capabilities;
}

// Parse `| a | b | ... |` rows, skipping the header and --- separator rows.
function mdTableRows(md, headerMarker) {
  const lines = md.split('\n');
  const rows = [];
  let inTable = false;
  for (const line of lines) {
    const t = line.trim();
    if (!inTable) {
      if (t.startsWith('|') && t.toLowerCase().includes(headerMarker)) inTable = 'header';
      continue;
    }
    if (inTable === 'header') {
      if (/^\|[\s|:-]+\|$/.test(t)) { inTable = true; continue; }
      inTable = false; // no separator → not a table
    }
    if (!t.startsWith('|')) { if (rows.length) break; continue; }
    rows.push(t.split('|').slice(1, -1).map((c) => c.trim()));
  }
  return rows;
}

function loadTaxonomy() {
  const md = fs.readFileSync(path.join(root, TAXONOMY), 'utf8');
  // Field table: field | producer | claude-code | codex | omp | evidence-ref
  const fieldRows = mdTableRows(md, 'claude-code').map((r) => ({
    field: r[0], producer: r[1], cells: r.slice(2, 5), evidence: r[5],
  }));
  // Producer→capability mapping table: producer | capability
  const mapRows = mdTableRows(md, 'capability');
  const producerCap = new Map(mapRows.map((r) => [r[0], r[1]]));
  return { fieldRows, producerCap, md };
}

describe('w1-field-taxonomy.md contract (G1-FR05)', () => {
  it('exists and parses with engine cells on every row', () => {
    expect(fs.existsSync(path.join(root, TAXONOMY)), `${TAXONOMY} missing`).toBe(true);
    const { fieldRows, producerCap } = loadTaxonomy();
    expect(fieldRows.length).toBeGreaterThanOrEqual(REQUIRED_ENVELOPE_FIELDS.length);
    for (const row of fieldRows) {
      expect(row.cells.length, `row ${row.field} must have 3 engine cells`).toBe(3);
      expect(row.field).not.toBe('');
      expect(producerCap.has(row.producer), `producer ${row.producer} must map to a capability row`).toBe(true);
    }
  });

  it('covers every required envelope field', () => {
    const { fieldRows } = loadTaxonomy();
    const fields = new Set(fieldRows.map((r) => r.field));
    for (const f of REQUIRED_ENVELOPE_FIELDS) {
      expect(fields.has(f), `required envelope field ${f} missing from taxonomy`).toBe(true);
    }
  });

  it('covers every SEMANTIC_REGISTRY producer', () => {
    const { fieldRows } = loadTaxonomy();
    const producers = new Set(fieldRows.map((r) => r.producer));
    for (const name of Object.keys(SEMANTIC_REGISTRY)) {
      expect(producers.has(name), `registry producer ${name} missing from taxonomy`).toBe(true);
    }
  });

  it('closed vocabulary: every cell ∈ {tested,observed,unsupported,unknown}', () => {
    const { fieldRows } = loadTaxonomy();
    for (const row of fieldRows) {
      for (const cell of row.cells) {
        expect(CELL_STATES, `row ${row.field} has illegal cell ${JSON.stringify(cell)}`).toContain(cell);
        expect(FORBIDDEN_CELLS.has(cell.toLowerCase()), `row ${row.field} renders unknown as ${JSON.stringify(cell)} — unknown is never 0/N/A/empty`).toBe(false);
      }
    }
  });

  it('cells are verbatim from w0-df-capabilities.yaml (no drift, no upgrade)', () => {
    const caps = loadYamlCaps();
    const { fieldRows, producerCap } = loadTaxonomy();
    for (const row of fieldRows) {
      const cap = producerCap.get(row.producer);
      expect(caps[cap], `producer ${row.producer} maps to unknown capability ${cap}`).toBeDefined();
      for (let i = 0; i < ENGINES.length; i++) {
        const yamlCell = caps[cap][ENGINES[i]];
        expect(row.cells[i], `row ${row.field} (${cap}) ${ENGINES[i]}: taxonomy ${row.cells[i]} != yaml ${yamlCell}`).toBe(yamlCell);
      }
    }
  });

  it('honesty: claude-code/codex have zero `tested` cells; unknown rows stay unknown on all engines', () => {
    const { fieldRows } = loadTaxonomy();
    for (const row of fieldRows) {
      expect(row.cells[0], `row ${row.field} fabricates tested for claude-code`).not.toBe('tested');
      expect(row.cells[1], `row ${row.field} fabricates tested for codex`).not.toBe('tested');
    }
    const caps = loadYamlCaps();
    const { producerCap } = loadTaxonomy();
    for (const cap of ['model-token-usage-events', 'prompt-cache-signal']) {
      const producers = [...producerCap.entries()].filter(([, c]) => c === cap).map(([p]) => p);
      expect(producers.length, `no producer maps to ${cap}`).toBeGreaterThan(0);
      for (const e of ENGINES) expect(caps[cap][e]).toBe('unknown');
    }
    // codex unsupported rows preserved verbatim
    for (const cap of ['tool-span-events', 'completion-event', 'hook-surface']) {
      expect(caps[cap].codex).toBe('unsupported');
    }
  });

  it('≥1 unknown cell preserved per engine where yaml says unknown', () => {
    const { fieldRows, producerCap } = loadTaxonomy();
    const caps = loadYamlCaps();
    for (let i = 0; i < ENGINES.length; i++) {
      const hasUnknownProducer = [...producerCap.values()].some((cap) => caps[cap][ENGINES[i]] === 'unknown');
      expect(hasUnknownProducer, `no capability row is unknown for ${ENGINES[i]}`).toBe(true);
      const hasUnknownCell = fieldRows.some((r) => r.cells[i] === 'unknown');
      expect(hasUnknownCell, `no taxonomy row carries unknown for ${ENGINES[i]}`).toBe(true);
    }
  });

  it('evidence-ref values resolve to yaml evidence keys', () => {
    const doc = yaml.parse(fs.readFileSync(path.join(root, CAP_YAML), 'utf8'));
    const evidenceKeys = new Set(Object.keys(doc.evidence || {}));
    const { fieldRows } = loadTaxonomy();
    for (const row of fieldRows) {
      for (const ref of row.evidence.split(/[,\s]+/).filter(Boolean)) {
        expect(evidenceKeys.has(ref), `row ${row.field} cites unknown evidence ref ${ref}`).toBe(true);
      }
    }
  });
});
