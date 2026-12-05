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
    JSON.stringify({ compact: { ...compact } }),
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

describe('context-hardcap-gate.sh (orange/red advisory; blocks only at the stop tier)', () => {
  const NEVER_BLOCK = (res) => {
    expect(res.status).toBe(0);
    expect(res.stderr).not.toMatch(/BLOCKED/);
    expect(`${res.stdout}${res.stderr}`).not.toMatch(/gõ \/compact ngay/);
  };
  const call = (sessionId, file = 'a.js') => runHook({
    session_id: sessionId, tool_name: 'Edit', tool_input: { file_path: file },
  });

  it('stays silent below the orange tier', () => {
    writeConfig();
    setPressure(140_000);
    const res = runHook();
    NEVER_BLOCK(res);
    expect(res.stdout).toBe('');
  });

  it('in the orange tier emits a structured systemMessage advisory and exits 0', () => {
    writeConfig();
    setPressure(170_000);
    const res = runHook();
    NEVER_BLOCK(res);
    const decision = JSON.parse(res.stdout.trim());
    expect(decision.systemMessage).toMatch(/docs\/STATUS\.md/);
    expect(decision.systemMessage).toMatch(/delegate/i);
    expect(decision.systemMessage).toMatch(/MANDATORY/);
    expect(decision.systemMessage).not.toMatch(/run \/compact now/i);
  });

  it('advises once per cooldown, then stays quiet while still over the cap', () => {
    writeConfig();
    setPressure(170_000);
    const first = call('session-a');
    const second = call('session-a', 'b.js');
    NEVER_BLOCK(first);
    NEVER_BLOCK(second);
    expect(first.stdout).toMatch(/systemMessage/);
    expect(second.stdout).toBe('');
  });

  it('re-advises after the cooldown expires and after dropping under the cap', () => {
    writeConfig();
    setPressure(170_000);
    call('session-a');
    fs.writeFileSync(gracePath('session-a'), JSON.stringify({ ts: Date.now() - 11 * 60 * 1000 }));
    expect(call('session-a').stdout).toMatch(/systemMessage/);

    setPressure(120_000);
    NEVER_BLOCK(call('session-a'));
    expect(fs.existsSync(gracePath('session-a'))).toBe(false);
    setPressure(165_000);
    expect(call('session-a').stdout).toMatch(/systemMessage/);
  });

  it('cooldown is per session', () => {
    writeConfig();
    setPressure(170_000, {
      sessions: {
        'session-a': { estimatedTotalTokens: 170_000, updatedAt: Date.now() },
        'session-b': { estimatedTotalTokens: 170_000, updatedAt: Date.now() },
      },
    });
    expect(call('session-a').stdout).toMatch(/systemMessage/);
    expect(call('session-b').stdout).toMatch(/systemMessage/);
  });

  it('never blocks with an unfinished run, finished run, ledger task or blocker', () => {
    writeConfig();
    setPressure(170_000);
    writeRun();
    NEVER_BLOCK(call('s1'));
    writeRun({ phase: 'done' });
    NEVER_BLOCK(call('s2'));
    writeOrdinaryLedger({ ledger: { blocker: 'user approval required' } });
    NEVER_BLOCK(call('s3'));
    expect(readResumeIntents()).toEqual([]);
  });

  it('never exits 2 under parallel calls below the stop tier', async () => {
    writeConfig();
    setPressure(170_000);
    const payload = JSON.stringify({ tool_name: 'Edit', tool_input: { file_path: 'a.js' } });
    const runOne = () => new Promise((resolve) => {
      const child = execFile('bash', [hookPath], {
        cwd: sandbox,
        env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
        timeout: 20000,
      }, (error, stdout, stderr) => resolve({
        status: error ? (Number.isFinite(error.code) ? error.code : 1) : 0, stdout, stderr,
      }));
      child.stdin.end(payload);
    });
    const results = await Promise.all(Array.from({ length: 6 }, () => runOne()));
    expect(results.every((r) => r.status === 0)).toBe(true);
  }, 30000);

  it('still honours hardCapBlock=false as a full escape hatch', () => {
    writeConfig({ hardCapBlock: false });
    setPressure(500_000);
    const res = runHook();
    NEVER_BLOCK(res);
    expect(res.stdout).toBe('');
  });

  it.each(['false', null, 0, [], {}])(
    'fails open silently when hardCapBlock is malformed (%j)',
    (hardCapBlock) => {
      writeConfig({ hardCapBlock });
      setPressure(500_000);
      const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'src/app.js' } });
      expect(res.status).toBe(0);
      expect(res.stderr).toBe('');
    },
  );

  it('heals via transcript compact_boundary: no advisory after a missed compaction', () => {
    writeConfig();
    setPressure(170_000);
    const { transcriptPath, boundaryAt } = writeTranscript();
    const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'a.js' }, transcript_path: transcriptPath });
    NEVER_BLOCK(res);
    expect(res.stdout).toBe('');
    const healed = readPressure();
    expect(healed.lastCompactBoundaryAt).toBe(boundaryAt);
    expect(healed.estimatedTotalTokens).toBeLessThan(150_000);
  });

  it('re-arms after the healed boundary: same boundary never resets twice', () => {
    writeConfig();
    const { transcriptPath, boundaryAt } = writeTranscript();
    setPressure(170_000, { lastCompactBoundaryAt: boundaryAt });
    const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'a.js' }, transcript_path: transcriptPath });
    NEVER_BLOCK(res);
    expect(res.stdout).toMatch(/systemMessage/);
    expect(readPressure().estimatedTotalTokens).toBe(170_000);
  });

  it('leaves non-gated tools alone', () => {
    writeConfig();
    setPressure(170_000);
    const res = runHook({ tool_name: 'Read', tool_input: {} });
    NEVER_BLOCK(res);
    expect(res.stdout).toBe('');
  });

  it('fails open on malformed stdin', () => {
    writeConfig();
    setPressure(170_000);
    NEVER_BLOCK(runHook('not json at all'));
  });

  it('hook source has no user-facing /compact request wording', () => {
    const src = fs.readFileSync(HOOK, 'utf8');
    expect(src).not.toMatch(/gõ \/compact ngay|FIRST ACTION IN YOUR REPLY|run \/compact now/);
  });

  describe('stop tier (>= 250k): blocks, persist writes exempt, never asks the user to /compact', () => {
    const NO_USER_COMPACT = /(?<!not )run \/compact now|(?<!not )ask the user to \/?compact|gõ \/compact/i;

    it('260k Edit of source -> exit 2 with the STOP text on stderr', () => {
      writeConfig();
      setPressure(260_000);
      const res = runHook({ tool_name: 'Edit', tool_input: { file_path: 'src/app.js' } });
      expect(res.status).toBe(2);
      expect(res.stderr).toMatch(/STOP new work: context >=250,000/);
      expect(res.stderr).toMatch(/host auto-compaction will fire and UKit restores the work/);
      expect(res.stderr).toMatch(/do not ask the user to \/compact/);
      expect(res.stderr).not.toMatch(NO_USER_COMPACT);
    });

    it('260k Bash is blocked, even when it targets a persist path', () => {
      writeConfig();
      setPressure(260_000);
      expect(runHook({ tool_name: 'Bash', tool_input: { command: 'echo x > docs/STATUS.md' } }).status).toBe(2);
    });

    it.each(['docs/STATUS.md', 'docs/WORKLOG.md', 'docs/AI_HANDOFF/tasks/TASK-001.md', '.ukit/storage/x.json'])(
      '260k Write to persist path %s is allowed',
      (file) => {
        writeConfig();
        setPressure(260_000);
        const res = runHook({ tool_name: 'Write', tool_input: { file_path: file } });
        expect(res.status).toBe(0);
        expect(res.stdout).toMatch(/STOP new work/);
      },
    );

    it('persist-path lookalikes outside the project stay blocked', () => {
      writeConfig();
      setPressure(260_000);
      expect(runHook({ tool_name: 'Write', tool_input: { file_path: '../docs/STATUS.md' } }).status).toBe(2);
    });

    it('220k is the red advisory (exit 0), not a block', () => {
      writeConfig();
      setPressure(220_000);
      const res = runHook();
      NEVER_BLOCK(res);
      expect(JSON.parse(res.stdout.trim()).systemMessage).toMatch(/200,000/);
    });

    it('legacy hardCapTokens maps to the stop tier', () => {
      writeConfig({ hardCapTokens: 300_000 });
      setPressure(260_000);
      NEVER_BLOCK(runHook());
      setPressure(310_000);
      expect(runHook().status).toBe(2);
    });

    it('hardCapBlock=false still releases the stop block', () => {
      writeConfig({ hardCapBlock: false });
      setPressure(260_000);
      NEVER_BLOCK(runHook());
    });
  });

  describe('truncated payload (fail open, never deny)', () => {
    const MIB = 1024 * 1024;
    const PAD = 'p'.repeat(3 * MIB);
    const truncatedInput = (prefix) => `${prefix},"pad":"${PAD}`;

    it('complete salvaged tool_name over cap -> advisory, exit 0', () => {
      writeConfig();
      setPressure(170_000);
      const res = runHook(truncatedInput('{"tool_name":"Edit","tool_input":{"file_path":"a.js"}'));
      NEVER_BLOCK(res);
      expect(res.stdout).toMatch(/systemMessage/);
    });

    it('cut INSIDE tool_name -> exit 0 with notice, no permission deny', () => {
      writeConfig();
      setPressure(170_000);
      const res = runHook(truncatedInput('{"tool_name":"Edi'));
      NEVER_BLOCK(res);
      expect(res.stdout).not.toMatch(/permissionDecision/);
    });
  });

  it('template and installed mirror stay byte-identical', () => {
    expect(fs.readFileSync(MIRROR, 'utf8')).toBe(fs.readFileSync(HOOK, 'utf8'));
  });

  it('is registered in the manifest and wired on PreToolUse', () => {
    const manifest = fs.readFileSync(path.join(PROJECT_ROOT, 'manifests', 'platform.full.yaml'), 'utf8');
    expect(manifest).toMatch(/sourceTemplate: \.claude\/hooks\/context-hardcap-gate\.sh/);
    expect(manifest).toMatch(/sourceTemplate: \.claude\/hooks\/context-hardcap-gate\.mjs/);

    const settings = JSON.parse(
      fs.readFileSync(path.join(PROJECT_ROOT, 'template_project', '.claude', 'settings.json'), 'utf8'),
    );
    expect(JSON.stringify(settings.hooks.PreToolUse)).toMatch(/context-hardcap-gate\.mjs/);
  });
});
