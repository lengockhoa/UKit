import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';

// RC-A: command authority reaches the completion gate. A handoff-create (planning-only) or
// review/status session must never be told to "make the Edit/Write now"; implement/fullstack
// and unknown phases keep the strict gate. Claude path = `--evaluate-stop` CLI, omp path =
// in-process runSessionStop; both resolve the phase through the same shared helper.

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ledgerScript = path.join(repoRoot, 'template_project/.claude/ukit/runtime/execution-ledger.mjs');

const stateFor = (sessionId) => ({
  sessionId,
  requestKey: 'req-1',
  source: 'skill-router',
  routeSummary: {
    line: 'task=local-fix',
    executionMode: 'local-fix',
    executionContract: { completionEvidence: ['write-evidence', 'verification-evidence'], modelTier: 'code' },
  },
});

const claudeTag = (cmd) => ({ type: 'user', message: { role: 'user', content: `<command-name>/ukit:${cmd}</command-name>` } });
const ompHeading = (cmd) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: `# /ukit:${cmd} — body` }] } });

let root;
function writeTranscript(entries) {
  const f = path.join(root, 'transcript.jsonl');
  fs.writeFileSync(f, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return f;
}
function seedRoot(sessionId, ledger) {
  fs.mkdirSync(path.join(root, '.claude/ukit'), { recursive: true });
  fs.writeFileSync(path.join(root, '.claude/ukit/skill-router-state.json'), JSON.stringify(stateFor(sessionId)));
  if (ledger) {
    fs.mkdirSync(path.join(root, '.ukit/storage/cache/exec-ledger'), { recursive: true });
    fs.writeFileSync(path.join(root, '.ukit/storage/cache/exec-ledger', `${sessionId}.json`), JSON.stringify(ledger));
  }
}
function stopCli(sessionId, transcriptPath) {
  const r = spawnSync(process.execPath, [ledgerScript, '--evaluate-stop'], {
    cwd: root,
    input: JSON.stringify({ hook_event_name: 'Stop', session_id: sessionId, transcript_path: transcriptPath }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: root },
    encoding: 'utf8',
  });
  const line = String(r.stdout).split('\n').find(Boolean);
  return line ? JSON.parse(line) : {};
}

beforeEach(() => { root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-phase-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

describe('evaluateCompletion phase policy (shared runtime)', () => {
  const state = stateFor('s');
  it('control: no phase → strict gate continues toward Edit/Write', () => {
    expect(evaluateCompletion({ state, ledger: {} })).toMatchObject({ continue: true });
  });
  it('create + no source write → planning-only release, never a continuation', () => {
    const r = evaluateCompletion({ state, ledger: {}, phase: 'create' });
    expect(r).toMatchObject({ continue: false, gateRelease: 'planning-only' });
    expect(r.reason).not.toMatch(/Edit\/Write now/i);
  });
  it('create + planning-scope writes (docs/tests) still releases', () => {
    const ledger = { writeAttempted: true, writeSucceeded: true, receipts: [{ kind: 'write', file: 'docs/AI_HANDOFF/PLAN.md' }, { kind: 'write', file: 'tests/a.test.js' }] };
    expect(evaluateCompletion({ state, ledger, phase: 'create' })).toMatchObject({ continue: false, gateRelease: 'planning-only' });
  });
  it('create + a source write keeps the strict gate (violation is not excused)', () => {
    const ledger = { writeAttempted: true, writeSucceeded: true, receipts: [{ kind: 'write', file: 'src/a.js' }] };
    expect(evaluateCompletion({ state, ledger, phase: 'create' })).toMatchObject({ continue: true });
  });
  it('review without a write releases; review that wrote source keeps the gate', () => {
    expect(evaluateCompletion({ state, ledger: {}, phase: 'review' })).toMatchObject({ continue: false, gateRelease: 'phase-no-mutation' });
    const ledger = { writeAttempted: true, writeSucceeded: true, receipts: [{ kind: 'write', file: 'src/a.js' }] };
    expect(evaluateCompletion({ state, ledger, phase: 'review' })).toMatchObject({ continue: true });
  });
  it('unknown phase value never relaxes the gate', () => {
    expect(evaluateCompletion({ state, ledger: {}, phase: 'fullstack' })).toMatchObject({ continue: true });
    expect(evaluateCompletion({ state, ledger: {}, phase: 'bogus' })).toMatchObject({ continue: true });
  });
});

describe('non-gated mode warning precision (Defect 2)', () => {
  const st = { sessionId: 'n', requestKey: 'r', source: 'skill-router', routeSummary: { line: 'task=review-release', executionMode: 'review-release', executionContract: { completionEvidence: ['verification-evidence'], modelTier: 'smart' } } };
  it('no write attempted → advisory wording, not the gate message', () => {
    const r = evaluateCompletion({ state: st, ledger: {} });
    expect(r.continue).toBe(false);
    expect(r.gateRelease).toBe('advisory-no-write');
    expect(r.reason).not.toMatch(/missing verification-evidence/);
  });
  it('a write without verification keeps the gate message', () => {
    const r = evaluateCompletion({ state: st, ledger: { writeAttempted: true, writeSucceeded: true, receipts: [{ kind: 'write', file: 'src/a.js' }] } });
    expect(r.reason).toMatch(/missing verification-evidence/);
  });
});
