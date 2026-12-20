// Batch 38 lane 1, file C — V5-16 rows 141, 152, 153, 155 (4 driving it() cases).
// Theme: Rust/native recorded evidence artifacts (report) — the canonical transition and
// cleanup baseline: real caller rewiring over the managed skill retirement table, the
// recorded trigger/input/return/side-effect record of that transition, the one-validated-
// live-replacement proof (no superseded active fallback), and the credible measured
// comparison backing a new-primitive selection. Every row first pins its ledger identity
// (sha16(sentence) === textSha) and the flip-safe gap tie via the shared helper, then drives
// the real entry points: the shipped route-task CLI, the shipped skill-tombstones table, and
// the shipped bench-discover measurer with the real prebuilt binary.
import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, MID, title, expectRowIdentity, mkTmp, teardownSharedDrives,
  seedMission, addEvidenceOf, readMissionEvents,
  snapshotHashes, sha256File, nativeBin,
  buildJsWorkloadFixture, gitInit,
  runNode, runRouteTask, routeStateOf, auditEntriesOf, installSkillFixture,
  runParityOnce, worktreeCommit,
} from './helpers-lane1.js';
import { normalizeSkillList, loadSkillTombstones } from '../../../template_project/.claude/ukit/index/lib/skill-tombstones.mjs';
import { retiredSkillForPath } from '../../../src/core/skillTombstones.js';

afterEach(teardownSharedDrives);

// The shipped managed-retirement table (single source of truth, loader included).
const TOMBSTONE_SKILLS = loadSkillTombstones();
const RETIRED_IDS = Object.keys(TOMBSTONE_SKILLS);

describe('b38 lane1 native-rust C (V5-16 canonical transition, cleanup, measured selection)', () => {
  // Row 141 — real caller rewiring + managed retirement baseline.
  it(title('141', 'driven by seeding a real router state containing the retired frontend-design skill, running the shipped route-task CLI (the real caller) over it, and proving the managed retirement table rewires it to uiux while no retired id persists'), async () => {
    expectRowIdentity(expect, '141', title('141', ''));
    const root = mkTmp('b38r141-');
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    fs.writeFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), JSON.stringify({
      v: 1, sessionId: 's1', activeSkills: [{ id: 'frontend-design' }, { id: 'rust' }],
    }, null, 2));
    gitInit(root);
    installSkillFixture(root, ['uiux', 'rust']);

    // The managed retirement table is the canonical transition source.
    expect(RETIRED_IDS.length).toBe(4);
    expect(RETIRED_IDS).toContain('frontend-design');
    expect(RETIRED_IDS).toContain('pdf-processing');
    expect(RETIRED_IDS).toContain('root-cause-tracing');
    expect(RETIRED_IDS).toContain('testing-anti-patterns');

    // Real caller rewiring: the shipped normalizer maps the retired id to its replacement.
    const rewired = normalizeSkillList([{ id: 'frontend-design' }, { id: 'rust' }]).map((s) => s.id);
    expect(rewired).toContain('uiux');
    expect(rewired).not.toContain('frontend-design');
    expect(rewired).toContain('rust');

    // The real caller (route-task CLI) really ran over the seeded state and persisted a
    // state whose active skills carry no retired id.
    const r = runRouteTask('style the settings dashboard cards with better visual hierarchy', root, { sessionId: 's1' });
    expect(r.status).toBe(0);
    const persisted = JSON.parse(fs.readFileSync(path.join(root, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
    const persistedIds = (persisted.activeSkills || []).map((s) => s.id);
    for (const id of RETIRED_IDS) expect(persistedIds).not.toContain(id);

    // Cleanup surface: the retired managed path resolves to its managed replacement.
    const mapped = retiredSkillForPath('.claude/skills/frontend-design/SKILL.md');
    expect(mapped).toEqual({ name: 'frontend-design', replacement: 'uiux', retiredIn: '3.9.0' });

    seedMission(root);
    const rec = { workstream: 'Canonical transition and cleanup', retiredIds: RETIRED_IDS, rewired, liveSelection: (routeStateOf(root, 's1').activeSkills || []).map((s) => s.id), recordedAt: new Date().toISOString(), commit: worktreeCommit() };
    const recPath = path.join(root, 'transition-baseline.json');
    fs.writeFileSync(recPath, JSON.stringify(rec, null, 2));
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'baseline', ref: recPath, summary: 'transition baseline: frontend-design rewired to uiux by the real route-task caller; no retired id persists' });
    expect(ev.ok).toBe(true);
    expect(readMissionEvents(root).some((e) => e.kind === 'evidence.add' && String(e.data.ref) === recPath)).toBe(true);
  }, 120000);

  // Row 152 — trigger, input representation, return value, side effects of the transition.
  it(title('152', 'driven by the same real route-task transition over the seeded retired state; the persisted record carries the actual trigger prompt, the seeded input representation bytes, the CLI return value, and the byte-level side effects'), async () => {
    expectRowIdentity(expect, '152', title('152', ''));
    const root = mkTmp('b38r152-');
    fs.mkdirSync(path.join(root, '.claude', 'ukit'), { recursive: true });
    const seededState = { v: 1, sessionId: 's1', activeSkills: [{ id: 'frontend-design' }, { id: 'rust' }] };
    const statePath = path.join(root, '.claude', 'ukit', 'skill-router-state.json');
    fs.writeFileSync(statePath, JSON.stringify(seededState, null, 2));
    const inputRepresentationSha = sha256File(statePath);
    gitInit(root);
    installSkillFixture(root, ['uiux', 'rust']);
    seedMission(root, ['s1']);

    const trigger = 'style the settings dashboard cards with better visual hierarchy';
    const r = runRouteTask(trigger, root, { sessionId: 's1' });
    const afterState = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    const afterIds = (afterState.activeSkills || []).map((s) => s.id);

    const record = {
      trigger,
      inputRepresentation: { seededActiveSkills: seededState.activeSkills, seededStateSha256: inputRepresentationSha, argv: ['node', 'template_project/.claude/ukit/index/route-task.mjs', trigger, '--root', root, '--session-id', 's1'] },
      returnValue: { exitCode: r.status, skillsLine: (r.stdout.match(/^skills: .*$/m) || [])[0] ?? null, executionMode: afterState.executionMode ?? null },
      sideEffects: {
        stateBytesChanged: sha256File(statePath) !== inputRepresentationSha,
        retiredIdRemoved: !afterIds.includes('frontend-design'),
        replacementPresent: afterIds.includes('uiux'),
        auditEntries: auditEntriesOf(root).length,
        treeFilesAfter: Object.keys(snapshotHashes([root])).length,
      },
      recordedAt: new Date().toISOString(),
    };
    expect(record.returnValue.exitCode).toBe(0);
    expect(record.returnValue.skillsLine).toMatch(/^skills: .*/);
    expect(record.sideEffects.stateBytesChanged).toBe(true);
    expect(record.sideEffects.retiredIdRemoved).toBe(true);
    expect(record.sideEffects.auditEntries).toBeGreaterThanOrEqual(1);
    const recPath = path.join(root, 'transition-record.json');
    fs.writeFileSync(recPath, JSON.stringify(record, null, 2));
    expect(JSON.parse(fs.readFileSync(recPath, 'utf8')).inputRepresentation.seededStateSha256).toBe(inputRepresentationSha);

    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'transition-record', ref: recPath, summary: 'canonical transition record: frontend-design rewired to uiux by the real route-task caller' });
    expect(ev.ok).toBe(true);
    expect(readMissionEvents(root).some((e) => e.kind === 'evidence.add' && e.data.kind === 'transition-record')).toBe(true);
  }, 120000);

  // Row 153 — one validated live implementation, no superseded active fallback.
  it(title('153', 'driven by the shipped retirement table: every retired id maps to exactly one live replacement whose SKILL.md really exists, the normalizer de-dupes to no retired id and no duplicate replacement, and a real route run selects the live uiux skill'), async () => {
    expectRowIdentity(expect, '153', title('153', ''));
    expect(RETIRED_IDS.length).toBe(4);

    // Exactly one live replacement per retired id, and no retired id maps to another retired id.
    const replacements = new Map();
    for (const [name, t] of Object.entries(TOMBSTONE_SKILLS)) {
      expect(t.replacement, `${name} must name exactly one live replacement`).toBeTruthy();
      expect(RETIRED_IDS).not.toContain(t.replacement);
      replacements.set(name, t.replacement);
      // The live implementation really exists on disk (the candidate it affects).
      expect(fs.existsSync(path.join(ROOT, 'template_project', '.claude', 'skills', t.replacement, 'SKILL.md'))).toBe(true);
    }
    expect(replacements.size).toBe(4);
    expect(new Set(replacements.values()).size).toBe(4);

    // No superseded active fallback: feeding retired ids AND their replacements together,
    // the normalizer leaves exactly the replacements (each once) and no retired id.
    const mixed = [...RETIRED_IDS, ...replacements.values()].map((id) => ({ id }));
    const normalized = normalizeSkillList(mixed).map((s) => s.id);
    for (const id of RETIRED_IDS) expect(normalized.filter((x) => x === id).length).toBe(0);
    for (const rep of new Set(replacements.values())) {
      expect(normalized.filter((x) => x === rep).length).toBe(1);
    }

    // Validated live: a real router run over a UI prompt selects the live uiux skill.
    const root = mkTmp('b38r153-');
    gitInit(root);
    installSkillFixture(root, ['uiux']);
    const r = runRouteTask('make the profile cards prettier with better visual hierarchy', root, { sessionId: 's1' });
    expect(r.status).toBe(0);
    const state = routeStateOf(root, 's1');
    const ids = (state.activeSkills || []).map((s) => s.id);
    expect(ids).toContain('uiux');
    for (const id of RETIRED_IDS) expect(ids).not.toContain(id);

    seedMission(root);
    const rec = { candidate: 'template_project/.claude/ukit/index/lib/skill-tombstones.json', replacements: Object.fromEntries(replacements), liveSelection: ids, recordedAt: new Date().toISOString(), commit: worktreeCommit() };
    const recPath = path.join(root, 'live-replacement-proof.json');
    fs.writeFileSync(recPath, JSON.stringify(rec, null, 2));
    const ev = await addEvidenceOf({ projectRoot: root, missionId: MID, kind: 'proof', ref: recPath, summary: 'one validated live replacement per retired id; no superseded active fallback; uiux selected live' });
    expect(ev.ok).toBe(true);
  }, 120000);

  // Row 155 — credible measured comparison when selecting a new primitive.
  it(title('155', 'driven by the shipped bench-discover measurer over a real 60-module tree with the prebuilt binary: the selection rule is stated up-front, the totals are re-computed, and the selection follows from the measured speedup and the shipped parity verdict'), async () => {
    expectRowIdentity(expect, '155', title('155', ''));
    const jsRoot = buildJsWorkloadFixture(mkTmp('b38r155-'), 60);
    gitInit(jsRoot);

    // Credibility gate measured by the shipped parity script on its labeled fixture.
    const { artifact: parity } = runParityOnce();
    expect(parity.schema).toBe('ukit.native-parity/1');
    expect(parity.native.status).toBe('measured');

    // The measured comparison on the candidate root (real totals, same counting both lanes).
    const bench = runNode([path.join(ROOT, 'scripts', 'native', 'bench-discover.mjs'), jsRoot, '--runs', '3'],
      { cwd: ROOT, env: { UKIT_NATIVE_BIN: nativeBin() }, timeout: 120000 });
    expect(bench.status).toBe(0);
    const totals = JSON.parse(bench.stdout);
    expect(totals.js.files).toBe(totals.native.files);
    expect(totals.js.files).toBeGreaterThanOrEqual(61);
    expect(totals.js.medianMs).toBeGreaterThan(0);
    expect(totals.native.medianMs).toBeGreaterThan(0);
    expect(totals.speedup).toBe(+(totals.js.medianMs / totals.native.medianMs).toFixed(2));

    // Up-front selection rule (the shipped decide() threshold): native only when parity
    // holds AND the measured cold discover is at least 2x faster on the same root.
    const rule = 'select the native discover backend only when parity is identical and native medianMs is at least 2x faster than JS medianMs on the same root';
    const selection = (parity.parity.identical === true && totals.speedup >= 2) ? 'consider-native' : 'keep-js';
    const reason = `parity ${parity.parity.identical === true ? 'identical' : String(parity.parity.identical)}, measured speedup ${totals.speedup}x (js ${totals.js.medianMs}ms vs native ${totals.native.medianMs}ms over ${totals.js.files} files) — rule requires >=2x`;

    const comparison = { rule, totals, parityDecision: parity.decision, selection, reason, recordedAt: new Date().toISOString(), commit: worktreeCommit() };
    const recPath = path.join(jsRoot, 'measured-selection.json');
    fs.writeFileSync(recPath, JSON.stringify(comparison, null, 2));
    const persisted = JSON.parse(fs.readFileSync(recPath, 'utf8'));
    expect(persisted.selection).toBe(selection);
    expect(persisted.totals.speedup).toBe(totals.speedup);
    expect(persisted.rule).toBe(rule);

    seedMission(jsRoot);
    const ev = await addEvidenceOf({ projectRoot: jsRoot, missionId: MID, kind: 'measured-comparison', ref: recPath, summary: `selection ${selection} from measured speedup ${totals.speedup}x with parity ${JSON.stringify(parity.parity.identical)}` });
    expect(ev.ok).toBe(true);
    expect(readMissionEvents(jsRoot).some((e) => e.kind === 'evidence.add' && e.data.kind === 'measured-comparison')).toBe(true);
  }, 180000);
});
