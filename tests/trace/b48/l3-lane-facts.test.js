// @test-size heavy
// Facts about the installed lane registry, assignment characterization, adapter limits and host surfaces: reused while the files they are about are unchanged, refused after a change, with requirement references and provenance kept. One installed project, its own hooks and CLI. Cases: 9
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BRIDGE, CFG, LANES, LIMITS, OWNED, SETTINGS, WORK, laneFacts } from './_l3-lane-facts.js';

let D; const hit = (label) => Object.keys(D.touched[label]);
const reusedOnce = () => { expect(D.established).toEqual([0, 0, 0, 0, 0]); expect(D.fresh).toEqual({ stale: {}, unverified: [], runs: 5 }); expect(D.reused).toEqual(D.fresh); };
beforeAll(() => { D = laneFacts(); }, 900_000);
afterAll(() => { for (let i = 0; i < 5; i += 1) try { D?.I.clean(); break; } catch { /* a detached helper is still writing */ } });

describe('facts about lanes, characterization, limits and hosts on an installed project', () => {
  it('V5-05:097 a checked fact about the seeded lanes and their ownership is reused without a second run, until a lane or the ownership record changes', () => {
    expect(D.install).toBe(0); reusedOnce();
    expect(D.touched['lane preset file']['R-1']).toEqual([LANES]); expect(D.touched['owner lane']).toEqual({ 'R-1': [CFG] }); expect(D.touched['ownership record']).toEqual({ 'R-1': [OWNED] });
    for (const k of ['lane preset file back', 'owner lane back', 'ownership record back']) expect(D.touched[k]).toEqual({});
  });
  it('V5-05:158 a checked fact about how one assignment is characterized is reused until the characterization changes, and another lane change leaves it alone', () => {
    reusedOnce(); expect(D.touched.characterization['R-2']).toEqual([WORK]); expect(D.touched['characterization back']).toEqual({}); expect(hit('owner lane')).not.toContain('R-2'); expect(hit('capability')).not.toContain('R-2');
  });
  it('V5-05:219 a checked fact about adapter capability and owner permission is reused until either one changes', () => {
    reusedOnce(); expect(D.touched.capability).toEqual({ 'R-3': [LIMITS] }); expect(D.touched.permission['R-3']).toEqual([SETTINGS]); expect([D.touched['capability back'], D.touched['permission back']]).toEqual([{}, {}]); expect(hit('owner lane')).not.toContain('R-3');
  });
  it('V5-05:098 a changed lane registry keeps every requirement, its source text, its task scope and the reference that a worker gets', () => {
    expect(D.reinstall).toBe(0); expect(D.lanesAfter['local-fix'].maxReadPasses).toBe(4); expect(D.lanesAfter['owner-lane']).toEqual({ maxReadPasses: 9 }); expect(D.lanesAfter['map-impact']).toBeTruthy();
    expect(D.refs.before.map((r) => [r.req, r.promptId, r.paths])).toEqual([['R-1', 'P-1', ['src/calc.js']], ['R-2', 'P-2', ['src/calc.js']], ['R-3', 'P-3', ['src/calc.js']]]); expect(D.refs.lanes).toEqual(D.refs.before);
    for (const k of ['before', 'lanes']) { const w = D.workers[k]; expect(w.event).toMatchObject({ taskId: 'T-1', taskRevision: 1, packet: { anchors: ['R-1 (P-1 0-84)'] } }); expect(w.out).toContain(`- R-1 (P-1 0-84): ${D.refs.before[0].text}`); }
  });
  it('V5-05:220 a changed owner permission reroutes or refuses the worker, and its requirement and scope references stay the same', () => {
    expect(D.refs.permission).toEqual(D.refs.before); expect(D.refs.refused).toEqual(D.refs.before); const p = D.workers.permission; const r = D.workers.refused; const anchors = ['R-3 (P-3 0-63)'];
    expect(D.workers.lanes.event.tier).toBe('code'); expect(p.denied).toBe(false); expect(p.event.tier).not.toBe('code'); expect(p.event).toMatchObject({ taskId: 'T-3', packet: { anchors } }); expect(p.out).toContain(`- ${anchors[0]}: ${D.refs.before[2].text}`);
    expect(r.denied).toBe(true); expect(r.out).toContain('No eligible worker route'); expect(r.event).toMatchObject({ taskId: 'T-3', packet: { anchors } });
  });
  it('V5-05:100 the same lane fact checked from three hosts keeps three records, each with its host, source and file versions', () => {
    expect(D.byHost.map((h) => [h.host, h.exit, h.run.producer.engine])).toEqual([['claude-code', 0, 'claude-code'], ['codex', 0, 'codex'], ['omp', 0, 'omp']]);
    expect(D.runsKept.map((r) => r[0]).slice(-3)).toEqual(['claude-code', 'codex', 'omp']);
    const kept = D.byHost.at(-1).ac.evidence; expect(kept.slice(-3).map((e) => e.producer.engine)).toEqual(['claude-code', 'codex', 'omp']);
    for (const e of kept.slice(-3)) { expect(e.reqId).toBe('R-1'); expect(e.candidate.head).toMatch(/^[0-9a-f]{40}$/); expect(Object.keys(e.hashes)).toEqual([LANES, CFG, OWNED]); for (const h of Object.values(e.hashes)) expect(h).toMatch(/^[0-9a-f]{40}$/); }
    // the first record was made before the owner changed the lanes: it still names that version of the registry
    expect(kept[0].hashes[CFG]).not.toBe(kept.at(-1).hashes[CFG]); expect(kept[0].hashes[LANES]).toBe(kept.at(-1).hashes[LANES]);
  });
  it('V5-05:070 each host integration has a named dependency: with it missing the product says which one and how to get it back', () => {
    const h = D.hosts; expect([h.whole.exit, h.whole.failed]).toEqual([0, []]);
    expect([h.claude.exit, h.claude.failed]).toEqual([1, ['Claude settings SessionStart order (project-important.sh first)']]);
    expect([h.omp.exit, h.omp.failed]).toEqual([1, ['omp bridge session_start order (project-important.sh first)', 'safety guard enabled']]);
    expect([h.codex.exit, h.codex.failed]).toEqual([1, ['Codex fallback present (AGENTS.md owner-instructions section)']]);
    for (const k of ['claude', 'omp', 'codex', 'shared']) expect(h[k].remedy, k).toBe(true);
    // Codex: what it can never enforce, and what its advisor needs first
    expect(h.whole.codex).toBe(true); expect(h.alias).toMatch(/Advisor alias: not installed — Codex home .* not found \(run Codex once, then `ukit advisor install`\)/);
  });
  it('V5-05:224 a passed host probe and a passed final check are reused as they are, and refused once the host surface changed', () => {
    reusedOnce(); expect(D.touched['omp bridge']).toEqual({ 'R-4': [BRIDGE] }); expect(D.touched.permission['R-5']).toEqual([SETTINGS]);
    expect(D.oldProbe.exit).toBe(1); expect(D.oldProbe.out).toContain('refused: no passing run'); expect(D.oldProbeState).toEqual({ stale: { 'R-4': [BRIDGE] }, unverified: [], runs: 5 });
    expect(D.newProbe.exit).toBe(0); expect(D.newProbeState).toEqual({ stale: {}, unverified: [], runs: 6 });
  });
  it('V5-02:240 with the installed dispatch module gone the host call still goes through unrecorded, the product names the file, and one install brings the trace back', () => {
    const b = D.broken; expect([b.worker.denied, b.worker.exit, b.worker.event]).toEqual([false, [0, 0], null]); expect(b.diff).toEqual(['- [create] ukit-runtime-scripts -> .claude/ukit/runtime/mission/goal.mjs']);
    expect([b.install, b.same]).toEqual([0, true]); expect(b.after.event).toMatchObject({ toolUseId: 'w6', taskId: 'T-1', packet: { anchors: ['R-1 (P-1 0-84)'] } });
  });
});
