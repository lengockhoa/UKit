import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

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
});
