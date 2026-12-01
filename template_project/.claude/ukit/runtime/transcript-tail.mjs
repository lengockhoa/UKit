// transcript-tail.mjs — bounded, reverse-safe JSONL tail reader (H04).
//
// scanTranscriptTail(path, { maxBytes, signal }) ->
//   Promise<{ entries, truncated, bytesRead }>
//
// Why this exists: the context-window-guard hook used to stat/read/split up to 24 MiB of
// live transcript synchronously on every UserPromptSubmit. This module is the async,
// hard-capped replacement: seek near the end of the file, read at most `maxBytes`, skip a
// partial first line, and parse complete records only.
//
// Failure posture is FAIL-OPEN, always: concurrent growth/truncation, vanished files,
// permission errors, and aborts all RESOLVE (with whatever was read, or an empty result)
// — scanTranscriptTail never throws and never prints a stack trace. Callers are advisory
// hooks; a lost measurement must never block a prompt.

import fsp from 'node:fs/promises';

// Hard ceiling on bytes read per scan. Well under the old 24 MiB synchronous read, and
// the same order as compact-threshold.mjs's BOUNDARY_TAIL_BYTES so one number describes
// a UKit tail scan. No config knob exists for byte caps (compact.hardCapTokens is tokens),
// so this constant IS the ceiling; tests pin it below 24 MiB.
export const DEFAULT_TAIL_MAX_BYTES = 4 * 1024 * 1024;

const EMPTY_RESULT = () => ({ entries: [], truncated: false, bytesRead: 0 });

function positiveInteger(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value > 0
    ? value
    : fallback;
}

async function scanOnce(filePath, maxBytes) {
  const cap = Math.min(positiveInteger(maxBytes, DEFAULT_TAIL_MAX_BYTES), DEFAULT_TAIL_MAX_BYTES);
  const stat = await fsp.stat(filePath);
  if (!stat.isFile() || stat.size <= 0) {
    return EMPTY_RESULT();
  }
  const start = Math.max(0, stat.size - cap);
  const length = Math.min(cap, stat.size);
  const truncated = start > 0;
  // Read one byte BEFORE the window: when it is a newline the window starts exactly on a
  // record boundary and its first line is complete (must not be dropped as a partial).
  const readStart = truncated ? start - 1 : 0;
  const readLength = truncated ? length + 1 : length;
  const handle = await fsp.open(filePath, 'r');
  let bytesRead = 0;
  let text = '';
  try {
    const buffer = Buffer.allocUnsafe(readLength);
    ({ bytesRead } = await handle.read(buffer, 0, readLength, readStart));
    text = buffer.toString('utf8', 0, bytesRead);
  } finally {
    try {
      await handle.close();
    } catch { /* a racing writer/truncator may have invalidated the handle already */ }
  }

  // A tail read almost certainly starts mid-record: drop everything before the first
  // complete line. If the window holds no newline at all, nothing parseable is in it.
  let payload = text;
  if (truncated) {
    // text[0] is the byte just before the window; its first newline ends the partial (or
    // empty, when the window is boundary-aligned) leading line.
    const firstNewline = text.indexOf('\n');
    if (firstNewline === -1) {
      return { entries: [], truncated: true, bytesRead: Math.max(0, bytesRead - 1) };
    }
    payload = text.slice(firstNewline + 1);
  }

  // Parse complete records only; partial or non-JSON lines are skipped, exactly like the
  // consumers that previously split the raw text did. An unterminated final line that
  // still parses (writer flushed the record, newline pending) is a complete record.
  const entries = [];
  for (const line of payload.split('\n')) {
    if (!line) continue;
    try {
      entries.push(JSON.parse(line));
    } catch { /* partial or non-JSON record — skip */ }
  }
  return { entries, truncated, bytesRead: truncated ? Math.max(0, bytesRead - 1) : bytesRead };
}

export async function scanTranscriptTail(transcriptPath, { maxBytes, signal } = {}) {
  if (typeof transcriptPath !== 'string' || !transcriptPath.trim()) {
    return EMPTY_RESULT();
  }
  if (signal?.aborted) {
    return EMPTY_RESULT();
  }
  // Race the scan against the abort signal so a deadline (e.g. the hook's 3 s
  // self-deadline) abandons an in-flight read instead of waiting on it.
  let onAbort;
  const aborted = new Promise((resolve) => {
    onAbort = () => resolve(EMPTY_RESULT());
    try {
      signal?.addEventListener('abort', onAbort, { once: true });
    } catch {
      resolve(EMPTY_RESULT());
    }
  });
  try {
    return await Promise.race([scanOnce(transcriptPath, maxBytes), aborted]);
  } catch {
    // Unreadable transcript (first prompt of a session, permissions, races, aborts).
    // Nothing to measure; fail open with an empty result.
    return EMPTY_RESULT();
  } finally {
    try {
      signal?.removeEventListener('abort', onAbort);
    } catch { /* signal went away between add and remove */ }
  }
}
