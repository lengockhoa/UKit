import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

// C72 W2 G2-FR05/FR06: the durability contract doc may claim only what the
// real-fault suite proves. Machine-checked honesty — never hardcoded
// expectations:
//   * every `cell:` citation in the doc exists verbatim in
//     w0-df-capabilities.yaml (unknown/unsupported never upgraded);
//   * every `fault:` citation names an it() title that exists in
//     tests/core/observability/faults.test.js;
//   * zero overclaim language; explicit unknowns are carried, not resolved.

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CONTRACT = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w2-durability-contract.md';
const CAP_YAML = 'docs/AI_HANDOFF/archive/cycle-91/inventory/w0-df-capabilities.yaml';
const FAULTS = 'tests/core/observability/faults.test.js';

const ENGINES = new Set(['claude-code', 'codex', 'omp']);
const CELL_STATES = ['tested', 'observed', 'unsupported', 'unknown'];

// Overclaim vocabulary — the contract must never assert these anywhere.
const OVERCLAIM = [
  /zero[ -]loss/i,
  /no data loss/i,
  /\blossless\b/i,
  /fully durable/i,
  /guaranteed[ -]durab/i,
  /crash[ -]?proof/i,
  /cannot lose/i,
  /never (?:loses?|lost) (?:data|events?|records?)/i,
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
  for (const m of md.matchAll(/^cell:\s*([a-z0-9-]+)\.([a-z-]+)\s*=\s*([a-z]+)\s*$/gim)) {
    out.push({ cap: m[1], engine: m[2], state: m[3].toLowerCase() });
  }
  return out;
}

// `fault: <exact it() title>` citations.
function faultCitations(md) {
  const out = [];
  for (const m of md.matchAll(/^fault:\s*(.+)$/gim)) out.push(m[1].trim());
  return out;
}

function faultCaseNames() {
  const src = fs.readFileSync(path.join(root, FAULTS), 'utf8');
  const names = [];
  for (const m of src.matchAll(/\bit\('([^']+)'/g)) names.push(m[1]);
  return names;
}

describe('w2-durability-contract.md (G2-FR05/FR06)', () => {
  it('exists and carries required contract sections', () => {
    expect(fs.existsSync(path.join(root, CONTRACT)), `${CONTRACT} missing`).toBe(true);
    const md = loadDoc();
    for (const section of [
      /lost[- ]tail bound/i,
      /cap|eviction|retention/i,
      /quarantine/i,
      /gap visibility|coverage/i,
      /explicit unknowns|unknowns carried/i,
    ]) {
      expect(md, `contract missing section matching ${section}`).toMatch(section);
    }
  });

  it('no zero-loss / overclaim language anywhere in the doc', () => {
    const md = loadDoc();
    for (const re of OVERCLAIM) {
      expect(md, `overclaim language ${re} found`).not.toMatch(re);
    }
    // Every section heading must not promise more than fault evidence proves:
    // the doc states a bounded tail, never an absolute one.
    expect(md).toMatch(/bounded/i);
  });

  it('capability cells cited verbatim from w0-df-capabilities.yaml', () => {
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
      // unknown/unsupported cells may never be rendered as tested/observed.
      const yamlCell = caps[c.cap][c.engine];
      if (yamlCell === 'unknown' || yamlCell === 'unsupported') {
        expect(c.state, `${c.cap}.${c.engine} upgraded ${yamlCell} → ${c.state}`).toBe(yamlCell);
      }
    }
  });

  it('unknowns carried: network-FS durability + installed-hook deadline stay unknown', () => {
    const md = loadDoc();
    // Section text between "## 6" and the next heading; split on bullet
    // starts so each entry includes its continuation lines.
    const section = md.split(/^## 6/m)[1].split(/^## /m)[0];
    const unknownSection = section.split(/(?=^\s*- )/m).filter((l) =>
      /network[- ]?fs/i.test(l) || /installed[- ]hook|deadline/i.test(l));
    expect(unknownSection.length, 'network-FS / installed-hook deadline rows missing').toBeGreaterThanOrEqual(2);
    for (const line of unknownSection) {
      expect(line, `unknown row upgraded: ${line}`).toMatch(/unknown/i);
      expect(line, `unknown row claims proof: ${line}`).not.toMatch(/tested|observed|proven/i);
    }
    // yaml cross-check: usage/cache capabilities remain unknown on all engines.
    const caps = loadYamlCaps();
    for (const cap of ['model-token-usage-events', 'prompt-cache-signal']) {
      for (const e of ENGINES) {
        expect(caps[cap][e], `yaml ${cap}.${e} drifted from unknown`).toBe('unknown');
      }
    }
  });

  it('fault-evidence traceability: every durability claim cites a real faults.test.js case', () => {
    const names = new Set(faultCaseNames());
    expect(names.size, 'no it() cases parsed from faults.test.js').toBeGreaterThanOrEqual(5);
    const cites = faultCitations(loadDoc());
    expect(cites.length, 'doc cites no fault cases').toBeGreaterThanOrEqual(5);
    for (const c of cites) {
      expect(names.has(c), `fault citation not an it() title in faults.test.js: "${c}"`).toBe(true);
    }
    // Coverage: the five injected faults must each be cited at least once —
    // a contract claim without evidence is an overclaim.
    for (const n of names) {
      expect(cites.includes(n), `faults.test.js case "${n}" never cited by the contract`).toBe(true);
    }
  });
});
