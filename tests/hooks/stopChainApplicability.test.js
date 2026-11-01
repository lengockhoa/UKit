import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { analyzeTaskIntent, applyTaskSemantics } from '../../template_project/.claude/ukit/index/publication-intent.mjs';

// Full-chain applicability: registered runner -> completion-gate.sh -> stop-coordinator -> execution-ledger.
// Fixtures are isolated sandboxes (replay/unit level). They prove UKit-owned verdict, JSON and native exit;
// they do NOT certify live Claude Code host aggregation of separately registered hooks (HOST_UNVERIFIED).
const ROOT = path.resolve(import.meta.dirname, '../..');
const SID = 'sess-applicability';
const promptKey = (text) => `prompt-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 20)}`;
// UKIT_CHAIN_SOURCE=installed runs the identical matrix against the installed .claude/ runtime instead of the template.
const SRC = process.env.UKIT_CHAIN_SOURCE === 'installed' ? '.claude' : 'template_project/.claude';
let sandbox;

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'stop-applicability-'));
  fs.mkdirSync(path.join(sandbox, '.ukit/storage/cache/route-state'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.ukit/storage/cache/exec-ledger'), { recursive: true });
  fs.mkdirSync(path.join(sandbox, '.claude/hooks'), { recursive: true });
  fs.cpSync(path.join(ROOT, SRC, 'ukit'), path.join(sandbox, '.claude/ukit'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, SRC, 'hooks/completion-gate.sh'), path.join(sandbox, '.claude/hooks/completion-gate.sh'));
});
afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }));

function seed({ task, prompt, contract, ledger = {} }) {
  fs.writeFileSync(path.join(sandbox, '.ukit/storage/cache/route-state', `${SID}.json`), JSON.stringify({
    session_id: SID, sessionId: SID, taskInstanceId: task, requestKey: `req-${task}`,
    routingContext: { lastExplicitUserPromptText: prompt },
    routeSummary: { executionMode: 'local-fix', executionContract: contract },
  }));
  fs.writeFileSync(path.join(sandbox, '.ukit/storage/cache/exec-ledger', `${SID}.json`), JSON.stringify({
    requestKey: `req-${task}`, promptKey: promptKey(prompt), ...ledger }));
}
function chain(extra = {}) {
  const runner = path.join(sandbox, '.claude/ukit/runtime/hook-chain-runner.mjs');
  const gate = path.join(sandbox, '.claude/hooks/completion-gate.sh');
  const r = spawnSync(process.execPath, [runner, '--emit-verdict', '-', `${gate}:8`], {
    cwd: sandbox, env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox, UKIT_BLOCK_BREAKER: '1' },
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: SID, cwd: sandbox, ...extra }), encoding: 'utf8', timeout: 30_000 });
  let json = null;
  try { json = r.stdout.trim() ? JSON.parse(r.stdout) : {}; } catch { /* leave null */ }
  return { status: r.status, stderr: r.stderr, json, raw: r.stdout };
}
const code = { taskKind: 'CODE_IMPLEMENTATION', completionEvidence: ['write-evidence', 'verification-evidence'] };

describe('Stop chain applicability (replay level; host aggregation HOST_UNVERIFIED)', () => {
  it('incomplete task with an executable next step: block, native exit 0, no host stop control', () => {
    seed({ task: 'task-a', prompt: 'fix the parser', contract: code });
    const r = chain();
    expect(r.status, r.raw + r.stderr).toBe(0);
    expect(r.json.decision).toBe('block');
    expect(r.json.reason).toMatch(/write-evidence/);
    expect(r.json.continue).not.toBe(false);
  });
  it('a blocker recorded for a PREVIOUS task never terminates the new task (stale/foreign ownership)', () => {
    seed({ task: 'task-new', prompt: 'fix the parser', contract: code,
      ledger: { taskInstanceId: 'task-old', blocker: { kind: 'pretool-denial', visible: true, detail: 'old refusal' } } });
    const r = chain();
    expect(r.status, r.raw + r.stderr).toBe(0);
    expect(r.json.outcome).not.toBe('blocked');
    expect(r.json.decision).toBe('block');
    expect(r.json.reason).toMatch(/write-evidence/);
  });
  it('the SAME task blocker terminates truthfully, without block or host continue:false', () => {
    seed({ task: 'task-cur', prompt: 'fix the parser', contract: code,
      ledger: { taskInstanceId: 'task-cur', blocker: { kind: 'pretool-denial', visible: true, detail: 'refused before execution' } } });
    const r = chain();
    expect(r.status).toBe(0);
    expect(r.json).toMatchObject({ outcome: 'blocked', complete: false });
    expect(r.json.decision).not.toBe('block');
    expect(r.json.continue).not.toBe(false);
  });
  it('prohibited publication owes nothing: no block, no publish demand, no host stop control', () => {
    const prompt = 'Do not publish the package.';
    seed({ task: 'task-p', prompt, contract: { taskKind: 'MIXED', publication: true, completionEvidence: ['release-publication'] } });
    const r = chain();
    expect(r.status).toBe(0);
    expect(r.json.decision).not.toBe('block');
    expect(r.json.continue).not.toBe(false);
    expect(JSON.stringify(r.json)).not.toMatch(/npm view|publish receipt|release-publication/i);
  });
  it('prohibited publication WITH unmet code debt keeps the code debt and never demands publication', () => {
    const prompt = 'Fix src/a.js. Do not publish the package.';
    seed({ task: 'task-pc', prompt, contract: { taskKind: 'MIXED', publication: true, completionEvidence: ['write-evidence', 'verification-evidence', 'release-publication'] } });
    const r = chain();
    expect(r.status).toBe(0);
    expect(r.json.decision).toBe('block');
    expect(r.json.reason).toMatch(/write-evidence/);
    expect(r.json.reason).not.toMatch(/npm view|publish receipt/i);
  });
  it('deferred publication (replayed task-3cafd prompt) keeps code debt and never asks for publication proof', () => {
    const prompt = fs.readFileSync(path.join(ROOT, 'tests/fixtures/p1/task3cafd-owner-prompt.txt'), 'utf8');
    const contract = applyTaskSemantics({}, analyzeTaskIntent({ promptText: prompt }).semantic);
    seed({ task: 'task-3cafd-replay', prompt, contract });
    const r = chain();
    expect(r.status, r.raw + r.stderr).toBe(0);
    expect(r.json.decision).toBe('block');
    expect(r.json.reason).toMatch(/write-evidence/);
    expect(r.json.reason).not.toMatch(/release-publication|npm view|publish receipt/i);
  });
  it('satisfied read-only task completes: no block, no blocked outcome', () => {
    seed({ task: 'task-ro', prompt: 'what changed?', contract: { taskKind: 'READ_ONLY', statusReport: true, completionEvidence: [] } });
    const r = chain();
    expect(r.status).toBe(0);
    expect(r.json.decision).not.toBe('block');
    expect(r.json.outcome).not.toBe('blocked');
    expect(r.json.continue).not.toBe(false);
  });
  it('a reentrant Stop (stop_hook_active) does not let an unfinished task slip out as complete', () => {
    seed({ task: 'task-a', prompt: 'fix the parser', contract: code });
    const first = chain();
    const again = chain({ stop_hook_active: true });
    expect(first.json.decision).toBe('block');
    expect(again.status).toBe(0);
    expect(again.json.complete).not.toBe(true);
    expect(again.json.continue).not.toBe(false);
  });
});
