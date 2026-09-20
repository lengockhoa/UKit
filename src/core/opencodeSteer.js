// SPEC FR-004 — OpenCode support was removed. Any leftover artifact is a user
// file: UKit never installs, repairs, merges, or deletes it (only `ukit
// uninstall` may). This helper is the single source of truth for detection and
// the canonical steer message shared by projectImportant, status, and doctor.

import { existsSync } from 'node:fs';
import path from 'node:path';

// Extensible list — detection is one existsSync per known filename, no parsing.
const OPENCODE_ARTIFACT_NAMES = ['opencode.json'];

/**
 * @param {string} projectRoot
 * @returns {string[]} absolute paths of detected OpenCode artifacts
 */
export function findOpencodeArtifacts(projectRoot) {
  return OPENCODE_ARTIFACT_NAMES
    .map((name) => path.join(projectRoot, name))
    .filter((candidate) => existsSync(candidate));
}

/**
 * Canonical steer copy. Callers must print this verbatim so every surface
 * (status line, doctor WARN row, stderr warning) reads identically.
 *
 * @param {string[]} paths detected artifact paths from findOpencodeArtifacts
 * @returns {string}
 */
export function opencodeSteerMessage(paths = []) {
  const names = (Array.isArray(paths) ? paths : [])
    .map((entry) => path.basename(String(entry)))
    .filter(Boolean);
  const fileList = names.length > 0 ? names.join(' ') : 'opencode.json';
  return `[ukit] ${fileList} detected — OpenCode is no longer supported. `
    + `ukit will not install, repair, or merge this file. `
    + `Remove it manually: rm ${fileList}`;
}
