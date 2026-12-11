// @test-size small
// V5-20 wave 10: English working context reaches worker briefs and the exact-excerpt view with fidelity warnings, and the
// role flow is deterministic. Temp dirs only.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, feed, setup, loadGraph } from './_wp3-helpers.js';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { englishBriefAdvisory, englishExcerpts } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { putNormalized } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { selectRoleFlow, renderRoleFlow, sanitizeRoleFlow } from '../../template_project/.claude/ukit/runtime/mission/roleflow.mjs';

afterEach(cleanRoots);
const VI = ['001. Không được đổi tên cột "Tổng tiền" trong bảng.', '002. Phải thêm nút "Xuất CSV".'].join('\n');
const EN_OK = ['001. Must not rename the column "Tổng tiền" in the table.', '002. Must add the button "Xuất CSV".'].join('\n');
const EN_BAD = ['001. Rename the column total amount in the table.', '002. Must add the export button.'].join('\n');
async function mk() {
  const c = await setup();
  const r = await feed(c, VI);
  return { ...c, p: r.prompt };
}

describe('V5-20 English context for worker briefs', () => {
  // V5-20 #121 #331
  it('a worker brief advisory points at the cached English record and names its path', async () => {
    const c = await mk();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN_OK, source: VI });
    const a = englishBriefAdvisory(c.projectRoot, c.missionId);
    expect(a).toMatch(/^\[language\] This subagent brief is Vietnamese; write assignment briefs in English/);
    expect(a).toContain(`Use the cached English representation of ${c.p.promptId}`);
    expect(a).toContain(`normalized/${c.p.textSha256}.json`);
  });

  // V5-20 #121 #368
  it('without a stored record the advisory names the exact reserve then store commands as the prerequisite', async () => {
    const c = await mk();
    const a = englishBriefAdvisory(c.projectRoot, c.missionId);
    expect(a).toContain(`No English note is stored for ${c.p.promptId}: read the original Vietnamese requirement directly (do not translate it first)`);
    expect(a).not.toContain('normalize');
    expect(a).not.toContain('cached English representation');
  });

  // V5-20 #128 #130
  it('the excerpt carries the English lines of the covered requirement next to its id and prompt', async () => {
    const c = await mk();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN_OK, source: VI });
    const g = await loadGraph(c);
    const task = Object.values(g.state.tasks)[0];
    const out = englishExcerpts(c.projectRoot, c.missionId, g, task);
    expect(out).toMatch(/^\[language\] T-1 English working representation/);
    expect(out).toContain('(P-1 English): 002. Must add the button "Xuất CSV".');
    expect(out).not.toContain('!');
  });

  // V5-20 #490 #113
  it('an English view that lost an exact literal is flagged and the original excerpt wins', async () => {
    const c = await mk();
    putNormalized({ projectRoot: c.projectRoot, missionId: c.missionId, sha: c.p.textSha256, english: EN_BAD, source: VI });
    const g = await loadGraph(c);
    const out = englishExcerpts(c.projectRoot, c.missionId, g, Object.values(g.state.tasks)[0]);
    expect(out).toMatch(/! R-2 English view lost literal\(s\) Xuất CSV.* — the original excerpt above wins/);
  });

  // V5-20 #121
  it('no excerpt is produced for an English prompt or a task without a stored representation', async () => {
    const c = await setup();
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'Add a CSV export button.' });
    const g = await loadGraph(c);
    expect(englishExcerpts(c.projectRoot, c.missionId, g, Object.values(g.state.tasks)[0] || { id: 'T-1', reqIds: [] })).toBe('');
    expect(englishExcerpts(c.projectRoot, c.missionId, g, null)).toBe('');
  });
});

describe('V5-20 role flow is deterministic across roles', () => {
  // V5-20 #121 #132
  it('the same signals always give the same flow and a trivial task skips every role except implement', () => {
    const s = { newBehavior: true, testsChanged: true };
    expect(selectRoleFlow(s)).toEqual(selectRoleFlow(s));
    const t = selectRoleFlow({ trivial: true });
    expect(t.order).toEqual(['Implement']);
    expect(t.flow.filter((f) => f.status === 'skip').map((f) => f.reason)).toEqual(['trivial task', 'trivial task', 'trivial task: Director verifies directly']);
  });

  // V5-20 #121
  it('QC runs after every other role and always targets the integrated candidate', () => {
    const f = selectRoleFlow({ ambiguous: true, testsChanged: true });
    expect(f.order).toEqual(['BA', 'Implement', 'Tester', 'QC']);
    expect(f.flow.find((x) => x.role === 'QC')).toMatchObject({ target: 'integrated-candidate', after: ['BA', 'Implement', 'Tester'] });
    expect(f.director).toMatchObject({ role: 'Director', integratesBefore: 'QC' });
  });

  // V5-20 #121
  it('tdd puts the tester before implement and records why the order moved', () => {
    const f = selectRoleFlow({ newBehavior: true, testsChanged: true, tdd: true });
    expect(f.order).toEqual(['BA', 'Tester', 'Implement', 'QC']);
    expect(f.flow.find((x) => x.role === 'Implement')).toMatchObject({ after: ['BA', 'Tester'], reordered: 'tdd: implements against the Tester output' });
  });

  // V5-20 #128
  it('an owner requested role is kept even under a worker cap and the cap drops others first', () => {
    const f = selectRoleFlow({ ambiguous: true, testsChanged: true, maxWorkers: 2, requestedRoles: ['qc'] });
    expect(f.order).toContain('QC');
    expect(f.order).toContain('Implement');
    expect(f.order).toHaveLength(2);
    expect(f.flow.find((x) => x.role === 'BA')).toMatchObject({ status: 'skip', reason: 'root worker cap' });
  });

  // V5-20 #140
  it('a persisted flow is re-validated and an invalid one is rejected rather than trusted', () => {
    expect(sanitizeRoleFlow(null)).toBeNull();
    expect(sanitizeRoleFlow({ flow: 'x' })).toBeNull();
    const dirty = { flow: [{ role: 'Hacker', status: 'run' }, { role: 'QC', status: 'run', order: 1, reason: 'x'.repeat(500), after: ['Nope'] }] };
    const s = sanitizeRoleFlow(dirty);
    expect(s.flow).toHaveLength(1);
    expect(s.flow[0].reason).toHaveLength(120);
    expect(s.flow[0].after).toEqual([]);
  });

  // V5-20 #132
  it('the rendered line is compact and names skipped roles with their reason', () => {
    const line = renderRoleFlow(selectRoleFlow({ trivial: true }));
    expect(line).toMatch(/^- roles: Director integrates; Implement; skipped: BA \(trivial task\)/);
    expect(line.length).toBeLessThanOrEqual(300);
    expect(renderRoleFlow({ flow: [] })).toBe('');
  });
});
