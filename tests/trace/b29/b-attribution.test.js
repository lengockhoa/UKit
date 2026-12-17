// @test-size small
// b29 lane B3 (AT row V5-15:212): scoped in-flight and accepted normalization work stays attributable
// to its original controller and operation — the `ukit mission normalize --reserve` CLI writes a
// per-mission+sha reservation naming the operation (promptId + session) and, when the reserving
// session holds the controller lease, that generation; a controller change never rewrites the
// reservation, the stored result carries the generation recorded at reserve time (not the current
// one), and a session without the lease records no generation (only when relevant). Real mission
// store, journal and controller lease files in a temp project, driven through the real mission CLI.
// 1 case.
import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanRoots, mkRoot, cliAs, missionOf, WORK } from '../b25/_e-helpers.js';
import { getNormalized, reservationOf } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { controllerStatus } from '../../../template_project/.claude/ukit/runtime/mission/controller.mjs';
import { listPrompts } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';

afterEach(() => { cleanRoots(); process.exitCode = 0; });

const VI = 'sửa lỗi exporter trong src/export.js nhé: kết quả xuất ra thiếu cột tổng và ngày, cần sửa hàm ghi csv trong module xuất dữ liệu, kiểm tra lại toàn bộ kết quả với nhiều bộ dữ liệu mẫu khác nhau, đối chiếu với yêu cầu ban đầu của chủ dự án về định dạng file, và mô tả rõ những gì đã sửa, những gì đã kiểm chứng bằng lệnh chạy thử, cùng những phần còn cần chủ dự án xác nhận trước khi đóng tác vụ này, kèm theo danh sách các trường hợp thử nghiệm đã chạy và kết quả quan sát được của từng trường hợp để đối chiếu với mô tả ban đầu của yêu cầu xuất dữ liệu';
const VI2 = 'hoàn thiện báo cáo chuẩn hoá ngôn ngữ cho module xuất dữ liệu: rà soát lại toàn bộ các chuỗi thông báo tiếng Việt trong src/export.js và src/import.js, đối chiếu với bản ghi gốc của chủ dự án, cập nhật bảng đối chiếu thuật ngữ, kiểm chứng bằng chạy thử với nhiều bộ dữ liệu mẫu khác nhau, mô tả rõ những gì đã sửa và những gì đã kiểm chứng, và liệt kê những phần còn cần chủ dự án xác nhận trước khi đóng tác vụ này cùng danh sách trường hợp thử nghiệm đã chạy và kết quả quan sát được của từng trường hợp';

describe('b29 B3: in-flight and accepted normalization work stays attributable to its original controller and operation', () => {
  it('[V5-15-212-attribution] the reservation names operation + lease generation, survives a controller change, the stored result keeps the reserve-time generation, and an unleasable session records no generation', async () => {
    const root = mkRoot();
    const s1 = cliAs(root, 's1');
    expect((await s1('capture', WORK)).out).toContain('prompt captured');
    expect((await s1('capture', VI)).out).toContain('prompt captured');
    expect((await s1('capture', VI2)).out).toContain('prompt captured');
    const mid = missionOf(root);
    const vi = listPrompts(root, mid).find((p) => p.promptId === 'P-2');
    const vi2 = listPrompts(root, mid).find((p) => p.promptId === 'P-3');
    // s1 takes the controller lease (generation g1), then reserves: the reservation is scoped to this
    // mission+sha and names the operation (prompt P-2) and the lease generation that started it.
    expect((await s1('controller', 'acquire')).out).toContain('controller acquire ok (generation 1');
    const gen1 = controllerStatus(root, mid).generation;
    expect(gen1).toBe(1);
    expect((await s1('normalize', '--prompt', 'P-2', '--reserve')).out).toContain('reserved normalization of P-2');
    const intent = reservationOf(root, mid, vi.textSha256);
    expect(String(intent.owner)).toMatch(/^s1-/);
    expect(intent.binding).toEqual({ promptId: 'P-2', sessionKey: 's1', controllerGeneration: 1 });
    // scoped: a reservation exists only for this sha — another prompt has none
    expect(reservationOf(root, mid, vi2.textSha256)).toBeNull();
    // the controller changes (s1 hands the lease back, s2 takes it: generation bumps to 2).
    // The in-flight reservation is NOT rewritten: it still names its original controller generation.
    expect((await s1('controller', 'release')).out).toContain('controller release ok');
    expect((await cliAs(root, 's2')('controller', 'acquire')).out).toContain('controller acquire ok (generation 2');
    expect(controllerStatus(root, mid).generation).toBe(2);
    const afterChange = reservationOf(root, mid, vi.textSha256);
    expect(afterChange.owner).toBe(intent.owner);
    expect(afterChange.binding).toEqual({ promptId: 'P-2', sessionKey: 's1', controllerGeneration: 1 });
    // accepted work: the reserving session stores the result; the record keeps the generation
    // recorded at reserve time (1), NOT the now-current one (2), and names its operation.
    fs.writeFileSync(path.join(root, 'english.md'), 'Fix the exporter in src/export.js: the CSV writer dropped the total and date columns.');
    expect((await s1('normalize', '--prompt', 'P-2', '--file', 'english.md', '--model', 'agent-s1')).out).toContain('English representation stored for P-2');
    const stored = getNormalized(root, mid, vi.textSha256);
    expect(stored).toMatchObject({ promptId: 'P-2', ownerSession: 's1', controllerGeneration: 1 });
    expect(stored.producer).toMatch(/^s1-/);
    // the reservation is cleared by the store, but the attribution stays on the stored record
    expect(reservationOf(root, mid, vi.textSha256)).toBeNull();
    // "when relevant": a session that holds no lease reserves fine but records no generation
    expect((await cliAs(root, 's3')('normalize', '--prompt', 'P-3', '--reserve')).out).toContain('reserved normalization of P-3');
    const unleased = reservationOf(root, mid, vi2.textSha256);
    expect(String(unleased.owner)).toMatch(/^s3-/);
    expect(unleased.binding).toEqual({ promptId: 'P-3', sessionKey: 's3' });
    expect(unleased.binding.controllerGeneration).toBeUndefined();
  });
});
