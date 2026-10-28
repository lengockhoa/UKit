import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync, execFile } from 'node:child_process';
import { copyRuntimeClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'context-hardcap-gate.sh');
const MIRROR = path.join(PROJECT_ROOT, '.claude', 'hooks', 'context-hardcap-gate.sh');
const RUNTIME_SRC = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');

let sandbox;
let hookPath;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-hardcap-'));
  // The gate resolves compact-threshold.mjs relative to its OWN directory, so the hook has
  // to be exercised from a sandbox layout that mirrors a real install.
  const hookDir = path.join(sandbox, '.claude', 'hooks');
  fs.mkdirSync(hookDir, { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  hookPath = path.join(hookDir, 'context-hardcap-gate.sh');
  fs.copyFileSync(HOOK, hookPath);
  // Whole runtime dir: compact-threshold.mjs imports siblings (token-utils.mjs, ...).
  copyRuntimeClosureSync(RUNTIME_SRC, path.join(sandbox, '.claude', 'ukit', 'runtime'));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function writeConfig(compact = {}) {
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'config.json'),
    JSON.stringify({ compact: { hardCapTokens: 160_000, ...compact } }),
  );
}

/** Park the tracked estimate at `tokens` so the gate sees an over/under-cap session. */
function setPressure(tokens, extra = {}) {
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'cache', 'compact-pressure.json'),
    JSON.stringify({ estimatedTotalTokens: tokens, ...extra }),
  );
}

function readPressure() {
  return JSON.parse(
    fs.readFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'compact-pressure.json'), 'utf8'),
  );
}

/** Minimal session transcript whose newest entry is a real compaction boundary. */
function writeTranscript({ boundaryAt = Date.now() - 30_000 } = {}) {
  const transcriptPath = path.join(sandbox, 'transcript.jsonl');
  fs.writeFileSync(transcriptPath, [
    JSON.stringify({ type: 'user', message: { content: 'hello' } }),
    JSON.stringify({ type: 'system', subtype: 'compact_boundary', timestamp: new Date(boundaryAt).toISOString() }),
    JSON.stringify({ type: 'assistant', message: { content: 'ok' } }),
  ].join('\n') + '\n', 'utf8');
  return { transcriptPath, boundaryAt };
}

function writeRun({ phase = 'I2', cursor = 'wave 2 batch 1 — TASK-003 done' } = {}) {
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'RUN.md'),
    `Command: handoff-fullstack\nGoal: ship it\nBase: main\nPhase: ${phase}\nCursor: ${cursor}\nNext: run wave 3\n`,
  );
}

function writeOrdinaryLedger({
  sessionId = 'session-a',
  requestKey = 'request-a',
  promptKey = `prompt-${crypto.createHash('sha256').update('fix the ordinary task').digest('hex').slice(0, 20)}`,
  routeSummary = {
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
  },
  ledger = {},
} = {}) {
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(
    path.join(sandbox, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify({
      sessionId,
      requestKey,
      routingContext: { lastExplicitUserPromptText: 'fix the ordinary task' },
      routeSummary,
    }),
  );
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`),
    JSON.stringify({
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey,
      promptKey,
      writeSucceeded: false,
      verificationSucceeded: false,
      verificationAttempted: false,
      blocker: null,
      ...ledger,
    }),
  );
}

function readResumeIntents() {
  const dir = path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents');
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).map((name) => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')));
}

function runHook(payload = { tool_name: 'Edit', tool_input: { file_path: 'a.js' } }) {
  const result = spawnSync('bash', [hookPath], {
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

function gracePath(sessionId = 'default') {
  return path.join(sandbox, '.ukit', 'storage', 'cache', `hardcap-grace.${sessionId}.json`);
}

function readGrace(sessionId = 'default') {
  return JSON.parse(fs.readFileSync(gracePath(sessionId), 'utf8'));
}

describe('context-hardcap-gate.sh', () => {
  it('stays out of the way below the cap', () => {
    writeConfig();
    setPressure(100_000);
    expect(runHook().status).toBe(0);
  });

  it('blocks over the cap when no run is in flight', () => {
    writeConfig();
    setPressure(168_695);
    const res = runHook();
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/BLOCKED \(context hard cap\)/);
    expect(res.stderr).toMatch(/no grace window to spend/);
  });

  // 2026-09-10 stall fix: the hard block was stderr-only — if the host swallowed stderr,
  // the session looked like it stopped silently. A structured systemMessage must ride
  // along on stdout so the user always sees why the tool call was refused.
  it('pairs the hard block with a user-visible structured systemMessage', () => {
    writeConfig();
    setPressure(168_695);
    const res = runHook();
    expect(res.status).toBe(2);
    const decision = JSON.parse(res.stdout.trim());
    expect(decision.systemMessage).toMatch(/hard cap/i);
    expect(decision.systemMessage).toMatch(/\/compact/);
  });

  it('mirrors the first grace call as a structured systemMessage', () => {
    writeConfig();
    setPressure(168_695);
    writeOrdinaryLedger();
    const res = runHook({ session_id: 'session-a', tool_name: 'Edit', tool_input: { file_path: 'a.js' } });
    expect(res.status).toBe(0);
    const decision = JSON.parse(res.stdout.trim());
    expect(decision.systemMessage).toMatch(/over the hard cap/i);
  });

  // `Phase: done — merged` used to read as in-flight forever (^done$ exact match), which
  // granted grace to finished runs and re-injected resume banners. done + trailing note
  // must now count as finished.
  it('treats "done — merged" as a finished run (no grace)', () => {
    writeConfig();
    setPressure(168_695);
    writeRun({ phase: 'done — merged' });
    const res = runHook();
    expect(res.status).toBe(2);
    expect(res.stderr).toMatch(/no grace window to spend/);
  });

  it('grants bounded grace to an unfinished ordinary routed task and persists a redacted resume intent', () => {
    writeConfig();
    setPressure(168_695);
    writeOrdinaryLedger({
      sessionId: 'session-a',
      requestKey: 'request-a',
    });

    const res = runHook({
      session_id: 'session-a',
      tool_name: 'Edit',
      tool_input: { file_path: 'src/app.js' },
    });

    expect(res.status).toBe(0);
    expect(res.stderr).toMatch(/ordinary routed task|unfinished task/i);
    expect(readGrace('session-a').used).toBe(1);
    expect(readResumeIntents()).toHaveLength(1);
    expect(JSON.stringify(readResumeIntents()[0])).not.toContain('fix the ordinary task');
  });

  it.each([-1, 0, null, 'not-a-number', 1.5, true, '1'])(
    'falls back to the safe grace default for malformed hardCapGraceCalls=%j',
    (hardCapGraceCalls) => {
      writeConfig({ hardCapGraceCalls });
      setPressure(168_695);
      writeRun();

      const res = runHook();
      expect(res.status).toBe(0);
      expect(res.stderr).toMatch(/grace 1\/10/);
    },
  );

  it('does not replenish ordinary-task grace when the same session keeps climbing over cap', () => {
    writeConfig({ hardCapGraceCalls: 2 });
    setPressure(168_695);
    writeOrdinaryLedger();

    expect(runHook({ session_id: 'session-a', tool_name: 'Edit', tool_input: { file_path: 'a.js' } }).status).toBe(0);
    expect(runHook({ session_id: 'session-a', tool_name: 'Edit', tool_input: { file_path: 'b.js' } }).status).toBe(0);
    const blocked = runHook({ session_id: 'session-a', tool_name: 'Edit', tool_input: { file_path: 'c.js' } });

    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toMatch(/grace window .* is already exhausted/);
  });

  it('never grants ordinary-task grace without explicit ownership or with a real blocker', () => {
    writeConfig();
    setPressure(168_695);
    writeOrdinaryLedger({ ledger: { blocker: 'user approval required' } });

    const blocked = runHook({
      tool_name: 'Edit',
      tool_input: { file_path: 'src/app.js' },
    });

    expect(blocked.status).toBe(2);
    expect(readResumeIntents()).toEqual([]);
  });

  it('treats Phase: done as no run in flight', () => {
    writeConfig();
    setPressure(168_695);
    writeRun({ phase: 'done' });
    expect(runHook().status).toBe(2);
  });

  it('grants grace over the cap while a run is unfinished', () => {
    writeConfig();
    setPressure(168_695);
    writeRun();
    const res = runHook();
    expect(res.status).toBe(0);
    expect(res.stderr).toMatch(/grace 1\/10/);
    expect(res.stderr).toMatch(/Phase: I2/);
    expect(res.stderr).toMatch(/commit/);
    expect(readGrace().used).toBe(1);
  });

  it('blocks once the grace window is exhausted', () => {
    writeConfig({ hardCapGraceCalls: 3 });
    setPressure(168_695);
    writeRun();
    expect(runHook().status).toBe(0);
    expect(runHook().status).toBe(0);
    expect(runHook().status).toBe(0);

    const blocked = runHook();
    expect(blocked.status).toBe(2);
    expect(blocked.stderr).toMatch(/grace window .* is already exhausted/);
  });

  it('keeps concurrent sessions landing independently instead of spending each other’s grace', () => {
    writeConfig({ hardCapGraceCalls: 2 });
    // compact-pressure itself is session-scoped: both live sessions must have their
    // own actual over-cap estimate, rather than letting session B inherit A's flat
    // legacy record in this fixture.
    setPressure(168_695, {
      sessions: {
        'session-a': { estimatedTotalTokens: 168_695, updatedAt: Date.now() },
        'session-b': { estimatedTotalTokens: 168_695, updatedAt: Date.now() },
      },
    });
    writeRun();
    const call = (sessionId) => runHook({
      session_id: sessionId,
      tool_name: 'Edit',
      tool_input: { file_path: `${sessionId}.js` },
    });

    // Session A exhausts its own two landing calls.
    expect(call('session-a').status).toBe(0);
    expect(call('session-a').status).toBe(0);
    expect(call('session-a').status).toBe(2);

    // Session B must still receive its full independent landing allowance.
    expect(call('session-b').status).toBe(0);
    expect(call('session-b').status).toBe(0);
    expect(call('session-b').status).toBe(2);
    expect(readGrace('session-a').used).toBe(2);
    expect(readGrace('session-b').used).toBe(2);
  });

  // Regression: parallel subagents hitting the cap in the same episode used to race the
  // single read-modify-write counter (all read used=N, all wrote N+1), multiplying the
  // budget. Exclusive slot claims must spend exactly hardCapGraceCalls no matter how many
  // processes ask at once.
  it('spends exactly the configured budget under parallel subagent races', async () => {
    writeConfig({ hardCapGraceCalls: 4 });
    setPressure(168_695);
    writeRun();

    const payload = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'a.js' } });
    const runOne = () => new Promise((resolve) => {
      const child = execFile('bash', [hookPath], {
        cwd: sandbox,
        env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
        timeout: 20000,
      }, (error, stdout, stderr) => {
        resolve({
          status: error ? (Number.isFinite(error.code) ? error.code : 1) : 0,
          stdout: stdout ?? '',
          stderr: stderr ?? '',
        });
      });
      child.stdin.end(payload);
    });

    const results = await Promise.all(Array.from({ length: 8 }, () => runOne()));
    const granted = results.filter((r) => r.status === 0);
    const refused = results.filter((r) => r.status === 2);
    expect(granted).toHaveLength(4);
    expect(refused).toHaveLength(4);
    expect(refused.every((r) => /grace window .* is already exhausted/.test(r.stderr))).toBe(true);

    // The granted calls must be 4 DISTINCT slots — grace 1/4, 2/4, 3/4, 4/4 exactly once.
    const graceNumbers = granted
      .map((r) => /grace (\d+)\/4/.exec(r.stderr)?.[1])
      .filter(Boolean)
      .sort();
    expect(graceNumbers).toEqual(['1', '2', '3', '4']);

    const sentinels = fs.readdirSync(path.join(sandbox, '.ukit', 'storage', 'cache'))
      .filter((name) => /^hardcap-grace\.default\.json\.\d+$/.test(name))
      .map((name) => Number(name.split('.').pop()))
      .sort((a, b) => a - b);
    expect(sentinels).toEqual([1, 2, 3, 4]);
    // The single-JSON mirror is advisory: under a parallel race any winner may be the last
    // writer, so its `used` can trail the true slot count. Sentinels above are the truth.
    expect(readGrace().used).toBeGreaterThanOrEqual(1);
    expect(readGrace().used).toBeLessThanOrEqual(4);

    // And the next sequential call is hard-blocked — the budget was not inflated.
    expect(runHook().status).toBe(2);
  }, 30000);

  it('does not top the budget up when only the cursor advances', () => {
    // The whole point of the ceiling: a long run must not mint itself unlimited grace by
    // moving to the next wave while the context keeps growing.
    writeConfig({ hardCapGraceCalls: 2 });
    setPressure(168_695);
    writeRun({ cursor: 'wave 1 batch 1' });
    expect(runHook().status).toBe(0);
    expect(runHook().status).toBe(0);

    writeRun({ phase: 'I3', cursor: 'wave 2 batch 1' });
    setPressure(171_000); // still climbing
    expect(runHook().status).toBe(2);
  });

  it('restores the budget after a real compaction drops the estimate', () => {
    writeConfig({ hardCapGraceCalls: 2 });
    setPressure(168_695);
    writeRun();
    expect(runHook().status).toBe(0);
    expect(runHook().status).toBe(0);
    expect(runHook().status).toBe(2);

    // /compact happened, counter reset below the cap, then the session grew past it again.
    setPressure(120_000);
    expect(runHook().status).toBe(0);
    expect(fs.existsSync(gracePath())).toBe(false);

    setPressure(165_000);
    const res = runHook();
    expect(res.status).toBe(0);
    expect(res.stderr).toMatch(/grace 1\/2/);
  });

  it('still honours hardCapBlock=false as a full escape hatch', () => {
    writeConfig({ hardCapBlock: false });
    setPressure(500_000);
    expect(runHook().status).toBe(0);
  });

  it.each(['false', null, 0, [], {}])(
    'fails open when hardCapBlock is malformed (%j) instead of bricking mutations',
    (hardCapBlock) => {
      writeConfig({ hardCapBlock });
      setPressure(500_000);

      const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'src/app.js' } });

      expect(res.status).toBe(0);
      expect(res.stderr).toBe('');
    },
  );

  it('unblocks and resets when the transcript proves a compaction the PreCompact hook missed', () => {
    // Regression for 2.2.14: SDK/VSCode auto-compact rewrote the live context without the
    // PreCompact hook firing, so the counter kept counting compacted-away history and the
    // gate bricked a healthy session at a phantom 528k tokens.
    writeConfig();
    setPressure(168_695);
    const { transcriptPath, boundaryAt } = writeTranscript();

    const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'a.js' }, transcript_path: transcriptPath });

    expect(res.status).toBe(0);
    const healed = readPressure();
    expect(healed.lastCompactBoundaryAt).toBe(boundaryAt);
    expect(healed.sessionTokens).toBeLessThan(1_000);
    expect(healed.estimatedTotalTokens).toBeLessThan(160_000);
  });

  it('coalesces transcript-tail scans during a mutation burst, then refreshes after its short TTL', () => {
    writeConfig();
    const { transcriptPath } = writeTranscript();
    setPressure(168_695, {
      transcriptBoundaryProbe: { path: transcriptPath, checkedAt: Date.now(), boundaryAt: 0 },
    });

    // The fresh cached negative probe deliberately avoids reopening/parsing the transcript.
    // PreCompact still handles normal compactions immediately; this only coalesces the
    // auto-compact fallback path.
    const cached = runHook({ tool_name: 'Edit', tool_input: { file_path: 'a.js' }, transcript_path: transcriptPath });
    expect(cached.status).toBe(2);
    expect(readPressure().estimatedTotalTokens).toBe(168_695);

    // Expire that probe and the next mutation must scan, detect the boundary, and heal.
    const pressure = readPressure();
    pressure.transcriptBoundaryProbe.checkedAt = Date.now() - 3_000;
    fs.writeFileSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'compact-pressure.json'), JSON.stringify(pressure));
    const refreshed = runHook({ tool_name: 'Edit', tool_input: { file_path: 'a.js' }, transcript_path: transcriptPath });
    expect(refreshed.status).toBe(0);
    expect(readPressure().estimatedTotalTokens).toBeLessThan(160_000);
  });

  it('re-arms after the healed boundary — the same boundary never resets the counter twice', () => {
    writeConfig();
    const { transcriptPath, boundaryAt } = writeTranscript();
    setPressure(168_695, { lastCompactBoundaryAt: boundaryAt });

    const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'a.js' }, transcript_path: transcriptPath });

    expect(res.status).toBe(2);
    expect(readPressure().estimatedTotalTokens).toBe(168_695);
  });

  it('block message orders the model to tell the user to run /compact immediately', () => {
    writeConfig();
    setPressure(168_695);

    const res = runHook();

    expect(res.stderr).toMatch(/FIRST ACTION IN YOUR REPLY/);
    expect(res.stderr).toMatch(/gõ \/compact ngay/);
  });

  it('leaves non-gated tools alone', () => {
    writeConfig();
    setPressure(168_695);
    expect(runHook({ tool_name: 'Read', tool_input: {} }).status).toBe(0);
  });

  it('fails open on malformed stdin and unreadable state', () => {
    writeConfig();
    setPressure(168_695);
    expect(runHook('not json at all').status).toBe(0);

    fs.writeFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), '');
    expect(runHook().status).toBe(2); // empty cursor file = no run, block as before
  });

  // -------------------------------------------------------------------------
  // TASK-003: truncated payload salvage of tool_name. A complete recovered tool
  // name takes the normal verdict path; an unrecoverable one emits `deny` —
  // never `ask` (ask auto-approves under bypassPermissions on the direct host).
  // -------------------------------------------------------------------------
  describe('truncated payload salvage (TASK-003)', () => {
    const MIB = 1024 * 1024;
    const PAD = 'p'.repeat(3 * MIB);
    const truncatedInput = (prefix) => `${prefix},"pad":"${PAD}`;

    it('complete salvaged tool_name over cap -> normal hard block', () => {
      writeConfig();
      setPressure(168_695);
      const res = runHook(truncatedInput('{"tool_name":"Edit","tool_input":{"file_path":"a.js"}'));
      expect(res.status).toBe(2);
      expect(res.stderr).toMatch(/BLOCKED \(context hard cap\)/);
    });

    it('complete salvaged tool_name under cap -> normal allow', () => {
      writeConfig();
      setPressure(100_000);
      const res = runHook(truncatedInput('{"tool_name":"Bash","tool_input":{"command":"ls"}'));
      expect(res.status).toBe(0);
    });

    it('cut INSIDE tool_name -> structured deny, never ask', () => {
      writeConfig();
      setPressure(168_695);
      const res = runHook(truncatedInput('{"tool_name":"Edi'));
      expect(res.status).toBe(0);
      const line = res.stdout.split('\n').find((l) => l.trim().startsWith('{'));
      const dec = line ? JSON.parse(line) : null;
      expect(dec?.hookSpecificOutput?.permissionDecision).toBe('deny');
      expect(res.stderr).toMatch(/BLOCKED/);
    });
  });

  it('template and installed mirror stay byte-identical', () => {
    expect(fs.readFileSync(MIRROR, 'utf8')).toBe(fs.readFileSync(HOOK, 'utf8'));
  });

  it('is registered in the manifest and wired on PreToolUse', () => {
    const manifest = fs.readFileSync(path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
    expect(manifest).toMatch(/sourceTemplate: \.claude\/hooks\/context-hardcap-gate\.sh/);

    const settings = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'template_project', '.claude', 'settings.json'), 'utf8'),
    );
    expect(JSON.stringify(settings.hooks.PreToolUse)).toMatch(/context-hardcap-gate\.sh/);
  });
});
