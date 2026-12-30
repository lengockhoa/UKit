// @test-size medium
// Round 19: bindings.json (todo/task instance -> mission task) was rewritten in place on every graph save. Another session
// loading the graph at that moment read it torn, got no bindings, and its next save wrote the empty set back: every
// binding lost for good (binds before the snapshot are not replayed from the journal). Real parallel processes. 2 cases.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const MOD = pathToFileURL(path.resolve(__dirname, '../../template_project/.claude/ukit/runtime/mission/graph.mjs')).href;
const MID = 'M-bind';
const roots = [];
afterEach(() => { for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

async function seeded(n) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh5319-bind-'));
  roots.push(root);
  const { mutateGraph } = await import(MOD);
  await mutateGraph({ projectRoot: root, missionId: MID }, (g) => {
    for (let i = 0; i < n; i += 1) {
      const r = g.addRequirement({ promptId: `P-${i}`, text: `requirement ${i} about module ${i}`, kind: 'feature' });
      g.bindTaskInstance(`iid-${i}`, g.addTask({ reqIds: [r.id], title: `task ${i}` }).id);
    }
  });
  return root;
}
function child(code) {
  return new Promise((resolve) => {
    const c = spawn(process.execPath, ['--input-type=module', '-e', `const m = await import(${JSON.stringify(MOD)}); ${code}`], { stdio: ['ignore', 'pipe', 'ignore'] });
    let out = '';
    c.stdout.on('data', (d) => { out += d; });
    c.on('close', () => resolve(out.trim()));
  });
}
const bindingsFile = (root) => path.join(root, '.ukit/storage/mission', MID, 'bindings.json');

describe('mission bindings.json under parallel sessions', () => {
  it('replaces bindings.json whole on save, never rewriting the file a reader may have open', async () => {
    const root = await seeded(5);
    const before = fs.statSync(bindingsFile(root)).ino;
    const { mutateGraph } = await import(MOD);
    await mutateGraph({ projectRoot: root, missionId: MID }, (g) => { g.addRequirement({ promptId: 'P-x', text: 'one more note', kind: 'question' }); });
    expect(fs.statSync(bindingsFile(root)).ino).not.toBe(before);
    expect(Object.keys(JSON.parse(fs.readFileSync(bindingsFile(root), 'utf8')))).toHaveLength(5);
  });

  it('keeps every binding while sessions save and load the graph at the same time', async () => {
    const N = 300;
    const root = await seeded(N);
    const until = Date.now() + 4000;
    const ctx = `{ projectRoot: ${JSON.stringify(root)}, missionId: '${MID}' }`;
    const writer = (w) => `let i = 0; while (Date.now() < ${until}) await m.mutateGraph(${ctx}, (g) => { g.addRequirement({ promptId: 'W${w}-' + (i++), text: 'note ' + i, kind: 'question' }); });`;
    const reader = `let low = 0; while (Date.now() < ${until}) { const g = await m.loadGraph(${ctx}); if (Object.keys(g.exportBindings()).length < ${N}) low++; } console.log(low);`;
    const outs = await Promise.all([child(writer(1)), child(writer(2)), child(writer(3)), child(reader), child(reader)]);
    expect(outs.filter(Boolean).map(Number)).toEqual([0, 0]);
    const { loadGraph } = await import(MOD);
    expect(Object.keys((await loadGraph({ projectRoot: root, missionId: MID })).exportBindings())).toHaveLength(N);
  }, 30000);
});
