import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// TASK-C97-006 (FR-M2-003) — nonterminal planning cursor ownership across Stop
// and compact/resume.
//
// A RUN.md whose `Command:` is EXACTLY `handoff-create` is a PLANNING cursor, not
// an in-flight implementation run. Before this task the Stop gate demanded
// fullstack for it whenever the transcript was unknown, and the resume hook emitted
// the ownership banner whenever the latest intent was not explicitly `create`.
//
// Ownership comes from the per-session route and durable binding, not transcript
// history. Fixtures below explicitly select an owned implementation task or a
// different planning task. A bound run remains enforced even if transcript intent
// is unreadable; a foreign task is not forced to resume it. Terminal predicates
// remain enforced for the owner and startup/clear stays notice-only.
//
// Fixtures are REAL disposable subprocess hooks + a direct import of the template
// coordinator, mirroring tests/hooks/c97ImplementConsumers.test.js.

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const COORDINATOR_MODULE = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');
const RESUME_HOOK = path.join(PROJECT_ROOT, 'template_project', '.claude', 'hooks', 'handoff-resume.sh');
const SPAWN_TIMEOUT_MS = 20_000;

async function importCoordinator() {
  const coordinator = await import(pathToFileURL(COORDINATOR_MODULE).href);
  const provenance = await import(pathToFileURL(path.join(TEMPLATE_RUNTIME, 'handoff-provenance.mjs')).href);
  return { ...coordinator, evaluateHandoffCursor: async options => coordinator.evaluateHandoffCursor({
    ...options, ownership: await provenance.resolveCursorApplicability({ projectRoot: sandbox, sessionId: 's1' }),
  }) };
}
async function routeFixture(taskInstanceId) {
  const dir = path.join(sandbox, '.ukit/storage/cache/route-state');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 's1.json'), JSON.stringify({ sessionId: 's1', taskInstanceId, routeGeneration: 'g1', handoffRunId: 'run1' }));
}

let sandbox;

async function writeRunMd(lines) {
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 'RUN.md'), `RunId: run1\n${lines.join('\n')}\n`, 'utf8');
}

async function writeTranscript(entries, name = 'transcript.jsonl') {
  const file = path.join(sandbox, name);
  await fsp.writeFile(file, `${entries.map((e) => JSON.stringify(e)).join('\n')}\n`, 'utf8');
  return file;
}

// Supported-host (Claude Code) user-turn shapes; the same envelopes the classifier
// already recognises, so nothing here is a synthetic spelling.
const claudeTag = (cmd) => ({
  type: 'user',
  message: { role: 'user', content: `<command-name>/ukit:${cmd}</command-name>\n<command-args></command-args>` },
});
const createTurn = claudeTag('handoff-create');
const fullstackTurn = claudeTag('handoff-fullstack');
const implementTurn = claudeTag('handoff-implement');
// A fully scanned, small, benign supported-host turn: no command tag, no native
// heading → intent null with known === true.
const benignTurn = {
  type: 'user',
  message: { role: 'user', content: [{ type: 'text', text: 'please summarise the design notes in docs/' }] },
};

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

function compact(transcriptPath, extra = {}) {
  return runResumeHook({ source: 'compact', session_id: 's1', transcript_path: transcriptPath, ...extra });
}

// The shared, negative assertion: a planning note must never fabricate ownership.
function expectPlanningNote(out) {
  expect(out).not.toMatch(/UKIT HANDOFF RESUME/);
  expect(out).toMatch(/planning/i);
  expect(out).not.toMatch(/CONTINUE IMMEDIATELY/);
  expect(out).not.toMatch(/CONTINUATION, not a new cycle/);
}

beforeEach(async () => {
  sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-006-planning-')));
  const provenance = await import(pathToFileURL(path.join(TEMPLATE_RUNTIME, 'handoff-provenance.mjs')).href);
  await provenance.bindHandoffRun({ projectRoot: sandbox, sessionId: 's1', taskInstanceId: 'owned', routeGeneration: 'g1', runId: 'run1' });
  await routeFixture('owned');
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

async function installRuntime() {
  await fsp.mkdir(path.join(sandbox, '.claude', 'ukit', 'runtime'), { recursive: true });
  for (const name of ['handoff-provenance.mjs', 'handoff-intent.mjs', 'execution-ledger.mjs', 'token-utils.mjs', 'cron-operation-adapter.mjs', 'operation-evidence.mjs', 'playbook-execution.mjs', 'async-lock.mjs']) {
    fs.copyFileSync(path.join(TEMPLATE_RUNTIME, name), path.join(sandbox, '.claude', 'ukit', 'runtime', name));
  }
}

describe('C97-006 nonterminal planning cursor ownership', () => {
  // 1 — happy: an actual implementation cursor still owns the stop and the resume.
  it('happy: actual fullstack/implement cursor keeps the Stop block and the resume ownership banner', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();

    for (const command of ['handoff-fullstack', 'handoff-implement']) {
      await writeRunMd([`Command: ${command}`, 'Phase: I3', 'Cursor: wave 1 done', 'Next: wave 2 batch 1']);
      const transcriptPath = await writeTranscript([fullstackTurn, implementTurn], `t-${command}.jsonl`);

      const stop = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath });
      expect(stop.kind).toBe('block');
      expect(stop.reason).toContain('wave 2 batch 1');

      const res = compact(transcriptPath);
      expect(res.status).toBe(0);
      expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
      expect(res.stdout).toContain('wave 2 batch 1');
    }
  });

  // 2 — regression: planning cursor + unknown transcript must not demand fullstack.
  it('regression: nonterminal planning cursor with a missing transcript → Stop releases, resume planning note', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    await routeFixture('planning');
    await writeRunMd(['Command: handoff-create', 'Phase: planning', 'Cursor: scope drafted', 'Next: write PLAN.md']);
    const missing = path.join(sandbox, 'does-not-exist.jsonl');

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: missing })).kind).toBe('none');

    const res = compact(missing);
    expect(res.status).toBe(0);
    expectPlanningNote(res.stdout);
  });

  // 3 — an independently bound implementation task enforces the cursor.
  it('a bound implementation task enforces a planning-labelled cursor and resumes', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    await writeRunMd(['Command: handoff-create', 'Phase: planning', 'Cursor: c', 'Next: wave 2 batch 1']);
    const transcriptPath = await writeTranscript([createTurn, implementTurn]);

    const stop = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath });
    expect(stop.kind).toBe('block');
    expect(stop.reason).toContain('wave 2 batch 1');

    const res = compact(transcriptPath);
    expect(res.status).toBe(0);
    expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    expect(res.stdout).toContain('wave 2 batch 1');
  });

  // 4 — security edge: a real implementation run with an unknown transcript stays fail-closed.
  it('security: actual-run unknown transcript → Stop block and conservative resume unchanged', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    const missing = path.join(sandbox, 'missing.jsonl');

    for (const command of ['handoff-fullstack', 'handoff-implement', 'handoff-review', null]) {
      const lines = [command ? `Command: ${command}` : 'Goal: unlabelled run', 'Phase: I3', 'Cursor: c', 'Next: wave 2'];
      await writeRunMd(lines);
      const stop = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: missing });
      expect(stop.kind).toBe('block');

      const res = compact(missing);
      expect(res.status).toBe(0);
      expect(res.stdout).toMatch(/UKIT HANDOFF RESUME/);
    }
  });

  // 5 — terminal regression: Phase done keeps its predicate block, planning addendum never applies.
  it('terminal: Phase done with a failed predicate keeps the existing block, no planning exception', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    // `index:all-done` fails (no INDEX.md) → the done branch bounces the stop.
    await writeRunMd(['Command: handoff-create', 'Phase: done', 'Cursor: c', 'Next: ship', 'ExitPredicate: all(index:all-done)']);

    const stop = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: path.join(sandbox, 'missing.jsonl') });
    expect(stop.kind).toBe('block');
    expect(stop.reason).toMatch(/ExitPredicate/);
  });

  // 6 — lifecycle edge: startup/clear notice only; a phase-less cursor releases.
  it('lifecycle: startup/clear stays notice-only and an absent phase releases without fabricated ownership', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    const transcriptPath = await writeTranscript([createTurn]);

    // Absent phase → Stop releases (no cursor to hold).
    await writeRunMd(['Command: handoff-create', 'Cursor: c', 'Next: x']);
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');

    // startup / clear on the same planning cursor: a notice, never the ownership banner.
    await routeFixture('planning');
    await writeRunMd(['Command: handoff-create', 'Phase: planning', 'Cursor: c', 'Next: write PLAN.md']);
    for (const source of ['startup', 'clear']) {
      const res = runResumeHook({ source, session_id: 's1', transcript_path: transcriptPath });
      expect(res.status).toBe(0);
      expect(res.stdout).toMatch(/unfinished handoff-fullstack run/);
      expect(res.stdout).not.toMatch(/UKIT HANDOFF RESUME/);
    }
  });

  // 7 — planning regression: planning cursor whose latest intent is create.
  it('regression: planning cursor with a latest create intent → Stop releases, resume planning note', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    await routeFixture('planning');
    await writeRunMd(['Command: handoff-create', 'Phase: planning', 'Cursor: c', 'Next: write PLAN.md']);
    const transcriptPath = await writeTranscript([fullstackTurn, createTurn]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');

    const res = compact(transcriptPath);
    expect(res.status).toBe(0);
    expectPlanningNote(res.stdout);
  });

  // 8 — planning empty edge: a fully scanned benign transcript (intent null, known true).
  it('empty edge: planning cursor with a known-null intent → Stop releases, resume planning note', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await installRuntime();
    await routeFixture('planning');
    await writeRunMd(['Command: handoff-create', 'Phase: planning', 'Cursor: c', 'Next: write PLAN.md']);
    const transcriptPath = await writeTranscript([benignTurn]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');

    const res = compact(transcriptPath);
    expect(res.status).toBe(0);
    expectPlanningNote(res.stdout);
  });
});
