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
  const after = before.replace('"edges":[', () => `"edges":[${link.repeat(Math.ceil(OVERSIZED_GRAPH_BYTES / link.length))}`);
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
