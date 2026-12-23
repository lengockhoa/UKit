// @test-size light
// b48 lane 4: a project installed from the package before the lean change, updated with the package that holds it and then used by real
// Claude Code sessions; the same end state written by a script is the replay. The capture is scripts/e2e/v5-b48-lean-live.mjs, one
// host (Claude Code) and one machine. The live/replay judgement is made again here with the shipped comparison. Cases: 6.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { compareEfficiency } from '../../../template_project/.claude/ukit/runtime/mission/metrics.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const E = JSON.parse(fs.readFileSync(path.join(REPO, 'docs/release/evidence/v5-b48-l4-lean-live.json'), 'utf8'));
const C = E.cleanup; const R = E.replay; const S = C.session; const isAncestor = (sha) => spawnSync('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: REPO }).status === 0;
/** The shipped comparison must refuse to read one as the other: the label comes from the installed command, not from this record. */
function labelledApart() {
  expect([C.metrics.observation, R.metrics.observation]).toEqual(['live', 'replay']); expect(C.metrics.workload).toEqual(R.metrics.workload); expect(C.metrics.workload.hash).toMatch(/^[0-9a-f]{16}$/);
  const now = compareEfficiency(C.metrics, R.metrics); expect(now).toEqual(E.compare.json); expect(now.comparable).toBe(false); expect(now.caveats).toEqual(['observation-differs']); expect(E.compare.text).toContain('NOT a like-for-like comparison');
  expect(compareEfficiency(C.metrics, { ...R.metrics, observation: 'live' }).comparable).toBe(true); // the label alone makes the difference
}

describe('b48 l4: an updated project in real use', () => {
  it('V5-13:441 V5-15:441 V5-15:423 the packages before and after the change were installed, and real sessions finished their work on the updated project', () => {
    expect(E.harnessError).toBeUndefined(); expect(Object.values(E.fence)).toEqual([true, true, true]); for (const c of Object.values(E.commits)) expect(isAncestor(c), c).toBe(true);
    expect(E.packs.old.commit).toBe(E.commits.old); expect(E.packs.candidate.commit).toBe(E.commits.candidate); expect(E.packs.old.sha256).not.toBe(E.packs.candidate.sha256); expect(E.update.exit).toBe(0);
    for (const s of [S, E.small.session]) { expect(s.exit).toBe(0); expect(s.isError).toBe(false); expect(s.hostVersion).toMatch(/^\d+\.\d+\.\d+$/); expect(s.model).toMatch(/^claude-/); expect(s.session).toMatch(/^[0-9a-f-]{36}$/); expect(Date.parse(s.startedAt)).toBeGreaterThan(Date.parse(E.startedAt)); }
    expect(C.after.test.exit).toBe(0); expect(C.close).toMatchObject({ exit: 0, verdict: 'closable', items: [] }); expect(C.close.requirements).toEqual({ total: 5, satisfied: 5 });
  });

  it('V5-13:259 the real use of the duplicate was found before it was removed, and the live record is not a replay', () => {
    expect(C.before.usersOfOld).toEqual(['src/label.js']); const at = (re, name) => S.tools.findIndex((t) => (!name || t.name === name) && re.test(t.input)); const search = at(/grep -rn[^"]*\\"old-price/, 'Bash'); const removal = at(/rm src\/old-price\.js/, 'Bash');
    expect(search).toBeGreaterThanOrEqual(0); expect(S.tools[search].output).toContain('old-price.js'); expect(removal).toBeGreaterThan(search); expect(S.tools.slice(0, search).some((t) => ['Edit', 'Write'].includes(t.name))).toBe(false); labelledApart();
  });

  it('V5-13:388 the update left no stale copy in the project in use, observed before and after a real session', () => {
    expect(E.update.before.retired).toBe(true); expect(E.update.before.againstNew.extra).toEqual(['.claude/ukit/runtime/handoff-queue.mjs']); expect(E.update.before.againstNew.differ.length).toBeGreaterThan(0);
    expect(E.update.after).toMatchObject({ extra: [], differ: [], retired: false }); expect(E.update.after.modules).toBeGreaterThan(200); expect(E.update.ownerSkill).toBe(true); expect(C.staleAfter).toMatchObject({ extra: [], differ: [] }); labelledApart();
  });

  it('V5-13:434 one owner is reused, the duplicate is gone and the answers are the same, live and in the labelled replay', () => {
    expect(C.diff).toEqual([' M src/label.js', ' D src/old-price.js']); for (const x of [C, R]) { expect(x.after.oldPrice).toBe(false); expect(x.after.usersOfOld).toEqual([]); expect(x.after.answers).toBe(C.before.answers); expect(x.after.test.exit).toBe(0); expect(x.after.files['src/label.js']).toContain("from './price.js'"); expect(x.close).toMatchObject({ verdict: 'closable', items: [] }); }
    expect(R.after.files).toEqual(C.after.files); expect(C.after.files['src/price.js']).toBe(C.before.files['src/price.js']); expect(C.observation).toMatch(/^live: a real/); expect(R.observation).toMatch(/^replay: .*no model/); labelledApart();
  });

  it('V5-15:259 the mission bound the real task to its request and to the source it was checked on; the replay has its own source and label', () => {
    expect(C.bound.promptEvents).toBe(1); expect(C.bound.kinds).toEqual(expect.arrayContaining(['prompt', 'req.add', 'ac.add', 'verify.run'])); expect(C.metrics.workload.requirements).toBe(C.close.requirements.total);
    expect(C.runs.length).toBeGreaterThan(0); for (const r of C.runs) { expect(r).toMatchObject({ status: 'passed', command: 'npm test' }); expect(r.candidate.head).toBe(C.head); expect(r.candidate.dirtySha).toMatch(/^[0-9a-f]{12}$/); expect(r.reqs).toHaveLength(5); }
    expect(R.head).not.toBe(C.head); labelledApart();
  });

  it('V5-15:388 a one-word request was finished by a real session with one edit and one look at the result, without a suite, a review or a mission gate', () => {
    const s = E.small.session; expect(E.small.observation).toMatch(/^live: a real/); expect(E.small.diff).toEqual(['src/note.js']); expect(E.small.note).toBe('export const note = () => "note";\n'); expect(s.tools.map((t) => t.name)).toEqual(['Read', 'Edit', 'Bash']);
    expect(s.tools.filter((t) => /npm (run )?test|yarn|close-check|mission verify|sol-review|release:verify/.test(t.input))).toEqual([]); expect(S.tools.some((t) => /npm test/.test(t.input))).toBe(true); // the larger request did run its suite
    expect(E.small.metrics.observation).toBe('live'); labelledApart();
  });
});
