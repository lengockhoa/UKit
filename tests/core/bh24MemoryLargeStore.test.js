import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { runHook } from '../../template_project/.claude/hooks/edit-hint.mjs';
import { editHintFor } from '../../template_project/.claude/ukit/runtime/memory-lanes.mjs';
import { withValidity } from '../../template_project/.claude/ukit/runtime/memory-validity.mjs';

const roots = [];
afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('edit hints in a long-used project', () => {
  it('still attaches the notes of the edited file when records.json is larger than 2 MB', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-large-'));
    roots.push(root);
    const dir = path.join(root, '.ukit/storage/memory/v2');
    await fs.mkdir(dir, { recursive: true });
    // scope 'branch' is not repo-bound, so eligibility does not depend on a project registry here.
    const base = { type: 'derived_fact', scope: 'branch', status: 'active', trust_tier: 'verified', project_id: null };
    const records = [{ ...base, id: 'mem_target000000', text: 'src/a.js must round half up' }];
    for (let i = 0; i < 4000; i += 1) {
      records.push({ ...base, id: `mem_${String(i).padStart(12, '0')}`, text: `Webhook ${i} is retried three times ${'x'.repeat(500)}` });
    }
    const file = path.join(dir, 'records.json');
    await fs.writeFile(file, JSON.stringify({ records }));
    expect((await fs.stat(file)).size).toBeGreaterThan(2 * 1024 * 1024);
    const hint = await editHintFor({
      projectRoot: root,
      target: 'src/a.js',
      config: { memoryV2: { eligibility: { stage: 'default' } } },
      deps: { loadEditGraph: async () => null, neighboursOf: () => null },
      memoryBudgetMs: 60000, // the edit hook's read limit, without depending on machine speed
    });
    expect(hint.memoryIds).toEqual(['record:mem_target000000']);
  });

  // The abort comes from the memory part itself, so the result does not depend on machine speed.
  // The memory part finishes at once, which also races the main path against the fallback.
  it('still sends the mirror and test text when the deadline passes while memory loads', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-slow-'));
    roots.push(root);
    const put = async (rel, text) => {
      await fs.mkdir(path.dirname(path.join(root, rel)), { recursive: true });
      await fs.writeFile(path.join(root, rel), text);
    };
    for (const rel of ['src/a.js', 'tpl/a.js', 'tests/a.test.js']) await put(rel, 'export const a = 1;\n');
    await put('.cache/index/edit-graph.json', JSON.stringify({
      schemaVersion: 1, schema: 1, version: 1,
      files: { 'src/a.js': { m: [{ p: 'tpl/a.js', k: 'twin' }], t: ['tests/a.test.js'] } },
    }));
    const deadline = new AbortController();
    const edit = {
      projectRoot: root, env: {}, signal: deadline.signal,
      payload: { tool_name: 'Edit', session_id: 's1', tool_input: { file_path: path.join(root, 'src/a.js') }, tool_response: {} },
      deps: { deadlineMs: 60000, loadMemory: () => { deadline.abort(); return Promise.resolve([[], []]); } },
    };
    const out = await runHook(edit);
    expect(out.stdout).toContain('tpl/a.js');
    expect(out.stdout).toContain('tests/a.test.js');
    // Delivered once per file per task, like any other hint.
    expect((await runHook({ ...edit, signal: undefined, deps: undefined })).stdout).toBe('');
  });

  it('keeps a UI file unmarked when the deadline passes before there is a hint', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-early-'));
    roots.push(root);
    for (const file of ['src/App.tsx', 'tests/App.test.js', '.claude/skills/uiux/SKILL.md']) {
      await fs.mkdir(path.dirname(path.join(root, file)), { recursive: true });
      await fs.writeFile(path.join(root, file), 'export const a = 1;\n');
    }
    const edit = {
      projectRoot: root, env: {},
      payload: { tool_name: 'Edit', session_id: 's1', tool_input: { file_path: path.join(root, 'src/App.tsx') }, tool_response: {} },
    };
    const deadline = new AbortController();
    const cut = await runHook({
      ...edit, signal: deadline.signal,
      deps: { deadlineMs: 60000, loadEditGraph: async () => { deadline.abort(); return null; }, neighboursOf: () => null },
    });
    expect(cut.stdout).toContain('[ukit uiux]');
    const next = await runHook({
      ...edit,
      deps: { deadlineMs: 60000, loadEditGraph: async () => ({}), neighboursOf: () => ({ tests: ['tests/App.test.js'] }), loadMemory: async () => [[], []] },
    });
    expect(next.stdout).toContain('tests/App.test.js');
  });

  it('does not mark an observation stale when records.json is too large to check its episodes', async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'bh24-obs-'));
    roots.push(root);
    const dir = path.join(root, '.ukit/storage/memory/v2');
    await fs.mkdir(dir, { recursive: true });
    const records = [{ id: 'mem_ep', type: 'episode', text: 'ran tests' },
      { id: 'mem_obs', type: 'observation', text: 'tests flake on CI', meta: { evidence: { episodes: ['mem_ep'] } } }];
    for (let i = 0; i < 9000; i += 1) records.push({ id: `f${i}`, type: 'derived_fact', text: 'x'.repeat(1000) });
    await fs.writeFile(path.join(dir, 'records.json'), JSON.stringify({ records }));
    const doc = { id: 'record:mem_obs', type: 'observation', text: 'tests flake on CI' };
    expect(await withValidity(root, [doc])).toEqual([doc]);
  });
});
