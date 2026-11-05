import { describe, it, expect } from 'vitest';
import { bashOperationReceipt } from '../../template_project/.claude/ukit/runtime/cron-operation-adapter.mjs';
import {
  publicationScope, ordersPublication, classifyTaskSemantics,
} from '../../template_project/.claude/ukit/index/publication-intent.mjs';

const prohibited = (text) => publicationScope(text).prohibited;
const kind = (promptText) => classifyTaskSemantics({ promptText });

describe('P0 publication prohibition scope', () => {
  it('direct unconditional bans still prohibit', () => {
    expect(prohibited('Không deploy.')).toBe(true);
    expect(prohibited('Do not publish.')).toBe(true);
    expect(prohibited('không publish')).toBe(true);
    expect(prohibited('Không npm publish')).toBe(true);
  });

  it('owner revocation prohibits', () => {
    expect(prohibited('Thu hồi quyền deploy.')).toBe(true);
    expect(prohibited('Please revoke the deploy authorization.')).toBe(true);
    expect(prohibited('Không deploy nữa.')).toBe(true);
  });

  it('prerequisite and purpose-scoped bans are not task-wide prohibitions', () => {
    expect(prohibited('Không publish trước khi đủ kiểm thử.')).toBe(false);
    expect(prohibited('Do not publish before tests pass.')).toBe(false);
    expect(prohibited('Không deploy lại chỉ để đổi label.')).toBe(false);
  });

  it('conditional rollback clause is not a prohibition', () => {
    const r = publicationScope('- Rollback BAGuide nếu release không đạt.');
    expect(r.prohibited).toBe(false);
    expect(r.prohibitions[0].conditional).toBe(true);
  });

  it('scope exclusion of another named target does not prohibit the authorized deploy', () => {
    const text = 'Tôi cho phép triển khai BAGuide production.\nQuyền này không cấp phép npm publish UKit, sửa Gateway.';
    const r = publicationScope(text);
    expect(r.prohibited).toBe(false);
    expect(r.prohibitions.some((p) => p.scope === 'other')).toBe(true);
    expect(prohibited('Không npm publish UKit.')).toBe(true); // no distinct authorized subject: fail closed
  });

  it('quoted gate text is not an owner prohibition', () => {
    expect(prohibited('Nếu vẫn bị báo owner prohibits publication, ghi đúng blocker.')).toBe(false);
    expect(prohibited('The log says: UKit publication BLOCKED: the current owner prompt prohibits publication.')).toBe(false);
  });

  it('do not stop after a release is a continuation, not a prohibition', () => {
    expect(prohibited('Không dừng sau một release hoặc một tính năng.')).toBe(false);
    expect(prohibited("Don't stop after one release.")).toBe(false);
  });
});

describe('P0 ordersPublication', () => {
  it('descriptive modal/past release is not an order', () => {
    expect(ordersPublication('release khác có thể đã lên trong lúc phiên dừng.')).toBe(false);
    expect(ordersPublication('Another release may have gone live meanwhile.')).toBe(false);
  });
  it('release history noun is not an order', () => {
    expect(ordersPublication('- Commit/push nhánh tích hợp, release history và receipts đúng phạm vi.')).toBe(false);
  });
  it('real release order stays an order', () => {
    expect(ordersPublication('Release 1.2.3 to npm.')).toBe(true);
  });
});

const LIVE = `Tôi xác nhận cho phép triển khai BAGuide production qua sync_server.sh,
bao gồm candidate 1.2.22 tại commit 79bf82f0.

Phạm vi được phép:
- Build image off-host.
- Prepare/sign/verify artifact.
- Deploy artifact qua sync_server.sh.
- Rollback BAGuide nếu release không đạt.
- Commit/push nhánh tích hợp, release history và receipts đúng phạm vi.

Quyền này không cấp phép npm publish UKit, sửa Gateway/9router,
mở rộng quyền ghi project thật, hoặc thay đổi service khác.

Nếu vẫn bị báo owner prohibits publication, ghi đúng blocker.
Không dừng sau một release.

1. Kiểm tra trạng thái job build đang tồn tại ở
   /private/tmp/baguide-rel-1222, artifact /private/tmp/art-1222.
2. Nếu release khác đã lên, tích hợp lại trước khi deploy.
3. Khi đủ điều kiện: deploy qua sync_server.sh, cập nhật release history.`;

describe('P0 classification of the live authorization prompt', () => {
  it('is OPERATIONAL without publication or write demand', () => {
    expect(prohibited(LIVE)).toBe(false);
    const s = kind(LIVE);
    expect(s.taskKind).toBe('OPERATIONAL');
    expect(s.publication).toBeUndefined();
    const g = s.operationGoal;
    expect(g.deployCommand).toBe('sync_server.sh');
    for (const bad of ['1.2.22', 'qua', 'artifact', 'via']) expect(g.requiredTargets).not.toContain(bad);
    expect(g.probe).toBeUndefined();
    // Parser -> adapter: the real incident deploy command must be able to discharge the derived goal.
    const r = bashOperationReceipt('bash sync_server.sh --authorize-production --release-scope teamwork --deploy-artifact /private/tmp/baguide-1.2.22', { stdout: 'ok' }, true, g, { sessionId: 'S' });
    expect(r.operation).toMatchObject({ role: 'mutation' });
    expect(g.requiredTargets.every((t) => t === r.operation.target)).toBe(true);
  });
  it('deploy with version, artifact path and script yields no bogus targets or fs probe', () => {
    const g = kind('deploy 1.2.20 artifact /private/tmp/art-1220 via sync_server.sh --deploy-artifact').operationGoal;
    expect(g.requiredTargets).toEqual([]);
    expect(g.probe).toBeUndefined();
    expect(g.deployCommand).toBe('sync_server.sh');
  });
  it('http probe path is kept', () => {
    expect(kind('deploy web then verify https://x.example.com/health returns 200').operationGoal.probe.path).toBe('/health');
  });
  it('source change plus deploy stays MIXED', () => {
    expect(kind('Fix src/a.js then deploy web').taskKind).toBe('MIXED');
  });
  it('commit/push then deploy is OPERATIONAL', () => {
    expect(kind('Commit and push, then deploy web').taskKind).toBe('OPERATIONAL');
  });
});

describe('P0 review-finding regressions', () => {
  it('a ban on a lowercase/generic object is not an "other" scope', () => {
    for (const text of ['Commit, push and release BAGuide. Do not publish anything to npm.', 'Release BAGuide to npm. Do not publish yet.']) {
      expect(publicationScope(text).prohibited).toBe(true);
    }
  });
  it('a reported-speech word without a gate anchor is still a real ban', () => {
    expect(publicationScope('Never publish because legal said it is blocked.').prohibited).toBe(true);
  });
  it('a deploy-only ban does not prohibit an ordered npm release, but alone it does', () => {
    expect(publicationScope('Release 1.2.3 to npm. Do not deploy the docs site.').prohibited).toBe(false);
    expect(publicationScope('Không deploy.').prohibited).toBe(true);
  });
  it.each([
    'Add a dark mode toggle to settings, commit, push and deploy web',
    'Change the timeout to 30s, commit, push and deploy web',
    'Remove the legacy endpoint, commit, push and deploy web',
    'Thêm nút dark mode, commit, push và deploy web',
  ])('change order plus commit/push/deploy is not an operation-only task: %s', (promptText) => {
    expect(kind(promptText).taskKind).not.toBe('OPERATIONAL');
  });
  it('a change verb inside a deploy clause still keeps the edit obligation', () => {
    expect(kind('Deploy web after you add the toggle, then commit and push').taskKind).not.toBe('OPERATIONAL');
  });
});

describe('independent-review regressions', () => {
  it('unquoted owner words naming UKit publication still prohibit', () => {
    expect(prohibited('Run the tests and npm publish. Then: do not publish \u2014 UKit publication needs my sign-off first.')).toBe(true);
    expect(prohibited('The log says: UKit publication BLOCKED: the current owner prompt prohibits publication.')).toBe(false);
  });
  it('a continuation clause neutralises only itself', () => {
    expect(prohibited('Run yarn test. \u0110\u1eebng d\u1eebng l\u1ea1i v\u00e0 kh\u00f4ng publish.')).toBe(true);
    expect(prohibited("Don't stop after one release.")).toBe(false);
    expect(prohibited('Kh\u00f4ng d\u1eebng sau m\u1ed9t release ho\u1eb7c m\u1ed9t t\u00ednh n\u0103ng.')).toBe(false);
  });
  it('deploy script keeps a separately ordered restart target', () => {
    const g = kind('Deploy BAGuide via sync_server.sh, then restart nginx').operationGoal;
    expect(g.deployCommand).toBe('sync_server.sh');
    expect(g.requiredTargets).toEqual(['nginx']);
  });
  it('ordered commit/push next to a deploy is not reduced to an unproven service-runtime goal', () => {
    const s = kind('Commit and push to origin, then deploy BAGuide via sync_server.sh');
    expect(s.operationGoal?.domain).not.toBe('service-runtime');
  });
});
