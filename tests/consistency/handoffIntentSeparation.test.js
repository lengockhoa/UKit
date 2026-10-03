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
// MOST RECENT handoff intent is.
//
// This test pins both directions through the real Stop-gate evaluator
// (`evaluateHandoffCursor`) and the shared classifier (`handoff-intent.mjs`).

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const COORDINATOR_MODULE = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');
const INTENT_MODULE = path.join(TEMPLATE_RUNTIME, 'handoff-intent.mjs');

async function importCoordinator() {
  return import(pathToFileURL(COORDINATOR_MODULE).href);
}
async function importIntent() {
  return import(pathToFileURL(INTENT_MODULE).href);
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

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-intent-sep-'));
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

    expect((await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath })).kind).toBe('none');
  });

  it('create only (no prior run in this session) releases', async () => {
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ Phase: 'I3', Cursor: 'c', Next: 'wave 2' });
    const transcriptPath = await writeTranscript([createTurn]);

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

  it('regression: the resume injection still makes the session an owner', async () => {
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
