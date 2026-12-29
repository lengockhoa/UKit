// An old runtime left a graph.json too large to parse within a restore hook's deadline. Nearly all of it is RELATES_TO links,
// which a restore does not read: it must say exactly what it says for the small graph, without parsing the large text.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runHook } from '../../template_project/.claude/hooks/mission-capture.mjs';
import { mutateGraph, OVERSIZED_GRAPH_BYTES } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { preCompactStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { missionDir, readActive } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
afterEach(() => { vi.restoreAllMocks(); for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true }); });

const LONG = ' because the finance team relies on this exact behaviour every month and any change there breaks the closing report';

async function mission() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bh24perf-'));
  roots.push(root);
  await runHook({ projectRoot: root, deadlineMs: 8000, payload: { session_id: 's', hook_event_name: 'UserPromptSubmit', prompt: 'Add a CSV export to the reports page.' } });
  const missionId = readActive(root).sessions.s.missionId;
  await mutateGraph({ projectRoot: root, missionId }, (g) => { for (let i = 1; i <= 30; i += 1) g.addRequirement({ promptId: 'P-1', kind: 'prohibition', text: `Never touch protected area number ${i}${LONG}` }); });
  return { root, missionId, file: path.join(missionDir(root, missionId), 'graph.json') };
}
const restore = async ({ root, missionId }, sessionKey) => (await renderRestore({ projectRoot: root, missionId, sessionKey, maxChars: 3500 })).text;
// What an old runtime wrote: the same graph with links between requirements, past the limit.
function grow(file) {
  const link = '{"from":"R-1","to":"R-2","type":"RELATES_TO","promptId":"P-1"},';
  const before = fs.readFileSync(file, 'utf8');
  const links = link.repeat(Math.ceil(OVERSIZED_GRAPH_BYTES / link.length));
  // No comma after the last link of a graph that had none: the file stays valid JSON.
  const after = before.replace(/"edges":\[(\]?)/, (_, empty) => `"edges":[${empty ? `${links.slice(0, -1)}]` : links}`);
  expect(() => JSON.parse(after)).not.toThrow();
  expect(after.length).toBeGreaterThan(OVERSIZED_GRAPH_BYTES);
  fs.writeFileSync(file, after);
}

describe('an oversized task graph', () => {
  it('restores the same text as the small one, restrictions included, at the cap of the hook', async () => {
    const m = await mission();
    const small = await restore(m, 'a');
    expect(small).toContain('Never touch protected area number 1 ');
    grow(m.file);
    const size = fs.statSync(m.file).size;
    const parse = vi.spyOn(JSON, 'parse');
    expect(await restore(m, 'b')).toBe(small);
    expect(Math.max(...parse.mock.calls.map(([text]) => String(text).length))).toBeLessThan(1024 * 1024);
    expect(fs.statSync(m.file).size).toBe(size); // a restore never writes the graph
  });

  it('still saves a checkpoint before a compaction', async () => {
    const m = await mission();
    grow(m.file);
    const parse = vi.spyOn(JSON, 'parse');
    expect(await preCompactStep({ projectRoot: m.root, payload: { session_id: 's' } })).toContain('checkpoint #1 saved');
    expect(Math.max(...parse.mock.calls.map(([text]) => String(text).length))).toBeLessThan(1024 * 1024);
  });
});

describe('a write to an oversized task graph', () => {
  it('leaves a small file that keeps the first 16 links of each requirement, in order', async () => {
    const m = await mission();
    const link = (to) => `{"from":"R-1","to":"R-${to}","type":"RELATES_TO","promptId":"P-1"},`;
    const first = Array.from({ length: 20 }, (_, i) => link(i + 2)).join('');
    const filler = link(2).repeat(Math.ceil(OVERSIZED_GRAPH_BYTES / link(2).length));
    fs.writeFileSync(m.file, fs.readFileSync(m.file, 'utf8').replace(/"edges":\[(\]?)/, (_, empty) => `"edges":[${first}${empty ? `${filler.slice(0, -1)}]` : filler}`));
    const parse = vi.spyOn(JSON, 'parse');
    await mutateGraph({ projectRoot: m.root, missionId: m.missionId }, (g) => { g.addRequirement({ promptId: 'P-1', kind: 'prohibition', text: 'Keep the audit log' }); });
    expect(Math.max(...parse.mock.calls.map(([text]) => String(text).length))).toBeLessThan(1024 * 1024);
    vi.restoreAllMocks();
    const written = JSON.parse(fs.readFileSync(m.file, 'utf8'));
    const links = written.edges.filter((e) => e.from === 'R-1' && e.type === 'RELATES_TO').map((e) => e.to);
    expect(links).toEqual(Array.from({ length: 16 }, (_, i) => `R-${i + 2}`));
    expect(Object.values(written.reqs).some((r) => r.text === 'Keep the audit log')).toBe(true);
    expect(fs.statSync(m.file).size).toBeLessThan(1024 * 1024);
  });
});

// Every id of the hidden-restrictions line, ranges opened up.
function named(line) {
  return [...line.split(': ')[1].matchAll(/R-(\d+)(?:\.\.R-(\d+))?/g)]
    .flatMap(([, a, b = a]) => Array.from({ length: b - a + 1 }, (_, i) => `R-${Number(a) + i}`));
}
const shownIds = (text) => [...text.matchAll(/^- (R-\d+) \(P-\d+\)/gm)].map((x) => x[1]);
const hiddenLine = (text) => /^RESTRICTIONS NOT SHOWN, read before acting.*$/m.exec(text)?.[0];
const prohibitions = Array.from({ length: 30 }, (_, i) => `R-${i + 2}`); // R-1 is the request of the prompt

describe('a shortened list of requirements', () => {
  it('names every restriction it leaves out, under the cap too, and none that no longer binds', async () => {
    const m = await mission();
    await mutateGraph({ projectRoot: m.root, missionId: m.missionId }, (g) => { g.cancelRequirement('R-20', 'owner dropped it'); g.deferRequirement('R-25', 'next quarter'); });
    const text = await restore(m, 'a');
    expect(text.length).toBeLessThan(3500);
    expect(shownIds(text)).toHaveLength(12);
    expect([...shownIds(text), ...named(hiddenLine(text))].filter((id) => id !== 'R-1')).toEqual(prohibitions.filter((id) => id !== 'R-20' && id !== 'R-25'));
  });

  it('counts what it shows at the cap of the hook and keeps the next step and the recall line', async () => {
    const m = await mission();
    await mutateGraph({ projectRoot: m.root, missionId: m.missionId }, (g) => { for (let i = 1; i <= 20; i += 1) g.addTask({ reqIds: ['R-1'], title: `Follow-up ${i}${LONG}` }); });
    const uncut = await renderRestore({ projectRoot: m.root, missionId: m.missionId, sessionKey: 'full', maxChars: 1e6 });
    expect(uncut.text.length).toBeGreaterThan(3500);
    const text = await restore(m, 'a');
    expect(text.length).toBeLessThanOrEqual(3500);
    expect(text).toContain(`, showing ${shownIds(text).length}; the full text: ukit mission raw P-1):`);
    expect(shownIds(text).length).toBeGreaterThanOrEqual(10);
    expect([...shownIds(text), ...named(hiddenLine(text))].filter((id) => id !== 'R-1').sort()).toEqual([...prohibitions].sort());
    expect(text).toMatch(/^NEXT: /m);
    expect(text).toMatch(/\nRecall: ukit mission recall .*stays recoverable\)$/);
  });

  it('cuts a long line of ids between two ids and counts the ones it could not name', async () => {
    const m = await mission();
    // Every other requirement is a restriction, so no two hidden ids join into a range.
    await mutateGraph({ projectRoot: m.root, missionId: m.missionId }, (g) => { for (let i = 0; i < 400; i += 1) g.addRequirement({ promptId: 'P-1', kind: i % 2 ? 'prohibition' : 'requirement', text: `Area ${i} stays` }); });
    const text = await restore(m, 'a');
    const line = hiddenLine(text);
    expect(line.length).toBeLessThanOrEqual(600);
    const [, list, more] = /: (.*), and (\d+) more not named here$/.exec(line);
    expect(list.split(', ').every((part) => /^R-\d+(\.\.R-\d+)?$/.test(part))).toBe(true);
    const binding = 230; // 30 from the start, 200 of the 400
    const shownRestrictions = shownIds(text).filter((id) => id !== 'R-1').length;
    expect(shownRestrictions + named(line).length + Number(more)).toBe(binding);
  });
});
