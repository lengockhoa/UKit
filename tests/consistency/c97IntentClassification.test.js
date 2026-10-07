import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

// TASK-C97-004 — exact latest intent and explicit implementation reacquisition.
//
// Three DISTINCT root causes against the shared classifier
// (template_project/.claude/ukit/runtime/handoff-intent.mjs), each proven by its
// own RED before the fix (MODULE02-SPEC FR-M2-001):
//
//   RC-implement — exact `handoff-implement` claims the run (the fullstack command
//     itself says so), but the classifier only knows create/fullstack, so an
//     implement envelope classifies null and the transcript prefilter drops
//     implement-only lines entirely (the newest intent is lost to an older one).
//   RC-ordering — within one entry, FIRST qualifying evidence won instead of the
//     LATEST: a create tag checked before a fullstack tag regardless of position,
//     assistant Skill/toolCall arrays returned on the first match, native user
//     text blocks returned on the first qualifying block.
//   RC-boundary — `\b` accepted a `-custom` suffix as an exact command token
//     (`handoff-fullstack-custom` spoofed fullstack; native heading too).
//
// Security guards (tool output / unknown namespaces never gain authority) must
// hold before AND after — they bound the repair, they are not symptoms.

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const INTENT_MODULE = path.join(PROJECT_ROOT, 'template_project', '.claude', 'ukit', 'runtime', 'handoff-intent.mjs');

async function importIntent() {
  return import(pathToFileURL(INTENT_MODULE).href);
}

let sandbox;

async function writeTranscript(lines) {
  const file = path.join(sandbox, 'transcript.jsonl');
  await fsp.writeFile(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');
  return file;
}

// Host-honest fixtures, labelled per supported host (MODULE02-SPEC §6).
const claudeUser = (content) => ({ type: 'user', message: { role: 'user', content } });
const claudeTag = (cmd) => claudeUser(`<command-name>/ukit:${cmd}</command-name>\n<command-args></command-args>`);
const ompUser = (text) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text }] } });
const codexUser = (text) => ({
  type: 'response_item',
  payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] },
});
const ompHeading = (cmd, title) => `# /ukit:${cmd} — ${title}`;
const IMPLEMENT_HEADING = ompHeading('handoff-implement', 'Phase 3: Execute');

beforeEach(() => {
  sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'ukit-c97-004-intent-'));
});

afterEach(() => {
  fs.rmSync(sandbox, { recursive: true, force: true });
});

describe('C97-004 implement recognition — exact handoff-implement maps to the existing fullstack intent', () => {
  it('implement: Claude Code command-name tag /ukit:handoff-implement classifies fullstack', async () => {
    const { classifyHandoffLine } = await importIntent();
    expect(classifyHandoffLine(JSON.stringify(claudeTag('handoff-implement')))).toBe('fullstack');
  });

  it('implement: native omp / Codex handoff-implement expansion heading classifies fullstack', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry(ompUser(`${IMPLEMENT_HEADING}\n\n**Role: EXECUTOR (orchestrated)**`))).toBe('fullstack');
    expect(classifyHandoffEntry(codexUser(IMPLEMENT_HEADING))).toBe('fullstack');
  });

  it('implement: Skill tool_use and omp toolCall handoff-implement classify fullstack', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'ukit:handoff-implement' } }] } })).toBe('fullstack');
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', name: 'ukit:handoff-implement', arguments: {} }] } })).toBe('fullstack');
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', name: 'other', arguments: { skill: 'handoff-implement' } }] } })).toBe('fullstack');
  });

  it('implement: transcript scan returns the newest implement intent, not an older create', async () => {
    // The implement-only JSONL line carries no create/fullstack marker of its own;
    // the scanner prefilter must reach it or the newest intent is lost.
    const { transcriptHandoffIntent } = await importIntent();
    const t = await writeTranscript([claudeTag('handoff-create'), claudeTag('handoff-implement')]);
    expect(await transcriptHandoffIntent(t)).toEqual({ intent: 'fullstack', known: true });
  });

  it('implement: boolean ownership view treats implement as a handoff run', async () => {
    const { transcriptShowsHandoffRun } = await importIntent();
    const t = await writeTranscript([claudeTag('handoff-create'), claudeTag('handoff-implement')]);
    expect(await transcriptShowsHandoffRun(t)).toBe(true);
  });
});

describe('C97-004 ordering — latest qualifying block/tag within one entry wins', () => {
  it('ordering: two exact Claude command-name tags in one entry — newest wins both directions', async () => {
    const { classifyHandoffLine } = await importIntent();
    const createThenFullstack = claudeUser('<command-name>/ukit:handoff-create</command-name>\n<command-name>/ukit:handoff-fullstack</command-name>');
    const fullstackThenCreate = claudeUser('<command-name>/ukit:handoff-fullstack</command-name>\n<command-name>/ukit:handoff-create</command-name>');
    expect(classifyHandoffLine(JSON.stringify(createThenFullstack))).toBe('fullstack');
    expect(classifyHandoffLine(JSON.stringify(fullstackThenCreate))).toBe('create');
  });

  it('ordering: trailing nonqualifying tag or plain text does not erase the last qualifying intent', async () => {
    const { classifyHandoffLine } = await importIntent();
    const suffixedAfter = claudeUser('<command-name>/ukit:handoff-fullstack</command-name>\n<command-name>/ukit:handoff-implement-custom</command-name>');
    expect(classifyHandoffLine(JSON.stringify(suffixedAfter))).toBe('fullstack');
    const plainAfter = claudeUser('<command-name>/ukit:handoff-create</command-name>\nthen we ran handoff-implement for real');
    expect(classifyHandoffLine(JSON.stringify(plainAfter))).toBe('create');
  });

  it('ordering: assistant Skill/toolCall blocks — last qualifying block wins both directions', async () => {
    const { classifyHandoffEntry } = await importIntent();
    const skill = (s) => ({ type: 'tool_use', name: 'Skill', input: { skill: s } });
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [skill('ukit:handoff-create'), skill('handoff-fullstack')] } })).toBe('fullstack');
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [skill('handoff-fullstack'), skill('ukit:handoff-create')] } })).toBe('create');
    const call = (n) => ({ type: 'toolCall', name: n, arguments: {} });
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'assistant', content: [call('ukit:handoff-create'), call('ukit:handoff-fullstack')] } })).toBe('fullstack');
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'assistant', content: [call('ukit:handoff-fullstack'), call('ukit:handoff-create')] } })).toBe('create');
  });

  it('ordering: trailing unrelated assistant tool block is ignored', async () => {
    const { classifyHandoffEntry } = await importIntent();
    const content = [
      { type: 'tool_use', name: 'Skill', input: { skill: 'handoff-fullstack' } },
      { type: 'tool_use', name: 'Bash', input: { command: 'cat handoff-create.md' } },
    ];
    expect(classifyHandoffEntry({ type: 'assistant', message: { content } })).toBe('fullstack');
  });

  it('ordering: native omp user text blocks — newest qualifying heading wins both directions', async () => {
    const { classifyHandoffEntry } = await importIntent();
    const createBlock = `${ompHeading('handoff-create', 'Phase 1 + 2: Plan')}\n\n**Role: PLANNER**`;
    const fullstackBlock = `${ompHeading('handoff-fullstack', 'Full Pipeline')}\n\n**Role: ORCHESTRATOR**`;
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: createBlock }, { type: 'text', text: fullstackBlock }] } })).toBe('fullstack');
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: fullstackBlock }, { type: 'text', text: createBlock }] } })).toBe('create');
  });

  it('ordering: native Codex input_text blocks — newest qualifying heading wins both directions', async () => {
    const { classifyHandoffEntry } = await importIntent();
    const blocks = (a, b) => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: a }, { type: 'input_text', text: b }] } });
    expect(classifyHandoffEntry(blocks(ompHeading('handoff-create', 'Plan'), IMPLEMENT_HEADING))).toBe('fullstack');
    expect(classifyHandoffEntry(blocks(IMPLEMENT_HEADING, ompHeading('handoff-create', 'Plan')))).toBe('create');
  });

  it('ordering: trailing non-command native block does not erase the qualifying heading', async () => {
    const { classifyHandoffEntry } = await importIntent();
    const entry = {
      type: 'message',
      message: {
        role: 'user',
        content: [
          { type: 'text', text: `${ompHeading('handoff-fullstack', 'Full Pipeline')}\n\nbody` },
          { type: 'text', text: 'an ordinary follow-up prompt with no command' },
        ],
      },
    };
    expect(classifyHandoffEntry(entry)).toBe('fullstack');
  });
});

describe('C97-004 boundary — exact command-token boundary (no -custom suffix spoof)', () => {
  it('boundary: suffixed Claude tags create-custom/fullstack-custom/implement-custom classify null', async () => {
    const { classifyHandoffLine } = await importIntent();
    expect(classifyHandoffLine(JSON.stringify(claudeTag('handoff-create-custom')))).toBe(null);
    expect(classifyHandoffLine(JSON.stringify(claudeTag('handoff-fullstack-custom')))).toBe(null);
    expect(classifyHandoffLine(JSON.stringify(claudeTag('handoff-implement-custom')))).toBe(null);
  });

  it('boundary: native heading rejects the -custom suffix but keeps real delimiters', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry(ompUser('# /ukit:handoff-fullstack-custom — fake expansion'))).toBe(null);
    expect(classifyHandoffEntry(ompUser('# /ukit:handoff-implement-custom — fake expansion'))).toBe(null);
    expect(classifyHandoffEntry(ompUser(`${IMPLEMENT_HEADING}\n\n**Role: EXECUTOR**`))).toBe('fullstack');
  });

  it('boundary: Skill names stay exact — suffixed skill names classify null', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'handoff-create-custom' } }] } })).toBe(null);
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'ukit:handoff-implement-extra' } }] } })).toBe(null);
  });
});

describe('C97-004 security — tool output and unknown namespaces never gain authority', () => {
  it('security: Claude tool_result round-trip carrying implement markers is never intent', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '<command-name>/ukit:handoff-implement</command-name>' }] } })).toBe(null);
  });

  it('security: unproven Skill namespaces (apps/web:ukit) gain no authority', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'apps/web:ukit' } }] } })).toBe(null);
    expect(classifyHandoffEntry({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Skill', input: { skill: 'some-other:handoff-fullstack' } }] } })).toBe(null);
  });

  it('security: omp toolResult / foreign customType quoting implement gains no authority', async () => {
    const { classifyHandoffEntry } = await importIntent();
    expect(classifyHandoffEntry({ type: 'message', message: { role: 'toolResult', toolName: 'read', content: [{ type: 'text', text: IMPLEMENT_HEADING }] } })).toBe(null);
    expect(classifyHandoffEntry({ type: 'custom_message', customType: 'irc:incoming', content: IMPLEMENT_HEADING })).toBe(null);
  });
});
