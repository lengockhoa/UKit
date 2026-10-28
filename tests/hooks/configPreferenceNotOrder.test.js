import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadHookClassifier } from '../helpers/hookClassifier.mjs';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';

// Field evidence (2026-10-22): an audit prompt that said "Ưu tiên configuration change" (a preference) and
// "Nếu chỉ cần configuration change:" (a conditional future branch) was classified CONFIGURATION/external, so the
// Stop gate demanded operation-verification for a config edit nobody ordered. A follow-up prompt that listed what
// an authorization does NOT allow as bullets ("không cho phép: - restart ...") and described negative-control test
// cases was classified MIXED/service-runtime. Preference, conditional, prohibition-list and test-case text name
// operations; they do not order them.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const fixture = (name) => fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', name), 'utf8');
const { classifyTaskSemantics: classifyHook } = loadHookClassifier();
const PILOT_PREFLIGHT = fixture('pilot-model-config-preflight-prompt.txt');

const AUDIT = fixture('concurrency-audit-config-preference-prompt.txt');
const BOUNDARY = fixture('authorization-boundary-bullets-prompt.txt');
const COPIES = [['src', classifySrc], ['installed', classifyInstalled], ['hook', classifyHook]];

describe.each(COPIES)('%s classifier: preference / conditional / prohibition-list text is not an order', (_n, classify) => {
  it('real audit prompt (config preference + conditional branch) is not CONFIGURATION', () => {
    const r = classify({ promptText: AUDIT });
    expect(r.taskKind).not.toBe('CONFIGURATION');
    expect(r.configurationScope).toBeUndefined();
    expect(r.operationGoal).toBeUndefined();
  });

  it('authorization boundary bullets + negative-control description alone order no operation', () => {
    // The captured prompt also explicitly orders Push/tag in section 5. Keep that real
    // release instruction out of this negative control, without changing the fixture.
    const r = classify({ promptText: BOUNDARY.split('5. Release')[0] });
    expect(r.operationGoal).toBeUndefined();
    expect(['MIXED', 'OPERATIONAL', 'CONFIGURATION']).not.toContain(r.taskKind);
  });

  it('the full captured follow-up keeps its real source-fix and Push/tag order', () => {
    const r = classify({ promptText: BOUNDARY });
    expect(r.taskKind).toBe('MIXED');
    expect(r.operationGoal).toMatchObject({ domain: 'git-integrity', requiredTargets: ['push'] });
  });

  it.each([
    'READ-ONLY audit. No commit, release, publish, CI. Report only.',
    'READ-ONLY audit. No commit, release, npm publish, CI. Report only.',
  ])('a prohibited publication list cannot leave a bare publish tail: %s', (promptText) => {
    expect(classify({ promptText }).taskKind).toBe('READ_ONLY');
  });

  it('a later real commit/push order survives a publication prohibition list', () => {
    const r = classify({ promptText: 'READ-ONLY audit first. No commit, release, publish during the audit. Then commit the verified changes and push origin main.' });
    expect(r.taskKind).toBe('OPERATIONAL');
    expect(r.operationGoal.requiredTargets).toEqual(expect.arrayContaining(['commit', 'push']));
  });

  it.each([
    'Audit the limits. Prefer a configuration change over a code patch.',
    'Audit the limits.\nNếu chỉ cần configuration change:\n- Đưa cấu hình chính xác và rollback.',
    '7. Ưu tiên configuration change; chỉ patch code khi có evidence cần thiết.',
    'Audit the setup.\nAuthorization does not allow:\n- Restart the production service.\n- Deploy to production.\n- Change the global config.',
    'Audit the setup.\nAuthorization không cho phép:\n- Chỉnh sửa/restart phiên đang chạy.\n- Tự thay đổi global config.',
  ])('equivalent variant is not an order: %j', (promptText) => {
    const r = classify({ promptText });
    expect(r.taskKind).not.toBe('CONFIGURATION');
    expect(r.taskKind).not.toBe('MIXED');
    expect(r.taskKind).not.toBe('OPERATIONAL');
    expect(r.operationGoal).toBeUndefined();
  });

  // Negative controls: genuine orders keep their verification obligations.
  it.each([
    ['Change the config to enable dark mode.', 'CONFIGURATION'],
    ['Please set the configuration timeout to 30 in the server settings.', 'CONFIGURATION'],
    ['Cập nhật cấu hình bật chế độ tối cho dịch vụ.', 'CONFIGURATION'],
    ['Restart the api service.', 'OPERATIONAL'],
    ['Deploy to production.', 'OPERATIONAL'],
  ])('genuine order keeps its contract: %j', (promptText, kind) => {
    expect(classify({ promptText }).taskKind).toBe(kind);
  });

  it('a config order listed after an unrelated prohibition header still blocks', () => {
    const r = classify({ promptText: 'Do not touch the database.\nChange the config to enable dark mode.' });
    expect(r.taskKind).toBe('CONFIGURATION');
  });

  it('a prohibition list does not swallow a genuine order that follows it', () => {
    const r = classify({ promptText: 'Prohibited actions:\n- Deploy to production.\n\nRestart the api service.' });
    expect(r.taskKind).toBe('OPERATIONAL');
  });

  it.each([
    ['Restart the service now. Not allowed:\n- force push', 'OPERATIONAL'],
    ['Fix the bug in src/a.js and restart the service. Prohibited actions:\n- delete db', 'MIXED'],
    ['Prohibited actions:\n- delete db\n\nRestart the service now', 'OPERATIONAL'],
  ])('an order sharing a line with a prohibition header survives: %j', (promptText, kind) => {
    expect(classify({ promptText }).taskKind).toBe(kind);
  });

  it('mixed task with real implementation is still implemented and verified', () => {
    const r = classify({ promptText: 'Prefer a configuration change.\nFix the scheduler bug in src/scheduler.js and add a regression test.' });
    expect(r.taskKind).toBe('CODE_IMPLEMENTATION');
  });

  it('mixed implementation + real restart order stays MIXED', () => {
    const r = classify({ promptText: 'Fix the bug in src/server.js and restart the api service.' });
    expect(r.taskKind).toBe('MIXED');
  });
});

describe.each(COPIES)('%s classifier: Vietnamese comparison is not a config mutation', (_n, classify) => {
  it('original pilot preflight prompt retains implementation rather than a false external config obligation', () => {
    const r = classify({ promptText: PILOT_PREFLIGHT });
    expect(r.taskKind).toBe('CODE_IMPLEMENTATION');
    expect(r.configurationScope).toBeUndefined();
    expect(r.operationGoal).toBeUndefined();
  });
  it.each([
    'Đối chiếu cấu hình đang hoạt động',
    'Hãy đối chiếu config hiện tại với spec.',
    'Đối chiếu configuration trước khi chạy.',
  ])('comparison alone is not a config order: %s', (promptText) => {
    expect(classify({ promptText }).taskKind).not.toBe('CONFIGURATION');
  });
  it.each([
    'Đổi cấu hình sang dark mode.',
    'Đối chiếu config rồi đổi config sang dark mode.',
    'Đối chiếu cấu hình. Change the global config to dark mode.',
    'Change the global config. Do not change BAGuide defaults.',
  ])('genuine mutation retains external verification even alongside comparison/prohibition: %s', (promptText) => {
    const r = classify({ promptText });
    expect(r.taskKind).toBe('CONFIGURATION');
    expect(r.configurationScope).toBe('external');
  });
});

describe.each(COPIES)('%s classifier: a Vietnamese status line about a config is not a config order', (_n, classify) => {
  it('real BAGuide-reply prompt ("OMP version/config ... vẫn unknown") is not CONFIGURATION', () => {
    const r = classify({ promptText: fixture('baguide-reply-config-unknown-report-prompt.txt') });
    expect(r.taskKind).not.toBe('CONFIGURATION');
    expect(r.configurationScope).toBeUndefined();
  });
  it.each(['OMP version/config đã load lúc bắt đầu vẫn unknown.', 'Bắt đầu từ config hiện tại, tắt cả các dòng log'])(
    'bat/tat as part of "bắt đầu"/"tất cả" is not a toggle verb: %s', (promptText) => {
      expect(classify({ promptText }).taskKind).not.toBe('CONFIGURATION');
    });
  it.each(['Bật config strict mode', 'Tắt config cache'])('a real Vietnamese toggle order stays CONFIGURATION: %s', (promptText) => {
    expect(classify({ promptText }).taskKind).toBe('CONFIGURATION');
  });
});
