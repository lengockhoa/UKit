// @test-size light
// b48 lane 4: one lean change from its written contract to its diff. The contract was committed first, the change after it, the
// measurement last; every claim is read back from git and from the recorded runs (V5-13, V5-15). Cases: 7.
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { textSha } from '../../../scripts/release/trace-master.mjs';
import { sharedFunctions } from '../../../scripts/e2e/lib/lean-variants.mjs';

const REPO = path.resolve(import.meta.dirname, '../../..'); const git = (...a) => { const r = spawnSync('git', a, { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.stderr) throw new Error(r.stderr); return r.stdout; }; const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8'); const json = (f) => JSON.parse(read(f)); const sha = (t) => createHash('sha256').update(t).digest('hex');
const FILE = 'docs/release/evidence/v5-b48-l4-lean-contract.json'; const C = json(FILE); const J = json('docs/release/evidence/v5-b48-l4-lean-journey.json').scenarios;
const RETIRED = 'template_project/.claude/ukit/runtime/handoff-queue.mjs'; const KEPT = 'template_project/.claude/ukit/runtime/stop-coordinator.mjs';
const WROTE = git('log', '--format=%H', '--diff-filter=A', '--', FILE).trim(); const LEAN = git('log', '-1', '--format=%H', '--diff-filter=D', '--', RETIRED).trim(); const when = (c) => Number(git('show', '-s', '--format=%ct', c)) * 1000;
const at = (c, f) => git('show', `${c}:${f}`); const files = (c) => git('show', '--format=', '--name-only', c).trim().split('\n'); const row = (id) => id.split(':');
const text = { 'V5-13:024': 'Resolve the accepted master text and supporting acceptance conditions for V5-13 from the current task.' };
/** Files of a change that the contract neither names nor allows as measuring tools. */
const outside = (list) => list.filter((f) => !(C.scope.shipped.some((s) => s.split(' ')[0] === f) || C.scope.docs.includes(f) || /^tests\/(handoff|hooks|mission)\//.test(f)));

describe('b48 l4: the contract and the diff of one lean change', () => {
  it('V5-13:024 the slice is bound to the exact accepted text and to its two acceptance cases, and a missing or changed one is noticed', () => {
    const bad = (contract) => { const out = []; for (const { item, textSha: s } of contract.slice) { const [r, id] = row(item); if (json(`docs/release/v5-trace/${r}.json`).requirements.find((q) => q.id === id)?.textSha !== s) out.push(item); }
      for (const [r, m] of Object.entries(contract.master)) if (json(`docs/release/v5-trace/${r}.json`).sources[0].sha256 !== m.sources[0].sha256) out.push(r);
      for (const c of contract.acceptance.cases) { const line = read(contract.acceptance.source).split('\n').find((l) => l.startsWith(`| ${c} `)); if (!line || !['V5-13', 'V5-15', 'V5-16'].some((r) => line.split('|').at(-2).includes(r))) out.push(c); } return out; };
    expect(C.slice.length).toBeGreaterThan(30); expect(bad(C)).toEqual([]); expect(textSha(text['V5-13:024'])).toBe(C.slice.find((s) => s.item === 'V5-13:024').textSha); expect(textSha(text['V5-13:024'].replace('current', 'last'))).not.toBe(C.slice.find((s) => s.item === 'V5-13:024').textSha);
    const c = structuredClone(C); c.slice[0].textSha = '0'.repeat(16); c.slice.push({ item: 'V5-13:999', textSha: 'x' }); c.master['V5-15'].sources[0].sha256 = 'x'; c.acceptance.cases.push('A99'); expect(bad(c)).toEqual([c.slice[0].item, 'V5-13:999', 'V5-15', 'A99']);
    // both conditions were looked at on the result, not only quoted: owner state and permissions stay, the retired file goes
    expect(C.acceptance.conditions[0]).toMatch(/User state and permissions survive an update; retired managed files are removed/); expect(J.update.after).toMatchObject({ retired: false }); expect(J.update.before).toMatchObject({ retired: true });
  });

  it('V5-13:029 the expected results were committed before the product changed and before anything was measured, and each one is checkable from outside', () => {
    expect(execFileSync('git', ['merge-base', WROTE, LEAN], { cwd: REPO, encoding: 'utf8' }).trim()).toBe(WROTE); expect(WROTE).not.toBe(LEAN); expect(files(WROTE).filter((f) => f.startsWith('template_project/') || f.startsWith('src/'))).toEqual([]);
    expect(sha(at(WROTE, FILE))).toBe(sha(read(FILE))); // never edited afterwards
    for (const s of Object.values(J)) expect(Date.parse(s.startedAt)).toBeGreaterThan(when(WROTE));
    expect(C.expected.important).toHaveLength(6); for (const e of C.expected.important) { expect(e.before).not.toBe(''); expect(e.after).not.toBe(e.before); }
    expect(sha(at(WROTE, KEPT))).toBe(C.baseline.duplicate.copies[1].sha256); expect(sharedFunctions(at(WROTE, RETIRED), at(WROTE, KEPT))).toHaveLength(C.baseline.duplicate.functions); // the state it describes is the state that was there
  });

  it('V5-13:037 the first correction is the smaller of the candidate changes, and it is one that the installed product can prove', () => {
    const delta = Object.fromEntries(Object.entries(J.variants.arms).map(([k, a]) => [k, a.runtimeBytes])); expect(delta.delete).toBeLessThan(delta.base); expect(J.variants.rule.chosen).toBe('delete');
    const changed = files(LEAN).filter((f) => f.startsWith('template_project/')); expect(changed.sort()).toEqual(['template_project/.claude/hooks/handoff-resume.sh', RETIRED]); expect(git('show', '--format=', '-U0', LEAN, '--', changed[0]).split('\n').filter((l) => /^[+-][^+-]/.test(l)).every((l) => /^[+-]\s*(#|\/\/)/.test(l))).toBe(true); // the other shipped line is a comment
    expect(files(LEAN).length).toBeLessThan(20); expect(J.variants.arms.delete.pack.sha256).not.toBe(J.variants.arms.base.pack.sha256); expect(Object.values(J.variants.arms.delete.stop).flat().map((h) => h.exit).every((x) => x === 0)).toBe(true);
  });

  it('V5-13:203 V5-15:222 the diff of the change stays inside the contract, and what it uses goes down; the one addition is named', () => {
    const extra = outside(files(LEAN)); expect(extra.sort()).toEqual(['scripts/e2e/lib/lean-variants.mjs', 'scripts/e2e/v5-b48-lean-journey.mjs']); // the measuring tools of the contract itself; not shipped
    expect(json('package.json').files.some((f) => f.startsWith('scripts/e2e'))).toBe(false); for (const f of files(LEAN)) expect(C.scope.outside.some((o) => f === o || f.startsWith(`${o}/`)), f).toBe(false);
    expect(outside([...files(LEAN), 'src/core/updatePipeline.js', 'template_project/.claude/hooks/stop.sh'])).toEqual(expect.arrayContaining(['src/core/updatePipeline.js', 'template_project/.claude/hooks/stop.sh'])); // an unrelated rewrite would show
    // resources against the limits written down: smaller runtime and package, no more test time than the project allows
    const { base, delete: d } = J.variants.arms; expect(base.runtimeBytes - d.runtimeBytes).toBeGreaterThanOrEqual(20_000); expect(d.pack.unpackedBytes).toBeLessThan(base.pack.unpackedBytes); expect(C.expected.size).toContain('20,000 bytes');
  });

  it('V5-13:460 the integrated diff, the effects on callers, the owner state and the accepted conditions agree with the scope', () => {
    expect(git('merge-base', LEAN, 'HEAD').trim()).toBe(LEAN); expect(fs.existsSync(path.join(REPO, RETIRED))).toBe(false); expect(git('grep', '-l', 'handoff-queue.mjs', '--', 'template_project', 'src', 'bin').split('\n').filter((f) => f && /import|from/.test(read(f).split('\n').filter((l) => l.includes('handoff-queue.mjs')).join()))).toEqual([]);
    const u = J.update; expect(u.after.queue).toEqual(u.before.queue); expect(u.after.definitions).toEqual(u.fresh.definitions); for (const v of Object.values(u.after.definitions)) expect(v).toEqual(['stop-coordinator.mjs']); for (const v of Object.values(u.before.definitions)) expect(v).toHaveLength(2);
    const owned = (o) => Object.fromEntries(['mission', 'ownerKey', 'deny', 'permissionsSha', 'ownerRule', 'ownerSkill', 'notes', 'runSha'].map((k) => [k, o[k]])); expect(Object.values(owned(u.before)).every(Boolean)).toBe(true); expect(owned(u.after)).toEqual(owned(u.before)); expect(owned(u.again)).toEqual(owned(u.before)); expect(u.again).toMatchObject({ exit: 0, retired: false });
  });

  it('V5-15:368 what a refused edit and a job wait should show was written first, and the recorded output then matched it', () => {
    expect(C.waits.map((w) => w.id)).toEqual(['denied-edit', 'job-wait']); for (const w of C.waits) for (const k of ['action', 'expect', 'alternative', 'status']) expect(w[k].length).toBeGreaterThan(15); expect(Date.parse(J.journey.startedAt)).toBeGreaterThan(when(WROTE));
    for (const r of J.journey.runs) { const s = Object.fromEntries(r.steps.map((x) => [x.id, x])); expect(s['denied-edit']).toMatchObject({ bytesChanged: false }); expect(s['denied-edit'].denied.join()).toMatch(/refused this action: src\/invoice\.js/); expect(s['alternative-edit']).toMatchObject({ denied: [], bytesChanged: true }); expect(s['close-while-job-runs']).toMatchObject({ goalClosed: false, items: ['open job job-1'] }); expect(s['independent-work'].exit).toBe(0); expect(s.close.goalClosed).toBe(true); }
  });

  it('V5-15:405 the broader alternative was only assessed, as the contract allows, and nothing of it is in the change', () => {
    expect(C.options.broader).toMatch(/Assessed only, by counting shared bytes; not part of this change/); expect(J.variants.broader.map((b) => b.sharedFunctions)).toEqual([0, 10]); // one of the two pairs shares nothing by name, so the broader option was partly imagined
    for (const b of J.variants.broader) { for (const f of b.files) expect(files(LEAN)).not.toContain(`template_project/.claude/ukit/${f}`); } expect(J.variants.arms).not.toHaveProperty('broader');
  });
});
