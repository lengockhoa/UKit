import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  classifyHandoffEntry,
  transcriptHandoffIntent,
} from '../../template_project/.claude/ukit/runtime/handoff-intent.mjs';

const claudeTag = (cmd) => ({ type: 'user', message: { role: 'user', content: `<command-message>${cmd}</command-message>\n<command-name>/ukit:${cmd}</command-name>` } });
const ompHeading = (cmd) => ({ type: 'message', message: { role: 'user', content: [{ type: 'text', text: `# /ukit:${cmd} — body\n\ntext` }] } });
const codexHeading = (cmd) => ({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `# /ukit:${cmd} — body` }] } });

function transcript(entries) {
  const f = path.join(fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'ukit-intent-')), 't.jsonl');
  fs.writeFileSync(f, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
  return f;
}

describe('review / status / clear intents (RC-C)', () => {
  it.each([
    ['handoff-review', 'review'],
    ['handoff-status', 'neutral'],
    ['handoff-clear', 'neutral'],
    ['handoff-create', 'create'],
    ['handoff-implement', 'fullstack'],
    ['handoff-fullstack', 'fullstack'],
  ])('%s classifies as %s on all three hosts', (cmd, want) => {
    expect(classifyHandoffEntry(claudeTag(cmd))).toBe(want);
    expect(classifyHandoffEntry(ompHeading(cmd))).toBe(want);
    expect(classifyHandoffEntry(codexHeading(cmd))).toBe(want);
  });

  it('suffixed / unknown commands are never intent', () => {
    expect(classifyHandoffEntry(claudeTag('handoff-review-custom'))).toBeNull();
    expect(classifyHandoffEntry(ompHeading('handoff-status-x'))).toBeNull();
  });

  it('tool_result text mentioning a command is not intent', () => {
    const e = { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: '<command-name>/ukit:handoff-review</command-name>' }] } };
    expect(classifyHandoffEntry(e)).toBeNull();
  });

  it('a later review supersedes an older create (no create leakage)', async () => {
    const f = transcript([claudeTag('handoff-create'), { type: 'assistant', message: { content: [] } }, claudeTag('handoff-review')]);
    expect(await transcriptHandoffIntent(f)).toEqual({ intent: 'review', known: true });
  });

  it('status/clear after create → neutral; a new create after review → create again', async () => {
    expect((await transcriptHandoffIntent(transcript([claudeTag('handoff-create'), claudeTag('handoff-status')]))).intent).toBe('neutral');
    expect((await transcriptHandoffIntent(transcript([claudeTag('handoff-review'), claudeTag('handoff-create')]))).intent).toBe('create');
  });

  it('omp Skill toolCall for review is recognised', () => {
    const e = { type: 'message', message: { role: 'assistant', content: [{ type: 'toolCall', name: 'Skill', arguments: { skill: 'ukit:handoff-review' } }] } };
    expect(classifyHandoffEntry(e)).toBe('review');
  });
});
