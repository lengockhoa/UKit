// ledgerFiles.js — shared exec-ledger directory helpers (SPEC C32 §3a).
//
// Extracted from failurePatterns.js so feedbackEvents (and any future
// ledger-scanning diagnostics) share one glob/mtime discipline:
//   * glob `*.json`, skip `gate-crash-counter.json`, `*.journal*`,
//     `*.quarantine*`, bound results by mtime-desc order.

import fs from 'node:fs/promises';
import path from 'node:path';

export const LEDGER_DIR_REL = path.join('.ukit', 'storage', 'cache', 'exec-ledger');

const NON_LEDGER_FILES = new Set(['gate-crash-counter.json']);

export function isLedgerFilename(name) {
  if (typeof name !== 'string' || !name.endsWith('.json')) return false;
  if (NON_LEDGER_FILES.has(name)) return false;
  if (name.includes('.journal')) return false;
  if (name.includes('.quarantine')) return false;
  return true;
}

// Returns up to `limit` ledger filenames sorted by mtime descending.
// Missing/unreadable dir → [] (never throws).
export async function listLedgerFiles(dir, limit) {
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile() || !isLedgerFilename(entry.name)) continue;
    files.push(entry.name);
  }
  const withMtime = await Promise.all(files.map(async (name) => {
    try {
      const stat = await fs.stat(path.join(dir, name));
      return { name, mtimeMs: stat.mtimeMs };
    } catch {
      return { name, mtimeMs: 0 };
    }
  }));
  // Equal mtimes (coarse filesystem clocks, files written in one tick) tie-break on name descending, so the kept set
  // never depends on readdir order.
  withMtime.sort((a, b) => (b.mtimeMs - a.mtimeMs) || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
  // `Math.max(0, undefined)` is NaN and slice(0, NaN) is [] — an omitted limit
  // silently returned nothing. Omitted limit means "all files".
  return withMtime.slice(0, Math.max(0, limit ?? Infinity)).map((f) => f.name);
}
