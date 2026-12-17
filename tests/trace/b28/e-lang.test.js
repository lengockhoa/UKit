// @test-size small
// b28 lane E: the language policy's per-prompt normalization status is explicit and auditable from disk (V5-20:156 —
// "keep clear status for any part of new owner steering that an installed adapter cannot currently observe"): a
// Vietnamese steering prompt shows its exact path (direct/short/required/pending) with 0 calls until a result exists,
// the reservation names its reserving owner, a foreign session can neither take nor release it, release hands the
// election back without touching a stored result, and an English prompt never reserves (0 calls). 1 case.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, WORK } from '../b25/_e-helpers.js';
import { languageState, renderLanguageLine, getNormalized, reservationOf } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

describe('b28 E: the language path of owner steering is explicit, owned and never double-produced', () => {
  it('[e-20-156] a Vietnamese steering prompt starts unreserved with 0 calls, reserving names the owner, a foreign reserve/release is refused, release restores the open state without touching stored results, and English never reserves', async () => {
    const root = mkRoot();
    const cli = cliAs(root, 's1');
    expect((await cli('capture', WORK)).out).toContain('prompt captured');
    const viText = 'sửa lỗi exporter trong src/export.js nhé: kết quả xuất ra thiếu cột tổng và ngày, cần sửa hàm ghi csv trong module xuất dữ liệu, kiểm tra lại toàn bộ kết quả với nhiều bộ dữ liệu mẫu khác nhau, đối chiếu với yêu cầu ban đầu của chủ dự án về định dạng file, và mô tả rõ những gì đã sửa, những gì đã kiểm chứng bằng lệnh chạy thử, cùng những phần còn cần chủ dự án xác nhận trước khi đóng tác vụ này, kèm theo danh sách các trường hợp thử nghiệm đã chạy và kết quả quan sát được của từng trường hợp để đối chiếu với mô tả ban đầu của yêu cầu xuất dữ liệu';
    expect((await cli('capture', viText)).out).toContain('prompt captured');
    const mid = missionOf(root);
    const prompts = listPrompts(root, mid);
    const vi = prompts.find((p) => p.lang === 'vi');
    expect(vi.promptId).toBe('P-2');
    // before any reservation: the exact per-prompt path is readable from disk, with zero normalization calls
    let st = languageState({ projectRoot: root, missionId: mid, prompts });
    expect(st.calls).toBe(0);
    expect(st.prompts.find((r) => r.promptId === 'P-1')).toMatchObject({ lang: 'en', path: 'direct', calls: 0 });
    expect(st.prompts.find((r) => r.promptId === 'P-2')).toMatchObject({ lang: 'vi', calls: 0 });
    expect(['short', 'required']).toContain(st.prompts.find((r) => r.promptId === 'P-2').path);
    expect(st.pending).toContain('P-2');
    // s1 reserves: the state flips to pending and names the reserving owner
    const res = await cli('normalize', '--prompt', 'P-2', '--reserve');
    expect(res.out).toContain('reserved normalization of P-2');
    st = languageState({ projectRoot: root, missionId: mid, prompts });
    expect(st.prompts.find((r) => r.promptId === 'P-2').path).toBe('pending');
    expect(st.calls).toBe(0);
    expect(renderLanguageLine(st)).toContain('P-2 vi pending');
    const intent = reservationOf(root, mid, vi.textSha256);
    expect(String(intent.owner)).toMatch(/^s1-/);
    expect(intent.binding).toMatchObject({ promptId: 'P-2', sessionKey: 's1' });
    // a second worker neither reserves again nor releases the election it does not hold
    const s2 = cliAs(root, 's2');
    const pend = await s2('normalize', '--prompt', 'P-2', '--reserve');
    expect(pend.out).toContain('normalization of P-2 is being produced by another worker');
    expect(pend.out).toContain('do not translate again');
    expect(pend.out).toContain(`Reserved by ${intent.owner}`);
    const frel = await s2('normalize', '--prompt', 'P-2', '--release');
    expect(frel.code).toBe(1);
    expect(frel.out).toContain(`reservation of P-2 is held by ${intent.owner}`);
    expect(reservationOf(root, mid, vi.textSha256).owner).toBe(intent.owner);
    // the holder releases: the election is handed back at once and no stored result exists to touch
    expect((await cli('normalize', '--prompt', 'P-2', '--release')).out).toContain('reservation of P-2 released');
    expect(reservationOf(root, mid, vi.textSha256)).toBeNull();
    expect(getNormalized(root, mid, vi.textSha256)).toBeNull();
    st = languageState({ projectRoot: root, missionId: mid, prompts });
    expect(['short', 'required']).toContain(st.prompts.find((r) => r.promptId === 'P-2').path);
    // an English prompt is used directly: no reservation, no stored record, 0 calls
    const en = await cli('normalize', '--prompt', 'P-1', '--reserve');
    expect(en.out).toContain('no normalization is needed (0 calls)');
    const enRow = st.prompts.find((r) => r.promptId === 'P-1');
    expect(reservationOf(root, mid, enRow.sha)).toBeNull();
    expect(languageState({ projectRoot: root, missionId: mid, prompts }).calls).toBe(0);
  });
});
