import { describe, it, expect, beforeEach, afterEach, beforeAll, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import fsp from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'context-window-guard.sh');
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
  it('stays silent well below the cap', async () => {
    setCap(160_000);
    const transcript = writeTranscript([userEntry(1000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toBe('');
  });

  describe('UKit-owned tiers (150k / 180k / 210k / 240k, model-independent)', () => {
    const at = (tokens) => runHook({ transcript_path: writeTranscript([userEntry(tokens * 4)]) });
    const NO_USER_COMPACT_REQUEST = /(?<!not )(?<!never )(ask|tell|have)\s+the user to\s+\/?compact|run \/compact now|gõ \/compact/i;

    it('130k: green, silent', () => {
      const res = at(130_000);
      expect(res.status).toBe(0);
      expect(res.stdout).toBe('');
    });

    it('160k: yellow one-line advisory', () => {
      const res = at(160_000);
      expect(res.status).toBe(0);
      expect(res.stdout.trim().split('\n')).toHaveLength(1);
      expect(res.stdout).toMatch(/\(OK\).*delegating broad reads.*short/);
    });

    it('195k: orange mandatory zone with the land/defer/delegate directive', () => {
      const res = at(195_000);
      expect(res.stdout).toMatch(/UKIT CONTEXT WARNING/);
      expect(res.stdout).toMatch(/MANDATORY zone/);
      expect(res.stdout).toMatch(/staying under 210,000 is required/);
      expect(res.stdout).toMatch(/ACTION THIS TURN/);
      expect(res.stdout).not.toMatch(/UKIT CONTEXT STOP/);
    });

    it('225k: escalated red warning over the mandatory line', () => {
      const res = at(225_000);
      expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
      expect(res.stdout).toMatch(/over the mandatory 210,000 line/);
      expect(res.stdout).toMatch(/new work is blocked at 240,000/);
      expect(res.stdout).not.toMatch(/UKIT CONTEXT STOP/);
    });

    it('260k: STOP text, never asks the user to /compact, still exit 0', () => {
      const res = at(260_000);
      expect(res.status).toBe(0);
      expect(res.stdout).toMatch(/STOP new work: context >=240,000/);
      expect(res.stdout).toMatch(/host auto-compaction will fire and UKit restores the work/);
      expect(res.stdout).toMatch(/do not ask the user to \/compact/);
      expect(res.stdout).not.toMatch(NO_USER_COMPACT_REQUEST);
      expect(res.stdout).not.toMatch(/STOP: context/);
    });

    it('no tier asks the user for /compact', () => {
      for (const tokens of [160_000, 195_000, 225_000, 260_000]) {
        fs.rmSync(path.join(sandbox, '.ukit', 'storage', 'cache'), { recursive: true, force: true });
        expect(at(tokens).stdout).not.toMatch(NO_USER_COMPACT_REQUEST);
      }
    });

    it('honours the new config keys', () => {
      fs.writeFileSync(
        path.join(sandbox, '.ukit', 'storage', 'config.json'),
        JSON.stringify({ compact: { bestTokens: 20_000, okTokens: 30_000, mandatoryTokens: 40_000, stopTokens: 60_000 } }),
      );
      expect(at(35_000).stdout).toMatch(/MANDATORY zone/);
      expect(at(65_000).stdout).toMatch(/STOP new work: context >=60,000/);
    });

    it('legacy hardCapTokens maps to the stop tier and is honoured', () => {
      setCap(300_000);
      expect(at(260_000).stdout).toMatch(/UKIT CONTEXT ALERT/);
      expect(at(310_000).stdout).toMatch(/STOP new work: context >=300,000/);
    });

    it('a small model window never lowers the tiers', () => {
      const transcript = writeTranscript([assistantEntryWithModel('gpt-4o'), userEntry(90_000 * 4)]);
      const res = runHook({ transcript_path: transcript });
      expect(res.stdout).not.toMatch(/UKIT CONTEXT/);
      expect(res.stdout).not.toMatch(/OK\)/);
    });
  });

  it('measures real API usage and ignores transcript-only hook attachments', async () => {
    const hookNoise = { type: 'attachment', attachment: { type: 'hook_success', stdout: 'h'.repeat(2_000_000) } };
    const assistant = { type: 'assistant', message: { model: 'claude-opus-5-5', usage: { input_tokens: 2, cache_read_input_tokens: 160_000, cache_creation_input_tokens: 0, output_tokens: 100 }, content: [{ type: 'text', text: 'ok' }] } };
    const res = runHook({ transcript_path: writeTranscript([userEntry(100), hookNoise, assistant, hookNoise]) });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/context ~160,10\d tokens/);
    expect(res.stdout).not.toMatch(/UKIT CONTEXT STOP/);
  });

  it('does not tell the agent to run on past the cap while waiting for auto-compact', async () => {
    const res = runHook({ transcript_path: writeTranscript([userEntry(1_040_000)]) });
    expect(res.stdout).toMatch(/Do NOT keep stacking new work/);
    expect(res.stdout).not.toMatch(/KEEP WORKING on the task/);
  });

  it('escalates to STOP at or over the stop tier', async () => {
    const transcript = writeTranscript([userEntry(1_040_000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(res.stdout).toMatch(/STOP new work: context >=240,000/);
  });

  it('counts only content after the last compact_boundary', async () => {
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

  it('reports subagent entries separately without inflating the main estimate', async () => {
    const transcript = writeTranscript([
      userEntry(780_000), // ~195k: past the OK tier (180k), under the ALERT tier (210k)
      userEntry(400_000, { isSidechain: true }),
      userEntry(400_000, { isSidechain: true }),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toMatch(/2 subagent entries/);
    // 800k sidechain chars must NOT be added to the main window estimate.
    const reported = Number(res.stdout.match(/~([\d,]+) tokens/)[1].replace(/,/g, ''));
    expect(reported).toBeLessThan(200_000);
  });

  it('notes a routine gateway swap in one line, even under low context, with tool-retry guidance', async () => {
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

  it('stays quiet while the alias keeps flip-flopping within the cooldown', async () => {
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

  it('stays silent when one model served the whole live window', async () => {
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

  it('ignores models from before the last compact boundary', async () => {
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

  it('is advisory only — never blocks the prompt', async () => {
    // exit 2 on UserPromptSubmit would strand the user: the context is already
    // accumulated, and /compact fails the same way once it is too large to summarise.
    setCap(1);
    const transcript = writeTranscript([userEntry(400_000)]);
    expect(runHook({ transcript_path: transcript }).status).toBe(0);
  });

  it('falls back to the conservative capacity-derived cap when config is missing or unreadable', async () => {
    // No config and no model evidence: the guard must assume a small window (the
    // conservative fallback), never the old unconditional 500k.
    const transcript = writeTranscript([userEntry(1_640_000)]); // ~410k tokens
    fs.rmSync(path.join(sandbox, '.ukit', 'storage', 'config.json'), { force: true });
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(res.stdout).toMatch(/context >=240,000/);
    expect(res.stdout).toMatch(/capacitySource=default/);
  });

  it.each([-1, 0, null, 'not-a-number', 1.5, true, '1'])(
    'falls back to a safe cap for malformed hardCapTokens=%j',
    (hardCapTokens) => {
      setCap(hardCapTokens);
      const transcript = writeTranscript([userEntry(1_640_000)]); // ~410k, well over any real window
      const res = runHook({ transcript_path: transcript });
      expect(res.status).toBe(0);
      // Malformed config must land on the conservative fallback, never on a 1-token cap
      // that would alert on every single prompt.
      expect(res.stdout).toMatch(/context >=240,000/);
      expect(res.stdout).not.toMatch(/1 cap/);
    },
  );

  it('exits quietly on missing, empty, or unreadable transcript_path', async () => {
    setCap(160_000);
    for (const payload of [{}, { transcript_path: '' }, { transcript_path: '/nope/missing.jsonl' }]) {
      const res = runHook(payload);
      expect(res.status).toBe(0);
      expect(res.stdout).toBe('');
    }
  });

  it('survives malformed stdin and malformed transcript lines', async () => {
    setCap(160_000);
    expect(runHook('not json at all').status).toBe(0);

    const file = path.join(sandbox, 'bad.jsonl');
    fs.writeFileSync(file, `{"broken\n${JSON.stringify(userEntry(400_000))}\n`);
    const res = runHook({ transcript_path: file });
    expect(res.status).toBe(0);
    expect(res.stderr).not.toMatch(/at Object|node:internal/); // no raw stack trace
  });

  it('issues an actionable directive (persist state / split tasks / compact) on first fire', async () => {
    const transcript = writeTranscript([userEntry(1_040_000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toMatch(/ACTION THIS TURN/);
    expect(res.stdout).toMatch(/update-status/);
    expect(res.stdout).toMatch(/docs\/AI_HANDOFF/);
    expect(res.stdout).toMatch(/\/compact/);
  });

  it('debounces the full directive on repeat calls within the same phase, but keeps warning', async () => {
    const transcript = writeTranscript([userEntry(1_040_000)]);
    const first = runHook({ transcript_path: transcript });
    expect(first.stdout).toMatch(/ACTION THIS TURN/);

    const second = runHook({ transcript_path: transcript });
    expect(second.stdout).not.toMatch(/ACTION THIS TURN/);
    expect(second.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(second.stdout).toMatch(/already issued this phase/);
  });

  it('re-issues the full directive when phase escalates from soft to hard', async () => {
    const softTranscript = writeTranscript([userEntry(780_000)]); // ~195k, orange (180k-210k)
    const soft = runHook({ transcript_path: softTranscript });
    expect(soft.stdout).toMatch(/UKIT CONTEXT WARNING/);
    expect(soft.stdout).toMatch(/ACTION THIS TURN/);

    const hardTranscript = writeTranscript([userEntry(1_040_000)]); // ~260k, stop
    const hard = runHook({ transcript_path: hardTranscript });
    expect(hard.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(hard.stdout).toMatch(/ACTION THIS TURN/);
  });

  it('flags a fresh compact that did not actually shrink the session (post-compact check)', async () => {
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
    expect(first.stdout).not.toMatch(/FRESH session/);
    expect(first.stdout).toMatch(/Never stop to ask/);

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

  it('stays quiet after a compact that did shrink the session enough', async () => {
    setCap(120_000);
    const transcript = writeTranscript([
      { type: 'system', subtype: 'compact_boundary', timestamp: new Date(Date.now() - 60_000).toISOString() },
      userEntry(40_000), // ~10k tokens ≈ 8% of cap — a healthy post-compact window
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).toBe('');
  });

  it('ignores stale compact boundaries older than the check window', async () => {
    setCap(50_000);
    const transcript = writeTranscript([
      { type: 'system', subtype: 'compact_boundary', timestamp: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
      userEntry(400_000),
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.stdout).not.toMatch(/POST-COMPACT CHECK/);
    // Still over 80% though — the regular ALERT must fire instead.
    expect(res.stdout).toMatch(/UKIT CONTEXT STOP/);
  });

  it('negotiates a smaller cap from a verified model — warns before the real window fills (H22)', async () => {
    // claude-sonnet-4-5 verifies at a 200k window. The derived cap (half ratio) is 100k,
    // so ~200k estimated tokens must ALERT — the old unconditional 500k assumption sat
    // at only 40% here and stayed silent while the real window was about to overflow.
    // Tiers are policy: the verified 200k window is diagnostic only and never lowers them.
    setCap(500_000);
    const transcript = writeTranscript([
      assistantEntryWithModel('claude-sonnet-4-5'),
      userEntry(860_000), // ~215k tokens: past the 210k ALERT tier
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(res.stdout).not.toMatch(/UKIT CONTEXT STOP/);
    expect(res.stdout).toMatch(/capacitySource=model/);
  });

  it('honors UKIT_CONTEXT_WINDOW_TOKENS over the configured cap and reports the source', async () => {
    // env=100k window must not lower the UKit tiers: with the operator stop line at 300k
    // (above the 240k default), ~160k tokens stays at the yellow advisory.
    setCap(300_000);
    const transcript = writeTranscript([userEntry(640_000)]); // ~160k tokens: yellow (150k-180k)
    const result = spawnSync('bash', [HOOK], {
      cwd: sandbox,
      env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, UKIT_CONTEXT_WINDOW_TOKENS: '100000' },
      input: JSON.stringify({ transcript_path: transcript }),
      encoding: 'utf8',
      timeout: 20000,
    });
    expect(result.status).toBe(0);
    // env window is diagnostic only: ~160k tokens stays at the yellow advisory.
    expect(result.stdout).toMatch(/\(OK\)/);
    expect(result.stdout).not.toMatch(/UKIT CONTEXT/);
  });

  it('labels the conservative fallback as capacitySource=default in diagnostics', async () => {
    const transcript = writeTranscript([userEntry(1_040_000)]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(res.stdout).toMatch(/capacitySource=default/);
  });

  it('mid-session swap to a smaller model uses the latest verified capacity, not the earlier one', async () => {
    // First assistant entry ran on a 1M-window model; the CURRENT one is a 200k model.
    // The cap must follow the latest verified model (100k derived), not the earlier
    // estimate — and the routine-swap note still fires alongside.
    setCap(500_000);
    const transcript = writeTranscript([
      assistantEntryWithModel('gpt-4.1'),
      assistantEntryWithModel('claude-sonnet-4-5'),
      userEntry(860_000), // ~215k tokens: past the 210k ALERT tier whatever either model's window
    ]);
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(res.stdout).toMatch(/capacitySource=model/);
    expect(res.stdout).toMatch(/GATEWAY/);
  });

  it('warns before a smaller unknown window fills — conservative fallback, not 500k (H22)', async () => {
    // Nothing is declared and the route is unknown, so the guard must assume a small window:
    // ~200k estimated tokens ALERT against the conservative 100k cap. The old unconditional
    // 500k advisory cap sat at 40% here and stayed silent while the real provider window of a
    // 128k/200k route was about to be crossed.
    fs.rmSync(path.join(sandbox, '.ukit', 'storage', 'config.json'), { force: true });
    const transcript = writeTranscript([userEntry(860_000)]); // ~215k tokens: past the 210k ALERT tier
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT ALERT/);
    expect(res.stdout).toMatch(/capacitySource=default/);
  });

  it('never tightens an explicit operator cap below what the operator declared (H22)', async () => {
    // compact.hardCapTokens is itself a capacity declaration: an operator who wrote 120_000
    // for their 200k model must not have it silently re-derived down by the conservative
    // fallback once nothing else is known.
    setCap(120_000);
    const transcript = writeTranscript([userEntry(520_000)]); // ~130k tokens
    const res = runHook({ transcript_path: transcript });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(res.stdout).toMatch(/context >=120,000/);
  });

  it('shares the negotiated capacity with the threshold/gate path (H22)', async () => {
    // The guard is the only hook that can read the live model, so it publishes what it
    // negotiated; buildCompactThresholds / context-hardcap-gate consume that record instead
    // of assuming 500k. Without this write the fail-closed gate stays above a real window.
    setCap(500_000);
    const recordPath = path.join(sandbox, '.ukit', 'storage', 'cache', 'context-capacity.json');
    fs.rmSync(recordPath, { force: true });
    const transcript = writeTranscript([
      assistantEntryWithModel('claude-sonnet-4-5'),
      userEntry(1000),
    ]);
    runHook({ transcript_path: transcript });
    const record = JSON.parse(fs.readFileSync(recordPath, 'utf8'));
    expect(record).toMatchObject({
      tokens: 200_000,
      source: 'model',
      confidence: 'verified',
      model: 'claude-sonnet-4-5',
    });
    expect(Number.isFinite(record.updatedAt)).toBe(true);
  });

  it('template and installed mirror stay byte-identical', async () => {
    expect(fs.readFileSync(MIRROR, 'utf8')).toBe(fs.readFileSync(HOOK, 'utf8'));
  });

  it('is registered in the manifest and wired on UserPromptSubmit', async () => {
    // Guards the recurring "wired in settings.json but absent from the manifest" bug,
    // where ukit install silently never copies the hook into the project.
    const manifest = fs.readFileSync(path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
    expect(manifest).toMatch(/id: hook-context-window-guard/);
    expect(manifest).toMatch(/sourceTemplate: \.claude\/hooks\/context-window-guard\.sh/);

    const settings = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'template_project', '.claude', 'settings.json'), 'utf8'),
    );
    const wired = JSON.stringify(settings.hooks.UserPromptSubmit);
    expect(wired).toMatch(/context-window-guard\.sh/);
  });

  it('24 MiB transcript: stays advisory, reads only a bounded tail, and flags the estimate as partial', async () => {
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
    expect(res.stdout).toMatch(/UKIT CONTEXT STOP/);
    expect(res.stdout).toMatch(/partial/i);
  });

  it('does not flag partial confidence when the tail still contains the latest compact boundary', async () => {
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
      pathToFileURL(path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'transcript-tail.mjs')).href
    ));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the default tail ceiling well under 24 MiB', async () => {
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

  it('clamps an oversized maxBytes override to the hard tail ceiling', async () => {
    const transcript = buildGiantTranscript('module-oversized-cap.jsonl', 600);
    const res = await scanTranscriptTail(transcript, { maxBytes: 30 * 1024 * 1024 });
    expect(res.bytesRead).toBeLessThanOrEqual(DEFAULT_TAIL_MAX_BYTES);
    expect(res.bytesRead).toBeLessThan(24 * 1024 * 1024);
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

describe('context-capacity.mjs — negotiated capacity instead of a hard-coded 500k (H22)', () => {
  let capacityModule;

  beforeAll(async () => {
    capacityModule = await import(
      pathToFileURL(path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'context-capacity.mjs')).href
    );
  });

  it('produces the documented {tokens, source, confidence} shape', async () => {
    const resolved = capacityModule.resolveContextCapacity({});
    expect(Object.keys(resolved).sort()).toEqual(['confidence', 'source', 'tokens']);
    expect(typeof resolved.tokens).toBe('number');
    expect(['verified', 'fallback']).toContain(resolved.confidence);
  });

  it('falls back conservatively when nothing is known — source=default', async () => {
    // Unverified route = the conservative fallback, never a provider guess. It must sit
    // BELOW every verified window class, so an unknown smaller route is still warned
    // before its provider limit instead of after (the old 500k fallback sat above them).
    const smallestVerifiedWindow = 128_000; // gpt-4o
    expect(capacityModule.resolveContextCapacity({})).toEqual({
      tokens: capacityModule.DEFAULT_CAPACITY_TOKENS,
      source: 'default',
      confidence: 'fallback',
    });
    expect(capacityModule.DEFAULT_CAPACITY_TOKENS).toBeLessThan(smallestVerifiedWindow);
    for (const model of ['totally-unknown-9000', 'gpt-totally-new']) {
      expect(capacityModule.resolveContextCapacity({
        modelMetadata: { model },
      })).toEqual({
        tokens: capacityModule.DEFAULT_CAPACITY_TOKENS,
        source: 'default',
        confidence: 'fallback',
      });
    }
    expect(capacityModule.resolveContextCapacity({
      modelMetadata: { model: 'claude-sonnet-4-5', verified: false },
    })).toEqual({
      tokens: capacityModule.DEFAULT_CAPACITY_TOKENS,
      source: 'default',
      confidence: 'fallback',
    });
  });

  it('documented precedence: env > config > verified model metadata', async () => {
    const base = {
      env: { UKIT_CONTEXT_WINDOW_TOKENS: '1000000' },
      config: { compact: { contextWindowTokens: 200_000 } },
      modelMetadata: { model: 'claude-sonnet-4-5' },
    };
    expect(capacityModule.resolveContextCapacity(base)).toMatchObject({ tokens: 1_000_000, source: 'env' });
    expect(capacityModule.resolveContextCapacity({ ...base, env: {} }))
      .toMatchObject({ tokens: 200_000, source: 'config' });
    expect(capacityModule.resolveContextCapacity({ ...base, env: {}, config: {} }))
      .toMatchObject({ tokens: 200_000, source: 'model' });
  });

  it('malformed values skip one source instead of poisoning it', async () => {
    for (const bad of ['abc', '12.5', '-5', '0', '1e6', '  ']) {
      expect(capacityModule.resolveContextCapacity({
        env: { UKIT_CONTEXT_WINDOW_TOKENS: bad },
        config: { compact: { contextWindowTokens: 300_000 } },
      }).source).toBe('config');
    }
    expect(capacityModule.resolveContextCapacity({
      config: { compact: { contextWindowTokens: 'bogus' } },
      modelMetadata: { model: 'claude-sonnet-4-5' },
    }).source).toBe('model');
  });

  it('clamps verified capacities to the documented lower/upper bounds', async () => {
    expect(capacityModule.MAX_CAPACITY_TOKENS).toBeGreaterThan(capacityModule.MIN_CAPACITY_TOKENS);
    expect(capacityModule.resolveContextCapacity({
      env: { UKIT_CONTEXT_WINDOW_TOKENS: '10' },
    })).toMatchObject({ tokens: capacityModule.MIN_CAPACITY_TOKENS, source: 'env' });
    expect(capacityModule.resolveContextCapacity({
      env: { UKIT_CONTEXT_WINDOW_TOKENS: '99999999' },
    })).toMatchObject({ tokens: capacityModule.MAX_CAPACITY_TOKENS, source: 'env' });
    expect(capacityModule.resolveContextCapacity({
      config: { compact: { contextWindowTokens: 5 } },
    }).tokens).toBe(capacityModule.MIN_CAPACITY_TOKENS);
  });

  it('verified model lookup matches real model ids by prefix, never provider alone', async () => {
    expect(capacityModule.resolveContextCapacity({
      modelMetadata: { model: 'claude-sonnet-4-5-20250929' },
    })).toMatchObject({ source: 'model', confidence: 'verified' });
    expect(capacityModule.resolveContextCapacity({
      modelMetadata: { model: 'Claude-Sonnet-4-5' },
    })).toMatchObject({ source: 'model' });
    // A bare or novel provider id is NOT capacity metadata.
    expect(capacityModule.resolveContextCapacity({
      modelMetadata: { model: 'gpt-totally-new' },
    })).toMatchObject({ source: 'default' });
  });

  it('derived cap: half-ratio for verified capacity, conservative cap for the fallback', async () => {
    // 200k verified model -> 100k derived cap.
    expect(capacityModule.resolveContextCapTokens({
      modelMetadata: { model: 'claude-sonnet-4-5' },
    })).toMatchObject({ capTokens: 100_000 });
    // env wins over the model for capacity.
    expect(capacityModule.resolveContextCapTokens({
      env: { UKIT_CONTEXT_WINDOW_TOKENS: '300000' },
      modelMetadata: { model: 'claude-sonnet-4-5' },
    })).toMatchObject({ capTokens: 150_000 });
    // Default fallback: the conservative cap, NOT the shipped 500k operator ceiling.
    expect(capacityModule.resolveContextCapTokens({})).toMatchObject({
      capTokens: capacityModule.DEFAULT_CAPACITY_TOKENS,
    });
    // Operator hardCapTokens still ceilings a large derived cap.
    expect(capacityModule.resolveContextCapTokens({
      env: { UKIT_CONTEXT_WINDOW_TOKENS: '2000000' },
      config: { compact: { hardCapTokens: 120_000 } },
    })).toMatchObject({ capTokens: 120_000 });
    // A tiny verified capacity never derives a zero cap.
    expect(capacityModule.resolveContextCapTokens({
      env: { UKIT_CONTEXT_WINDOW_TOKENS: '1000' },
    }).capTokens).toBeGreaterThanOrEqual(1);
  });
});

// The important review finding: the compact/hard-cap thresholds used to derive ONLY from
// tokenThreshold and hardCapTokens, so a verified 200k model still let automatic compact wait
// until 240k and the fail-closed gate until 500k — both after the provider rejects the
// request. These tests exercise the real cross-module path (guard publishes → shared
// threshold consumer reads), not just each module in isolation.
describe('negotiated capacity flows into the shared compact threshold/gate path (H22)', () => {
  let compactModule;

  beforeAll(async () => {
    compactModule = await import(
      pathToFileURL(path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'compact-threshold.mjs')).href
    );
  });

  /** A sandbox project root with an optional published capacity record / config. */
  function makeRoot({ record = null, compact = null } = {}) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-capacity-path-'));
    fs.mkdirSync(path.join(dir, '.ukit', 'storage', 'cache'), { recursive: true });
    if (record) {
      fs.writeFileSync(
        path.join(dir, '.ukit', 'storage', 'cache', 'context-capacity.json'),
        JSON.stringify(record),
      );
    }
    if (compact) {
      fs.writeFileSync(
        path.join(dir, '.ukit', 'storage', 'config.json'),
        JSON.stringify({ compact }),
      );
    }
    return dir;
  }

  it('the guard-published record drives the gate cap on a verified 200k model', async () => {
    const root = makeRoot({
      record: { tokens: 200_000, source: 'model', confidence: 'verified', model: 'claude-sonnet-4-5' },
      compact: { hardCapTokens: 500_000 },
    });
    try {
      const thresholds = await compactModule.buildCompactThresholds({ projectRoot: root });
      // Tiers are policy: the verified 200k window is diagnostic and never lowers the stop tier.
      expect(thresholds.hardCapTokens).toBe(240_000);
      expect(thresholds.capacitySource).toBe('model');
      // The advisory soft phase must precede the cap it advises about, otherwise it can
      // never fire before the gate blocks.
      expect(thresholds.softThreshold).toBeLessThan(thresholds.hardCapTokens);
      expect(thresholds.hardThreshold).toBeLessThanOrEqual(thresholds.hardCapTokens);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('the fail-closed gate fires on the UKit stop tier, not the legacy 500k ceiling', async () => {
    const root = makeRoot({
      record: { tokens: 200_000, source: 'model', confidence: 'verified', model: 'claude-sonnet-4-5' },
      compact: { hardCapTokens: 500_000 },
    });
    try {
      const { hardCapTokens } = await compactModule.buildCompactThresholds({ projectRoot: root });
      // The gate blocks at the UKit stop tier (240k), independent of the model record.
      expect(await compactModule.isHardCapExceeded(260_000, { projectRoot: root })).toBe(true);
      expect(await compactModule.isHardCapExceeded(hardCapTokens - 1, { projectRoot: root })).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('a smaller unverified window does not lower the shared tiers (diagnostic only)', async () => {
    // No model evidence: the guard publishes the conservative fallback, and the shared path
    // must honor it rather than keeping the 500k ceiling.
    const root = makeRoot({
      record: { tokens: 100_000, source: 'default', confidence: 'fallback', model: null },
      compact: { hardCapTokens: 500_000 },
    });
    try {
      const thresholds = await compactModule.buildCompactThresholds({ projectRoot: root });
      expect(thresholds.hardCapTokens).toBe(240_000);
      expect(thresholds.capacitySource).toBe('default');
      expect(await compactModule.isHardCapExceeded(200_000, { projectRoot: root })).toBe(false);
      expect(await compactModule.isHardCapExceeded(240_000, { projectRoot: root })).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('operator tokenThreshold is honoured but the derived hard phase is clamped to the negotiated cap', async () => {
    const compact = { tokenThreshold: 80_000, hardCapTokens: 400_000 };
    const root = makeRoot({
      record: { tokens: 200_000, source: 'model', confidence: 'verified', model: 'claude-sonnet-4-5' },
      compact,
    });
    try {
      const thresholds = await compactModule.buildCompactThresholds({ projectRoot: root, compact });
      // The explicit value stays the soft phase input, but the derived hard phase can
      // never sit above the negotiated cap it precedes — otherwise the advisory is
      // unreachable (C92-H-01: 128k hard over a 100k cap means the gate blocks tools
      // before the advisory ever fires).
      expect(thresholds.softThreshold).toBe(80_000);
      expect(thresholds.hardThreshold).toBe(128_000);
      // The absolute cap is the legacy-mapped stop tier (hardCapTokens 400k, not an old shipped pin), not the capacity.
      expect(thresholds.hardCapTokens).toBe(400_000);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('keeps the shipped tuning until a record exists, so installs never change silently', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-capacity-none-'));
    try {
      const thresholds = await compactModule.buildCompactThresholds({ projectRoot: root });
      expect(thresholds.hardCapTokens).toBe(240_000);
      expect(thresholds.softThreshold).toBe(150_000);
      expect(thresholds.hardThreshold).toBe(210_000);
      expect(thresholds.capacitySource).toBe('shipped');
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('end-to-end: the guard writes the record the shared path then enforces', async () => {
    // The full transport, in one test: run the real hook over a verified-model transcript in
    // a sandbox, then read the thresholds the gate would use for that same sandbox.
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-capacity-e2e-'));
    try {
      fs.mkdirSync(path.join(root, '.ukit', 'storage', 'cache'), { recursive: true });
      fs.writeFileSync(
        path.join(root, '.ukit', 'storage', 'config.json'),
        JSON.stringify({ compact: { hardCapTokens: 500_000 } }),
      );
      const transcript = path.join(root, 'transcript.jsonl');
      fs.writeFileSync(transcript, [
        JSON.stringify(assistantEntryWithModel('claude-sonnet-4-5')),
        JSON.stringify(userEntry(1000)),
      ].join('\n') + '\n');

      const res = spawnSync('bash', [HOOK], {
        cwd: root,
        env: { ...process.env, CLAUDE_PROJECT_DIR: root },
        input: JSON.stringify({ transcript_path: transcript }),
        encoding: 'utf8',
        timeout: 20000,
      });
      expect(Number.isFinite(res.status)).toBe(true);

      const thresholds = await compactModule.buildCompactThresholds({ projectRoot: root });
      expect(thresholds.hardCapTokens).toBe(240_000);
      expect(thresholds.capacitySource).toBe('model');
      expect(await compactModule.isHardCapExceeded(230_000, { projectRoot: root })).toBe(false);
      expect(await compactModule.isHardCapExceeded(260_000, { projectRoot: root })).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
