// @test-size medium
// V5-20 wave 16: semantic fidelity / literal checks and language admission, exercised through the capture hook, the
// worker dispatch hook, the mission CLI and the restore text. Temp dirs only, no network.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup } from './_wp3-helpers.js';
import { captureStep } from '../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { getNormalized, languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { viMission, cli, store, worker, VI, EN_GOOD, EN_LOSSY } from './w162LanguageHarness.js';

afterEach(() => { cleanRoots(); process.exitCode = 0; });
beforeEach(() => { process.exitCode = 0; });
const normFile = (c) => path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${c.prompt().textSha256}.json`);
const state = (c) => languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });

describe('V5-20 semantic fidelity and literal checks', () => {
  // V5-20 #315
  it('an english view that lost a literal and a force marker is not served as equivalent to the worker', async () => {
    const c = await viMission();
    const r = await store(c, EN_LOSSY);
    expect(r.out).toContain('1 literal(s) missing, 2 force marker(s) lost');
    const ctx = (await worker(c, 'w1', 'T-1')).verdict.additionalContext;
    expect(ctx).toContain('! R-2 English view lost literal(s) Xuất CSV; force mandatory — the original excerpt above wins');
    expect(ctx.indexOf('(P-1 65-125): Phải giữ nguyên nhãn')).toBeLessThan(ctx.indexOf('English view lost'));
  });

  // V5-20 #319
  it('the lost literal and the missing normalization are named exactly in the cli output instead of a pass', async () => {
    const c = await viMission();
    const none = await cli(c, 'normalize', '--prompt', 'P-1');
    expect(none.out).toContain('no normalization stored for P-1.');
    const restore = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sess-b' });
    expect(restore.text).toContain('normalization calls 0; P-1 vi short');
    expect(restore.text).not.toContain('P-1 vi normalized');
    const lossy = await store(c, EN_LOSSY);
    expect(lossy.out).toContain('(002): missing Xuất CSV; force lost: mandatory');
    expect(lossy.out).toContain('(001): force lost: negation');
    expect(lossy.out).not.toContain('(003)');
  });

  // V5-20 #313
  it('a faithful english view stores clean coverage and the worker packet carries no loss warning', async () => {
    const c = await viMission();
    const r = await store(c, EN_GOOD);
    expect(r.out).toContain('mapping 3/3 source block(s) mapped, 0 literal(s) missing.');
    const rec = getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256);
    expect(rec.coverage).toMatchObject({ sourceBlocks: 3, mapped: 3, missingLiterals: 0 });
    const ctx = (await worker(c, 'w1', 'T-1')).verdict.additionalContext;
    expect(ctx).toContain('- R-2 (P-1 English): 002. Must keep the label "Xuất CSV"');
    expect(ctx).not.toContain('English view lost');
  });

  // V5-20 #312
  it('a corrective english view recomputes the mapping instead of reusing the lossy one', async () => {
    const c = await viMission();
    await store(c, EN_LOSSY);
    expect(getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256).coverage.missingLiterals).toBe(1);
    fs.writeFileSync(normFile(c), '{ corrupt'); // the stale record is invalidated (unreadable) and must not be served
    expect(getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256)).toBeNull();
    const fixed = await store(c, EN_GOOD);
    expect(fixed.out).toContain('0 literal(s) missing.');
    const rec = getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256);
    expect(rec.english).toBe(EN_GOOD);
    expect(rec.coverage.forceLost).toBe(0);
    expect((await worker(c, 'w1', 'T-1')).verdict.additionalContext).not.toContain('English view lost');
  });

  // V5-20 #318
  it('a corrupt normalization record is never served and the prompt falls back to the original', async () => {
    const c = await viMission();
    await store(c, EN_GOOD);
    expect(state(c).prompts[0].path).toBe('normalized');
    fs.writeFileSync(normFile(c), JSON.stringify({ sourceSha256: c.prompt().textSha256, missionId: 'M-other', english: 'forged' }));
    expect(getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256)).toBeNull();
    expect(state(c).prompts[0]).toMatchObject({ path: 'short', calls: 0 });
    const ctx = (await worker(c, 'w1', 'T-1')).verdict.additionalContext;
    expect(ctx).not.toContain('forged');
    expect(ctx).not.toContain('English working representation');
  });
});

describe('V5-20 language admission and the english fast path', () => {
  // V5-20 #55
  it('the ready state of a vietnamese prompt follows observable disk state from short to pending to normalized', async () => {
    const long = `${VI}\n${'004. Giữ nguyên mọi tệp khác trong thư mục `src/legacy`.\n'.repeat(12)}`;
    const c = await viMission('sess-r', long);
    expect(state(c).prompts[0]).toMatchObject({ lang: 'vi', path: 'required', calls: 0 });
    const reserve = await cli(c, 'normalize', '--prompt', 'P-1', '--reserve');
    expect(reserve.out).toContain('reserved normalization of P-1');
    expect(state(c).prompts[0].path).toBe('pending');
    expect(state(c).pending).toEqual(['P-1']);
    await store(c, EN_GOOD);
    expect(state(c).prompts[0]).toMatchObject({ path: 'normalized', calls: 1, model: 'gpt-x' });
    expect(state(c).pending).toEqual([]);
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized', `${c.prompt().textSha256}.intent.json`))).toBe(false);
  });

  // V5-20 #53
  it('the stored record names the producing model and the mission it belongs to', async () => {
    const c = await viMission();
    await store(c, EN_GOOD, 'P-1', 'gpt-producer-7');
    const rec = getNormalized(c.projectRoot, c.missionId, c.prompt().textSha256);
    expect(rec).toMatchObject({ model: 'gpt-producer-7', missionId: c.missionId, mappingMethod: 'deterministic-blocks-v1' });
    expect(state(c).prompts[0].model).toBe('gpt-producer-7');
  });

  // V5-20 #97
  it('a second normalization of the same prompt is refused and the first record is reused unchanged', async () => {
    const c = await viMission();
    await store(c, EN_GOOD);
    const before = fs.readFileSync(normFile(c), 'utf8');
    const again = await store(c, EN_LOSSY, 'P-1', 'gpt-y');
    expect(again.code).toBe(1);
    expect(again.out).toContain('already stored (budget 1); reuse it.');
    expect(fs.readFileSync(normFile(c), 'utf8')).toBe(before);
    expect(state(c).calls).toBe(1);
  });

  // V5-20 #276
  it('an english prompt records zero normalization calls and no normalized artifact', async () => {
    const c = await setup('sess-en');
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'Add a CSV export button to the reports page and keep src/reports/export.js intact.', session_id: 'sess-en', ukit_harness: 'codex' } });
    expect(state(c)).toMatchObject({ calls: 0, pending: [] });
    expect(state(c).prompts[0]).toMatchObject({ lang: 'en', path: 'direct', calls: 0 });
    const r = await cli(c, 'normalize', '--prompt', 'P-1', '--reserve');
    expect(r.out).toContain('P-1 is English; no normalization is needed (0 calls)');
    expect(fs.existsSync(path.join(missionDir(c.projectRoot, c.missionId), 'normalized'))).toBe(false);
  });

  // V5-20 #278
  it('the english prompt dispatch and restore carry no normalization dependency or english excerpt block', async () => {
    const c = await setup('sess-en2');
    await captureStep({ projectRoot: c.projectRoot, payload: { prompt: 'Keep the export label unchanged on src/reports/export.js.', session_id: 'sess-en2', ukit_harness: 'codex' } });
    const ctx = (await worker(c, 'w1', 'T-1', 'Implement the bound task and keep the export module unchanged.')).verdict.additionalContext || '';
    expect(ctx).toContain('applicable requirement excerpts');
    expect(ctx).not.toContain('[language]');
    const r = await renderRestore({ projectRoot: c.projectRoot, missionId: c.missionId, sessionKey: 'sess-b' });
    expect(r.text).not.toContain('optional English note');
    expect(r.text).toMatch(/normalization calls 0; P-1 en direct/);
    expect(r.text).not.toMatch(/normalization calls [1-9]/);
  });
});
