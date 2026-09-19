import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

// TASK-002 / DOC-002 — structural test for the cross-agent benchmark corpus.
// Validates tests/fixtures/doc-benchmark/ per SPEC §7.3 and cross-references
// doc-path fields against manifests/documentation.yaml (TASK-001 output).

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const CORPUS_DIR = 'tests/fixtures/doc-benchmark';
const CORPUS_PATH = `${CORPUS_DIR}/corpus.yaml`;
const REGISTRY_PATH = 'manifests/documentation.yaml';

const EXPECTED_HOSTS = ['claude-code', 'codex', 'opencode', 'omp'];
const REQUIRED_KINDS = [
  'trivial',
  'impl-pattern',
  'bug-index',
  'security',
  'docs-only',
  'continuation',
  'owner-conflict',
  'handoff-slice',
  'capability-degrade',
];
const HOST_STATUSES = ['tested', 'observed', 'untested'];
const HOST_REQUIRED_FIELDS = ['host', 'always_loaded', 'skill_discovery', 'owner_delivery', 'hooks', 'status'];
const TASK_REQUIRED_FIELDS = [
  'id',
  'kind',
  'title',
  'prompt_excerpt',
  'expected_first_files',
  'required_rules',
  'allowed_context_layers',
  'forbidden_behavior',
  'expected_verification_lane',
];
// A ref "names a doc path" when it is a whitespace-free token carrying a
// directory separator or a known doc/code extension. Prose rules with spaces
// are never treated as paths.
const DOC_PATH_RE = /^[^\s]+(\/[^\s]+|\.(md|ya?ml|json|mjs|js|sh|txt))$/;

function loadYaml(relPath) {
  return yaml.parse(fs.readFileSync(abs(relPath), 'utf8'));
}

function registryPaths() {
  const reg = loadYaml(REGISTRY_PATH);
  return new Set((reg.entries || []).map((e) => e.path));
}

function isNonEmpty(v) {
  if (v === null || v === undefined) return false;
  if (typeof v === 'string') return v.trim().length > 0;
  if (Array.isArray(v)) return v.length > 0 && v.every(isNonEmpty);
  if (typeof v === 'object') return Object.keys(v).length > 0;
  return true;
}

// Returns the first offending field name, or null when valid.
function validateHost(host) {
  for (const f of HOST_REQUIRED_FIELDS) {
    if (!(f in host) || !isNonEmpty(host[f])) return f;
  }
  if (!HOST_STATUSES.includes(host.status)) return 'status';
  // Roadmap evidence-label rule: non-untested status requires non-empty evidence.
  if (host.status !== 'untested' && !isNonEmpty(host.evidence)) return 'evidence';
  return null;
}

// Returns the first offending field name, or null when valid.
function validateTask(task, requiredKinds = REQUIRED_KINDS) {
  for (const f of TASK_REQUIRED_FIELDS) {
    if (!(f in task) || !isNonEmpty(task[f])) return f;
  }
  if (!requiredKinds.includes(task.kind)) return 'kind';
  if (typeof task.id !== 'string' || !/^BMK-\d+$/.test(task.id)) return 'id';
  return null;
}

function loadCorpus() {
  const corpus = loadYaml(CORPUS_PATH);
  const tasks = (corpus.tasks || []).map((name) => ({
    name,
    doc: loadYaml(`${CORPUS_DIR}/tasks/${name}`),
  }));
  const hosts = (corpus.hosts || []).map((h) => ({
    name: h,
    doc: loadYaml(`${CORPUS_DIR}/hosts/${h}.yaml`),
  }));
  return { corpus, tasks, hosts };
}

describe('doc-benchmark corpus (SPEC §7.3, FR-003)', () => {
  it('corpus structure valid: index, 4 hosts, ≥9 tasks with all required fields', () => {
    const { corpus, tasks, hosts } = loadCorpus();

    expect(corpus.version).toBe(1);
    expect(Array.isArray(corpus.tasks)).toBe(true);
    expect(corpus.tasks.length).toBeGreaterThanOrEqual(9);
    for (const name of corpus.tasks) {
      expect(fs.existsSync(abs(`${CORPUS_DIR}/tasks/${name}`)), `missing task file ${name}`).toBe(true);
    }

    expect([...corpus.hosts].sort()).toEqual([...EXPECTED_HOSTS].sort());
    for (const name of corpus.hosts) {
      expect(fs.existsSync(abs(`${CORPUS_DIR}/hosts/${name}.yaml`)), `missing host file ${name}`).toBe(true);
    }

    for (const { name, doc } of hosts) {
      const bad = validateHost(doc);
      expect(bad, `hosts/${name}.yaml field '${bad}'`).toBeNull();
      expect(doc.host).toBe(name);
    }

    for (const { name, doc } of tasks) {
      const bad = validateTask(doc, corpus.required_kinds);
      expect(bad, `tasks/${name} field '${bad}'`).toBeNull();
    }
  });

  it('all 9 required kinds covered by tasks/BMK-*.yaml', () => {
    const { corpus, tasks } = loadCorpus();
    for (const kind of REQUIRED_KINDS) {
      expect(corpus.required_kinds).toContain(kind);
    }
    const present = new Set(tasks.map((t) => t.doc.kind));
    for (const kind of REQUIRED_KINDS) {
      expect(present.has(kind), `no task covers kind '${kind}'`).toBe(true);
    }
  });

  it('host status≠untested requires evidence (validator rejects synthetic violation)', () => {
    const base = {
      host: 'synthetic',
      always_loaded: ['AGENTS.md'],
      skill_discovery: 'unknown',
      owner_delivery: 'unknown',
      hooks: 'none',
    };
    expect(validateHost({ ...base, status: 'observed' })).toBe('evidence');
    expect(validateHost({ ...base, status: 'tested', evidence: '' })).toBe('evidence');
    expect(validateHost({ ...base, status: 'tested', evidence: 'smoke 2026-09-19' })).toBeNull();
    expect(validateHost({ ...base, status: 'untested' })).toBeNull();
    // real hosts: no tested/observed claim without evidence
    const { hosts } = loadCorpus();
    for (const { name, doc } of hosts) {
      if (doc.status !== 'untested') {
        expect(isNonEmpty(doc.evidence), `hosts/${name}.yaml claims ${doc.status} without evidence`).toBe(true);
      }
    }
  });

  it('context-layer refs resolve against manifests/documentation.yaml', () => {
    const paths = registryPaths();
    const { tasks } = loadCorpus();
    for (const { name, doc } of tasks) {
      for (const field of ['allowed_context_layers', 'required_rules']) {
        for (const entry of doc[field] || []) {
          if (typeof entry === 'string' && DOC_PATH_RE.test(entry)) {
            expect(paths.has(entry), `tasks/${name} ${field}: '${entry}' not in registry`).toBe(true);
          }
        }
      }
    }
  });

  it('missing required task field rejected by validator', () => {
    const good = {
      id: 'BMK-99',
      kind: 'trivial',
      title: 'synthetic',
      prompt_excerpt: 'generic excerpt',
      expected_first_files: ['src/x.js'],
      required_rules: ['rule-a'],
      allowed_context_layers: ['layer-a'],
      forbidden_behavior: ['never guess'],
      expected_verification_lane: 'targeted',
    };
    expect(validateTask(good)).toBeNull();
    const missing = { ...good };
    delete missing.expected_first_files;
    expect(validateTask(missing)).toBe('expected_first_files');
    expect(validateTask({ ...good, forbidden_behavior: [] })).toBe('forbidden_behavior');
    expect(validateTask({ ...good, kind: 'nonsense' })).toBe('kind');
  });

  it('BMK ids unique and used kinds ⊆ required_kinds', () => {
    const { corpus, tasks } = loadCorpus();
    const ids = tasks.map((t) => t.doc.id);
    expect(new Set(ids).size).toBe(ids.length);
    const required = new Set(corpus.required_kinds);
    for (const { name, doc } of tasks) {
      expect(required.has(doc.kind), `tasks/${name} kind '${doc.kind}' not in required_kinds`).toBe(true);
    }
  });
});
