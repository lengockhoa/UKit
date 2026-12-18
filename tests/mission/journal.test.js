import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { recordPrompt, getPrompt, listPrompts, readPromptText, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { redactText } from '../../template_project/.claude/ukit/runtime/mission/redact.mjs';
import { ensureMission, missionRoot, appendJsonlSync, missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/mission/twenty-prompts.json', import.meta.url), 'utf8'));
const roots = [];
const tmp = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'mission-journal-')); roots.push(d); return d; };
afterEach(() => { while (roots.length) fs.rmSync(roots.pop(), { recursive: true, force: true }); });

function grepDir(dir, needle) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (grepDir(p, needle)) return true; } else if (fs.readFileSync(p, 'utf8').includes(needle)) return true;
  }
  return false;
}

describe('mission journal', () => {
  it('preserves a 20-prompt fixture verbatim and in order', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    for (const text of fixture.prompts) await recordPrompt({ projectRoot: root, missionId, text, sessionKey: 's' });
    const list = listPrompts(root, missionId);
    expect(list.map((p) => p.text)).toEqual(fixture.prompts);
    expect(list.map((p) => p.promptId)).toEqual(fixture.prompts.map((_, i) => `P-${i + 1}`));
    expect(getPrompt(root, missionId, 'P-1').text).toBe(fixture.prompts[0]);
    expect(listPrompts(root, missionId, { from: 'P-3', to: 'P-5' })).toHaveLength(3);
  });

  it('earliest prompt stays intact after 10 journal rotations', async () => {
    const root = tmp();
    const { missionId } = ensureMission({ projectRoot: root, sessionKey: 's' });
    const first = await recordPrompt({ projectRoot: root, missionId, text: 'the very first prompt' });
    const base = path.join(missionDir(root, missionId), 'journal');
    for (let i = 0; i < 10; i += 1) {
      appendJsonlSync(base, { promptId: `X-${i}`, text: 'filler' }, { maxBytes: 1 });
    }
    const files = fs.readdirSync(missionDir(root, missionId)).filter((f) => /^journal\.\d{4}\.jsonl$/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(10);
    expect(getPrompt(root, missionId, first.prompt.promptId).text).toBe('the very first prompt');
  });

  it('caps text at 32 KiB and keeps sha256 of the original', async () => {
    const root = tmp();
    const text = 'a'.repeat(PROMPT_TEXT_CAP + 5000);
    const r = await recordPrompt({ projectRoot: root, text });
    expect(r.prompt.truncated).toBe(true);
    expect(Buffer.byteLength(r.prompt.text)).toBeLessThanOrEqual(PROMPT_TEXT_CAP);
    expect(r.prompt.textSha256).toBe(crypto.createHash('sha256').update(text).digest('hex'));
  });

  it('keeps a long master intact beside the journal, including its tail requirement', async () => {
    const root = tmp();
    const body = '## Section\nUse the existing entry point. '.repeat(3000);
    const text = `# Master\n${body}\nV5-TAIL: the final report is in Vietnamese.`;
    const r = await recordPrompt({ projectRoot: root, text });
    expect(r.prompt.truncated).toBe(true);
    expect(r.prompt.text.includes('V5-TAIL')).toBe(false);
    expect(r.prompt.fullRef).toBe(`prompts/${r.prompt.promptId}.txt`);
    const full = readPromptText(root, r.missionId, r.prompt.promptId);
    expect(full.complete).toBe(true);
    expect(full.text).toBe(text);
    expect(readPromptText(root, r.missionId, { text: 'short', truncated: false })).toEqual({ text: 'short', complete: true });
  });

  it('falls back to the inline prefix when the full text was altered', async () => {
    const root = tmp();
    const text = 'b'.repeat(PROMPT_TEXT_CAP + 10);
    const r = await recordPrompt({ projectRoot: root, text });
    fs.appendFileSync(path.join(missionDir(root, r.missionId), r.prompt.fullRef), 'tampered');
    const got = readPromptText(root, r.missionId, r.prompt.promptId);
    expect(got.complete).toBe(false);
    expect(got.text).toBe(r.prompt.text);
  });

  it('never writes secrets to disk', async () => {
    const root = tmp();
    const key = `sk-ant-${'A1b2C3d4'.repeat(4)}`;
    const gh = `ghp_${'a1B2c3D4e5'.repeat(4)}`;
    await recordPrompt({ projectRoot: root, text: `use ${key} and ${gh}\npassword = hunter2hunter2` });
    expect(grepDir(missionRoot(root), key)).toBe(false);
    expect(grepDir(missionRoot(root), gh)).toBe(false);
    expect(grepDir(missionRoot(root), 'hunter2hunter2')).toBe(false);
    const p = listPrompts(root, ensureMission({ projectRoot: root }).missionId)[0];
    expect(p.redactions.length).toBeGreaterThan(0);
    expect(p.text).toContain('[REDACTED');
  });

  it('records origin and redactText returns labels only', async () => {
    const root = tmp();
    const r = await recordPrompt({ projectRoot: root, text: 'gate says stop', origin: 'system' });
    expect(r.prompt.origin).toBe('system');
    const red = redactText(`k ${`sk-${'x'.repeat(30)}`}`);
    expect(JSON.stringify(red.redactions)).not.toContain('xxxx');
    expect(redactText(null)).toEqual({ text: '', redactions: [] });
  });
});
