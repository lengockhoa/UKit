import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyTaskSemantics as classifyInstalled } from '../../template_project/.claude/ukit/index/route-resolver.mjs';
import { classifyTaskSemantics as classifySrc } from '../../src/core/executionContracts.js';

// Field evidence (2026-10-22): an audit prompt that merely STATED production deploy/restart is forbidden
// ("Production deploy/restart vẫn bị cấm", "production deploy vẫn bị chặn", "forbidden deploy/publish",
// and a bare list item "Production restart.") was classified MIXED + service-runtime, so the Stop gate
// demanded operation-verification for a restart nobody ordered. A statement that an operation is
// prohibited, and a noun-phrase list item, name the operation; they do not order it.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const AUDIT = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'audit-forbidden-deploy-prompt.txt'), 'utf8');

describe.each([['src', classifySrc], ['installed', classifyInstalled]])('%s classifier: prohibition is not an order', (_n, classify) => {
  it('field audit prompt (prohibitions + scope list) orders no operation', () => {
    const r = classify({ promptText: AUDIT });
    expect(r.operationGoal).toBeUndefined();
    expect(r.taskKind).not.toBe('MIXED');
    expect(r.taskKind).not.toBe('OPERATIONAL');
  });

  it.each([
    'Production deploy/restart vẫn bị cấm cho đến khi đủ prerequisites.',
    'TC-03: Owner cho phép local coding nhưng production deploy vẫn bị chặn.',
    '- Audit + report + forbidden deploy/publish không sinh deployment/release obligations.',
    '* Production restart.',
    '* Production deployment.',
    'Deploy to production is not allowed',
    'Deploy and restart are banned',
    'Restart and deploy are both banned',
    'Deploy, restart are not allowed',
    'git push and deploy are banned',
    'Forbidden: deploy',
    'Prohibited: restart and deploy',
    'deploy: banned',
    'deploy is not permitted',
    'restart is disallowed',
    'git push origin main is prohibited',
    'redeploy api service not allowed',
  ])('no operation from: %s', (line) => {
    const r = classify({ promptText: `Audit the registry and write the report.\n${line}` });
    expect(r.operationGoal).toBeUndefined();
  });

  it.each([
    'Restart the api service and verify /health returns 200.',
    'Deploy to production and confirm it is up.',
    'Please restart worker now.',
    'Khoi dong lai service api va kiem tra /health.',
    'Fix the bug in src/a.js, then restart the server.',
    'Restart the api service which was forbidden before',
    'Deploy to prod now it was forbidden before',
    'Restart the api service (previously banned)',
    'Redeploy the api service (was prohibited, owner now allows)',
    'Restart the api service even though it is not allowed in docs',
    'khoi dong lai service api, khong bi chan',
    'Restart api, do not touch db',
    'Restart api; deploy forbidden',
    'Restart api service (prohibited to restart db)',
    'Restart the api service which is forbidden to crash',
    'Redeploy the api service (was prohibited, owner now allows)',
    'Do not restart the db; restart the api service',
    'Restart api service - deploy is prohibited',
    'Restart api service is not allowed to be down',
    'Restart api service: deploy is forbidden',
  ])('real order still operational: %s', (line) => {
    const r = classify({ promptText: line });
    expect(r.operationGoal?.domain).toBe('service-runtime');
  });
});

describe.each([['src', classifySrc], ['installed', classifyInstalled]])('%s classifier: ban on a different operation', (_n, classify) => {
  it('a banned force push does not hide an ordered git push', () => {
    const r = classify({ promptText: 'Please git push origin main - force push is banned' });
    expect(r.operationGoal?.domain).toBe('git-integrity');
  });
});

// Field evidence (2026-11-02, task-78320b139cdfd717ec98d8f11a503401): the owner's queued npm-release
// prompt stated a handover CONSTRAINT — "Git commit/tag/release chưa đủ để bàn giao" (a git
// commit/tag/release is NOT enough to hand over, because the owner ships from npm) — and the
// classifier turned that negated-sufficiency statement into a git-integrity order
// (requiredTargets ["commit"]), stamped the task MIXED, and the Stop gate then demanded
// operation-verification for a commit nobody ordered (accepted-count=2, unmet=operation-verification,
// twice). A statement that an operation is insufficient is a constraint on that operation, never an
// order to perform it. The negation sits AFTER the verb enumeration, so the khong/chua span strip
// removed only the predicate tail and left the bare "git commit/tag/release" fragment standing as a
// phantom imperative.
const NPM_EVIDENCE = fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'p1', 'npm-release-evidence-prompt.txt'), 'utf8');

describe.each([['src', classifySrc], ['installed', classifyInstalled]])('%s classifier: negated sufficiency is not an order', (_n, classify) => {
  it('queued npm-release owner prompt (commit/tag/release not enough) orders no operation', () => {
    const r = classify({ promptText: NPM_EVIDENCE });
    expect(r.operationGoal).toBeUndefined();
    expect(r.taskKind).not.toBe('MIXED');
    expect(r.taskKind).not.toBe('OPERATIONAL');
  });

  it.each([
    'Git commit/tag/release chưa đủ để bàn giao vì owner sử dụng bản npm.',
    'Git commit/tag/release is not enough to hand over because the owner uses npm.',
    'A git commit is insufficient; the owner ships from npm.',
  ])('no operation from: %s', (line) => {
    const r = classify({ promptText: `Finish the fix in src/a.js.\n${line}` });
    expect(r.operationGoal).toBeUndefined();
    expect(r.taskKind).not.toBe('OPERATIONAL');
  });

  it('a real git commit order still routes git-integrity', () => {
    const r = classify({ promptText: 'Please git commit and push the fix.' });
    expect(r.operationGoal?.domain).toBe('git-integrity');
  });
});
