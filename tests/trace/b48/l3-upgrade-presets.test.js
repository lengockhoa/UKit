// V5-05 presets, lane settings and dispatch across a real predecessor update (5.2.63 -> candidate), recorded twice:
// run 1 found that status did not name a duplicate preset, run 2 observes everything again after the correction.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildStatusReport, CANONICAL_PRESETS, formatStatusReport, inspectPresets } from '../../../src/core/status.js';
import { dispatchStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { goalStatus } from '../../../template_project/.claude/ukit/runtime/mission/goal.mjs';
import { cleanRoots, setup } from '../../mission/_wp3-helpers.js';

const REPO = path.resolve(import.meta.dirname, '../../..');
const load = (n) => JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/evidence/v5-b48-l3-${n}.json`), 'utf8'));
const cap = load('upgrade'); const exp1 = load('upgrade-expect'); const exp2 = load('upgrade2-expect');
const at = (run, label, project = null) => run.phases.find((p) => p.label === label && (!project || p.project === project));
const { run1, run2 } = cap;
const line = (run, label, name) => at(run, label).out.split('\n').find((l) => l.startsWith(name)) ?? null;
const route = (run, label) => at(run, label).events.filter((e) => e.kind === 'dispatch').map(({ data: d }) => [d.subagentType, d.lane, d.tier, d.effort]);
const presets = (p) => p.inventory.presets.map((x) => [x.name, x.hash]);
const DUP = 'duplicate code-reviewer (code-reviewer.md, zz-old-reviewer.md)';

const dirs = [];
afterEach(() => { cleanRoots(); while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });
function agents({ duplicate = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-presets-')); dirs.push(root);
  const to = path.join(root, '.claude', 'agents'); fs.mkdirSync(to, { recursive: true });
  for (const n of CANONICAL_PRESETS) fs.copyFileSync(path.join(REPO, 'template_project/.claude/agents', `${n}.md`), path.join(to, `${n}.md`));
  fs.mkdirSync(path.join(root, '.ukit/storage'), { recursive: true });
  if (duplicate) fs.writeFileSync(path.join(to, 'zz-old-reviewer.md'), '---\nname: code-reviewer\nmodel: opus\n---\n');
  return root;
}
const drive = async (orchestration) => {
  const c = await setup();
  const f = path.join(c.projectRoot, '.ukit/storage/config.json');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ orchestration }));
  const r = await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'a1', session_id: c.sessionKey, tool_input: { subagent_type: 'feature-implementer', description: 'bounded work', prompt: 'Bounded work on src/a.js' } } });
  return { reason: r?.verdict?.permissionDecisionReason ?? '', row: goalStatus(c.projectRoot, c.missionId, c.sessionKey)?.dispatches.find((d) => d.toolUseId === 'a1') };
};

describe('V5-05 seeded presets across the update', () => {
  it('V5-05:287 stable preset keys, the provider spellings of each lane and the effect of the migration are recorded', () => {
    const before = at(run2, 'predecessor inventory', 'custom').inventory; const after = at(run2, 'after update', 'custom').inventory;
    expect(before.presets.map((p) => p.name)).toEqual([...CANONICAL_PRESETS]);
    expect(after.presets.map((p) => p.name)).toEqual([...CANONICAL_PRESETS]);
    for (const t of ['lite', 'code', 'smart']) expect(Object.keys(after.tiers[t]).sort()).toEqual(['claudeModel', 'genericModel', 'ompRole']);
    expect(presets(at(run2, 'after update', 'custom'))).toEqual(presets(at(run2, 'predecessor inventory', 'custom')));
    const changed = Object.keys(after.skills).filter((k) => before.skills[k] !== after.skills[k]);
    expect(changed).toContain('discover-security');
  });
  it('V5-05:289 the seeded registry is observed again on the corrected candidate instead of reusing the first run', () => {
    expect(run2.candidate.commit).not.toBe(run1.candidate.commit);
    expect(run2.candidate.sha256).not.toBe(run1.candidate.sha256);
    for (const label of ['after update', 'after second update', 'owner removed the duplicate']) {
      expect(at(run2, label, 'custom').inventory.presets).toHaveLength(7);
      expect(at(run1, label, 'custom').inventory.presets).toHaveLength(7);
    }
    expect(Date.parse(run2.date)).toBeGreaterThan(Date.parse(run1.date));
    expect(exp2.correctiveChange).toMatch(/src\/core\/status\.js/);
  });
  it('V5-05:291 validity and duplicates are evaluated again each time the preset files change', async () => {
    expect(line(run2, 'status after', 'Presets')).toContain(DUP);
    expect(line(run2, 'status after duplicate removed', 'Presets')).toBeNull();
    const root = agents({ duplicate: true });
    expect(await inspectPresets(root)).toMatchObject({ valid: 7, duplicates: ['code-reviewer'] });
    fs.rmSync(path.join(root, '.claude/agents/zz-old-reviewer.md'));
    expect(await inspectPresets(root)).toMatchObject({ valid: 7, missing: [], invalid: [], duplicates: [] });
    fs.rmSync(path.join(root, '.claude/agents/bug-debugger.md'));
    expect(await inspectPresets(root)).toMatchObject({ valid: 6, missing: ['bug-debugger'] });
  });
  it('V5-05:292 the duplicate report was held open after run 1 and accepted only when status itself printed it', async () => {
    expect(line(run1, 'status after', 'Presets')).toBeNull();
    expect(cap.run1Judgement.find((j) => j.id === 'duplicate')).toMatchObject({ met: false });
    expect(line(run2, 'status after', 'Presets')).toContain(DUP);
    expect(cap.run2Judgement.find((j) => j.id === 'duplicate-line')).toMatchObject({ met: true });
    expect(formatStatusReport(await buildStatusReport(agents({ duplicate: true }))).join('\n')).toContain(DUP);
  });
  it('V5-05:296 the missing host invocation is listed with its prerequisite and no preset is reported as invoked', () => {
    const open = cap.openLimits.find((l) => /host invoking a preset/.test(l.what));
    expect(open.prerequisite).toMatch(/live host run on the installed candidate/);
    expect(exp2.knownLimitsBeforeTheRun.join(' ')).toMatch(/cannot prove that a preset is actually invoked/);
    expect(run2.phases.some((p) => p.mode === 'live')).toBe(false);
    expect([...cap.run1Judgement, ...cap.run2Judgement].some((j) => j.met && /invok/i.test(JSON.stringify(j)))).toBe(false);
  });
  it('V5-05:299 the candidate, environment, input customisation and final preset state are captured together', () => {
    expect(run2.candidate).toMatchObject({ version: '5.2.84', commit: '816bf212' });
    expect(run2.candidate.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(run2.predecessor).toMatchObject({ version: '5.2.63' });
    expect(run2.platform).toMatch(/darwin/); expect(run2.node).toMatch(/^v\d+/);
    const input = at(run2, 'customised before update').inventory.presets.find((p) => p.name === 'code-reviewer');
    expect(input.files).toEqual(['code-reviewer.md', 'zz-old-reviewer.md']);
    const final = at(run2, 'owner removed the duplicate').inventory.presets;
    expect(final.every((p) => p.files.length === 1 && p.files[0] === `${p.name}.md` && p.model)).toBe(true);
    expect(final).toHaveLength(7);
  });
});

describe('V5-05 default and custom lane settings across the update', () => {
  it('V5-05:309 both the default and the custom case were selected, and each result stays inside its own project', () => {
    const code = (p) => p.inventory.tiers.code.claudeModel;
    const custom = at(run2, 'after update', 'custom'); const plain = at(run2, 'after update', 'plain');
    expect(code(custom)).toBe('owner-code-model');
    expect(code(plain)).toBe(code(at(run2, 'fresh inventory', 'fresh')));
    expect(code(plain)).not.toBe('owner-code-model');
    expect(custom.inventory.tiers.smart).toEqual(plain.inventory.tiers.smart);
    expect(cap.scope.notCovered).toContain('Windows');
  });
  it('V5-05:312 the saved lane setting was read again on the corrected candidate', () => {
    for (const run of [run1, run2]) expect(line(run, 'status after', 'Worker lanes')).toContain('code owner-code-model|owner-code-model');
    expect(at(run2, 'after update', 'custom').inventory.tiers).toEqual(at(run2, 'customised before update').inventory.tiers);
    expect(run2.candidate.commit).not.toBe(run1.candidate.commit);
  });
  it('V5-05:314 routing is evaluated again after the update and after the owner changes the setting', () => {
    const before = route(run2, 'routes before');
    expect(before).toHaveLength(7);
    expect(route(run2, 'routes after')).toEqual(before);
    expect(route(run2, 'routes fresh')).toEqual(before);
    expect(line(run2, 'status after setting change', 'Worker lanes')).toContain('code owner-code-model-2|owner-code-model-2');
    expect(line(run2, 'status after setting change', 'Worker lanes')).not.toMatch(/owner-code-model\|/);
    expect(route(run2, 'routes after setting change')).toEqual(before);
  });
  it('V5-05:315 the effect of a changed setting is accepted from the installed status output, which run 1 did not have', () => {
    expect(at(run1, 'status after setting change')).toBeUndefined();
    expect(at(run2, 'status after setting change')).toMatchObject({ command: 'ukit status', exit: 0 });
    expect(line(run2, 'status after duplicate removed', 'Worker lanes')).not.toEqual(line(run2, 'status after setting change', 'Worker lanes'));
    expect(cap.run2Judgement.find((j) => j.id === 'setting-change').met).toBe(true);
  });
  it('V5-05:319 owner Skill selection stays an open limit with its prerequisite because the router did not select it', () => {
    for (const run of [run1, run2]) expect(at(run, 'custom skill route after').out).not.toContain('acme-invoice');
    expect(cap.run2Judgement.find((j) => j.id === 'skill')).toMatchObject({ met: false });
    expect(cap.openLimits.find((l) => /owner Skill/.test(l.what)).prerequisite).toMatch(/observed live/);
  });
  it('V5-05:423 A33: a real 5.2.63 project keeps its lane models, Director, Skill, agent and rules section through `ukit update`', () => {
    expect(at(run2, 'version', 'custom').out).toContain('5.2.63');
    expect(at(run2, 'update', 'custom')).toMatchObject({ command: 'ukit update', exit: 0 });
    expect(at(run2, 'version after', 'custom').out).toContain('5.2.84');
    const b = at(run2, 'customised before update'); const a = at(run2, 'after update', 'custom');
    expect(a.inventory.tiers).toEqual(b.inventory.tiers);
    expect(a.inventory.director).toEqual(b.inventory.director);
    expect(a.inventory.otherAgents).toEqual(b.inventory.otherAgents);
    expect(a.owner).toMatchObject({ customSkill: b.owner.customSkill, customAgent: b.owner.customAgent, ownerSection: true });
    expect(line(run2, 'status after', 'Worker lanes')).toEqual(line(run2, 'status before', 'Worker lanes'));
  });
});

describe('V5-05 invalid collaboration settings', () => {
  const KEY = 'orchestration.director.engine must be one of: claude-code, codex, omp';
  it('V5-05:323 an invalid Director engine is tried in an isolated project and refused at dispatch, status and doctor', async () => {
    expect(at(run2, 'invalid collaboration dispatch')).toMatchObject({ exit: 1, project: 'custom' });
    for (const l of ['dispatch', 'status', 'doctor']) expect(at(run2, `invalid collaboration ${l}`).out).toContain(KEY);
    const d = await drive({ director: { engine: 'nonsense-engine' } });
    expect(d.reason).toContain(KEY);
    expect(d.row?.status).not.toBe('running');
  });
  it('V5-05:328 the inapplicable case is the corrected setting, where shipped dispatch no longer refuses', async () => {
    const rec = cap.inapplicable.find((c) => c.case === 'invalid settings refusal');
    expect(rec.condition).toMatch(/corrected value is admitted/);
    expect(at(run2, rec.phase)).toMatchObject({ exit: 0 });
    expect((await drive({ director: { engine: 'codex' } })).row.status).toBe('running');
  });
  it('V5-05:330 the refusal receipt, the absence of a dispatch and the requested id agree', async () => {
    const bad = at(run2, 'invalid collaboration dispatch'); const good = at(run2, 'corrected collaboration dispatch');
    expect(bad.command).toContain('dispatch start bad1'); expect(bad.out).toContain('dispatch bad1 REFUSED'); expect(bad.out).not.toMatch(/on goal G-/);
    expect(good.command).toContain('dispatch start good1'); expect(good.out).toMatch(/dispatch good1 on goal G-/);
    expect(good.command.replace('good1', 'bad1')).toBe(bad.command);
    const d = await drive({ director: { engine: 'nonsense-engine' } });
    expect(d.reason).not.toBe(''); expect(d.row?.status).not.toBe('running');
  });
  it('V5-05:332 valid, invalid and corrected values were each exercised with the same preset and brief', () => {
    const cases = ['invalid collaboration dispatch', 'corrected collaboration dispatch'].map((l) => at(run2, l));
    expect(cases.map((c) => c.exit)).toEqual([1, 0]);
    expect(cases.every((c) => c.command.endsWith('Bounded work on src/a.js --agent feature-implementer'))).toBe(true);
    expect(at(run2, 'routes after setting change').routes.every((r) => r.exit === 0)).toBe(true);
    expect(cap.scope.hosts).toMatch(/no host turn/);
  });
  it('V5-05:333 valid settings behave as on the published predecessor, at persistence and at dispatch', () => {
    expect(line(run2, 'status after', 'Director')).toEqual(line(run2, 'status before', 'Director'));
    expect(line(run2, 'status after', 'Worker lanes')).toEqual(line(run2, 'status before', 'Worker lanes'));
    expect(at(run2, 'doctor after').exit).toBe(at(run2, 'doctor before').exit);
    expect(route(run2, 'routes after')).toEqual(route(run2, 'routes before'));
    expect(at(run2, 'routes after').routes.map((r) => [r.agent, r.exit])).toEqual(at(run2, 'routes before').routes.map((r) => [r.agent, r.exit]));
  });
  it('V5-05:334 the failing state is captured with its real error and exit, followed by the recovery', () => {
    expect(at(run2, 'invalid collaboration dispatch').out).toMatch(/REFUSED - Invalid route settings in \.ukit\/storage\/config\.json: .*No subagent is launched/s);
    expect(at(run2, 'invalid collaboration doctor').exit).toBe(1);
    const i = run2.phases.indexOf(at(run2, 'invalid collaboration doctor'));
    expect(run2.phases[i + 1]).toMatchObject({ label: 'corrected collaboration dispatch', exit: 0 });
  });
  it('V5-05:335 the refusal was driven again on the corrected candidate and gave the same answer', () => {
    const got = [run1, run2].map((r) => at(r, 'invalid collaboration dispatch'));
    expect(got[1].out).toBe(got[0].out); expect(got.map((g) => g.exit)).toEqual([1, 1]);
    expect(run2.candidate.sha256).not.toBe(run1.candidate.sha256);
  });
  it('V5-05:337 each change of the setting is evaluated again before a worker may start', async () => {
    const seq = [];
    for (const engine of ['claude-code', 'nonsense-engine', 'omp']) seq.push((await drive({ director: { engine } })).row?.status === 'running');
    expect(seq).toEqual([true, false, true]);
    expect([at(run2, 'invalid collaboration dispatch').exit, at(run2, 'corrected collaboration dispatch').exit]).toEqual([1, 0]);
  });
  it('V5-05:338 the refusal is judged by the installed command result, not by the expectation text', () => {
    expect(exp1.invalid[0].expect).toMatch(/dispatch is refused until it is corrected/);
    expect(at(run2, 'invalid collaboration dispatch')).toMatchObject({ mode: 'cli', exit: 1 });
    expect(at(run2, 'corrected collaboration dispatch')).toMatchObject({ mode: 'cli', exit: 0 });
  });
});

describe('V5-05 normal installed and upgraded proof', () => {
  it('V5-05:431 the duplicate check discriminates: the same line test fails on run 1 and passes on run 2', () => {
    const ok = (run) => (line(run, 'status after', 'Presets') ?? '').includes(DUP) && line(run, 'status after duplicate removed', 'Presets') === null;
    expect(ok(run1)).toBe(false); expect(ok(run2)).toBe(true);
    expect(at(run1, 'after update', 'custom').inventory.presets).toEqual(at(run2, 'after update', 'custom').inventory.presets);
  });
  it('V5-05:432 seven dispatches were intended per pass and seven starts with seven ends were journalled, each once', () => {
    expect(exp2.corrected.find((c) => c.id === 'counts').expect).toMatch(/seven dispatch records and seven ends/);
    for (const l of ['routes before', 'routes after', 'routes after setting change', 'routes fresh']) {
      const ev = at(run2, l).events; const ids = (k) => ev.filter((e) => e.kind === k).map((e) => e.data.toolUseId);
      expect(new Set(ids('dispatch')).size, l).toBe(7); expect(ids('dispatch'), l).toHaveLength(7);
      expect(ids('dispatch.end').sort(), l).toEqual(ids('dispatch').sort());
    }
  });
  it('V5-05:436 the capture states its platform, modes, configuration and policy boundaries', () => {
    expect(cap.scope.platform).toBe('darwin arm64 only');
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'a live model invoking a preset']));
    expect(cap.scope.configuration).toMatch(/customised.*plain.*fresh/); expect(cap.scope.policy).toMatch(/owner STOP/);
    const modes = new Set(run2.phases.map((p) => p.mode).filter(Boolean));
    for (const m of modes) expect(Object.keys(cap.modes)).toContain(m);
    expect(new Set(run2.phases.map((p) => p.project))).toEqual(new Set(['custom', 'plain', 'fresh']));
  });
  it('V5-05:437 the expectations name the candidate they were written for and still show the ones that failed', () => {
    expect(cap.expectations).toEqual(['docs/release/evidence/v5-b48-l3-upgrade-expect.json', 'docs/release/evidence/v5-b48-l3-upgrade2-expect.json']);
    expect(exp1.candidateCommit).toBe(run1.candidate.commit);
    expect(exp1.writtenBefore).toMatch(/committed before the run/); expect(exp2.writtenBefore).toMatch(/Committed before/);
    expect(exp1.custom.find((c) => c.id === 'skill').expect).toMatch(/still selected/);
    expect(cap.run1Judgement.map((j) => j.met)).toEqual([false, false]);
  });
});
