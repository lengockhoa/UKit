// b48 lane 5, V5-01: a long owner master goes through the installed /ukit:sol-review command of the packed package. The
// expectations are EXPECTED in l5-admission-drive.js, written before the first step runs; the facts come from the hooks and
// commands the installed settings name.
import { beforeAll, describe, expect, it } from 'vitest';
import { APPENDIX, MASTER, sha } from './l5-admission.js';
import { EXPECTED, PROMPT, driveIntake } from './l5-admission-drive.js';
import { mkBase, packPrefix } from './l5-installed.js';

let f; let version; const want = EXPECTED.requirements;
beforeAll(() => { const base = mkBase('adm-in'); const prefix = packPrefix(base); version = prefix.version; f = driveIntake(base, prefix); }, 600_000);

describe('V5-01 installed admission of an owner master', () => {
  it('V5-01:001 V5-01:041 V5-01:049 the installed command admits every requirement of the master before any work starts', () => {
    expect([f.caller.version, f.caller.packaged, f.caller.command]).toEqual([`ukit ${version}`, version, true]);
    expect(f.caller.expansion.some((c) => c.includes('sol-review-gate.mjs'))).toBe(true); expect(f.caller.submit.some((c) => c.includes('mission-capture.mjs'))).toBe(true);
    expect(f.start.blocked).toEqual([]); expect(f.start.text).toContain('[ukit sol-review ACTIVE'); expect(f.solGoal).toBe(true);
    expect(MASTER.length).toBeGreaterThan(12_000); expect(f.reqs.map((r) => r.text)).toEqual(want); expect(new Set(f.reqs.map((r) => r.promptId))).toEqual(new Set(['P-1']));
    expect(f.kinds[0]).toBe('prompt'); expect(new Set(f.kinds)).toEqual(new Set(['prompt', 'ws.add', 'req.add', 'task.add', 'ac.add'])); // no dispatch, no edit, no evidence yet
    expect(Object.keys(f.first).sort()).toEqual(['data', 'engine', 'hostTs', 'id', 'kind', 'missionId', 'ref', 'seq', 'sessionKey', 'ts', 'v']);
  });

  it('V5-01:061 V5-01:079 V5-01:080 V5-01:276 the stored master carries its source reference, hash, session and host, and other processes read the same bytes', () => {
    const hash = sha(PROMPT); expect(f.first).toMatchObject({ kind: 'prompt', sessionKey: 'owner-1', engine: 'claude', missionId: f.mission, ref: { promptId: 'P-1' }, data: { origin: 'user', textSha256: hash } });
    expect(f.record).toMatchObject({ promptId: 'P-1', missionId: f.mission, sessionKey: 'owner-1', engine: 'claude', textSha256: hash, truncated: false, redactions: [], origin: 'user', ownerStop: false });
    for (const r of [f.raw.same, f.raw.process, f.raw.fresh]) expect([r.exit, r.sha]).toEqual([0, hash]);
    expect(f.closure).toMatchObject({ exit: 1, verdict: 'not-closable', missionId: f.mission });
  });

  it('V5-01:053 the diagnostic of the admitted prompt points at the one journal record its session produced', () => {
    const d = JSON.parse(f.promptDetail); expect(f.record).toMatchObject({ promptId: 'P-1', sessionKey: 'owner-1', engine: 'claude' });
    expect(d).toMatchObject({ id: f.record.promptId, origin: f.record.origin, observed: { boundary: 'mission-capture', engine: f.record.engine, receivedSha256: f.record.textSha256 } }); expect(d.requirements.map((r) => r.id ?? r)).toEqual(f.reqs.map((r) => r.id));
  });

  it('V5-01:261 a fresh session retrieves the original by its identity; an altered copy is named as altered and not passed off as the original', () => {
    expect(f.raw.fresh).toMatchObject({ exit: 0, sha: sha(PROMPT), mission: f.mission });
    expect(f.tampered.file).toBe('journal.jsonl'); expect(f.tampered.exit).toBe(1); expect(f.tampered.sha).not.toBe(sha(PROMPT)); expect(f.tampered.note).toContain('no longer matches the hash taken when it was captured');
    expect(f.repaired).toMatchObject({ exit: 0, sha: sha(PROMPT) });
  });

  it('V5-01:293 V5-01:294 restore, detail, recall and close-check show each requirement, its criterion and the restriction that needs none', () => {
    for (const r of f.reqs) expect(f.restore.out).toContain(`- ${r.id} (P-1) [active] ${r.text}`);
    const a1 = f.reqs.at(-1); const no = f.reqs.find((r) => r.text === EXPECTED.restriction); expect(a1.text).toBe(EXPECTED.appendix); expect(no.kind).toBe('prohibition');
    const detail = JSON.parse(f.detail.stdout); expect(detail).toMatchObject({ id: a1.id, promptId: 'P-1', status: 'active' }); expect(PROMPT.slice(detail.span.start, detail.span.end)).toBe(EXPECTED.appendix); expect(detail.tasks).toHaveLength(1);
    expect(JSON.parse(f.recall.stdout).map((x) => x.id)).toContain(a1.id);
    const work = f.reqs.filter((r) => r !== no); expect(Object.values(f.acs).map((a) => a.req)).toEqual(work.map((r) => r.id)); // one criterion each, none for the restriction
    for (const r of work) expect(f.closeText).toContain(`${r.id}: no verified AC evidence`);
    expect(f.closure.requirements).toEqual({ total: work.length, satisfied: 0 }); expect(f.closure.restrictions).toEqual([{ id: no.id, promptId: 'P-1', text: 'Do not publish' }]); expect(f.closeText).toContain(`restriction, no proof of its own: ${no.id} (P-1); its text: ukit mission detail ${no.id}`);
  });

  it('V5-01:102 the admitted master directs the task under the policy that was there before it, and under the owner STOP', () => {
    expect(f.policy.env.exit).toBe(2); expect(f.policy.env.raw).toContain('BLOCKED (sensitive data)'); expect(f.stop.agentHere).toBe(0); expect(f.stop.agentThere).toBeGreaterThan(0); expect(f.stop.there).toContain('REFUSED - owner STOP is in effect');
  });

  it('V5-01:263 the same text given to two owner tasks makes two missions; stopping one leaves the other working', () => {
    expect(f.other.sha).toBe(f.first.data.textSha256); expect(f.other.mission).not.toBe(f.mission); expect(f.stop.foreign).toBe(false);
    expect([f.stop.agentThere > 0, f.stop.agentHere]).toEqual([true, 0]);
  });

  it('V5-01:109 V5-01:110 a master naming a file that is not there keeps that dependency open by name and takes the file in once it exists', () => {
    expect(f.partial.before).toEqual([{ ref: 'docs-in/rules.md', status: 'missing', promptId: 'P-1', by: null }]);
    expect(f.partial.closure.materials).toEqual([{ ref: 'docs-in/rules.md', promptId: 'P-1', reason: 'ENOENT' }]); expect(f.partial.closure.items.join('\n')).toContain('missing material docs-in/rules.md (referenced by P-1');
    expect(f.partial.after).toEqual([{ ref: 'docs-in/rules.md', status: 'available', promptId: 'P-1', by: 'P-3' }]); expect(f.partial.reqs.map((r) => r.text)).toContain('The parser must accept an empty line');
  });

  it('V5-01:114 the missing and the later available file are linked to the journal records of the prompts that named and supplied it', () => {
    const by = (id) => f.partial.journal.find((r) => r.promptId === id); const named = by(f.partial.closure.materials[0].promptId); const supplied = by(f.partial.after[0].by);
    expect(named).toEqual({ promptId: 'P-1', missionId: f.partial.mission, session: 'owner-1', engine: 'claude', sha: sha('/ukit:sol-review Implement the parser as described in the attached appendix docs-in/rules.md and add tests.') }); expect(supplied).toMatchObject({ missionId: f.partial.mission, session: 'owner-1', engine: 'claude', sha: sha('The parser must accept an empty line.\n') });
  });

  it('V5-01:021 V5-01:422 a bare "go on" of a new session orders nothing new, so the appendix rule stays one requirement', () => {
    expect(f.goOn).toEqual({ before: want.length, after: want.length }); expect(f.reqs.filter((r) => APPENDIX.includes(r.text))).toHaveLength(1);
  });
});
