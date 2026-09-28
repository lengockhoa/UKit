import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const MANIFEST_PATH = 'manifests/hostCapabilities.yaml';
const DOC_PATH = 'docs/HOST_CAPABILITY_MATRIX.md';

const HOSTS = ['claude-code', 'codex', 'omp'];
const CAPABILITIES = [
  'skills',
  'subagents',
  'hooks',
  'session-start-injection',
  'stop-gate',
  'slash-commands',
  'owner-file-injection',
  'settings-env',
  'context-files',
];
const STATES = ['tested', 'observed', 'unknown'];

function loadManifest() {
  return yaml.parse(fs.readFileSync(abs(MANIFEST_PATH), 'utf8'));
}

// Validate a parsed manifest doc; returns problem strings (empty = valid).
function validateManifest(doc) {
  const problems = [];
  if (!doc || typeof doc !== 'object') return ['manifest is not an object'];
  if (doc.version !== 1) problems.push('version must be 1');
  const hosts = doc.hosts;
  if (!hosts || typeof hosts !== 'object') {
    problems.push('hosts map missing');
    return problems;
  }
  for (const key of Object.keys(hosts)) {
    if (!HOSTS.includes(key)) problems.push(`unknown host: ${key}`);
  }
  for (const host of HOSTS) {
    const caps = hosts[host];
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
      if (cell.state === 'tested') {
        if (typeof cell.evidence !== 'string' || !cell.evidence.startsWith('tests/')) {
          problems.push(`host ${host}.${cap}: tested requires evidence under tests/**`);
        } else if (!fs.existsSync(abs(cell.evidence))) {
          problems.push(`host ${host}.${cap}: evidence file missing: ${cell.evidence}`);
        }
      }
      if (cell.state === 'observed') {
        const note = typeof cell.evidence === 'string' ? cell.evidence : cell.note;
        if (typeof note !== 'string' || note.trim() === '') {
          problems.push(`host ${host}.${cap}: observed requires an evidence or note string`);
        }
      }
    }
  }
  return problems;
}

// Parse the doc table: rows "| <capability> | <state> | <state> | <state> | <state> |".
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

describe('host capability matrix (DOC-202 / FR-003, FR-004)', () => {
  it('manifest parses: version 1, all 3 hosts x 9 capabilities with valid states', () => {
    const problems = validateManifest(loadManifest());
    expect(problems).toEqual([]);
  });

  it('every tested cell cites an existing tests/** evidence file', () => {
    const doc = loadManifest();
    const missing = [];
    for (const host of HOSTS) {
      for (const cap of CAPABILITIES) {
        const cell = doc.hosts[host]?.[cap];
        if (cell?.state === 'tested' && !fs.existsSync(abs(cell.evidence ?? ''))) {
          missing.push(`${host}.${cap} -> ${cell.evidence}`);
        }
      }
    }
    expect(missing).toEqual([]);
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
        const want = doc.hosts[host][cap].state;
        if (rows[cap][i] !== want) {
          mismatches.push(`${cap}/${host}: doc=${rows[cap][i]} manifest=${want}`);
        }
      });
    }
    expect(mismatches).toEqual([]);
  });

  it('edge: tested with a nonexistent evidence path is rejected, naming host+capability', () => {
    const doc = loadManifest();
    const bad = structuredClone(doc);
    bad.hosts.codex.skills = { state: 'tested', evidence: 'tests/nope/doesNotExist.test.js' };
    const problems = validateManifest(bad);
    expect(problems.some((p) => p.includes('codex') && p.includes('skills'))).toBe(true);
  });

  it('edge: unknown needs no evidence; observed requires a note/evidence string', () => {
    const doc = loadManifest();
    const ok = structuredClone(doc);
    ok.hosts.codex.subagents = { state: 'unknown' };
    expect(validateManifest(ok).filter((p) => p.includes('subagents'))).toEqual([]);
    const badObs = structuredClone(doc);
    badObs.hosts.codex.subagents = { state: 'observed' };
    expect(
      validateManifest(badObs).some((p) => p.includes('codex.subagents') && p.includes('observed')),
    ).toBe(true);
  });

  it('edge: unknown host key and extra capability are rejected', () => {
    const doc = loadManifest();
    const badHost = structuredClone(doc);
    badHost.hosts['gemini-cli'] = {};
    expect(validateManifest(badHost).some((p) => p.includes('unknown host: gemini-cli'))).toBe(true);
    const badCap = structuredClone(doc);
    badCap.hosts.omp['mind-reading'] = { state: 'unknown' };
    expect(
      validateManifest(badCap).some((p) => p.includes('omp') && p.includes('mind-reading')),
    ).toBe(true);
  });
});

// --- TASK-C89-004 (SPEC §8 FR-06, §12): subagent-orchestration truth table ---
// A second capability family inside the SAME manifest — never a second
// matrix. Statuses are the probe vocabulary (probeSubagentCapabilities in
// src/core/agentRuntime/adapters.js): supported|advisory|unsupported|
// unverified. Lanes: the 3 engines + owned-vm (UKit-owned runner/VM lane).
const SUBAGENT_CAPS = [
  'spawn',
  'toolFiltering',
  'skillCatalog',
  'agentCatalog',
  'writeScope',
  'modelBind',
  'fork',
  'usageCache',
  'completionSignal',
];
const SUBAGENT_LANES = ['claude-code', 'codex', 'omp', 'owned-vm'];
const SUBAGENT_STATUSES = ['supported', 'advisory', 'unsupported', 'unverified'];

function validateSubagentOrchestration(doc) {
  const problems = [];
  const section = doc.subagentOrchestration;
  if (!section || typeof section !== 'object') {
    return ['subagentOrchestration section missing'];
  }
  const lanes = section.lanes;
  if (!lanes || typeof lanes !== 'object') return ['subagentOrchestration.lanes missing'];
  for (const key of Object.keys(lanes)) {
    if (!SUBAGENT_LANES.includes(key)) {
      problems.push(`subagentOrchestration: unknown lane: ${key}`);
    }
  }
  for (const lane of SUBAGENT_LANES) {
    const caps = lanes[lane];
    if (!caps || typeof caps !== 'object') {
      problems.push(`subagentOrchestration.${lane}: capabilities map missing`);
      continue;
    }
    for (const key of Object.keys(caps)) {
      if (!SUBAGENT_CAPS.includes(key)) {
        problems.push(`subagentOrchestration.${lane}: unknown capability ${key}`);
      }
    }
    for (const cap of SUBAGENT_CAPS) {
      const cell = caps[cap];
      if (!cell || typeof cell !== 'object') {
        problems.push(`subagentOrchestration.${lane}.${cap}: cell missing`);
        continue;
      }
      if (!SUBAGENT_STATUSES.includes(cell.status)) {
        problems.push(
          `subagentOrchestration.${lane}.${cap}: invalid status ${JSON.stringify(cell.status)}`,
        );
        continue;
      }
      // 'supported' requires an evidenceRef; every other status must name
      // why not — an unexplained cell is a silent claim.
      if (cell.status === 'supported') {
        if (typeof cell.evidenceRef !== 'string' || cell.evidenceRef.trim() === '') {
          problems.push(`subagentOrchestration.${lane}.${cap}: supported requires evidenceRef`);
        }
      } else if (typeof cell.note !== 'string' || cell.note.trim() === '') {
        problems.push(`subagentOrchestration.${lane}.${cap}: non-supported requires a note`);
      }
    }
  }
  return problems;
}

// Parse the subagent-orchestration doc table: rows
// "| <cap> | <status> | <status> | <status> | <status> |" under a 4-lane
// header (Claude Code | Codex | omp | Owned VM).
function parseSubagentDocTable(docText) {
  const rows = {};
  for (const line of docText.split('\n')) {
    const m = line.match(/^\|\s*`?([A-Za-z]+)`?\s*\|(.*)\|\s*$/);
    if (!m) continue;
    const cap = m[1];
    if (!SUBAGENT_CAPS.includes(cap)) continue;
    const cells = m[2].split('|').map((c) => c.trim().replace(/`/g, '').split(/\s/)[0]);
    if (cells.length !== SUBAGENT_LANES.length) continue;
    rows[cap] = cells;
  }
  return rows;
}

describe('subagent orchestration truth table (TASK-C89-004 / FR-06, SPEC §12)', () => {
  it('manifest carries 4 lanes x 9 capabilities with valid statuses and notes/evidence', () => {
    expect(validateSubagentOrchestration(loadManifest())).toEqual([]);
  });

  it('doc truth table matches the manifest cell-for-cell', () => {
    const lanes = loadManifest().subagentOrchestration.lanes;
    const rows = parseSubagentDocTable(fs.readFileSync(abs(DOC_PATH), 'utf8'));
    const mismatches = [];
    for (const cap of SUBAGENT_CAPS) {
      if (!rows[cap]) {
        mismatches.push(`doc missing subagent row: ${cap}`);
        continue;
      }
      SUBAGENT_LANES.forEach((lane, i) => {
        const want = lanes[lane][cap].status;
        if (rows[cap][i] !== want) {
          mismatches.push(`${cap}/${lane}: doc=${rows[cap][i]} manifest=${want}`);
        }
      });
    }
    expect(mismatches).toEqual([]);
  });

  it('manifest never claims beyond probeSubagentCapabilities defaults (honesty bound)', async () => {
    const { probeSubagentCapabilities } = await import(
      '../../src/core/agentRuntime/adapters.js'
    );
    const lanes = loadManifest().subagentOrchestration.lanes;
    const mismatches = [];
    for (const lane of SUBAGENT_LANES) {
      const probed = probeSubagentCapabilities(lane, { platform: 'linux' });
      for (const cap of SUBAGENT_CAPS) {
        const d = probed.capabilities[cap].status;
        const m = lanes[lane][cap].status;
        // Probe 'unsupported' is static truth — the manifest may never
        // publish a friendlier word for a capability that does not exist.
        if (d === 'unsupported' && m !== 'unsupported') {
          mismatches.push(`${lane}.${cap}: manifest=${m} but probe=${d}`);
        }
        // Probe 'supported' is owned-by-construction — the manifest may
        // never publish a weaker status for it.
        if (d === 'supported' && m !== 'supported') {
          mismatches.push(`${lane}.${cap}: manifest=${m} but probe=${d}`);
        }
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('codex lane stays ≤ advisory — never supported on host-exposed controls', () => {
    const lanes = loadManifest().subagentOrchestration.lanes;
    const hostControls = [
      'toolFiltering',
      'skillCatalog',
      'agentCatalog',
      'writeScope',
      'modelBind',
      'fork',
      'usageCache',
    ];
    for (const cap of hostControls) {
      expect(lanes.codex[cap].status, `codex.${cap}`).not.toBe('supported');
    }
    // Fork is absent on every lane at HEAD — no host state-inheritance API.
    for (const lane of SUBAGENT_LANES) {
      expect(lanes[lane].fork.status).toBe('unsupported');
    }
  });

  it('edge: invalid status / missing cell / unexplained cell are rejected with lane+cap named', () => {
    const doc = loadManifest();
    const bad = structuredClone(doc);
    bad.subagentOrchestration.lanes.omp.fork = { status: 'maybe' };
    expect(
      validateSubagentOrchestration(bad).some(
        (p) => p.includes('omp') && p.includes('fork'),
      ),
    ).toBe(true);
    const missing = structuredClone(doc);
    delete missing.subagentOrchestration.lanes['owned-vm'].spawn;
    expect(
      validateSubagentOrchestration(missing).some(
        (p) => p.includes('owned-vm') && p.includes('spawn'),
      ),
    ).toBe(true);
    const silent = structuredClone(doc);
    silent.subagentOrchestration.lanes.codex.modelBind = { status: 'unsupported' };
    expect(
      validateSubagentOrchestration(silent).some(
        (p) => p.includes('codex.modelBind') && p.includes('note'),
      ),
    ).toBe(true);
  });
});

const PROBE_DOC_PATH = 'docs/pstack/c84/codex-capability-probe.md';

describe('codex capability probe (TASK-001 / FR-008, BL-001 + BL-002)', () => {
  function readProbe() {
    return fs.readFileSync(abs(PROBE_DOC_PATH), 'utf8');
  }

  it('probe doc exists, records the codex-cli line, and carries verbatim command output', () => {
    expect(fs.existsSync(abs(PROBE_DOC_PATH))).toBe(true);
    const probeText = readProbe();
    expect(probeText).toMatch(/codex-cli:\s*(absent|present)/);
    // verbatim command output must be pasted inside a fenced block.
    expect(probeText).toMatch(/```[\s\S]+?```/);
  });

  it('probe doc carries one verdict line per probed cell', () => {
    const probeText = readProbe();
    const rows = [
      ...probeText.matchAll(/^\|\s*([^|]+?)\s*\|\s*([A-Z][A-Z-]+)\s*\|/gm),
    ].map((m) => ({ cell: m[1].trim(), verdict: m[2].trim() }));
    const cells = rows.map((r) => r.cell);
    expect(cells).toContain('codex.subagents');
    expect(cells).toContain('codex.review-lane');
    for (const r of rows) {
      expect(['PROVEN', 'INCONCLUSIVE', 'UNSUPPORTED', 'ADVISORY-REACHABLE']).toContain(r.verdict);
    }
  });

  it('an absent codex CLI can never produce a tested codex.subagents cell (honesty bound)', () => {
    const probeText = readProbe();
    if (!/codex-cli:\s*absent/.test(probeText)) return; // host-dependent: only binds absent hosts
    expect(loadManifest().hosts.codex.subagents.state).not.toBe('tested');
  });

  it('every non-unknown codex cell carries evidence or a note (honesty guard)', () => {
    const missing = [];
    for (const cap of CAPABILITIES) {
      const cell = loadManifest().hosts.codex?.[cap];
      if (!cell || cell.state === 'unknown') continue;
      const s = typeof cell.evidence === 'string' ? cell.evidence : cell.note;
      if (typeof s !== 'string' || s.trim() === '') missing.push(`codex.${cap}`);
    }
    expect(missing).toEqual([]);
  });
});
