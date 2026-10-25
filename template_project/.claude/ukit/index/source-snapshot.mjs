#!/usr/bin/env node
// source-snapshot.mjs — verbatim SOURCE.md writer for the handoff create/planner phase.
//
// Roadmap-create field regression (2026-10-24): a real `claude -p /ukit:handoff-create`
// run recorded no SOURCE.md / sha256 at all, so the review chain had nothing durable to
// start from. This helper makes the snapshot step deterministic — ONE simple command,
// exclusive write, verbatim byte copy, recorded sha256 — instead of a model hand-editing
// a wrapper file (which is how the copy and the hash get lost or paraphrased).
//
// Usage:
//   node .claude/ukit/index/source-snapshot.mjs <original-path> [output-path]
//   node .claude/ukit/index/source-snapshot.mjs --check <snapshot> [original-path]
//
//   write: copies <original-path> byte-for-byte into the snapshot (default
//          docs/AI_HANDOFF/SOURCE.md, created if missing), recording the origin path,
//          the sha256 of the ORIGINAL bytes and the byte count. Exclusive create: an
//          existing snapshot is never overwritten (exit 3) — re-snapshot deliberately
//          by removing the old file first.
//   --check: re-hashes the embedded copy against the recorded SHA-256 (exit 1 on
//          mismatch/corrupt wrapper); with [original-path], also fails when the live
//          original drifted from the snapshot.
//
// Output: deterministic — no timestamps, no ambient state. Exit codes: 0 ok,
// 1 hash/drift mismatch (or --check failure), 2 usage/read error, 3 target exists.
//
// Partial-write recovery (review minor, 2026-10-24): if the write fails AFTER the
// exclusive open created the file (e.g. ENOSPC mid-write), the partial snapshot is
// removed so a plain retry does not hit the exit-3 tombstone. The file is only ever
// unlinked after THIS invocation's own `wx` open succeeded — a pre-existing snapshot
// always fails the open with EEXIST first and is never touched. `writeSnapshot` is
// also exported (main-guarded CLI) so tests can inject a torn write in-process.

import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

function isDirectRun() {
  try {
    return Boolean(process.argv[1]) && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

const BEGIN_MARKER = '<!-- BEGIN VERBATIM SOURCE — every byte below this line is the unmodified original -->';
const DEFAULT_OUTPUT = path.join('docs', 'AI_HANDOFF', 'SOURCE.md');

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

export function writeSnapshot(sourceArg, outputArg) {
  const original = path.resolve(sourceArg);
  let bytes;
  try {
    bytes = fs.readFileSync(original);
  } catch (err) {
    console.error(`source-snapshot: cannot read original ${sourceArg} (${err && err.code ? err.code : 'error'})`);
    process.exit(2);
  }
  const output = path.resolve(outputArg || DEFAULT_OUTPUT);
  const header = [
    '# SOURCE.md — verbatim source snapshot',
    '',
    `- Origin: ${original}`,
    `- SHA-256: ${sha256(bytes)}`,
    `- Bytes: ${bytes.length}`,
    '- The copy below is byte-identical to the original file. Verify with:',
    `    node .claude/ukit/index/source-snapshot.mjs --check ${output}`,
    '',
    BEGIN_MARKER,
  ];
  const snapshot = Buffer.concat([Buffer.from(header.join('\n'), 'utf8'), Buffer.from('\n', 'utf8'), bytes]);

  let fd;
  try {
    fs.mkdirSync(path.dirname(output), { recursive: true });
    // Exclusive flag: an existing snapshot is never overwritten (EEXIST → exit 3).
    fd = fs.openSync(output, 'wx');
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      console.error(`source-snapshot: refuses overwrite — ${output} already exists`);
      process.exit(3);
    }
    console.error(`source-snapshot: cannot write ${output} (${err && err.code ? err.code : 'error'})`);
    process.exit(2);
  }
  try {
    fs.writeFileSync(fd, snapshot);
    fs.closeSync(fd);
  } catch (err) {
    // The `wx` open above CREATED this file, so the partial snapshot is ours — remove
    // it so a retry does not hit exit 3. A pre-existing snapshot can never reach this
    // path: the exclusive open would already have failed with EEXIST.
    try { fs.closeSync(fd); } catch { /* already closed */ }
    try { fs.unlinkSync(output); } catch { /* best effort — report below still fires */ }
    console.error(`source-snapshot: cannot write ${output} (${err && err.code ? err.code : 'error'}) — partial snapshot removed, safe to retry`);
    process.exit(2);
  }
  console.log(`source-snapshot: wrote ${output}`);
  console.log(`source-snapshot: origin ${original}`);
  console.log(`source-snapshot: sha256 ${sha256(bytes)} (${bytes.length} bytes)`);
  process.exit(0);
}

function checkSnapshot(snapshotArg, originalArg) {
  const snapshotPath = path.resolve(snapshotArg);
  let raw;
  try {
    raw = fs.readFileSync(snapshotPath);
  } catch (err) {
    console.error(`source-snapshot: cannot read snapshot ${snapshotArg} (${err && err.code ? err.code : 'error'})`);
    process.exit(1);
  }
  // Byte-offset arithmetic must use the marker's UTF-8 byte length, not the string's
  // .length — the marker holds multi-byte dashes, and a short offset corrupts the hash.
  const markerBuf = Buffer.from(`${BEGIN_MARKER}\n`, 'utf8');
  const markerIdx = raw.indexOf(markerBuf);
  if (markerIdx < 0) {
    console.error(`source-snapshot: ${snapshotArg} has no verbatim marker — not a snapshot this tool wrote`);
    process.exit(1);
  }
  const copy = raw.subarray(markerIdx + markerBuf.length);
  const recorded = /^- SHA-256: ([0-9a-f]{64})$/m.exec(raw.toString('utf8'));
  if (!recorded) {
    console.error(`source-snapshot: ${snapshotArg} records no SHA-256 line`);
    process.exit(1);
  }
  const actual = sha256(copy);
  if (actual !== recorded[1]) {
    console.error(`source-snapshot: sha256 MISMATCH for embedded copy — recorded ${recorded[1]}, copy hashes ${actual}`);
    process.exit(1);
  }
  if (originalArg) {
    let original;
    try {
      original = fs.readFileSync(path.resolve(originalArg));
    } catch (err) {
      console.error(`source-snapshot: cannot read original ${originalArg} (${err && err.code ? err.code : 'error'})`);
      process.exit(1);
    }
    if (!original.equals(copy)) {
      console.error(`source-snapshot: DRIFT — live original ${originalArg} differs from the snapshot copy`);
      process.exit(1);
    }
  }
  console.log(`source-snapshot: ok — copy matches recorded sha256 ${actual}${originalArg ? ' and the live original' : ''}`);
  process.exit(0);
}

// Main guard: the CLI dispatch only runs when executed directly, so tests can import
// the exported helpers without triggering a write.
const isMain = isDirectRun();

if (isMain) {
  const [, , first, second, third] = process.argv;
  if (first === '--check') {
    if (!second) {
      console.error('usage: source-snapshot.mjs --check <snapshot> [original-path]');
      process.exit(2);
    }
    checkSnapshot(second, third);
  } else if (first) {
    writeSnapshot(first, second);
  } else {
    console.error('usage: source-snapshot.mjs <original-path> [output-path]');
    console.error('       source-snapshot.mjs --check <snapshot> [original-path]');
    process.exit(2);
  }
}
