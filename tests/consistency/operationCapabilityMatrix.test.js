import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const MANIFEST_PATH = 'docs/AI_HANDOFF/archive/cycle-91/inventory/operation-capabilities.yaml';
const DOC_PATH = 'docs/AI_HANDOFF/archive/cycle-91/inventory/operation-capability-matrix.md';

const HOSTS = ['claude-code', 'codex', 'omp'];
const CAPABILITIES = [
  'spawn-owned-process',
  'operation-handle',
  'completion-event',
  'cancel-operation',
  'resume-continuation',
  'session-state-across-compact',
];
const STATES = ['tested', 'observed', 'unsupported', 'unknown'];
const EVIDENCE_KINDS = ['probe', 'file', 'doc'];

function loadManifest() {
  return yaml.parse(fs.readFileSync(abs(MANIFEST_PATH), 'utf8'));
}

// Validate a parsed manifest doc; returns problem strings (empty = valid).
// Schema per SPEC §7: {version: 1, hosts: {<host>: {capabilities: {<cap>: {state,
// evidence[], notes?}}}, evidence: {<ref>: {kind: probe|file|doc, detail}}}.
function validateManifest(doc) {
  const problems = [];
  if (!doc || typeof doc !== 'object') return ['manifest is not an object'];
  if (doc.version !== 1) problems.push('version must be 1');
  const evidenceMap = doc.evidence;
  if (!evidenceMap || typeof evidenceMap !== 'object') {
    problems.push('evidence map missing');
  } else {
    for (const [ref, entry] of Object.entries(evidenceMap)) {
      if (!entry || typeof entry !== 'object') {
        problems.push(`evidence ${ref}: entry missing`);
        continue;
      }
      if (!EVIDENCE_KINDS.includes(entry.kind)) {
        problems.push(`evidence ${ref}: invalid kind ${JSON.stringify(entry.kind)}`);
      }
      if (typeof entry.detail !== 'string' || entry.detail.trim() === '') {
        problems.push(`evidence ${ref}: detail missing`);
      }
      if ((entry.kind === 'file' || entry.kind === 'doc') && !fs.existsSync(abs(entry.detail))) {
        problems.push(`evidence ${ref}: path missing: ${entry.detail}`);
      }
    }
  }
  const hosts = doc.hosts;
  if (!hosts || typeof hosts !== 'object') {
    problems.push('hosts map missing');
    return problems;
  }
  for (const key of Object.keys(hosts)) {
    if (!HOSTS.includes(key)) problems.push(`unknown host: ${key}`);
  }
  for (const host of HOSTS) {
    const caps = hosts[host]?.capabilities;
    if (!caps || typeof caps !== 'object') {
      problems.push(`host ${host}: capabilities map missing`);
      continue;
    }
    for (const key of Object.keys(caps)) {
      if (!CAPABILITIES.includes(key)) problems.push(`host ${host}: unknown capability ${key}`);
    }
    for (const cap of CAPABILITIES) {
      const cell = caps[cap];
      if (!cell || typeof cell !== 'object') {
        problems.push(`host ${host}.${cap}: cell missing`);
        continue;
      }
      if (!STATES.includes(cell.state)) {
        problems.push(`host ${host}.${cap}: invalid state ${JSON.stringify(cell.state)}`);
        continue;
      }
      if (cell.state === 'tested' || cell.state === 'observed') {
        if (!Array.isArray(cell.evidence) || cell.evidence.length === 0) {
          problems.push(`host ${host}.${cap}: ${cell.state} requires >=1 evidence ref`);
          continue;
        }
        for (const ref of cell.evidence) {
          if (typeof ref !== 'string' || !evidenceMap || !evidenceMap[ref]) {
            problems.push(`host ${host}.${cap}: evidence ref does not resolve: ${JSON.stringify(ref)}`);
          }
        }
      }
    }
  }
  return problems;
}

// Parse the doc table: rows "| <capability> | <state> | <state> | <state> |".
// Column order must be Capability | Claude Code | Codex | omp.
function parseDocTable(docText) {
  const rows = {};
  for (const line of docText.split('\n')) {
    const m = line.match(/^\|\s*`?([a-z-]+)`?\s*\|(.*)\|\s*$/);
    if (!m) continue;
    const cap = m[1];
    if (!CAPABILITIES.includes(cap)) continue;
    const cells = m[2].split('|').map((c) => c.trim().replace(/`/g, '').split(/\s/)[0]);
    if (cells.length !== HOSTS.length) continue;
    rows[cap] = cells;
  }
  return rows;
}

describe('operation capability matrix (C56 / FR-003, FR-008)', () => {
  it('manifest parses: version 1, all 3 hosts x 6 capabilities with valid states', () => {
    const problems = validateManifest(loadManifest());
    expect(problems).toEqual([]);
  });

  it('doc table states match the manifest cell-for-cell', () => {
    const doc = loadManifest();
    const rows = parseDocTable(fs.readFileSync(abs(DOC_PATH), 'utf8'));
    const mismatches = [];
    for (const cap of CAPABILITIES) {
      if (!rows[cap]) {
        mismatches.push(`doc missing row: ${cap}`);
        continue;
      }
      HOSTS.forEach((host, i) => {
        const want = doc.hosts[host].capabilities[cap].state;
        if (rows[cap][i] !== want) {
          mismatches.push(`${cap}/${host}: doc=${rows[cap][i]} manifest=${want}`);
        }
      });
    }
    expect(mismatches).toEqual([]);
  });

  it('edge: tested/observed cell without evidence ref is rejected, naming host+capability', () => {
    const doc = loadManifest();
    const bad = structuredClone(doc);
    bad.hosts.codex.capabilities['operation-handle'] = { state: 'tested', evidence: [] };
    const problems = validateManifest(bad);
    expect(
      problems.some((p) => p.includes('codex') && p.includes('operation-handle')),
    ).toBe(true);
    const badObs = structuredClone(doc);
    badObs.hosts.omp.capabilities['resume-continuation'] = { state: 'observed' };
    expect(
      validateManifest(badObs).some(
        (p) => p.includes('omp') && p.includes('resume-continuation'),
      ),
    ).toBe(true);
  });

  it('edge: state outside the 4-value vocabulary is rejected, naming the bad state', () => {
    const doc = loadManifest();
    const bad = structuredClone(doc);
    bad.hosts['claude-code'].capabilities['spawn-owned-process'] = {
      state: 'supported',
      evidence: ['probe-omp-spawn'],
    };
    const problems = validateManifest(bad);
    expect(problems.some((p) => p.includes('supported'))).toBe(true);
  });

  it('edge: evidence ref that does not resolve is rejected', () => {
    const doc = loadManifest();
    const bad = structuredClone(doc);
    bad.hosts.omp.capabilities['spawn-owned-process'] = {
      state: 'tested',
      evidence: ['probe-does-not-exist'],
    };
    const problems = validateManifest(bad);
    expect(problems.some((p) => p.includes('probe-does-not-exist'))).toBe(true);
  });

  it('edge: unknown host key and extra capability are rejected', () => {
    const doc = loadManifest();
    const badHost = structuredClone(doc);
    badHost.hosts['gemini-cli'] = { capabilities: {} };
    expect(validateManifest(badHost).some((p) => p.includes('unknown host: gemini-cli'))).toBe(true);
    const badCap = structuredClone(doc);
    badCap.hosts.omp.capabilities['mind-reading'] = { state: 'unknown' };
    expect(
      validateManifest(badCap).some((p) => p.includes('omp') && p.includes('mind-reading')),
    ).toBe(true);
  });
});
