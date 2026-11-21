import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createGraph, loadGraph, persistGraph } from '../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { ensureMission } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const roots = [];
export const mkRoot = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-wp3-')); roots.push(d); return d; };
export const cleanRoots = () => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); };

export async function setup(sessionKey = 's1') {
  const projectRoot = mkRoot();
  const { missionId } = ensureMission({ projectRoot, sessionKey });
  return { projectRoot, missionId, sessionKey };
}

// record + classify + persist one prompt (the capture path the hook will use)
export async function feed(ctx, text, extra = {}) {
  const r = await recordPrompt({ projectRoot: ctx.projectRoot, missionId: ctx.missionId, sessionKey: ctx.sessionKey, text, ...extra });
  const g = await loadGraph(ctx);
  const applied = g.applyPrompt(r.prompt);
  await persistGraph(g, ctx);
  return { prompt: r.prompt, applied, graph: g };
}
export { createGraph, loadGraph, persistGraph };
