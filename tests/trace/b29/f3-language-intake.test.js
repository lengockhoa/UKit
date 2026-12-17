// @test-size small
// b29 lane F3 language intake: supported input and failure semantics of new owner steering are preserved
// (V5-20:149 — user-origin VI steering amends, system-origin records nothing, STOP steering stops), the
// V5-20 normalization boundary keeps its platform/host rules and reuses its stored result exactly once per
// source (V5-01:133 — NFC/NFD host forms, byte-unchanged reuse, changed source re-produces), requirement
// mapping and applicability follow the real `.ukit/storage/config.json` language policy (V5-01:089 — bound
// delivery changes the owner-report contract), and an evidence-derived owner-report copy is rechecked when
// the ledger changes (V5-10:208 — literals/ledger re-evaluated, never blindly reused).
// Cases: 6
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { captureStep } from '../../../template_project/.claude/ukit/runtime/mission/hooks.mjs';
import { detectLanguage, checkOwnerReport, getNormalized, languageInstruction, languageState, requestNormalized, resolveLanguagePolicy } from '../../../template_project/.claude/ukit/runtime/mission/language.mjs';
import { listPrompts, recordPrompt } from '../../../template_project/.claude/ukit/runtime/mission/journal.mjs';
import { isBareAcknowledgement, keepsOwnerStop } from '../../../template_project/.claude/ukit/runtime/mission/plan.mjs';

const dirs = [];
const mkTmp = (p) => { const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), p))); dirs.push(d); return d; };
afterAll(() => { while (dirs.length) fs.rmSync(dirs.pop(), { recursive: true, force: true }); });

const CFG = (root) => path.join(root, '.ukit', 'storage', 'config.json');

const VI_STEERING = 'Bổ sung yêu cầu: bảng báo cáo phải xuất được PDF và ký số trước khi gửi đi cho khách';

describe('b29 F3: owner steering, normalization boundary/reuse, config-driven mapping, owner-report recheck', () => {
  it('[V5-20:149] supported steering input: a user-origin VI steering prompt is recorded in Vietnamese and amends the mission; system-origin steering records nothing usable', async () => {
    const proj = mkTmp('ukit-b29f3-steer-');
    const r1 = await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'Xây trình xuất báo cáo', origin: 'user', engine: 'claude' });
    const steer = await captureStep({ projectRoot: proj, payload: { prompt: VI_STEERING, session_id: 's1' } });
    expect(typeof steer).toBe('string');
    expect(steer).toContain('read the original directly'); // the VI steering is delivered with the preserved input contract
    const prompts = listPrompts(proj, r1.missionId);
    expect(prompts).toHaveLength(2);
    const rec = prompts[1];
    expect(rec).toMatchObject({ lang: 'vi', origin: 'user' });
    expect(rec.text).toContain('PDF');
    // failure semantics: a system-origin steering prompt is journaled as evidence but never steers
    const sys = await captureStep({ projectRoot: proj, payload: { prompt: '[SYSTEM NOTIFICATION] task finished', session_id: 's1', ukit_prompt_origin: 'system' } });
    expect(sys).toBe('');
    const after = listPrompts(proj, r1.missionId);
    expect(after).toHaveLength(3);
    expect(after[2].origin).toBe('system');
    // failure semantics: an empty steering input is refused, never recorded
    expect(await captureStep({ projectRoot: proj, payload: { prompt: '   ', session_id: 's1' } })).toBe('');
    expect(listPrompts(proj, r1.missionId)).toHaveLength(3);
  });

  it('[V5-20:149] failure semantics of owner STOP steering: the STOP stops the goal and names the stop contract, not a continuation', async () => {
    const proj = mkTmp('ukit-b29f3-stopsteer-');
    const r1 = await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: 'Chạy triển khai đi', origin: 'user', engine: 'claude' });
    const note = await captureStep({ projectRoot: proj, payload: { prompt: 'DỪNG LẠI ngay bây giờ', session_id: 's1', ukit_owner_input: 'contains-stop' } });
    expect(note).toContain('[owner STOP]');
    expect(note).toContain('no new work starts');
    const st = languageState({ projectRoot: proj, missionId: r1.missionId, prompts: listPrompts(proj, r1.missionId) });
    expect(st.prompts.filter((p) => p.lang === 'vi')).toHaveLength(2); // both steering prompts stay in the VI intake path
  });

  it('[V5-01:133] the normalization boundary preserves host forms: NFD (macOS) and NFC (Linux) input detect and fold identically', () => {
    const nfc = 'được rồi, làm tiếp đi';
    const nfd = nfc.normalize('NFD');
    expect(nfd).not.toBe(nfc);
    expect(detectLanguage(nfd)).toEqual(detectLanguage(nfc)); // same verdict and score on both host forms
    expect(detectLanguage(nfc).lang).toBe('vi');
    expect(detectLanguage('duoc roi lam tiep di nhung chua xong')).toMatchObject({ lang: 'vi' }); // unaccented VI still detected
    expect(detectLanguage('The build pipeline must pass before release')).toMatchObject({ lang: 'en' });
    expect(isBareAcknowledgement(nfd)).toBe(isBareAcknowledgement(nfc));
    expect(isBareAcknowledgement('Được'.normalize('NFD'))).toBe(true);
    expect(keepsOwnerStop('Trạng thái thế nào rồi?'.normalize('NFD'))).toBe(true); // NFD question keeps the STOP
    expect(keepsOwnerStop('chạy tiếp đi'.normalize('NFD'))).toBe(false);
    // the policy resolver itself is deterministic for the same config on every host
    expect(resolveLanguagePolicy({ language: { operating: 'VI', delivery: 'EN' } })).toEqual({ operating: 'vi', delivery: 'en' });
    expect(resolveLanguagePolicy(null)).toEqual({ operating: 'en', delivery: 'vi' });
  });

  it('[V5-01:133] the stored normalization result is reused exactly: a second request reuses the stored bytes; a changed source produces anew', async () => {
    const proj = mkTmp('ukit-b29f3-norm-');
    const mid = 'M-norm-reuse';
    const shaA = 'a'.repeat(64);
    const shaB = 'b'.repeat(64);
    let produceCalls = 0;
    const produce = async () => { produceCalls += 1; return `English working note ${produceCalls}`; };
    const first = await requestNormalized({ projectRoot: proj, missionId: mid, sha: shaA, produce, source: 'P-1', owner: 'host-one' });
    expect(first).toMatchObject({ status: 'accepted', produced: true });
    expect(produceCalls).toBe(1);
    const stored = path.join(proj, '.ukit', 'storage', 'mission', mid, 'normalized', `${shaA}.json`);
    const bytes = fs.readFileSync(stored, 'utf8');
    const second = await requestNormalized({ projectRoot: proj, missionId: mid, sha: shaA, produce, source: 'P-1', owner: 'host-two' }); // a different host/session
    expect(second).toMatchObject({ status: 'accepted', reused: true });
    expect(produceCalls).toBe(1); // no second production
    expect(fs.readFileSync(stored, 'utf8')).toBe(bytes); // the stored result is byte-unchanged across the reuse
    expect(getNormalized(proj, mid, shaA).record?.english ?? getNormalized(proj, mid, shaA).english).toContain('English working note');
    const other = await requestNormalized({ projectRoot: proj, missionId: mid, sha: shaB, produce, source: 'P-2', owner: 'host-one' });
    expect(other.status).toBe('accepted');
    expect(produceCalls).toBe(2); // a different source sha is new content and is produced once
    // isolation: another mission never serves this mission's stored record
    expect(getNormalized(proj, 'M-other', shaA)).toBeNull();
    expect(await requestNormalized({ projectRoot: proj, missionId: mid, sha: 'short', produce, source: 'P-3' })).toMatchObject({ status: 'refused', reason: 'bad-sha' });
  });

  it('[V5-01:089] requirement mapping and applicability follow the real config.json language policy: a bound en delivery changes the owner-report contract; restoring config restores vi', async () => {
    const proj = mkTmp('ukit-b29f3-cfg-');
    fs.mkdirSync(path.join(proj, '.ukit', 'storage'), { recursive: true });
    fs.writeFileSync(CFG(proj), JSON.stringify({ mission: { enabled: true }, language: { delivery: 'en', operating: 'en' } }));
    const r1 = await recordPrompt({ projectRoot: proj, sessionKey: 's1', text: VI_STEERING, origin: 'user', engine: 'claude' });
    const steer = await captureStep({ projectRoot: proj, payload: { prompt: 'Ghi nhận yêu cầu PDF', session_id: 's1' } });
    expect(steer).not.toContain('Final report to owner: Vietnamese'); // en delivery: the VI final-report contract is not applied
    const st = languageState({ projectRoot: proj, missionId: r1.missionId, prompts: listPrompts(proj, r1.missionId) });
    expect(st.binding).toMatchObject({ delivery: 'en', bound: true }); // the config policy was bound to this mission
    // applicability: the owner-report contract follows the bound delivery, not the prompt language —
    // under en delivery the VI sections are not demanded (an English report passes, the same report under vi fails)
    const enReport = 'Done: PDF export. Verified: file opens. Remaining: signing.';
    expect(checkOwnerReport({ reply: enReport, delivery: 'en', requiredLiterals: [] }).ok).toBe(true);
    expect(checkOwnerReport({ reply: enReport, delivery: 'vi', requiredLiterals: [] }).ok).toBe(false);
    expect(checkOwnerReport({ reply: enReport, delivery: 'vi', requiredLiterals: [] }).findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'missing-section' }), expect.objectContaining({ code: 'wrong-language' })]));
    expect(languageInstruction({ lang: 'vi', delivery: 'en', promptId: 'P-9' })).not.toContain('Final report to owner'); // en delivery: the VI final-report contract is not applied
    expect(languageInstruction({ lang: 'vi', delivery: 'vi', promptId: 'P-9' })).toContain('Final report to owner: Vietnamese');
    expect(languageInstruction({ lang: 'vi', delivery: 'vi', promptId: 'P-9' })).toContain('Vietnamese');
  });

  it('[V5-10:208] the stored owner report is rechecked when the evidence-derived ledger changes: required literals and candidate evidence re-evaluate per call', async () => {
    const proj = mkTmp('ukit-b29f3-report-');
    const mid = 'M-report-recheck';
    const storedReport = 'Đã làm: xuất PDF. Đã kiểm chứng: chưa có. Cần làm thêm: ký số.';
    const base = checkOwnerReport({ reply: storedReport, delivery: 'vi', requiredLiterals: ['PDF'], closure: { requirements: { satisfied: 2, total: 2 }, verdict: 'closable', status: 'done' }, releases: [] });
    expect(base.ok).toBe(true); // the stored copy passed against the ledger as it was
    // the evidence ledger changed (a new required literal from the candidate evidence): the SAME stored copy is rechecked and now fails
    const withLiteral = checkOwnerReport({ reply: storedReport, delivery: 'vi', requiredLiterals: ['PDF', 'ky-so-2024'], closure: { requirements: { satisfied: 2, total: 2 }, verdict: 'closable', status: 'done' }, releases: [] });
    expect(withLiteral.ok).toBe(false);
    expect(withLiteral.findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'literal-altered', detail: 'ky-so-2024' })]));
    // the closure ledger changed (1 of 2 verified): the stored copy's count claim is re-checked against the new ledger
    const countChanged = checkOwnerReport({ reply: `${storedReport} Đã đạt 2/2 yêu cầu`, delivery: 'vi', requiredLiterals: [], closure: { requirements: { satisfied: 1, total: 2 }, verdict: 'closable', status: 'partial' }, releases: [] });
    expect(countChanged.findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'count-mismatch', detail: 'report 2/2, ledger 1/2' })]));
    // an owner release claim without a recorded verified release is refused; recording it (owner outcome) re-admits the same copy
    const releaseCopy = 'Đã làm: đã publish 1.2.3 lên npm. Đã kiểm chứng: đầy đủ. Cần làm thêm: không.';
    expect(checkOwnerReport({ reply: releaseCopy, delivery: 'vi', requiredLiterals: [], releases: [] }).ok).toBe(false);
    expect(checkOwnerReport({ reply: releaseCopy, delivery: 'vi', requiredLiterals: [], releases: [{ version: '1.2.3', verifiedRef: 'receipt:pp-1' }] }).ok).toBe(true);
    // an open ledger keeps the remaining-items contract for the stored copy
    const openLedger = checkOwnerReport({ reply: `${storedReport}\nCần làm thêm: không có việc gì cần làm thêm`, delivery: 'vi', requiredLiterals: [], closure: { requirements: { satisfied: 1, total: 2 }, verdict: 'not-closable', status: 'open', items: [{ id: 'R-1' }] }, releases: [] });
    expect(openLedger.findings).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'open-items-hidden' })]));
  });
});
