/**
 * crash.js (TASK-004) — reads crashes/crash-<boot>-<seq>.json for the health and projection surfaces: synchronous fs
 * only, never throws. Reports older than CRASH_EXPIRY_MS (30 days) count as coverage.expired. Nothing in the product
 * writes these files; the capture handlers were removed because no entry point ever installed them.
 */

import fs from 'node:fs';
import path from 'node:path';

import { ioReason } from '../segments/internal.js';

export const CRASH_DIR_NAME = 'crashes';
export const CRASH_EXPIRY_MS = 30 * 24 * 60 * 60 * 1000;

const CRASH_FILE_RE = /^crash-.+\.json$/;
/** Numeric seq parsed from a crash filename (0 when absent/malformed). */
function fileSeqOf(name) {
  const m = /-(\d+)\.json$/.exec(name);
  return m ? Number(m[1]) : 0;
}

/**
 * Synchronous read of the crash directory for projection/health surfaces.
 * @returns {{ok:true,crashes:object[],coverage:{files:number,parsed:number,corrupt:number,expired:number}}
 *          |{ok:false,reason:string}}
 */
export function readCrashReports(root) {
  const empty = { files: 0, parsed: 0, corrupt: 0, expired: 0 };
  if (typeof root !== 'string' || root.length === 0) {
    return { ok: false, reason: 'invalid_root' };
  }
  const dir = path.join(root, CRASH_DIR_NAME);
  let names;
  try {
    const st = fs.lstatSync(dir);
    if (st.isSymbolicLink() || !st.isDirectory()) {
      return { ok: false, reason: 'unsupported_file_type' };
    }
    names = fs.readdirSync(dir).filter((n) => CRASH_FILE_RE.test(n));
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return { ok: true, crashes: [], coverage: empty };
    }
    return { ok: false, reason: ioReason(err) };
  }

  const nowMs = Date.now();
  const crashes = [];
  const coverage = { ...empty };
  for (const name of names) {
    coverage.files += 1;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      if (nowMs - st.mtimeMs > CRASH_EXPIRY_MS) {
        coverage.expired += 1;
        continue;
      }
      const record = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (record === null || typeof record !== 'object' || Array.isArray(record)) {
        coverage.corrupt += 1;
        continue;
      }
      coverage.parsed += 1;
      crashes.push({ file: name, mtime_ms: st.mtimeMs, record });
    } catch {
      coverage.corrupt += 1;
    }
  }
  // Newest first — mtime desc; numeric seq desc on ties so seq 10 sorts
  // after seq 9 (a lexical filename tiebreak inverts them); lexical asc
  // for deterministic order across boots when both fields tie.
  crashes.sort((a, b) => (b.mtime_ms - a.mtime_ms) || (fileSeqOf(b.file) - fileSeqOf(a.file)) || (a.file < b.file ? -1 : 1));
  return { ok: true, crashes: crashes.map((c) => c.record), coverage };
}
