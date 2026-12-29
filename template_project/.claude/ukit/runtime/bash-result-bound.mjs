// Upper bound for one Bash result that output-compression.mjs passes through as it is (file reads,
// patches, chained commands). The start and the end stay word for word, the middle is replaced by a
// marker with the exact command that prints it. Nothing is cut unless the whole text is on disk.
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { withAsyncLock } from './async-lock.mjs';
import { failureLineTest } from './failure-lines.mjs';

export const DEFAULT_MAX_RESULT_CHARACTERS = 8000;
export const MIN_MAX_RESULT_CHARACTERS = 2000;
// Fetching the rest costs a call, so a cut must be worth one.
const MIN_CUT_CHARACTERS = 1000;
// Claude Code itself turns a longer output into a file and a 2,000-character preview.
const HOST_PREVIEW_CHARACTERS = 30_000;
const HEAD_SHARE = 0.6;
const MAX_KEPT_LINES = 12;
const MAX_KEPT_LINE_CHARACTERS = 200;
const KEPT_SHARE = 0.3;
const STATE_ENTRIES = 60;
const STATE_LOCK_WAIT_MS = 1500;

const PATCH_FILE_RE = /^diff --(?:git|cc|combined) /;
// Hunk text and the headers of a patch; anything else in it is another command's output.
const PATCH_TEXT_RE = /^(?:[ +\-@\\]|index |(?:old|new|deleted) |(?:rename|copy|similarity|dissimilarity) |Binary |commit |$)/;
const HOST_CUT_RE = /<persisted-output>|\[raw output: artifact:\/\/|\bRead artifact:\/\/|\[…\d+B elided…\]|\.\.\. \[\d+ (?:lines|characters) truncated\] \.\.\./;
const FILE_RE = /(?:[\w@%+~.()[\]-]*\/)*[\w@%+~()[\]-][\w@%+~.()[\]-]*\.[A-Za-z]\w{0,9}\b/g;
const RANGE_READ_RE = /(?:^|[\s;&|(])(?:sed\s+(?:-[a-zA-Z]+\s+)*['"]?\d|(?:head|tail)\s+-|awk\s[^|;]*\bNR\b)/;

export function resolveResultLimit(config) {
  const value = config?.tokenPipeline?.maxResultCharacters;
  if (value === 0) return 0;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return DEFAULT_MAX_RESULT_CHARACTERS;
  return Math.max(MIN_MAX_RESULT_CHARACTERS, Math.floor(value));
}

const quote = (value) => (/^[\w./:@%+,~-]+$/.test(value) ? value : `'${value.replaceAll("'", `'\\''`)}'`);
const isJson = (text) => {
  if (!/^\s*[[{]/.test(text)) return false;
  try { JSON.parse(text); return true; } catch { return false; }
};

// The bounded text, or null when the text should stay whole. Line numbers count from 1 in `text`,
// which is what the stored file holds.
export function boundText(text, limit, storedPath) {
  if (!limit || text.length < limit + MIN_CUT_CHARACTERS) return null;
  // Half a JSON document says nothing certain about what it is part of.
  if (isJson(text)) return null;
  const lines = text.split('\n');
  const room = limit - 400 - storedPath.length * 2;
  let head = 0;
  let headSize = 0;
  while (head < lines.length && headSize + lines[head].length + 1 <= room * HEAD_SHARE) { headSize += lines[head].length + 1; head += 1; }
  let tail = lines.length;
  let tailSize = 0;
  while (tail > head && tailSize + lines[tail - 1].length + 1 <= room - headSize) { tailSize += lines[tail - 1].length + 1; tail -= 1; }

  // In a patch the lines worth naming are the files; its text is code that may well say "error".
  const isPatch = lines.some((line) => PATCH_FILE_RE.test(line));
  const reportsFailure = failureLineTest(lines);
  const wanted = isPatch
    ? (line) => PATCH_FILE_RE.test(line) || (!PATCH_TEXT_RE.test(line) && reportsFailure(line))
    : reportsFailure;
  const wantedAt = [];
  for (let at = head; at < lines.length; at += 1) if (wanted(lines[at])) wantedAt.push(at);
  // Room for the list comes out of the end part, which can put more of these lines into the cut.
  let kept = [];
  let found = 0;
  for (let from = tail; ;) {
    found = wantedAt.filter((at) => at < tail).length;
    kept = [];
    let size = 0;
    for (const at of wantedAt.slice(0, Math.min(found, MAX_KEPT_LINES))) {
      const line = lines[at].trimEnd();
      const named = `${at + 1}: ${line.length > MAX_KEPT_LINE_CHARACTERS ? `${line.slice(0, MAX_KEPT_LINE_CHARACTERS)}…` : line}`;
      if (kept.length && size + named.length + 1 > room * KEPT_SHARE) break;
      kept.push(named);
      size += named.length + 1;
    }
    let next = from;
    while (size > 0 && next < lines.length) { size -= lines[next].length + 1; next += 1; }
    if (next <= tail) break;
    tail = next;
  }

  const cutSize = lines.slice(head, tail).reduce((sum, line) => sum + line.length + 1, 0);
  if (head === 0 || cutSize < MIN_CUT_CHARACTERS) return null;
  const fileBefore = (end) => lines.slice(0, end).findLast((line) => PATCH_FILE_RE.test(line))?.replace(PATCH_FILE_RE, '').slice(0, MAX_KEPT_LINE_CHARACTERS);
  const name = isPatch ? 'Files that start and error lines in the cut part' : 'Error lines in the cut part';
  const marker = [
    `[UKit cut ${tail - head} lines here (${cutSize} characters): lines ${head + 1}-${tail} of ${lines.length}. The whole output is in ${storedPath}`,
    `To read the cut part: sed -n '${head + 1},${tail}p' ${quote(storedPath)}]`,
    ...(isPatch ? [`[The patch is incomplete here. Above the cut it breaks off in: ${fileBefore(head) ?? 'the text before the first file'}. Below the cut it goes on in: ${fileBefore(tail) ?? 'the text before the first file'}]`] : []),
    ...(kept.length ? [`[${name}${found > kept.length ? `, first ${kept.length} of ${found}` : ''}:`, ...kept, ']'] : []),
  ];
  return [...lines.slice(0, head), ...marker, ...lines.slice(tail)].join('\n');
}

export const filesInCommand = (command) => [...new Set(String(command ?? '').match(FILE_RE) ?? [])];
const sameFile = (a, b) => a === b || a.endsWith(`/${b.replace(/^\.\//, '')}`) || b.endsWith(`/${a.replace(/^\.\//, '')}`);

// The agent is after something a cut hid: the stored file, the same output once more, or a range of
// a file from a command that was cut. Cutting that too would hide it for good.
export function isFollowUp(command, hash, cuts) {
  if (/[\\/]cache[\\/]tee[\\/]/.test(command)) return true;
  if (cuts.some((cut) => cut.hash === hash)) return true;
  if (!RANGE_READ_RE.test(command)) return false;
  const files = filesInCommand(command);
  return files.length > 0 && files.every((file) => cuts.some((cut) => cut.files?.some((other) => sameFile(file, other))));
}

const readState = async (file) => {
  try {
    const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
    return Array.isArray(parsed?.cuts) ? parsed.cuts.filter((cut) => cut && typeof cut === 'object') : [];
  } catch { return []; }
};

// The hook stdout with the bounded result, or '' to leave the output alone. `store(path, text)`
// returns the number of bytes stored, 0 when it could not; `redact(text)` is what may be stored.
export async function boundBashResult(payload, { command, stdout, exitCode, harness, config, projectRoot, cacheRoot, store, redact }) {
  const limit = resolveResultLimit(config);
  if (!limit || stdout.length < limit + MIN_CUT_CHARACTERS) return '';
  const claude = harness.startsWith('claude');
  const response = payload.tool_response;
  // A failed command stays whole, and so does what the host has already shortened or shows as a picture.
  if (Number(exitCode ?? 0) !== 0 || payload.hook_event_name === 'PostToolUseFailure') return '';
  if (response?.isError || response?.interrupted || response?.isImage || response?.persistedOutputPath || response?.backgroundTaskId) return '';
  if (response?.structuredContent || response?.content?.some?.((part) => part?.type !== 'text')) return '';
  const details = response?.details ?? payload.tool_output?.details;
  if (details?.truncation || details?.meta?.truncation || HOST_CUT_RE.test(stdout)) return '';
  if (claude && (response?.stdout !== stdout || stdout.length > HOST_PREVIEW_CHARACTERS)) return '';

  const hash = crypto.createHash('sha256').update(stdout).digest('hex').slice(0, 20);
  const owner = `${payload.session_id ?? ''}/${payload.agent_id ?? ''}`;
  const statePath = path.join(cacheRoot, 'bounded-results.json');
  if (isFollowUp(command, hash, (await readState(statePath)).filter((cut) => cut.owner === owner))) return '';

  const storedPath = path.resolve(projectRoot, cacheRoot, 'tee', `result-${hash}.log`);
  const bounded = boundText(stdout, limit, storedPath.replaceAll('\\', '/'));
  if (!bounded || redact(stdout) !== stdout) return '';
  if (await store(storedPath, stdout) !== Buffer.byteLength(stdout, 'utf8')) return '';
  if (await fs.readFile(storedPath, 'utf8').catch(() => null) !== stdout) return '';
  // Without this record a second look would be cut again, so no record means no cut.
  const files = filesInCommand(command).slice(0, 40).filter((file) => redact(file) === file);
  // Locked: parallel calls would overwrite each other's record.
  const noted = await withAsyncLock(statePath, { deadlineMs: STATE_LOCK_WAIT_MS }, async () => {
    const next = [...await readState(statePath), { owner, hash, files }].slice(-STATE_ENTRIES);
    return store(statePath, JSON.stringify({ cuts: next }));
  }).catch(() => null);
  if (!noted?.ok || !noted.value) return '';
  if (!claude) return bounded;
  return JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', updatedToolOutput: { ...response, stdout: bounded } } });
}
