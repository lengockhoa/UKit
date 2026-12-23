// Three memory goals of one installed project, each closed only by a program that asks the memory (gateDrive), beside the
// capture of the same steps on the packed candidate and on 5.2.83. Cases: 32.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CAP, EXP, METHOD, NONE, S, at, changed, gateDrive, json, row, src } from './l4-memory-drive.mjs';
import { sha256 } from '../../../scripts/e2e/lib/update-world.mjs';

let g;
beforeAll(() => { g = gateDrive(); }, 240_000);
afterAll(() => g?.close());
const { identity: I, ownership: O, precedence: P, learn: L, gate: G } = S; const C = P.candidate; const OLD = P.previous;
const open = (x) => expect(x.close.exit).toBe(1); const closed = (x) => expect(x.close.exit).toBe(0);
const last = (x, id) => x.ac[id].evidence.at(-1); const answer = (r) => r.recall.out;
const every = (o, f, k = '') => { if (o && typeof o === 'object') { f(o, k); for (const [n, v] of Object.entries(o)) every(v, f, `${k}.${n}`); } };

describe('a moved project and its copy', () => {
  it('V5-17:066 V5-17:261 the moved project keeps its rule while a copy and a clone of it get nothing', () => {
    expect(I.original.out).toMatch(/Tuesday at nine/); expect(I.moved.recall.out).toBe(I.original.out); expect(I.afterBinding.moved.out).toBe(I.original.out); for (const r of [I.copyBeside.recall, I.clone, I.cloneAfter, I.afterBinding.copy, I.reverse.copyAfterBinding, I.moved.copyRule]) expect(r.out).toBe(NONE);
    expect(I.copyBeside.explain.excluded.byReason).toEqual({ 'no-project-binding': 1 }); expect(g.move.exit).toBe(0); expect(g.copyClaim.exit).toBe(1); expect(g.copyClaim.out).toContain(NONE.trim());
  });
  it('V5-17:269 the claim about the move stays open until a program has seen both sides of it', () => {
    open(g.moveOpen); expect(g.moveOpen.close.out).toMatch(/R-3: no verified AC evidence/); expect(g.moveOpen.ac['AC-3'].status).toBe('unverified'); expect(g.afterCopyClaim.ac['AC-3'].status).toBe('unverified'); expect(g.moveClosed.ac['AC-3'].status).toBe('verified');
  });
  it('V5-17:071 one identity resolution is far below one percent of a recall, so no cache was added for it', () => {
    const q = I.cacheQuestion; expect(q.shareOfRecall).toBeCloseTo(q.resolveMs / q.recallMs.median, 5); expect(q.shareOfRecall).toBeLessThan(0.01); expect(METHOD.choices.find((c) => c.id === 'no identity cache').capture).toBe('identity.cacheQuestion'); expect(src('src/core/memory/projectIdentity.js')).not.toMatch(/new Map\(\)|identityCache/);
  });
});

describe('who may forget what', () => {
  it('V5-17:123 a deletion acts on the one record of the one owner that was named', () => {
    for (const r of [O.forgetUserFromProject, O.purgeUserFromProject]) { expect(r.exit).toBe(1); expect(r.out).toMatch(/not found/); } expect(O.purgeUserNoConfirm.exit).toBe(1); expect(O.purgeUserNoConfirm.out).toMatch(/Refusing to purge user record .*--confirm/); expect(O.userStill.out).toContain(O.userId);
    expect(O.forgetInCopy.exit).toBe(0); expect(O.originStoreSame).toBe(true); expect(O.originRecall.out).toMatch(/billing[\s\S]*exports/); expect(O.after.recall.hits.map((h) => h.id)).toEqual([O.records[1].id]); expect(O.after.search.out).not.toContain(O.records[0].id); expect(O.after.route).not.toMatch(/in billing/); expect(O.after.route).toMatch(/in exports/);
  });
  it('V5-17:247 the store and the index each have one owner, named and seen writing', () => {
    const { primary, index } = METHOD.owners; const m = at(...g.world); const t0 = m.tree(); m.mem('search', 'release train'); const t1 = m.tree(); m.approve('The loading bay closes at noon on Friday'); const t2 = m.tree();
    fs.rmSync(path.join(g.p, index.file)); m.mem('search', 'release train'); expect(fs.existsSync(path.join(g.p, index.file))).toBe(true); expect(changed(t0, t1)).not.toContain(primary.file); expect(changed(t1, t2)).toContain(primary.file); for (const o of [primary, index]) for (const f of o.writtenBy) expect(src(f)).toContain(path.basename(o.file));
  });
});

describe('the newest decision of the owner answers', () => {
  it('V5-17:028 V5-17:034 the published release was asked first and answered with the retired decision', () => {
    expect(OLD.version).toBe('5.2.83'); expect(answer(OLD.before)).toMatch(/cluster-blue/); expect(answer(OLD.noted)).toMatch(/cluster-blue/); expect(answer(OLD.corrected)).toMatch(/cluster-blue/); expect(OLD.corrected.route).toMatch(/cluster-green/); expect(OLD.corrected.route).not.toMatch(/cluster-teal/); expect(METHOD.reproduced).toMatchObject({ on: '5.2.83', capture: 'precedence.previous' });
  });
  it('V5-17:081 the behaviour before and the expected behaviour are both on record, and they differ', () => {
    expect(EXP.precedence.previous5283).toBe('still returns the retired text'); expect(answer(OLD.corrected)).toMatch(/cluster-blue/); expect(EXP.precedence.ownerNote).toMatch(/the note answers, the record it names does not/); expect(answer(C.corrected)).not.toMatch(/cluster-blue/); expect(METHOD.expectations.sha256).toBe(sha256(src(METHOD.expectations.file)));
  });
  it('V5-17:083 V5-17:281 the note of the owner answers in recall, search, explain and route, and only for that project', () => {
    for (const [s, want] of [[C.noted, 'cluster-green'], [C.corrected, 'cluster-teal']]) for (const t of [s.recall.out, s.search.out, s.route, JSON.stringify(s.explain.hits)]) { expect(t).toContain(want); expect(t).not.toContain('cluster-blue'); } expect(C.noted.explain.excluded.superseded[0]).toMatchObject({ id: C.record.id, reason: 'project-note' }); expect(g.redo.exit).toBe(0); const other = path.join(g.base, 'moved/harbor'); expect(at(g.world[0], other).mem('recall', 'which api port').out).toBe(NONE);
  });
  it('V5-17:089 own settings, the owner document and the store survive a second install and the note still answers', () => {
    expect(C.kept).toMatchObject({ maxInjectionTokens: 321, ownerDoc: true, store: true }); expect(C.kept.stillCorrected.out).toMatch(/cluster-teal/); expect(C.reinstall.exit).toBe(0);
  });
  it('V5-17:094 the cost of the new rule was measured beside the published release in interleaved runs', () => {
    const c = P.cost; expect(c.candidate.n).toBe(9); expect(c.previous.n).toBe(9); expect(c.workload).toMatch(/same store and note, 9 interleaved runs/); expect(c.candidate.median).toBeGreaterThanOrEqual(c.previous.min); expect(c.candidate.median).toBeLessThanOrEqual(c.previous.max); expect(METHOD.choices.find((x) => /owner note/.test(x.id)).gain).toMatch(/no speed gain is claimed/);
  });
  it('V5-17:097 a proof whose files did not change is used again without a new run', () => {
    closed(g.freshClosed); closed(g.unrelated); expect(last(g.unrelated, 'AC-1').runBound.ts).toBe(last(g.freshClosed, 'AC-1').runBound.ts);
  });
  it('V5-17:289 a corrective change of the note reopens the proof and the old check no longer passes', () => {
    open(g.stale); expect(g.stale.close.out).toMatch(/stale evidence \(docs\/MEMORY\.md\)/); expect(g.oldCheck.exit).toBe(1); expect(g.redo.exit).toBe(0); closed(g.redone); expect(G.afterChange.close.out).toMatch(/stale evidence/); expect(G.oldRun.exit).toBe(1); expect(G.final.close.exit).toBe(0);
  });
  it('V5-17:292 the claim about the note stays open for a typed sentence and for a log, and closes on an executed lookup', () => {
    for (const r of [g.typed, g.logOnly]) { expect(r.exit).toBe(1); expect(r.out).toMatch(/refused/); } open(g.afterTyped); expect(g.afterTyped.ac['AC-1'].status).toBe('unverified'); expect(g.fresh.exit).toBe(0); closed(g.freshClosed);
  });
  it('V5-17:294 the rule is exercised through the installed command with its fixture note and its setting', () => {
    expect(C.corrected.recall.command).toMatch(/^ukit memory recall/); expect(C.corrected.recall.mode).toBe('live-cli'); expect(L.callers.realpath).toMatch(/lib\/node_modules\/@ngockhoale\/ukit\/bin\/ukit$/); expect(C.kept.maxInjectionTokens).toBe(321); expect(last(g.redone, 'AC-1')).toMatchObject({ command: 'node check.js p8181', status: 'passed', runBound: { exitCode: 0, via: 'run' } });
  });
});

describe('the answer reaches its caller', () => {
  it('V5-17:109 an approved record is in the answer of the command and in the context line of the prompt router', () => {
    const m = at(...g.world); expect(m.mem('recall', 'when does the release train leave').out).toMatch(/Tuesday at nine/); expect(m.route('when does the release train leave')).toMatch(/Tuesday at nine/); expect(I.route.moved).toMatch(/Tuesday at nine/); expect(OLD.before.route).not.toMatch(/previous-context/); expect(C.before.route).toMatch(/previous-context: .*cluster-blue/);
  });
  it('V5-17:315 the claim of a relevant answer stays open while the wrong rule is asked for and closes on the right one', () => {
    expect(g.wrongRelevance.exit).toBe(1); expect(g.wrongRelevance.out).toMatch(/Tuesday at nine/); open(g.afterWrong); expect(g.afterWrong.ac['AC-2'].status).toBe('unverified'); expect(g.relevance.exit).toBe(0); expect(g.relevanceClosed.ac['AC-2'].status).toBe('verified');
  });
  it('V5-17:348 V5-17:440 the command that answered is the installed package, and its files are the files of this candidate', () => {
    const c = L.callers; expect(c.resolves).toMatch(/\/cand\/prefix\/bin\/ukit$/); expect(c.realpath).toMatch(/\/cand\/prefix\/lib\/node_modules\/@ngockhoale\/ukit\/bin\/ukit$/); expect(c.version).toBe(`ukit ${CAP.candidate.version}`); expect(c.installRecord).toBe(CAP.candidate.version); expect(c.files.length).toBeGreaterThan(3); for (const f of c.files) expect(f.package, f.file).toBe(f.source); expect(CAP.candidate.integrity).toMatch(/^sha512-/);
  });
  it('V5-17:002 one installed command returns the rule of its task with its commit, marks it when the source moved, and drops it when forgotten', () => {
    expect(L.explain.hits[0].ref).toMatch(/^commit:[0-9a-f]{40}$/); expect(L.sourceMoved.recall.out).toMatch(/\[source changed since noted/); expect(L.explain.projectId).toMatch(/^prj_/); expect(O.after.recall.excluded.forgottenOrArchived).toBe(1); expect(S.perf.sizes['10000'].modes.warm.cpu.n).toBe(7); expect(g.relevance.exit).toBe(0);
  });
});

describe('what counts as proof', () => {
  it('V5-17:228 a changed file, a new requirement and another platform each make the closed state open again', () => {
    open(g.stale); open(g.newRequirement); expect(g.newRequirement.close.out).toMatch(/R-2: no verified AC evidence/); expect(g.otherEnv.exit).toBe(1); expect(g.otherEnv.out.match(/environment-changed/g)).toHaveLength(3); expect(g.envBack.exit).toBe(0);
  });
  it('V5-17:230 the next caller gets either the verified run or the exact requirement that is missing', () => {
    expect(g.moveOpen.close.out).toMatch(/not-closable \(1\/3[\s\S]*R-3: no verified AC evidence/); expect(g.receipts.at(-1)).toMatchObject({ command: 'node check.js move', reqId: 'R-3', status: 'passed' }); closed(g.allClosed); expect(g.allClosed.close.out).toMatch(/closable \(3\/3/);
  });
  it('V5-17:238 V5-17:421 V5-17:442 ready means every memory requirement has a passing run on the current files', () => {
    for (const s of [g.one, g.afterTyped, g.stale, g.newRequirement, g.moveOpen, g.moveClosed]) open(s); closed(g.allClosed); for (const id of ['AC-1', 'AC-2', 'AC-3']) { const e = last(g.allClosed, id); expect(e.runBound.exitCode, id).toBe(0); expect(Object.keys(e.hashes ?? {}), id).toContain('docs/MEMORY.md'); }
    expect(METHOD.choices.filter((c) => /MB against|ms against|ms CPU/.test(c.gain)).every((c) => c.capture)).toBe(true);
  });
  it('V5-17:258 V5-17:433 a sentence, a log and a failed run are refused as proof about memory', () => {
    for (const r of [g.typed, g.logOnly, g.wrongRelevance, G.typed, G.failing]) expect(r.exit).toBe(1); expect(G.failing.out).toMatch(/no evidence recorded \(the failed run is logged\)/); open(g.afterTyped); expect(G.afterFailing.close.exit).toBe(1); expect(G.accepted.close.exit).toBe(0);
  });
  it('V5-17:259 V5-17:434 every captured command says whether it was a real process, a replayed payload or a model session', () => {
    expect(Object.keys(CAP.modes)).toEqual(['live-cli', 'replay', 'live-host']); let n = 0; every(S, (o, k) => { if (typeof o.command === 'string') { n += 1; expect(Object.keys(CAP.modes), k).toContain(o.mode); expect(o.mode === 'live-host', k).toBe(/^claude -p/.test(o.command)); } }); expect(n).toBeGreaterThan(80); expect(CAP.modes.replay).toMatch(/hooks in gate and recovery/);
  });
  it('V5-17:267 the memory case has its owner, project, candidate and commands on record', () => {
    const a = METHOD.coverage.A28; expect(a.scenarios).toEqual(['identity', 'ownership', 'precedence']); for (const s of a.scenarios) expect(S[s]).toBeTruthy(); expect(I.moved.explain.projectId).toMatch(/^prj_[0-9a-f]{16}$/); expect(I.registry[0].roots).toHaveLength(2); expect(CAP.candidate.commit).toMatch(/^[0-9a-f]{40}$/); expect(CAP.boundaries.platform).toBe('darwin-arm64 only'); for (const x of METHOD.acceptance) expect(x.textSha, x.item).toBe(row(x.item).textSha);
  });
  it('V5-17:360 the index is asked again after its input changed and the earlier proof is not reused', () => {
    expect(G.executed.exit).toBe(0); expect(G.afterChange.close.exit).toBe(1); expect(G.rerun.exit).toBe(0); expect(G.final.close.exit).toBe(0); expect(g.oldCheck.out).toMatch(/8181/); for (const s of Object.values(S.perf.sizes)) for (const e of s.afterEdit) expect(e.found).toBe(true);
  });
  it('V5-17:035 the owner approves and purges, a project cannot touch the record of the user, a stopped session starts no worker', () => {
    expect(METHOD.owners.controller).toMatch(/owner approves/); expect(O.purgeUserNoConfirm.exit).toBe(1); expect(O.forgetUserFromProject.exit).toBe(1); expect(S.recovery.stopped.guard.exit).toBe(1); expect(S.recovery.stopped.guard.out).toMatch(/REFUSED - Owner STOP/); const m = at(...g.world); m.mem('propose', 'The night shift ends at six'); expect(m.mem('recall', 'when does the night shift end').out).toBe(NONE);
  });
  it('V5-17:115 another session finds the open requirement, its command and the files it was bound to', () => {
    const r = g.m.mis('s-other', 'detail', 'AC-3'); expect(r.exit).toBe(0); const e = JSON.parse(r.stdout).evidence.at(-1); expect(e.command).toBe('node check.js move'); expect(e.candidate.head).toMatch(/^[0-9a-f]{40}$/); expect(e.files).toEqual(['docs/MEMORY.md']); expect(json('docs/release/evidence/v5-b48-l4-memory-method.json').followUp.resume).toMatch(/v5-b48-memory-journey\.mjs$/);
  });
});
