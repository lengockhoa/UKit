import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { copyModuleClosureSync } from '../../scripts/install/module-dependency-closure.mjs';

const PROJECT_ROOT = path.resolve(process.cwd());
const TEMPLATE_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const LIVE_HOOK = path.join(PROJECT_ROOT, '.claude', 'hooks', 'handoff-resume.sh');
const RUNTIME_SRC = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'execution-ledger.mjs');

let sandbox;
let hookPath;

function promptKey(prompt) {
  return `prompt-${crypto.createHash('sha256').update(prompt).digest('hex').slice(0, 20)}`;
}

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-resume-'));
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents'), { recursive: true });
  hookPath = path.join(sandbox, '.claude', 'hooks', 'handoff-resume.sh');
  fs.copyFileSync(TEMPLATE_HOOK, hookPath);
  copyModuleClosureSync(RUNTIME_SRC, path.join(sandbox, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs'));
  for (const dep of ['cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs']) fs.copyFileSync(path.join(path.dirname(RUNTIME_SRC), dep), path.join(sandbox, '.claude', 'ukit', 'runtime', dep));
  // execution-ledger imports its lock/journal siblings — ship the trio like installs do.
  fs.copyFileSync(
    path.join(path.dirname(RUNTIME_SRC), 'token-utils.mjs'),
    path.join(sandbox, '.claude', 'ukit', 'runtime', 'token-utils.mjs'),
  );
  fs.copyFileSync(
    path.join(path.dirname(RUNTIME_SRC), 'async-lock.mjs'),
    path.join(sandbox, '.claude', 'ukit', 'runtime', 'async-lock.mjs'),
  );
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

function writeOrdinaryState({ sessionId = 'session-a', blocker = null, complete = false } = {}) {
  const prompt = 'fix the ordinary task';
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit'), { recursive: true });
  fs.writeFileSync(
    path.join(sandbox, '.claude', 'ukit', 'skill-router-state.json'),
    JSON.stringify({
      sessionId,
      requestKey: 'request-a',
      fingerprint: 'route-fingerprint-a',
      routingContext: { lastExplicitUserPromptText: prompt },
      routeSummary: {
        executionMode: 'local-fix',
        executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] },
      },
    }),
  );
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger', `${sessionId}.json`),
    JSON.stringify({
      version: 1,
      sessionKey: sessionId,
      sessionId,
      requestKey: 'request-a',
      promptKey: promptKey(prompt),
      writeSucceeded: complete,
      verificationSucceeded: complete,
      blocker,
    }),
  );
}

function writeResumeIntent({ sessionId = 'session-a', prompt = 'fix the ordinary task' } = {}) {
  fs.writeFileSync(
    path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents', `${sessionId}.json`),
    JSON.stringify({
      version: 1,
      sessionKey: sessionId,
      sessionHash: crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 32),
      promptKey: promptKey(prompt),
      requestKey: 'request-a',
      routeFingerprint: 'route-fingerprint-a',
      createdAt: Date.now(),
      expiresAt: Date.now() + 60_000,
    }),
  );
}

function runHook(payload, { timeoutMs = 20_000 } = {}) {
  const result = spawnSync('bash', [hookPath], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: timeoutMs,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

describe('handoff-resume.sh ordinary routed-task recovery', () => {
  it('injects and consumes a matching redacted resume intent after compaction', () => {
    writeOrdinaryState();
    writeResumeIntent();

    const first = runHook({ source: 'compact', session_id: 'session-a' });

    expect(first.status).toBe(0);
    expect(first.stdout).toMatch(/unfinished routed task|CONTINUATION/i);
    expect(first.stdout).not.toContain('fix the ordinary task');
    expect(first.stdout).not.toContain('request-a');
    expect(fs.existsSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents', 'session-a.json'))).toBe(false);

    const second = runHook({ source: 'compact', session_id: 'session-a' });
    expect(second.stdout).toBe('');
  });

  it('keeps the resume intent when the text could not be written', () => {
    writeOrdinaryState();
    writeResumeIntent();
    const readOnly = fs.openSync(hookPath, 'r');
    try {
      spawnSync('bash', [hookPath], {
        cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox }, stdio: ['pipe', readOnly, 'pipe'],
        input: JSON.stringify({ source: 'compact', session_id: 'session-a' }), timeout: 20_000,
      });
    } finally { fs.closeSync(readOnly); }

    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toContain('UKIT ROUTED TASK RESUME');
    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toBe('');
  });

  it('does not resume an intent from another session, a blocker, or a completed ledger', () => {
    writeOrdinaryState({ sessionId: 'session-a', blocker: 'approval required' });
    writeResumeIntent({ sessionId: 'session-a' });
    expect(runHook({ source: 'compact', session_id: 'session-b' }).stdout).toBe('');
    expect(fs.existsSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents', 'session-a.json'))).toBe(true);

    writeOrdinaryState({ sessionId: 'session-a', complete: true });
    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toBe('');
  });

  it('does not resume when the ledger safe key or current route identity changed', () => {
    writeOrdinaryState();
    writeResumeIntent();

    const ledgerPath = path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger', 'session-a.json');
    const ledger = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
    fs.writeFileSync(ledgerPath, JSON.stringify({ ...ledger, sessionKey: 'different-session' }));
    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toBe('');

    fs.writeFileSync(ledgerPath, JSON.stringify(ledger));
    const statePath = path.join(sandbox, '.claude', 'ukit', 'skill-router-state.json');
    const state = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    // requestKey re-keys on EVERY tool call (the router folds the command/target into it),
    // so after a real compaction it never matches the intent's key. Requiring equality is
    // exactly what made post-compact resume a silent no-op (the multi-file stall). A
    // drifted requestKey alone must still resume — prompt identity is the real guard.
    fs.writeFileSync(statePath, JSON.stringify({ ...state, requestKey: 'request-b' }));
    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toMatch(/CONTINUATION/);

    writeResumeIntent();
    fs.writeFileSync(statePath, JSON.stringify({
      ...state,
      routingContext: { lastExplicitUserPromptText: 'a different request' },
    }));
    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toBe('');
  });

  it('ignores expired or malformed intents without exposing their contents', () => {
    writeOrdinaryState();
    const intentPath = path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents', 'session-a.json');
    fs.writeFileSync(intentPath, JSON.stringify({
      version: 1,
      sessionKey: 'session-a',
      sessionHash: crypto.createHash('sha256').update('session-a').digest('hex').slice(0, 32),
      promptKey: promptKey('fix the ordinary task'),
      requestKey: 'secret-command-should-not-appear',
      expiresAt: Date.now() - 1,
    }));

    // Expiry bounds cross-session reuse only; a same-session compact restore ignores age
    // (see compactionContinuity.test.js), so the expiry check uses a non-compact source.
    const expired = runHook({ source: 'resume', session_id: 'session-a' });
    expect(expired.status).toBe(0);
    expect(expired.stdout).toBe('');
    expect(expired.stdout).not.toContain('secret-command-should-not-appear');

    fs.writeFileSync(intentPath, '{not-json');
    expect(runHook({ source: 'compact', session_id: 'session-a' }).stdout).toBe('');
  });

  it('exits cleanly within a bounded wall clock when the runtime hangs', () => {
    writeOrdinaryState();
    writeResumeIntent();
    // Simulate a wedged runtime whose readResumeIntent never settles (stalled mount,
    // lock wait that never resolves). The live interval handle is what a real hang looks
    // like to the event loop — a bare pending promise would just let node exit. The hook
    // is advisory, so it must still end in exit 0 on its own instead of stalling the
    // session start mid-run with no visible reason.
    fs.writeFileSync(
      path.join(sandbox, '.claude', 'ukit', 'runtime', 'execution-ledger.mjs'),
      [
        'export async function readResumeIntent() {',
        '  setInterval(() => {}, 1000); // live handle — the shape of a real hang',
        '  return new Promise(() => {}); // never settles',
        '}',
        '',
      ].join('\n'),
    );

    const startedAt = Date.now();
    const result = runHook({ source: 'compact', session_id: 'session-a' }, { timeoutMs: 9_000 });
    const elapsedMs = Date.now() - startedAt;

    expect(result.status).toBe(0);
    expect(elapsedMs).toBeLessThan(8_000);
  });

  it('keeps the template and installed hook mirrors identical', () => {
    expect(fs.readFileSync(LIVE_HOOK, 'utf8')).toBe(fs.readFileSync(TEMPLATE_HOOK, 'utf8'));
  });
});
