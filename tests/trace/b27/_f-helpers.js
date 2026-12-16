// Shared driver for the b27 lane F evidence-producer tests (real `ukit mission` CLI + capture hook on a temp git project).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { expect, vi } from 'vitest';
import { seedGitRepo } from '../../helpers/gitSeed.js';
import { mkRoot, loadGraph } from '../../mission/_wp3-helpers.js';
import { send } from '../../mission/w84MissionJourneyHarness.js';
import { ensureMission, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const ENGINE_VARS = ['CLAUDECODE', 'UKIT_HARNESS', 'CODEX_SANDBOX', 'CODEX_HOME', 'CODEX_SESSION_ID', 'OMP_SESSION_ID', 'OMP_HOME'];
let lastHost = {};
export const hostAs = (vars) => { lastHost = vars; for (const k of [...ENGINE_VARS, ...Object.keys(process.env).filter((n) => /^(CODEX_|OMP_|CLAUDE)/.test(n))]) vi.stubEnv(k, ''); for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v); };

export const RUN = 'node -e "process.exit(0)"';
export const cli = async (c, ...argv) => {
  const lines = [];
  process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, sessionKey: c.sessionKey, log: (l) => lines.push(String(l)) });
  const code = process.exitCode || 0;
  process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
export const hash12 = (k) => crypto.createHash('sha256').update(k).digest('hex').slice(0, 12);

export async function project(prompt, sessionKey) {
  const root = mkRoot();
  fs.writeFileSync(path.join(root, '.gitignore'), '.ukit/\n.claude/\n');
  fs.writeFileSync(path.join(root, 'a.txt'), 'a\n');
  seedGitRepo(root);
  const c = { projectRoot: root, missionId: ensureMission({ projectRoot: root, sessionKey }).missionId, sessionKey };
  await send(c, prompt);
  hostAs(lastHost); // the capture hook may export its own UKIT_HARNESS hint; the verify below must see only this case's host
  expect((await loadGraph(c)).state.acs['AC-1']).toBeTruthy();
  return c;
}

// Run one rejected (unavailable) and one executed passing check, then read everything back from persisted state.
export async function produce(prompt, sessionKey) {
  const c = await project(prompt, sessionKey);
  const rej = await cli(c, 'verify', 'AC-1', 'test', 'unknown: live run not available');
  const ok = await cli(c, 'verify', 'AC-1', 'test', RUN, '--run');
  const ac = (await loadGraph(c)).state.acs['AC-1'];
  const run = readEvents(c.projectRoot, c.missionId).filter((e) => e.kind === 'verify.run');
  return { c, rej, ok, ac, run };
}

