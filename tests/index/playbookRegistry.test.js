import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import os from 'node:os';

// C84 TASK-007 (BL-009): the playbook registry scans project .ukit/playbooks >
// ~/.ukit/playbooks > packaged builtin dir, parses `id:` + `lanes:` frontmatter,
// and resolves playbookId through the ARCH §Routing Decision Table.
// Unknown/malformed/missing degrade to playbookId: null with a logged reason —
// routing never blocks on playbook resolution.

import {
  loadRegistry,
  resolvePlaybookId,
  resolvePlaybookRoute,
  PLAYBOOK_ROUTING_TABLE,
  PLAYBOOK_ID_ALIASES,
  SUB_PLAYBOOK_WORKGROUP,
} from '../../src/index/playbookRegistry.js';

let tmpDir;
let homeDir;
let projectRoot;
let builtinDir;
let userPlaybooksDir;
let projectPlaybooksDir;
let builtinPlaybooksDir;

async function writePlaybook(dir, name, content) {
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, name), content, 'utf8');
}

const VALID_FRONTMATTER = (id, lanes) => `---\nid: ${id}\nlanes: ${lanes}\n---\n`;

beforeEach(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ukit-playbook-registry-'));
  homeDir = path.join(tmpDir, 'home');
  projectRoot = path.join(tmpDir, 'project');
  builtinDir = path.join(tmpDir, 'builtin');
  userPlaybooksDir = path.join(homeDir, '.ukit', 'playbooks');
  projectPlaybooksDir = path.join(projectRoot, '.ukit', 'playbooks');
  builtinPlaybooksDir = builtinDir;
});

afterEach(async () => {
  await fs.rm(tmpDir, { recursive: true, force: true });
});

describe('routing decision table', () => {
  it('ships all 16 ARCH rows (15 work groups + the handoff-cycle escape row)', () => {
    expect(PLAYBOOK_ROUTING_TABLE).toHaveLength(16);
    const groups = PLAYBOOK_ROUTING_TABLE.map((row) => row.workGroup);
    for (const expected of [
      'small-feature', 'feature-implementation', 'bug-fix', 'investigation',
      'runtime-forensics', 'refactor', 'performance', 'architecture-decision',
      'prototype', 'migration', 'verification', 'skill-evaluation',
      'session-pickup', 'autonomous-run', 'release', 'handoff-cycle',
    ]) {
      expect(groups).toContain(expected);
    }
  });

  it('keeps issue-implementation as a reverse alias of canonical feature-implementation (BL-020)', async () => {
    expect(PLAYBOOK_ID_ALIASES['issue-implementation']).toBe('feature-implementation');

    // A user-dir install seeded under the old filename still registers — its
    // record id is `issue-implementation` and its workGroup follows the alias.
    await writePlaybook(userPlaybooksDir, 'issue-implementation.md',
      `${VALID_FRONTMATTER('issue-implementation', '[local-build, shared-edit, map-impact]')}old-body\n`);
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const record = records.find((r) => r.playbookId === 'issue-implementation');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.workGroup).toBe('feature-implementation');
  });

  it('FR-010: routing-table lanes match the ARCH taxonomy verbatim', () => {
    const lanesFor = (playbookId) =>
      PLAYBOOK_ROUTING_TABLE.find((row) => row.playbookId === playbookId)?.lanes;
    expect(lanesFor('feature-implementation')).toEqual(['local-build', 'shared-edit', 'map-impact']);
    expect(lanesFor('refactor')).toEqual(['shared-edit', 'map-impact']);
    expect(lanesFor('performance')).toEqual(['local-build', 'find-cause']);
    expect(lanesFor('skill-evaluation')).toEqual(['local-build', 'review-release']);
    expect(lanesFor('session-pickup')).toEqual(['local-fix', 'local-build']);
    expect(lanesFor('verification')).toEqual(['local-fix', 'review-release']);
    expect(lanesFor('runtime-forensics')).toEqual(['find-cause']);
    // C87 FR-009: rows 8/10/14 aligned to ARCH verbatim.
    expect(lanesFor('architecture-decision')).toEqual(['map-impact', 'shared-edit']);
    expect(lanesFor('migration')).toEqual(['shared-edit', 'map-impact']);
    expect(lanesFor('autonomous-run')).toEqual(['shared-edit', 'map-impact']);
    expect(lanesFor('release')).toEqual(['review-release']);
  });
});

describe('loadRegistry', () => {
  it('resolve order: project > user > builtin on playbookId collisions', async () => {
    await writePlaybook(builtinPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}builtin body\n`);
    await writePlaybook(userPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}user body\n`);
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const bugFix = records.find((r) => r.playbookId === 'bug-fix');
    expect(bugFix.source).toBe('user');
    expect(bugFix.frontmatterValid).toBe(true);
    expect(bugFix.lanes).toEqual(['find-cause']);

    await writePlaybook(projectPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}project body\n`);
    const records2 = await loadRegistry({ projectRoot, homeDir, builtinDir });
    expect(records2.find((r) => r.playbookId === 'bug-fix').source).toBe('project');
  });

  it('malformed files are skipped with a reason, valid siblings still load', async () => {
    await writePlaybook(userPlaybooksDir, 'unterminated.md', '---\nid: x\nno closing fence\n');
    await writePlaybook(userPlaybooksDir, 'no-id.md', `${VALID_FRONTMATTER('', '[]')}body\n`);
    await writePlaybook(userPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}ok body\n`);

    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const invalid = records.filter((r) => r.frontmatterValid === false);
    expect(invalid.length).toBe(2);
    expect(invalid.every((r) => typeof r.reason === 'string' && r.reason.length > 0)).toBe(true);
    expect(invalid.map((r) => path.basename(r.file)).sort()).toEqual(['no-id.md', 'unterminated.md']);
    expect(records.find((r) => r.playbookId === 'bug-fix').frontmatterValid).toBe(true);
  });

  it('missing dirs yield an empty registry without throwing', async () => {
    const records = await loadRegistry({
      projectRoot: path.join(tmpDir, 'no-project'),
      homeDir: path.join(tmpDir, 'no-home'),
      builtinDir: path.join(tmpDir, 'no-builtin'),
    });
    expect(records).toEqual([]);
  });
});

describe('resolvePlaybookId — degrade paths', () => {
  it('non-playbook prompts resolve playbookId: null with a logged reason', async () => {
    for (const promptText of ['summarize this repo', 'push to git']) {
      const resolution = await resolvePlaybookId({
        promptText,
        executionMode: 'informational',
        escalationTriggers: [],
        projectRoot,
        homeDir,
        builtinDir,
      });
      expect(resolution.playbookId, promptText).toBeNull();
      expect(resolution.reason, promptText).toBe('no-route-match');
    }
  });

  it('routed id whose playbook file was never registered degrades to null', async () => {
    // runtime-forensics ships no playbook file this cycle — the table row
    // matches, the registry misses, and the route degrades (ARCH §Failure
    // Modes: degrade + reason, never block).
    const resolution = await resolvePlaybookId({
      promptText: 'the app hangs sometimes after ~10 minutes',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('runtime-forensics');
    expect(resolution.reason).toBe('playbook-missing');
  });

  it('routed id whose file was deleted after registration degrades — never throws', async () => {
    await writePlaybook(builtinPlaybooksDir, 'investigation.md',
      `${VALID_FRONTMATTER('investigation', '[find-cause, map-impact]')}body\n`);
    const first = await resolvePlaybookId({
      promptText: 'how does the router pick a lane',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(first.playbookId).toBe('investigation');

    await fs.rm(path.join(builtinPlaybooksDir, 'investigation.md'));
    const second = await resolvePlaybookId({
      promptText: 'how does the router pick a lane',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(second.playbookId).toBeNull();
    expect(second.workGroup).toBe('investigation');
    expect(second.reason).toBe('playbook-missing');
  });

  it('project-tier malformed file is skipped — route falls back to mode-only', async () => {
    await writePlaybook(projectPlaybooksDir, 'investigation.md',
      '---\nid: investigation\nunterminated frontmatter never closes\n');
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    expect(records.some((r) => r.file.endsWith('investigation.md') && r.frontmatterValid === false))
      .toBe(true);

    const resolution = await resolvePlaybookId({
      promptText: 'how does the router pick a lane',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.reason).toBe('playbook-missing');
  });

  it('an unresolved tie degrades to null + reason instead of guessing', async () => {
    // Create-verb trigger plus a data-move discriminator ⇒ small-feature and
    // migration both match; the resolver refuses to guess. ('create a table
    // migration' used to be the tie fixture — the SQL-schema yield added to
    // the small-feature discriminator resolves it to migration now, so the
    // tie pin moved to a prompt without schema vocabulary.)
    const resolution = await resolvePlaybookId({
      promptText: 'create a database migration',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.reason).toBe('ambiguous-route');
  });

  it('a create ask with SQL schema vocabulary resolves migration, not the small fast path', async () => {
    // The small-feature fast path yields on sqlSchemaChange (same escape as
    // its !s.escalated guard) — schema work never routes small-feature. In
    // this degrade-path block the migration.md file is not registered, so the
    // row degrades with the work group named (never a small-feature claim).
    const resolution = await resolvePlaybookId({
      promptText: 'create a table migration',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot,
      homeDir,
      builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('migration');
    expect(resolution.reason).toBe('playbook-missing');
  });
});

describe('resolvePlaybookId — registered groups', () => {
  beforeEach(async () => {
    await writePlaybook(builtinPlaybooksDir, 'bug-fix.md',
      `${VALID_FRONTMATTER('bug-fix', '[find-cause]')}bug body\n`);
    await writePlaybook(builtinPlaybooksDir, 'feature-implementation.md',
      `${VALID_FRONTMATTER('feature-implementation', '[local-build, shared-edit, map-impact]')}impl body\n`);
    await writePlaybook(builtinPlaybooksDir, 'investigation.md',
      `${VALID_FRONTMATTER('investigation', '[find-cause, map-impact]')}inv body\n`);
    await writePlaybook(userPlaybooksDir, 'small-feature.md',
      `${VALID_FRONTMATTER('small-feature', '[local-fix, local-build]')}sf body\n`);
  });

  it('confusable pair 4: "why does Save fail" → investigation, "fix Save" → bug-fix', async () => {
    const investigation = await resolvePlaybookId({
      promptText: 'why does Save fail',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(investigation.playbookId).toBe('investigation');
    expect(investigation.workGroup).toBe('investigation');
    expect(investigation.lane).toBe('find-cause');

    const bugFix = await resolvePlaybookId({
      promptText: 'fix the Save button',
      executionMode: 'find-cause',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(bugFix.playbookId).toBe('bug-fix');
    expect(bugFix.workGroup).toBe('bug-fix');
    expect(bugFix.lane).toBe('find-cause');
  });

  it('confusable pair 1: "create a login form" → small-feature, OAuth contract → feature-implementation', async () => {
    const small = await resolvePlaybookId({
      promptText: 'create a login form',
      executionMode: 'local-fix',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(small.playbookId).toBe('small-feature');
    expect(small.workGroup).toBe('small-feature');

    const feature = await resolvePlaybookId({
      promptText: 'implement OAuth login flow',
      executionMode: 'local-build',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(feature.playbookId).toBe('feature-implementation');
    expect(feature.workGroup).toBe('feature-implementation');
  });

  it('user-dir issue-implementation.md still resolves feature-implementation via the reverse alias (BL-020)', async () => {
    // Old-name seed from a pre-rename install: the canonical row matches, the
    // registry carries only the old file, and the alias bridges them without a
    // playbook-missing degrade. (A builtin dir without the canonical file —
    // otherwise the direct feature-implementation record legitimately wins.)
    const emptyBuiltinDir = path.join(tmpDir, 'builtin-empty');
    await writePlaybook(userPlaybooksDir, 'issue-implementation.md',
      `${VALID_FRONTMATTER('issue-implementation', '[local-build, shared-edit, map-impact]')}old-body\n`);
    const resolution = await resolvePlaybookId({
      promptText: 'add a reset-all-user-data button to settings',
      executionMode: 'local-build',
      escalationTriggers: ['destructive-action'],
      projectRoot, homeDir, builtinDir: emptyBuiltinDir,
    });
    expect(resolution.playbookId).toBe('feature-implementation');
    expect(resolution.workGroup).toBe('feature-implementation');
    expect(resolution.source).toBe('user');
    expect(path.basename(resolution.file)).toBe('issue-implementation.md');
    expect(resolution.reason ?? null).not.toBe('playbook-missing');
  });

  it('the handoff-cycle row resolves a workGroup, never a playbookId', async () => {
    const resolution = await resolvePlaybookId({
      promptText: 'execute the handoff pipeline for this multi-task cycle',
      executionMode: 'shared-edit',
      escalationTriggers: [],
      projectRoot, homeDir, builtinDir,
    });
    expect(resolution.playbookId).toBeNull();
    expect(resolution.workGroup).toBe('handoff-cycle');
  });
});

describe('SUB_PLAYBOOK_WORKGROUP (C88 FR-009)', () => {
  it('the frozen map names all eight sub-playbooks and their host work-groups', () => {
    expect(Object.isFrozen(SUB_PLAYBOOK_WORKGROUP)).toBe(true);
    expect(SUB_PLAYBOOK_WORKGROUP).toEqual({
      hillclimb: 'performance',
      babysit: 'release',
      shipping: 'release',
      orchestrate: 'autonomous-run',
      'autopilot-full': 'release',
      'autopilot-stack': 'release',
      'worktree-cleanup': 'session-pickup',
      'open-pr': 'release',
    });
  });

  it('a user-dir sub-playbook record resolves its host workGroup through the map', async () => {
    await writePlaybook(userPlaybooksDir, 'open-pr.md',
      `${VALID_FRONTMATTER('open-pr', '[review-release]')}body\n`);
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const record = records.find((r) => r.playbookId === 'open-pr');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.workGroup).toBe('release');
  });

  it('unmapped ids still resolve workGroup: null — the map never claims a non-sub-playbook', async () => {
    await writePlaybook(userPlaybooksDir, 'totally-custom.md',
      `${VALID_FRONTMATTER('totally-custom', '[local-fix]')}body\n`);
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const record = records.find((r) => r.playbookId === 'totally-custom');
    expect(record).toBeTruthy();
    expect(record.workGroup).toBeNull();
  });
});

describe('C91-018 (W3-PB1/PB2): frontmatter robustness + async hook path', () => {
  it('case 5 (payload): CRLF frontmatter registers instead of being flagged malformed', async () => {
    const crlf = '---\r\nid: bug-fix\r\nlanes: [find-cause]\r\n---\r\nwindows-authored body\r\n';
    await writePlaybook(userPlaybooksDir, 'bug-fix.md', crlf);
    const records = await loadRegistry({ projectRoot, homeDir, builtinDir });
    const record = records.find((r) => r.playbookId === 'bug-fix');
    expect(record).toBeTruthy();
    expect(record.frontmatterValid).toBe(true);
    expect(record.lanes).toEqual(['find-cause']);
    expect(record.workGroup).toBe('bug-fix');
  });

  it('case 2 (regression): route resolution never calls sync readdirSync — async scan only', async () => {
    // Seed a resumable run record so the session-pickup discriminator has to
    // scan .ukit/storage/runs — a sync readdirSync there would block the hook
    // event loop (W3-PB2).
    const runsDir = path.join(projectRoot, '.ukit', 'storage', 'runs');
    await fs.mkdir(runsDir, { recursive: true });
    await fs.writeFile(path.join(runsDir, 'run-1.json'), '{"taskId":"T-1"}\n', 'utf8');
    await writePlaybook(builtinPlaybooksDir, 'session-pickup.md',
      `${VALID_FRONTMATTER('session-pickup', '[local-fix, local-build]')}resume body\n`);

    const spy = vi.spyOn(fsSync, 'readdirSync');
    try {
      const resolution = await resolvePlaybookId({
        promptText: 'làm tiếp',
        executionMode: 'local-fix',
        escalationTriggers: [],
        projectRoot,
        homeDir,
        builtinDir,
      });
      expect(resolution.playbookId).toBe('session-pickup');
      expect(resolution.workGroup).toBe('session-pickup');
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('standing owner policy about bugs does not mint the bug-fix playbook', () => {
  const route = (promptText) => resolvePlaybookRoute({
    promptText, executionMode: 'find-cause', intentMode: 'debug-specific',
    projectRoot: '/nonexistent-ukit-root', homeDir: '/nonexistent-ukit-home',
  });

  it.each([
    ['P1 (owner, verbatim)', 'LUÔN NHỚ. Có bug là phải fix ngay lập tức. Fix trên ukit không phải chỉ để pass thôi đâu. Ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác. NO BUG luôn là tiêu chí của tôi'],
    ['P2 (owner, verbatim)', 'quan điểm của tôi lần chạy này vẫn là phải fix triệt để. có bug là phải fix và phải tận root cáue để không tái hiện bug nữa'],
    ['English policy', 'Always remember: any bug must be fixed immediately, at its root cause.'],
  ])('releases %s', async (_label, prompt) => {
    expect((await route(prompt)).playbookId).not.toBe('bug-fix');
  });

  it.each([
    'có bug ở login, fix ngay',
    'Luôn nhớ: có bug ở login thì fix ngay',
    'thấy bug thì phải fix nhé',
    'fix bug này',
    'luôn nhớ fix lỗi trong skill-router.sh',
    'from now on fix the crash in parser.js',
    'Luôn nhớ. Có bug là phải fix. Login đang bị lỗi 500',
    'Luôn nhớ: có bug là phải fix. Bug ở login chưa fix',
    'tôi vẫn đang chờ fix bug',
    'Luôn nhớ: fix bug trong checkout',
    'from now on, fix the failing test',
    'luôn nhớ có bug là fix, và chạy yarn test',
    'always remember to fix the bug in the login flow',
    'Luôn nhớ: bug thì phải fix. Fix lỗi này đi',
  ])('keeps the bug-fix playbook for a real order: %s', async (prompt) => {
    expect((await route(prompt)).playbookId).toBe('bug-fix');
  });
});

const SP_UNACCENTED_POSITIVE = [
  'LUON NHO. Co bug la phai fix ngay lap tuc. Fix tren ukit khong phai chi de pass thoi dau. Ukit la san pham toi su dung ho tro rat nhieu san pham khac. NO BUG luon la tieu chi cua toi',
  'quan diem cua toi lan chay nay van la phai fix triet de. co bug la phai fix va phai tan root caue de khong tai hien bug nua',
];
const SP_ORDERS_NEGATIVE = [
  'Luôn nhớ: có bug là phải fix, fix cái login đi',
  'Nguyên tắc: có bug là phải fix. Trang thanh toán không chạy được',
  'Always remember no bug. Fix checkout',
  'Luon nho: co bug la phai fix, fix cai login di',
  'Nguyen tac: co bug la phai fix. Trang thanh toan khong chay duoc',
  'Luôn nhớ có bug là phải fix, fix phần thanh toán',
  'Luôn nhớ có bug là phải fix. Màn hình đăng nhập bị đơ',
  'Luôn nhớ có bug là phải fix. Fix Alice giúp tôi',
  'Fix checkout. Luôn nhớ có bug là phải fix',
  'Fix cái login đi, luôn nhớ có bug là phải fix',
  'Luôn nhớ có bug là phải fix nên fix trang chủ',
  'Luôn nhớ có bug là phải fix và sửa trang chủ',
  'Luôn nhớ có bug là phải fix rồi sửa form đăng ký',
  'Always remember any bug must be fixed. Fix the payment page',
  'From now on any bug gets fixed, so fix the signup form',
  'Always remember no bug, and fix checkout',
  'As a rule bugs get fixed. Checkout crashes',
  'Luôn nhớ có bug là phải fix. Ukit làm mọi thứ chậm',
  'Luôn nhớ có bug là phải sửa lỗi đăng nhập',
  'Luôn nhớ có lỗi là phải fix. Xử lý lỗi thanh toán',
  'Từ giờ có bug là phải fix. Kiểm tra giúp tôi còn lỗi nào chưa fix không',
  'Always remember any bug must be fixed. Is the checkout fixed?',
];
describe('standing policy recogniser (closed whitelist)', () => {
  it.each(SP_UNACCENTED_POSITIVE)('releases unaccented policy: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(true);
  });
  it.each(SP_ORDERS_NEGATIVE)('never releases an order: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(false);
  });
  it('registry keeps bug-fix for orders A, B, C', async () => {
    for (const prompt of SP_ORDERS_NEGATIVE.slice(0, 3)) {
      const r = await resolvePlaybookRoute({
        promptText: prompt, executionMode: 'find-cause', intentMode: 'debug-specific',
        projectRoot: '/nonexistent-ukit-root', homeDir: '/nonexistent-ukit-home',
      });
      expect(r.playbookId, prompt).toBe('bug-fix');
    }
  });
});

const SP_FOLD = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
const SP_REVIEW_NEGATIVE = [
  'Luôn nhớ có bug là phải fix ngay. UKit có bug.',
  'Luôn nhớ: có lỗi là phải sửa ngay. Vẫn có lỗi.',
  'Từ giờ có lỗi là phải sửa ngay, lần này có lỗi',
  'Luôn nhớ: gặp lỗi là phải sửa ngay. Tôi gặp lỗi.',
  'always remember: any bug must be fixed immediately. fix it now',
  'always remember: any bug must be fixed. fix them now',
  'luon nho co loi thi sua, gio co loi',
];
const SP_ADVERSARIAL_NEGATIVE = [
  'Luôn nhớ có bug là phải fix. Bug vẫn còn đó',
  'Luôn nhớ có bug là phải fix. Có bug',
  'Luôn nhớ có bug là phải fix. Ukit đang có bug',
  'Luôn nhớ có bug là phải fix. Tôi thấy bug',
  'Luôn nhớ có lỗi là phải sửa. Sửa đi',
  'Luôn nhớ có lỗi là phải sửa. Sửa ngay đi',
  'Luôn nhớ có lỗi là phải sửa. Fix ngay bây giờ',
  'Nguyên tắc: có bug là phải fix, bug này nữa',
  'Always remember any bug must be fixed. There is a bug',
  'Always remember any bug must be fixed. It has bugs',
  'Always remember any bug must be fixed. Bugs everywhere',
  'Always remember any bug must be fixed, we have a bug',
  'From now on any bug must be fixed. Fix immediately',
  'Fix it now. Always remember any bug must be fixed',
  'Sửa ngay đi, luôn nhớ có lỗi là phải sửa',
  'Nguyên tắc: có lỗi là phải sửa ngay. Lỗi nữa',
  'Luôn nhớ có bug là phải fix. Lần này có bug',
  'Luôn nhớ có bug là phải fix. Hôm nay có bug',
  'Luôn nhớ có bug là phải fix nên fix luôn',
  'Luôn nhớ có bug là phải fix rồi fix ngay',
  'Always remember any bug must be fixed so fix now',
  'As a rule bugs get fixed. Fix now',
  'Tiêu chí: no bug. Ukit có bug',
  'Luôn nhớ có bug là phải fix. Có lỗi gì thế',
  'Always remember any bug must be fixed. Found a bug',
  'Luôn nhớ có bug là phải fix ngay. Ukit có lỗi nè',
];
describe('standing policy: existential, pronoun and imperative orders after a policy sentence (reviewer F-B)', () => {
  const both = [...SP_REVIEW_NEGATIVE, ...SP_ADVERSARIAL_NEGATIVE].flatMap((p) => [p, SP_FOLD(p)]);
  it.each(both)('recogniser returns false: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(false);
  });
  // Registry level: the policy signal must not be what removes the route. Where the registry has a
  // route for the prompt it stays; where its trigger vocabulary never matched (unaccented "loi", a gap that
  // exists independently of the policy signal) the reason stays no-route-match, never a policy release.
  it.each(SP_REVIEW_NEGATIVE.flatMap((p) => [p, SP_FOLD(p)]))('registry does not release: %s', async (prompt) => {
    const r = await resolvePlaybookRoute({
      promptText: prompt, executionMode: 'find-cause', intentMode: 'debug-specific',
      projectRoot: '/nonexistent-ukit-root', homeDir: '/nonexistent-ukit-home',
    });
    if (r.playbookId === null) expect(r.reason).toBe('no-route-match');
    else expect(r.playbookId).toBe('bug-fix');
  });
});

const SP_ROUND3_NEGATIVE = [
  'always remember: any bug must be fixed. the bug must be fixed immediately',
  'from now on bugs must be fixed. my bug must be fixed at once',
  'Luôn nhớ: có lỗi là phải sửa ngay, lần này có lỗi là phải sửa ngay luôn',
  'Luôn nhớ có bug là phải fix ngay. Tôi chạy ukit, có lỗi là phải sửa ngay',
  'Từ giờ lần này chạy ukit có lỗi là phải sửa ngay',
  'Luôn nhớ: có bug là phải fix. UKit có lỗi thì sửa ngay',
  'always remember: any bug must be fixed. ukit bugs must be fixed right away',
];
const SP_ROUND3_ADVERSARIAL = [
  'always remember: any bug must be fixed. this bug must be fixed',
  'always remember: any bug must be fixed. that bug must be fixed now',
  'always remember: any bug must be fixed. our bugs must be fixed',
  'always remember: any bug must be fixed. these bugs must be fixed',
  'always remember: any bug must be fixed. the parser bug must be fixed',
  'always remember: any bug must be fixed, this time bugs must be fixed',
  'from now on, this time the bug must be fixed. any bug must be fixed',
  'The bug must be fixed. Always remember any bug must be fixed',
  'Luôn nhớ: cái bug này là phải fix',
  'Luôn nhớ: con bug này phải sửa ngay. Có bug là phải fix',
  'Luôn nhớ có bug là phải fix. Cái lỗi này là phải sửa',
  'Luôn nhớ có bug là phải fix. Lỗi này là phải sửa ngay',
  'Luôn nhớ có bug là phải fix. Lỗi đó thì sửa ngay',
  'Luôn nhớ có bug là phải fix. Hôm nay có lỗi là phải sửa ngay',
  'Luôn nhớ có bug là phải fix. Ở đây có lỗi là phải sửa',
  'Luôn nhớ có bug là phải fix. Bug của tôi là phải fix',
  'Luôn nhớ có bug là phải fix. Lỗi của ukit là phải sửa',
  'Từ giờ có lỗi là phải sửa. Bây giờ có lỗi là phải sửa ngay',
  'Always remember any bug must be fixed. Ukit bug must be fixed',
  'Always remember any bug must be fixed. This time any bug must be fixed in ukit',
  'Nguyên tắc: có lỗi là phải sửa. Lỗi login là phải sửa',
  'Nguyên tắc: có lỗi là phải sửa; lỗi lần này là phải sửa ngay',
];
describe('standing policy: specific-defect orders shaped like a rule (reviewer round 3)', () => {
  const all = [...SP_ROUND3_NEGATIVE, ...SP_ROUND3_ADVERSARIAL].flatMap((p) => [p, SP_FOLD(p)]);
  it.each(all)('recogniser returns false: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(false);
  });
  it.each([
    'Always remember: any bug must be fixed immediately, at its root cause.',
    'From now on bugs must be fixed.',
    'Always remember: every bug must be fixed right away',
    'Luôn nhớ: mọi lỗi đều phải sửa',
    'Luôn nhớ: mọi lỗi là phải sửa ngay',
  ].flatMap((p) => [p, SP_FOLD(p)]))('recogniser still releases the generic rule: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(true);
  });
  it.each(SP_ROUND3_NEGATIVE)('registry does not release: %s', async (prompt) => {
    const r = await resolvePlaybookRoute({
      promptText: prompt, executionMode: 'find-cause', intentMode: 'debug-specific',
      projectRoot: '/nonexistent-ukit-root', homeDir: '/nonexistent-ukit-home',
    });
    expect(r.playbookId).toBe('bug-fix');
  });
});

const SP_OWNER_P1 = 'LUÔN NHỚ. Có bug là phải fix ngay lập tức. Fix trên ukit không phải chỉ để pass thôi đâu. Ukit là sản phẩm tôi sử dụng hỗ trợ rất nhiều sản phẩm khác. NO BUG luôn là tiêu chí của tôi';
const SP_OWNER_P2 = 'quan điểm của tôi lần chạy này vẫn là phải fix triệt để. có bug là phải fix và phải tận root cáue để không tái hiện bug nữa';
const SP_CLASS1_CLASS2_NEGATIVE = [
  // class 1: a clause without Latin letters must never be skipped
  'Always remember any bug must be fixed. 修复登录页面',
  'Always remember any bug must be fixed. Почини логин',
  'Always remember any bug must be fixed. ログインを直して',
  'Always remember any bug must be fixed. root 修复登录页面',
  'Always remember any bug must be fixed. 🔥',
  'Always remember any bug must be fixed. 42',
  // class 2: marker / no-defect fix clauses are anchored forms, not a word bag
  'Luôn nhớ có bug là phải fix. Từ giờ chạy ukit',
  'Luôn nhớ có bug là phải fix. Luôn nhớ lần này là phải fix ngay',
  'Từ giờ chạy ukit, có bug là phải fix ngay',
  'Luôn nhớ có bug là phải fix. Từ giờ tôi chạy ukit là phải fix ngay',
  'Luôn nhớ có bug là phải fix. Quy tắc của tôi lần này là phải fix ngay',
  'Từ nay chạy ukit lần này, có bug là phải fix',
  'Luôn nhớ có bug là phải fix. Từ nay chạy ukit luôn',
  // rationale clause must not be buildable into an order
  'Luôn nhớ có bug là phải fix. Ukit hỗ trợ dự án khác',
  'Luôn nhớ có bug là phải fix. Ukit cho các dự án quan trọng',
  'Always remember any bug must be fixed. Tool used by other projects',
];
const SP_FOREIGN_CLAUSES = [
  'Fix the login page', 'Sửa trang đăng nhập', 'Deploy lên prod', 'Run the tests', 'Chạy yarn test đi', 'Refactor the parser',
  '修复登录页面', 'ログインを直して', 'Почини логин', '로그인을 고쳐줘', 'أصلح صفحة الدخول',
  'Ukit hỗ trợ dự án khác', 'Ukit cho các dự án quan trọng', 'Tool used by other projects', 'Từ giờ chạy ukit', 'Lần này là phải fix ngay',
  'Quy tắc của tôi lần này là phải fix ngay', 'Tôi chạy ukit', 'Is the checkout fixed?', 'Còn lỗi nào chưa fix không?', 'Why does it crash?',
  '🔥', '👍👍', '42', '2026', 'ok', 'Alice', 'Please commit and push', 'Thêm test cho nó', 'Update the docs', 'Xóa file đó đi',
];
const SP_POSITIVES = [
  SP_OWNER_P1, SP_OWNER_P2,
  'Always remember: any bug must be fixed immediately, at its root cause.',
  'From now on bugs must be fixed.',
  'Luôn nhớ: mọi lỗi đều phải sửa',
];
describe('standing policy: closed clause grammar (reviewer round 4)', () => {
  it.each(SP_CLASS1_CLASS2_NEGATIVE.flatMap((p) => [p, SP_FOLD(p)]))('recogniser returns false: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(false);
  });
  it.each(SP_POSITIVES.flatMap((p) => [p, SP_FOLD(p)]))('every positive form still releases: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(true);
  });
  it('a clause of pure punctuation carries no content and is the only thing that may be skipped', async () => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt('From now on bugs must be fixed. ...')).toBe(true);
    expect(isStandingPolicyPrompt('From now on bugs must be fixed. ... 🔥')).toBe(false);
  });
  it('no foreign clause appended, prepended or inserted into any positive is ever released', async () => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    const leaked = [];
    for (const positive of SP_POSITIVES) {
      const clauses = positive.split('. ');
      for (const foreign of SP_FOREIGN_CLAUSES) {
        const variants = [`${positive}. ${foreign}`, `${foreign}. ${positive}`, `${positive}, ${foreign}`, `${foreign}\n${positive}`];
        if (clauses.length > 1) variants.push([clauses[0], foreign, ...clauses.slice(1)].join('. '));
        for (const v of variants) {
          for (const form of [v, SP_FOLD(v)]) if (isStandingPolicyPrompt(form)) leaked.push(form);
        }
      }
    }
    expect(leaked).toEqual([]);
  });
});

const SP_ROUND5_NEGATIVE = [
  'Luôn nhớ: có bug là phải fix ngay. Đè luôn nhé',
  'Luôn nhớ: có bug là phải fix ngay. Lắp ngay nhé',
  'Luôn nhớ: có bug là phải fix ngay. Hoàn toàn ngay',
  'Luôn nhớ: có bug là phải fix ngay. Hoãn ngay.',
  'Luôn nhớ: có bug là phải fix ngay. Tán luôn.',
  'Luôn nhớ: có bug là phải fix đè luôn',
  'Luôn nhớ: có bug là phải fix ngay. Lấp ngay',
  'Luôn nhớ: có bug là phải fix ngay. Góc luôn',
  'Luôn nhớ: có bug là phải fix. Nửa luôn',
  'Luôn nhờ có bug là phải fix',
  'Luôn nhớ có bug là phải fix. Hoàn toàn ngay luôn',
  'Luôn nhớ có bug là phải fix ngay luôn ngay lập tức',
  'Always remember any bug must be fixed. FİXED',
  'Always remember any bug must be fixed. Fíx',
];
describe('standing policy: accent-aware tokens and whole-phrase adverbs (reviewer round 5)', () => {
  it.each(SP_ROUND5_NEGATIVE)('recogniser returns false: %s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(false);
  });
  it.each([
    ['accented P1', SP_OWNER_P1],
    ['accented P2', SP_OWNER_P2],
    ['unaccented P1', SP_FOLD(SP_OWNER_P1)],
    ['unaccented P2', SP_FOLD(SP_OWNER_P2)],
    ['UPPERCASE P1', SP_OWNER_P1.toUpperCase()],
    ['NFD P1', SP_OWNER_P1.normalize('NFD')],
    ['NFD P2', SP_OWNER_P2.normalize('NFD')],
    ['partly unaccented', 'Luon nhớ có bug la phải fix ngay'],
  ])('releases %s', async (_label, prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(true);
  });
  it('every canonical grammar word swapped for a differently-accented word makes the prompt false', async () => {
    const { isStandingPolicyPrompt, SP_CANONICAL } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    const POSITIVES = [
      SP_OWNER_P1, SP_OWNER_P2,
      'Nguyên tắc của tôi: thấy lỗi là phải sửa tận gốc nhé',
      'Quy tắc: gặp lỗi thì phải khắc phục hoàn toàn',
      'Tiêu chí: phát hiện lỗi là luôn xử lý ngay',
      'Từ giờ mọi lỗi đều phải sửa',
      'Luôn nhớ có bug là phải fix. Luôn nhớ vẫn là phải fix ngay luôn',
      'Có lỗi là phải sửa. Quan điểm của tôi là phải sửa ngay lập tức',
      'Ukit hỗ trợ rất nhiều sản phẩm khác. Luôn nhớ có bug là phải fix. Ukit là sản phẩm quan trọng',
      'Luôn luôn có lỗi thì sửa. Để không xảy ra lỗi nữa. Để không lặp lại lỗi nữa',
    ];
    for (const p of POSITIVES) expect(isStandingPolicyPrompt(p), p).toBe(true);
    const tokensOf = (s) => s.toLowerCase().normalize('NFC').match(/[\p{L}\p{M}]+/gu) || [];
    const used = new Set(POSITIVES.flatMap(tokensOf));
    const marks = ['̀', '́', '̉', '̃', '̣'];
    const mods = ['', '̂', '̆', '̛'];
    const vowels = /[aeiouy]/;
    const leaks = [];
    const unexercised = [];
    for (const [key, canon] of Object.entries(SP_CANONICAL)) {
      const spellings = canon.map((c) => c.normalize('NFC'));
      const host = POSITIVES.find((p) => tokensOf(p).some((t) => spellings.includes(t)));
      if (!host) { unexercised.push(key); continue; }
      const variants = new Set();
      [...key].forEach((ch, i) => {
        if (!vowels.test(ch)) return;
        for (const m of mods) for (const t of ['', ...marks]) {
          const v = (key.slice(0, i) + ch + m + t + key.slice(i + 1)).normalize('NFC');
          if (!spellings.includes(v) && v !== key) variants.add(v);
        }
      });
      if (key.includes('d')) variants.add(key.replace('d', 'đ').normalize('NFC'));
      for (const v of variants) {
        if (spellings.includes(v)) continue;
        const swapped = host.replace(/[\p{L}\p{M}]+/gu, (tok) => (spellings.includes(tok.toLowerCase().normalize('NFC')) ? v : tok));
        if (isStandingPolicyPrompt(swapped)) leaks.push(`${key}->${v}: ${swapped}`);
      }
    }
    expect(unexercised).toEqual([]);
    expect(leaks).toEqual([]);
    expect(used.size).toBeGreaterThan(30);
  });
});

describe('standing policy: no word is ever discarded by the splitter (reviewer round 6)', () => {
  const RULE = 'Luôn nhớ có bug là phải fix';
  const CONNECTORS = ['và', 'rồi', 'nên', 'nhưng', 'sau đó', 'then', 'but', 'and'];
  const ADVERBS = ['ngay', 'ngay lập tức', 'ngay luôn', 'luôn', 'triệt để', 'tận gốc', 'hoàn toàn', 'immediately', 'nhé'];
  const fold = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd');
  const negatives = [
    'Luon nho co bug la phai fix. Va ngay',
    'Luon nho co bug la phai fix ngay. Nen ngay',
    'Luon nho co bug la phai fix ngay, nhung luon',
    'Luon nho co bug la phai fix, roi ngay',
    'Luon nho co bug la phai fix. Sau do ngay luon',
    'Luôn nhớ có bug là phải fix. Và ngay',
    'Luôn nhớ có bug là phải fix. Vá ngay',
    'Luôn nhớ có bug là phải fix. Nén ngay',
    'Luôn nhớ có bug là phải fix. Nhúng luôn',
    'Luôn nhớ có bug là phải fix. Vẫn là phải sửa ngay',
    'Luon nho co bug la phai fix. Van la phai sua ngay',
  ];
  for (const c of CONNECTORS) for (const a of ADVERBS) {
    for (const form of [(x) => x, fold]) {
      negatives.push(form(`${RULE}. ${c} ${a}`), form(`${RULE}, ${c} ${a}`), form(`${RULE} ${c} ${a}`));
    }
  }
  for (const c of CONNECTORS) for (const form of [(x) => x, fold]) {
    negatives.push(form(`${c} ${RULE}`), form(`${RULE} ${c}`), form(`${RULE}. ${c} ${c}`), form(`${RULE}. ${c} chạy yarn test`), form(`${RULE}. ${c} 修复`));
  }
  it('every connector-hidden order is false', async () => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    const leaks = negatives.filter((p) => isStandingPolicyPrompt(p));
    expect(leaks).toEqual([]);
    expect(negatives.length).toBeGreaterThan(300);
  });
  it('the clause splitter contains no letter, so a word can never be added to it again', async () => {
    const { SP_CLAUSE_SPLIT } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    // Strip regex escapes first: the "n" of "\n" is a newline escape, not a letter the splitter could consume.
    expect(SP_CLAUSE_SPLIT.source.replace(/\\./g, '')).not.toMatch(/\p{L}/u);
    expect(SP_CLAUSE_SPLIT.source).toContain('\\n');
    expect(SP_CLAUSE_SPLIT.flags).not.toContain('i');
  });
  it('the owner P2 compound (rule và purpose) and a marker-carrying F3 still release', async () => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(SP_OWNER_P2)).toBe(true);
    expect(isStandingPolicyPrompt(SP_FOLD(SP_OWNER_P2))).toBe(true);
    expect(isStandingPolicyPrompt('Luôn nhớ có bug là phải fix. Luôn nhớ vẫn là phải sửa ngay')).toBe(true);
    expect(isStandingPolicyPrompt('Always remember: any bug must be fixed immediately, at its root cause.')).toBe(true);
  });
});

describe('standing policy recogniser: a policy plus a second order is never released', () => {
  it.each([
    'Luôn nhớ có bug là fix. Sau đó deploy lên prod',
    'Luôn nhớ có bug là fix, và chạy yarn test',
  ])('%s', async (prompt) => {
    const { isStandingPolicyPrompt } = await import('../../template_project/.claude/ukit/index/publication-intent.mjs');
    expect(isStandingPolicyPrompt(prompt)).toBe(false);
  });
});
