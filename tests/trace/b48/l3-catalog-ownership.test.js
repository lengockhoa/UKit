// @test-size heavy
// V5-06 catalog and source ownership on an installed project: where each file comes from, who keeps it, and what it changes in routing.
// CAPTURE: v5-b48-l3-catalog-installed.json (the packed candidate over a 5.2.63 project, harness-written hook payloads); LIVE: v5-b48-l3-catalog-live.json (real claude -p sessions).
// DRIVE: the same scenario with this checkout's CLI (_l3-catalog-drive.js). Cases: 25.
import crypto from 'node:crypto';
import { beforeAll, describe, expect, it } from 'vitest';
import { load } from './_l3-drive.js';
import { CARGO, PLAYBOOK, SKILL, drive } from './_l3-catalog-drive.js';

const cap = load('catalog-installed'); const live = load('catalog-live'); const C = cap.run; let D; const arms = () => [['drive', D], ['capture', C]];
const st = (d, l) => { const s = d.steps.find((x) => x.label === l); if (!s) throw new Error(`no step ${l}`); return s; };
const ix = (d, l) => d.steps.findIndex((x) => x.label === l); const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
const each = (f) => { for (const [n, d] of arms()) f(d, n); }; const zeros = (x) => [x].flat().every((e) => e === 0);
const outcome = (d, l, id) => st(d, l).report.audit.find((a) => a.id === id)?.outcome;
const cat = { skill: 'ledger-marker', managed: 'code-review' };
beforeAll(() => { D = drive({ cargoBin: CARGO }); }, 240000);

describe('b48 lane 3: catalog and source ownership in an installed project', () => {
  it('V5-06:041 a managed template, project guidance and an installed Skill each have their own source and their own visible effect', () => {
    each((d) => {
      // Managed template: the bytes on disk are the packaged bytes and the route names it. Project guidance: the owner's steps are injected. Installed Skill of the owner: no manifest entry, yet named.
      expect(d.owned.codeReview).toMatchObject({ item: 'code-review-skill' }); expect(d.owned.codeReview.disk).toBe(d.owned.codeReview.src); expect(st(d, 'B').out).toContain('.claude/skills/code-review/SKILL.md');
      expect(d.after.section).toBe(true); expect(st(d, 'R').out).toMatch(/PREREQ-7: run the failing check first/); expect(st(d, 'without owner playbook').out).not.toContain('PREREQ-7');
      expect(d.owned.listsOwner).toEqual([]); expect(st(d, 'A').state.skills).toContain(cat.skill); expect(st(d, 'A').out).toContain('.claude/skills/ledger-marker/SKILL.md'); expect(st(d, 'B').state.skills).not.toContain(cat.skill);
    });
  });
  it('V5-06:044 every installed file is traced to its manifest entry, and an update names the entry behind each file it writes', () => {
    each((d) => {
      const o = d.owned; expect(o.files).toBeGreaterThan(400); expect(o.paths).toBe(o.files); expect(o.noItem).toEqual(['.claude/ukit/native/ukit-native', '.claude/ukit/native/manifest.json']);
      expect(o.exact + o.composed.length + o.noSource.length).toBe(o.files); expect(o.exact).toBeGreaterThan(o.files * 0.95); for (const [, how] of o.composed) expect(how).toMatch(/overwrite|managed_template|merge_env|skip/);
      expect(st(d, 'diff').out).toContain('- [update] code-review-skill -> .claude/skills/code-review/SKILL.md'); const n = (w) => (st(d, 'diff').out.match(new RegExp(`^- \\[${w}\\] \\S+ -> `, 'gm')) || []).length; const said = /create=(\d+), update=(\d+)/.exec(st(d, 'diff').out); expect([n('create'), n('update')]).toEqual([Number(said[1]), Number(said[2])]);
      expect(d.ownedAgain).toEqual(o);
    });
    expect(C.owned.version).toBe(cap.candidate.version); expect(C.priorVersion).toBe(cap.predecessor.version); expect(Number(/update=(\d+)/.exec(st(C, 'update').out)[1])).toBeGreaterThan(20);
  });
  it('V5-06:053 the router is the producer of the ownership evidence, and the audit row and the counters point back to its record', () => {
    each((d) => {
      for (const l of ['A', 'B']) { const s = st(d, l).state; expect(s.source).toBe('skill-router'); const row = d.auditAB.find((a) => a.requestKey === s.requestKey); expect(row).toMatchObject({ source: s.source, taskInstanceId: s.taskInstanceId, skillIds: s.skills }); }
      expect(d.accuracy.skills[cat.skill]).toMatchObject({ triggers: d.auditAB.filter((a) => a.skillIds?.includes(cat.skill)).length, joined: 1 }); expect(d.accuracy.auditRowsScanned).toBe(d.auditAB.length);
    });
  });
  it('V5-06:054 a later process continues from what the earlier one recorded', () => {
    each((d) => {
      // No process is shared: every step below is its own command. The repair knows the exact bytes from the record, not from the run that wrote them.
      expect(st(d, 'update again').out).toContain('Already up to date.'); expect(st(d, 'diff without skill').out).toMatch(/create=1, update=0/); expect(st(d, 'diff without skill').out).toContain('- [create] code-review-skill -> .claude/skills/code-review/SKILL.md');
      expect(d.ownedEnd.codeReview).toEqual(d.owned.codeReview); expect(st(d, 'repaired').state.skills).toEqual([cat.managed]); expect(st(d, 'R after repair').report.audit).toEqual(st(d, 'R final').report.audit);
    });
  });
  it('V5-06:055 a managed Skill is ready only when its file is there, its policy entry is active and no STOP stands', () => {
    each((d) => {
      const ready = (l) => { const s = st(d, l).state; return s.skills.includes(cat.managed) && Boolean(s.policy?.activeSkillIds.includes(cat.managed)); };
      expect(ready('B')).toBe(true); expect(st(d, 'no skill').state.prompt).toBe(st(d, 'B').state.prompt); expect(ready('no skill')).toBe(false); expect(ready('repaired')).toBe(true);
      expect(st(d, 'A').state.skills).not.toEqual([]); expect(st(d, 'stop').state).toMatchObject({ source: 'skill-router-owner-control', skills: [], mode: null });
    });
  });
  it('V5-06:057 a lost Skill file, a broken router state and a replaced edit each have an exact way back', () => {
    each((d) => {
      expect(zeros(st(d, 'no skill').exit)).toBe(true); expect(st(d, 'repair').out).toMatch(/create=1, update=0/); expect(d.ownedEnd.codeReview.disk).toBe(d.owned.codeReview.disk);
      expect(zeros(st(d, 'state lost').exit)).toBe(true); expect(st(d, 'state lost').state).toMatchObject({ requestKey: st(d, 'repaired').state.requestKey, skills: [cat.managed] });
      expect(d.before.managedEdit).toBe(true); expect(d.after.managedEdit).toBe(false); expect(d.backup).toMatch(/backups\/\.claude\/skills\/code-review\/SKILL\.md\.\d+(?:\.edited)?\.bak$/); expect(st(d, 'update').out).toMatch(/Replaced managed file\(s\) you edited[^\n]*code-review\/SKILL\.md[^\n]*restore by copying the \.bak back/);
    });
  });
  it('V5-06:058 supported and unsupported router input keeps its exit code and its answer', () => {
    each((d) => {
      expect(st(d, 'router without prompt')).toMatchObject({ exit: 1 }); expect(st(d, 'router without prompt').out).toMatch(/^Usage: node .*route-task\.mjs "<prompt>"/); expect(st(d, 'router unknown adapter').exit).toBe(0); expect(st(d, 'router unknown adapter').out).toMatch(/^skills: debugging-toolkit/m);
      for (const l of ['A', 'B', 'C', 'R', 'no skill', 'state lost', 'stop']) expect(zeros(st(d, l).exit)).toBe(true);
    });
  });
  it('V5-06:060 routed and dispatched work stays with the session that started it', () => {
    each((d) => {
      const ids = ['A', 'B', 'C', 'R', 'repaired', 'state lost'].map((l) => st(d, l).state); expect(new Set(ids.map((s) => s.taskInstanceId)).size).toBe(ids.length); expect(ids.map((s) => s.sessionId)).toEqual(['A', 'B', 'C', 'R', 'F', 'G']);
      const [wa, wb] = d.dispatches; expect([wa.session, wa.id, wb.session, wb.id]).toEqual(['A', 'wa', 'B', 'wb']); expect(wa.goalId).toMatch(/^G-/); expect(wb.goalId).not.toBe(wa.goalId);
      expect(st(d, 'stop').state.taskInstanceId).toBe(st(d, 'A').state.taskInstanceId);
    });
  });
  it('V5-06:159 requirements, their prompt spans and their files survive a rewrite of the packaged guidance', () => {
    each((d) => {
      const own = (l) => st(d, l).report.audit.map((a) => [a.id, a.promptId]); expect(own('R after repair')).toEqual(own('R final')); expect(own('R final').length).toBeGreaterThanOrEqual(7);
      expect(d.dispatches[0].files).toEqual(['src/calc.js']); expect(d.dispatches[0].anchors.join()).toMatch(/R-\d+ \(P-\d+ 0-51\)/); expect(d.rustDispatches[0].files).toEqual(['native/src/lib.rs']);
    });
    // The requirement that the predecessor recorded before the update keeps its id and its prompt after it.
    expect(ix(C, 'predecessor route')).toBeLessThan(ix(C, 'update')); expect(C.dispatches[0].anchors[0]).toBe('R-3 (P-2 0-51)'); expect(st(C, 'A after worker').report.audit.map((a) => `${a.id} ${a.promptId}`)).toEqual(['R-1 P-1', 'R-2 P-1', 'R-3 P-2', 'R-4 P-2']);
  });
  it('V5-06:160 one record owns the managed copies, a worker adds evidence and cannot change it', () => {
    each((d) => {
      expect(d.ownedAgain.paths).toBe(d.ownedAgain.files); expect(d.ownedAgain).toEqual(d.owned); expect(d.ownedEnd.files).toBe(d.owned.files);
      expect(st(d, 'A after worker').report.requirements.satisfied).toBe(0); expect(st(d, 'A after worker').report.verdict).toBe('not-closable'); expect(ix(d, 'A worker end')).toBeLessThan(ix(d, 'A after worker'));
      expect(st(d, 'A verified').report.requirements.satisfied).toBe(2);
    });
  });
  it('V5-06:161 an ordinary update keeps the owner policy, replaces only the managed copy and says so', () => {
    each((d) => {
      const { managedEdit, ...kept } = d.before; const { managedEdit: now, ...after } = d.after; expect(after).toEqual(kept); expect([managedEdit, now]).toEqual([true, false]);
      expect(kept).toEqual({ skill: sha(SKILL), playbook: sha(PLAYBOOK), agent: expect.any(String), section: true, key: { x: 1 }, laneModel: 'owner-code-model' });
      expect(st(d, 'update').out).toMatch(/Replaced managed file\(s\) you edited, previous content kept in backups/);
    });
    expect(st(C, 'update').command).toBe('ukit install'); expect(C.priorVersion).toBe('5.2.63'); expect(live.runs.up.phases.find((p) => p.label === 'ordinary update')).toMatchObject({ command: 'ukit update', exit: 0 });
  });
  it('V5-06:241 provenance and active callers of the Skill are proved at the level that is claimed', () => {
    // Provenance: the packed file. Active caller, controlled: the installed prompt hook. Active caller, live: a model that opened the same file after the hook named it.
    expect(C.owned.codeReview.src).toBe(C.owned.codeReview.h); expect(C.owned.codeReview.disk).toBe(C.owned.codeReview.h); expect(st(C, 'B').out).toContain('Read skills: .claude/skills/code-review/SKILL.md');
    const s = live.runs.up.phases.find((p) => p.label === 'review').steps; const opened = s.findIndex((x) => x.tool && /skills\/code-review\/SKILL\.md/.test(x.input)); expect(opened).toBeGreaterThanOrEqual(0); expect(s.slice(opened + 1).some((x) => x.tool === 'Bash')).toBe(true);
    expect(cap.observation).toMatch(/no model takes part/); expect(live.scope.adapters.claude).toBe('live'); expect(cap.openLimits.map((x) => x.what).join()).toMatch(/omp or Codex/); expect(new Set(C.audit.map((a) => a.adapter))).toEqual(new Set(['claude']));
  });
  it('V5-06:244 an owner edit that overlaps a managed entry is found before the update and named by it', () => {
    each((d) => { expect(d.before.managedEdit).toBe(true); expect(ix(d, 'diff')).toBeLessThan(ix(d, 'update')); expect(st(d, 'diff').out).toContain('- [update] code-review-skill -> .claude/skills/code-review/SKILL.md'); expect(d.backup).toContain('code-review/SKILL.md'); });
    // Without the edit the same command proposes nothing for the entry.
    expect(st(D, 'update again').out).toContain('Already up to date.'); expect(st(D, 'diff without skill').out).not.toContain('[update]');
  });
  it('V5-06:245 installed paths show who owns them: replaced, untouched or composed', () => {
    each((d) => {
      expect(d.owned.codeReview.how).toBe('overwrite_with_backup'); expect(d.after.managedEdit).toBe(false);
      expect(d.owned.listsOwner).toEqual([]); for (const k of ['skill', 'playbook', 'agent']) expect(d.after[k]).toBe(d.before[k]);
      const how = Object.fromEntries(d.owned.composed); expect(how['CLAUDE.md']).toBe('managed_template'); expect(d.after.section).toBe(true); expect(how['.claude/settings.json']).toBe('merge_env_overwrite_with_backup'); expect(d.after.key).toEqual({ x: 1 });
    });
  });
  it('V5-06:246 the active rules are reached by the callers of a real task life: prompt, dispatch, Stop, verify and owner STOP', () => {
    each((d) => {
      expect(st(d, 'A').out).toContain('additionalContext'); expect(d.dispatches[0].id).toBe('wa'); expect(st(d, 'A stop').out).toMatch(/lack verified acceptance evidence/); expect(st(d, 'A verify').out).toMatch(/verified AC-/);
      expect(st(d, 'stopped worker').out).toMatch(/"permissionDecision":"deny"[^}]*Owner STOP is in effect/); expect(st(d, 'stopped intent')).toMatchObject({ exit: 1 });
    });
    const dev = live.runs.up.phases.find((p) => p.label === 'dev').steps; expect(dev.some((x) => x.tool && /playbooks\/bug-fix\.md/.test(x.input))).toBe(true); const kinds = new Set(live.runs.up.events.map((e) => e.kind)); for (const k of ['prompt', 'playbook.injected', 'req.add', 'ac.update', 'cli.command']) expect([...kinds]).toContain(k);
  });
  it('V5-06:247 the gap where guidance was reachable only on paper is recorded with the step that shows it', () => {
    const [g] = cap.foundGaps; const before = st(C, g.step); const after = st(C, g.repairedAt); expect(C.before.skill).toBe(sha(SKILL)); expect(before.state.prompt).toBe(after.state.prompt);
    expect(before.state.skills).not.toContain(g.missing); expect(before.out).not.toContain(g.missing); expect(after.state.skills).toContain(g.missing); expect(st(D, 'A').state.skills).toContain(g.missing);
  });
  it('V5-06:249 mutation, failure injection and recovery stay inside the disposable project', () => {
    each((d) => {
      for (const s of d.steps) expect(s.command).not.toMatch(/\/Users\/|\/home\//); expect(st(d, 'update').out).toContain('<work>/'); expect(st(d, 'update').out).not.toMatch(/\/Users\/[^<\s]+\/\.(ukit|agents|codex)/);
      expect(ix(d, 'no skill')).toBeLessThan(ix(d, 'repair')); expect(st(d, 'no skill').state.skills).toEqual([]); expect(st(d, 'repaired').state.skills).toEqual([cat.managed]); expect(st(d, 'state lost').state.skills).toEqual([cat.managed]);
    });
  });
  it('V5-06:250 what was not observed is listed with what it needs, and no result claims it', () => {
    for (const l of [...cap.openLimits, ...live.openLimits]) { expect(l.what.length).toBeGreaterThan(20); expect(l.prerequisite.length).toBeGreaterThan(10); }
    const what = cap.openLimits.map((l) => l.what).join('\n'); expect(what).toMatch(/omp or Codex/); expect(what).toMatch(/Windows and Linux/); expect(what).toMatch(/master prompt/);
    // The limits agree with the data: only this adapter and this platform appear in it.
    expect([...new Set(C.audit.map((a) => a.adapter))]).toEqual(['claude']); expect(C.rustRuns.every((r) => r.env.platform === 'darwin')).toBe(true); expect(cap.platform).toMatch(/^darwin/); expect(cap).not.toHaveProperty('hostVersion');
  });
  it('V5-06:252 ownership is still correct after the update and after a second one', () => {
    for (const l of ['update', 'update again', 'repair']) expect(st(C, l).exit).toBe(0); expect(C.owned.version).toBe('5.2.84'); expect(C.ownedAgain).toEqual(C.owned);
    const { playbook, managedEdit, ...kept } = C.before; const { playbook: gone, managedEdit: m, ...end } = C.end; expect(end).toEqual(kept); expect(gone).toBeNull(); expect(playbook).toBe(sha(PLAYBOOK)); expect([managedEdit, m]).toEqual([true, false]);
    // The task that began before the update is still the task after it.
    expect(st(C, 'A verified').report.audit.filter((a) => a.outcome === 'satisfied').map((a) => a.promptId)).toEqual(['P-2', 'P-2']);
  });
  it('V5-06:253 the candidate, the environment, each input and each terminal result are in the capture', () => {
    expect(cap.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(cap.candidate.sha256).toMatch(/^[0-9a-f]{64}$/); expect(cap.candidate.exit).toBe(0); expect(cap.predecessor.sha256).not.toBe(cap.candidate.sha256); expect(C.pkgVersion).toBe(cap.candidate.version);
    expect(cap.platform).toMatch(/^\w+ [\d.]+ \w+$/); expect(cap.node).toMatch(/^v\d+/); expect(cap.cargo).toMatch(/^cargo \d/); expect(Date.parse(cap.endedAt)).toBeGreaterThan(Date.parse(cap.startedAt));
    for (const s of C.steps) { expect(s.command.length).toBeGreaterThan(3); expect([s.exit].flat().every((e) => Number.isInteger(e) || e === 'denied')).toBe(true); expect(typeof s.out).toBe('string'); }
    expect(C.steps.map((s) => s.label)).toEqual(['predecessor install', 'predecessor route', ...D.steps.map((s) => s.label).slice(1)]);
  });
  it('V5-06:255 the callers of the changed file are named and checked before its requirements are accepted', () => {
    each((d) => {
      expect(st(d, 'A edit').out).toMatch(/\[UKit edit-graph\] src\/calc\.js\\ncallers: test\.js/); expect(outcome(d, 'A after worker', st(d, 'A after worker').report.audit.at(-1).id)).toBe('unverified');
      expect(st(d, 'A verify').command).toMatch(/verify all test npm test --run --files src\/calc\.js/); expect(st(d, 'A verify').exit).toBe(0); expect(outcome(d, 'A verified', st(d, 'A verified').report.audit.at(-1).id)).toBe('satisfied'); expect(ix(d, 'A edit')).toBeLessThan(ix(d, 'A verify'));
    });
  });
  it('V5-06:256 one condition is true for the finished behaviour and false for each half of it', () => {
    // Complete: the owner's Skill is untouched, is not claimed by the installer, and is named by the route that covers it.
    const complete = (d, l, skill) => { const own = skill === cat.skill; return st(d, l).state.skills.includes(skill) && st(d, l).out.includes(`.claude/skills/${skill}/SKILL.md`) && (own ? d.before.skill === sha(SKILL) && !d.owned.listsOwner.length : d.owned.codeReview.disk === d.owned.codeReview.src); };
    expect(complete(D, 'A', cat.skill)).toBe(true); expect(complete(C, 'A', cat.skill)).toBe(true); expect(complete(C, 'predecessor route', cat.skill)).toBe(false);
    for (const d of [D, C]) { expect(complete(d, 'B', cat.managed)).toBe(true); expect(complete(d, 'no skill', cat.managed)).toBe(false); expect(complete(d, 'repaired', cat.managed)).toBe(true); }
  });
  it('V5-06:257 the intended number of writes, dispatches and audit rows is the number that is seen', () => {
    each((d) => {
      const nums = (l) => /create=(\d+), update=(\d+)/.exec(st(d, l).out)?.slice(1).map(Number) ?? [0, 0]; expect(nums('update')).toEqual(nums('diff')); expect(nums('update again')).toEqual([0, 0]); expect(nums('repair')).toEqual([1, 0]);
      expect(d.stopDispatches).toEqual(['wa', 'wb', 'wr', 'wr2', 'wu', 'wz', 'ws']); const keys = d.auditAB.map((a) => a.requestKey); expect(new Set(keys).size).toBe(keys.length);
      expect(d.accuracy.skills[cat.managed].triggers).toBe(1); expect(d.accuracyLater.skills[cat.managed].triggers).toBe(new Set(d.audit.filter((a) => a.skillIds?.includes(cat.managed)).map((a) => a.requestKey)).size);
    });
  });
  it('V5-06:258 a worker that says all is satisfied changes nothing; a command that UKit runs itself does', () => {
    each((d) => {
      expect(st(d, 'A after worker').report.items.length).toBeGreaterThanOrEqual(2); expect(st(d, 'R after worker').report.audit.slice(-2).map((a) => a.outcome)).toEqual(['unverified', 'unverified']);
      for (const r of d.rustRuns) { expect(r).toMatchObject({ status: 'passed', observed: { exitCode: 0, timedOut: false } }); expect(r.observed.sha256).toMatch(/^[0-9a-f]{12}$/); }
      expect(d.rustRuns).toHaveLength(2); expect(st(d, 'R verified').report.audit.slice(-2).map((a) => a.outcome)).toEqual(['satisfied', 'satisfied']); expect(st(d, 'R changed').report.audit.slice(-2).map((a) => a.outcome)).toEqual(['stale', 'stale']);
    });
  });
  it('V5-06:259 the capture says that it is a replay, and the live run is a separate record with a host version', () => {
    expect(cap.observation).toMatch(/^controlled replay/); expect(cap.liveCounterpart).toBe('v5-b48-l3-catalog-live'); expect(cap).not.toHaveProperty('hostVersion'); expect(C.steps.some((s) => /claude -p/.test(s.command))).toBe(false);
    for (const r of Object.values(live.runs)) { expect(r.hostVersion).toMatch(/Claude Code/); for (const p of r.phases) expect(p.mode).toBe(/^claude -p/.test(p.command) ? 'live' : 'cli'); expect(r.phases.filter((p) => p.mode === 'live').length).toBe(4); }
    expect(live.modes.live).toMatch(/real claude -p session/);
  });
});
