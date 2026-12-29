/**
 * The inspector and envelope renderer of PROJECT_IMPORTANT.md live in the runtime file delivered to
 * projects and are re-exported here; this module adds only the wiring check used by status and doctor.
 */
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

import { PROJECT_IMPORTANT_FILENAME } from '../../template_project/.claude/ukit/runtime/project-important.mjs';
import { findOpencodeArtifacts, opencodeSteerMessage } from './opencodeSteer.js';
import { parseHostJson } from './fileOps.js';

export * from '../../template_project/.claude/ukit/runtime/project-important.mjs';

/**
 * TASK-044 — adapter wiring facts for status/doctor (spec §13/§14).
 *
 * Returns install + wiring facts only — never file bodies. Claude wiring is
 * always expected; omp/Codex are checked only when installed, and an
 * absent adapter is `installed:false`, never a failure. A leftover
 * `opencode.json` is no longer an adapter signal — it is detected and
 * reported via `opencodeArtifacts` + a steer warning, never wired.
 *
 * @param {string} projectRoot
 * @param {{ trackedPaths?: string[] }} [options] install.json file list, if known
 * @returns {Promise<{claude: object, omp: object, codex: object, opencodeArtifacts: string[], agentsFallback: boolean}>}
 */
export async function inspectProjectImportantWiring(projectRoot, options = {}) {
  const trackedPaths = Array.isArray(options.trackedPaths) ? options.trackedPaths : [];
  const tracked = (prefix) => trackedPaths.some((entry) => entry.startsWith(prefix));

  const runtimeModulePath = path.join(projectRoot, '.claude', 'ukit', 'runtime', 'project-important.mjs');
  const hookPath = path.join(projectRoot, '.claude', 'hooks', 'project-important.sh');
  const modulePath = path.join(projectRoot, '.claude', 'hooks', 'project-important.mjs');
  const settingsPath = path.join(projectRoot, '.claude', 'settings.json');
  const ompBridgePath = path.join(projectRoot, '.omp', 'hooks', 'pre', 'ukit-bridge.js');
  const agentsPath = path.join(projectRoot, 'AGENTS.md');

  const exists = async (p) => {
    try {
      await lstat(p);
      return true;
    } catch {
      return false;
    }
  };

  // --- Claude wiring (always expected) ---
  const runtimeModule = await exists(runtimeModulePath);
  let hookInstalled = false;
  let hookExecutable = false;
  try {
    const st = await lstat(hookPath);
    hookInstalled = st.isFile();
    // Windows has no POSIX exec bit (Node reports 0o666/0o444); hosts launch hooks via bash.
    hookExecutable = hookInstalled && (process.platform === 'win32' || (st.mode & 0o111) !== 0);
  } catch {
    // absent
  }
  let settingsWired = false;
  try {
    const raw = await readFile(settingsPath, 'utf8');
    const settings = parseHostJson(raw);
    const sessionStart = Array.isArray(settings?.hooks?.SessionStart) ? settings.hooks.SessionStart : [];
    const commands = sessionStart.flatMap((entry) => (
      Array.isArray(entry?.hooks) ? entry.hooks.map((h) => String(h?.command ?? '')) : []
    ));
    // A current install names the .mjs step (which must exist); settings written before it name the .sh.
    const first = commands[0] ?? '';
    settingsWired = first.includes('project-important.sh')
      || (first.includes('project-important.mjs') && await exists(modulePath));
  } catch {
    settingsWired = false;
  }
  const claude = {
    installed: true,
    runtimeModule,
    hookInstalled,
    hookExecutable,
    settingsWired,
    wired: runtimeModule && hookInstalled && hookExecutable && settingsWired,
  };

  // --- AGENTS.md owner-instructions pointer (shared Codex fallback) ---
  let agentsFallback = false;
  try {
    const agents = await readFile(agentsPath, 'utf8');
    agentsFallback = agents.includes('Project Owner Instructions')
      && agents.includes(PROJECT_IMPORTANT_FILENAME);
  } catch {
    agentsFallback = false;
  }

  // --- omp bridge (only when omp installed/tracked) ---
  const ompBridgeExists = await exists(ompBridgePath);
  const ompInstalled = tracked('.omp/') || ompBridgeExists || await exists(path.join(projectRoot, '.omp', 'config.yml'));
  let ompWired = false;
  if (ompInstalled && ompBridgeExists) {
    try {
      const bridge = await readFile(ompBridgePath, 'utf8');
      ompWired = /session_start\s*:\s*\[\s*['"]project-important\.(?:mjs|sh)/.test(bridge);
    } catch {
      ompWired = false;
    }
  }
  const omp = { installed: ompInstalled, wired: ompInstalled && ompWired };

  // --- Codex fallback (only when adapter installed) ---
  const codexInstalled = tracked('.codex/') || await exists(path.join(projectRoot, '.codex', 'settings.json'));
  const codex = { installed: codexInstalled, wired: codexInstalled && agentsFallback };

  // --- OpenCode steer (SPEC FR-005) — a leftover opencode.json is a user file:
  // never wired, never installed/repaired. Detect it and steer toward removal.
  const opencodeArtifacts = findOpencodeArtifacts(projectRoot);
  if (opencodeArtifacts.length > 0) {
    console.warn(opencodeSteerMessage(opencodeArtifacts));
  }

  return { claude, omp, codex, opencodeArtifacts, agentsFallback };
}
