import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'yaml';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const abs = (p) => path.join(root, p);
const MANIFEST_PATH = 'manifests/engineConformance.yaml';
const DOC_PATH = 'docs/ENGINE_CONFORMANCE.md';
const PLATFORM_MANIFEST_PATH = 'manifests/platform.full.yaml';
const CAP_MANIFEST_PATH = 'manifests/hostCapabilities.yaml';
const CAP_DOC_PATH = 'docs/HOST_CAPABILITY_MATRIX.md';
const OMP_BRIDGE_PATH = 'template_project/.omp/hooks/pre/ukit-bridge.js';

const HOSTS = ['claude-code', 'codex', 'omp'];
const CLASSES = ['host-enforced', 'state-checked', 'advisory'];
const SUPPORTS = ['enforced', 'degraded', 'advisory'];

function loadManifest() {
  return yaml.parse(fs.readFileSync(abs(MANIFEST_PATH), 'utf8'));
}

// Validate a parsed engine-conformance doc; returns problem strings (empty = valid).
// Schema (SPEC FR-001): version 1; routeParity{mechanism,evidence}; exactly the 3
// classes x 3 hosts; support in {enforced,degraded,advisory}; enforced requires an
// existing tests/** evidence file; degraded requires a note.
function validateManifest(doc) {
  const problems = [];
  if (!doc || typeof doc !== 'object') return ['manifest is not an object'];
  if (doc.version !== 1) problems.push('version must be 1');

  const parity = doc.routeParity;
  if (!parity || typeof parity !== 'object') {
    problems.push('routeParity missing');
  } else {
    if (typeof parity.mechanism !== 'string' || parity.mechanism.trim() === '') {
      problems.push('routeParity.mechanism must be a non-empty string');
    }
    if (typeof parity.evidence !== 'string' || !parity.evidence.startsWith('tests/')) {
      problems.push('routeParity.evidence must name a tests/** file');
    } else if (!fs.existsSync(abs(parity.evidence))) {
      problems.push(`routeParity.evidence file missing: ${parity.evidence}`);
    }
  }

  const classes = doc.classes;
  if (!classes || typeof classes !== 'object') {
    problems.push('classes map missing');
    return problems;
  }
  for (const key of Object.keys(classes)) {
    if (!CLASSES.includes(key)) problems.push(`unknown class: ${key}`);
  }
  for (const cls of CLASSES) {
    const entry = classes[cls];
    if (!entry || typeof entry !== 'object') {
      problems.push(`class ${cls}: entry missing`);
      continue;
    }
    const hosts = entry.hosts;
    if (!hosts || typeof hosts !== 'object') {
      problems.push(`class ${cls}: hosts map missing`);
      continue;
    }
    for (const key of Object.keys(hosts)) {
      if (!HOSTS.includes(key)) problems.push(`class ${cls}: unknown host ${key}`);
    }
    for (const host of HOSTS) {
      const cell = hosts[host];
      if (!cell || typeof cell !== 'object') {
        problems.push(`${cls}/${host}: cell missing`);
        continue;
      }
      if (!SUPPORTS.includes(cell.support)) {
        problems.push(`${cls}/${host}: invalid support ${JSON.stringify(cell.support)}`);
        continue;
      }
      if (cell.support === 'enforced') {
        if (typeof cell.evidence !== 'string' || !cell.evidence.startsWith('tests/')) {
          problems.push(`${cls}/${host}: enforced requires evidence under tests/**`);
        } else if (!fs.existsSync(abs(cell.evidence))) {
          problems.push(`${cls}/${host}: evidence file missing: ${cell.evidence}`);
        }
      }
      if (cell.support === 'degraded') {
        if (typeof cell.note !== 'string' || cell.note.trim() === '') {
          problems.push(`${cls}/${host}: degraded requires a note`);
        }
      }
    }
  }
  return problems;
}

// Parse the doc's per-class tables. A heading line `## <class>` (or `###`) selects
// the class; rows `| <host> | <support> | <evidence/note> |` fill its cells.
// Returns { <class>: { <host>: <support> } }.
function parseDocTables(docText) {
  const tables = {};
  let currentClass = null;
  for (const line of docText.split('\n')) {
    const heading = line.match(/^#{2,3}\s+`?([a-z-]+)`?\s*$/);
    if (heading) {
      currentClass = CLASSES.includes(heading[1]) ? heading[1] : null;
      continue;
    }
    if (!currentClass) continue;
    const row = line.match(/^\|\s*`?([a-z-]+)`?\s*\|\s*`?([a-z-]+)`?\s*\|/);
    if (!row) continue;
    const [, host, support] = row;
    if (!HOSTS.includes(host) || !SUPPORTS.includes(support)) continue;
    (tables[currentClass] ??= {})[host] = support;
  }
  return tables;
}

// Compare parsed doc tables against the manifest; returns mismatch strings.
function docManifestMismatches(doc, tables) {
  const mismatches = [];
  for (const cls of CLASSES) {
    for (const host of HOSTS) {
      const want = doc.classes?.[cls]?.hosts?.[host]?.support;
      const got = tables[cls]?.[host];
      if (got !== want) {
        mismatches.push(`${cls}/${host}: doc=${got ?? '(missing)'} manifest=${want ?? '(missing)'}`);
      }
    }
  }
  return mismatches;
}

describe('engine conformance contract (M05.2 rescope, FR-001/FR-002)', () => {
  it('manifest parses: version 1, exactly 3 classes x 3 hosts with valid support values', () => {
    const problems = validateManifest(loadManifest());
    expect(problems).toEqual([]);
  });

  it('every enforced cell names an existing tests/** evidence file', () => {
    const doc = loadManifest();
    const missing = [];
    for (const cls of CLASSES) {
      for (const host of HOSTS) {
        const cell = doc.classes[cls]?.hosts?.[host];
        if (cell?.support === 'enforced' && !fs.existsSync(abs(cell.evidence ?? ''))) {
          missing.push(`${cls}/${host} -> ${cell.evidence}`);
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('doc tables agree with the YAML cell-for-cell', () => {
    const doc = loadManifest();
    const tables = parseDocTables(fs.readFileSync(abs(DOC_PATH), 'utf8'));
    expect(docManifestMismatches(doc, tables)).toEqual([]);
  });

  it('route-parity mechanism holds: codex link + shared route-task.mjs + omp bridge import', () => {
    const platform = yaml.parse(fs.readFileSync(abs(PLATFORM_MANIFEST_PATH), 'utf8'));
    const items = platform.items ?? [];
    const codexLink = items.find((i) => i.id === 'multi-codex-ukit-link');
    expect(codexLink).toMatchObject({
      type: 'link',
      sourceTemplate: '.claude/ukit',
      targetPath: '.codex/ukit',
    });
    const routeTask = items.find((i) => i.id === 'ukit-index-route-task-script');
    expect(routeTask).toMatchObject({ targetPath: '.claude/ukit/index/route-task.mjs' });
    const bridge = fs.readFileSync(abs(OMP_BRIDGE_PATH), 'utf8');
    expect(bridge).toContain("'../../../.claude/ukit/runtime/execution-ledger.mjs'");
  });

  it('edge: enforced cell without evidence, or with a nonexistent path, is rejected', () => {
    const doc = loadManifest();
    const noEvidence = structuredClone(doc);
    delete noEvidence.classes['host-enforced'].hosts.omp.evidence;
    expect(
      validateManifest(noEvidence).some((p) => p.includes('host-enforced/omp')),
    ).toBe(true);
    const badPath = structuredClone(doc);
    badPath.classes['host-enforced'].hosts.omp.evidence = 'tests/nope/doesNotExist.test.js';
    const problems = validateManifest(badPath);
    expect(
      problems.some((p) => p.includes('host-enforced/omp') && p.includes('missing')),
    ).toBe(true);
  });

  it('edge: degraded without note, unknown host/class/support are each rejected', () => {
    const doc = loadManifest();
    const noNote = structuredClone(doc);
    delete noNote.classes['host-enforced'].hosts.codex.note;
    expect(
      validateManifest(noNote).some((p) => p.includes('host-enforced/codex')),
    ).toBe(true);
    const badHost = structuredClone(doc);
    badHost.classes.advisory.hosts['gemini-cli'] = { support: 'advisory' };
    expect(
      validateManifest(badHost).some((p) => p.includes('unknown host gemini-cli')),
    ).toBe(true);
    const badClass = structuredClone(doc);
    badClass.classes['mind-reading'] = { hosts: {} };
    expect(
      validateManifest(badClass).some((p) => p.includes('unknown class: mind-reading')),
    ).toBe(true);
    const badSupport = structuredClone(doc);
    badSupport.classes.advisory.hosts.omp = { support: 'enforced-ish' };
    expect(
      validateManifest(badSupport).some((p) => p.includes('advisory/omp')),
    ).toBe(true);
  });

  it('edge: a doc cell that disagrees with the YAML fails the comparison on that cell', () => {
    const doc = loadManifest();
    const docText = fs.readFileSync(abs(DOC_PATH), 'utf8');
    const mutated = docText.replace('| omp | enforced |', '| omp | degraded |');
    expect(mutated).not.toBe(docText);
    const mismatches = docManifestMismatches(doc, parseDocTables(mutated));
    expect(mismatches.some((m) => m.includes('host-enforced/omp'))).toBe(true);
  });

  it('omp stop-gate cell is corrected to tested in manifest and capability doc', () => {
    const caps = yaml.parse(fs.readFileSync(abs(CAP_MANIFEST_PATH), 'utf8'));
    expect(caps.hosts.omp['stop-gate']).toEqual({
      state: 'tested',
      evidence: 'tests/hooks/ompHookBridge.test.js',
    });
    const capDoc = fs.readFileSync(abs(CAP_DOC_PATH), 'utf8');
    const row = capDoc
      .split('\n')
      .find((l) => /^\|\s*stop-gate\s*\|/.test(l));
    expect(row).toBeDefined();
    const cells = row.split('|').map((c) => c.trim());
    // cells: ['', 'stop-gate', 'claude-code', 'codex', 'omp', '']
    expect(cells[4]).toBe('tested');
  });
});
