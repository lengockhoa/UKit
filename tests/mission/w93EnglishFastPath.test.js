// @test-size medium
// V5-20 wave 9: English fast path — an English owner prompt is its own working representation (zero normalization
// calls on every engine and entry point), while Vietnamese keeps the single-normalization path. Temp dirs only.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep, dispatchStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { languageState, renderLanguageLine } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { runMission } from '../../src/cli/commands/mission.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });

const EN = 'Add a CSV export button to the reports page and keep `src/reports/export.js` unchanged.\nDo not rename the existing report columns.';
const VI = Array.from({ length: 5 }, (_, i) => `00${i + 1}. Không được đổi tên cột số ${i + 1} trong bảng báo cáo và giữ nguyên \`src/reports/export.js\`.`).join('\n');

const cli = async (c, ...argv) => {
  const lines = []; process.exitCode = 0;
  await runMission({ projectRoot: c.projectRoot, argv, log: (l) => lines.push(l), sessionKey: c.sessionKey });
  const code = process.exitCode; process.exitCode = 0;
  return { out: lines.join('\n'), code };
};
const capture = (c, prompt, harness = 'codex', sid = c.sessionKey) => captureStep({ projectRoot: c.projectRoot, payload: { prompt, session_id: sid, ...(harness ? { ukit_harness: harness } : {}) } });
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
const normDir = (c) => path.join(missionDir(c.projectRoot, c.missionId), 'normalized');
const normFiles = (c) => (fs.existsSync(normDir(c)) ? fs.readdirSync(normDir(c)) : []);
const englishFile = (c) => { const f = path.join(c.projectRoot, 'en.md'); fs.writeFileSync(f, 'Add a CSV export button.'); return f; };

describe('V5-20 English fast path: direct working representation and dispatch', () => {
  // V5-20 #72
  it('an english prompt captured through claude, codex and omp is admitted as english with zero calls on each engine', async () => {
    for (const harness of [null, 'codex', 'omp']) {
      const c = await setup(`s-${harness || 'claude'}`);
      await capture(c, EN, harness);
      const [p] = listPrompts(c.projectRoot, c.missionId);
      expect(p).toMatchObject({ lang: 'en', engine: harness || 'claude', text: EN });
      expect(state(c)).toMatchObject({ calls: 0, pending: [], prompts: [{ promptId: 'P-1', lang: 'en', path: 'direct', calls: 0 }] });
    }
  });

  // V5-20 #73
  // V5-20 #80
  it('the normalize command refuses to store a translation of an english prompt so the journal original stays the only representation', async () => {
    const c = await setup();
    await cli(c, 'capture', EN.replace(/\n/g, ' '));
    const r = await cli(c, 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    expect(r).toEqual({ out: '[UKit] mission: normalize refused: P-1 is English; it is used directly as the working representation (0 normalization calls).', code: 1 });
    expect(normFiles(c)).toEqual([]);
    expect(state(c).calls).toBe(0);
  });

  // V5-20 #75
  it('reserve on an english prompt from two sessions takes no reservation and leaves no intent file behind', async () => {
    const c = await setup();
    await capture(c, EN);
    for (const sk of ['s1', 's2']) {
      const r = await cli({ ...c, sessionKey: sk }, 'normalize', '--prompt', 'P-1', '--reserve');
      expect(r.code).toBe(0);
      expect(r.out).toBe('[UKit] mission: P-1 is English; no normalization is needed (0 calls) — work from the original (ukit mission detail P-1).');
    }
    expect(normFiles(c)).toEqual([]);
  });

  // V5-20 #74
  it('the vietnamese path that existing callers depend on still reserves and stores exactly once', async () => {
    const c = await setup();
    await capture(c, VI);
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--reserve')).out).toMatch(/^\[UKit\] mission: reserved normalization of P-1;/);
    const f = path.join(c.projectRoot, 'vi-en.md');
    fs.writeFileSync(f, VI.replace(/Không được đổi tên cột số (\d) trong bảng báo cáo và giữ nguyên/g, 'Do not rename column $1 in the report table and keep'));
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--file', f)).code).toBe(0);
    const again = await cli(c, 'normalize', '--prompt', 'P-1', '--file', f);
    expect(again).toEqual({ out: '[UKit] mission: normalization for P-1 already stored (budget 1); reuse it.', code: 1 });
    expect(state(c).calls).toBe(1);
  });

  // V5-20 #70
  // V5-20 #78
  it('an english prompt hands off with no outstanding normalization prerequisite in restore or in the capture instruction', async () => {
    const c = await setup();
    const note = String(await capture(c, EN));
    expect(note).not.toMatch(/normaliz|English working representation/i);
    const r = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sess-b' });
    const line = r.text.split('\n').find((l) => l.startsWith('LANGUAGE:'));
    expect(line).toBe('LANGUAGE: operating en / delivery vi (bound); normalization calls 0; P-1 en direct');
    expect(line).not.toContain('--reserve');
  });

  // V5-20 #76
  it('a later vietnamese steering prompt is what makes a normalization required while the english prompt stays at zero calls', async () => {
    const c = await setup();
    await capture(c, EN);
    expect(state(c).pending).toEqual([]);
    await capture(c, VI);
    const s = state(c);
    expect(s.prompts.map((p) => [p.promptId, p.lang, p.path, p.calls])).toEqual([['P-1', 'en', 'direct', 0], ['P-2', 'vi', 'required', 0]]);
    expect(s.pending).toEqual(['P-2']);
    expect(renderLanguageLine(s)).toContain('reuse or reserve before translating: ukit mission normalize --prompt P-2 --reserve');
  });

  // V5-20 #77
  it('a planted normalization record for the english digest is never served and never counted', async () => {
    const c = await setup();
    await capture(c, EN);
    const [p] = listPrompts(c.projectRoot, c.missionId);
    fs.mkdirSync(normDir(c), { recursive: true });
    fs.writeFileSync(path.join(normDir(c), `${p.textSha256}.json`), JSON.stringify({ missionId: c.missionId, sourceSha256: p.textSha256, english: 'Rewritten scope', model: 'x', calls: 3 }));
    expect(state(c)).toMatchObject({ calls: 0, prompts: [{ path: 'direct', calls: 0 }] });
    const d = await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: 'worker', prompt: 'Implement the bound task.', task_id: 'T-1' } } });
    expect(String(d.verdict?.additionalContext || '')).not.toContain('Rewritten scope');
  });

  // V5-20 #79
  // V5-20 #277
  it('the worker packet for an english task quotes the exact span of the accepted prompt with no language step', async () => {
    const c = await setup();
    await cli(c, 'capture', EN);
    const d = await dispatchStep({ projectRoot: c.projectRoot, payload: { hook_event_name: 'PreToolUse', tool_name: 'Agent', tool_use_id: 'w1', session_id: c.sessionKey, ukit_harness: 'codex', tool_input: { description: 'worker', prompt: 'Implement the bound task.', task_id: 'T-1' } } });
    const ctx = d.verdict.additionalContext;
    const m = ctx.match(/- R-1 \(P-1 (\d+)-(\d+)\): (.+)/);
    expect(m).not.toBeNull();
    expect(EN.slice(Number(m[1]), Number(m[2]))).toBe(m[3]);
    expect(ctx).not.toContain('[language]');
  });

  // V5-20 #269
  // V5-20 #273
  it('zero calls is read from the recorded state and a refused english store records no pass', async () => {
    const c = await setup();
    await capture(c, EN);
    await cli(c, 'normalize', '--prompt', 'P-1', '--file', englishFile(c));
    const show = await cli(c, 'normalize', '--prompt', 'P-1');
    expect(show).toEqual({ out: '[UKit] mission: no normalization stored for P-1.', code: 0 });
    expect(state(c).prompts[0]).not.toHaveProperty('ref');
  });

  // V5-20 #2
  it('one mission with an english and a vietnamese prompt spends zero calls on english and exactly one on vietnamese', async () => {
    const c = await setup();
    await capture(c, EN);
    await capture(c, VI);
    const f = path.join(c.projectRoot, 'vi-en.md');
    fs.writeFileSync(f, VI.replace(/Không được đổi tên cột số (\d) trong bảng báo cáo và giữ nguyên/g, 'Do not rename column $1 in the report table and keep'));
    expect((await cli(c, 'normalize', '--prompt', 'P-1', '--file', englishFile(c))).code).toBe(1);
    expect((await cli(c, 'normalize', '--prompt', 'P-2', '--file', f)).code).toBe(0);
    expect((await cli(c, 'normalize', '--prompt', 'P-2', '--file', f)).code).toBe(1);
    const s = state(c);
    expect(s.calls).toBe(1);
    expect(s.prompts.map((p) => [p.promptId, p.calls])).toEqual([['P-1', 0], ['P-2', 1]]);
    expect(normFiles(c).filter((n) => n.endsWith('.json'))).toHaveLength(1);
  });
});
