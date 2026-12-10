// @test-size medium
// V5-01 wave 10 (agent 7): intake trust - authorized recovery of missing material, alternate verification of the
// original, precise outstanding prerequisite, input change between capture and ingestion, paste/file parity.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep, readMasterFile, parseMasterRef } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listMaterials } from '../../template_project/.claude/ukit/runtime/mission/materials.mjs';
import { closureCheck } from '../../template_project/.claude/ukit/runtime/mission/closure.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { listPrompts, readPromptText, recordPrompt, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

beforeEach(() => { process.exitCode = 0; });
afterEach(() => { cleanRoots(); process.exitCode = 0; });

const cap = (c, prompt) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: c.sessionKey, ukit_harness: 'codex' } });
const cli = async (c, ...argv) => { const lines = []; await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey }); return lines.join('\n'); };
const master = 'Build the importer described in the attached appendix `appendix-a.md`.\nAlso add pagination to the audit table.';
const put = (c, name, text) => fs.writeFileSync(path.join(c.projectRoot, name), text);

describe('authorized recovery of missing material', () => {
  // V5-01 #104
  it('missing selected material is recovered through the root-confined fetch path on the next capture, into the same mission', async () => {
    const c = await setup();
    await cap(c, master);
    expect(listMaterials(c.projectRoot, c.missionId)[0].status).toBe('missing');
    put(c, 'appendix-a.md', 'Importer must support CSV files.');
    await cap(c, 'Continue.');
    const m = listMaterials(c.projectRoot, c.missionId)[0];
    expect(m.status).toBe('available');
    expect(m.ingestedPromptId).toMatch(/^P-/);
    expect(listPrompts(c.projectRoot, c.missionId).some((p) => /support CSV files/.test(p.text))).toBe(true);
  });
  // V5-01 #104
  it('the fetch path is authorized: a material that is a symlink out of the project root is refused and stays missing', async () => {
    const c = await setup();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'w107-out-'));
    fs.writeFileSync(path.join(outside, 'secret-notes.md'), 'outside content');
    try {
      await cap(c, master);
      fs.symlinkSync(path.join(outside, 'secret-notes.md'), path.join(c.projectRoot, 'appendix-a.md'));
      expect(readMasterFile(c.projectRoot, 'appendix-a.md')).toEqual({ ok: false, reason: 'outside-project-root' });
      await cap(c, 'Continue.');
      expect(listMaterials(c.projectRoot, c.missionId)[0].status).toBe('missing');
      expect(listPrompts(c.projectRoot, c.missionId).some((p) => /outside content/.test(p.text))).toBe(false);
    } finally { fs.rmSync(outside, { recursive: true, force: true }); }
  });
  // V5-01 #104
  it('the fetch path refuses directories, empty files and traversal outside the root with distinct reasons', async () => {
    const c = await setup();
    fs.mkdirSync(path.join(c.projectRoot, 'adir'));
    put(c, 'blank.md', '  \n');
    expect(readMasterFile(c.projectRoot, 'adir').reason).toBe('not-a-file');
    expect(readMasterFile(c.projectRoot, 'blank.md').reason).toBe('empty');
    expect(readMasterFile(c.projectRoot, '../x.md').ok).toBe(false);
    expect(readMasterFile(c.projectRoot, 'absent.md').reason).toBe('ENOENT');
  });
});

describe('verifying the original when the first boundary loses information', () => {
  // V5-01 #107
  it('an inline-truncated long input is verified against the full side file by sha256 and returns every byte', async () => {
    const c = await setup();
    const text = `${'x'.repeat(PROMPT_TEXT_CAP + 500)}\nTAIL-REQUIREMENT: keep the tail.`;
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text });
    expect(r.prompt.truncated).toBe(true);
    expect(r.prompt.text.includes('TAIL-REQUIREMENT')).toBe(false);
    const full = readPromptText(c.projectRoot, c.missionId, r.prompt);
    expect(full.complete).toBe(true);
    expect(full.text).toBe(text);
  });
  // V5-01 #107
  it('when the alternate path itself fails verification it is reported incomplete instead of claimed complete', async () => {
    const c = await setup();
    const r = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: 'y'.repeat(PROMPT_TEXT_CAP + 50) });
    fs.appendFileSync(path.join(missionDir(c.projectRoot, c.missionId), r.prompt.fullRef), 'tampered');
    expect(readPromptText(c.projectRoot, c.missionId, r.prompt).complete).toBe(false);
    fs.rmSync(path.join(missionDir(c.projectRoot, c.missionId), r.prompt.fullRef));
    expect(readPromptText(c.projectRoot, c.missionId, r.prompt).complete).toBe(false);
  });
  // V5-01 #107
  it('the CLI raw lookup is the approved alternate path to the original text of a captured prompt', async () => {
    const c = await setup();
    await cap(c, 'Add the dark mode toggle to settings.');
    const out = await cli(c, 'raw', 'P-1');
    expect(out).toContain('Add the dark mode toggle to settings.');
  });
});

describe('handing the precise outstanding prerequisite to the next caller', () => {
  // V5-01 #108
  it('closure names the missing file, the prompt that referenced it, the reason and how to recover it', async () => {
    const c = await setup();
    await cap(c, master);
    const r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(r.materials).toEqual([{ ref: 'appendix-a.md', promptId: 'P-1', reason: 'ENOENT' }]);
    expect(r.items.join('\n')).toMatch(/missing material appendix-a\.md \(referenced by P-1, ENOENT\); place it inside the project root/);
    expect(r.verdict).not.toBe('closable');
  });
  // V5-01 #108
  it('restore hands the same prerequisite to a new session and drops it once the material is ingested', async () => {
    const c = await setup();
    await cap(c, master);
    const before = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'other-session' });
    expect(String(before.text ?? before)).toMatch(/MISSING MATERIAL appendix-a\.md \(referenced by P-1\)/);
    put(c, 'appendix-a.md', 'Importer must reject empty files.');
    await cap(c, 'Continue.');
    const after = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'third-session' });
    expect(String(after.text ?? after)).not.toMatch(/MISSING MATERIAL/);
    const r = await closureCheck({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey });
    expect(r.materials).toEqual([]);
  });
});

describe('input or capability changing between decision and execution', () => {
  // V5-01 #111
  it('material swapped for an unreadable source between capture and ingestion stays missing and is retried, never half-ingested', async () => {
    const c = await setup();
    await cap(c, master);
    fs.mkdirSync(path.join(c.projectRoot, 'appendix-a.md')); // became a directory (not a file)
    await cap(c, 'Continue.');
    expect(listMaterials(c.projectRoot, c.missionId)[0].status).toBe('missing');
    fs.rmSync(path.join(c.projectRoot, 'appendix-a.md'), { recursive: true });
    put(c, 'appendix-a.md', 'Importer must log failures.');
    await cap(c, 'Continue again.');
    expect(listMaterials(c.projectRoot, c.missionId)[0].status).toBe('available');
  });
  // V5-01 #111
  it('an already ingested appendix is not re-ingested when the file later changes (one decision, one ingestion)', async () => {
    const c = await setup();
    await cap(c, master);
    put(c, 'appendix-a.md', 'Importer must log failures.');
    await cap(c, 'Continue.');
    const n = listPrompts(c.projectRoot, c.missionId).length;
    put(c, 'appendix-a.md', 'Completely different later content.');
    await cap(c, 'Continue once more.');
    const ps = listPrompts(c.projectRoot, c.missionId);
    expect(ps.length).toBe(n + 1); // only the new user prompt
    expect(ps.some((p) => /Completely different/.test(p.text))).toBe(false);
  });
});

describe('paste and file intake parity and unchanged semantics', () => {
  // V5-01 #47
  it('long input through the file path is journaled exactly like the paste path (same full sha256, same side file)', async () => {
    const c = await setup();
    const text = `Add the export button.\n${'Background. '.repeat(4000)}\nAdd pagination.`;
    put(c, 'm.md', text);
    await cli(c, 'capture', '--master', 'm.md');
    const viaFile = listPrompts(c.projectRoot, c.missionId).find((p) => p.truncated);
    const pasted = await recordPrompt({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: c.sessionKey, text: text.trim() });
    expect(pasted.prompt.fullSha256).toBe(viaFile.fullSha256);
    expect(pasted.prompt.fullRef).toMatch(/^prompts\/P-\d+\.txt$/);
    expect(viaFile.fullRef).toMatch(/^prompts\/P-\d+\.txt$/);
  });
  // V5-01 #58
  it('plain pasted text is never treated as a file reference and --master failures keep their usage errors', async () => {
    expect(parseMasterRef('Add a dark mode toggle.')).toBeNull();
    expect(parseMasterRef('fix it --master m.md')).toMatchObject({ ref: 'm.md', explicit: true, rest: 'fix it' });
    expect(parseMasterRef('@angular/core upgrade')).toMatchObject({ explicit: false });
    const c = await setup();
    expect(await cli(c, 'capture', 'Add a dark mode toggle.')).toContain('prompt captured');
    expect(process.exitCode).toBe(0);
    expect(await cli(c, 'capture', '--master', 'nope.md')).toMatch(/cannot read master file/);
    expect(process.exitCode).toBe(1);
  });
});
