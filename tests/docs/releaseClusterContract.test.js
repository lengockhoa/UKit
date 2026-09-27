// TASK-C87-032-BL-032 (BL-032): doc-contract test for
// docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md (contract id RCC-01) and the
// RCC-01 citations on the five CENSUS release-cluster deferral rows
// (PB-U13/14/17/18/23). Fails if the contract is missing, any of the five
// required sections is absent, the capability matrix / fallback table drop a
// step class or engine, the land-authorization boundary is weakened, a CENSUS
// row loses its `defer` decision, or the doc claims enforced Codex behavior
// (BL-008 honesty rule: Codex enforcement is advisory, never PROVEN LIVE).

import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(__dirname, '..', '..');
const CONTRACT_PATH = path.join(
  REPO_ROOT,
  'docs/pstack/c82/RELEASE_CLUSTER_CONTRACT.md',
);
const CENSUS_PATH = path.join(
  REPO_ROOT,
  'docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md',
);

const CLUSTER_IDS = ['PB-U13', 'PB-U14', 'PB-U17', 'PB-U18', 'PB-U23'];
const ENGINES = ['Claude Code', 'omp', 'Codex'];
const STEP_CLASSES = [
  'branch/commit',
  'push',
  'PR create',
  'status checks',
  'release create',
  'publish',
  'merge/land',
];

// Split a markdown doc on `## ` headings → { <heading text>: section body }.
function parseH2Sections(text) {
  const sections = new Map();
  const lines = text.split('\n');
  let current = null;
  const body = [];
  const flush = () => {
    if (current !== null) sections.set(current, body.join('\n'));
    body.length = 0;
  };
  for (const line of lines) {
    const match = /^##\s+(.+)$/.exec(line);
    if (match) {
      flush();
      current = match[1].trim();
      continue;
    }
    if (current !== null) body.push(line);
  }
  flush();
  return sections;
}

// CENSUS blocks for the five deferred playbooks, `### PB-Uxx` → next `###`.
function parseCensusBlocks(text) {
  const blocks = new Map();
  for (const id of CLUSTER_IDS) {
    const start = text.indexOf(`### ${id}`);
    if (start === -1) continue;
    const rest = text.slice(start);
    const next = rest.indexOf('\n### ');
    blocks.set(id, next === -1 ? rest : rest.slice(0, next));
  }
  return blocks;
}

// Section found by prefix match on the heading text.
function findSection(sections, prefix) {
  for (const [heading, body] of sections) {
    if (heading.startsWith(prefix)) return { heading, body };
  }
  return null;
}

const REQUIRED_SECTION_PREFIXES = [
  'Scope',
  'Per-engine capability matrix',
  'Provider-API vs',
  'Land-authorization boundary',
  'Hook-free enforcement',
];

function requiredSectionsPresent(sections) {
  return REQUIRED_SECTION_PREFIXES.every((prefix) => findSection(sections, prefix));
}

describe('RELEASE_CLUSTER_CONTRACT.md (RCC-01)', () => {
  it('exists, carries the RCC-01 contract id, and ships all 5 required sections', () => {
    expect(fs.existsSync(CONTRACT_PATH)).toBe(true);
    const text = fs.readFileSync(CONTRACT_PATH, 'utf8');
    expect(text).toContain('RCC-01');
    const sections = parseH2Sections(text);
    for (const prefix of REQUIRED_SECTION_PREFIXES) {
      expect(findSection(sections, prefix), `missing section: ${prefix}`).not.toBeNull();
    }

    // Scope names every deferred playbook in the cluster.
    const scope = findSection(sections, 'Scope');
    for (const id of CLUSTER_IDS) {
      expect(scope.body, `scope omits ${id}`).toContain(id);
    }

    // Land-authorization boundary names the irreversible writes and the
    // explicit-authorization rule.
    const boundary = findSection(sections, 'Land-authorization boundary');
    expect(boundary.body).toMatch(/irreversible/i);
    expect(boundary.body).toMatch(/explicit user authorization/i);
    expect(boundary.body).toMatch(/never model-assumed|model-assumed/i);
  });

  it('capability matrix names all 3 engines and every step class the cluster needs', () => {
    const text = fs.readFileSync(CONTRACT_PATH, 'utf8');
    const matrix = findSection(parseH2Sections(text), 'Per-engine capability matrix');
    expect(matrix).not.toBeNull();
    for (const engine of ENGINES) {
      expect(matrix.body, `matrix omits engine ${engine}`).toContain(engine);
    }
    for (const step of STEP_CLASSES) {
      expect(matrix.body, `matrix omits step class ${step}`).toContain(step);
    }
  });

  it('fallback table names a step the provider API owns vs the `gh`/git fallback per playbook', () => {
    const text = fs.readFileSync(CONTRACT_PATH, 'utf8');
    const fallback = findSection(parseH2Sections(text), 'Provider-API vs');
    expect(fallback).not.toBeNull();
    for (const id of CLUSTER_IDS) {
      expect(fallback.body, `fallback table omits ${id}`).toContain(id);
    }
    expect(fallback.body).toMatch(/`gh`|gh CLI/);
    expect(fallback.body).toMatch(/provider.?API|provider API/i);
  });
});

describe('CENSUS RCC-01 citations (release deferral cluster)', () => {
  it('every deferred playbook row cites RCC-01', () => {
    const blocks = parseCensusBlocks(fs.readFileSync(CENSUS_PATH, 'utf8'));
    for (const id of CLUSTER_IDS) {
      const block = blocks.get(id);
      expect(block, `CENSUS block missing for ${id}`).toBeDefined();
      expect(block, `${id} does not cite RCC-01`).toContain('RCC-01');
    }
  });

  it('decision values stay `defer` — citations must not flip any decision', () => {
    const blocks = parseCensusBlocks(fs.readFileSync(CENSUS_PATH, 'utf8'));
    for (const id of CLUSTER_IDS) {
      const block = blocks.get(id);
      expect(block, `CENSUS block missing for ${id}`).toBeDefined();
      expect(block, `${id} decision changed`).toContain('- Decision: defer.');
    }
  });
});

describe('RCC-01 edge cases', () => {
  it('edge: dropping the land-authorization section breaks the required-section check', () => {
    const text = fs.readFileSync(CONTRACT_PATH, 'utf8');
    const sections = parseH2Sections(text);
    // Baseline: the on-disk doc passes the section check.
    expect(requiredSectionsPresent(sections)).toBe(true);
    // Mutation: strip the land-authorization section → the check must fail.
    // The authorization boundary is the highest-risk omission and must not
    // degrade silently.
    const mutated = new Map(sections);
    for (const heading of mutated.keys()) {
      if (heading.startsWith('Land-authorization boundary')) mutated.delete(heading);
    }
    expect(requiredSectionsPresent(mutated)).toBe(false);
    expect(findSection(mutated, 'Per-engine capability matrix')).not.toBeNull();
  });

  it('edge: no PROVEN LIVE claim — Codex enforcement stays advisory (BL-008)', () => {
    const text = fs.readFileSync(CONTRACT_PATH, 'utf8');
    expect(text).not.toMatch(/PROVEN LIVE/i);
    const sections = parseH2Sections(text);
    for (const prefix of ['Per-engine capability matrix', 'Hook-free enforcement']) {
      const section = findSection(sections, prefix);
      expect(section).not.toBeNull();
      expect(
        section.body,
        `${prefix} does not record advisory/instruction-mediated Codex enforcement`,
      ).toMatch(/advisory|instruction-mediated/i);
    }
  });
});
