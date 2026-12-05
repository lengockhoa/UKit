// Parity: the execution-lane ladder lives in three copies — src/index/taskRouting.js (canonical),
// template_project/.claude/ukit/index/route-task.mjs and the node heredoc inside
// template_project/.claude/hooks/skill-router.sh (live: the hook executes it on every prompt).
// Lane outputs must not diverge on the dev corpus, and the shared lane-signal block must stay identical.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

import { buildCodeIndex } from '../../src/index/buildIndex.js';
import { deriveTaskRoute } from '../../src/index/taskRouting.js';
import { LANE_DEV_CORPUS } from '../fixtures/laneDevCorpus.js';

const HOOK = 'template_project/.claude/hooks/skill-router.sh';
const MIRROR = 'template_project/.claude/ukit/index/route-task.mjs';
const SRC = 'src/index/taskRouting.js';

const read = (f) => fs.readFileSync(path.resolve(f), 'utf8');
const norm = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const laneBlock = (f) => {
  const t = read(f);
  const a = t.indexOf('// <lane-signals:begin>');
  const b = t.indexOf('// <lane-signals:end>');
  expect(a, f).toBeGreaterThan(-1);
  expect(b, f).toBeGreaterThan(a);
  return norm(t.slice(a, b));
};
function extractFn(text, name) {
  const m = new RegExp(`^( *)function ${name}\\(`, 'm').exec(text);
  if (!m) throw new Error(`missing ${name}`);
  const end = text.indexOf(`\n${m[1]}}\n`, m.index);
  return text.slice(m.index, end + m[1].length + 2);
}

let tmpDir;
beforeAll(async () => {
  tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-lane-parity-'));
  await fsp.mkdir(path.join(tmpDir, '.claude', 'skills'), { recursive: true });
  await fsp.writeFile(path.join(tmpDir, 'package.json'), JSON.stringify({ packageManager: 'yarn@1.22.22' }));
  for (const rel of new Set(LANE_DEV_CORPUS.map((e) => e.targetFile).filter(Boolean))) {
    await fsp.mkdir(path.dirname(path.join(tmpDir, rel)), { recursive: true });
    await fsp.writeFile(path.join(tmpDir, rel), rel.endsWith('.json') ? '{}\n' : 'export default true;\n');
  }
  await buildCodeIndex({ rootDir: tmpDir });
});
afterAll(async () => { await fsp.rm(tmpDir, { recursive: true, force: true }); });

describe('execution-lane parity', () => {
  it('the lane-signal block is identical in all three copies', () => {
    expect(laneBlock(MIRROR)).toBe(laneBlock(SRC));
    expect(laneBlock(HOOK)).toBe(laneBlock(SRC));
  });

  it('route-task.mjs matches src on every dev-corpus lane', async () => {
    const { routeTask } = await import('../../template_project/.claude/ukit/index/route-task.mjs');
    const diffs = [];
    for (const e of LANE_DEV_CORPUS) {
      const [canonical, mirror] = await Promise.all([
        deriveTaskRoute({ rootDir: tmpDir, promptText: e.prompt, targetFile: e.targetFile, commandNamespace: '.claude' }),
        routeTask({ rootDir: tmpDir, promptText: e.prompt, targetFile: e.targetFile, adapter: 'claude', commandNamespace: '.claude' }, { deadlineMs: 20_000 }),
      ]);
      if (mirror.routeSummary.executionMode !== canonical.routingContext.executionMode) {
        diffs.push(`${e.id}: src=${canonical.routingContext.executionMode} mirror=${mirror.routeSummary.executionMode}`);
      }
    }
    expect(diffs).toEqual([]);
  });

  it('the live hook (heredoc copy) matches src on every dev-corpus lane', async () => {
    // Run the real hook per prompt in an isolated project that carries the template runtime, then read the lane
    // it published to its route state.
    const hookRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'ukit-lane-hook-'));
    try {
      const tpl = path.resolve('template_project/.claude');
      await fsp.mkdir(path.join(hookRoot, '.claude'), { recursive: true });
      for (const dir of ['hooks', 'ukit']) await fsp.cp(path.join(tpl, dir), path.join(hookRoot, '.claude', dir), { recursive: true });
      // The hook drops catalog matches whose SKILL.md is absent; seed them all so skill selection matches src.
      const { ROUTE_CATALOG } = await import('../../template_project/.claude/ukit/index/route-catalog.mjs');
      for (const rel of new Set(ROUTE_CATALOG.map((entry) => entry.path))) {
        await fsp.mkdir(path.dirname(path.join(hookRoot, rel)), { recursive: true });
        await fsp.writeFile(path.join(hookRoot, rel), '# skill\n');
      }
      await fsp.writeFile(path.join(hookRoot, 'package.json'), JSON.stringify({ packageManager: 'yarn@1.22.22' }));
      for (const rel of new Set(LANE_DEV_CORPUS.map((e) => e.targetFile).filter(Boolean))) {
        await fsp.mkdir(path.dirname(path.join(hookRoot, rel)), { recursive: true });
        await fsp.writeFile(path.join(hookRoot, rel), rel.endsWith('.json') ? '{}\n' : 'export default true;\n');
      }
      const diffs = [];
      let compared = 0;
      for (const e of LANE_DEV_CORPUS) {
        execFileSync(path.join(hookRoot, '.claude', 'hooks', 'skill-router.sh'), [], {
          cwd: hookRoot,
          env: { ...process.env, CLAUDE_PROJECT_DIR: hookRoot },
          input: JSON.stringify({ prompt: e.prompt, session_id: `lane-${e.id}`, tool_input: e.targetFile ? { file_path: e.targetFile } : {} }),
          encoding: 'utf8',
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        const state = JSON.parse(await fsp.readFile(path.join(hookRoot, '.claude', 'ukit', 'skill-router-state.json'), 'utf8'));
        // The hook publishes a ladder-derived lane only when skill selection matched; otherwise it writes a
        // 'local-build' default that is not the ladder's verdict. Compare the computed lane only.
        const hookMode = state.routingContext?.executionMode ?? null;
        if (hookMode === null) continue;
        compared += 1;
        const canonical = await deriveTaskRoute({ rootDir: tmpDir, promptText: e.prompt, targetFile: e.targetFile, commandNamespace: '.claude' });
        if (hookMode !== canonical.routingContext.executionMode) diffs.push(`${e.id}: hook=${hookMode} src=${canonical.routingContext.executionMode}`);
      }
      expect(compared).toBeGreaterThanOrEqual(10);
      expect(diffs).toEqual([]);
    } finally {
      await new Promise((r) => setTimeout(r, 300));
      await fsp.rm(hookRoot, { recursive: true, force: true, maxRetries: 8, retryDelay: 50 });
    }
  }, 240_000);
});
