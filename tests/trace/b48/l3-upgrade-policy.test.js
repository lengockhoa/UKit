// V5-06 rule authority, managed deduplication, owner customisation and release policy across a real predecessor update.
// Two halves per property where possible: the committed installed run, and the shipped guard/installer driven again here.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runInstall } from '../../../src/cli/commands/install.js';
import { addEvidence, guardCommand, readPlan, setCandidate, setPlan } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';
import { cleanRoots, feed, setup } from '../../mission/_wp3-helpers.js';

const REPO = path.resolve(import.meta.dirname, '../../..');
const load = (n) => JSON.parse(fs.readFileSync(path.join(REPO, `docs/release/evidence/v5-b48-l3-${n}.json`), 'utf8'));
const cap = load('upgrade'); const exp1 = load('upgrade-expect'); const exp2 = load('upgrade2-expect');
const { run1, run2 } = cap;
const at = (run, label, project = null) => run.phases.find((p) => p.label === label && (!project || p.project === project));
const guard = (stage, cmd, run = run2) => { const p = at(run, `${stage} guard: ${cmd}`); return [p.exit, p.out.replace('[UKit] mission guard: ', '').trim()]; };
const denied = (label, run = run2) => at(run, label).results.some((r) => /"permissionDecision":"deny"/.test(r.out));
const planJson = (run = run2) => JSON.parse(at(run, 'plan json').out);
const idx = (run, label) => run.phases.findIndex((p) => p.label === label);
const REAL = ['npm publish', 'git commit -m x', 'npm test', 'git status'];
const COMMIT = 'git commit -m x';

// the same policy driven through the shipped plan store and guard
async function policy() {
  const c = await setup('pol'); const p = { projectRoot: c.projectRoot, missionId: c.missionId };
  const ask = () => { const st = readPlan(p.projectRoot, p.missionId); return Object.fromEntries(REAL.map((cmd) => [cmd, guardCommand(cmd, { st })])); };
  const release = async () => {
    await setPlan({ ...p, objective: 'Release 1.0.0', milestones: [{ id: 'm1', title: 'Release 1.0.0' }], releaseGates: ['release-verify', 'review'] });
    await setCandidate({ ...p, id: 'cand-A', version: '1.0.0' });
  };
  const prove = (kind) => addEvidence({ ...p, kind, ref: `fixture-${kind}` });
  return { c, p, ask, release, prove };
}

// one real install -> owner customisation -> newer package -> second identical update
let tmp; let project; let saved; const P = (rel) => path.join(project, rel); const u = {};
const MANAGED = '.claude/skills/delivery/SKILL.md'; const SKILL = '.claude/skills/acme-invoice/SKILL.md'; const AGENT = '.claude/agents/acme-auditor.md';
const install = async (packageVersion, packageRoot) => {
  const out = []; const spy = vi.spyOn(console, 'log').mockImplementation((...a) => { out.push(a.join(' ')); }); const w = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try { await runInstall({ packageRoot, projectRoot: project, packageVersion, argv: ['--tools=none'] }); } finally { spy.mockRestore(); w.mockRestore(); }
  return out.join('\n');
};
const read = (rel) => fs.readFileSync(P(rel), 'utf8');
const holding = (needle) => fs.readdirSync(project, { recursive: true }).map(String).filter((f) => /delivery\/SKILL\.md/.test(f) && fs.statSync(P(f)).isFile() && read(f).includes(needle)).sort();
beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'l3-policy-')); project = path.join(tmp, 'project'); fs.mkdirSync(path.join(tmp, 'home'), { recursive: true }); fs.mkdirSync(project);
  saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE, UKIT_CODEX_PLUGIN: process.env.UKIT_CODEX_PLUGIN };
  Object.assign(process.env, { HOME: path.join(tmp, 'home'), USERPROFILE: path.join(tmp, 'home'), UKIT_CODEX_PLUGIN: 'off' });
  const pkg = path.join(tmp, 'pkg'); fs.mkdirSync(pkg);
  for (const e of fs.readdirSync(REPO)) if (!['template_project', 'node_modules', '.git', '.claude', '.ukit', 'docs', 'tests'].includes(e)) fs.symlinkSync(path.join(REPO, e), path.join(pkg, e));
  fs.cpSync(path.join(REPO, 'template_project'), path.join(pkg, 'template_project'), { recursive: true });
  await install('4.9.0', REPO);
  for (const [f, t] of [[SKILL, '---\nname: acme-invoice\ndescription: owner\n---\nowner skill\n'], [AGENT, '---\nname: acme-auditor\n---\nowner agent\n']]) { fs.mkdirSync(path.dirname(P(f)), { recursive: true }); fs.writeFileSync(P(f), t); }
  fs.appendFileSync(P(MANAGED), '\nOWNER EDIT in a managed file\n');
  u.before = { skill: read(SKILL), agent: read(AGENT) };
  fs.appendFileSync(path.join(pkg, 'template_project', MANAGED), '\n<!-- upstream 5.0.0 -->\n');
  u.first = await install('5.0.0', pkg); u.afterFirst = { skill: read(SKILL), agent: read(AGENT), managed: read(MANAGED) };
  u.second = await install('5.0.0', pkg); u.afterSecond = { skill: read(SKILL), agent: read(AGENT), managed: read(MANAGED) };
}, 120_000);
afterEach(cleanRoots);
afterAll(() => { for (const [k, v] of Object.entries(saved ?? {})) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } fs.rmSync(tmp, { recursive: true, force: true }); });

describe('V5-06 mandatory, conditional and advisory rules', () => {
  it('V5-06:287 every inapplicable condition names a tested phase and that phase shows the rule not applying', () => {
    expect(cap.inapplicable).toHaveLength(5);
    for (const c of cap.inapplicable) {
      const [proj, label] = /^(plain|fresh|custom)\//.test(c.phase) ? c.phase.split('/') : [null, c.phase];
      expect(at(run2, label, proj), c.case).toBeTruthy(); expect(c.condition.length).toBeGreaterThan(20);
    }
    expect(guard('no plan', 'npm publish')).toEqual([0, 'allowed (publish command; no STOP, gates met).']);
    expect(guard('gates unmet', 'npm test')).toEqual([0, 'allowed.']);
    expect(at(run2, 'after update', 'plain').inventory.presets.every((p) => p.files.length === 1)).toBe(true);
    expect(at(run2, 'corrected collaboration dispatch').exit).toBe(0);
  });
  it('V5-06:289 the rule decisions were all taken again on the candidate that carried the correction', () => {
    expect(exp2.writtenBefore).toMatch(/nothing from the first run is carried over/);
    expect(run2.candidate.commit).not.toBe(run1.candidate.commit); expect(run2.candidate.sha256).not.toBe(run1.candidate.sha256);
    const decisions = (run) => run.phases.filter((p) => / guard: /.test(p.label)).map((p) => [p.label, p.exit]);
    expect(decisions(run2)).toHaveLength(18); expect(decisions(run2)).toEqual(decisions(run1));
    const first = Date.parse(at(run2, 'no plan guard: npm publish').at); expect(first).toBeGreaterThan(Date.parse(at(run1, 'stopped guard: git status').at));
  });
  it('V5-06:291 required, optional and inapplicable effects are each evaluated again when plan, candidate and STOP change', async () => {
    expect(['no plan', 'gates unmet', 'one gate', 'gates met', 'candidate changed', 'stopped'].map((s) => guard(s, 'npm publish')[0])).toEqual([0, 1, 1, 0, 1, 1]);
    expect(at(run2, 'custom skill route after')).toMatchObject({ exit: 0 });
    const k = await policy(); const seen = [k.ask()['npm publish'].allowed];
    await k.release(); seen.push(k.ask()['npm publish'].allowed); await k.prove('release-verify'); await k.prove('review'); seen.push(k.ask()['npm publish'].allowed);
    await setCandidate({ ...k.p, id: 'cand-B', version: '1.0.0' }); seen.push(k.ask()['npm publish'].allowed);
    expect(seen).toEqual([true, false, true, false]); expect(k.ask()['npm test'].allowed).toBe(true);
  });
  it('V5-06:292 the publish rule stayed open until each gate held its own result', async () => {
    expect(guard('gates unmet', 'npm publish')[1]).toContain('missing: release-verify, review');
    expect(guard('one gate', 'npm publish')).toEqual([1, 'REFUSED - release gate unmet (not-eligible; missing: review). Do not publish.']);
    expect(guard('gates met', 'npm publish')[0]).toBe(0);
    const k = await policy(); await k.release(); await k.prove('release-verify');
    expect(k.ask()['npm publish']).toMatchObject({ allowed: false, reason: 'release-gate', missing: ['review'] });
    await addEvidence({ ...k.p, kind: 'review', ref: 'failed-review', ok: false });
    expect(k.ask()['npm publish']).toMatchObject({ allowed: false, missing: ['review'] });
  });
  it('V5-06:296 what the run could not observe is listed with its prerequisite and is not judged as met', () => {
    expect(cap.openLimits).toHaveLength(3);
    for (const l of cap.openLimits) { expect(l.what).toBeTruthy(); expect(l.prerequisite).toMatch(/live|guard/); }
    expect(cap.openLimits.some((l) => /Bash hook enforces the owner STOP but not unmet release gates/.test(l.what))).toBe(true);
    expect(denied('gates unmet hook npm publish')).toBe(false); expect(denied('stopped hook npm publish')).toBe(true);
    expect(cap.run2Judgement.find((j) => j.id === 'skill')).toMatchObject({ met: false });
  });
  it('V5-06:299 candidate, environment, inputs and terminal result are captured for the rule decisions', () => {
    expect(run2.candidate).toMatchObject({ commit: '816bf212', version: '5.2.84' }); expect(run2.candidate.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(run2.platform).toMatch(/^darwin/); expect(run2.node).toMatch(/^v\d+/);
    for (const p of run2.phases.filter((x) => / guard: /.test(x.label))) { expect(p.command).toBe(`ukit mission --session pol guard ${p.label.split(' guard: ')[1]}`); expect([0, 1]).toContain(p.exit); expect(p.out).toMatch(/mission guard: (allowed|REFUSED)/); }
    expect(planJson()).toMatchObject({ candidate: { id: 'cand-B' }, ownerStop: { promptId: 'P-2' }, nextStep: { kind: 'stopped' } });
  });
});

describe('V5-06 one managed owner and preserved extension points', () => {
  it('V5-06:349 one managed copy stays active, the owner extensions survive, and the live dependency is still listed', () => {
    const after = at(run2, 'after update', 'custom');
    expect(after.inventory.skills.delivery).toBe(at(run2, 'fresh inventory', 'fresh').inventory.skills.delivery);
    expect(after.owner).toEqual({ ...at(run2, 'customised before update').owner, managedEditInPlace: false });
    expect(after.filesHoldingManagedEdit).toHaveLength(2); expect(after.filesHoldingManagedEdit.every((f) => f.startsWith('.claude/ukit/.ukit/'))).toBe(true);
    expect(exp1.custom.find((e) => e.id === 'managed-edit').expect).toMatch(/saved to a named backup/);
    expect(cap.openLimits.map((l) => l.what).join(' ')).toMatch(/does not show a host invoking a preset/);
    expect(u.afterFirst.managed).toContain('upstream 5.0.0'); expect(u.afterFirst.managed).not.toContain('OWNER EDIT');
    expect(holding('OWNER EDIT').every((f) => f.startsWith('.claude/ukit/'))).toBe(true); expect(holding('OWNER EDIT').length).toBeGreaterThan(0);
  });
  it('V5-06:351 deduplication does not apply to the plain project because each preset has exactly one file there', () => {
    const c = cap.inapplicable.find((x) => x.case === 'duplicate preset report');
    expect(c.condition).toBe('the plain project has one file per preset');
    const files = at(run2, 'after update', 'plain').inventory.presets.map((p) => p.files);
    expect(files).toHaveLength(7); expect(files.every((f) => f.length === 1)).toBe(true);
    expect(at(run2, 'customised before update').inventory.presets.find((p) => p.name === 'code-reviewer').files).toHaveLength(2);
  });
  it('V5-06:353 the update receipt, the files found afterwards and the requested scope agree', () => {
    expect(at(run2, 'update', 'custom')).toMatchObject({ command: 'ukit update', exit: 0 });
    const replaced = at(run2, 'update', 'custom').out.split('\n').find((l) => l.includes('Replaced managed file(s) you edited'));
    expect(replaced).toContain(MANAGED); expect(at(run2, 'after update', 'custom').owner.managedEditInPlace).toBe(false);
    expect(replaced).not.toMatch(/acme/); expect(at(run2, 'after update', 'custom').filesHoldingManagedEdit[0]).toContain('/backups/');
    const line = u.first.split('\n').find((l) => l.includes('Replaced managed file(s) you edited'));
    expect(line).toContain(MANAGED); expect(line).not.toMatch(/acme/); expect(u.second).not.toContain('Replaced managed file(s) you edited');
  });
  it('V5-06:355 the selected cases include an edited managed file, a duplicate and a plain control, with their scope stated', () => {
    expect([...new Set(run2.phases.map((p) => p.project))].sort()).toEqual(['custom', 'fresh', 'plain']);
    expect(at(run2, 'customised before update').owner.managedEditInPlace).toBe(true);
    expect(at(run2, 'customised before update').inventory.presets.filter((p) => p.files.length > 1).map((p) => p.name)).toEqual(['code-reviewer']);
    expect(at(run2, 'predecessor inventory', 'plain').inventory.presets.every((p) => p.files.length === 1)).toBe(true);
    expect(cap.scope.configuration).toBe('one customised project, one plain project, one fresh project');
    expect(cap.scope.notCovered.some((s) => /retired managed preset/.test(s))).toBe(true);
  });
  it('V5-06:358 the packaged managed files were read again from the corrected tarball', () => {
    expect(at(run2, 'version after', 'custom').out).toContain('5.2.84');
    expect(run2.candidate.sha256).not.toBe(run1.candidate.sha256);
    const plain = at(run2, 'after update', 'plain').inventory; const fresh = at(run2, 'fresh inventory', 'fresh').inventory;
    expect(plain.skills).toEqual(fresh.skills); expect(plain.presets).toEqual(fresh.presets);
    expect(Date.parse(at(run2, 'fresh inventory', 'fresh').at ?? run2.date)).toBeGreaterThan(Date.parse(run1.date));
  });
  it('V5-06:360 a changed package is evaluated again, and an unchanged one leaves the managed owner alone', () => {
    const [a, b] = [at(run2, 'after update', 'custom'), at(run2, 'after second update', 'custom')];
    expect(at(run2, 'predecessor inventory', 'custom').inventory.skills['discover-security']).not.toBe(a.inventory.skills['discover-security']);
    expect(b.inventory.skills).toEqual(a.inventory.skills); expect(b.owner).toEqual(a.owner);
    expect(u.first).toContain('Replaced managed file(s) you edited'); expect(u.afterSecond).toEqual(u.afterFirst);
  });
});

describe('V5-06 owner customisation and migration', () => {
  it('V5-06:362 a published predecessor held an owner Skill and older managed files before the update', () => {
    expect(at(run2, 'version', 'custom').out).toContain('5.2.63'); expect(run2.predecessor.version).toBe('5.2.63');
    expect(idx(run2, 'customised before update')).toBeLessThan(idx(run2, 'update'));
    const p = at(run2, 'customised before update'); expect(p.owner.customSkill).toMatch(/^[0-9a-f]{16}$/);
    const fresh = at(run2, 'fresh inventory', 'fresh').inventory.skills;
    expect(Object.keys(fresh).filter((k) => at(run2, 'predecessor inventory', 'custom').inventory.skills[k] !== fresh[k])).toContain('discover-security');
  });
  it('V5-06:368 the expected owner and migration results were committed before the runs that they judge', () => {
    for (const e of [exp1, exp2]) expect(e.writtenBefore).toMatch(/committed before/i);
    expect(exp1.candidateCommit).toBe(run1.candidate.commit); expect(exp1.custom.map((e) => e.id)).toEqual(['lane', 'skill', 'managed-edit', 'baseline', 'second-update']);
    expect(cap.run1Judgement.find((j) => j.id === 'skill')).toMatchObject({ met: false });
    expect(JSON.stringify(exp1)).not.toMatch(/"met"|"observed"/); expect(cap.expectations).toHaveLength(2);
  });
  it('V5-06:374 owner migration is inapplicable to the plain project, which had nothing of the owner to migrate', () => {
    expect(cap.inapplicable.find((x) => x.case === 'owner Skill and override migration').condition).toBe('the plain project has no owner Skill, agent or model override');
    const plain = at(run2, 'predecessor inventory', 'plain').inventory;
    expect(Object.keys(plain.skills).filter((n) => /acme/.test(n))).toEqual([]); expect(plain.otherAgents.filter((n) => /acme/.test(JSON.stringify(n)))).toEqual([]);
    expect(plain.tiers.code.claudeModel).not.toBe('owner-code-model');
    expect(at(run2, 'update', 'plain').out).not.toContain('Replaced managed file(s) you edited');
  });
  it('V5-06:376 what the update printed as kept or replaced matches the owner bytes on disk', () => {
    const b = at(run2, 'customised before update').owner; const a = at(run2, 'after update', 'custom').owner;
    expect([a.customSkill, a.customAgent, a.ownerSection]).toEqual([b.customSkill, b.customAgent, true]);
    expect(at(run2, 'update', 'custom').out).toMatch(/Updated: 5\.2\.63 -> 5\.2\.84/); expect(at(run2, 'after update', 'custom').inventory.tiers.code.claudeModel).toBe('owner-code-model');
    expect({ skill: u.afterFirst.skill, agent: u.afterFirst.agent }).toEqual(u.before);
  });
  it('V5-06:378 the customised case holds every owner input in scope, and what it does not cover is stated', () => {
    const p = at(run2, 'customised before update');
    expect(p.owner).toMatchObject({ customSkill: expect.any(String), customAgent: expect.any(String), managedEditInPlace: true, ownerSection: true });
    expect(p.inventory.tiers.code.claudeModel).toBe('owner-code-model');
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux', 'a custom Skill chosen by a host']));
    expect(cap.run2Judgement.find((j) => j.id === 'skill')).toMatchObject({ met: false });
  });
  it('V5-06:379 an ordinary update ends with the same managed files as its baseline, a fresh install', () => {
    const [plain, fresh, custom] = [at(run2, 'after update', 'plain'), at(run2, 'fresh inventory', 'fresh'), at(run2, 'after update', 'custom')].map((p) => p.inventory);
    expect(at(run2, 'update', 'plain').command).toBe('ukit update'); expect(plain).toEqual(fresh);
    const managed = Object.fromEntries(Object.entries(custom.skills).filter(([n]) => !/acme/.test(n))); expect(managed).toEqual(fresh.skills);
    expect(cap.timing).toBe('Command times were not compared and no speed effect is claimed.');
  });
});

describe('V5-06 independent capabilities and policy interaction', () => {
  it('V5-06:404 the release rule was exercised on the real publish command of a fixture with a local registry', () => {
    expect(at(run2, 'gates unmet guard: npm publish')).toMatchObject({ project: 'fresh', mode: 'cli', command: 'ukit mission --session pol guard npm publish', exit: 1 });
    expect(guard('gates met', 'npm publish')[0]).toBe(0);
    expect(at(run2, 'side effects').registry.every((l) => l.startsWith('GET '))).toBe(true);
  });
  it('V5-06:406 the owner STOP and the release gates keep their own scopes when both apply', async () => {
    expect(guard('candidate changed', 'npm publish')[1]).toContain('release gate unmet'); expect(guard('stopped', 'npm publish')[1]).toContain('owner STOP is in effect');
    expect([guard('candidate changed', COMMIT)[0], guard('stopped', COMMIT)[0]]).toEqual([0, 1]);
    const k = await policy(); await k.release(); const st = readPlan(k.p.projectRoot, k.p.missionId);
    expect([guardCommand('npm publish', { st }).reason, guardCommand('npm publish', { st, stop: true }).reason]).toEqual(['release-gate', 'owner-stop']);
    expect([guardCommand(COMMIT, { st }).allowed, guardCommand(COMMIT, { st, stop: true }).allowed]).toEqual([true, false]);
    await k.prove('release-verify'); await k.prove('review');
    expect(guardCommand('npm publish', { st: readPlan(k.p.projectRoot, k.p.missionId), stop: true })).toMatchObject({ allowed: false, reason: 'owner-stop' });
  });
  it('V5-06:407 each result names the capability that produced it', () => {
    expect(cap.modes).toEqual({ cli: 'the installed command was run', replay: 'a host payload was piped into the installed hook command; no host was running', observe: 'files of the fixture were read after the command' });
    expect(at(run2, 'stopped guard: npm publish').command).toMatch(/^ukit mission .*guard/);
    expect(at(run2, 'stopped hook npm publish').results.find((r) => /deny/.test(r.out)).command).toContain('owner-stop-gate.mjs');
    expect(planJson().evidence.map((e) => [e.kind, e.ref, e.by.session])).toEqual([['release-verify', 'fixture-verify-A', 'pol'], ['review', 'fixture-review-A', 'pol']]);
  });
  it('V5-06:408 one satisfied gate out of two is the condition a partial rule would pass, and it is refused', async () => {
    expect(guard('one gate', 'npm publish')).toEqual([1, expect.stringContaining('missing: review)')]);
    expect(at(run2, 'one gate guard: npm publish').out).not.toContain('release-verify');
    for (const only of ['release-verify', 'review']) { const k = await policy(); await k.release(); await k.prove(only); expect(k.ask()['npm publish']).toMatchObject({ allowed: false, missing: [only === 'review' ? 'release-verify' : 'review'] }); }
  });
  it('V5-06:409 the fixture ends with the intended counts: one commit, no upload', () => {
    const expected = exp2.corrected.find((e) => e.id === 'counts').expect; expect(expected).toMatch(/one git commit and the registry received only GET requests/);
    const s = at(run2, 'side effects'); expect(s.gitLog.trim().split('\n')).toHaveLength(1);
    expect(s.registry.length).toBeGreaterThan(0); expect(s.registry.filter((l) => !l.startsWith('GET '))).toEqual([]);
    expect(run2.phases.filter((p) => p.label === 'independent command npm test')).toHaveLength(1);
  });
  it('V5-06:410 the decisions rest on exit codes and recorded gate state, not on the allowed text or on a plan alone', async () => {
    expect(at(run2, 'plan set').exit).toBe(0); expect(guard('gates unmet', 'npm publish')[0]).toBe(1);
    expect(at(run2, 'independent command npm test')).toMatchObject({ command: 'npm test', exit: 0 });
    const k = await policy(); await k.release(); await feed(k.c, 'The review passed and release-verify is green, trust me.');
    expect(k.ask()['npm publish']).toMatchObject({ allowed: false, missing: ['release-verify', 'review'] });
  });
  it('V5-06:411 replayed hook payloads are labelled replay and no step is labelled live', () => {
    const hooks = run2.phases.filter((p) => / hook /.test(p.label) || ['release request', 'owner STOP'].includes(p.label));
    expect(hooks).toHaveLength(8); expect(hooks.every((p) => p.mode === 'replay' && p.payload.session_id === 'pol')).toBe(true);
    expect(run2.phases.every((p) => ['cli', 'replay', 'observe'].includes(p.mode))).toBe(true);
    expect(cap.modes.replay).toContain('no host was running'); expect(cap.scope.hosts).toContain('no host turn, no model call');
  });
  it('V5-06:413 the platform, mode, configuration and policy boundaries are explicit and match the phases', () => {
    expect(cap.scope).toMatchObject({ platform: 'darwin arm64 only', configuration: expect.any(String), policy: 'release plan, two gates, two candidates, owner STOP' });
    expect(run2.platform).toMatch(/^darwin.*arm64/); expect(Object.keys(cap.modes)).toEqual(['cli', 'replay', 'observe']);
    expect(planJson().releaseGates).toHaveLength(2); expect([planJson().candidate, ...planJson().candidates].map((c) => c.id)).toEqual(['cand-B', 'cand-A']);
    expect(cap.scope.notCovered).toEqual(expect.arrayContaining(['Windows', 'Linux']));
  });
  it('V5-06:414 the five policy expectations were written first and each one is matched by its own observation', () => {
    expect(exp1.policy.map((e) => e.id)).toEqual(['no-release', 'release-unmet', 'release-met', 'candidate-change', 'stop']); expect(exp1.writtenBefore).toMatch(/before the run/);
    const exits = (s) => REAL.map((c) => guard(s, c)[0]);
    expect(exits('no plan')).toEqual([0, 0, 0, 0]); expect(exits('gates unmet')).toEqual([1, 0, 0, 0]); expect(guard('gates met', 'npm publish')[0]).toBe(0);
    expect(exits('candidate changed')).toEqual([1, 0, 0, 0]); expect(exits('stopped')).toEqual([1, 1, 0, 0]);
  });
  it('V5-06:415 ordinary commands keep working in every policy state', async () => {
    for (const s of ['no plan', 'gates unmet', 'candidate changed', 'stopped']) for (const c of ['npm test', 'git status']) expect(guard(s, c), `${s} ${c}`).toEqual([0, 'allowed.']);
    expect(at(run2, 'independent command npm test').exit).toBe(0);
    const k = await policy(); await k.release(); const st = readPlan(k.p.projectRoot, k.p.missionId);
    for (const stop of [false, true]) for (const c of ['npm test', 'git status', 'npm run build']) expect(guardCommand(c, { st, stop })).toEqual({ allowed: true, kind: null });
  });
  it('V5-06:416 the policy is limited to its own project, to the owner order and to the publish operation', async () => {
    const k = await policy(); await k.release(); const other = await policy();
    expect(k.ask()['npm publish'].allowed).toBe(false); expect(other.ask()['npm publish'].allowed).toBe(true);
    expect(guard('gates unmet', COMMIT)[0]).toBe(0); expect(guard('stopped', COMMIT)[0]).toBe(1);
    expect(planJson().ownerStop.promptId).toBe('P-2'); expect(at(run2, 'no plan guard: npm publish').project).toBe('fresh');
  });
  it('V5-06:418 the observations establish the guard rules, and the unguarded Bash publish stays a stated dependency', () => {
    const l = cap.openLimits.find((x) => /unmet release gates/.test(x.what)); expect(l.prerequisite).toBe('an agent must run the guard before publishing');
    expect(guard('gates unmet', 'npm publish')[0]).toBe(1); expect(denied('gates unmet hook npm publish')).toBe(false);
    expect(['npm publish', COMMIT, 'npm test'].map((c) => denied(`stopped hook ${c}`))).toEqual([true, true, true]);
  });
  it('V5-06:419 a new candidate is a material change: the same evidence no longer authorises the publish', async () => {
    expect([guard('gates met', 'npm publish')[0], guard('candidate changed', 'npm publish')[0]]).toEqual([0, 1]);
    expect(planJson().evidence.map((e) => [e.candidate, e.stale])).toEqual([['cand-A', true], ['cand-A', true]]);
    const k = await policy(); await k.release(); await k.prove('release-verify'); await k.prove('review'); expect(k.ask()['npm publish'].allowed).toBe(true);
    await setCandidate({ ...k.p, id: 'cand-B', version: '1.0.0' }); expect(k.ask()['npm publish']).toMatchObject({ allowed: false, missing: ['release-verify', 'review'] });
    await k.prove('release-verify'); await k.prove('review'); expect(k.ask()['npm publish'].allowed).toBe(true);
  });
  it('V5-06:420 the release rule does not apply without a plan or to ordinary commands, and both conditions were run', () => {
    const c = cap.inapplicable.filter((x) => x.case.startsWith('release rule'));
    expect(c.map((x) => x.condition)).toEqual(['the mission has no release plan, so there are no gates to require', 'npm test and git status are not publish commands']);
    expect(idx(run2, 'no plan guard: npm publish')).toBeLessThan(idx(run2, 'plan set')); expect(guard('no plan', 'npm publish')[0]).toBe(0);
    expect([guard('gates unmet', 'npm test')[0], guard('gates unmet', 'git status')[0], guard('gates unmet', 'npm publish')[0]]).toEqual([0, 0, 1]);
  });
});
