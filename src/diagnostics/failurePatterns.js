// failurePatterns.js — advisory failure-pattern mining over exec-ledger receipts (SI-103).
//
// What this is for: ledgers already record every verification receipt, but nothing
// distilled "which commands keep failing". This module scans
// `.ukit/storage/cache/exec-ledger/*.json`, extracts failed verification receipts,
// normalizes each command into a deterministic two-token signature, and persists the
// top patterns to `.ukit/storage/cache/failure-patterns.json` for `ukit metrics`.
//
// Contracts (asserted by tests/core/failurePatterns.test.js):
//   * NEVER THROWS. Missing dir, malformed JSON, unreadable files → zeroed/partial
//     result, no exception escapes. Artifact write failure is non-fatal: the computed
//     object is still returned.
//   * EVIDENCE-ONLY / ADVISORY. Zero writes to memory store, MEMORY.md, or routing
//     inputs — the only side effect is the last-result cache artifact.
//   * Deterministic normalization: first two whitespace tokens after any leading
//     `cd <dir> &&`, lowercased; path-like and numeric tokens collapse to `<arg>`.
//   * Same ledger-dir discipline as SPEC §4: glob `*.json`, skip
//     `gate-crash-counter.json`, `*.journal*`, `*.quarantine*`, bound by mtime.

import fs from 'node:fs/promises';
import path from 'node:path';
import { listLedgerFiles, LEDGER_DIR_REL } from './ledgerFiles.js';

const ARTIFACT_REL = path.join('.ukit', 'storage', 'cache', 'failure-patterns.json');
const MAX_PATTERNS = 10;
const MAX_EXAMPLES = 3;

// Receipt kinds that count as verification-ish evidence.
const VERIFY_KINDS = new Set(['verify', 'verification']);

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

// Leading `cd <dir> &&` (or `;` / newline): where the command ran, not what failed.
// Every alternative starts with a different character, so a long unmatched command cannot backtrack.
const CD_PREFIX_RE = /^(?:cd(?:[ \t]+(?:\\[^\r\n]|"[^"]*"|'[^']*'|[^\s;&|\\"'])+)*[ \t]*(?:&&|;|\r?\n)\s*)+/i;

// First two whitespace tokens (after any `cd` prefix), lowercased; path-like or numeric tokens become `<arg>`.
function normalizeSignature(command) {
  if (typeof command !== 'string') return null;
  const trimmed = command.trim();
  const tokens = (trimmed.replace(CD_PREFIX_RE, '') || trimmed).toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return null;
  const head = tokens.slice(0, 2).map((token) => {
    if (/^\d+(\.\d+)?$/.test(token)) return '<arg>';
    if (token.includes('/') || token.includes('\\') || token.endsWith('.js')
      || token.endsWith('.ts') || token.endsWith('.json')) {
      return '<arg>';
    }
    return token;
  });
  return head.join(' ');
}

// Extract failure events from one parsed ledger. A failure event is a receipt with
// `success === false` on a verification-ish kind carrying a `command`, OR (when the
// ledger declares `verificationFailed === true`) any FAILED receipt carrying a
// `command` — a succeeded receipt is never a failure event.
function failureCommands(ledger) {
  if (!isObject(ledger) || !Array.isArray(ledger.receipts)) return [];
  const out = [];
  for (const receipt of ledger.receipts) {
    if (!isObject(receipt) || typeof receipt.command !== 'string') continue;
    const verifyFail = receipt.success === false && VERIFY_KINDS.has(receipt.kind);
    const ledgerFlagged = ledger.verificationFailed === true && receipt.success === false;
    if (verifyFail || ledgerFlagged) {
      out.push({ command: receipt.command, file: receipt.file, exitCode: receipt.exitCode, timedOut: receipt.timedOut === true });
    }
  }
  return out;
}

async function writeArtifact(filePath, result) {
  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.failure-patterns-${process.pid}-${Math.random().toString(16).slice(2)}.tmp`);
  try {
    // A read-only report must not create `.ukit/` in a folder UKit was never installed into.
    await fs.access(path.dirname(dir));
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(tmp, JSON.stringify(result, null, 2));
    await fs.rename(tmp, filePath);
  } catch {
    // Non-fatal: artifact is advisory; the computed result is still returned.
    await fs.rm(tmp, { force: true }).catch(() => {});
  }
}

/**
 * Mine verification-failure patterns from exec-ledger receipts.
 *
 * @param {string} projectRoot repository root containing `.ukit/storage/cache/exec-ledger/`.
 * @param {{ limitLedgers?: number, minCount?: number }} [options]
 * @returns {Promise<{generatedAt: string, ledgersScanned: number,
 *   ledgersWithFailures: number,
 *   patterns: Array<{signature: string, count: number, sessions: number,
 *     commands: string[], files: string[], exitCodes: number[], timedOut?: true}>}>} never throws.
 */
export async function mineFailurePatterns(projectRoot, { limitLedgers = 500, minCount = 2, write = true } = {}) {
  const result = {
    generatedAt: new Date().toISOString(),
    ledgersScanned: 0,
    ledgersWithFailures: 0,
    patterns: [],
  };

  try {
    const dir = path.join(projectRoot, LEDGER_DIR_REL);
    const names = await listLedgerFiles(dir, limitLedgers);
    const groups = new Map();

    for (const name of names) {
      let ledger;
      try {
        ledger = JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
      } catch {
        continue; // malformed/unreadable ledger — skip, never throw
      }
      result.ledgersScanned += 1;

      const failures = failureCommands(ledger);
      if (failures.length === 0) continue;
      result.ledgersWithFailures += 1;
      const sessionId = typeof ledger.sessionId === 'string' ? ledger.sessionId : null;

      for (const { command, file, exitCode, timedOut } of failures) {
        const signature = normalizeSignature(command);
        if (!signature) continue;
        let group = groups.get(signature);
        if (!group) {
          group = { signature, count: 0, sessions: new Set(), commands: [], files: [], exitCodes: new Set(), timedOut: false };
          groups.set(signature, group);
        }
        group.count += 1;
        // Real failure evidence: non-zero exit status the host reported (e.g. 124 = timeout(1)).
        if (Number.isInteger(exitCode) && exitCode !== 0) group.exitCodes.add(exitCode);
        if (timedOut) group.timedOut = true; // host-structured timeout marker on the receipt
        if (sessionId) group.sessions.add(sessionId);
        if (group.commands.length < MAX_EXAMPLES && !group.commands.includes(command)) {
          group.commands.push(command);
        }
        if (typeof file === 'string' && group.files.length < MAX_EXAMPLES && !group.files.includes(file)) {
          group.files.push(file);
        }
      }
    }

    result.patterns = [...groups.values()]
      .filter((g) => g.count >= minCount)
      .sort((a, b) => b.count - a.count || a.signature.localeCompare(b.signature))
      .slice(0, MAX_PATTERNS)
      .map((g) => ({
        signature: g.signature,
        count: g.count,
        sessions: g.sessions.size,
        commands: g.commands,
        files: g.files,
        exitCodes: [...g.exitCodes].sort((a, b) => a - b),
        ...(g.timedOut ? { timedOut: true } : {}),
      }));
  } catch {
    // Any unexpected failure → return whatever was computed so far.
  }

  // write:false — read-only callers (e.g. a dry-run proposal listing) must not leave the artifact behind.
  if (write) await writeArtifact(path.join(projectRoot, ARTIFACT_REL), result);
  return result;
}
