import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import fsp from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'templates', '.claude', 'hooks', 'context-window-guard.sh');
const MIRROR = path.join(PROJECT_ROOT, '.claude', 'hooks', 'context-window-guard.sh');

let sandbox;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-ctx-guard-'));
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function setCap(hardCapTokens) {
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ compact: { hardCapTokens } }),
  );
}

/** Build a JSONL transcript. `chars` is the approximate content size per message. */
function writeTranscript(entries) {
  const file = path.join(sandbox, 'transcript.jsonl');
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`);
  return file;
}

function userEntry(chars, extra = {}) {
  return { type: 'user', message: { role: 'user', content: 'x'.repeat(chars) }, ...extra };
}

/** H04 fixture: a >24 MiB transcript — one giant line plus `count` small JSONL records. */
function buildGiantTranscript(name, count) {
  const file = path.join(sandbox, name);
  const giant = 'A'.repeat(23 * 1024 * 1024);
  const records = Array.from({ length: count }, (_, seq) => JSON.stringify({
    seq,
    type: 'user',
    message: { role: 'user', content: 'x'.repeat(8000) },
  }));
  fs.writeFileSync(file, `${giant}\n${records.join('\n')}\n`);
  return file;
}

function assistantEntryWithModel(model, extra = {}) {
  return { type: 'assistant', message: { role: 'assistant', model, content: 'ok' }, ...extra };
}

function runHook(payload) {
  const result = spawnSync('bash', [HOOK], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 20000,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('context-window-guard.sh', () => {
  it('stays silent well below the cap', () => {
    setCap(160_000);
    const transcript = writeTranscript([userEntry(1000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
  });

  it('warns between 80% and 100% of the cap', () => {
    // ~4 chars/token: 400k chars ~= 100k tokens, i.e. 83% of a 120k cap.
    setCap(120_000);
    const transcript = writeTranscript([userEntry(400_000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT WARNING/);
    expect(res.stdout).not.toMatch(/UKIT CONTEXT ALERT/);
  });

  it('escalates to ALERT at or over the cap', () => {
    setCap(50_000);
    const transcript = writeTranscript([userEntry(400_000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(res.stdout).toMatch(/exceeds the context window/);
  });

  it('counts only content after the last compact_boundary', () => {
    // Everything before the boundary is summarised away and NOT in the live context.
    // Counting it is what makes naive whole-file size estimates useless.
    setCap(50_000);
    const transcript = writeTranscript([
      userEntry(4_000_000),
      { type: 'system', subtype: 'compact_boundary' },
      userEntry(1000),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
  });

  it('reports subagent entries separately without inflating the main estimate', () => {
    setCap(50_000);
    const transcript = writeTranscript([
      userEntry(400_000),
      userEntry(400_000, { isSidechain: true }),
      userEntry(400_000, { isSidechain: true }),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toMatch(/2 subagent entries/);
    // 800k sidechain chars must NOT be added to the main window estimate.
    const reported = Number(res.stdout.match(/~([\d,]+) tokens/)[1].replace(/,/g, ''));
    expect(reported).toBeLessThan(120_000);
  });

  it('notes a routine gateway swap in one line, even under low context, with tool-retry guidance', () => {
    // Assistant entries record the REAL model that served them. A swapping gateway
    // (limit hit -> different vendor model behind the alias) shows up as two model
    // names in one live window. Swapping is routine ops, so the note is ONE line that
    // says keep working and retry errored tool calls — not a multi-line incident block.
    setCap(160_000);
    const transcript = writeTranscript([
      assistantEntryWithModel('gpt-5.6-terra'),
      userEntry(500),
      assistantEntryWithModel('gpt-5.6-terra'),
      userEntry(500),
      assistantEntryWithModel('glm-5.3'),
      userEntry(500),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/GATEWAY/);
    expect(res.stdout).toMatch(/gpt-5.6-terra/);
    expect(res.stdout).toMatch(/glm-5.3/);
    expect(res.stdout).toMatch(/do not restart/i);
    expect(res.stdout).toMatch(/call it again/i);
    expect(res.stdout.trim().split('\n')).toHaveLength(1);
  });

  it('stays quiet while the alias keeps flip-flopping within the cooldown', () => {
    // A gateway whose backend alias changes continuously must not emit a note per swap.
    setCap(160_000);
    const first = writeTranscript([
      assistantEntryWithModel('model-a'),
      assistantEntryWithModel('model-b'),
    ]);
    expect(runHook({ transcript_path: first }).stdout).toMatch(/GATEWAY/);

    const flip = writeTranscript([
      assistantEntryWithModel('model-b'),
      assistantEntryWithModel('model-a'),
    ]);
    expect(runHook({ transcript_path: flip }).stdout).not.toMatch(/GATEWAY/);
  });

  it('stays silent when one model served the whole live window', () => {
    setCap(160_000);
    const transcript = writeTranscript([
      assistantEntryWithModel('glm-5.3'),
      userEntry(500),
      assistantEntryWithModel('glm-5.3'),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
  });

  it('ignores models from before the last compact boundary', () => {
    setCap(160_000);
    const transcript = writeTranscript([
      assistantEntryWithModel('old-model'),
      { type: 'system', subtype: 'compact_boundary' },
      assistantEntryWithModel('glm-5.3'),
      userEntry(500),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toBe('');
  });

  it('is advisory only — never blocks the prompt', () => {
    // exit 2 on UserPromptSubmit would strand the user: the context is already
    // accumulated, and /compact fails the same way once it is too large to summarise.
    setCap(1);
    const transcript = writeTranscript([userEntry(400_000)]);
    expect(runHook({ transcript_path: transcript }).status).toBe(0);
  });

  it('falls back to the shipped 500k default when config is missing or unreadable', () => {
    const transcript = writeTranscript([userEntry(1_640_000)]); // ~410k tokens = 82%
    fs.rmSync(path.join(sandbox, '.ukit', 'storage', 'config.json'), { force: true });
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toMatch(/500,000 cap/);
  });

  it.each([-1, 0, null, 'not-a-number', 1.5, true, '1'])(
    'falls back to the shipped cap for malformed hardCapTokens=%j',
    (hardCapTokens) => {
      setCap(hardCapTokens);
      const transcript = writeTranscript([userEntry(1_640_000)]); // ~410k, below safe 500k cap
      const res = runHook({ transcript_path: transcript });
      expect(res.status).toBe(0);
      expect(res.stdout).toMatch(/500,000 cap/);
      expect(res.stdout).not.toMatch(/1 cap/);
    },
  );

  it('exits quietly on missing, empty, or unreadable transcript_path', () => {
    setCap(160_000);
    for (const payload of [{}, { transcript_path: '' }, { transcript_path: '/nope/missing.jsonl' }]) {
      const res = runHook(payload);
      expect(res.status).toBe(0);
      expect(res.stdout).toBe('');
    }
  });

  it('survives malformed stdin and malformed transcript lines', () => {
    setCap(160_000);
    expect(runHook('not json at all').status).toBe(0);

    const file = path.join(sandbox, 'bad.jsonl');
    fs.writeFileSync(file, `{"broken\n${JSON.stringify(userEntry(400_000))}\n`);
    const res = runHook({ transcript_path: file });
    expect(res.status).toBe(0);
    expect(res.stderr).not.toMatch(/at Object|node:internal/); // no raw stack trace
  });

  it('issues an actionable directive (persist state / split tasks / compact) on first fire', () => {
    setCap(50_000);
    const transcript = writeTranscript([userEntry(400_000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toMatch(/ACTION THIS TURN/);
    expect(res.stdout).toMatch(/update-status/);
    expect(res.stdout).toMatch(/docs\/AI_HANDOFF/);
    expect(res.stdout).toMatch(/\/compact/);
  });

  it('debounces the full directive on repeat calls within the same phase, but keeps warning', () => {
    setCap(50_000);
    const transcript = writeTranscript([userEntry(400_000)]);
    const first = runHook({ transcript_path: transcript });
    expect(first.stdout).toMatch(/ACTION THIS TURN/);

    const second = runHook({ transcript_path: transcript });
    expect(second.stdout).not.toMatch(/ACTION THIS TURN/);
    expect(second.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(second.stdout).toMatch(/already issued this phase/);
  });

  it('re-issues the full directive when phase escalates from soft to hard', () => {
    setCap(120_000);
    const softTranscript = writeTranscript([userEntry(400_000)]); // ~83%, soft
    const soft = runHook({ transcript_path: softTranscript });
    expect(soft.stdout).toMatch(/UKIT CONTEXT WARNING/);
    expect(soft.stdout).toMatch(/ACTION THIS TURN/);

    const hardTranscript = writeTranscript([userEntry(600_000)]); // ~125%, hard
    const hard = runHook({ transcript_path: hardTranscript });
    expect(hard.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(hard.stdout).toMatch(/ACTION THIS TURN/);
  });

  it('flags a fresh compact that did not actually shrink the session (post-compact check)', () => {
    // /compact just ran (boundary 1 min ago), yet the live window after it is already
    // ~83% of the cap: the summary kept too much. The guard must say so and give the
    // recovery order (stop rereads → delegate → fresh session), once per boundary.
    setCap(120_000);
    const transcript = writeTranscript([
      { type: 'system', subtype: 'compact_boundary', timestamp: new Date(Date.now() - 60_000).toISOString() },
      userEntry(400_000),
    ]);
    const first = runHook({ transcript_path: transcript });
    expect(first.status).toBe(0);
    expect(first.stdout).toMatch(/POST-COMPACT CHECK/);
    expect(first.stdout).toMatch(/did not shrink/);
    expect(first.stdout).toMatch(/DELEGATE/);
    expect(first.stdout).toMatch(/FRESH session/);

    // Same boundary → not repeated (the directive itself must not re-inflate context).
    const second = runHook({ transcript_path: transcript });
    expect(second.stdout).not.toMatch(/POST-COMPACT CHECK/);
    // ...but a NEW compact boundary re-arms the check.
    const newer = writeTranscript([
      { type: 'system', subtype: 'compact_boundary', timestamp: new Date(Date.now() - 30_000).toISOString() },
      userEntry(400_000),
    ]);
    expect(runHook({ transcript_path: newer }).stdout).toMatch(/POST-COMPACT CHECK/);
  });

  it('stays quiet after a compact that did shrink the session enough', () => {
    setCap(120_000);
    const transcript = writeTranscript([
      { type: 'system', subtype: 'compact_boundary', timestamp: new Date(Date.now() - 60_000).toISOString() },
      userEntry(40_000), // ~10k tokens ≈ 8% of cap — a healthy post-compact window
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toBe('');
  });

  it('ignores stale compact boundaries older than the check window', () => {
    setCap(50_000);
    const transcript = writeTranscript([
      { type: 'system', subtype: 'compact_boundary', timestamp: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
      userEntry(400_000),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).not.toMatch(/POST-COMPACT CHECK/);
    // Still over 80% though — the regular ALERT must fire instead.
    expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
  });

  it('template and installed mirror stay byte-identical', () => {
    expect(fs.readFileSync(MIRROR, 'utf8')).toBe(fs.readFileSync(HOOK, 'utf8'));
  });

  it('is registered in the manifest and wired on UserPromptSubmit', () => {
    // Guards the recurring "wired in settings.json but absent from the manifest" bug,
    // where ukit install silently never copies the hook into the project.
    const manifest = fs.readFileSync(path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
    expect(manifest).toMatch(/id: hook-context-window-guard/);
    expect(manifest).toMatch(/sourceTemplate: \.claude\/hooks\/context-window-guard\.sh/);

    const settings = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'templates', '.claude', 'settings.json'), 'utf8'),
    );
    const wired = JSON.stringify(settings.hooks.UserPromptSubmit);
    expect(wired).toMatch(/context-window-guard\.sh/);
  });

  it('24 MiB transcript: stays advisory, reads only a bounded tail, and flags the estimate as partial', () => {
    // H04 regression: the guard used to stat/read/split up to 24 MiB of transcript
    // synchronously on EVERY prompt. The whole transcript (no compact boundary) is also
    // bigger than the tail window, so the estimate is a lower bound and must be labelled
    // partial instead of pretending whole-session precision.
    setCap(50_000);
    const transcript = buildGiantTranscript('huge.jsonl', 600);
    expect(fs.statSync(transcript).size).toBeGreaterThan(24 * 1024 * 1024);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stderr).not.toMatch(/at Object|node:internal/); // no raw stack trace
    expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(res.stdout).toMatch(/partial/i);
  });

  it('does not flag partial confidence when the tail still contains the latest compact boundary', () => {
    // Boundary found inside the tail window => everything after it is fully counted;
    // the estimate covers the whole live session, so no partial caveat.
    setCap(50_000);
    const file = path.join(sandbox, 'boundary-tail.jsonl');
    const giant = 'A'.repeat(23 * 1024 * 1024);
    const rest = [
      JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: new Date().toISOString() }),
      JSON.stringify(userEntry(1000)),
    ].join('\n');
    fs.writeFileSync(file, `${giant}\n${rest}\n`);
    const res = runHook({ transcript_path: file });
    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/partial/i);
  });
});

describe('transcript-tail.mjs — bounded reverse-safe JSONL tail reader (H04)', () => {
  let scanTranscriptTail;
  let DEFAULT_TAIL_MAX_BYTES;

  beforeAll(async () => {
    ({ scanTranscriptTail, DEFAULT_TAIL_MAX_BYTES } = await import(
      pathToFileURL(path.join(PROJECT_ROOT, 'templates', '.claude', 'ukit', 'runtime', 'transcript-tail.mjs')).href
    ));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the default tail ceiling well under 24 MiB', () => {
    expect(Number.isInteger(DEFAULT_TAIL_MAX_BYTES)).toBe(true);
    expect(DEFAULT_TAIL_MAX_BYTES).toBeGreaterThan(0);
    expect(DEFAULT_TAIL_MAX_BYTES).toBeLessThan(24 * 1024 * 1024);
  });

  it('caps a 24 MiB transcript at the tail ceiling without a whole-file read', async () => {
    const transcript = buildGiantTranscript('module-huge.jsonl', 600);
    expect(fs.statSync(transcript).size).toBeGreaterThan(24 * 1024 * 1024);
    const res = await scanTranscriptTail(transcript);
    expect(res.truncated).toBe(true);
    expect(res.bytesRead).toBeLessThanOrEqual(DEFAULT_TAIL_MAX_BYTES);
    expect(res.bytesRead).toBeLessThan(24 * 1024 * 1024);
    // Only whole records inside the window survive, in file order; the record cut by
    // the window edge is skipped, everything after it parses consecutively, and the
    // scan reaches the very end of the file.
    const firstIndex = res.entries[0]?.seq;
    expect(Number.isInteger(firstIndex)).toBe(true);
    res.entries.forEach((entry, idx) => expect(entry.seq).toBe(firstIndex + idx));
    expect(res.entries[res.entries.length - 1].seq).toBe(599);
    expect(firstIndex + res.entries.length).toBe(600);
    expect(res.entries.length).toBeGreaterThan(400);
  });

  it('honors an explicit maxBytes override', async () => {
    const transcript = buildGiantTranscript('module-capped.jsonl', 600);
    const res = await scanTranscriptTail(transcript, { maxBytes: 1024 });
    expect(res.bytesRead).toBeLessThanOrEqual(1024);
    expect(res.truncated).toBe(true);
  });

  it('skips a partial first line and parses the remaining complete records', async () => {
    const file = path.join(sandbox, 'partial-first-line.jsonl');
    const junk = 'z'.repeat(500);
    const records = [1, 2, 3].map((n) => JSON.stringify({ n }));
    fs.writeFileSync(file, [junk, ...records].join('\n') + '\n');
    // 14 bytes reaches back into record 2, so the window starts mid-record.
    const res = await scanTranscriptTail(file, { maxBytes: 14 });
    expect(res.truncated).toBe(true);
    expect(res.entries).toEqual([{ n: 3 }]);
    expect(res.bytesRead).toBe(14);
  });

  it('reads small transcripts whole and does not mark them truncated', async () => {
    const file = path.join(sandbox, 'small.jsonl');
    const body = [1, 2, 3].map((n) => JSON.stringify({ n, type: 'user' })).join('\n') + '\n';
    fs.writeFileSync(file, body);
    const res = await scanTranscriptTail(file);
    expect(res.truncated).toBe(false);
    expect(res.entries).toHaveLength(3);
    expect(res.bytesRead).toBe(Buffer.byteLength(body));
  });

  it('fails open when the file truncates between stat and read', async () => {
    // Concurrent truncation: stat reports a size the file no longer has, so the read
    // position lands beyond EOF. Must resolve empty — never throw, never hang.
    const file = path.join(sandbox, 'shrink.jsonl');
    fs.writeFileSync(file, JSON.stringify(userEntry(64)) + '\n');
    const realSize = fs.statSync(file).size;
    vi.spyOn(fsp, 'stat').mockResolvedValue({
      isFile: () => true,
      size: realSize + 10 * 1024 * 1024,
    });
    await expect(scanTranscriptTail(file)).resolves.toEqual({
      entries: [],
      truncated: true,
      bytesRead: 0,
    });
  });

  it('fails open without a stack trace when the transcript vanishes mid-scan', async () => {
    const file = path.join(sandbox, 'vanish.jsonl');
    fs.writeFileSync(file, JSON.stringify(userEntry(64)) + '\n');
    vi.spyOn(fsp, 'stat').mockRejectedValue(Object.assign(new Error('ENOENT: no such file'), { code: 'ENOENT' }));
    await expect(scanTranscriptTail(file)).resolves.toEqual({
      entries: [],
      truncated: false,
      bytesRead: 0,
    });
  });

  it('resolves empty for a directory path and for an empty file', async () => {
    await expect(scanTranscriptTail(sandbox)).resolves.toEqual({ entries: [], truncated: false, bytesRead: 0 });
    const empty = path.join(sandbox, 'empty.jsonl');
    fs.writeFileSync(empty, '');
    await expect(scanTranscriptTail(empty)).resolves.toEqual({ entries: [], truncated: false, bytesRead: 0 });
  });

  it('honors an already-aborted AbortSignal', async () => {
    const file = path.join(sandbox, 'aborted.jsonl');
    fs.writeFileSync(file, JSON.stringify(userEntry(64)) + '\n');
    const controller = new AbortController();
    controller.abort();
    await expect(scanTranscriptTail(file, { signal: controller.signal })).resolves.toEqual({
      entries: [],
      truncated: false,
      bytesRead: 0,
    });
  });

  it('resolves (never rejects) when aborted mid-scan', async () => {
    const transcript = buildGiantTranscript('module-abort.jsonl', 600);
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 1);
    const res = await scanTranscriptTail(transcript, { signal: controller.signal });
    expect(Array.isArray(res.entries)).toBe(true);
    expect(typeof res.bytesRead).toBe('number');
  });
});
