// V5-17: a note the owner writes in docs/MEMORY.md may retire a stored record by its id, in the CLI recall, in the
// prompt-time lane and in `memory check`. Clean temp project; the record is written by the shipped mutation path.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { search } from '../../../src/core/memory/retrieval.js';
import { diagnoseRecall } from '../../../src/core/memory/recallDiagnose.js';
import { mutateMemory } from '../../../src/core/memory/mutateMemory.js';
import { runMemoryCheck } from '../../../src/core/memory/memoryCheckRun.js';
import { rankDocs, loadMarkdownDocs } from '../../../template_project/.claude/ukit/runtime/memory-recall.mjs';

let root; let home; let rec; let ctx;
const Q = 'orders service deploy target';
const note = (text) => fs.writeFileSync(path.join(root, 'docs/MEMORY.md'), `# Memory\n\n## Decisions\n${text}\n`);
beforeAll(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mo-')); root = path.join(base, 'p'); home = path.join(base, 'h');
  fs.mkdirSync(path.join(root, 'docs'), { recursive: true }); fs.mkdirSync(home); fs.writeFileSync(path.join(root, 'a.js'), 'x\n');
  ctx = { projectRoot: root, projectId: 'prj_1', homeDir: home };
  const r = await mutateMemory({ kind: 'project', projectRoot: root, homeDir: home }, { op: 'add', payload: { type: 'project_rule', scope: 'repo', projectId: 'prj_1', createdBy: 'tester', text: 'The orders service deploy target is cluster-blue, see a.js' } });
  expect(r).toMatchObject({ status: 'ok' }); rec = r.record.id;
});
afterAll(() => fs.rmSync(path.dirname(root), { recursive: true, force: true }));

describe('owner notes and stored records', () => {
  it('V5-17:083 an owner note retires the record it names, only that one, and only while the note is there', async () => {
    note('- Deploy target for the orders service is staging-eu since a.js changed');
    expect((await search(Q, 'all', 5, ctx)).map((h) => h.id)).toContain(rec);
    note(`- [supersedes: ${rec}] Deploy target for the orders service is staging-eu since a.js changed`);
    const hits = await search(Q, 'all', 5, ctx);
    expect(hits.map((h) => h.id)).toEqual(['md:docs/MEMORY.md:4']);
    expect(JSON.stringify(hits)).not.toMatch(/cluster-blue/);
    const d = await diagnoseRecall(Q, ctx);
    expect(d.excluded.superseded).toEqual([{ id: rec, supersededBy: 'md:docs/MEMORY.md:4', reason: 'project-note', replacedByCreator: null }]);
    note('- [supersedes: mem_000000000000] Deploy target for the orders service is staging-eu since a.js changed');
    expect((await search(Q, 'all', 5, ctx)).map((h) => h.id)).toContain(rec);
  });
  it('V5-17:089 the prompt-time ranking drops the named record too, and memory check accepts a record id but not an unknown slug', async () => {
    note(`- [supersedes: ${rec}] Deploy target for the orders service is staging-eu since a.js changed`);
    const docs = await loadMarkdownDocs(root, ['docs/MEMORY.md']);
    const r = rankDocs([{ id: `record:${rec}`, type: 'project_rule', text: 'The orders service deploy target is cluster-blue' }, ...docs], Q);
    expect(r.ranked.map((x) => x.doc.id)).toEqual(['md:docs/MEMORY.md:4']);
    expect((await runMemoryCheck(root)).output).not.toMatch(/unknown-supersedes/);
    note('- [supersedes: old-target] Deploy target for the orders service is staging-eu since a.js changed');
    const bad = await runMemoryCheck(root); expect(bad.ok).toBe(false); expect(bad.output).toMatch(/unknown-supersedes/);
  });
});
