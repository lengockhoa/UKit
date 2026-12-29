/**
 * project-important.mjs (TASK-038)
 *
 * Installed-runtime mirror of src/core/projectImportant.js — inspector +
 * deterministic envelope renderer for PROJECT_IMPORTANT.md per
 * docs/PROJECT_IMPORTANT_SPEC.md §3, §4, §5.2, §6, §12.1.
 *
 * Deliberate mirror: the installed runtime cannot import package source, so
 * this file keeps the same constants, state names, scanner semantics, and
 * 6,000-character output as the source module; drift is locked out by
 * tests/consistency/projectImportantRuntimeParity.test.js (spec §12.2).
 *
 * Guarantees:
 * - Open no-follow → fstat → isFile → fd-read (no symlink resolution, no
 *   whole-file readFile on arbitrary sizes; stops after character 6,001).
 * - The limit counts UTF-16 units, as Claude Code counts hook output (an emoji
 *   or other astral character counts 2); a surrogate pair is never split.
 * - Strict UTF-8 decode (no U+FFFD injection); leading BOM excluded from
 *   count and body, source bytes never modified.
 * - Counting on decoded code points (units = 1 or 2 each), never on bytes.
 * - Byte-identical rendered output for identical input/config.
 * - `body` exists only on the runtime-local return; never serialized into
 *   diagnostics.
 * - Fail-open: no documented entry point throws; unexpected errors surface
 *   as the deterministic `unreadable` warning so the hook contract stays
 *   exit-0.
 */

import fs from 'node:fs';
import { open, lstat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  scanText,
  isSensitiveDataGateEnabled,
  loadSensitiveAllowlist,
} from './sensitive-value-scanner.mjs';

// Hook-context self-deadline (2.4.1 orphan-leak class): armed ONLY on direct
// CLI invocation (see the argv[1] guard at the bottom) — never at import time.
// An import-time process.exit timer races the importer's own §8-announcing
// deadline and exits the host hook silently (BUG-C23-04 class).

export const PROJECT_IMPORTANT_FILENAME = 'PROJECT_IMPORTANT.md';
// Counted in UTF-16 units (the name is kept for callers): 6,000 emoji would be 12,000 characters to the host.
export const PROJECT_IMPORTANT_CODEPOINT_LIMIT = 6000;
const units = (cp) => (cp > 0xffff ? 2 : 1);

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
    '[UKit warning: PROJECT_IMPORTANT.md exceeds 6,000 characters (UTF-16 units; an emoji counts 2). Only the first 6,000 are included in this context epoch, so later rules are MISSING here: read the full root PROJECT_IMPORTANT.md before project work. Owner: shorten the file to restore full injection.]',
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

    // Streamed, bounded strict decode: stop past 6,000 UTF-16 units.
    const decoder = createStrictDecoder();
    const buf = Buffer.allocUnsafe(READ_CHUNK);
    const cps = [];
    let unitCount = 0;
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
        unitCount += units(cp);
        if (unitCount >= PROJECT_IMPORTANT_CODEPOINT_LIMIT + 1) {
          done = true;
          break;
        }
      }
    }

    if (cps.length === 0) {
      return { ...invalidResult('empty'), bom };
    }

    const oversized = unitCount > PROJECT_IMPORTANT_CODEPOINT_LIMIT;
    let injected = cps;
    if (oversized) {
      let room = PROJECT_IMPORTANT_CODEPOINT_LIMIT;
      let n = 0;
      while (n < cps.length && room - units(cps[n]) >= 0) { room -= units(cps[n]); n += 1; }
      injected = cps.slice(0, n);
    }
    for (const cp of injected) {
      if (isForbiddenControl(cp)) {
        return { ...invalidResult('unsafe-control'), bom, codePointCount: cps.length };
      }
    }

    const body = String.fromCodePoint(...injected);
    const codePointCount = cps.length;
    const characterCount = unitCount;

    // Secret gate on the body that would be injected.
    const gateEnabled = isSensitiveDataGateEnabled(config);
    const allowlistHashes = loadSensitiveAllowlist(config);
    const scan = scanText(body, { allowlistHashes, gateEnabled });
    if (scan.hasSecret) {
      return {
        ...invalidResult('secret-blocked'),
        bom,
        codePointCount,
        characterCount,
        oversized,
      };
    }

    const inspection = {
      state: oversized ? 'oversized' : 'ready',
      body,
      codePointCount,
      characterCount,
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
 * Fail-open: any internal render error degrades to the deterministic
 * `unreadable` warning — no throw escapes this entry point.
 *
 * @param {{ state: string, body?: string }} inspection
 * @returns {string}
 */
export function renderProjectImportant(inspection) {
  try {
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
  } catch {
    return PROJECT_IMPORTANT_WARNINGS.unreadable;
  }
}

/**
 * Convenience: inspect + ensure `rendered` is populated.
 * Fail-open: an unexpected inspector/render error degrades to the
 * deterministic `unreadable` result instead of throwing.
 *
 * @param {string} projectRoot
 * @param {{ config?: object }} [options]
 */
export async function renderProjectImportantForProject(projectRoot, options = {}) {
  try {
    const inspection = await inspectProjectImportant({ projectRoot, ...options });
    if (inspection.rendered === undefined) {
      inspection.rendered = renderProjectImportant(inspection);
    }
    return inspection;
  } catch {
    return invalidResult('unreadable');
  }
}

// CLI entry (TASK-041, spec §9): `node project-important.mjs` prints the
// deterministic rendered envelope — or the frozen invalid-state warning — for
// the resolved project root. Advisory fail-open: any unexpected error degrades
// to the deterministic `unreadable` warning and the process still exits 0, so a
// SessionStart hook can never block the session on a renderer fault.
if (
  process.argv[1]
  && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  // Self-deadline for direct hook invocation only (see note at top).
  const HOOK_DEADLINE_MS = Number.parseInt(process.env.UKIT_HOOK_DEADLINE_MS || '', 10);
  if (Number.isFinite(HOOK_DEADLINE_MS) && HOOK_DEADLINE_MS > 0) {
    setTimeout(() => process.exit(0), HOOK_DEADLINE_MS).unref();
  }
  try {
    const projectRoot = process.env.UKIT_PROJECT_ROOT
      || process.env.CLAUDE_PROJECT_DIR
      || process.cwd();
    const inspection = await renderProjectImportantForProject(projectRoot);
    process.stdout.write(`${inspection.rendered ?? PROJECT_IMPORTANT_WARNINGS.unreadable}\n`);
  } catch {
    process.stdout.write(`${PROJECT_IMPORTANT_WARNINGS.unreadable}\n`);
  }
}
