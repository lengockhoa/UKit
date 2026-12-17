// Shared helpers for the batch-28 lane P tests: temp git projects + the real `ukit mission` CLI in-process,
// reading the PERSISTED graph and journal back (producer provenance lives on disk, not in the return value).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { loadGraph } from '../../../template_project/.claude/ukit/runtime/mission/graph.mjs';
import { readActive, readEvents } from '../../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../../src/cli/commands/mission.js';

const roots = [];
export const mkRoot = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-b28p-')); roots.push(d); return d; };
export const cleanRoots = () => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); };

const gitRun = (root, ...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
// A real git repo with one commit: the fixture HEAD the evidence candidate must bind to.
export function gitRepo(root) {
  gitRun(root, 'init', '-q');
  gitRun(root, 'config', 'user.email', 'b28@example.invalid');
  gitRun(root, 'config', 'user.name', 'b28');
  fs.writeFileSync(path.join(root, 'a.js'), 'export const start = 1;\n');
  gitRun(root, 'add', '.');
  gitRun(root, 'commit', '-qm', 'init');
  return gitRun(root, 'rev-parse', 'HEAD');
}
export const headOf = (root) => gitRun(root, 'rev-parse', 'HEAD');

// cliAs(root, sessionKey) -> async (...argv) => {out, code}; drives the real runMission entry point.
export const cliAs = (root, sessionKey = 'A') => async (...argv) => {
  const lines = []; const prev = process.exitCode; process.exitCode = 0;
  await runMission({ projectRoot: root, argv, log: (l) => lines.push(String(l)), sessionKey });
  const code = Number(process.exitCode) || 0; process.exitCode = prev;
  return { out: lines.join('\n'), code };
};

// withEnv(overrides, fn): runMission reads process.env at call time; every override is restored afterwards.
export async function withEnv(overrides, fn) {
  const saved = Object.fromEntries(Object.keys(overrides).map((k) => [k, process.env[k]]));
  Object.assign(process.env, overrides);
  try { return await fn(); } finally { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } }
}

export const missionOf = (root) => readActive(root).activeMissionId;
export const events = (root, kind) => readEvents(root, missionOf(root)).filter((e) => (kind instanceof RegExp ? kind.test(e.kind) : !kind || e.kind === kind));
export const graph = async (root) => loadGraph({ projectRoot: root, missionId: missionOf(root) });
// The session digest the producer stamp must carry: 12 hex of sha256, never the raw key.
export const sessionDigest = (key) => crypto.createHash('sha256').update(String(key)).digest('hex').slice(0, 12);
export const writeJson = (root, name, obj) => { fs.writeFileSync(path.join(root, name), JSON.stringify(obj)); return name; };
export const EVENTS = 'Add the export dialog to src/export.js and wire the import view in src/import.js';
