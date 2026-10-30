import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

// Durable handoff intent separation.
//
// Requirement: `/ukit:handoff-create` is strictly planning-only. A session that
// runs it must never be forced into implementing a stale/finished `docs/AI_HANDOFF/RUN.md`
// — not by the Stop gate, not by the SessionStart compact/resume hook — even if the
// same session earlier ran `/ukit:handoff-fullstack`. The converse is equally
// mandatory: a session actively driving (or explicitly resuming) a fullstack run must
// still be held to completion. "Session ran fullstack once" is not ownership; the
// current route and persisted run binding establish ownership. Transcript intent
// remains diagnostic only; it cannot establish or transfer ownership.
//
// This test pins both directions through the real Stop-gate evaluator
// (`evaluateHandoffCursor`) and the shared classifier (`handoff-intent.mjs`).

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const COORDINATOR_MODULE = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');
const INTENT_MODULE = path.join(TEMPLATE_RUNTIME, 'handoff-intent.mjs');

async function importCoordinator() {
  const coordinator = await import(pathToFileURL(COORDINATOR_MODULE).href);
  return { ...coordinator, evaluateHandoffCursor: async (options) => {
    const ownership = await resolveFixtureOwnership();
    return coordinator.evaluateHandoffCursor({ ...options, ownership });
  } };
}
async function resolveFixtureOwnership() {
  const provenance = await import(pathToFileURL(path.join(TEMPLATE_RUNTIME, 'handoff-provenance.mjs')).href);
  return provenance.resolveCursorApplicability({ projectRoot: sandbox, sessionId: 's1' });
}
async function routeFixture(taskInstanceId) {
  const dir = path.join(sandbox, '.ukit/storage/cache/route-state');
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(path.join(dir, 's1.json'), JSON.stringify({ sessionId: 's1', taskInstanceId, routeGeneration: 'g1', handoffRunId: 'run1' }));
}
async function importIntent() {
  return import(pathToFileURL(INTENT_MODULE).href);
}

let sandbox;

async function writeRunMd(fields) {
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  await fsp.mkdir(dir, { recursive: true });
  const body = Object.entries({ Command: 'handoff-fullstack', RunId: 'run1', ...fields })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  await fsp.writeFile(path.join(dir, 'RUN.md'), `${body}\n`, 'utf8');
}

async function writeTranscript(lines) {
  const file = path.join(sandbox, 'transcript.jsonl');
  await fsp.writeFile(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
  return file;
}

const createTurn = { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-create</command-name>' } };
const fullstackTurn = { type: 'user', message: { role: 'user', content: '<command-name>/ukit:handoff-fullstack</command-name>' } };
const plainTurn = { type: 'user', message: { role: 'user', content: 'just a normal follow-up prompt' } };
const resumeInjection = {
  type: 'attachment',
  attachment: { type: 'hook_success', hookEvent: 'SessionStart', content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.' },
};

beforeEach(async () => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-intent-sep-'));
  const provenance = await import(pathToFileURL(path.join(TEMPLATE_RUNTIME, 'handoff-provenance.mjs')).href);
  await provenance.bindHandoffRun({ projectRoot: sandbox, sessionId: 's1', taskInstanceId: 'owned', routeGeneration: 'g1', runId: 'run1' });
  await routeFixture('owned');
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('handoff-intent classifier (shared, structured-evidence only)', () => {
  it('classifies create vs fullstack user command tags and picks the most recent', async () => {
    const { classifyHandoffLine } = await importIntent();
    expect(classifyHandoffLine(JSON.stringify(createTurn))).toBe('create');
    expect(classifyHandoffLine(JSON.stringify(fullstackTurn))).toBe('fullstack');
    expect(classifyHandoffLine(JSON.stringify(plainTurn))).toBe(null);
  });

  it('classifies Skill tool calls and SessionStart resume injections', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'ukit:handoff-create' } }] } })).toBe('create');
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'handoff-fullstack' } }] } })).toBe('fullstack');
    expect(classifyHandoffEntry(resumeInjection)).toBe('fullstack');
  });

  it('never reads marker strings out of tool output or bash commands', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '<command-name>/ukit:handoff-fullstack</command-name>' }] } })).toBe(null);
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'cat handoff-fullstack.md' } }] } })).toBe(null);
  });

  it('transcriptHandoffIntent returns the newest intent and known=false without a path', async () => {
    const { transcriptHandoffIntent } = await importIntent();
    const t = await writeTranscript([fullstackTurn, plainTurn, createTurn]);
    expect(await transcriptHandoffIntent(t)).toEqual({ intent: 'create', known: true });

    expect(await transcriptHandoffIntent(null)).toEqual({ intent: null, known: false });
    // Tail window that cannot see the intent is unknown (fail-closed), not "no intent".
    const big = await writeTranscript([fullstackTurn, plainTurn, plainTurn, plainTurn]);
    expect(await transcriptHandoffIntent(big, { maxBytes: 64 })).toEqual({ intent: null, known: false });
    expect(await transcriptHandoffIntent(path.join(sandbox, 'missing.jsonl'))).toEqual({ intent: null, known: false });
  });
});

describe('Stop gate honours the current intent (create only plans, fullstack still enforced)', () => {
  it('regression: create AFTER fullstack releases — a planning session is never bounced', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'wave 1 done', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([fullstackTurn, createTurn]);

    await routeFixture('planning');
    expect((await resolveFixtureOwnership()).status).toBe('NOT_OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
  });

  it('create only (no prior run in this session) releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([createTurn]);

    await routeFixture('planning');
    expect((await resolveFixtureOwnership()).status).toBe('NOT_OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
  });

  it('fullstack still blocks even with a handoff-create somewhere earlier', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([createTurn, fullstackTurn]);

    const result = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('wave 2');
  });

  it('regression: an active fullstack run (command tag, no later create) still blocks', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2 batch 1' });
    const transcriptPath = await writeTranscript([fullstackTurn, plainTurn]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('regression: a bound owner remains enforced when a resume injection is present', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([resumeInjection]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('fullstack then create then fullstack again reacquires ownership', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([fullstackTurn, createTurn, fullstackTurn]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('fails closed when the transcript is unreadable (never released by a lost read)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });

    const result = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: path.join(sandbox, 'missing.jsonl') });
    expect(result.kind).toBe('block');
  });
});

// ---------------------------------------------------------------------------
// Native host shapes (omp + Codex). The two hosts do NOT wrap a slash command in
// `<command-name>` tags: omp replaces `/ukit:handoff-*` with the command body and
// records it as a `message`/user whose first line is the H1 heading; Codex records
// the same expansion as a `response_item`/`message` with `input_text` blocks; the
// omp resume injection is a host-injected `custom_message` (`ukit-hook-context`).
// Without these the classifier returned null and a live fullstack run was released
// on omp — the exact regression these tests pin.
// ---------------------------------------------------------------------------
describe('handoff-intent classifier — native omp / Codex shapes', () => {
  const ompUser = (text) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text }] } });
  const ompFullstackTurn = ompUser('# /ukit:handoff-fullstack — Full Pipeline: Plan → Implement → Review\n\n**Role: ORCHESTRATOR**');
  const ompCreateTurn = ompUser('# /ukit:handoff-create — Phase 1 + 2: Plan\n\n**Role: PLANNER**');
  const ompResumeInjection = {
    type: 'custom_message',
    customType: 'ukit-hook-context',
    content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run was found on disk.',
  };
  const codexUser = (text) => ({
    type: 'response_item',
    payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
  });

  it('classifies native omp command-expansion headings and the host hook-context injection', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry(ompFullstackTurn)).toBe('fullstack');
    expect(classifyHandoffEntry(ompCreateTurn)).toBe('create');
    expect(classifyHandoffEntry(ompResumeInjection)).toBe('fullstack');
    expect(classifyHandoffEntry(codexUser('# /ukit:handoff-fullstack — Full Pipeline'))).toBe('fullstack');
  });

  it('reads only the FIRST line — an H1 later in the command body is not an invocation', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry(ompUser('Preamble line\n# /ukit:handoff-fullstack — body heading'))).toBe(null);
  });

  it('never reads intent out of an omp tool_result, an unknown customType, or an unrecognised envelope', async () => {
    const { classifyHandoffEntry } = await importIntent();
    // omp tool output round-trip (role toolResult / a user turn carrying toolResult)
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'toolResult', toolName: 'read', content: [{ type: 'text', text: '# /ukit:handoff-fullstack' }] } })).toBe(null);
    // another agent's IRC message quoting the banner is not this session's intent
    expect(classifyHandoffEntry({ type: 'custom_message', customType: 'irc:incoming', content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run' })).toBe(null);
    // an envelope shape we do not recognise returns null (never a guess)
    expect(classifyHandoffEntry({ type: 'something-new', message: { role: 'user', content: '# /ukit:handoff-fullstack' } })).toBe(null);
  });

  it('native omp: an active fullstack run still blocks', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2 batch 1' });
    const transcriptPath = await writeTranscript([ompFullstackTurn, ompUser('a normal follow-up')]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('native omp: create after fullstack releases (planning session is never bounced)', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([ompFullstackTurn, ompCreateTurn]);

    await routeFixture('planning');
    expect((await resolveFixtureOwnership()).status).toBe('NOT_OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
  });

  it('native omp: fullstack → create → fullstack reacquires ownership', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([ompFullstackTurn, ompCreateTurn, ompFullstackTurn]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('native omp: a bound owner remains enforced alongside a host hook-context injection', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([ompResumeInjection]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('native omp: tool output / foreign customType carrying the marker does not spoof ownership', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([
      { type: 'message', message: { role: 'toolResult', toolName: 'read', content: [{ type: 'text', text: '# /ukit:handoff-fullstack — Full Pipeline' }] } },
      { type: 'custom_message', customType: 'irc:incoming', content: 'UKIT HANDOFF RESUME — an unfinished handoff-fullstack run' },
    ]);

    // A foreign route releases; the quoted markers cannot transfer ownership.
    await routeFixture('planning');
    expect((await resolveFixtureOwnership()).status).toBe('NOT_OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
  });

  it('native Codex: a fullstack command expansion still blocks', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2 batch 1' });
    const transcriptPath = await writeTranscript([
      codexUser('# /ukit:handoff-fullstack — Full Pipeline: Plan → Implement → Review'),
    ]);

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('block');
  });

  it('native Codex: create after fullstack releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([
      codexUser('# /ukit:handoff-fullstack — Full Pipeline'),
      codexUser('# /ukit:handoff-create — Phase 1 + 2: Plan'),
    ]);

    await routeFixture('planning');
    expect((await resolveFixtureOwnership()).status).toBe('NOT_OWNED');
    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
  });

  it('unsupported transcript format never registers an intent (matches read on real markers)', async () => {
    const { transcriptHandoffIntent } = await importIntent();
    const transcriptPath = await writeTranscript([
      { type: 'unrecognised-envelope', body: '<command-name>/ukit:handoff-fullstack</command-name>' },
    ]);
    expect(await transcriptHandoffIntent(transcriptPath)).toEqual({ intent: null, known: true });
  });
});
