import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const REGISTRY_PATH = 'manifests/documentation.yaml';
const PLATFORM_MANIFEST_PATH = 'manifests/platform.full.yaml';

const CLASSES = ['owner', 'canonical', 'generated', 'runtime', 'derived', 'archive'];
const AUDIENCES = ['agent', 'maintainer', 'user', 'owner', 'contributor'];
const OWNERS = ['product', 'runtime', 'adapter', 'security', 'release', 'project-owner'];
const MERGE_STRATEGIES = ['skip', 'overwrite_with_backup', 'merge_env_overwrite_with_backup', 'none'];
const LOAD_POLICIES = ['always', 'on-demand', 'task-routed', 'continuation-only', 'never'];
const ARCHIVE_POLICIES = ['never', 'replace-with-snapshot', 'date-rotate', 'immutable', 'owner-decides'];
const BUDGET_ENFORCEMENTS = ['none', 'warning', 'error'];
const KEBAB = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function loadRegistry() {
  return yaml.parse(fs.readFileSync(abs(REGISTRY_PATH), 'utf8'));
}

function existsOnDisk(repoPath) {
  const p = repoPath.endsWith('/') ? repoPath.slice(0, -1) : repoPath;
  try {
    // resolve symlinks before existence check (dev mirrors are symlinks)
    fs.realpathSync(abs(p));
    return true;
  } catch {
    return false;
  }
}

// Validate a parsed registry doc; returns an array of problem strings (empty = valid).
function validateRegistry(doc) {
  const problems = [];
  if (!doc || typeof doc !== 'object') return ['registry is not an object'];
  if (doc.version !== 1) problems.push('version must be 1');
  if (doc.generated !== false) problems.push('generated must be false');
  if (!Array.isArray(doc.entries) || doc.entries.length === 0) {
    problems.push('entries must be a non-empty array');
    return problems;
  }
  const seen = new Map();
  doc.entries.forEach((e, i) => {
    const tag = `entry[${i}] (${e && e.path ? e.path : 'no-path'})`;
    if (!e || typeof e !== 'object') { problems.push(`${tag}: not an object`); return; }
    if (typeof e.id !== 'string' || !KEBAB.test(e.id)) problems.push(`${tag}: id missing/not kebab-case`);
    if (typeof e.path !== 'string' || e.path.length === 0) problems.push(`${tag}: path missing`);
    else {
      if (seen.has(e.path)) problems.push(`${tag}: duplicate path '${e.path}' (first at index ${seen.get(e.path)})`);
      else seen.set(e.path, i);
    }
    if (!CLASSES.includes(e.class)) problems.push(`${tag}: bad class '${e.class}'`);
    if (!Array.isArray(e.audience) || e.audience.length === 0 || e.audience.some((a) => !AUDIENCES.includes(a))) {
      problems.push(`${tag}: audience must be a non-empty subset of ${AUDIENCES.join(',')}`);
    }
    if (!OWNERS.includes(e.owner)) problems.push(`${tag}: bad owner '${e.owner}'`);
    if (typeof e.source_of_truth !== 'string' || e.source_of_truth.length === 0) {
      problems.push(`${tag}: source_of_truth missing`);
    }
    if (!MERGE_STRATEGIES.includes(e.merge_strategy)) problems.push(`${tag}: bad merge_strategy '${e.merge_strategy}'`);
    if (!LOAD_POLICIES.includes(e.load_policy)) problems.push(`${tag}: bad load_policy '${e.load_policy}'`);
    if (!Array.isArray(e.validation) || e.validation.length === 0) {
      problems.push(`${tag}: validation must be a non-empty list`);
    } else {
      for (const v of e.validation) {
        if (typeof v !== 'string') { problems.push(`${tag}: validation item not a string`); continue; }
        if (v === 'doctor' || v === 'manual' || v === 'none') continue;
        if (v.startsWith('test:')) {
          if (!existsOnDisk(v.slice(5))) problems.push(`${tag}: validation test path '${v.slice(5)}' missing on disk`);
          continue;
        }
        problems.push(`${tag}: unknown validation '${v}'`);
      }
    }
    if (!ARCHIVE_POLICIES.includes(e.archive_policy)) problems.push(`${tag}: bad archive_policy '${e.archive_policy}'`);
    if (e.budget !== undefined) {
      if (typeof e.budget !== 'object' || e.budget === null) problems.push(`${tag}: budget not an object`);
      else {
        if (!Number.isInteger(e.budget.max_lines) || e.budget.max_lines <= 0) {
          problems.push(`${tag}: budget.max_lines must be a positive int`);
        }
        if (!BUDGET_ENFORCEMENTS.includes(e.budget.enforcement)) {
          problems.push(`${tag}: bad budget.enforcement '${e.budget.enforcement}'`);
        }
      }
    }
    if (e.notes !== undefined && typeof e.notes !== 'string') problems.push(`${tag}: notes must be a string`);
    if (e.local_only !== undefined && typeof e.local_only !== 'boolean') problems.push(`${tag}: local_only must be a boolean`);
  });
  // cross-entry disk checks (local_only entries are optional machine-local files:
  // absent on a clean checkout is valid; when present they are checked like any other)
  for (const e of doc.entries) {
    if (typeof e.path !== 'string' || e.path.length === 0) continue;
    if (e.local_only === true && !existsOnDisk(e.path)) continue;
    if (!existsOnDisk(e.path)) problems.push(`entry path '${e.path}' does not exist on disk`);
    if (typeof e.source_of_truth === 'string' && e.source_of_truth.length > 0 && !existsOnDisk(e.source_of_truth)) {
      problems.push(`entry '${e.path}': source_of_truth '${e.source_of_truth}' does not exist on disk`);
    }
  }
  return problems;
}

// Find the winning entry for a repo-relative file path: exact file match, else the
// longest ancestor dir entry (path ending '/'). Deeper entry wins.
function matchEntry(doc, filePath) {
  let best = null;
  for (const e of doc.entries) {
    if (e.path.endsWith('/')) {
      if (filePath.startsWith(e.path) && filePath.length > e.path.length) {
        if (!best || e.path.length > best.path.length) best = e;
      }
    } else if (e.path === filePath) {
      if (!best || e.path.length > best.path.length || !best.path.endsWith('/')) best = e;
    }
  }
  return best;
}

function walk(dirRel) {
  const out = [];
  const dirAbs = abs(dirRel);
  if (!fs.existsSync(dirAbs)) return out;
  for (const name of fs.readdirSync(dirAbs)) {
    const rel = dirRel === '.' ? name : `${dirRel}/${name}`;
    let st;
    try {
      st = fs.statSync(abs(rel)); // follows symlinks; dangling symlinks throw
    } catch {
      continue;
    }
    if (st.isDirectory()) out.push(...walk(rel));
    else if (name.endsWith('.md')) out.push(rel);
  }
  return out;
}

const baseEntry = {
  id: 'fixture-entry',
  path: 'CLAUDE.md',
  class: 'canonical',
  audience: ['agent'],
  owner: 'product',
  source_of_truth: 'CLAUDE.md',
  merge_strategy: 'none',
  load_policy: 'on-demand',
  validation: ['manual'],
  archive_policy: 'never',
};

function fixtureDoc(entries) {
  return { version: 1, generated: false, description: 'fixture', entries };
}

describe('docRegistry — schema (SPEC §7.1)', () => {
  it('parses with version 1, generated false, non-empty schema-valid entries', () => {
    const doc = loadRegistry();
    const problems = validateRegistry(doc);
    expect(problems).toEqual([]);
  });
});

describe('docRegistry — coverage (SPEC §7.2, FR-001)', () => {
  it('every .md under root, docs/, and template_project/ is classified', () => {
    const doc = loadRegistry();
    const files = [...walk('.').filter((f) => !f.includes('/')), ...walk('docs'), ...walk('template_project')];
    const uncovered = files.filter((f) => !matchEntry(doc, f));
    expect(uncovered).toEqual([]);
  });
});

describe('docRegistry — matching semantics', () => {
  it('a deeper file entry overrides a dir entry', () => {
    const doc = loadRegistry();
    // real-registry case: template_project/docs/PROJECT.md must resolve to its file entry,
    // not the template_project/docs/ dir entry
    const winner = matchEntry(doc, 'template_project/docs/PROJECT.md');
    expect(winner).toBeTruthy();
    expect(winner.path).toBe('template_project/docs/PROJECT.md');
    expect(winner.merge_strategy).toBe('skip');
  });
  it('deepest dir entry wins over a shallower dir entry', () => {
    const doc = fixtureDoc([
      { ...baseEntry, id: 'outer', path: 'docs/', class: 'canonical' },
      { ...baseEntry, id: 'inner', path: 'docs/archive/', class: 'archive' },
    ]);
    expect(matchEntry(doc, 'docs/archive/x.md').id).toBe('inner');
    expect(matchEntry(doc, 'docs/y.md').id).toBe('outer');
  });
});

describe('docRegistry — manifest consistency (FR-002)', () => {
  it('every platform.full.yaml mergeStrategy:skip item has a registry entry with merge_strategy: skip', () => {
    const doc = loadRegistry();
    const platform = yaml.parse(fs.readFileSync(abs(PLATFORM_MANIFEST_PATH), 'utf8'));
    const items = platform.files || platform.items || [];
    const skipItems = items.filter((i) => i.mergeStrategy === 'skip');
    // Count is read from the manifest, not pinned — consolidation/consolidated
    // cycles (e.g. DOC-205 stubbing) may change it without a test edit.
    expect(skipItems.length).toBeGreaterThan(0);
    const missing = [];
    for (const item of skipItems) {
      let registryPath = `template_project/${item.sourceTemplate}`;
      // directory sourceTemplates map to a dir path ending '/'
      if (fs.existsSync(abs(registryPath)) && fs.statSync(abs(registryPath)).isDirectory()) {
        registryPath += '/';
      }
      const entry = doc.entries.find((e) => e.path === registryPath);
      if (!entry) {
        missing.push(`${item.id || item.sourceTemplate}: no registry entry at '${registryPath}'`);
      } else if (entry.merge_strategy !== 'skip') {
        missing.push(`${item.id || item.sourceTemplate}: entry '${registryPath}' merge_strategy='${entry.merge_strategy}'`);
      }
    }
    expect(missing).toEqual([]);
  });
});

describe('docRegistry — local_only (optional machine-local) entries', () => {
  const missing = { ...baseEntry, id: 'local-doc', path: 'docs/NOPE_LOCAL.md', source_of_truth: 'docs/NOPE_LOCAL.md' };
  it('a missing tracked entry is still rejected', () => {
    expect(validateRegistry(fixtureDoc([missing])).some((p) => p.includes('does not exist on disk'))).toBe(true);
  });
  it('a missing local_only entry is accepted (clean checkout)', () => {
    expect(validateRegistry(fixtureDoc([{ ...missing, local_only: true }]))).toEqual([]);
  });
  it('a present local_only entry is still validated like any other', () => {
    const bad = { ...baseEntry, local_only: true, class: 'bogus' };
    expect(validateRegistry(fixtureDoc([bad])).some((p) => p.includes('class'))).toBe(true);
  });
  it('local_only must be a boolean', () => {
    expect(validateRegistry(fixtureDoc([{ ...baseEntry, local_only: 'yes' }])).some((p) => p.includes('local_only'))).toBe(true);
  });
  it('every local_only registry entry is gitignored (machine-local by construction)', () => {
    const ignored = fs.readFileSync(abs('.gitignore'), 'utf8').split('\n').map((l) => l.trim());
    const bad = loadRegistry().entries.filter((e) => e.local_only === true && !ignored.includes(e.path));
    expect(bad.map((e) => e.path)).toEqual([]);
  });
  it('docs/WORKLOG_ARCHIVE.md is declared local_only', () => {
    const e = loadRegistry().entries.find((x) => x.path === 'docs/WORKLOG_ARCHIVE.md');
    expect(e && e.local_only).toBe(true);
  });
});

describe('docRegistry — validator rejects malformed registries', () => {
  it('rejects an entry missing a required field', () => {
    const bad = { ...baseEntry };
    delete bad.owner;
    expect(validateRegistry(fixtureDoc([bad])).length).toBeGreaterThan(0);
  });
  it('rejects a bad enum value', () => {
    const bad = { ...baseEntry, class: 'bogus' };
    expect(validateRegistry(fixtureDoc([bad])).some((p) => p.includes('class'))).toBe(true);
  });
  it('rejects a duplicate path', () => {
    const a = { ...baseEntry, id: 'entry-a' };
    const b = { ...baseEntry, id: 'entry-b' };
    expect(validateRegistry(fixtureDoc([a, b])).some((p) => p.includes('duplicate'))).toBe(true);
  });
  it('rejects a dangling source_of_truth', () => {
    const bad = { ...baseEntry, source_of_truth: 'docs/NOPE_DOES_NOT_EXIST.md' };
    expect(validateRegistry(fixtureDoc([bad])).some((p) => p.includes('source_of_truth'))).toBe(true);
  });
  it('rejects an empty validation list', () => {
    const bad = { ...baseEntry, validation: [] };
    expect(validateRegistry(fixtureDoc([bad])).length).toBeGreaterThan(0);
  });
});

describe('docRegistry — context_layers schema (DOC-201 FR-001)', () => {
  // Tolerant when the block is absent — TASK-207 adds it in wave 1. When
  // present, every layer is a non-empty array of ≤5 paths, each covered by a
  // registry entry (path exists is proven by the coverage/existence walks).
  const LAYER_KEYS = new Set(['task_types', 'intents']);

  it('absent context_layers block is tolerated', () => {
    const doc = loadRegistry();
    if (doc.context_layers === undefined) return; // pre-wave-1 state: nothing to assert
    expect(typeof doc.context_layers).toBe('object');
  });

  it('when present, every listed path is a registry-covered path and ≤5 per layer', () => {
    const doc = loadRegistry();
    if (doc.context_layers === undefined) return;
    const cl = doc.context_layers;
    const problems = [];
    if (cl === null || typeof cl !== 'object' || Array.isArray(cl)) {
      problems.push('context_layers must be a map of groups');
    } else {
      for (const [group, layers] of Object.entries(cl)) {
        if (!LAYER_KEYS.has(group)) problems.push(`context_layers: unknown group '${group}'`);
        if (layers === null || typeof layers !== 'object' || Array.isArray(layers)) {
          problems.push(`context_layers.${group}: must be a map of layer → [paths]`);
          continue;
        }
        for (const [layer, paths] of Object.entries(layers)) {
          const tag = `context_layers.${group}.${layer}`;
          if (!Array.isArray(paths)) {
            problems.push(`${tag}: must be an array of doc paths`);
            continue;
          }
          if (paths.length > 5) problems.push(`${tag}: ${paths.length} paths exceeds 5`);
          for (const p of paths) {
            if (typeof p !== 'string' || p.length === 0) {
              problems.push(`${tag}: non-string/empty path`);
              continue;
            }
            const entry = doc.entries.find((e) => e.path === p);
            if (!entry) problems.push(`${tag}: '${p}' has no registry entry`);
            if (!existsOnDisk(p)) problems.push(`${tag}: '${p}' missing on disk`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });
});

describe('docRegistry — budgets', () => {
  it('entries with budget.enforcement: error obey max_lines on disk', () => {
    const doc = loadRegistry();
    const violations = [];
    for (const e of doc.entries) {
      if (!e.budget || e.budget.enforcement !== 'error') continue;
      if (e.path.endsWith('/')) continue; // dir budgets are not line-checked here
      const lines = fs.readFileSync(abs(e.path), 'utf8').split('\n').length;
      if (lines > e.budget.max_lines) {
        violations.push(`${e.path}: ${lines} lines > max_lines ${e.budget.max_lines}`);
      }
    }
    expect(violations).toEqual([]);
  });
  it('docs/STATUS.md enforces error budget at 150 lines (flipped by TASK-005)', () => {
    const doc = loadRegistry();
    const status = doc.entries.find((e) => e.path === 'docs/STATUS.md');
    expect(status).toBeTruthy();
    expect(status.budget).toEqual({ max_lines: 150, enforcement: 'error' });
    expect(status.archive_policy).toBe('date-rotate');
  });
});
