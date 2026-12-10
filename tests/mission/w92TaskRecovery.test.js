// @test-size medium
// Wave 9 (N=2): task recovery across compaction. The journaled original master stays the authoritative
// source; the English view is a derived record keyed by its digest; checkpoint -> restore cycles keep the
// same task identity and flag a changed source identity for reconciliation.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, setup, feed } from './_wp3-helpers.js';
import { getNormalized, putNormalized, buildMapping, languageState } from '../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts, readPromptText, recordPrompt, PROMPT_TEXT_CAP } from '../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { writeCheckpoint } from '../../template_project/.claude/ukit/runtime/mission/checkpoint.mjs';
import { renderRestore } from '../../template_project/.claude/ukit/runtime/mission/restore.mjs';
import { raw } from '../../template_project/.claude/ukit/runtime/mission/recall.mjs';
import { missionDir } from '../../template_project/.claude/ukit/runtime/mission/store.mjs';

afterEach(cleanRoots);

const MASTER = [
  'Hãy thêm chức năng xuất CSV cho trang báo cáo và không được làm hỏng các test hiện có.',
  '',
  '1. Cột ngày phải theo định dạng dd/mm/yyyy trong file `src/report.js`.',
  '2. Thêm nút tải về ở đầu bảng cho phiên bản v5.2.39.',
].join('\n');
const ENGLISH = [
  'Add a CSV export to the reports page without breaking existing tests.',
  '',
  '1. The date column must use dd/mm/yyyy in `src/report.js`.',
  '2. Add a download button above the table.',
].join('\n');
const GIT = { head: 'aaaaaaa1', branch: 'main', dirty: false };
const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const journalBytes = (c) => fs.readdirSync(missionDir(c.projectRoot, c.missionId))
  .filter((f) => f.startsWith('journal')).map((f) => fs.readFileSync(path.join(missionDir(c.projectRoot, c.missionId), f), 'utf8')).join('');

async function cycles(c, n, git = GIT) {
  let last;
  for (let i = 0; i < n; i += 1) {
    await writeCheckpoint({ ...c, trigger: 'precompact', git });
    last = await renderRestore({ ...c, git, sessionKey: `post-compact-${i}` });
  }
  return last;
}

describe('w92 original master and English view', () => {
  // V5-17 #163
  // V5-17 #364
  it('storing the English view links it by digest and leaves the journaled original byte-identical', async () => {
    const c = await setup();
    const { prompt } = await feed(c, MASTER);
    const before = journalBytes(c);
    expect(prompt.textSha256).toBe(sha256(MASTER));
    const put = putNormalized({ ...c, sha: prompt.textSha256, english: ENGLISH, source: MASTER });
    expect(put.ok).toBe(true);
    expect(journalBytes(c)).toBe(before);
    expect(raw('P-1', c)).toBe(MASTER);
    const view = getNormalized(c.projectRoot, c.missionId, prompt.textSha256);
    expect(view.sourceSha256).toBe(sha256(raw('P-1', c)));
    expect(view.english).toBe(ENGLISH);
    expect(view.missionId).toBe(c.missionId);
  });

  // V5-17 #176
  // V5-17 #180
  it('a second English view for the same original is refused and the first one is kept', async () => {
    const c = await setup();
    const { prompt } = await feed(c, MASTER);
    putNormalized({ ...c, sha: prompt.textSha256, english: ENGLISH, source: MASTER });
    const again = putNormalized({ ...c, sha: prompt.textSha256, english: 'A different rewrite.', source: MASTER });
    expect(again.ok).toBe(false);
    expect(again.reason).toBe('budget-exhausted');
    expect(again.existing.english).toBe(ENGLISH);
    expect(getNormalized(c.projectRoot, c.missionId, prompt.textSha256).english).toBe(ENGLISH);
  });

  // V5-17 #168
  it('an English view or prompt record carrying another mission identity is never served', async () => {
    const a = await setup('sa');
    const b = await setup('sb');
    const { prompt } = await feed(a, MASTER);
    putNormalized({ ...a, sha: prompt.textSha256, english: ENGLISH, source: MASTER });
    const src = path.join(missionDir(a.projectRoot, a.missionId), 'normalized', `${prompt.textSha256}.json`);
    const dst = path.join(missionDir(b.projectRoot, b.missionId), 'normalized', `${prompt.textSha256}.json`);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    expect(getNormalized(b.projectRoot, b.missionId, prompt.textSha256)).toBeNull();
    expect(getNormalized(a.projectRoot, a.missionId, prompt.textSha256).english).toBe(ENGLISH);
    expect(readPromptText(b.projectRoot, b.missionId, prompt)).toEqual({ text: null, complete: false });
  });

  // V5-17 #244
  it('the derived mapping points at exact source spans and names literals the English view dropped', async () => {
    const { mapping, coverage } = buildMapping(MASTER, ENGLISH);
    expect(mapping.map((m) => m.label)).toEqual([null, '1', '2']);
    for (const m of mapping) {
      const lines = MASTER.split('\n').slice(m.src[0] - 1, m.src[1]).join('\n');
      expect(MASTER.slice(m.srcSpan.start, m.srcSpan.end)).toBe(lines);
    }
    expect(mapping[1].missing).toEqual([]);
    expect(mapping[2].missing).toEqual(['v5.2.39']);
    expect(coverage).toMatchObject({ sourceBlocks: 3, mapped: 3, missingLiterals: 1 });
  });

  // V5-17 #172
  // V5-17 #373
  it('a changed original gets its own digest and is not served the earlier English view', async () => {
    const c = await setup();
    const first = (await feed(c, MASTER)).prompt;
    putNormalized({ ...c, sha: first.textSha256, english: ENGLISH, source: MASTER });
    const edited = MASTER.replace('dd/mm/yyyy', 'yyyy-mm-dd');
    const second = (await feed(c, edited)).prompt;
    expect(second.textSha256).not.toBe(first.textSha256);
    expect(getNormalized(c.projectRoot, c.missionId, second.textSha256)).toBeNull();
    const st = languageState({ projectRoot: c.projectRoot, missionId: c.missionId, prompts: listPrompts(c.projectRoot, c.missionId) });
    expect(st.prompts.map((r) => [r.promptId, r.path])).toEqual([['P-1', 'normalized'], ['P-2', 'short']]);
    expect(st.prompts[1].sha).toBe(second.textSha256);
    expect(st.calls).toBe(1);
  });
});

describe('w92 long original master recovery', () => {
  const LONG = `${'Yêu cầu chi tiết cho báo cáo. '.repeat(1800)}KẾT THÚC`;

  // V5-17 #179
  // V5-17 #380
  it('a long original is recovered whole from its side file and degrades to a marked prefix when the file is damaged', async () => {
    const c = await setup();
    const r = await recordPrompt({ ...c, text: LONG });
    expect(Buffer.byteLength(LONG)).toBeGreaterThan(PROMPT_TEXT_CAP);
    expect(r.prompt.truncated).toBe(true);
    expect(readPromptText(c.projectRoot, c.missionId, 'P-1')).toEqual({ text: LONG, complete: true });
    const side = path.join(missionDir(c.projectRoot, c.missionId), r.prompt.fullRef);
    fs.writeFileSync(side, `${LONG}tampered`);
    const damaged = readPromptText(c.projectRoot, c.missionId, 'P-1');
    expect(damaged.complete).toBe(false);
    expect(LONG.startsWith(damaged.text)).toBe(true);
    fs.rmSync(side);
    expect(readPromptText(c.projectRoot, c.missionId, 'P-1').complete).toBe(false);
    expect(readPromptText(c.projectRoot, c.missionId, 'P-1').text).toBe(damaged.text);
  });
});

describe('w92 restore across compaction', () => {
  // V5-17 #361
  // V5-17 #377
  // V5-17 #369
  it('ten checkpoint and restore cycles keep the same objective, the original text and one normalization call', async () => {
    const c = await setup();
    const { prompt } = await feed(c, MASTER);
    putNormalized({ ...c, sha: prompt.textSha256, english: ENGLISH, source: MASTER });
    const first = await renderRestore({ ...c, git: GIT, sessionKey: 'first' });
    const last = await cycles(c, 10);
    const objective = (t) => t.split('\n').find((l) => l.includes('objective'));
    expect(objective(last.text)).toBe(objective(first.text));
    expect(objective(last.text)).toContain('objective P-1');
    expect(last.text).toContain(`P-1 vi normalized (1 call, normalized/${prompt.textSha256}.json)`);
    expect(last.text).toContain('normalization calls 1');
    expect(raw('P-1', c)).toBe(MASTER);
    expect(last.mismatches).toEqual([]);
  });

  // V5-17 #168
  // V5-17 #172
  it('restore under a moved HEAD or another branch opens with a reconcile line naming both sides', async () => {
    const c = await setup();
    await feed(c, MASTER);
    await writeCheckpoint({ ...c, trigger: 'precompact', git: GIT });
    const same = await renderRestore({ ...c, git: GIT, sessionKey: 'x1' });
    expect(same.text.startsWith('RECONCILE')).toBe(false);
    const moved = await renderRestore({ ...c, git: { head: 'bbbbbbb2', branch: 'release' }, sessionKey: 'x2' });
    expect(moved.text.split('\n')[0]).toContain('RECONCILE BEFORE MUTATING');
    expect(moved.mismatches).toEqual(expect.arrayContaining(['branch changed (main -> release)']));
    expect(moved.mismatches.some((m) => m.startsWith('HEAD moved since checkpoint'))).toBe(true);
  });

  // V5-17 #376
  it('a restore from another project root is flagged as a repository mismatch', async () => {
    const c = await setup();
    await feed(c, MASTER);
    await writeCheckpoint({ ...c, trigger: 'precompact', git: GIT });
    const other = await setup('o');
    const out = await renderRestore({ ...c, git: { ...GIT, repoRoot: other.projectRoot }, sessionKey: 'x3' });
    expect(out.mismatches).toContain('repository root differs from mission repository');
    expect(out.text.startsWith('RECONCILE BEFORE MUTATING:')).toBe(true);
  });
});
