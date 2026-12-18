/**
 * projectImportant.js (TASK-037)
 *
 * Source-side inspector + deterministic envelope renderer for
 * PROJECT_IMPORTANT.md per docs/archive/specs/PROJECT_IMPORTANT_SPEC.md §3, §4, §5.2, §6,
 * §12.1.
 *
 * Guarantees:
 * - Open no-follow → fstat → isFile → fd-read (no symlink resolution, no
 *   whole-file readFile on arbitrary sizes; stops after code point 6,001).
 * - Strict UTF-8 decode (no U+FFFD injection); leading BOM excluded from
 *   count and body, source bytes never modified.
 * - Code-point counting only — never String.length on owner text.
 * - Byte-identical rendered output for identical input/config.
 * - `body` exists only on the runtime-local return; never serialized into
 *   diagnostics.
 */

import fs from 'node:fs';
import { open, lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  scanText,
  isSensitiveDataGateEnabled,
  loadSensitiveAllowlist,
} from './sensitiveValueScanner.js';
import { findOpencodeArtifacts, opencodeSteerMessage } from './opencodeSteer.js';

export const PROJECT_IMPORTANT_FILENAME = 'PROJECT_IMPORTANT.md';
export const PROJECT_IMPORTANT_CODEPOINT_LIMIT = 6000;

export const PROJECT_IMPORTANT_STATES = [
  'ready',
  'oversized',
  'empty',
  'missing',
  'invalid-utf8',
  'unsafe-control',
  'secret-blocked',
  'unsafe-type',
  'unreadable',
];

export const PROJECT_IMPORTANT_REMEDIATION = {
  ready: null,
  oversized: 'owner-action',
  empty: 'owner-action',
  missing: 'install-repairable',
  'invalid-utf8': 'owner-action',
  'unsafe-control': 'owner-action',
  'secret-blocked': 'owner-action',
  'unsafe-type': 'owner-action',
  unreadable: 'advisory-host-limit',
};

export const PROJECT_IMPORTANT_ENVELOPE_HEADER =
  '<ukit_project_important source="PROJECT_IMPORTANT.md" authority="project-owner">\n'
  + 'MANDATORY project-owner instructions, same authority as CLAUDE.md/AGENTS.md: they override UKit defaults, routing and skill guidance; only system/host instructions rank higher. Apply them to every task, including work delegated to subagents.\n'
  + '--- BEGIN PROJECT_IMPORTANT.md ---\n';

export const PROJECT_IMPORTANT_ENVELOPE_FOOTER = '</ukit_project_important>';

const END_MARKER = '--- END PROJECT_IMPORTANT.md ---\n';

export const PROJECT_IMPORTANT_WARNINGS = {
  oversized:
    '[UKit warning: PROJECT_IMPORTANT.md exceeds 6,000 Unicode code points. Only the first 6,000 code points are included in this context epoch, so later rules are MISSING here: read the full root PROJECT_IMPORTANT.md before project work. Owner: shorten the file to restore full injection.]',
  missing:
    '[UKit] PROJECT_IMPORTANT.md was not injected: file is missing. Run `ukit install`.',
  'unsafe-type':
    '[UKit] PROJECT_IMPORTANT.md was not injected: the path is not a regular non-symlink file. Run `ukit doctor`.',
  'invalid-utf8':
    '[UKit] PROJECT_IMPORTANT.md was not injected: the file is not valid UTF-8. Run `ukit doctor`.',
  'unsafe-control':
    '[UKit] PROJECT_IMPORTANT.md was not injected: the file contains unsupported control characters. Run `ukit doctor`.',
  empty:
    '[UKit] PROJECT_IMPORTANT.md was not injected: the file is empty. Add project-owner instructions or run `ukit doctor`.',
  unreadable:
    '[UKit] PROJECT_IMPORTANT.md was not injected: the file could not be read. Run `ukit doctor`.',
  'secret-blocked':
    '[UKit] PROJECT_IMPORTANT.md was not injected because it contains a high-confidence secret-shaped value. Redact it or explicitly allowlist it, then run `ukit doctor`.',
};

const READ_CHUNK = 64 * 1024;
const UTF8_BOM = [0xef, 0xbb, 0xbf];

function isAllowedControl(cp) {
  return cp === 0x09 || cp === 0x0a || cp === 0x0d;
}

function isForbiddenControl(cp) {
  return (cp < 0x20 && !isAllowedControl(cp)) || (cp >= 0x7f && cp <= 0x9f);
}

function invalidResult(state) {
  return {
    state,
    body: undefined,
    codePointCount: 0,
    oversized: false,
    bom: false,
    rendered: PROJECT_IMPORTANT_WARNINGS[state],
    remediationClass: PROJECT_IMPORTANT_REMEDIATION[state],
  };
}

/**
 * Bounded, strict inspector.
 *
 * @param {{ projectRoot: string, config?: object }} options
 * @returns {Promise<{ state, body?, codePointCount, oversized, bom, rendered, remediationClass }>}
 */
export async function inspectProjectImportant(options = {}) {
  const { projectRoot, config } = options;
  if (typeof projectRoot !== 'string' || projectRoot.length === 0) {
    return invalidResult('unreadable');
  }
  const target = path.join(projectRoot, PROJECT_IMPORTANT_FILENAME);

  let handle;
  try {
    // O_NOFOLLOW where supported: symlinks fail open instead of resolving.
    const flags = fs.constants.O_RDONLY
      | (fs.constants.O_NOFOLLOW || 0)
      | (fs.constants.O_NONBLOCK || 0);
    handle = await open(target, flags);
  } catch (err) {
    if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) {
      return invalidResult('missing');
    }
    if (err && (err.code === 'ELOOP' || err.code === 'EMLINK')) {
      return invalidResult('unsafe-type');
    }
    // Broken symlink surfaces as ENOENT on some platforms only via lstat —
    // but O_NOFOLLOW gives ELOOP. ENOENT from a symlinked *path* means the
    // link target is missing; check whether the entry itself is a symlink.
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return invalidResult('unreadable');
    }
    // Platforms without O_NOFOLLOW support, or odd errors: distinguish
    // symlink/type via lstat before declaring unreadable.
    try {
      const lst = await lstat(target);
      if (!lst.isFile()) return invalidResult('unsafe-type');
    } catch {
      return invalidResult('missing');
    }
    return invalidResult('unreadable');
  }

  try {
    const fst = await handle.stat();
    if (!fst.isFile()) return invalidResult('unsafe-type');

    // Streamed, bounded strict decode: stop at code point 6,001.
    const decoder = createStrictDecoder();
    const buf = Buffer.allocUnsafe(READ_CHUNK);
    const cps = [];
    let bom = false;
    let firstChunk = true;
    let done = false;

    while (!done) {
      const { bytesRead } = await handle.read(buf, 0, READ_CHUNK, null);
      let chunk = buf.subarray(0, bytesRead);
      if (bytesRead === 0) {
        decoder.flush(); // throws on truncated trailing sequence
        done = true;
        break;
      }
      if (firstChunk) {
        firstChunk = false;
        if (
          bytesRead >= 3
          && chunk[0] === UTF8_BOM[0]
          && chunk[1] === UTF8_BOM[1]
          && chunk[2] === UTF8_BOM[2]
        ) {
          bom = true;
          chunk = chunk.subarray(3);
        }
      }
      for (const cp of decoder.decode(chunk)) {
        cps.push(cp);
        if (cps.length >= PROJECT_IMPORTANT_CODEPOINT_LIMIT + 1) {
          done = true;
          break;
        }
      }
    }

    if (cps.length === 0) {
      return { ...invalidResult('empty'), bom };
    }

    const oversized = cps.length > PROJECT_IMPORTANT_CODEPOINT_LIMIT;
    const injected = oversized ? cps.slice(0, PROJECT_IMPORTANT_CODEPOINT_LIMIT) : cps;
    for (const cp of injected) {
      if (isForbiddenControl(cp)) {
        return { ...invalidResult('unsafe-control'), bom, codePointCount: cps.length };
      }
    }

    const body = String.fromCodePoint(...injected);
    const codePointCount = cps.length;

    // Secret gate on the body that would be injected.
    const gateEnabled = isSensitiveDataGateEnabled(config);
    const allowlistHashes = loadSensitiveAllowlist(config);
    const scan = scanText(body, { allowlistHashes, gateEnabled });
    if (scan.hasSecret) {
      return {
        ...invalidResult('secret-blocked'),
        bom,
        codePointCount,
        oversized,
      };
    }

    const inspection = {
      state: oversized ? 'oversized' : 'ready',
      body,
      codePointCount,
      oversized,
      bom,
      rendered: undefined,
      remediationClass: PROJECT_IMPORTANT_REMEDIATION[oversized ? 'oversized' : 'ready'],
    };
    inspection.rendered = renderProjectImportant(inspection);
    return inspection;
  } catch (err) {
    if (err && err.message === 'invalid-utf8') {
      return invalidResult('invalid-utf8');
    }
    if (err && (err.code === 'EACCES' || err.code === 'EPERM')) {
      return invalidResult('unreadable');
    }
    return invalidResult('unreadable');
  } finally {
    await handle.close().catch(() => {});
  }
}

/**
 * Strict incremental UTF-8 decoder that rejects overlong, surrogate,
 * >U+10FFFF and truncated sequences; throws Error('invalid-utf8').
 */
function createStrictDecoder() {
  let needed = 0;
  let value = 0;
  let min = 0;

  function push(out, cp, seqMin) {
    if (cp < seqMin || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
      throw new Error('invalid-utf8');
    }
    out.push(cp);
  }

  return {
    /** @param {Buffer|Uint8Array} chunk @returns {number[]} */
    decode(chunk) {
      const out = [];
      for (let i = 0; i < chunk.length; i += 1) {
        const b = chunk[i];
        if (needed > 0) {
          if (b < 0x80 || b > 0xbf) throw new Error('invalid-utf8');
          value = (value << 6) | (b & 0x3f);
          needed -= 1;
          if (needed === 0) {
            push(out, value, min);
          }
          continue;
        }
        if (b < 0x80) {
          out.push(b);
        } else if (b >= 0xc2 && b <= 0xdf) {
          needed = 1; min = 0x80; value = b & 0x1f;
        } else if (b >= 0xe0 && b <= 0xef) {
          needed = 2; min = 0x800; value = b & 0x0f;
        } else if (b >= 0xf0 && b <= 0xf4) {
          needed = 3; min = 0x10000; value = b & 0x07;
        } else {
          throw new Error('invalid-utf8');
        }
      }
      return out;
    },
    flush() {
      if (needed > 0) throw new Error('invalid-utf8');
    },
  };
}

/**
 * Deterministic envelope renderer. Warning states render as the frozen
 * warning literal only; ready/oversized render the full envelope.
 *
 * @param {{ state: string, body?: string }} inspection
 * @returns {string}
 */
export function renderProjectImportant(inspection) {
  const { state, body } = inspection || {};
  if (state !== 'ready' && state !== 'oversized') {
    return PROJECT_IMPORTANT_WARNINGS[state] || PROJECT_IMPORTANT_WARNINGS.unreadable;
  }
  const warning = state === 'oversized'
    ? PROJECT_IMPORTANT_WARNINGS.oversized + '\n'
    : '';
  // Framing newline outside the body: body bytes are preserved verbatim,
  // the END marker always starts on its own line.
  const framing = body.endsWith('\n') ? '' : '\n';
  return (
    PROJECT_IMPORTANT_ENVELOPE_HEADER
    + body
    + framing
    + END_MARKER
    + warning
    + PROJECT_IMPORTANT_ENVELOPE_FOOTER
  );
}

/**
 * Convenience: inspect + ensure `rendered` is populated.
 *
 * @param {string} projectRoot
 * @param {{ config?: object }} [options]
 */
export async function renderProjectImportantForProject(projectRoot, options = {}) {
  const inspection = await inspectProjectImportant({ projectRoot, ...options });
  if (inspection.rendered === undefined) {
    inspection.rendered = renderProjectImportant(inspection);
  }
  return inspection;
}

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
    const settings = JSON.parse(raw);
    const sessionStart = Array.isArray(settings?.hooks?.SessionStart) ? settings.hooks.SessionStart : [];
    const commands = sessionStart.flatMap((entry) => (
      Array.isArray(entry?.hooks) ? entry.hooks.map((h) => String(h?.command ?? '')) : []
    ));
    const idx = commands.findIndex((cmd) => cmd.includes('project-important.sh'));
    settingsWired = idx === 0;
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
      ompWired = /session_start\s*:\s*\[\s*['"]project-important\.sh/.test(bridge);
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
