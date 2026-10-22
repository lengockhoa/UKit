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
