import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// P0 hotfix — Stop hook must not loop on explicit user pause/cancel or on a
// reentrant (stop_hook_active) stop that made no cursor progress, while the normal
// completion / handoff-cursor enforcement stays intact.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE = path.join(ROOT, 'template_project', '.claude');
const RUNTIME = path.join(TEMPLATE, 'ukit', 'runtime');

const BLOCKING_LEDGER = `process.stdout.write(JSON.stringify({decision:'block',reason:'UKit completion gate: missing verification-evidence.'})+'\\n');`;
const SILENT_LEDGER = '';


// Cursor ownership is proven by a durable binding + the session's route sidecar, never by the cursor text alone.
const OWNER = 'sess-owner';
const RUN_ID = `handoff-${'e'.repeat(64)}`;
function bindOwner(root, runtimeDir) {
  const script = `import(${JSON.stringify(path.join(runtimeDir, 'handoff-provenance.mjs'))}).then(async (m) => {
    await m.bindHandoffRun({ projectRoot: ${JSON.stringify(root)}, runId: ${JSON.stringify(RUN_ID)}, sessionId: ${JSON.stringify(OWNER)}, taskInstanceId: 'task-owned', routeGeneration: 'gen-owned' });
  })`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`bindOwner: ${r.stderr}`);
  const dir = path.join(root, '.ukit', 'storage', 'cache', 'route-state');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${OWNER}.json`), JSON.stringify({ sessionId: OWNER, taskInstanceId: 'task-owned', routeGeneration: 'gen-owned', handoffRunId: RUN_ID }));
}

let sandbox;
let runPath;
let n;

const userTurn = (text) => ({ type: 'user', message: { role: 'user', content: text } });
const toolResultTurn = (text) => ({
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: text }] },
});
const assistantTurn = (text) => ({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
const fullstackTag = userTurn('<command-name>/ukit:handoff-fullstack</command-name>\n<command-args></command-args>');

function transcript(entries) {
  const file = path.join(sandbox, `t-${n += 1}.jsonl`);
  fs.writeFileSync(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8');
  return file;
}

function setup({ ledger = SILENT_LEDGER, phase = 'I3', command = 'handoff-fullstack' } = {}) {
  const dir = path.join(sandbox, '.claude', 'ukit', 'runtime');
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ['stop-coordinator.mjs', 'handoff-task-scope.mjs', 'task-watchdog.mjs', 'async-lock.mjs', 'handoff-intent.mjs', 'handoff-provenance.mjs']) {
    fs.copyFileSync(path.join(RUNTIME, f), path.join(dir, f));
  }
  fs.writeFileSync(path.join(dir, 'execution-ledger.mjs'), ledger, 'utf8');
  fs.mkdirSync(path.join(sandbox, 'docs', 'AI_HANDOFF'), { recursive: true });
  fs.writeFileSync(
    path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'),
    `Command: ${command}\nRunId: ${RUN_ID}\nGoal: g\nPhase: ${phase}\nCursor: c1\nNext: do step 2\n`,
    'utf8',
  );
  runPath = path.join(dir, 'stop-coordinator.mjs');
  bindOwner(sandbox, dir);
}

let sess = 0;
function stop(extra = {}) {
  const payload = { hook_event_name: 'Stop', session_id: OWNER, stop_attempt: (sess += 1), ...extra };
  const r = spawnSync(process.execPath, [runPath, '--evaluate-stop'], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: 20_000,
  });
  const line = String(r.stdout || '').split('\n').map((s) => s.trim()).find(Boolean);
  return { status: r.status, out: line ? JSON.parse(line) : null, stderr: r.stderr };
}

const runMd = () => fs.readFileSync(path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'), 'utf8');

beforeEach(() => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-stop-interrupt-')));
  n = 0;
});
afterEach(() => fs.rmSync(sandbox, { recursive: true, force: true }));

describe('stop hook: normal enforcement preserved', () => {
  it('1 running handoff, no interruption → blocked by handoff-cursor with Next', () => {
    setup();
    const t = transcript([fullstackTag, assistantTurn('working')]);
    const { out } = stop({ transcript_path: t });
    expect(out.decision).toBe('block');
    expect(out.policyOwner).toBe('handoff-cursor');
    expect(out.reason).toContain('do step 2');
  });

  it('2 completed handoff (Phase done) → stop allowed', () => {
    setup({ phase: 'done' });
    const t = transcript([fullstackTag]);
    expect(stop({ transcript_path: t }).out).toBeNull();
  });

  it('7 missing verification-evidence still blocks without an interruption', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const t = transcript([fullstackTag, userTurn('how is it going?')]);
    const { out } = stop({ transcript_path: t });
    expect(out.decision).toBe('block');
    expect(out.reason).toContain('verification-evidence');
  });

  it('assistant self-declaring PAUSED does not bypass the gate', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const t = transcript([fullstackTag, assistantTurn('Workflow is PAUSED. pause pause.')]);
    expect(stop({ transcript_path: t }).out.decision).toBe('block');
  });

  it('pause text only in tool output / sub-agent / hook feedback is not a user signal', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const t = transcript([
      fullstackTag,
      toolResultTurn('pause'),
      { ...userTurn('pause'), isSidechain: true },
      userTurn('<task-notification>pause</task-notification>'),
      userTurn('Stop hook feedback: pause'),
    ]);
    expect(stop({ transcript_path: t }).out.decision).toBe('block');
  });

  it('a mid-sentence mention of pause is not a command', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const t = transcript([fullstackTag, userTurn('please do not pause between waves, keep going')]);
    expect(stop({ transcript_path: t }).out.decision).toBe('block');
  });
});

describe('stop hook: explicit user interruption', () => {
  it('3 user pause → allowed, RUN.md preserved, nothing forced', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const before = runMd();
    const t = transcript([fullstackTag, assistantTurn('wave 2'), userTurn('tạm dừng workflow lại')]);
    const { out, status } = stop({ transcript_path: t });
    expect(status).toBe(0);
    expect(out.decision).toBeUndefined();
    expect(out.policyOwner).toBe('user-interruption');
    expect(out.systemMessage).toMatch(/pause/);
    expect(runMd()).toBe(before);
  });

  it('4 user cancel → allowed, never marked done/blocked', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const t = transcript([fullstackTag, userTurn('cancel the run')]);
    const { out } = stop({ transcript_path: t });
    expect(out.decision).toBeUndefined();
    expect(out.systemMessage).toMatch(/cancel/);
    expect(runMd()).toMatch(/^Phase: I3$/m);
  });

  it('5 read-only health check during pause → still allowed', () => {
    setup({ ledger: BLOCKING_LEDGER });
    const t = transcript([
      fullstackTag,
      userTurn('pause'),
      assistantTurn('PAUSED'),
      userTurn('health check: is everything ok?'),
      assistantTurn('all healthy, still paused'),
    ]);
    expect(stop({ transcript_path: t }).out.decision).toBeUndefined();
  });

  it('10 resume after pause → enforcement is back and RUN.md still drives Next', () => {
    setup();
    const t = transcript([fullstackTag, userTurn('pause'), assistantTurn('PAUSED'), userTurn('continue please')]);
    const { out } = stop({ transcript_path: t });
    expect(out.decision).toBe('block');
    expect(out.reason).toContain('do step 2');
    const t2 = transcript([fullstackTag, userTurn('pause'), fullstackTag]);
    expect(stop({ transcript_path: t2 }).out.decision).toBe('block');
  });

  it('9 Phase I3 is never rewritten by any interruption path', () => {
    setup();
    const before = runMd();
    stop({ transcript_path: transcript([fullstackTag, userTurn('pause')]) });
    stop({ transcript_path: transcript([fullstackTag, userTurn('cancel')]) });
    expect(runMd()).toBe(before);
  });
});

describe('stop hook: reentrancy and bounded repetition', () => {
  it('6/8 stop_hook_active + same cursor → first reentrant stop releases (no recursive block)', () => {
    setup();
    const t = transcript([fullstackTag]);
    const first = stop({ transcript_path: t });
    expect(first.out.decision).toBe('block'); // normal stop blocks once
    const again = stop({ transcript_path: t, stop_hook_active: true });
    expect(again.out.decision).toBeUndefined();
    expect(again.out.systemMessage).toMatch(/reentrant/);
  });

  it('stop_hook_active with a MOVED cursor keeps blocking (real progress)', () => {
    setup();
    const t = transcript([fullstackTag]);
    expect(stop({ transcript_path: t }).out.decision).toBe('block');
    fs.writeFileSync(
      path.join(sandbox, 'docs', 'AI_HANDOFF', 'RUN.md'),
      `Command: handoff-fullstack\nRunId: ${RUN_ID}\nGoal: g\nPhase: I3\nCursor: c2\nNext: do step 3\n`,
      'utf8',
    );
    const r = stop({ transcript_path: t, stop_hook_active: true });
    expect(r.out.decision).toBe('block');
    expect(r.out.reason).toContain('do step 3');
  });

  it('8 repeated identical stops are bounded by the stalled cap', () => {
    setup();
    fs.mkdirSync(path.join(sandbox, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(
      path.join(sandbox, '.ukit', 'storage', 'config.json'),
      JSON.stringify({ handoff: { fullstack: { stopGateMaxStalledBlocks: 2 } } }),
    );
    const t = transcript([fullstackTag]);
    const decisions = Array.from({ length: 4 }, () => stop({ transcript_path: t }).out?.decision ?? 'release');
    expect(decisions).toEqual(['block', 'block', 'release', 'release']);
  });
});

describe('completion-gate.sh: coordinator crash is bounded (11)', () => {
  it('persistent crash blocks fail-closed, then releases after stopGateMaxCrashStreaks', () => {
    const base = path.join(sandbox, '.claude');
    fs.mkdirSync(path.join(base, 'hooks'), { recursive: true });
    fs.mkdirSync(path.join(base, 'ukit', 'runtime'), { recursive: true });
    fs.copyFileSync(path.join(TEMPLATE, 'hooks', 'completion-gate.sh'), path.join(base, 'hooks', 'completion-gate.sh'));
    for (const f of ['hook-input.sh', 'hook-telemetry.sh']) {
      if (fs.existsSync(path.join(RUNTIME, f))) fs.copyFileSync(path.join(RUNTIME, f), path.join(base, 'ukit', 'runtime', f));
    }
    fs.writeFileSync(path.join(base, 'ukit', 'runtime', 'stop-coordinator.mjs'), 'process.exit(1);', 'utf8');
    const results = [];
    for (let i = 0; i < 5; i += 1) {
      const r = spawnSync('bash', [path.join(base, 'hooks', 'completion-gate.sh')], {
        cwd: sandbox,
        env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
        input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'crash' }),
        encoding: 'utf8',
        timeout: 20_000,
      });
      results.push(r.stdout.includes('"decision":"block"') ? 'block' : 'release');
    }
    expect(results).toEqual(['block', 'block', 'block', 'release', 'block']);
  }, 60_000);
});
