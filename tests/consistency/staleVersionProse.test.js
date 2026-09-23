import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const REGISTRY_PATH = 'manifests/documentation.yaml';

const STALE_RE = /v\d+\.\d+\.\d+/g;
const RENDER_VAR_RE = /\{\{[\s\S]*?\}\}/g;
const SCANNED_CLASSES = new Set(['canonical', 'generated']);

// Files under scanned template_project/ surfaces that legitimately carry a vX.Y.Z literal
// (2026-09-19 sweep). Every entry MUST state why; .md entries MUST carry a written
// justification of why a doc surface pins a version string.
const ALLOWLIST = {
  'template_project/.gitignore':
    'comment records the release that removed the Antigravity adapter — historical fact, not shipped prose',
  'template_project/.claude/agents/code-reviewer.md':
    'rubric row quotes the literal "v1.5.5+ contract" wording of the reviewer refusal reason — contractual string, not version-pinned framing',
  'template_project/.omp/agents/code-reviewer.md':
    'omp mirror of the same reviewer rubric row quoting the "v1.5.5+ contract" refusal reason — contractual string, not version-pinned framing',
  'template_project/.claude/ukit/index/unic-gateway.mjs':
    'code comments record the omp version the gateway detection was verified against — verification evidence, not prose',
  'template_project/.omp/hooks/pre/ukit-bridge.js':
    'code comments record omp versions verified during source reads — verification evidence, not prose',
  'template_project/.omp/config.yml':
    'comment records the omp version the config keys were verified against — verification evidence, not prose',
};

function loadRegistry() {
  return yaml.parse(fs.readFileSync(abs(REGISTRY_PATH), 'utf8'));
}

// Strip {{ ... }} render vars so v{{ukit.version}} cannot trip the literal regex.
function stripRenderVars(content) {
  return content.replace(RENDER_VAR_RE, '');
}

// Return all stale version literals in a content string (render vars removed first).
function findStaleLiterals(content) {
  const hits = [];
  const stripped = stripRenderVars(content);
  let m;
  STALE_RE.lastIndex = 0;
  while ((m = STALE_RE.exec(stripped)) !== null) hits.push(m[0]);
  return hits;
}

function walkAll(dirRel) {
  const out = [];
  const dirAbs = abs(dirRel);
  if (!fs.existsSync(dirAbs)) return out;
  for (const name of fs.readdirSync(dirAbs)) {
    const rel = `${dirRel}/${name}`;
    let st;
    try {
      st = fs.statSync(abs(rel)); // follows symlinks; dangling symlinks throw
    } catch {
      continue;
    }
    if (st.isDirectory()) out.push(...walkAll(rel));
    else out.push(rel); // any extension — scope is NOT .md-only
  }
  return out;
}

// Build the set of repo-relative files scanned by this check: every file of any
// extension beneath registry `template_project/` entries whose class is canonical or
// generated. Dir entries include all nested files.
function scannedPaths(doc) {
  const files = new Set();
  for (const e of doc.entries) {
    if (typeof e.path !== 'string' || !e.path.startsWith('template_project/')) continue;
    if (!SCANNED_CLASSES.has(e.class)) continue;
    if (e.path.endsWith('/')) {
      for (const f of walkAll(e.path.slice(0, -1))) files.add(f);
    } else {
      files.add(e.path);
    }
  }
  return files;
}

// Scan a single repo-relative file; returns [] when the path is out of scope.
function scanRepoFile(doc, relPath, paths = scannedPaths(doc)) {
  if (!paths.has(relPath)) return [];
  if (!fs.existsSync(abs(relPath))) return [];
  return findStaleLiterals(fs.readFileSync(abs(relPath), 'utf8'));
}

describe('staleVersionProse — adapter surface scan (SPEC §8, FR-007)', () => {
  it('zero vX.Y.Z literals outside {{ }} on scanned template_project/ surfaces', () => {
    const doc = loadRegistry();
    const paths = scannedPaths(doc);
    expect(paths.size).toBeGreaterThan(0);
    const violations = [];
    for (const rel of paths) {
      if (rel in ALLOWLIST) continue;
      const hits = scanRepoFile(doc, rel, paths);
      for (const h of hits) violations.push(`${rel}: stale version literal '${h}'`);
    }
    expect(violations).toEqual([]);
  });
});

describe('staleVersionProse — render-var exemption', () => {
  it('v{{ukit.version}} does not trip the check', () => {
    const sample = '## UKit v{{ukit.version}} Shared Runtime';
    expect(findStaleLiterals(sample)).toEqual([]);
  });
  it('real template_project/CLAUDE.md + AGENTS.md carry no stale literal outside render vars', () => {
    for (const rel of ['template_project/CLAUDE.md', 'template_project/AGENTS.md']) {
      if (!fs.existsSync(abs(rel))) continue;
      expect(findStaleLiterals(fs.readFileSync(abs(rel), 'utf8'))).toEqual([]);
    }
  });
});

describe('staleVersionProse — allowlist hygiene', () => {
  it('every allowlist entry exists on disk, has a non-empty reason, and still needs the exemption', () => {
    const problems = [];
    for (const [rel, reason] of Object.entries(ALLOWLIST)) {
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        problems.push(`${rel}: empty allowlist reason`);
      }
      if (!fs.existsSync(abs(rel))) {
        problems.push(`${rel}: allowlisted path missing on disk`);
        continue;
      }
      const hits = findStaleLiterals(fs.readFileSync(abs(rel), 'utf8'));
      if (hits.length === 0) problems.push(`${rel}: allowlisted but no literal present — remove stale entry`);
    }
    expect(problems).toEqual([]);
  });
});

describe('staleVersionProse — scope boundary (DOC-107 owns README)', () => {
  it('excluded surfaces are never in the scanned set', () => {
    const doc = loadRegistry();
    const paths = scannedPaths(doc);
    for (const rel of ['README.md', 'CHANGELOG.md', 'docs/WORKLOG.md']) {
      expect(paths.has(rel)).toBe(false);
    }
    expect([...paths].some((p) => p.startsWith('docs/archive/'))).toBe(false);
  });
  it('a planted literal in an excluded path does not fail', () => {
    const doc = loadRegistry();
    // README.md carries v1.3.1 today; scanRepoFile must refuse to scan it
    expect(scanRepoFile(doc, 'README.md')).toEqual([]);
    expect(scanRepoFile(doc, 'CHANGELOG.md')).toEqual([]);
  });
});

describe('staleVersionProse — negative control', () => {
  it('a planted stale literal is detected', () => {
    expect(findStaleLiterals('## UKit v9.9.9 Shared Runtime')).toEqual(['v9.9.9']);
    expect(findStaleLiterals('intro v1.5.0 middle v2.6.6 end')).toEqual(['v1.5.0', 'v2.6.6']);
  });
});

describe('staleVersionProse — rendered mirror sync', () => {
  const mirrors = [
    { path: '.codex/README.md', rendered: ['# @ngockhoale/ukit', 'Package manager: yarn'] },
    { path: '.ukit/README.md', rendered: ['# UKit Shared Runtime'] },
  ];
  for (const m of mirrors) {
    it.runIf(fs.existsSync(abs(m.path)))(`${m.path}: zero literals, rendered values kept, no {{ left`, () => {
      const content = fs.readFileSync(abs(m.path), 'utf8');
      expect(findStaleLiterals(content)).toEqual([]);
      expect(content).not.toMatch(/\{\{/);
      for (const token of m.rendered) expect(content).toContain(token);
    });
  }
});
