import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// TASK-C97-004 — every existing consumer of the shared classifier must treat an
// explicit create→handoff-implement transition as implementation reacquisition
// (intent 'fullstack'), through REAL hooks, with the guard's own bash prefilter
// proven to reach the scanner (MODULE02-SPEC FR-M2-001).
//
// Fixtures are Claude Code shapes (labelled): the implement command arrives as a
// real `<command-name>/ukit:handoff-implement</command-name>` user tag following a
// create tag, so the transcript still carries the create marker the guard prefilter
// greps for — the scanner, not the prefilter, must see the newest intent.
//
// The guard hook itself is NOT edited here (module3 ownership): these tests prove
// the existing prefilter + scanner + verdict chain already releases create-scope
// once the classifier maps implement to the existing fullstack intent.
//
// Security integration: an unknown/actual-implementation-less run keeps the
// fail-closed posture — quoted implement text in a plain turn or a tool_result
// round-trip never bypasses the create restriction, and a missing transcript keeps
// the Stop block.

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const COORDINATOR_MODULE = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');
const GUARD_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-model-guard.sh');
const RESUME_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const SPAWN_TIMEOUT_MS = 20_000;

async function importCoordinator() {
  return import(pathToFileURL(COORDINATOR_MODULE).href);
}

let sandbox;

async function writeRunMd(fields) {
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  await fsp.mkdir(dir, { recursive: true });
  const body = Object.entries({ Command: 'handoff-fullstack', ...fields })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  await fsp.writeFile(path.join(dir, 'RUN.md'), `${body}\n`, 'utf8');
}

async function writeTranscript(lines, name = 'transcript.jsonl') {
  const file = path.join(sandbox, name);
  await fsp.writeFile(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
  return file;
}

const claudeTag = (cmd) => ({
  type: 'user',
  message: { role: 'user', content: `<command-name>/ukit:${cmd}</command-name>\n<command-args></command-args>` },
});
const createTurn = claudeTag('handoff-create');
const implementTurn = claudeTag('handoff-implement');
const toolResultImplement = {
  type: 'user',
  message: { role: 'user', content: [{ type: 'tool_result', content: '<command-name>/ukit:handoff-implement</command-name>' }] },
};
const rawTextImplement = {
  type: 'user',
  message: { role: 'user', content: 'I already ran /ukit:handoff-implement above, so let me edit src now' },
};

function runGuard({ input, env = {} } = {}) {
  const cleanEnv = { ...process.env, CLAUDE_PROJECT_DIR: sandbox };
  delete cleanEnv.UKIT_TIER_OVERRIDE;
  const started = Date.now();
  const result = spawnSync('bash', [GUARD_HOOK], {
    cwd: sandbox,
    env: { ...cleanEnv, ...env },
    input: JSON.stringify(input),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    elapsedMs: Date.now() - started,
  };
}

function runResumeHook(payload) {
  const result = spawnSync('bash', [RESUME_HOOK], {
    cwd: sandbox,
    env: { ...process.env, CLAUDE_PROJECT_DIR: sandbox },
    input: JSON.stringify(payload),
    encoding: 'utf8',
    timeout: SPAWN_TIMEOUT_MS,
  });
  return {
    status: Number.isFinite(result.status) ? result.status : 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

function sourceEditPayload(transcriptPath) {
  return {
    session_id: 's1',
    transcript_path: transcriptPath,
    tool_name: 'Edit',
    tool_input: { file_path: path.join(sandbox, 'src', 'x.js'), old_string: 'a', new_string: 'b' },
  };
}

beforeEach(async () => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-004-consumers-')));
  await fsp.mkdir(path.join(sandbox, 'src'), { recursive: true });
  await fsp.writeFile(path.join(sandbox, 'src', 'x.js'), 'const a = 1;\n', 'utf8');
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

async function bindStopFixture(currentTask = 'owned-task') {
  const provenance = await import(pathToFileURL(path.join(TEMPLATE_RUNTIME, 'handoff-provenance.mjs')).href);
  const identity = { sessionId: 's1', taskInstanceId: 'owned-task', routeGeneration: 'owned-generation', runId: 'owned-run' };
  await provenance.bindHandoffRun({ projectRoot: sandbox, ...identity });
  const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
  await fsp.mkdir(routeDir, { recursive: true });
  await fsp.writeFile(path.join(routeDir, 's1.json'), JSON.stringify({ ...identity, taskInstanceId: currentTask, handoffRunId: identity.runId }));
  const runPath = path.join(sandbox, 'docs/AI_HANDOFF/RUN.md');
  await fsp.appendFile(runPath, 'RunId: owned-run\n');
  return provenance.resolveCursorApplicability({ projectRoot: sandbox, sessionId: 's1' });
}

describe('C97-004 create→implement through the real Stop gate (transcript boolean consumer)', () => {
  it('implement transition: create then handoff-implement reacquires ownership — stop is refused', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2 batch 1' });
    const transcriptPath = await writeTranscript([createTurn, implementTurn]);

    const ownership = await bindStopFixture();
    expect(ownership.status).toBe('OWNED');
    const result = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath, ownership });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('wave 2 batch 1');
  });

  it('implement transition: implement then create is planning — stop releases (direction control)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([implementTurn, createTurn]);

    const ownership = await bindStopFixture('planning-task');
    expect(ownership.status).toBe('NOT_OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath, ownership })).kind).toBe('none');
  });

  it('security: missing transcript keeps the fail-closed block', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });

    const ownership = await bindStopFixture();
    expect(ownership.status).toBe('OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: path.join(sandbox, 'missing.jsonl'), ownership })).kind).toBe('block');
  });
});

describe('C97-004 create→implement through the real SessionStart resume hook', () => {
  beforeEach(async () => {
    fs.mkdirSync(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
    for (const name of ['handoff-provenance.mjs', 'handoff-intent.mjs', 'execution-ledger.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'async-lock.mjs']) {
      fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(sandbox, '.claude', 'ukit', 'runtime', name));
    }
  });

  it('implement transition: compact resume emits the ownership banner with the run cursor', async () => {
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2 batch 1' });
    expect((await bindStopFixture()).status).toBe('OWNED');
    const transcriptPath = await writeTranscript([createTurn, implementTurn]);

    const res = runResumeHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('wave 2 batch 1');
    expect(res.stdout).not.toMatch(/planning/i);
  });

  it('implement transition: implement then create keeps the planning note (direction control)', async () => {
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    expect((await bindStopFixture('planning-task')).status).toBe('NOT_OWNED');
    const transcriptPath = await writeTranscript([implementTurn, createTurn]);

    const res = runResumeHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });
    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toMatch(/planning/i);
  });

  it('security: tool-result implement text after create cannot force the ownership banner', async () => {
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([createTurn, toolResultImplement]);

    const res = runResumeHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath });
    expect(res.status).toBe(0);
    expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
  });
});

describe('C97-004 create→implement through the real handoff-model-guard (create-scope consumer)', () => {
  it('implement transition: guard releases the create-scope source Edit and its prefilter reaches the scanner', () => {
    const transcriptPath = path.join(sandbox, 'transcript.jsonl');
    fs.writeFileSync(transcriptPath, [createTurn, implementTurn].map((l) => JSON.stringify(l)).join('\n') + '\n');

    // Prove the guard's own bash prefilter reached the scanner: the transcript still
    // contains the create marker, so the node scope path must be spawned (PATH shim).
    const shimDir = path.join(sandbox, 'shim');
    const log = path.join(sandbox, 'node-calls.log');
    fs.mkdirSync(shimDir);
    fs.writeFileSync(
      path.join(shimDir, 'node'),
      `#!/bin/sh\necho call >> "${log}"\nexec "${process.execPath}" "$@"\n`,
      { mode: 0o755 },
    );

    const r = runGuard({ input: sourceEditPayload(transcriptPath), env: { PATH: `${shimDir}${path.delimiter}${process.env.PATH}` } });
    expect(r.status).toBe(0);
    expect(r.stderr).toBe('');
    expect(fs.existsSync(log)).toBe(true); // prefilter reached the scanner (node spawned)
  });

  it('implement transition: create-only still blocks the source Edit (exit 2, unchanged)', () => {
    const transcriptPath = path.join(sandbox, 'create-only.jsonl');
    fs.writeFileSync(transcriptPath, `${JSON.stringify(createTurn)}\n`);

    const r = runGuard({ input: sourceEditPayload(transcriptPath) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('deny-exec-surface');
    expect(r.stderr).toContain('handoff-create is planning-only');
  });

  it('security: tool-result implement text after create cannot bypass the create scope', () => {
    const transcriptPath = path.join(sandbox, 'toolresult.jsonl');
    fs.writeFileSync(transcriptPath, [createTurn, toolResultImplement].map((l) => JSON.stringify(l)).join('\n') + '\n');

    const r = runGuard({ input: sourceEditPayload(transcriptPath) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('deny-exec-surface');
  });

  it('security: raw quoted implement text in a plain turn cannot bypass the create scope', () => {
    const transcriptPath = path.join(sandbox, 'rawtext.jsonl');
    fs.writeFileSync(transcriptPath, [createTurn, rawTextImplement].map((l) => JSON.stringify(l)).join('\n') + '\n');

    const r = runGuard({ input: sourceEditPayload(transcriptPath) });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain('deny-exec-surface');
  });
});
