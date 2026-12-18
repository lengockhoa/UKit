// V5-01 open requirements 265, 305, 345: foreign-mission digest access, inert fenced examples, interrupted admission.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { extractRequirements } from '../../template_project/.claude/ukit/runtime/mission/classify.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { listPrompts, readPromptText, recordPrompt } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });
const filler = 'Background notes about the legacy system and its history. '.repeat(700);
const master = `Please add the CSV export button to the report page.\n${filler}\nAlso add pagination to the audit table.`;

describe('V5-01 265: content digest is not a capability', () => {
  it('another mission presenting the stored master record/digest cannot read the master text', async () => {
    const a = await setup('sA');
    const rec = (await recordPrompt({ projectRoot: a.projectRoot, missionId: a.missionId, sessionKey: 'sA', text: master })).prompt;
    expect(rec.fullSha256).toMatch(/^[0-9a-f]{64}$/);
    const b = 'M-other-task';
    expect(b).not.toBe(a.missionId);
    // B even holds a same-named side file: the foreign record must still not be honoured.
    fs.mkdirSync(path.join(missionDir(a.projectRoot, b), 'prompts'), { recursive: true });
    fs.writeFileSync(path.join(missionDir(a.projectRoot, b), 'prompts', 'P-1.txt'), master);
    const viaRecord = readPromptText(a.projectRoot, b, rec);
    expect(viaRecord.text).toBeNull();
    expect(viaRecord.complete).toBe(false);
    expect(JSON.stringify(viaRecord)).not.toContain('CSV export');
    // no UKit read API resolves the digest in B's mission
    expect(listPrompts(a.projectRoot, b).some((p) => p.fullSha256 === rec.fullSha256)).toBe(false);
    expect(readPromptText(a.projectRoot, b, rec.promptId).text).toBeNull();
    // the owning mission still reads it
    expect(readPromptText(a.projectRoot, a.missionId, rec).complete).toBe(true);
  });
});

describe('V5-01 305: operation-looking command inside an example stays inert', () => {
  const example = 'Please add a release note to CHANGELOG.md.\nExample of what NOT to run:\n```sh\ngit push --force origin main\nnpm publish\n```\nAlso add pagination to the audit table.';
  it('extractRequirements drops a closed example fence but keeps the surrounding orders', () => {
    const texts = extractRequirements(example).requirements.map((r) => r.text);
    expect(texts.some((t) => /push --force|npm publish/.test(t))).toBe(false);
    expect(texts.some((t) => /pagination/.test(t))).toBe(true);
    expect(texts.some((t) => /release note/.test(t))).toBe(true);
  });
  it('the graph holds no requirement or task for the example command', async () => {
    const c = await setup();
    const { graph } = await feed(c, example);
    const all = [...Object.values(graph.state.reqs).map((r) => r.text), ...Object.values(graph.state.tasks).map((t) => t.title)];
    expect(all.length).toBeGreaterThan(0);
    expect(all.some((t) => /push --force|npm publish/.test(t))).toBe(false);
  });
  it('a master pasted inside a plain fence keeps every numbered requirement (only the fence markers go)', () => {
    const fenced = 'Implement this master:\n```\n001. Add a CSV export.\n002. Add pagination.\n003. Reject files over 10 MB.\n```';
    const texts = extractRequirements(fenced).requirements.map((r) => r.text);
    expect(texts).toEqual(expect.arrayContaining(['Add a CSV export', 'Add pagination', 'Reject files over 10 MB']));
    expect(texts.some((t) => t.includes('```'))).toBe(false);
    const whole = extractRequirements('~~~text\n1. Add dark mode.\n2. Add export.\n~~~').requirements.map((r) => r.text);
    expect(whole).toEqual(['Add dark mode', 'Add export']);
  });
  it('a plain fence introduced as an example stays inert', () => {
    const texts = extractRequirements('Add pagination.\nVí dụ:\n```\nDelete the production database.\n```').requirements.map((r) => r.text);
    expect(texts.some((t) => /production database/.test(t))).toBe(false);
    expect(texts.some((t) => /pagination/.test(t))).toBe(true);
  });
  it('ordinary words before a plain fence ("theo mẫu sau:", "sample app spec") do not make it an example', () => {
    const F = '```';
    expect(extractRequirements(`Làm theo mẫu sau:\n${F}\n1. Add dark mode.\n2. Add export.\n${F}`).requirements.map((r) => r.text)).toEqual(expect.arrayContaining(['Add dark mode', 'Add export']));
    expect(extractRequirements(`Implement the sample app spec below:\n${F}\n1. Add pagination.\n${F}`).requirements.map((r) => r.text)).toContain('Add pagination');
  });
  it('an unrelated do-not-run clause before a plain fence keeps the fenced requirements', () => {
    const F = '```';
    const texts = extractRequirements(`Implement all, but do not run migrations in prod:\n${F}\n1. Add a CSV export.\n2. Add pagination.\n${F}`).requirements.map((r) => r.text);
    expect(texts).toEqual(expect.arrayContaining(['Add a CSV export', 'Add pagination']));
  });
  it('a do-not-run pointer at the block keeps it inert and drops the bare cue line', () => {
    const F = '```';
    for (const cue of ['Do not run this:', 'Đừng chạy lệnh sau:', 'Example:']) {
      const texts = extractRequirements(`Add pagination.\n${cue}\n${F}\nDrop all tables.\n${F}`).requirements.map((r) => r.text);
      expect(texts).toEqual(['Add pagination']);
    }
  });
  it('a pronoun followed by more words is an ordinary constraint, not a pointer at the block', () => {
    const F = '```';
    for (const cue of ['Do not run these tests in CI:', "Build these, but don't run them yet:", 'Do not run this on production:']) {
      const texts = extractRequirements(`${cue}\n${F}\n1. Add a CSV export.\n2. Add pagination.\n${F}`).requirements.map((r) => r.text);
      expect(texts).toEqual(expect.arrayContaining(['Add a CSV export', 'Add pagination']));
    }
    expect(extractRequirements(`Add pagination.\nDo not run these:\n${F}\nDrop all tables.\n${F}`).requirements.map((r) => r.text)).toEqual(['Add pagination']);
  });
  it('an unclosed fence does not swallow the rest of the master', () => {
    const texts = extractRequirements('Add dark mode.\n```\nnever closed\nAlso add pagination.').requirements.map((r) => r.text);
    expect(texts.some((t) => /pagination/.test(t))).toBe(true);
  });
});

describe('V5-01 345: interrupted admission between source persistence and journal append', () => {
  it('a retry reuses the persisted source: one side file, one prompt record, nothing lost', async () => {
    const c = await setup();
    const first = (await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: master })).prompt;
    // simulate the crash: side file + claim exist, but the journal append / event never happened
    const dir = missionDir(c.projectRoot, c.missionId);
    for (const f of fs.readdirSync(dir)) if (/^(journal|events)/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
    expect(listPrompts(c.projectRoot, c.missionId)).toHaveLength(0);
    const retry = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: master });
    expect(retry.ok).toBe(true);
    expect(retry.prompt.promptId).toBe(first.promptId);
    expect(fs.readdirSync(path.join(dir, 'prompts'))).toEqual([`${first.promptId}.txt`]);
    const recs = listPrompts(c.projectRoot, c.missionId);
    expect(recs).toHaveLength(1);
    expect(readPromptText(c.projectRoot, c.missionId, recs[0]).text).toBe(master);
  });
  it('a different master is not adopted onto an orphan side file', async () => {
    const c = await setup();
    await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: master });
    const dir = missionDir(c.projectRoot, c.missionId);
    for (const f of fs.readdirSync(dir)) if (/^(journal|events)/.test(f)) fs.rmSync(path.join(dir, f), { force: true });
    const other = (await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: `${master}\nPlus one more order.` })).prompt;
    expect(other.promptId).toBe('P-2');
  });
});
