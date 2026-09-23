import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import {
  loadInstructionRules,
  matchPathScope,
  rulesForPath,
} from './helpers/semanticParity.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const exists = (p) => fs.existsSync(abs(p));
const read = (p) => fs.readFileSync(abs(p), 'utf8');

// SPEC §7.1: the four marker-bearing contract files. template_project/.omp/RULES.md and
// .omp/RULES.md are marker-free by policy (per-turn line tax; <80 budget in
// ompContextLayer.test.js) and must never appear in any rule's marker_in.
const MARKER_FILES = [
  'template_project/CLAUDE.md',
  'template_project/AGENTS.md',
  'CLAUDE.md',
  'AGENTS.md',
];
const MARKER_FREE_FILES = ['template_project/.omp/RULES.md', '.omp/RULES.md'];

const ID_RE = /^[A-Z]+(-[A-Z]+)*-\d{2}$/;
const MARKER_RE = /<!--\s*RULES?:\s*([A-Z0-9-]+(?:[\s,]+[A-Z0-9-]+)*)\s*-->/g;

/** All rule IDs named inside `<!-- RULE… -->` markers in `text` (in order). */
export function collectMarkedIds(text) {
  const ids = [];
  for (const m of text.matchAll(MARKER_RE)) {
    for (const tok of m[1].split(/[\s,]+/)) {
      if (tok) ids.push(tok);
    }
  }
  return ids;
}

/**
 * Validate a parsed manifest + marker texts. Returns a list of problem strings;
 * an empty list means the catalog/markers are consistent.
 * `fileTexts` maps file path → file content (only files present on disk).
 */
export function validateRules(manifest, fileTexts) {
  const problems = [];
  const rules = manifest && Array.isArray(manifest.rules) ? manifest.rules : null;
  if (!rules) return ['manifest has no rules array'];
  const declared = new Set();
  for (const r of rules) {
    if (!r || typeof r.id !== 'string' || !ID_RE.test(r.id)) {
      problems.push(`bad or missing id: ${JSON.stringify(r && r.id)}`);
      continue;
    }
    if (declared.has(r.id)) problems.push(`duplicate id: ${r.id}`);
    declared.add(r.id);
    if (!r.title || !String(r.title).trim()) problems.push(`${r.id}: empty title`);
    if (!['critical', 'supporting'].includes(r.kind)) {
      problems.push(`${r.id}: bad kind ${JSON.stringify(r.kind)}`);
    }
    if (!r.statement || !String(r.statement).trim()) {
      problems.push(`${r.id}: empty statement`);
    }
    if (!Array.isArray(r.marker_in) || r.marker_in.length === 0) {
      problems.push(`${r.id}: marker_in must be a non-empty list`);
    } else {
      for (const f of r.marker_in) {
        if (!MARKER_FILES.includes(f)) {
          problems.push(`${r.id}: marker_in ${f} is not a marker-bearing file`);
        }
        if (MARKER_FREE_FILES.includes(f)) {
          problems.push(`${r.id}: marker_in ${f} is marker-free by policy`);
        }
      }
    }
    if (r.kind === 'critical' && (!r.anchor || !String(r.anchor).trim())) {
      problems.push(`${r.id}: critical rule requires a non-empty anchor`);
    }
    // DOC-302 (FR-003): optional `paths` — array of repo-relative glob strings.
    // `**` = any depth, `*` = one segment, `?` = one char; `/`-separated;
    // no leading `/`, no `..`, no backslashes, no empty/non-string items.
    if (r.paths !== undefined) {
      if (!Array.isArray(r.paths) || r.paths.length === 0) {
        problems.push(`${r.id}: paths must be a non-empty list of glob strings`);
      } else {
        for (const p of r.paths) {
          if (typeof p !== 'string' || !p.trim()) {
            problems.push(`${r.id}: paths item must be a non-empty string`);
            continue;
          }
          if (p.startsWith('/')) {
            problems.push(`${r.id}: paths pattern must be repo-relative (no leading /): ${p}`);
          }
          if (p.includes('..')) {
            problems.push(`${r.id}: paths pattern must not contain '..': ${p}`);
          }
          if (p.includes('\\')) {
            problems.push(`${r.id}: paths pattern must use '/' separators: ${p}`);
          }
        }
      }
    }
  }

  for (const [file, text] of Object.entries(fileTexts)) {
    const marked = collectMarkedIds(text);
    for (const id of marked) {
      if (!declared.has(id)) problems.push(`${file}: marker references undeclared ${id}`);
    }
    const counts = new Map();
    for (const id of marked) counts.set(id, (counts.get(id) || 0) + 1);
    for (const [id, n] of counts) {
      if (n > 1) problems.push(`${file}: ${id} marked ${n} times`);
    }
    for (const r of rules) {
      if (!r || !declared.has(r.id)) continue;
      if (Array.isArray(r.marker_in) && r.marker_in.includes(file)) {
        if (!counts.get(r.id)) problems.push(`${file}: declared ${r.id} has no marker`);
        if (r.kind === 'critical' && r.anchor && !text.includes(r.anchor)) {
          problems.push(`${file}: anchor for ${r.id} missing: ${r.anchor}`);
        }
      }
    }
  }
  return problems;
}

function loadManifest() {
  return YAML.parse(read('manifests/instructionRules.yaml'));
}

/** marker-bearing files that exist on disk → their text. */
function loadMarkerFileTexts() {
  const out = {};
  for (const f of MARKER_FILES) {
    if (exists(f)) out[f] = read(f);
  }
  return out;
}

describe('instructionRules.yaml — SPEC §7.1/§7.2/§7.3 (DOC-101)', () => {
  it('manifest parses; every rule schema-valid (unique id, kind enum, marker_in ⊆ the four marker-bearing contract files, anchor iff critical)', () => {
    const manifest = loadManifest();
    const problems = validateRules(manifest, {});
    expect(problems, problems.join('\n')).toEqual([]);
    // catalog sanity: the SPEC §7.2 initial catalog, incl. adopted CTX-01..10
    const ids = manifest.rules.map((r) => r.id);
    for (const required of [
      'CORE-01', 'EXEC-01', 'EXEC-02', 'IDX-01', 'SKILL-01', 'OWN-01',
      'SAFE-01', 'CTX-01', 'CTX-10', 'HAND-02', 'BUDGET-01', 'TIER-01',
      'FALLBACK-01',
    ]) {
      expect(ids, `catalog must declare ${required}`).toContain(required);
    }
  });

  it('the two template contract files exist on disk', () => {
    // Root CLAUDE.md/AGENTS.md are gitignored dev mirrors — absent in fresh
    // clones and in worktrees; they are checked only when present on disk.
    expect(exists('template_project/CLAUDE.md')).toBe(true);
    expect(exists('template_project/AGENTS.md')).toBe(true);
  });

  it('every declared ID appears inside markers exactly once per marker_in file, and every critical anchor survives there', () => {
    const manifest = loadManifest();
    const texts = loadMarkerFileTexts();
    expect(Object.keys(texts)).toEqual(
      expect.arrayContaining(['template_project/CLAUDE.md', 'template_project/AGENTS.md']),
    );
    const problems = validateRules(manifest, texts);
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('every BMK task required_rule_ids ⊆ catalog and non-empty', () => {
    const manifest = loadManifest();
    const declared = new Set(manifest.rules.map((r) => r.id));
    const dir = 'tests/fixtures/doc-benchmark/tasks';
    const files = fs.readdirSync(abs(dir)).filter((f) => /^BMK-\d+\.yaml$/.test(f));
    expect(files.length).toBe(8);
    for (const f of files) {
      const doc = YAML.parse(read(path.join(dir, f)));
      expect(Array.isArray(doc.required_rule_ids), `${f}: required_rule_ids must be a list`).toBe(true);
      expect(doc.required_rule_ids.length, `${f}: required_rule_ids must be non-empty`).toBeGreaterThan(0);
      for (const id of doc.required_rule_ids) {
        expect(declared.has(id), `${f}: ${id} not in catalog`).toBe(true);
      }
    }
  });

  it('edge — a marker referencing an undeclared ID is flagged; real files contain none', () => {
    const manifest = loadManifest();
    const synthetic = 'x\n<!-- RULE: NOPE-99 -->\ny\n';
    const problems = validateRules(manifest, { 'synthetic.md': synthetic });
    expect(problems.join('\n')).toContain('undeclared NOPE-99');
    // and the real marker-bearing files carry no undeclared marker IDs
    const realProblems = validateRules(manifest, loadMarkerFileTexts()).filter((p) =>
      p.includes('undeclared'),
    );
    expect(realProblems, realProblems.join('\n')).toEqual([]);
  });

  it('edge — an ID marked twice in one file is flagged', () => {
    const manifest = loadManifest();
    const synthetic = '<!-- RULE: EXEC-01 -->\n- a\n<!-- RULE: EXEC-01 -->\n- b\n';
    const problems = validateRules(manifest, { 'synthetic.md': synthetic });
    expect(problems.join('\n')).toContain('EXEC-01 marked 2 times');
  });

  it('edge — a critical rule whose anchor substring is missing from a marker_in file is flagged; real anchors all present', () => {
    const manifest = loadManifest();
    const syntheticRules = {
      rules: [
        {
          id: 'FAKE-01',
          title: 'fake',
          kind: 'critical',
          statement: 'x',
          marker_in: ['template_project/CLAUDE.md'],
          anchor: 'THIS ANCHOR DOES NOT EXIST ANYWHERE',
        },
      ],
    };
    const problems = validateRules(syntheticRules, {
      'template_project/CLAUDE.md': read('template_project/CLAUDE.md'),
    });
    expect(problems.join('\n')).toContain('anchor for FAKE-01 missing');
    // real critical anchors survive in every existing marker_in file
    const realProblems = validateRules(manifest, loadMarkerFileTexts()).filter((p) =>
      p.includes('anchor'),
    );
    expect(realProblems, realProblems.join('\n')).toEqual([]);
  });

  it('marker-free policy: RULES.md files carry no rule markers', () => {
    for (const f of MARKER_FREE_FILES) {
      if (!exists(f)) continue;
      expect(collectMarkedIds(read(f)), `${f} must stay marker-free`).toEqual([]);
    }
  });
});

describe('path-scoped rules — DOC-302 (FR-003/FR-004)', () => {
  const baseRule = () => ({
    id: 'TEST-01',
    title: 'x',
    kind: 'supporting',
    statement: 'x',
    marker_in: ['template_project/CLAUDE.md'],
  });

  it('matchPathScope: `**` matches any depth under the scoped dir', () => {
    expect(matchPathScope('docs/AI_HANDOFF/**', 'docs/AI_HANDOFF/tasks/TASK-1.md')).toBe(true);
    expect(matchPathScope('docs/AI_HANDOFF/**', 'docs/AI_HANDOFF/INDEX.md')).toBe(true);
    expect(matchPathScope('docs/AI_HANDOFF/**', 'src/x.js')).toBe(false);
    expect(matchPathScope('docs/AI_HANDOFF/**', 'docs/OTHER/x.md')).toBe(false);
  });

  it('matchPathScope: glob edges — `*` stays inside one segment, `?` is exactly one char, `**` works at start/end', () => {
    // `*` must not cross `/`
    expect(matchPathScope('a/*/c', 'a/b/c')).toBe(true);
    expect(matchPathScope('a/*/c', 'a/b/d/c')).toBe(false);
    expect(matchPathScope('a/*/c', 'a/c')).toBe(false);
    // `?` matches exactly one character
    expect(matchPathScope('a/b?.js', 'a/bx.js')).toBe(true);
    expect(matchPathScope('a/b?.js', 'a/b.js')).toBe(false);
    expect(matchPathScope('a/b?.js', 'a/bxy.js')).toBe(false);
    // `**` at start matches any leading depth
    expect(matchPathScope('**/x.md', 'x.md')).toBe(true);
    expect(matchPathScope('**/x.md', 'a/b/x.md')).toBe(true);
    // `**` at end matches any trailing depth including zero segments
    expect(matchPathScope('docs/**', 'docs')).toBe(true);
    expect(matchPathScope('docs/**', 'docs/a/b/c.md')).toBe(true);
    // no match
    expect(matchPathScope('src/**', 'tests/src/x.js')).toBe(false);
    // exact path without globs
    expect(matchPathScope('docs/INDEX.md', 'docs/INDEX.md')).toBe(true);
    expect(matchPathScope('docs/INDEX.md', 'docs/index.md')).toBe(false);
  });

  it('paths schema violations are rejected by validateRules, naming the rule id', () => {
    const cases = [
      { paths: 'docs/**', why: 'non-array' },
      { paths: [], why: 'empty list' },
      { paths: [''], why: 'empty string' },
      { paths: ['docs/../x/**'], why: '..' },
      { paths: ['/abs/**'], why: 'leading /' },
      { paths: ['docs\\x\\**'], why: 'backslash' },
      { paths: [42], why: 'non-string item' },
    ];
    for (const c of cases) {
      const manifest = { rules: [{ ...baseRule(), paths: c.paths }] };
      const problems = validateRules(manifest, {});
      expect(
        problems.some((p) => p.startsWith('TEST-01: paths')),
        `${c.why} (${JSON.stringify(c.paths)}) should be rejected; got: ${problems.join(' | ')}`,
      ).toBe(true);
    }
  });

  it('rulesForPath returns rules whose paths match; rules without paths are never returned', () => {
    const rules = loadInstructionRules(root);
    const scoped = rulesForPath(rules, 'docs/AI_HANDOFF/INDEX.md');
    const ids = scoped.map((r) => r.id);
    expect(ids).toContain('HAND-01');
    expect(ids).toContain('HAND-02');
    // file-scoped-only rules (no `paths`) are never path-scoped
    const synthetic = { ...baseRule(), id: 'SYN-01' };
    const mixed = [...rules, synthetic];
    expect(rulesForPath(mixed, 'docs/AI_HANDOFF/x.md').map((r) => r.id)).not.toContain('SYN-01');
    // outside the scope → no handoff rules
    expect(rulesForPath(rules, 'src/x.js').map((r) => r.id)).not.toContain('HAND-01');
    // a synthetic scoped rule matches its own glob
    const scoped2 = { ...baseRule(), id: 'SYN-02', paths: ['src/**'] };
    expect(rulesForPath([...rules, scoped2], 'src/a/b.js').map((r) => r.id)).toContain('SYN-02');
  });

  it('regression: real manifest with `paths` present validates clean; rules without `paths` stay valid', () => {
    const manifest = loadManifest();
    const problems = validateRules(manifest, {});
    expect(problems, problems.join('\n')).toEqual([]);
    // a rule with no `paths` adds no problem
    const problems2 = validateRules({ rules: [baseRule()] }, {});
    expect(problems2.filter((p) => p.includes('paths')), problems2.join('\n')).toEqual([]);
  });
});
