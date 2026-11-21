import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { readResumeIntent } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// Work must continue after auto-compaction from durable state: PreCompact checkpoints a
// resume intent, SessionStart(compact) restores it (any age, same session only).

const ROOT = path.resolve(process.cwd());
const TPL = path.join(ROOT, 'template_project');
const RUNTIME = path.join(TPL, '.claude', 'ukit', 'runtime');
const PROMPT = 'migrate the billing module to the new ledger';
const promptKey = (p) => `prompt-${crypto.createHash('sha256').update(p).digest('hex').slice(0, 20)}`;
const intentFile = (root, sid) => path.join(root, '.ukit', 'storage', 'cache', 'resume-intents', `${sid}.json`);

let sandbox;
beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-compact-cont-'));
  fs.mkdirSync(path.join(sandbox, '.claude', 'hooks'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'exec-ledger'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.ukit', 'storage', 'cache', 'resume-intents'), { recursive: true });
  fs.copyFileSync(path.join(TPL, '.claude/hooks/handoff-resume.sh'), path.join(sandbox, '.claude/hooks/handoff-resume.sh'));
  // The runtime dir is self-contained; copy it whole (reinject-context has many siblings).
  fs.cpSync(path.join(TPL, '.claude', 'ukit'), path.join(sandbox, '.claude/ukit'), { recursive: true });
});
afterEach(() => { if (process.env.KEEP) console.log('SANDBOX', sandbox); else fs.rmSync(sandbox, { recursive: true, force: true }); });

function writeState(sessionId = 's-a') {
  fs.writeFileSync(path.join(sandbox, '.claude/ukit/skill-router-state.json'), JSON.stringify({
    sessionId,
    ts: Date.now() - 3 * 3600_000, // multi-hour run: far older than the old 30 min TTL
    requestKey: 'r1',
    routingContext: { lastExplicitUserPromptText: PROMPT },
    routeSummary: { executionMode: 'local-fix', executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'] } },
  }));
  fs.writeFileSync(path.join(sandbox, '.ukit/storage/cache/exec-ledger', `${sessionId}.json`), JSON.stringify({
    version: 1, sessionKey: sessionId, sessionId, requestKey: 'r1', promptKey: promptKey(PROMPT),
    writeSucceeded: true, verificationSucceeded: false, blocker: null,
  }));
}

function writeIntent(sessionId, over = {}) {
  const t = Date.now() - 2 * 3600_000;
  fs.writeFileSync(intentFile(sandbox, sessionId), JSON.stringify({
    version: 1, sessionKey: sessionId,
    sessionHash: crypto.createHash('sha256').update(sessionId).digest('hex').slice(0, 32),
    promptKey: promptKey(PROMPT), requestKey: 'r1', cwd: sandbox,
    goal: PROMPT, contract: 'local-fix', observedEvidence: ['write-receipt'],
    unmetEvidence: ['verification-evidence'], nextStep: 'Produce the missing evidence (verification-evidence)',
    git: { head: 'abcdef1234567890', dirtyFiles: 2 },
    createdAt: t, expiresAt: t + 30 * 60_000, ...over,
  }));
}

function run(script, payload) {
  const r = script.endsWith('.sh')
    ? spawnSync('bash', [script], { cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox }, input: JSON.stringify(payload), encoding: 'utf8', timeout: 30_000 })
    : spawnSync('node', [script], { cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox }, input: JSON.stringify(payload), encoding: 'utf8', timeout: 30_000 });
  return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
}

describe('compaction continuity', () => {
  it('PreCompact (reinject-context) writes the resume intent with goal, evidence, next step and git', () => {
    writeState();
    const r = run(path.join(sandbox, '.claude/ukit/runtime/reinject-context.mjs'), { hook_event_name: 'PreCompact', session_id: 's-a' });
    expect(r.status).toBe(0);
    const intent = JSON.parse(fs.readFileSync(intentFile(sandbox, 's-a'), 'utf8'));
    expect(intent.goal).toBe(PROMPT);
    expect(intent.contract).toBeTruthy();
    expect(intent.observedEvidence).toContain('write-receipt');
    expect(intent.unmetEvidence.length).toBeGreaterThan(0);
    expect(intent.nextStep).toMatch(/missing evidence/);
    expect(intent).toHaveProperty('git');
    expect(intent.cwd).toBe(sandbox);
  });

  it('SessionStart(compact) emits the resume block for the same session after > 30 minutes', () => {
    writeState();
    writeIntent('s-a');
    const r = run(path.join(sandbox, '.claude/hooks/handoff-resume.sh'), { source: 'compact', session_id: 's-a' });
    expect(r.stdout).toContain('POST-COMPACTION RESUME');
    expect(r.stdout).toContain(PROMPT);
    expect(r.stdout).toContain('Unmet evidence: verification-evidence');
    expect(r.stdout).toMatch(/Compaction is not completion/);
    expect(fs.existsSync(intentFile(sandbox, 's-a'))).toBe(false);
  });

  it('ignores an other-session intent and a different-cwd intent', async () => {
    writeState();
    writeIntent('s-a');
    expect(run(path.join(sandbox, '.claude/hooks/handoff-resume.sh'), { source: 'compact', session_id: 's-b' }).stdout).toBe('');
    writeIntent('s-a', { cwd: '/somewhere/else' });
    expect(run(path.join(sandbox, '.claude/hooks/handoff-resume.sh'), { source: 'compact', session_id: 's-a' }).stdout).toBe('');
  });

  it('a stale intent is ignored outside a compact restore but honored in one; 24h bound applies', async () => {
    writeState();
    writeIntent('s-a');
    const payload = { session_id: 's-a' };
    expect(await readResumeIntent(sandbox, payload)).toBeNull();
    expect(await readResumeIntent(sandbox, payload, { compact: true })).toBeTruthy();
    const fresh = Date.now();
    writeIntent('s-a', { createdAt: fresh, expiresAt: fresh + 23 * 3600_000 });
    expect(await readResumeIntent(sandbox, payload)).toBeTruthy();
  });

  it('reinject-context under SessionStart only emits for source=compact', () => {
    writeState();
    const script = path.join(sandbox, '.claude/ukit/runtime/reinject-context.mjs');
    expect(run(script, { hook_event_name: 'SessionStart', source: 'startup', session_id: 's-a' }).stdout).toBe('');
    const compact = run(script, { hook_event_name: 'SessionStart', source: 'compact', session_id: 's-a' });
    expect(compact.stdout).toContain('PROJECT CONTEXT (post-compaction)');
  });
});

describe('compaction continuity wiring and guidance', () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
  const sessionStartCmd = (p) => JSON.parse(read(p)).hooks.SessionStart.flatMap((g) => g.hooks).map((h) => h.command).join('\n');

  it('settings SessionStart chain includes reinject-context (template and installed mirror)', () => {
    for (const p of ['template_project/.claude/settings.json', '.claude/settings.json']) {
      expect(sessionStartCmd(p)).toContain('reinject-context.sh');
    }
    expect(JSON.parse(read('template_project/.claude/settings.json')).hooks.PreCompact[0].hooks[0].command).toContain('reinject-context.sh');
  });

  it('omp session_start chain (used by session_compact) includes reinject exactly once; PreCompact skips for omp', () => {
    const bridge = read('template_project/.omp/hooks/pre/ukit-bridge.js');
    const line = bridge.split('\n').find((l) => l.trim().startsWith('session_start:'));
    expect(line.match(/reinject-context\.sh/g)).toHaveLength(1);
    expect(read('template_project/.claude/ukit/runtime/reinject-context.mjs')).toMatch(/hookEvent === 'PreCompact' && hookPayload\.ukit_harness === 'omp'/);
  });

  it('no guidance asks to start a FRESH session or Run /compact before the next cycle', () => {
    for (const p of [
      'template_project/.claude/hooks/context-window-guard.sh',
      'template_project/.claude/commands/ukit/handoff-review.md',
      'template_project/.claude/commands/ukit/handoff-implement.md',
      'template_project/docs/AI_HANDOFF/RULES.md',
    ]) {
      const t = read(p);
      expect(t, p).not.toMatch(/FRESH session/);
      expect(t, p).not.toMatch(/Run `\/compact` before/);
    }
    expect(read('template_project/docs/AI_HANDOFF/RULES.md')).not.toContain('188000');
  });
});
