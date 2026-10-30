import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

// TASK-C97-005 — do not trust an OLDER intent behind an INCOMPLETE newest record.
//
// Root cause (MODULE02-SPEC FR-M2-002): `transcriptHandoffIntent` walks the tail
// newest-line-first and returns the first line that CLASSIFIES to an intent. A host
// append can be cut mid-record (a crash, a killed turn, a torn write), leaving the
// newest evidence-bearing JSONL line as unparseable JSON. The scanner skipped that
// line like any other non-qualifying line (`classifyHandoffLine` swallows the parse
// error and returns null) and fell through to an OLDER, possibly OPPOSITE intent —
// reporting `{intent:<older>, known:true}`.
//
// Consequences proven here:
//   - Scanner level: baseline returns the stale older intent with `known:true`
//     instead of `{intent:null, known:false}`.
//   - Stop-gate level (the safety-critical consumer): a session whose newest record
//     is a truncated `handoff-implement` after an older `handoff-create` was
//     reported as `create`/known, so the create->planning release path fired and a
//     REAL in-flight fullstack run was released on an incomplete read. The fixed
//     scanner reports unknown, and the Stop gate keeps its fail-closed block.
//
// Preserved semantics (guards, not symptoms): a COMPLETE final JSON record without a
// trailing newline still yields its intent (`known:true`); a missing/unreadable path
// stays unknown; a complete transcript with no intent stays `known:true`; the bounded
// tail window / deadline contract is untouched; raw text and tool output still never
// invent intent.

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TEMPLATE_RUNTIME = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime');
const INTENT_MODULE = path.join(TEMPLATE_RUNTIME, 'handoff-intent.mjs');
const COORDINATOR_MODULE = path.join(TEMPLATE_RUNTIME, 'stop-coordinator.mjs');

async function importIntent() {
  return import(pathToFileURL(INTENT_MODULE).href);
}
async function importCoordinator() {
  return import(pathToFileURL(COORDINATOR_MODULE).href);
}

// A COMPLETE Claude Code user-turn record for an exact handoff command.
function completeTurn(cmd) {
  return JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: `<command-name>/ukit:${cmd}</command-name>\n<command-args></command-args>`,
    },
  });
}

// The REAL append shape of a record cut mid-write: valid JSON prefix, no closing
// brace, no trailing newline. It still carries the command marker the prefilter looks
// for, so the scanner reaches it and must treat it as the incomplete newest evidence.
function truncatedTurn(cmd) {
  return `{"type":"user","message":{"role":"user","content":"<command-name>/ukit:${cmd}</command-name>"`;
}

let sandbox;

function writeRaw(name, text) {
  const file = path.join(sandbox, name);
  fs.writeFileSync(file, text, 'utf8');
  return file;
}

async function writeRunMd(fields) {
  const dir = path.join(sandbox, 'docs', 'AI_HANDOFF');
  await fsp.mkdir(dir, { recursive: true });
  const body = Object.entries({ Command: 'handoff-fullstack', ...fields })
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
  await fsp.writeFile(path.join(dir, 'RUN.md'), `${body}\n`, 'utf8');
}

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-005-scan-'));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('C97-005 scanner — incomplete newest evidence returns unknown, never an older intent', () => {
  it('1 happy: complete final JSON without a trailing newline still yields the newest intent', async () => {
    const { transcriptHandoffIntent } = await importIntent();
    const file = writeRaw('no-newline.jsonl', `${completeTurn('handoff-create')}\n${completeTurn('handoff-implement')}`);
    expect(await transcriptHandoffIntent(file)).toEqual({ intent: 'fullstack', known: true });
  });

  it('2 safety regression: older create + incomplete newest implement → unknown, and the real fullstack Stop still blocks', async () => {
    const { transcriptHandoffIntent, transcriptShowsHandoffRun } = await importIntent();
    const file = writeRaw('truncated-implement.jsonl', `${completeTurn('handoff-create')}\n${truncatedTurn('handoff-implement')}`);

    // The incomplete newest record must not yield the older create.
    expect(await transcriptHandoffIntent(file)).toEqual({ intent: null, known: false });
    // Boolean ownership view stays unknown (null), never a false "not an owner".
    expect(await transcriptShowsHandoffRun(file)).toBe(null);

    // Consumer level: a REAL in-flight fullstack run keeps its fail-closed block.
    const { evaluateHandoffCursor } = await importCoordinator();
    await writeRunMd({ RunId: 'owned-run', Phase: 'I3', Cursor: 'c', Next: 'wave 2 batch 1' });
    const provenance = await import(pathToFileURL(path.join(TEMPLATE_RUNTIME, 'handoff-provenance.mjs')).href);
    const identity = { sessionId: 's1', taskInstanceId: 't1', routeGeneration: 'g1', runId: 'owned-run' };
    await provenance.bindHandoffRun({ projectRoot: sandbox, ...identity });
    const routeDir = path.join(sandbox, '.ukit/storage/cache/route-state');
    await fsp.mkdir(routeDir, { recursive: true });
    await fsp.writeFile(path.join(routeDir, 's1.json'), JSON.stringify({ ...identity, handoffRunId: identity.runId }));
    const ownership = await provenance.resolveCursorApplicability({ projectRoot: sandbox, sessionId: 's1' });
    expect(ownership.status).toBe('OWNED');
    const result = await evaluateHandoffCursor({ projectRoot: sandbox, transcriptPath: file, ownership });
    expect(result.kind).toBe('block');
    expect(result.reason).toContain('wave 2 batch 1');
  });

  it('3 ordering regression: older fullstack + incomplete newest create → unknown, no stale known fullstack', async () => {
    const { transcriptHandoffIntent, transcriptShowsHandoffRun } = await importIntent();
    const file = writeRaw('truncated-create.jsonl', `${completeTurn('handoff-fullstack')}\n${truncatedTurn('handoff-create')}`);

    expect(await transcriptHandoffIntent(file)).toEqual({ intent: null, known: false });
    // Never the stale `{intent:'fullstack', known:true}` the buggy fallback returned.
    expect(await transcriptShowsHandoffRun(file)).toBe(null);
  });

  it('4 empty/error edge: missing is unknown; a complete small no-intent transcript stays known', async () => {
    const { transcriptHandoffIntent } = await importIntent();
    expect(await transcriptHandoffIntent(path.join(sandbox, 'absent.jsonl'))).toEqual({ intent: null, known: false });
    expect(await transcriptHandoffIntent(null)).toEqual({ intent: null, known: false });

    const benign = writeRaw('benign.jsonl', `${JSON.stringify({ type: 'user', message: { role: 'user', content: 'a plain planning note, no command' } })}\n`);
    expect(await transcriptHandoffIntent(benign)).toEqual({ intent: null, known: true });
  });

  it('5 boundary edge: a tail window that misses the intent stays unknown and keeps the read bound', async () => {
    const { transcriptHandoffIntent } = await importIntent();
    // Qualifying entry sits well before a small tail window of plain, marker-free lines.
    const filler = JSON.stringify({ type: 'user', message: { role: 'user', content: 'an ordinary follow-up prompt' } });
    const file = writeRaw('tail.jsonl', [completeTurn('handoff-create'), filler, filler, filler, filler, filler].join('\n') + '\n');

    expect(await transcriptHandoffIntent(file, { maxBytes: 64 })).toEqual({ intent: null, known: false });
    // The whole file (bound not exceeded) still resolves normally.
    expect(await transcriptHandoffIntent(file)).toEqual({ intent: 'create', known: true });
  });

  it('6 security edge: malformed/tool output cannot invent intent, and a complete latest command still wins', async () => {
    const { transcriptHandoffIntent } = await importIntent();

    // (a) An unrelated malformed marker-bearing line EARLIER must not block a complete
    // valid latest command from winning.
    const olderMalformed = '{"broken":"<command-name>/ukit:handoff-fullstack</command-name>"';
    const a = writeRaw('noise-then-create.jsonl', `${olderMalformed}\n${completeTurn('handoff-create')}\n`);
    expect(await transcriptHandoffIntent(a)).toEqual({ intent: 'create', known: true });

    // (b) Tool-output markers earlier never gain authority; the complete latest
    // command still decides.
    const toolResult = JSON.stringify({
      type: 'user',
      message: { role: 'user', content: [{ type: 'tool_result', content: '<command-name>/ukit:handoff-create</command-name>' }] },
    });
    const b = writeRaw('toolresult-then-fullstack.jsonl', `${toolResult}\n${completeTurn('handoff-fullstack')}\n`);
    expect(await transcriptHandoffIntent(b)).toEqual({ intent: 'fullstack', known: true });

    // (c) A malformed trailing record carrying a FOREIGN marker cannot invent an
    // intent — the scan is unknown, not a fabricated fullstack from raw text.
    const foreignTruncated = '{"type":"user","message":{"role":"user","content":"tool said handoff-fullstack"';
    const c = writeRaw('complete-then-foreign-truncated.jsonl', `${completeTurn('handoff-create')}\n${foreignTruncated}`);
    expect(await transcriptHandoffIntent(c)).toEqual({ intent: null, known: false });
  });
});

describe('omp case C — damaged host transcript never yields "no intent"', () => {
  const benign = JSON.stringify({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: 'ordinary prompt' }] } });
  // A record cut off BEFORE the command marker is invisible to the marker prefilter.
  const tornBeforeMarker = '{"type":"message","message":{"role":"user","content":[{"type":"text","text":"# /ukit:handoff-fu';

  it.each([
    ['garbage then complete benign records', `{"type":"session","id":\n\u0000\u0000not-json\n{{{{\n${benign}\n`],
    ['a trailing record torn before the marker', `${benign}\n${tornBeforeMarker}`],
    ['a corrupt line in the middle of an otherwise ordinary transcript', `${benign}\nnot json at all\n${benign}\n`],
  ])('%s is unknown, so the bridge keeps ownership UNKNOWN', async (_label, text) => {
    const { transcriptHandoffIntent, transcriptHandoffIntentInherited } = await importIntent();
    const file = writeRaw('damaged.jsonl', text);
    expect(await transcriptHandoffIntent(file)).toEqual({ intent: null, known: false });
    const inherited = await transcriptHandoffIntentInherited(file);
    expect(inherited.known && !inherited.intent && !inherited.unresolvedParent).toBe(false);
  });

  it('a fully intact ordinary transcript (blank lines allowed) still proves "no intent"', async () => {
    const { transcriptHandoffIntent } = await importIntent();
    const file = writeRaw('ok.jsonl', `${benign}\n\n${benign}\n`);
    expect(await transcriptHandoffIntent(file)).toEqual({ intent: null, known: true });
  });
});
