// @test-size heavy
// "Verify <these installed parts> uses the actual accepted master revision and compatible source or artifact scope": the V5-02 and V5-06 slices accepted and worked on by the installed package (capture), and the two shipped checks behind it (revision recorded at acceptance, drift of installed files) driven on a fresh install. Cases: 2
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installed } from './_l3-installed.js';

const REPO = path.resolve(import.meta.dirname, '../../..');
const json = (f) => JSON.parse(fs.readFileSync(path.join(REPO, f), 'utf8'));
const cap = json('docs/release/evidence/v5-b48-l3-accepted-master-bytes.json');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
let I;
beforeAll(() => { I = installed({ 'docs/master.md': '1. Alpha must hold.\n2. Beta must hold.\n' }, 'l3-master-'); if (I.ukit('install').exit) throw new Error('install'); }, 300_000);
afterAll(() => I?.clean());

// The revision the installed mission journal holds is the slice of the accepted master that the ledger was built from, and the live work is bound to it.
const revision = (slice, n) => {
  const src = json(`docs/release/v5-trace/${slice}.json`).sources[0]; const p = cap.journal.find((x) => (x.masterFile ?? x.masterRef) === `docs/${slice}.txt`);
  expect(p.fullSha256).toBe(src.sha256); expect(cap.master.slices[slice]).toMatchObject({ ref: src.ref, sha256: src.sha256, requirements: 500 });
  const work = cap.journal.find((x) => !(x.masterFile ?? x.masterRef)); expect(work.textSha256).toBe(sha(cap.prompt)); expect(p.seq).toBeLessThan(work.seq); expect(p.sessionKey).toBe(work.sessionKey);
  const line = cap.calls.find((c) => c.tool === 'Agent').result.split('\n').find((l) => l.includes(`\`${n}. Verify `)).match(/`\d+\. (.*)`/)[1];
  expect(sha(line).slice(0, 16)).toBe(json(`docs/release/v5-trace/${slice}.json`).requirements.find((r) => r.id === String(n)).textSha); // the exact ledger sentence, as the worker returned it
};
const drift = (rel) => { const before = I.read(rel); I.put(rel, `${before}\n// changed by someone\n`); const out = I.ukit('diff').out; I.put(rel, before); return out.split('\n').filter((l) => /^- \[(?:update|create)\]/.test(l)).map((l) => l.split(' -> ')[1]); };
const scope = (group) => { const b = cap.bytes[group]; expect(b.commitEqualsPack).toBe(b.shipped); expect(b.identicalToPack + b.renderedByInstall.length).toBe(b.installed); for (const f of b.renderedByInstall) expect(cap.rendered[f].replacedLinesWithoutPlaceholder, f).toEqual([]); return b; };

describe('the accepted master revision and the installed bytes', () => {
  it('V5-02:300 the installed host adapters, hooks and Goal runtime worked on the accepted V5-02 revision with the bytes of the candidate', () => {
    revision('V5-02', 300); expect(cap.installedVersion).toBe(`ukit ${cap.candidate.version}`);
    // Goal and hook APIs: the live dispatch opened a Goal whose first prompt is that accepted master, on a task that quotes its lines
    const goal = cap.events.find((e) => e.kind === 'goal.activate'); const d = cap.events.find((e) => e.kind === 'dispatch'); const end = cap.events.find((e) => e.kind === 'dispatch.end');
    expect(goal.data).toMatchObject({ promptId: cap.journal[0].promptId, support: { host: 'claude', operation: 'dispatchStart' } }); expect(d.data.goalId).toBe(goal.data.goalId); expect(d.data.packet.anchors[0]).toMatch(/^R-1 \(P-1 /);
    expect(cap.calls.find((c) => c.tool === 'Agent').id).toBe(d.data.toolUseId); expect(end.data).toMatchObject({ toolUseId: d.data.toolUseId, status: 'completed' });
    // artifact scope: commit, package and project agree for every runtime, hook and adapter file; only placeholders were filled in
    expect(scope('goalAndHooks').installed).toBeGreaterThan(60); const a = scope('adapters'); expect(a.notSelectedByInstall).toBe(0); expect(Object.keys(a.files)).toContain('.omp/hooks/pre/ukit-bridge.js');
    // the shipped code behind both facts: the revision is hashed at acceptance, a new one is recorded as another, and a drifted runtime or adapter file is named
    const accept = () => { expect(I.ukit('mission', '--session', 's', 'capture', '--master', 'docs/master.md').exit).toBe(0); const m = fs.readdirSync(I.file('.ukit/storage/mission')).find((x) => x.startsWith('M-')); return I.read(`.ukit/storage/mission/${m}/journal.jsonl`).trim().split('\n').map(JSON.parse).filter((p) => p.masterFile === 'docs/master.md').map((p) => p.fullSha256 ?? p.textSha256); };
    const r1 = I.read('docs/master.md'); const r2 = r1.replace('Beta', 'Gamma'); expect(accept()).toEqual([sha(r1)]); I.put('docs/master.md', r2); expect(accept()).toEqual([sha(r1), sha(r2)]);
    for (const f of ['.claude/ukit/runtime/mission/goal.mjs', '.codex/settings.json', '.omp/hooks/pre/ukit-bridge.js']) expect(drift(f), f).toEqual([f]);
  }, 300_000);

  it('V5-06:254 the installed templates, guidance and Skills worked on the accepted V5-06 revision with the bytes of the candidate', () => {
    revision('V5-06', 254); expect(scope('managedTemplates').installed).toBeGreaterThan(70);
    // guidance: CLAUDE.md and AGENTS.md differ from the package only where a placeholder was filled in
    const g = scope('guidance'); expect(g.renderedByInstall).toEqual(expect.arrayContaining(['CLAUDE.md', 'AGENTS.md'])); expect(cap.rendered['CLAUDE.md'].packedLines).toBeGreaterThan(100); expect(cap.rendered['CLAUDE.md'].packedLinesReplaced).toBeLessThan(8);
    // Skills: the ones the package ships but this project did not select are counted, every installed one is the packaged text
    const s = scope('skills'); expect(s.installed + s.notSelectedByInstall).toBe(s.shipped); expect(s.files['.claude/skills/code-review/SKILL.md']).toMatch(/^[0-9a-f]{64}$/);
    // the installed product's own check gave the same answer to the session, and it can say otherwise
    expect(cap.calls.find((c) => c.tool === 'Agent').result).toMatch(/Summary: create=0, update=0, unchanged=502, skip=3/);
    expect(I.ukit('diff').out).toMatch(/Summary: create=0, update=0,/);
    for (const f of ['.claude/ukit/index/route-task.mjs', '.claude/skills/code-review/SKILL.md']) expect(drift(f), f).toEqual([f]);
  }, 300_000);
});
