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
// C52 mechanism rows (FR-019): mechanism name -> the class it is filed under.
const MECHANISMS = {
  'decision-plane-preflight': 'state-checked',
  'resumable-run-state': 'state-checked',
  'learning-overlays': 'state-checked',
  'experiment-flags': 'advisory',
};
// FR-020 promotionEvidence enums.
const PROMOTION_STAGES = ['off', 'shadow', 'canary', 'on'];
const PROMOTION_VERDICTS = ['not-evaluated', 'net-gain', 'neutral', 'negative'];

function loadManifest() {
  return yaml.parse(fs.readFileSync(abs(MANIFEST_PATH), 'utf8'));
}

// Validate a parsed engine-conformance doc; returns problem strings (empty = valid).
// Schema (SPEC FR-001/FR-019/FR-020): version 1; routeParity{mechanism,evidence};
// exactly the 3 classes x 3 hosts; support in {enforced,degraded,advisory};
// enforced requires an existing tests/** evidence file; degraded requires a note;
// optional per-class mechanisms map with the same host-cell rules; optional
// promotionEvidence {stage,evaluatedAt,verdict,evidenceRef} per mechanism.
// Validate one {host: {support, evidence|note}} map; label prefixes problem strings.
function validateHostCells(hosts, label, problems) {
  if (!hosts || typeof hosts !== 'object') {
    problems.push(`${label}: hosts map missing`);
    return;
  }
  for (const key of Object.keys(hosts)) {
    if (!HOSTS.includes(key)) problems.push(`${label}: unknown host ${key}`);
  }
  for (const host of HOSTS) {
    const cell = hosts[host];
    if (!cell || typeof cell !== 'object') {
      problems.push(`${label}/${host}: cell missing`);
      continue;
    }
    if (!SUPPORTS.includes(cell.support)) {
      problems.push(`${label}/${host}: invalid support ${JSON.stringify(cell.support)}`);
      continue;
    }
    if (cell.support === 'enforced') {
      if (typeof cell.evidence !== 'string' || !cell.evidence.startsWith('tests/')) {
        problems.push(`${label}/${host}: enforced requires evidence under tests/**`);
      } else if (!fs.existsSync(abs(cell.evidence))) {
        problems.push(`${label}/${host}: evidence file missing: ${cell.evidence}`);
      }
    }
    if (cell.support === 'degraded') {
      if (typeof cell.note !== 'string' || cell.note.trim() === '') {
        problems.push(`${label}/${host}: degraded requires a note`);
      }
    }
  }
}

// FR-020: optional promotionEvidence {stage, evaluatedAt, verdict, evidenceRef}.
// verdict 'not-evaluated' requires evaluatedAt/evidenceRef to be null.
function validatePromotionEvidence(pe, label, problems) {
  if (!pe || typeof pe !== 'object') {
    problems.push(`${label}: promotionEvidence must be an object`);
    return;
  }
  if (!PROMOTION_STAGES.includes(pe.stage)) {
    problems.push(`${label}: promotionEvidence.stage must be one of ${PROMOTION_STAGES.join('|')}`);
  }
  if (!PROMOTION_VERDICTS.includes(pe.verdict)) {
    problems.push(`${label}: promotionEvidence.verdict must be one of ${PROMOTION_VERDICTS.join('|')}`);
  }
  const isoDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v);
  if (pe.verdict === 'not-evaluated') {
    if (pe.evaluatedAt !== null) problems.push(`${label}: promotionEvidence.evaluatedAt must be null while not-evaluated`);
    if (pe.evidenceRef !== null) problems.push(`${label}: promotionEvidence.evidenceRef must be null while not-evaluated`);
  } else {
    if (!isoDate(pe.evaluatedAt)) problems.push(`${label}: promotionEvidence.evaluatedAt must be an ISO date`);
    if (typeof pe.evidenceRef !== 'string' || pe.evidenceRef.trim() === '') {
      problems.push(`${label}: promotionEvidence.evidenceRef must be a non-empty string`);
    }
  }
}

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
    // TASK-006 (BL-008): invocation is per-host, never a blanket claim — the
    // stale `mechanism: shared-mirror` row implied Codex auto-routes like a
    // hook host. Codex's route is instruction-mediated (advisory).
    if (parity.invocation !== undefined) {
      if (!parity.invocation || typeof parity.invocation !== 'object') {
        problems.push('routeParity.invocation must be a map');
      } else {
        for (const host of Object.keys(parity.invocation)) {
          if (!HOSTS.includes(host)) problems.push(`routeParity.invocation: unknown host ${host}`);
        }
        for (const host of HOSTS) {
          const cell = parity.invocation[host];
          if (!cell || typeof cell.mode !== 'string' || cell.mode.trim() === '') {
            problems.push(`routeParity.invocation.${host}: mode must be a non-empty string`);
          }
        }
      }
    }
    // TASK-006 (BL-008): optional advisory-fallback contract block. When
    // present, every field is a non-empty string.
    const contract = doc.codexAdvisoryContract;
    if (contract !== undefined) {
      if (!contract || typeof contract !== 'object') {
        problems.push('codexAdvisoryContract must be a map');
      } else {
        for (const field of ['playbookFile', 'outcomeEnforcement', 'ceiling', 'prohibition']) {
          if (typeof contract[field] !== 'string' || contract[field].trim() === '') {
            problems.push(`codexAdvisoryContract.${field} must be a non-empty string`);
          }
        }
      }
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
    validateHostCells(entry.hosts, `class ${cls}`, problems);
    // FR-019: optional per-class mechanisms map — same host-cell rules, plus an
    // optional promotionEvidence block per mechanism (FR-020).
    const mechs = entry.mechanisms;
    if (mechs !== undefined) {
      if (!mechs || typeof mechs !== 'object') {
        problems.push(`class ${cls}: mechanisms must be a map`);
      } else {
        for (const mech of Object.keys(mechs)) {
          const m = mechs[mech];
          if (!m || typeof m !== 'object') {
            problems.push(`${cls}/${mech}: entry missing`);
            continue;
          }
          validateHostCells(m.hosts, `${cls}/${mech}`, problems);
          if (m.promotionEvidence !== undefined) {
            validatePromotionEvidence(m.promotionEvidence, `${cls}/${mech}`, problems);
          }
        }
      }
    }
  }
  return problems;
}

// Parse the doc's per-class tables. A heading line `## <class>` (or `###`) selects
// the class; rows `| <host> | <support> | <evidence/note> |` fill its cells.
// Mechanism rows `| <mechanism> | <host> | <support> | <evidence/note> |` under a
// class heading fill tables.mechanisms[mech] = { class, hosts: {host: support} }.
// Returns { <class>: { <host>: <support> }, mechanisms: {...} }.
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
    const row = line.match(/^\|\s*(.+?)\s*\|\s*$/);
    if (!row) continue;
    const cells = row[1].split('|').map((c) => c.trim().replace(/^`|`$/g, ''));
    if (HOSTS.includes(cells[0]) && SUPPORTS.includes(cells[1])) {
      (tables[currentClass] ??= {})[cells[0]] = cells[1];
      continue;
    }
    if (HOSTS.includes(cells[1]) && SUPPORTS.includes(cells[2])) {
      const mech = (tables.mechanisms ??= {})[cells[0]] ??= { class: currentClass, hosts: {} };
      mech.hosts[cells[1]] = cells[2];
    }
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
  // FR-019 mechanism rows: doc must mirror manifest cell-for-cell, filed under
  // the same class heading.
  const manifestMechs = {};
  for (const cls of CLASSES) {
    for (const mech of Object.keys(doc.classes?.[cls]?.mechanisms ?? {})) {
      manifestMechs[mech] = { class: cls, entry: doc.classes[cls].mechanisms[mech] };
    }
  }
  const docMechs = tables.mechanisms ?? {};
  for (const mech of new Set([...Object.keys(manifestMechs), ...Object.keys(docMechs)])) {
    const m = manifestMechs[mech];
    const t = docMechs[mech];
    if (m && !t) {
      mismatches.push(`${m.class}/${mech}: doc row missing`);
      continue;
    }
    if (!m && t) {
      mismatches.push(`${t.class}/${mech}: manifest row missing`);
      continue;
    }
    if (t.class !== m.class) {
      mismatches.push(`${mech}: doc files under ${t.class}, manifest under ${m.class}`);
    }
    for (const host of HOSTS) {
      const want = m.entry.hosts?.[host]?.support;
      const got = t.hosts?.[host];
      if (got !== want) {
        mismatches.push(`${m.class}/${mech}/${host}: doc=${got ?? '(missing)'} manifest=${want ?? '(missing)'}`);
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

  it('C52 mechanism rows exist under their classes and validate (FR-019)', () => {
    const doc = loadManifest();
    for (const [mech, cls] of Object.entries(MECHANISMS)) {
      const entry = doc.classes?.[cls]?.mechanisms?.[mech];
      expect(entry, `${cls}/${mech} missing from manifest`).toBeDefined();
      for (const host of HOSTS) {
        expect(
          SUPPORTS.includes(entry.hosts?.[host]?.support),
          `${cls}/${mech}/${host} support`,
        ).toBe(true);
      }
    }
    expect(validateManifest(doc)).toEqual([]);
  });

  it('every C52 mechanism carries promotionEvidence {stage:off, verdict:not-evaluated} (FR-020)', () => {
    const doc = loadManifest();
    for (const [mech, cls] of Object.entries(MECHANISMS)) {
      const pe = doc.classes[cls].mechanisms[mech].promotionEvidence;
      expect(pe, `${cls}/${mech} promotionEvidence`).toEqual({
        stage: 'off',
        evaluatedAt: null,
        verdict: 'not-evaluated',
        evidenceRef: null,
      });
    }
  });

  it('edge: no codex cell is enforced — codex has no hook surface (degradation)', () => {
    const doc = loadManifest();
    for (const cls of CLASSES) {
      expect(doc.classes[cls].hosts.codex.support).not.toBe('enforced');
      for (const mech of Object.keys(doc.classes[cls].mechanisms ?? {})) {
        const cell = doc.classes[cls].mechanisms[mech].hosts.codex;
        expect(cell.support, `${cls}/${mech}/codex`).not.toBe('enforced');
        if (cell.support === 'degraded') {
          expect(typeof cell.note === 'string' && cell.note.trim() !== '').toBe(true);
        }
      }
    }
  });

  it('edge: promotionEvidence with missing/invalid verdict is rejected', () => {
    const doc = loadManifest();
    const missing = structuredClone(doc);
    delete missing.classes['state-checked'].mechanisms['resumable-run-state']
      .promotionEvidence.verdict;
    expect(
      validateManifest(missing).some((p) => p.includes('resumable-run-state') && p.includes('verdict')),
    ).toBe(true);
    const invalid = structuredClone(doc);
    invalid.classes['state-checked'].mechanisms['resumable-run-state']
      .promotionEvidence.verdict = 'looks-good';
    expect(
      validateManifest(invalid).some((p) => p.includes('resumable-run-state') && p.includes('verdict')),
    ).toBe(true);
    const evaluatedNoDate = structuredClone(doc);
    evaluatedNoDate.classes['advisory'].mechanisms['experiment-flags']
      .promotionEvidence = { stage: 'shadow', evaluatedAt: null, verdict: 'net-gain', evidenceRef: null };
    expect(
      validateManifest(evaluatedNoDate).some((p) => p.includes('experiment-flags')),
    ).toBe(true);
  });

  it('edge: a doc mechanism row missing from the manifest is reported', () => {
    const doc = loadManifest();
    const docText = fs.readFileSync(abs(DOC_PATH), 'utf8');
    const stale = docText.replace(
      /^\|\s*resumable-run-state\s*\|.*$/gm,
      '| ghost-mechanism | claude-code | advisory | stale doc row |',
    );
    expect(stale).not.toBe(docText);
    const mismatches = docManifestMismatches(doc, parseDocTables(stale));
    expect(mismatches.some((m) => m.includes('resumable-run-state'))).toBe(true);
    expect(mismatches.some((m) => m.includes('ghost-mechanism'))).toBe(true);
  });

  // ---- TASK-006 (BL-008) — Codex advisory-fallback contract ----------------

  it('routeParity describes the instruction-mediated codex path, not a shared-mirror auto-route', () => {
    const doc = loadManifest();
    expect(doc.routeParity.mechanism).not.toBe('shared-mirror');
    const invocation = doc.routeParity.invocation;
    expect(invocation, 'routeParity.invocation map').toBeDefined();
    expect(invocation.codex.mode).toBe('instruction');
    expect(invocation.codex.note).toMatch(/\.codex\/README\.md/);
    for (const host of ['claude-code', 'omp']) {
      expect(invocation[host].mode).toBe('hook');
    }
    expect(validateManifest(doc)).toEqual([]);
  });

  it('codex advisory contract block carries playbook path, enforcement marker and SHADOW ceiling', () => {
    const contract = loadManifest().codexAdvisoryContract;
    expect(contract, 'codexAdvisoryContract').toBeDefined();
    expect(contract.outcomeEnforcement).toContain('enforcement: advisory');
    expect(contract.playbookFile).toContain('~/.ukit/playbooks/<id>.md');
    expect(contract.ceiling).toMatch(/SHADOW/);
    expect(contract.ceiling).toMatch(/advisory/);
    expect(contract.prohibition).toContain('PROVEN LIVE');
  });

  it('README + manifest use the same contract wording, and codex-engine outcomes record advisory', async () => {
    const readme = fs.readFileSync(
      abs('template_project/.codex/README.md'),
      'utf8',
    );
    // The wording the contract cites must be load-bearing in the README the
    // codex host actually reads.
    expect(readme).toContain('~/.ukit/playbooks/<id>.md');
    expect(readme).toContain('enforcement: advisory');
    expect(readme).toMatch(/no hook surface/i);
    // A README asserting a live-proven ceiling is exactly the claim BL-008
    // forbids anywhere on the codex surface.
    expect(readme).not.toContain('PROVEN LIVE');
    // TASK-005's emit module: a codex-engine outcome record resolves to the
    // same `advisory` marker the contract names.
    const { buildOutcomeObservedRecord } = await import(
      '../../src/core/observability/emit/sessionBoot.js'
    );
    const record = buildOutcomeObservedRecord({
      outcome: { verdict: 'VERIFIED' },
      payload: { session_id: 'sess-cx' },
      engine: 'codex',
      env: {},
    });
    expect(record.payload.enforcement).toBe('advisory');
  });

  it('hostCapabilities manifest records the advisory contract and codex cells stay non-tested', () => {
    const caps = yaml.parse(fs.readFileSync(abs(CAP_MANIFEST_PATH), 'utf8'));
    expect(caps.advisoryContract, 'advisoryContract block').toBeDefined();
    expect(caps.advisoryContract.note).toContain('enforcement: advisory');
    for (const cap of Object.keys(caps.hosts.codex)) {
      expect(caps.hosts.codex[cap].state, `codex.${cap}`).not.toBe('enforced');
    }
  });
});
