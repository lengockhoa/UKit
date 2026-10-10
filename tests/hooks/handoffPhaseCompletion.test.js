import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateCompletion } from '../../template_project/.claude/ukit/runtime/execution-ledger.mjs';
import { runSessionStop } from '../../template_project/.omp/hooks/pre/ukit-bridge.js';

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

describe('Claude Stop path (--evaluate-stop CLI)', () => {
  it('create session: Stop is released with the planning-only message, not blocked', () => {
    seedRoot('c1');
    const out = stopCli('c1', writeTranscript([claudeTag('handoff-create')]));
    expect(out.decision).toBeUndefined();
    expect(out.systemMessage).toMatch(/planning-only/);
  });
  it('implement session: still blocked toward write/verification', () => {
    seedRoot('c2');
    const out = stopCli('c2', writeTranscript([claudeTag('handoff-implement')]));
    expect(out.decision).toBe('block');
  });
  it('create followed by implement in one session: the newest intent (implement) governs', () => {
    seedRoot('c3');
    const out = stopCli('c3', writeTranscript([claudeTag('handoff-create'), claudeTag('handoff-implement')]));
    expect(out.decision).toBe('block');
  });
  it('unreadable / missing transcript fails strict (blocked), never relaxed', () => {
    seedRoot('c4');
    expect(stopCli('c4', path.join(root, 'nope.jsonl')).decision).toBe('block');
  });
  it('torn newest evidence line fails strict', () => {
    seedRoot('c5');
    const f = path.join(root, 'torn.jsonl');
    fs.writeFileSync(f, `${JSON.stringify(claudeTag('handoff-create'))}\n{"type":"user","message":{"role":"user","content":"<command-name>/ukit:handoff-implement</command-na`);
    expect(stopCli('c5', f).decision).toBe('block');
  });
});

describe('omp Stop path (runSessionStop)', () => {
  function fakePi() {
    const messages = [];
    return { messages, pi: { exec: async () => ({ code: 0, stdout: '', stderr: '' }), logger: { warn() {}, info() {} }, sendMessage: (m) => messages.push(m), sendUserMessage: () => {} } };
  }
  const run = (cmdEntry, ledger = {}, extra = {}) => {
    const transcript_path = writeTranscript(cmdEntry);
    return runSessionStop(fakePi().pi, { type: 'session_stop', stop_hook_active: false, session_id: 'o1', transcript_path, ...extra }, {
      projectRoot: root,
      context: { cwd: root },
      state: stateFor('o1'),
      ledger,
    });
  };
  it('create (omp native heading) → released, no continuation', async () => {
    expect(await run([ompHeading('handoff-create')])).toBeUndefined();
  });
  it('implement (omp native heading) → continues', async () => {
    expect(await run([ompHeading('handoff-implement')])).toMatchObject({ continue: true });
  });
  it('create then implement → continues (no create leakage)', async () => {
    expect(await run([ompHeading('handoff-create'), ompHeading('handoff-implement')])).toMatchObject({ continue: true });
  });
  it('create with a source write → still continues', async () => {
    const ledger = { writeAttempted: true, writeSucceeded: true, receipts: [{ kind: 'write', file: 'src/a.js' }] };
    expect(await run([ompHeading('handoff-create')], ledger)).toMatchObject({ continue: true });
  });
  it('no transcript path → strict', async () => {
    const r = await runSessionStop(fakePi().pi, { type: 'session_stop', stop_hook_active: false, session_id: 'o1' }, {
      projectRoot: root, context: { cwd: root }, state: stateFor('o1'), ledger: {},
    });
    expect(r).toMatchObject({ continue: true });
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
